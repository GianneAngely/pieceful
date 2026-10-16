// Puzzle Desk: cut a picture into jigsaw pieces on a desk; drag, snap, groups, trays, preview, save, gallery.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "./board.js";
import * as store from "./store.js";
import * as lib from "./library.js";
import { audio, renderPreview } from "./audio.js";

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TOUCH = matchMedia("(pointer: coarse)").matches;
const COUNTS = [12, 24, 48, 100, 200, 300, 500, 1000];
const PHONE_MAX = 200;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const LONG = TOUCH ? 1400 : 2048;   // picture long side: keeps the atlas under 4096 (2400 on phones)
const DEFAULT_REF = "pack/test/hills";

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
  const d = Math.min(6, Math.max(1, s * 0.025));   // bevel depth: thin like tanggle's emboss, capped so big pieces stay crisp
  g.lineJoin = "round";
  for (const p of puz.pieces) {
    const ax = p.col * sw, ay = p.row * sh, ox = p.x - puz.pad, oy = p.y - puz.pad;
    const path = new Path2D(); trace(path, p.outline, ox, oy);
    g.save(); g.translate(ax, ay);
    g.save(); g.clip(path); g.drawImage(img, -ox, -oy);
    // cardboard bevel: light on the top-left inner edge, shade on the bottom-right (outline strokes shifted, clipped to the piece)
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
  return { ...puz, W, H, L, img, atlas, shadow, seed, count };
}

// Free table slots outside the build zone, shuffled. The table grows until every piece has a slot.
function scatterSlots(puz, portrait, r) {
  const { W, H, cw, ch, pad } = puz;
  const sx = cw + pad * 1.4, sy = ch + pad * 1.4;
  let t, slots;
  for (let k = 0; ; k += 0.15) {
    t = portrait ? { x0: -(0.2 + k) * W, x1: (1.2 + k) * W, y0: -(1.15 + k) * H, y1: (2.15 + k) * H }
      : { x0: -(0.6 + k) * W, x1: (1.6 + k) * W, y0: -(0.45 + k) * H, y1: (1.45 + k) * H };
    slots = [];
    for (let y = t.y0; y + sy <= t.y1; y += sy) for (let x = t.x0; x + sx <= t.x1; x += sx)
      if (x + sx < -pad || x > W + pad || y + sy < -pad || y > H + pad) slots.push([x + pad * 0.7, y + pad * 0.7]);
    if (slots.length >= puz.pieces.length) break;
  }
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  return { slots, table: t };
}

// Three sorting trays beside the table: a column on the left (landscape) or a row on top (portrait).
// The Edges tray gets half the space.
const TRAY_SHARE = [0.5, 0.25, 0.25];
function trayRects(puz, t, portrait) {
  const { W, H, pad, cw, ch, cols, rows } = puz, { sx, sy } = trayStep(puz), out = [];
  const gaps = pad * (TRAY_SHARE.length - 1);
  const edgeArea = (2 * (cols + rows) - 4) * 0.81 * sx * sy;   // all edge pieces at 90% spacing
  if (portrait) {
    const free = t.x1 - t.x0 - gaps, th = Math.max(0.5 * H, 2 * sy + pad, edgeArea / (free * TRAY_SHARE[0]) + ch + pad * 1.6);
    let x = t.x0;
    for (const f of TRAY_SHARE) { out.push({ x0: x, x1: x + free * f, y0: t.y0 - pad - th, y1: t.y0 - pad }); x += free * f + pad; }
  } else {
    const free = t.y1 - t.y0 - gaps, tw = Math.max(0.55 * W, 2 * sx + pad, edgeArea / (free * TRAY_SHARE[0]) + cw + pad * 1.2);
    let y = t.y0;
    for (const f of TRAY_SHARE) { out.push({ x0: t.x0 - pad - tw, x1: t.x0 - pad, y0: y, y1: y + free * f }); y += free * f + pad; }
  }
  return out;
}
const trayStep = ({ cw, ch, pad }) => ({ sx: cw + pad * 0.9, sy: ch + pad * 0.9 });
const isEdge = (b, i) => { const c = i % b.cols, r = (i / b.cols) | 0; return c === 0 || r === 0 || c === b.cols - 1 || r === b.rows - 1; };

class Desk extends Phaser.Scene {
  constructor() { super("desk"); }

  init(data) {
    this.saved = data.save ?? null;
    this.item = data.item; this.picture = data.picture;
    this.count = this.saved?.count ?? data.count ?? Number(params.get("n") ?? 48);
    this.seed = this.saved?.seed ?? data.seed ?? Number(params.get("seed") ?? (Date.now() % 1e9));
  }

  create() {
    const cam = this.cameras.main;
    const portrait = cam.height > cam.width;
    const puz = (this.puz = makePuzzle(this.count, this.seed, this.picture));
    const r = rng(this.seed ^ 0x9e37);
    const { slots, table } = scatterSlots(puz, portrait, r);
    this.table = table;
    this.trays = trayRects(puz, table, portrait).map((rect) => ({ ...rect, list: [] }));
    const box = (all) => { const m = puz.pad * 0.5; return { x0: Math.min(...all.map((q) => q.x0)) - m, x1: Math.max(...all.map((q) => q.x1)) + m, y0: Math.min(...all.map((q) => q.y0)) - m, y1: Math.max(...all.map((q) => q.y1)) + m }; };
    this.views = { open: box([table, ...this.trays]), closed: box([table]) };
    // phones keep the trays in a drawer (closed at start) so the table gets the room
    this.drawer = portrait;
    this.traysOpen = !portrait;
    this.view = this.traysOpen ? this.views.open : this.views.closed;
    let b;
    if (this.saved) {
      b = this.board = load(this.saved.board, puz.cw, puz.ch);
      this.saved.trays.forEach((list, k) => (this.trays[k].list = list.slice()));
    } else {
      b = this.board = createBoard(puz.cols, puz.rows, puz.cw, puz.ch);
      puz.pieces.forEach((p, i) => {
        const [x, y] = slots[i];
        b.x[i] = x + (r() - 0.5) * puz.pad * 0.6;
        b.y[i] = y + (r() - 0.5) * puz.pad * 0.6;
      });
    }

    for (const key of ["atlas", "shadow", "picture"]) if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.addCanvas("atlas", puz.atlas), stex = this.textures.addCanvas("shadow", puz.shadow);
    for (const p of puz.pieces) {
      tex.add(p.i, 0, p.frame.x, p.frame.y, p.frame.w, p.frame.h);
      stex.add(p.i, 0, Math.floor(p.frame.x / 2), Math.floor(p.frame.y / 2), Math.floor(p.frame.w / 2), Math.floor(p.frame.h / 2));
    }
    this.textures.addCanvas("picture", puz.img);
    for (const [key, make] of [["wood", woodTile], ["spark", sparkDot]]) if (!this.textures.exists(key)) this.textures.addCanvas(key, make());

    this.drawDesk();
    this.shadowLayer = this.add.layer();
    this.pieceLayer = this.add.layer();
    this.shadows = []; this.sprites = [];
    for (const p of puz.pieces) {
      this.shadows.push(this.shadowLayer.add(this.add.image(0, 0, "shadow", p.i).setOrigin(0).setScale(2).setAlpha(SHADOW_A)));
      this.sprites.push(this.pieceLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0)));
    }
    // see-through picture over the build zone while the preview is held
    this.ghost = this.add.image(0, 0, "picture").setOrigin(0).setAlpha(0).setDepth(1e9);
    // little sparkles when pieces snap together
    const ps = Math.min(puz.cw, puz.ch);
    this.sparks = this.add.particles(0, 0, "spark", { emitting: false, lifespan: 520, speed: { min: ps * 0.6, max: ps * 1.6 }, scale: { start: (ps * 0.22) / 64, end: 0 },
      alpha: { start: 0.95, end: 0 }, blendMode: "ADD" }).setDepth(1e9 + 2);
    this.lift = null;
    this.top = 0;
    if (this.saved) {   // keep stacking order: bigger groups (usually the work in progress) lower, loose pieces on top
      const roots = [...new Set(puz.pieces.map((p) => find(b, p.i)))].sort((a, c) => group(b, c).length - group(b, a).length);
      for (const g of roots) this.raise(g);
    }
    this.fit(false);
    this.syncAll();
    this.setTrays(this.traysOpen, false);

    this.drag = null; this.pan = null; this.pinch = null;
    this.input.addPointer(1);
    this.input.on("pointerdown", (p) => this.down(p));
    this.input.on("pointermove", (p) => this.move(p));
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
    ui.newPuzzle(this);
    if (!this.saved) this.saveSoon();
  }

  // Desk until the Cake Tower style art exists: procedural wood planks, a paper sheet with washi tape for the build zone,
  // and wooden trays. All drawn in code.
  drawDesk() {
    const v = this.view, { W, H, pad } = this.puz, L = Math.max(W, H), s = Math.min(this.puz.cw, this.puz.ch);
    // wood tiles covering the view and the zoomed-out margin (a TileSprite would allocate a world-sized canvas)
    const tw = L * 0.7, span = Math.max(v.x1 - v.x0, v.y1 - v.y0), cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    for (let y = Math.floor((cy - span) / tw) * tw; y < cy + span; y += tw)
      for (let x = Math.floor((cx - span) / tw) * tw; x < cx + span; x += tw) this.add.image(x, y, "wood").setOrigin(0).setScale(tw / 1024);
    // paper sheet under the build zone: soft layered shadow, sheet, tape on two corners
    const g = this.add.graphics(), m = pad * 0.6;
    for (let k = 6; k >= 1; k--) g.fillStyle(0x3c2410, 0.035).fillRoundedRect(-m - k * s * 0.02 + s * 0.03, -m - k * s * 0.02 + s * 0.05, W + 2 * m + k * s * 0.04, H + 2 * m + k * s * 0.04, s * 0.08);
    g.fillStyle(0xfbf5ea, 1).fillRect(-m, -m, W + 2 * m, H + 2 * m);
    g.lineStyle(Math.max(2, s * 0.02), 0xe9dcc6, 1).strokeRect(-m, -m, W + 2 * m, H + 2 * m);
    const tape = (x, y, angle, color) => this.add.rectangle(x, y, L * 0.12, L * 0.035, color, 0.78).setAngle(angle);
    tape(-m + L * 0.02, -m + L * 0.01, -38, 0xf6b7c8); tape(W + m - L * 0.02, H + m - L * 0.01, -38, 0xa9d8c0);
    // wooden trays: rim, recessed floor, shade along the inner top-left
    const tg = this.add.graphics(), r = pad * 0.45, rim = Math.max(4, pad * 0.18);
    this.trayArt = [tg];
    this.trays.forEach((t, k) => {
      const w = t.x1 - t.x0, h = t.y1 - t.y0;
      for (let q = 4; q >= 1; q--) tg.fillStyle(0x3c2410, 0.06).fillRoundedRect(t.x0 - q * rim * 0.3 + rim * 0.3, t.y0 - q * rim * 0.3 + rim * 0.6, w + q * rim * 0.6, h + q * rim * 0.6, r);
      tg.fillStyle(0xa47148, 1).fillRoundedRect(t.x0, t.y0, w, h, r);
      tg.fillStyle(0x7d5233, 1).fillRoundedRect(t.x0 + rim, t.y0 + rim, w - 2 * rim, h - 2 * rim, r * 0.7);
      tg.fillStyle(0x4a2c14, 0.25).fillRect(t.x0 + rim, t.y0 + rim, w - 2 * rim, rim * 0.8).fillRect(t.x0 + rim, t.y0 + rim, rim * 0.8, h - 2 * rim);
      tg.lineStyle(Math.max(2, rim * 0.25), 0xd8a878, 0.7).strokeRoundedRect(t.x0 + rim * 0.15, t.y0 + rim * 0.15, w - rim * 0.3, h - rim * 0.3, r);
      this.trayArt.push(this.add.text(t.x0 + rim * 1.6, t.y1 - rim * 1.3, k === 0 ? "Edges" : `Tray ${k + 1}`, { fontFamily: "Fredoka, system-ui, sans-serif", fontStyle: "600", fontSize: `${Math.round(s * 0.28)}px`, color: "#f3dcc0" })
        .setOrigin(0, 1).setAlpha(0.85));
    });
  }

  // ---- camera ----
  // the HUD bar sits over the top of the canvas: fit the view below it
  hudH() { return ((document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0) + 8) * DPR; }
  fitZoom(rect = this.view) {
    const cam = this.cameras.main;
    return Math.min(cam.width / (rect.x1 - rect.x0), (cam.height - this.hudH()) / (rect.y1 - rect.y0));
  }
  zoomRange() { const f = this.fitZoom(); return [f * 0.7, Math.max(f * 2, (220 * DPR) / this.puz.cw)]; }
  fit(animate, rect = this.view) {
    const cam = this.cameras.main, z = this.fitZoom(rect);
    const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2 - this.hudH() / (2 * z);
    if (!animate || REDUCED) { cam.setZoom(z); cam.centerOn(cx, cy); return; }
    this.tweens.add({ targets: cam, zoom: z, scrollX: cx - cam.width / 2, scrollY: cy - cam.height / 2, duration: 900, ease: "Sine.easeInOut" });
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
      const L = this.lift?.set.has(m) ? this.lift : null, k = L ? L.k : 1, h = L ? L.h : 0;   // only the pieces that were picked up
      const off = ((3 + 11 * h) * DPR) / z;
      let x = b.x[m] - pad, y = b.y[m] - pad;
      if (L) { x = L.ax + (x - L.ax) * k; y = L.ay + (y - L.ay) * k; }
      this.sprites[m].setPosition(x, y).setScale(k);
      this.shadows[m].setPosition(x + off * 0.5, y + off).setScale(2 * k * (1 + 0.03 * h)).setAlpha(this.finished ? 0.18 : SHADOW_A - 0.12 * h);
    }
  }
  endLift() {
    const L = this.lift;
    if (!L) return;
    this.tweens.killTweensOf(L);
    this.lift = null;
    this.sync(L.i);
  }
  // tween the lift of piece i's group to scale k / height h; then optional chained step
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
  }
  hit(wx, wy) {
    const { pad, cw, ch, pieces } = this.puz, b = this.board, ctx = hitCtx;
    let best = -1, bestDepth = -1;
    for (let i = 0; i < pieces.length; i++) {
      const lx = wx - b.x[i], ly = wy - b.y[i];
      if (lx < -pad || ly < -pad || lx > cw + pad || ly > ch + pad) continue;
      if (!this.sprites[i].visible) continue;
      const d = this.sprites[i].depth;
      if (d >= bestDepth && ctx.isPointInPath(pieces[i].path, lx, ly)) { best = i; bestDepth = d; }
    }
    return best;
  }
  raise(i) {
    for (const k of group(this.board, i)) { this.sprites[k].setDepth(++this.top); this.shadows[k].setDepth(this.top); }
  }

  // Drawer (phones): closed trays and the pieces filed in them are hidden and left out of the view.
  setTrays(open, animate = true) {
    this.traysOpen = open;
    for (const o of this.trayArt) o.setVisible(open);
    for (const t of this.trays) for (const i of t.list) { this.sprites[i].setVisible(open); this.shadows[i].setVisible(open); }
    this.view = open ? this.views.open : this.views.closed;
    ui.traysChanged(this);   // first: the label width can change how many rows the HUD wraps to
    this.fit(animate);
  }

  // ---- trays: loose pieces dropped in a tray line up in its grid; groups just rest there ----
  trayAt(i) {
    if (!this.traysOpen) return -1;
    const x = this.board.x[i] + this.puz.cw / 2, y = this.board.y[i] + this.puz.ch / 2;
    return this.trays.findIndex((t) => x > t.x0 && x < t.x1 && y > t.y0 && y < t.y1);
  }
  layoutTray(k) {
    const t = this.trays[k], { pad } = this.puz, b = this.board, n = t.list.length;
    let { sx, sy } = trayStep(this.puz), cols, rows;
    for (let f = 1; ; f -= 0.05) {   // a full tray packs tighter (pieces overlap a little) so every piece stays visible
      cols = Math.max(1, Math.floor((t.x1 - t.x0 - pad * 1.2 - this.puz.cw) / (sx * f)) + 1);
      rows = Math.max(1, Math.floor((t.y1 - t.y0 - pad * 1.6 - this.puz.ch) / (sy * f)) + 1);
      if (cols * rows >= n || f < 0.4) { sx *= f; sy *= f; break; }
    }
    t.list.forEach((i, m) => {
      const slot = Math.min(m, cols * rows - 1), extra = m - slot;     // still too full: stack the rest on the last slot
      b.x[i] = t.x0 + pad * 0.6 + (slot % cols) * sx + extra * pad * 0.15;
      b.y[i] = t.y0 + pad * 0.6 + Math.floor(slot / cols) * sy + extra * pad * 0.15;
      this.sync(i);
    });
    for (const i of t.list) this.raise(i);
  }
  leaveTray(i) {
    const t = this.trays.find((q) => q.list.includes(i));
    if (!t) return;
    t.list.splice(t.list.indexOf(i), 1);
    this.layoutTray(this.trays.indexOf(t));
  }
  // HUD button: every loose edge piece not already in a tray goes to the Edges tray
  edgesToTray() {
    if (!this.traysOpen) this.setTrays(true);
    const b = this.board, inTray = new Set(this.trays.flatMap((t) => t.list));
    const edges = this.puz.pieces.map((p) => p.i).filter((i) => isEdge(b, i) && group(b, i).length === 1 && !inTray.has(i));
    this.trays[0].list.push(...edges);
    this.layoutTray(0);
    this.saveSoon();
    return edges.length;
  }

  // ---- input ----
  down(p) {
    if (this.finished) return;
    const ptrs = [this.input.pointer1, this.input.pointer2].filter((q) => q.isDown);
    if (ptrs.length === 2) {                        // second finger: pinch zoom instead of dragging
      if (this.drag) this.drop();
      this.pan = null;
      const [a, c] = ptrs, mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      this.pinch = { d0: Phaser.Math.Distance.Between(a.x, a.y, c.x, c.y), z0: this.cameras.main.zoom, world: this.toWorld(mid.x, mid.y) };
      return;
    }
    const w = this.toWorld(p.x, p.y), i = this.hit(w.x, w.y);
    if (i >= 0) {
      this.drag = { i, x: w.x, y: w.y, id: p.id };
      this.leaveTray(i);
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
    } else if (this.drag && p.id === this.drag.id) {
      const w = this.toWorld(p.x, p.y);
      moveGroup(this.board, this.drag.i, w.x - this.drag.x, w.y - this.drag.y);
      this.drag.x = w.x; this.drag.y = w.y;
      if (this.lift) { this.lift.ax = w.x; this.lift.ay = w.y; }
      this.sync(this.drag.i);
    } else if (this.pan && p.id === this.pan.id) {
      cam.scrollX = this.pan.sx - (p.x - this.pan.x) / cam.zoom;
      cam.scrollY = this.pan.sy - (p.y - this.pan.y) / cam.zoom;
    }
  }
  up(p) {
    if (this.pinch) { if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinch = null; return; }
    if (this.drag && p.id === this.drag.id) this.drop();
    if (this.pan && p.id === this.pan.id) this.pan = null;
  }
  drop() {
    const i = this.drag.i, s = Math.min(this.puz.cw, this.puz.ch);
    this.drag = null;
    const tol = Math.min(s * 0.3, (24 * DPR) / this.cameras.main.zoom);   // ~24 screen px, never more than 30% of a piece
    const joined = snap(this.board, i, tol);
    const L = this.lift, cx = this.board.x[i] + this.puz.cw / 2, cy = this.board.y[i] + this.puz.ch / 2;
    if (L) { L.ax = cx; L.ay = cy; }
    if (joined) {
      for (const k of group(this.board, i)) this.leaveTray(k);          // a tray piece that got joined leaves its tray
      this.raise(i);
      // set down, then a small pop and sparkles at the joint
      this.liftTo(1, 0, 70, "Sine.easeIn", () => this.liftTo(1.03, 0.1, 80, "Sine.easeOut", () => this.liftTo(1, 0, 160, "Back.easeOut")));
      if (!REDUCED) this.sparks.explode(joined >= 6 ? 16 : 9, cx, cy);
      if (!done(this.board)) audio.play(joined >= Math.max(6, this.puz.pieces.length * 0.1) ? "chime" : "click");
    } else {
      this.liftTo(1, 0, 150);
      const k = group(this.board, i).length === 1 ? this.trayAt(i) : -1;
      if (k >= 0) { this.endLift(); this.trays[k].list.push(i); this.layoutTray(k); }
    }
    this.sync(i);
    window.pdEvents?.push({ t: "drop", i, joined });
    if (done(this.board)) this.finish();
    this.saveSoon();
  }
  finish() {
    this.finished = performance.now();
    this.clock.base = this.elapsed(); this.clock.since = 0;
    const { W, H, pad } = this.puz, m = 0.12;
    this.fit(true, { x0: -W * m - pad, x1: W * (1 + m) + pad, y0: -H * m - pad, y1: H * (1 + m) + pad });
    this.tweens.add({ targets: this.shadows, alpha: 0.18, duration: 600 });
    audio.play("click");
    this.time.delayedCall(250, () => audio.play("finish"));
    // "framed": the seams fade into the whole picture and a simple wooden frame appears around it
    const fw = Math.max(W, H) * 0.035, frame = this.add.graphics().setDepth(1e9 + 1).setAlpha(0);
    frame.fillStyle(0x7a5236, 1).fillRect(-fw, -fw, W + fw * 2, fw).fillRect(-fw, H, W + fw * 2, fw).fillRect(-fw, 0, fw, H).fillRect(W, 0, fw, H);
    frame.lineStyle(fw * 0.12, 0xa57a52, 1).strokeRect(-fw * 0.5, -fw * 0.5, W + fw, H + fw);
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: [this.ghost, frame], alpha: 1, delay: REDUCED ? 0 : 500, duration: REDUCED ? 0 : 1100, ease: "Sine.easeInOut" });
    ui.finished(this, this.clock.base);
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
    if (this.finished) return;
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: this.ghost, alpha: on ? 0.45 : 0, duration: 180 });
  }

  // ---- auto-save (IndexedDB) ----
  snapshot() {
    return { v: 1, count: this.count, seed: this.seed, L: this.puz.L, image: this.item.ref, board: save(this.board),
      trays: this.trays.map((t) => t.list.slice()), elapsed: Math.round(this.elapsed()), finished: !!this.finished, at: Date.now() };
  }
  saveSoon() { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.saveNow(), 400); }
  saveNow() {
    clearTimeout(this.saveTimer);
    pref("clock", JSON.stringify({ seed: this.seed, ms: Math.round(this.elapsed()) }));
    return store.put("current", this.snapshot());
  }

  update() {
    if (this.cameras.main.zoom !== this.shadowZoom) this.syncAll();
    ui.tick(this);
  }
}

const hitCtx = document.createElement("canvas").getContext("2d");
const SHADOW_A = 0.45;

// 1024px seamless light-wood planks (4 per tile, staggered joints, wavy grain, a few knots)
function woodTile() {
  const N = 1024, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d"), r = rng(41), P = N / 4;
  const tones = ["#d8b48b", "#d2ab80", "#dcba92", "#cfa77c"];
  for (let k = 0; k < 4; k++) {
    const y0 = k * P;
    g.fillStyle = tones[k]; g.fillRect(0, y0, N, P);
    for (let l = 0; l < 70; l++) {   // grain: periodic in x so the tile repeats without a seam
      const y = y0 + r() * P, amp = 2 + r() * 6, f = 1 + Math.floor(r() * 3), ph = r() * 6.28;
      g.strokeStyle = `rgba(${120 + r() * 30},${75 + r() * 20},${40},${0.05 + r() * 0.1})`; g.lineWidth = 0.6 + r() * 1.6;
      g.beginPath();
      for (let x = 0; x <= N; x += 8) g.lineTo(x, y + Math.sin((x / N) * Math.PI * 2 * f + ph) * amp);
      g.stroke();
    }
    for (let n = 0; n < 2; n++) {   // knots
      const kx = r() * N, ky = y0 + P * (0.3 + r() * 0.4);
      for (let q = 5; q >= 1; q--) { g.strokeStyle = `rgba(110,65,30,${0.08 + q * 0.02})`; g.lineWidth = 1.2; g.beginPath(); g.ellipse(kx, ky, q * 7, q * 3, 0, 0, 7); g.stroke(); }
    }
    const jx = (k * 389 + 130) % N;   // plank end joint
    g.fillStyle = "rgba(90,55,25,0.35)"; g.fillRect(jx, y0, 2, P);
    g.fillStyle = "rgba(255,240,215,0.25)"; g.fillRect(0, y0 + 1, N, 2);   // light top edge
    g.fillStyle = "rgba(80,48,20,0.4)"; g.fillRect(0, y0 + P - 2, N, 2);    // gap between planks
  }
  return c;
}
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

// ---- DOM UI (stationery look waits on the art style) ----
const ui = {
  init() {
    const sel = $("count");
    for (const n of COUNTS) sel.add(new Option(`${n} pieces`, n));
    sel.value = String(params.get("n") ?? 48);
    $("new").onclick = () => this.openPicker();
    $("again").onclick = () => this.openPicker();
    $("start").onclick = () => this.ask(this.choice, Number(sel.value));
    $("pickClose").onclick = () => { $("picker").hidden = true; };
    $("photoBtn").onclick = () => $("photoFile").click();
    $("photoFile").onchange = async () => {
      const f = $("photoFile").files[0];
      $("photoFile").value = "";
      if (!f) return;
      this.choice = await lib.addPhoto(f);
      await this.renderPicker();
    };
    $("galleryBtn").onclick = () => this.openGallery();
    $("galClose").onclick = () => { $("gallery").hidden = true; };
    $("traysBtn").onclick = () => desk().setTrays(!desk().traysOpen);
    for (const kind of ["music", "sfx"]) {
      const b = $(`${kind}Btn`), show = () => { b.classList.toggle("off", !audio.on[kind]); b.setAttribute("aria-pressed", String(audio.on[kind])); };
      b.onclick = () => { audio.unlock(); audio.set(kind, !audio.on[kind]); show(); };
      show();
    }
    // audio unlocks on the first touch/click/key (browser rule)
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => audio.unlock(), { capture: true });
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      for (const id of ["picker", "gallery", "preview", "warn"]) $(id).hidden = true;
      $("previewBtn").classList.remove("on");
    });
    this.setTimer(pref("timer") === "1");
    $("timerToggle").onclick = () => { this.setTimer($("timer").hidden); pref("timer", $("timer").hidden ? "0" : "1"); };
    $("edges").onclick = () => desk().edgesToTray();
    $("previewBtn").onclick = () => this.setPreview($("preview").hidden);
    $("preview").onclick = () => this.setPreview(false);
    $("warnYes").onclick = () => { $("warn").hidden = true; this.start(...this.pending); };
    $("warnNo").onclick = () => { $("warn").hidden = true; if (desk().finished) $("done").hidden = false; };
    for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => b.blur());
    // hold Space (or press and hold the Preview button) to see the picture over the board
    addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat) { e.preventDefault(); desk()?.showGhost(true); } });
    addEventListener("keyup", (e) => { if (e.code === "Space") desk()?.showGhost(false); });
    let hold;
    $("previewBtn").addEventListener("pointerdown", () => { hold = setTimeout(() => { hold = "on"; desk()?.showGhost(true); }, 350); });
    addEventListener("pointerup", () => { if (hold === "on") { desk()?.showGhost(false); this.skipClick = true; } clearTimeout(hold); hold = null; });
    $("previewBtn").addEventListener("click", (e) => { if (this.skipClick) { this.skipClick = false; e.stopImmediatePropagation(); } }, true);
    document.addEventListener("visibilitychange", () => { desk()?.pause(document.hidden); audio.pause(document.hidden); });
    addEventListener("pagehide", () => desk()?.saveNow());
  },
  setTimer(on) { $("timer").hidden = !on; $("timerToggle").textContent = on ? "Hide timer" : "Show timer"; },
  setPreview(on) {
    $("preview").style.top = `${document.querySelector(".bar").getBoundingClientRect().bottom + 10}px`;   // below the HUD, which wraps on phones
    $("preview").hidden = !on; $("previewBtn").classList.toggle("on", on);
  },
  ask(ref, n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = [ref, n]; $("warnN").textContent = n; $("done").hidden = true; $("picker").hidden = true; $("warn").hidden = false; return; }
    this.start(ref, n);
  },
  async start(ref, n) {
    $("picker").hidden = true; $("done").hidden = true;
    const item = (await lib.find(ref)) ?? (await lib.find(DEFAULT_REF));
    desk().scene.restart({ item, picture: await lib.picture(item, LONG), count: n, seed: Date.now() % 1e9 });
  },

  // ---- picture picker: packs (locked until enough puzzles are finished) and the player's photos ----
  async openPicker() {
    $("done").hidden = true; $("gallery").hidden = true;
    this.choice ??= desk()?.item.ref ?? DEFAULT_REF;
    await this.renderPicker();
    $("picker").hidden = false;
  },
  async renderPicker() {
    const finished = (await lib.gallery()).length, box = $("pickList");
    box.replaceChildren();
    const section = (title, note) => {
      const h = document.createElement("h3"); h.textContent = title;
      if (note) { const n = document.createElement("small"); n.textContent = note; h.append(" ", n); }
      const row = document.createElement("div"); row.className = "tiles";
      box.append(h, row);
      return row;
    };
    const tile = (row, ref, src, title, locked) => {
      const b = document.createElement("button");
      b.className = "tile" + (ref === this.choice ? " sel" : ""); b.disabled = locked; b.dataset.ref = ref;
      const im = document.createElement("img"); im.src = src; im.alt = "";
      const t = document.createElement("span"); t.textContent = title;
      b.append(im, t);
      b.onclick = () => { this.choice = ref; for (const o of box.querySelectorAll(".tile")) o.classList.toggle("sel", o === b); };
      row.append(b);
    };
    const mine = section("Your photos", "stay on this device, never uploaded");
    for (const id of await lib.photos()) {
      const blob = await store.get(`photo:${id}`);
      if (blob) tile(mine, `photo/${id}`, URL.createObjectURL(blob), "Photo", false);
    }
    for (const pack of await lib.loadPacks()) {
      const left = pack.unlock - finished;
      const row = section(pack.title, left > 0 ? `finish ${left} more puzzle${left > 1 ? "s" : ""} to unlock` : "");
      for (const img of pack.images) tile(row, `pack/${pack.id}/${img.id}`, `packs/${img.src}`, img.title, left > 0);
    }
  },

  // ---- gallery of finished puzzles ----
  async openGallery() {
    $("picker").hidden = true; $("done").hidden = true;
    const list = await lib.gallery(), box = $("galList");
    box.replaceChildren();
    if (!list.length) { const p = document.createElement("p"); p.textContent = "Finish a puzzle and it gets framed here."; box.append(p); }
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
  galleryChanged(list) { $("galleryBtn").textContent = `Gallery (${list.length})`; },
  traysChanged(s) { $("traysBtn").hidden = !s.drawer; $("traysBtn").textContent = s.traysOpen ? "Hide trays" : "Trays"; },
  newPuzzle(s) {
    $("done").hidden = true;
    $("count").value = String(COUNTS.includes(s.count) ? s.count : $("count").value);
    $("info").textContent = `${s.item.title} · ${s.puz.pieces.length} pieces`;
    const c = document.createElement("canvas"), w = 480;
    c.width = w; c.height = Math.round(w * s.puz.H / s.puz.W);
    c.getContext("2d").drawImage(s.puz.img, 0, 0, c.width, c.height);
    $("previewImg").src = c.toDataURL("image/jpeg", 0.85);
    this.tick(s);
  },
  tick(s) {
    if (!$("timer").hidden) $("timer").textContent = fmt(s.elapsed());
  },
  finished(s, ms) {
    $("doneText").textContent = `${s.item.title} · ${s.puz.pieces.length} pieces · ${fmt(ms)}`;
    $("doneGame").replaceChildren(...(s.item.game ? [gameLink(s.item.game)] : []));
    setTimeout(() => { if ($("warn").hidden) $("done").hidden = false; }, 900);
  },
};
// "Play Cake Tower" for pictures from Angel's games (a link only once the game has a public page)
function gameLink(g) {
  if (!g.url) { const t = document.createElement("span"); t.className = "game"; t.textContent = `${g.name}: coming soon`; return t; }
  const a = document.createElement("a"); a.className = "game"; a.href = g.url; a.target = "_blank"; a.rel = "noopener";
  a.textContent = `Play ${g.name}`;
  return a;
}
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
let game;
const desk = () => game?.scene.getScene("desk");

ui.init();
// the page can start at 0x0 (hidden tab, early headless load)
await new Promise((r) => { const f = () => (innerWidth > 0 && innerHeight > 0 ? r() : requestAnimationFrame(f)); f(); });
// resume the saved puzzle unless it is finished, ?new is set, or the URL asks for a different one
const saved = await store.get("current");
const wantsOther = (params.has("n") && (Number(params.get("n")) !== saved?.count || (params.has("seed") && Number(params.get("seed")) !== saved?.seed)))
  || (params.has("img") && params.get("img") !== saved?.image);
let resume = saved?.v === 1 && saved.image !== "test" && !saved.finished && !params.has("new") && !wantsOther ? saved : null;
let item = await lib.find(resume?.image ?? params.get("img") ?? DEFAULT_REF);
if (!item) { resume = null; item = await lib.find(DEFAULT_REF); }   // e.g. a photo that was dropped
const picture = await lib.picture(item, resume?.L ?? LONG);
if (location.search) history.replaceState(null, "", location.pathname);   // URL options apply once; a reload resumes
ui.galleryChanged(await lib.gallery());
game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: "game",
  backgroundColor: "#b98e64",
  banner: false,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * DPR, height: innerHeight * DPR, zoom: 1 / DPR },
});
game.scene.add("desk", Desk, true, { save: resume, item, picture });
addEventListener("resize", () => game.scale.resize(innerWidth * DPR, innerHeight * DPR));

// Debug/test hooks for tools/solve.mjs and tools/m2check.mjs.
window.pd = {
  game, DPR, store, lib, audio, renderPreview,
  get scene() { return desk(); },
  // CSS px on the page for piece i's cell centre, and for where it belongs next to piece j
  at(i) { const s = this.scene, b = s.board, p = s.toScreen(b.x[i] + s.puz.cw / 2, b.y[i] + s.puz.ch / 2); return [p.x / DPR, p.y / DPR]; },
  goal(i, j) {
    const s = this.scene, b = s.board, c = b.cols;
    const p = s.toScreen(b.x[j] + ((i % c) - (j % c)) * b.cw + s.puz.cw / 2, b.y[j] + (((i / c) | 0) - ((j / c) | 0)) * b.ch + s.puz.ch / 2);
    return [p.x / DPR, p.y / DPR];
  },
  tray(k) { const s = this.scene, t = s.trays[k], p = s.toScreen((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2); return [p.x / DPR, p.y / DPR]; },
  state() {
    const s = this.scene;
    return { n: s.puz.pieces.length, cols: s.puz.cols, rows: s.puz.rows, groups: new Set(s.sprites.map((_, i) => find(s.board, i))).size,
      done: !!s.finished, zoom: s.cameras.main.zoom, fps: game.loop.actualFps, trays: s.trays.map((t) => t.list.length), resumed: !!s.saved };
  },
};
