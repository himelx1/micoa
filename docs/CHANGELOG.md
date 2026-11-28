# Mecoa — Changelog

All notable changes to the Mecoa web game. Dates are session dates (UTC).

## [0.1.0] — 2026-11-28

### Added

- **Full game scaffold** — Vite + TypeScript + three.js r170 SPA: menu, loading
  screen with asset progress, HUD, pause, settings, orientation hint, PWA
  (service worker + webmanifest, PROD-only SW).
- **World** — deterministic HeightField (height/biome/water queries), streamed
  terrain + prop chunks (61 chunks / ~12.5k props at default distance), custom
  terrain splat shader, POI-driven structures with bbox-derived colliders,
  lakes/rivers/waterfall with ripple shader, sky/fog/clouds/distant peaks.
- **Player** — ground/jump/climb/swim state machine, crouch, bench sitting,
  combined-axis movement, interaction ray (16 interactables), third/first-person
  camera (V), mobile joystick + action buttons.
- **Wildlife** — 12 species with biome-aware ring spawning (cap 46), flee/graze/
  hop/fly/swim/buzz behaviours, distance LOD, AnimationMixer blending; procedural
  butterflies.
- **NPCs** — POI wanderers that sit on benches.
- **Character rig** — KayKit clones normalised to 1.72 m; UAL swim/climb clips
  retargeted onto Rig_Medium (`extract-ual-clips` + `verify-retarget`).
- **Persistence & settings** — save/load position round-trip, quality presets
  (low/med/high), sensitivity/audio/first-person options.
- **Asset pipeline** — `fetch-assets` (135 GLBs from GitHub mirrors),
  `gen-manifest`, asset-manifest Vite plugin for SW precache.
- **QA tooling** — `scripts/smoke-test.mjs` (headless Chromium) plus ~40
  `dbg*.mjs` probes; screenshot suite in `shots/`.

### Fixed

- **Spawn-inside-building** — SPAWN point moved to open ground.
- **Movement axis bug** — moveHorizontal rewritten for combined input.
- **Camera orientation sign errors** — forward direction, player dir and
  first-person Euler corrected in `Game.ts` / `PlayerController` / `CameraRig`.
- **Sit camera** — `headY = y + eyeHeight·0.6` while sitting; camera floors
  raised 1.9 → 2.4 to stop ground clipping.
- **Animal scales** — all `SPECIES` scales re-measured at runtime and corrected
  (Quaternius ×100 nodes vs Poly cm units); **squirrel** in particular was
  authored in centimeters (239 units) — scale corrected 0.3 → **0.0031**, which
  had rendered as a ~73 m red giant (`pCube74`, material `blinn7SG`).
- **Structure colliders** — heights derived from model bounding box (`autoH`).
- **Swim pop-out** — buoyancy overshoot at high entry speed fixed with a hard
  surface cap (`waterLevel − 0.3`, zero upward velocity) in `updateSwim`.
- **Character height** — `CharacterRig` normalises every model to 1.72 m.
- **Climb** — verified working with held W (earlier "not climbing" probe was a
  false alarm: the test didn't hold the key).

### Verified (headless QA)

- Menu → play → HUD; WebGL2; asset load `failed: []`; **0 console errors**.
- 61 chunks, 12,469 props, 138 structure instances, 16 interactables.
- WASD, drag-look, V first-person, F sit, climb, swim (stable `mode:'swim'`),
  quality preset switch, Escape pause, settings, save→reload position match.
- Visual pass: village, lake, waterfall, temple vista, forest/meadow — shots in
  `shots/` (01–30).

### Known notes

- An intermittent "giant red mesh" sighting in early forest screenshots was
  investigated at length: the kimorea instance was the proven squirrel-scale bug
  (fixed above); a later forest-spot sighting never reproduced across 15+
  instrumented sessions with full scene/skinned/instance scans clean.
- dt clamped to 0.1 s in the main loop.
