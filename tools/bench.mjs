// Engine performance prototype runner (headless Chrome over CDP, real time).
// node tools/bench.mjs [n=500] [move=100] [phoneCpu=4] [tag]   prints a table and saves report/proto/<engine>-<device>.png
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "./serve.mjs";

const n = Number(process.argv[2] ?? 500), move = Number(process.argv[3] ?? 100), cpuPhone = Number(process.argv[4] ?? 4), tag = process.argv[5] ?? "";
const devices = [
  { name: "desktop", width: 1440, height: 900, dpr: 2, mobile: false, cpu: 1 },
  { name: "midphone", width: 390, height: 844, dpr: 3, mobile: true, cpu: cpuPhone }, // CPU Nx slower; GPU is NOT throttled
];
const engines = ["phaser", "pixi"];
const server = serve(0);
const httpPort = await new Promise((r) => server.once("listening", () => r(server.address().port)));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", "--mute-audio",   // never make sound on Angel's laptop
  `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "pz-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync("report/proto", { recursive: true });
const rows = [];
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
    if (m.method === "Runtime.exceptionThrown") console.log("EXCEPTION", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.result?.value;
  await send("Runtime.enable");
  await send("Page.enable");
  for (const d of devices) for (const eng of engines) {
    await send("Emulation.setDeviceMetricsOverride", { width: d.width, height: d.height, deviceScaleFactor: d.dpr, mobile: d.mobile });
    await send("Emulation.setCPUThrottlingRate", { rate: d.cpu });
    await send("Page.navigate", { url: `http://localhost:${httpPort}/proto/${eng}.html?n=${n}&move=${move}` });
    let res;
    for (let i = 0; i < 200 && !res; i++) { await sleep(100); res = await evalJs("window.benchResult"); }
    const gpu = await evalJs(`(() => { const g = document.createElement('canvas').getContext('webgl'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`);
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
    writeFileSync(`report/proto/${eng}-${d.name}${tag}.jpg`, Buffer.from(shot.result.data, "base64"));
    rows.push({ device: d.name, move, cpu: d.cpu, ...(res ?? { engine: eng, error: "timeout" }), gpu });
  }
} finally {
  chrome.kill(); server.close();
}
console.table(rows);
writeFileSync(`report/proto/bench${tag}.json`, JSON.stringify(rows, null, 2));
