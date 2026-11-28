/**
 * Vegetation scattering: deterministic per-chunk placement rules by biome.
 * Produces model → instance matrices; ChunkManager turns them into InstancedMeshes.
 * A separate near-field grass system keeps dense ground cover close to the player.
 */
import * as THREE from 'three';
import type { HeightField } from './HeightField';
import { CHUNK_SIZE } from './WorldData';
import { makeRng, hash2 } from '../core/utils';

export type ScatterMap = Map<string, THREE.Matrix4[]>;

export interface ScatterOptions {
  density: number; // 0.3 – 1.0
  exclusions: { x: number; z: number; radius: number }[];
}

const TREES_FOREST = [
  'nature/CommonTree_1', 'nature/CommonTree_2', 'nature/CommonTree_3',
  'nature/CommonTree_4', 'nature/CommonTree_5',
  'nature/BirchTree_1', 'nature/BirchTree_2', 'nature/BirchTree_3',
  'nature/PineTree_1', 'nature/PineTree_2', 'nature/PineTree_3', 'nature/PineTree_4',
  'nature/Willow_1', 'nature/Willow_2',
];
const TREES_AUTUMN = ['nature/CommonTree_Autumn_2', 'nature/CommonTree_Autumn_4', 'nature/BirchTree_Autumn_3'];
const DEAD_TREES = ['nature/CommonTree_Dead_1', 'nature/BirchTree_Dead_2'];
const BUSHES = ['nature/Bush_1', 'nature/Bush_2', 'nature/BushBerries_1', 'nature/BushBerries_2'];
const ROCKS = [
  'nature/Rock_1', 'nature/Rock_2', 'nature/Rock_3', 'nature/Rock_4',
  'nature/Rock_5', 'nature/Rock_6', 'nature/Rock_7',
  'nature/Rock_Moss_1', 'nature/Rock_Moss_2', 'nature/Rock_Moss_3',
];
const SMALL_ROCKS = ['nature/Rock_1', 'nature/Rock_2', 'nature/Rock_5', 'nature/Rock_Moss_4', 'nature/Rock_Moss_5'];
const FLOWERS = ['nature/Flowers', 'nature/Plant_1', 'nature/Plant_2', 'nature/Plant_3', 'nature/Plant_4', 'nature/Plant_5'];
const GROUND = ['nature/Grass', 'nature/Grass_2', 'nature/Grass_Short'];
const DETAIL = ['nature/TreeStump', 'nature/TreeStump_Moss', 'nature/WoodLog', 'nature/WoodLog_Moss'];
const LILYPAD = ['nature/Lilypad'];

const pick = <T>(arr: T[], r: number): T => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

function excluded(x: number, z: number, opts: ScatterOptions): boolean {
  for (const e of opts.exclusions) {
    const dx = x - e.x, dz = z - e.z;
    if (dx * dx + dz * dz < e.radius * e.radius) return true;
  }
  return false;
}

const _obj = new THREE.Object3D();

function makeMatrix(x: number, y: number, z: number, scale: number, yaw: number, tiltX = 0, tiltZ = 0): THREE.Matrix4 {
  _obj.position.set(x, y - 0.08, z);
  _obj.rotation.set(tiltX, yaw, tiltZ);
  _obj.scale.setScalar(scale);
  _obj.updateMatrix();
  return _obj.matrix.clone();
}

/**
 * Scatter vegetation for one chunk. Deterministic for a given seed.
 */
export function scatterChunk(
  cx: number,
  cz: number,
  hf: HeightField,
  opts: ScatterOptions
): ScatterMap {
  const out: ScatterMap = new Map();
  const push = (id: string, m: THREE.Matrix4) => {
    let list = out.get(id);
    if (!list) out.set(id, (list = []));
    list.push(m);
  };

  const originX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
  const originZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
  const cell = 5.5;
  const steps = Math.floor(CHUNK_SIZE / cell);

  for (let gz = 0; gz < steps; gz++) {
    for (let gx = 0; gx < steps; gx++) {
      const seedBase = hash2(cx * 131 + gx, cz * 137 + gz);
      const rng = makeRng(((cx & 0xffff) << 16) ^ ((cz & 0xffff) << 4) ^ (gx * 73856093) ^ (gz * 19349663));
      if (seedBase > 0.62 * opts.density + 0.18) continue; // sparse cells

      const x = originX + (gx + rng()) * cell;
      const z = originZ + (gz + rng()) * cell;
      if (!hf.inBounds(x, z)) continue;

      const pathF = hf.pathFactorAt(x, z);
      if (pathF > 0.32) continue;
      if (excluded(x, z, opts)) continue;

      const h = hf.heightAt(x, z);
      const slope = hf.slopeAt(x, z);
      const water = hf.waterAt(x, z);

      // water plants
      if (water && h < water.level - 0.15) {
        if (water.kind === 'lake' && rng() < 0.10 * opts.density) {
          push(pick(LILYPAD, rng()), makeMatrix(x, water.level + 0.03, z, 0.7 + rng() * 0.7, rng() * Math.PI * 2));
        }
        continue;
      }
      if (water && h < water.level + 0.25) continue; // keep banks clear

      const biome = hf.biomeAt(x, z);
      const r = rng();
      const yaw = rng() * Math.PI * 2;
      const tilt = slope * 0.5;

      // POI special: flower meadow
      const inMeadow = Math.hypot(x - 40, z - 360) < 78;

      let modelId: string | null = null;
      let scale = 1;

      if (inMeadow) {
        if (r < 0.62) {
          modelId = pick(FLOWERS, rng());
          scale = 0.9 + rng() * 1.3;
        } else if (r < 0.7) {
          modelId = pick(GROUND, rng());
          scale = 0.8 + rng() * 0.8;
        } else if (r < 0.74 && slope < 0.4) {
          modelId = pick(BUSHES, rng());
          scale = 0.7 + rng() * 0.6;
        } else if (r < 0.76) {
          modelId = pick(SMALL_ROCKS, rng());
          scale = 0.5 + rng() * 0.8;
        }
      } else {
        switch (biome) {
          case 'forest': {
            if (r < 0.44 * opts.density + 0.14) {
              const autumn = rng() < 0.14;
              modelId = autumn ? pick(TREES_AUTUMN, rng()) : pick(TREES_FOREST, rng());
              scale = 0.75 + rng() * 0.85;
            } else if (r < 0.60) {
              modelId = pick(BUSHES, rng());
              scale = 0.7 + rng() * 0.8;
            } else if (r < 0.68) {
              modelId = pick(FLOWERS, rng());
              scale = 0.7 + rng() * 0.9;
            } else if (r < 0.74) {
              modelId = pick(ROCKS, rng());
              scale = 0.5 + rng() * 1.4;
            } else if (r < 0.79) {
              modelId = pick(DETAIL, rng());
              scale = 0.8 + rng() * 0.7;
            } else if (r < 0.86) {
              modelId = pick(GROUND, rng());
              scale = 0.8 + rng() * 0.9;
            }
            break;
          }
          case 'meadow': {
            if (r < 0.045 * opts.density) {
              modelId = rng() < 0.7 ? pick(TREES_FOREST, rng()) : pick(TREES_AUTUMN, rng());
              scale = 0.8 + rng() * 0.9;
            } else if (r < 0.17) {
              modelId = pick(BUSHES, rng());
              scale = 0.6 + rng() * 0.7;
            } else if (r < 0.40) {
              modelId = pick(FLOWERS, rng());
              scale = 0.7 + rng() * 1.0;
            } else if (r < 0.58) {
              modelId = pick(GROUND, rng());
              scale = 0.8 + rng() * 1.0;
            } else if (r < 0.64) {
              modelId = pick(SMALL_ROCKS, rng());
              scale = 0.4 + rng() * 0.8;
            }
            break;
          }
          case 'alpine': {
            if (r < 0.10 * opts.density) {
              modelId = pick(['nature/PineTree_2', 'nature/PineTree_3', 'nature/PineTree_5'], rng());
              scale = 0.6 + rng() * 0.6;
            } else if (r < 0.38) {
              modelId = pick(ROCKS, rng());
              scale = 0.6 + rng() * 1.6;
            } else if (r < 0.50) {
              modelId = pick(GROUND, rng());
              scale = 0.7 + rng() * 0.7;
            } else if (r < 0.56) {
              modelId = pick(BUSHES, rng());
              scale = 0.5 + rng() * 0.5;
            }
            break;
          }
          case 'rock': {
            if (r < 0.42) {
              modelId = pick(ROCKS, rng());
              scale = 0.7 + rng() * 2.0;
            } else if (r < 0.5) {
              modelId = pick(SMALL_ROCKS, rng());
              scale = 0.5 + rng() * 1.0;
            }
            break;
          }
          case 'snow': {
            if (r < 0.22) {
              modelId = pick(ROCKS, rng());
              scale = 0.6 + rng() * 1.4;
            } else if (r < 0.26) {
              modelId = pick(DEAD_TREES, rng());
              scale = 0.7 + rng() * 0.6;
            }
            break;
          }
          case 'shore': {
            if (r < 0.10) {
              modelId = pick(['nature/Willow_1', 'nature/Willow_3'], rng());
              scale = 0.7 + rng() * 0.6;
            } else if (r < 0.34) {
              modelId = pick(FLOWERS, rng());
              scale = 0.7 + rng() * 0.9;
            } else if (r < 0.44) {
              modelId = pick(GROUND, rng());
              scale = 0.8 + rng() * 0.9;
            } else if (r < 0.52) {
              modelId = pick(SMALL_ROCKS, rng());
              scale = 0.4 + rng() * 0.9;
            }
            break;
          }
        }
      }

      if (!modelId) continue;
      push(modelId, makeMatrix(x, h, z, scale, yaw, (rng() - 0.5) * tilt, (rng() - 0.5) * tilt));
    }
  }

  return out;
}

/* --------------------------------------------------------------- grass ------ */

const GRASS_MODELS = ['nature/Grass', 'nature/Grass_2', 'nature/Grass_Short', 'nature/Flowers', 'nature/Plant_1'];

/**
 * Dense near-field ground cover, rebuilt as the player moves.
 * Returns model → matrices for a circular area around (px, pz).
 */
export function scatterGrass(px: number, pz: number, hf: HeightField, density: number, radius = 46): ScatterMap {
  const out: ScatterMap = new Map();
  const cell = 2.6;
  const rCells = Math.ceil(radius / cell);
  const cxCell = Math.floor(px / cell);
  const czCell = Math.floor(pz / cell);

  for (let gz = -rCells; gz <= rCells; gz++) {
    for (let gx = -rCells; gx <= rCells; gx++) {
      const ccx = cxCell + gx;
      const ccz = czCell + gz;
      const x = ccx * cell;
      const z = ccz * cell;
      const dx = x - px, dz = z - pz;
      if (dx * dx + dz * dz > radius * radius) continue;
      const rng = makeRng((ccx * 73856093) ^ (ccz * 19349663) ^ 0x9e37);
      const jx = x + (rng() - 0.5) * cell;
      const jz = z + (rng() - 0.5) * cell;
      if (!hf.inBounds(jx, jz)) continue;
      if (hf.pathFactorAt(jx, jz) > 0.45) continue;
      const h = hf.heightAt(jx, jz);
      const water = hf.waterAt(jx, jz);
      if (water && h < water.level) continue;
      if (hf.slopeAt(jx, jz) > 0.5) continue;
      const biome = hf.biomeAt(jx, jz);
      if (biome === 'snow' || biome === 'rock') continue;
      const chance = (biome === 'forest' ? 0.24 : biome === 'meadow' ? 0.4 : 0.16) * density;
      if (rng() > chance) continue;

      const id = GRASS_MODELS[Math.floor(rng() * GRASS_MODELS.length)];
      const scale = 0.55 + rng() * 0.85;
      _obj.position.set(jx, h - 0.05, jz);
      _obj.rotation.set(0, rng() * Math.PI * 2, 0);
      _obj.scale.set(scale, scale * (0.8 + rng() * 0.5), scale);
      _obj.updateMatrix();
      let list = out.get(id);
      if (!list) out.set(id, (list = []));
      list.push(_obj.matrix.clone());
    }
  }
  return out;
}
