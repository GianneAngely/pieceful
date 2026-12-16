// Sort-tray option screenshots (muted, headless): trays all shown, some hidden, all hidden, a new puzzle without trays,
// Settings > Puzzle in English and Indonesian, the phone More menu. "before" takes only what the old build has.
// node tools/trayshots.mjs <outDir> before|after [WxH[m] ...]   (m = touch phone)
import { mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const [out = "report/trays-1216", mode = "after", ...sizes] = process.argv.slice(2), after = mode === "after";
mkdirSync(out, { recursive: true });
for (const size of sizes.length ? sizes : ["1440x900", "390x844m"]) {
  const mobile = size.endsWith("m"), [w, h] = size.replace("m", "").split("x").map(Number), tag = mobile ? (w < h ? "phone" : "landscape") : "desktop";
  const t = await launch({ width: w, height: h, mobile, root: process.cwd() });
  const shot = async (n) => { if (!mobile) await t.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: w - 3, y: h - 3 }); await sleep(120); await shotNow(n); };   // (no hover highlight on the rail)
  const shotNow = async (n) => writeFileSync(`${out}/${mode}-${tag}-${n}.jpg`, Buffer.from((await t.send("Page.captureScreenshot", { format: "jpeg", quality: 86 })).result.data, "base64"));
  const click = (sel) => t.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), 1)`);
  const settings = async (lang) => {
    await t.tap("#settingsBtn"); await sleep(300); await click('#settings [data-tab="puzzle"]'); await sleep(250);
    await t.ev("(document.querySelector('#settings [data-panel=puzzle]').scrollTop = 1e4, 1)"); await sleep(150);   // the tray switches are at the end of the tab
    await shot(`settings-${lang}`); await click("#settingsClose"); await sleep(250);
  };
  const log = (k) => t.ev(`(() => { const s = pd.scene; return ${JSON.stringify(k)} + ' trays=' + s.trays.map((q) => q.name).join('/') + ' inTrays=' + s.trays.map((_, k) => s.trayList(k).length).join('/') + ' loose=' + s.loose().length; })()`).then(console.log);
  try {
    await t.send("Page.navigate", { url: `http://localhost:${t.httpPort}/?home&mute` }); await sleep(1200);
    await t.ev("(localStorage.setItem('puzzledesk.coached', '1'), localStorage.setItem('puzzledesk.edgesHint', '1'), 1)");   // no coach hand over the shots
    await t.open("?n=100&seed=7&img=pack/cafe/storefront&new"); await sleep(600);
    await click("#orgEdges"); await sleep(900); await click("#orgColours"); await sleep(900);
    await t.ev("pd.scene.fit(false), 1"); await sleep(300);
    await shot("1-all-shown"); await log("all shown");
    if (mobile) { await t.tap("#moreBtn"); await sleep(350); await shot("more"); await t.ev("pd.ui.closeMenus(), 1"); await sleep(200); }
    else if (after) await t.send("Page.captureScreenshot", { format: "png" }).then((r) => writeFileSync(`${out}/${mode}-${tag}-rail.png`, Buffer.from(r.result.data, "base64")));
    await settings("en");
    if (after) {
      // some hidden: Colours off in Settings (its pieces come out onto the table as one block)
      await t.tap("#settingsBtn"); await sleep(300); await click('#settings [data-tab="puzzle"]'); await sleep(200);
      await click("#trayColours"); await sleep(200); await click("#settingsClose"); await sleep(1400);
      await shot("2-colours-hidden"); await log("colours hidden");
      // all hidden with the quick button, then shown again: the trays the player had come back and take their pieces back
      await t.tap("#traysBtn"); await sleep(1400);
      await shot("3-all-hidden"); await log("all hidden");
      if (mobile) { await t.tap("#moreBtn"); await sleep(350); await shot("more-hidden"); await t.ev("pd.ui.closeMenus(), 1"); await sleep(200); }
      await t.tap("#traysBtn"); await sleep(1400);
      await shot("4-shown-again"); await log("shown again (Edges + Extras)");
      await t.tap("#settingsBtn"); await sleep(300); await click('#settings [data-tab="puzzle"]'); await sleep(200);
      await click("#trayColours"); await sleep(200); await click("#settingsClose"); await sleep(1400);
      await shot("5-colours-back"); await log("Colours back on");
      // a new puzzle while every tray is off: the pieces ring the box alone, the box gets the room
      await t.tap("#traysBtn"); await sleep(900);
      await t.open("?n=100&seed=7&img=pack/cafe/storefront&new"); await sleep(600);
      await shot("6-new-puzzle-no-trays"); await log("new puzzle, trays off");
      await t.tap("#traysBtn"); await sleep(1400);
      await shot("7-new-puzzle-trays-on"); await log("new puzzle, trays back on");
      await t.ev("(localStorage.setItem('puzzledesk.lang', 'id'), 1)"); await t.send("Page.reload"); await sleep(500); await t.ready(); await sleep(500);
      await settings("id");
      await shot("8-play-id");
    }
    console.log(tag, mode, JSON.stringify({ errors: t.errors }));
  } catch (e) { console.log(tag, mode, "crash", e.message, JSON.stringify(t.errors)); }
  finally { t.close(); }
}
