// Screenshots for the v2 pass (tanggle study): node tools/v2shots.mjs [--mobile] -> report/v2/
import { launch, sleep } from "./cdp.mjs";
import { join } from "node:path";
const mobile = process.argv.includes("--mobile"), out = "report/v2", tag = mobile ? "phone" : "desktop";
const t = await launch(mobile ? { width: 390, height: 844, mobile } : { width: 1440, height: 900 });
const shot = (n) => t.shot(join(out, `${tag}-${n}.png`));
try {
  await t.open("?n=48&seed=8&img=pack/cafe/storefront&new");
  await sleep(500); await shot("1-start");
  const { cols } = await t.ev("pd.state()");
  const home = await t.ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.cw / 2, s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
  await t.drag(await t.ev("pd.at(0)"), home);
  for (let i = 1; i < cols; i++) { const g = await t.ev(`pd.goal(${i}, ${i - 1})`); await t.drag(await t.ev(`pd.at(${i})`), g); }
  await t.tap("#edges"); await sleep(1200); await shot("2-edges-in-tray");
  if (mobile) { await t.tap("#traysBtn"); await sleep(1200); }
  await t.tap("#tidyBtn"); await sleep(900); await shot("3-tidy");
  await t.tap("#deskBtn"); await sleep(400); await shot("4-desk-popover"); await t.tap("#settingsClose");
  await t.tap("#new"); await sleep(700); await shot("5-picker");
  await t.ev("document.getElementById('pickClose').click(), 1");
  await t.open("?n=12&seed=4&img=pack/cafe/storefront&new");
  await t.solve(); await sleep(2500); await shot("6-finished");
  console.log(JSON.stringify({ errors: t.errors, state: await t.ev("pd.state()") }));
} finally { t.close(); }
