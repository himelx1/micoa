/**
 * Headless smoke test: loads the built game in Chromium (SwiftShader WebGL),
 * captures console errors, screenshots menu + gameplay.
 *
 * Usage: node scripts/smoke-test.mjs [baseUrl]
 */
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { mkdirSync, existsSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:4173';
mkdirSync('shots', { recursive: true });

// Chromium's NSS/NSPR libs (extracted from the package's al2023 bundle)
if (existsSync('/tmp/al2023/lib')) {
  process.env.LD_LIBRARY_PATH = `/tmp/al2023/lib${process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : ''}`;
}

const logs = [];
const errors = [];

const browser = await puppeteer.launch({
  args: [
    ...chromium.args,
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
  ],
  executablePath: await chromium.executablePath(),
  headless: true,
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
});

try {
  const page = await browser.newPage();
  page.on('console', (msg) => {
    const text = `[${msg.type()}] ${msg.text()}`;
    logs.push(text);
    if (msg.type() === 'error') errors.push(text);
  });
  page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}\n${err.stack}`));
  const dumpLogs = () => {
    console.log('\n--- page console (' + logs.length + '):');
    for (const l of logs.slice(-60)) console.log(l);
    console.log('--- errors (' + errors.length + '):');
    for (const e of errors.slice(0, 30)) console.log(e);
  };

  console.log('→ loading', BASE);
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });

  // wait for either menu or orientation hint
  await page.waitForSelector('#screen-menu.active', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: 'shots/01-menu.png' });
  console.log('✓ menu screenshot');

  // wait until assets are ready (ui.ready set by markReady)
  console.log('→ waiting for assets…');
  try {
    await page.waitForFunction(() => window.mecoa?.ui?.ready === true, { timeout: 60000 });
  } catch (e) {
    dumpLogs();
    const st = await page.evaluate(() => ({
      hasMecoa: !!window.mecoa,
      ready: window.mecoa?.ui?.ready,
      state: window.mecoa?.game?.state,
    }));
    console.log('state:', st);
    throw e;
  }
  console.log('✓ assets ready');

  // check webgl actually works
  const gl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const g = c.getContext('webgl2');
    return g ? g.getParameter(g.VERSION) : null;
  });
  console.log('WebGL:', gl);

  await page.click('#btn-play');
  await page.waitForSelector('#screen-hud.active', { timeout: 30000 });
  console.log('✓ entered gameplay');

  // let chunks stream in
  await new Promise((r) => setTimeout(r, 6000));
  await page.screenshot({ path: 'shots/02-gameplay.png' });
  console.log('✓ gameplay screenshot');

  // move forward a bit (keyboard) + turn camera (drag)
  await page.keyboard.down('KeyW');
  await new Promise((r) => setTimeout(r, 2500));
  await page.keyboard.up('KeyW');
  await page.mouse.move(900, 360);
  await page.mouse.down();
  await page.mouse.move(700, 330, { steps: 12 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: 'shots/03-after-move.png' });
  console.log('✓ after-move screenshot');

  // jump
  await page.keyboard.press('Space');
  await new Promise((r) => setTimeout(r, 900));
  await page.screenshot({ path: 'shots/04-jump.png' });

  // report player state
  const state = await page.evaluate(() => {
    const g = window.mecoa?.game;
    if (!g) return null;
    return {
      state: g.state,
      pos: g.player ? [g.player.position.x.toFixed(1), g.player.position.y.toFixed(1), g.player.position.z.toFixed(1)] : null,
      mode: g.player?.mode,
      rigState: g.rig?.state,
      chunks: g.chunks?.stats,
      failed: g.failedAssets,
    };
  });
  console.log('state:', JSON.stringify(state, null, 2));

  // open settings for a screenshot
  await page.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: 'shots/05-pause.png' });

  console.log('\n--- console errors:', errors.length);
  for (const e of errors.slice(0, 30)) console.log(e);
} finally {
  await browser.close();
}

if (errors.length > 0) process.exitCode = 1;
