// Engine-neutral parts of the performance prototype: test image, atlas, motion, timing.
import { cut, gridFor, trace } from "../src/cut.js";

export const params = new URLSearchParams(location.search);
export const COUNT = Number(params.get("n") ?? 500);
export const MOVE = Number(params.get("move") ?? 100); // pieces moved every frame (a big dragged group)

function testImage(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#b9a6e0"); grad.addColorStop(0.5, "#f6c6d6"); grad.addColorStop(1, "#a8d8c4");
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 60; k++) {
    g.fillStyle = `hsl(${(k * 47) % 360} 60% 75%)`;
    g.beginPath(); g.arc((k * 397) % w, (k * 263) % h, 30 + (k % 7) * 18, 0, 7); g.fill();
  }
  return c;
}

export function buildAtlas() {
  const t0 = performance.now();
  const W = 2048, H = 1536;
  const img = testImage(W, H);
  const { cols, rows } = gridFor(COUNT, W, H);
  const puz = cut(W, H, cols, rows, 7);
  const sw = Math.ceil(puz.cw + puz.pad * 2), sh = Math.ceil(puz.ch + puz.pad * 2);
  const atlas = document.createElement("canvas");
  atlas.width = cols * sw; atlas.height = rows * sh;
  const g = atlas.getContext("2d");
  for (const p of puz.pieces) {
    const ax = p.col * sw, ay = p.row * sh, ox = p.x - puz.pad, oy = p.y - puz.pad;
    g.save();
    g.translate(ax, ay);
    g.beginPath(); trace(g, p.outline, ox, oy);
    g.save(); g.clip(); g.drawImage(img, -ox, -oy); g.restore();
    g.lineWidth = 1.5; g.strokeStyle = "rgba(255,255,255,0.55)"; g.stroke();
    g.restore();
    p.frame = { x: ax, y: ay, w: sw, h: sh };
  }
  return { atlas, puz, sw, sh, ms: performance.now() - t0 };
}

// Scatter positions, then each frame move MOVE pieces along a circle.
export function scatter(n, vw, vh, scale) {
  const pos = [];
  for (let i = 0; i < n; i++) pos.push({ x: ((i * 7919) % 1000) / 1000 * vw, y: ((i * 104729) % 1000) / 1000 * vh });
  return pos;
}
export function step(sprites, t, vw, vh) {
  const cx = vw / 2 + Math.cos(t / 400) * vw * 0.25, cy = vh / 2 + Math.sin(t / 400) * vh * 0.25;
  for (let i = 0; i < MOVE && i < sprites.length; i++) {
    sprites[i].x = cx + (i % 10) * 20; sprites[i].y = cy + Math.floor(i / 10) * 20;
  }
}

// Frame interval stats over `ms` after a warm-up.
export function measure(info, ms = 5000, warm = 1000) {
  const gaps = [];
  let last = 0, start = 0;
  return (now) => {
    if (!start) { start = now; last = now; return; }
    if (now - start > warm) gaps.push(now - last);
    last = now;
    if (now - start > warm + ms && !window.benchResult) {
      gaps.sort((a, b) => a - b);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      window.benchResult = { ...info, fps: +(1000 / avg).toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1),
        long: gaps.filter((g) => g > 34).length, frames: gaps.length };
    }
  };
}

// The page can start with a 0x0 window (hidden tab, early headless load); wait for a real size.
export const sized = () => new Promise((r) => { const f = () => (innerWidth > 0 && innerHeight > 0 ? r() : requestAnimationFrame(f)); f(); });
