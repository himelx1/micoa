/**
 * Streams terrain chunks + vegetation around the player.
 *  - terrain: loaded within `viewRadius` chunks
 *  - vegetation: within `vegRadius` chunks (InstancedMesh per model per chunk)
 *  - grass: dense near-field scatter rebuilt as the player crosses cells
 * Work is budgeted per frame to avoid hitches.
 */
import * as THREE from 'three';
import { HeightField } from './HeightField';
import { TerrainChunk } from './TerrainChunk';
import { createTerrainMaterial } from './TerrainMaterial';
import { scatterChunk, scatterGrass, type ScatterMap } from './Vegetation';
import { CHUNK_SIZE } from './WorldData';
import { windUniforms } from '../assets/AssetManager';

interface LoadedChunk {
  terrain: TerrainChunk;
  props: THREE.Group;
}

const GRASS_CELL = 16;

export class ChunkManager {
  private chunks = new Map<string, LoadedChunk>();
  private queue: { cx: number; cz: number; priority: number }[] = [];
  private terrainMaterial: THREE.Material;
  private grassGroup = new THREE.Group();
  private grassCells = new Set<string>();
  private lastGrassCX = Infinity;
  private lastGrassCZ = Infinity;

  viewRadius = 4;
  vegRadius = 3;
  density = 0.8;

  stats = { loaded: 0, pending: 0, props: 0 };

  constructor(
    private scene: THREE.Scene,
    private hf: HeightField,
    private assets: { staticPrototype(id: string): { geometry: THREE.BufferGeometry; materials: THREE.Material[] }; has(id: string): boolean },
    private exclusions: { x: number; z: number; radius: number }[]
  ) {
    this.terrainMaterial = createTerrainMaterial();
    this.grassGroup.name = 'grass';
    scene.add(this.grassGroup);
  }

  /** Rebuild all streaming (called when view distance changes). */
  setRadii(view: number, veg: number): void {
    if (view === this.viewRadius && veg === this.vegRadius) return;
    this.viewRadius = view;
    this.vegRadius = veg;
    // unload everything beyond new radius on next update
    for (const [key, chunk] of this.chunks) {
      const [cx, cz] = key.split(',').map(Number);
      if (Math.max(Math.abs(cx), Math.abs(cz)) > view + 1) this.unload(key, chunk);
    }
  }

  update(playerX: number, playerZ: number): void {
    windUniforms.uTime.value += 0; // updated by game loop
    const pcx = Math.round(playerX / CHUNK_SIZE);
    const pcz = Math.round(playerZ / CHUNK_SIZE);

    // --- queue missing chunks ---
    this.queue.length = 0;
    const r = this.viewRadius;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = `${cx},${cz}`;
        if (this.chunks.has(key)) continue;
        // skip far corners of the square (round the radius a bit)
        if (Math.hypot(dx, dz) > r + 0.4) continue;
        this.queue.push({ cx, cz, priority: Math.hypot(dx, dz) });
      }
    }
    this.queue.sort((a, b) => a.priority - b.priority);
    this.stats.pending = this.queue.length;

    // --- load budget: up to 2 terrain chunks per frame ---
    let budget = 2;
    while (budget-- > 0 && this.queue.length) {
      const job = this.queue.shift()!;
      this.load(job.cx, job.cz);
    }

    // --- unload distant ---
    for (const [key, chunk] of this.chunks) {
      const [cx, cz] = key.split(',').map(Number);
      if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > this.viewRadius + 1) {
        this.unload(key, chunk);
      }
    }

    this.stats.loaded = this.chunks.size;

    // --- grass near-field ---
    const gcx = Math.floor(playerX / GRASS_CELL);
    const gcz = Math.floor(playerZ / GRASS_CELL);
    if (gcx !== this.lastGrassCX || gcz !== this.lastGrassCZ) {
      this.lastGrassCX = gcx;
      this.lastGrassCZ = gcz;
      this.rebuildGrass(playerX, playerZ);
    }
  }

  private load(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    if (this.chunks.has(key)) return;

    const terrain = new TerrainChunk(cx, cz, this.hf, this.terrainMaterial);
    this.scene.add(terrain.mesh);

    const props = new THREE.Group();
    props.name = `props_${key}`;
    const scatter = scatterChunk(cx, cz, this.hf, {
      density: this.density,
      exclusions: this.exclusions,
    });
    let instanceCount = 0;
    for (const [modelId, matrices] of scatter) {
      if (!this.assets.has(modelId) || matrices.length === 0) continue;
      const mesh = this.makeInstanced(modelId, matrices);
      if (mesh) {
        props.add(mesh);
        instanceCount += matrices.length;
      }
    }
    this.scene.add(props);
    this.stats.props += instanceCount;
    this.chunks.set(key, { terrain, props });
  }

  private makeInstanced(modelId: string, matrices: THREE.Matrix4[]): THREE.InstancedMesh | null {
    try {
      const proto = this.assets.staticPrototype(modelId);
      const mesh = new THREE.InstancedMesh(proto.geometry, proto.materials, matrices.length);
      for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.name = modelId;
      return mesh;
    } catch {
      return null;
    }
  }

  private unload(key: string, chunk: LoadedChunk): void {
    this.scene.remove(chunk.terrain.mesh);
    this.scene.remove(chunk.props);
    chunk.props.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) {
        this.stats.props -= (o as THREE.InstancedMesh).count;
      }
    });
    chunk.terrain.dispose();
    this.chunks.delete(key);
  }

  private rebuildGrass(px: number, pz: number): void {
    for (const child of [...this.grassGroup.children]) {
      this.grassGroup.remove(child);
    }
    this.grassCells.clear();
    const scatter: ScatterMap = scatterGrass(px, pz, this.hf, this.density, 42);
    for (const [modelId, matrices] of scatter) {
      if (!this.assets.has(modelId) || matrices.length === 0) continue;
      const mesh = this.makeInstanced(modelId, matrices);
      if (mesh) {
        mesh.castShadow = false; // grass doesn't cast shadows — saves a lot
        this.grassGroup.add(mesh);
      }
    }
  }

  /** Terrain height shortcut. */
  heightAt(x: number, z: number): number {
    return this.hf.heightAt(x, z);
  }
}
