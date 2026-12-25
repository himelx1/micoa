/**
 * Civica content tables — every number the player can feel lives here.
 *
 * Design rules of thumb used for the balance pass:
 *  - a level-1 cottage (6 residents) pays back its road+utility cost in ~2 months
 *  - services cost more than they earn, so taxes must carry the budget
 *  - land value, not demand, is the long-term cap on building height
 */

export const GRID = 56; // tiles per side
export const TILE = 1; // world units per tile (1 tile = 1 unit)
export const HALF = GRID / 2;
export const START_MONEY = 24000;
export const MONTH_SECONDS = 3.5; // real seconds per in-game month at 1×
export const SPEEDS = [0, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

export type ZoneType = 0 | 1 | 2 | 3; // 0 none · 1 residential · 2 commercial · 3 industrial

export type ToolId =
  | 'inspect'
  | 'road'
  | 'bulldoze'
  | 'zone-r'
  | 'zone-c'
  | 'zone-i'
  | 'school'
  | 'hospital'
  | 'clinic'
  | 'power'
  | 'water'
  | 'police'
  | 'fire'
  | 'park'
  | 'plaza';

export type Overlay = 'none' | 'zones' | 'power' | 'water' | 'services' | 'land' | 'pollution';

export type StructureCategory = 'service' | 'utility' | 'civic' | 'decor';

export interface StructureDef {
  id: string;
  name: string;
  category: StructureCategory;
  cost: number;
  upkeep: number;
  power: number; // negative = produces power
  water: number; // negative = produces water
  jobs: number;
  radius: number; // coverage radius in tiles (0 = no coverage)
  coverage: 'school' | 'health' | 'police' | 'fire' | 'park' | null;
  pollution: number; // 0..1 per tile at the source
  land: number; // land-value bonus at the source
  unlockPop: number;
  blurb: string;
}

export const STRUCTURES: StructureDef[] = [
  {
    id: 'power',
    name: 'Power plant',
    category: 'utility',
    cost: 2400,
    upkeep: 210,
    power: -420,
    water: 12,
    jobs: 26,
    radius: 0,
    coverage: null,
    pollution: 0.85,
    land: -14,
    unlockPop: 0,
    blurb: 'Burns anything. Powers ~420 homes, but nobody wants it next door.',
  },
  {
    id: 'water',
    name: 'Water tower',
    category: 'utility',
    cost: 1100,
    upkeep: 80,
    power: 8,
    water: -380,
    jobs: 8,
    radius: 0,
    coverage: null,
    pollution: 0,
    land: 2,
    unlockPop: 0,
    blurb: 'Holds a day of water for ~380 residents. Cheap and quiet.',
  },
  {
    id: 'school',
    name: 'School',
    category: 'service',
    cost: 1800,
    upkeep: 165,
    power: 10,
    water: 12,
    jobs: 34,
    radius: 9,
    coverage: 'school',
    pollution: 0,
    land: 6,
    unlockPop: 0,
    blurb: 'Educated neighbourhoods grow taller and complain less.',
  },
  {
    id: 'clinic',
    name: 'Clinic',
    category: 'service',
    cost: 1200,
    upkeep: 105,
    power: 8,
    water: 10,
    jobs: 18,
    radius: 7,
    coverage: 'health',
    pollution: 0,
    land: 4,
    unlockPop: 0,
    blurb: 'Small health coverage. Upgrade to a hospital once the city grows.',
  },
  {
    id: 'hospital',
    name: 'Hospital',
    category: 'service',
    cost: 4200,
    upkeep: 360,
    power: 20,
    water: 24,
    jobs: 90,
    radius: 12,
    coverage: 'health',
    pollution: 0,
    land: 8,
    unlockPop: 350,
    blurb: 'Wide health coverage and 90 jobs, at a serious monthly cost.',
  },
  {
    id: 'police',
    name: 'Police station',
    category: 'service',
    cost: 2000,
    upkeep: 180,
    power: 12,
    water: 10,
    jobs: 40,
    radius: 10,
    coverage: 'police',
    pollution: 0,
    land: 5,
    unlockPop: 0,
    blurb: 'Keeps crime down and land value up across ten tiles.',
  },
  {
    id: 'fire',
    name: 'Fire station',
    category: 'service',
    cost: 1900,
    upkeep: 170,
    power: 12,
    water: 14,
    jobs: 36,
    radius: 10,
    coverage: 'fire',
    pollution: 0,
    land: 5,
    unlockPop: 120,
    blurb: 'Fire cover. Without it, a bad month can burn a block down.',
  },
  {
    id: 'park',
    name: 'Park',
    category: 'decor',
    cost: 420,
    upkeep: 24,
    power: 0,
    water: 6,
    jobs: 3,
    radius: 6,
    coverage: 'park',
    pollution: 0,
    land: 10,
    unlockPop: 0,
    blurb: 'The cheapest way to raise land value: ten points right here.',
  },
  {
    id: 'plaza',
    name: 'Plaza',
    category: 'decor',
    cost: 260,
    upkeep: 13,
    power: 4,
    water: 4,
    jobs: 2,
    radius: 4,
    coverage: 'park',
    pollution: 0,
    land: 5,
    unlockPop: 0,
    blurb: 'Paving and a fountain. Small happiness and land-value bump.',
  },
];

export const STRUCTURE_BY_ID = new Map(STRUCTURES.map((s) => [s.id, s]));

export interface GrowDef {
  id: string;
  name: string;
  zone: 1 | 2 | 3;
  level: 1 | 2 | 3 | 4;
  pop: number;
  jobs: number;
  taxBase: number;
  upkeep: number;
  power: number;
  water: number;
}

/** Buildings that appear on zoned land, indexed by zone then level. */
export const GROWN: GrowDef[] = [
  { id: 'R1', name: 'Cottages', zone: 1, level: 1, pop: 6, jobs: 0, taxBase: 17, upkeep: 3, power: 6, water: 6 },
  { id: 'R2', name: 'Houses', zone: 1, level: 2, pop: 16, jobs: 0, taxBase: 43, upkeep: 6, power: 14, water: 15 },
  { id: 'R3', name: 'Apartments', zone: 1, level: 3, pop: 46, jobs: 2, taxBase: 130, upkeep: 16, power: 40, water: 44 },
  { id: 'R4', name: 'Residential tower', zone: 1, level: 4, pop: 120, jobs: 6, taxBase: 352, upkeep: 42, power: 105, water: 118 },
  { id: 'C1', name: 'Corner shop', zone: 2, level: 1, pop: 0, jobs: 9, taxBase: 25, upkeep: 4, power: 8, water: 5 },
  { id: 'C2', name: 'Store', zone: 2, level: 2, pop: 0, jobs: 26, taxBase: 70, upkeep: 10, power: 20, water: 14 },
  { id: 'C3', name: 'Offices', zone: 2, level: 3, pop: 0, jobs: 78, taxBase: 216, upkeep: 28, power: 58, water: 40 },
  { id: 'C4', name: 'Commercial tower', zone: 2, level: 4, pop: 0, jobs: 190, taxBase: 540, upkeep: 66, power: 140, water: 96 },
  { id: 'I1', name: 'Workshop', zone: 3, level: 1, pop: 0, jobs: 16, taxBase: 31, upkeep: 5, power: 16, water: 10 },
  { id: 'I2', name: 'Factory', zone: 3, level: 2, pop: 0, jobs: 52, taxBase: 97, upkeep: 14, power: 44, water: 30 },
  { id: 'I3', name: 'Industrial plant', zone: 3, level: 3, pop: 0, jobs: 120, taxBase: 216, upkeep: 30, power: 96, water: 70 },
  { id: 'I4', name: 'Refinery', zone: 3, level: 4, pop: 0, jobs: 240, taxBase: 446, upkeep: 58, power: 190, water: 140 },
];

export const GROWN_BY_ID = new Map(GROWN.map((g) => [g.id, g]));

export function grownFor(zone: 1 | 2 | 3, level: number): GrowDef {
  const id = `${zone === 1 ? 'R' : zone === 2 ? 'C' : 'I'}${Math.max(1, Math.min(4, level))}`;
  return GROWN_BY_ID.get(id)!;
}

export function zoneName(zone: ZoneType): string {
  return zone === 1 ? 'Residential' : zone === 2 ? 'Commercial' : zone === 3 ? 'Industrial' : 'Undeveloped';
}

/** Editor metadata for the build toolbar (order = on-screen order). */
export interface ToolDef {
  id: ToolId;
  name: string;
  hint: string;
  icon: string;
  zone?: ZoneType;
  structure?: string;
  cost: number;
}

export const TOOLS: ToolDef[] = [
  { id: 'inspect', name: 'Inspect', hint: 'Tap a tile to read it', icon: 'cursor', cost: 0 },
  { id: 'road', name: 'Road', hint: 'Drag to draw streets — everything needs frontage', icon: 'road', cost: 30 },
  { id: 'zone-r', name: 'Residential', hint: 'Homes grow here', icon: 'home', zone: 1, cost: 12 },
  { id: 'zone-c', name: 'Commercial', hint: 'Shops and offices', icon: 'shop', zone: 2, cost: 16 },
  { id: 'zone-i', name: 'Industrial', hint: 'Jobs, noise, taxes', icon: 'factory', zone: 3, cost: 20 },
  { id: 'power', name: 'Power plant', hint: STRUCTURE_BY_ID.get('power')!.blurb, icon: 'bolt', structure: 'power', cost: 2400 },
  { id: 'water', name: 'Water tower', hint: STRUCTURE_BY_ID.get('water')!.blurb, icon: 'drop', structure: 'water', cost: 1100 },
  { id: 'school', name: 'School', hint: 'Education coverage', icon: 'school', structure: 'school', cost: 1800 },
  { id: 'hospital', name: 'Hospital', hint: 'Health coverage — needs 350 residents', icon: 'cross', structure: 'hospital', cost: 4200 },
  { id: 'clinic', name: 'Clinic', hint: 'Small health coverage', icon: 'heart', structure: 'clinic', cost: 1200 },
  { id: 'police', name: 'Police', hint: 'Safety coverage', icon: 'shield', structure: 'police', cost: 2000 },
  { id: 'fire', name: 'Fire station', hint: 'Fire cover — needs 120 residents', icon: 'flame', structure: 'fire', cost: 1900 },
  { id: 'park', name: 'Park', hint: 'Land value, cheaply', icon: 'tree', structure: 'park', cost: 420 },
  { id: 'plaza', name: 'Plaza', hint: 'Paving and a fountain', icon: 'plaza', structure: 'plaza', cost: 260 },
  { id: 'bulldoze', name: 'Bulldoze', hint: 'Clear a tile (no refund)', icon: 'hammer', cost: 8 },
];

export const TOOL_BY_ID = new Map(TOOLS.map((t) => [t.id, t]));

export const MILESTONES: { pop: number; label: string }[] = [
  { pop: 1, label: 'First residents moved in' },
  { pop: 50, label: 'Village charter granted' },
  { pop: 200, label: 'Town status — demand rises' },
  { pop: 600, label: 'City status — taller buildings allowed' },
  { pop: 1500, label: 'Metropolis — congratulations, mayor' },
];
