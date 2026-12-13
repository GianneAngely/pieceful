// Quick headless look: node tools/quick.mjs <desktop|phone|tablet|WxH[m]> "<query>" out.png [js-to-run-before-shot]
import { launch, sleep } from "./cdp.mjs";
const [kind = "desktop", q = "?n=48&seed=3&new", out = "/tmp/q.png", js] = process.argv.slice(2);
const vp = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, mobile: true }, tablet: { width: 820, height: 1180, mobile: true } }[kind] ?? (([w, h]) => ({ width: w, height: h, mobile: kind.endsWith("m") }))(kind.replace("m", "").split("x").map(Number));
const t = await launch({ ...vp, root: process.cwd() });
try {
  await t.open(q); await sleep(1200);
  if (js) { console.log(JSON.stringify(await t.ev(js))); await sleep(1500); }
  await t.shot(out);
  console.log("errors:", JSON.stringify(t.errors));
} finally { t.close(); }
