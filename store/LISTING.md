# Chrome Web Store listing

## Name
Civ Overlay for AoE2 Casts

## Summary (132 chars max)
Click while watching an Age of Empires II cast on YouTube, Twitch or Kick to see each player's civ, units, counters and win rates.

## Category
Entertainment

## Language
English

## Description
Watching an Age of Empires II tournament on YouTube, Twitch or Kick and can't remember what every civ does? Click the extension icon and a small overlay shows, for each team:

- The civilization of every player (3-letter code and emblem), recognised from the cast's HUD
- The player's name in their in-game color, with their ranked 1v1 rating on hover
- The civ type (cavalry, archer, naval...) and a Rush / Mid / Late power-spike label
- The unique units with their icons
- Click a civ for its top 3 units, bonuses and team bonus

In 1v1 games it also shows:

- The 3 best units to make against the opponent's civ
- The civ-vs-civ win rate at pro level (ranked 1v1, 1900+ Elo), on the current map when the map is a ladder map and has enough games

How to use: click the icon once to scan and show the overlay, click again to hide it, click again to rescan (for example when the next game starts). The icon blinks while it scans. Drag the panels anywhere; Alt+- and Alt+= change the size.

Works with 1v1 up to 4v4 casts, with HUDs that show civ emblems or civ names (CaptureAge-style overlays used by most tournaments).

Privacy: everything runs inside your browser. The video frame is analysed locally and never uploaded. The only network requests download public player lists to recognise names. No tracking, no ads.

Unofficial fan-made tool, not affiliated with or endorsed by Microsoft, World's Edge or Forgotten Empires. Age of Empires is a trademark of Microsoft. Civilization emblems and unit icons are used under Microsoft's Game Content Usage Rules; civ data comes from the open-source aoe2techtree project; win rates come from aoe2insights.com.

## Single purpose
Shows information about the Age of Empires II civilizations and players in the YouTube, Twitch or Kick video the user is watching, when the user clicks the extension icon.

## Permission justifications
- **storage**: caches the public player list (refreshed every 12 hours), the overlay's position and size, and the last scan result per tab.
- **offscreen**: runs on-device text recognition (Tesseract, bundled with the extension) in an offscreen document to read player and civ names from the video frame; service workers cannot run it.
- **Host permission aoe-api.worldsedgelink.com**: downloads the public top of the official ranked 1v1 leaderboard to recognise player names and show their ratings.
- **Host permission aoe-elo.com**: downloads the public list of tournament player names to recognise players who are not on the ranked leaderboard.
- **Content script on youtube.com, twitch.tv and kick.com**: draws the overlay on the video player, reads the current video frame when the icon is clicked, and enables the toolbar icon only on these sites.
- **Remote code**: none. All code, including the OCR engine (WebAssembly), is bundled in the package.

## Data usage (privacy practices form)
- Collects: nothing. Check none of the data categories.
- Certify: data is not sold, not used for unrelated purposes, not used for creditworthiness.
- Privacy policy URL: https://github.com/geryit/aoe2-civ-overlay/blob/main/PRIVACY.md

## Assets
- Icon 128x128: icons/icon128.png
- Screenshots 1280x800: store/screenshot-1-team.png, store/screenshot-2-1v1.png (webcams blurred)
- Small promo tile 440x280: store/promo-small-440x280.png
- Package: run `npm run package`, upload dist/aoe2-civ-overlay-<version>.zip
