// Layout options A/B/C as real in-game screenshots + one comparison sheet: node tools/layoutshots.mjs -> report/layout/
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { launch, sleep } from "./cdp.mjs";
mkdirSync("report/layout", { recursive: true });
for (const lay of ["a", "b", "c"]) for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
  const t = await launch({ width: w, height: h, mobile });
  try {
    await t.open(`?n=48&seed=7&img=pack/cafe/storefront&new&layout=${lay}`);
    await t.ev("document.getElementById('titleCard')?.remove(), 1");
    const { cols } = await t.ev("pd.state()");
    for (let i = 0; i < cols + 4; i++) { await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`)); }
    await t.ev("pd.scene.fit(false), 1"); await sleep(700);
    await t.shot(`report/layout/${lay}-${mobile ? "phone" : "desktop"}.png`);
    if (mobile || lay === "a") {   // one menu open, to show where it lands
      const id = mobile ? "#moreBtn" : "#organizeBtn";
      await t.tap(id); await sleep(400);
      await t.shot(`report/layout/${lay}-${mobile ? "phone" : "desktop"}-menu.png`);
    }
    console.log(lay, mobile ? "phone" : "desktop", JSON.stringify({ errors: t.errors, locked: await t.ev("pd.state().locked") }));
  } finally { t.close(); }
}
execFileSync("python3", ["tools/layout_sheet.py"], { stdio: "inherit" });
