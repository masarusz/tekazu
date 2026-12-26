# Tekazu 手数

Tekazu is a small, offline-ready 3×3 cube puzzle game. Each level asks you to solve the cube or make a simple pattern in as few turns as possible. Every retry rotates the whole puzzle, so the challenge stays visual instead of becoming a memorised button sequence.

**Play:** https://masarusz.github.io/tekazu/

This is an original game and is not affiliated with any cube brand.

## How to play

- Swipe a row on the cube to turn it, including a middle slice.
- Drag outside the cube to change the view.
- Use the optional move pad for precise U/R/F/D/L/B/M/E/S turns.
- Choose Free mode to pick a 3-, 5-, 8-, or full 40-turn mix and solve without levels or stars.
- The first hint outlines a layer; the second adds a direction arrow; the third can play a complete route after confirmation.
- Solve at par without hints for 3★. Hints cap the attempt at 2★ and answer playback caps it at 1★.

## Run locally

Serve this directory with any static file server, then open its root in a browser. For example:

```sh
python3 -m http.server 8765
```

Module workers and offline support require a served page; opening `index.html` directly is not a supported play mode.

## Checks

Requires Node.js 20 or newer and Python 3 with Pillow:

```sh
node tools/check-levels.mjs
python3 tools/make-icons.py
```

The checker covers move identities, all 25 levels in all 24 orientations, optimal pars and answers, clue rotation, hint routes and fallback budgets, progress migration, scoring, undo/restart behaviour, navigation, version strings, offline assets, and forbidden external requests.

## Deployment

GitHub Pages serves the contents of this directory as the site root. Configure Pages for the repository's `main` branch and root directory.

For every release, update the version together in all literal `?v=` asset URLs, module and worker imports, the `tekazu-v…` service-worker cache name, the exported `VERSION`, and the version labels on Home and in the Levels screen. After deployment, verify the live version labels because Pages may retain older assets briefly.

## Change Log

### v0.4.0 — 2026-12-26

- Free mode now tracks separate best times and fewest turns for solves with hints.

### v0.3.1 — 2026-12-21

- Next now follows the level screen order, regardless of stars already earned
- Improved the Japanese answer-button line break

### v0.3.0 — 2026-12-19

- Expanded the game to 25 levels in five open chapters
- Added layer clues, pattern-to-pattern puzzles, chapter lessons, and a chapter-based level picker
- Preserved existing stars in a safer cross-tab progress store

### v0.2.2 — 2026-12-19

- Japanese buttons and level names no longer break in the middle of a word

### v0.2.1 — 2026-12-19

- Japanese text rewritten with normal kanji for players aged 10 and up

### v0.2.0 — 2026-12-19

- Free mode with four mix sizes, a visibility-aware timer, separate time and turn bests, and same/new cube controls
- Free-mode hints for 3-, 5-, and 8-turn mixes, with a hint-free full mix
- A full-screen Home with progress-aware play/continue actions, separate level and free-mode pickers, and preserved in-progress cubes
- Clearer three-slot star results and reasons, a one-time star guide, and a dedicated last-level continuation screen

### v0.1.0 — 2026-12-19

- Initial public-ready release with ten solve and pattern levels
- Offline app shell, install manifest, home-screen icons, and vendored renderer
- Colour-preserving outline hints and right/not-quite feedback after hinted moves
- Bilingual Japanese and English interface with device-language default
