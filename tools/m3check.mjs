// M3 headless check: packs + unlock, gallery, "play this game" link, own photo (no upload), phone tray drawer.
// node tools/m3check.mjs <W>x<H> <outDir> [--mobile] --photo=<jpg>
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith("--")), pos = args.filter((a) => !a.startsWith("--"));
const flag = (n) => flags.find((f) => f.startsWith(`--${n}`))?.split("=")[1] ?? flags.includes(`--${n}`);
const [size = "1280x800", out = "report/m3"] = pos;
const [width, height] = size.split("x").map(Number);
const mobile = !!flag("mobile"), tag = mobile ? "phone" : "desktop";
mkdirSync(out, { recursive: true });
const checks = {};
const check = (name, ok, detail = "") => { checks[name] = ok ? "ok" : `FAIL ${detail}`; };
const t = await launch({ width, height, mobile });
const shot = (name) => t.shot(join(out, `${tag}-${name}.png`));
const pick = async (ref, n) => {
  await t.tap("#new");
  await sleep(600);
  await t.tap(`.tile[data-ref="${ref}"]`);
  await t.ev(`document.getElementById('count').value = '${n}'`);
  await t.tap("#start");
  await sleep(300);
  await t.ready();
};
try {
  await t.open("?n=12&seed=3&new");
  if (mobile) {
    check("phone: trays start closed in a drawer", (await t.ev("!pd.scene.traysOpen && !document.getElementById('traysBtn').hidden")));
    await shot("0-drawer-closed");
    await t.tap("#traysBtn");
    await sleep(1100);
    check("phone: Trays button opens the drawer", await t.ev("pd.scene.traysOpen && pd.scene.trayArt[0].visible"));
    await shot("0-drawer-open");
    await t.tap("#traysBtn");
    await sleep(1100);
    await t.tap("#edges");
    await sleep(1100);
    check("phone: Edges to tray opens the drawer", (await t.ev("pd.scene.traysOpen && pd.state().trays[0]")) > 0);
    await t.tap("#traysBtn");
    await sleep(1100);
    check("phone: closing hides the filed pieces", await t.ev("pd.scene.trays[0].list.every((i) => !pd.scene.sprites[i].visible)"));
    await t.tap("#traysBtn");
    await sleep(1100);
  } else {
    check("desktop: trays always shown, no drawer button", await t.ev("pd.scene.traysOpen && document.getElementById('traysBtn').hidden"));
  }

  // picker: games pack locked before any finished puzzle
  await t.tap("#new");
  await sleep(800);
  check("picker lists packs", (await t.ev("document.querySelectorAll('.tile').length")) === 20);
  check("games pack locked at start", await t.ev("[...document.querySelectorAll('.tile[data-ref^=\"pack/games\"]')].every((b) => b.disabled)"));
  await shot("1-picker-locked");
  await t.tap("#pickClose");

  // finish Night sky (12) -> gallery 1, games pack unlocks
  await pick("pack/cafe/night-cafe", 12);
  check("picked image is used", (await t.ev("document.getElementById('info').textContent")).startsWith("Night café"));
  check("solve Night sky", await t.solve());
  await shot("2-night-done");
  check("finished puzzle goes to the gallery", (await t.ev("pd.lib.gallery().then((g) => g.length)")) === 1);
  await t.tap("#again");
  await sleep(800);
  check("games pack unlocked after 1 finished", await t.ev("[...document.querySelectorAll('.tile[data-ref^=\"pack/games\"]')].every((b) => !b.disabled)"));
  await shot("3-picker-unlocked");
  await t.tap("#pickClose");

  // a game picture: finish card links to the game
  await pick("pack/games/cake-tower", 12);
  check("solve Cake Tower", await t.solve());
  await sleep(500);
  const link = await t.ev("(() => { const a = document.querySelector('#doneGame a'); return a && [a.textContent, a.href, a.target, a.rel]; })()");
  check("finish card: Play Cake Tower link", link?.[0] === "Play Cake Tower" && link[1] === "https://gianneangely.itch.io/cake-tower" && link[2] === "_blank", JSON.stringify(link));
  await shot("4-cake-done");
  await pick("pack/games/scaredy-bat", 12);
  check("solve Scaredy Bat", await t.solve());
  await sleep(500);
  check("unreleased game: coming soon, no link", await t.ev("!document.querySelector('#doneGame a') && document.getElementById('doneGame').textContent.includes('coming soon')"));

  // gallery
  await t.tap("#galleryBtn");
  await sleep(500);
  check("gallery shows 3 finished puzzles", (await t.ev("document.querySelectorAll('#galList figure').length")) === 3);
  check("gallery game link", await t.ev("[...document.querySelectorAll('#galList a.game')].some((a) => a.href.includes('cake-tower'))"));
  await shot("5-gallery");
  await t.tap("#galClose");

  // own photo: file input, nothing leaves the browser
  await t.tap("#new");
  await sleep(500);
  const doc = await t.send("DOM.getDocument");
  const node = await t.send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "#photoFile" });
  const reqStart = t.requests.length;
  await t.send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [resolve(flag("photo"))] });
  await sleep(1200);
  check("photo tile appears and is selected", await t.ev("!!document.querySelector('.tile.sel[data-ref^=\"photo/\"]')"));
  await shot("6-picker-photo");
  await t.ev("document.getElementById('count').value = '24'");
  await t.tap("#start");
  await sleep(300);
  await t.ready();
  check("photo puzzle starts", (await t.ev("document.getElementById('info').textContent")).startsWith("Your photo"));
  check("portrait photo keeps its shape", await t.ev("pd.scene.puz.H > pd.scene.puz.W"), JSON.stringify(await t.ev("[pd.scene.puz.W, pd.scene.puz.H]")));
  await shot("7-photo-start");
  const net = t.requests.slice(reqStart).filter((r) => !r.url.startsWith(t.url("")) && !r.url.startsWith("blob:") && !r.url.startsWith("data:"));
  const posts = t.requests.slice(reqStart).filter((r) => r.method !== "GET");
  check("photo: no request leaves localhost, no POST/PUT", net.length === 0 && posts.length === 0, JSON.stringify([...net, ...posts].slice(0, 3)));
  // drag one piece then reload: the photo puzzle resumes
  await t.drag(await t.ev("pd.at(5)"), await t.ev(`(() => { const s = pd.scene, p = s.toScreen(s.puz.W * 0.4, s.puz.H * 0.4); return [p.x / pd.DPR, p.y / pd.DPR]; })()`));
  await sleep(700);
  await t.send("Page.reload");
  await sleep(300);
  await t.ready();
  check("photo puzzle resumes after reload", (await t.ev("pd.state().resumed")) && (await t.ev("pd.scene.item.ref.startsWith('photo/')")));
} finally {
  t.close();
}
console.log(JSON.stringify({ size, mobile, checks, errors: t.errors }, null, 1));
