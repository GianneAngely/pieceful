// Puzzle Desk M1: jigsaw core on a plain desk. Cut a test image, drag, snap, groups, finish, zoom/pan.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, moveGroup, snap } from "./board.js";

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

function makePuzzle(count, seed) {
  const L = TOUCH ? 1400 : 2048;                              // keeps the atlas under 4096 (2400 on phones)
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
  return { ...puz, W, H, img, atlas, seed };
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

class Desk extends Phaser.Scene {
  constructor() { super("desk"); }

  init(data) {
    this.count = data.count ?? Number(params.get("n") ?? 48);
    this.seed = data.seed ?? Number(params.get("seed") ?? (Date.now() % 1e9));
  }

  create() {
    const cam = this.cameras.main;
    const portrait = cam.height > cam.width;
    const puz = (this.puz = makePuzzle(this.count, this.seed));
    const b = (this.board = createBoard(puz.cols, puz.rows, puz.cw, puz.ch));
    const r = rng(this.seed ^ 0x9e37);
    const { slots, table } = scatterSlots(puz, portrait, r);
    this.table = table;
    puz.pieces.forEach((p, i) => {
      const [x, y] = slots[i];
      b.x[i] = x + (r() - 0.5) * puz.pad * 0.6;
      b.y[i] = y + (r() - 0.5) * puz.pad * 0.6;
    });

    if (this.textures.exists("atlas")) this.textures.remove("atlas");
    const tex = this.textures.addCanvas("atlas", puz.atlas);
    for (const p of puz.pieces) tex.add(p.i, 0, p.frame.x, p.frame.y, p.frame.w, p.frame.h);

    // build zone: where the finished picture goes
    this.add.rectangle(puz.W / 2, puz.H / 2, puz.W + puz.pad, puz.H + puz.pad, 0xffffff, 0.12).setStrokeStyle(4, 0xffffff, 0.35);
    this.shadowLayer = this.add.layer();
    this.pieceLayer = this.add.layer();
    this.shadows = []; this.sprites = [];
    for (const p of puz.pieces) {
      this.shadows.push(this.shadowLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0).setTintFill(0x5a3a1e).setAlpha(0.3)));
      this.sprites.push(this.pieceLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0)));
    }
    this.top = 0;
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

    this.started = 0; this.finished = 0;
    ui.newPuzzle(this);
  }

  // ---- camera ----
  // the HUD bar sits over the top of the canvas: fit the table below it
  hudH() { return ((document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0) + 8) * DPR; }
  fitZoom(rect = this.table) {
    const cam = this.cameras.main;
    return Math.min(cam.width / (rect.x1 - rect.x0), (cam.height - this.hudH()) / (rect.y1 - rect.y0));
  }
  zoomRange() { const f = this.fitZoom(); return [f * 0.7, Math.max(f * 2, (220 * DPR) / this.puz.cw)]; }
  fit(animate, rect = this.table) {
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
      this.raise(i); this.sync(i);
      if (!this.started) this.started = performance.now();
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
    if (joined) this.raise(i);
    this.sync(i);
    window.pdEvents?.push({ t: "drop", i, joined });
    if (done(this.board)) this.finish();
  }
  finish() {
    this.finished = performance.now();
    const { W, H, pad } = this.puz, m = 0.12;
    this.fit(true, { x0: -W * m - pad, x1: W * (1 + m) + pad, y0: -H * m - pad, y1: H * (1 + m) + pad });
    this.tweens.add({ targets: this.shadows, alpha: 0.18, duration: 600 });
    ui.finished(this, this.finished - this.started);
  }

  update() {
    if (this.cameras.main.zoom !== this.shadowZoom) this.syncAll();
    ui.tick(this);
  }
}

const hitCtx = document.createElement("canvas").getContext("2d");

// ---- DOM UI (stationery look comes in M2) ----
const ui = {
  init() {
    const sel = $("count");
    for (const n of COUNTS) sel.add(new Option(`${n} pieces`, n));
    sel.value = String(params.get("n") ?? 48);
    $("new").onclick = () => this.ask(Number(sel.value));
    $("again").onclick = () => this.ask(Number(sel.value));
    $("timerToggle").onclick = () => { $("timer").hidden = !$("timer").hidden; $("timerToggle").textContent = $("timer").hidden ? "Show timer" : "Hide timer"; };
    $("warnYes").onclick = () => { $("warn").hidden = true; this.start(this.pending); };
    $("warnNo").onclick = () => { $("warn").hidden = true; };
    for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => b.blur());
  },
  ask(n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = n; $("warnN").textContent = n; $("warn").hidden = false; return; }
    this.start(n);
  },
  start(n) { $("done").hidden = true; game.scene.getScene("desk").scene.restart({ count: n, seed: Date.now() % 1e9 }); },
  newPuzzle(s) { $("done").hidden = true; $("timer").textContent = "0:00"; $("info").textContent = `${s.puz.pieces.length} pieces`; },
  tick(s) {
    if ($("timer").hidden || !s.started) return;
    $("timer").textContent = fmt((s.finished || performance.now()) - s.started);
  },
  finished(s, ms) {
    $("doneText").textContent = `${s.puz.pieces.length} pieces · ${fmt(ms)}`;
    setTimeout(() => { $("done").hidden = false; }, 900);
  },
};
const fmt = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

ui.init();
// the page can start at 0x0 (hidden tab, early headless load)
await new Promise((r) => { const f = () => (innerWidth > 0 && innerHeight > 0 ? r() : requestAnimationFrame(f)); f(); });
const game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: "game",
  backgroundColor: "#c9a27a",
  banner: false,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * DPR, height: innerHeight * DPR, zoom: 1 / DPR },
  scene: Desk,
});
addEventListener("resize", () => game.scale.resize(innerWidth * DPR, innerHeight * DPR));

// Debug/test hooks for tools/solve.mjs.
window.pd = {
  game, DPR,
  get scene() { return game.scene.getScene("desk"); },
  // CSS px on the page for piece i's cell centre, and for where it belongs next to piece j
  at(i) { const s = this.scene, b = s.board, p = s.toScreen(b.x[i] + s.puz.cw / 2, b.y[i] + s.puz.ch / 2); return [p.x / DPR, p.y / DPR]; },
  goal(i, j) {
    const s = this.scene, b = s.board, c = b.cols;
    const p = s.toScreen(b.x[j] + ((i % c) - (j % c)) * b.cw + s.puz.cw / 2, b.y[j] + (((i / c) | 0) - ((j / c) | 0)) * b.ch + s.puz.ch / 2);
    return [p.x / DPR, p.y / DPR];
  },
  state() { const s = this.scene; return { n: s.puz.pieces.length, cols: s.puz.cols, rows: s.puz.rows, groups: new Set(s.sprites.map((_, i) => find(s.board, i))).size, done: !!s.finished, zoom: s.cameras.main.zoom, fps: game.loop.actualFps }; },
};
