# Mecoa — Game Systems

## Player locomotion (`PlayerController`)

State machine over `mode`:

| Mode | Enter | Behaviour |
|---|---|---|
| `ground` | default | WASD/joystick move (combined-axis, no axis bug), gravity, step-up, slope clamp; crouch lowers camera; **F** sits on a bench (`sit` flag → camera `headY = y + eyeHeight·0.6`) |
| `jump` | Space/↑/Jump button while grounded | impulse + air control |
| `climb` | F/E near a climbable wall (ladder/geometry tag) | **held W ascends** (verified: y 73.5→73.9, progress 0.19→0.57); W/S move along wall; drop off with jump |
| `swim` | enters water volume (`hf.waterAt` level > ground) | buoyancy springs toward surface; **surface cap `waterLevel − 0.3`** zeroes upward velocity past the cap (prevents pop-out at high entry speed); `inWater` flag drives audio/VFX |

- dt is clamped to **0.1 s** in `Game.startLoop` — physics never sees a spike.
- Interactables: ray from camera → `structures` interactables (16 total); E/F
  triggers the action, HUD prompt shows the verb.

## Camera (`CameraRig`)

- Third person orbit: `camYaw = player.yaw`, distance 5.8 default, smooth follow.
- First person (**V**): camera at head, Euler `(pitch, yaw+π, 0, 'YXZ')`.
- Push-out: ground floor **2.4 m**, wall/structure collision via
  `structures.queryColliders(minX, maxX, minZ, maxZ)` (bbox-derived `autoH`).
- Sit drops the eye height (`headY` handles sit vs stand).

## Character (`CharacterRig`)

- SkeletonUtils clone of the KayKit model; **normalises height to 1.72 m**
  (world scale ≈ 0.786) so all characters share proportions.
- UAL retargeted clips (`ual_retargeted.json`) drive swim & climb overlays;
  native Rig_Medium clips drive idle/walk.

## Wildlife (`Wildlife.ts`)

- **SPECIES table** (12 entries): modelId, behaviour, count, spawnRadius, speed,
  biomes, `static`, `scale`, `hopHeight`. Scales verified per-species — see
  `ASSET_GUIDE.md` (squirrel's 0.0031 is load-bearing).
- **Spawning:** biome-gated ring spawn around the player, global cap 46 agents,
  despawn beyond 175 m, LOD by distance (50/100 m), visibility toggle past 175 m.
- **Behaviours:** grazer (wander/graze + flee), predator (patrol + chase),
  hopper (rabbit/squirrel — ground snap + `hopHeight` arc), flier (birds —
  bob/glide, altitude 6–14 m), buzzer (bee — tight orbit), swimmer (fish —
  follows water volume), butterfly (procedural flap + bob, no GLB).
- Animations: `AnimationMixer` per non-static agent, idle/walk weights blended
  by movement; static species use procedural motion only.

## NPCs (`NPC.ts`)

- Spawn at POI centres (ruins/shrines/overlook/village), home radius wander,
  seek and **sit on benches** (`kind === 'bench'`), stand back up on a timer.

## World

- **HeightField:** seeded noise → `heightAt/biomeAt/waterAt/inBounds`; biomes:
  meadow, forest, alpine, shore (+ deepwood/POI overrides). The default spawn
  meadow around (−108, 11, 228) is **meadow** — forest species need forest cells.
- **Chunks:** `terrain_x,z` + `props_x,z` groups streamed by player position —
  61 chunks loaded at default distance; props = merged/instanced vegetation
  (~12,469 instances).
- **Structures:** POI table places buildings; each instance exposes
  `.group/.scale/.modelId`; colliders derived from bbox (`autoH`).
- **Water:** lakes/rivers/waterfall meshes with ripple shader + mist sprites;
  `hf.waterAt(x, z)` returns level per water body (swim + fish depend on it).
- **Atmosphere:** gradient sky dome, fog, cloud sprites, distant peak ring.

## UI flow (`UI.ts` + `index.html`)

`menu → loading (asset progress) → hud` ; Esc → `pause` → `settings` (quality
presets low/med/high, sensitivity, audio, first-person toggle) → resume.
Orientation hint overlays on portrait phones. SW badge shows offline status.

## Persistence

- **SaveSystem:** player position + settings to localStorage (round-trip
  verified — save at (−104, 11.1, 226) restores exactly).
- **Settings:** quality preset changes renderer pixel ratio/shadows live
  (low↔high switch verified).
- **Service worker** (PROD only): precaches build + asset manifest for offline.

## Audio

`AudioEngine`: ambient bed per biome + SFX triggers (interact, splash, footsteps)
through the EventBus; volumes follow Settings.
