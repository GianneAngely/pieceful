// Pieceful: cut a picture into jigsaw pieces on a desk; drag, snap, groups, trays, preview, save, gallery.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "./board.js";
const R1 = (v) => Math.round(v * 10) / 10;   // time-lapse positions, 0.1 px
import * as store from "./store.js";
import * as lib from "./library.js";
import { audio, renderPreview, TRACKS } from "./audio.js";

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TOUCH = matchMedia("(pointer: coarse)").matches;
const COUNTS = [12, 24, 48, 100, 200, 300, 500, 1000];
const PHONE_MAX = 200;
const OS_REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
let REDUCED = OS_REDUCED;   // OS setting or the player's "Reduce motion" box (set in ui.init)
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const LONG = TOUCH ? 1400 : 2048;   // picture long side: keeps the atlas under 4096 (2400 on phones)
const DEFAULT_REF = "pack/cafe/storefront";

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
  if (r) for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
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

  preload() {
    for (const name of ["tray", "paper", "frame", "washi-0", "washi-1", "cat", "mug", "plant", "pencils"]) if (!this.textures.exists(name)) this.load.image(name, `assets/art/${name}.webp`);
    if (!this.textures.exists("desk-wood")) this.load.image("desk-wood", "assets/art/desk-wood.jpg");
  }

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
    if (!this.textures.exists("spark")) this.textures.addCanvas("spark", sparkDot());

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
    // time-lapse recording: start positions + every drop / tray / tidy move (replayed on the finish screen)
    this.rec = this.saved ? this.saved.rec ?? null : { start: [...b.x].flatMap((x, i) => [R1(x), R1(b.y[i])]), ev: [] };
    this.stats = { moves: 0, streak: 0, best: 0, ...(this.saved?.stats ?? {}) };
    this.glows = new Map();
    this.glowPulse = { a: 1 };
    this.tweens.add({ targets: this.glowPulse, a: 0.35, duration: 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut",
      onUpdate: () => { for (const fx of this.glows.values()) if (fx.outerStrength !== undefined) fx.outerStrength = 2 + 5 * this.glowPulse.a; } });
    this.forceGlow = false;
    ui.newPuzzle(this);
    this.updateGlow();
    if (!this.saved) this.saveSoon();
  }

  // Cake Tower style desk art from Flow (tools/process_art.py): wood planks, a paper sheet with washi tape under the
  // build zone, wooden trays. Paper, trays and the finish frame are NineSlices so they stretch to any size.
  drawDesk() {
    const v = this.views.open, { W, H, pad } = this.puz, L = Math.max(W, H), s = Math.min(this.puz.cw, this.puz.ch);
    // wood tiles over the view and the zoomed-out margin, mirrored every other tile so the edges meet seamlessly
    // (a TileSprite would allocate a world-sized canvas)
    this.woodTiles = [];
    const tw = L * 1.1, span = Math.max(v.x1 - v.x0, v.y1 - v.y0) * 1.2, cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    for (let y = Math.floor((cy - span) / tw) * tw; y < cy + span; y += tw)
      for (let x = Math.floor((cx - span) / tw) * tw; x < cx + span; x += tw)
        this.woodTiles.push(this.add.image(x + tw / 2, y + tw / 2, "desk-wood").setScale((tw / 1024) * 1.004).setFlip(Math.round(x / tw) % 2 !== 0, Math.round(y / tw) % 2 !== 0));
    this.setDesk(ui.desk());
    // desk props (cat, mug, plant, pencils) lie ON the desk at the corners of the play area: drawn under the paper,
    // trays and pieces, so they can never cover a piece, a tray or a label at any screen size
    const o = this.views.open;
    const prop = (key, x, y, w, angle) => {
      const im = this.textures.get(key).getSourceImage(), k = w / im.width;
      this.add.image(x + w * 0.02, y + w * 0.04, key).setScale(k).setAngle(angle).setTint(0x3c2410).setAlpha(0.22);   // soft contact shadow
      this.add.image(x, y, key).setScale(k).setAngle(angle);
    };
    prop("cat", o.x0 + L * 0.06, o.y1 + L * 0.04, L * 0.34, 10);
    prop("mug", o.x1 - L * 0.02, o.y1 + L * 0.03, L * 0.2, -8);
    prop("plant", o.x1 + L * 0.04, o.y0 - L * 0.01, L * 0.22, 0);
    prop("pencils", o.x0 - L * 0.02, o.y0 - L * 0.04, L * 0.2, -20);
    // paper sheet under the build zone: soft layered shadow, the sheet, washi tape on two corners
    const g = this.add.graphics(), m = pad * 0.6, k = L / 1024;
    for (let q = 6; q >= 1; q--) g.fillStyle(0x3c2410, 0.035).fillRoundedRect(-m - q * s * 0.02 + s * 0.03, -m - q * s * 0.02 + s * 0.05, W + 2 * m + q * s * 0.04, H + 2 * m + q * s * 0.04, s * 0.08);
    this.add.nineslice(W / 2, H / 2, "paper", null, (W + 2 * m) / k, (H + 2 * m) / k, 50, 50, 50, 50).setScale(k);
    const tape = (x, y, key) => this.add.image(x, y, key).setScale((L * 0.14) / 260).setAngle(48);
    tape(-m + L * 0.015, -m + L * 0.005, "washi-0"); tape(W + m - L * 0.015, H + m - L * 0.005, "washi-1");
    // wooden trays with a soft shadow; the rim scales with the piece size
    const tg = this.add.graphics(), rim = Math.max(4, pad * 0.18), tk = Math.max(0.4, pad / 70);
    this.trayArt = [tg];
    this.trays.forEach((t, n) => {
      const w = t.x1 - t.x0, h = t.y1 - t.y0;
      for (let q = 4; q >= 1; q--) tg.fillStyle(0x3c2410, 0.06).fillRoundedRect(t.x0 - q * rim * 0.3 + rim * 0.3, t.y0 - q * rim * 0.3 + rim * 0.6, w + q * rim * 0.6, h + q * rim * 0.6, pad * 0.45);
      this.trayArt.push(this.add.nineslice(t.x0 + w / 2, t.y0 + h / 2, "tray", null, w / tk, h / tk, 110, 110, 110, 110).setScale(tk));
      // name tag: a cream stationery label clipped onto the tray's top rim (outside the piece area), dark ink,
      // kept at a readable size on screen by scaleLabels()
      const fs = Math.round(s * 0.3), text = this.add.text(0, 0, "", { fontFamily: "Fredoka, system-ui, sans-serif", fontStyle: "700", fontSize: `${fs}px`, color: "#4a2814", resolution: 2 }).setOrigin(0, 0.5);
      const tag = this.add.container(t.x0 + rim * 2.6, t.y0 + rim * 0.4, [this.add.graphics(), text]);
      tag.setDepth(1e9 - 1);   // always above the pieces filed in the tray
      tag.fs = fs; tag.maxW = w - rim * 5; tag.name0 = n === 0 ? "Edges" : `Tray ${n + 1}`;
      t.tag = tag;
      this.trayArt.push(tag);
    });
    this.trays.forEach((t) => this.labelTray(t));
  }
  labelTray(t) {
    const tag = t.tag, [g, text] = tag.list, n = t.list.length;
    text.setText(n ? `${tag.name0} · ${n}` : tag.name0);
    const px = tag.fs * 0.55, h = tag.fs * 1.5, w = text.width + px * 2, r = h / 2, line = Math.max(2, tag.fs * 0.11);
    text.setPosition(px, 0);
    g.clear().fillStyle(0x3c2410, 0.25).fillRoundedRect(line, -h / 2 + line * 1.4, w, h, r)
      .fillStyle(0xfff8ee, 1).fillRoundedRect(0, -h / 2, w, h, r).lineStyle(line, 0x7a4a2e, 1).strokeRoundedRect(0, -h / 2, w, h, r);
    tag.w = w;
    this.scaleLabels();
  }
  // tray tags never shrink below ~15 CSS px text on screen (zoomed out, phones) and never grow wider than their tray
  scaleLabels() {
    const z = this.cameras.main.zoom;
    for (const t of this.trays ?? []) {
      const tag = t.tag;
      if (!tag?.w) continue;
      const k = Math.min(Math.max(1, (15 * DPR) / (tag.fs * z)), Math.max(1, tag.maxW / tag.w));
      tag.setScale(k);
    }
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
    this.scaleLabels();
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

  // Desk surface the player picked: tinted wood, or a plain colour like tanggle's backgrounds
  setDesk(d) {
    const wood = d.kind === "wood";
    for (const t of this.woodTiles) t.setVisible(wood).setTint(wood ? d.tint : 0xffffff);
    this.cameras.main.setBackgroundColor(wood ? "#8a6448" : d.color);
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
    if (t.tag) this.labelTray(t);
    this.record(t.list);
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

  // HUD button: loose single pieces (not in a tray) glide back into neat rows around the paper
  tidy() {
    if (this.finished) return 0;
    const b = this.board, inTray = new Set(this.trays.flatMap((t) => t.list));
    const loose = this.puz.pieces.map((p) => p.i).filter((i) => group(b, i).length === 1 && !inTray.has(i));
    const portrait = this.cameras.main.height > this.cameras.main.width;
    const { W, H } = this.puz;
    // the ring of table slots closest to the paper, one per loose piece, so the pieces end up in tidy rows around it
    const slots = scatterSlots(this.puz, portrait, null).slots
      .map((q) => [q, Math.max(Math.abs(q[0] + this.puz.cw / 2 - W / 2) / W, Math.abs(q[1] + this.puz.ch / 2 - H / 2) / H)])
      .sort((a, c) => a[1] - c[1]).slice(0, loose.length).map((q) => q[0]);
    // nearest free slot for each piece, closest pieces first, so things move as little as possible
    const cx = this.puz.W / 2, cy = this.puz.H / 2, used = new Set(), from = [], to = [];
    loose.sort((i, j) => Math.hypot(b.x[i] - cx, b.y[i] - cy) - Math.hypot(b.x[j] - cx, b.y[j] - cy));
    for (const i of loose) {
      let best = -1, bd = Infinity;
      slots.forEach(([x, y], k) => { if (used.has(k)) return; const d = Math.hypot(x - b.x[i], y - b.y[i]); if (d < bd) { bd = d; best = k; } });
      if (best < 0) break;
      used.add(best); from.push([i, b.x[i], b.y[i]]); to.push(slots[best]);
    }
    for (const [i] of from) this.raise(i);
    this.rec?.ev.push(["s", from.flatMap(([i], k) => [i, R1(to[k][0]), R1(to[k][1])])]);
    const step = (t) => { from.forEach(([i, x, y], k) => { b.x[i] = x + (to[k][0] - x) * t; b.y[i] = y + (to[k][1] - y) * t; this.sync(i); }); };
    if (REDUCED) step(1);
    else { const o = { t: 0 }; this.tweens.add({ targets: o, t: 1, duration: 450, ease: "Cubic.easeInOut", onUpdate: () => step(o.t), onComplete: () => this.saveSoon() }); }
    audio.play("pick");
    this.saveSoon();
    return from.length;
  }

  // time-lapse: remember where pieces were put (only loose pieces, groups replay through their drops)
  record(list) {
    if (!this.rec || this.replaying || !list.length) return;
    const b = this.board;
    this.rec.ev.push(["s", list.flatMap((i) => [i, R1(b.x[i]), R1(b.y[i])])]);
  }

  // ---- glow on the pieces that are not joined to the big group yet (near the end, or H) ----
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
  down(p) {
    if (this.finished) return;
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
    if (i >= 0) {
      // finger drags: the piece rises above the fingertip (like tanggle's touch offset) so you can see where it goes
      const sticky = ui.opts.toggle;
      this.drag = { i, x: w.x, y: w.y, id: p.id, sticky, lift: p.wasTouch && !sticky ? window.pd.touchLift() * DPR / this.cameras.main.zoom : 0, lifted: 0 };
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
    } else if (this.drag && (p.id === this.drag.id || this.drag.sticky)) {
      const w = this.toWorld(p.x, p.y), d = this.drag, up = d.lift - d.lifted;
      d.lifted = d.lift;
      moveGroup(this.board, d.i, w.x - d.x, w.y - d.y - up);
      d.x = w.x; d.y = w.y;
      if (this.lift) { this.lift.ax = w.x; this.lift.ay = w.y; }
      this.sync(this.drag.i);
    } else if (this.pan && p.id === this.pan.id) {
      cam.scrollX = this.pan.sx - (p.x - this.pan.x) / cam.zoom;
      cam.scrollY = this.pan.sy - (p.y - this.pan.y) / cam.zoom;
    }
  }
  up(p) {
    if (this.pinch) { if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinch = null; return; }
    if (this.drag && p.id === this.drag.id && !this.drag.sticky) this.drop();
    if (this.pan && p.id === this.pan.id) this.pan = null;
  }
  drop() {
    const i = this.drag.i, s = Math.min(this.puz.cw, this.puz.ch);
    this.drag = null;
    const tol = Math.min(s * 0.3, (24 * DPR) / this.cameras.main.zoom);   // ~24 screen px, never more than 30% of a piece
    this.rec?.ev.push(["d", i, R1(this.board.x[i]), R1(this.board.y[i]), R1(tol)]);
    const joined = snap(this.board, i, tol);
    const st = this.stats;
    st.moves++; st.streak = joined ? st.streak + 1 : 0; st.best = Math.max(st.best, st.streak);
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
    if (joined) { ui.progress(this); this.updateGlow(); }
    if (done(this.board)) this.finish();
    this.saveSoon();
  }
  finish() {
    this.finished = performance.now();
    this.clock.base = this.elapsed(); this.clock.since = 0;
    const { W, H, pad } = this.puz, m = 0.12;
    this.finishRect = { x0: -W * m - pad, x1: W * (1 + m) + pad, y0: -H * m - pad, y1: H * (1 + m) + pad };
    this.fit(true, this.finishRect);
    this.updateGlow();
    this.tweens.add({ targets: this.shadows, alpha: 0.18, duration: 600 });
    audio.play("click");
    this.time.delayedCall(250, () => audio.play("finish"));
    // "framed": the seams fade into the whole picture and a simple wooden frame appears around it
    const fk = (Math.max(W, H) * 0.045) / 80;   // frame border ~4.5% of the picture
    const frame = this.frameArt = this.add.nineslice(W / 2, H / 2, "frame", null, W / fk + 160, H / fk + 160, 80, 80, 80, 80).setScale(fk).setDepth(1e9 + 1).setAlpha(0);
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: [this.ghost, frame], alpha: 1, delay: REDUCED ? 0 : 500, duration: REDUCED ? 0 : 1100, ease: "Sine.easeInOut" });
    ui.finished(this, this.clock.base);
    if (!REDUCED) this.time.delayedCall(700, () => confetti());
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

  // ---- time-lapse: replays the recorded moves on a copy of the board, then puts the finished picture back ----
  async timelapse() {
    if (!this.rec || this.replaying || !this.finished) return;
    this.replaying = true;
    const real = this.board, { cols, rows, cw, ch } = this.puz, n = cols * rows, rb = createBoard(cols, rows, cw, ch);
    for (let i = 0; i < n; i++) { rb.x[i] = this.rec.start[2 * i]; rb.y[i] = this.rec.start[2 * i + 1]; }
    this.board = rb;
    this.tweens.killTweensOf([this.ghost, this.frameArt]);
    this.ghost.setAlpha(0); this.frameArt?.setAlpha(0);
    for (let i = 0; i < n; i++) { this.sprites[i].setVisible(true); this.shadows[i].setVisible(true).setAlpha(SHADOW_A); }
    const v = this.views.open;
    this.fit(true, v);
    this.syncAll();
    await new Promise((r) => this.time.delayedCall(REDUCED ? 0 : 950, r));
    const evs = this.rec.ev, ms = REDUCED ? 0 : Math.max(25, Math.min(260, 11000 / Math.max(1, evs.length)));
    for (const e of evs) {
      if (!this.replaying) break;
      const before = new Map(), after = [];
      if (e[0] === "d") {
        const [, i, x, y, tol] = e;
        for (const k of group(rb, i)) before.set(k, [rb.x[k], rb.y[k]]);
        moveGroup(rb, i, x - rb.x[i], y - rb.y[i]);
        snap(rb, i, tol);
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
    this.syncAll();
    for (let i = 0; i < n; i++) this.shadows[i].setAlpha(0.18);
    this.fit(true, this.finishRect);
    this.tweens.add({ targets: [this.ghost, this.frameArt], alpha: 1, delay: REDUCED ? 0 : 400, duration: REDUCED ? 0 : 900 });
    this.replaying = false;
    window.pdEvents?.push({ t: "timelapse", events: evs.length });
    ui.replayDone();
  }

  // ---- auto-save (IndexedDB) ----
  snapshot() {
    return { v: 1, count: this.count, seed: this.seed, L: this.puz.L, image: this.item.ref, board: save(this.board),
      trays: this.trays.map((t) => t.list.slice()), elapsed: Math.round(this.elapsed()), finished: !!this.finished, at: Date.now(),
      rec: this.rec, stats: this.stats };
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
const DESKS = {   // desk surface presets (the picker also allows any custom colour)
  light: { title: "Light wood", kind: "wood", tint: 0xd2ad88 },
  dark: { title: "Dark wood", kind: "wood", tint: 0x8c6448 },
  pink: { title: "Pink", kind: "plain", color: "#efc6d0" },
  mint: { title: "Mint", kind: "plain", color: "#c6e5d4" },
  lavender: { title: "Lavender", kind: "plain", color: "#d9cef0" },
  plain: { title: "Plain", kind: "plain", color: "#e9e1d4" },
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

// ---- DOM UI (stationery look waits on the art style) ----
const ui = {
  // play options from the Desk & music popover (kept in localStorage)
  opts: { toggle: pref("toggle") === "1", highlight: pref("highlight") !== "0", reduced: pref("reduced") === "1" },
  init() {
    // play options
    const setReduced = () => { REDUCED = OS_REDUCED || this.opts.reduced; document.documentElement.classList.toggle("reduced", this.opts.reduced); };
    setReduced();
    for (const [id, key] of [["toggleMode", "toggle"], ["highlightOn", "highlight"], ["reducedOn", "reduced"]]) {
      $(id).checked = this.opts[key];
      $(id).onchange = () => {
        this.opts[key] = $(id).checked; pref(key, $(id).checked ? "1" : "0");
        if (key === "reduced") setReduced();
        if (key === "highlight") desk()?.updateGlow();
        if (key === "toggle" && !$(id).checked && desk()?.drag?.sticky) desk().drop();
      };
    }
    for (const kind of ["music", "sfx"]) {
      const el = $(kind === "music" ? "musicVol" : "sfxVol");
      el.value = Math.round(audio.vol[kind] * 100);
      el.oninput = () => { audio.unlock(); audio.setVolume(kind, Number(el.value) / 100); };
    }
    this.initPreviewBox();
    this.initBar();
    this.initCutPreview();
    $("replayBtn").onclick = () => { $("done").hidden = true; desk()?.timelapse(); };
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
      this.drawCut();
    };
    $("galleryBtn").onclick = () => this.openGallery();
    $("galClose").onclick = () => { $("gallery").hidden = true; };
    $("traysBtn").onclick = () => desk().setTrays(!desk().traysOpen);
    // Desk popover: desk surface, music track, sound effects
    $("deskBtn").onclick = () => { $("settings").hidden = !$("settings").hidden; $("settings").style.top = `${document.querySelector(".bar").getBoundingClientRect().bottom + 10}px`; };
    $("settingsClose").onclick = () => { $("settings").hidden = true; };
    for (const [id, d] of Object.entries(DESKS)) {
      const b = document.createElement("button");
      b.className = "swatch"; b.dataset.desk = id; b.title = d.title; b.setAttribute("aria-label", d.title);
      b.style.background = d.kind === "wood" ? `#${d.tint.toString(16)}` : d.color;
      b.onclick = () => this.pickDesk({ id });
      $("deskSwatches").append(b);
    }
    $("deskColor").oninput = () => this.pickDesk({ id: "custom", color: $("deskColor").value });
    for (const [id, label] of [...Object.entries(TRACKS).map(([k, t]) => [k, t.title]), ["off", "Off"]]) {
      const b = document.createElement("button");
      b.textContent = label; b.dataset.track = id;
      b.onclick = () => { audio.unlock(); audio.setTrack(id); this.showSettings(); };
      $("tracks").append(b);
    }
    $("sfxOn").onchange = () => { audio.unlock(); audio.setSfx($("sfxOn").checked); };
    $("creditsBtn").onclick = () => { $("settings").hidden = true; this.showCredits(); };
    $("creditsClose").onclick = () => { $("credits").hidden = true; };
    this.showSettings();
    // title card: the first touch, click or key anywhere closes it (it never blocks the desk underneath)
    const closeTitle = () => {
      $("titleCard")?.classList.add("gone"); setTimeout(() => $("titleCard")?.remove(), 400);
      removeEventListener("pointerdown", closeTitle, true); removeEventListener("keydown", closeTitle, true);
    };
    addEventListener("pointerdown", closeTitle, true); addEventListener("keydown", closeTitle, true);
    // audio unlocks on the first touch/click/key (browser rule)
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => audio.unlock(), { capture: true });
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      for (const id of ["picker", "gallery", "preview", "warn", "settings", "credits"]) $(id).hidden = true;
      $("previewBtn").classList.remove("on");
    });
    this.setTimer(pref("timer") === "1");
    $("timerToggle").onclick = () => { this.setTimer($("timer").hidden); pref("timer", $("timer").hidden ? "0" : "1"); };
    $("edges").onclick = () => desk().edgesToTray();
    $("tidyBtn").onclick = () => desk().tidy();
    $("fitBtn").onclick = () => desk().fit(true);
    // keyboard shortcuts (shown in the button tooltips)
    addEventListener("keydown", (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select") || !desk()) return;
      const act = { e: () => $("edges").click(), t: () => $("tidyBtn").click(), f: () => $("fitBtn").click(), p: () => $("previewBtn").click(), n: () => $("new").click(),
        h: () => { const d = desk(); d.forceGlow = !d.forceGlow; d.updateGlow(); } }[e.key.toLowerCase()];
      if (act) { e.preventDefault(); act(); }
    });
    $("previewBtn").onclick = () => this.setPreview($("preview").hidden);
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
    add("p", "Desk, props and the Cozy café and Desk life pictures: Gianne Angely, made with Google Flow.");
    add("p", "Pictures from Angel's games: Cake Tower, Claw Friends, Owl Stare and Scaredy Bat art.");
    add("h3", "Tools");
    add("p", "Font: Fredoka (SIL Open Font License). Engine: Phaser 3 (MIT). Sound effects: made in code.");
    $("credits").hidden = false;
  },
  desk() {
    let p = {};
    try { p = JSON.parse(pref("desk") ?? "{}"); } catch {}
    return p.id === "custom" && /^#[0-9a-f]{6}$/i.test(p.color ?? "") ? { kind: "plain", color: p.color, id: "custom" } : { ...(DESKS[p.id] ?? DESKS.light), id: DESKS[p.id] ? p.id : "light" };
  },
  pickDesk(p) { pref("desk", JSON.stringify(p)); desk()?.setDesk(this.desk()); this.showSettings(); },
  showSettings() {
    const d = this.desk();
    for (const b of document.querySelectorAll(".swatch")) b.classList.toggle("on", b.dataset.desk === d.id);
    if (d.id === "custom") $("deskColor").value = d.color;
    for (const b of document.querySelectorAll("#tracks button")) b.classList.toggle("on", b.dataset.track === audio.track);
    $("sfxOn").checked = audio.on.sfx;
  },
  setTimer(on) { $("timer").hidden = !on; label("timerToggle", on ? "Hide timer" : "Show timer"); },
  setPreview(on) {
    if (on) this.placePreview();   // remembered spot, or below the HUD (which wraps on phones)
    $("preview").hidden = !on; $("previewBtn").classList.toggle("on", on);
  },
  ask(ref, n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = [ref, n]; $("warnN").textContent = n; $("done").hidden = true; $("picker").hidden = true; $("warn").hidden = false; return; }
    this.start(ref, n);
  },
  async start(ref, n) {
    $("picker").hidden = true; $("done").hidden = true;
    const item = (await lib.find(ref)) ?? (await lib.find(DEFAULT_REF));
    desk().scene.restart({ item, picture: await lib.picture(item, LONG), count: n, seed: this.pickSeed ?? Date.now() % 1e9 });
    this.pickSeed = null;
  },

  // ---- picture picker: packs (locked until enough puzzles are finished) and the player's photos ----
  async openPicker() {
    $("done").hidden = true; $("gallery").hidden = true;
    this.choice ??= desk()?.item.ref ?? DEFAULT_REF;
    this.pickSeed = Date.now() % 1e9;   // the cut lines in the preview are the ones the puzzle will have
    await this.renderPicker();
    $("picker").hidden = false;
    this.drawCut();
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
      b.onclick = () => { this.choice = ref; for (const o of box.querySelectorAll(".tile")) o.classList.toggle("sel", o === b); this.drawCut(); };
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
      for (const img of pack.images) tile(row, `pack/${pack.id}/${img.id}`, `packs/${img.thumb ?? img.src}`, img.title, left > 0);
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
  galleryChanged(list) { label("galleryBtn", `Gallery (${list.length})`); },
  traysChanged(s) { $("traysBtn").hidden = !s.drawer; label("traysBtn", s.traysOpen ? "Hide trays" : "Trays"); $("traysBtn").classList.toggle("on", s.traysOpen); },
  // joined pieces / all joins, like tanggle's progress counter
  progress(s) {
    const n = s.puz.pieces.length, groups = new Set(s.sprites.map((_, i) => find(s.board, i))).size;
    $("progress").textContent = `${Math.round((100 * (n - groups)) / Math.max(1, n - 1))}%`;
    $("progress").title = `${n - groups} of ${n - 1} joins made`;
  },
  newPuzzle(s) {
    $("done").hidden = true;
    $("count").value = String(COUNTS.includes(s.count) ? s.count : $("count").value);
    $("infoTitle").textContent = `${s.item.title} · ${s.puz.pieces.length} pieces`;
    this.progress(s);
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
    const st = s.stats, li = (v, t) => { const e = document.createElement("li"), b = document.createElement("b"); b.textContent = v; e.append(b, t); return e; };
    $("doneStats").replaceChildren(li(fmt(ms), "time"), li(String(st.moves), "moves"), li(String(st.best), "best streak"));
    $("replayBtn").hidden = !s.rec?.ev.length;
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
// Toolbar: on compact screens the less used buttons move into the ⋯ menu (and the timer into the progress pill),
// so the bar is always one tidy row; on bigger screens they go back in their place.
ui.initBar = function () {
  const compact = matchMedia("(max-width: 760px), (max-height: 500px)"), menu = $("more"), list = $("moreList");
  const MENU = ["galleryBtn", "fitBtn", "deskBtn", "timerToggle"];
  const layout = () => {
    if (compact.matches) { for (const id of MENU) list.append($(id)); $("info").append($("timer")); }
    else {
      $("new").after($("galleryBtn")); $("previewBtn").after($("fitBtn")); $("fitBtn").after($("deskBtn"));
      $("deskBtn").after($("timerToggle")); $("timerToggle").after($("timer"));
      menu.hidden = true;
    }
  };
  const open = (on) => { menu.hidden = !on; $("moreBtn").setAttribute("aria-expanded", String(on)); $("moreBtn").classList.toggle("on", on);
    if (!on) return;
    const b = $("moreBtn").getBoundingClientRect();   // drop down from the ⋯ button, kept on screen
    menu.style.top = `${document.querySelector(".bar").getBoundingClientRect().bottom + 8}px`;
    menu.style.right = "auto"; menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, b.right - menu.offsetWidth))}px`; };
  $("moreBtn").onclick = () => open(menu.hidden);
  list.addEventListener("click", () => open(false));
  addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !$("moreBtn").contains(e.target)) open(false); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); });
  compact.addEventListener("change", () => { layout(); desk()?.fit(false); });
  layout();
};
ui.replayDone = () => { if ($("warn").hidden && $("picker").hidden) $("done").hidden = false; };

// Preview polaroid: drag to move, corner grip to resize, a tap (no drag) closes it. Position + size are remembered.
ui.initPreviewBox = function () {
  const box = $("preview");
  let g = null;
  const save = () => pref("previewBox", JSON.stringify({ x: box.offsetLeft, y: box.offsetTop, w: box.offsetWidth }));
  box.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    const r = box.getBoundingClientRect();
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, l: box.offsetLeft, t: box.offsetTop, w: box.offsetWidth, resize: e.target.id === "previewGrip", moved: false };
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved && Math.hypot(dx, dy) < 5) return;
    g.moved = true; box.classList.add("moving");
    if (g.resize) box.style.width = `${Math.max(120, Math.min(innerWidth * 0.9, g.w + dx))}px`;
    else { box.style.left = `${Math.max(-g.w * 0.6, Math.min(innerWidth - 40, g.l + dx))}px`; box.style.top = `${Math.max(0, Math.min(innerHeight - 40, g.t + dy))}px`; box.style.right = "auto"; }
  });
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const moved = g.moved; g = null; box.classList.remove("moving");
    if (moved) save(); else this.setPreview(false);
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
};
ui.placePreview = function () {
  const box = $("preview");
  let p = null;
  try { p = JSON.parse(pref("previewBox") ?? "null"); } catch {}
  if (p) {
    box.style.width = `${Math.max(120, Math.min(innerWidth * 0.9, p.w))}px`;
    box.style.left = `${Math.max(0, Math.min(innerWidth - 60, p.x))}px`; box.style.top = `${Math.max(0, Math.min(innerHeight - 60, p.y))}px`; box.style.right = "auto";
  } else { box.style.left = ""; box.style.right = ""; box.style.width = ""; box.style.top = `${document.querySelector(".bar").getBoundingClientRect().bottom + 10}px`; }
};

// Picker: the chosen picture with the real cut lines for the chosen count; slider and dropdown stay in sync
ui.initCutPreview = function () {
  const range = $("countRange"), sel = $("count");
  const fromSel = () => { range.value = String(Math.max(0, COUNTS.indexOf(Number(sel.value)))); this.drawCut(); };
  range.oninput = () => { sel.value = String(COUNTS[Number(range.value)]); this.drawCut(); };
  sel.addEventListener("change", fromSel);
  fromSel();
};
ui.drawCut = async function () {
  const n = Number($("count").value), img = document.querySelector("#pickList .tile.sel img"), c = $("cutCanvas");
  $("countRange").value = String(Math.max(0, COUNTS.indexOf(n)));
  if (!img) return;
  if (!img.complete || !img.naturalWidth) await new Promise((r) => { img.onload = r; img.onerror = r; });
  const iw = img.naturalWidth || 4, ih = img.naturalHeight || 3, { cols, rows } = gridFor(n, iw, ih);
  const hCss = c.getBoundingClientRect().height || 132, k = Math.min(DPR * 1.5, 3), h = Math.round(hCss * k), w = Math.round((h * iw) / ih);
  c.width = w; c.height = h; c.style.aspectRatio = `${w} / ${h}`;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, w, h);
  const puz = cut(w, h, cols, rows, this.pickSeed ?? 1), path = new Path2D();
  for (const p of puz.pieces) trace(path, p.outline);
  g.lineJoin = "round";
  g.lineWidth = Math.max(1.2, k * 1.4); g.strokeStyle = "rgba(60,30,10,.55)"; g.stroke(path);
  g.lineWidth = Math.max(0.6, k * 0.7); g.strokeStyle = "rgba(255,250,240,.95)"; g.stroke(path);
  $("cutText").textContent = `${cols * rows} pieces · ${cols} × ${rows}`;
  $("cutNote").textContent = TOUCH && n > PHONE_MAX ? "Very tiny pieces on a phone" : n >= 500 ? "Big puzzle: take your time" : "";
};

// Confetti: pastel paper bits (Pieceful palette) falling from the top, about three seconds
function confetti() {
  const c = $("confetti"), g = c.getContext("2d"), W = (c.width = innerWidth * DPR), H = (c.height = innerHeight * DPR);
  const cols = ["#ff9db4", "#ffc9a8", "#cdb8f0", "#a8e0c4", "#ffe08a", "#fff8ee"], r = Math.random;
  const bits = Array.from({ length: 140 }, () => ({ x: r() * W, y: -r() * H * 0.6, vx: (r() - 0.5) * 2 * DPR, vy: (2 + r() * 3) * DPR, a: r() * 6.3, va: (r() - 0.5) * 0.3,
    w: (6 + r() * 7) * DPR, h: (4 + r() * 5) * DPR, c: cols[(r() * cols.length) | 0] }));
  c.hidden = false;
  const t0 = performance.now();
  const frame = (now) => {
    const t = now - t0;
    g.clearRect(0, 0, W, H);
    g.globalAlpha = t > 2600 ? Math.max(0, 1 - (t - 2600) / 900) : 1;
    for (const b of bits) {
      b.x += b.vx + Math.sin(t / 300 + b.a) * 0.6 * DPR; b.y += b.vy; b.a += b.va;
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.scale(1, Math.cos(b.a * 1.7));
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.lineWidth = DPR; g.strokeStyle = "rgba(122,74,46,.55)"; g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    if (t < 3500) requestAnimationFrame(frame); else { g.clearRect(0, 0, W, H); c.hidden = true; }
  };
  requestAnimationFrame(frame);
}
const label = (id, text) => { const b = $(id); b.querySelector(".lbl").textContent = text; b.title = text; b.setAttribute("aria-label", text); };
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
let game;
const desk = () => game?.scene.getScene("desk");

ui.init();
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
const picture = await lib.picture(item, resume?.L ?? LONG);
if (location.search) history.replaceState(null, "", location.pathname + (params.has("mute") ? "?mute" : ""));   // URL options apply once (a reload resumes); ?mute stays
ui.galleryChanged(await lib.gallery());
if (resume) $("titleGo").textContent = "Continue";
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
  // CSS px a finger drag lifts the piece above the fingertip (tools aim this much lower so pieces land on target)
  touchLift() { const s = this.scene; return Math.min(s.puz.ch * 0.6 * s.cameras.main.zoom, 44 * DPR) / DPR; },
  tray(k) { const s = this.scene, t = s.trays[k], p = s.toScreen((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2); return [p.x / DPR, p.y / DPR]; },
  state() {
    const s = this.scene;
    return { n: s.puz.pieces.length, cols: s.puz.cols, rows: s.puz.rows, groups: new Set(s.sprites.map((_, i) => find(s.board, i))).size,
      done: !!s.finished, zoom: s.cameras.main.zoom, fps: game.loop.actualFps, trays: s.trays.map((t) => t.list.length), resumed: !!s.saved };
  },
};
