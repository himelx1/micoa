/**
 * City — the authoritative model and simulation.
 *
 * The renderer and UI never mutate a tile directly; they call `applyTool()` and
 * listen for `changed`. Once per in-game month the simulation runs, in order:
 *
 *   utilities → coverage → land value → growth/decay → totals → budget →
 *   happiness & demand → milestone checks
 *
 * Everything is plain, synchronous and deterministic, which keeps save/load and
 * headless testing simple.
 */
import { EventBus } from '../core/EventBus';
import { mulberry32 } from '../core/Rng';
import {
  GRID,
  START_MONEY,
  STRUCTURES,
  STRUCTURE_BY_ID,
  GROWN,
  grownFor,
  GROWN_BY_ID,
  MILESTONES,
  MONTH_SECONDS,
  ZoneType,
  ToolId,
  StructureDef,
  GrowDef,
  TOOL_BY_ID,
} from './defs';

export interface Tile {
  zone: ZoneType;
  road: boolean;
  building: string | null;
  level: number; // grown level 1..4, 0 = none
  variant: number;
  growth: number; // -1..1 progress toward the next change
  powered: boolean;
  watered: boolean;
  land: number;
  pollution: number;
  school: number;
  health: number;
  police: number;
  fire: number;
  park: number;
  frontage: boolean;
  abandon: number; // months of unresolved distress
}

export interface CityTotals {
  population: number;
  households: number;
  jobs: number;
  workforce: number;
  unemployment: number;
  powered: number;
  watered: number;
  powerSupply: number;
  powerDemand: number;
  waterSupply: number;
  waterDemand: number;
  revenue: number;
  expenses: number;
  net: number;
  jobsCommercial: number;
  jobsIndustrial: number;
  jobsCivic: number;
  civicUpkeep: number;
  populationUpkeep: number;
  buildings: number;
  roads: number;
  happiness: number;
}

export interface StatsPoint {
  month: number;
  population: number;
  money: number;
  happiness: number;
}

export type PlacedKind = 'structure' | 'grown' | 'road' | 'zone';

export interface ChangeEvent {
  indices: number[];
  kind: PlacedKind | 'bulldoze';
}

export interface ToastEvent {
  text: string;
  kind: 'info' | 'warn' | 'good' | 'bad';
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const TAX_RATE_BASE = 9;
const ROAD_UPKEEP = 0.6; // § per road tile per month
const POPULATION_UPKEEP = 0.45; // § per resident per month in city services

export class City {
  readonly w = GRID;
  readonly h = GRID;
  readonly events = new EventBus();
  readonly tiles: Tile[] = [];

  name = 'New Civica';
  money = START_MONEY;
  loan = 0;
  months = 0;
  progress = 0; // 0..1 within the current month
  speed = 0; // 0 = paused, 1/2/4 = multiplier
  taxes = { r: TAX_RATE_BASE, c: TAX_RATE_BASE, i: TAX_RATE_BASE };
  happiness = 70;
  demand = { r: 0.55, c: 0.35, i: 0.3 };
  totals: CityTotals = {
    population: 0, households: 0, jobs: 0, workforce: 0, unemployment: 0,
    powered: 0, watered: 0, powerSupply: 0, powerDemand: 0, waterSupply: 0, waterDemand: 0,
    revenue: 0, expenses: 0, net: 0, buildings: 0, roads: 0, happiness: 70,
    jobsCommercial: 0, jobsIndustrial: 0, jobsCivic: 0, civicUpkeep: 0, populationUpkeep: 0,
  };
  history: StatsPoint[] = [];
  lastMilestone = 0;

  private cov = {
    school: new Float32Array(GRID * GRID),
    health: new Float32Array(GRID * GRID),
    police: new Float32Array(GRID * GRID),
    fire: new Float32Array(GRID * GRID),
    park: new Float32Array(GRID * GRID),
  };
  private pollution = new Float32Array(GRID * GRID);
  private rng: () => number;

  constructor(seed = Date.now()) {
    this.rng = mulberry32(seed >>> 0);
    for (let i = 0; i < GRID * GRID; i++) {
      this.tiles.push({
        zone: 0,
        road: false,
        building: null,
        level: 0,
        variant: 0,
        growth: 0,
        powered: false,
        watered: false,
        land: 22,
        pollution: 0,
        school: 0,
        health: 0,
        police: 0,
        fire: 0,
        park: 0,
        frontage: false,
        abandon: 0,
      });
    }
    this.seedTerrain();
    this.recomputeAll();
  }

  // ── geometry helpers ──────────────────────────────────────────────────────

  idx(x: number, y: number): number {
    return y * GRID + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < GRID && y < GRID;
  }

  get(x: number, y: number): Tile | null {
    return this.inBounds(x, y) ? this.tiles[this.idx(x, y)] : null;
  }

  tileFor(index: number): Tile {
    return this.tiles[index];
  }

  defFor(tile: Tile): StructureDef | GrowDef | null {
    if (!tile.building) return null;
    return STRUCTURE_BY_ID.get(tile.building) ?? GROWN_BY_ID.get(tile.building) ?? null;
  }

  /** The map ships with a small river-free meadow, a ring of trees is decorative
   *  only; the playable grid starts empty so every city is the player's. */
  private seedTerrain(): void {
    this.rng = mulberry32(0x5eed ^ this.months);
  }

  // ── player actions ────────────────────────────────────────────────────────

  costOf(tool: ToolId): number {
    return TOOL_BY_ID.get(tool)?.cost ?? 0;
  }

  reasonCannotApply(tool: ToolId, x: number, y: number): string | null {
    const tile = this.get(x, y);
    if (!tile) return 'Outside the map';
    const def = TOOL_BY_ID.get(tool);
    if (!def) return 'Unknown tool';

    if (tool === 'inspect') return null;

    if (tool === 'bulldoze') {
      if (!tile.road && tile.zone === 0 && !tile.building) return 'Nothing here to clear';
      return null;
    }

    if (tool === 'road') {
      if (tile.road) return 'Already a road';
      if (tile.building) return 'Demolish the building first';
      return null;
    }

    if (def.zone) {
      if (tile.road) return 'Roads cannot be zoned';
      if (tile.building) return 'Already built';
      if (tile.zone === def.zone) return 'Already zoned';
      return null;
    }

    if (def.structure) {
      const structure = STRUCTURE_BY_ID.get(def.structure);
      if (!structure) return 'Unknown building';
      if (tile.road) return 'Can’t build on a road';
      if (tile.building) return 'Tile is occupied';
      if (this.totals.population < structure.unlockPop)
        return `Unlocks at ${structure.unlockPop} residents`;
      if (this.money < structure.cost) return 'Not enough money';
      return null;
    }

    return null;
  }

  /** Applies a tool to one tile. Returns true when something changed. */
  applyTool(tool: ToolId, x: number, y: number): boolean {
    if (this.reasonCannotApply(tool, x, y)) return false;
    const tile = this.tiles[this.idx(x, y)];
    const def = TOOL_BY_ID.get(tool)!;

    if (tool === 'inspect') return false;

    if (tool === 'bulldoze') {
      const cost = def.cost;
      if (this.money < cost) {
        this.events.emit<ToastEvent>('toast', { text: 'Not enough money to demolish', kind: 'warn' });
        return false;
      }
      this.money -= cost;
      tile.road = false;
      tile.zone = 0;
      tile.building = null;
      tile.level = 0;
      tile.growth = 0;
      tile.abandon = 0;
      tile.powered = false;
      tile.watered = false;
      this.events.emit<ChangeEvent>('changed', { indices: [this.idx(x, y)], kind: 'bulldoze' });
      this.refreshDerived();
      return true;
    }

    const cost = tool === 'road' ? def.cost : def.zone ? def.cost : def.cost;
    if (this.money < cost) {
      this.events.emit<ToastEvent>('toast', { text: 'Not enough money for that', kind: 'warn' });
      return false;
    }

    if (tool === 'road') {
      this.money -= cost;
      tile.road = true;
      tile.zone = 0;
      this.events.emit<ChangeEvent>('changed', { indices: [this.idx(x, y)], kind: 'road' });
      this.refreshDerived();
      return true;
    }

    if (def.zone) {
      this.money -= cost;
      tile.zone = def.zone;
      tile.growth = 0.05;
      this.events.emit<ChangeEvent>('changed', { indices: [this.idx(x, y)], kind: 'zone' });
      this.refreshDerived();
      return true;
    }

    if (def.structure) {
      const structure = STRUCTURE_BY_ID.get(def.structure)!;
      this.money -= structure.cost;
      // A civic building may replace a zoning designation on an empty tile.
      tile.zone = 0;
      tile.building = structure.id;
      tile.level = 0;
      tile.variant = Math.floor(this.rng() * 3);
      tile.growth = 0;
      this.events.emit<ChangeEvent>('changed', { indices: [this.idx(x, y)], kind: 'structure' });
      this.refreshDerived();
      return true;
    }

    return false;
  }

  // ── clock ─────────────────────────────────────────────────────────────────

  setSpeed(speed: number): void {
    this.speed = speed;
    this.events.emit('speed', speed);
  }

  get monthName(): string {
    return MONTH_NAMES[this.months % 12];
  }

  get year(): number {
    return 1 + Math.floor(this.months / 12);
  }

  get dateLabel(): string {
    return `${this.monthName} · Year ${this.year}`;
  }

  /** Frame update. Returns true when a month boundary was crossed. */
  update(dt: number): boolean {
    if (this.speed <= 0) return false;
    let advanced = false;
    this.progress += (dt * this.speed) / MONTH_SECONDS;
    let guard = 0;
    while (this.progress >= 1 && guard++ < 8) {
      this.progress -= 1;
      this.tickMonth();
      advanced = true;
    }
    return advanced;
  }

  private tickMonth(): void {
    this.months += 1;
    this.recomputeUtilities();
    this.recomputeCoverage();
    this.grow();
    this.refreshDerived();
    this.runBudget();
    this.updateMood();
    this.checkMilestones();

    this.history.push({
      month: this.months,
      population: this.totals.population,
      money: Math.round(this.money),
      happiness: Math.round(this.happiness),
    });
    if (this.history.length > 120) this.history.shift();

    this.events.emit('month', this.totals);
  }

  // ── simulation passes ─────────────────────────────────────────────────────

  private recomputeAll(): void {
    this.recomputeUtilities();
    this.recomputeCoverage();
    this.refreshDerived();
    this.updateMood();
  }

  /** After an edit we only need totals + utilities, not a full month tick. */
  private refreshDerived(): void {
    this.recomputeUtilities();
    this.refreshTotals();
  }

  private forEachStructure(fn: (tile: Tile, def: StructureDef, index: number) => void): void {
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (!tile.building) continue;
      const def = STRUCTURE_BY_ID.get(tile.building);
      if (def) fn(tile, def, i);
    }
  }

  private recomputeUtilities(): void {
    let supplyPower = 0;
    let supplyWater = 0;
    let demandPower = 0;
    let demandWater = 0;

    const suppliers: { index: number; power: number; water: number }[] = [];
    this.forEachStructure((tile, def, index) => {
      if (def.power < 0) {
        supplyPower += -def.power;
        suppliers.push({ index, power: 1, water: 0 });
      }
      if (def.water < 0) {
        supplyWater += -def.water;
        suppliers.push({ index, power: 0, water: 1 });
      }
      demandPower += Math.max(0, def.power) + def.jobs * 0.04;
      demandWater += Math.max(0, def.water) + def.jobs * 0.05;
    });

    const consumers: { index: number; power: number; water: number }[] = [];
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (!tile.building) {
        // A zoned tile with no building still draws a trickle so that newly
        // zoned land can grow: without connection a zone never develops.
        if (tile.zone !== 0) {
          demandPower += 0.4;
          demandWater += 0.4;
          consumers.push({ index: i, power: 0.4, water: 0.4 });
        }
        continue;
      }
      if (STRUCTURE_BY_ID.has(tile.building)) continue;
      const def = GROWN_BY_ID.get(tile.building);
      if (!def) continue;
      const p = def.power;
      const wt = def.water;
      demandPower += p;
      demandWater += wt;
      consumers.push({ index: i, power: p, water: wt });
    }

    const distToNearest = (index: number): number => {
      if (!suppliers.length) return 999;
      const x = index % GRID;
      const y = (index / GRID) | 0;
      let best = 999;
      for (const s of suppliers) {
        const sx = s.index % GRID;
        const sy = (s.index / GRID) | 0;
        const d = Math.abs(sx - x) + Math.abs(sy - y);
        if (d < best) best = d;
      }
      return best;
    };

    consumers.sort((a, b) => distToNearest(a.index) - distToNearest(b.index));

    let powerLeft = supplyPower;
    let waterLeft = supplyWater;
    for (const tile of this.tiles) {
      tile.powered = false;
      tile.watered = false;
    }
    // Structures always keep their own service (they produce it).
    this.forEachStructure((tile, def) => {
      tile.powered = def.power < 0 ? true : powerLeft > 0;
      tile.watered = def.water < 0 ? true : waterLeft > 0;
      if (def.power > 0) powerLeft -= def.power;
      if (def.water > 0) waterLeft -= def.water;
    });

    let powered = 0;
    let watered = 0;
    for (const c of consumers) {
      const tile = this.tiles[c.index];
      tile.powered = powerLeft >= c.power;
      tile.watered = waterLeft >= c.water;
      if (tile.powered) {
        powerLeft -= c.power;
        powered += 1;
      }
      if (tile.watered) {
        waterLeft -= c.water;
        watered += 1;
      }
    }

    this.totals.powerSupply = Math.round(supplyPower);
    this.totals.powerDemand = Math.round(demandPower);
    this.totals.waterSupply = Math.round(supplyWater);
    this.totals.waterDemand = Math.round(demandWater);
    this.totals.powered = powered;
    this.totals.watered = watered;
  }

  private recomputeCoverage(): void {
    for (const key of Object.keys(this.cov) as (keyof City['cov'])[]) this.cov[key].fill(0);
    this.pollution.fill(0);

    const stamp = (field: Float32Array, cx: number, cy: number, radius: number, strength: number) => {
      const r = Math.max(1, radius);
      const x0 = Math.max(0, cx - r);
      const x1 = Math.min(GRID - 1, cx + r);
      const y0 = Math.max(0, cy - r);
      const y1 = Math.min(GRID - 1, cy + r);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d > r) continue;
          const falloff = 1 - d / r;
          const value = strength * (0.35 + 0.65 * falloff);
          const i = this.idx(x, y);
          if (value > field[i]) field[i] = value;
        }
      }
    };

    this.forEachStructure((tile, def, index) => {
      const cx = index % GRID;
      const cy = (index / GRID) | 0;
      if (def.coverage) stamp(this.cov[def.coverage], cx, cy, def.radius, 1);
      if (def.pollution > 0) stamp(this.pollution, cx, cy, Math.round(3 + def.pollution * 4), def.pollution);
    });

    // Factories pollute their immediate surroundings a little.
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.building === 'I2' || tile.building === 'I3' || tile.building === 'I4') {
        stamp(this.pollution, i % GRID, (i / GRID) | 0, 3, 0.28);
      }
    }

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = this.idx(x, y);
        const tile = this.tiles[i];
        tile.school = this.cov.school[i];
        tile.health = this.cov.health[i];
        tile.police = this.cov.police[i];
        tile.fire = this.cov.fire[i];
        tile.park = this.cov.park[i];
        tile.pollution = this.pollution[i];
        tile.frontage = this.hasFrontage(x, y);

        // Land value is the long-term cap on building height, so the base has
        // to let a plain street reach level 2 without any services.
        let land = 30;
        land += tile.park * 16;
        land += (tile.school + tile.health + tile.police + tile.fire) * 2.6;
        land -= tile.pollution * 34;
        land += tile.road ? 4 : tile.frontage ? 3 : -3;
        land += 2;
        if (tile.building) {
          const def = this.defFor(tile);
          if (def && 'land' in def) land += def.land;
        }
        tile.land = Math.max(0, Math.min(100, land));
      }
    }
  }

  private hasFrontage(x: number, y: number): boolean {
    const check = (xx: number, yy: number) => this.get(xx, yy)?.road === true;
    return check(x - 1, y) || check(x + 1, y) || check(x, y - 1) || check(x, y + 1);
  }

  private levelCap(tile: Tile): number {
    if (tile.land < 34) return 1;
    if (tile.land < 46) return 2;
    if (tile.land < 58) return 3;
    return 4;
  }

  private grow(): void {
    const demandFor = (zone: ZoneType) => (zone === 1 ? this.demand.r : zone === 2 ? this.demand.c : this.demand.i);

    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.road) continue;
      if (tile.zone === 0) {
        if (tile.building && STRUCTURE_BY_ID.has(tile.building)) continue;
        continue;
      }
      if (tile.building && STRUCTURE_BY_ID.has(tile.building)) continue;

      const utilityOk = tile.powered && tile.watered;
      const accessOk = this.hasFrontage(i % GRID, (i / GRID) | 0);
      const demand = demandFor(tile.zone);
      const landBonus = 1 + Math.max(0, tile.land - 20) / 70;

      if (!tile.building) {
        if (!accessOk || !utilityOk || demand <= 0.02) {
          tile.growth = Math.max(0, tile.growth - 0.15);
          continue;
        }
        tile.growth += (0.28 + demand * 0.75) * landBonus * (tile.powered ? 1 : 0.4);
        if (tile.growth >= 1) {
          tile.growth = 0;
          tile.level = 1;
          tile.building = grownFor(tile.zone as 1 | 2 | 3, 1).id;
          tile.variant = Math.floor(this.rng() * 3);
          this.events.emit<ChangeEvent>('changed', { indices: [i], kind: 'grown' });
        }
        continue;
      }

      // Existing building: grow toward level cap, or decay when neglected.
      const cap = this.levelCap(tile);
      if (!utilityOk) {
        tile.abandon += 0.6;
        tile.growth = Math.max(-1, tile.growth - 0.3);
      } else {
        tile.abandon = Math.max(0, tile.abandon - 0.5);
        if (tile.level < cap && demand > 0.08) {
          tile.growth += (0.12 + demand * 0.34) * landBonus;
        } else if (tile.level >= cap) {
          tile.growth = 0;
        }
      }

      if (tile.growth >= 1 && tile.level < cap) {
        tile.growth = 0;
        tile.level = Math.min(4, tile.level + 1);
        tile.building = grownFor(tile.zone as 1 | 2 | 3, tile.level).id;
        this.events.emit<ChangeEvent>('changed', { indices: [i], kind: 'grown' });
      } else if ((tile.growth <= -1 || tile.abandon >= 8) && this.rng() < 0.3) {
        // Neglect eventually empties a building, but the roll keeps a blackout
        // from demolishing a whole district in the same month.
        tile.growth = 0;
        tile.building = null;
        tile.level = 0;
        tile.abandon = 0;
        this.events.emit<ChangeEvent>('changed', { indices: [i], kind: 'bulldoze' });
        this.events.emit<ToastEvent>('toast', {
          text: 'A building was abandoned — check power and water',
          kind: 'warn',
        });
      }

      // Under-covered industry can catch fire and burn down.
      if (tile.building && tile.zone === 3 && tile.fire < 0.12 && this.rng() < 0.018) {
        tile.building = null;
        tile.level = 0;
        tile.growth = 0;
        this.events.emit<ChangeEvent>('changed', { indices: [i], kind: 'bulldoze' });
        this.events.emit<ToastEvent>('toast', { text: 'Fire! A factory burned down', kind: 'bad' });
      }
    }
  }

  private refreshTotals(): void {
    let population = 0;
    let households = 0;
    let cJobs = 0;
    let iJobs = 0;
    let civicJobs = 0;
    let buildings = 0;
    let roads = 0;
    let upkeep = 0;
    let residentialTax = 0;
    let commercialTax = 0;
    let industrialTax = 0;

    for (const tile of this.tiles) {
      if (tile.road) roads += 1;
      if (!tile.building) continue;
      buildings += 1;
      const grown = GROWN_BY_ID.get(tile.building);
      if (grown) {
        upkeep += grown.upkeep + tile.level * 1.5;
        if (grown.zone === 1) {
          const occupancy = tile.powered && tile.watered ? 1 : 0.45;
          const mood = 0.75 + Math.min(0.25, tile.land / 300);
          population += Math.round(grown.pop * occupancy * mood);
          households += 1;
          residentialTax += grown.taxBase * occupancy;
        } else if (grown.zone === 2) {
          const occupancy = tile.powered && tile.watered ? 1 : 0.4;
          cJobs += Math.round(grown.jobs * occupancy);
          commercialTax += grown.taxBase * occupancy;
        } else {
          const occupancy = tile.powered && tile.watered ? 1 : 0.35;
          iJobs += Math.round(grown.jobs * occupancy);
          industrialTax += grown.taxBase * occupancy;
        }
        continue;
      }
      const def = STRUCTURE_BY_ID.get(tile.building);
      if (def) {
        upkeep += def.upkeep;
        civicJobs += def.jobs;
        if (def.power < 0) industrialTax += 40;
        if (def.water < 0) industrialTax += 20;
      }
    }

    const structureUpkeep = this.structures.reduce((sum, id) => {
      const def = STRUCTURE_BY_ID.get(id);
      return sum + (def ? def.upkeep : 0);
    }, 0);

    const workforce = Math.round(population * 0.58);
    const jobs = cJobs + iJobs + civicJobs;
    const unemployment =
      workforce > 0 ? Math.max(0, Math.min(1, (workforce - jobs) / Math.max(1, workforce))) : 0;

    const revenue =
      (residentialTax * this.taxes.r) / TAX_RATE_BASE +
      (commercialTax * this.taxes.c) / TAX_RATE_BASE +
      (industrialTax * this.taxes.i) / TAX_RATE_BASE;
    const interest = this.loan * 0.008;
    // Road maintenance is deliberately a visible line item: long streets must be
    // paid for by the districts they open up.
    const roadUpkeep = roads * ROAD_UPKEEP;
    const residentServices = population * POPULATION_UPKEEP;
    const expenses = upkeep + interest + roadUpkeep + residentServices;

    this.totals.population = population;
    this.totals.households = households;
    this.totals.jobs = jobs;
    this.totals.jobsCommercial = cJobs;
    this.totals.jobsIndustrial = iJobs;
    this.totals.jobsCivic = civicJobs;
    this.totals.civicUpkeep = Math.round(structureUpkeep + upkeep - structureUpkeep);
    this.totals.populationUpkeep = Math.round(population * POPULATION_UPKEEP);
    this.totals.workforce = workforce;
    this.totals.unemployment = unemployment;
    this.totals.buildings = buildings;
    this.totals.roads = roads;
    this.totals.revenue = Math.round(revenue);
    this.totals.expenses = Math.round(expenses);
    this.totals.net = Math.round(revenue - expenses);
    this.totals.happiness = Math.round(this.happiness);
    this.civicUpkeep = structureUpkeep;
  }

  /** Upkeep of player-placed structures (used by the budget panel). */
  civicUpkeep = 0;

  private get structures(): string[] {
    const ids: string[] = [];
    for (const tile of this.tiles) {
      if (tile.building && STRUCTURE_BY_ID.has(tile.building)) ids.push(tile.building);
    }
    return ids;
  }

  private runBudget(): void {
    this.money += this.totals.net;
    if (this.money < 0) {
      this.money = 0;
      // Bail out only while the city is still credit-worthy; past that the
      // treasury simply runs dry and the player has to fix the budget.
      if (this.loan < 40000) {
        const amount = Math.min(4000, 40000 - this.loan);
        this.loan += amount;
        this.money += amount;
        this.events.emit<ToastEvent>('toast', {
          text: `Treasury empty — emergency bond of §${amount} issued`,
          kind: 'bad',
        });
      } else {
        this.events.emit<ToastEvent>('toast', {
          text: 'The city is out of money. Cut spending or raise taxes.',
          kind: 'bad',
        });
      }
      this.happiness = Math.max(0, this.happiness - 4);
    }
  }

  private updateMood(): void {
    let weight = 0;
    let service = 0;
    let pollution = 0;
    let land = 0;
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (!tile.building) continue;
      const grown = GROWN_BY_ID.get(tile.building);
      if (!grown || grown.zone !== 1) continue;
      const w = Math.max(1, grown.pop);
      service += w * (tile.school + tile.health + tile.police + tile.fire + tile.park) / 5;
      pollution += w * tile.pollution;
      land += w * tile.land;
      weight += w;
    }

    const serviceAvg = weight ? service / weight : 0;
    const pollutionAvg = weight ? pollution / weight : 0;
    const landAvg = weight ? land / weight : 24;
    const taxPressure = Math.max(0, (this.taxes.r - TAX_RATE_BASE) * 1.6);
    const unemployment = this.totals.unemployment;

    let target =
      46 + serviceAvg * 44 + (landAvg - 24) * 0.3 - pollutionAvg * 30 - taxPressure - unemployment * 32 +
      (unemployment < 0.05 && this.totals.population > 100 ? 5 : 0);
    if (this.totals.powerDemand > 0 && this.totals.powerSupply < this.totals.powerDemand) target -= 8;
    if (this.totals.waterDemand > 0 && this.totals.waterSupply < this.totals.waterDemand) target -= 7;
    target = Math.max(12, Math.min(100, target));
    this.happiness += (target - this.happiness) * 0.35;

    // Surface a shortage once a month instead of letting players guess.
    const powerShort = this.totals.powerDemand > this.totals.powerSupply + 1;
    const waterShort = this.totals.waterDemand > this.totals.waterSupply + 1;
    if (powerShort) {
      this.events.emit<ToastEvent>('toast', {
        text: `Power shortage — ${Math.max(0, this.totals.buildings - this.totals.powered)} buildings unpowered`,
        kind: 'warn',
      });
    } else if (waterShort) {
      this.events.emit<ToastEvent>('toast', {
        text: `Water shortage — ${Math.max(0, this.totals.buildings - this.totals.watered)} buildings dry`,
        kind: 'warn',
      });
    }

    // Demand: jobs pull residents, residents pull shops, population pulls industry.
    const pop = this.totals.population;
    const jobs = this.totals.jobs;
    const cJobs = this.totals.jobsCommercial;
    const iJobs = this.totals.jobsIndustrial;
    const rTarget = 0.3 + (jobs - pop * 0.45) / Math.max(40, pop * 0.6) + (this.happiness - 50) / 110;
    const cTarget = (pop * 0.2 - cJobs) / Math.max(18, pop * 0.12);
    const iTarget = (pop * 0.14 - iJobs) / Math.max(12, pop * 0.09);
    const clamp = (v: number) => Math.max(-0.2, Math.min(1, v));
    this.demand.r += (clamp(rTarget) - this.demand.r) * 0.4;
    this.demand.c += (clamp(cTarget) - this.demand.c) * 0.4;
    this.demand.i += (clamp(iTarget) - this.demand.i) * 0.4;

    this.totals.happiness = Math.round(this.happiness);
  }

  private checkMilestones(): void {
    const pop = this.totals.population;
    const milestone = [...MILESTONES].reverse().find((m) => pop >= m.pop);
    if (milestone && milestone.pop > this.lastMilestone) {
      this.lastMilestone = milestone.pop;
      this.events.emit<ToastEvent>('toast', { text: `🏅 ${milestone.label}`, kind: 'good' });
      this.events.emit('milestone', milestone);
    }
  }

  // ── finance helpers ───────────────────────────────────────────────────────

  setTax(kind: 'r' | 'c' | 'i', value: number): void {
    this.taxes[kind] = Math.max(0, Math.min(20, Math.round(value)));
    this.updateMood();
    this.refreshTotals();
  }

  borrow(amount = 10000): boolean {
    if (this.loan + amount > 200000) {
      this.events.emit<ToastEvent>('toast', { text: 'Bond limit reached', kind: 'warn' });
      return false;
    }
    this.loan += amount;
    this.money += amount;
    this.refreshTotals();
    this.events.emit<ToastEvent>('toast', { text: `Bond issued: +§${amount}`, kind: 'info' });
    return true;
  }

  repay(amount = 10000): boolean {
    const pay = Math.min(amount, this.loan, this.money);
    if (pay <= 0) return false;
    this.loan -= pay;
    this.money -= pay;
    this.refreshTotals();
    this.events.emit<ToastEvent>('toast', { text: `Bond repaid: −§${pay}`, kind: 'good' });
    return true;
  }

  rename(name: string): void {
    const trimmed = name.trim().slice(0, 28);
    if (trimmed) this.name = trimmed;
  }

  // ── serialisation ─────────────────────────────────────────────────────────

  serialize(): Record<string, unknown> {
    const n = this.tiles.length;
    const zones: string[] = [];
    const roads: string[] = [];
    const levels: string[] = [];
    const variants: string[] = [];
    const growth: string[] = [];
    const buildings: string[] = [];
    for (let i = 0; i < n; i++) {
      const t = this.tiles[i];
      zones.push(String(t.zone));
      roads.push(t.road ? '1' : '0');
      levels.push(String(t.level));
      variants.push(String(t.variant));
      growth.push(String(Math.round(t.growth * 100)));
      buildings.push(t.building ?? '');
    }
    return {
      v: 1,
      name: this.name,
      money: Math.round(this.money),
      loan: Math.round(this.loan),
      months: this.months,
      taxes: { ...this.taxes },
      happiness: this.happiness,
      demand: { ...this.demand },
      lastMilestone: this.lastMilestone,
      history: this.history,
      zones: zones.join(''),
      roads: roads.join(''),
      levels: levels.join(','),
      variants: variants.join(','),
      growth: growth.join(','),
      buildings: buildings.join(','),
    };
  }

  load(data: Record<string, unknown>): void {
    const n = this.tiles.length;
    this.name = typeof data.name === 'string' ? data.name : this.name;
    this.money = Number(data.money ?? START_MONEY);
    this.loan = Number(data.loan ?? 0);
    this.months = Number(data.months ?? 0);
    this.happiness = Number(data.happiness ?? 70);
    this.lastMilestone = Number(data.lastMilestone ?? 0);
    this.speed = 0;
    if (data.taxes && typeof data.taxes === 'object') {
      const t = data.taxes as Record<string, number>;
      this.taxes = {
        r: Number(t.r ?? TAX_RATE_BASE),
        c: Number(t.c ?? TAX_RATE_BASE),
        i: Number(t.i ?? TAX_RATE_BASE),
      };
    }
    if (data.demand && typeof data.demand === 'object') {
      const d = data.demand as Record<string, number>;
      this.demand = { r: Number(d.r ?? 0.5), c: Number(d.c ?? 0.4), i: Number(d.i ?? 0.3) };
    }
    this.history = Array.isArray(data.history) ? (data.history as StatsPoint[]).slice(-120) : [];

    const zones = String(data.zones ?? '');
    const roads = String(data.roads ?? '');
    const levels = String(data.levels ?? '').split(',');
    const variants = String(data.variants ?? '').split(',');
    const growth = String(data.growth ?? '').split(',');
    const buildings = String(data.buildings ?? '').split(',');

    for (let i = 0; i < n; i++) {
      const t = this.tiles[i];
      const zone = zones.length > i ? Number(zones[i]) : 0;
      t.zone = (zone === 1 || zone === 2 || zone === 3 ? zone : 0) as ZoneType;
      t.road = roads.length > i ? roads[i] === '1' : false;
      t.level = Number(levels[i] ?? 0) || 0;
      t.variant = Number(variants[i] ?? 0) || 0;
      t.growth = (Number(growth[i] ?? 0) || 0) / 100;
      const b = (buildings[i] ?? '').trim();
      t.building = b && (STRUCTURE_BY_ID.has(b) || GROWN_BY_ID.has(b)) ? b : null;
      t.abandon = 0;
    }
    this.recomputeAll();
    this.refreshTotals();
    this.events.emit('changed', { indices: [], kind: 'bulldoze' } as ChangeEvent);
  }

  reset(): void {
    for (const tile of this.tiles) {
      tile.zone = 0;
      tile.road = false;
      tile.building = null;
      tile.level = 0;
      tile.variant = 0;
      tile.growth = 0;
      tile.abandon = 0;
      tile.powered = false;
      tile.watered = false;
      tile.land = 22;
      tile.pollution = 0;
      tile.school = 0;
      tile.health = 0;
      tile.police = 0;
      tile.fire = 0;
      tile.park = 0;
      tile.frontage = false;
    }
    this.money = START_MONEY;
    this.loan = 0;
    this.months = 0;
    this.happiness = 70;
    this.speed = 0;
    this.progress = 0;
    this.taxes = { r: TAX_RATE_BASE, c: TAX_RATE_BASE, i: TAX_RATE_BASE };
    this.demand = { r: 0.55, c: 0.35, i: 0.3 };
    this.history = [];
    this.lastMilestone = 0;
    this.recomputeAll();
    this.refreshTotals();
    this.events.emit('changed', { indices: [], kind: 'bulldoze' } as ChangeEvent);
  }

  /** Everything the toolbar / info panel needs in one place. */
  serviceCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const tile of this.tiles) {
      if (tile.building && STRUCTURE_BY_ID.has(tile.building)) {
        counts[tile.building] = (counts[tile.building] ?? 0) + 1;
      }
    }
    return counts;
  }

  grownCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const tile of this.tiles) {
      if (tile.building && GROWN_BY_ID.has(tile.building)) {
        counts[tile.building] = (counts[tile.building] ?? 0) + 1;
      }
    }
    return counts;
  }

  /** Unused-but-useful accessor for the guide panel. */
  get growDefs(): GrowDef[] {
    return GROWN;
  }

  get structureDefs(): StructureDef[] {
    return STRUCTURES;
  }
}
