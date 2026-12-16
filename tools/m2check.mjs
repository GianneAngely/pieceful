// M2 headless check: organize, frame locking, preview, timer, settings, auto-save + resume after reload. Real CDP mouse/touch input.
// node tools/m2check.mjs <W>x<H> <outDir> [--mobile] [--n=48]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, freePort } from "./serve.mjs";

const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith("--")), pos = args.filter((a) => !a.startsWith("--"));
const flag = (n) => flags.find((f) => f.startsWith(`--${n}`))?.split("=")[1] ?? flags.includes(`--${n}`);
const [size = "1280x800", out = "report/m2"] = pos;
const [width, height] = size.split("x").map(Number);
const mobile = !!flag("mobile"), n = Number(flag("n") || 48), tag = mobile ? "phone" : "desktop";
mkdirSync(out, { recursive: true });

const server = serve(0);
const httpPort = await new Promise((r) => server.once("listening", () => r(server.address().port)));
const port = await freePort();
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", "--mute-audio",   // never make sound on Angel's laptop
  `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "pz-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {}, errors = [];
const check = (name, ok, detail = "") => { checks[name] = ok ? "ok" : `FAIL ${detail}`; };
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
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.result?.value;
  const shot = async (name) => writeFileSync(join(out, `${tag}-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  const ready = async () => { for (let i = 0; i < 100 && !(await ev("!!window.pd?.scene?.board && !!document.getElementById('info').textContent")); i++) await sleep(100); await sleep(400); };
  const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id: id + 1 })) });
  const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
  const drag = async ([x0, y0], [x1, y1]) => {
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
  };
  const t_ev_click = async (sel) => { await ev(`document.querySelector(${JSON.stringify(sel)}).click(), 1`); await sleep(300); };
  const click = async (id) => {
    if (await ev(`!!document.getElementById('moreSheet')?.contains(document.getElementById('${id}')) && document.getElementById('moreSheet').hidden`)) await click("moreBtn");   // phone: open More first
    const [x, y] = await ev(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (mobile) { await touch("touchStart", [[x, y]]); await touch("touchEnd", []); }
    else { await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y, 0); }
    await sleep(150);
  };

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 3 : 2, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.navigate", { url: `http://localhost:${httpPort}/?n=${n}&seed=21&mute` });
  await ready();
  await shot("1-start");
  const st0 = await ev("pd.state()");
  check("starts fresh", !st0.resumed);

  // organize pieces outside frame / edges first: loose pieces in neat rings, none over the frame, none overlapping
  const ringOk = `(() => { const s = pd.scene, b = s.board, { cw, ch } = s.puz, L = s.loose();
    const outside = L.every((i) => b.x[i] + cw <= 0 || b.y[i] + ch <= 0 || b.x[i] >= s.puz.W || b.y[i] >= s.puz.H);
    const apart = L.every((i) => L.every((j) => i === j || Math.abs(b.x[i] - b.x[j]) >= cw * 0.99 || Math.abs(b.y[i] - b.y[j]) >= ch * 0.99));
    return outside && apart; })()`;
  await ev("document.getElementById('orgShuffle').click(), 1"); await sleep(1500);
  check("shuffle outside frame: ring, no overlaps", await ev(ringOk));
  await ev("document.getElementById('orgEdges').click(), 1"); await sleep(800);
  const isE = "((i) => { const b = pd.scene.board, c = i % b.cols, r = (i / b.cols) | 0; return !c || !r || c === b.cols - 1 || r === b.rows - 1; })";
  check("edges go to the Edges tray, neatly (no two on one spot)", await ev(`(() => { const s = pd.scene, b = s.board, t = s.trayList(0), e = ${isE};
    const all = s.puz.pieces.map((p) => p.i).filter(e);
    return t.length === all.length && t.every(e) && new Set(t.map((i) => Math.round(b.x[i]) + ',' + Math.round(b.y[i]))).size === t.length; })()`));
  await ev("document.getElementById('orgColours').click(), 1"); await sleep(800);
  check("colour sort fills the Colours tray with inner pieces", await ev(`pd.scene.trayList(1).length > 0 && pd.scene.trayList(1).every((i) => !${isE}(i))`));
  // take a piece out of the Edges tray: the tray closes the gap
  const outP = await ev("pd.scene.trayList(0)[0]"), n0 = await ev("pd.scene.trayList(0).length");
  await drag(await ev(`pd.at(${outP})`), await ev(`(() => { const s = pd.scene, c = s.core(), p = s.toScreen(c.x1 + s.puz.cw * 1.5, (c.y0 + c.y1) / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`));
  await sleep(700);
  check("a piece taken out leaves the tray", (await ev("pd.scene.trayList(0).length")) === n0 - 1);
  // and dropping it back on the tray files it in line again
  await drag(await ev(`pd.at(${outP})`), await ev("(() => { const s = pd.scene, t = s.trays[0], p = s.toScreen((t.ix0 + t.ix1) / 2, (t.iy0 + t.iy1) / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()"));
  await sleep(700);
  check("dropping on a tray files it", (await ev("pd.scene.trayList(0).length")) === n0);
  await shot("2-edges-first");

  // sort trays on/off: hiding a tray that holds pieces puts them back on the table, neatly and in view; the choice is kept
  const nE = await ev("pd.scene.trayList(0).length"), nC = await ev("pd.scene.trayList(1).length");
  const inView = `(() => { const s = pd.scene; return s.puz.pieces.every((p) => { const [x, y] = pd.at(p.i); return x > 0 && y > 0 && x < innerWidth && y < innerHeight; }); })()`;
  const sortGone = `[...document.querySelectorAll('#quickEdges, #orgEdges, #quickColours, #orgColours')].every((e) => getComputedStyle(e).display === 'none')`;
  await click("traysBtn"); await sleep(1600);
  check("Trays button hides every tray", await ev("pd.scene.trays.length === 0 && pd.scene.loose().length === pd.scene.puz.pieces.length"));
  check("pieces from hidden trays lie neatly outside the box (no overlaps)", await ev(ringOk));
  check("every piece still in view", await ev(inView));
  check("Edges and Colours sort buttons hide with their trays", await ev(sortGone));
  await shot("2b-trays-hidden");
  const hid = await ev("JSON.stringify(pd.scene.snapshot().board)");
  await send("Page.reload"); await sleep(300); await ready();
  check("hidden trays kept after reload", await ev(`pd.scene.trays.length === 0 && ['trayEdges', 'trayColours', 'trayExtras'].every((id) => !document.getElementById(id).checked) && JSON.stringify(pd.scene.snapshot().board) === ${JSON.stringify(hid)}`));
  if (mobile) await click("traysBtn");
  else { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "h", code: "KeyH", windowsVirtualKeyCode: 72, text: type === "keyDown" ? "h" : undefined }); }
  await sleep(1600);
  check(`trays shown again (${mobile ? "button" : "H key"}) take their pieces back`, await ev(`pd.scene.trays.map((t) => t.name).join() === 'Edges,Colours,Extras' && pd.scene.trayList(0).length === ${nE} && pd.scene.trayList(1).length === ${nC}`),
    await ev("pd.scene.trays.map((t, k) => t.name + ':' + pd.scene.trayList(k).length).join()"));
  check("sort buttons back with their trays", await ev("!document.body.matches('.hide-edges, .hide-colours')"));
  // one tray off in Settings: only its pieces come out, colour sort skips it with a note
  await t_ev_click("#trayColours"); await sleep(1300);
  check("Colours off in Settings: its pieces come out, Edges stay", await ev(`pd.scene.trays.map((t) => t.name).join() === 'Edges,Extras' && pd.scene.trayList(0).length === ${nE} && localStorage.getItem('puzzledesk.trayColours') === '0'`));
  check("loose pieces still apart", await ev(ringOk));
  const pos = await ev("JSON.stringify(pd.scene.snapshot().board)");
  await ev("document.getElementById('orgColours').click(), 1"); await sleep(600);
  check("colour sort skips the hidden tray", (await ev("JSON.stringify(pd.scene.snapshot().board)")) === pos && /Colours tray is hidden/.test(await ev("document.getElementById('toast').textContent")));
  await t_ev_click("#trayColours"); await sleep(1300);
  check("Colours on again takes its pieces back", await ev(`pd.scene.trays.length === 3 && pd.scene.trayList(1).length === ${nC}`));
  // switched again while the pieces are still gliding (a double press, three switches one after another): nothing stacked or left in mid-air
  const quick = async (ids) => { for (const id of ids) { await ev(`document.getElementById('${id}').click(), 1`); await sleep(100); } await sleep(1500); };
  const trayState = "pd.scene.trays.map((t, k) => t.name + ':' + pd.scene.trayList(k).length).join()";
  await quick(["traysBtn", "traysBtn"]);
  check("Trays pressed twice quickly: pieces back in their trays", (await ev(trayState)) === `Edges:${nE},Colours:${nC},Extras:0`, await ev(trayState));
  await quick(["trayEdges", "trayColours", "trayExtras"]);
  check("three trays off quickly: no overlaps", await ev(`pd.scene.trays.length === 0 && ${ringOk}`));
  await quick(["trayEdges", "trayColours", "trayExtras"]);
  check("three trays on quickly: pieces back in their trays", (await ev(trayState)) === `Edges:${nE},Colours:${nC},Extras:0`, await ev(trayState));

  await ev("document.getElementById('orgOutside').click(), 1"); await sleep(1500);
  check("organize outside frame: ring, no overlaps", await ev(ringOk));

  // a piece dropped near its spot locks into the frame and can't be dragged away
  const p0 = await ev("pd.at(0)");
  await drag(p0, await ev("(() => { const h = pd.home(0); return [h[0] + 3, h[1] + 2]; })()"));
  check("piece snaps into the frame", (await ev("pd.state().locked")) === 1);
  const h0 = await ev("pd.at(0)");
  await drag(h0, [h0[0] + 120, h0[1] + 90]);
  check("framed piece stays put (dragging it pans the table)", await ev("pd.scene.locked(0) && pd.state().locked === 1"));
  await ev("pd.scene.fit(false), 1");

  if (!mobile) {   // pocket: right-click two loose pieces, click empty table, both land there
    const pk = await ev("pd.scene.loose().slice(0, 2)");
    for (const i of pk) { const [x, y] = await ev(`pd.at(${i})`); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 }); await sleep(100); }
    check("pocket carries right-clicked pieces", (await ev("pd.scene.pocket.length")) === 2);
    const spot = await ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.W / 2, s.puz.H / 2); return [p.x / pd.DPR, p.y / pd.DPR]; })()`);
    await mouse("mouseMoved", spot[0], spot[1], 0); await mouse("mousePressed", spot[0], spot[1]); await mouse("mouseReleased", spot[0], spot[1], 0); await sleep(200);
    check("click on the table puts the pocket down there", await ev(`pd.scene.pocket.length === 0 && ${JSON.stringify(pk)}.every((i) => { const s = pd.scene, b = s.board; return Math.abs(b.y[i] + s.puz.ch / 2 - s.puz.H / 2) < s.puz.ch * 0.1 && Math.abs(b.x[i] + s.puz.cw / 2 - s.puz.W / 2) < s.puz.cw * 1.5; })`),
      JSON.stringify(await ev(`[pd.scene.pocket.length, ${JSON.stringify(pk)}.map((i) => [Math.round(pd.scene.board.x[i] + pd.scene.puz.cw / 2 - pd.scene.puz.W / 2), Math.round(pd.scene.board.y[i] + pd.scene.puz.ch / 2 - pd.scene.puz.H / 2)])]`)));
    await ev("document.getElementById('orgOutside').click(), 1"); await sleep(1500);
  }

  // join the top-left 2x2 corner to have a group in the save: pieces 0, 1, cols, cols+1
  const c = st0.cols, place = [0, 1, c, c + 1];
  for (const i of place.slice(1)) { const j = i % c ? i - 1 : i - c; const g = await ev(`pd.goal(${i}, ${j})`); await drag(await ev(`pd.at(${i})`), [g[0] + 3, g[1] - 2]); }
  const st4 = await ev("pd.state()");
  check("corner group of 4 joined", st4.groups === st0.n - 3, `groups ${st4.groups}`);

  // timer on, preview card, ghost overlay
  await ev("document.getElementById('timerToggle').click(), 1");
  await sleep(1200);
  check("timer shows and runs", await ev("!document.getElementById('timer').hidden && document.getElementById('timer').textContent !== '0:00'"), await ev("document.getElementById('timer').textContent"));
  await click("previewBtn");
  check("preview card opens", await ev("!document.getElementById('preview').hidden"));
  await shot("3-preview");
  await click("previewClose");
  check("preview closes with ×", await ev("document.getElementById('preview').hidden"));
  if (!mobile) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " ", windowsVirtualKeyCode: 32 });
    await sleep(400);
    check("hold Space shows see-through picture", (await ev("pd.scene.ghost.alpha")) > 0.4);
    await shot("4-ghost");
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " ", windowsVirtualKeyCode: 32 });
    await sleep(400);
    check("release Space hides it", (await ev("pd.scene.ghost.alpha")) === 0);
  } else {   // press and hold the Preview button
    const [x, y] = await ev(`(() => { const r = document.getElementById('previewBtn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await touch("touchStart", [[x, y]]);
    await sleep(800);
    check("hold Preview shows see-through picture", (await ev("pd.scene.ghost.alpha")) > 0.4);
    await shot("4-ghost");
    await touch("touchEnd", []);
    await sleep(400);
    check("release hides it, no card", (await ev("pd.scene.ghost.alpha")) === 0 && (await ev("document.getElementById('preview').hidden")));
  }

  // table colour (popover), music track (settings)
  await click("deskBtn");
  await t_ev_click(".swatch[data-desk=pink]");
  await shot("4b-desk-pink");
  await click("settingsBtn");
  await t_ev_click("#tracks button[data-track=night]");
  for (const id of ["chill", "loop", "chillout"]) {   // recorded CC0 tracks: decoded and looping on exactly the loop length
    await t_ev_click(`#tracks button[data-track=${id}]`);
    await sleep(2500);
    const a = await ev(`(() => { const s = pd.audio.src, T = pd.audio.track; return s ? { T, loopEnd: s.loopEnd, dur: s.buffer.duration, loop: s.loop } : { T, none: true }; })()`);
    check(`recorded track ${id} loops`, a.T === id && a.loop && a.loopEnd > 65 && a.loopEnd <= a.dur, JSON.stringify(a));
  }
  await t_ev_click("#tracks button[data-track=night]");   // the track the reload check expects
  await ev("document.querySelector('#settings [data-tab=about]').click(), 1");
  await sleep(300);
  check("credits list the CC0 tracks", (await ev("[...document.querySelectorAll('#creditsList p')].filter((p) => p.textContent.includes('CC0')).length")) === 3);
  await shot("4c-credits");
  check("table colour applies", (await ev("getComputedStyle(document.body).backgroundColor")) === "rgb(244, 217, 224)");
  await click("settingsClose");

  // auto-save then reload: same positions, groups, timer setting
  await sleep(700);
  const before = await ev("JSON.stringify({ b: pd.scene.snapshot().board, t: pd.scene.snapshot().trays })");
  const t0 = await ev("pd.scene.elapsed()");
  await send("Page.reload");
  await sleep(300);
  await ready();
  const after = await ev("JSON.stringify({ b: pd.scene.snapshot().board, t: pd.scene.snapshot().trays })");
  check("reload resumes the same board", (await ev("pd.state().resumed")) && before === after);
  const t1 = await ev("pd.scene.elapsed()");
  check("play time kept across reload", t1 >= t0 - 1000 && t1 > 500, `${Math.round(t0)} -> ${Math.round(t1)}`);
  check("timer setting kept", await ev("!document.getElementById('timer').hidden"));
  check("table colour and music track kept", (await ev("getComputedStyle(document.body).backgroundColor")) === "rgb(244, 217, 224)" && (await ev("pd.audio.track")) === "night");
  await shot("5-resumed");

  // ?new starts over
  await send("Page.navigate", { url: `http://localhost:${httpPort}/?new&mute` });
  await sleep(300);
  await ready();
  check("?new starts a fresh puzzle", !(await ev("pd.state().resumed")));
} finally {
  chrome.kill(); server.close();
}
console.log(JSON.stringify({ size, mobile, checks, errors }, null, 1));
