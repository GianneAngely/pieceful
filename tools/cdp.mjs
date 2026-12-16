// Headless Chrome over the DevTools protocol with real mouse/touch input, for the milestone checks.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, freePort } from "./serve.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// app: path of a packaged desktop build (its executable), driven instead of Chrome; args: extra command-line switches
export async function launch({ width, height, mobile = false, root, app, args = [] }) {
  const server = serve(0, root);
  const httpPort = await new Promise((r) => server.once("listening", () => r(server.address().port)));
  const port = await freePort();
  const chrome = app ? spawn(app, [`--remote-debugging-port=${port}`, ...args], { stdio: "ignore", env: { ...process.env, PIECEFUL_QUIET: "1" } })
    : spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", "--mute-audio",   // never make sound on Angel's laptop
    "--disable-site-isolation-trials",   // keeps cross-origin iframes in this page's process so ev() can reach them
    `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "pz-"))}`, "about:blank"], { stdio: "ignore" });
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { await sleep(200); }
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const pending = new Map(), errors = [], requests = [], contexts = [];
  let ctxId;   // when set, ev() runs inside that frame
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context);
    if (m.method === "Network.requestWillBeSent") requests.push({ method: m.params.request.method, url: m.params.request.url });
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...(ctxId ? { contextId: ctxId } : {}) })).result.result?.value;
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("DOM.enable");
  if (!app) await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 3 : 2, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id: id + 1 })) });
  const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
  const t = {
    httpPort, send, ev, errors, requests, process: chrome,
    // run ev() inside the frame whose origin contains `origin` (e.g. the cross-origin game iframe)
    async useFrame(origin) {
      for (let i = 0; i < 100 && !ctxId; i++) { ctxId = contexts.findLast((c) => c.origin.includes(origin) && c.auxData?.isDefault)?.id; if (!ctxId) await sleep(100); }
      return !!ctxId;
    },
    url: (path) => `http://localhost:${httpPort}/${path}${/^\?|index\.html\?|^$/.test(path) ? (path.includes("?") ? "&" : "?") + "mute" : ""}`,
    async open(path) { await send("Page.navigate", { url: t.url(path) }); await sleep(300); await t.ready(); },
    async ready() { for (let i = 0; i < 100 && !(await ev("!!window.pd?.scene?.board && !!pd.scene?.item")); i++) await sleep(100); await sleep(400); },
    async shot(file) { writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); },
    async drag([x0, y0], [x1, y1]) {
      if (mobile) {
        await touch("touchStart", [[x0, y0]]);
        y1 += await ev("pd.touchLift()");   // the game lifts a finger-held piece above the fingertip
        for (let k = 1; k <= 6; k++) await touch("touchMove", [[x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6]]);
        await touch("touchEnd", []);
      } else {
        await mouse("mousePressed", x0, y0);
        for (let k = 1; k <= 6; k++) await mouse("mouseMoved", x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6);
        await mouse("mouseReleased", x1, y1, 0);
      }
      await sleep(30);
    },
    // tap / click at a point (CSS px)
    async tap0([x, y]) {
      if (mobile) { await touch("touchStart", [[x, y]]); await touch("touchEnd", []); }
      else { await mouse("mouseMoved", x, y, 0); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y, 0); }
      await sleep(60);
    },
    async tap(selector) {
      if (await ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const m = document.getElementById('moreSheet'); return !!e && !!m?.contains(e) && m.hidden; })()`)) await t.tap("#moreBtn");   // phone: open More first
      const at = await ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      if (!at) throw new Error(`no element ${selector}`);
      if (mobile) { await touch("touchStart", [at]); await touch("touchEnd", []); }
      else { await mouse("mousePressed", ...at); await mouse("mouseReleased", ...at, 0); }
      await sleep(200);
    },
    // solve the current puzzle: piece 0 to its home, then each piece next to its solved neighbour, 3 px off
    async solve() {
      const { n, cols } = await ev("pd.state()");
      const home = await ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.cw / 2, s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
      await t.drag(await ev("pd.at(0)"), home);
      for (let i = 1; i < n; i++) {
        const g = await ev(`pd.goal(${i}, ${i % cols ? i - 1 : i - cols})`);
        await t.drag(await ev(`pd.at(${i})`), [g[0] + 3, g[1] - 2]);
      }
      await sleep(1500);
      return ev("pd.state().done");
    },
    close() { chrome.kill(); server.close(); },
  };
  return t;
}
