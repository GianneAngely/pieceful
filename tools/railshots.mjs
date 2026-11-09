// Café rail QA screenshots: board mid-game, a menu, preview, pocket, finish. node tools/railshots.mjs <outDir> [WxH ...]
// (W < 700 = phone). Also writes report/layout/final-*.jpg when the outDir is report/layout.
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [out = "report/layout", ...sizes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
for (const size of sizes.length ? sizes : ["1440x900", "390x844"]) {
  const [w, h] = size.split("x").map(Number), mobile = w < 700 || h < 500, tag = `${w}x${h}`;
  const t = await launch({ width: w, height: h, mobile });
  const shot = (n) => t.shot(`${out}/${tag}-${n}.png`);
  try {
    await t.open("?n=48&seed=7&img=pack/cafe/storefront&new");
    await t.ev("document.getElementById('titleCard')?.remove(), 1");
    const { cols } = await t.ev("pd.state()");
    for (let i = 0; i < cols * 2; i++) await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
    await t.ev("pd.scene.fit(false), 1"); await sleep(600);
    await shot("1-board");
    await t.tap("#organizeBtn"); await sleep(300); await shot("2-menu"); await t.ev("pd.ui.closeMenus(), 1");
    await t.tap("#deskBtn"); await sleep(300); await shot("3-table"); await t.ev("pd.ui.closeMenus(), 1");
    await t.tap("#previewBtn"); await sleep(400); await shot("4-preview"); await t.tap("#previewClose");
    if (!mobile) {   // pocket: two pieces carried by the cursor near the rail
      for (const i of await t.ev("pd.scene.loose().slice(0, 2)")) { const [x, y] = await t.ev(`pd.at(${i})`); await t.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 }); await t.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 }); }
      await t.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 140, y: h / 2 }); await sleep(300); await shot("5-pocket");
      await t.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 140, y: h / 2, button: "left", buttons: 1, clickCount: 1 }); await t.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 140, y: h / 2, button: "left", buttons: 0, clickCount: 1 });
    }
    await t.open("?n=12&seed=4&img=pack/cafe/night-cafe&new");
    await t.solve(); await sleep(200); await shot("6-finish");
    console.log(tag, JSON.stringify({ errors: t.errors, done: await t.ev("pd.state().done") }));
  } finally { t.close(); }
}
