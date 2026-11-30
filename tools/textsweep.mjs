// Text sweep (muted, headless): every screen in a language and text size, flags anything cut off by the screen edge
// or clipped inside its box. node tools/textsweep.mjs <width>x<height> [mobile] [lang=id] [size=m] [shots dir]
import { mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [size = "390x844", mob = "mobile", lang = "id", tsize = "m", dir] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number), mobile = mob === "mobile";
const t = await launch({ width, height, mobile, root: process.cwd() });
const tag = `${size}-${lang}-${tsize}`, found = [];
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
})()`).then((r) => { for (const x of r) found.push([screen, ...x]); });
const shot = async (n) => { if (dir) writeFileSync(`${dir}/${tag}-${n}.jpg`, Buffer.from((await t.send("Page.captureScreenshot", { format: "jpeg", quality: 80 })).result.data, "base64")); };
const click = (sel) => t.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.click(); return !!e; })()`);
try {
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(1500);
  await t.ev(`localStorage.setItem('puzzledesk.lang', '${lang}'), localStorage.setItem('puzzledesk.size', '${tsize}'), 1`);
  await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(3200);
  await scan("home"); await shot("home");
  await click("#homeSettings"); await sleep(300);
  for (const tab of ["sound", "puzzle", "controls", "access", "about"]) { await click(`#settings [data-tab="${tab}"]`); await sleep(200); await scan(`settings-${tab}`); await shot(`settings-${tab}`); }
  await click("#settingsClose");
  await click("#homeWall"); await sleep(900); await scan("wall"); await shot("wall"); await click("#galClose");
  await click('.tile[data-ref="pack/cafe/counter"]'); await sleep(700); await scan("options"); await shot("options");
  await t.ev(`(() => { const c = document.getElementById('count'); c.value = '12'; c.dispatchEvent(new Event('change')); return 1; })()`);
  await click("#start"); await sleep(400); await t.ready(); await sleep(800);
  await scan("board"); await shot("board");
  if (await click("#moreBtn")) { await sleep(300); await scan("more"); await shot("more"); await click("#moreBtn"); }
  await click("#organizeBtn"); await sleep(300); await scan("organize"); await shot("organize");
  await t.ev("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1");
  await click("#togetherBtn"); await sleep(300); await scan("together"); await shot("together"); await click("#togetherClose");
  await t.solve(); await sleep(2600); await scan("done"); await shot("done");
  await click("#again"); await sleep(2200); await scan("home-after"); await shot("home-after");
} catch (e) { found.push(["CRASH", String(e)]); }
finally { console.log(tag, found.length ? JSON.stringify(found) : "clean", t.errors.length ? "errors " + JSON.stringify(t.errors) : ""); t.close(); }
