# AoE2 Civ Overlay

Chrome extension that reads the civilization emblems from an Age of Empires II cast on YouTube and shows each team's civs, civ type, best units, unique units and bonuses on top of the player.

## Install

1. `chrome://extensions` → enable **Developer mode**
2. **Load unpacked** → pick this folder

## Use

Open an AoE2 video, then press **Scan** in the panel, `Alt+S`, or the extension's toolbar icon while the game HUD (with civ emblems) is on screen.

- `Alt+C` hides/shows the panel; drag the header to move it (position is remembered)
- Click a civ card for bonuses, unique techs and team bonus
- Works for 1v1, 2v2, 3v3 and 4v4: teams come from the emblem row that spans both halves of the screen (or the player list column)

The first scan of a video takes ~4 s; a rescan of the same game takes ~25 ms.

## How it works

- `src/content.js` grabs the current video frame (scaled to 540p) and sends it to the background worker
- `src/detector.js` finds emblems by template matching: a cheap cell-descriptor pass finds candidates, masked normalized cross-correlation picks the civ, isolated hits are dropped unless they line up with other emblems, and each emblem row/column is swept to catch weaker matches
- `src/teams.js` splits the detections into teams

## Data

Civ list, emblems and help texts come from [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree). "Best units" are curated by hand in `data/curated.json`.

```bash
npm install
npm run build        # rebuild data/civs.json and data/templates.*
npm run test:detect  # detection on ref/sample.webp
node scripts/e2e-local.mjs  # full extension test in Chrome for Testing
```
