# Music licenses (candidates, 18 Oct 2026)

Angel: "yauda gausa pake lagu roti. cari lagu sejenis yang ga butuh perijinan". Roti is **not** used.
Rule: CC0/public domain first, CC BY with credit only if needed; never NC/ND, "YouTube only" or YouTube rips.
Tracks 1, 2 and 4 are used; track 3 was skipped. Downloaded with curl from the OpenGameArt file links into `art/music-src/` (gitignored), then made into loops by `tools/make_music.py`.

## Proposed (all CC0)

| # | Title | Artist | Source | License (as shown on the page) | Evidence (quoted from the page) | File on the page |
|---|---|---|---|---|---|---|
| 1 | Chill lofi inspired | omfgdude (OMF-Games) | https://opengameart.org/content/chill-lofi-inspired | CC0 | "You may use this however you like and if you do I would love to see it." | ChillLofi.ogg 6.5 MB / ChillLofiR.mp3 2.7 MB |
| 2 | Lofi Hip Hop Loop | omfgdude (OMF-Games) | https://opengameart.org/content/lofi-hip-hop-loop | CC0 | author comment: "I specifically do not need attribution for this" (optional credit name: OMF-Games) | LofiLoop.ogg 1.4 MB |
| 3 | lofi again | omfgdude (OMF-Games) | https://opengameart.org/content/lofi-again | CC0 | made with a Korg Triton, 4 instrumental tracks + ambience (own recording) | lofiagain.ogg ~2.4 MB |
| 4 | Chill Out Theme | Komiku (posted as Loyalty Freak Music) | https://opengameart.org/content/chill-out-theme | CC0 (links creativecommons.org/publicdomain/zero/1.0/) | from the album "It's time for adventure vol 2"; Komiku states on OpenGameArt that all music written by Komiku is CC0; Komiku's FMA tracks mirrored by the Library of Congress (Citizen DJ) are marked dedicated to the public domain | Komiku - It's time for adventure vol 2 - 02 Chill Out Theme.mp3 7.7 MB |

CC0 needs no credit, but the game's Credits page will still name every track, artist and source as a courtesy.

## Shipped

| Picker name | Source track | Loop | File |
|---|---|---|---|
| Chill lofi | Chill lofi inspired (omfgdude) | 66.85 s from 11.0 s | `assets/music/chill-lofi-inspired.m4a` (AAC 48 kbps, 408 KB) |
| Lofi loop | Lofi Hip Hop Loop (omfgdude) | 68.03 s from 11.75 s | `assets/music/lofi-loop.m4a` (AAC 48 kbps, 414 KB) |
| Chill out | Chill Out Theme (Komiku) | 65.99 s from 0.0 s | `assets/music/chill-out-theme.m4a` (AAC 48 kbps, 401 KB) |

- 48 kbps, not 64, and loops of about 66–68 s: the itch zip must stay under 9,900,000 bytes. Built with `python3 tools/make_music.py 48 68 65`.
- Each loop point is chosen where the loudness after the end matches the start, then aligned on the waveform (±50 ms), with a 0.4 s cross-fade. The sample jump at the seam is ≤ 0.008 (no click).
- Loudness is normalised to −27 dBFS RMS, close to the synth tracks.
- All three are credited in the game's Credits page (title, artist, OpenGameArt link, CC0).

## Not proposed

- **Holizna "Lo-Fi and Chill" collection** (https://opengameart.org/content/lo-fi-and-chill-collection): OpenGameArt says CC0 ("This music is public domain Cc0, so use it how you want!"), but the artist's Bandcamp track pages link CC BY 4.0, so the terms conflict. It also comes only as ~90 MB zips with no track list. Kept as a backup; if used, credit it as CC BY 4.0 to be safe.
- **"samurai champloo lofi" tracks on OpenGameArt:** their names point at a copyrighted work, which raises a sampling risk, so they are skipped.
- **Roti (@roti.sounds / roti.bandcamp.com):** no license stated, and Angel dropped it.

## Size plan (the itch zip must stay < 10 MB; it is 8.36 MB now)

- The four tracks are about 14 MB as published. Plan:
  - re-encode to AAC/OGG at 48–64 kbps;
  - trim each to a clean loop of about 75–120 s;
  - fade the loop seams.
- Budget: about 1.6 MB of music fits as-is. To fit all four, re-encode the pack pictures at WebP q75 instead of q82 (saves about 1.5 MB, to be checked visually). Otherwise ship 3 tracks.
- Tracks load only when picked (no extra start-up time). The three original code-made tracks (Café, Rainy day, Night owl) stay in the picker too.
