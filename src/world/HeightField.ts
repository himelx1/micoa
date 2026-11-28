/**
 * Deterministic height field for the Mountain Kingdom.
 *
 * heightAt(x, z) composes, in order:
 *   1. base noise stack (rolling land + ridged mountain ranges)
 *   2. river carving (toward each riverbed elevation)
 *   3. lake basins (toward each lakebed)
 *   4. POI plateaus (villages/towns flattened toward their computed elevation)
 *   5. path smoothing (trails pulled toward their smoothed elevation)
 *
 * The same function is used for chunk meshes, physics queries and scattering,
 * so seams always match and no baked data is required.
 */
import { Noise2D } from './noise';
import { LAKES, PATHS, POIS, RIVERS, WORLD_HALF, WORLD_SEED } from './WorldData';
import { clamp, smoothstep } from '../core/utils';

interface Seg {
  ax: number; az: number; bx: number; bz: number;
  y0: number; y1: number; width: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

export interface WaterSample {
  level: number;
  kind: 'lake' | 'river';
  id: string;
}

function segDistance(ax: number, az: number, bx: number, bz: number, px: number, pz: number): { d: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cz = az + dz * t;
  return { d: Math.hypot(px - cx, pz - cz), t };
}

export class HeightField {
  private n1: Noise2D;
  private n2: Noise2D;
  private n3: Noise2D;

  private riverSegs: Seg[] = [];
  private pathSegs: Seg[] = [];
  private poiElev = new Map<string, number>();

  constructor() {
    this.n1 = new Noise2D(WORLD_SEED);
    this.n2 = new Noise2D(WORLD_SEED + 101);
    this.n3 = new Noise2D(WORLD_SEED + 202);

    this.buildRivers();
    this.computePoiElevations();
    this.buildPaths();
  }

  /* -------------------------------------------------- base terrain --------- */

  private base(x: number, z: number): number {
    const n1 = this.n1;
    let h = 15
      + n1.fbm(x * 0.0007, z * 0.0007, 4) * 26
      + n1.fbm(x * 0.0031 + 40, z * 0.0031 - 17, 4) * 9
      + n1.fbm(x * 0.014 - 9, z * 0.014 + 5, 3) * 1.5;

    // mountain masks: northern range + eastern highlands + noise breakup
    const north = smoothstep(clamp((-180 - z) / 340, 0, 1));
    const east = smoothstep(clamp((x - 470) / 360, 0, 1)) * 0.65;
    const breakup = clamp(this.n2.fbm(x * 0.0011 + 60, z * 0.0011 + 30, 3) * 0.9 + 0.25, 0, 1);
    const mask = clamp(north + east * breakup, 0, 1);

    if (mask > 0.02) {
      const r = this.n2.ridged(x * 0.0017, z * 0.0017, 5);
      h += Math.pow(r, 1.4) * 175 * mask * mask;
      h += this.n3.fbm(x * 0.004 + 5, z * 0.004 - 11, 3) * 14 * mask;
    }

    return h;
  }

  /* -------------------------------------------------- rivers --------------- */

  private buildRivers(): void {
    for (const river of RIVERS) {
      const pts = river.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        this.riverSegs.push({
          ax: a.x, az: a.z, bx: b.x, bz: b.z, y0: a.y, y1: b.y,
          width: river.width,
          minX: Math.min(a.x, b.x) - river.width * 3, maxX: Math.max(a.x, b.x) + river.width * 3,
          minZ: Math.min(a.z, b.z) - river.width * 3, maxZ: Math.max(a.z, b.z) + river.width * 3,
        });
      }
    }
  }

  /* -------------------------------------------------- path prep ------------ */

  private computePoiElevations(): void {
    for (const poi of POIS) {
      let sum = 0;
      const N = 5;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const r = i === 0 ? 0 : poi.flattenRadius * 0.35;
        sum += this.base(poi.x + Math.cos(a) * r, poi.z + Math.sin(a) * r);
      }
      this.poiElev.set(poi.id, sum / N);
    }
  }

  private buildPaths(): void {
    for (const path of PATHS) {
      const ys = path.points.map(([x, z]) => this.base(x, z));
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 1; i < ys.length - 1; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
      }
      const pts = path.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        this.pathSegs.push({
          ax: a[0], az: a[1], bx: b[0], bz: b[1],
          y0: ys[i], y1: ys[i + 1],
          width: path.width,
          minX: Math.min(a[0], b[0]) - path.width * 3, maxX: Math.max(a[0], b[0]) + path.width * 3,
          minZ: Math.min(a[1], b[1]) - path.width * 3, maxZ: Math.max(a[1], b[1]) + path.width * 3,
        });
      }
    }
  }

  /* -------------------------------------------------- queries -------------- */

  /** Terrain height (Y) at world position. */
  heightAt(x: number, z: number): number {
    let h = this.base(x, z);

    // rivers
    for (const seg of this.riverSegs) {
      if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
      const { d, t } = segDistance(seg.ax, seg.az, seg.bx, seg.bz, x, z);
      const w = seg.width * 1.7;
      if (d < w) {
        const riverBed = seg.y0 + (seg.y1 - seg.y0) * t - 1.9;
        const f = 1 - smoothstep(clamp((d - seg.width * 0.3) / (w - seg.width * 0.3), 0, 1));
        h = h + (riverBed - h) * f;
      }
    }

    // lakes
    for (const lake of LAKES) {
      const dist = Math.hypot(x - lake.x, z - lake.z);
      if (dist > lake.radius + 45) continue;
      const f = 1 - smoothstep(clamp((dist - lake.radius * 0.75) / (lake.radius * 0.55), 0, 1));
      h = h + (lake.bed - h) * f;
    }

    // POI plateaus
    for (const poi of POIS) {
      const elev = this.poiElev.get(poi.id)!;
      const dist = Math.hypot(x - poi.x, z - poi.z);
      if (dist > poi.flattenRadius + 30) continue;
      const f = 1 - smoothstep(clamp((dist - poi.flattenRadius * 0.72) / (poi.flattenRadius * 0.56), 0, 1));
      h = h + (elev - h) * f;
    }

    // paths (soften + flatten)
    let bestD = Infinity;
    let bestY = 0;
    for (const seg of this.pathSegs) {
      if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
      const { d, t } = segDistance(seg.ax, seg.az, seg.bx, seg.bz, x, z);
      if (d < bestD) {
        bestD = d;
        bestY = seg.y0 + (seg.y1 - seg.y0) * t;
        if (bestD < 1) break;
      }
    }
    if (bestD < 12) {
      const w = 3.6;
      const f = (1 - smoothstep(clamp((bestD - w * 0.5) / (w * 1.9), 0, 1))) * 0.72;
      h = h + (bestY - h) * f;
    }

    return h;
  }

  /** 0..1 path coverage for splat shading. */
  pathFactorAt(x: number, z: number): number {
    let best = Infinity;
    for (const seg of this.pathSegs) {
      if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
      const { d } = segDistance(seg.ax, seg.az, seg.bx, seg.bz, x, z);
      if (d < best) {
        best = d;
        if (best < 1) break;
      }
    }
    if (best > 9) return 0;
    return 1 - smoothstep(clamp((best - 2.0) / 7, 0, 1));
  }

  /** Water surface level at position, or null if on dry land. */
  waterAt(x: number, z: number): WaterSample | null {
    for (const lake of LAKES) {
      const dist = Math.hypot(x - lake.x, z - lake.z);
      if (dist < lake.radius + 6) return { level: lake.level, kind: 'lake', id: lake.id };
    }
    for (const river of RIVERS) {
      const pts = river.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const { d, t } = segDistance(a.x, a.z, b.x, b.z, x, z);
        if (d < river.width * 1.05) {
          return { level: a.y + (b.y - a.y) * t, kind: 'river', id: river.id };
        }
      }
    }
    return null;
  }

  /** Surface normal via finite differences. */
  normalAt(x: number, z: number, eps = 0.9): [number, number, number] {
    const hL = this.heightAt(x - eps, z);
    const hR = this.heightAt(x + eps, z);
    const hD = this.heightAt(x, z - eps);
    const hU = this.heightAt(x, z + eps);
    const nx = hL - hR;
    const nz = hD - hU;
    const ny = 2 * eps;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  }

  /** Slope in [0, 1] where 0 is flat. */
  slopeAt(x: number, z: number): number {
    const [, ny] = this.normalAt(x, z, 1.2);
    return clamp(1 - ny, 0, 1);
  }

  /** Biome identifier used by scattering & ambience. */
  biomeAt(x: number, z: number): 'meadow' | 'forest' | 'alpine' | 'rock' | 'snow' | 'shore' {
    const h = this.heightAt(x, z);
    const slope = this.slopeAt(x, z);
    const moisture = this.n3.fbm(x * 0.0016, z * 0.0016, 3);
    if (h > 118 + moisture * 22) return slope > 0.45 ? 'rock' : 'snow';
    if (h > 78) return slope > 0.5 ? 'rock' : 'alpine';
    if (slope > 0.55) return 'rock';
    let shore = false;
    for (const lake of LAKES) {
      const d = Math.hypot(x - lake.x, z - lake.z);
      if (d < lake.radius + 14 && h < lake.level + 2.5) shore = true;
    }
    if (shore) return 'shore';
    if (moisture > 0.06 && h < 74) return 'forest';
    return 'meadow';
  }

  /** True when (x, z) is inside the world bounds with a small margin. */
  inBounds(x: number, z: number): boolean {
    return x > -WORLD_HALF + 8 && x < WORLD_HALF - 8 && z > -WORLD_HALF + 8 && z < WORLD_HALF - 8;
  }

  /** Computed plateau elevation for a POI (used by spawning & placement). */
  poiElevation(id: string): number {
    return this.poiElev.get(id) ?? 10;
  }
}
