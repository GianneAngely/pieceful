// Final check 30 Nov (muted, headless, real mouse/touch): the whole player flow and every audit defect, with 400% zoom crops.
// node tools/finalcheck.mjs desktop|phone|landscape|tablet|<W>x<H> [outDir]  -> <outDir>/<kind>-*.png + <kind>-log.json (default report/final-1130)
import { writeFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const kind = process.argv[2] || "desktop", out = process.argv[3] || "report/final-1130";
mkdirSync(out, { recursive: true });
const vp = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, mobile: true }, landscape: { width: 844, height: 390, mobile: true }, tablet: { width: 820, height: 1180, mobile: true } }[kind]
  ?? (([width, height]) => ({ width, height }))(kind.split("x").map(Number));   // a desktop window size, e.g. 1280x620 (a laptop browser that is not full screen)
const t = await launch({ ...vp, root: process.cwd() });
const log = {}, shot = (n) => t.shot(`${out}/${kind}-${n}.png`);
// 400%: a CSS-px clip captured at 4 device px per CSS px
const zoom = async (n, x, y, w, h) => writeFileSync(`${out}/${kind}-${n}-z400.png`, Buffer.from((await t.send("Page.captureScreenshot", { format: "png", clip: { x, y, width: w, height: h, scale: vp.mobile ? 4 / 3 : 2 } })).result.data, "base64"));
const trayAt = (k) => t.ev(`(() => { const s = pd.scene, q = s.trays[${k}]; if (!q) return null; const p = s.toScreen((q.ix0 + q.ix1) / 2, (q.iy0 + q.iy1) / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
const click = (sel) => t.ev(`document.querySelector(${JSON.stringify(sel)}).click(), 1`);
try {
  // ---- first visit: intro, home, Play (first puzzle, the coach hand) ----
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(450); await shot("01a-intro");
  await sleep(2400); await shot("01-home");
  log.home = await t.ev(`({ play: document.getElementById('playTitle').textContent, sub: document.getElementById('playSub').textContent, tiles: new Set([...document.querySelectorAll('.tile')].map(e => Math.round(e.getBoundingClientRect().height))).size })`);
  await t.tap("#homeSettings"); await sleep(400); await shot("02-settings-from-home");
  for (const tab of ["puzzle", "controls", "access", "about"]) { await click(`#settings [data-tab="${tab}"]`); await sleep(250); await shot(`02-settings-${tab}`); }
  await click("#settingsClose"); await sleep(200);
  await t.tap("#playBtn"); await sleep(400); await t.ready(); await sleep(2700);
  await shot("03-first-puzzle-coach");
  log.first = await t.ev("({ ...pd.state(), daily: pd.scene.daily, trays: pd.scene.trays.length, coach: !document.getElementById('coach').hidden })");
  // D5: a piece dropped in the corner of the screen comes back into view
  await t.drag(await t.ev("pd.at(5)"), [vp.width - 2, vp.height - 2]); await sleep(700);
  log.D5 = await t.ev("(() => { const s = pd.scene, b = s.board, a = s.toScreen(b.x[5], b.y[5]), c = s.toScreen(b.x[5] + s.puz.cw, b.y[5] + s.puz.ch); return { x0: a.x / pd.DPR, y0: a.y / pd.DPR, x1: c.x / pd.DPR, y1: c.y / pd.DPR, w: innerWidth, h: innerHeight }; })()");
  log.D5.inView = log.D5.x0 >= 0 && log.D5.y0 >= 0 && log.D5.x1 <= log.D5.w && log.D5.y1 <= log.D5.h;
  await shot("04-corner-drop");
  log.firstSolved = await t.solve(); await sleep(3000);
  await shot("05-done");   // D1: no trays/lid left; D11: unlock row; D12: same time on card and footer
  log.done = await t.ev("document.getElementById('done').innerText");
  log.D1 = await t.ev("({ trays: pd.scene.trayImgs.map(i => i.alpha), lid: pd.scene.lidImg.alpha, frame: pd.scene.frameImg?.alpha })");
  const fr = await t.ev("(() => { const s = pd.scene, p = s.toScreen(0, 0), q = s.toScreen(s.puz.cw, s.puz.ch); return [p.x / pd.DPR, p.y / pd.DPR, (q.x - p.x) / pd.DPR]; })()");
  await zoom("05-done-corner", fr[0] - fr[2] * 0.6, fr[1] - fr[2] * 0.6, fr[2] * 1.6, fr[2] * 1.6);
  await t.tap("#wallBtn"); await sleep(1600); await shot("06-wall");
  await click("#galClose"); await sleep(200);
  await t.tap("#again"); await sleep(2600); await shot("07-home-after");
  log.homeAfter = await t.ev(`({ sub: document.getElementById('playSub').textContent, week: document.getElementById('week').innerText.replace(/\\n/g, ' ') })`);
  // language + text size
  await t.tap("#homeSettings"); await click('#settings [data-tab="access"]'); await click('#langSeg [data-v="id"]'); await click('#sizeSeg [data-v="l"]'); await sleep(400);
  await shot("08-settings-id-large");
  await click("#settingsClose"); await sleep(300); await shot("08-home-id");
  await t.tap("#homeSettings"); await click('#settings [data-tab="access"]'); await click('#langSeg [data-v="en"]'); await click('#sizeSeg [data-v="m"]'); await click("#settingsClose"); await sleep(300);
  // ---- 12 pieces from the picker ----
  await t.tap('.tile[data-ref="pack/cafe/counter"]'); await sleep(700);
  await t.ev(`(() => { const c = document.getElementById('count'); c.value = '12'; c.dispatchEvent(new Event('change')); return 1; })()`); await sleep(300);
  await t.tap("#start"); await sleep(400); await t.ready(); await sleep(900);
  await shot("09-board-12");
  log.state12 = await t.ev("({ ...pd.state(), trays: pd.scene.trays.length })");
  log.solved12 = await t.solve(); await sleep(2500); await shot("10-done-12");
  // ---- 48 pieces: trays, a group in a tray (D2), seams (D6), thickness (D8), unstack (D10), organize menu (D13) ----
  await t.open("?n=48&seed=11&img=pack/cafe/storefront&new"); await sleep(900);
  await shot("11-board-48");
  log.trays48 = await t.ev("pd.scene.trays.map(q => { const a = pd.scene.toScreen(q.ix0, q.iy0), b = pd.scene.toScreen(q.ix1, q.iy1); return [q.name, Math.round((b.x - a.x) / pd.DPR), Math.round((b.y - a.y) / pd.DPR)]; })");
  log.pieceCss48 = await t.ev("Math.round(pd.scene.puz.cw * pd.scene.cameras.main.zoom / pd.DPR)");
  log.labelCssPx = await t.ev("pd.scene.trayTags.map(g => Math.round(g.list[1].height * g.scaleX * pd.scene.cameras.main.zoom / pd.DPR))");
  const tr0 = await trayAt(0);
  await t.drag(await t.ev("pd.at(1)"), tr0); await sleep(700);
  await t.drag(await t.ev("pd.at(0)"), await t.ev("pd.goal(0, 1)").then((g) => [g[0] - 3, g[1] + 2])); await sleep(900);
  log.D2 = await t.ev("(() => { const s = pd.scene, b = s.board, g = [0, 1]; const inT = g.map(i => s.trays.some(q => b.x[i] + s.puz.cw > q.x0 && b.x[i] < q.x1 && b.y[i] + s.puz.ch > q.y0 && b.y[i] < q.y1)); return { joined: s.board.parent && (pd.state().groups), overlapsTray: inT }; })()");
  await shot("12-group-out-of-tray");
  const p0 = await t.ev("pd.at(0)"), p1 = await t.ev("pd.at(1)"), cw = Math.abs(p1[0] - p0[0]) || 40;
  await zoom("12-seam", (p0[0] + p1[0]) / 2 - cw * 0.6, p0[1] - cw * 0.6, cw * 1.2, cw * 1.2);
  await zoom("12-piece-edge", p0[0] - cw * 0.9, p0[1] - cw * 0.9, cw * 1.4, cw * 1.4);
  // D10: put the group on top of a loose piece
  await t.drag(await t.ev("pd.at(0)"), await t.ev("pd.at(20)")); await sleep(1100);
  log.D10 = await t.ev("(() => { const s = pd.scene, b = s.board, ov = (i, k) => Math.max(0, Math.min(b.x[i], b.x[k]) + s.puz.cw - Math.max(b.x[i], b.x[k])) * Math.max(0, Math.min(b.y[i], b.y[k]) + s.puz.ch - Math.max(b.y[i], b.y[k])) / (s.puz.cw * s.puz.ch); return Math.max(ov(20, 0), ov(20, 1)).toFixed(2); })()");
  await shot("13-unstack");
  await t.tap("#organizeBtn"); await sleep(500); await shot("14-organize");
  log.D13kbdVisible = await t.ev("[...document.querySelectorAll('#organize kbd')].some(k => k.offsetParent)");
  await t.ev("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1"); await sleep(200);
  // ---- 100 pieces: save right before a reload (D3), sharpness (D7) ----
  await t.open("?n=100&seed=7&img=pack/cafe/storefront&new"); await sleep(900);
  await shot("15-board-100");
  for (let i = 0; i < 6; i++) await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
  const before = (await t.ev("pd.state()")).locked; await sleep(50);
  await t.send("Page.reload"); await sleep(600); await t.ready();
  log.D3 = { before, after: (await t.ev("pd.state()")).locked, resumed: (await t.ev("pd.state()")).resumed };
  await shot("16-after-reload");
  const a = await t.ev("pd.at(50)"), pw = await t.ev("pd.scene.puz.cw * pd.scene.cameras.main.zoom / pd.DPR");
  log.pieceCss100 = Math.round(pw);
  await zoom("17-piece100", a[0] - pw, a[1] - pw, pw * 2, pw * 2);
  // ---- 500 (and 1000 on desktop): start time, sharpness, a full solve of 500 on desktop ----
  for (const n of vp.mobile ? [500] : [500, 1000]) {
    const t0 = Date.now();
    await t.open(`?n=${n}&seed=5&img=pack/cafe/storefront&new`);
    log[`start${n}ms`] = Date.now() - t0;
    await sleep(900); await shot(`18-board-${n}`);
    const b = await t.ev("pd.at(250)"), w = await t.ev("pd.scene.puz.cw * pd.scene.cameras.main.zoom / pd.DPR");
    log[`pieceCss${n}`] = Math.round(w * 10) / 10;
    await zoom(`19-piece${n}`, b[0] - Math.max(30, w * 1.5), b[1] - Math.max(30, w * 1.5), Math.max(60, w * 3), Math.max(60, w * 3));
  }
  if (kind === "desktop") {   // a whole 500 piece puzzle, then the finish
    await t.open("?n=500&seed=9&img=pack/desk/study-desk&new"); await sleep(600);
    const t0 = Date.now(); log.solved500 = await t.solve(); log.solve500ms = Date.now() - t0;
    await sleep(3000); await shot("20-done-500");
  }
  log.errors = t.errors;
} catch (e) { log.crash = String(e.stack); log.errors = t.errors; }
finally { writeFileSync(`${out}/${kind}-log.json`, JSON.stringify(log, null, 1)); console.log(JSON.stringify(log, null, 1)); t.close(); }
