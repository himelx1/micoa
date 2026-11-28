/**
 * Wildlife system: deer, rabbits, foxes, wolves, boars, squirrels, birds,
 * bees, fish and (procedural) butterflies.
 *
 * Species spawn around the player by biome, run lightweight behaviours
 * (idle/graze/wander/flee/fly/swim), and drop to reduced update rates or
 * freeze with distance. Static models (birds, squirrel, bee) animate via
 * simple procedural motion instead of clips.
 */
import * as THREE from 'three';
import type { HeightField } from '../world/HeightField';
import type { AssetManager } from '../assets/AssetManager';
import { makeRng, clamp } from '../core/utils';

type Behavior = 'grazer' | 'hopper' | 'predator' | 'flier' | 'swimmer' | 'buzzer';

interface SpeciesDef {
  id: string;
  modelId: string;
  behavior: Behavior;
  count: number;
  spawnRadius: [number, number];
  speed: { walk: number; flee: number };
  fleeDistance: number;
  biomes: string[];
  scale?: number;
  hopHeight?: number;
  /** static model → no clips, procedural motion */
  static?: boolean;
}

const SPECIES: SpeciesDef[] = [
  { id: 'deer', modelId: 'animals/Deer', behavior: 'grazer', count: 6, spawnRadius: [40, 130], speed: { walk: 1.4, flee: 6.5 }, fleeDistance: 14, biomes: ['meadow', 'forest', 'alpine'], scale: 0.42 },
  { id: 'stag', modelId: 'animals/Stag', behavior: 'grazer', count: 3, spawnRadius: [60, 140], speed: { walk: 1.3, flee: 7 }, fleeDistance: 16, biomes: ['meadow', 'forest', 'alpine'], scale: 0.4 },
  { id: 'rabbit', modelId: 'animals/rabbit', behavior: 'hopper', count: 8, spawnRadius: [25, 100], speed: { walk: 1.6, flee: 5.5 }, fleeDistance: 9, biomes: ['meadow', 'forest'], scale: 0.12, hopHeight: 0.16 },
  { id: 'fox', modelId: 'animals/Fox', behavior: 'predator', count: 4, spawnRadius: [45, 130], speed: { walk: 1.7, flee: 5.5 }, fleeDistance: 11, biomes: ['forest', 'meadow'], scale: 0.22 },
  { id: 'wolf', modelId: 'animals/Wolf', behavior: 'predator', count: 3, spawnRadius: [70, 150], speed: { walk: 1.8, flee: 6 }, fleeDistance: 13, biomes: ['forest', 'alpine'], scale: 0.24 },
  { id: 'boar', modelId: 'animals/boar', behavior: 'predator', count: 3, spawnRadius: [50, 130], speed: { walk: 1.5, flee: 5 }, fleeDistance: 10, biomes: ['forest'], scale: 0.5 },
  { id: 'squirrel', modelId: 'animals/squirrel', behavior: 'hopper', count: 6, spawnRadius: [25, 90], speed: { walk: 2.2, flee: 6 }, fleeDistance: 7, biomes: ['forest'], static: true, scale: 0.0031, hopHeight: 0.1 },
  { id: 'bluebird', modelId: 'animals/bluebird', behavior: 'flier', count: 5, spawnRadius: [30, 120], speed: { walk: 4, flee: 7 }, fleeDistance: 8, biomes: ['meadow', 'forest', 'shore'], static: true, scale: 0.18 },
  { id: 'swallow', modelId: 'animals/swallow', behavior: 'flier', count: 5, spawnRadius: [30, 130], speed: { walk: 5, flee: 8 }, fleeDistance: 8, biomes: ['meadow', 'forest', 'alpine'], static: true, scale: 0.15 },
  { id: 'bee', modelId: 'animals/bee', behavior: 'buzzer', count: 6, spawnRadius: [15, 60], speed: { walk: 1.6, flee: 4 }, fleeDistance: 5, biomes: ['meadow', 'forest'], static: true, scale: 0.1 },
  { id: 'fish1', modelId: 'animals/Fish1', behavior: 'swimmer', count: 5, spawnRadius: [20, 120], speed: { walk: 1.6, flee: 3 }, fleeDistance: 4, biomes: ['meadow', 'shore'], scale: 0.1 },
  { id: 'fish2', modelId: 'animals/Fish2', behavior: 'swimmer', count: 4, spawnRadius: [20, 120], speed: { walk: 1.8, flee: 3 }, fleeDistance: 4, biomes: ['meadow', 'shore'], scale: 0.1 },
  { id: 'butterfly', modelId: '', behavior: 'buzzer', count: 8, spawnRadius: [12, 55], speed: { walk: 1.1, flee: 3 }, fleeDistance: 4, biomes: ['meadow', 'forest'], static: true },
];

interface Agent {
  species: SpeciesDef;
  root: THREE.Object3D;
  state: 'idle' | 'move' | 'flee' | 'fly' | 'swim';
  timer: number;
  target: THREE.Vector3;
  yaw: number;
  speedPhase: number;
  clips: { idle?: THREE.AnimationAction; move?: THREE.AnimationAction };
  mixer?: THREE.AnimationMixer;
  baseY: number;
  flyCenter: THREE.Vector3;
  flyAngle: number;
  flyRadius: number;
  lod: 0 | 1 | 2;
  visible: boolean;
  bob: number;
}

export class WildlifeManager {
  private agents: Agent[] = [];
  private group = new THREE.Group();
  private rng = makeRng(515151);
  private butterflyProto: THREE.Group | null = null;
  private desiredCounts = new Map<string, number>();

  constructor(
    private scene: THREE.Scene,
    private hf: HeightField,
    private assets: AssetManager
  ) {
    this.group.name = 'wildlife';
    scene.add(this.group);
  }

  private makeButterfly(): THREE.Group {
    if (this.butterflyProto) return this.butterflyProto.clone(true);
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2c2118, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.14, 3, 6), bodyMat);
    body.rotation.z = Math.PI / 2;
    g.add(body);
    const wingGeo = new THREE.CircleGeometry(0.16, 10);
    wingGeo.translate(0.09, 0, 0);
    const colors = [0xff9d5c, 0xffe08a, 0xff7ab0, 0x9ad8ff];
    const wingMat = new THREE.MeshStandardMaterial({
      color: colors[Math.floor(Math.random() * colors.length)],
      roughness: 0.7,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    const left = new THREE.Mesh(wingGeo, wingMat);
    left.rotation.x = -Math.PI / 2;
    left.name = 'wingL';
    const right = new THREE.Mesh(wingGeo, wingMat);
    right.rotation.x = -Math.PI / 2;
    right.rotation.y = Math.PI;
    right.name = 'wingR';
    g.add(left, right);
    g.scale.setScalar(1);
    this.butterflyProto = g;
    return g.clone(true);
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    this.maintainSpawns(playerPos);

    for (const a of this.agents) {
      const dist = a.root.position.distanceTo(playerPos);
      if (dist > 175) {
        if (a.visible) { a.root.visible = false; a.visible = false; }
        continue;
      }
      if (!a.visible) { a.root.visible = true; a.visible = true; }
      a.lod = dist < 50 ? 0 : dist < 100 ? 1 : 2;
      if (a.lod === 2) continue;
      const step = a.lod === 1 ? dt * 0.5 : dt;

      this.think(a, step, playerPos, dist);
      this.animate(a, step, dist);
    }
  }

  private maintainSpawns(playerPos: THREE.Vector3): void {
    for (const sp of SPECIES) {
      if (!sp.static && !this.assets.has(sp.modelId)) continue;
      // despawn too far
      for (let i = this.agents.length - 1; i >= 0; i--) {
        const a = this.agents[i];
        if (a.species.id !== sp.id) continue;
        if (a.root.position.distanceTo(playerPos) > 185) this.remove(i);
      }
      let alive = 0;
      for (const a of this.agents) if (a.species.id === sp.id) alive++;
      let budget = 2;
      while (alive < sp.count && budget-- > 0) {
        if (this.spawnOne(sp, playerPos)) alive++;
      }
    }
  }

  private spawnOne(sp: SpeciesDef, playerPos: THREE.Vector3): boolean {
    if (this.agents.length > 46) return false;
    const rng = this.rng;
    const [rMin, rMax] = sp.spawnRadius;
    const angle = rng() * Math.PI * 2;
    const r = rMin + rng() * (rMax - rMin);
    const x = playerPos.x + Math.cos(angle) * r;
    const z = playerPos.z + Math.sin(angle) * r;
    if (!this.hf.inBounds(x, z)) return false;

    const biome = this.hf.biomeAt(x, z);
    if (!sp.biomes.includes(biome)) return false;

    let root: THREE.Object3D;
    let mixer: THREE.AnimationMixer | undefined;
    const clips: Agent['clips'] = {};

    if (sp.id === 'butterfly') {
      root = this.makeButterfly();
      root.position.set(x, this.hf.heightAt(x, z) + 1 + rng() * 1.4, z);
    } else if (sp.static) {
      root = this.assets.cloneCharacter(sp.modelId);
      const h = this.hf.heightAt(x, z);
      root.position.set(x, h + (sp.behavior === 'flier' ? 6 + rng() * 8 : 0.1), z);
    } else {
      root = this.assets.cloneCharacter(sp.modelId);
      const h = this.hf.heightAt(x, z);
      root.position.set(x, h, z);
      const gltf = this.assets.gltf(sp.modelId);
      if (gltf.animations && gltf.animations.length) {
        mixer = new THREE.AnimationMixer(root);
        const find = (re: RegExp) => {
          const clip = gltf.animations!.find((c) => re.test(c.name));
          if (!clip) return undefined;
          const act = mixer!.clipAction(clip);
          act.play();
          act.setEffectiveWeight(0);
          return act;
        };
        clips.idle = find(/idle/i);
        clips.move = find(/walk|gallop|run|hop/i);
        clips.idle?.setEffectiveWeight(1);
      }
    }

    root.scale.setScalar((sp.scale ?? 1) * (0.9 + rng() * 0.25));
    root.rotation.y = rng() * Math.PI * 2;
    this.group.add(root);

    const agent: Agent = {
      species: sp,
      root,
      state: sp.behavior === 'flier' ? 'fly' : sp.behavior === 'swimmer' ? 'swim' : 'idle',
      timer: 1 + rng() * 4,
      target: root.position.clone(),
      yaw: root.rotation.y,
      speedPhase: rng() * Math.PI * 2,
      clips,
      mixer,
      baseY: root.position.y,
      flyCenter: root.position.clone(),
      flyAngle: rng() * Math.PI * 2,
      flyRadius: 8 + rng() * 18,
      lod: 0,
      visible: true,
      bob: rng() * Math.PI * 2,
    };
    this.agents.push(agent);
    return true;
  }

  private remove(index: number): void {
    const a = this.agents[index];
    a.mixer?.stopAllAction();
    this.group.remove(a.root);
    this.agents.splice(index, 1);
  }

  private think(a: Agent, dt: number, playerPos: THREE.Vector3, distToPlayer: number): void {
    const sp = a.species;
    a.timer -= dt;

    // flee impulse
    if (
      (sp.behavior === 'grazer' || sp.behavior === 'hopper') &&
      distToPlayer < sp.fleeDistance &&
      a.state !== 'flee'
    ) {
      a.state = 'flee';
      a.timer = 2.4;
    }

    switch (a.state) {
      case 'idle': {
        if (a.timer <= 0) {
          if (this.rng() < 0.7) {
            // pick a wander target
            const ang = this.rng() * Math.PI * 2;
            const d = 6 + this.rng() * 16;
            a.target.set(
              a.root.position.x + Math.cos(ang) * d,
              0,
              a.root.position.z + Math.sin(ang) * d
            );
            a.state = 'move';
          } else {
            a.timer = 2 + this.rng() * 5;
          }
        }
        break;
      }
      case 'move': {
        const dx = a.target.x - a.root.position.x;
        const dz = a.target.z - a.root.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5 || a.timer < -14) {
          a.state = 'idle';
          a.timer = 2 + this.rng() * 6;
          break;
        }
        const step = sp.speed.walk * dt;
        const nx = a.root.position.x + (dx / d) * step;
        const nz = a.root.position.z + (dz / d) * step;
        const h = this.hf.heightAt(nx, nz);
        const w = this.hf.waterAt(nx, nz);
        if (w && h < w.level - 0.2) {
          a.state = 'idle';
          a.timer = 1;
          break;
        }
        a.root.position.x = nx;
        a.root.position.z = nz;
        a.root.position.y = h;
        a.yaw = dampAngle(a.yaw, Math.atan2(dx, dz), 6, dt);
        a.root.rotation.y = a.yaw;
        break;
      }
      case 'flee': {
        const away = a.root.position.clone().sub(playerPos);
        away.y = 0;
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        away.normalize();
        const step = sp.speed.flee * dt;
        const nx = a.root.position.x + away.x * step;
        const nz = a.root.position.z + away.z * step;
        const h = this.hf.heightAt(nx, nz);
        const w = this.hf.waterAt(nx, nz);
        if (this.hf.inBounds(nx, nz) && !(w && h < w.level - 0.2)) {
          a.root.position.set(nx, h, nz);
          a.yaw = dampAngle(a.yaw, Math.atan2(away.x, away.z), 10, dt);
          a.root.rotation.y = a.yaw;
        }
        if (a.timer <= 0 || distToPlayer > sp.fleeDistance * 2.4) {
          a.state = 'idle';
          a.timer = 2 + this.rng() * 3;
        }
        break;
      }
      case 'fly': {
        a.flyAngle += dt * (0.25 + (a.speedPhase % 1) * 0.2);
        const cx = a.flyCenter.x + Math.cos(a.flyAngle) * a.flyRadius;
        const cz = a.flyCenter.z + Math.sin(a.flyAngle) * a.flyRadius;
        const ground = this.hf.heightAt(cx, cz);
        const targetY = Math.max(a.baseY, ground + 5) + Math.sin(a.flyAngle * 3 + a.bob) * 1.5;
        a.root.position.x += (cx - a.root.position.x) * Math.min(1, dt * 2);
        a.root.position.z += (cz - a.root.position.z) * Math.min(1, dt * 2);
        a.root.position.y += (targetY - a.root.position.y) * Math.min(1, dt * 2);
        const heading = a.flyAngle + Math.PI / 2;
        a.root.rotation.y = dampAngle(a.root.rotation.y, heading, 4, dt);
        // bank into the turn
        a.root.rotation.z = THREE.MathUtils.clamp(-0.35, -0.35, 0.35);
        // keep the flock near the player: drift center
        if (a.root.position.distanceTo(playerPos) > 130) {
          a.flyCenter.copy(playerPos);
        }
        break;
      }
      case 'swim': {
        a.flyAngle += dt * 0.5;
        const lakes = this.nearLake(a.root.position);
        if (lakes) {
          const cx = lakes.x + Math.cos(a.flyAngle) * lakes.radius * 0.6;
          const cz = lakes.z + Math.sin(a.flyAngle) * lakes.radius * 0.6;
          a.root.position.x += (cx - a.root.position.x) * Math.min(1, dt * 1.5);
          a.root.position.z += (cz - a.root.position.z) * Math.min(1, dt * 1.5);
          a.root.position.y = lakes.level - 0.5 + Math.sin(a.flyAngle * 4) * 0.3;
          a.root.rotation.y = a.flyAngle + Math.PI / 2;
          a.root.rotation.x = Math.sin(a.flyAngle * 4) * 0.15;
        }
        break;
      }
    }
  }

  private nearLake(p: THREE.Vector3): { x: number; z: number; radius: number; level: number } | null {
    // cheap: reuse waterAt sample
    const w = this.hf.waterAt(p.x, p.z);
    if (w && w.kind === 'lake') {
      // find matching lake data lazily
      const lake = LAKE_LOOKUP.get(w.id);
      if (lake) return lake;
    }
    return null;
  }

  private animate(a: Agent, dt: number, distToPlayer: number): void {
    if (a.mixer && a.lod < 2) {
      const isMoving = a.state === 'move' || a.state === 'flee';
      const targetMove = isMoving ? 1 : 0;
      const wMove = a.clips.move?.getEffectiveWeight() ?? 0;
      const next = wMove + (targetMove - wMove) * Math.min(1, dt * 8);
      if (a.clips.move) a.clips.move.setEffectiveWeight(next);
      if (a.clips.idle) a.clips.idle.setEffectiveWeight(1 - next);
      a.mixer.update(dt);
    }

    // procedural motion for static / butterfly models
    if (a.species.id === 'butterfly') {
      a.bob += dt * 9;
      const flap = Math.sin(a.bob) * 0.9;
      const wl = a.root.getObjectByName('wingL');
      const wr = a.root.getObjectByName('wingR');
      if (wl) wl.rotation.y = flap * 0.7;
      if (wr) wr.rotation.y = Math.PI - flap * 0.7;
      a.root.position.y += Math.sin(a.bob * 0.5) * dt * 0.4;
      a.root.rotation.y += Math.sin(a.bob * 0.23) * dt;
      return;
    }
    if (a.species.static) {
      if (a.species.behavior === 'flier') {
        // subtle wing-bob while gliding
        a.bob += dt * 6;
        a.root.position.y += Math.sin(a.bob) * dt * 0.5;
        a.root.rotation.x = Math.sin(a.bob * 0.5) * 0.08;
      } else if (a.species.behavior === 'buzzer') {
        a.bob += dt * 20;
        a.root.position.y = a.baseY + Math.sin(a.bob) * 0.12;
        a.root.position.x += Math.cos(a.bob * 0.7) * dt * 0.4;
        a.root.position.z += Math.sin(a.bob * 0.6) * dt * 0.4;
      } else if (a.state === 'move' || a.state === 'flee') {
        // hopping motion (rabbit/squirrel)
        a.bob += dt * 11;
        const hop = Math.abs(Math.sin(a.bob));
        const ground = this.hf.heightAt(a.root.position.x, a.root.position.z);
        a.root.position.y = ground + hop * (a.species.hopHeight ?? 0.12);
        a.root.rotation.x = -hop * 0.25;
      } else {
        const ground = this.hf.heightAt(a.root.position.x, a.root.position.z);
        a.root.position.y += (ground - a.root.position.y) * Math.min(1, dt * 6);
        a.root.rotation.x *= 0.9;
      }
      void distToPlayer;
    }
  }

  dispose(): void {
    for (let i = this.agents.length - 1; i >= 0; i--) this.remove(i);
  }
}

import { LAKES } from '../world/WorldData';
const LAKE_LOOKUP = new Map(LAKES.map((l) => [l.id, l]));

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

void clamp;
