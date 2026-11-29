# Civ Overlay for AoE2 Casts

Chrome extension for Age of Empires II casts on YouTube, Twitch and Kick. Press **Scan** and it reads the civ emblems and player names from the game HUD, then shows for each team: civ (3-letter code), power spike (Rush / Mid / Late), the player in their color (tournament Elo on hover), and the unique units with their icons. Player names are matched against the official ranked 1v1 leaderboard (top 2,000, Elo on hover) and [aoe-elo.com](https://aoe-elo.com) tournament players.

Demo video: https://youtu.be/2zmUXam-0pk

## Install

1. `chrome://extensions` → enable **Developer mode**
2. **Load unpacked** → pick this folder

## Use

The toolbar icon is the only control (it is greyed out on other sites):

1. Click it while the game HUD with civ emblems is on screen: the overlay appears and scans. The icon blinks with a "…" badge while it works; a red "?" means no civs were found.
2. Click again to hide everything.
3. Click again to show it and scan once more (e.g. for the next game).

- Drag either team panel to move it (remembered); `Alt+-` / `Alt+=` resize it, and it also scales with the player (theater, fullscreen)
- Click a civ row for its top 3 units (with icons), bonuses and team bonus
- In a 1v1, each row also shows the 3 units to make against the opponent and the civ-vs-civ win rate at pro level (RM 1v1, 1900+ Elo, both directions combined, at least 40 games)
- When the map name under the minimap is a ladder map (e.g. Arabia, Arena), each civ's 1900+ win rate on that map is shown too; custom tournament maps have no data
- On casts with the CaptureAge army panel (the colored unit boxes under each resource bar), each row shows the two best units that civ can make against the enemy army under SHOULD BUILD. Every enemy unit is identified (CaptureAge draws the game's own unit icons recolored to the player color, so boxes are matched against all 250 ladder unit icons plus samples from real casts) and its count read; each candidate counter (the civ's lines and unique units) scores by how many enemy units it beats, minus the enemy units that beat it, and units under 15% of the enemy army are ignored. Fleets get naval picks (fire ships vs galleys, demolition ships vs fire ships). The pick respects each player's current age (no Imperial units suggested in Castle Age): the age is read from the age shield next to each player's resources in the top bar (a gray shield means the next age is being researched) or from the age box after each name in the in-game score list, and otherwise estimated from the player's own units. The age shield is shown before SHOULD BUILD. Hover the line to see the enemy units it was based on. Hover any unit icon for a moment to see its age, cost, base stats and what it is strong and weak against. The small Rescan button above the left panel scans again
- Player names also come from the in-game score list ("VIT Liereyy (2964): 30671"), read in the player's text color and matched to the ladder; colors in 1v1 come from the army box borders
- Works for 1v1 to 4v4: teams come from the emblem row that spans both halves of the screen (or the player list column); overlays that write the civ as text ("Shu", "Spanish") instead of an emblem are read with OCR

## How it works

- `src/content.js` grabs the current video frame and sends it to the background worker
- `src/detector.js` finds emblems by template matching at 540p: cell-descriptor candidates, masked normalized cross-correlation to pick the civ, an alignment filter against false positives, and row/column sweeps for weaker matches
- `src/teams.js` splits detections into teams; `src/colors.js` reads the player color from the colored HUD text beside each emblem
- `src/army.js` finds the army boxes by their colored border and black interior, snaps them to the panel grid, matches each against the unit icons and labeled cast samples (`data/army.bin`, built by `scripts/build-army.mjs`; `data/avail.json` lists each civ's units) and reads the count digits against digit samples (`data/digits.json`); `src/namelist.js` reads the score list, `src/listage.js` its age boxes, and the top-bar age shields are matched against samples from real casts (`data/ages.bin`, `scripts/build-age-templates.mjs`)
- `src/offscreen.js` runs Tesseract OCR on the name area next to each emblem; `src/players.js` fuzzy-matches the text to the top 2,000 ranked 1v1 players plus aoe-elo.com tournament players (cached for 12 hours)

## Publishing

`npm run package` builds `dist/aoe2-civ-overlay-<version>.zip` with only the runtime files. Store texts, permission justifications and assets are in `store/`; the privacy policy is `PRIVACY.md`.

## Data

Civ list, emblems, unit icons and help texts come from [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree). Power spikes (`data/spike.json`) and best units (`data/curated.json`) are curated by hand. Matchup and map win rates (`data/matchups.json`, 1900+ Elo) come from aoe2insights.com; refresh them with `npm run update:matchups`. Player names and ratings are fetched at runtime from the official AoE2 leaderboard API and aoe-elo.com.

```bash
npm install
npm run build        # rebuild data/civs.json and data/templates.*
npm run test:detect  # emblem detection on ref/sample.webp
node scripts/e2e-local.mjs <video.webm>  # full extension test in Chrome for Testing
```
