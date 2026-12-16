# Pieceful

A cozy jigsaw puzzle on a little wooden desk, by Angel (Gianne Angely). Solo, 12–1000 pieces, in the browser.

- Start screen with one Play button (continue, today's puzzle, or the next picture), a week of daily stamps and a streak.
- Daily puzzle: the same picture and cut for everyone that day, seeded by the date (no server).
- Picture packs (Cozy café, Desk life, pictures from Angel's games) with progress and stamps, or your own photo (stays on your device).
- Thick cardboard pieces, sorting trays (from 48 pieces, each one can be shown or hidden; H or the Trays button hides them all), preview, auto-save that survives an instant reload.
- Finish: the table clears, the seams melt, a wooden frame drops in, a short jingle; then hang it on the café wall.
- Settings: music and effects volume, table colour, piece shape, easy snap, sort trays on/off, English / Bahasa Indonesia, text size, reduce motion, reset progress.

## Run

```bash
npm run serve
```

Then open http://localhost:8087/ (it needs http, not `file://`). Add `?mute` to keep it silent.

## Test and build

```bash
npm test
```

```bash
npm run zip
```

`npm run zip` writes `itch/pieceful-web.zip`. Full player-flow check with 400% crops: `node tools/finalcheck.mjs desktop|phone|landscape|tablet [outDir]` (default `report/final-1130/`; the 12 Dec check is in `report/final-1212/`). Other headless checks: `tools/solve.mjs`, `tools/m2check.mjs`, `tools/m3check.mjs`, `tools/zipcheck.mjs`, `tools/restcheck.mjs` (where dropped pieces come to rest at the box) (Chrome runs with `--mute-audio`). Plan and progress: [PLAN.md](PLAN.md), [REPORT.md](REPORT.md).
