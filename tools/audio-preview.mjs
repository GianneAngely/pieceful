// Render the game's synthesized music + SFX offline in headless Chrome and save a WAV to listen to.
// node tools/audio-preview.mjs [seconds=24] [out=report/m4/sound-preview.wav] [track=cafe] [--music-only]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { launch } from "./cdp.mjs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--")), musicOnly = process.argv.includes("--music-only");
const [seconds = "24", out = "report/m4/sound-preview.wav", track = "cafe"] = args;
const t = await launch({ width: 800, height: 600 });
try {
  await t.open("?new");
  const r = await t.ev(`pd.renderPreview(${Number(seconds)}, ${JSON.stringify(track)}, ${!musicOnly})`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(r.wav, "base64"));
  console.log(JSON.stringify({ out, track, seconds: Number(seconds), peak: +r.peak.toFixed(3), clipped: r.peak >= 1, errors: t.errors }));
} finally {
  t.close();
}
