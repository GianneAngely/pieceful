// Final review previews (muted, headless): home, play, border toast, finish card, mystery before/after, per size and language.
// node tools/finalshots.mjs <outDir> [WxH[m] ...]   (m = touch phone)
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [out = "report/final-1214", ...sizes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const size of sizes.length ? sizes : ["1440x900", "390x844m", "844x390m"]) {
  const mobile = size.endsWith("m"), [w, h] = size.replace("m", "").split("x").map(Number);
  const tag = mobile ? (w < h ? "phone" : "landscape") : "desktop";
  for (const lang of ["en", "id"]) {
    const t = await launch({ width: w, height: h, mobile, root: process.cwd() });
    const shot = (n) => t.shot(`${out}/${tag}-${lang}-${n}.png`);
    const setLang = () => t.ev(`(localStorage.setItem('puzzledesk.lang', ${JSON.stringify(lang)}), 1)`);
    try {
      await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(1500);
      await setLang(); await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(3000);
      await shot("01-home");
      // a plain 24-piece puzzle: board, then the border, then the finish
      await t.open("?n=24&seed=7&img=pack/cafe/night-cafe&new");
      await t.ev("document.getElementById('coach').hidden = true, 1"); await sleep(400);
      await shot("02-play");
      const { cols, rows } = await t.ev("pd.state()");
      const order = [];
      for (let c = 0; c < cols; c++) order.push([c, c - 1]);
      for (let r = 1; r < rows; r++) order.push([r * cols, (r - 1) * cols], [r * cols + cols - 1, (r - 1) * cols + cols - 1]);
      for (let c = 1; c < cols - 1; c++) order.push([(rows - 1) * cols + c, (rows - 1) * cols + c - 1]);
      const home = await t.ev("pd.home(0)");
      await t.drag(await t.ev("pd.at(0)"), home);
      for (const [i, j] of order.slice(1)) { const g = await t.ev(`pd.goal(${i}, ${j})`); await t.drag(await t.ev(`pd.at(${i})`), [g[0] + 3, g[1] - 2]); }
      await sleep(350); await shot("03-border-toast");
      for (let i = 0; i < cols * rows; i++) {   // the rest, row by row, each next to its solved left (or upper) neighbour
        if (await t.ev(`pd.scene.locked(${i})`)) continue;
        const g = await t.ev(`pd.goal(${i}, ${i % cols ? i - 1 : i - cols})`); await t.drag(await t.ev(`pd.at(${i})`), [g[0] + 3, g[1] - 2]);
      }
      await sleep(3200); await shot("04-finish");
      // mystery: through the options step, like a player
      await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(2500);
      await t.tap('.tile[data-ref="pack/cafe/counter"]'); await sleep(900);
      await t.ev("(() => { const c = document.getElementById('count'); c.value = '24'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); const m = document.getElementById('mystery'); m.checked = true; m.dispatchEvent(new Event('change', { bubbles: true })); })(), 1");
      await t.tap("#start"); await sleep(400); await t.ready(); await sleep(1200);
      await t.ev("document.getElementById('coach').hidden = true, 1");
      await shot("05-mystery-before");
      if (mobile) { await t.tap("#moreBtn"); await sleep(300); await shot("05b-mystery-more"); await t.ev("pd.ui.closeMenus(), 1"); }
      console.log(tag, lang, "mystery n", (await t.ev("pd.state()")).n, await t.ev("document.getElementById('puzzleName').textContent"), "|", await t.ev("[...document.querySelectorAll('.prog-name')].map(e=>e.textContent).join('/')"));
      await t.solve(); await sleep(3200); await shot("06-mystery-after");
      console.log(tag, lang, "after", await t.ev("document.getElementById('doneText').textContent"), JSON.stringify({ errors: t.errors }));
    } catch (e) { console.log(tag, lang, "crash", e.message, JSON.stringify(t.errors)); }
    finally { t.close(); }
  }
}
