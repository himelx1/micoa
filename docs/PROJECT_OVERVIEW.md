# Mecoa — Project Overview

**Mecoa** is a 3D open-world exploration RPG for the mobile web: a low-poly fantasy
valley you can walk, climb, swim and sit in, populated with wildlife, NPCs and
village structures. It runs entirely in the browser (WebGL2, no backend), installs
as a PWA for offline play, and is built to run at 60 fps on mid-range phones.

- **Repo:** `himelx1/micoa`, branch `arena/f71569e8-micoa`
- **Stack:** TypeScript + Vite + three.js (r170), no framework — plain DOM UI
- **Version:** 0.1.0 (`package.json`)

## What's in the game

| Area | Status |
|---|---|
| Main menu, HUD, pause, settings, loading + asset progress | ✅ |
| Open world: heightfield terrain, 61 streamed chunks, ~12,500 scattered props | ✅ |
| Third/first-person camera, drag-look, mobile joystick + action buttons | ✅ |
| Movement: walk, run, jump, crouch, sit (benches), climb, swim with buoyancy | ✅ |
| 16 interactables (benches, bonfire, well, market stands …) with F/E interaction | ✅ |
| Wildlife: 12 species (deer, stag, rabbit, fox, wolf, boar, squirrel, birds, fish, butterfly) with biome-aware spawning, flee/graze/hop/fly/swim behaviour | ✅ |
| NPCs that wander village POIs and sit on benches | ✅ |
| Water: lakes + rivers with ripple shader, waterfall sheets, swim surface | ✅ |
| Day sky, fog, clouds, distant peak ring, atmosphere | ✅ |
| Save/load (position, settings), quality presets (low/med/high), service-worker offline cache | ✅ |
| Audio engine (ambient + SFX hooks) | ✅ |

## Running it

```bash
npm install
npm run dev          # vite dev server
npm run build        # tsc --noEmit && vite build  → dist/
npm run preview      # serve dist/ (the QA recipe uses --port 4173)
npm run fetch-assets # re-download third-party GLBs (GH_TOKEN recommended)
```

Headless QA: `npx vite preview --port 4173 --host 127.0.0.1`, then
`node scripts/smoke-test.mjs` (needs the Chromium/NSS libs described in
`docs/AGENT_GUIDE.md`). Green run: **0 console errors, `failed: []`, 61 chunks,
12,469 props.**

## Documentation map

| Doc | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Module map, boot flow, render & data flow |
| [AGENT_GUIDE.md](AGENT_GUIDE.md) | Conventions, gotchas, debug recipe for working on this repo |
| [ASSET_GUIDE.md](ASSET_GUIDE.md) | Asset pipeline, manifest, `AssetManager` API, unit-scale rules |
| [THIRD_PARTY_ASSETS.md](THIRD_PARTY_ASSETS.md) | Every external model/animation, its source and license |
| [GAME_SYSTEMS.md](GAME_SYSTEMS.md) | Player, camera, wildlife, world, UI systems in detail |
| [CHANGELOG.md](CHANGELOG.md) | What was built/fixed, in order |
