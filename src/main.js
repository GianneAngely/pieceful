// Pieceful: cut a picture into jigsaw pieces; drag, snap, groups, a frame the pieces lock into, organize, preview, save, gallery.
// Layout and play follow tanggle.io (plain table, outlined frame, pieces in a ring around it, one floating toolbar),
// drawn in Pieceful's own pastel pencil style.
import { cut, gridFor, rng, trace } from "./cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "./board.js";
import * as store from "./store.js";
import * as lib from "./library.js";
import { audio, renderPreview, TRACKS } from "./audio.js";
import { boxSize, drawBox, drawLid, LID } from "./box.js";
import { offWalls, restOffset } from "./rest.js";
import { coop } from "./coop.js";
import { setLang, t } from "./i18n.js";

const DPR = Math.min(window.devicePixelRatio || 1, 3);   // 3x phones get a sharp canvas too
const TOUCH = matchMedia("(pointer: coarse)").matches;
const MIN_N = 12, MAX_N = 1000, PHONE_MAX = 200;
const OS_REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
let REDUCED = OS_REDUCED;   // OS setting or the player's "Reduce motion" box (set in ui.init)
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const LONG = 2048;   // picture long side (the pack pictures are 2048 px); phones may use less, see fitLong
const DEFAULT_REF = "pack/cafe/storefront";
const R1 = (v) => Math.round(v * 10) / 10;   // time-lapse positions, 0.1 px
const clampN = (n) => Math.max(MIN_N, Math.min(MAX_N, Math.round(Number(n) || 48)));

function makePuzzle(count, seed, img, style) {
  const W = img.width, H = img.height, L = Math.max(W, H);
  const { cols, rows } = gridFor(count, W, H);
  const puz = cut(W, H, cols, rows, seed, style);
  const s = Math.min(puz.cw, puz.ch);
  const sw = Math.ceil(puz.cw + puz.pad * 2), sh = Math.ceil(puz.ch + puz.pad * 2);
  const n = puz.pieces.length, pack = atlasPack(sw, sh, n) ?? { Wp: cols * sw, Hp: rows * sh, per: cols };
  const atlas = document.createElement("canvas");
  atlas.width = pack.Wp; atlas.height = pack.Hp;
  const g = atlas.getContext("2d");
  // soft drop shadows at about half resolution (at most a quarter of the memory); sprites draw them at 1 / shadowK. Their slots are wider
  // than the pieces' by the whole blur (3 sigma), or a tab's shadow is cut off flat and its tail lands in the next piece's slot: a stray smudge on the table
  const soft = Math.max(2, s * 0.06), room = Math.ceil(soft * 3);
  let shadowK = 0.5, sp, shw, shh;
  for (; ; shadowK *= 0.96) { shw = Math.ceil((sw + 2 * room) * shadowK); shh = Math.ceil((sh + 2 * room) * shadowK); sp = atlasPack(shw, shh, n); if (sp && sp.Wp * sp.Hp <= (pack.Wp * pack.Hp) / 4) break; }
  const shadow = document.createElement("canvas");
  shadow.width = sp.Wp; shadow.height = sp.Hp;
  const sg = shadow.getContext("2d"), FAR = 20000;
  sg.shadowColor = "rgba(45,25,10,1)"; sg.shadowBlur = soft * 2 * shadowK; sg.shadowOffsetX = FAR;
  const d = Math.min(8, Math.max(1.5, s * 0.034));   // bevel depth: a thick cardboard emboss
  g.lineJoin = "round";
  for (const p of puz.pieces) {
    const ax = (p.i % pack.per) * sw, ay = Math.floor(p.i / pack.per) * sh, ox = p.x - puz.pad, oy = p.y - puz.pad;
    const path = new Path2D(); trace(path, p.outline, ox, oy);
    g.save(); g.translate(ax, ay);
    g.save(); g.clip(path); g.drawImage(img, -ox, -oy);
    for (const [k, w, a] of [[1, 4, 0.08], [1, 2, 0.3]]) {
      g.save(); g.translate(d * k, d * k); g.lineWidth = d * w; g.strokeStyle = `rgba(255,255,255,${a + 0.05})`; g.stroke(path); g.restore();
      g.save(); g.translate(-d * k, -d * k); g.lineWidth = d * w; g.strokeStyle = `rgba(70,40,15,${a})`; g.stroke(path); g.restore();
    }
    // crisp cut line, inside the clip: only its inner half is drawn, so it never lands on a neighbour
    g.lineWidth = Math.max(2, s * 0.02); g.strokeStyle = "rgba(80,50,25,0.4)"; g.stroke(path);
    g.restore();
    g.restore();
    const shx = (p.i % sp.per) * shw, shy = Math.floor(p.i / sp.per) * shh;
    sg.setTransform(shadowK, 0, 0, shadowK, shx + (shw - sw * shadowK) / 2 - FAR, shy + (shh - sh * shadowK) / 2);   // drawn far left; only its shadow lands in the slot
    sg.fill(path);
    p.frame = { x: ax, y: ay, w: sw, h: sh }; p.shade = { x: shx, y: shy, w: shw, h: shh };
    p.path = new Path2D(); trace(p.path, p.outline, p.x, p.y);   // cell-local, for hit tests
  }
  return { ...puz, W, H, L, img, atlas, shadow, shadowK, seed, count, ...boxSize(W, H) };
}

// pieces are packed into a power-of-two atlas so the GPU can mipmap it: small pieces stay smooth when zoomed out
function atlasPack(sw, sh, n) {
  const pot = (v) => 2 ** Math.ceil(Math.log2(Math.max(1, v)));
  let pack = null;
  for (let Wp = pot(sw); Wp <= 4096; Wp *= 2) {
    const per = Math.floor(Wp / sw), Hp = pot(Math.ceil(n / per) * sh);
    if (Hp <= 4096 && (!pack || Wp * Hp < pack.Wp * pack.Hp)) pack = { Wp, Hp, per };
  }
  return pack;
}
// Phones keep the piece atlas within 2048 x 4096 (GPU memory). Instead of one small picture size for every puzzle, each
// puzzle gets the biggest picture that still packs into that: pieces stay sharper when zoomed in (48 pieces: 1872 px, not 1400)
const PHONE_ATLAS = 2048 * 4096;
function fitLong(pic, count) {
  if (!TOUCH) return pic;
  const W = pic.width, H = pic.height, L0 = Math.max(W, H);
  const fits = (L) => {
    const w = (W * L) / L0, h = (H * L) / L0, { cols, rows } = gridFor(count, w, h), cw = w / cols, ch = h / rows, pad = Math.ceil(Math.min(cw, ch) * 0.36) + 2;
    const p = atlasPack(Math.ceil(cw + pad * 2), Math.ceil(ch + pad * 2), cols * rows);
    return p && p.Wp * p.Hp <= PHONE_ATLAS;
  };
  let L = L0;
  while (L > 1000 && !fits(L)) L -= 16;
  if (L >= L0) return pic;
  const c = document.createElement("canvas");
  c.width = Math.round((W * L) / L0); c.height = Math.round((H * L) / L0);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(pic, 0, 0, c.width, c.height);
  return c;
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
// ---- sort trays beside the box (Edges, Colours, Extras): a column left of the box on wide screens, a row under it on tall ones ----
// `show`: which of the three the player keeps (Settings > Puzzle, or the Trays button); the ones shown share the room
const TRAY_MIN = 48;
const TRAYS = [["Edges", 0.48], ["Colours", 0.32], ["Extras", 0.2]];
const trayStep = ({ cw, ch, pad }) => ({ sx: cw + pad * 0.9, sy: ch + pad * 0.9 });
const trayRim = (w, h) => Math.round(Math.min(Math.max(w, h) * 0.05, Math.min(w, h) * 0.12));   // a long thin tray keeps a thin rim
function trayRects(puz, portrait, show = [true, true, true]) {
  if (puz.pieces.length < TRAY_MIN || !show.some(Boolean)) return [];   // small puzzles (or every tray off): the pieces and the box are the whole table
  const vis = TRAYS.filter((_, k) => show[k]);
  const { W, H, cw, ch, pad, rim, peek, cols, rows } = puz, E = 2 * (cols + rows) - 4, { sx, sy } = trayStep(puz), g = pad * 0.9;
  const fit = (len, fixed) => {   // the free side: big enough for every edge piece at 80% spacing
    let v = Math.max(cw, ch) * 3;
    for (let k = 0; k < 30; k++) {
      const t = trayRim(v, fixed), across = Math.max(1, Math.floor((fixed - 2 * t - (portrait ? cw : ch) - pad) / ((portrait ? sx : sy) * 0.8)) + 1);
      const need = (Math.ceil(E / across) - 1) * (portrait ? sy : sx) * 0.8 + (portrait ? ch : cw) + pad + 2 * trayRim(v, fixed);
      if (Math.abs(need - v) < 1) break;
      v = need;
    }
    return Math.max(len * 0.3, Math.min(len * (portrait ? 1.8 : 0.75), v));   // tall screens have room below the box
  };
  // every tray holds at least one piece with room around it (a tray thinner than a piece is no use)
  const sizes = (total, piece, fr) => {
    const min = (piece * 1.3 + pad) / 0.76, sum = fr.reduce((a, f) => a + f, 0), out = fr.map((f) => (total * f) / sum);
    for (let k = 1; k < out.length; k++) if (out[k] < min) { out[0] -= min - out[k]; out[k] = min; }
    return out[0] >= min ? out : null;
  };
  const out = [];
  if (!portrait) {
    // as tall as the box and its lid; the trays shown share that height. The column is as wide as Edges needs (all three: the usual width)
    const all = H + 2 * rim + peek, fr = vis.map(([, f]) => f), total = all - (vis.length - 1) * g, hs = sizes(total, ch, fr) ?? fr.map((f) => (total * f) / fr.reduce((a, q) => a + q, 0));
    const t3 = all - 2 * g, w = fit(W, show[0] ? hs[0] : (sizes(t3, ch, TRAYS.map(([, f]) => f)) ?? [t3 * TRAYS[0][1]])[0]), x1 = -rim - g * 1.6;
    let y = -rim - peek;
    vis.forEach(([name], k) => { out.push({ name, x0: x1 - w, x1, y0: y, y1: y + hs[k] }); y += hs[k] + g; });
  } else {
    // tall screens: Edges gets the full width (its pieces lie in a readable grid, not a tall thin pile); Colours and Extras share a second row
    // (one of them alone takes the whole row; without Edges the row moves up under the box)
    const gx = g * 1.8, total = W + 2 * rim - 2 * gx, y0 = H + rim + g * 1.6;
    const h = fit(H, W + 2 * rim), h2 = Math.max(ch * 1.3 + pad * 2 + 2 * trayRim(cw * 2, ch * 2), h * 0.6), half = (total + g) * 0.58;
    const y2 = show[0] ? y0 + h + g * 1.4 : y0, row = [1, 2].filter((k) => show[k]);
    if (show[0]) out.push({ name: TRAYS[0][0], x0: -rim, x1: W + rim, y0, y1: y0 + h });
    if (row.length === 2) {
      out.push({ name: TRAYS[1][0], x0: -rim, x1: -rim + half, y0: y2, y1: y2 + h2 });
      out.push({ name: TRAYS[2][0], x0: -rim + half + g, x1: W + rim, y0: y2, y1: y2 + h2 });
    } else if (row.length) out.push({ name: TRAYS[row[0]][0], x0: -rim, x1: W + rim, y0: y2, y1: y2 + h2 });
  }
  const r = Math.min(...out.map((t) => trayRim(t.x1 - t.x0, t.y1 - t.y0)));   // one rim for all trays, so their wooden edges line up
  for (const t of out) Object.assign(t, { ix0: t.x0 + r, iy0: t.y0 + r, ix1: t.x1 - r, iy1: t.y1 - r });
  return out;
}
// slots in tray t for n pieces: the grid (rows x cols) that overlaps the pieces least, spread over the whole tray
function traySlots(puz, t, n) {
  const { cw, ch, pad } = puz, { sx, sy } = trayStep(puz), aw = t.ix1 - t.ix0 - pad - cw, ah = t.iy1 - t.iy0 - pad - ch;
  let best = null;
  for (let rows = 1; rows <= Math.max(1, n); rows++) {
    const cols = Math.ceil(n / rows), x = cols > 1 ? Math.min(sx, aw / (cols - 1)) : sx, y = rows > 1 ? Math.min(sy, ah / (rows - 1)) : sy;
    if (x <= 0 || y <= 0) continue;
    const score = Math.min(x / sx, y / sy);
    if (!best || score > best.score + 1e-9) best = { rows, cols, x, y, score };
    if (rows > 1 && y < sy * 0.3) break;
  }
  best ??= { cols: n, x: Math.max(1, aw / Math.max(1, n - 1)), y: sy, score: 0 };
  const out = [];
  for (let m = 0; m < n; m++) out.push([t.ix0 + pad * 0.5 + (m % best.cols) * best.x, t.iy0 + pad * 0.5 + Math.floor(m / best.cols) * best.y]);
  // how many fit with at most a little overlap (for the Colours tray)
  let cap = 0;
  for (let k = 1; k <= 400; k++) { const r = traySlotsScore(puz, t, k); if (r < 0.62) break; cap = k; }
  return { out, cap };
}
function traySlotsScore(puz, t, n) {
  const { cw, ch, pad } = puz, { sx, sy } = trayStep(puz), aw = t.ix1 - t.ix0 - pad - cw, ah = t.iy1 - t.iy0 - pad - ch;
  let best = 0;
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows), x = cols > 1 ? Math.min(sx, aw / (cols - 1)) : sx, y = rows > 1 ? Math.min(sy, ah / (rows - 1)) : sy;
    if (x > 0 && y > 0) best = Math.max(best, Math.min(x / sx, y / sy));
  }
  return best;
}
// the ring of starting slots goes round the box, the lid and the trays together
function around(puz, core, fn) {
  const fake = { ...puz, W: core.x1 - core.x0, H: core.y1 - core.y0, rim: 0, peek: 0 };
  return fn(fake).map(([x, y]) => [x + core.x0, y + core.y0]);
}
const shuffle = (a, r = Math.random) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isEdge = (b, i) => { const c = i % b.cols, r = (i / b.cols) | 0; return c === 0 || r === 0 || c === b.cols - 1 || r === b.rows - 1; };

// the Flow frame's opening (px in assets/art/frame.webp): where the finished picture sits; lap = how far the wood overlaps it
const FRAME = { ix: 109, iy: 109, iw: 683, ih: 487, lap: 10 };
class Desk extends Phaser.Scene {
  constructor() { super("desk"); }
  preload() { if (!this.textures.exists("frame")) this.load.image("frame", "assets/art/frame.webp"); }

  init(data) {
    this.building = true;   // until create() has laid out the new board, nothing may be saved (it would mix old and new)
    // Phaser reuses this Scene object on restart: whatever the last puzzle left behind goes (its frame was destroyed with it,
    // its colour keys belong to another picture, a time-lapse cut short would block saving)
    this.run = (this.run ?? 0) + 1;
    clearTimeout(this.saveTimer);
    Object.assign(this, { saveTimer: null, frameImg: null, _hues: null, replaying: false, turning: null, slide: null, wz: null, lastTap: null, remoteUp: null, glideTw: null, finishRect: null, gliding: new Set(), glideOf: new Map() });
    this.saved = data.save ?? null;
    this.item = data.item; this.picture = data.picture;
    this.count = this.saved?.count ?? data.count ?? Number(params.get("n") ?? 48);
    this.seed = this.saved?.seed ?? data.seed ?? Number(params.get("seed") ?? (Date.now() % 1e9));
    // options from "New puzzle": hard mode (pieces start turned), mystery (no preview), the crop of the picture
    this.hard = this.saved?.hard ?? data.hard ?? params.has("hard");
    this.mystery = this.saved?.mystery ?? data.mystery ?? false;
    this.crop = this.saved?.crop ?? data.crop ?? null;
    this.daily = this.saved?.daily ?? data.daily ?? null;   // "YYYY-MM-DD" for the daily puzzle
    this.style = this.saved?.style ?? data.style ?? ui.opts.style;   // piece shape: classic | round
    this.announce = !!data.announce;
    this.backdrop = !!data.backdrop;   // the board behind the home screen on a plain visit: saved only once the player touches it
  }

  create() {
    const cam = this.cameras.main;
    const puz = (this.puz = makePuzzle(this.count, this.seed, this.picture, this.style));
    this.portrait = this.aspect() < 1.15;
    this.trays = trayRects(puz, this.portrait, ui.trayShow());
    this.trayOut = this.saved?.trayOut ?? {};   // pieces a hidden tray put on the table: { name: [[i, x, y], ...] }
    let b;
    if (this.saved) b = this.board = load(this.saved.board, puz.cw, puz.ch);
    else {
      b = this.board = createBoard(puz.cols, puz.rows, puz.cw, puz.ch);
      const slots = this.ring(puz.pieces.length);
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
      stex.add(p.i, 0, p.shade.x, p.shade.y, p.shade.w, p.shade.h);
    }
    this.textures.addCanvas("picture", puz.img);
    if (!this.textures.exists("spark")) this.textures.addCanvas("spark", sparkDot());
    // Phaser's ADD multiplies what is already there by its alpha: fine on an opaque canvas, but ours is see-through, so the snap glow and the
    // sparks wiped the soft shadows in their whole square. Plain adding looks the same on the pieces and leaves the shadows alone
    const gl = this.renderer.gl; this.renderer.updateBlendMode(Phaser.BlendModes.ADD, [gl.ONE, gl.ONE]);

    // the wooden box the picture is built in, its lid (with the picture) tucked under it at the top left
    const kk = Math.min(1, 1500 / puz.L), bx = drawBox(puz.W, puz.H, kk), lid = drawLid(puz.W, puz.H, kk, this.mystery ? null : puz.img);
    this.textures.addCanvas("lid", lid.canvas); this.textures.addCanvas("box", bx.canvas);
    // the lid lies on the table above the box, picture up and small, never under the box or the pieces (tap it to peek)
    const lidH = (puz.H + 1.5 * puz.rim) * LID;
    this.lidImg = this.add.image(puz.W / 2, -puz.rim - puz.peek / 2, "lid").setScale(lid.scale * LID).setAngle(-2.5).setDepth(-3e6);
    this.lidSpare = lid.spare * LID;
    this.lidH = lidH;
    // a faint picture inside the box shows where it goes (Table menu: "Faint picture in the box")
    this.hint = this.add.image(0, 0, "picture").setOrigin(0).setDepth(-1.5e6).setAlpha(this.mystery || !ui.opts.hint ? 0 : HINT_A);
    this.add.image(bx.x, bx.y, "box").setOrigin(0).setScale(bx.scale).setDepth(-2e6);
    this.drawTrays(kk);
    this.shadowLayer = this.add.layer();
    this.pieceLayer = this.add.layer();
    this.shadows = []; this.sprites = []; this.sides = [];
    for (const p of puz.pieces) {
      this.shadows.push(this.shadowLayer.add(this.add.image(0, 0, "shadow", p.i).setOrigin(0).setAlpha(this.shadowA ?? SHADOW_A)));
      // cardboard thickness: the piece's own silhouette in a warm card colour, a few px down-right, under its group
      this.sides.push(this.pieceLayer.add(this.add.image(0, 0, "atlas", p.i).setOrigin(0).setTintFill(SIDE_C)));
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
    this.input.on("wheel", (p, _o, _dx, dy) => this.zoomTo(p.x, p.y, Math.exp(-dy * 0.0015)));
    // a resized window (or a phone turned) refits the table; a finished picture stays framed above its card
    const onResize = () => (this.finished && !this.replaying && this.finishRect ? this.fit(false, this.finishRect, ui.cardSpace()) : this.fit(false));
    this.scale.on("resize", onResize);
    this.events.once("shutdown", () => this.scale.off("resize", onResize));   // (the scale manager outlives the scene)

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
    if (this.hard && !this.saved) this.time.delayedCall(900, () => ui.note(tr(TOUCH ? "Double-tap a piece to turn it." : "Double-click a piece to turn it.")));   // how to turn, said once as it starts
    this.updateGlow();
    this.building = false;
    if (!this.saved) this.saveSoon();
    if (this.announce) setTimeout(() => coop.puzzleChanged(), 200);   // a new puzzle at a shared table: everyone gets it
  }

  // the box, the lid and the trays: the starting ring and Tidy go round all of it
  core() {
    const { W, H, rim, peek } = this.puz, t = this.trays;
    return { x0: Math.min(-rim, ...t.map((q) => q.x0)), y0: -rim - peek, x1: Math.max(W + rim, ...t.map((q) => q.x1)), y1: Math.max(H + rim, ...t.map((q) => q.y1)) };
  }
  ring(n) { return around(this.puz, this.core(), (p) => ringSlots(p, n, this.aspect())); }

  // ---- sort trays ----
  drawTrays(k) {
    this.kk = k;   // (drawn again when the player turns trays on or off)
    this.trayTags = []; this.trayImgs = [];
    this.trays.forEach((t, n) => {
      const key = `tray${n}`, iw = t.ix1 - t.ix0, ih = t.iy1 - t.iy0;
      if (this.textures.exists(key)) this.textures.remove(key);
      const art = drawBox(iw, ih, Math.min(1, 900 / Math.max(iw, ih)) * Math.min(1, k * 2), t.ix0 - t.x0);
      this.textures.addCanvas(key, art.canvas);
      this.trayImgs.push(this.add.image(t.ix0 + art.x, t.iy0 + art.y, key).setOrigin(0).setScale(art.scale).setDepth(-2e6));
      // name tag on the top rim: cream label, dark ink, always readable (scaled in syncAll)
      const fs = Math.round(Math.min(this.puz.cw, this.puz.ch) * 0.32), text = this.add.text(0, 0, tr(t.name), { fontFamily: "Fredoka, system-ui, sans-serif", fontStyle: "700", fontSize: `${fs}px`, color: "#4a2814", resolution: 2 }).setOrigin(0, 0.5);
      const tag = this.add.container(t.ix0, t.y0 + (t.iy0 - t.y0) * 0.5, [this.add.graphics(), text]).setDepth(1e9 - 1);
      tag.fs = fs; tag.t = t; this.trayTags.push(tag);
    });
    this.labelTrays();
  }
  labelTrays() {
    for (const [n, tag] of (this.trayTags ?? []).entries()) {
      const [g, text] = tag.list, c = this.trayList(n).length;
      text.setText(c ? `${tr(tag.t.name)} · ${c}` : tr(tag.t.name));
      const px = tag.fs * 0.55, h = tag.fs * 1.5, w = text.width + px * 2, r = h / 2, line = Math.max(2, tag.fs * 0.11);
      text.setPosition(px, 0);
      g.clear().fillStyle(0x3c2410, 0.25).fillRoundedRect(line, -h / 2 + line * 1.4, w, h, r)
        .fillStyle(0xfff8ee, 1).fillRoundedRect(0, -h / 2, w, h, r).lineStyle(line, 0x7a4a2e, 1).strokeRoundedRect(0, -h / 2, w, h, r);
      tag.w = w;
    }
    this.scaleLabels();
  }
  scaleLabels() {
    const z = this.cameras.main.zoom;
    for (const tag of this.trayTags ?? []) {
      if (!tag.w) continue;
      tag.setScale(Math.max(1, (13 * DPR) / (tag.fs * z)));   // one size for every tray, at least 13 CSS px; it may stick out over the rim
    }
  }
  trayAt(x, y) { return this.trays.findIndex((t) => x > t.x0 && x < t.x1 && y > t.y0 && y < t.y1); }   // (its wood included: a piece let go over the wood goes in)
  tray(name) { return this.trays.findIndex((t) => t.name === name); }   // -1: hidden (or a puzzle too small for trays)
  trayOf(i) {
    const b = this.board;
    if (group(b, i).length > 1 || this.locked(i)) return -1;
    return this.trayAt(b.x[i] + this.puz.cw / 2, b.y[i] + this.puz.ch / 2);
  }
  // the pieces in tray k, in reading order (the order they are laid out in)
  trayList(k, except = -1) {
    const b = this.board, row = this.puz.ch * 0.45;
    return this.puz.pieces.map((p) => p.i).filter((i) => i !== except && this.trayOf(i) === k)
      .sort((i, j) => Math.round(b.y[i] / row) - Math.round(b.y[j] / row) || b.x[i] - b.x[j]);
  }
  // lay tray k out neatly (optionally adding pieces at the end)
  layoutTray(k, add = []) {
    const list = [...this.trayList(k).filter((i) => !add.includes(i)), ...add];
    if (!list.length) { this.labelTrays(); return 0; }
    this.glide(list, traySlots(this.puz, this.trays[k], list.length).out, true, false);
    return add.length;
  }
  // one tap: every loose edge piece goes to the Edges tray
  edgesToTray() {
    const k = this.tray("Edges");
    if (this.finished || k < 0) { if (!this.finished && this.puz.pieces.length >= TRAY_MIN) ui.note("The Edges tray is hidden."); return 0; }
    const b = this.board, ids = this.loose().filter((i) => isEdge(b, i)).sort((i, j) => i - j);
    if (!ids.length) { ui.note("No loose edge pieces left."); return 0; }
    return this.layoutTray(k, ids);
  }
  // one tap: loose inner pieces go to the Colours tray, sorted by colour (as many as fit neatly)
  coloursToTray() {
    const k = this.tray("Colours");
    if (this.finished || k < 0) { if (!this.finished && this.puz.pieces.length >= TRAY_MIN) ui.note("The Colours tray is hidden."); return 0; }
    const b = this.board, hue = this.hues(), t = this.trays[k];
    const have = this.trayList(k), room = Math.max(0, traySlots(this.puz, t, 1e6).cap - have.length);
    const ids = this.loose().filter((i) => !isEdge(b, i)).sort((i, j) => hue[i] - hue[j]).slice(0, room);
    if (!ids.length) { ui.note(room ? "No loose pieces to sort." : "The Colours tray is full."); return 0; }
    const all = [...have, ...ids].sort((i, j) => hue[i] - hue[j]);
    this.glide(all, traySlots(this.puz, t, all.length).out, true, false);
    return ids.length;
  }
  // Settings > Puzzle (or the Trays button) turned trays on or off. The trays shown share the room beside the box. The pieces of a
  // hidden tray come back onto the table as one neat block where that tray was; pieces never moved since the deal close up round the
  // new table (so the box gets the room); everything the player put down stays where it is. Then the view refits.
  setTrays(show) {
    if (!this.puz || this.building || this.finished || this.replaying) return;   // (a finished table has no trays; the next puzzle uses the choice)
    for (const land of [...this.gliding]) land();   // pieces still on their way arrive first (trays switched twice in a row)
    const before = new Map(this.trays.map((q, k) => [q.name, this.trayList(k).filter((i) => !this.pocket.includes(i))]));
    const next = trayRects(this.puz, this.portrait, show);
    if (next.map((q) => q.name).join() === this.trays.map((q) => q.name).join()) return;
    this.trays = next;
    for (const o of [...this.trayImgs, ...this.trayTags]) o.destroy();
    this.drawTrays(this.kk);
    if (this.drag) this.drag.from = -1;   // (a tray number from the old layout)
    const b = this.board, { cw, ch } = this.puz, all = this.puz.pieces.map((p) => p.i), rec = this.rec;
    const dealt = (ids, slots) => {   // pieces never moved: dealt again, not a move (the time-lapse starts them there)
      this.glide(ids, slots);
      if (!rec) return;
      rec.ev.pop();
      ids.forEach((i, k) => { rec.start[2 * i] = R1(slots[k][0]); rec.start[2 * i + 1] = R1(slots[k][1]); });
    };
    if (rec && !rec.ev.length && !this.pocket.length) { const ids = shuffle([...all], rng(this.seed ^ 0x9e37)); dealt(ids, this.ring(ids.length)); return; }   // nothing moved yet: a new deal, as a new puzzle gets
    const ids = [], to = [], kept = new Set(), held = (i) => this.pocket.includes(i) || (this.drag && find(b, this.drag.i) === find(b, i));
    // a tray shown again takes back the pieces it put on the table, those still lying where it left them
    const back = (name) => (this.trayOut[name] ?? []).filter(([i, x, y]) => group(b, i).length === 1 && !this.locked(i) && !held(i) && Math.abs(b.x[i] - x) < 0.5 && Math.abs(b.y[i] - y) < 0.5).map(([i]) => i);
    this.trays.forEach((q) => {   // a tray still shown: its pieces line up in it again (it may have moved or changed size)
      const list = before.get(q.name) ?? back(q.name);
      delete this.trayOut[q.name];
      for (const i of list) kept.add(i);
      if (list.length) { ids.push(...list); to.push(...traySlots(this.puz, q, list.length).out); }
    });
    const mid = (list) => [list.reduce((a, i) => a + b.x[i], 0) / list.length, list.reduce((a, i) => a + b.y[i], 0) / list.length];
    const blocks = [...before].map(([name, list]) => ({ name, ids: list.filter((i) => !kept.has(i)) })).filter((q) => q.ids.length).map((q) => ({ ...q, at: mid(q.ids) }));   // from a hidden tray
    const moving = new Set(blocks.flatMap((q) => q.ids));
    const over = (i) => this.trays.some((q) => b.x[i] + cw > q.x0 && b.x[i] < q.x1 && b.y[i] + ch > q.y0 && b.y[i] < q.y1);
    const loose = all.filter((i) => !kept.has(i) && !moving.has(i) && !held(i) && !this.lockedGroup(i));
    const fresh = loose.filter((i) => rec && group(b, i).length === 1 && Math.abs(b.x[i] - rec.start[2 * i]) < 0.5 && Math.abs(b.y[i] - rec.start[2 * i + 1]) < 0.5);
    const placed = loose.filter((i) => !fresh.includes(i)), single = (i) => group(b, i).length === 1;
    const slid = this.slideClear([...new Set(placed.filter((i) => !single(i) && over(i)).map((i) => find(b, i)))], placed.filter((i) => !single(i)));   // a joined group the trays now cover
    const covered = placed.filter((i) => single(i) && (over(i) || slid.some((k) => Math.abs(b.x[i] - b.x[k]) < cw / 2 && Math.abs(b.y[i] - b.y[k]) < ch / 2)));   // a piece the trays (or a group that slid) now cover moves too
    if (covered.length) blocks.push({ ids: covered, at: mid(covered) });
    const spot = this.spots(blocks, fresh, placed.filter((i) => !covered.includes(i)).map((i) => [b.x[i], b.y[i]]));
    for (const q of blocks) {
      for (const i of q.ids) { ids.push(i); to.push(spot.get(i)); }
      if (q.name) this.trayOut[q.name] = q.ids.map((i) => [i, ...spot.get(i)]);
    }
    if (ids.length) this.glide(ids, to);
    if (fresh.length) dealt(fresh, fresh.map((i) => spot.get(i)));
    if (!ids.length && !fresh.length) this.fit(true);
  }
  // Joined groups (`roots`) lying where trays come up slide to the nearest spot clear of the trays, the box, the lid and every other
  // group (`grouped`: all pieces in loose groups). Returns the pieces that moved.
  slideClear(roots, grouped) {
    const b = this.board, { cw, ch, pad } = this.puz, m = pad * 0.6;
    const box = (i) => { const g = group(b, i), xs = g.map((k) => b.x[k]), ys = g.map((k) => b.y[k]); return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + cw + m, y1: Math.max(...ys) + ch + m }; };
    const walls = [...this.walls(),
      ...[...new Set(grouped.map((i) => find(b, i)))].filter((g) => !roots.includes(g)).map(box)];
    for (const g of roots) {
      const r = box(g), xs = [0, ...walls.flatMap((o) => [o.x0 - m - r.x1, o.x1 + m - r.x0])], ys = [0, ...walls.flatMap((o) => [o.y0 - m - r.y1, o.y1 + m - r.y0])];
      let best = null;
      for (const dx of xs) for (const dy of ys) {
        const d = Math.hypot(dx, dy);
        if ((!best || d < best.d) && walls.every((o) => r.x1 + dx <= o.x0 || r.x0 + dx >= o.x1 || r.y1 + dy <= o.y0 || r.y0 + dy >= o.y1)) best = { d, dx, dy };
      }
      moveGroup(b, g, best.dx, best.dy); this.sync(g);   // (there is always one: past everything)
      coop.send("drop", { i: g, x: b.x[g], y: b.y[g], tol: 0 });
      walls.push(box(g));
    }
    return roots.flatMap((g) => [...group(b, g)]);
  }
  // Spots on the table (top-left corners) on an even lattice round the box, the lid and the trays, clear of them and of the pieces that
  // stay (`stay`: top-left corners). `blocks` ({ ids, at }): each lands side by side in a neat block (rows of the tray's order) as near
  // to `at` as there is room; `fresh` pieces fill the free spots nearest the box, ring by ring, so the table stays compact.
  spots(blocks, fresh, stay) {
    const { cw, ch, pad } = this.puz, b = this.board, c = this.core(), m = pad * 0.5;
    const L = lattice({ ...this.puz, W: c.x1 - c.x0, H: c.y1 - c.y0, rim: 0, peek: 0 });
    const walls = this.walls();
    const pos = (j, i) => { const [x, y] = L.at(j, i); return [x + c.x0, y + c.y0]; };
    const memo = new Map(), out = new Map();
    const free = (j, i) => {
      const key = `${j},${i}`;
      if (!memo.has(key)) {
        const [x, y] = pos(j, i);
        memo.set(key, walls.every((o) => x + cw + m <= o.x0 || x - m >= o.x1 || y + ch + m <= o.y0 || y - m >= o.y1)
          && stay.every(([sx, sy]) => Math.abs(x - sx) >= cw + pad || Math.abs(y - sy) >= ch + pad));
      }
      return memo.get(key);
    };
    const take = (i, j, r) => { memo.set(`${j},${r}`, false); out.set(i, pos(j, r)); };
    for (const { ids, at: [tx, ty] } of blocks) {
      const n = ids.length;
      let best = null;
      for (let R = 8; !best && R <= 64; R *= 2) for (let cols = 1; cols <= n; cols++) {
        const rows = Math.ceil(n / cols);
        if ((cols > 1 && Math.ceil(n / (cols - 1)) === rows) || cols > rows * 3 || rows > cols * 3) continue;   // (one shape per row count; never a long thin line)
        const bw = (cols - 1) * L.sx, bh = (rows - 1) * L.sy;
        for (let j0 = 1 - R; j0 <= L.mx - 1 + R; j0++) for (let i0 = 1 - R; i0 <= L.my - 1 + R; i0++) {
          const [x, y] = pos(j0, i0), score = Math.hypot(x + bw / 2 - tx, y + bh / 2 - ty) + 0.3 * Math.abs(bw - bh);   // near, and squarish
          if (best && score >= best.score) continue;
          let ok = true;
          for (let q = 0; q < n && ok; q++) ok = free(j0 + (q % cols), i0 + Math.floor(q / cols));
          if (ok) best = { score, j0, i0, cols };
        }
      }
      ids.forEach((i, q) => (best ? take(i, best.j0 + (q % best.cols), best.i0 + Math.floor(q / best.cols)) : out.set(i, [b.x[i], b.y[i]])));
    }
    if (fresh.length) {
      const ring = (j, i) => Math.max(j < 1 ? 1 - j : j > L.mx - 1 ? j - L.mx + 1 : 0, i < 1 ? 1 - i : i > L.my - 1 ? i - L.my + 1 : 0), cells = [];
      for (let r = 0; r <= 80 && cells.length < fresh.length; r++)
        for (let j = 1 - r; j <= L.mx - 1 + r; j++) for (let i = 1 - r; i <= L.my - 1 + r; i++) if (ring(j, i) === r && free(j, i)) cells.push([j, i]);
      const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, used = new Set();
      for (const i of [...fresh].sort((p, q) => Math.hypot(b.x[p] - cx, b.y[p] - cy) - Math.hypot(b.x[q] - cx, b.y[q] - cy))) {   // nearest the box first, each to the free spot nearest to it
        let best = -1, bd = Infinity;
        cells.forEach(([j, r], k) => { if (used.has(k)) return; const [x, y] = pos(j, r), d = Math.hypot(x - b.x[i], y - b.y[i]); if (d < bd) { bd = d; best = k; } });
        if (best < 0) { out.set(i, [b.x[i], b.y[i]]); continue; }
        used.add(best); take(i, ...cells[best]);
      }
    }
    return out;
  }
  // a colour key per piece: hue for colourful pieces, then the greys and creams from dark to light
  hues() {
    if (this._hues) return this._hues;
    const { cols, rows, img } = this.puz, c = document.createElement("canvas"), k = 4;
    c.width = cols * k; c.height = rows * k;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data, out = [];
    for (let i = 0; i < cols * rows; i++) {
      const cx = (i % cols) * k, cy = ((i / cols) | 0) * k;
      let r = 0, gg = 0, bb = 0;
      for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { const o = ((cy + y) * c.width + cx + x) * 4; r += d[o]; gg += d[o + 1]; bb += d[o + 2]; }
      r /= k * k * 255; gg /= k * k * 255; bb /= k * k * 255;
      const mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb), l = (mx + mn) / 2, sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
      let h = 0;
      if (mx !== mn) h = mx === r ? ((gg - bb) / (mx - mn) + 6) % 6 : mx === gg ? (bb - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4;
      out.push(sat < 0.18 ? 400 + l * 100 : h * 60);
    }
    return (this._hues = out);
  }

  // a piece is "in the frame" (locked, like tanggle) when it sits exactly on its spot in the picture
  locked(i) { const b = this.board; return !this.rot?.[i] && Math.abs(b.x[i] - (i % b.cols) * b.cw) < 0.5 && Math.abs(b.y[i] - ((i / b.cols) | 0) * b.ch) < 0.5; }
  lockedGroup(i) { return group(this.board, i).some((k) => this.locked(k)); }

  // ---- table colour + frame outline ----
  setDesk(d) {
    this.dark = lum(d.color) < 0.45;
    document.documentElement.style.setProperty("--desk", d.color);   // the canvas is see-through: the table is the page (texture + light in CSS)
    document.documentElement.dataset.tex = d.tex ?? "";
    // dark tables: deeper piece shadows so the pieces still lift off the table
    this.shadowA = this.dark ? 0.62 : 0.45;
    for (const sh of this.shadows ?? []) sh.setAlpha(this.finished ? 0.12 : this.shadowA);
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
      const k = e.dataset.edge === "hud" ? (innerWidth <= 700 ? "top" : null) : e.dataset.edge === "bar" ? (SIDE_CARD.matches ? "right" : "bottom") : e.dataset.edge;   // (the phone bar stands on the right when the phone is on its side)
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
    const c = this.core();
    let x0 = c.x0, y0 = c.y0, x1 = c.x1, y1 = c.y1;   // the box, the lid and the trays
    for (let i = 0; i < b.x.length; i++) { x0 = Math.min(x0, b.x[i]); y0 = Math.min(y0, b.y[i]); x1 = Math.max(x1, b.x[i] + cw); y1 = Math.max(y1, b.y[i] + ch); }
    return { x0: x0 - pad * 1.2, y0: y0 - pad * 1.2, x1: x1 + pad * 1.2, y1: y1 + pad * 1.2 };
  }
  fitZoom(rect = this.tableRect(), below = 0, right = 0) {
    const cam = this.cameras.main, n = this.insets();
    return Math.min((cam.width - n.left - Math.max(n.right, right * DPR)) / (rect.x1 - rect.x0), (cam.height - n.top - Math.max(n.bottom, below * DPR)) / (rect.y1 - rect.y0));
  }
  zoomRange() { const f = this.fitZoom(); return [f * 0.5, Math.max(f * 2.5, (260 * DPR) / this.puz.cw)]; }
  // `card`: screen px kept free for the finish card, at the bottom ({ below }) or on the right on landscape phones ({ right }),
  // so the picture sits beside it
  fit(animate, rect = this.tableRect(), card = {}, ms = 700) {
    const { below = 0, right = 0 } = card, cam = this.cameras.main, n = this.insets(), bot = Math.max(n.bottom, below * DPR), rgt = Math.max(n.right, right * DPR), z = this.fitZoom(rect, below, right);
    this.stopGlide(); this.tweens.killTweensOf(cam); this.wz = null;   // a newer fit wins over one still on its way (or a wheel zoom)
    const cx = (rect.x0 + rect.x1) / 2 - (n.left - rgt) / (2 * z), cy = (rect.y0 + rect.y1) / 2 - (n.top - bot) / (2 * z);
    if (!animate || REDUCED) { cam.setZoom(z); cam.centerOn(cx, cy); this.syncAll(); return; }
    this.tweens.add({ targets: cam, zoom: z, scrollX: cx - cam.width / 2, scrollY: cy - cam.height / 2, duration: ms, ease: "Sine.easeInOut" });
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
  // wheel and keys: the zoom eases toward its target over a few frames (smooth, like tanggle) instead of jumping
  zoomTo(sx, sy, factor) {
    const [lo, hi] = this.zoomRange(), z = Phaser.Math.Clamp((this.wz?.z ?? this.cameras.main.zoom) * factor, lo, hi);
    if (REDUCED) { this.zoomAt(sx, sy, z / this.cameras.main.zoom); return; }
    this.wz = { x: sx, y: sy, z };
  }
  easeZoom(dt) {
    const w = this.wz, cam = this.cameras.main;
    if (!w) return;
    const near = Math.abs(w.z / cam.zoom - 1) < 0.002;
    this.zoomAt(w.x, w.y, near ? w.z / cam.zoom : Math.pow(w.z / cam.zoom, Math.min(1, dt / 70)));
    if (near) this.wz = null;
  }

  // ---- pieces ----
  // A lifted group draws a little bigger around the pointer, with a larger, softer shadow (this.lift.k = scale, .h = height 0..1).
  sync(i) {
    const { pad } = this.puz, z = this.cameras.main.zoom, b = this.board;
    for (const m of group(b, i)) {
      const L = this.lift?.set.has(m) ? this.lift : null, k = L ? L.k : 1, h = L ? L.h : 0;
      const off = ((3 + 18 * h) * DPR) / z, th = Math.min(Math.max(Math.min(this.puz.cw, this.puz.ch) * 0.045, (1.6 * DPR) / z), (4.5 * DPR) / z) * (1 + 0.4 * h);
      let x = b.x[m] - pad, y = b.y[m] - pad;
      const o = this.slide?.off.get(m);
      if (o) { x += o[0] * (1 - this.slide.t); y += o[1] * (1 - this.slide.t); }
      if (L) { x = L.ax + (x - L.ax) * k; y = L.ay + (y - L.ay) * k; }
      const hx = (this.puz.cw / 2 + pad) * k, hy = (this.puz.ch / 2 + pad) * k, ang = this.rotAngle(m);   // turned around the cell centre
      this.sprites[m].setOrigin(0.5).setPosition(x + hx, y + hy).setScale(k).setAngle(ang);
      this.sides[m].setOrigin(0.5).setPosition(x + hx + th * 0.55, y + hy + th).setScale(k).setAngle(ang);
      this.shadows[m].setOrigin(0.5).setPosition(x + hx + off * 0.5, y + hy + off).setScale((k / this.puz.shadowK) * (1 + 0.06 * h)).setAngle(ang).setAlpha(this.finished ? 0.12 : (this.shadowA ?? SHADOW_A) - 0.12 * h);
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
    const b = this.board, px = b.x.slice(), py = b.y.slice(), [dx, dy] = this.rest(i, 0);   // a tab that now points at the wood moves the piece off it
    if (dx || dy) {
      moveGroup(b, i, dx, dy); this.slideIn(i, px, py, 160);
      this.rec?.ev.push(["d", i, R1(b.x[i]), R1(b.y[i]), 0]);
      coop.send("drop", { i, x: b.x[i], y: b.y[i], tol: 0 });
    }
    audio.play("pick");
    if (REDUCED) { this.sync(i); this.saveSoon(); return; }
    this.turning = { i, a: from };
    this.tweens.add({ targets: this.turning, a: from + 90, duration: 160, ease: "Back.easeOut", onUpdate: () => this.sync(i),
      onComplete: () => { this.turning = null; this.sync(i); } });
    this.saveSoon();
  }
  // a snap does not jump: the pieces that moved slide the last few px into place (like tanggle)
  slideIn(i, px, py, ms = 110) {
    this.endSlide();
    const off = new Map();
    for (const k of group(this.board, i)) { const dx = px[k] - this.board.x[k], dy = py[k] - this.board.y[k]; if (dx || dy) off.set(k, [dx, dy]); }
    if (!off.size || REDUCED) return;
    const S = this.slide = { i, off, t: 0 };
    this.tweens.add({ targets: S, t: 1, duration: ms, ease: "Cubic.easeOut", onUpdate: () => this.sync(S.i), onComplete: () => { if (this.slide === S) { this.slide = null; this.sync(S.i); } } });
  }
  endSlide() { const S = this.slide; if (!S) return; this.tweens.killTweensOf(S); this.slide = null; this.sync(S.i); }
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
    this.scaleLabels();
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
    const base = ++this.top;   // the whole group's card sides lie under all of its pieces (no dark lines at the joins)
    for (const k of group(this.board, i)) { this.sides[k].setDepth(base); this.sprites[k].setDepth(++this.top); this.shadows[k].setDepth(this.top); this.glideOf.delete(k); }   // (picked up: a glide it was in lets go of it)
  }

  // What piece i's group looks like where it lies: the box round its true outline (sides with a tab or a hole plus a hair of room for the
  // card edge; a straight border side exactly), the middle of its cells, and which sides are straight: [top, right, bottom, left], as turned now
  lying(i) {
    const { cw, ch, pad, pieces, cols, rows } = this.puz, b = this.board, flat = [false, false, false, false];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, mx0 = 1e9, my0 = 1e9, mx1 = -1e9, my1 = -1e9;
    for (const k of group(b, i)) {
      const { row, col, reach } = pieces[k], border = [row === 0, col === cols - 1, row === rows - 1, col === 0], cx = b.x[k] + cw / 2, cy = b.y[k] + ch / 2;
      const [t, r, d, l] = [0, 1, 2, 3].map((side) => { const o = (side - this.rot[k] + 4) % 4; flat[side] ||= border[o]; return (o % 2 ? cw : ch) / 2 + (border[o] ? 0 : reach[o] + pad * 0.1); });   // (o: the side of the uncut picture that points this way)
      x0 = Math.min(x0, cx - l); x1 = Math.max(x1, cx + r); y0 = Math.min(y0, cy - t); y1 = Math.max(y1, cy + d);
      mx0 = Math.min(mx0, cx); mx1 = Math.max(mx1, cx); my0 = Math.min(my0, cy); my1 = Math.max(my1, cy);
    }
    return { box: { x0, y0, x1, y1 }, mid: [(mx0 + mx1) / 2, (my0 + my1) / 2], flat };
  }
  // the things on the table a loose group never rests on: the whole wooden box, its lid, the trays
  walls() {
    const { W, H, rim } = this.puz;
    return [{ x0: -rim, y0: -rim, x1: W + rim, y1: H + rim }, this.lidBox(), ...this.trays];
  }
  lidBox() { const r = this.lidImg.getBounds(), s = this.lidSpare; return { x0: r.x + s, y0: r.y + s, x1: r.right - s, y1: r.bottom - s }; }   // (its picture is larger: room for the shadow)
  // How far this player's drop still has to move to rest (see rest.js): dropped over the box it goes inside, a straight side within `near` of
  // the same side of the box flush against it; dropped outside it stays on the table; never off the screen.
  rest(i, near) {
    const { W, H, pad, rim, cw, ch } = this.puz, b = this.board;
    if (group(b, i).length === 1 && this.trayAt(b.x[i] + cw / 2, b.y[i] + ch / 2) >= 0) return [0, 0];   // a single piece may rest in a tray; a group never
    const n = this.insets(), cam = this.cameras.main, a = this.toWorld(n.left, n.top), c = this.toWorld(cam.width - n.right, cam.height - n.bottom), { box, mid, flat } = this.lying(i);
    return restOffset(box, mid, flat, { W, H, rim, walls: this.walls(), gap: pad * 0.3, near, view: { x0: a.x, y0: a.y, x1: c.x, y1: c.y } });
  }
  // a group put down on loose pieces: any loose piece more than half hidden under it slides gently out from under it
  unstack(i) {
    const b = this.board, { cw, ch, pad } = this.puz, mine = new Set(group(b, i));
    if (this.lockedGroup(i)) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const k of mine) { x0 = Math.min(x0, b.x[k]); y0 = Math.min(y0, b.y[k]); x1 = Math.max(x1, b.x[k] + cw); y1 = Math.max(y1, b.y[k] + ch); }
    const ids = [], to = [], walls = this.walls();
    for (const j of this.loose()) {
      if (mine.has(j)) continue;
      let cover = 0;
      for (const k of mine) cover += Math.max(0, Math.min(b.x[j], b.x[k]) + cw - Math.max(b.x[j], b.x[k])) * Math.max(0, Math.min(b.y[j], b.y[k]) + ch - Math.max(b.y[j], b.y[k]));
      if (cover < cw * ch * 0.5) continue;
      const g = pad * 0.6, opts = [[x0 - g - cw - b.x[j], 0], [x1 + g - b.x[j], 0], [0, y0 - g - ch - b.y[j]], [0, y1 + g - b.y[j]]];
      const r = this.lying(j).box, { W, H } = this.puz, clear = ([ex, ey]) => {   // inside the box or out on the table, not on the wood
        const q = { x0: r.x0 + ex, y0: r.y0 + ey, x1: r.x1 + ex, y1: r.y1 + ey };
        return (q.x0 >= -1 && q.y0 >= -1 && q.x1 <= W + 1 && q.y1 <= H + 1) || offWalls(q, walls);
      };
      opts.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
      const [ex, ey] = opts.find(clear) ?? opts[0];
      ids.push(j); to.push([b.x[j] + ex, b.y[j] + ey]);
    }
    if (ids.length) this.glide(ids, to, true, false);
  }

  // ---- co-op: moves from other players ----
  remoteMove(i, x, y) {
    const b = this.board;
    if (this.finished || this.lockedGroup(i) || (this.drag && find(b, this.drag.i) === find(b, i)) || this.pocket.includes(i)) return;
    moveGroup(b, i, x - b.x[i], y - b.y[i]);
    if (!this.remoteUp?.has(find(b, i))) { (this.remoteUp ??= new Set()).add(find(b, i)); this.raise(i); }
    this.sync(i);
  }
  remoteDrop(i, x, y, tol, rest) {
    const b = this.board;
    if (this.finished) return;
    if (this.drag && find(b, this.drag.i) === find(b, i)) this.drag = null;   // both held it: theirs wins
    this.remoteUp?.delete(find(b, i));
    for (const k of group(b, i)) this.glideOf.delete(k);
    if (!this.lockedGroup(i)) moveGroup(b, i, x - b.x[i], y - b.y[i]);
    this.settle(i, tol, false, rest ?? [0, 0]);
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
  pocketSweep(p) {
    const w = this.toWorld(p.x, p.y), i = this.hit(w.x, w.y);
    if (i < 0 || group(this.board, i).length > 1 || this.lockedGroup(i) || this.pocket.length >= POCKET_MAX) return;
    this.pocket.push(i);
    this.raise(i);
    audio.play("pick");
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
      const [dx, dy] = this.rest(i, 0); b.x[i] += dx; b.y[i] += dy;   // never on the wood either
      this.sync(i);
      this.rec?.ev.push(["s", [i, R1(b.x[i]), R1(b.y[i])]]);
    });
    coop.send("place", { list: list.flatMap((i) => [i, b.x[i], b.y[i]]) });
    audio.play("click");
    this.saveSoon();
  }

  // ---- organize (tanggle's Organization menu): loose pieces glide to neat slots ----
  // loose pieces on the table (not joined, not in the box, not sorted into a tray)
  loose() { const b = this.board; return this.puz.pieces.map((p) => p.i).filter((i) => group(b, i).length === 1 && !this.locked(i) && this.trayOf(i) < 0); }
  glide(ids, slots, mine = true, refit = true) {
    if (mine) coop.send("place", { list: ids.flatMap((i, k) => [i, slots[k][0], slots[k][1]]) });
    const b = this.board, from = ids.map((i) => [i, b.x[i], b.y[i]]);
    for (const i of ids) this.raise(i);
    this.rec?.ev.push(["s", ids.flatMap((i, k) => [i, R1(slots[k][0]), R1(slots[k][1])])]);
    // a piece picked up (or joined, or put in the box) while it glides stays where the player has it, also after it is put down
    const me = {};
    for (const i of ids) this.glideOf.set(i, me);
    const free = (i) => this.glideOf.get(i) === me && !(this.drag && find(b, this.drag.i) === find(b, i)) && group(b, i).length === 1 && !this.locked(i) && !this.pocket?.includes(i);
    const step = (t) => from.forEach(([i, x, y], k) => { if (!free(i)) return; b.x[i] = x + (slots[k][0] - x) * t; b.y[i] = y + (slots[k][1] - y) * t; this.sync(i); });
    if (REDUCED) { step(1); if (mine && refit) this.fit(false); this.labelTrays(); }
    else { const o = { t: 0 }, tw = this.tweens.add({ targets: o, t: 1, duration: 480, ease: "Cubic.easeInOut", onUpdate: () => step(o.t), onComplete: () => { this.gliding.delete(land); if (mine && refit) this.fit(true); this.labelTrays(); this.saveSoon(); } }), land = () => { tw.stop(); this.gliding.delete(land); step(1); }; this.gliding.add(land); }
    audio.play("pick");
    this.saveSoon();
    return ids.length;
  }
  // "Organize pieces outside frame": nearest ring slots, each piece to the closest free one
  organize() {
    if (this.finished) return 0;
    const ids = this.loose(), slots = this.ring(ids.length), b = this.board, used = new Set(), to = [];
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
    return this.glide(ids, shuffle(this.ring(ids.length)));
  }
  // "Organize pieces by zones": every loose piece goes to the picked zones, in rows (or shuffled)
  toZones(zones, mix) {
    if (this.finished || !zones.size) return 0;
    const ids = this.loose(), slots = around(this.puz, this.core(), (p) => zoneSlots(p, zones, ids.length));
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
    this.endSlide();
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
        sx: p.x, sy: p.y, moved: 0, from: this.trayOf(i) };
      this.raise(i);
      this.endLift();
      this.lift = { i, set: new Set(group(this.board, i)), k: 1, h: 0, ax: w.x, ay: w.y };
      this.liftTo(1.04, 1, 110);
      audio.play("pick");
      if (!this.started) { this.started = true; this.clock.since = performance.now(); }
      coach.grabbed();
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
    } else if (!this.drag && p.rightButtonDown() && !this.pinch) { this.pocketSweep(p); this.pocketFollow(p); }   // hold right and sweep: pick up several
    else if (this.pocket.length && !this.drag) this.pocketFollow(p);
    if (this.pan && p.id === this.pan.id && !this.pinch) {
      const nx = this.pan.sx - (p.x - this.pan.x) / cam.zoom, ny = this.pan.sy - (p.y - this.pan.y) / cam.zoom, now = performance.now(), dt = Math.max(1, now - (this.pan.t ?? now - 16));
      this.pan.vx = (nx - cam.scrollX) / dt; this.pan.vy = (ny - cam.scrollY) / dt; this.pan.t = now;
      cam.scrollX = nx; cam.scrollY = ny;
    }
  }
  up(p) {
    if (this.pinch) { if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinch = null; return; }
    if (this.drag && p.id === this.drag.id && (!this.drag.sticky || this.drag.moved >= 6)) this.drop();   // toggle mode: a real drag still drops where it is let go
    if (this.pan && p.id === this.pan.id && Math.hypot(p.x - this.pan.x, p.y - this.pan.y) < 6 * DPR) {   // a tap on the lid: peek at the picture
      const w = this.toWorld(p.x, p.y), { W, H, rim } = this.puz;
      const L = this.lidBox(), onLid = w.x > L.x0 && w.x < L.x1 && w.y > L.y0 && w.y < L.y1, onBox = w.x > -rim && w.y > -rim && w.x < W + rim && w.y < H + rim;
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
    this.dropFrom = this.drag.from ?? -1;
    this.drag = null;
    if (tapped && this.hard) {   // hard mode: a double tap (double-click) turns the piece
      const now = performance.now(), dbl = this.lastTap?.i === i && now - this.lastTap.t < 380;
      this.lastTap = dbl ? null : { i, t: now };
      if (dbl) { this.liftTo(1, 0, 120); this.turn(i); return; }
    }
    const easy = ui.opts.easySnap, tol = Math.min(s * (easy ? 0.42 : 0.3), ((easy ? 40 : 24) * DPR) / this.cameras.main.zoom), from = this.dropFrom;   // ~24 screen px (40 with Easy snap), never more than 30% (42%) of a piece
    this.settle(i, tol, true);
    if (from >= 0 && this.trayOf(i) !== from) this.layoutTray(from);   // the tray it left closes the gap
  }
  // a piece (group) was put down at its current spot: snap to neighbours and into the box, with all the feedback.
  // `mine` = this player's move (counts for the stats); remote co-op moves come through here too, with the `rest` move their player's drop made
  settle(i, tol, mine, rest) {
    const b = this.board, carried = group(b, i).length;   // the pieces that were put down (before they join anything)
    const drop = { i, x: b.x[i], y: b.y[i], tol }, px = b.x.slice(), py = b.y.slice();
    const fixed = (k) => this.locked(k), turned = (k) => this.rot[k] !== 0;
    const fit = () => {   // joins what it lies next to; returns how many pieces joined
      this.rec?.ev.push(["d", i, R1(b.x[i]), R1(b.y[i]), R1(tol)]);
      let joined = snap(b, i, tol, fixed, turned);
      // into the frame: any piece of the group close to its spot in the picture pulls the group in and locks it
      if (!this.lockedGroup(i) && !turned(i)) for (const k of group(b, i)) {
        const dx = (k % b.cols) * b.cw - b.x[k], dy = ((k / b.cols) | 0) * b.ch - b.y[k];
        if (Math.hypot(dx, dy) <= tol) { moveGroup(b, i, dx, dy); joined += snap(b, i, tol, fixed, turned); break; }
      }
      return joined;
    };
    let joined = fit();
    if (!this.lockedGroup(i)) {   // still loose: off the wood, then it joins what it came to rest next to, like any drop there
      rest ??= this.rest(i, tol);
      if (rest[0] || rest[1]) { moveGroup(b, i, ...rest); joined += fit(); }
    }
    if (mine) coop.send("drop", { ...drop, rest: rest ?? [0, 0] });   // both players' tables end up the same, whatever each has in view
    const framed = this.lockedGroup(i);   // only loose groups are dragged, so locked now = just went into the frame
    if (mine) { const st = this.stats; st.moves++; st.streak = joined || framed ? st.streak + 1 : 0; st.best = Math.max(st.best, st.streak); }
    if (framed && mine) coop.placed(carried);
    const L = this.lift, cx = b.x[i] + this.puz.cw / 2, cy = b.y[i] + this.puz.ch / 2;
    if (L) { L.ax = cx; L.ay = cy; }
    if (joined || framed) {
      if (this.lockedGroup(i)) { for (const k of group(b, i)) { this.sides[k].setDepth(-1e6 - 1); this.sprites[k].setDepth(-1e6 + k); this.shadows[k].setDepth(-1e6 + k); } }   // framed pieces lie under the loose ones
      else this.raise(i);
      this.slideIn(i, px, py);
      if (mine) this.liftTo(1, 0, 70, "Sine.easeIn", () => this.liftTo(1.03, 0.1, 80, "Sine.easeOut", () => this.liftTo(1, 0, 160, "Back.easeOut")));
      if (!REDUCED) {
        this.sparks.explode(joined >= 6 ? 16 : 9, cx, cy);
        // a soft warm glow blooms at the joint
        const ps = Math.min(this.puz.cw, this.puz.ch), glow = this.add.image(cx, cy, "spark").setDepth(1e9 + 1).setBlendMode("ADD").setTint(0xffe6b0).setAlpha(0.9).setScale((ps * 0.5) / 64);
        this.tweens.add({ targets: glow, scale: (ps * 2.4) / 64, alpha: 0, duration: 520, ease: "Cubic.easeOut", onComplete: () => glow.destroy() });
      }
      if (mine && !framed) this.unstack(i);
      if (!done(b)) audio.play(joined >= Math.max(6, this.puz.pieces.length * 0.1) ? "chime" : "click");
      ui.progress(this); this.updateGlow();
      if (framed) this.milestones(mine);
    } else {
      if (mine) this.liftTo(1, 0, 150);
      const k = group(b, i).length === 1 ? this.trayAt(cx, cy) : -1;
      if (k >= 0) { if (mine) { this.endLift(); this.layoutTray(k, [i]); audio.play("tray"); } }   // into a tray: it lines up with the others
      else { this.slideIn(i, px, py, 220); if (mine) this.unstack(i); }
    }
    this.sync(i);
    window.pdEvents?.push({ t: mine ? "drop" : "remote-drop", i, joined, framed });
    if (mine) coach.dropped(this, framed);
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
    const { rim } = this.puz, fr = this.frameSize();
    this.finishRect = { x0: -fr.bx - pad * 0.5, x1: W + fr.bx + pad * 0.5, y0: -fr.by - pad * 0.5, y1: H + fr.by + pad * 0.5 };
    this.updateGlow();
    this.tweens.add({ targets: this.shadows, alpha: 0.12, duration: 600 });
    // the table clears: trays, their labels, the lid and the faint picture fade away; only the picture is left
    this.tweens.add({ targets: [...(this.trayImgs ?? []), ...(this.trayTags ?? []), this.lidImg, this.hint], alpha: 0, duration: REDUCED ? 0 : 400 });
    audio.play("click");
    this.time.delayedCall(250, () => audio.play("finish"));
    // the seams melt into one whole picture, then a wooden frame drops around it
    this.tweens.killTweensOf(this.ghost);
    this.tweens.add({ targets: this.ghost, alpha: GHOST_DONE, delay: REDUCED ? 0 : 500, duration: REDUCED ? 0 : 1100, ease: "Sine.easeInOut" });
    this.showFrame(REDUCED ? 0 : 1300);
    ui.finished(this, this.clock.base);
    this.fit(true, this.finishRect, ui.cardSpace(), 1500);   // after the card is filled in, so it can be measured
    if (!REDUCED && ui.opts.confetti) this.time.delayedCall(500, () => confetti());
    this.saveNow();
    lib.addToGallery({ ref: this.item.ref, title: this.item.title, game: this.item.game, pieces: this.puz.pieces.length, daily: this.daily ?? null,
      ms: Math.round(this.clock.base), at: Date.now(), thumb: lib.thumb(this.puz.img) }).then((list) => { ui.galleryChanged(list); ui.packDone(list); });
    if (this.daily) ui.dailyDone(this.daily);
    progress.lifetime(this.puz.pieces.length);
  }
  // the Flow wooden frame (assets/art/frame.webp) sized so its opening fits the picture; bx/by = its border in world px
  frameSize() {
    const { W, H } = this.puz, sx = W / (FRAME.iw - FRAME.lap), sy = H / (FRAME.ih - FRAME.lap);
    return { sx, sy, bx: FRAME.ix * sx, by: FRAME.iy * sy };
  }
  showFrame(delay) {
    if (!this.textures.exists("frame")) return;
    const { W, H } = this.puz, f = this.frameSize();
    this.frameImg ??= this.add.image(W / 2, H / 2, "frame").setDepth(1e9 + 3);
    this.tweens.killTweensOf(this.frameImg);
    this.frameImg.setVisible(true).setAlpha(delay ? 0 : 1).setScale(f.sx * (delay ? 1.08 : 1), f.sy * (delay ? 1.08 : 1));
    if (delay) this.tweens.add({ targets: this.frameImg, alpha: 1, scaleX: f.sx, scaleY: f.sy, delay, duration: 520, ease: "Back.easeOut",
      onStart: () => audio.play("click") });
  }
  // pieces into the frame: a bell at 25 / 50 / 75 % and a music-box run when the whole border is in (once each)
  milestones(mine) {
    const n = this.puz.pieces.length, b = this.board, st = this.stats, have = new Set(st.marks ?? []), added = [];
    if (done(b)) return;
    let placed = 0, edges = 0, edgeN = 0;
    for (let i = 0; i < n; i++) { const l = this.locked(i); placed += l; if (isEdge(b, i)) { edgeN++; edges += l; } }
    for (const m of [25, 50, 75]) if (!have.has(m) && placed / n >= m / 100) { have.add(m); added.push(m); }
    if (!have.has("edges") && edges === edgeN && n >= 12) { have.add("edges"); added.push("edges"); }
    st.marks = [...have];
    if (!added.length) return;
    if (mine) audio.play(added.includes("edges") ? "edges" : "milestone");
    ui.cheer();
    // a few words too (the bell is easy to miss with the sound off): the border, and halfway
    if (added.includes("edges")) ui.quietNote(this, tr("The border is done!"));
    else if (added.includes(50)) ui.quietNote(this, tr("Halfway there!"));
  }
  elapsed() { return this.clock.base + (this.clock.since ? performance.now() - this.clock.since : 0); }
  pause(hidden) {
    if (!this.clock || this.building) return;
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
    const run = this.run, gone = () => run !== this.run;   // a new puzzle started while this played: stop, touch nothing
    const real = this.board, { cols, rows, cw, ch } = this.puz, n = cols * rows, rb = createBoard(cols, rows, cw, ch);
    for (let i = 0; i < n; i++) { rb.x[i] = this.rec.start[2 * i]; rb.y[i] = this.rec.start[2 * i + 1]; }
    this.board = rb;
    const realRot = this.rot;
    this.rot = Uint8Array.from(this.rec.rot0 ?? new Array(n).fill(0));
    this.tweens.killTweensOf(this.ghost);
    this.ghost.setAlpha(0);
    this.frameImg?.setVisible(false);
    for (let i = 0; i < n; i++) this.shadows[i].setAlpha(this.shadowA ?? SHADOW_A);
    this.fit(true);
    this.syncAll();
    await new Promise((r) => this.time.delayedCall(REDUCED ? 0 : 800, r));
    if (gone()) return;
    const homeFixed = (k) => Math.abs(rb.x[k] - (k % cols) * cw) < 0.5 && Math.abs(rb.y[k] - ((k / cols) | 0) * ch) < 0.5, turned = (k) => this.rot[k] !== 0;
    const evs = this.rec.ev, ms = REDUCED ? 0 : Math.max(25, Math.min(260, 11000 / Math.max(1, evs.length)));
    for (const e of evs) {
      if (gone()) return;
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
    if (gone()) return;
    this.board = real;
    this.rot = realRot;
    this.syncAll();
    for (let i = 0; i < n; i++) this.shadows[i].setAlpha(0.12);
    this.fit(true, this.finishRect, ui.cardSpace());
    this.tweens.add({ targets: this.ghost, alpha: GHOST_DONE, delay: REDUCED ? 0 : 400, duration: REDUCED ? 0 : 900 });
    this.showFrame(REDUCED ? 0 : 900);
    this.replaying = false;
    window.pdEvents?.push({ t: "timelapse", events: evs.length });
    ui.replayDone();
  }

  // ---- auto-save (IndexedDB) ----
  snapshot() {
    return { v: 1, count: this.count, seed: this.seed, L: this.puz.L, image: this.item.ref, board: save(this.board), trays: [], trayOut: this.trayOut,
      elapsed: Math.round(this.elapsed()), finished: !!this.finished, at: Date.now(), rec: this.rec, stats: this.stats,
      hard: this.hard, mystery: this.mystery, crop: this.crop, rot: [...this.rot], daily: this.daily ?? null, style: this.style };
  }
  // throttled, not debounced: a burst of moves still saves at least every 400 ms
  saveSoon() { if (!this.saveTimer) this.saveTimer = setTimeout(() => this.saveNow(), 400); }
  // IndexedDB (async, may not finish while the page closes) plus a synchronous localStorage copy;
  // on boot the newer of the two wins, so a reload right after a move keeps it
  saveNow() {
    clearTimeout(this.saveTimer); this.saveTimer = null;
    if (this.replaying || this.building || !this.clock || (this.backdrop && !this.started)) return;   // (a scene that is still being built has nothing to save yet)
    this.labelTrays();
    pref("clock", JSON.stringify({ seed: this.seed, ms: Math.round(this.elapsed()) }));
    const snap = this.snapshot();
    saveLocal(snap);
    return store.put("current", snap);
  }

  update(_t, dt) {
    if (this.drag && !this.drag.sticky && ui.opts.edgeMove) {
      const p = this.input.activePointer, cam = this.cameras.main, m = 40 * DPR, v = (dt * 0.6 * DPR) / cam.zoom;
      const ex = p.x < m ? -1 : p.x > cam.width - m ? 1 : 0, ey = p.y < m ? -1 : p.y > cam.height - m ? 1 : 0;
      if (ex || ey) { cam.scrollX += ex * v; cam.scrollY += ey * v; this.move(p); }
    }
    this.easeZoom(dt);
    if (this.cameras.main.zoom !== this.shadowZoom) this.syncAll();
    ui.tick(this);
    coop.frame(this);
  }
}

const hitCtx = document.createElement("canvas").getContext("2d");
const SIDE_C = 0xa47a55, SHADOW_A = 0.45, GHOST_DONE = 1, POCKET_MAX = 5, HINT_A = 0.13;
const lum = (hex) => { const v = parseInt(hex.slice(1), 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
// table colours (Pieceful pastels + one dark); the colour picker allows any other
// table colours and textures (tex: felt / linen / wood, drawn by CSS on the page behind the see-through canvas)
const DESKS = {
  lavender: { title: "Lilac", color: "#e6dcf0" },
  cream: { title: "Cream", color: "#f3eadf" },
  sage: { title: "Sage", color: "#d3e2cc" },
  sky: { title: "Sky", color: "#d4e5f2" },
  pink: { title: "Pink", color: "#f4d9e0" },
  warm: { title: "Warm wood", color: "#9e7353" },
  navy: { title: "Dark navy", color: "#1f2a44" },
  charcoal: { title: "Charcoal", color: "#2b2a2d" },
  felt: { title: "Green felt", color: "#5f8a6a", tex: "felt" },
  linen: { title: "Linen", color: "#ece2d2", tex: "linen" },
  wood: { title: "Wood table", color: "#b98a5e", tex: "wood" },
};
const DEFAULT_DESK = "lavender";
const TRAY_KEYS = ["trayEdges", "trayColours", "trayExtras"];   // Settings > Puzzle switches (stored like the other settings), in TRAYS order
// the player's cover (a Pieceful picture) and mood line for each track
const MOODS = {
  cafe: ["cafe/storefront-thumb.webp", "Warm piano, morning café"], rain: ["cafe/rainy-window-thumb.webp", "Soft rain on the window"],
  night: ["cafe/night-cafe-thumb.webp", "Quiet music box, late night"], chill: ["desk/study-desk-thumb.webp", "Easy lo-fi for focus"],
  loop: ["desk/night-desk-thumb.webp", "Lo-fi beats, desk lamp on"], chillout: ["cafe/terrace-thumb.webp", "Sunny terrace, slow afternoon"],
};
// shortcut keys: id: [default key, button it presses, label]
const KEY_ACTIONS = {
  outside: ["o", "orgOutside", "Organize pieces outside frame"], shuffle: ["k", "orgShuffle", "Shuffle pieces outside frame"], edges: ["e", "orgEdges", "Edge pieces to the Edges tray"],
  colours: ["c", "orgColours", "Sort by colour into the Colours tray"], trays: ["h", "traysBtn", "Show or hide the sort trays"],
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
// the synchronous copy of the board: the time-lapse record is dropped if the whole thing does not fit
function saveLocal(snap) {
  try { localStorage.setItem("puzzledesk.current", JSON.stringify(snap)); }
  catch { try { localStorage.setItem("puzzledesk.current", JSON.stringify({ ...snap, rec: null })); } catch {} }
}
// ---- long-term progress (localStorage): daily stamps, lifetime pieces ----
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hashStr = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const progress = {
  get() { try { return JSON.parse(pref("progress") ?? "{}") ?? {}; } catch { return {}; } },
  set(p) { pref("progress", JSON.stringify(p)); },
  lifetime(n) { const p = this.get(); p.pieces = (p.pieces ?? 0) + n; p.puzzles = (p.puzzles ?? 0) + 1; this.set(p); },
  dailyDone(day) { const p = this.get(); p.days = [...new Set([...(p.days ?? []), day])].sort().slice(-400); this.set(p); },
  has(day) { return (this.get().days ?? []).includes(day); },
  // days in a row ending today (or yesterday, if today's is not done yet)
  streak() {
    const got = new Set(this.get().days ?? []), d = new Date();
    if (!got.has(dayKey(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (got.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },
};
// today's puzzle: the same picture, cut and size for everyone on this day (seeded by the date, no server)
async function dailyPuzzle(day = dayKey()) {
  const packs = await lib.loadPacks(), pool = packs.flatMap((p) => p.images.map((i) => ({ ref: `pack/${p.id}/${i.id}`, img: i })));
  const h = hashStr(`pieceful-${day}`), pick = pool[h % pool.length];
  return { day, ref: pick.ref, title: pick.img.title, thumb: `packs/${pick.img.thumb ?? pick.img.src}`, n: DAILY_N, seed: h % 1e9 };
}
const DAILY_N = 36, FIRST_N = 24;
const packN = (n) => { const g = gridFor(n, 4, 3); return g.cols * g.rows; };   // the pieces a 4:3 pack picture really gets (36 asked: 7 x 5 = 35)
// how far each pack is: pictures finished and whether all are (every pack is open, always)
function packState(packs, gal) {
  const done = new Set(gal.map((e) => e.ref)), out = new Map();
  for (const p of packs) { const got = p.images.filter((i) => done.has(`pack/${p.id}/${i.id}`)).length; out.set(p.id, { got, complete: got === p.images.length }); }
  return out;
}
const streakText = (n) => (n === 1 ? t("1 day") : `${n} ${t("days in a row")}`);

function newestSave(idb) {
  let ls = null;
  try { ls = JSON.parse(localStorage.getItem("puzzledesk.current") ?? "null"); } catch {}
  if (!ls || (idb && (idb.at ?? 0) >= (ls.at ?? 0))) return idb ?? null;
  if (!ls.rec && idb?.seed === ls.seed) ls.rec = idb.rec ?? null;   // same puzzle: keep the time-lapse from IndexedDB
  return ls;
}

const tr = t;   // (inside Desk, `t` is often a tray)
const applyLang = () => { setLang(ui.lang); ui.showCredits(); if (!$("picker").hidden) ui.renderPicker(); if (!$("gallery").hidden) ui.openGallery(); if (!$("pickHero").hidden && !$("picker").hidden) ui.fillHome(null); ui.showSettings(); const d = desk(); if (d?.puz) { d.labelTrays(); ui.names(d); } };

// ---- first-move coach: a hand (no words) shows a piece going into the box, until the player has put one in ----
const coach = {
  start(s) { this.stop(); this.edgesShown = pref("edgesHint") === "1"; this.drops = 0; if (pref("coached") === "1" || s.saved) return; this.s = s; this.timer = setTimeout(() => this.show(), 1600); },
  stop() { clearTimeout(this.timer); this.anim?.cancel(); this.anim = null; $("coach").hidden = true; },
  // a corner piece that is lying loose on screen, and where it goes
  show() {
    const s = this.s;
    if (!s || s !== desk() || s.finished || pref("coached") === "1" || !$("picker").hidden) { if (s === desk() && pref("coached") !== "1") this.timer = setTimeout(() => this.show(), 1500); return; }
    const b = s.board, corners = [0, b.cols - 1, b.cols * (b.rows - 1), b.cols * b.rows - 1].filter((i) => !s.locked(i) && group(b, i).length === 1);
    if (!corners.length) return;
    const i = corners[0], a = window.pd.at(i), h = window.pd.home(i), el = $("coach");
    el.hidden = false;
    this.anim = el.animate([
      { transform: `translate(${a[0]}px, ${a[1]}px) scale(1)`, opacity: 0, offset: 0 },
      { transform: `translate(${a[0]}px, ${a[1]}px) scale(1)`, opacity: 1, offset: 0.15 },
      { transform: `translate(${a[0]}px, ${a[1]}px) scale(.88)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${h[0]}px, ${h[1]}px) scale(.88)`, opacity: 1, offset: 0.75 },
      { transform: `translate(${h[0]}px, ${h[1]}px) scale(1)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${h[0]}px, ${h[1]}px) scale(1)`, opacity: 0, offset: 1 },
    ], { duration: REDUCED ? 3200 : 2600, easing: REDUCED ? "steps(3)" : "ease-in-out", iterations: 2 });
    this.anim.onfinish = () => { $("coach").hidden = true; this.timer = setTimeout(() => this.show(), 2500); };
  },
  grabbed() { if (pref("coached") === "1") return; this.stop(); },
  // after a drop: done once a piece went into the box; else show the hand again a bit later.
  // Third drop on a puzzle with trays: the Edges button glows (once ever)
  dropped(s, framed) {
    if (framed) { pref("coached", "1"); this.stop(); }
    else if (pref("coached") !== "1") { clearTimeout(this.timer); this.timer = setTimeout(() => this.show(), 3500); }
    if (++this.drops === 3 && !this.edgesShown && s.tray("Edges") >= 0) {
      this.edgesShown = true; pref("edgesHint", "1");
      for (const e of document.querySelectorAll("#quickEdges")) { e.classList.remove("nudge"); void e.offsetWidth; e.classList.add("nudge"); setTimeout(() => e.classList.remove("nudge"), 4500); }
    }
  },
};

// ---- DOM UI ----
const ui = {
  // play options (Settings): kept in localStorage
  opts: { hint: pref("hint") !== "0", toggle: pref("toggle") === "1", highlight: pref("highlight") !== "0", reduced: pref("reduced") === "1", confetti: pref("confetti") !== "0",
    shadows: pref("shadows") !== "0", edgeMove: pref("edgeMove") === "1", easySnap: pref("easySnap") === "1",
    style: pref("style") === "round" ? "round" : "classic", size: ["s", "l"].includes(pref("size")) ? pref("size") : "m" },
  lang: pref("lang") === "id" ? "id" : "en",
  init() {
    const setReduced = () => { REDUCED = OS_REDUCED || this.opts.reduced; document.documentElement.classList.toggle("reduced", this.opts.reduced); };
    setReduced();
    for (const [id, key] of [["hintOn", "hint"], ["hintOn2", "hint"], ["toggleMode", "toggle"], ["highlightOn", "highlight"], ["reducedOn", "reduced"], ["confettiOn", "confetti"], ["shadowsOn", "shadows"], ["edgeMove", "edgeMove"], ["easySnap", "easySnap"]]) {
      $(id).checked = this.opts[key];
      $(id).onchange = () => {
        this.opts[key] = $(id).checked; pref(key, $(id).checked ? "1" : "0");
        if (key === "hint") $("hintOn").checked = $("hintOn2").checked = this.opts.hint;
        if (key === "reduced") setReduced();
        if (key === "highlight") desk()?.updateGlow();
        if (key === "shadows") desk()?.shadowLayer.setVisible(this.opts.shadows);
        if (key === "hint") { const d = desk(); if (d && !d.mystery) d.tweens.add({ targets: d.hint, alpha: this.opts.hint ? HINT_A : 0, duration: 250 }); }
        if (key === "toggle" && !$(id).checked && desk()?.drag?.sticky) desk().drop();
      };
    }
    // sort trays: one switch each in Settings > Puzzle, and the Trays button hides or shows them all
    TRAY_KEYS.forEach((k, n) => { $(k).onchange = () => { const show = this.trayShow(); show[n] = $(k).checked; this.setTrays(show); }; });
    $("traysBtn").onclick = () => {
      const show = this.trayShow();
      if (show.some(Boolean)) { pref("traysLast", JSON.stringify(show)); this.setTrays([false, false, false]); return; }
      let last = null;
      try { last = JSON.parse(pref("traysLast") ?? "null"); } catch {}
      this.setTrays(Array.isArray(last) && last.length === 3 && last.some(Boolean) ? last.map(Boolean) : [true, true, true]);   // the trays the player had before hiding them all
    };
    for (const kind of ["music", "sfx"]) {
      const el = $(kind === "music" ? "musicVol" : "sfxVol");
      el.value = Math.round(audio.vol[kind] * 100);
      const show = () => { $(kind === "music" ? "musicPct" : "sfxPct").textContent = `${el.value}%`; };
      el.oninput = () => { audio.unlock(); audio.setVolume(kind, Number(el.value) / 100); show(); };
      show();
    }
    initRail();
    // Settings > Puzzle / Display: piece shape, text size, language (segmented buttons), reset
    const seg = (id, get, set) => { const show = () => { for (const b of $(id).querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === get()); };
      for (const b of $(id).querySelectorAll("button")) b.onclick = () => { set(b.dataset.v); show(); }; show(); };
    seg("styleSeg", () => this.opts.style, (v) => { this.opts.style = v; pref("style", v); if (!$("pickStep2").hidden) this.drawCut(); });
    const setSize = (v) => { this.opts.size = v; pref("size", v); document.documentElement.dataset.size = v; desk()?.fit(false); };
    seg("sizeSeg", () => this.opts.size, setSize); setSize(this.opts.size);
    seg("langSeg", () => this.lang, (v) => { this.lang = v; pref("lang", v); applyLang(); });
    $("resetBtn").onclick = () => { $("resetAsk").hidden = false; };
    $("resetNo").onclick = () => { $("resetAsk").hidden = true; };
    $("resetYes").onclick = async () => {
      for (const k of ["current", "gallery", "photos", ...((await store.get("photos")) ?? []).map((id) => `photo:${id}`)]) await store.del(k);
      try { for (const k of Object.keys(localStorage)) if (k.startsWith("puzzledesk.")) localStorage.removeItem(k); } catch {}
      if (desk()) { desk().saveNow = () => {}; desk().saveSoon = () => {}; }   // the table must not save itself back
      location.replace(location.pathname + (params.has("mute") ? "?mute" : ""));
    };
    // every button gives a quiet paper tick (the table's own sounds are separate)
    addEventListener("click", (e) => { if (e.target.closest?.("button")) audio.play("ui"); }, true);
    this.initPreviewBox();
    this.initPicker();
    this.initMenus();
    $("replayBtn").onclick = () => { $("done").hidden = true; desk()?.timelapse(); };
    $("doneClose").onclick = () => { $("done").hidden = true; };
    $("downloadBtn").onclick = () => { const s = desk(); if (!s) return; s.puz.img.toBlob ? s.puz.img.toBlob((bl) => save(bl), "image/jpeg", 0.92) : null;
      function save(bl) { const a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = `pieceful-${s.item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } };
    $("new").onclick = () => this.openPicker(true);
    $("again").onclick = () => this.openPicker(true);
    $("wallBtn").onclick = () => this.openGallery(true);
    $("nextBtn").onclick = () => this.nextPicture();
    $("galleryBtn").onclick = () => this.openGallery();
    $("galClose").onclick = () => { $("gallery").hidden = true; if (desk()?.finished && $("picker").hidden) $("done").hidden = false; };
    // Settings: tabs (Sound, Controls, Accessibility, About)
    $("settingsBtn").onclick = () => { this.closeMenus(); $("settings").hidden = !$("settings").hidden; this.showSettings(); };
    $("settingsClose").onclick = () => { $("settings").hidden = true; $("resetAsk").hidden = true; };
    for (const t of document.querySelectorAll("#settings [data-tab]")) t.onclick = () => this.tab(t.dataset.tab);
    for (const [id, label] of [...Object.entries(TRACKS).map(([k, t]) => [k, t.title]), ["off", "Off"]]) {
      const b = document.createElement("button");
      b.textContent = label; b.dataset.track = id;
      b.onclick = () => { audio.unlock(); audio.setTrack(id); this.showSettings(); };
      $("tracks").append(b);
    }
    $("sfxOn").onchange = () => { audio.unlock(); audio.setSfx($("sfxOn").checked); };
    this.initPlayer();
    this.showCredits();
    // table colour popover
    for (const [id, d] of Object.entries(DESKS)) {
      const b = document.createElement("button");
      b.className = "swatch"; b.dataset.desk = id; b.title = d.title; b.setAttribute("aria-label", d.title);
      b.style.background = d.color; if (d.tex) b.dataset.tex = d.tex;
      b.onclick = () => this.pickDesk({ id });
      $("deskSwatches").append(b);
      const b2 = b.cloneNode(true); b2.onclick = () => this.pickDesk({ id }); $("setSwatches").append(b2);
    }
    $("deskColor").oninput = () => this.pickDesk({ id: "custom", color: $("deskColor").value });
    $("deskReset").onclick = () => this.pickDesk({ id: DEFAULT_DESK });
    this.showSettings();
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => audio.unlock(), { capture: true });
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("together").hidden) $("togetherClose").click();
      if (!$("warn").hidden) { $("warnNo").click(); return; }   // Esc on the tiny-pieces question is Cancel
      if (!$("gallery").hidden) $("galClose").click();   // like its close button: a finished puzzle gets its card back
      for (const id of ["gallery", "preview", "warn", "settings", "zones", "resetAsk"]) $(id).hidden = true;   // (the reset question goes with its Settings)
      if (!$("picker").classList.contains("home")) $("picker").hidden = true;   // the home screen is a screen, not a window: Esc does not drop to the table
      this.closeMenus();
      $("previewBtn").classList.remove("on");
    });
    this.setTimer(pref("timer") === "1");
    $("timerToggle").onchange = () => { this.setTimer($("timerToggle").checked); pref("timer", $("timerToggle").checked ? "1" : "0"); };
    // keyboard shortcuts: every one can be changed in Settings > Controls
    this.initKeys();
    addEventListener("keydown", (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea") || !desk() || document.querySelector(".modal:not([hidden])")) return;   // not behind an open window
      if (this.binding) return;
      const id = Object.keys(this.keys).find((k) => this.keys[k] && this.keys[k] === e.key.toLowerCase());
      if (id) { e.preventDefault(); $(KEY_ACTIONS[id][1]).click(); }
    });
    // arrows move the table, + / − zoom (held keys repeat), like tanggle's movement keys
    addEventListener("keydown", (e) => {
      const d = desk(), pan = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], zoom = { "+": 1, "=": 1, "-": -1, "_": -1 }[e.key];
      if ((!pan && !zoom) || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea") || !d || d.finished || this.binding || document.querySelector(".modal:not([hidden])")) return;
      e.preventDefault();
      const cam = d.cameras.main;
      if (zoom) d.zoomTo(cam.width / 2, cam.height / 2, zoom > 0 ? 1.2 : 1 / 1.2);
      else d.tweens.add({ targets: cam, scrollX: cam.scrollX + pan[0] * 90 * DPR / cam.zoom, scrollY: cam.scrollY + pan[1] * 90 * DPR / cam.zoom, duration: REDUCED ? 0 : 140, ease: "Sine.easeOut" });
    });
    $("previewBtn").onclick = () => { this.closeMenus(); this.setPreview($("preview").hidden); };
    $("previewClose").onclick = () => this.setPreview(false);
    $("warnYes").onclick = () => { $("warn").hidden = true; this.start(...this.pending); };
    $("warnNo").onclick = () => { $("warn").hidden = true; if (this.warnFrom) $("picker").hidden = false; else if (desk().finished) $("done").hidden = false; };   // Cancel: back to the options, to pick fewer pieces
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
    addEventListener("beforeunload", () => desk()?.saveNow());
    document.addEventListener("visibilitychange", () => { if (document.hidden) desk()?.saveNow(); });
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
    $("orgEdges").onclick = () => desk()?.edgesToTray();
    $("orgColours").onclick = () => desk()?.coloursToTray();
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
    if (b.left > innerWidth * 0.75 && b.top > 60 && SIDE_CARD.matches) { m.style.left = `${Math.max(8, b.left - W - 10)}px`; m.style.top = `${clampY(b.top + b.height / 2 - H / 2)}px`; }   // the bar standing on the right (phone on its side)
    else if (b.top > innerHeight * 0.6) { m.style.left = `${clampX(b.left + b.width / 2 - W / 2)}px`; m.style.top = `${Math.max(8, b.top - H - 10)}px`; }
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
  // now-playing card: one cosy Pieceful picture per track as its cover; prev / next walk the playlist, play-pause replaces "Off"
  initPlayer() {
    const list = Object.keys(TRACKS), go = (d) => {
      const at = list.indexOf(this.lastTrack()), id = list[(at + d + list.length) % list.length];
      audio.unlock(); audio.setTrack(id); pref("lastTrack", id); this.showSettings();
    };
    $("plPrev").onclick = () => go(-1);
    $("plNext").onclick = () => go(1);
    $("plPlay").onclick = () => { audio.unlock(); audio.setTrack(audio.track === "off" ? this.lastTrack() : "off"); this.showSettings(); };
    $("plMute").onclick = () => {
      audio.unlock();
      if (audio.vol.music > 0) { pref("musicVolBefore", String(audio.vol.music)); audio.setVolume("music", 0); }
      else audio.setVolume("music", Number(pref("musicVolBefore")) || 0.8);
      $("musicVol").value = Math.round(audio.vol.music * 100); $("musicVol").dispatchEvent(new Event("input")); this.showSettings();
    };
    setInterval(() => {
      if ($("settings").hidden) return;
      const p = audio.track !== "off" ? audio.position() : null, len = p?.len ?? 0, at = p?.at ?? 0;
      $("plAt").textContent = fmt(at * 1000); $("plLeft").textContent = `-${fmt(Math.max(0, len - at) * 1000)}`;
      $("plFill").style.width = len ? `${(100 * at) / len}%` : "0%";
    }, 250);
  },
  lastTrack() { const t = audio.track !== "off" ? audio.track : pref("lastTrack"); return TRACKS[t] ? t : "cafe"; },
  showPlayer() {
    const id = this.lastTrack(), T = TRACKS[id], m = MOODS[id] ?? [];
    $("plCover").src = `packs/${m[0] ?? "cafe/storefront-thumb.webp"}`;
    $("plTitle").textContent = T.title;
    $("plMood").textContent = T.credit ? `${t(m[1])} · ${T.credit.artist} · CC0` : `${t(m[1])} · ${t("made for Pieceful")}`;
    $("player").classList.toggle("playing", audio.track !== "off");
    $("player").classList.toggle("muted", audio.vol.music === 0);
    $("plPlay").setAttribute("aria-label", audio.track !== "off" ? "Pause" : "Play");
  },
  initKeys() {
    let saved = {};
    try { saved = JSON.parse(pref("keys") ?? "{}"); } catch {}
    this.keys = Object.fromEntries(Object.entries(KEY_ACTIONS).map(([id, [def]]) => [id, id in saved ? saved[id] : def]));
    for (const id in this.keys) if (!(id in saved) && Object.values(saved).includes(this.keys[id])) this.keys[id] = "";   // (a newer action's default key the player already uses)
    const show = () => {
      $("keyList").replaceChildren(...Object.entries(KEY_ACTIONS).flatMap(([id, [, , label]]) => {
        const dt = document.createElement("dt"), b = document.createElement("button"), dd = document.createElement("dd");
        b.textContent = this.keys[id] ? this.keys[id].toUpperCase() : "—"; dd.textContent = label;
        b.onclick = () => { this.binding = id; b.classList.add("wait"); b.textContent = "Press a key"; };
        dt.append(b); return [dt, dd];
      }));
      for (const [id, [, btn]] of Object.entries(KEY_ACTIONS)) { const k = $(btn).querySelector?.("kbd"); if (k) k.textContent = (this.keys[id] ?? "").toUpperCase(); }
      this.showTrays();   // (the Trays button's tooltip names its key)
    };
    addEventListener("keydown", (e) => {
      if (!this.binding) return;
      if (!$("keyList").offsetParent) { this.binding = null; show(); return; }   // Settings (or its Controls tab) was closed while a key waited: no silent rebinding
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
    add("p", t("Made by Gianne Angely (Angel's Desk)."));
    add("h3", t("Music"));
    add("p", t("Café, Rainy day and Night owl: original tracks made in code for Pieceful."));
    for (const T of Object.values(TRACKS)) if (T.credit) add("p", `“${T.credit.title}” ${t("by")} ${T.credit.artist} — `, link(T.credit.url, "OpenGameArt"), ` — ${t("CC0 (public domain)")}`);
    add("h3", t("Art"));
    add("p", t("The Cozy café and Desk life pictures: Gianne Angely, made with Google Flow."));
    add("p", t("The frame and the café wall shelf: Gianne Angely, made with Google Flow."));
    add("h3", t("Tools"));
    add("p", t("Font: Fredoka (SIL Open Font License). Engine: Phaser 3 (MIT). Sound effects: made in code."));
  },
  desk() {
    let p = {};
    try { p = JSON.parse(pref("desk") ?? "{}"); } catch {}
    if (p.id === "custom" && /^#[0-9a-f]{6}$/i.test(p.color ?? "")) return { color: p.color, id: "custom" };
    if (p.id === "peach" || p.id === "mint" || p.id === "cocoa") p.id = { peach: "cream", mint: "sage", cocoa: "charcoal" }[p.id];   // older saved choices
    const id = DESKS[p.id] ? p.id : DEFAULT_DESK;
    return { ...DESKS[id], id };
  },
  pickDesk(p) { pref("desk", JSON.stringify(p)); desk()?.setDesk(this.desk()); this.showSettings(); },
  showSettings() {
    const d = this.desk(), life = progress.get();
    const fin = life.puzzles ?? 0, days = progress.streak();   // "1 puzzle", "1 day": no plural for one
    $("lifeLine").textContent = `${fin === 1 ? t("1 puzzle finished") : `${fin} ${t("puzzles finished")}`} · ${life.pieces ?? 0} ${t("pieces placed")} · ${days === 1 ? t("1 day in a row") : `${days} ${t("days in a row")}`}`;
    for (const b of document.querySelectorAll(".swatch")) b.classList.toggle("on", b.dataset.desk === d.id);
    $("deskColor").value = d.color;
    $("deskHex").textContent = d.color.toUpperCase();
    for (const b of document.querySelectorAll("#tracks button")) b.classList.toggle("on", b.dataset.track === audio.track);
    if (audio.track !== "off") pref("lastTrack", audio.track);
    this.showPlayer();
    $("sfxOn").checked = audio.on.sfx;
  },
  setTimer(on) { $("timer").hidden = !on; $("timerToggle").checked = on; },
  trayShow() { return TRAY_KEYS.map((k) => pref(k) !== "0"); },   // [Edges, Colours, Extras]
  setTrays(show) { TRAY_KEYS.forEach((k, n) => pref(k, show[n] ? "1" : "0")); this.showTrays(); desk()?.setTrays(show); },
  // the switches, the Trays button (crossed out while every tray is hidden) and the sort buttons of hidden trays
  showTrays() {
    const show = this.trayShow(), any = show.some(Boolean), key = (this.keys?.trays ?? "").toUpperCase(), label = any ? "Hide the sort trays" : "Show the sort trays";
    TRAY_KEYS.forEach((k, n) => { $(k).checked = show[n]; });
    document.body.classList.toggle("hide-edges", !show[0]); document.body.classList.toggle("hide-colours", !show[1]);
    for (const e of document.querySelectorAll("#traysBtn, #quickTrays")) {
      e.classList.toggle("off", !any); e.title = key ? `${label} (${key})` : label; e.setAttribute("aria-pressed", String(any));
    }
  },
  setPreview(on) {
    if (on && desk()?.mystery) return;   // (the P key too) a mystery puzzle has no preview
    if (on) this.placePreview();
    $("preview").hidden = !on; $("previewBtn").classList.toggle("on", on);
  },
  ask(ref, n) {
    if (TOUCH && n > PHONE_MAX) { this.pending = [ref, n]; this.warnFrom = !$("picker").hidden; $("warnN").textContent = n; $("done").hidden = true; $("picker").hidden = true; $("warn").hidden = false; return; }
    this.start(ref, n);
  },
  // o: { daily, seed, plain } (plain = no crop, no hard / mystery: the daily puzzle and "Next picture")
  async start(ref, n, o = {}) {
    $("picker").hidden = true; $("done").hidden = true; $("gallery").hidden = true;
    $("loading").hidden = false;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));   // let "Cutting pieces…" paint first
    let item = await lib.find(ref);
    const crop = !o.plain && item && ref === this.cropRef && !fullCrop(this.crop) ? { ...this.crop } : null;
    item ??= await lib.find(DEFAULT_REF);
    let picture;
    try { picture = fitLong(await lib.picture(item, LONG, crop), n); }
    catch { $("loading").hidden = true; this.note(t("That picture could not be opened. Try a JPG or PNG.")); this.openPicker(); return; }
    desk().scene.restart({ item, picture, count: n, seed: o.seed ?? this.pickSeed ?? Date.now() % 1e9,
      hard: !o.plain && $("hardMode").checked, mystery: !o.plain && $("mystery").checked, crop, announce: true, daily: o.daily ?? null, style: this.opts.style });
    this.pickSeed = null;
  },
  async playDaily() {
    const d = await dailyPuzzle(), cur = desk();
    if (cur?.daily === d.day && !cur.finished) { $("picker").hidden = true; return; }   // already on the table: carry on
    this.start(d.ref, progress.get().puzzles ? d.n : FIRST_N, { daily: d.day, seed: d.seed, plain: true });
  },
  // the main button: carry on with the puzzle on the table, else today's puzzle
  play() {
    const cur = desk();
    if (cur && !cur.finished && (cur.started || cur.saved) && this.homeResume) { $("picker").hidden = true; return; }
    if (this.homeNext) { this.start(this.homeNext.ref, this.homeNext.n, { plain: true }); return; }
    this.playDaily();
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
    addEventListener("resize", () => { if (!$("picker").hidden && !$("pickStep2").hidden) this.drawCut(); });   // the picture keeps fitting a resized window
    num.value = String(clampN(params.get("n") ?? 48));
    $("start").onclick = () => this.ask(this.choice, clampN(num.value));
    $("pickClose").onclick = () => { $("picker").hidden = true; };
    $("playBtn").onclick = () => this.play();
    $("dailyBtn").onclick = () => this.playDaily();
    $("homeWall").onclick = () => this.openGallery();
    $("homeSettings").onclick = () => { $("settings").hidden = false; this.showSettings(); };
    $("homeMusic").onclick = () => { audio.unlock(); audio.setTrack(audio.track === "off" ? this.lastTrack() : "off"); this.showSettings(); this.showHomeMusic(); };
    $("heroUpload").onclick = () => $("photoFile").click();
    $("heroTogether").onclick = () => { $("picker").hidden = true; coop.open(); this.togetherFromHome = true; };
    $("togetherClose").addEventListener("click", () => { if (this.togetherFromHome && !coop.room) this.openPicker(true); this.togetherFromHome = false; });   // closed without a table: back to the home screen
    for (const id of ["coopPrivate", "coopPublic", "coopJoin", "togetherBtn"]) $(id).addEventListener("click", () => { this.togetherFromHome = false; });
    $("pickBack").onclick = () => this.step(1);
    $("photoBtn").onclick = () => $("photoFile").click();
    $("photoFile").onchange = async () => {
      const f = $("photoFile").files[0];
      $("photoFile").value = "";
      if (!f) return;
      // a file the browser cannot open (not a picture, or e.g. HEIC on some browsers) is not kept
      try { (await createImageBitmap(f)).close?.(); } catch { this.note(t("That picture could not be opened. Try a JPG or PNG.")); return; }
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
    this.choice ??= desk()?.item.ref ?? DEFAULT_REF;
    this.pickSeed = Date.now() % 1e9;   // the cut lines in step 2 are the ones the puzzle will have
    if (home) await this.fillHome(resume);
    await this.renderPicker();
    this.step(1);
    $("picker").hidden = false;
    if (home) this.intro();
  },
  // the home screen: the big Play (continue, or today's puzzle), the daily stamps of this week, the shortcuts
  async fillHome(resume) {
    const cur = desk(), d = await dailyPuzzle(), first = !progress.get().puzzles;
    // something to continue: the save we booted with, or the unfinished puzzle on the table (once it has been touched, a Tidy or sort counts)
    const live = cur && !cur.finished && (cur.started || cur.saved || cur.rec?.ev.length) ? { image: cur.item.ref, count: cur.puz.pieces.length, title: this.title(cur), pct: cur.puz.pieces.filter((p) => cur.locked(p.i)).length / cur.puz.pieces.length } : null;
    const r = live ?? (resume ? { image: resume.image, count: resume.count, title: resume.mystery ? "Mystery puzzle" : (await lib.find(resume.image))?.title ?? t("Your puzzle"), pct: 0 } : null);
    this.homeResume = !!r;
    const todayDone = progress.has(d.day), onTable = cur?.daily === d.day && !cur.finished;
    if (r && !(onTable)) {
      $("playTitle").textContent = t("Continue");
      $("playSub").textContent = `${t(r.title)} · ${r.count} ${t("pieces")}${r.pct ? ` · ${Math.round(r.pct * 100)}%` : ""}`;
    } else {
      this.homeResume = onTable;
      $("playTitle").textContent = t("Play");
      $("playSub").textContent = first ? `${t("Your first puzzle")} · ${FIRST_N} ${t("pieces")}` : `${t("Today's puzzle")} · ${t(d.title)} · ${packN(d.n)} ${t("pieces")}`;
      if (todayDone && !onTable) {   // today's is done: Play goes on to the next picture not finished yet
        this.homeNext = await this.nextRef(null);
        $("playSub").textContent = `${t("Next")}: ${t(this.homeNext.title)} · ${packN(this.homeNext.n)} ${t("pieces")}`;
      }
    }
    if (!todayDone || r || onTable) this.homeNext = null;
    $("dailyBtn").hidden = !(r && !onTable) || todayDone;
    $("dailyBtn").textContent = `${t("Today's puzzle")}: ${t(d.title)}`;
    // this week: Monday..Sunday, a stamp on every day whose daily puzzle is done
    const got = new Set(progress.get().days ?? []), now = new Date(), mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const names = t("Mon Tue Wed Thu Fri Sat Sun").split(" "), week = $("week");
    week.replaceChildren(...names.map((nm, k) => {
      const day = new Date(mon); day.setDate(mon.getDate() + k);
      const key = dayKey(day), el = document.createElement("span");
      el.className = "d" + (got.has(key) ? " got" : "") + (key === d.day ? " today" : "");
      el.innerHTML = `<i>${got.has(key) ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : ""}</i>`;
      el.append(nm);
      return el;
    }));
    const st = progress.streak();
    if (st) { const b = document.createElement("span"); b.className = "streak"; b.textContent = streakText(st); week.append(b); }
    this.showHomeMusic();
  },
  showHomeMusic() { $("homeMusic").classList.toggle("off", audio.track === "off"); const l = t(audio.track === "off" ? "Music off" : "Music"); $("homeMusic").title = l; $("homeMusic").setAttribute("aria-label", l); },
  // the logo: its letters fly in as little puzzle pieces and click together (once per visit, skipped with reduced motion)
  intro() {
    const L = $("logo");
    if (L.childElementCount && this.introDone) return;
    const r = rng(Date.now() % 1e6);
    L.replaceChildren(..."Pieceful".split("").map((ch, k) => {
      const sp = document.createElement("span");
      sp.className = "lt"; sp.textContent = ch;
      sp.style.setProperty("--k", k); sp.style.setProperty("--dx", `${Math.round((r() - 0.5) * 360)}px`); sp.style.setProperty("--dy", `${Math.round(-60 - r() * 160)}px`); sp.style.setProperty("--r", `${Math.round((r() - 0.5) * 70)}deg`);
      return sp;
    }));
    L.classList.add("cut"); L.classList.remove("settle");
    this.introDone = true;
    if (REDUCED) { L.classList.remove("cut"); return; }
    setTimeout(() => { L.classList.remove("cut"); L.classList.add("settle"); audio.play("click"); }, 1300);
  },
  async renderPicker() {
    const home = $("picker").classList.contains("home"), gal = await lib.gallery(), box = $("pickList"), chips = $("cats"), doneRefs = new Set(gal.map((e) => e.ref));
    const packs = await lib.loadPacks(), photos = await lib.photos();
    const got = (p) => p.images.filter((i) => doneRefs.has(`pack/${p.id}/${i.id}`)).length;
    const cats = [["all", t("All")], ...(photos.length ? [["photos", t("Your photos")]] : []), ...packs.map((p) => [p.id, t(p.title), `${got(p)}/${p.images.length}`])];
    if (!cats.some(([id]) => id === this.cat)) this.cat = "all";
    chips.replaceChildren(...cats.map(([id, title, count]) => {
      const b = document.createElement("button");
      b.textContent = title;
      if (count) b.append(Object.assign(document.createElement("small"), { textContent: count })); b.className = "chip" + (id === this.cat ? " on" : ""); b.dataset.cat = id;
      b.onclick = () => { this.cat = id; this.renderPicker(); };
      return b;
    }));
    box.replaceChildren();
    const tile = (ref, src, title) => {
      const b = document.createElement("button");
      b.className = "tile" + (ref === this.choice && !home ? " sel" : ""); b.dataset.ref = ref;   // (home: nothing is picked yet)
      const pic = document.createElement("span"); pic.className = "pic";
      const im = document.createElement("img"); im.src = src; im.alt = ""; im.loading = "lazy";
      pic.append(im);
      if (doneRefs.has(ref)) pic.insertAdjacentHTML("beforeend", '<span class="stamp" title="Finished"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>');
      const tt = document.createElement("span"); tt.textContent = title;
      b.append(pic, tt);
      b.onclick = () => { this.choice = ref; for (const o of box.querySelectorAll(".tile")) o.classList.toggle("sel", o === b); this.step(2); };
      box.append(b);
    };
    if (this.cat === "all" || this.cat === "photos") for (const id of photos) {
      const blob = await store.get(`photo:${id}`);
      if (blob) tile(`photo/${id}`, URL.createObjectURL(blob), "Your photo");
    }
    for (const pack of packs) {
      if (this.cat !== "all" && this.cat !== pack.id) continue;
      for (const img of pack.images) tile(`pack/${pack.id}/${img.id}`, `packs/${img.thumb ?? img.src}`, img.title);
    }
  },
  // Step 2 "Preview & crop": the whole picture, a crop box (drag inside to move, drag a corner to resize) and inside it
  // the real cut lines for the chosen count, plus how many pieces and how sharp they will be
  async drawCut() {
    const n = clampN($("count").value), c = $("cutCanvas"), item = this.choice && (await lib.find(this.choice));
    if (!item) return;
    const img = await thumbFor(item);
    if (img.complete && !img.naturalWidth) return;   // a picture that did not open
    $("pickTitle").textContent = item.title;   // (first: its height is measured below)
    const iw = img.naturalWidth || img.width || 4, ih = img.naturalHeight || img.height || 3;
    if (this.cropRef !== this.choice || !this.crop) { this.cropRef = this.choice; this.crop = clampCrop({ x: 0, y: 0, w: 1, h: 1 }, iw, ih, "center"); }
    const cr = this.crop, pw = cr.w * iw, ph = cr.h * ih, { cols, rows } = gridFor(n, pw, ph);
    // how sharp: picture px per piece at the size the puzzle is cut from
    const px = (LONG * Math.min(pw / cols, ph / rows)) / Math.max(pw, ph);
    const quality = px >= 110 ? "excellent" : px >= 70 ? "good" : px >= 45 ? "okay" : "low";
    $("cutText").innerHTML = "";
    $("cutText").append(`${t("Puzzle will be")} `, Object.assign(document.createElement("b"), { textContent: `${cols * rows} ${t("pieces")}` }), ` · ${cols} × ${rows} · ${t("quality")} ${t(quality)}`);
    $("cutNote").textContent = t(TOUCH && n > PHONE_MAX ? "Very tiny pieces on a phone." : cols * rows >= 500 ? "A big one: take your time." : "Drag the box or its handles to crop the picture.");
    const Z = Number(getComputedStyle(document.documentElement).getPropertyValue("--z")) || 1;   // Large / Small text zooms the window
    let maxW = Math.max(200, $("pickStep2").clientWidth - 40), maxH = Math.max(150, Math.min((innerHeight / Z) * 0.48, 460));
    if (SIDE_OPTS.matches) {   // picture beside the options: as tall as the window allows between the head and Back / Start
      const used = $("picker").querySelector(".head").offsetHeight + $("pickStep2").querySelector(".foot").offsetHeight + $("pickTitle").offsetHeight + $("picker").querySelector(".steps").offsetHeight + (c.parentElement.offsetHeight - c.offsetHeight) + 64;
      maxW = Math.max(160, c.parentElement.clientWidth - 8); maxH = Math.max(110, Math.min(innerHeight / Z - used, 520));
    }
    let cssW, cssH;
    const size = () => { const scale = Math.min(maxW / iw, maxH / ih); cssW = Math.round(iw * scale); cssH = Math.round(ih * scale); c.style.width = `${cssW}px`; c.style.height = `${cssH}px`; };
    size();
    const opts = c.closest(".opts"), over = opts.scrollHeight - opts.clientHeight;
    if (!SIDE_OPTS.matches && over > 0 && over <= 60) { maxH = cssH - over; size(); }   // a few px short: a slightly smaller picture, not a scroll that hides the bottom margin
    const k = Math.min(DPR * 1.25, 2.5);
    c.width = Math.round(cssW * k); c.height = Math.round(cssH * k);
    this.cutView = { iw, ih, cssW, cssH };
    const g = c.getContext("2d"), w = c.width, h = c.height, x0 = cr.x * w, y0 = cr.y * h, cw = cr.w * w, ch = cr.h * h;
    g.drawImage(img, 0, 0, w, h);
    g.fillStyle = "rgba(46,30,36,.5)";   // outside the crop is dimmed
    g.fillRect(0, 0, w, y0); g.fillRect(0, y0 + ch, w, h - y0 - ch); g.fillRect(0, y0, x0, ch); g.fillRect(x0 + cw, y0, w - x0 - cw, ch);
    const puz = cut(cw, ch, cols, rows, this.pickSeed ?? 1, this.opts.style), path = new Path2D();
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
  // the café wall: every finished puzzle framed and hung on a string; collections (packs) with a stamp per picture on top
  async openGallery(fresh = false) {
    this.closeMenus(); $("done").hidden = true;
    const list = await lib.gallery(), box = $("galList"), packs = await lib.loadPacks(), doneRefs = new Set(list.map((e) => e.ref)), st = packState(packs, list);
    // collections: one stamp per picture; a picture not done yet shows as a faint pencil sketch
    $("packList").replaceChildren(...packs.map((p) => {
      const el = document.createElement("div"), ps = st.get(p.id);
      el.className = "pack" + (ps.complete ? " complete" : "");
      el.innerHTML = `<h4><span></span><small>${ps.got} / ${p.images.length}</small></h4><div class="dots"></div>`;
      el.querySelector("h4 span").textContent = t(p.title);
      el.querySelector(".dots").append(...p.images.map((i) => Object.assign(document.createElement("img"), { src: `packs/${i.thumb ?? i.src}`, alt: t(i.title), title: t(i.title), loading: "lazy",
        className: doneRefs.has(`pack/${p.id}/${i.id}`) ? "got" : "sketch" })));
      return el;
    }));
    box.replaceChildren();
    const hang = (k) => { const f = document.createElement("figure"); f.style.setProperty("--r", `${((hashStr(String(k)) % 7) - 3) * 0.8}deg`); box.append(f); return f; };
    list.forEach((e, k) => {
      const f = hang(e.at), sm = document.createElement("small"), c = document.createElement("figcaption");
      f.innerHTML = '<span class="nail"></span><span class="string"></span><div class="framed"><img class="ph" alt=""><img class="fr" src="assets/art/frame.webp" alt=""></div>';
      f.querySelector(".ph").src = e.thumb; f.querySelector(".ph").alt = t(e.title);
      sm.textContent = `${e.pieces} ${t("pieces")} · ${fmt(e.ms)} · ${new Date(e.at).toLocaleDateString(ui.lang === "id" ? "id-ID" : undefined)}`;
      c.append(t(e.title), sm); f.append(c);
      if (e.game) f.append(gameLink(e.game));
      if (fresh && k === 0) f.classList.add("new");
    });
    // an empty dashed slot for every picture still to do: the wall is there to be filled
    for (const p of packs) {
      for (const i of p.images) {
        if (doneRefs.has(`pack/${p.id}/${i.id}`)) continue;
        const f = hang(`${p.id}/${i.id}`), c = document.createElement("figcaption"), sm = document.createElement("small");
        f.className = "slot";
        f.innerHTML = '<span class="nail"></span><div class="framed"><img class="ph" alt="" loading="lazy"></div>';
        f.querySelector(".ph").src = `packs/${i.thumb ?? i.src}`;
        sm.textContent = t("To fill"); c.append(t(i.title), sm); f.append(c);
        f.title = t(i.title);
        f.onclick = () => this.start(`pack/${p.id}/${i.id}`, Number(pref("lastN")) || 48, { plain: true });
        box.append(f);
      }
    }
    $("gallery").hidden = false;
  },
  galleryChanged(list) { this.finishedCount = list.length; $("galleryBtn").title = `${t("Café wall")} (${list.length})`; $("galCount").textContent = list.length ? String(list.length) : ""; },
  // pieces in the frame / all pieces, like tanggle's "Total: 2 / 12 (16.67%)"
  progress(s) {
    const n = s.puz.pieces.length, placed = s.puz.pieces.filter((p) => s.locked(p.i)).length;
    $("progress").textContent = `${placed} / ${n} (${Math.round((100 * placed) / n)}%)`;
    document.documentElement.style.setProperty("--p", String(placed / n));
    for (const e of document.querySelectorAll(".prog-n")) e.textContent = `${placed} / ${n}`;
    for (const e of document.querySelectorAll(".prog-name")) e.textContent = this.title(s);
  },
  // a mystery puzzle keeps its name hidden until it is solved (the mode label stands in)
  title(s) { return s.mystery && !s.finished ? "Mystery puzzle" : s.item.title; },
  newPuzzle(s) {
    $("done").hidden = true; $("loading").hidden = true;
    if (s.item.ref.startsWith("pack/")) { pref("lastRef", s.item.ref); if (!s.daily) pref("lastN", String(s.count)); }
    document.body.classList.toggle("no-trays", s.puz.pieces.length < TRAY_MIN);   // (trays the player hid: see ui.showTrays)
    coach.start(s);
    $("previewBtn").hidden = !!s.mystery;   // mystery puzzle: no preview at all
    if (s.mystery) this.setPreview(false);
    $("count").value = String(s.count);
    $("previewTitle").textContent = s.item.title;
    this.names(s);
    const c = document.createElement("canvas"), w = 640;
    c.width = w; c.height = Math.round(w * s.puz.H / s.puz.W);
    c.getContext("2d").drawImage(s.puz.img, 0, 0, c.width, c.height);
    $("previewImg").src = c.toDataURL("image/jpeg", 0.85);
    this.progress(s);
    this.tick(s);
  },
  // the lines that join a picture title and a count (the language observer only swaps whole known phrases)
  names(s) {
    $("puzzleName").textContent = `${t(this.title(s))} · ${s.puz.pieces.length} ${t("pieces")}`;
    if (s.finished) { $("doneText").textContent = `${t(s.item.title)} · ${s.puz.pieces.length} ${t("pieces")} · ${fmt(s.clock.base)}`; this.doneStats(s, s.clock.base); }   // (a language switch on the finish card)
  },
  tick(s) { if (!$("timer").hidden) $("timer").textContent = fmt(s.elapsed()); },
  finished(s, ms) {
    this.names(s); this.progress(s);   // a mystery puzzle reveals its name
    $("doneText").textContent = `${t(s.item.title)} · ${s.puz.pieces.length} ${t("pieces")} · ${fmt(ms)}`;
    this.doneStats(s, ms);
    $("doneGame").replaceChildren(...(s.item.game ? [gameLink(s.item.game)] : []));
    $("replayBtn").hidden = !s.rec?.ev.length;
    setTimeout(() => { if ($("warn").hidden && $("gallery").hidden && $("picker").hidden) { $("done").hidden = false; document.body.classList.add("done-up"); this.refitDone(); } }, 900);
  },
  doneStats(s, ms) {
    const st = s.stats, row = (icon, ...parts) => { const li = document.createElement("li"); li.innerHTML = ICONS[icon]; const p = document.createElement("span"); p.append(...parts); li.append(p); return li; };
    const B = (t) => Object.assign(document.createElement("b"), { textContent: t });
    $("doneStats").replaceChildren(
      row("clock", `${t("Finished in")} `, B(fmtLong(ms)), ` ${t("with")} `, B(`${st.moves} ${t("moves")}`), "."),
      row("piece", B(`${s.puz.pieces.length} ${t("pieces")}`), ` ${t("of")} ${t(s.item.title)}.`),
      row("star", `${t("Best streak:")} `, B(`${st.best} ${t("joins")}`), ` ${t("in a row.")}`));
    const tally = coop.tally();   // at a shared table: who placed the most
    if (tally) $("doneStats").append(row("piece", `${t("Together:")} `, ...tally.flatMap((t, k) => [k ? ", " : "", B(t.name), ` ${t.placed}`]), "."));
    if (s.daily === dayKey()) $("doneStats").append(row("star", `${t("Today's puzzle")} ✓ `, B(streakText(progress.streak() + (progress.has(s.daily) ? 0 : 1))), "."));
  },
};
// a finish that completes a pack: a little cheer
ui.packDone = async function (list) {
  const all = await lib.loadPacks(), was = packState(all, list.slice(1)), now = packState(all, list), full = all.find((p) => !was.get(p.id).complete && now.get(p.id).complete);
  if (full) { this.note(`${t("Pack complete!")} ${t(full.title)} ${now.get(full.id).got} / ${full.images.length}`); audio.play("edges"); }
};
// the finished picture stays above the finish card, whatever ends up on the card
ui.refitDone = () => { const d = desk(); if (d?.finished && !d.replaying && d.finishRect) d.fit(true, d.finishRect, ui.cardSpace(), 600); };
// "Next picture": the next picture in the same pack that is not finished yet (or simply the next one), same piece count
ui.nextRef = async function (from) {
  const [, packId, imgId] = (from ?? pref("lastRef") ?? DEFAULT_REF).split("/"), packs = await lib.loadPacks(), gal = await lib.gallery(), doneRefs = new Set(gal.map((e) => e.ref));
  const open = packs.flatMap((p) => p.images.map((i) => ({ ref: `pack/${p.id}/${i.id}`, title: i.title })));
  const at = Math.max(0, open.findIndex((o) => o.ref === `pack/${packId}/${imgId}`));
  const order = [...open.slice(at + 1), ...open.slice(0, at + 1)], next = order.find((o) => !doneRefs.has(o.ref)) ?? order[0];
  return { ...next, n: Number(pref("lastN")) || 48 };
};
ui.nextPicture = async function () {
  const cur = desk(), next = await this.nextRef(cur?.item.ref);
  this.start(next.ref, cur?.puz.pieces.length ?? next.n, { plain: true });
};
ui.dailyDone = (day) => { if (day === dayKey()) progress.dailyDone(day); };
ui.cheer = () => { for (const c of document.querySelectorAll(".cup")) { c.classList.remove("cheer"); void c.offsetWidth; c.classList.add("cheer"); } };
// screen px the finish card takes at the bottom (it is measured while hidden), so the finished picture stays in view above it
// On a desktop the card is centred under the picture, which sits right of the rail
ui.cardSpace = () => {
  const c = $("done"), was = c.hidden, n = desk()?.insets();
  c.style.visibility = "hidden"; c.hidden = false; c.style.marginLeft = "";
  if (n && !PHONE) {   // as far as the screen allows (the card never leaves it); margins count in the card's own zoomed px
    const zoom = parseFloat(getComputedStyle(c).zoom) || 1, w = c.offsetWidth * zoom, room = Math.max(0, (innerWidth - w) / 2 - 8);   // offsetWidth: not shrunk by the pop-in animation
    c.style.marginLeft = `${Phaser.Math.Clamp((n.left - n.right) / 2 / DPR, -room, room) / zoom}px`;
  }
  const r = c.getBoundingClientRect();
  c.hidden = was; c.style.visibility = "";
  return SIDE_CARD.matches ? { right: innerWidth - r.left + 12 } : { below: innerHeight - r.top + 16 };
};
// ---- the café rail (Angel's pick, option A) ----
// Desktop: a rail on the left with a latte cup that fills as pieces go into the frame, then the tools in labelled groups.
// Phone: a tab bar at the bottom (thumb reach) with the cup raised in the middle; the rest is in More.
// The tool buttons live in the hidden .tools holder in index.html and are moved into the rail here.
const SHORT = { togetherBtn: "Together", new: "Home", galleryBtn: "Café wall", organizeBtn: "Organize", previewBtn: "Peek", deskBtn: "Table", settingsBtn: "Settings", fullBtn: "Full screen",
  quickTidy: "Tidy", quickEdges: "Edges", quickColours: "Colours", moreBtn: "More", traysBtn: "Trays", quickTrays: "Trays" };
const PHONE = matchMedia("(max-width: 700px), (max-height: 500px)").matches;   // phones, portrait or landscape
const SIDE_CARD = matchMedia("(max-height: 500px)");   // landscape phones: the finish card stands right of the picture
const SIDE_OPTS = matchMedia("(min-aspect-ratio: 5/4) and (max-height: 760px)");   // wide, short windows: the crop picture stands left of the options (same query as index.html)
function initRail() {
  document.body.classList.add(PHONE ? "rail-phone" : "rail-desk");
  new MutationObserver(() => document.body.classList.toggle("done-up", !$("done").hidden && $("done").style.visibility !== "hidden"))
    .observe($("done"), { attributes: true, attributeFilter: ["hidden", "style"] });
  const mk = (tag, cls, html = "") => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });
  const svg = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  const make = (id) => {
    if (id === "quickTidy" || id === "quickEdges" || id === "quickColours") {
      const from = { quickTidy: "orgOutside", quickEdges: "orgEdges", quickColours: "orgColours" }[id], b = mk("button", "", svg($(from).querySelector("svg").innerHTML));
      b.id = id; b.title = `${$(from).childNodes[1].textContent.trim()} (${$(from).querySelector("kbd").textContent})`; b.onclick = () => $(from).click();
      return b;
    }
    if (id === "quickTrays") {   // phone bar: stands in for Edges while the Edges tray is hidden, so the cup stays in the middle
      const b = mk("button", "", $("traysBtn").querySelector("svg").outerHTML);
      b.id = id; b.onclick = () => $("traysBtn").click();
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
    dock("a-bar", "bar", btn("quickTidy"), btn("quickEdges"), btn("quickTrays"), cup, btn("previewBtn"), btn("moreBtn")).dataset.band = "top";   // the cup rises out of the bar on purpose
    const m = mk("div", "menu more"); m.id = "moreSheet"; m.hidden = true;
    // one block per group: a phone on its side lays them out as columns, so nothing falls off the bottom
    const sec = (title, ids) => { const g = mk("div", "sec"); g.append(mk("h4", "", title)); for (const id of ids) { const b = btn(id); b.classList.add("item"); g.append(b); } m.append(g); };
    sec("Sort", ["quickColours", "organizeBtn"]); sec("View", ["deskBtn", "traysBtn", "fullBtn"]); sec("Puzzle", ["new", "togetherBtn", "galleryBtn", "settingsBtn"]);
    document.body.append(m);
    // a pick in More closes More (a button that opens its own menu then opens it on top)
    m.addEventListener("click", () => { m.hidden = true; $("moreBtn").classList.remove("on"); });
  } else {   // Home (the Pieceful mark) on top, where a way out is looked for first; Settings last, at the bottom
    const top = mk("div", "grp top"); top.append(btn("new"));
    dock("a-rail", "left", top, cup, mk("span", "prog-name"), group("Sort", ["quickTidy", "quickEdges", "quickColours", "organizeBtn"]), group("View", ["previewBtn", "deskBtn", "traysBtn", "fullBtn"]),
      group("Puzzle", ["togetherBtn", "galleryBtn", "settingsBtn"]));
  }
  // a short window (not full screen) shrinks the rail so its top and bottom never get cut off
  const rail = document.querySelector(".a-rail");
  if (rail) {
    const fit = () => { rail.style.transform = `translateY(-50%) scale(${Math.min(1, (innerHeight - 24) / rail.offsetHeight)})`; };
    rail.style.transformOrigin = "left center";
    addEventListener("resize", fit); new ResizeObserver(fit).observe(rail); fit();
  }
}
ui.note = (msg) => coop.toast(msg);
// the small milestone words (border, halfway): a quiet pill for ~2 s, put where it covers no piece and no tool bar
ui.quietNote = (s, msg) => {
  const el = $("toast"); el.textContent = msg; el.classList.add("quiet"); el.style.visibility = "hidden"; el.hidden = false;
  const z = parseFloat(getComputedStyle(el).zoom) || 1, { width: w, height: h } = el.getBoundingClientRect(), m = 10, cam = s.cameras.main;
  const busy = s.sprites.filter((sp) => sp.visible).map((sp) => { const r = sp.getBounds(), a = s.toScreen(r.x, r.y), b = s.toScreen(r.right, r.bottom);
    return { x0: a.x / DPR, y0: a.y / DPR, x1: b.x / DPR, y1: b.y / DPR }; });
  for (const e of document.querySelectorAll(".a-rail, .a-bar, .hud, #coach, #preview")) { if (e.hidden || !e.offsetWidth) continue; const r = e.getBoundingClientRect(); busy.push({ x0: r.left - m, y0: r.top - m, x1: r.right + m, y1: r.bottom + m }); }
  const hit = (x, y) => busy.reduce((n, r) => n + Math.max(0, Math.min(x + w, r.x1) - Math.max(x, r.x0)) * Math.max(0, Math.min(y + h, r.y1) - Math.max(y, r.y0)), 0);
  // top centre first, then the rest of the top and bottom edges, then anywhere on a coarse grid
  const W = cam.width / DPR, H = cam.height / DPR, xs = [], ys = [m, H - h - m];
  for (let k = 0; k <= 8; k++) xs.push((W - w) / 2 + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * (W - w)) / 8);
  for (let y = m + h * 1.5; y < H - h * 2; y += h * 1.5) ys.push(y);
  let best = null;
  scan: for (const y of ys) for (const x of xs) { if (x < m || x + w > W - m) continue; const c = hit(x, y); if (!best || c < best.c) best = { x, y, c }; if (!c) break scan; }
  el.style.left = `${best.x / z}px`; el.style.top = `${best.y / z}px`;   // (the text-size setting zooms the toast)
  el.style.bottom = "auto"; el.style.visibility = "";
  clearTimeout(coop.toastT); coop.toastT = setTimeout(() => { el.hidden = true; el.classList.remove("quiet"); el.style.left = el.style.top = el.style.bottom = ""; }, 2000);
};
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
  const floor = (!SIDE_CARD.matches && document.querySelector(".a-bar")?.getBoundingClientRect().top) || innerHeight, maxW = Math.max(160, (floor - top - 14 - 44) / ar);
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
  if (!g.url) { const el = document.createElement("span"); el.className = "game"; el.textContent = t("{name}: coming soon").replace("{name}", g.name); return el; }
  const a = document.createElement("a"); a.className = "game"; a.href = g.url; a.target = "_blank"; a.rel = "noopener";
  a.textContent = t("Play {name}").replace("{name}", g.name);
  return a;
}
const fmt = (ms) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const fmtLong = (ms) => { const t = Math.max(1, Math.round(ms / 1000)), m = Math.floor(t / 60), s = t % 60; return m ? `${m} min ${s} s` : `${s} s`; };
let game;
const desk = () => game?.scene.getScene("desk");

ui.init();
setLang(ui.lang);
ui.showCredits();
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
const saved = newestSave(await store.get("current"));
const wantsOther = (params.has("n") && (Number(params.get("n")) !== saved?.count || (params.has("seed") && Number(params.get("seed")) !== saved?.seed)))
  || (params.has("img") && params.get("img") !== saved?.image);
let resume = saved?.v === 1 && saved.image !== "test" && !saved.finished && !params.has("new") && !wantsOther ? saved : null;
let item = await lib.find(resume?.image ?? params.get("img") ?? DEFAULT_REF);
if (!item) { resume = null; item = await lib.find(DEFAULT_REF); }   // e.g. a photo that was dropped
// a plain visit opens on the home screen (links with options, tests and the itch embed with ?mute go straight to the table);
// itch adds ?v=<number> to every embed, which is still a plain visit
const showHome = ![...params.keys()].some((k) => k !== "v") || params.has("home");
if (showHome) ui.openPicker(true, resume);
let picture;
try { picture = resume ? await lib.picture(item, resume.L, resume.crop) : fitLong(await lib.picture(item, LONG), clampN(params.get("n") ?? 48)); }
catch { resume = null; item = await lib.find(DEFAULT_REF); picture = fitLong(await lib.picture(item, LONG), 48); }   // a saved photo that no longer opens
if (location.search) history.replaceState(null, "", location.pathname + (params.has("mute") ? "?mute" : ""));   // URL options apply once (a reload resumes); ?mute stays
ui.galleryChanged(await lib.gallery());
game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: "game",
  transparent: true,
  banner: false,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * DPR, height: innerHeight * DPR, zoom: 1 / DPR },
  // Phaser turns pixel-art mode on by itself for any scale zoom other than 1 (ours is 1 / DPR): that meant NEAREST filtering,
  // blocky pieces when zoomed in, no mipmaps (grainy when zoomed out) and whole-pixel snapping. Smooth filtering, on purpose:
  render: { pixelArt: false, antialias: true, roundPixels: false, mipmapFilter: "LINEAR_MIPMAP_LINEAR" },
});
game.scene.add("desk", Desk, true, { save: resume, item, picture, backdrop: showHome && !resume });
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
