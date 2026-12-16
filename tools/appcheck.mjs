// Plays the packaged Mac app itself, muted, with no internet (every host name fails), in a throwaway data folder:
// home, the daily puzzle, snapping, quit, an updated copy of the app, saved table, full screen, own photo, saved picture, links.
// npm run app:mac first, then: node tools/appcheck.mjs [--together]   -> report/app/
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { freePort } from "./serve.mjs";

const ROOT = join(import.meta.dirname, ".."), OUT = join(ROOT, "report/app"), TMP = mkdtempSync(join(tmpdir(), "pz-app-"));
mkdirSync(OUT, { recursive: true });
const checks = {}, check = (n, ok, info = "") => { checks[n] = ok ? "ok" : `FAIL ${JSON.stringify(info)}`; console.log(checks[n].slice(0, 300), "-", n); };
const until = async (f, ms = 15000) => { for (let k = 0; k < ms / 200; k++) { if (await f()) return true; await sleep(200); } return false; };
const OFFLINE = "--host-resolver-rules=MAP * ~NOTFOUND";

// from the zip that gets uploaded, the way a player has it
const unzip = (name) => { const d = join(TMP, name); mkdirSync(d); execFileSync("ditto", ["-xk", join(ROOT, "release/Pieceful-mac-universal.zip"), d]); return join(d, "Pieceful.app"); };
async function start(bundle, data, ...extra) {
  const inspect = await freePort();
  const t = await launch({ app: join(bundle, "Contents/MacOS/Pieceful"), args: [`--user-data-dir=${join(TMP, data)}`, `--inspect=127.0.0.1:${inspect}`,
    "--disable-backgrounding-occluded-windows", ...extra] });
  // the main process, for what a web page cannot see: the window, the menu, quitting
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${inspect}/json/list`)).json())[0].webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
  t.main = (code) => new Promise((r) => { const n = ++id; wait.set(n, (m) => r(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description));
    ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { includeCommandLineAPI: true, returnByValue: true, awaitPromise: true, expression: `(() => { const { app, BrowserWindow, Menu, session, shell } = require("electron"), win = BrowserWindow.getAllWindows()[0]; return ${code}; })()` } })); });
  t.quit = async () => { const gone = new Promise((r) => t.process.once("exit", r)); t.main(`(setTimeout(() => Menu.sendActionToFirstResponder("terminate:"), 0), 1)`);   // what Cmd+Q and the Quit menu item send
    setTimeout(() => ws.close(), 500);   // an attached inspector keeps a Node process waiting at exit
    const ok = await Promise.race([gone.then(() => true), sleep(8000)]); t.close(); return !!ok; };
  t.shoot = (n) => t.shot(join(OUT, `${n}.png`));
  await until(() => t.ev("!!window.pd?.scene"));
  await sleep(2600);   // the intro
  return t;
}
const board = (t) => t.ev("JSON.stringify(pd.scene.snapshot().board)");

const v1 = unzip("first");
let t = await start(v1, "data", OFFLINE);
try {
  const bg = await t.main("[win.isVisible(), win.isFocused(), win.webContents.getLastWebPreferences?.()]");
  check("window opens without taking the focus", bg[0] && !bg[1], bg);
  check("context isolation and sandbox on, node off", await t.ev("typeof require === 'undefined' && typeof process === 'undefined'") && bg[2].contextIsolation && bg[2].sandbox && !bg[2].nodeIntegration, bg[2]);
  check("really offline", await t.ev("fetch('https://example.com').then(() => false, () => true)"));
  check("home with 16 pictures, all loaded", await t.ev("(() => { const i = [...document.querySelectorAll('.tile img')]; return i.length >= 16 && i.every((x) => x.complete && x.naturalWidth); })()"), await t.ev("document.querySelectorAll('.tile img').length"));
  check("game font loaded", await t.ev("[...document.fonts].some((f) => f.family.includes('Fredoka') && f.status === 'loaded')"));
  await t.shoot("1-home");
  await t.tap("#playBtn"); await until(() => t.ev("pd.state()?.n === 24")); await t.ready(); await sleep(2500);
  const day = await t.ev("pd.scene.daily");
  check("daily puzzle starts", !!day && await t.ev("pd.state().n === 24"), day);
  check("daily puzzle solved and stamped", await t.solve() && await t.ev(`Object.keys(localStorage).some((k) => (localStorage[k] ?? "").includes('"${day}"'))`)); await sleep(2500);
  await t.shoot("2-daily-done");
  await t.tap("#again"); await sleep(1500);
  await t.tap("#playBtn"); await until(() => t.ev("pd.state()?.n === 48")); await t.ready(); await sleep(2500);
  check("the next puzzle starts", await t.ev("pd.state().n === 48"), await t.ev("pd.state()"));
  for (let i = 0; i < 6; i++) await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
  await sleep(700);
  check("pieces snap in", (await t.ev("pd.state().locked")) === 6, await t.ev("pd.state()"));
  check("sound engine runs (muted), effects and music play", await t.ev("pd.audio.ctx.state === 'running' && pd.audio.stats.sfx > 0") && await until(() => t.ev("pd.audio.stats.bars > 0")), await t.ev("pd.audio.stats"));
  const tracks = await t.ev("Promise.all(['chill-lofi-inspired', 'lofi-loop', 'chill-out-theme'].map((n) => fetch(`assets/music/${n}.m4a`).then((r) => r.arrayBuffer()).then((b) => pd.audio.ctx.decodeAudioData(b)).then((b) => b.duration)))");
  check("recorded tracks decode from the app", tracks?.length === 3 && tracks.every((d) => d > 60), tracks);
  await t.shoot("3-table");
  const menu = await t.main("Menu.getApplicationMenu().items[0].submenu.items.filter((i) => i.role === 'quit').map((i) => i.accelerator ?? i.getDefaultRoleAccelerator?.())[0]");
  check("Cmd+Q is the quit shortcut", /Cmd\+Q|Command\+Q|CommandOrControl\+Q/i.test(menu), menu);
  await t.main("win.setBounds({ x: 120, y: 90, width: 1180, height: 760 }) ?? 1"); await sleep(800);
  // move a piece and quit straight away: the last move must survive
  await t.drag(await t.ev("pd.at(6)"), await t.ev("pd.home(6)"));
  const before = await board(t);
  check("quits from the menu", await t.quit());

  // an update: another folder, a higher version, the same data
  const v2 = unzip("second");
  execFileSync("plutil", ["-replace", "CFBundleShortVersionString", "-string", "1.0.1", join(v2, "Contents/Info.plist")]);
  const asar = join(v2, "Contents/Resources/app.asar");
  writeFileSync(asar, Buffer.from(readFileSync(asar).toString("latin1").replace('"version": "1.0.0"', '"version": "1.0.1"'), "latin1"));
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", v2], { stdio: "ignore" });
  t = await start(v2, "data", OFFLINE);
  check("the second copy is the newer version", (await t.main("app.getVersion()")) === "1.0.1", await t.main("app.getVersion()"));
  check("the table is back after quit and update", before === await board(t) && await t.ev("pd.state().resumed"), await t.ev("pd.state()"));
  const b = await t.main("win.getBounds()");
  check("window size and place remembered", b.width === 1180 && b.height === 760 && b.x === 120, b);
  await t.shoot("4-reopened");

  // own photo
  await t.tap("#new"); await sleep(900);
  const { result } = await t.send("Runtime.evaluate", { expression: "document.getElementById('photoFile')" });
  await t.send("DOM.setFileInputFiles", { objectId: result.result.objectId, files: [join(ROOT, "test/fixtures/photo.jpg")] });
  await sleep(1500);
  await t.ev("(() => { const c = document.getElementById('count'); c.value = '12'; c.dispatchEvent(new Event('change')); return 1; })()"); await sleep(400);
  await t.shoot("5-photo-options");
  await t.tap("#start"); await until(() => t.ev("pd.scene?.item?.ref?.startsWith('photo/') && pd.state().n === 12")); await t.ready(); await sleep(800);
  check("own photo becomes a puzzle", await t.ev("pd.scene.item.ref.startsWith('photo/')"), await t.ev("pd.state()"));
  check("photo puzzle can be finished", await t.solve()); await sleep(2500);
  await t.shoot("6-photo-done");
  const jpg = join(TMP, "saved.jpg");
  await t.main(`(global.dl = null, session.defaultSession.once("will-download", (e, i) => { i.setSavePath(${JSON.stringify(jpg)}); i.once("done", (_e, s) => { global.dl = [s, i.getFilename()]; }); }), 1)`);
  await t.tap("#downloadBtn"); await until(() => t.main("!!global.dl"));
  const dl = await t.main("global.dl");
  check("saved picture is a real JPEG", dl?.[0] === "completed" && existsSync(jpg) && readFileSync(jpg).subarray(0, 2).toString("hex") === "ffd8", dl);
  console.log("   ", execFileSync("magick", ["identify", jpg]).toString().trim(), dl?.[1]);

  check("invite text can be copied", (await t.ev("navigator.permissions.query({ name: 'clipboard-write' }).then((p) => p.state)")) === "granted" && await t.ev("navigator.clipboard.writeText.toString().includes('itch.io/pieceful')"));
  // links go to the real browser (caught here, so nothing opens)
  await t.main("(global.opened = [], shell.openExternal = async (u) => { global.opened.push(u); }, 1)");
  await t.ev("document.getElementById('doneClose').click(), document.getElementById('settingsBtn').click(), 1"); await sleep(400);
  const link = await t.ev("(() => { const a = document.querySelector('#creditsList a'); a.click(); return a.href; })()"); await sleep(400);
  check("links open outside the app", (await t.main("global.opened"))?.[0] === link && (await t.main("BrowserWindow.getAllWindows().length")) === 1, await t.main("global.opened"));
  await t.ev("location.href = 'https://example.com/', 1"); await sleep(500);
  check("the window never leaves the game", (await t.main("win.webContents.getURL()")).startsWith("app://pieceful/"));
  await t.ev("document.getElementById('settingsClose').click(), 1"); await sleep(300);

  // full screen, with the game's own button
  if (!process.argv.includes("--no-fullscreen")) {
    await t.tap("#fullBtn"); await until(() => t.main("win.isFullScreen()"), 5000); await sleep(1500);
    const on = await t.ev("!!document.fullscreenElement") && await t.main("win.isFullScreen()");
    await t.shoot("7-fullscreen");
    await t.tap("#fullBtn"); await until(async () => !(await t.main("win.isFullScreen()")), 5000); await sleep(1200);
    check("full screen on and off", on && !(await t.main("win.isFullScreen()")), on);
  }
  const outside = t.requests.filter((r) => !/^(app:\/\/pieceful|blob:|data:)/.test(r.url) && !r.url.includes("example.com"));
  check("the game asks for nothing outside", !outside.length, outside.slice(0, 3));
  const missing = await t.ev("performance.getEntriesByType('resource').filter((e) => e.responseStatus >= 400).map((e) => e.name)");
  check("no missing files", !missing.length, missing);
  check("no script errors", !t.errors.filter((e) => !/example\.com|ERR_NAME/.test(e)).length, t.errors);

  if (process.argv.includes("--together")) {   // needs internet: two copies of the app at one table
    await t.quit();
    t = await start(v1, "host"); const u = await start(v1, "guest");
    try {
      for (const p of [t, u]) { await p.tap("#playBtn"); await p.ready(); }
      await t.ev("pd.coop.create(false).then(() => 1)"); const code = await t.ev("pd.coop.code");
      check("Together opens a table in the app", /^[A-Z0-9]{5}$/.test(code ?? "") && !t.errors.length, [code, t.errors]);
      await t.ev("pd.coop.open(), 1"); await sleep(600); await t.shoot("8-together");
      await t.ev("document.querySelector('#togetherClose').click(), 1"); await sleep(400);   // it covers the table
      await u.ev(`pd.coop.join('${code}').then(() => 1)`);
      const met = await until(() => u.ev("pd.coop.peers.size === 1"), 60000);
      check("two copies of the app meet (needs an open network)", met);
      if (met) {
        await until(() => u.ev("pd.coop.wantState === false && pd.scene.locked && pd.state().n > 0")); await sleep(1500); await t.drag(await t.ev("pd.at(0)"), await t.ev("pd.home(0)"));
        check("a move shows on the other side", await until(() => u.ev("pd.scene.locked(0)"), 10000));
      }
    } finally { await u.quit(); }
  }
  await t.quit();
} finally { t.process.kill(); rmSync(TMP, { recursive: true, force: true, maxRetries: 3 }); }
console.log(Object.values(checks).every((c) => c === "ok") ? "ALL OK" : "SOME FAILED");
process.exit(0);
