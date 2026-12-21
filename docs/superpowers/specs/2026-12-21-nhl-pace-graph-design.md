# NHL 2026–27 Points Above PPG Pace Graph — Design

## Intent
An interactive visualization of the 2026–27 NHL season where each team's line tracks cumulative **points above a point-per-game pace** (`Points − Games Played`) against **games played**, with each team's official logo anchored at the right edge of its line.

## Goals
- Show all 32 NHL teams on a single interactive line/point chart using real 2026–27 game-by-game results from `api-web.nhle.com`.
- Include a **zero reference line** (`0` = exact point-per-game / hockey `.500` pace) for instant readability.
- Anchor each team's SVG logo at the current endpoint (right edge) of its line, with gentle vertical collision nudging when teams finish at the same value so logos stay legible.
- Animate season progression with **Play / Pause**, speed control, a scrubber slider, and a **Games Played / Date** mode toggle (my call—supports both head-to-head pace and calendar flow).
- Filter teams by **Conference** (All, Eastern, Western) and **Division** (Atlantic, Metropolitan, Central, Pacific), plus click/hover to highlight and inspect individual teams with tooltips (record, points, pace, last game).

## Non-Goals / Anti-Goals
- No live backend server or build pipeline required to view the app.
- No multi-season history selector or player stats in v1.
- Avoid unreadable overlapping logos or cluttered always-on text labels.

## Constraints
- Browser CORS blocks direct calls to `api-web.nhle.com`, so data is pre-fetched into local static files.
- Workspace is Windows 11 / PowerShell; scripts should run cleanly on Windows.

## Approaches Considered
1. **Static web app + refresh script (Selected):** A PowerShell/Python script fetches 2026–27 game-by-game data from `api-web.nhle.com` and generates a local data bundle (inline JS/JSON so even opening `index.html` directly works cleanly). Fast, zero-dependency, offline-friendly, easy to share/host.
2. **Local server with live API proxy:** Always live on page load, but requires starting a server each time and can't be hosted statically.

## Architecture & Decisions
- `refresh-data.ps1` (or `fetch_data.py` — my call: **PowerShell script** so it works out of the box on Windows 11 with zero extra installs): pulls standings + each team's 2026–27 regular-season game log from `api-web.nhle.com`, computes cumulative `GP`, `W-L-OTL`, `PTS`, and `pace = PTS - GP`, and saves `data/nhl-2026-27.js` (`window.NHL_DATA = ...`) alongside `data/nhl-2026-27.json`.
- `index.html`, `styles.css`, `app.js`: zero-build modern web UI using crisp SVG rendering for smooth animation, team primary/secondary colors, dynamic axis scaling, responsive layout, dark/light theme support, and rich tooltips.
- Logo URLs point to official NHL SVG logos (`https://assets.nhle.com/logos/nhl/svg/{ABBREV}_light.svg` or `_dark.svg` matched to theme) with an automatic styled text-badge fallback if offline.
- Division/Conference filter chips dynamically dim or hide non-matching teams (user-selectable or clean isolate toggle).

## Left to Builder
- Exact visual palette (crisp dark scoreboard aesthetic by default with light mode toggle).
- Collision-avoidance spacing algorithm for stacked right-edge logos.
- Tooltip positioning and keyboard shortcuts (Space to play/pause, Left/Right arrows to step).
