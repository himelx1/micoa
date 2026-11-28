/**
 * One terrain chunk: a displaced grid mesh sampled from the HeightField.
 * Vertex attribute aPath feeds the splat shader (dirt trails).
 */
import * as THREE from 'three';
import type { HeightField } from './HeightField';
import { CHUNK_SIZE } from './WorldData';

export const CHUNK_SEGMENTS = 64; // 65×65 vertices

export class TerrainChunk {
  readonly cx: number;
  readonly cz: number;
  readonly key: string;
  mesh: THREE.Mesh;
  private disposed = false;

  constructor(cx: number, cz: number, hf: HeightField, material: THREE.Material) {
    this.cx = cx;
    this.cz = cz;
    this.key = `${cx},${cz}`;

    const size = CHUNK_SIZE;
    const seg = CHUNK_SEGMENTS;
    const verts = (seg + 1) * (seg + 1);
    const positions = new Float32Array(verts * 3);
    const normals = new Float32Array(verts * 3);
    const paths = new Float32Array(verts);
    const uvs = new Float32Array(verts * 2);

    const originX = cx * size - size / 2;
    const originZ = cz * size - size / 2;

    let i = 0;
    for (let gz = 0; gz <= seg; gz++) {
      for (let gx = 0; gx <= seg; gx++) {
        const u = gx / seg;
        const v = gz / seg;
        const x = originX + u * size;
        const z = originZ + v * size;
        const y = hf.heightAt(x, z);
        positions[i * 3] = x - (originX + size / 2); // local coords; mesh positioned at centre
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z - (originZ + size / 2);
        uvs[i * 2] = u;
        uvs[i * 2 + 1] = v;
        paths[i] = hf.pathFactorAt(x, z);
        i++;
      }
    }

    const indices = new Uint32Array(seg * seg * 6);
    let ii = 0;
    for (let gz = 0; gz < seg; gz++) {
      for (let gx = 0; gx < seg; gx++) {
        const a = gz * (seg + 1) + gx;
        const b = a + 1;
        const c = a + (seg + 1);
        const d = c + 1;
        indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
        indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('aPath', new THREE.BufferAttribute(paths, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.position.set(originX + size / 2, 0, originZ + size / 2);
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
    this.mesh.name = `terrain_${this.key}`;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.geometry.dispose();
  }
}
