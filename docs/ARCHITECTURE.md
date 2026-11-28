# Mecoa — Architecture

## Module map

```
src/
├── main.ts              Boot: Game + UI, orientation hint, SW registration (PROD only),
│                        exposes window.mecoa = { game, ui, THREE, raycastScreen(u,v) }
├── core/
│   ├── Game.ts          God object: owns renderer, world, player, systems; fixed-dt loop
│   │                    (dt clamped to 0.1 s in startLoop); exposes debug handles
│   ├── EventBus.ts      Typed pub/sub decoupling UI ↔ gameplay
│   ├── Settings.ts      Quality preset, sensitivity, audio, first-person flag (persisted)
│   ├── SaveSystem.ts    Position + settings round-trip (localStorage)
│   └── utils.ts         Math/RNG helpers
├── engine/
│   ├── Renderer.ts      Thin wrapper: THREE.WebGLRenderer + Scene + Camera (Game.renderer)
│   └── Atmosphere.ts    Sky dome shader, fog, cloud sprites, distant peak ring
├── world/
│   ├── WorldData.ts     SPAWN point + POI table (villages, ruins, lakes, waterfalls …)
│   ├── HeightField.ts   Deterministic noise heightfield: heightAt/biomeAt/waterAt/inBounds
│   ├── TerrainChunk.ts  Per-chunk terrain mesh (61 chunks at default view distance)
│   ├── TerrainMaterial  Custom shader: grass/rock/snow splat by height & slope
│   ├── ChunkManager.ts  Streams terrain_*/props_* groups around the player
│   ├── Vegetation.ts    Biome-weighted instanced scattering (~12.5k props)
│   ├── Structures.ts    POI building placement + colliders (bbox-derived autoH)
│   ├── Water.ts         Lakes/rivers/waterfall meshes, ripple shader, mist sprites
│   └── noise.ts         Seeded value-noise
├── gameplay/
│   ├── PlayerController  Locomotion state machine: ground/jump/climb/swim (+sit/crouch),
│   │                     collision, interaction ray, buoyancy with surface cap
│   ├── CameraRig        3rd/1st person orbit, yaw/pitch, wall/ground push-out (floors 2.4)
│   ├── CharacterRig     KayKit skeleton clone + normalises model height to 1.72 m
│   ├── Wildlife.ts      Species table, biome spawning (cap 46), AI behaviours, LOD culling
│   └── NPC.ts           POI NPCs: wander, seek benches, sit
├── input/Controls.ts    Keyboard (WASD/V/F/Esc), pointer-drag look, mobile joystick/touch
├── audio/AudioEngine.ts Ambient beds + SFX triggers
├── ui/UI.ts             Screen flow (menu→loading→HUD→pause→settings), settings wiring
│                        ($ helper strips a leading '#')
├── assets/
│   ├── manifest.ts      Generated id → path table (public/assets/**.glb)
│   └── AssetManager.ts  GLTF loading/caching; resolve() (with/without .glb),
│                        gltf()/has()/getScene()/cloneCharacter() (SkeletonUtils)
└── audio, core …        as above
```

## Boot flow

1. `main.ts` constructs `Game` + `UI`, calls `ui.boot()` (screens exist in `index.html`).
2. `game.init(canvas)` → `AssetManager` loads the manifest (progress → loading bar),
   builds `HeightField`, `Renderer`, `Atmosphere`, `Water`, `Structures`,
   `ChunkManager`, `Wildlife`, `NPCManager`, `PlayerController`, `CameraRig`.
3. `ui.markReady()`; `window.mecoa` exposed; menu shows "Play".
4. Play → `#screen-hud.active`; the rAF loop runs `Controls → PlayerController.update →
   CameraRig → Wildlife/NPC update → chunk streaming → render`.

## Render & data flow

```
Controls ──input──▶ PlayerController ──position/yaw──▶ CameraRig ──▶ camera
                         │                                   │
                    mode ground|jump|climb|swim|sit          └── pushFrom colliders
                         │
                   HeightField.heightAt / Structures.queryColliders
Wildlife/NPC update ◀── playerPos (spawn/despawn radius, flee)
ChunkManager ◀── playerPos (stream terrain_/props_ groups)
Game loop: dt = min(rawDt, 0.1) — prevents physics explosions on tab-switch
```

- **Debug handles** (`window.mecoa.game`): `playerRoot`, `renderer` (→ `.scene`,
  `.camera`), `cameraRig`, `hf`, `structures`, `rig`, `chunks`, `assets`,
  `wildlife`, `failedAssets`, plus `player` state (`mode`, `inWater`, `headY` …).
- **EventBus** carries UI-facing events (interact, save, quality-change).

## Build & deploy

Vite SPA; a custom plugin writes `.asset-manifest.json` (hash list for the service
worker). Output: `index.html` ~10 kB, CSS ~12 kB, JS ~732 kB (193 kB gzip).
Service worker (`public/sw.js`, PROD only) precaches the build + assets for
offline play; `manifest.webmanifest` makes it installable.
