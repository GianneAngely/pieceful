// Sort trays switched in awkward ways (muted, headless): twice in a row, three switches quickly, in the middle of a sort, from Home
// with a saved puzzle, and with 500 / 1000 pieces. No piece may be stacked, under a tray's wood or out of view.
// node tools/traycheck.mjs [WxH[m],...]   (m = touch phone; default 1440x900,390x844m)
import { launch, sleep } from "./cdp.mjs";
let fails = 0;
const ok = (n, v, d = "") => { if (!v) fails++; console.log(v ? "ok  " : "FAIL", n, v && !d ? "" : d); };
// state: pieces neither stacked (same spot), nor under the box/tray wood while loose, nor outside the table view
const AUDIT = `(() => { const s = pd.scene, b = s.board, { cw, ch, W, H, rim } = s.puz, n = s.puz.pieces.length, inTray = new Set(s.trays.flatMap((_, k) => s.trayList(k)));
  const free = s.puz.pieces.map((p) => p.i).filter((i) => !inTray.has(i) && !s.locked(i) && !s.pocket.includes(i));
  let stacked = 0, under = 0, bad = 0;
  for (let q = 0; q < free.length; q++) { const i = free[q]; if (!Number.isFinite(b.x[i]) || !Number.isFinite(b.y[i])) bad++;
    if (s.trays.some((t) => b.x[i] + cw * 0.8 > t.x0 && b.x[i] + cw * 0.2 < t.x1 && b.y[i] + ch * 0.8 > t.y0 && b.y[i] + ch * 0.2 < t.y1)) under++;
    for (let r = q + 1; r < free.length; r++) { const j = free[r]; if (Math.abs(b.x[i] - b.x[j]) < cw * 0.6 && Math.abs(b.y[i] - b.y[j]) < ch * 0.6) stacked++; } }
  const off = s.puz.pieces.filter((p) => { const [x, y] = pd.at(p.i); return !(x > 0 && y > 0 && x < innerWidth && y < innerHeight); }).length;
  return { n, trays: s.trays.map((t, k) => t.name + ':' + s.trayList(k).length).join(' '), stacked, under, bad, off }; })()`;
const good = (a) => a && !a.stacked && !a.under && !a.bad && !a.off;
for (const size of (process.argv[2] || "1440x900,390x844m").split(",")) {
  const mobile = size.endsWith("m"), [width, height] = size.replace("m", "").split("x").map(Number), t = await launch({ width, height, mobile });
  const click = (sel) => t.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), 1)`);
  const reset = () => t.ev("(['trayEdges','trayColours','trayExtras','traysLast'].forEach((k) => localStorage.removeItem('puzzledesk.' + k)), localStorage.setItem('puzzledesk.coached','1'), 1)");
  const start = async (n) => { await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(900); await reset(); await t.open(`?n=${n}&seed=7&img=pack/cafe/storefront&new`); await sleep(500); };
  const sort = async () => { await click("#orgEdges"); await sleep(800); await click("#orgColours"); await sleep(900); };
  try {
    for (const [name, gaps] of [["double tap 80 ms", [80]], ["4 taps 120 ms", [120, 120, 120]], ["5 taps 250 ms", [250, 250, 250, 250]]]) {
      await start(100); await sort(); const a0 = await t.ev(AUDIT);
      await click("#traysBtn"); for (const g of gaps) { await sleep(g); await click("#traysBtn"); }
      await sleep(1600); const a = await t.ev(AUDIT);
      ok(`${size} ${name}`, good(a) && (gaps.length % 2 === 0 || a.trays === a0.trays), JSON.stringify(a));
    }
    await start(100); await sort();
    for (const k of ["trayEdges", "trayColours", "trayExtras"]) { await click("#" + k); await sleep(150); }
    await sleep(1500); let a = await t.ev(AUDIT); ok(`${size} three switches off quickly`, good(a) && a.trays === "", JSON.stringify(a));
    for (const k of ["trayExtras", "trayEdges", "trayColours"]) { await click("#" + k); await sleep(150); }
    await sleep(1500); a = await t.ev(AUDIT); ok(`${size} three switches back on quickly`, good(a) && /Edges:[1-9].*Colours:[1-9]/.test(a.trays), JSON.stringify(a));
    await start(100); await sort(); await click("#traysBtn"); await sleep(100); await click("#orgOutside"); await sleep(1600); a = await t.ev(AUDIT); ok(`${size} hide then Organize at once`, good(a), JSON.stringify(a));
    await start(100); await click("#orgEdges"); await sleep(100); await click("#traysBtn"); await sleep(1600); a = await t.ev(AUDIT); ok(`${size} Edges sort then hide at once`, good(a), JSON.stringify(a));
    // mid-game: pieces framed, a joined group and single pieces the player put down (one where the tray column will come back)
    await start(100); await sort();
    const cols = await t.ev("pd.state().cols"), spotAt = (x, y) => t.ev(`(() => { const s = pd.scene, c = s.core(), p = s.toScreen(${x}, ${y}); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
    for (const i of [0, 1, 2]) await t.drag(await t.ev(`pd.at(${i})`), await spotAt(`s.puz.cw * ${i + 0.5}`, "s.puz.ch * 0.5"));
    const j = cols * 4 + 4;
    await t.ev(`(() => { const s = pd.scene, b = s.board; for (const i of [${j}, ${j + 1}]) { b.x[i] = s.core().x1 + s.puz.cw * (1.2 + (i - ${j})); b.y[i] = s.puz.ch * 2; s.sync(i); } })()`);
    await t.drag(await t.ev(`pd.at(${j + 1})`), await t.ev(`(() => { const g = pd.goal(${j + 1}, ${j}); return [g[0] + 2, g[1] - 2]; })()`)); await sleep(700);
    const POS = "JSON.stringify(pd.scene.puz.pieces.map((p) => [Math.round(pd.scene.board.x[p.i]), Math.round(pd.scene.board.y[p.i])]))", at = async () => JSON.parse(await t.ev(POS));
    const g0 = await t.ev("pd.state()"), p0 = await at();
    await click("#traysBtn"); await sleep(1600); let m = await t.ev(AUDIT); const p1 = await at(), still = [0, 1, 2, j, j + 1];
    ok(`${size} mid-game hide: framed pieces and the joined pair stay (${g0.locked} framed, ${g0.groups} groups)`, g0.locked >= 1 && g0.groups < g0.n && !m.stacked && !m.bad && still.every((i) => p0[i].join() === p1[i].join()) && (await t.ev("pd.state().groups")) === g0.groups, JSON.stringify([m, still.map((i) => [p0[i], p1[i]])]));
    // a single piece and the pair put down right where the trays come back: they slide off the wood, nothing is lost
    await t.ev(`(() => { const s = pd.scene, b = s.board, x = -s.puz.W * 0.45, y = s.puz.H * 0.4, dx = x - b.x[${j}], dy = y - b.y[${j}]; for (const i of [${j}, ${j + 1}]) { b.x[i] += dx; b.y[i] += dy; s.sync(i); } })()`);
    await click("#traysBtn"); await sleep(1600); m = await t.ev(AUDIT);
    ok(`${size} mid-game show: nothing under the trays, same groups`, good(m) && (await t.ev("pd.state().groups")) === g0.groups && (await t.ev("pd.state().locked")) === g0.locked, JSON.stringify(m));
    // three joined pairs side by side where the trays come back, and a single piece next to them: none on another, none under the wood
    const U = await t.ev("(() => { const q = pd.scene.trays; return { x0: Math.min(...q.map((r) => r.x0)), x1: Math.max(...q.map((r) => r.x1)), y0: Math.min(...q.map((r) => r.y0)), y1: Math.max(...q.map((r) => r.y1)) }; })()");
    await click("#traysBtn"); await sleep(1600);
    const pairs = [cols * 2 + 3, cols * 3 + 6, cols * 5 + 2];
    await t.ev(`(async () => { const B = await import('/src/board.js'), s = pd.scene, b = s.board; ${JSON.stringify(pairs)}.forEach((a, k) => { b.x[a] = ${U.x0} + ${U.x1 - U.x0} * (0.2 + 0.08 * k); b.y[a] = ${U.y0} + ${U.y1 - U.y0} * (0.1 + 0.3 * k); b.x[a + 1] = b.x[a] + s.puz.cw; b.y[a + 1] = b.y[a]; B.snap(b, a, 5); s.sync(a); }); })()`);
    const g1 = await t.ev("pd.state().groups");
    await click("#traysBtn"); await sleep(1600); m = await t.ev(AUDIT);
    ok(`${size} three more pairs under the returning trays (${g0.groups} to ${g1} groups)`, g1 < g0.groups && good(m) && (await t.ev("pd.state().groups")) === g1, JSON.stringify(m));
    // Home: the saved puzzle waits behind Home; trays off there, then back to it
    await start(100); await sort(); await sleep(900);
    await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(2500);
    await click("#trayEdges"); await click("#trayColours"); await click("#trayExtras"); await sleep(1800);
    a = await t.ev(AUDIT); ok(`${size} all off from Home, saved puzzle behind it`, a && !a.stacked && !a.under && !a.bad && a.trays === "" && a.n > 90, JSON.stringify(a));
    for (const n of [500, 1000]) {
      await start(n); await sleep(1500); await sort(); await sleep(600);
      const ms = await t.ev("(() => { const t0 = performance.now(); document.getElementById('traysBtn').click(); return Math.round(performance.now() - t0); })()"); await sleep(2500); a = await t.ev(AUDIT);
      const ms2 = await t.ev("(() => { const t0 = performance.now(); document.getElementById('traysBtn').click(); return Math.round(performance.now() - t0); })()"); await sleep(2500); const c = await t.ev(AUDIT);
      ok(`${size} ${n} pieces hide ${ms} ms, show ${ms2} ms`, good(a) && good(c) && ms < 400 && ms2 < 400, JSON.stringify([a, c]));
    }
  } catch (e) { ok(size + " crashed", false, String(e)); } finally { if (t.errors?.length) ok(size + " js errors", false, JSON.stringify(t.errors)); t.close(); }
}
console.log(fails ? fails + " FAILED" : "all ok"); process.exit(fails ? 1 : 0);
