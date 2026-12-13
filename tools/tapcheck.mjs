// Touch tap targets (muted, headless): every visible button / input / tab on each screen must be at least 44 x 44 CSS px
// (its own box, or a ::before hit area). node tools/tapcheck.mjs [WxH]   (touch phone; default 390x844)
import { launch, sleep } from "./cdp.mjs";
const [w, h] = (process.argv[2] || "390x844").split("x").map(Number);
const t = await launch({ width: w, height: h, mobile: true, root: process.cwd() });
const small = new Map();
const scan = (screen) => t.ev(`(() => {
  const out = [];
  for (const e of document.querySelectorAll('button, input:not([type=hidden]), select, a[href], label.check')) {
    if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') continue;
    if (e.closest('[hidden], .tools, #game')) continue;
    if (e.matches('label.check input')) continue;   // the whole label is the target
    const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before');
    if (!r.width || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    // a ::before hit area (position absolute, inset negative) counts
    const hit = b.content !== 'none' && b.position === 'absolute' ? [r.width - 2 * parseFloat(b.left || 0), r.height - 2 * parseFloat(b.top || 0)] : [r.width, r.height];
    const z = parseFloat(getComputedStyle(e.closest('.modal, #done, .dock, .card, .hud, .toast') ?? document.body).zoom) || 1;
    if (Math.min(hit[0], hit[1]) * z < 43.5) out.push([e.id || e.className || e.tagName, (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 20), Math.round(hit[0] * z), Math.round(hit[1] * z)]);
  }
  return out;
})()`).then((r) => { for (const [id, txt, ww, hh] of r) small.set(`${id}|${txt}`, [screen, ww, hh]); });
const click = (sel) => t.ev(`(document.querySelector(${JSON.stringify(sel)})?.click(), 1)`);
try {
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(3000);
  await scan("home");
  await t.tap('.tile[data-ref="pack/cafe/counter"]'); await sleep(800); await scan("options");
  await t.tap("#start"); await sleep(400); await t.ready(); await sleep(800);
  await scan("board");
  await t.tap("#moreBtn"); await sleep(300); await scan("more"); await t.ev("pd.ui.closeMenus(), 1");
  await t.tap("#organizeBtn"); await sleep(300); await scan("organize"); await t.ev("pd.ui.closeMenus(), 1");
  await t.tap("#deskBtn"); await sleep(300); await scan("table"); await t.ev("pd.ui.closeMenus(), 1");
  await t.tap("#previewBtn"); await sleep(300); await scan("preview"); await t.tap("#previewClose");
  await t.tap("#settingsBtn"); await sleep(300);
  for (const tab of ["sound", "puzzle", "controls", "access", "about"]) { await click(`#settings [data-tab="${tab}"]`); await sleep(150); await scan(`settings-${tab}`); }
  await click("#settingsClose");
  await t.tap("#togetherBtn"); await sleep(400); await scan("together"); await click("#togetherClose");
  await t.tap("#galleryBtn"); await sleep(800); await scan("wall"); await click("#galClose");
  await t.open("?n=12&seed=4&img=pack/cafe/night-cafe&new");
  await t.solve(); await sleep(3000); await scan("finish");
} finally { t.close(); }
const list = [...small].map(([k, [s, ww, hh]]) => `${s.padEnd(16)} ${ww}x${hh}  ${k}`);
console.log(list.join("\n") || "all tap targets >= 44 px");
console.log(JSON.stringify({ size: `${w}x${h}`, small: list.length, errors: t.errors }));
