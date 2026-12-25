# micoa

**Mecoa** — a 3D open-world exploration RPG for the mobile web
(TypeScript + Vite + three.js, WebGL2, offline-capable PWA).

```bash
npm install
npm run dev        # development server
npm run build      # typecheck + production build → dist/
npm run preview    # serve the production build
```

## Civica — city builder (in `city/`)

`city/` holds **Civica**, a separate, self-contained isometric city-builder:
roads, zoning, growth, power/water, civic services, land value, a monthly budget
with taxes and bonds, save/load, and an offline PWA shell — original code and
procedural art, no external assets.

```bash
cd city
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + build → city/dist/
npm run test:balance   # headless balance run (30 in-game years)
npm run test:smoke     # Chromium smoke test (needs a preview server, see city/README)
```

See [city/README.md](city/README.md) for controls, systems and architecture.

## Docs

- [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) — what the game is, status, how to run
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, boot flow, data flow
- [docs/AGENT_GUIDE.md](docs/AGENT_GUIDE.md) — conventions, gotchas, headless QA recipe
- [docs/ASSET_GUIDE.md](docs/ASSET_GUIDE.md) — asset pipeline and unit-scale rules
- [docs/THIRD_PARTY_ASSETS.md](docs/THIRD_PARTY_ASSETS.md) — third-party models & licenses
- [docs/GAME_SYSTEMS.md](docs/GAME_SYSTEMS.md) — player, camera, wildlife, world systems
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — build & fix history
