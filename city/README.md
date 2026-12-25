# Civica — a city builder for the browser

![Civica screenshot](docs/preview.png)

Civica is an original, offline-capable city-building game: lay roads, zone
districts, keep the lights on, and balance a monthly budget while the city grows
from a crossroads into a metropolis. It runs in any modern browser, installs as
a PWA, and plays with no network connection after the first load.

Everything you see is generated at runtime with three.js primitives — there are
no downloaded models, textures or fonts, so the whole game ships as ~150 kB of
gzipped JavaScript plus a handful of icons.

> Civica is its own game with its own code and art. It is not affiliated with,
> and contains no assets or code from, any other city-builder.

---

## Run it

```bash
cd city
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build → city/dist/
npm run preview    # serve the production build on :4174
```

The production build is a static bundle: host `dist/` anywhere (GitHub Pages,
Netlify, S3) and it works, including the service worker.

### Install as an app

Open the site in Chrome/Edge/Safari → install / “Add to Home Screen”. The
`beforeinstallprompt` flow is wired to **Menu → Install app**. After the first
visit the service worker caches the shell, so the game opens offline; your city
is saved in `localStorage`, not on a server.

---

## How to play

1. **Roads first.** A zoned tile only develops if a road touches one of its
   four sides. Roads cost §30 a tile and §0.60/month each to maintain.
2. **Zone districts.** Paint residential (homes), commercial (shops/offices) and
   industrial (workshops/factories). Demand for each is shown in the City panel;
   if demand is negative, stop zoning that type.
3. **Utilities.** Every building needs power and water. Watch the Services tab:
   when demand passes supply, towers and plants stop serving the newest
   buildings and they decay.
4. **Services.** Schools, clinics/hospitals, police, fire and parks create
   coverage circles that raise land value and happiness.
5. **Land value caps height.** A plain street supports level 2 buildings; parks
   and services push districts to levels 3–4 (apartments, offices, towers).
6. **Budget.** Tax revenue arrives monthly; upkeep, road maintenance and a
   per-resident service cost are deducted. Bonds (§10k) cover a bad month at
   0.8% interest. If the treasury hits zero the city issues one emergency bond,
   then it simply runs dry — fix the budget before that.

### Controls

| Action | Mouse / keyboard | Touch |
| --- | --- | --- |
| Build / paint | left-drag | one finger |
| Pan | right-drag, WASD, arrows | two fingers, or one finger with Inspect |
| Zoom | wheel, `+` / `−` | pinch |
| Rotate view | `Q` / `E` | — |
| Pause / resume | `Space` | speed buttons |
| Tools | `1`–`6`, `R`, `H`, `C`, `I`, `S`, `P`, `X` | toolbar |
| Inspect a tile | click with Inspect | tap with Inspect |

Overlays (top centre) show zoning, power, water, service coverage, land value
and pollution. The menu holds save/load, a new-city flow, settings (quality,
shadows, grid, sound, autosave), the help sheet and the install button.

---

## Systems

| System | Where | Notes |
| --- | --- | --- |
| Tile model + monthly simulation | `src/sim/City.ts` | utilities → coverage → land value → growth → totals → budget → mood → milestones |
| Content tables (costs, capacities, unlocks) | `src/sim/defs.ts` | every balance number lives here |
| Scene, tile layers, overlays, picking | `src/render/Renderer.ts` | 3 ground layers + one mesh per building |
| Procedural buildings | `src/render/geometry.ts` | merged vertex-coloured primitives, cached per type/level/variant |
| Isometric camera | `src/render/CameraRig.ts` | orthographic, 90° rotation steps, clamped pan, pinch zoom |
| Input | `src/input/Input.ts` | paint-drag, pan, pinch, keyboard |
| HUD, panels, modals, toasts | `src/ui/UI.ts` + `styles.css` | plain DOM, no framework |
| Save / settings | `src/core/SaveSystem.ts` | versioned localStorage envelope, compact tile encoding |
| Sound | `src/audio/Audio.ts` | synthesised blips + a soft pad, no audio files |
| PWA | `public/manifest.webmanifest`, `public/sw.js` | network-first navigation, stale-while-revalidate assets |

### Simulation rules in one paragraph

Each in-game month, utilities are assigned in distance order from the nearest
producer; coverage fields are stamped from every service building; land value is
recomputed from parks, services, pollution and road frontage; zoned tiles with
frontage and utilities accumulate growth and promote or decay; totals produce
tax revenue against upkeep; happiness is a weighted blend of coverage, land
value, pollution, tax pressure and unemployment; and demand for R/C/I shifts
toward the balance of jobs and residents. A zoned tile that loses power or water
for roughly ten months is abandoned and demolished.

---

## Testing

```bash
npm run test:balance   # headless simulation bot, 30 in-game years
npm run test:smoke     # Chromium run of the built game (screenshots in shots/)
```

`test:balance` bundles `src/sim/City.ts` with esbuild and plays it without a DOM:
the bot lays roads, zones to demand, keeps utilities ahead and buys services it
can afford. It fails if the population stalls, buildings never upgrade, happiness
collapses or the treasury implodes.

`test:smoke` needs a running server (`npm run preview` in another shell) and
`@sparticuz/chromium` + `puppeteer-core`. In a minimal Linux sandbox the NSS
libraries have to be extracted once:

```bash
node -e "…unpack node_modules/@sparticuz/chromium/bin/al2023.tar.br into /tmp/al2023…"
LD_LIBRARY_PATH=/tmp/al2023/lib node scripts/smoke-test.mjs http://127.0.0.1:4174
```

It checks boot, the toolbar, a scripted build, a save→load round trip, console
errors and a mobile viewport (screenshots: `shots/01-empty.png` … `04-mobile.png`).

---

## Project layout

```
city/
├── index.html                 shell + boot screen
├── public/
│   ├── manifest.webmanifest   PWA manifest
│   ├── sw.js                  offline service worker
│   └── icons/                 generated icons (scripts/make-icons.mjs)
├── scripts/
│   ├── make-icons.mjs         dependency-free PNG rasteriser for the icon set
│   ├── balance-test.mjs       autonomous balance run (no DOM)
│   └── smoke-test.mjs         Chromium smoke test + screenshots
└── src/
    ├── main.ts                boot, save wiring, frame loop, PWA hooks
    ├── core/                  EventBus, RNG, SaveSystem
    ├── sim/                   City model + content tables
    ├── render/                three.js scene, geometry, orthographic rig
    ├── input/                 pointer + keyboard handling
    ├── ui/                    DOM HUD, panels, modals, styles, icons
    └── audio/                 WebAudio blips and pad
```

## Status

Version 0.1.0. Working: full build/zone/serve loop, utilities and coverage,
growth and abandonment, budget with taxes and bonds, overlays, save/load,
settings, offline PWA, mobile layout and touch controls.

Not built yet (deliberate, next steps): traffic simulation, water body/terrain
generation, disasters, scenario objectives, cloud saves, trades between cities.
