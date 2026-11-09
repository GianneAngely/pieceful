// Two players, two separate browsers: private table by code, live moves both ways, cursors, emotes, public lobby,
// solving one puzzle together, the host leaving. Needs internet (public Nostr relays + STUN). node tools/coopcheck.mjs [--mobile] -> report/coop/
import { mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const mobileB = process.argv.includes("--mobile");
mkdirSync("report/coop", { recursive: true });
const checks = {}, check = (n, ok, info = "") => { checks[n] = ok ? "ok" : `FAIL ${info}`; };
const until = async (t, expr, ms = 30000) => { for (let k = 0; k < ms / 250; k++) { if (await t.ev(expr)) return true; await sleep(250); } return false; };
const A = await launch({ width: 1440, height: 900 });
const B = await launch(mobileB ? { width: 390, height: 844, mobile: true } : { width: 1280, height: 800 });
try {
  await A.open("?n=12&seed=3&img=pack/cafe/storefront&new");
  await B.open("?n=24&seed=9&img=pack/cafe/night-cafe&new");
  await A.ev("pd.coop.me.name = 'Angel'; pd.coop.create(false).then(() => 1)");
  const code = await A.ev("pd.coop.code");
  check("table code made", /^[A-Z0-9]{5}$/.test(code ?? ""), code);
  await B.ev(`pd.coop.me.name = 'Kyoko'; pd.coop.join('${code}').then(() => 1)`);
  check("players see each other", await until(A, "pd.coop.peers.size === 1", 60000) && await until(B, "pd.coop.peers.size === 1", 20000));
  check("joiner gets the same puzzle", await until(B, "pd.scene?.puz?.pieces.length === 12 && pd.scene.seed === 3 && pd.scene.item.title === 'Pastel café'", 30000), await B.ev("[pd.scene.puz.pieces.length, pd.scene.seed]"));
  await sleep(800); await B.ev("pd.scene.fit(false), 1");
  // A puts piece 0 in the box: B sees it locked
  await A.drag(await A.ev("pd.at(0)"), await A.ev("pd.home(0)"));
  check("A's move shows for B", await until(B, "pd.scene.locked(0)", 8000));
  // B joins piece 1 to it: A sees it
  await B.drag(await B.ev("pd.at(1)"), await B.ev("pd.home(1)"));
  check("B's move shows for A", await until(A, "pd.scene.locked(1)", 8000));
  // cursors: move A's mouse over the table, B draws a named cursor
  for (let k = 0; k < 6; k++) { await A.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700 + k * 20, y: 450 + k * 6 }); await sleep(120); }
  check("A's cursor shows for B with A's name", await until(B, "!![...document.querySelectorAll('.cursor span')].find((s) => s.textContent === 'Angel')", 6000));
  if (!mobileB) for (let k = 0; k < 6; k++) { await B.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500 + k * 25, y: 380 + k * 8 }); await sleep(120); }
  else await B.ev("pd.coop._cur = 0, pd.coop.cursor(pd.scene.puz.W * 0.7, pd.scene.puz.H * 0.6), 1");
  check("B's cursor shows for A", await until(A, "!![...document.querySelectorAll('.cursor span')].find((s) => s.textContent === 'Kyoko')", 6000));
  await B.ev("document.querySelector('#emotes button').click(), 1");
  check("emote arrives", await until(A, "!!document.querySelector('.emote')", 5000));
  await sleep(300);
  await A.shot("report/coop/desktop-host.png"); await B.shot(`report/coop/${mobileB ? "phone" : "desktop"}-guest.png`);
  // solve the rest together: A takes even pieces, B odd
  const n = await A.ev("pd.state().n");
  for (let i = 2; i < n; i++) {
    const t = i % 2 ? B : A;
    await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`pd.home(${i})`));
    await sleep(150);
  }
  check("both finish the same puzzle", await until(A, "pd.state().done", 10000) && await until(B, "pd.state().done", 10000), JSON.stringify([await A.ev("pd.state().locked"), await B.ev("pd.state().locked")]));
  await sleep(1500);
  await A.shot("report/coop/desktop-host-done.png");
  const pa = await A.ev("pd.coop.placedByMe"), pb = await A.ev("[...pd.coop.peers.values()][0].placed");
  check("placed counts add up to the puzzle", pa + pb === n && pb > 0, `${pa} + ${pb}`);
  // public table + lobby: A opens a public table, B (left) sees it in the lobby and joins from there
  await B.ev("pd.coop.leave().then(() => 1)");
  await A.ev("pd.coop.create(true).then(() => 1)");
  const pub = await A.ev("pd.coop.code");
  await B.ev("pd.coop.open(), 1");
  check("public table appears in the lobby", await until(B, `[...pd.coop.ads.values()].some((a) => a.code === '${pub}')`, 60000));
  await sleep(500);
  await B.shot(`report/coop/${mobileB ? "phone" : "desktop"}-lobby.png`);
  await B.ev(`[...document.querySelectorAll('.lobby-row')].find((r) => r)?.querySelector('button').click(), 1`);
  check("join from the lobby", await until(B, `pd.coop.code === '${pub}' && pd.coop.peers.size === 1`, 40000));
  // host leaves: B keeps the puzzle and can keep playing
  await A.ev("pd.coop.leave().then(() => 1)");
  check("guest keeps playing after the host leaves", await until(B, "pd.coop.peers.size === 0 && !!pd.scene.board", 20000));
  console.log(JSON.stringify({ checks, errorsA: A.errors, errorsB: B.errors }, null, 1));
} finally { A.close(); B.close(); }
