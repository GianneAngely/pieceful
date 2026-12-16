// App icon for the desktop builds: one real piece, cut from the Cat barista picture by the game's cutter, on the lilac table.
// node tools/appicon.mjs   -> desktop/icons/icon.png (Linux), icon.ico (Windows), icon.icns (macOS, with the usual margin)
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const ROOT = join(import.meta.dirname, ".."), OUT = join(ROOT, "desktop/icons"), TMP = mkdtempSync(join(tmpdir(), "pz-icon-"));
const t = await launch({ width: 1024, height: 1024, root: ROOT });
await t.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 1024, deviceScaleFactor: 1, mobile: false });
await t.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
try {
  await t.send("Page.navigate", { url: t.url("tools/appicon.html") });
  for (let i = 0; i < 60 && !(await t.ev("window.READY")); i++) await sleep(200);
  await t.shot(join(TMP, "mac.png"));
} finally { t.close(); }
const magick = (...a) => execFileSync("magick", a);
magick(join(TMP, "mac.png"), "-crop", "824x824+100+100", "+repage", "-resize", "512x512", "-strip", join(OUT, "icon.png"));
magick(join(OUT, "icon.png"), "-define", "icon:auto-resize=256,128,64,48,32,24,16", join(OUT, "icon.ico"));
const set = join(TMP, "icon.iconset"); mkdirSync(set);
for (const s of [16, 32, 128, 256, 512]) for (const k of [1, 2]) magick(join(TMP, "mac.png"), "-resize", `${s * k}x${s * k}`, join(set, `icon_${s}x${s}${k > 1 ? "@2x" : ""}.png`));
execFileSync("iconutil", ["-c", "icns", set, "-o", join(OUT, "icon.icns")]);
rmSync(TMP, { recursive: true });
console.log("desktop/icons written", t.errors);
process.exit(0);
