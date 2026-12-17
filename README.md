# Just Following Orders

![icon](icon.png)

> **Play Live Beta:** https://just-following-orders-zcfsoa.freebuff.site/

**Just Following Orders** is a first-person, low-poly 3D Pacific naval voyage. You play as a crewman who follows the Captain's orders across sunset, fog, and storm. The game runs entirely in the browser. There are no installs or accounts.

## Controls

| Key / Action | Function |
|---|---|
| `WASD` | Walk / Aim Cannon |
| `Mouse` | Look |
| `E` | Man Station / Inspect |
| `Left-Click` / `Space` | Fire |
| `Right-Click` / `Shift` | Spyglass |
| `Esc` | Pause |

## What's New in v0.2-beta

- **Low-poly GLB models** for Act 2 sloop, Act 4 frigate, barrels, crates, floating manifest crate, powder keg, and distant island silhouettes. Each model falls back to a procedural mesh if loading fails.
- **Wake foam** trails behind the player ship and enemy hulls.
- **Hitstop and screen shake** on cannon hits, hull damage, and barrel hits.
- **Bigger Powder Keg finale** — expanding fireballs, shock rings, slow motion, and a longer reveal on the mutiny ending.
- **Storm readability** — glowing lantern and fuse telegraphs stay visible through fog.

## Tech Stack

- **Vite** — dev server and build tooling
- **TypeScript** — type-safe game code
- **Three.js** — 3D rendering and GLTF model loading
- **Tailwind CSS** — UI styling
- **Web Audio API** — synthesized sound effects

## Run Locally

```sh
npm install
npm run dev
```

or with Bun:

```sh
bun install
bun run dev
```

Build for production:

```sh
npm run build
```

Check types:

```sh
npm run typecheck
```

## Project Layout

- `src/` — game source (main loop, ocean, ship rigs, effects, models, UI, audio)
- `public/models/` — low-poly GLB models and shared color texture
- `assets/` — raw model packs (zips and extracted files are ignored by git)
- `worker/` — Cloudflare Worker entry for Sites

## Beta Roadmap

This is an active work-in-progress (v0.2-beta). Planned improvements include more acts and encounters, additional endings, richer audio, and polish based on playtest feedback. Feedback and bug reports are welcome.

## License

All rights reserved.
