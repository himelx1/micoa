# Mecoa — Third-Party Assets

All models/animations are fetched by `scripts/fetch-assets.mjs` from public GitHub
mirrors. Mecoa itself is bundled code + these CC0/CC-BY assets; keep this table in
sync when adding files. (Referenced from `scripts/fetch-assets.mjs`.)

## Characters — **CC0** (KayKit Adventurers Character Pack)

- **Source:** `KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0`
  (`addons/kaykit_character_pack_adventures/Characters/gltf/`)
- **Author:** Kay Lousberg (KayKit) — https://kaylousberg.com
- **Files:** `Rogue`, `Rogue_Hooded`, `Knight`, `Mage`, `Barbarian` (.glb)
- **Used for:** player character (Rogue) and wandering NPCs.

## Character animations — **CC0**

- **Source:** `NoLimitNexus/game-models` → `library/animations/Rig_Medium_MovementAdvanced.glb`
- **Used for:** extra locomotion clips on the KayKit Rig_Medium skeleton.

## Universal Animation Library (UAL) clips — **CC0**

- **Source:** Quaternius *Universal Animation Library* (`UAL1.glb`)
- **Processing:** `scripts/extract-ual-clips.mjs` retargets the swim & climb clips
  onto KayKit's Rig_Medium skeleton → `public/assets/animations/ual_retargeted.json`
  (validated by `scripts/verify-retarget.mjs`).
- **Author:** Quaternius — https://quaternius.com

## Animals — **CC0** (Quaternius)

| Pack | Files | Mirror |
|---|---|---|
| Ultimate Animated Animal Pack | `Deer`, `Fox`, `Stag`, `Wolf` | `trebeljahr/quaternius-showcase` (`public/glb/animals_pack/`) |
| Wild Animals | `rabbit`, `boar` | `StateDev08/War-of-the-Kindom-Mobile` |
| Animated Fish Pack | `Fish1`, `Fish2`, `Fish3` | `trebeljahr/quaternius-showcase` (`public/glb/fish_pack/`) |

## Animals — **CC-BY 3.0** (Google Poly, attribution required)

- **Mirror:** `Mariusfaitducode/verdance` → `assets/animals/`
- **Files:** `squirrel`, `bluebird`, `swallow`, `bee`
- **License:** Poly models are CC-BY 3.0 — **attribution must remain visible**
  (credits UI + this file).
- ⚠️ These files are **cm-authored** (e.g. squirrel is 239 units with no scale
  node) — see `ASSET_GUIDE.md` before touching their scales.

## Nature — **CC0** (Quaternius Ultimate Nature Pack)

- **Mirror:** `trebeljahr/quaternius-showcase` → `public/glb/nature_pack/`
- **Files (54):** common/birch/pine/willow trees (+ autumn/dead variants), bushes
  and berry bushes, rocks and mossy rocks, stumps, logs, grass, flowers, plants,
  lilypads, wheat.

## Village props — **CC0** (Quaternius Medieval Village Pack)

- **Mirror:** `trebeljahr/quaternius-showcase` → `public/glb/medieval_village_pack/`
- **Files (43):** houses, inn, bell tower, blacksmith, mill, stable, gazebo, well,
  market stands, cart, barrels, crates, fences, benches, bonfire, hay, stairs,
  paths, doors, windows, rocks, bell, cauldron, smoke, packages, bags.

## Buildings — **CC0** (Quaternius)

| Pack | Files | Mirror path |
|---|---|---|
| Ultimate Textured Buildings | `House1`, `House2`, `Building1_Large`, `Building1_Small`, `Building2_Large`, `Building3_Big`, `Building4` | `public/glb/buildings_pack_2/` |
| Modular Medieval Buildings | `Bridge`, `PointyTower`, `LargeTower`, `Watchtower`, `WatchTowerWRoof`, `WallEntrance`, `TallWallEntrance`, `Tunnel`, `WallBricks`, `TallWallBricks`, `SmallTower`, `WindowGothic` | `public/glb/modular_medieval_buildings_pack/` |

Mirror for both: `trebeljahr/quaternius-showcase`.

## Non-asset dependencies

| Dependency | License | Role |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) ^0.170 | MIT | renderer |
| Vite ^5.4 | MIT | build |
| TypeScript ^5.6 | Apache-2.0 | types |
| puppeteer-core + @sparticuz/chromium (dev) | Apache-2.0 | headless QA only |

## Attribution checklist

- CC-BY Poly animals: keep credits (this file + in-game credits UI).
- CC0 packs: no attribution legally required; credits shown anyway as courtesy.
