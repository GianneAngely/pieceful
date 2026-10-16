// Puzzle Desk M1: jigsaw core on a plain desk. Cut a test image, drag, snap, groups, finish, zoom/pan.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "./board.js";
import * as store from "./store.js";

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TOUCH = matchMedia("(pointer: coarse)").matches;
const COUNTS = [12, 24, 48, 100, 200, 300, 500];
const PHONE_MAX = 200;
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

// Plain test picture until the art packs exist (M3).
function testImage(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#b7a7e6"); sky.addColorStop(0.6, "#f7c9d4"); sky.addColorStop(1, "#ffe6c7");
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = "#fff4b8"; g.beginPath(); g.arc(w * 0.75, h * 0.28, h * 0.11, 0, 7); g.fill();
  g.fillStyle = "rgba(255,255,255,0.85)";
  for (const [x, y, s] of [[0.18, 0.2, 1], [0.42, 0.12, 0.7], [0.9, 0.45, 0.8]]) for (const [dx, dy, r] of [[0, 0, 0.06], [0.05, -0.02, 0.07], [0.1, 0.01, 0.05]])
    { g.beginPath(); g.arc((x + dx * s) * w, (y + dy * s) * h, r * s * h, 0, 7); g.fill(); }
  const hill = (y, amp, col, ph) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * y + Math.sin(x / w * 6.3 + ph) * amp * h);
    g.lineTo(w, h); g.fill();
  };
  hill(0.62, 0.05, "#a9d8c0", 0); hill(0.72, 0.04, "#8cc7a8", 2); hill(0.84, 0.03, "#6fb593", 4);
  g.fillStyle = "#f2b5c4"; g.fillRect(w * 0.2, h * 0.58, w * 0.14, h * 0.16);
  g.fillStyle = "#c97b8e"; g.beginPath(); g.moveTo(w * 0.18, h * 0.59); g.lineTo(w * 0.27, h * 0.47); g.lineTo(w * 0.36, h * 0.59); g.fill();
  g.fillStyle = "#fff8ee"; g.fillRect(w * 0.255, h * 0.65, w * 0.03, h * 0.09);
  for (let k = 0; k < 40; k++) {
    g.fillStyle = ["#ffd1dc", "#fff2a8", "#c9e7ff", "#ffffff"][k % 4];
    g.beginPath(); g.arc(((k * 0.6180339) % 1) * w, h * (0.78 + ((k * 0.381) % 1) * 0.2), h * 0.008, 0, 7); g.fill();
  }
  return c;
}

function makePuzzle(count, seed, L = TOUCH ? 1400 : 2048) {   // L keeps the atlas under 4096 (2400 on phones)
  const W = L, H = Math.round(L * 0.75);
  const img = testImage(W, H);
  const { cols, rows } = gridFor(count, W, H);
  const puz = cut(W, H, cols, rows, seed);
  const sw = Math.ceil(puz.cw + puz.pad * 2), sh = Math.ceil(puz.ch + puz.pad * 2);
  const atlas = document.createElement("canvas");
  atlas.width = cols * sw; atlas.height = rows * sh;
  const g = atlas.getContext("2d");
  for (const p of puz.pieces) {
    const ax = p.col * sw, ay = p.row * sh, ox = p.x - puz.pad, oy = p.y - puz.pad;
    g.save(); g.translate(ax, ay);
    g.beginPath(); trace(g, p.outline, ox, oy);
    g.save(); g.clip(); g.drawImage(img, -ox, -oy); g.restore();
    g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,0.35)"; g.stroke();
    g.restore();
    p.frame = { x: ax, y: ay, w: sw, h: sh };
    p.path = new Path2D(); trace(p.path, p.outline, p.x, p.y);   // cell-local, for hit tests
  }
  return { ...puz, W, H, L, img, atlas, seed, count };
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
    this.count = this.saved?.count ?? data.count ?? Number(params.get("n") ?? 48);
    this.seed = this.saved?.seed ?? data.seed ?? Number(params.get("seed") ?? (Date.now() % 1e9));
  }

  create() {
    const cam = this.cameras.main;
    const portrait = cam.height > cam.width;
    const puz = (this.puz = makePuzzle(this.count, this.seed, this.saved?.L));
    const r = rng(this.seed ^ 0x9e37);
    const { slots, table } = scatterSlots(puz, portrait, r);
    this.table = table;
    this.trays = trayRects(puz, table, portrait).map((rect) => ({ ...rect, list: [] }));
    const all = [table, ...this.trays];
    const m = puz.pad * 0.5;
    this.view = { x0: Math.min(...all.map((q) => q.x0)) - m, x1: Math.max(...all.map((q) => q.x1)) + m, y0: Math.min(...all.map((q) => q.y0)) - m, y1: Math.max(...all.map((q) => q.y1)) + m };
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

    for (const key of ["atlas", "picture"]) if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.addCanvas("atlas", puz.atlas);
    for (const p of puz.pieces) tex.add(p.i, 0, p.frame.x, p.frame.y, p.frame.w, p.frame.h);
    this.textures.addCanvas("picture", puz.img);

    this.drawDesk();
    this.shadowLayer = this.add.layer();
    this.pieceLayer = this.add.layer();
    this.shadows = []; this.sprites = [];
    for (const p of puz.pieces) {
      this.shadows.push(this.shadowLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0).setTintFill(0x5a3a1e).setAlpha(0.3)));
      this.sprites.push(this.pieceLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0)));
    }
    // see-through picture over the build zone while the preview is held
    this.ghost = this.add.image(0, 0, "picture").setOrigin(0).setAlpha(0).setDepth(1e9);
    this.top = 0;
    if (this.saved) {   // keep stacking order: bigger groups (usually the work in progress) lower, loose pieces on top
      const roots = [...new Set(puz.pieces.map((p) => find(b, p.i)))].sort((a, c) => group(b, c).length - group(b, a).length);
      for (const g of roots) this.raise(g);
    }
    this.fit(false);
    this.syncAll();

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

  // Neutral placeholder desk (final art waits on Angel's style pick): plank lines, build zone, trays.
  drawDesk() {
    const v = this.view, { W, H, pad } = this.puz, g = this.add.graphics();
    const m = Math.max(W, H) * 2, plank = Math.max(W, H) / 6;
    g.lineStyle(Math.max(2, plank * 0.012), 0x8a6142, 0.18);
    for (let y = v.y0 - m; y < v.y1 + m; y += plank) g.lineBetween(v.x0 - m, y, v.x1 + m, y);
    g.fillStyle(0xffffff, 0.12).fillRect(-pad / 2, -pad / 2, W + pad, H + pad);
    g.lineStyle(4, 0xffffff, 0.35).strokeRect(-pad / 2, -pad / 2, W + pad, H + pad);
    const s = Math.min(this.puz.cw, this.puz.ch);
    this.trays.forEach((t, k) => {
      g.fillStyle(0x8a6142, 0.35).fillRoundedRect(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0, pad * 0.4);
      g.lineStyle(Math.max(3, pad * 0.08), 0x6e4a30, 0.6).strokeRoundedRect(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0, pad * 0.4);
      this.add.text(t.x0 + pad * 0.3, t.y1 - pad * 0.25, k === 0 ? "Edges" : `Tray ${k + 1}`, { fontFamily: "system-ui, sans-serif", fontSize: `${Math.round(s * 0.28)}px`, color: "#fff6d8" })
        .setOrigin(0, 1).setAlpha(0.8);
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
    if (!animate) { cam.setZoom(z); cam.centerOn(cx, cy); return; }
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
  sync(i) {
    const { pad } = this.puz, z = this.cameras.main.zoom;
    const lift = this.drag && find(this.board, this.drag.i) === find(this.board, i);
    const off = ((lift ? 9 : 3) * DPR) / z;
    for (const k of group(this.board, i)) {
      const x = this.board.x[k] - pad, y = this.board.y[k] - pad;
      this.sprites[k].setPosition(x, y);
      this.shadows[k].setPosition(x + off * 0.6, y + off);
    }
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
      const d = this.sprites[i].depth;
      if (d >= bestDepth && ctx.isPointInPath(pieces[i].path, lx, ly)) { best = i; bestDepth = d; }
    }
    return best;
  }
  raise(i) {
    for (const k of group(this.board, i)) { this.sprites[k].setDepth(++this.top); this.shadows[k].setDepth(this.top); }
  }

  // ---- trays: loose pieces dropped in a tray line up in its grid; groups just rest there ----
  trayAt(i) {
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
      this.raise(i); this.sync(i);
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
    if (joined) {
      for (const k of group(this.board, i)) this.leaveTray(k);          // a tray piece that got joined leaves its tray
      this.raise(i);
    } else if (group(this.board, i).length === 1) {
      const k = this.trayAt(i);
      if (k >= 0) { this.trays[k].list.push(i); this.layoutTray(k); }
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
    ui.finished(this, this.clock.base);
  }
  elapsed() { return this.clock.base + (this.clock.since ? performance.now() - this.clock.since : 0); }
  pause(hidden) {
    if (hidden && this.clock.since) { this.clock.base = this.elapsed(); this.clock.since = 0; this.saveNow(); }
    if (!hidden && this.started && !this.finished && !this.clock.since) this.clock.since = performance.now();
  }
  showGhost(on) {
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: this.ghost, alpha: on ? 0.45 : 0, duration: 180 });
  }

  // ---- auto-save (IndexedDB) ----
  snapshot() {
    return { v: 1, count: this.count, seed: this.seed, L: this.puz.L, image: "test", board: save(this.board),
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
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`puzzledesk.${k}`); localStorage.setItem(`puzzledesk.${k}`, v); } catch {} };

// ---- DOM UI (stationery look waits on the art style) ----
const ui = {
  init() {
    const sel = $("count");
    for (const n of COUNTS) sel.add(new Option(`${n} pieces`, n));
    sel.value = String(params.get("n") ?? 48);
    $("new").onclick = () => this.ask(Number(sel.value));
    $("again").onclick = () => this.ask(Number(sel.value));
    this.setTimer(pref("timer") === "1");
    $("timerToggle").onclick = () => { this.setTimer($("timer").hidden); pref("timer", $("timer").hidden ? "0" : "1"); };
    $("edges").onclick = () => desk().edgesToTray();
    $("previewBtn").onclick = () => this.setPreview($("preview").hidden);
    $("preview").onclick = () => this.setPreview(false);
    $("warnYes").onclick = () => { $("warn").hidden = true; this.start(this.pending); };
    $("warnNo").onclick = () => { $("warn").hidden = true; if (desk().finished) $("done").hidden = false; };
    for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => b.blur());
    // hold Space (or press and hold the Preview button) to see the picture over the board
    addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat) { e.preventDefault(); desk()?.showGhost(true); } });
    addEventListener("keyup", (e) => { if (e.code === "Space") desk()?.showGhost(false); });
    let hold;
    $("previewBtn").addEventListener("pointerdown", () => { hold = setTimeout(() => { hold = "on"; desk()?.showGhost(true); }, 350); });
    addEventListener("pointerup", () => { if (hold === "on") { desk()?.showGhost(false); this.skipClick = true; } clearTimeout(hold); hold = null; });
    $("previewBtn").addEventListener("click", (e) => { if (this.skipClick) { this.skipClick = false; e.stopImmediatePropagation(); } }, true);
    document.addEventListener("visibilitychange", () => desk()?.pause(document.hidden));
    addEventListener("pagehide", () => desk()?.saveNow());
  },
  setTimer(on) { $("timer").hidden = !on; $("timerToggle").textContent = on ? "Hide timer" : "Show timer"; },
  setPreview(on) {
    $("preview").style.top = `${document.querySelector(".bar").getBoundingClientRect().bottom + 10}px`;   // below the HUD, which wraps on phones
    $("preview").hidden = !on; $("previewBtn").classList.toggle("on", on);
  },
  ask(n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = n; $("warnN").textContent = n; $("done").hidden = true; $("warn").hidden = false; return; }
    this.start(n);
  },
  start(n) { $("done").hidden = true; desk().scene.restart({ count: n, seed: Date.now() % 1e9 }); },
  newPuzzle(s) {
    $("done").hidden = true;
    $("count").value = String(COUNTS.includes(s.count) ? s.count : $("count").value);
    $("info").textContent = `${s.puz.pieces.length} pieces`;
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
    $("doneText").textContent = `${s.puz.pieces.length} pieces · ${fmt(ms)}`;
    setTimeout(() => { if ($("warn").hidden) $("done").hidden = false; }, 900);
  },
};
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
let game;
const desk = () => game?.scene.getScene("desk");

ui.init();
// the page can start at 0x0 (hidden tab, early headless load)
await new Promise((r) => { const f = () => (innerWidth > 0 && innerHeight > 0 ? r() : requestAnimationFrame(f)); f(); });
// resume the saved puzzle unless it is finished, ?new is set, or the URL asks for a different one
const saved = await store.get("current");
const wantsOther = params.has("n") && (Number(params.get("n")) !== saved?.count || (params.has("seed") && Number(params.get("seed")) !== saved?.seed));
const resume = saved?.v === 1 && !saved.finished && !params.has("new") && !wantsOther ? saved : null;
game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: "game",
  backgroundColor: "#c9a27a",
  banner: false,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * DPR, height: innerHeight * DPR, zoom: 1 / DPR },
});
game.scene.add("desk", Desk, true, { save: resume });
addEventListener("resize", () => game.scale.resize(innerWidth * DPR, innerHeight * DPR));

// Debug/test hooks for tools/solve.mjs and tools/m2check.mjs.
window.pd = {
  game, DPR, store,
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
