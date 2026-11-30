// Player flow (muted, headless): home, Play (first/daily puzzle), solve, finish card, wall, home again, reload.
// node tools/flowcheck.mjs desktop|phone|tablet outdir
import { launch, sleep } from "./cdp.mjs";
import { mkdirSync } from "node:fs";
const kind = process.argv[2] || "desktop", out = process.argv[3] || "report/final-1130";
mkdirSync(out, { recursive: true });
const vp = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, mobile: true }, tablet: { width: 820, height: 1180, mobile: true } }[kind];
const t = await launch({ ...vp, root: process.cwd() });
const shot = (n) => t.shot(`${out}/${kind}-${n}.png`), log = {};
try {
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(600); await shot("01a-intro"); await sleep(2200);
  await shot("01-home");
  await t.tap("#playBtn"); await sleep(400); await t.ready(); await sleep(2600);
  log.daily = await t.ev("({ ...pd.state(), daily: pd.scene.daily, trays: pd.scene.trays.length })");
  await shot("02-first-puzzle-coach");
  log.coachVisible = await t.ev("!document.getElementById('coach').hidden");
  log.solved = await t.solve(); await sleep(2500);
  await shot("03-done");
  log.doneText = await t.ev("document.getElementById('done').innerText");
  await t.tap("#wallBtn"); await sleep(1500); await shot("04-wall");
  await t.tap("#galClose"); await sleep(300);
  await t.tap("#again"); await sleep(2500); await shot("05-home-after");
  log.week = await t.ev("document.getElementById('week').innerText");
  await t.tap("#homeSettings"); await sleep(500); await shot("06-settings-from-home");
  console.log(JSON.stringify(log, null, 1)); console.log("errors:", JSON.stringify(t.errors));
} catch (e) { console.log("FAIL", e, JSON.stringify(log)); console.log("errors:", JSON.stringify(t.errors)); }
finally { t.close(); }
