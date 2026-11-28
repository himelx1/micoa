/**
 * Central asset loading & caching.
 *
 * - Loads every GLB in the manifest once, with progress.
 * - Static props are baked into a single merged geometry (+ material array)
 *   so they can be drawn with InstancedMesh.
 * - Characters are cloned per-instance with SkeletonUtils (skinned meshes).
 * - Vegetation materials get a shared wind uniform for gentle sway.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Shared wind uniforms — updated once per frame by the game loop. */
export const windUniforms = {
  uTime: { value: 0 },
  uWind: { value: 1 },
};

const WINDABLE = /Tree|Bush|Grass|Flower|Plant|Willow|Birch|Pine|Lilypad|Wheat|Clover|Fern|Hay/i;
const NEVER_WIND = /Stump|Log|Rock/i;

function applyWind(material: THREE.Material, key: string): void {
  const mat = material as THREE.MeshStandardMaterial;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 mInstancePos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float phase = mInstancePos.x * 0.37 + mInstancePos.z * 0.43;
          float swayAmt = smoothstep(0.15, 3.0, transformed.y) * uWind;
          transformed.x += sin(uTime * 1.7 + phase) * 0.10 * swayAmt;
          transformed.z += cos(uTime * 1.3 + phase * 1.31) * 0.07 * swayAmt;
        #endif`
      );
  };
  mat.customProgramCacheKey = () => `mecoa-wind-${key}`;
  mat.needsUpdate = true;
}

export interface StaticPrototype {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
}

export interface LoadProgress {
  done: number;
  total: number;
  label: string;
}

export class AssetManager {
  private loader = new GLTFLoader();
  private gltfs = new Map<string, GLTF>();
  private prototypes = new Map<string, StaticPrototype>();
  private failed: string[] = [];

  get failedIds(): string[] {
    return this.failed;
  }

  async loadManifest(
    items: { id: string; path: string }[],
    onProgress: (p: LoadProgress) => void
  ): Promise<void> {
    let done = 0;
    const total = items.length;
    // load with limited concurrency to keep the main thread responsive
    const queue = [...items];
    const workers = Math.min(6, queue.length);
    const next = async (): Promise<void> => {
      const item = queue.shift();
      if (!item) return;
      try {
        const gltf = await this.loader.loadAsync(item.path);
        this.prepare(gltf, item.id);
        this.gltfs.set(item.id, gltf);
      } catch (e) {
        console.warn(`[assets] failed: ${item.path}`, e);
        this.failed.push(item.id);
      }
      done++;
      onProgress({ done, total, label: item.path.split('/').pop() ?? item.id });
      await next();
    };
    await Promise.all(Array.from({ length: workers }, () => next()));
  }

  /** Normalise materials once after load. */
  private prepare(gltf: GLTF, id: string): void {
    const isVegetation = id.startsWith('nature/') && WINDABLE.test(id) && !NEVER_WIND.test(id);
    gltf.scene.traverse((o) => {
      const obj = o as THREE.Mesh;
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if ('metalness' in std) std.metalness = Math.min(std.metalness ?? 0, 0.08);
        if ('roughness' in std) std.roughness = Math.max(std.roughness ?? 0.8, 0.55);
        if (isVegetation) applyWind(std, id);
      }
    });
  }

  /** Resolve a manifest id (accepted with or without the .glb extension). */
  private resolve(id: string): string {
    if (this.gltfs.has(id)) return id;
    if (!id.endsWith('.glb') && this.gltfs.has(`${id}.glb`)) return `${id}.glb`;
    return id;
  }

  gltf(id: string): GLTF {
    const g = this.gltfs.get(this.resolve(id));
    if (!g) throw new Error(`asset not loaded: ${id}`);
    return g;
  }

  has(id: string): boolean {
    return this.gltfs.has(this.resolve(id));
  }

  /**
   * Merged single-draw prototype for static instancing.
   * Multi-mesh models are baked into one geometry with material groups.
   */
  staticPrototype(id: string): StaticPrototype {
    const cached = this.prototypes.get(id);
    if (cached) return cached;

    const gltf = this.gltf(id);
    const root = gltf.scene;
    root.updateMatrixWorld(true);

    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    if (meshes.length === 0) throw new Error(`asset has no mesh: ${id}`);

    let proto: StaticPrototype;
    if (meshes.length === 1) {
      const m = meshes[0];
      const geo = m.geometry.clone();
      geo.applyMatrix4(m.matrixWorld);
      const mats = Array.isArray(m.material) ? [...m.material] : [m.material];
      proto = { geometry: geo, materials: mats };
    } else {
      const geos: THREE.BufferGeometry[] = [];
      const mats: THREE.Material[] = [];
      for (const m of meshes) {
        const geo = m.geometry.clone();
        geo.applyMatrix4(m.matrixWorld);
        // drop attributes that differ between meshes so merge succeeds
        for (const name of Object.keys(geo.attributes)) {
          if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
        }
        if (!geo.attributes.uv) {
          const count = geo.attributes.position.count;
          geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
        }
        geos.push(geo);
        mats.push(Array.isArray(m.material) ? m.material[0] : m.material);
      }
      const merged = mergeGeometries(geos, true);
      if (!merged) throw new Error(`failed to merge meshes for ${id}`);
      proto = { geometry: merged, materials: mats };
    }
    proto.geometry.computeBoundingSphere();
    this.prototypes.set(id, proto);
    return proto;
  }

  /** Fresh skinned clone of a character (player/NPC/animal). */
  cloneCharacter(id: string): THREE.Object3D {
    const src = this.gltf(id).scene;
    const copy = skeletonClone(src);
    copy.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return copy;
  }

  /** The mixer-ready root of an embedded (non-cloned) asset, e.g. animals. */
  instanceRoot(id: string): THREE.Object3D {
    return this.gltf(id).scene;
  }
}
