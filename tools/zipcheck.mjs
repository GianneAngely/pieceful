// Test the itch zip as itch serves it: unzipped, inside a cross-origin iframe (page on localhost, game on 127.0.0.1).
// node tools/zipcheck.mjs <unzipped dir> <W>x<H> <outDir> [--mobile]
// Solves a 12-piece puzzle with real input inside the frame; checks sound, saving, finish framing, no outside requests.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const args = process.argv.slice(2), mobile = args.includes("--mobile"), [dir, size = "1280x800", out = "report/m4"] = args.filter((a) => !a.startsWith("--"));
const [width, height] = size.split("x").map(Number), tag = mobile ? "phone" : "desktop";
mkdirSync(out, { recursive: true });
// the itch-like host page lives next to the unzipped files but is not part of the zip
writeFileSync(join(dir, "_host.html"), `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#222}iframe{border:0;width:100%;height:100%;display:block}</style>
<iframe src="http://127.0.0.1:${"PORT"}/index.html?mute" allow="autoplay; fullscreen"></iframe>`);
const checks = {};
const check = (name, ok, detail = "") => { checks[name] = ok ? "ok" : `FAIL ${detail}`; };
const t = await launch({ width, height, mobile, root: resolve(dir) });
writeFileSync(join(dir, "_host.html"), (await import("node:fs")).readFileSync(join(dir, "_host.html"), "utf8").replace("PORT", t.httpPort));
try {
  await t.send("Page.navigate", { url: t.url("_host.html") });
  check("game frame found (cross-origin)", await t.useFrame("127.0.0.1"));
  await t.ready();
  check("game starts in the frame", (await t.ev("document.getElementById('info').textContent")).startsWith("Pastel café"));
  await t.ev("document.getElementById('count').value = '12'");
  await t.ev("document.getElementById('new').click()");
  await sleep(600);
  await t.ev("document.getElementById('start').click()");
  // the new puzzle loads async (picture first): wait for it, or the first drags land on the old board
  for (let i = 0; i < 100 && (await t.ev("pd.scene?.puz?.pieces.length")) !== 12; i++) await sleep(100);
  await t.ready();
  await t.shot(join(out, `zip-${tag}-start.png`));
  await t.ev("window.pdEvents = [], 1");
  const solved = await t.solve();
  check("solve 12 pieces in the frame", solved, solved ? "" : JSON.stringify(await t.ev(`(() => { const s = pd.scene, b = s.board;
    return { groups: pd.state().groups, cell: [Math.round(b.cw), Math.round(b.ch)], off: s.puz.pieces.map((p) => [Math.round(b.x[p.i] - p.x), Math.round(b.y[p.i] - p.y)]),
      events: window.pdEvents.slice(0, 12), title: !!document.getElementById("titleCard") }; })()`)));
  await sleep(1500);
  const a = await t.ev("({ state: pd.audio.ctx?.state, sfx: pd.audio.stats.sfx, bars: pd.audio.stats.bars })");
  check("audio unlocked by the first touch/click", a.state === "running", JSON.stringify(a));
  check("sound effects played", a.sfx >= 12, JSON.stringify(a));
  check("music playing", a.bars >= 1, JSON.stringify(a));
  check("finish: picture framed (seams faded)", (await t.ev("pd.scene.ghost.alpha")) === 1);
  check("finish card shown", await t.ev("!document.getElementById('done').hidden"));
  check("saved to gallery in the frame", (await t.ev("pd.lib.gallery().then((g) => g.length)")) === 1);
  await t.shot(join(out, `zip-${tag}-done.png`));
  const outside = t.requests.filter((r) => !/^http:\/\/(localhost|127\.0\.0\.1):/.test(r.url) && !/^(blob|data):/.test(r.url));
  check("no request to any outside server", outside.length === 0, JSON.stringify(outside.slice(0, 3)));
  const missing = await t.ev("performance.getEntriesByType('resource').filter((e) => e.responseStatus >= 400).map((e) => e.name)");
  check("no missing files in the zip", !missing?.length, JSON.stringify(missing));
} finally {
  t.close();
}
console.log(JSON.stringify({ size, mobile, checks, errors: t.errors }, null, 1));
