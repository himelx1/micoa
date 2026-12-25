/**
 * Civica balance harness.
 *
 * Bundles the simulation (no DOM) and plays it with a simple, honest bot: lay
 * roads, zone what demand asks for, keep utilities ahead of demand, add
 * services as the population grows, never borrow. Prints a monthly timeline and
 * fails if the economy or the growth curve collapses.
 *
 * Usage: node scripts/balance-test.mjs [years]
 */
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = resolve(here, '../node_modules/.cache/civica');
mkdirSync(cacheDir, { recursive: true });
const outfile = resolve(cacheDir, 'city-sim.mjs');

await build({
  entryPoints: [resolve(here, '../src/sim/City.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'error',
});

const { City } = await import(`file://${outfile}`);

const YEARS = Number(process.argv[2] || 30);
const MONTHS = YEARS * 12;

const city = new City(20261225);
const log = [];
const spend = (tool, x, y) => city.applyTool(tool, x, y);

const freeSpotNearRoad = (zoneHint) => {
  const roads = [];
  for (let i = 0; i < city.tiles.length; i++) if (city.tiles[i].road) roads.push(i);
  if (!roads.length) return null;
  const candidates = [];
  for (const index of roads) {
    const x = index % 64;
    const y = (index / 64) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const tile = city.get(nx, ny);
      if (!tile || tile.road || tile.building) continue;
      if (zoneHint === 'any' || tile.zone === zoneHint) candidates.push([nx, ny]);
    }
  }
  if (!candidates.length) return null;
  return candidates[(candidates.length / 2) | 0];
};

const emptySpot = (minGap = 0) => {
  // Something like a services planner: scatter civic buildings with spacing.
  for (let y = 4; y < 52; y += 3) {
    for (let x = 4; x < 52; x += 3) {
      const tile = city.get(x, y);
      if (!tile || tile.road || tile.building || tile.zone !== 0) continue;
      if (minGap > 0) {
        let tooClose = false;
        for (let dy = -minGap; dy <= minGap && !tooClose; dy++) {
          for (let dx = -minGap; dx <= minGap && !tooClose; dx++) {
            const other = city.get(x + dx, y + dy);
            if (other?.building) tooClose = true;
          }
        }
        if (tooClose) continue;
      }
      return [x, y];
    }
  }
  return null;
};

const roadRow = (y, x0, x1) => {
  for (let x = x0; x <= x1; x++) if (!city.get(x, y)?.road) spend('road', x, y);
};
const roadCol = (x, y0, y1) => {
  for (let y = y0; y <= y1; y++) if (!city.get(x, y)?.road) spend('road', x, y);
};

// ── opening move: a crossroads with zoning on both sides ────────────────────
roadRow(28, 6, 50);
roadCol(28, 6, 50);
roadRow(22, 10, 46);
roadRow(34, 10, 46);
for (let i = 7; i <= 49; i++) {
  for (const [x, y] of [[i, 27], [i, 29], [i, 21], [i, 23], [i, 33], [i, 35]]) {
    if (city.get(x, y)?.zone === 0) spend('zone-r', x, y);
  }
  for (const [x, y] of [[27, i], [29, i]]) {
    if (city.get(x, y)?.zone === 0) spend('zone-c', x, y);
  }
}
const place = (id) => {
  const spot = emptySpot(2);
  if (!spot) return false;
  return spend(id, spot[0], spot[1]);
};

let monthsWithDeficit = 0;
let worstMoney = city.money;

for (let month = 1; month <= MONTHS; month++) {
  city.setSpeed(4);
  city.update(0.6);
  city.setSpeed(0);

  if (month % 6 === 0) {
    // Utilities first, with headroom.
    if (city.loan < 2000) {
      while (city.totals.powerDemand * 1.12 > city.totals.powerSupply) {
        if (city.money - 2400 < 4000) break;
        if (!place('power')) break;
      }
      while (city.totals.waterDemand * 1.15 > city.totals.waterSupply) {
        if (city.money - 1100 < 3000) break;
        if (!place('water')) break;
      }
    }

    // Services scaled to population.
    const pop = city.totals.population;
    const counts = city.serviceCounts();
    const quota = [
      ['school', Math.ceil(pop / 450), 1800],
      ['police', Math.ceil(pop / 650), 2000],
      ['fire', Math.ceil(pop / 650), 1900],
      ['clinic', Math.ceil(pop / 800), 1200],
      ['park', Math.ceil(pop / 320), 420],
    ];
    for (const [id, target, cost] of quota) {
      if ((counts[id] ?? 0) >= target) continue;
      if (city.money - cost < 6000) continue;
      if (city.totals.net < 150) continue;
      place(id);
    }

    // Expand the road grid when the treasury is healthy.
    if (city.money > 16000) {
      const y = 16 + ((month / 6) % 4) * 8;
      const x = 16 + ((month / 6) % 4) * 8;
      roadRow(y, 8, 48);
      roadCol(x, 8, 48);
    }

    // Zone what the city is asking for.
    for (const [demandKey, zone, limit] of [
      ['r', 1, 10],
      ['c', 2, 4],
      ['i', 3, 4],
    ]) {
      if (city.demand[demandKey] < 0.25) continue;
      for (let n = 0; n < limit; n++) {
        const spot = freeSpotNearRoad(0);
        if (!spot) break;
        if (city.money - (zone === 1 ? 12 : zone === 2 ? 16 : 20) < 1500) break;
        const tool = zone === 1 ? 'zone-r' : zone === 2 ? 'zone-c' : 'zone-i';
        if (!spend(tool, spot[0], spot[1])) break;
      }
    }
  }

  worstMoney = Math.min(worstMoney, city.money);
  if (city.totals.net < -1200) monthsWithDeficit += 1;

  if (month % 36 === 0) {
    log.push(
      `y${(month / 12).toFixed(0).padStart(2)} pop ${String(city.totals.population).padStart(5)} · ` +
        `jobs ${String(city.totals.jobs).padStart(4)} · happy ${String(Math.round(city.happiness)).padStart(3)} · ` +
        `money §${Math.round(city.money).toLocaleString('en-US').padStart(7)} · ` +
        `loan §${city.loan.toLocaleString('en-US')} · demand R${city.demand.r.toFixed(2)} C${city.demand.c.toFixed(2)} I${city.demand.i.toFixed(2)} · ` +
        `buildings ${city.totals.buildings}`,
    );
  }
}

const levels = {};
for (const tile of city.tiles) if (tile.building) levels[tile.building] = (levels[tile.building] ?? 0) + 1;

console.log(log.join('\n'));
console.log('\nlevels:', JSON.stringify(levels));
console.log(
  `final: pop ${city.totals.population} · jobs ${city.totals.jobs} · happy ${Math.round(city.happiness)} · ` +
    `money §${Math.round(city.money)} · loan §${Math.round(city.loan)} · revenue §${city.totals.revenue}/mo · expenses §${city.totals.expenses}/mo`,
);
console.log(`worst treasury §${Math.round(worstMoney)} · deficit months ${monthsWithDeficit}`);

const checks = [];
const fail = (message) => {
  checks.push(`✗ ${message}`);
  process.exitCode = 1;
};
const pass = (message) => checks.push(`✓ ${message}`);

if (city.totals.population >= 700) pass(`population grew to ${city.totals.population}`);
else fail(`population only reached ${city.totals.population} (target 700 in ${YEARS}y)`);

const upgraded = Object.keys(levels).filter((id) => /^[RCI][234]$/.test(id));
if (upgraded.length >= 3) pass(`buildings upgrade through levels (${upgraded.join(', ')})`);
else fail(`almost nothing upgraded: ${upgraded.join(', ') || 'none'}`);

if (city.happiness >= 55) pass(`happiness ${Math.round(city.happiness)}`);
else fail(`happiness stuck at ${Math.round(city.happiness)} (target 55)`);

if (city.money > 0 && city.loan < 60000) pass(`solvent: §${Math.round(city.money)}, loan §${Math.round(city.loan)}`);
else fail(`treasury collapsed: §${Math.round(city.money)}, loan §${Math.round(city.loan)}`);

console.log('\n' + checks.join('\n'));
