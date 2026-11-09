// Pieceful: cut a picture into jigsaw pieces; drag, snap, groups, a frame the pieces lock into, organize, preview, save, gallery.
// Layout and play follow tanggle.io (plain table, outlined frame, pieces in a ring around it, one floating toolbar),
// drawn in Pieceful's own pastel pencil style.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "./board.js";
import * as store from "./store.js";
import * as lib from "./library.js";
import { audio, renderPreview, TRACKS } from "./audio.js";
import { boxSize, drawBox, drawLid } from "./box.js";
import { coop } from "./coop.js";

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TOUCH = matchMedia("(pointer: coarse)").matches;
const MIN_N = 12, MAX_N = 1000, PHONE_MAX = 200;
const OS_REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
let REDUCED = OS_REDUCED;   // OS setting or the player's "Reduce motion" box (set in ui.init)
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const LONG = TOUCH ? 1400 : 2048;   // picture long side: keeps the atlas under 4096 (2400 on phones)
const DEFAULT_REF = "pack/cafe/storefront";
const R1 = (v) => Math.round(v * 10) / 10;   // time-lapse positions, 0.1 px
const clampN = (n) => Math.max(MIN_N, Math.min(MAX_N, Math.round(Number(n) || 48)));

function makePuzzle(count, seed, img) {
  const W = img.width, H = img.height, L = Math.max(W, H);
  const { cols, rows } = gridFor(count, W, H);
  const puz = cut(W, H, cols, rows, seed);
  const s = Math.min(puz.cw, puz.ch);
  const sw = Math.ceil(puz.cw + puz.pad * 2), sh = Math.ceil(puz.ch + puz.pad * 2);
  const atlas = document.createElement("canvas");
  atlas.width = cols * sw; atlas.height = rows * sh;
  const g = atlas.getContext("2d");
  // soft drop shadows at half resolution (a quarter of the memory); sprites draw them at 2x
  const shadow = document.createElement("canvas");
  shadow.width = Math.ceil(atlas.width / 2); shadow.height = Math.ceil(atlas.height / 2);
  const sg = shadow.getContext("2d"), FAR = 20000;
  sg.shadowColor = "rgba(45,25,10,1)"; sg.shadowBlur = Math.max(2, s * 0.05); sg.shadowOffsetX = FAR;
  const d = Math.min(6, Math.max(1, s * 0.025));   // bevel depth: thin cardboard emboss, capped so big pieces stay crisp
  g.lineJoin = "round";
  for (const p of puz.pieces) {
    const ax = p.col * sw, ay = p.row * sh, ox = p.x - puz.pad, oy = p.y - puz.pad;
    const path = new Path2D(); trace(path, p.outline, ox, oy);
    g.save(); g.translate(ax, ay);
    g.save(); g.clip(path); g.drawImage(img, -ox, -oy);
    for (const [k, w, a] of [[1, 4, 0.1], [1, 2, 0.36]]) {
      g.save(); g.translate(d * k, d * k); g.lineWidth = d * w; g.strokeStyle = `rgba(255,255,255,${a + 0.05})`; g.stroke(path); g.restore();
      g.save(); g.translate(-d * k, -d * k); g.lineWidth = d * w; g.strokeStyle = `rgba(70,40,15,${a})`; g.stroke(path); g.restore();
    }
    g.restore();
    g.lineWidth = Math.max(1, s * 0.012); g.strokeStyle = "rgba(80,50,25,0.45)"; g.stroke(path);   // crisp cut line
    g.restore();
    sg.setTransform(0.5, 0, 0, 0.5, ax / 2 - FAR, ay / 2);   // drawn far left; only its shadow lands in the slot
    sg.fill(path);
    p.frame = { x: ax, y: ay, w: sw, h: sh };
    p.path = new Path2D(); trace(p.path, p.outline, p.x, p.y);   // cell-local, for hit tests
  }
  return { ...puz, W, H, L, img, atlas, shadow, seed, count, ...boxSize(W, H) };
}

// ---- table layout: an even lattice of slots in rings around the frame (like tanggle's starting layout) ----
// The lattice is stretched a little so the first ring sits the same gap away on every side of the frame.
function lattice(puz) {
  const { W, H, cw, ch, pad } = puz, gap = pad * 0.9 + puz.rim + puz.peek;
  const mx = Math.max(1, Math.round((W + 2 * gap + cw) / (cw + pad * 1.5))), my = Math.max(1, Math.round((H + 2 * gap + ch) / (ch + pad * 1.5)));
  const sx = (W + 2 * gap + cw) / mx, sy = (H + 2 * gap + ch) / my;
  // cell (j, i): top-left at (-gap - cw + j * sx, -gap - ch + i * sy); j in 1..mx-1 and i in 1..my-1 is over the frame
  return { mx, my, sx, sy, at: (j, i) => [-gap - cw + j * sx, -gap - ch + i * sy] };
}
// `n` slots in bands around the frame: rows above and below (full table width) and columns left and right (frame height).
// The band sizes are picked so the table takes the screen's shape (`aspect` = width / height); every row gets its share
// of pieces, spaced evenly along it, so the ring looks even on all four sides with no empty band.
function ringSlots(puz, n, aspect) {
  const { W, H, cw, ch, pad } = puz, sx = cw + pad * 1.5, sy = ch + pad * 1.5, g = pad * 0.9 + puz.rim, gt = g + puz.peek;   // clear of the box (and the lid standing behind it, on top)
  let best = null;
  for (let ka = 1; ka <= 40; ka++) for (let kb = 1; kb <= 40; kb++) {
    const w = W + 2 * (g + kb * sx), h = H + 2 * (g + ka * sy) + puz.peek;
    const perRow = Math.floor((w + pad * 1.5) / sx), perCol = Math.floor((H + pad * 1.5) / sy), cap = 2 * ka * perRow + 2 * kb * perCol;
    if (cap < n) continue;
    const score = Math.abs(Math.log(w / h / aspect)) + ((cap - n) / Math.max(n, 8)) * (aspect < 1 ? 0.3 : 0.8);   // tall phones: fill the height, rows a bit looser
    if (!best || score < best.score) best = { ka, kb, w, perRow, perCol, cap, score };
  }
  const { kb, w, perRow, perCol } = best;
  const out = [], x0 = -g - kb * sx + pad * 0.25, rowLen = w - pad * 0.5;
  // 1) columns left and right of the frame, filled first, pieces spaced evenly along the frame's height
  const sideCap = 2 * kb * perCol, side = Math.min(n, sideCap), cols = [];
  for (let c = 0; c < kb; c++) cols.push(-g - (c + 1) * sx + pad * 0.75, W + g + c * sx + pad * 0.75);
  cols.forEach((x, k) => {
    const m = Math.floor(side / cols.length) + (k < side % cols.length ? 1 : 0);
    for (let q = 0; q < m; q++) out.push([x, ((q + 0.5) * H) / m - ch / 2]);
  });
  // 2) full rows above and below (inner first, top and bottom in turn); a partial rest is split over the two
  //    outermost rows and centred, so the frame stays in the middle
  let rest = n - side;
  const rows = [];
  let full = Math.floor(rest / perRow);
  if (full % 2 === 1) full--;   // an odd full row would sit on top only: it is split over top and bottom instead
  let k = 0;
  for (; k < full; k++) rows.push([k, perRow]);
  rest -= full * perRow;
  if (rest > 0) {
    if (k % 2 === 0) { const a = Math.ceil(rest / 2); rows.push([k, a]); if (rest - a) rows.push([k + 1, rest - a]); }
    else rows.push([k, rest]);   // the bottom row of the pair that is still missing
  }
  // on a tall screen the rows spread out a little (same gap everywhere, at most 1.7x) so the table fills the height
  const depth = Math.max(1, ...rows.map(([r]) => Math.floor(r / 2) + 1)), want = w / aspect;
  const ry = Math.min(sy * 1.7, Math.max(sy, (want - H - 2 * g) / (2 * depth)));
  const rowY = (r) => (r % 2 === 0 ? -gt - (Math.floor(r / 2) + 1) * ry + pad * 0.75 : H + g + Math.floor(r / 2) * ry + pad * 0.75 + (ry - sy));
  for (const [r, m] of rows) {
    const len = m === perRow ? rowLen : m * sx, xs = x0 + (rowLen - len) / 2, y = rowY(r);
    for (let q = 0; q < m; q++) out.push([xs + ((q + 0.5) * len) / m - cw / 2, y]);
  }
  return out;
}
// slots in the zones the player picked (3 x 3 around and over the frame: 0 = NW ... 4 = centre ... 8 = SE)
function zoneSlots(puz, zones, n) {
  const L = lattice(puz), { mx, my } = L, out = [];
  for (let r = 1; out.length < n && r <= 60; r++) {
    out.length = 0;
    for (let j = 1 - r; j <= mx + r - 1; j++) for (let i = 1 - r; i <= my + r - 1; i++) {
      const zx = j <= 0 ? 0 : j >= mx ? 2 : 1, zy = i <= 0 ? 0 : i >= my ? 2 : 1;
      if (!zones.has(zy * 3 + zx)) continue;
      const [x, y] = L.at(j, i);
      out.push({ x, y, c: Math.max(j <= 0 ? 1 - j : j >= mx ? j - mx + 1 : 0, i <= 0 ? 1 - i : i >= my ? i - my + 1 : 0) });
    }
  }
  out.sort((a, b) => a.c - b.c || a.y - b.y || a.x - b.x);
  return out.slice(0, n).map((q) => [q.x, q.y]);
}
const shuffle = (a, r = Math.random) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isEdge = (b, i) => { const c = i % b.cols, r = (i / b.cols) | 0; return c === 0 || r === 0 || c === b.cols - 1 || r === b.rows - 1; };

class Desk extends Phaser.Scene {
  constructor() { super("desk"); }

  init(data) {
    this.saved = data.save ?? null;
    this.item = data.item; this.picture = data.picture;
    this.count = this.saved?.count ?? data.count ?? Number(params.get("n") ?? 48);
    this.seed = this.saved?.seed ?? data.seed ?? Number(params.get("seed") ?? (Date.now() % 1e9));
    // options from "New puzzle": hard mode (pieces start turned), mystery (no preview), the crop of the picture
    this.hard = this.saved?.hard ?? data.hard ?? params.has("hard");
    this.mystery = this.saved?.mystery ?? data.mystery ?? false;
    this.crop = this.saved?.crop ?? data.crop ?? null;
    this.announce = !!data.announce;
  }

  create() {
    const cam = this.cameras.main;
    const puz = (this.puz = makePuzzle(this.count, this.seed, this.picture));
    let b;
    if (this.saved) b = this.board = load(this.saved.board, puz.cw, puz.ch);
    else {
      b = this.board = createBoard(puz.cols, puz.rows, puz.cw, puz.ch);
      const slots = ringSlots(puz, puz.pieces.length, this.aspect());
      const order = shuffle(puz.pieces.map((p) => p.i), rng(this.seed ^ 0x9e37));
      order.forEach((i, k) => { b.x[i] = slots[k][0]; b.y[i] = slots[k][1]; });
    }

    // hard mode: each piece starts turned 0/90/180/270 degrees; double-click / double-tap turns it
    this.rot = new Uint8Array(puz.pieces.length);
    if (this.saved?.rot) this.rot.set(this.saved.rot);
    else if (this.hard) { const r = rng(this.seed ^ 0x51ed); for (let i = 0; i < this.rot.length; i++) this.rot[i] = Math.floor(r() * 4); }

    for (const key of ["atlas", "shadow", "picture", "box", "lid"]) if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.addCanvas("atlas", puz.atlas), stex = this.textures.addCanvas("shadow", puz.shadow);
    for (const p of puz.pieces) {
      tex.add(p.i, 0, p.frame.x, p.frame.y, p.frame.w, p.frame.h);
      stex.add(p.i, 0, Math.floor(p.frame.x / 2), Math.floor(p.frame.y / 2), Math.floor(p.frame.w / 2), Math.floor(p.frame.h / 2));
    }
    this.textures.addCanvas("picture", puz.img);
    if (!this.textures.exists("spark")) this.textures.addCanvas("spark", sparkDot());

    // the wooden box the picture is built in, its lid (with the picture) tucked under it at the top left
    const kk = Math.min(1, 1500 / puz.L), bx = drawBox(puz.W, puz.H, kk), lid = drawLid(puz.W, puz.H, kk, this.mystery ? null : puz.img);
    this.textures.addCanvas("lid", lid.canvas); this.textures.addCanvas("box", bx.canvas);
    // the lid stands behind the box, so the top of the picture shows above it (tap it to peek)
    this.lidImg = this.add.image(puz.W / 2, puz.H / 2 - puz.peek, "lid").setScale(lid.scale * 0.97).setDepth(-3e6);
    this.add.image(bx.x, bx.y, "box").setOrigin(0).setScale(bx.scale).setDepth(-2e6);
    this.shadowLayer = this.add.layer();
    this.pieceLayer = this.add.layer();
    this.shadows = []; this.sprites = [];
    for (const p of puz.pieces) {
      this.shadows.push(this.shadowLayer.add(this.add.image(0, 0, "shadow", p.i).setOrigin(0).setScale(2).setAlpha(SHADOW_A)));
      this.sprites.push(this.pieceLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0)));
    }
    // see-through picture in the frame while the preview is held (Space / long press on Preview)
    this.ghost = this.add.image(0, 0, "picture").setOrigin(0).setAlpha(0).setDepth(1e9);
    const ps = Math.min(puz.cw, puz.ch);
    this.sparks = this.add.particles(0, 0, "spark", { emitting: false, lifespan: 520, speed: { min: ps * 0.6, max: ps * 1.6 }, scale: { start: (ps * 0.22) / 64, end: 0 },
      alpha: { start: 0.95, end: 0 }, blendMode: "ADD" }).setDepth(1e9 + 2);
    this.lift = null;
    this.top = 0;
    // stacking order: pieces in the frame lowest, then big groups, loose pieces on top
    const roots = [...new Set(puz.pieces.map((p) => find(b, p.i)))].sort((a, c) => (this.locked(c) - this.locked(a)) || group(b, c).length - group(b, a).length);
    for (const g of roots) this.raise(g);
    this.setDesk(ui.desk());
    this.shadowLayer.setVisible(ui.opts.shadows);
    this.fit(false);
    this.syncAll();

    this.drag = null; this.pan = null; this.pinch = null;
    this.input.addPointer(1);
    this.input.mouse?.disableContextMenu();
    this.pocket = [];
    this.input.on("pointerdown", (p) => this.down(p));
    this.input.on("pointermove", (p) => { const w = this.toWorld(p.x, p.y); coop.cursor(w.x, w.y); this.move(p); });
    this.input.on("pointerup", (p) => this.up(p));
    this.input.on("pointerupoutside", (p) => this.up(p));
    this.input.on("wheel", (p, _o, _dx, dy) => this.zoomAt(p.x, p.y, Math.exp(-dy * 0.0015)));
    this.scale.on("resize", () => this.fit(false));

    // play clock: pauses while the tab is hidden; survives reloads through the save
    // IndexedDB may not finish while the page closes, so the clock is also kept in localStorage
    const kept = JSON.parse(pref("clock") ?? "null");
    this.clock = { base: Math.max(this.saved?.elapsed ?? 0, kept?.seed === this.seed && this.saved ? kept.ms : 0), since: 0 };
    this.started = this.clock.base > 0;
    if (this.started) this.clock.since = performance.now();
    this.finished = 0;
    // time-lapse recording: start positions + every drop / organize move (replayed on the finish screen)
    this.rec = this.saved ? this.saved.rec ?? null : { start: [...b.x].flatMap((x, i) => [R1(x), R1(b.y[i])]), rot0: [...this.rot], ev: [] };
    this.stats = { moves: 0, streak: 0, best: 0, ...(this.saved?.stats ?? {}) };
    this.glows = new Map();
    this.glowPulse = { a: 1 };
    this.tweens.add({ targets: this.glowPulse, a: 0.35, duration: 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut",
      onUpdate: () => { for (const fx of this.glows.values()) if (fx.outerStrength !== undefined) fx.outerStrength = 2 + 5 * this.glowPulse.a; } });
    this.forceGlow = false;
    ui.newPuzzle(this);
    this.updateGlow();
    if (!this.saved) this.saveSoon();
    if (this.announce) setTimeout(() => coop.puzzleChanged(), 200);   // a new puzzle at a shared table: everyone gets it
  }

  // a piece is "in the frame" (locked, like tanggle) when it sits exactly on its spot in the picture
  locked(i) { const b = this.board; return !this.rot?.[i] && Math.abs(b.x[i] - (i % b.cols) * b.cw) < 0.5 && Math.abs(b.y[i] - ((i / b.cols) | 0) * b.ch) < 0.5; }
  lockedGroup(i) { return group(this.board, i).some((k) => this.locked(k)); }

  // ---- table colour + frame outline ----
  setDesk(d) {
    this.dark = lum(d.color) < 0.45;
    document.documentElement.style.setProperty("--desk", d.color);   // the canvas is see-through: the table is the page (texture + light in CSS)
    document.documentElement.classList.toggle("dark-desk", this.dark);
    this.drawFrame();
  }
  drawFrame() {}   // the frame is the wooden box now (drawn once in create)

  // ---- camera ----
  // UI that floats over the table (toolbar, docks, progress) marks the screen edge it sits on with data-edge;
  // the view is fitted inside what is left (device px)
  insets() {
    const o = { top: 0, bottom: 0, left: 0, right: 0 };
    for (const e of document.querySelectorAll("[data-edge]")) {
      if (!e.offsetParent && getComputedStyle(e).position !== "fixed") continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(e).display === "none") continue;
      const k = e.dataset.edge === "hud" ? (innerWidth <= 700 ? "top" : null) : e.dataset.edge;
      if (k === "top") o.top = Math.max(o.top, r.bottom);
      if (k === "bottom") o.bottom = Math.max(o.bottom, innerHeight - r.top);
      if (k === "left") o.left = Math.max(o.left, r.right);
      if (k === "right") o.right = Math.max(o.right, innerWidth - r.left);
    }
    for (const k in o) o[k] = (o[k] + (o[k] ? 18 : 10)) * DPR;
    return o;
  }
  hudH() { return this.insets().top; }
  aspect() { const cam = this.cameras.main, n = this.insets(); return Math.max(1, cam.width - n.left - n.right) / Math.max(1, cam.height - n.top - n.bottom); }
  // everything on the table: the frame and every piece
  tableRect() {
    const { W, H, cw, ch, pad } = this.puz, b = this.board;
    const { rim, peek } = this.puz;
    let x0 = -rim, y0 = -rim - peek, x1 = W + rim, y1 = H + rim;   // the box and the lid standing behind it
    for (let i = 0; i < b.x.length; i++) { x0 = Math.min(x0, b.x[i]); y0 = Math.min(y0, b.y[i]); x1 = Math.max(x1, b.x[i] + cw); y1 = Math.max(y1, b.y[i] + ch); }
    return { x0: x0 - pad * 1.2, y0: y0 - pad * 1.2, x1: x1 + pad * 1.2, y1: y1 + pad * 1.2 };
  }
  fitZoom(rect = this.tableRect(), below = 0) {
    const cam = this.cameras.main, n = this.insets();
    return Math.min((cam.width - n.left - n.right) / (rect.x1 - rect.x0), (cam.height - n.top - Math.max(n.bottom, below * DPR)) / (rect.y1 - rect.y0));
  }
  zoomRange() { const f = this.fitZoom(); return [f * 0.5, Math.max(f * 2.5, (260 * DPR) / this.puz.cw)]; }
  // `below`: screen px kept free at the bottom (the finish card), so the picture sits above it
  fit(animate, rect = this.tableRect(), below = 0) {
    const cam = this.cameras.main, n = this.insets(), bot = Math.max(n.bottom, below * DPR), z = this.fitZoom(rect, below);
    this.stopGlide();
    const cx = (rect.x0 + rect.x1) / 2 - (n.left - n.right) / (2 * z), cy = (rect.y0 + rect.y1) / 2 - (n.top - bot) / (2 * z);
    if (!animate || REDUCED) { cam.setZoom(z); cam.centerOn(cx, cy); this.syncAll(); return; }
    this.tweens.add({ targets: cam, zoom: z, scrollX: cx - cam.width / 2, scrollY: cy - cam.height / 2, duration: 700, ease: "Sine.easeInOut" });
  }
  toWorld(sx, sy) {
    const cam = this.cameras.main;
    return { x: cam.scrollX + cam.width / 2 + (sx - cam.width / 2) / cam.zoom, y: cam.scrollY + cam.height / 2 + (sy - cam.height / 2) / cam.zoom };
  }
  toScreen(wx, wy) {
    const cam = this.cameras.main;
    return { x: (wx - cam.scrollX - cam.width / 2) * cam.zoom + cam.width / 2, y: (wy - cam.scrollY - cam.height / 2) * cam.zoom + cam.height / 2 };
  }
  zoomAt(sx, sy, factor, z0) {
    const cam = this.cameras.main, [lo, hi] = this.zoomRange();
    const before = this.toWorld(sx, sy);
    cam.zoom = Phaser.Math.Clamp((z0 ?? cam.zoom) * factor, lo, hi);
    const after = this.toWorld(sx, sy);
    cam.scrollX += before.x - after.x; cam.scrollY += before.y - after.y;
  }

  // ---- pieces ----
  // A lifted group draws a little bigger around the pointer, with a larger, softer shadow (this.lift.k = scale, .h = height 0..1).
  sync(i) {
    const { pad } = this.puz, z = this.cameras.main.zoom, b = this.board;
    for (const m of group(b, i)) {
      const L = this.lift?.set.has(m) ? this.lift : null, k = L ? L.k : 1, h = L ? L.h : 0;
      const off = ((3 + 11 * h) * DPR) / z;
      let x = b.x[m] - pad, y = b.y[m] - pad;
      if (L) { x = L.ax + (x - L.ax) * k; y = L.ay + (y - L.ay) * k; }
      const hx = (this.puz.cw / 2 + pad) * k, hy = (this.puz.ch / 2 + pad) * k, ang = this.rotAngle(m);   // turned around the cell centre
      this.sprites[m].setOrigin(0.5).setPosition(x + hx, y + hy).setScale(k).setAngle(ang);
      this.shadows[m].setOrigin(0.5).setPosition(x + hx + off * 0.5, y + hy + off).setScale(2 * k * (1 + 0.03 * h)).setAngle(ang).setAlpha(this.finished ? 0.12 : SHADOW_A - 0.12 * h);
    }
  }
  rotAngle(i) { return this.turning?.i === i ? this.turning.a : this.rot[i] * 90; }
  // hard mode: turn a loose piece a quarter clockwise
  turn(i) {
    if (group(this.board, i).length > 1 || this.lockedGroup(i)) return;
    const from = this.rot[i] * 90;
    this.rot[i] = (this.rot[i] + 1) % 4;
    this.rec?.ev.push(["r", i, this.rot[i]]);
    coop.send("turn", { i, r: this.rot[i] });
    audio.play("pick");
    if (REDUCED) { this.sync(i); this.saveSoon(); return; }
    this.turning = { i, a: from };
    this.tweens.add({ targets: this.turning, a: from + 90, duration: 160, ease: "Back.easeOut", onUpdate: () => this.sync(i),
      onComplete: () => { this.turning = null; this.sync(i); } });
    this.saveSoon();
  }
  endLift() {
    const L = this.lift;
    if (!L) return;
    this.tweens.killTweensOf(L);
    this.lift = null;
    this.sync(L.i);
  }
  liftTo(k, h, ms, ease = "Sine.easeOut", then) {
    const L = this.lift;
    if (!L) return;
    this.tweens.killTweensOf(L);
    this.tweens.add({ targets: L, k, h, duration: REDUCED ? 0 : ms, ease, onUpdate: () => this.sync(L.i),
      onComplete: () => { if (then) then(); else if (this.lift === L && L.k === 1 && L.h === 0) { this.lift = null; this.sync(L.i); } } });
  }
  syncAll() {
    const seen = new Set();
    for (let i = 0; i < this.sprites.length; i++) { const g = find(this.board, i); if (!seen.has(g)) { seen.add(g); this.sync(i); } }
    this.shadowZoom = this.cameras.main.zoom;
    this.drawFrame();
  }
  hit(wx, wy) {
    const { pad, cw, ch, pieces } = this.puz, b = this.board, ctx = hitCtx;
    let best = -1, bestDepth = -1;
    for (let i = 0; i < pieces.length; i++) {
      if (this.pocket?.includes(i)) continue;
      let lx = wx - b.x[i], ly = wy - b.y[i];
      const r = this.rot[i];
      if (r) {   // turn the point back around the cell centre
        const dx = lx - cw / 2, dy = ly - ch / 2;
        [lx, ly] = r === 1 ? [dy, -dx] : r === 2 ? [-dx, -dy] : [-dy, dx];
        lx += cw / 2; ly += ch / 2;
      }
      const m = Math.max(cw, ch) - Math.min(cw, ch);
      if (lx < -pad - m || ly < -pad - m || lx > cw + pad + m || ly > ch + pad + m) continue;
      const d = this.sprites[i].depth;
      if (d >= bestDepth && ctx.isPointInPath(pieces[i].path, lx, ly)) { best = i; bestDepth = d; }
    }
    return best;
  }
  raise(i) {
    for (const k of group(this.board, i)) { this.sprites[k].setDepth(++this.top); this.shadows[k].setDepth(this.top); }
  }

  // ---- co-op: moves from other players ----
  remoteMove(i, x, y) {
    const b = this.board;
    if (this.finished || this.lockedGroup(i) || (this.drag && find(b, this.drag.i) === find(b, i)) || this.pocket.includes(i)) return;
    moveGroup(b, i, x - b.x[i], y - b.y[i]);
    if (!this.remoteUp?.has(find(b, i))) { (this.remoteUp ??= new Set()).add(find(b, i)); this.raise(i); }
    this.sync(i);
  }
  remoteDrop(i, x, y, tol) {
    const b = this.board;
    if (this.finished) return;
    if (this.drag && find(b, this.drag.i) === find(b, i)) this.drag = null;   // both held it: theirs wins
    this.remoteUp?.delete(find(b, i));
    if (!this.lockedGroup(i)) moveGroup(b, i, x - b.x[i], y - b.y[i]);
    this.settle(i, tol, false);
  }
  remotePlace(list) {   // organize / pocket: [i, x, y, ...]
    const b = this.board, ids = [], to = [];
    for (let q = 0; q < list.length; q += 3) { const i = list[q]; if (group(b, i).length === 1 && !this.locked(i)) { ids.push(i); to.push([list[q + 1], list[q + 2]]); } }
    if (ids.length) this.glide(ids, to, false);
  }
  remoteTurn(i, r) { this.rot[i] = r; this.sync(i); this.saveSoon(); }

  // ---- pocket (like tanggle's): right-click loose pieces to carry up to 5 along with the cursor ----
  pocketToggle(p) {
    const w = this.toWorld(p.x, p.y), i = this.hit(w.x, w.y);
    if (i < 0) { if (this.pocket.length) this.pocketDrop(w); return; }
    if (group(this.board, i).length > 1 || this.lockedGroup(i) || this.pocket.length >= POCKET_MAX) return;
    this.pocket.push(i);
    this.raise(i);
    audio.play("pick");
    this.pocketFollow(p);
  }
  pocketFollow(p) {
    const w = this.toWorld(p.x, p.y), { cw, ch } = this.puz, b = this.board, k = 0.42;
    this.pocket.forEach((i, n) => { b.x[i] = w.x + cw * (0.35 + n * k) - cw / 2; b.y[i] = w.y + ch * (0.35 + (n % 2) * 0.18) - ch / 2; this.sync(i); });
  }
  pocketDrop(w) {
    const { cw, ch, pad } = this.puz, b = this.board, list = this.pocket;
    this.pocket = [];
    list.forEach((i, n) => {
      b.x[i] = w.x - cw / 2 + (n - (list.length - 1) / 2) * (cw + pad * 1.2); b.y[i] = w.y - ch / 2;
      this.sync(i);
      this.rec?.ev.push(["s", [i, R1(b.x[i]), R1(b.y[i])]]);
    });
    coop.send("place", { list: list.flatMap((i) => [i, b.x[i], b.y[i]]) });
    audio.play("click");
    this.saveSoon();
  }

  // ---- organize (tanggle's Organization menu): loose pieces glide to neat slots ----
  loose() { const b = this.board; return this.puz.pieces.map((p) => p.i).filter((i) => group(b, i).length === 1 && !this.locked(i)); }
  glide(ids, slots, mine = true) {
    if (mine) coop.send("place", { list: ids.flatMap((i, k) => [i, slots[k][0], slots[k][1]]) });
    const b = this.board, from = ids.map((i) => [i, b.x[i], b.y[i]]);
    for (const i of ids) this.raise(i);
    this.rec?.ev.push(["s", ids.flatMap((i, k) => [i, R1(slots[k][0]), R1(slots[k][1])])]);
    const step = (t) => from.forEach(([i, x, y], k) => { b.x[i] = x + (slots[k][0] - x) * t; b.y[i] = y + (slots[k][1] - y) * t; this.sync(i); });
    if (REDUCED) { step(1); if (mine) this.fit(false); }
    else { const o = { t: 0 }; this.tweens.add({ targets: o, t: 1, duration: 480, ease: "Cubic.easeInOut", onUpdate: () => step(o.t), onComplete: () => { if (mine) this.fit(true); this.saveSoon(); } }); }
    audio.play("pick");
    this.saveSoon();
    return ids.length;
  }
  // "Organize pieces outside frame": nearest ring slots, each piece to the closest free one
  organize() {
    if (this.finished) return 0;
    const ids = this.loose(), slots = ringSlots(this.puz, ids.length, this.aspect()), b = this.board, used = new Set(), to = [];
    const cx = this.puz.W / 2, cy = this.puz.H / 2;
    ids.sort((i, j) => Math.hypot(b.x[i] - cx, b.y[i] - cy) - Math.hypot(b.x[j] - cx, b.y[j] - cy));
    for (const i of ids) {
      let best = -1, bd = Infinity;
      slots.forEach(([x, y], k) => { if (used.has(k)) return; const d = Math.hypot(x - b.x[i], y - b.y[i]); if (d < bd) { bd = d; best = k; } });
      used.add(best); to.push(slots[best]);
    }
    return this.glide(ids, to);
  }
  // "Shuffle pieces outside frame"
  shuffleOut() {
    if (this.finished) return 0;
    const ids = this.loose();
    return this.glide(ids, shuffle(ringSlots(this.puz, ids.length, this.aspect())));
  }
  // edge pieces take the ring closest to the frame, the rest go behind them
  edgesFirst() {
    if (this.finished) return 0;
    const b = this.board, ids = this.loose(), edges = ids.filter((i) => isEdge(b, i)), rest = ids.filter((i) => !isEdge(b, i));
    const { W, H, cw, ch } = this.puz, gap = ([x, y]) => Math.max(-x - cw, x - W, -y - ch, y - H);   // how far a slot is from the frame
    const slots = ringSlots(this.puz, ids.length, this.aspect()).sort((p, q) => gap(p) - gap(q));
    return this.glide([...edges, ...rest], [...shuffle(slots.slice(0, edges.length)), ...shuffle(slots.slice(edges.length))]);
  }
  // "Organize pieces by zones": every loose piece goes to the picked zones, in rows (or shuffled)
  toZones(zones, mix) {
    if (this.finished || !zones.size) return 0;
    const ids = this.loose(), slots = zoneSlots(this.puz, zones, ids.length);
    return this.glide(mix ? shuffle(ids) : ids.sort((a, c) => a - c), slots);
  }

  // ---- glow on the pieces that are not joined to the big group yet (near the end, or R) ----
  updateGlow() {
    const b = this.board, n = this.puz.pieces.length, want = new Set();
    if (!this.finished && (ui.opts.highlight || this.forceGlow)) {
      const roots = new Map();
      for (let i = 0; i < n; i++) { const r = find(b, i); roots.set(r, (roots.get(r) ?? 0) + 1); }
      let big = -1, bigN = 0;
      for (const [r, c] of roots) if (c > bigN) { big = r; bigN = c; }
      const loose = n - bigN, near = loose <= Math.max(3, Math.ceil(n * 0.12));
      if ((near || this.forceGlow) && loose > 0 && loose <= 150) for (let i = 0; i < n; i++) if (find(b, i) !== big) want.add(i);
    }
    for (const [i, fx] of this.glows) if (!want.has(i)) { this.sprites[i].preFX?.remove(fx); if (!this.sprites[i].preFX) this.sprites[i].clearTint(); this.glows.delete(i); }
    for (const i of want) if (!this.glows.has(i)) {
      const sp = this.sprites[i];
      if (sp.preFX) { sp.preFX.setPadding(4); this.glows.set(i, sp.preFX.addGlow(0xfff1b8, 5, 0, false, 0.1, 10)); }
      else { sp.setTint(0xfff1b8); this.glows.set(i, {}); }
    }
    return want.size;
  }

  // ---- input ----
  stopGlide() { this.glideTw?.remove(); this.glideTw = null; }
  down(p) {
    this.stopGlide();   // a new touch stops the table gliding
    if (this.finished) return;
    if (p.rightButtonDown()) { this.pocketToggle(p); return; }
    if (this.pocket.length && !p.wasTouch) {        // pocket: a left click on empty table puts the carried pieces down here
      const w0 = this.toWorld(p.x, p.y);
      if (this.hit(w0.x, w0.y) < 0) { this.pocketDrop(w0); return; }
    }
    if (this.drag?.sticky) {   // toggle mode: this tap puts the carried piece down here
      const w = this.toWorld(p.x, p.y), d = this.drag;
      moveGroup(this.board, d.i, w.x - d.x, w.y - d.y);
      d.x = w.x; d.y = w.y;
      this.sync(d.i);
      this.drop();
      return;
    }
    const ptrs = [this.input.pointer1, this.input.pointer2].filter((q) => q.isDown);
    if (ptrs.length === 2) {                        // second finger: pinch zoom instead of dragging
      if (this.drag) this.drop();
      this.pan = null;
      const [a, c] = ptrs, mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      this.pinch = { d0: Phaser.Math.Distance.Between(a.x, a.y, c.x, c.y), z0: this.cameras.main.zoom, world: this.toWorld(mid.x, mid.y) };
      return;
    }
    const w = this.toWorld(p.x, p.y), i = this.hit(w.x, w.y);
    if (i >= 0 && !this.lockedGroup(i)) {           // pieces in the frame stay put; dragging on them moves the table
      // finger drags: the piece rises above the fingertip (touch offset) so you can see where it goes
      const sticky = ui.opts.toggle;
      this.drag = { i, x: w.x, y: w.y, id: p.id, sticky, lift: p.wasTouch && !sticky ? window.pd.touchLift() * DPR / this.cameras.main.zoom : 0, lifted: 0,
        sx: p.x, sy: p.y, moved: 0 };
      this.raise(i);
      this.endLift();
      this.lift = { i, set: new Set(group(this.board, i)), k: 1, h: 0, ax: w.x, ay: w.y };
      this.liftTo(1.04, 1, 110);
      audio.play("pick");
      if (!this.started) { this.started = true; this.clock.since = performance.now(); }
    } else {
      this.pan = { x: p.x, y: p.y, sx: this.cameras.main.scrollX, sy: this.cameras.main.scrollY, id: p.id };
    }
  }
  move(p) {
    const cam = this.cameras.main;
    if (this.pinch) {
      const a = this.input.pointer1, c = this.input.pointer2;
      if (!a.isDown || !c.isDown) return;
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      const [lo, hi] = this.zoomRange();
      cam.zoom = Phaser.Math.Clamp(this.pinch.z0 * Phaser.Math.Distance.Between(a.x, a.y, c.x, c.y) / this.pinch.d0, lo, hi);
      const now = this.toWorld(mid.x, mid.y);
      cam.scrollX += this.pinch.world.x - now.x; cam.scrollY += this.pinch.world.y - now.y;
    } else if (this.drag && (p.id === this.drag.id || this.drag.sticky)) {
      const w = this.toWorld(p.x, p.y), d = this.drag;
      d.moved = Math.max(d.moved, Math.hypot(p.x - d.sx, p.y - d.sy) / DPR);
      if (d.moved < 6 && !d.sticky) return;   // a tap (or the first of a double tap): leave the piece where it is
      const up = d.lift - d.lifted;
      d.lifted = d.lift;
      moveGroup(this.board, d.i, w.x - d.x, w.y - d.y - up);
      d.x = w.x; d.y = w.y;
      if (this.lift) { this.lift.ax = w.x; this.lift.ay = w.y; }
      this.sync(d.i);
      coop.dragging(d.i, this.board.x[d.i], this.board.y[d.i]);
    } else if (this.pocket.length && !this.drag) this.pocketFollow(p);
    if (this.pan && p.id === this.pan.id && !this.pinch) {
      const nx = this.pan.sx - (p.x - this.pan.x) / cam.zoom, ny = this.pan.sy - (p.y - this.pan.y) / cam.zoom, now = performance.now(), dt = Math.max(1, now - (this.pan.t ?? now - 16));
      this.pan.vx = (nx - cam.scrollX) / dt; this.pan.vy = (ny - cam.scrollY) / dt; this.pan.t = now;
      cam.scrollX = nx; cam.scrollY = ny;
    }
  }
  up(p) {
    if (this.pinch) { if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinch = null; return; }
    if (this.drag && p.id === this.drag.id && !this.drag.sticky) this.drop();
    if (this.pan && p.id === this.pan.id && Math.hypot(p.x - this.pan.x, p.y - this.pan.y) < 6 * DPR) {   // a tap on the lid: peek at the picture
      const w = this.toWorld(p.x, p.y), L = this.lidImg, { W, H, rim } = this.puz;
      const lb = L.getBounds(), onLid = lb.contains(w.x, w.y), onBox = w.x > -rim && w.y > -rim && w.x < W + rim && w.y < H + rim;
      if (onLid && !onBox && !this.mystery) ui.setPreview($("preview").hidden);
    }
    if (this.pan && p.id === this.pan.id) {
      // touch: the table glides on and slows down (deceleration), like tanggle on a phone
      const { vx = 0, vy = 0, t = 0 } = this.pan, cam = this.cameras.main;
      this.pan = null;
      if (p.wasTouch && !REDUCED && performance.now() - t < 80 && Math.hypot(vx, vy) * cam.zoom > 0.25) {
        const o = { k: 1 };
        this.glideTw = this.tweens.add({ targets: o, k: 0, duration: 650, ease: "Quad.easeOut", onUpdate: () => { cam.scrollX += vx * 16 * o.k; cam.scrollY += vy * 16 * o.k; } });
      }
    }
  }
  drop() {
    const i = this.drag.i, b = this.board, s = Math.min(this.puz.cw, this.puz.ch), tapped = this.drag.moved < 6 && !this.drag.sticky;
    this.drag = null;
    if (tapped && this.hard) {   // hard mode: a double tap (double-click) turns the piece
      const now = performance.now(), dbl = this.lastTap?.i === i && now - this.lastTap.t < 380;
      this.lastTap = dbl ? null : { i, t: now };
      if (dbl) { this.liftTo(1, 0, 120); this.turn(i); return; }
    }
    const tol = Math.min(s * 0.3, (24 * DPR) / this.cameras.main.zoom);   // ~24 screen px, never more than 30% of a piece
    coop.send("drop", { i, x: b.x[i], y: b.y[i], tol });
    this.settle(i, tol, true);
  }
  // a piece (group) was put down at its current spot: snap to neighbours and into the box, with all the feedback.
  // `mine` = this player's move (counts for the stats); remote co-op moves come through here too
  settle(i, tol, mine) {
    const b = this.board, carried = group(b, i).length;   // the pieces that were put down (before they join anything)
    this.rec?.ev.push(["d", i, R1(b.x[i]), R1(b.y[i]), R1(tol)]);
    const fixed = (k) => this.locked(k), turned = (k) => this.rot[k] !== 0;
    let joined = snap(b, i, tol, fixed, turned);
    // into the frame: any piece of the group close to its spot in the picture pulls the group in and locks it
    let framed = false;
    if (!this.lockedGroup(i) && !turned(i)) for (const k of group(b, i)) {
      const dx = (k % b.cols) * b.cw - b.x[k], dy = ((k / b.cols) | 0) * b.ch - b.y[k];
      if (Math.hypot(dx, dy) <= tol) { moveGroup(b, i, dx, dy); joined += snap(b, i, tol, fixed, turned); break; }
    }
    framed = this.lockedGroup(i);   // only loose groups are dragged, so locked now = just went into the frame
    if (mine) { const st = this.stats; st.moves++; st.streak = joined || framed ? st.streak + 1 : 0; st.best = Math.max(st.best, st.streak); }
    if (framed && mine) coop.placed(carried);
    const L = this.lift, cx = b.x[i] + this.puz.cw / 2, cy = b.y[i] + this.puz.ch / 2;
    if (L) { L.ax = cx; L.ay = cy; }
    if (joined || framed) {
      if (this.lockedGroup(i)) { for (const k of group(b, i)) { this.sprites[k].setDepth(-1e6 + k); this.shadows[k].setDepth(-1e6 + k); } }   // framed pieces lie under the loose ones
      else this.raise(i);
      if (mine) this.liftTo(1, 0, 70, "Sine.easeIn", () => this.liftTo(1.03, 0.1, 80, "Sine.easeOut", () => this.liftTo(1, 0, 160, "Back.easeOut")));
      if (!REDUCED) {
        this.sparks.explode(joined >= 6 ? 16 : 9, cx, cy);
        // a soft warm glow blooms at the joint
        const ps = Math.min(this.puz.cw, this.puz.ch), glow = this.add.image(cx, cy, "spark").setDepth(1e9 + 1).setBlendMode("ADD").setTint(0xffe6b0).setAlpha(0.9).setScale((ps * 0.5) / 64);
        this.tweens.add({ targets: glow, scale: (ps * 2.4) / 64, alpha: 0, duration: 520, ease: "Cubic.easeOut", onComplete: () => glow.destroy() });
      }
      if (!done(b)) audio.play(joined >= Math.max(6, this.puz.pieces.length * 0.1) ? "chime" : "click");
      ui.progress(this); this.updateGlow();
    } else if (mine) this.liftTo(1, 0, 150);
    this.sync(i);
    window.pdEvents?.push({ t: mine ? "drop" : "remote-drop", i, joined, framed });
    if (done(b)) this.finish();
    this.saveSoon();
  }
  finish() {
    this.finished = performance.now();
    this.clock.base = this.elapsed(); this.clock.since = 0;
    const { W, H, pad } = this.puz, b = this.board;
    ui.progress(this);
    // assembled away from the frame: glide the whole picture into it
    const dx = -b.x[0], dy = -b.y[0];
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      const o = { t: 0, x: b.x[0], y: b.y[0] };
      this.tweens.add({ targets: o, t: 1, duration: REDUCED ? 0 : 600, ease: "Sine.easeInOut", onUpdate: () => { moveGroup(b, 0, o.x + dx * o.t - b.x[0], o.y + dy * o.t - b.y[0]); this.sync(0); }, onComplete: () => ui.progress(this) });
    }
    const m = 0.06;
    const { rim, peek } = this.puz;
    this.finishRect = { x0: -rim - pad, x1: W + rim + pad, y0: -rim - peek - pad, y1: H + rim + pad };
    this.updateGlow();
    this.tweens.add({ targets: this.shadows, alpha: 0.12, duration: 600 });
    audio.play("click");
    this.time.delayedCall(250, () => audio.play("finish"));
    // the seams soften into the whole picture (a hint of them stays, like a real puzzle)
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: this.ghost, alpha: GHOST_DONE, delay: REDUCED ? 0 : 500, duration: REDUCED ? 0 : 1100, ease: "Sine.easeInOut" });
    ui.finished(this, this.clock.base);
    this.fit(true, this.finishRect, ui.cardSpace());   // after the card is filled in, so it can be measured
    if (!REDUCED && ui.opts.confetti) this.time.delayedCall(500, () => confetti());
    this.saveNow();
    lib.addToGallery({ ref: this.item.ref, title: this.item.title, game: this.item.game, pieces: this.puz.pieces.length,
      ms: Math.round(this.clock.base), at: Date.now(), thumb: lib.thumb(this.puz.img) }).then((list) => ui.galleryChanged(list));
  }
  elapsed() { return this.clock.base + (this.clock.since ? performance.now() - this.clock.since : 0); }
  pause(hidden) {
    if (hidden && this.clock.since) { this.clock.base = this.elapsed(); this.clock.since = 0; this.saveNow(); }
    if (!hidden && this.started && !this.finished && !this.clock.since) this.clock.since = performance.now();
  }
  showGhost(on) {
    if (this.finished || this.mystery) return;
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: this.ghost, alpha: on ? 0.45 : 0, duration: 180 });
  }

  // ---- time-lapse: replays the recorded moves on a copy of the board, then puts the finished picture back ----
  async timelapse() {
    if (!this.rec || this.replaying || !this.finished) return;
    this.replaying = true;
    const real = this.board, { cols, rows, cw, ch } = this.puz, n = cols * rows, rb = createBoard(cols, rows, cw, ch);
    for (let i = 0; i < n; i++) { rb.x[i] = this.rec.start[2 * i]; rb.y[i] = this.rec.start[2 * i + 1]; }
    this.board = rb;
    const realRot = this.rot;
    this.rot = Uint8Array.from(this.rec.rot0 ?? new Array(n).fill(0));
    this.tweens.killTweensOf(this.ghost);
    this.ghost.setAlpha(0);
    for (let i = 0; i < n; i++) this.shadows[i].setAlpha(SHADOW_A);
    this.fit(true);
    this.syncAll();
    await new Promise((r) => this.time.delayedCall(REDUCED ? 0 : 800, r));
    const homeFixed = (k) => Math.abs(rb.x[k] - (k % cols) * cw) < 0.5 && Math.abs(rb.y[k] - ((k / cols) | 0) * ch) < 0.5, turned = (k) => this.rot[k] !== 0;
    const evs = this.rec.ev, ms = REDUCED ? 0 : Math.max(25, Math.min(260, 11000 / Math.max(1, evs.length)));
    for (const e of evs) {
      if (!this.replaying) break;
      const before = new Map(), after = [];
      if (e[0] === "r") { this.rot[e[1]] = e[2]; this.sync(e[1]); if (ms) await new Promise((r) => this.time.delayedCall(ms, r)); continue; }
      if (e[0] === "d") {
        const [, i, x, y, tol] = e;
        for (const k of group(rb, i)) before.set(k, [rb.x[k], rb.y[k]]);
        moveGroup(rb, i, x - rb.x[i], y - rb.y[i]);
        snap(rb, i, tol, homeFixed, turned);
        if (!group(rb, i).some(homeFixed) && !turned(i)) for (const k of group(rb, i)) {
          const dx = (k % cols) * cw - rb.x[k], dy = ((k / cols) | 0) * ch - rb.y[k];
          if (Math.hypot(dx, dy) <= tol) { moveGroup(rb, i, dx, dy); snap(rb, i, tol, homeFixed, turned); break; }
        }
        for (const k of group(rb, i)) { if (!before.has(k)) before.set(k, [rb.x[k], rb.y[k]]); after.push(k); }
      } else {
        const f = e[1];
        for (let q = 0; q < f.length; q += 3) { const k = f[q]; before.set(k, [rb.x[k], rb.y[k]]); rb.x[k] = f[q + 1]; rb.y[k] = f[q + 2]; after.push(k); }
      }
      const to = after.map((k) => [rb.x[k], rb.y[k]]);
      for (const k of after) this.raise(k);
      if (ms) {
        const o = { t: 0 };
        await new Promise((r) => this.tweens.add({ targets: o, t: 1, duration: ms, ease: "Sine.easeInOut", onComplete: r,
          onUpdate: () => after.forEach((k, q) => { const [x0, y0] = before.get(k); rb.x[k] = x0 + (to[q][0] - x0) * o.t; rb.y[k] = y0 + (to[q][1] - y0) * o.t; this.sync(k); }) }));
      }
      after.forEach((k, q) => { rb.x[k] = to[q][0]; rb.y[k] = to[q][1]; this.sync(k); });
    }
    this.board = real;
    this.rot = realRot;
    this.syncAll();
    for (let i = 0; i < n; i++) this.shadows[i].setAlpha(0.12);
    this.fit(true, this.finishRect, ui.cardSpace());
    this.tweens.add({ targets: this.ghost, alpha: GHOST_DONE, delay: REDUCED ? 0 : 400, duration: REDUCED ? 0 : 900 });
    this.replaying = false;
    window.pdEvents?.push({ t: "timelapse", events: evs.length });
    ui.replayDone();
  }

  // ---- auto-save (IndexedDB) ----
  snapshot() {
    return { v: 1, count: this.count, seed: this.seed, L: this.puz.L, image: this.item.ref, board: save(this.board), trays: [],
      elapsed: Math.round(this.elapsed()), finished: !!this.finished, at: Date.now(), rec: this.rec, stats: this.stats,
      hard: this.hard, mystery: this.mystery, crop: this.crop, rot: [...this.rot] };
  }
  saveSoon() { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.saveNow(), 400); }
  saveNow() {
    clearTimeout(this.saveTimer);
    pref("clock", JSON.stringify({ seed: this.seed, ms: Math.round(this.elapsed()) }));
    return store.put("current", this.snapshot());
  }

  update(_t, dt) {
    if (this.drag && !this.drag.sticky && ui.opts.edgeMove) {
      const p = this.input.activePointer, cam = this.cameras.main, m = 40 * DPR, v = (dt * 0.6 * DPR) / cam.zoom;
      const ex = p.x < m ? -1 : p.x > cam.width - m ? 1 : 0, ey = p.y < m ? -1 : p.y > cam.height - m ? 1 : 0;
      if (ex || ey) { cam.scrollX += ex * v; cam.scrollY += ey * v; this.move(p); }
    }
    if (this.cameras.main.zoom !== this.shadowZoom) this.syncAll();
    ui.tick(this);
    coop.frame(this);
  }
}

const hitCtx = document.createElement("canvas").getContext("2d");
const SHADOW_A = 0.45, GHOST_DONE = 0.82, POCKET_MAX = 5;
const lum = (hex) => { const v = parseInt(hex.slice(1), 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
// table colours (Pieceful pastels + one dark); the colour picker allows any other
const DESKS = {
  lavender: { title: "Lavender", color: "#e6dcf0" },
  cream: { title: "Cream", color: "#f3eadf" },
  pink: { title: "Pink", color: "#f4d9e0" },
  mint: { title: "Mint", color: "#d6ecdf" },
  peach: { title: "Peach", color: "#f6dfcc" },
  cocoa: { title: "Cocoa (dark)", color: "#2e2328" },
};
const DEFAULT_DESK = "lavender";
// shortcut keys: id: [default key, button it presses, label]
const KEY_ACTIONS = {
  outside: ["o", "orgOutside", "Organize pieces outside frame"], shuffle: ["k", "orgShuffle", "Shuffle pieces outside frame"], edges: ["e", "orgEdges", "Edge pieces first"],
  glow: ["r", "orgGlow", "Highlight loose pieces"], centre: ["x", "orgCenter", "Find centre"], peek: ["p", "previewBtn", "Peek at the picture"], new: ["n", "new", "New puzzle"],
  together: ["t", "togetherBtn", "Play together"],
};

// soft white dot with a small cross glint, for snap sparkles
function sparkDot() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), rad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rad.addColorStop(0, "rgba(255,255,240,1)"); rad.addColorStop(0.35, "rgba(255,240,200,0.6)"); rad.addColorStop(1, "rgba(255,240,200,0)");
  g.fillStyle = rad; g.fillRect(0, 0, 64, 64);
  g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(30, 4, 4, 56); g.fillRect(4, 30, 56, 4);
  return c;
}
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`puzzledesk.${k}`); localStorage.setItem(`puzzledesk.${k}`, v); } catch {} };

// ---- DOM UI ----
const ui = {
  // play options (Settings): kept in localStorage
  opts: { toggle: pref("toggle") === "1", highlight: pref("highlight") !== "0", reduced: pref("reduced") === "1", confetti: pref("confetti") !== "0",
    shadows: pref("shadows") !== "0", edgeMove: pref("edgeMove") === "1" },
  init() {
    const setReduced = () => { REDUCED = OS_REDUCED || this.opts.reduced; document.documentElement.classList.toggle("reduced", this.opts.reduced); };
    setReduced();
    for (const [id, key] of [["toggleMode", "toggle"], ["highlightOn", "highlight"], ["reducedOn", "reduced"], ["confettiOn", "confetti"], ["shadowsOn", "shadows"], ["edgeMove", "edgeMove"]]) {
      $(id).checked = this.opts[key];
      $(id).onchange = () => {
        this.opts[key] = $(id).checked; pref(key, $(id).checked ? "1" : "0");
        if (key === "reduced") setReduced();
        if (key === "highlight") desk()?.updateGlow();
        if (key === "shadows") desk()?.shadowLayer.setVisible(this.opts.shadows);
        if (key === "toggle" && !$(id).checked && desk()?.drag?.sticky) desk().drop();
      };
    }
    for (const kind of ["music", "sfx"]) {
      const el = $(kind === "music" ? "musicVol" : "sfxVol");
      el.value = Math.round(audio.vol[kind] * 100);
      const show = () => { $(kind === "music" ? "musicPct" : "sfxPct").textContent = `${el.value}%`; };
      el.oninput = () => { audio.unlock(); audio.setVolume(kind, Number(el.value) / 100); show(); };
      show();
    }
    initRail();
    this.initPreviewBox();
    this.initPicker();
    this.initMenus();
    $("replayBtn").onclick = () => { $("done").hidden = true; desk()?.timelapse(); };
    $("doneClose").onclick = () => { $("done").hidden = true; };
    $("downloadBtn").onclick = () => { const s = desk(); if (!s) return; s.puz.img.toBlob ? s.puz.img.toBlob((bl) => save(bl), "image/jpeg", 0.92) : null;
      function save(bl) { const a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = `pieceful-${s.item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } };
    $("new").onclick = () => this.openPicker();
    $("again").onclick = () => this.openPicker();
    $("galleryBtn").onclick = () => this.openGallery();
    $("galClose").onclick = () => { $("gallery").hidden = true; };
    // Settings: tabs (Sound, Controls, Accessibility, About)
    $("settingsBtn").onclick = () => { this.closeMenus(); $("settings").hidden = !$("settings").hidden; this.showSettings(); };
    $("settingsClose").onclick = () => { $("settings").hidden = true; };
    for (const t of document.querySelectorAll("#settings [data-tab]")) t.onclick = () => this.tab(t.dataset.tab);
    for (const [id, label] of [...Object.entries(TRACKS).map(([k, t]) => [k, t.title]), ["off", "Off"]]) {
      const b = document.createElement("button");
      b.textContent = label; b.dataset.track = id;
      b.onclick = () => { audio.unlock(); audio.setTrack(id); this.showSettings(); };
      $("tracks").append(b);
    }
    $("sfxOn").onchange = () => { audio.unlock(); audio.setSfx($("sfxOn").checked); };
    this.showCredits();
    // table colour popover
    for (const [id, d] of Object.entries(DESKS)) {
      const b = document.createElement("button");
      b.className = "swatch"; b.dataset.desk = id; b.title = d.title; b.setAttribute("aria-label", d.title);
      b.style.background = d.color;
      b.onclick = () => this.pickDesk({ id });
      $("deskSwatches").append(b);
    }
    $("deskColor").oninput = () => this.pickDesk({ id: "custom", color: $("deskColor").value });
    $("deskReset").onclick = () => this.pickDesk({ id: DEFAULT_DESK });
    this.showSettings();
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => audio.unlock(), { capture: true });
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      for (const id of ["picker", "gallery", "preview", "warn", "settings", "zones"]) $(id).hidden = true;
      this.closeMenus();
      $("previewBtn").classList.remove("on");
    });
    this.setTimer(pref("timer") === "1");
    $("timerToggle").onchange = () => { this.setTimer($("timerToggle").checked); pref("timer", $("timerToggle").checked ? "1" : "0"); };
    // keyboard shortcuts: every one can be changed in Settings > Controls
    this.initKeys();
    addEventListener("keydown", (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea") || !desk()) return;
      if (this.binding) return;
      const id = Object.keys(this.keys).find((k) => this.keys[k] && this.keys[k] === e.key.toLowerCase());
      if (id) { e.preventDefault(); $(KEY_ACTIONS[id][1]).click(); }
    });
    $("previewBtn").onclick = () => { this.closeMenus(); this.setPreview($("preview").hidden); };
    $("previewClose").onclick = () => this.setPreview(false);
    $("warnYes").onclick = () => { $("warn").hidden = true; this.start(...this.pending); };
    $("warnNo").onclick = () => { $("warn").hidden = true; if (desk().finished) $("done").hidden = false; };
    for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => b.blur());
    // hold Space (or press and hold the Preview button) to see the picture in the frame
    addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat && !e.target.closest?.("input, button")) { e.preventDefault(); desk()?.showGhost(true); } });
    addEventListener("keyup", (e) => { if (e.code === "Space") desk()?.showGhost(false); });
    let hold;
    $("previewBtn").addEventListener("pointerdown", () => { hold = setTimeout(() => { hold = "on"; desk()?.showGhost(true); }, 350); });
    addEventListener("pointerup", () => { if (hold === "on") { desk()?.showGhost(false); this.skipClick = true; } clearTimeout(hold); hold = null; });
    $("previewBtn").addEventListener("click", (e) => { if (this.skipClick) { this.skipClick = false; e.stopImmediatePropagation(); } }, true);
    document.addEventListener("visibilitychange", () => { desk()?.pause(document.hidden); audio.pause(document.hidden); });
    addEventListener("pagehide", () => desk()?.saveNow());
  },

  // ---- rail menus: Organize, table colour, More (phone); fullscreen ----
  initMenus() {
    const menus = { organizeBtn: "organize", deskBtn: "deskPop", ...($("moreBtn") ? { moreBtn: "moreSheet" } : {}) };   // (More only on phones)
    for (const [btn, id] of Object.entries(menus)) $(btn).onclick = () => { const open = $(id).hidden; this.closeMenus(); if (open) this.openMenu(btn, id); };
    addEventListener("pointerdown", (e) => {
      if (e.target.closest?.(".menu, .dock")) return;
      this.closeMenus();
    }, true);
    for (const b of document.querySelectorAll("#organize button")) b.addEventListener("click", () => this.closeMenus());
    $("orgOutside").onclick = () => desk()?.organize();
    $("orgShuffle").onclick = () => desk()?.shuffleOut();
    $("orgEdges").onclick = () => desk()?.edgesFirst();
    $("orgGlow").onclick = () => { const d = desk(); if (!d) return; d.forceGlow = !d.forceGlow; d.updateGlow(); };
    $("orgCenter").onclick = () => desk()?.fit(true);
    $("orgZones").onclick = () => this.openZones();
    // zones
    this.zones = new Set();
    for (const b of document.querySelectorAll("#zoneGrid button")) b.onclick = () => {
      const z = Number(b.dataset.z);
      this.zones.has(z) ? this.zones.delete(z) : this.zones.add(z);
      b.classList.toggle("on", this.zones.has(z));
      $("zoneGo").disabled = $("zoneMix").disabled = !this.zones.size;
    };
    $("zoneGo").onclick = () => { $("zones").hidden = true; desk()?.toZones(this.zones, false); };
    $("zoneMix").onclick = () => { $("zones").hidden = true; desk()?.toZones(this.zones, true); };
    $("zoneCancel").onclick = () => { $("zones").hidden = true; };
    const fs = document.fullscreenEnabled;
    $("fullBtn").hidden = !fs;
    $("fullBtn").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };
  },
  openMenu(btn, id) {
    const m = $(id);
    let b = $(btn).getBoundingClientRect();
    if (!b.width && $("moreBtn")) b = $("moreBtn").getBoundingClientRect();   // opened from inside More (phone)
    m.hidden = false; $(btn).classList.add("on");
    const W = m.offsetWidth, H = m.offsetHeight, clampX = (x) => Math.max(8, Math.min(innerWidth - W - 8, x)), clampY = (y) => Math.max(8, Math.min(innerHeight - H - 8, y));
    // next to the button, on the side with room: right of a left rail, left of a right rail, above a bottom dock, else below
    if (b.top > innerHeight * 0.6) { m.style.left = `${clampX(b.left + b.width / 2 - W / 2)}px`; m.style.top = `${Math.max(8, b.top - H - 10)}px`; }
    else if (b.right < innerWidth * 0.25 && b.top > 60) { m.style.left = `${b.right + 10}px`; m.style.top = `${clampY(b.top + b.height / 2 - H / 2)}px`; }
    else if (b.left > innerWidth * 0.75 && b.top > 60) { m.style.left = `${b.left - W - 10}px`; m.style.top = `${clampY(b.top + b.height / 2 - H / 2)}px`; }
    else { m.style.left = `${clampX(b.left + b.width / 2 - W / 2)}px`; m.style.top = `${b.bottom + 10}px`; }
    if (id === "deskPop") this.showSettings();
  },
  closeMenus() { for (const [btn, id] of [["organizeBtn", "organize"], ["deskBtn", "deskPop"], ["moreBtn", "moreSheet"]]) { if (!$(btn)) continue; $(id).hidden = true; $(btn).classList.remove("on"); } },
  openZones() {
    this.zones.clear();
    for (const b of document.querySelectorAll("#zoneGrid button")) b.classList.remove("on");
    $("zoneGo").disabled = $("zoneMix").disabled = true;
    $("zones").hidden = false;
  },
  initKeys() {
    let saved = {};
    try { saved = JSON.parse(pref("keys") ?? "{}"); } catch {}
    this.keys = Object.fromEntries(Object.entries(KEY_ACTIONS).map(([id, [def]]) => [id, id in saved ? saved[id] : def]));
    const show = () => {
      $("keyList").replaceChildren(...Object.entries(KEY_ACTIONS).flatMap(([id, [, , label]]) => {
        const dt = document.createElement("dt"), b = document.createElement("button"), dd = document.createElement("dd");
        b.textContent = this.keys[id] ? this.keys[id].toUpperCase() : "—"; dd.textContent = label;
        b.onclick = () => { this.binding = id; b.classList.add("wait"); b.textContent = "Press a key"; };
        dt.append(b); return [dt, dd];
      }));
      for (const [id, [, btn]] of Object.entries(KEY_ACTIONS)) { const k = $(btn).querySelector?.("kbd"); if (k) k.textContent = (this.keys[id] ?? "").toUpperCase(); }
    };
    addEventListener("keydown", (e) => {
      if (!this.binding) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const key = e.key === "Escape" ? "" : e.key.length === 1 ? e.key.toLowerCase() : null;
      if (key === null || key === " ") return;
      for (const id in this.keys) if (key && this.keys[id] === key) this.keys[id] = "";   // a key does one thing
      this.keys[this.binding] = key; this.binding = null;
      pref("keys", JSON.stringify(this.keys)); show();
    }, true);
    $("keysReset").onclick = () => { this.keys = Object.fromEntries(Object.entries(KEY_ACTIONS).map(([id, [def]]) => [id, def])); pref("keys", "{}"); show(); };
    show();
  },
  tab(name) {
    for (const t of document.querySelectorAll("#settings [data-tab]")) t.classList.toggle("on", t.dataset.tab === name);
    for (const p of document.querySelectorAll("#settings [data-panel]")) p.hidden = p.dataset.panel !== name;
  },
  // credits: built from the track list so a new CC0 track is credited automatically
  showCredits() {
    const box = $("creditsList"), add = (tag, ...parts) => { const el = document.createElement(tag); el.append(...parts); box.append(el); };
    const link = (href, text) => Object.assign(document.createElement("a"), { href, textContent: text, target: "_blank", rel: "noopener" });
    box.replaceChildren();
    add("h3", "Pieceful");
    add("p", "Made by Gianne Angely (Angel's Desk).");
    add("h3", "Music");
    add("p", "Café, Rainy day and Night owl: original tracks made in code for Pieceful.");
    for (const T of Object.values(TRACKS)) if (T.credit) add("p", `“${T.credit.title}” by ${T.credit.artist} — `, link(T.credit.url, "OpenGameArt"), " — CC0 (public domain)");
    add("h3", "Art");
    add("p", "The Cozy café and Desk life pictures: Gianne Angely, made with Google Flow.");
    add("p", "Pictures from Angel's games: Cake Tower, Claw Friends, Owl Stare and Scaredy Bat art.");
    add("h3", "Tools");
    add("p", "Font: Fredoka (SIL Open Font License). Engine: Phaser 3 (MIT). Sound effects: made in code.");
  },
  desk() {
    let p = {};
    try { p = JSON.parse(pref("desk") ?? "{}"); } catch {}
    if (p.id === "custom" && /^#[0-9a-f]{6}$/i.test(p.color ?? "")) return { color: p.color, id: "custom" };
    const id = DESKS[p.id] ? p.id : DEFAULT_DESK;
    return { ...DESKS[id], id };
  },
  pickDesk(p) { pref("desk", JSON.stringify(p)); desk()?.setDesk(this.desk()); this.showSettings(); },
  showSettings() {
    const d = this.desk();
    for (const b of document.querySelectorAll(".swatch")) b.classList.toggle("on", b.dataset.desk === d.id);
    $("deskColor").value = d.color;
    $("deskHex").textContent = d.color.toUpperCase();
    for (const b of document.querySelectorAll("#tracks button")) b.classList.toggle("on", b.dataset.track === audio.track);
    $("sfxOn").checked = audio.on.sfx;
  },
  setTimer(on) { $("timer").hidden = !on; $("timerToggle").checked = on; },
  setPreview(on) {
    if (on) this.placePreview();
    $("preview").hidden = !on; $("previewBtn").classList.toggle("on", on);
  },
  ask(ref, n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = [ref, n]; $("warnN").textContent = n; $("done").hidden = true; $("picker").hidden = true; $("warn").hidden = false; return; }
    this.start(ref, n);
  },
  async start(ref, n) {
    $("picker").hidden = true; $("done").hidden = true;
    let item = await lib.find(ref);
    const crop = item && ref === this.cropRef && !fullCrop(this.crop) ? { ...this.crop } : null;
    item ??= await lib.find(DEFAULT_REF);
    desk().scene.restart({ item, picture: await lib.picture(item, LONG, crop), count: n, seed: this.pickSeed ?? Date.now() % 1e9,
      hard: $("hardMode").checked, mystery: $("mystery").checked, crop, announce: true });
    this.pickSeed = null;
  },

  // ---- New puzzle: step 1 picture (category chips + grid), step 2 options (cut lines, piece slider) ----
  initPicker() {
    const range = $("countRange"), num = $("count");
    // slider is logarithmic so 12..100 gets as much room as 100..1000
    const toN = (t) => clampN(MIN_N * Math.pow(MAX_N / MIN_N, t / 1000)), toT = (n) => Math.round((1000 * Math.log(clampN(n) / MIN_N)) / Math.log(MAX_N / MIN_N));
    range.oninput = () => { num.value = String(toN(Number(range.value))); this.drawCut(); };
    num.addEventListener("input", () => { range.value = String(toT(num.value)); this.drawCut(); });
    num.addEventListener("change", () => { num.value = String(clampN(num.value)); range.value = String(toT(num.value)); this.drawCut(); });
    this.syncRange = () => { range.value = String(toT(num.value)); };
    num.value = String(clampN(params.get("n") ?? 48));
    $("start").onclick = () => this.ask(this.choice, clampN(num.value));
    $("pickClose").onclick = () => { $("picker").hidden = true; };
    $("heroContinue").onclick = () => { $("picker").hidden = true; };
    $("heroUpload").onclick = () => $("photoFile").click();
    $("heroTogether").onclick = () => { $("picker").hidden = true; coop.open(); };
    $("pickBack").onclick = () => this.step(1);
    $("photoBtn").onclick = () => $("photoFile").click();
    $("photoFile").onchange = async () => {
      const f = $("photoFile").files[0];
      $("photoFile").value = "";
      if (!f) return;
      this.choice = await lib.addPhoto(f);
      this.cat = "photos";
      await this.renderPicker();
      this.step(2);
    };
    $("pickStep2Tab").onclick = () => { if (this.choice) this.step(2); };
    this.initCrop();
    $("pickStep1Tab").onclick = () => this.step(1);
  },
  step(n) {
    if (n === 2) { $("picker").classList.remove("home"); $("pickHero").hidden = true; }
    $("pickStep1").hidden = n !== 1; $("pickStep2").hidden = n !== 2;
    $("pickStep1Tab").classList.toggle("on", n === 1); $("pickStep2Tab").classList.toggle("on", n === 2);
    $("pickStep1Tab").classList.toggle("done", n === 2);
    if (n === 2) { this.syncRange(); this.drawCut(); }
  },
  async openPicker(home = false, resume = null) {
    $("done").hidden = true; $("gallery").hidden = true; this.closeMenus();
    $("picker").classList.toggle("home", home); $("pickHero").hidden = !home;
    $("heroContinue").hidden = !resume;
    if (resume) $("heroContinueText").textContent = `${(await lib.find(resume.image))?.title ?? "Your puzzle"} · ${resume.count} pieces`;
    this.choice ??= desk()?.item.ref ?? DEFAULT_REF;
    this.pickSeed = Date.now() % 1e9;   // the cut lines in step 2 are the ones the puzzle will have
    await this.renderPicker();
    this.step(1);
    $("picker").hidden = false;
  },
  async renderPicker() {
    const finished = (await lib.gallery()).length, box = $("pickList"), chips = $("cats");
    const packs = await lib.loadPacks(), photos = await lib.photos();
    const cats = [["all", "All"], ...(photos.length ? [["photos", "Your photos"]] : []), ...packs.map((p) => [p.id, p.title])];
    if (!cats.some(([id]) => id === this.cat)) this.cat = "all";
    chips.replaceChildren(...cats.map(([id, title]) => {
      const b = document.createElement("button");
      b.textContent = title; b.className = "chip" + (id === this.cat ? " on" : ""); b.dataset.cat = id;
      b.onclick = () => { this.cat = id; this.renderPicker(); };
      return b;
    }));
    box.replaceChildren();
    const tile = (ref, src, title, note) => {
      const b = document.createElement("button");
      b.className = "tile" + (ref === this.choice ? " sel" : ""); b.disabled = !!note; b.dataset.ref = ref;
      const im = document.createElement("img"); im.src = src; im.alt = ""; im.loading = "lazy";
      const t = document.createElement("span"); t.textContent = title;
      b.append(im, t);
      if (note) { const n = document.createElement("small"); n.textContent = note; b.append(n); }
      b.onclick = () => { this.choice = ref; for (const o of box.querySelectorAll(".tile")) o.classList.toggle("sel", o === b); this.step(2); };
      box.append(b);
    };
    if (this.cat === "all" || this.cat === "photos") for (const id of photos) {
      const blob = await store.get(`photo:${id}`);
      if (blob) tile(`photo/${id}`, URL.createObjectURL(blob), "Your photo");
    }
    for (const pack of packs) {
      if (this.cat !== "all" && this.cat !== pack.id) continue;
      const left = pack.unlock - finished;
      for (const img of pack.images) tile(`pack/${pack.id}/${img.id}`, `packs/${img.thumb ?? img.src}`, img.title, left > 0 ? `Finish ${left} more to unlock` : "");
    }
  },
  // Step 2 "Preview & crop": the whole picture, a crop box (drag inside to move, drag a corner to resize) and inside it
  // the real cut lines for the chosen count, plus how many pieces and how sharp they will be
  async drawCut() {
    const n = clampN($("count").value), c = $("cutCanvas"), item = this.choice && (await lib.find(this.choice));
    if (!item) return;
    const img = await thumbFor(item);
    const iw = img.naturalWidth || img.width || 4, ih = img.naturalHeight || img.height || 3;
    if (this.cropRef !== this.choice || !this.crop) { this.cropRef = this.choice; this.crop = clampCrop({ x: 0, y: 0, w: 1, h: 1 }, iw, ih, "center"); }
    const cr = this.crop, pw = cr.w * iw, ph = cr.h * ih, { cols, rows } = gridFor(n, pw, ph);
    const box = c.parentElement.getBoundingClientRect(), maxW = Math.max(200, box.width), maxH = Math.max(150, Math.min(innerHeight * 0.48, 460));
    const scale = Math.min(maxW / iw, maxH / ih), cssW = Math.round(iw * scale), cssH = Math.round(ih * scale), k = Math.min(DPR * 1.25, 2.5);
    c.style.width = `${cssW}px`; c.style.height = `${cssH}px`;
    c.width = Math.round(cssW * k); c.height = Math.round(cssH * k);
    this.cutView = { iw, ih, cssW, cssH };
    const g = c.getContext("2d"), w = c.width, h = c.height, x0 = cr.x * w, y0 = cr.y * h, cw = cr.w * w, ch = cr.h * h;
    g.drawImage(img, 0, 0, w, h);
    g.fillStyle = "rgba(46,30,36,.5)";   // outside the crop is dimmed
    g.fillRect(0, 0, w, y0); g.fillRect(0, y0 + ch, w, h - y0 - ch); g.fillRect(0, y0, x0, ch); g.fillRect(x0 + cw, y0, w - x0 - cw, ch);
    const puz = cut(cw, ch, cols, rows, this.pickSeed ?? 1), path = new Path2D();
    for (const p of puz.pieces) trace(path, p.outline, -x0, -y0);
    // cut lines: a dark ink line under a cream one, so they read on light and dark pictures alike
    g.lineJoin = "round";
    g.lineWidth = 3.2 * k; g.strokeStyle = "rgba(60,30,10,.6)"; g.stroke(path);
    g.lineWidth = 1.5 * k; g.strokeStyle = "rgba(255,250,240,1)"; g.stroke(path);
    // crop box: dashed frame with corner and edge handles
    g.lineWidth = 2.5 * k; g.strokeStyle = "#5a3420"; g.strokeRect(x0, y0, cw, ch);
    g.setLineDash([7 * k, 5 * k]); g.lineWidth = 2.5 * k; g.strokeStyle = "#fff8ee"; g.strokeRect(x0, y0, cw, ch); g.setLineDash([]);
    const hs = 6.5 * k;
    for (const [hx, hy] of cropHandles(x0, y0, cw, ch)) {
      g.fillStyle = "#fff8ee"; g.strokeStyle = "#5a3420"; g.lineWidth = 2.5 * k;
      g.fillRect(hx - hs, hy - hs, hs * 2, hs * 2); g.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
    }
    // how sharp: picture px per piece at the size the puzzle is cut from
    const px = (LONG * Math.min(pw / cols, ph / rows)) / Math.max(pw, ph);
    const quality = px >= 110 ? "excellent" : px >= 70 ? "good" : px >= 45 ? "okay" : "low";
    $("cutText").innerHTML = "";
    $("cutText").append("Puzzle will be ", Object.assign(document.createElement("b"), { textContent: `${cols * rows} pieces` }), ` · ${cols} × ${rows} · quality ${quality}`);
    $("cutNote").textContent = TOUCH && n > PHONE_MAX ? "Very tiny pieces on a phone." : cols * rows >= 500 ? "A big one: take your time." : "Drag the box or its handles to crop the picture.";
    $("pickTitle").textContent = item.title;
  },
  initCrop() {
    // listens on the wrapper: the corner handles stick out past the picture's edge
    const c = $("cutCanvas"), wrap = c.parentElement;
    let g = null, raf = 0;
    const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r]; };
    wrap.addEventListener("pointerdown", (e) => {
      if (!this.crop || !this.cutView) return;
      const [u, v, r] = at(e), cr = this.crop, near = 20 / r.width, nearV = 20 / r.height;
      const k = cropHandles(cr.x, cr.y, cr.w, cr.h).findIndex(([x, y]) => Math.abs(u - x) < near && Math.abs(v - y) < nearV);
      if (k < 0 && !(u > cr.x && u < cr.x + cr.w && v > cr.y && v < cr.y + cr.h)) return;
      e.preventDefault(); wrap.setPointerCapture(e.pointerId);
      g = { k, u, v, c0: { ...cr } };
    });
    wrap.addEventListener("pointermove", (e) => {
      if (!g) return;
      const [u, v] = at(e), du = u - g.u, dv = v - g.v, o = g.c0, { iw, ih } = this.cutView;
      let n;
      if (g.k < 0) n = { ...o, x: Math.min(1 - o.w, Math.max(0, o.x + du)), y: Math.min(1 - o.h, Math.max(0, o.y + dv)) };
      else {
        // handles: 0 TL, 1 TR, 2 BL, 3 BR, 4 top, 5 bottom, 6 left, 7 right
        const H8 = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]][g.k];
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (H8[0] < 0) x0 = Math.min(x1 - 0.15, Math.max(0, x0 + du)); else if (H8[0] > 0) x1 = Math.max(x0 + 0.15, Math.min(1, x1 + du));
        if (H8[1] < 0) y0 = Math.min(y1 - 0.15, Math.max(0, y0 + dv)); else if (H8[1] > 0) y1 = Math.max(y0 + 0.15, Math.min(1, y1 + dv));
        n = clampCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, iw, ih, g.k < 4 ? g.k : "center");
      }
      this.crop = n;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => this.drawCut());
    });
    const end = () => { g = null; };
    wrap.addEventListener("pointerup", end); wrap.addEventListener("pointercancel", end);
  },

  // ---- gallery of finished puzzles ----
  async openGallery() {
    $("picker").hidden = true; $("done").hidden = true; this.closeMenus();
    const list = await lib.gallery(), box = $("galList");
    box.replaceChildren();
    if (!list.length) { const p = document.createElement("p"); p.textContent = "Finish a puzzle and it shows up here."; box.append(p); }
    for (const e of list) {
      const f = document.createElement("figure"), im = document.createElement("img"), cap = document.createElement("figcaption");
      im.src = e.thumb; im.alt = e.title;
      cap.textContent = `${e.title} · ${e.pieces} pieces · ${fmt(e.ms)} · ${new Date(e.at).toLocaleDateString()}`;
      f.append(im, cap);
      if (e.game) f.append(gameLink(e.game));
      box.append(f);
    }
    $("gallery").hidden = false;
  },
  galleryChanged(list) { $("galleryBtn").title = `Gallery (${list.length})`; $("galCount").textContent = list.length ? String(list.length) : ""; },
  // pieces in the frame / all pieces, like tanggle's "Total: 2 / 12 (16.67%)"
  progress(s) {
    const n = s.puz.pieces.length, placed = s.puz.pieces.filter((p) => s.locked(p.i)).length;
    $("progress").textContent = `${placed} / ${n} (${Math.round((100 * placed) / n)}%)`;
    document.documentElement.style.setProperty("--p", String(placed / n));
    for (const e of document.querySelectorAll(".prog-n")) e.textContent = `${placed} / ${n}`;
    for (const e of document.querySelectorAll(".prog-name")) e.textContent = s.item.title;
  },
  newPuzzle(s) {
    $("done").hidden = true;
    $("previewBtn").hidden = !!s.mystery;   // mystery puzzle: no preview at all
    if (s.mystery) this.setPreview(false);
    $("count").value = String(s.count);
    $("previewTitle").textContent = s.item.title;
    $("puzzleName").textContent = `${s.item.title} · ${s.puz.pieces.length} pieces`;
    const c = document.createElement("canvas"), w = 640;
    c.width = w; c.height = Math.round(w * s.puz.H / s.puz.W);
    c.getContext("2d").drawImage(s.puz.img, 0, 0, c.width, c.height);
    $("previewImg").src = c.toDataURL("image/jpeg", 0.85);
    this.progress(s);
    this.tick(s);
  },
  tick(s) { if (!$("timer").hidden) $("timer").textContent = fmt(s.elapsed()); },
  finished(s, ms) {
    $("doneText").textContent = `${s.item.title} · ${s.puz.pieces.length} pieces · ${fmt(ms)}`;
    const st = s.stats, row = (icon, ...parts) => { const li = document.createElement("li"); li.innerHTML = ICONS[icon]; const p = document.createElement("span"); p.append(...parts); li.append(p); return li; };
    const B = (t) => Object.assign(document.createElement("b"), { textContent: t });
    $("doneStats").replaceChildren(
      row("clock", "Finished in ", B(fmtLong(ms)), " with ", B(`${st.moves} moves`), "."),
      row("piece", B(`${s.puz.pieces.length} pieces`), ` of ${s.item.title}.`),
      row("star", "Best streak: ", B(`${st.best} joins`), " in a row."));
    const tally = coop.tally();   // at a shared table: who placed the most
    if (tally) $("doneStats").append(row("piece", "Together: ", ...tally.flatMap((t, k) => [k ? ", " : "", B(t.name), ` ${t.placed}`]), "."));
    $("doneGame").replaceChildren(...(s.item.game ? [gameLink(s.item.game)] : []));
    $("replayBtn").hidden = !s.rec?.ev.length;
    setTimeout(() => { if ($("warn").hidden) $("done").hidden = false; }, 900);
  },
};
// screen px the finish card takes at the bottom (it is measured while hidden), so the finished picture stays in view above it
ui.cardSpace = () => {
  const c = $("done"), was = c.hidden;
  c.style.visibility = "hidden"; c.hidden = false;
  const top = c.getBoundingClientRect().top;
  c.hidden = was; c.style.visibility = "";
  return innerHeight - top + 16;
};
// ---- the café rail (Angel's pick, option A) ----
// Desktop: a rail on the left with a latte cup that fills as pieces go into the frame, then the tools in labelled groups.
// Phone: a tab bar at the bottom (thumb reach) with the cup raised in the middle; the rest is in More.
// The tool buttons live in the hidden .tools holder in index.html and are moved into the rail here.
const SHORT = { togetherBtn: "Together", new: "New", galleryBtn: "Gallery", organizeBtn: "Organize", previewBtn: "Peek", deskBtn: "Table", settingsBtn: "Settings", fullBtn: "Full screen",
  quickTidy: "Tidy", quickEdges: "Edges", moreBtn: "More" };
const PHONE = matchMedia("(max-width: 700px), (max-height: 500px)").matches;   // phones, portrait or landscape
function initRail() {
  document.body.classList.add(PHONE ? "rail-phone" : "rail-desk");
  new MutationObserver(() => document.body.classList.toggle("done-up", !$("done").hidden && $("done").style.visibility !== "hidden"))
    .observe($("done"), { attributes: true, attributeFilter: ["hidden", "style"] });
  const mk = (tag, cls, html = "") => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });
  const svg = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  const make = (id) => {
    if (id === "quickTidy" || id === "quickEdges") {
      const from = id === "quickTidy" ? "orgOutside" : "orgEdges", b = mk("button", "", svg($(from).querySelector("svg").innerHTML));
      b.id = id; b.title = `${$(from).childNodes[1].textContent.trim()} (${$(from).querySelector("kbd").textContent})`; b.onclick = () => $(from).click();
      return b;
    }
    if (id === "moreBtn") { const b = mk("button", "", svg('<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>')); b.id = id; b.title = "More"; return b; }
    return $(id);
  };
  const btn = (id) => {
    const b = make(id);
    if (!b.querySelector(".lbl")) b.append(mk("span", "lbl", SHORT[id]));
    b.setAttribute("aria-label", SHORT[id]);
    return b;
  };
  const group = (title, ids) => { const g = mk("div", "grp"); g.append(mk("b", "gt", title)); for (const id of ids) g.append(btn(id)); return g; };
  const dock = (cls, edge, ...kids) => { const d = mk("div", `dock ${cls}`); d.dataset.edge = edge; d.append(...kids); document.body.append(d); return d; };
  const cup = mk("div", "cup", `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="cupIn"><path d="M12 18h34l-3 31a6 6 0 0 1-6 5H21a6 6 0 0 1-6-5z"/></clipPath></defs>
    <path d="M23 6c-2 3 2 4 0 8M31 4c-2 3 2 4 0 8M39 6c-2 3 2 4 0 8" class="steam"/>
    <g clip-path="url(#cupIn)"><rect x="8" y="14" width="44" height="44" fill="#fffaf2"/><rect class="latte" x="8" y="14" width="44" height="44" fill="#d8a77c"/><rect class="foam" x="8" y="14" width="44" height="5" fill="#fff1dc"/></g>
    <path d="M12 18h34l-3 31a6 6 0 0 1-6 5H21a6 6 0 0 1-6-5z" class="outline"/><path d="M46 24h3a6 6 0 0 1 0 12h-4.2" class="outline"/></svg><span class="prog-n"></span>`);
  cup.title = "Pieces in the frame"; cup.setAttribute("role", "img");
  if (PHONE) {
    dock("a-bar", "bottom", btn("quickTidy"), btn("quickEdges"), cup, btn("previewBtn"), btn("moreBtn"));
    const m = mk("div", "menu more"); m.id = "moreSheet"; m.hidden = true;
    const sec = (title, ids) => { m.append(mk("h4", "", title)); for (const id of ids) { const b = btn(id); b.classList.add("item"); m.append(b); } };
    sec("Sort", ["organizeBtn"]); sec("View", ["deskBtn", "fullBtn"]); sec("Puzzle", ["togetherBtn", "new", "galleryBtn", "settingsBtn"]);
    document.body.append(m);
    // a pick in More closes More (a button that opens its own menu then opens it on top)
    m.addEventListener("click", () => { m.hidden = true; $("moreBtn").classList.remove("on"); });
  } else dock("a-rail", "left", cup, mk("span", "prog-name"), group("Sort", ["quickTidy", "quickEdges", "organizeBtn"]), group("View", ["previewBtn", "deskBtn", "fullBtn"]),
    group("Puzzle", ["togetherBtn", "new", "galleryBtn", "settingsBtn"]));
}
ui.replayDone = () => { if ($("warn").hidden && $("picker").hidden) $("done").hidden = false; };

// Preview window: drag it by its title bar, resize from the corner; the × closes it. Position + size are remembered.
ui.initPreviewBox = function () {
  const box = $("preview");
  let g = null;
  const save = () => pref("previewBox", JSON.stringify({ x: box.offsetLeft, y: box.offsetTop, w: box.offsetWidth }));
  box.addEventListener("pointerdown", (e) => {
    const resize = e.target.id === "previewGrip";
    if (!resize && !e.target.closest(".win-head") || e.target.closest("button")) return;
    e.preventDefault();
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, l: box.offsetLeft, t: box.offsetTop, w: box.offsetWidth, resize };
    box.setPointerCapture(e.pointerId);
    box.classList.add("moving");
  });
  box.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.resize) box.style.width = `${Math.max(160, Math.min(innerWidth - 16, g.w + dx))}px`;
    else { box.style.left = `${Math.max(-g.w * 0.6, Math.min(innerWidth - 60, g.l + dx))}px`; box.style.top = `${Math.max(0, Math.min(innerHeight - 40, g.t + dy))}px`; }
  });
  const end = (e) => { if (!g || e.pointerId !== g.id) return; g = null; box.classList.remove("moving"); save(); };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
};
ui.placePreview = function () {
  const box = $("preview"), top = 14;
  let p = null;
  try { p = JSON.parse(pref("previewBox") ?? "null"); } catch {}
  // never taller than the space above the phone tab bar
  const im = $("previewImg"), ar = im.naturalWidth ? im.naturalHeight / im.naturalWidth : 0.75;
  const floor = document.querySelector(".a-bar")?.getBoundingClientRect().top ?? innerHeight, maxW = Math.max(160, (floor - top - 14 - 44) / ar);
  const w = Math.min(maxW, p ? Math.max(160, Math.min(innerWidth - 16, p.w)) : Math.min(380, innerWidth - 24));
  box.style.width = `${w}px`;
  const railR = document.querySelector(".a-rail")?.getBoundingClientRect().right ?? 0;
  box.style.left = `${p ? Math.max(0, Math.min(innerWidth - 60, p.x)) : Math.round(Math.max(railR + 12, (innerWidth - w) / 2))}px`;
  box.style.top = `${p ? Math.max(0, Math.min(innerHeight - 60, p.y)) : top}px`;
};

// crop helpers (0..1 of the picture): full = no crop; the picked part keeps an aspect between 1:2 and 2:1, like the puzzle
const cropHandles = (x, y, w, h) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y], [x + w / 2, y + h], [x, y + h / 2], [x + w, y + h / 2]];
const fullCrop = (c) => !c || (c.x <= 0.001 && c.y <= 0.001 && c.w >= 0.999 && c.h >= 0.999);
function clampCrop(c, iw, ih, anchor) {
  let { x, y, w, h } = c;
  const a = (w * iw) / (h * ih);
  if (a > 2) { const nw = (2 * h * ih) / iw; if (anchor === 0 || anchor === 2) x += w - nw; else if (anchor === "center") x += (w - nw) / 2; w = nw; }
  if (a < 0.5) { const nh = (w * iw) / (0.5 * ih); if (anchor === 0 || anchor === 1) y += h - nh; else if (anchor === "center") y += (h - nh) / 2; h = nh; }
  return { x, y, w, h };
}
// small picture for the cut preview: pack thumbnail (or the photo), loaded once
const thumbs = new Map();
function thumbFor(item) {
  if (!thumbs.has(item.ref)) thumbs.set(item.ref, new Promise((ok) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(im);
    if (item.blob) im.src = URL.createObjectURL(item.blob);
    else { const t = document.querySelector(`.tile[data-ref="${item.ref}"] img`); im.src = t?.src ?? item.url; }
  }));
  return thumbs.get(item.ref);
}

// Confetti: two paper poppers from the bottom corners, Pieceful pastels with a brown pencil edge (~5.5 s)
function confetti() {
  const c = $("confetti"), g = c.getContext("2d"), W = (c.width = innerWidth * DPR), H = (c.height = innerHeight * DPR);
  const cols = ["#ff9db4", "#ffc9a8", "#cdb8f0", "#a8e0c4", "#ffe08a", "#fff8ee"], r = Math.random;
  const bits = Array.from({ length: 160 }, (_, k) => {
    const left = k % 2 === 0, a = (left ? -1 : 1) * (0.25 + r() * 0.5), sp = (12 + r() * 10) * DPR * Math.min(1.4, Math.max(0.7, H / (900 * DPR)));
    return { x: left ? 0 : W, y: H, vx: (left ? 1 : -1) * Math.cos(Math.abs(a) * 1.4) * sp * 0.55 * Math.min(1, W / (1300 * DPR)), vy: -sp,   // narrow screens: less sideways, so they stay on screen
      a: r() * 6.3, va: (r() - 0.5) * 0.35,
      w: (6 + r() * 7) * DPR, h: (4 + r() * 5) * DPR, c: cols[(r() * cols.length) | 0] };
  });
  c.hidden = false;
  const t0 = performance.now();
  const frame = (now) => {
    const t = now - t0;
    g.clearRect(0, 0, W, H);
    g.globalAlpha = t > 4800 ? Math.max(0, 1 - (t - 4800) / 900) : 1;
    for (const b of bits) {
      b.vy += (b.vy > 1.6 * DPR ? 0.02 : 0.3) * DPR; b.vx *= 0.985; b.vy *= 0.985;   // pops up, then flutters down slowly
      b.x += b.vx + Math.sin(t / 260 + b.a) * 0.5 * DPR; b.y += b.vy; b.a += b.va;
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.scale(1, Math.cos(b.a * 1.7));
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.lineWidth = DPR; g.strokeStyle = "rgba(122,74,46,.55)"; g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    if (t < 5700) requestAnimationFrame(frame); else { g.clearRect(0, 0, W, H); c.hidden = true; }
  };
  requestAnimationFrame(frame);
}

const ICONS = {
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 3h5"/></svg>',
  piece: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h3.2a2 2 0 1 1 3.6 0H15v3.2a2 2 0 1 1 0 3.6V19H5z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/></svg>',
};
// "Play Cake Tower" for pictures from Angel's games (a link only once the game has a public page)
function gameLink(g) {
  if (!g.url) { const t = document.createElement("span"); t.className = "game"; t.textContent = `${g.name}: coming soon`; return t; }
  const a = document.createElement("a"); a.className = "game"; a.href = g.url; a.target = "_blank"; a.rel = "noopener";
  a.textContent = `Play ${g.name}`;
  return a;
}
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const fmtLong = (ms) => { const t = Math.max(1, Math.round(ms / 1000)), m = Math.floor(t / 60), s = t % 60; return m ? `${m} min ${s} s` : `${s} s`; };
let game;
const desk = () => game?.scene.getScene("desk");

ui.init();
$("togetherBtn").onclick = () => coop.open();
coop.init({
  desk: () => desk(),
  // the puzzle someone at the table sent: same picture, same cut, same board
  async load(d) {
    const snap = d.snap;
    const item = d.ref.startsWith("pack/") ? await lib.find(d.ref) : { ref: `shared/${Date.now()}`, title: d.title, game: d.game, url: d.picture };
    if (!item) return;
    $("picker").hidden = true; $("done").hidden = true;
    desk()?.scene.restart({ save: snap, item, picture: await lib.picture(item, snap.L, snap.crop) });
  },
});
try { await document.fonts.load('700 20px "Fredoka"'); } catch {}
// the page can start at 0x0 (hidden tab, early headless load)
await new Promise((r) => { const f = () => (innerWidth > 0 && innerHeight > 0 ? r() : requestAnimationFrame(f)); f(); });
// resume the saved puzzle unless it is finished, ?new is set, or the URL asks for a different one
const saved = await store.get("current");
const wantsOther = (params.has("n") && (Number(params.get("n")) !== saved?.count || (params.has("seed") && Number(params.get("seed")) !== saved?.seed)))
  || (params.has("img") && params.get("img") !== saved?.image);
let resume = saved?.v === 1 && saved.image !== "test" && !saved.finished && !params.has("new") && !wantsOther ? saved : null;
let item = await lib.find(resume?.image ?? params.get("img") ?? DEFAULT_REF);
if (!item) { resume = null; item = await lib.find(DEFAULT_REF); }   // e.g. a photo that was dropped
const picture = await lib.picture(item, resume?.L ?? LONG, resume?.crop);
if (location.search) history.replaceState(null, "", location.pathname + (params.has("mute") ? "?mute" : ""));   // URL options apply once (a reload resumes); ?mute stays
ui.galleryChanged(await lib.gallery());
// a plain visit opens on the home screen (links with options, tests and the itch embed with ?mute go straight to the table)
if (!location.search || params.has("home")) ui.openPicker(true, resume);
game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: "game",
  transparent: true,
  banner: false,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * DPR, height: innerHeight * DPR, zoom: 1 / DPR },
});
game.scene.add("desk", Desk, true, { save: resume, item, picture });
addEventListener("resize", () => game.scale.resize(innerWidth * DPR, innerHeight * DPR));

// Debug/test hooks for the tools/ checks.
window.pd = {
  game, DPR, store, lib, audio, renderPreview, ui, coop,
  get scene() { return desk(); },
  // CSS px on the page for piece i's cell centre, and for where it belongs next to piece j
  at(i) { const s = this.scene, b = s.board, p = s.toScreen(b.x[i] + s.puz.cw / 2, b.y[i] + s.puz.ch / 2); return [p.x / DPR, p.y / DPR]; },
  goal(i, j) {
    const s = this.scene, b = s.board, c = b.cols;
    const p = s.toScreen(b.x[j] + ((i % c) - (j % c)) * b.cw + s.puz.cw / 2, b.y[j] + (((i / c) | 0) - ((j / c) | 0)) * b.ch + s.puz.ch / 2);
    return [p.x / DPR, p.y / DPR];
  },
  // where piece i belongs in the frame
  home(i) { const s = this.scene, b = s.board, p = s.toScreen((i % b.cols) * b.cw + s.puz.cw / 2, ((i / b.cols) | 0) * b.ch + s.puz.ch / 2); return [p.x / DPR, p.y / DPR]; },
  // CSS px a finger drag lifts the piece above the fingertip (tools aim this much lower so pieces land on target)
  touchLift() { const s = this.scene; return Math.min(s.puz.ch * 0.6 * s.cameras.main.zoom, 44 * DPR) / DPR; },
  state() {
    const s = this.scene, n = s.puz.pieces.length;
    return { n, cols: s.puz.cols, rows: s.puz.rows, groups: new Set(s.sprites.map((_, i) => find(s.board, i))).size,
      done: !!s.finished, zoom: s.cameras.main.zoom, fps: game.loop.actualFps, locked: s.puz.pieces.filter((p) => s.locked(p.i)).length,
      resumed: !!s.saved, title: s.item.title };
  },
};
