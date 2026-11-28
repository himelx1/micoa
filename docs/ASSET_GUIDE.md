# Mecoa — Asset Guide

## Pipeline overview

```
GitHub mirrors ──scripts/fetch-assets.mjs──▶ public/assets/**.glb
                                                 │
                    scripts/gen-manifest.mjs ────┤ (also run by a Vite plugin
                                                 │  on build → .asset-manifest.json)
                                                 ▼
                                          src/assets/manifest.ts   (id → path)
                                                 ▼
                                          AssetManager (runtime)
```

- `npm run fetch-assets` — idempotent download of all 135 GLBs (set `GH_TOKEN`;
  unauthenticated runs are rate-limited). `--force` re-downloads.
- `scripts/gen-manifest.mjs` — regenerates `src/assets/manifest.ts` from
  `public/assets/**`; also wired into the Vite build so `dist/` hashes are fresh.
- `scripts/extract-ual-clips.mjs` + `scripts/verify-retarget.mjs` — pull swim &
  climb clips out of Quaternius's Universal Animation Library and retarget them onto
  KayKit's Rig_Medium skeleton → `public/assets/animations/ual_retargeted.json`.

## Categories under `public/assets/`

| Folder | Count | Use |
|---|---|---|
| `characters/` | 5 | KayKit adventurers — player + NPCs |
| `animals/` | 14 | Wildlife species models |
| `nature/` | 54 | Instanced vegetation & rocks |
| `village/` | 43 | Props, houses, benches, bonfires (interactables) |
| `buildings/` | 19 | POI structures (towers, walls, bridge) |
| `animations/` | 2 | Rig_Medium locomotion GLB + `ual_retargeted.json` |

## AssetManager API (`src/assets/AssetManager.ts`)

```ts
assets.resolve(id)        // 'animals/squirrel' | 'animals/squirrel.glb' → manifest key
assets.gltf(id)           // cached GLTF (scene + animations) — throws if missing
assets.has(id)            // boolean
assets.getScene(id)       // prototype scene for static/instanced use
assets.cloneCharacter(id) // FRESH SkeletonUtils clone — player, NPCs, animals
assets.instanceRoot(id)   // the shared prototype root (do not scale/mutate!)
```

Rules:

- **Only `cloneCharacter` for anything skinned or individually scaled.** The
  prototype returned by `getScene`/`instanceRoot` is shared — mutating it corrupts
  every later use.
- Failed loads are recorded and surfaced as `game.failedAssets` (QA asserts `[]`).

## Unit-scale rules (critical)

GLB authors disagree about units. Current verified `SPECIES` scales in
`src/gameplay/Wildlife.ts` (runtime bounding boxes measured after each edit):

| Species | scale | rendered height (approx) |
|---|---|---|
| deer | 0.42 | ~1.6 m |
| stag | 0.4 | ~1.7 m |
| rabbit | 0.12 (+ hopHeight 0.16) | ~0.4 m |
| fox | 0.22 | ~0.6 m |
| wolf | 0.24 | ~0.7 m |
| boar | 0.5 | ~0.9 m |
| **squirrel** | **0.0031** | ~0.25 m — file is **cm-authored, no scale node** (239 units!). 0.3 would be a 73 m giant. |
| bluebird | 0.18 | ~0.3 m |
| swallow | 0.15 | ~0.25 m |
| bee | 0.1 | ~0.07 m |
| fish1 / fish2 | 0.1 | ~0.9 m |
| butterfly | procedural (no GLB) | ~0.3 m wingspan |

Other normalisations:

- `CharacterRig` scales KayKit characters so the model is **1.72 m** tall
  (runtime `worldScale ≈ 0.786`).
- Structure colliders are derived from the model bounding box (`autoH`), not
  hand-tuned heights.
- Vegetation instances get per-instance scale jitter (≈0.9–1.7) at scatter time.

**Verification recipe** after touching any scale: spawn/load the model, traverse
its meshes, compute a world-space vertex bbox (for skinned meshes use
`getVertexPosition`), and screenshot. Never trust authored units.

## Manifest format

`src/assets/manifest.ts` exports a map:

```ts
{ 'animals/squirrel.glb': './assets/animals/squirrel.glb', … }
```

Vite rewrites paths for `dist/`; the same manifest feeds the service-worker
precache list in `public/sw.js` via `.asset-manifest.json`.
