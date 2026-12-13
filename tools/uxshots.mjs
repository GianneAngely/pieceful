// UI/UX review screenshots (muted, headless): every main screen at a window size.
// node tools/uxshots.mjs <outDir> [WxH[m] ...]   (m = touch phone; default sizes below include short laptop windows)
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [out = "report/uiux-1213/shots", ...sizes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const size of sizes.length ? sizes : ["1440x900", "1440x680", "1280x620", "1024x600", "390x844m", "844x390m"]) {
  const mobile = size.endsWith("m"), [w, h] = size.replace("m", "").split("x").map(Number), tag = `${w}x${h}`;
  const t = await launch({ width: w, height: h, mobile, root: process.cwd() });
  const shot = (n) => t.shot(`${out}/${tag}-${n}.png`);
  const click = (sel) => t.ev(`(document.querySelector(${JSON.stringify(sel)})?.click(), 1)`);
  try {
    await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(3000);
    await shot("01-home");
    await t.ev("document.getElementById('pickList').scrollIntoView(), 1"); await sleep(300); await shot("02-home-gallery");
    await t.tap('.tile[data-ref="pack/cafe/counter"]'); await sleep(900); await shot("03-options");
    await t.tap("#start"); await sleep(400); await t.ready(); await sleep(1200);
    await t.ev("document.getElementById('coach').hidden = true, 1");
    await shot("04-board");
    await t.tap("#organizeBtn"); await sleep(300); await shot("05-organize"); await t.ev("pd.ui.closeMenus(), 1");
    if (mobile) { await t.tap("#moreBtn"); await sleep(300); await shot("05b-more"); await t.ev("pd.ui.closeMenus(), 1"); }
    await t.tap("#deskBtn"); await sleep(300); await shot("06-table"); await t.ev("pd.ui.closeMenus(), 1");
    await t.tap("#previewBtn"); await sleep(400); await shot("07-preview"); await t.tap("#previewClose");
    await t.tap("#settingsBtn"); await sleep(300); await shot("08-settings-sound");
    for (const tab of ["puzzle", "controls", "access", "about"]) { await click(`#settings [data-tab="${tab}"]`); await sleep(200); await shot(`08-settings-${tab}`); }
    await click("#settingsClose");
    await t.tap("#togetherBtn"); await sleep(500); await shot("09-together"); await click("#togetherClose");
    await t.tap("#galleryBtn"); await sleep(1200); await shot("10-wall"); await click("#galClose");
    await t.open("?n=12&seed=4&img=pack/cafe/night-cafe&new");
    await t.solve(); await sleep(3200); await shot("11-finish");
    console.log(tag, JSON.stringify({ errors: t.errors }));
  } catch (e) { console.log(tag, "crash", e.message, JSON.stringify(t.errors)); }
  finally { t.close(); }
}
