# Pieceful

A cozy jigsaw puzzle on a little wooden desk, by Angel (Gianne Angely). Solo, 12–1000 pieces, in the browser.

- Picture packs (Cozy café, Desk life, pictures from Angel's games) or your own photo (stays on your device).
- Sorting trays, preview, gallery of finished puzzles, auto-save.
- Desk colours, three original lo-fi tracks, wooden click sounds.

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

`npm run zip` writes `itch/pieceful-web.zip`. Headless checks: `tools/solve.mjs`, `tools/m2check.mjs`, `tools/m3check.mjs`, `tools/zipcheck.mjs` (Chrome runs with `--mute-audio`). Plan and progress: [PLAN.md](PLAN.md), [REPORT.md](REPORT.md).
