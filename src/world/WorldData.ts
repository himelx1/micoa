/**
 * Static configuration of the Mountain Kingdom (Version 1 region).
 * Everything here is data: future regions can add their own entries without
 * touching the terrain or streaming systems.
 *
 * Coordinate system: X east, Z south, Y up. World spans [-1024, 1024] on X/Z.
 */

export interface LakeDef {
  id: string;
  x: number;
  z: number;
  radius: number;
  level: number;   // water surface Y
  bed: number;     // lakebed Y (below level)
}

export interface RiverPoint {
  x: number;
  z: number;
  y: number; // riverbed elevation at this point
}

export interface RiverDef {
  id: string;
  width: number;
  points: RiverPoint[];
}

export interface PoiDef {
  id: string;
  name: string;
  x: number;
  z: number;
  flattenRadius: number;
  /** approximate plateau elevation; computed at runtime if omitted */
  elevation?: number;
  kind: 'village' | 'town' | 'castle' | 'temple' | 'ruins' | 'cave' | 'viewpoint' | 'shrine' | 'lake' | 'waterfall' | 'meadow' | 'forest';
}

export interface PathDef {
  id: string;
  points: [number, number][]; // x, z — terrain is lightly flattened & tinted along it
  width: number;
}

export const WORLD_SIZE = 2048;
export const WORLD_HALF = WORLD_SIZE / 2;
export const CHUNK_SIZE = 128;
export const WORLD_SEED = 20261128;

/* ---------------------------------------------------------- water ---------- */

export const LAKES: LakeDef[] = [
  { id: 'aelmere', x: 235, z: 60, radius: 190, level: 5, bed: -3 },
  { id: 'skylake', x: -430, z: -540, radius: 85, level: 58, bed: 52 },
  { id: 'westmere', x: -660, z: 310, radius: 110, level: 3, bed: -2 },
  { id: 'mirrorpool', x: 520, z: 420, radius: 60, level: 24, bed: 19 },
];

export const RIVERS: RiverDef[] = [
  {
    id: 'skyrill',
    width: 9,
    points: [
      { x: -425, z: -452, y: 58 },
      { x: -395, z: -442, y: 56 },
      { x: -368, z: -432, y: 54 }, // cliff top
      { x: -352, z: -414, y: 30 }, // cliff bottom (skyfall)
      { x: -330, z: -380, y: 28 },
      { x: -300, z: -330, y: 26 },
      { x: -240, z: -250, y: 24 },
      { x: -170, z: -160, y: 20 },
      { x: -80, z: -60, y: 15 },
      { x: 30, z: 20, y: 10 },
      { x: 130, z: 45, y: 6 },
      { x: 220, z: 58, y: 5 },
    ],
  },
  {
    id: 'mirrorstream',
    width: 7,
    points: [
      { x: 505, z: 400, y: 22 },
      { x: 455, z: 378, y: 21 },
      { x: 425, z: 362, y: 10 }, // cliff bottom (twinfall)
      { x: 370, z: 345, y: 9 },
      { x: 290, z: 345, y: 8 },
      { x: 200, z: 350, y: 6.5 },
      { x: 110, z: 352, y: 5.5 },
      { x: 20, z: 355, y: 4.5 },
      { x: -90, z: 330, y: 4 },
      { x: -220, z: 300, y: 4 },
      { x: -400, z: 300, y: 3.5 },
      { x: -560, z: 310, y: 3 },
    ],
  },
];

/* ---------------------------------------------------------- POIs ------------ */

export const POIS: PoiDef[] = [
  { id: 'kimorea', name: 'Kimorea Village', x: -120, z: 190, flattenRadius: 62, kind: 'village' },
  { id: 'aelmond', name: 'Aelmond Town', x: 320, z: -70, flattenRadius: 78, kind: 'town' },
  { id: 'stonecrest', name: 'Stonecrest Castle', x: 610, z: -340, flattenRadius: 60, kind: 'castle' },
  { id: 'temple', name: 'Temple of Still Waters', x: -540, z: -40, flattenRadius: 55, kind: 'temple' },
  { id: 'ruins', name: 'Windworn Ruins', x: 430, z: -600, flattenRadius: 50, kind: 'ruins' },
  { id: 'cave', name: 'Whisper Cave', x: -660, z: 540, flattenRadius: 34, kind: 'cave' },
  { id: 'overlook', name: 'Eagle’s Overlook', x: 60, z: -430, flattenRadius: 26, kind: 'viewpoint' },
  { id: 'shrine1', name: 'Mountain Shrine', x: -260, z: -300, flattenRadius: 18, kind: 'shrine' },
  { id: 'shrine2', name: 'Lakeside Shrine', x: 390, z: 210, flattenRadius: 16, kind: 'shrine' },
  { id: 'skylakepoi', name: 'Sky Lake Falls', x: -430, z: -540, flattenRadius: 30, kind: 'waterfall' },
  { id: 'flowerfield', name: 'Blossom Meadow', x: 40, z: 360, flattenRadius: 70, kind: 'meadow' },
  { id: 'deepwood', name: 'Deepwood Grove', x: -420, z: 120, flattenRadius: 80, kind: 'forest' },
];

/* ------------------------------------------------------------ paths --------- */
/* Trails connect settlements and landmarks. The terrain softens along them
   and the splat shader tints them as dirt paths. */

export const PATHS: PathDef[] = [
  {
    id: 'main-road',
    width: 4.5,
    points: [
      [-120, 190], [-40, 140], [60, 80], [150, 20], [240, -30], [320, -70],
      [400, -130], [480, -210], [560, -280], [610, -340],
    ],
  },
  {
    id: 'temple-trail',
    width: 3.5,
    points: [
      [-120, 190], [-200, 120], [-300, 60], [-400, 10], [-470, -20], [-540, -40],
    ],
  },
  {
    id: 'north-trail',
    width: 3.2,
    points: [
      [320, -70], [300, -180], [330, -300], [380, -420], [430, -600],
    ],
  },
  {
    id: 'cave-path',
    width: 3,
    points: [
      [-120, 190], [-240, 260], [-380, 360], [-520, 450], [-660, 540],
    ],
  },
  {
    id: 'overlook-path',
    width: 2.8,
    points: [
      [60, 80], [20, -40], [30, -180], [45, -320], [60, -430],
    ],
  },
  {
    id: 'lakeside-path',
    width: 3.4,
    points: [
      [320, -70], [350, 20], [390, 120], [400, 200], [380, 280], [330, 340], [250, 370], [150, 360], [40, 360],
    ],
  },
];

/* ----------------------------------------------------- waterfall defs ------- */

export interface WaterfallDef {
  id: string;
  x: number;
  z: number;
  topY: number;
  bottomY: number;
  width: number;
  /** facing direction in radians (yaw) */
  yaw: number;
}

export const WATERFALLS: WaterfallDef[] = [
  { id: 'skyfall', x: -360, z: -423, topY: 55, bottomY: 29.5, width: 9, yaw: Math.atan2(16, 18) + Math.PI },
  { id: 'twinfall', x: 440, z: 370, topY: 21, bottomY: 9.5, width: 6, yaw: Math.atan2(-30, -16) + Math.PI },
];

/* ---------------------------------------------------- spawn & camera -------- */

export const SPAWN = { x: -108, z: 230, yaw: 3.43 };
