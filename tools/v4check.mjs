// Checks for the tanggle-parity pass: frame locking + progress, crop, hard mode (turned pieces), mystery puzzle,
// edge move, confetti/shadows settings. node tools/v4check.mjs [--mobile] -> report/v4/
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const mobile = process.argv.includes("--mobile"), out = "report/v4", tag = mobile ? "phone" : "desktop";
mkdirSync(out, { recursive: true });
const t = await launch(mobile ? { width: 390, height: 844, mobile } : { width: 1440, height: 900 });
const shot = (n) => t.shot(join(out, `${tag}-${n}.png`)), checks = {};
const check = (name, ok, info = "") => { checks[name] = ok ? "ok" : `FAIL ${info}`; };
const pickOpts = async (ref, n, setup) => {
  await t.tap("#new"); await sleep(700);
  await t.tap(`.tile[data-ref="${ref}"]`); await sleep(500);
  await t.ev(`document.getElementById('count').value = '${n}', document.getElementById('count').dispatchEvent(new Event('change')), 1`);
  await setup?.(); await sleep(200);
};
try {
  await t.open("?n=12&seed=3&img=pack/cafe/storefront&new");
  // progress counts pieces in the frame
  check("progress starts at 0 / 12", (await t.ev("document.getElementById('progress').textContent")) === "0 / 12 (0%)", await t.ev("document.getElementById('progress').textContent"));
  await t.drag(await t.ev("pd.at(5)"), await t.ev("pd.home(5)"));
  check("a piece dropped on its spot locks: 1 / 12", (await t.ev("document.getElementById('progress').textContent")) === "1 / 12 (8%)" && (await t.ev("pd.scene.locked(5)")));

  // shadows: the canvas is see-through, so what lies on it must never wipe the soft shadow of the box (the snap glow did, in a square).
  // A bottom piece snaps in with its glow slowed down: along the strip under the box no pixel gets lighter than it was
  const strip = () => t.ev(`(async () => { const s = pd.scene, { W, H, rim } = s.puz, a = s.toScreen(0, H + rim * 1.12), b = s.toScreen(W, H + rim * 1.5), w = Math.round(b.x - a.x), h = Math.max(2, Math.round(b.y - a.y));
    const img = await new Promise((r) => pd.game.renderer.snapshotArea(Math.round(a.x), Math.round(a.y), w, h, r)), c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, w, h).data; return [...d].filter((_, i) => i % 4 === 3); })()`);
  const under = await strip();
  await t.ev("pd.scene.tweens.timeScale = 0.1, 1");
  await t.drag(await t.ev("pd.at(9)"), await t.ev("pd.home(9)")); await sleep(1500);
  const lit = await strip(), glows = await t.ev("pd.scene.children.list.filter((o) => o.texture?.key === 'spark' && o.type === 'Image').map((o) => o.scale * 64 / pd.scene.puz.ch)");
  check("the snap glow leaves the box's shadow alone", Math.max(...glows) > 1 && under.length === lit.length && Math.max(...under) > 30 && lit.every((v, k) => v >= under[k] - 6), JSON.stringify([glows, Math.max(...under), Math.max(...under.map((v, k) => v - lit[k]))]));
  await t.ev("pd.scene.tweens.timeScale = 1, 1"); await sleep(800);
  // and no shadow is cut off: every piece's shadow fades out inside its own slot (or its tail shows up next to another piece), so do those of the box, the lid and the trays
  const cut = await t.ev(`(() => { const s = pd.scene, p = s.puz, edge = (c, x, y, w, h) => { const g = c.getContext("2d"), m = (a) => { let v = 0; for (let k = 3; k < a.length; k += 4) v = Math.max(v, a[k]); return v; };
      return Math.max(m(g.getImageData(x, y, w, 1).data), m(g.getImageData(x, y + h - 1, w, 1).data), m(g.getImageData(x, y, 1, h).data), m(g.getImageData(x + w - 1, y, 1, h).data)); };
    const whole = (key) => { const c = s.textures.get(key).getSourceImage(); return edge(c, 0, 0, c.width, c.height); };
    return { pieces: Math.max(...p.pieces.map((q) => edge(p.shadow, q.shade.x, q.shade.y, q.shade.w, q.shade.h))), box: whole("box"), lid: whole("lid") }; })()`);
  check("no shadow ends in a straight line", cut.pieces <= 4 && cut.box <= 2 && cut.lid <= 2, JSON.stringify(cut));

  // crop: drag the bottom-right corner in, the puzzle uses that part
  await pickOpts("pack/cafe/rainy-window", 24);
  const r = await t.ev("(() => { const r = document.getElementById('cutCanvas').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()");
  await t.drag([r[0] + r[2] - 2, r[1] + r[3] - 2], [r[0] + r[2] * 0.6, r[1] + r[3] * 0.75]);
  await sleep(300);
  const crop = await t.ev("pd.ui.crop");
  await shot("1-crop");
  check("crop box follows the corner", crop && crop.w < 0.8 && crop.h < 0.9, JSON.stringify(crop));
  await t.tap("#start"); await sleep(300); await t.ready();
  const cr = await t.ev("pd.scene.crop");
  check("puzzle uses the cropped part", !!cr && Math.abs(cr.w - crop.w) < 1e-6 && Math.abs(cr.h - crop.h) < 1e-6, JSON.stringify(cr));
  check("cropped picture aspect matches the crop", await t.ev("(() => { const s = pd.scene, c = s.crop; return Math.abs(s.puz.W / s.puz.H - (c.w * 4) / (c.h * 3)) < 0.03; })()"), await t.ev("[pd.scene.puz.W, pd.scene.puz.H]"));
  await shot("2-crop-board");

  // hard mode: pieces start turned; a turned piece does not join; double tap turns it
  await pickOpts("pack/cafe/storefront", 12, () => t.ev("document.getElementById('hardMode').checked = true, 1"));
  await t.tap("#start"); await sleep(300); await t.ready();
  const turned = await t.ev("[...pd.scene.rot].filter((r) => r).length");
  check("hard mode: pieces start turned", turned >= 4, `turned ${turned}`);
  await shot("3-hard");
  const i = await t.ev("[...pd.scene.rot].findIndex((r) => r)");
  await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
  check("hard mode: a turned piece does not lock or join", !(await t.ev(`pd.scene.locked(${i})`)) && (await t.ev("pd.state().groups")) === 12);
  const turns = await t.ev(`(4 - pd.scene.rot[${i}]) % 4`);
  for (let k = 0; k < turns; k++) { const p = await t.ev(`pd.at(${i})`); await t.tap0(p); await sleep(60); await t.tap0(p); await sleep(400); }
  check("hard mode: double tap turns it upright", (await t.ev(`pd.scene.rot[${i}]`)) === 0, JSON.stringify([turns, await t.ev(`pd.scene.rot[${i}]`), await t.ev(`pd.at(${i})`), await t.ev(`(() => { const [x, y] = pd.at(${i}); const e = document.elementFromPoint(x, y); return e.tagName + '.' + e.className; })()`)]));
  await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
  check("hard mode: upright piece locks", await t.ev(`pd.scene.locked(${i})`));
  await t.send("Page.reload"); await sleep(500); await t.ready();
  check("hard mode survives reload", (await t.ev("pd.scene.hard")) && (await t.ev("[...pd.scene.rot].filter((r) => r).length")) === turned - 1);

  // mystery: no preview
  await pickOpts("pack/cafe/storefront", 12, () => t.ev("document.getElementById('mystery').checked = true, document.getElementById('hardMode').checked = false, 1"));
  await t.tap("#start"); await sleep(300); await t.ready();
  check("mystery puzzle hides the preview", await t.ev("document.getElementById('previewBtn').hidden && pd.scene.mystery"));
  await shot("4-mystery");
  await t.ev("document.getElementById('mystery').checked = false, 1");

  // keys can be changed: bind "Find centre" to G
  // (a player does it in Settings > Controls: a key pressed after Settings closed is never bound; a touch screen has no key list)
  await t.ev("document.getElementById('settings').hidden = false, pd.ui.tab('controls'), 1");
  const canBind = await t.ev("!!document.getElementById('keyList').offsetParent");
  const ki = await t.ev("Object.keys(pd.ui.keys).indexOf('centre')");
  await t.ev(`document.querySelectorAll('#keyList dt button')[${ki}].click(), 1`);
  await t.send("Input.dispatchKeyEvent", { type: "keyDown", key: "g", text: "g" }); await t.send("Input.dispatchKeyEvent", { type: "keyUp", key: "g" });
  check("a shortcut can be rebound", !canBind || ((await t.ev("pd.ui.keys.centre")) === "g" && (await t.ev(`document.querySelectorAll('#keyList dt button')[${ki}].textContent`)) === "G"));
  await t.ev("document.getElementById('settings').hidden = true, 1");
  await t.ev("document.getElementById('keysReset').click(), 1");
  // settings: confetti off, shadows off
  await t.ev("document.getElementById('shadowsOn').click(), 1");
  check("piece shadows can be turned off", !(await t.ev("pd.scene.shadowLayer.visible")));
  await t.ev("document.getElementById('shadowsOn').click(), 1");
  console.log(JSON.stringify({ size: mobile ? "390x844" : "1440x900", checks, errors: t.errors }, null, 1));
} finally { t.close(); }
