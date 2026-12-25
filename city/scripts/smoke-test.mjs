/**
 * Civica headless smoke test.
 *
 * Boots the built game in Chromium (SwiftShader WebGL), checks for console
 * errors, then drives the simulation through the `window.civica` debug handle:
 * lays a road grid, zones districts, adds utilities and services, runs a few
 * in-game years and asserts the city actually grew. Screenshots land in
 * city/shots/.
 *
 * Usage: node scripts/smoke-test.mjs [baseUrl]
 */
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { mkdirSync, existsSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:4174';
mkdirSync(new URL('../shots/', import.meta.url), { recursive: true });
const shots = new URL('../shots/', import.meta.url);

if (existsSync('/tmp/al2023/lib')) {
  process.env.LD_LIBRARY_PATH = `/tmp/al2023/lib${process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : ''}`;
}

const errors = [];
const logs = [];

const browser = await puppeteer.launch({
  args: [
    ...chromium.args,
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,800',
  ],
  executablePath: await chromium.executablePath(),
  headless: true,
  defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
});

const fail = (message) => {
  console.error(`✗ ${message}`);
  process.exitCode = 1;
};

try {
  const page = await browser.newPage();
  page.on('console', (msg) => {
    const text = `[${msg.type()}] ${msg.text()}`;
    logs.push(text);
    if (msg.type() === 'error') errors.push(text);
  });
  page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}\n${err.stack}`));

  console.log('→ loading', BASE);
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForFunction('window.civicaReady === true', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 900));

  const boot = await page.evaluate(() => ({
    hasCity: Boolean(window.civica?.city),
    canvas: Boolean(document.querySelector('#scene')),
    hud: Boolean(document.querySelector('.hud')),
    tools: document.querySelectorAll('.tool').length,
    fps: document.documentElement.dataset.fps ?? 'n/a',
  }));
  console.log('✓ boot', JSON.stringify(boot));
  if (!boot.hasCity) fail('city model missing');
  if (boot.tools < 10) fail(`expected the full toolbar, found ${boot.tools} tools`);
  await page.screenshot({ path: new URL('01-empty.png', shots).pathname });
  console.log('✓ screenshot: empty map');

  // ── build a small city through the public API ──────────────────────────
  const build = await page.evaluate(() => {
    const { city } = window.civica;
    city.setSpeed(0);
    const log = [];
    let spent = 0;
    const spend = (tool, x, y) => {
      const before = city.money;
      const ok = city.applyTool(tool, x, y);
      if (ok) spent += before - city.money;
      return ok;
    };

    // Money is generous for the test so the layout isn't rationed.
    city.money = 400000;

    // Two avenues crossing the map.
    for (let i = 10; i < 46; i++) {
      spend('road', i, 27);
      spend('road', 27, i);
    }
    // Zone blocks beside each avenue.
    for (let i = 12; i < 44; i++) {
      for (let d = 1; d <= 3; d++) {
        spend('zone-r', i, 27 - d);
        spend('zone-r', i, 27 + d);
        spend('zone-c', 27 - d, i);
        spend('zone-i', 27 + d, i);
      }
    }
    // Utilities + services.
    spend('power', 14, 14);
    spend('power', 40, 40);
    spend('water', 16, 40);
    spend('water', 40, 16);
    spend('school', 20, 20);
    spend('school', 34, 34);
    spend('clinic', 24, 32);
    spend('police', 32, 22);
    spend('park', 18, 26);
    spend('park', 22, 30);
    spend('plaza', 30, 30);

    // Run five in-game years at the fastest speed.
    city.setSpeed(4);
    for (let step = 0; step < 100; step++) city.update(0.6);
    city.setSpeed(0);

    log.push(`population=${city.totals.population}`);
    log.push(`buildings=${city.totals.buildings}`);
    log.push(`money=${Math.round(city.money)}`);
    log.push(`happiness=${Math.round(city.happiness)}`);
    log.push(`power=${city.totals.powerSupply}/${city.totals.powerDemand}`);
    log.push(`water=${city.totals.waterSupply}/${city.totals.waterDemand}`);
    log.push(`growthTiles=${city.tiles.filter((t) => t.building).length}`);
    log.push(`spent=${spent}`);

    return {
      log,
      population: city.totals.population,
      buildings: city.totals.buildings,
      happiness: city.happiness,
      months: city.months,
      serialized: JSON.stringify(city.serialize()).length,
    };
  });
  console.log('✓ simulation', build.log.join(' · '));
  if (build.population < 50) fail(`population did not grow (${build.population})`);
  if (build.buildings < 40) fail(`too few buildings grew (${build.buildings})`);
  if (build.months < 60) fail(`simulation clock did not advance (${build.months})`);

  // ── camera, overlays, save/load ────────────────────────────────────────
  const uiCheck = await page.evaluate(() => {
    const { renderer, ui, city } = window.civica;
    renderer.rig.zoomBy(1.6);
    renderer.rig.rotate(1);
    ui.setOverlay('power');
    ui.openPanel('budget');
    const saved = city.serialize();
    const before = city.totals.population;
    city.load(saved);
    return { popMatches: city.totals.population === before, panel: document.querySelector('.panel').className };
  });
  console.log('✓ ui/serialise', JSON.stringify(uiCheck));
  if (!uiCheck.popMatches) fail('save → load round trip changed the population');

  await new Promise((r) => setTimeout(r, 700));
  await page.screenshot({ path: new URL('02-city.png', shots).pathname });
  console.log('✓ screenshot: grown city');

  await page.evaluate(() => {
    window.civica.ui.setOverlay('none');
    window.civica.ui.closePanel();
    window.civica.renderer.rig.zoomBy(0.55);
    window.civica.renderer.rig.setYawIndex(2);
  });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: new URL('03-overview.png', shots).pathname });

  // Mobile viewport pass.
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await new Promise((r) => setTimeout(r, 600));
  await page.evaluate(() => {
    window.civica.ui.setOverlay('zones');
    window.civica.ui.openPanel('city');
  });
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: new URL('04-mobile.png', shots).pathname });
  console.log('✓ screenshot: mobile');

  const overflow = await page.evaluate(() => ({
    docWidth: document.documentElement.scrollWidth,
    winWidth: window.innerWidth,
    toolsOverflow: document.querySelector('.toolbar').scrollWidth > 0,
  }));
  if (overflow.docWidth > overflow.winWidth + 2) fail(`horizontal overflow on mobile (${overflow.docWidth} > ${overflow.winWidth})`);

  if (errors.length) {
    console.log(`\n--- console errors (${errors.length}) ---`);
    errors.slice(0, 12).forEach((e) => console.log(e));
    fail(`${errors.length} console errors`);
  } else {
    console.log('✓ no console errors');
  }
} catch (err) {
  fail(`smoke test crashed: ${err.message}`);
  console.error(err);
} finally {
  await browser.close();
}

if (process.exitCode) {
  console.log('\n--- last console lines ---');
  console.log(logs.slice(-40).join('\n'));
} else {
  console.log('\n✅ all checks passed');
}
