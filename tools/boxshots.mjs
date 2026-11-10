// Box + gallery QA: start, mid-game (with a piece dropped on the rim and one on the lid), near the end; gallery with
// locked and unlocked cards. node tools/boxshots.mjs <outDir> -> <outDir>/<size>-*.png
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [out = "report/v6"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
  const t = await launch({ width: w, height: h, mobile }), tag = mobile ? "phone" : "desktop";
  const shot = (n) => t.shot(`${out}/${tag}-${n}.png`);
  try {
    await t.open("?n=48&seed=7&img=pack/cafe/storefront&new");
    await sleep(500); await shot("1-start");
    const { n, cols } = await t.ev("pd.state()");
    for (let i = 0; i < cols * 2 + 3; i++) await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
    // drop one loose piece right on the rim and one on the lid: both must slide off
    const rim = await t.ev("(() => { const s = pd.scene, p = s.toScreen(s.puz.W + s.puz.rim * 0.5, s.puz.H * 0.6); return [p.x / pd.DPR, p.y / pd.DPR]; })()");
    const lid = await t.ev("(() => { const s = pd.scene, b = s.lidImg.getBounds(), p = s.toScreen(b.centerX + b.width * 0.2, b.centerY); return [p.x / pd.DPR, p.y / pd.DPR]; })()");
    const [pa, pb] = await t.ev("pd.scene.loose().slice(-2)");
    await t.drag(await t.ev(`pd.at(${pa})`), rim); await t.drag(await t.ev(`pd.at(${pb})`), lid);
    await sleep(500);
    const clear = await t.ev(`(() => { const s = pd.scene, b = s.board, { W, H, cw, ch, rim } = s.puz, l = s.lidImg.getBounds();
      return [${pa}, ${pb}].map((i) => { const r = { x0: b.x[i], y0: b.y[i], x1: b.x[i] + cw, y1: b.y[i] + ch };
        const onRim = r.x1 > -rim && r.x0 < W + rim && r.y1 > -rim && r.y0 < H + rim && !(r.x0 >= 0 && r.x1 <= W && r.y0 >= 0 && r.y1 <= H);
        const onLid = r.x1 > l.x && r.x0 < l.right && r.y1 > l.y && r.y0 < l.bottom; return !onRim && !onLid; }); })()`);
    await shot("2-mid");
    await t.tap("#quickEdges"); await sleep(900); await t.tap("#quickColours"); await sleep(900);
    const trays = await t.ev("pd.scene.trays.map((_, k) => pd.scene.trayList(k).length)");
    await shot("2b-sorted");
    for (let i = cols * 2 + 3; i < n - 3; i++) await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
    await sleep(800); await shot("3-near-end");
    // music player: play, skip to the next track, a few seconds in
    await t.tap("#settingsBtn"); await sleep(300);
    await t.tap("#plPlay"); await sleep(300); await t.tap("#plNext"); await sleep(2600);
    const pl = await t.ev("({ playing: document.getElementById('player').classList.contains('playing'), title: document.getElementById('plTitle').textContent, at: document.getElementById('plAt').textContent })");
    await shot("6-player");
    await t.tap("#settingsClose");
    // every table option, same board
    for (const id of await t.ev("[...document.querySelectorAll('#deskSwatches .swatch')].map((b) => b.dataset.desk)")) {
      await t.ev(`pd.ui.pickDesk({ id: '${id}' }), 1`); await sleep(250); await shot(`7-table-${id}`);
    }
    await t.ev("pd.ui.pickDesk({ id: 'lavender' }), 1");
    await t.tap("#new"); await sleep(1200); await t.ev("[...document.querySelectorAll('.chip')].find((c) => c.dataset.cat === 'games')?.click(), 1"); await sleep(800);
    await shot("4-gallery-locked");
    // unlock: one finished puzzle in the gallery
    await t.ev("pd.lib.addToGallery({ ref: 'pack/cafe/storefront', title: 'Pastel café', pieces: 12, ms: 1000, at: Date.now(), thumb: '' }).then(() => pd.ui.renderPicker()).then(() => 1)");
    await sleep(900); await shot("5-gallery-unlocked");
    console.log(tag, JSON.stringify({ errors: t.errors, rimLidClear: clear, trays, player: pl }));
  } finally { t.close(); }
}
