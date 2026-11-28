/**
 * World structures: buildings, bridges, ruins, shrines + collision volumes
 * and interactable points (benches, ladders, shrines, campfires).
 *
 * Placement is fully deterministic from POI definitions, so vegetation can
 * reserve clearings and saves stay stable.
 *
 * Includes a handful of procedurally-built pieces (pagoda, torii, stone
 * lanterns, temple hall, broken columns, wooden ladder) to give the Mountain
 * Kingdom its European + Asian fantasy mix — the open asset packs don't ship
 * pagodas, so these are original geometry in the same flat-shaded style.
 */
import * as THREE from 'three';
import { POIS, PATHS, RIVERS, type PoiDef } from './WorldData';
import type { HeightField } from './HeightField';
import { makeRng, hash2 } from '../core/utils';

export interface Collider {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  minY: number; maxY: number;
}

export type InteractableKind = 'bench' | 'shrine' | 'ladder' | 'campfire' | 'viewpoint';

export interface Interactable {
  id: string;
  kind: InteractableKind;
  x: number; y: number; z: number;
  radius: number;
  yaw: number;
  label: string;
  /** ladder target: world position where the climb ends */
  climbTo?: { x: number; y: number; z: number };
}

export interface StructureInstance {
  id: string;
  modelId: string | null;      // null → procedural group
  group: THREE.Group;
  collider: Collider;
}

export interface Placement {
  modelId: string | null;
  build?: (hf: HeightField) => THREE.Group;
  x: number; z: number;
  yaw: number;
  scale?: number;
  /** override collider footprint radius (else derived from bbox) */
  colliderRadius?: number;
  colliderHeight?: number;
  noCollider?: boolean;
}

/* ======================================================== procedural pieces == */

function mat(color: number, rough = 0.85): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function cyl(rt: number, rb: number, h: number, seg: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Multi-tier pagoda with overhanging pyramid roofs. */
export function buildPagoda(levels = 4, seed = 7): THREE.Group {
  const g = new THREE.Group();
  const rng = makeRng(seed);
  const wood = mat(0x8a4b32);
  const plaster = mat(0xf0e2c8);
  const roof = mat(0x2f6f63, 0.7);
  const roofTrim = mat(0xd9b45c, 0.6);
  const gold = mat(0xe8c87a, 0.45);

  const base = 5.2;
  let y = 0;
  g.add(box(base + 1.4, 0.5, base + 1.4, mat(0x9a9186), 0, 0.25, 0));
  y = 0.5;

  for (let i = 0; i < levels; i++) {
    const w = base - i * 0.85;
    const bodyH = 2.1 - i * 0.12;
    g.add(box(w, bodyH, w, plaster, 0, y + bodyH / 2, 0));
    // corner pillars
    const half = w / 2 - 0.18;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        g.add(cyl(0.16, 0.18, bodyH, 6, wood, sx * half, y + bodyH / 2, sz * half));
      }
    }
    y += bodyH;
    // roof tier
    const roofH = 1.15;
    const roofW = w + 1.7;
    const r = new THREE.Mesh(new THREE.ConeGeometry(roofW * 0.72, roofH, 4, 1), roof);
    r.rotation.y = Math.PI / 4;
    r.position.set(0, y + roofH / 2 - 0.12, 0);
    r.scale.set(1, 1, 1);
    r.castShadow = r.receiveShadow = true;
    g.add(r);
    // eave trim
    const trim = box(roofW * 0.98, 0.14, roofW * 0.98, roofTrim, 0, y - 0.05, 0);
    trim.rotation.y = Math.PI / 4;
    trim.scale.set(1, 1, 1);
    g.add(trim);
    y += roofH - 0.25;
  }
  // finial
  g.add(cyl(0.05, 0.28, 1.6, 8, gold, 0, y + 0.8, 0));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), gold));
  (g.children[g.children.length - 1] as THREE.Mesh).position.set(0, y + 1.5, 0);
  void rng;
  return g;
}

/** Vermilion torii gate. */
export function buildTorii(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const red = mat(0xc4472e, 0.7);
  const dark = mat(0x3c2b23);
  const pillarH = 4.4;
  g.add(cyl(0.24, 0.3, pillarH, 10, red, -2.1, pillarH / 2, 0));
  g.add(cyl(0.24, 0.3, pillarH, 10, red, 2.1, pillarH / 2, 0));
  // top beam (kasagi) — slightly angled halves for a curved feel
  const topL = box(2.7, 0.34, 0.5, dark, -1.35, pillarH + 0.25, 0);
  topL.rotation.z = 0.06;
  const topR = box(2.7, 0.34, 0.5, dark, 1.35, pillarH + 0.25, 0);
  topR.rotation.z = -0.06;
  g.add(topL, topR);
  g.add(box(5.6, 0.3, 0.62, red, 0, pillarH + 0.5, 0));
  // second beam
  g.add(box(4.4, 0.26, 0.36, red, 0, pillarH - 0.75, 0));
  g.add(box(0.5, 0.9, 0.3, dark, 0, pillarH + 0.05, 0));
  g.scale.setScalar(scale);
  return g;
}

/** Stone lantern. */
export function buildStoneLantern(glow = false): THREE.Group {
  const g = new THREE.Group();
  const stone = mat(0x9d968a);
  const light = glow
    ? new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffd98a, emissiveIntensity: 1.4, roughness: 0.6 })
    : mat(0xcfc6b4);
  g.add(cyl(0.42, 0.55, 0.5, 6, stone, 0, 0.25, 0));
  g.add(cyl(0.16, 0.2, 1.4, 6, stone, 0, 1.2, 0));
  g.add(box(0.72, 0.6, 0.72, light, 0, 2.2, 0));
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.5, 4), stone);
  cap.rotation.y = Math.PI / 4;
  cap.position.y = 2.75;
  cap.castShadow = true;
  g.add(cap);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), stone));
  (g.children[g.children.length - 1] as THREE.Mesh).position.y = 3.1;
  return g;
}

/** Temple hall: columned base + double-tier hip roof. */
export function buildTempleHall(): THREE.Group {
  const g = new THREE.Group();
  const stoneBase = mat(0xa8a094);
  const wood = mat(0x7d3f2c);
  const plaster = mat(0xefe3cc);
  const roof = mat(0x35595f, 0.7);
  const gold = mat(0xe0b95e, 0.5);

  g.add(box(14, 1.0, 10, stoneBase, 0, 0.5, 0));
  g.add(box(12.4, 0.35, 8.6, mat(0x8f877b), 0, 1.15, 0));
  // main body
  g.add(box(10.5, 3.6, 7, plaster, 0, 3.1, 0));
  // columns
  for (let i = -2; i <= 2; i++) {
    g.add(cyl(0.24, 0.28, 3.6, 8, wood, i * 2.4, 3.1, 3.7));
    g.add(cyl(0.24, 0.28, 3.6, 8, wood, i * 2.4, 3.1, -3.7));
  }
  // doors
  g.add(box(2.2, 2.8, 0.2, mat(0x4a2c1e), 0, 2.6, 3.62));
  // tier 1 roof
  const r1 = new THREE.Mesh(new THREE.ConeGeometry(9.2, 2.4, 4), roof);
  r1.rotation.y = Math.PI / 4;
  r1.position.y = 6.2;
  r1.scale.set(1.25, 1, 0.95);
  r1.castShadow = true;
  g.add(r1);
  // upper body + tier 2
  g.add(box(4.6, 1.7, 3.4, plaster, 0, 7.6, 0));
  const r2 = new THREE.Mesh(new THREE.ConeGeometry(4.4, 1.9, 4), roof);
  r2.rotation.y = Math.PI / 4;
  r2.position.y = 9.2;
  r2.scale.set(1.2, 1, 1);
  r2.castShadow = true;
  g.add(r2);
  g.add(cyl(0.06, 0.3, 1.3, 8, gold, 0, 10.6, 0));
  return g;
}

/** Broken column + rubble for ruins. */
export function buildBrokenColumn(height = 3.4, seed = 3): THREE.Group {
  const g = new THREE.Group();
  const rng = makeRng(seed);
  const stone = mat(0xb0a894);
  const stone2 = mat(0x968e7c);
  g.add(cyl(0.75, 0.9, 0.5, 10, stone2, 0, 0.25, 0));
  const h = height * (0.55 + rng() * 0.45);
  const col = cyl(0.55, 0.62, h, 10, stone, 0, 0.5 + h / 2, 0);
  col.rotation.z = (rng() - 0.5) * 0.1;
  g.add(col);
  // jagged top chunk
  const top = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), stone);
  top.position.set((rng() - 0.5) * 0.3, 0.5 + h + 0.15, (rng() - 0.5) * 0.3);
  top.scale.set(1, 0.5, 1);
  top.rotation.set(rng(), rng(), rng());
  top.castShadow = true;
  g.add(top);
  // rubble
  for (let i = 0; i < 4; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + rng() * 0.3, 0), stone2);
    const a = rng() * Math.PI * 2;
    const r = 1.1 + rng() * 1.4;
    rock.position.set(Math.cos(a) * r, 0.15, Math.sin(a) * r);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true;
    g.add(rock);
  }
  return g;
}

/** Wooden ladder — also registers a climb zone. */
export function buildLadder(height = 4.5): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x6b4a2e);
  g.add(box(0.14, height, 0.14, wood, -0.4, height / 2, 0));
  g.add(box(0.14, height, 0.14, wood, 0.4, height / 2, 0));
  const rungs = Math.floor(height / 0.42);
  for (let i = 1; i <= rungs; i++) {
    g.add(box(0.9, 0.09, 0.1, wood, 0, i * 0.42, 0));
  }
  return g;
}

/** Small hillside shrine: platform, mini torii, offering box. */
export function buildShrine(): THREE.Group {
  const g = new THREE.Group();
  const stone = mat(0xa39a8b);
  const wood = mat(0x9c4433);
  const roofM = mat(0x3a5f58);
  g.add(box(3.2, 0.5, 2.6, stone, 0, 0.25, 0));
  g.add(box(2.2, 1.6, 1.6, mat(0xe8dcc4), 0, 1.3, -0.3));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.1, 4), roofM);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 2.5, -0.3);
  roof.scale.set(1.1, 1, 0.85);
  roof.castShadow = true;
  g.add(roof);
  // mini torii in front
  g.add(cyl(0.09, 0.11, 1.7, 6, wood, -0.7, 1.1, 1.05));
  g.add(cyl(0.09, 0.11, 1.7, 6, wood, 0.7, 1.1, 1.05));
  g.add(box(1.9, 0.14, 0.18, wood, 0, 1.95, 1.05));
  g.add(box(1.5, 0.1, 0.14, wood, 0, 1.6, 1.05));
  g.add(box(1.2, 0.5, 0.7, mat(0x5a3d28), 0, 0.75, 0.55));
  return g;
}

/* ======================================================== placement ========= */

interface RawPlacement {
  poiId: string;
  list: Placement[];
}

function houseRing(
  poi: PoiDef,
  hf: HeightField,
  rng: () => number,
  models: string[],
  count: number,
  rMin: number,
  rMax: number,
  extra: Partial<Placement> = {}
): Placement[] {
  const out: Placement[] = [];
  const baseAngle = rng() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const a = baseAngle + (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.4;
    const r = rMin + rng() * (rMax - rMin);
    const x = poi.x + Math.cos(a) * r;
    const z = poi.z + Math.sin(a) * r;
    out.push({
      modelId: models[i % models.length],
      x, z,
      yaw: Math.atan2(poi.x - x, poi.z - z) + Math.PI + (rng() - 0.5) * 0.35,
      scale: 0.92 + rng() * 0.3,
      colliderRadius: 6.5,
      ...extra,
    });
  }
  void hf;
  return out;
}

function buildPlacementList(hf: HeightField): RawPlacement[] {
  const out: RawPlacement[] = [];
  const poiById = (id: string) => POIS.find((p) => p.id === id)!;

  // ---- Kimorea Village (spawn) ----
  {
    const poi = poiById('kimorea');
    const rng = makeRng(1001);
    const list: Placement[] = [];
    list.push(...houseRing(poi, hf, rng, ['village/House_1', 'village/House_2', 'village/House_3', 'village/House_4'], 7, 24, 42));
    list.push({ modelId: 'village/Well', x: poi.x + 4, z: poi.z - 6, yaw: 0.4, colliderRadius: 2.6 });
    list.push({ modelId: 'village/MarketStand_1', x: poi.x - 12, z: poi.z + 8, yaw: 2.2, colliderRadius: 4 });
    list.push({ modelId: 'village/MarketStand_2', x: poi.x + 14, z: poi.z + 12, yaw: -0.8, colliderRadius: 4 });
    list.push({ modelId: 'village/Bench_1', x: poi.x - 5, z: poi.z - 12, yaw: 1.1, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bench_2', x: poi.x + 10, z: poi.z - 14, yaw: -0.4, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bonfire_Lit', x: poi.x, z: poi.z + 4, yaw: 0, colliderRadius: 1.6 });
    list.push({ modelId: 'village/Cart', x: poi.x - 18, z: poi.z - 6, yaw: 1.9, colliderRadius: 3.4 });
    list.push({ modelId: 'village/Hay', x: poi.x + 20, z: poi.z - 4, yaw: 0.6, colliderRadius: 2.4 });
    list.push({ modelId: 'village/Crate', x: poi.x - 14, z: poi.z - 14, yaw: 0.3, colliderRadius: 1.4 });
    list.push({ modelId: 'village/Barrel', x: poi.x - 16, z: poi.z - 12, yaw: 0, colliderRadius: 1.1 });
    list.push({ modelId: 'village/Barrel', x: poi.x + 17, z: poi.z + 6, yaw: 1.2, colliderRadius: 1.1 });
    // fence arc on the south edge
    for (let i = 0; i < 8; i++) {
      const a = 0.7 + i * 0.16;
      list.push({
        modelId: 'village/Fence',
        x: poi.x + Math.cos(a) * 50,
        z: poi.z + Math.sin(a) * 50,
        yaw: -a + Math.PI / 2,
        noCollider: true,
      });
    }
    out.push({ poiId: 'kimorea', list });
  }

  // ---- Aelmond Town ----
  {
    const poi = poiById('aelmond');
    const rng = makeRng(1002);
    const list: Placement[] = [];
    list.push({ modelId: 'village/Bell_Tower', x: poi.x, z: poi.z, yaw: 0.3, colliderRadius: 4.5, colliderHeight: 18 });
    list.push({ modelId: 'village/Inn', x: poi.x - 26, z: poi.z - 14, yaw: 1.35, colliderRadius: 8.5 });
    list.push({ modelId: 'village/Blacksmith', x: poi.x + 26, z: poi.z - 16, yaw: -1.2, colliderRadius: 7.5 });
    list.push({ modelId: 'buildings/Building1_Large', x: poi.x - 34, z: poi.z + 18, yaw: 0.9, colliderRadius: 9 });
    list.push({ modelId: 'buildings/Building2_Large', x: poi.x + 32, z: poi.z + 20, yaw: -0.7, colliderRadius: 9 });
    list.push({ modelId: 'buildings/Building3_Big', x: poi.x - 8, z: poi.z + 36, yaw: 2.6, colliderRadius: 9 });
    list.push({ modelId: 'buildings/Building4', x: poi.x + 14, z: poi.z + 38, yaw: -2.4, colliderRadius: 8 });
    list.push({ modelId: 'buildings/House1', x: poi.x - 44, z: poi.z - 8, yaw: 1.6, colliderRadius: 7 });
    list.push({ modelId: 'buildings/House2', x: poi.x + 44, z: poi.z - 4, yaw: -1.6, colliderRadius: 7 });
    list.push({ modelId: 'buildings/Building1_Small', x: poi.x - 20, z: poi.z + 44, yaw: 2.9, colliderRadius: 6 });
    list.push({ modelId: 'village/Stable', x: poi.x + 44, z: poi.z + 30, yaw: -1.1, colliderRadius: 7 });
    list.push({ modelId: 'village/Mill', x: poi.x + 54, z: poi.z - 30, yaw: -0.6, colliderRadius: 8 });
    list.push({ modelId: 'village/Well', x: poi.x - 10, z: poi.z + 10, yaw: 0, colliderRadius: 2.6 });
    list.push({ modelId: 'village/MarketStand_1', x: poi.x + 8, z: poi.z - 12, yaw: 0.4, colliderRadius: 4 });
    list.push({ modelId: 'village/MarketStand_2', x: poi.x - 4, z: poi.z - 20, yaw: -0.5, colliderRadius: 4 });
    list.push({ modelId: 'village/Bench_1', x: poi.x + 16, z: poi.z + 6, yaw: 2.0, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bench_2', x: poi.x - 14, z: poi.z + 2, yaw: -1.0, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bonfire_Lit', x: poi.x + 2, z: poi.z - 28, yaw: 0, colliderRadius: 1.6 });
    list.push({ modelId: 'village/Crate', x: poi.x + 22, z: poi.z - 24, yaw: 0.5, colliderRadius: 1.4 });
    list.push({ modelId: 'village/Crate', x: poi.x - 30, z: poi.z + 4, yaw: 1.1, colliderRadius: 1.4 });
    list.push({ modelId: 'village/Barrel', x: poi.x - 28, z: poi.z + 6, yaw: 0, colliderRadius: 1.1 });
    list.push({ modelId: 'village/Hay', x: poi.x + 38, z: poi.z + 14, yaw: 2.2, colliderRadius: 2.4 });
    list.push({ modelId: 'village/Cart', x: poi.x + 18, z: poi.z + 26, yaw: -2.0, colliderRadius: 3.4 });
    for (let i = 0; i < 6; i++) {
      list.push({
        modelId: 'village/Fence',
        x: poi.x - 50 + i * 5.2,
        z: poi.z - 44,
        yaw: 0,
        noCollider: true,
      });
    }
    out.push({ poiId: 'aelmond', list });
  }

  // ---- Stonecrest Castle ----
  {
    const poi = poiById('stonecrest');
    const list: Placement[] = [];
    const hw = 30, hd = 24;
    const corners: [number, number][] = [
      [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd],
    ];
    // corner towers
    const towerModels = ['buildings/LargeTower', 'buildings/PointyTower', 'buildings/LargeTower', 'buildings/PointyTower'];
    corners.forEach(([dx, dz], i) => {
      list.push({
        modelId: towerModels[i],
        x: poi.x + dx, z: poi.z + dz,
        yaw: Math.PI / 4,
        colliderRadius: 6, colliderHeight: 22,
      });
    });
    // walls between corners (north, east, south w/ entrance, west)
    const wallSegs = [
      { x: poi.x, z: poi.z - hd, yaw: 0, len: hw * 2 },
      { x: poi.x + hw, z: poi.z, yaw: Math.PI / 2, len: hd * 2 },
      { x: poi.x - hw, z: poi.z, yaw: Math.PI / 2, len: hd * 2 },
    ];
    for (const w of wallSegs) {
      const n = Math.ceil(w.len / 12);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        list.push({
          modelId: 'buildings/WallBricks',
          x: w.x + (w.yaw === 0 ? t * w.len : 0),
          z: w.z + (w.yaw !== 0 ? t * w.len : 0),
          yaw: w.yaw,
          noCollider: true, // merged into one big collider below
        });
      }
      // single conservative collider per side
      list.push({
        modelId: null,
        build: () => new THREE.Group(),
        x: w.x, z: w.z, yaw: w.yaw,
        colliderRadius: w.yaw === 0 ? w.len / 2 : 1.6,
        colliderHeight: 9,
      });
    }
    // south wall with entrance gap
    for (const sx of [-1, 1]) {
      const n = 2;
      for (let i = 0; i < n; i++) {
        const t = sx * (7 + i * 11 + 5.5);
        list.push({
          modelId: 'buildings/WallBricks',
          x: poi.x + t, z: poi.z + hd,
          yaw: 0,
          noCollider: true,
        });
      }
    }
    list.push({ modelId: 'buildings/WallEntrance', x: poi.x, z: poi.z + hd, yaw: 0, colliderRadius: 3.4, colliderHeight: 12, noCollider: true });
    list.push({ modelId: null, build: () => new THREE.Group(), x: poi.x, z: poi.z + hd, yaw: 0, colliderRadius: 6.5, colliderHeight: 6 });
    // inner keep + watchtowers
    list.push({ modelId: 'buildings/WatchTowerWRoof', x: poi.x - 12, z: poi.z - 8, yaw: 0.4, colliderRadius: 5.5, colliderHeight: 16 });
    list.push({ modelId: 'buildings/Watchtower', x: poi.x + 14, z: poi.z - 6, yaw: -0.4, colliderRadius: 5, colliderHeight: 15 });
    list.push({ modelId: 'buildings/SmallTower', x: poi.x + 2, z: poi.z + 8, yaw: 0.9, colliderRadius: 4.5, colliderHeight: 13 });
    list.push({ modelId: 'village/Well', x: poi.x - 4, z: poi.z + 2, yaw: 0, colliderRadius: 2.6 });
    list.push({ modelId: 'village/Crate', x: poi.x + 10, z: poi.z + 12, yaw: 0.8, colliderRadius: 1.4 });
    list.push({ modelId: 'village/Barrel', x: poi.x + 12.5, z: poi.z + 13, yaw: 0, colliderRadius: 1.1 });
    list.push({ modelId: 'village/Bench_1', x: poi.x - 14, z: poi.z + 10, yaw: 1.4, colliderRadius: 1.8 });
    out.push({ poiId: 'stonecrest', list });
  }

  // ---- Temple of Still Waters ----
  {
    const poi = poiById('temple');
    const list: Placement[] = [];
    list.push({
      modelId: null,
      build: () => buildTempleHall(),
      x: poi.x - 8, z: poi.z - 6, yaw: Math.PI * 0.5,
      colliderRadius: 8.5, colliderHeight: 11,
    });
    list.push({
      modelId: null,
      build: () => buildPagoda(4, 21),
      x: poi.x + 18, z: poi.z - 18, yaw: 0.2,
      colliderRadius: 4.6, colliderHeight: 14,
    });
    list.push({ modelId: 'village/Gazebo', x: poi.x + 22, z: poi.z + 16, yaw: -0.6, colliderRadius: 4.5 });
    // torii on the approach (path comes from the north-east)
    list.push({ modelId: null, build: () => buildTorii(1.15), x: poi.x + 34, z: poi.z + 24, yaw: 0.75, noCollider: false, colliderRadius: 3.2, colliderHeight: 5 });
    // lantern row
    for (let i = 0; i < 4; i++) {
      list.push({
        modelId: null,
        build: () => buildStoneLantern(i === 0),
        x: poi.x + 30 - i * 9,
        z: poi.z + 20 - i * 6.5,
        yaw: 0.8,
        colliderRadius: 0.9, colliderHeight: 3.4,
      });
    }
    list.push({ modelId: 'village/Bench_1', x: poi.x + 6, z: poi.z + 14, yaw: 2.4, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bench_2', x: poi.x - 18, z: poi.z + 8, yaw: 1.2, colliderRadius: 1.8 });
    list.push({ modelId: 'village/Bonfire_Lit', x: poi.x - 2, z: poi.z + 20, yaw: 0, colliderRadius: 1.6 });
    out.push({ poiId: 'temple', list });
  }

  // ---- Windworn Ruins ----
  {
    const poi = poiById('ruins');
    const rng = makeRng(1005);
    const list: Placement[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rng() * 0.5;
      const r = 8 + rng() * 16;
      list.push({
        modelId: null,
        build: () => buildBrokenColumn(3.6, 30 + i),
        x: poi.x + Math.cos(a) * r,
        z: poi.z + Math.sin(a) * r,
        yaw: rng() * Math.PI * 2,
        colliderRadius: 1.6, colliderHeight: 4,
      });
    }
    list.push({ modelId: 'buildings/Watchtower', x: poi.x + 22, z: poi.z - 14, yaw: 0.8, colliderRadius: 5, colliderHeight: 15 });
    list.push({ modelId: 'buildings/TallWallBricks', x: poi.x - 16, z: poi.z + 12, yaw: 1.9, colliderRadius: 5, colliderHeight: 8 });
    list.push({ modelId: 'buildings/WallBricks', x: poi.x + 6, z: poi.z + 22, yaw: 0.3, colliderRadius: 6, colliderHeight: 7 });
    list.push({ modelId: 'buildings/WindowGothic', x: poi.x - 20, z: poi.z - 10, yaw: 2.6, noCollider: true });
    for (let i = 0; i < 5; i++) {
      list.push({
        modelId: null,
        build: () => buildBrokenColumn(2.2, 60 + i),
        x: poi.x + (rng() - 0.5) * 55,
        z: poi.z + (rng() - 0.5) * 55,
        yaw: rng() * Math.PI * 2,
        colliderRadius: 1.4, colliderHeight: 3,
      });
    }
    out.push({ poiId: 'ruins', list });
  }

  // ---- Whisper Cave ----
  {
    const poi = poiById('cave');
    const rng = makeRng(1006);
    const list: Placement[] = [];
    // rock arch ring around the mouth (path arrives from the north-east)
    const mouthYaw = Math.atan2(140, -100); // faces back toward the village
    for (let i = 0; i < 7; i++) {
      const a = mouthYaw + Math.PI + (i - 3) * 0.5;
      list.push({
        modelId: ['nature/Rock_3', 'nature/Rock_4', 'nature/Rock_6'][i % 3],
        x: poi.x + Math.cos(a) * 9,
        z: poi.z + Math.sin(a) * 9,
        yaw: rng() * Math.PI * 2,
        scale: 2.6 + rng() * 1.6,
        colliderRadius: 4,
      });
    }
    list.push({
      modelId: 'buildings/Tunnel',
      x: poi.x, z: poi.z, yaw: mouthYaw,
      scale: 1.6, colliderRadius: 0, noCollider: true,
    });
    list.push({ modelId: 'village/Bonfire_Lit', x: poi.x + Math.cos(mouthYaw) * 8, z: poi.z + Math.sin(mouthYaw) * 8, yaw: 0, colliderRadius: 1.6 });
    list.push({ modelId: 'village/Crate', x: poi.x + 12, z: poi.z - 6, yaw: 0.4, colliderRadius: 1.4 });
    out.push({ poiId: 'cave', list });
  }

  // ---- Eagle's Overlook ----
  {
    const poi = poiById('overlook');
    const list: Placement[] = [];
    list.push({ modelId: 'village/Bench_1', x: poi.x, z: poi.z - 4, yaw: Math.PI, colliderRadius: 1.8 });
    list.push({ modelId: null, build: () => buildStoneLantern(true), x: poi.x - 5, z: poi.z + 2, yaw: 0, colliderRadius: 0.9, colliderHeight: 3.4 });
    list.push({ modelId: 'nature/Rock_2', x: poi.x + 6, z: poi.z + 4, yaw: 1.1, scale: 1.6, colliderRadius: 2.4 });
    // ladder from the trail up onto the viewing rock
    list.push({
      modelId: null,
      build: () => buildLadder(4.2),
      x: poi.x + 3, z: poi.z + 9,
      yaw: Math.PI,
      colliderRadius: 1.1, colliderHeight: 4.2,
    });
    out.push({ poiId: 'overlook', list });
  }

  // ---- Mountain shrines ----
  for (const id of ['shrine1', 'shrine2']) {
    const poi = poiById(id);
    const list: Placement[] = [];
    list.push({ modelId: null, build: () => buildShrine(), x: poi.x, z: poi.z, yaw: id === 'shrine1' ? 2.4 : -1.1, colliderRadius: 2.6, colliderHeight: 3.6 });
    list.push({ modelId: null, build: () => buildStoneLantern(true), x: poi.x + 3.5, z: poi.z + 3, yaw: 0, colliderRadius: 0.9, colliderHeight: 3.4 });
    list.push({ modelId: null, build: () => buildStoneLantern(false), x: poi.x - 3.5, z: poi.z + 3, yaw: 0, colliderRadius: 0.9, colliderHeight: 3.4 });
    out.push({ poiId: id, list });
  }

  return out;
}

/* ======================================================== system ============ */

export class Structures {
  instances: StructureInstance[] = [];
  interactables: Interactable[] = [];
  private colliders: Collider[] = [];
  private grid = new Map<number, number[]>();
  private GRID = 64;

  constructor(
    private scene: THREE.Scene,
    private hf: HeightField,
    private assets: { staticPrototype(id: string): { geometry: THREE.BufferGeometry; materials: THREE.Material[] }; has(id: string): boolean }
  ) {}

  build(): void {
    const raw = buildPlacementList(this.hf);
    let idx = 0;
    for (const { poiId, list } of raw) {
      for (const p of list) {
        let group: THREE.Group;
        if (p.modelId && this.assets.has(p.modelId)) {
          const proto = this.assets.staticPrototype(p.modelId);
          const mesh = new THREE.Mesh(proto.geometry, proto.materials);
          mesh.castShadow = mesh.receiveShadow = true;
          group = new THREE.Group();
          group.add(mesh);
        } else if (p.build) {
          group = p.build(this.hf);
        } else {
          continue;
        }

        const y = this.hf.heightAt(p.x, p.z);
        group.position.set(p.x, y, p.z);
        group.rotation.y = p.yaw;
        const s = p.scale ?? 1;
        group.scale.setScalar(s);
        group.updateMatrixWorld(true);
        this.scene.add(group);

        // collider
        let collider: Collider | null = null;
        if (!p.noCollider) {
          if (p.colliderRadius !== undefined && p.colliderRadius > 0) {
            // footprint approximated by a yaw-rotated square → conservative AABB
            const r = p.colliderRadius * s;
            const c = Math.abs(Math.cos(p.yaw)), sn = Math.abs(Math.sin(p.yaw));
            const ex = r * c + r * sn;
            const ez = r * sn + r * c;
            // height follows the model unless explicitly overridden — a flat
            // 6 m default made fences/benches block the third-person camera
            const bb = new THREE.Box3().setFromObject(group);
            const autoH = bb.isEmpty() ? 6 : Math.max(1.2, bb.max.y - bb.min.y + 0.6);
            const h = (p.colliderHeight ?? autoH) * s;
            collider = {
              minX: p.x - ex * 0.72, maxX: p.x + ex * 0.72,
              minZ: p.z - ez * 0.72, maxZ: p.z + ez * 0.72,
              minY: y - 1, maxY: y + h,
            };
          } else {
            const box3 = new THREE.Box3().setFromObject(group);
            collider = {
              minX: box3.min.x, maxX: box3.max.x,
              minZ: box3.min.z, maxZ: box3.max.z,
              minY: box3.min.y - 0.5, maxY: box3.max.y,
            };
          }
          if (collider) this.addCollider(collider);
        }

        const inst: StructureInstance = {
          id: `${poiId}_${idx++}`,
          modelId: p.modelId,
          group,
          collider: collider!,
        };
        this.instances.push(inst);

        // interactables
        this.registerInteractable(p, poiId, y, inst);
      }
    }

    this.buildBridges();
    this.buildCollidersGrid();
  }

  private registerInteractable(p: Placement, poiId: string, y: number, inst: StructureInstance): void {
    const id = `${poiId}_${inst.id}`;
    if (p.modelId === 'village/Bench_1' || p.modelId === 'village/Bench_2') {
      this.interactables.push({
        id: id + '_bench', kind: 'bench',
        x: p.x, y, z: p.z, radius: 2.6, yaw: p.yaw, label: 'Sit',
      });
    } else if (p.modelId === 'village/Bonfire_Lit') {
      this.interactables.push({
        id: id + '_fire', kind: 'campfire',
        x: p.x, y, z: p.z, radius: 3.4, yaw: 0, label: 'Warm up',
      });
    } else if (!p.modelId && p.build) {
      // procedural: shrine / lantern / ladder / torii / temple / pagoda
      const fn = p.build;
      // identify by re-building is wasteful; tag via known placements instead:
      void fn;
    }
    // shrine interactions
    if (poiId === 'shrine1' || poiId === 'shrine2' || poiId === 'temple') {
      if (p.build && (p.colliderRadius ?? 0) >= 2.6 && (p.colliderHeight ?? 0) <= 4) {
        this.interactables.push({
          id: id + '_shrine', kind: 'shrine',
          x: p.x, y, z: p.z, radius: 3.2, yaw: p.yaw, label: 'Pray',
        });
      }
    }
    if (poiId === 'overlook' && p.build) {
      // the ladder placement
      const isLadder = (p.colliderHeight ?? 0) === 4.2;
      if (isLadder) {
        this.interactables.push({
          id: id + '_ladder', kind: 'ladder',
          x: p.x, y, z: p.z, radius: 2.4, yaw: p.yaw, label: 'Climb',
          climbTo: { x: p.x, y: y + 4.4, z: p.z + 3.4 },
        });
      } else if ((p.colliderHeight ?? 0) === 3.4) {
        this.interactables.push({
          id: id + '_view', kind: 'viewpoint',
          x: p.x, y, z: p.z, radius: 3.4, yaw: p.yaw, label: 'Take in the view',
        });
      }
    }
  }

  /** Bridges where paths cross rivers. */
  private buildBridges(): void {
    for (const path of PATHS) {
      for (let i = 0; i < path.points.length - 1; i++) {
        const a = path.points[i], b = path.points[i + 1];
        for (const river of RIVERS) {
          for (let j = 0; j < river.points.length - 1; j++) {
            const c = river.points[j], d = river.points[j + 1];
            const hit = segIntersect(a[0], a[1], b[0], b[1], c.x, c.z, d.x, d.z);
            if (!hit) continue;
            const { x, z } = hit;
            const deckY = Math.max(this.hf.heightAt(x, z) + 1.6, (c.y + d.y) / 2 + 0.9);
            const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2;
            const group = new THREE.Group();
            if (this.assets.has('buildings/Bridge')) {
              const proto = this.assets.staticPrototype('buildings/Bridge');
              const mesh = new THREE.Mesh(proto.geometry, proto.materials);
              mesh.castShadow = mesh.receiveShadow = true;
              group.add(mesh);
            } else {
              group.add(box(4, 0.4, 14, mat(0x7d6a52), 0, 0, 0));
            }
            group.position.set(x, deckY, z);
            group.rotation.y = yaw;
            const len = river.width * 3.2;
            group.scale.set(1, 1, Math.max(1, len / 8));
            group.updateMatrixWorld(true);
            this.scene.add(group);

            const c2 = Math.abs(Math.cos(yaw)), s2 = Math.abs(Math.sin(yaw));
            const halfW = river.width * 1.5;
            const halfL = len / 2;
            const ex = halfL * c2 + halfW * s2;
            const ez = halfL * s2 + halfW * c2;
            const collider: Collider = {
              minX: x - ex, maxX: x + ex,
              minZ: z - ez, maxZ: z + ez,
              minY: deckY - 2.2, maxY: deckY + 0.45,
            };
            this.addCollider(collider);
            this.instances.push({ id: `bridge_${path.id}_${j}`, modelId: 'buildings/Bridge', group, collider });
          }
        }
      }
    }
  }

  private addCollider(c: Collider): void {
    this.colliders.push(c);
  }

  private buildCollidersGrid(): void {
    this.grid.clear();
    this.colliders.forEach((c, i) => {
      const x0 = Math.floor(c.minX / this.GRID);
      const x1 = Math.floor(c.maxX / this.GRID);
      const z0 = Math.floor(c.minZ / this.GRID);
      const z1 = Math.floor(c.maxZ / this.GRID);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const key = gx * 8192 + gz;
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(i);
        }
      }
    });
  }

  /** All colliders overlapping the world-space AABB. */
  queryColliders(minX: number, maxX: number, minZ: number, maxZ: number, out: Collider[] = []): Collider[] {
    out.length = 0;
    const x0 = Math.floor(minX / this.GRID);
    const x1 = Math.floor(maxX / this.GRID);
    const z0 = Math.floor(minZ / this.GRID);
    const z1 = Math.floor(maxZ / this.GRID);
    const seen = new Set<number>();
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const list = this.grid.get(gx * 8192 + gz);
        if (!list) continue;
        for (const i of list) {
          if (seen.has(i)) continue;
          seen.add(i);
          const c = this.colliders[i];
          if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue;
          out.push(c);
        }
      }
    }
    return out;
  }

  /** Exclusions for vegetation scatter (footprint + margin). */
  exclusions(): { x: number; z: number; radius: number }[] {
    return this.instances
      .filter((i) => i.collider && (i.collider.maxX - i.collider.minX) > 0.5)
      .map((i) => {
        const c = i.collider;
        return {
          x: (c.minX + c.maxX) / 2,
          z: (c.minZ + c.maxZ) / 2,
          radius: Math.max(c.maxX - c.minX, c.maxZ - c.minZ) * 0.62 + 1.5,
        };
      });
  }
}

function segIntersect(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number
): { x: number; z: number } | null {
  const rX = bx - ax, rZ = bz - az;
  const sX = dx - cx, sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / denom;
  const u = ((cx - ax) * rZ - (cz - az) * rX) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: ax + rX * t, z: az + rZ * t };
}

void hash2;
