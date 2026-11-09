// Solve a puzzle in headless Chrome with real CDP mouse or touch drags, then screenshot.
// node tools/solve.mjs <pieces> <W>x<H> <outDir> [--mobile] [--seed=N] [--jitter=px] [--extra] [--stress] [--resume] [--cpu=N]
//   --stress  at half way, drag the big group for ~4 s and report frame times; --resume  reload at half way and compare the board
//   --mobile  touch events, DPR 3, phone UA metrics; --extra also checks pan and pinch zoom
// Every piece is picked at its cell centre and dropped next to its solved neighbours, `jitter` CSS px off
// (default 4), so the snap has to pull it in. Prints the state and frame-rate samples as JSON.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "./serve.mjs";

const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith("--")), pos = args.filter((a) => !a.startsWith("--"));
const flag = (n) => flags.find((f) => f.startsWith(`--${n}`))?.split("=")[1] ?? flags.includes(`--${n}`);
const [count = "12", size = "1280x800", out = "report/m1"] = pos;
const [width, height] = size.split("x").map(Number);
const mobile = !!flag("mobile"), seed = flag("seed") || "11";
let jitter = Number(flag("jitter") || 4);
mkdirSync(out, { recursive: true });

const server = serve(0);
const httpPort = await new Promise((r) => server.once("listening", () => r(server.address().port)));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", "--mute-audio",   // never make sound on Angel's laptop
  `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "pz-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { count: Number(count), size, mobile, errors: [] };
try {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { await sleep(200); }
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") result.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") result.errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.result?.value;
  const shot = async (name) => writeFileSync(join(out, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 3 : 2, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (flag("cpu")) await send("Emulation.setCPUThrottlingRate", { rate: Number(flag("cpu")) });   // --cpu=4: a slower phone CPU (GPU not throttled)
  await send("Page.navigate", { url: `http://localhost:${httpPort}/?n=${count}&seed=${seed}&mute` });
  for (let i = 0; i < 100 && !(await ev("!!window.pd?.scene?.board")); i++) await sleep(100);
  await sleep(500);
  const tag = `${count}-${mobile ? "phone" : "desktop"}`;
  await shot(`${tag}-start`);

  // one drag: press, 6 moves, release
  const drag = async ([x0, y0], [x1, y1]) => {
    if (mobile) {
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id: 1 }] });
      y1 += await ev("pd.touchLift()");   // the game lifts a finger-held piece above the fingertip
      for (let k = 1; k <= 6; k++) await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (x1 - x0) * k / 6, y: y0 + (y1 - y0) * k / 6, id: 1 }] });
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", buttons: 1, clickCount: 1 });
      for (let k = 1; k <= 6; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0 + (x1 - x0) * k / 6, y: y0 + (y1 - y0) * k / 6, button: "left", buttons: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, button: "left", buttons: 0, clickCount: 1 });
    }
    await sleep(16);
  };

  if (flag("extra")) {
    // pan on empty desk (top-right corner area of the screen), then zoom (wheel or pinch)
    const s0 = await ev("({x: pd.scene.cameras.main.scrollX, z: pd.scene.cameras.main.zoom})");
    const zone = await ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.W / 2, s.puz.H / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
    await drag(zone, [zone[0] - 60, zone[1]]);  // middle of the build zone is empty at start
    const s1 = await ev("({x: pd.scene.cameras.main.scrollX, z: pd.scene.cameras.main.zoom})");
    result.pan = s1.x > s0.x;
    if (mobile) {
      const c = [zone[0] - 60, zone[1]];   // the zone centre after the pan
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: c[0] - 30, y: c[1], id: 1 }] });
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: c[0] - 30, y: c[1], id: 1 }, { x: c[0] + 30, y: c[1], id: 2 }] });
      for (let k = 1; k <= 6; k++) await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: c[0] - 30 - k * 10, y: c[1], id: 1 }, { x: c[0] + 30 + k * 10, y: c[1], id: 2 }] });
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: width / 2, y: height / 2, deltaX: 0, deltaY: -300 });
    }
    await sleep(200);
    const s2 = await ev("({x: pd.scene.cameras.main.scrollX, z: pd.scene.cameras.main.zoom})");
    result.zoomIn = +(s2.z / s1.z).toFixed(2);
    await shot(`${tag}-zoomed`);
    await ev("pd.scene.fit(false), pd.scene.syncAll(), 1");
    await sleep(100);
  }

  const st = await ev("pd.state()");
  // drop error: 4 CSS px, but at most 12% of a piece on screen (1000 pieces are ~8 px wide when fully zoomed out)
  const cellCss = await ev("pd.scene.puz.cw * pd.scene.cameras.main.zoom / pd.DPR");
  if (!flag("jitter")) jitter = Math.min(jitter, cellCss * 0.12);
  Object.assign(result, { cellCss: +cellCss.toFixed(1), jitter: +jitter.toFixed(2) });
  const n = st.n, cols = st.cols;
  // piece 0 goes to the middle of the build zone, then row by row next to the solved part
  const home0 = await ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.cw / 2, s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
  await drag(await ev("pd.at(0)"), home0);
  const fps = [];
  const t0 = Date.now();
  let missed = 0;
  const wrong = [];
  await ev("window.pdEvents = [], 1");
  for (let i = 1; i < n; i++) {
    const j = i % cols ? i - 1 : i - cols;
    const goal = await ev(`pd.goal(${i}, ${j})`);
    const before = await ev(`pd.state().groups`);
    await drag(await ev(`pd.at(${i})`), [goal[0] + jitter, goal[1] - jitter * 0.6]);
    if ((await ev(`pd.state().groups`)) !== before - 1) {
      missed++;
      if (wrong.length < 8) wrong.push({ i, at: await ev(`pd.at(${i})`), last: await ev("JSON.stringify(pdEvents.at(-1))"), top: await ev(`(() => { const [x, y] = pd.at(${i}); const e = document.elementFromPoint(x, y); return e.tagName + '#' + e.id; })()`) });
    }
    if (i === Math.floor(n / 2)) {
      await shot(`${tag}-half`);
      if (flag("stress")) {   // drag the big solved group around for ~4 s and time every frame
        await ev("window.__gaps = []; (() => { let last = performance.now(); const f = (t) => { window.__gaps.push(t - last); last = t; if (window.__gaps.length < 100000) requestAnimationFrame(f); }; requestAnimationFrame(f); })(), 1");
        const [cx, cy] = await ev("pd.at(0)");
        const pts = [...Array.from({ length: 120 }, (_, k) => [cx + Math.sin(k / 10) * 80, cy + Math.cos(k / 10) * 50]), [cx, cy]];   // ends where it started
        if (mobile) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: cy, id: 1 }] }); for (const [x, y] of pts) { await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] }); await sleep(30); } await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
        else { await send("Input.dispatchMouseEvent", { type: "mousePressed", x: cx, y: cy, button: "left", buttons: 1, clickCount: 1 }); for (const [x, y] of pts) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 }); await sleep(30); } await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cx, y: cy, button: "left", buttons: 0, clickCount: 1 }); }
        result.stress = await ev(`(() => { const g = window.__gaps.slice(2).sort((a, b) => a - b), avg = g.reduce((a, b) => a + b, 0) / g.length;
          return { groupSize: pd.scene.board.members[pd.scene.board.parent[0]]?.length ?? 0, frames: g.length, fps: +(1000 / avg).toFixed(1), p95ms: +g[Math.floor(g.length * 0.95)].toFixed(1), worstMs: +g[g.length - 1].toFixed(1), over33ms: g.filter((x) => x > 33.4).length }; })()`);
        await ev("window.__gaps.length = 100000, 1");
      }
      if (flag("resume")) {   // reload mid-puzzle: the board must come back identical
        await sleep(800);
        const before = await ev("JSON.stringify({ b: pd.scene.snapshot().board, t: pd.scene.snapshot().trays })");
        const t1 = Date.now();
        await send("Page.reload");
        await sleep(300);
        for (let k = 0; k < 200 && !(await ev("!!window.pd?.scene?.board && !!document.getElementById('info').textContent")); k++) await sleep(100);
        result.resume = { same: before === (await ev("JSON.stringify({ b: pd.scene.snapshot().board, t: pd.scene.snapshot().trays })")), resumed: await ev("pd.state().resumed"), reloadMs: Date.now() - t1, saveBytes: before.length };
        await sleep(500);
      }
    }
    if (i % 25 === 0) fps.push(Math.round(await ev("pd.game.loop.actualFps")));
  }
  result.solveSec = (Date.now() - t0) / 1000;
  await sleep(1600);
  await shot(`${tag}-done`);
  Object.assign(result, { state: await ev("pd.state()"), missedSnaps: missed, wrong, fpsSamples: fps,
    doneCard: await ev("!document.getElementById('done').hidden"), doneText: await ev("document.getElementById('doneText').textContent") });
  if (mobile) {   // phones warn above 200 pieces instead of starting right away
    result.phoneWarn = {};
    for (const n of [200, 300, 1000]) {
      await ev("document.getElementById('warn').hidden = true, document.getElementById('new').click(), 1");
      await sleep(500);
      result.phoneWarn[n] = await ev(`document.getElementById('count').value = '${n}', document.getElementById('start').click(), !document.getElementById('warn').hidden && document.getElementById('warnN').textContent === '${n}'`);
      await sleep(n === 200 ? 1500 : 200);   // 200 is allowed: it starts a new puzzle
    }
    await sleep(200);
    await shot(`${tag}-warn`);
  }
} finally {
  chrome.kill(); server.close();
}
console.log(JSON.stringify(result));
