// Jigsaw cutter: pure geometry, no DOM. Used by the game and by node --test.
// Each internal edge is 3 chained cubic beziers (10 points) with a random tab
// direction and jitter; border edges are straight. Points are in image pixels.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Grid close to `count` pieces with near-square cells for this image aspect.
export function gridFor(count, w, h) {
  let best = null;
  for (let rows = 2; rows <= count; rows++) {
    const cols = Math.max(2, Math.round((count / rows)));
    const cell = (w / cols) / (h / rows);
    const score = Math.abs(Math.log(cell)) * 2 + Math.abs(cols * rows - count) / count;
    if (!best || score < best.score) best = { cols, rows, score };
  }
  return { cols: best.cols, rows: best.rows };
}

// One edge in (u along, v across) units, u 0..1, v in "cell size" units.
// style "round": plumper, rounder knobs with less wobble (Settings > Puzzle > Piece shape)
function edgeShape(r, flat, style) {
  if (flat) return [0, 0.2, 0.35, 0.4, 0.45, 0.55, 0.6, 0.65, 0.8, 1].map((u) => [u, 0]);
  const round = style === "round", j = () => (r() - 0.5) * (round ? 0.03 : 0.08);
  const t = round ? 0.115 + r() * 0.015 : 0.09 + r() * 0.03;
  const s = r() < 0.5 ? 1 : -1;
  const a = j(), b = j(), c = j(), d = j(), e = j();
  const p = [[0, 0], [0.2, a], [0.5 + b + d, -t + c], [0.5 - t + b, t + c], [0.5 - 2 * t + b - d, 3 * t + c],
    [0.5 + 2 * t + b - d, 3 * t + c], [0.5 + t + b, t + c], [0.5 + b + d, -t + c], [0.8, e], [1, 0]];
  return p.map(([u, v]) => [u, v * s]);
}

// Returns { cols, rows, cw, ch, pad, pieces: [{ i, col, row, x, y, outline }] }
// outline: [x0,y0, then 3k cubic control/end points...] in image px; x,y = cell top-left.
export function cut(w, h, cols, rows, seed = 1, style = "classic") {
  const r = rng(seed);
  const cw = w / cols, ch = h / rows, s = Math.min(cw, ch);
  const hEdge = [], vEdge = [];
  for (let row = 0; row <= rows; row++) for (let col = 0; col < cols; col++)
    hEdge[row * cols + col] = edgeShape(r, row === 0 || row === rows, style).map(([u, v]) => [(col + u) * cw, row * ch + v * s]);
  for (let col = 0; col <= cols; col++) for (let row = 0; row < rows; row++)
    vEdge[col * rows + row] = edgeShape(r, col === 0 || col === cols, style).map(([u, v]) => [col * cw + v * s, (row + u) * ch]);
  const pieces = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const top = hEdge[row * cols + col], bottom = hEdge[(row + 1) * cols + col].slice().reverse();
    const right = vEdge[(col + 1) * rows + row], left = vEdge[col * rows + row].slice().reverse();
    const outline = [top[0]];
    for (const e of [top, right, bottom, left]) outline.push(...e.slice(1));
    pieces.push({ i: pieces.length, col, row, x: col * cw, y: row * ch, outline, reach: reach(outline, col * cw, row * ch, cw, ch) });
  }
  return { cols, rows, cw, ch, pad: Math.ceil(s * 0.36) + 2, pieces };
}

// How far an outline reaches past its cell on each side [top, right, bottom, left], in px: its tabs and wobble (0 = a straight border side).
function reach(o, x, y, cw, ch) {
  let x0 = x, y0 = y, x1 = x + cw, y1 = y + ch;
  for (let k = 1; k < o.length; k += 3) for (let q = 1; q <= 16; q++) {
    const t = q / 16, u = 1 - t, at = (d) => u * u * u * o[k - 1][d] + 3 * u * u * t * o[k][d] + 3 * u * t * t * o[k + 1][d] + t * t * t * o[k + 2][d], px = at(0), py = at(1);
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  return [y - y0, x1 - x - cw, y1 - y - ch, x - x0];
}

// Trace an outline into a 2D context (Canvas or Path2D), offset by (-ox, -oy).
export function trace(ctx, outline, ox = 0, oy = 0) {
  ctx.moveTo(outline[0][0] - ox, outline[0][1] - oy);
  for (let k = 1; k < outline.length; k += 3) {
    const [a, b, c] = [outline[k], outline[k + 1], outline[k + 2]];
    ctx.bezierCurveTo(a[0] - ox, a[1] - oy, b[0] - ox, b[1] - oy, c[0] - ox, c[1] - oy);
  }
  ctx.closePath();
}
