# AoE2 Civ Overlay

Chrome extension for Age of Empires II casts on YouTube. Press **Scan** and it reads the civ emblems and player names from the game HUD, then shows for each team: civ (3-letter code), power spike (Rush / Mid / Late), the player in their color (tournament Elo on hover), and the unique units with their icons. Player names are matched against the official ranked 1v1 leaderboard (top 2,000, Elo on hover) and [aoe-elo.com](https://aoe-elo.com) tournament players.

## Install

1. `chrome://extensions` → enable **Developer mode**
2. **Load unpacked** → pick this folder

## Use

Open an AoE2 video and click the extension's toolbar icon while the game HUD with civ emblems is on screen: the overlay appears and scans right away. Click the icon again (or ×) to close it; it stays off on other videos until you click it.

- **Scan** in the top bar or `Alt+S` rescans (e.g. for the next game); the button reads "Scanning…" while it works
- `Alt+C` hides/shows the overlay; drag the bar or either team panel to move it (remembered)
- **A−/A+** or `Alt+-`/`Alt+=` resize it; it also scales with the player (theater, fullscreen)
- Click a civ row for its bonuses and team bonus
- Works for 1v1 to 4v4: teams come from the emblem row that spans both halves of the screen (or the player list column)

The first scan of a game takes a few seconds; rescanning the same game is instant.

## How it works

- `src/content.js` grabs the current video frame and sends it to the background worker
- `src/detector.js` finds emblems by template matching at 540p: cell-descriptor candidates, masked normalized cross-correlation to pick the civ, an alignment filter against false positives, and row/column sweeps for weaker matches
- `src/teams.js` splits detections into teams; `src/colors.js` reads the player color from the colored HUD text beside each emblem
- `src/offscreen.js` runs Tesseract OCR on the name area next to each emblem; `src/players.js` fuzzy-matches the text to the top 2,000 ranked 1v1 players plus aoe-elo.com tournament players (cached for 12 hours)

## Data

Civ list, emblems, unit icons and help texts come from [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree). Power spikes (`data/spike.json`) and best units (`data/curated.json`) are curated by hand. Player names and ratings are fetched at runtime from the official AoE2 leaderboard API and aoe-elo.com.

```bash
npm install
npm run build        # rebuild data/civs.json and data/templates.*
npm run test:detect  # emblem detection on ref/sample.webp
node scripts/e2e-local.mjs <video.webm>  # full extension test in Chrome for Testing
```
