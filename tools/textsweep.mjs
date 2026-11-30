// Text sweep (muted, headless): every screen in a language and text size, flags anything cut off by the screen edge
// or clipped inside its box. node tools/textsweep.mjs <width>x<height> [mobile] [lang=id] [size=m] [shots dir]
import { mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [size = "390x844", mob = "mobile", lang = "id", tsize = "m", dir, crops] = process.argv.slice(2);   // crops: folder for spacing-failure crops
const [width, height] = size.split("x").map(Number), mobile = mob === "mobile";
const t = await launch({ width, height, mobile, root: process.cwd() });
const tag = `${size}-${lang}-${tsize}`, found = [], spaced = [], cropped = new Set();
if (crops) mkdirSync(crops, { recursive: true });
if (dir) mkdirSync(dir, { recursive: true });
const scan = (screen) => t.ev(`(() => {
  const out = [], W = innerWidth, H = innerHeight;
  const scrolls = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) return true; } return false; };
  for (const e of document.querySelectorAll('body *')) {
    if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') continue;
    if (['CANVAS', 'svg', 'path', 'SCRIPT'].includes(e.tagName) || e.closest('#game, svg, #confetti, #light, .tools, #coach')) continue;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!r.width || !r.height || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if ((r.right > W + 1 || r.left < -1) && !scrolls(e) && r.top < H && r.bottom > 0) out.push(['off-screen', e.id || e.className || e.tagName, (e.innerText || '').slice(0, 30), Math.round(r.left), Math.round(r.right)]);
    if (text && cs.overflow !== 'visible' && (e.scrollWidth > e.clientWidth + 1)) out.push(['clipped', e.id || e.className || e.tagName, (e.innerText || '').slice(0, 30), e.scrollWidth, e.clientWidth]);
  }
  return out;
})()`).then((r) => { for (const x of r) found.push([screen, ...x]); }).then(() => spacing(screen));
// Spacing balance: inside every visible panel, the content bbox (text glyph boxes, images, svgs, and boxes with their own
// background or border) must sit as far from the left as from the right, and from the top as from the bottom, within 4 px.
// A panel can declare an intentional header band with data-band="top" (then only left/right is checked).
const PANELS = [".modal:not(.home)", "#picker.home .brand", ".playrow", ".week", ".homebar", "#done", "#done .unlock", "#done .foot", ".stats", ".menu", ".card", ".toast", ".a-rail", ".a-bar", ".hb", ".play", ".pack",
  ".player", ".coop-grid section", ".codecard", ".lobby-row", ".modal .head", ".modal .foot", ".panelbody", ".wall figcaption", ".week .streak", ".pill", ".chip", ".tabs", ".win-head", ".seg button", ".dock .grp"];
const spacing = (screen) => t.ev(`(() => {
  const out = [], seen = new Set();
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  // a box that reads as one thing: a control, a picture, or anything with its own fill or a full outline
  const boxy = (e) => { const cs = getComputedStyle(e); return ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IMG', 'svg', 'CANVAS'].includes(e.tagName) || cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none'
    || ['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(cs['border' + k + 'Width']) > 0); };
  for (const sel of ${JSON.stringify(PANELS)}) for (const p of document.querySelectorAll(sel)) {
    if (seen.has(p) || !visible(p) || p.closest('[hidden]') || p.closest('.tools')) continue;
    seen.add(p);
    const r0 = p.getBoundingClientRect(), hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r0.left + r0.width / 2)), Math.min(innerHeight - 1, Math.max(0, r0.top + r0.height / 2)));
    if (hit && !p.contains(hit) && !hit.contains(p) && !hit.closest('#confetti, #coach, #light')) continue;   // under another window: not on screen to judge
    const r = p.getBoundingClientRect(), cs = getComputedStyle(p), z = parseFloat(getComputedStyle(p).zoom) || 1;
    const bl = parseFloat(cs.borderLeftWidth) * z, br = parseFloat(cs.borderRightWidth) * z, bt = parseFloat(cs.borderTopWidth) * z, bb = parseFloat(cs.borderBottomWidth) * z;
    const ib = { l: r.left + bl, r: r.right - br, t: r.top + bt, b: r.bottom - bb };
    let c = null;
    const add = (q) => { if (q.width < 0.5 || q.height < 0.5) return; const x0 = Math.max(q.left, ib.l), x1 = Math.min(q.right, ib.r), y0 = Math.max(q.top, ib.t), y1 = Math.min(q.bottom, ib.b); if (x1 <= x0 || y1 <= y0) return;
      c = c ? { l: Math.min(c.l, x0), r: Math.max(c.r, x1), t: Math.min(c.t, y0), b: Math.max(c.b, y1) } : { l: x0, r: x1, t: y0, b: y1 }; };
    const walk = (e) => {
      for (const n of e.childNodes) {
        // text: its block (a paragraph or label is a text column, its ragged right edge is not a gap); loose text in the panel: the glyphs
        if (n.nodeType === 3 && n.data.trim()) {
          let b = n.parentElement;
          while (b && b !== p && getComputedStyle(b).display === 'inline') b = b.parentElement;
          if (b && b !== p) add(b.getBoundingClientRect()); else { const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) add(q); }
        }
        else if (n.nodeType === 1 && visible(n) && !n.matches('[hidden], #coach, .stamp, .lockbadge, .nail, .string, .lbl:empty')) {
          if (boxy(n)) add(n.getBoundingClientRect());
          else walk(n);
        }
      }
    };
    walk(p);
    if (!c) continue;
    const scrolls = p.scrollHeight > p.clientHeight + 2 || [...p.querySelectorAll('*')].some((d) => { const s = getComputedStyle(d); return /(auto|scroll)/.test(s.overflowY) && d.scrollHeight > d.clientHeight + 2; });
    const gl = c.l - ib.l, gr = ib.r - c.r, gt = c.t - ib.t, gb = ib.b - c.b, band = !!p.dataset.band;   // data-band="…": an intentional header / footer band, so only left/right is checked
    const name = (p.id ? '#' + p.id : sel + (p.textContent.trim() ? ' "' + p.textContent.trim().replace(/\\s+/g, ' ').slice(0, 18) + '"' : '')).replace(/\\s+/g, ' ');
    const bad = [];
    if (Math.abs(gl - gr) > 4) bad.push('L' + Math.round(gl) + '/R' + Math.round(gr));
    if (!band && !scrolls && Math.abs(gt - gb) > 4) bad.push('T' + Math.round(gt) + '/B' + Math.round(gb));
    out.push([name, bad.join(' '), [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]]);
  }
  return out;
})()`).then(async (r) => {
  for (const [name, bad, box] of r) {
    if (bad) spaced.push([screen, name, bad]);
    const key = `${tag}-${name.replace(/s+/g, " ").replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}`;   // (named like the first run, which dropped the letter s, so before/after crops pair up)   // one crop per panel kind
    if (crops && (bad || process.env.ALL) && !cropped.has(key)) { cropped.add(key); const [x, y, w, h] = box; const file = `${crops}/${key}.png`;
      writeFileSync(file, Buffer.from((await t.send("Page.captureScreenshot", { format: "png", clip: { x: Math.max(0, x - 6), y: Math.max(0, y - 6), width: Math.min(w + 12, width), height: Math.min(h + 12, height), scale: 1 } })).result.data, "base64")); }
  }
});
const shot = async (n) => { if (dir) writeFileSync(`${dir}/${tag}-${n}.jpg`, Buffer.from((await t.send("Page.captureScreenshot", { format: "jpeg", quality: 80 })).result.data, "base64")); };
const click = (sel) => t.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.click(); return !!e; })()`);
try {
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(1500);
  await t.ev(`localStorage.setItem('puzzledesk.lang', '${lang}'), localStorage.setItem('puzzledesk.size', '${tsize}'), 1`);
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(700);
  await scan("intro"); await shot("intro"); await sleep(2500);
  await scan("home"); await shot("home");
  await click("#homeSettings"); await sleep(300);
  for (const tab of ["sound", "puzzle", "controls", "access", "about"]) { await click(`#settings [data-tab="${tab}"]`); await sleep(200); await scan(`settings-${tab}`); await shot(`settings-${tab}`); }
  await click("#settingsClose");
  await click("#homeWall"); await sleep(900); await scan("wall"); await shot("wall"); await click("#galClose");
  await click('.tile[data-ref="pack/cafe/counter"]'); await sleep(700); await scan("options"); await shot("options");
  await t.ev(`(() => { const c = document.getElementById('count'); c.value = '12'; c.dispatchEvent(new Event('change')); return 1; })()`);
  await click("#start"); await sleep(400); await t.ready(); await sleep(800);
  await scan("board"); await shot("board");
  await t.ev("pd.ui.note(pd.coop ? document.documentElement.lang === 'id' ? 'Tidak ada keping tepi yang lepas.' : 'No loose edge pieces left.' : ''), 1"); await sleep(300); await scan("toast"); await shot("toast");
  if (await click("#moreBtn")) { await sleep(300); await scan("more"); await shot("more"); await click("#moreBtn"); }
  await click("#organizeBtn"); await sleep(300); await scan("organize"); await shot("organize");
  await t.ev("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1");
  await click("#togetherBtn"); await sleep(300); await scan("together"); await shot("together"); await click("#togetherClose");
  await t.solve(); await sleep(2600); await scan("done"); await shot("done");
  await click("#again"); await sleep(2200); await scan("home-after"); await shot("home-after");
} catch (e) { found.push(["CRASH", String(e)]); }
finally {
  console.log(tag, found.length ? JSON.stringify(found) : "clean", t.errors.length ? "errors " + JSON.stringify(t.errors) : "");
  console.log(`${tag} spacing:`, spaced.length ? "\n  " + spaced.map((x) => x.join(" | ")).join("\n  ") : "balanced");
  t.close();
}
