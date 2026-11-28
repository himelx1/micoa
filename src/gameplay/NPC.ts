/**
 * Lightweight NPC system: villagers wander their settlement with distinct
 * schedules, sit on benches, wave, and idle — with distance-based LOD so
 * only nearby NPCs run full behaviour + animation.
 */
import * as THREE from 'three';
import type { HeightField } from '../world/HeightField';
import type { Structures, Interactable } from '../world/Structures';
import type { AssetManager } from '../assets/AssetManager';
import { CharacterRig } from './CharacterRig';
import { makeRng, clamp } from '../core/utils';
import { POIS } from '../world/WorldData';

interface NpcDef {
  characterId: string;
  poiId: string;
  seed: number;
}

type NpcState = 'idle' | 'walk' | 'sit' | 'gesture';

interface Npc {
  def: NpcDef;
  root: THREE.Object3D;
  rig: CharacterRig;
  state: NpcState;
  stateTimer: number;
  target: THREE.Vector3;
  yaw: number;
  speed: number;
  bench: Interactable | null;
  homeRadius: number;
  poiCenter: THREE.Vector3;
  visible: boolean;
  lodLevel: 0 | 1 | 2; // 0 full, 1 reduced, 2 frozen
  updateAccum: number;
}

const CHARACTERS = [
  'characters/Knight',
  'characters/Mage',
  'characters/Barbarian',
  'characters/Rogue_Hooded',
  'characters/Rogue',
];

export class NPCManager {
  private npcs: Npc[] = [];
  private group = new THREE.Group();
  private rng = makeRng(77001);

  constructor(
    private scene: THREE.Scene,
    private hf: HeightField,
    private structures: Structures,
    private assets: AssetManager
  ) {
    this.group.name = 'npcs';
    scene.add(this.group);
  }

  spawnAll(): void {
    const counts: Record<string, number> = {
      kimorea: 7,
      aelmond: 11,
      temple: 3,
      stonecrest: 3,
      ruins: 1,
      shrine1: 1,
      shrine2: 1,
      overlook: 1,
    };
    let seed = 1;
    for (const [poiId, count] of Object.entries(counts)) {
      const poi = POIS.find((p) => p.id === poiId);
      if (!poi) continue;
      for (let i = 0; i < count; i++) {
        this.spawnOne(poiId, poi.x, poi.z, poi.flattenRadius * 0.75, seed++);
      }
    }
  }

  private spawnOne(poiId: string, cx: number, cz: number, radius: number, seed: number): void {
    const rng = makeRng(seed * 977 + 13);
    const characterId = CHARACTERS[Math.floor(rng() * CHARACTERS.length)];
    if (!this.assets.has(characterId)) return;

    const root = this.assets.cloneCharacter(characterId);
    const gltf = this.assets.gltf(characterId);
    const rig = new CharacterRig(root, gltf.animations ?? [], {});

    // random spawn point near the POI centre, on dry ground
    let x = cx, z = cz;
    for (let tries = 0; tries < 12; tries++) {
      const a = rng() * Math.PI * 2;
      const r = 6 + rng() * (radius - 6);
      const px = cx + Math.cos(a) * r;
      const pz = cz + Math.sin(a) * r;
      const h = this.hf.heightAt(px, pz);
      const w = this.hf.waterAt(px, pz);
      if (w && h < w.level) continue;
      if (this.hf.pathFactorAt(px, pz) > 0.7) continue;
      x = px; z = pz;
      break;
    }

    const y = this.hf.heightAt(x, z);
    root.position.set(x, y, z);
    root.rotation.y = rng() * Math.PI * 2;
    this.group.add(root);

    const npc: Npc = {
      def: { characterId, poiId, seed },
      root,
      rig,
      state: 'idle',
      stateTimer: 1 + rng() * 4,
      target: new THREE.Vector3(x, y, z),
      yaw: root.rotation.y,
      speed: 1.1 + rng() * 0.5,
      bench: null,
      homeRadius: radius,
      poiCenter: new THREE.Vector3(cx, this.hf.heightAt(cx, cz), cz),
      visible: true,
      lodLevel: 0,
      updateAccum: 0,
    };
    this.npcs.push(npc);
    rig.setLocomotion(0, false);
  }

  private pickTarget(npc: Npc): void {
    const rng = makeRng((npc.def.seed * 31 + Math.floor(performance.now() / 1000)) | 0);
    // sometimes head for a bench
    if (rng() < 0.22) {
      const benches = this.structures.interactables.filter(
        (i) => i.kind === 'bench' && Math.hypot(i.x - npc.poiCenter.x, i.z - npc.poiCenter.z) < npc.homeRadius + 25
      );
      if (benches.length) {
        const b = benches[Math.floor(rng() * benches.length)];
        npc.target.set(b.x, this.hf.heightAt(b.x, b.z), b.z);
        npc.bench = b;
        return;
      }
    }
    npc.bench = null;
    const a = rng() * Math.PI * 2;
    const r = 5 + rng() * npc.homeRadius;
    const x = npc.poiCenter.x + Math.cos(a) * r;
    const z = npc.poiCenter.z + Math.sin(a) * r;
    const h = this.hf.heightAt(x, z);
    const w = this.hf.waterAt(x, z);
    if (w && h < w.level) {
      npc.stateTimer = 0.5; // retry soon
      return;
    }
    npc.target.set(x, h, z);
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    for (const npc of this.npcs) {
      const dist = npc.root.position.distanceTo(playerPos);

      // --- LOD ---
      if (dist > 170) {
        if (npc.visible) {
          npc.root.visible = false;
          npc.visible = false;
        }
        continue;
      }
      if (!npc.visible) {
        npc.root.visible = true;
        npc.visible = true;
      }
      npc.lodLevel = dist < 55 ? 0 : dist < 110 ? 1 : 2;
      if (npc.lodLevel === 2) {
        // frozen: no AI, no animation
        continue;
      }
      const animDt = npc.lodLevel === 1 ? dt * 0.5 : dt;
      const aiDt = npc.lodLevel === 1 ? dt * 0.5 : dt;

      // --- state machine ---
      npc.stateTimer -= aiDt;
      switch (npc.state) {
        case 'idle': {
          if (npc.stateTimer <= 0) {
            if (this.rng() < 0.3) {
              npc.state = 'gesture';
              npc.stateTimer = 2.2;
              npc.rig.gesture(this.rng() < 0.5 ? 'Waving' : 'Cheering');
            } else {
              this.pickTarget(npc);
              npc.state = 'walk';
            }
          }
          break;
        }
        case 'walk': {
          const dx = npc.target.x - npc.root.position.x;
          const dz = npc.target.z - npc.root.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.6) {
            if (npc.bench) {
              npc.state = 'sit';
              npc.stateTimer = 6 + this.rng() * 9;
              npc.root.position.set(
                npc.bench.x - Math.sin(npc.bench.yaw) * 0.1,
                this.hf.heightAt(npc.bench.x, npc.bench.z) + 0.02,
                npc.bench.z - Math.cos(npc.bench.yaw) * 0.1
              );
              npc.yaw = npc.bench.yaw;
              npc.rig.sit(true);
            } else {
              npc.state = 'idle';
              npc.stateTimer = 2 + this.rng() * 5;
              npc.rig.setLocomotion(0, false);
            }
            break;
          }
          const step = npc.speed * aiDt;
          const nx = npc.root.position.x + (dx / d) * step;
          const nz = npc.root.position.z + (dz / d) * step;
          const h = this.hf.heightAt(nx, nz);
          const w = this.hf.waterAt(nx, nz);
          const blocked = (w && h < w.level - 0.1) || this.blockedByStructure(nx, nz);
          if (blocked) {
            npc.stateTimer = 0;
            npc.state = 'idle';
            npc.rig.setLocomotion(0, false);
            break;
          }
          npc.root.position.set(nx, h, nz);
          const targetYaw = Math.atan2(dx, dz);
          npc.yaw = dampAngle(npc.yaw, targetYaw, 8, aiDt);
          npc.root.rotation.y = npc.yaw;
          npc.rig.setLocomotion(clamp(npc.speed / 5, 0, 1), true);
          break;
        }
        case 'sit': {
          if (npc.stateTimer <= 0) {
            npc.rig.sit(false);
            npc.state = 'idle';
            npc.stateTimer = 1.5;
            npc.bench = null;
          }
          break;
        }
        case 'gesture': {
          if (npc.stateTimer <= 0) {
            npc.state = 'idle';
            npc.stateTimer = 1 + this.rng() * 3;
          }
          break;
        }
      }

      npc.rig.update(animDt);
    }
  }

  private blockedByStructure(x: number, z: number): boolean {
    const boxes = this.structures.queryColliders(x - 0.4, x + 0.4, z - 0.4, z + 0.4, []);
    const h = this.hf.heightAt(x, z);
    for (const b of boxes) {
      if (h < b.maxY - 0.5 && b.maxY > h + 0.8) return true;
    }
    return false;
  }

  dispose(): void {
    for (const npc of this.npcs) {
      npc.rig.dispose();
      this.group.remove(npc.root);
    }
    this.npcs = [];
  }
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}
