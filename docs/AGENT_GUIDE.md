# Mecoa — Agent Guide

Guidance for AI agents (or humans) working in this repository.

## Ground rules

- Work on the current branch only; never touch `.git/` or rename the branch.
- TypeScript is strict: `npx tsc --noEmit` must stay at **0 errors**.
- `npm run build` = `tsc --noEmit && vite build`. Keep it green before claiming done.
- Generated artifacts stay out of git: `dist/`, `node_modules/`, `shots/`,
  `.asset-manifest.json` (build output), `scripts/dbg*.mjs` (throwaway probes).
  `scripts/` non-debug scripts (`fetch-assets`, `smoke-test`, `gen-manifest`,
  `extract-ual-clips`, `verify-retarget`) are part of the toolchain.
- Screenshots land in `shots/` and are for visual QA only.

## Repo conventions

- **UI ids**: every screen/control has an id in `index.html`; `UI.ts` accesses them
  through `$()` which **strips a leading `#`** — pass `'btn-play'`, not `'#btn-play'`.
- **Asset ids**: manifest keys are file paths like `animals/squirrel.glb`, but
  `AssetManager.resolve()` accepts ids **with or without** the `.glb` suffix.
- **Scripts must live under `scripts/`** (Vite/TS include scope assumptions).
- Public debug surface: `window.mecoa = { game, ui, THREE, raycastScreen(u, v) }`.
  Prefer it over adding new global hooks.

## Headless QA recipe

```bash
# 1. build + serve
npx tsc --noEmit && npx vite build
npx vite preview --port 4173 --host 127.0.0.1   # keep running

# 2. full smoke test (menu → gameplay → move → screenshots → console audit)
node scripts/smoke-test.mjs
# expect: "console errors: 0", failed: [], 61 chunks, 12469 props
```

Chromium in this sandbox (no apt): extract NSS/NSPR once from
`node_modules/@sparticuz/chromium/bin/al2023.tar.br` into `/tmp/al2023`, then run
probes with `LD_LIBRARY_PATH=/tmp/al2023/lib` and
`executablePath = await chromium.executablePath()` (`/tmp/chromium`).

Probe pattern (`scripts/dbgNN.mjs`):

```js
await page.goto('http://127.0.0.1:4173', { waitUntil: 'networkidle2' });
await page.waitForFunction(() => window.mecoa?.ui?.ready === true, { timeout: 60000 });
await page.click('#btn-play');
await page.waitForSelector('#screen-hud.active');
// … then page.evaluate(() => window.mecoa.game.…)
```

**Take the screenshot before `browser.close()`** (a closed page can't capture).

## Gotchas (learned the hard way)

| Trap | Fix / rule |
|---|---|
| Animal GLB native scales are lies | Quaternius files carry ×100 internal nodes; Poly files are cm-authored. **Never revert `SPECIES` scales to 1.** Always verify each species' rendered size after editing (`Wildlife.ts` SPECIES table). |
| Squirrel is cm-authored (239 units, no scale node) | `scale: 0.0031` → ~0.7 m. Wrong value = 70 m giant. |
| Structure colliders | Derived from bounding box (`autoH`) — don't hardcode heights. |
| Camera signs | `camYaw = player.yaw`; forward = `(sin, cos)(camYaw)`; cam = `head − F·distance`; first-person Euler `(pitch, yaw+π, 0, 'YXZ')`. If orientation regresses, re-check `Game.ts`, `PlayerController` dir math and `CameraRig` first-person branch. |
| Swim pop-out | `updateSwim` caps y at `waterLevel − 0.3` and zeroes upward velocity. Don't remove the cap. |
| Climb | Needs **held W** while in `climb` mode (F near a climbable wall). Probing without input gives false negatives. |
| dt spikes | Clamped to 0.1 s in `Game.startLoop`. Don't feed unclamped dt to physics. |
| `queryColliders(minX, maxX, minZ, maxZ, out?)` | Signature is min/max pairs, not a box object. |
| `Vector3` vs THREE namespace | In page evaluates, `playerRoot.position.constructor` is the Vector3 class; there is no global `THREE` (use `window.mecoa.THREE`). |
| Invisible-to-scans objects | CPU bbox scans of **SkinnedMesh** must use `getVertexPosition()` (applies bones); **InstancedMesh** scans must read per-instance matrices; node-position filters miss geometry offset from its origin. Widen the radius before assuming a shader bug. |
| Zombie Chromium | Timed-out probes leak `/tmp/chromium` processes that eat the CPU and slow every later run: `for p in $(pgrep -f "^/tmp/chromium "); do kill -9 $p; done` |
| pkill footgun | `pkill -f /tmp/chromium` matches the invoking shell's own command line — kill by PID loop instead. |

## Verifying a change

1. `npx tsc --noEmit`
2. `npx vite build` (preview serves `dist/` live — no server restart needed)
3. Probe or `scripts/smoke-test.mjs`
4. Visual check of relevant `shots/*.png`
