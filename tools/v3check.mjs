// Checks + screenshots for the tanggle-parity pass: glow near the end, toggle mode, cut preview + slider,
// draggable/resizable preview, volume sliders, finish stats + confetti + time-lapse, reduced motion.
// node tools/v3check.mjs [--mobile] -> report/v3/
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const mobile = process.argv.includes("--mobile"), out = "report/v3", tag = mobile ? "phone" : "desktop";
mkdirSync(out, { recursive: true });
const t = await launch(mobile ? { width: 390, height: 844, mobile } : { width: 1440, height: 900 });
const shot = (n) => t.shot(join(out, `${tag}-${n}.png`)), checks = {};
const check = (name, ok, info = "") => { checks[name] = ok ? "ok" : `FAIL ${info}`; };
const press = async (key) => { await t.send("Input.dispatchKeyEvent", { type: "keyDown", key, text: key }); await t.send("Input.dispatchKeyEvent", { type: "keyUp", key }); await sleep(150); };
try {
  await t.open("?n=24&seed=5&img=pack/cafe/storefront&new");
  const { n, cols } = await t.ev("pd.state()");
  // cut preview + slider in the picker
  await t.tap("#new"); await sleep(600);
  await t.tap('.tile[data-ref="pack/cafe/storefront"]'); await sleep(400);
  await t.ev("document.getElementById('countRange').value = '500', document.getElementById('countRange').dispatchEvent(new Event('input')), 1");
  await sleep(300);
  check("slider sets the piece count", Math.abs(Number(await t.ev("document.getElementById('count').value")) - 110) <= 1, await t.ev("document.getElementById('count').value"));
  check("cut preview shows the grid", /^Puzzle will be \d+ pieces · \d+ × \d+ · quality \w+$/.test(await t.ev("document.getElementById('cutText').textContent")), await t.ev("document.getElementById('cutText').textContent"));
  check("cut lines drawn", await t.ev("(() => { const c = document.getElementById('cutCanvas'); return c.width > 50 && c.height > 50; })()"));
  await shot("1-picker-cut");
  await t.ev("document.getElementById('pickClose').click(), 1");
  // solve all but the last 2 pieces: glow on the loose ones
  const home = await t.ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.cw / 2, s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
  await t.drag(await t.ev("pd.at(0)"), home);
  for (let i = 1; i < n - 2; i++) { const g = await t.ev(`pd.goal(${i}, ${i % cols ? i - 1 : i - cols})`); await t.drag(await t.ev(`pd.at(${i})`), [g[0] + 2, g[1] - 2]); }
  await sleep(500);
  const glows = await t.ev("pd.scene.glows.size");
  check("loose pieces glow near the end", glows === 2, `glows ${glows}`);
  await shot("2-glow");
  // H forces / clears the glow
  await t.ev("document.getElementById('highlightOn').click(), 1"); await sleep(200);
  check("glow setting off clears it", (await t.ev("pd.scene.glows.size")) === 0);
  await press("r");
  check("R shows the glow anyway", (await t.ev("pd.scene.glows.size")) === 2);
  await press("r");
  await t.ev("document.getElementById('highlightOn').click(), 1");
  // preview: drag moves it, corner resizes, tap closes
  await t.tap("#previewBtn"); await sleep(300);
  const lift = mobile ? await t.ev("pd.touchLift()") : 0;   // cdp's touch drag aims lower by this for pieces
  const r0 = await t.ev("(() => { const r = document.getElementById('preview').getBoundingClientRect(); return [r.x, r.y, r.width]; })()");
  await t.drag([r0[0] + 30, r0[1] + 16], [r0[0] + 30 - 60, r0[1] + 16 + 80]);   // by the title bar
  await sleep(200);
  const r1 = await t.ev("(() => { const r = document.getElementById('preview').getBoundingClientRect(); return [r.x, r.y, r.width]; })()");
  check("preview drags", Math.abs(r1[0] - r0[0] + 60) < 4 && Math.abs(r1[1] - r0[1] - 80 - lift) < 4 && !(await t.ev("document.getElementById('preview').hidden")), JSON.stringify([r0, r1]));
  const gp = await t.ev("(() => { const r = document.getElementById('previewGrip').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
  await t.drag(gp, [gp[0] + 50, gp[1] + 20]);
  await sleep(200);
  const w2 = await t.ev("document.getElementById('preview').getBoundingClientRect().width");
  check("preview resizes from the corner", Math.abs(w2 - Math.min(r1[2] + 50, (await t.ev('innerWidth')) - 16)) < 4 + lift, `${r1[2]} -> ${w2}`);
  await shot("3-preview-moved");
  await t.tap("#previewClose"); await sleep(200);
  check("× closes the preview", await t.ev("document.getElementById('preview').hidden"));
  // toggle mode: tap a piece, tap where it goes
  await t.ev("document.getElementById('toggleMode').click(), 1");
  const i = n - 2, goal = await t.ev(`pd.goal(${i}, ${i % cols ? i - 1 : i - cols})`), at = await t.ev(`pd.at(${i})`);
  await t.tap0(at); await sleep(150);
  check("toggle mode: tap picks the piece up", await t.ev("!!pd.scene.drag && pd.scene.drag.sticky"));
  await t.tap0(goal); await sleep(300);
  check("toggle mode: second tap puts it down and it joins", (await t.ev("pd.state().groups")) === 2, `groups ${await t.ev("pd.state().groups")}`);
  await t.ev("document.getElementById('toggleMode').click(), 1");
  // volume sliders
  await t.ev("(() => { for (const [id, v] of [['musicVol', '30'], ['sfxVol', '60']]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); } return 1; })()");
  await sleep(400);
  const vol = await t.ev("({ m: pd.audio.vol.music, s: pd.audio.vol.sfx, mg: pd.audio.bus?.musicVol.gain.value, sg: pd.audio.bus?.sfx.gain.value })");
  check("music and effects volume are separate", vol.m === 0.3 && vol.s === 0.6 && Math.abs(vol.mg - 0.3) < 0.05, JSON.stringify(vol));
  await t.tap("#settingsBtn"); await sleep(300); await shot("4-settings");
  await t.ev("document.getElementById('settingsClose').click(), 1");
  // finish: stats, confetti, time-lapse
  const j = n - 1, g2 = await t.ev(`pd.goal(${j}, ${j % cols ? j - 1 : j - cols})`);
  await t.drag(await t.ev(`pd.at(${j})`), g2);
  await sleep(1300);
  check("confetti", await t.ev("!document.getElementById('confetti').hidden"));
  await sleep(600);
  await shot("5-finish");
  const stats = await t.ev("[...document.querySelectorAll('#doneStats li')].map((l) => l.textContent)");
  check("finish stats: time, moves, best streak", stats.length === 3 && /moves/.test(stats[0]) && /streak/.test(stats[2]), JSON.stringify(stats));
  check("time-lapse button", await t.ev("!document.getElementById('replayBtn').hidden"));
  await t.ev("window.pdEvents = []; document.getElementById('replayBtn').click(), 1");
  await sleep(2500);
  check("time-lapse rewinds the board", (await t.ev("pd.scene.replaying && pd.state().groups")) > 1);
  await shot("6-timelapse");
  for (let k = 0; k < 80 && (await t.ev("pd.scene.replaying")); k++) await sleep(250);
  await sleep(1500);
  check("time-lapse ends on the finished picture", await t.ev("!pd.scene.replaying && pd.state().groups === 1 && pd.scene.ghost.alpha > 0.8 && !document.getElementById('done').hidden"));
  await shot("7-after-timelapse");
  // reduced motion setting
  await t.ev("document.getElementById('reducedOn').click(), 1");
  check("reduce motion setting", await t.ev("document.documentElement.classList.contains('reduced')"));
  await t.ev("document.getElementById('reducedOn').click(), 1");
  // resume keeps the time-lapse recording
  await t.open("?n=12&seed=9&img=pack/cafe/storefront&new");
  const d0 = await t.ev("pd.at(1)"), g0 = await t.ev("pd.at(0)");
  await t.drag(d0, [g0[0] + 150, g0[1]]);
  await sleep(700);
  await t.send("Page.reload"); await sleep(500); await t.ready();
  check("recording survives reload", (await t.ev("pd.scene.rec?.ev.length")) >= 1);
  console.log(JSON.stringify({ size: mobile ? "390x844" : "1440x900", checks, errors: t.errors }, null, 1));
} finally { t.close(); }
