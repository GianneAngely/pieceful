// Toolbar at many widths (no orphan rows): node tools/barshots.mjs -> report/bar/
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
mkdirSync("report/bar", { recursive: true });
const sizes = [[360, 780, true], [390, 844, true], [430, 932, true], [844, 390, true], [932, 430, true], [1024, 768, false], [1280, 800, false], [1440, 900, false]];
const out = [];
for (const [width, height, mobile] of sizes) {
  const t = await launch({ width, height, mobile });
  try {
    await t.open("?n=48&seed=8&img=pack/cafe/storefront&new");
    const rows = async () => t.ev(`(() => { const ys = [...document.querySelectorAll('.bar > *')].filter((e) => e.offsetParent).map((e) => { const q = e.getBoundingClientRect(); return Math.round((q.top + q.height / 2) / 24); }); const r = document.querySelector('.bar').getBoundingClientRect(); return { rows: new Set(ys).size, right: Math.round(r.right), barW: innerWidth, overflow: [...document.querySelectorAll('.bar > *')].some((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth - 4) }; })()`);
    const a = await rows();
    await t.tap("#timerToggle"); await sleep(1300);   // timer on: the widest bar
    const b = await rows();
    await t.shot(`report/bar/${width}x${height}-timer.png`);
    const hasMenu = await t.ev("getComputedStyle(document.getElementById('moreBtn')).display !== 'none'");
    if (hasMenu) { await t.tap("#moreBtn"); await sleep(300); await t.shot(`report/bar/${width}x${height}-menu.png`); }
    const tapSize = await t.ev("Math.min(...[...document.querySelectorAll('.bar > button')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height))");
    out.push({ size: `${width}x${height}`, rows: a.rows, rowsTimer: b.rows, overflow: a.overflow || b.overflow, menu: hasMenu, minTap: Math.round(tapSize), errors: t.errors.length });
  } finally { t.close(); }
}
console.log(JSON.stringify(out, null, 1));
