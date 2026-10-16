// Same scene every time, for before/after looks: 48 pieces, top two rows joined, one piece held up, plus a close-up.
// node tools/look.mjs <outDir> <name> [--mobile] [--root=dir]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const args = process.argv.slice(2), mobile = args.includes("--mobile"), [out = "report/look", base = "look"] = args.filter((a) => !a.startsWith("--"));
const name = `${base}-${mobile ? "phone" : "desktop"}`;
mkdirSync(out, { recursive: true });
const root = args.find((a) => a.startsWith("--root="))?.slice(7);   // e.g. an older version unpacked with git archive
const t = await launch({ ...(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }), mobile, root });
try {
  await t.open("?n=48&seed=8&img=pack/cafe/storefront&new");
  const { cols } = await t.ev("pd.state()");
  const home = await t.ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.cw / 2, s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
  await t.drag(await t.ev("pd.at(0)"), home);
  for (let i = 1; i < cols * 2; i++) { const g = await t.ev(`pd.goal(${i}, ${i % cols ? i - 1 : i - cols})`); await t.drag(await t.ev(`pd.at(${i})`), g); }
  await sleep(600);
  await t.shot(join(out, `${name}-board.png`));
  // close-up: zoom on the joined rows and hold a loose piece above them
  await t.ev(`(() => { const s = pd.scene, cam = s.cameras.main; cam.setZoom(cam.zoom * 2.6); cam.centerOn(s.puz.cw * 2.5, s.puz.ch * 1.6); s.syncAll(); return 1; })()`);
  await sleep(300);
  const p = await t.ev(`pd.at(${cols * 2 + 2})`), to = await t.ev(`(() => { const s = pd.scene, q = s.toScreen(s.puz.cw * 2.6, s.puz.ch * 2.9); return [q.x / pd.DPR, q.y / pd.DPR]; })()`);
  if (!mobile) {
    await t.send("Input.dispatchMouseEvent", { type: "mousePressed", x: p[0], y: p[1], button: "left", buttons: 1, clickCount: 1 });
    for (let k = 1; k <= 8; k++) await t.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p[0] + (to[0] - p[0]) * k / 8, y: p[1] + (to[1] - p[1]) * k / 8, button: "left", buttons: 1 });
    await sleep(400);
    await t.shot(join(out, `${name}-closeup.png`));
    await t.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], button: "left", buttons: 0, clickCount: 1 });
  } else await t.shot(join(out, `${name}-closeup.png`));
  await t.tap("#new");
  await sleep(700);
  await t.shot(join(out, `${name}-picker.png`));
  console.log(JSON.stringify({ errors: t.errors }));
} finally {
  t.close();
}
