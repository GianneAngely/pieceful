// The wooden puzzle box the picture is built in, and its lid (with the picture on it) tucked under the box.
// Drawn once per puzzle on canvases in Pieceful's pencil style: warm wood, soft grain, brown ink outline.
// Sizes are in picture px; `k` scales the canvas down so big puzzles don't eat texture memory.

// rim: wood around the board. The lid (picture side up, LID x the box) lies on the table above the box, fully in view;
// peek = the room it takes there (its height + a gap on each side)
export const LID = 0.32;
export const boxSize = (W, H) => { const L = Math.max(W, H), rim = Math.round(L * 0.05); return { rim, peek: Math.round((H + 1.5 * rim) * LID + L * 0.07) }; };

const INK = "#7a4a2e";

function rounded(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// wood: base gradient, soft wavy grain and a few knots, all clipped to the current path
function wood(g, x, y, w, h, s, light, dark, seed = 1) {
  let a = seed;
  const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  const grad = g.createLinearGradient(x, y, x + w * 0.3, y + h);
  grad.addColorStop(0, light); grad.addColorStop(1, dark);
  g.fillStyle = grad; g.fill();
  g.save(); g.clip();
  g.lineCap = "round";
  const step = Math.max(3, s * 0.018);
  for (let yy = y - step; yy < y + h + step; yy += step * (0.7 + r() * 0.8)) {
    g.beginPath();
    const amp = s * (0.004 + r() * 0.01), ph = r() * 6, fr = (2 + r() * 3) / w;
    for (let xx = x; xx <= x + w; xx += Math.max(4, w / 60)) g.lineTo(xx, yy + Math.sin(xx * fr * Math.PI * 2 + ph) * amp);
    g.strokeStyle = `rgba(110,62,30,${0.12 + r() * 0.16})`; g.lineWidth = Math.max(0.8, s * (0.0015 + r() * 0.002)); g.stroke();
  }
  for (let k = 0; k < 3; k++) {
    const kx = x + r() * w, ky = y + r() * h, kr = s * (0.006 + r() * 0.01);
    g.beginPath(); g.ellipse(kx, ky, kr * 2.4, kr, 0, 0, Math.PI * 2);
    g.strokeStyle = "rgba(110,62,30,.22)"; g.lineWidth = Math.max(1, s * 0.002); g.stroke();
  }
  // soft pencil hatching: a hand-coloured look
  g.globalAlpha = 0.05;
  for (let k = 0; k < 60; k++) { g.beginPath(); const hx = x + r() * w, hy = y + r() * h; g.moveTo(hx, hy); g.lineTo(hx + s * 0.05, hy - s * 0.02); g.strokeStyle = "#fff"; g.lineWidth = s * 0.004; g.stroke(); }
  g.restore();
}

// the box: wooden rim around a recessed cream board exactly the size of the picture (W x H)
export function drawBox(W, H, k, rim = boxSize(W, H).rim) {   // trays pass their shared rim, so their wooden edges line up
  const s = Math.max(W, H) * k, R = rim * k, w = W * k, h = H * k, m = Math.ceil(R * 1.7);   // m: room for the whole shadow (its blur and offset), or it ends in a straight line
  const c = document.createElement("canvas");
  c.width = Math.ceil(w + 2 * R + 2 * m); c.height = Math.ceil(h + 2 * R + 2 * m);
  const g = c.getContext("2d"), ox = m, oy = m, ow = w + 2 * R, oh = h + 2 * R, cr = R * 0.7;
  // shadow on the table
  g.save(); g.shadowColor = "rgba(60,30,12,.38)"; g.shadowBlur = R * 0.9; g.shadowOffsetY = R * 0.28; g.shadowOffsetX = R * 0.12;
  rounded(g, ox, oy, ow, oh, cr); g.fillStyle = "#b98352"; g.fill(); g.restore();
  rounded(g, ox, oy, ow, oh, cr); wood(g, ox, oy, ow, oh, s, "#e3b685", "#c08a5a", 7);
  // rim bevel: light on top/left, shade on bottom/right
  g.save(); rounded(g, ox, oy, ow, oh, cr); g.clip();
  g.lineWidth = R * 0.22; g.strokeStyle = "rgba(255,240,220,.45)"; rounded(g, ox + R * 0.1, oy + R * 0.1, ow, oh, cr); g.stroke();
  g.strokeStyle = "rgba(90,48,20,.28)"; rounded(g, ox - R * 0.1, oy - R * 0.1, ow, oh, cr); g.stroke();
  g.restore();
  rounded(g, ox, oy, ow, oh, cr); g.lineWidth = Math.max(2, s * 0.004); g.strokeStyle = INK; g.stroke();
  // the recess: a little step down, cream board with an inner shadow along the top and left
  const ix = ox + R, iy = oy + R, ir = Math.max(2, R * 0.12);
  rounded(g, ix - R * 0.12, iy - R * 0.12, w + R * 0.24, h + R * 0.24, ir * 2); g.fillStyle = "#a8744a"; g.fill();
  rounded(g, ix, iy, w, h, ir);
  const felt = g.createLinearGradient(ix, iy, ix + w, iy + h);
  felt.addColorStop(0, "#f2e4d1"); felt.addColorStop(1, "#f8eee2");
  g.fillStyle = felt; g.fill();
  g.save(); rounded(g, ix, iy, w, h, ir); g.clip();
  // paper tooth
  let a = 11; const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let q = 0; q < (w * h) / (s * 0.9); q++) { g.fillStyle = r() < 0.5 ? "rgba(150,110,80,.05)" : "rgba(255,255,255,.18)"; g.fillRect(ix + r() * w, iy + r() * h, Math.max(1, s * 0.002), Math.max(1, s * 0.002)); }
  g.shadowColor = "rgba(70,36,14,.45)"; g.shadowBlur = R * 0.55; g.shadowOffsetX = R * 0.12; g.shadowOffsetY = R * 0.2;
  g.lineWidth = R; g.strokeStyle = "#000"; rounded(g, ix - R / 2, iy - R / 2, w + R, h + R, ir); g.stroke();
  g.restore();
  rounded(g, ix, iy, w, h, ir); g.lineWidth = Math.max(1.5, s * 0.0025); g.strokeStyle = "rgba(122,74,46,.75)"; g.stroke();
  return { canvas: c, x: -R / k - m / k, y: -R / k - m / k, scale: 1 / k };
}

// the lid: same size as the box, wooden rim with the picture on top and a soft sheen
export function drawLid(W, H, k, picture, title) {
  const { rim } = boxSize(W, H), s = Math.max(W, H) * k, R = rim * k * 0.75, w = W * k, h = H * k, m = Math.ceil(R * 1.9);   // m: room for the whole shadow, as for the box
  const c = document.createElement("canvas");
  c.width = Math.ceil(w + 2 * R + 2 * m); c.height = Math.ceil(h + 2 * R + 2 * m);
  const g = c.getContext("2d"), ox = m, oy = m, ow = w + 2 * R, oh = h + 2 * R, cr = R * 0.8;
  g.save(); g.shadowColor = "rgba(60,30,12,.3)"; g.shadowBlur = R; g.shadowOffsetY = R * 0.3;
  rounded(g, ox, oy, ow, oh, cr); g.fillStyle = "#c99464"; g.fill(); g.restore();
  rounded(g, ox, oy, ow, oh, cr); wood(g, ox, oy, ow, oh, s, "#d9a877", "#b67f4f", 3);
  rounded(g, ox, oy, ow, oh, cr); g.lineWidth = Math.max(2, s * 0.004); g.strokeStyle = INK; g.stroke();
  g.save(); rounded(g, ox + R, oy + R, w, h, R * 0.2); g.clip();
  if (picture) g.drawImage(picture, ox + R, oy + R, w, h);
  else {   // mystery puzzle: the lid gives nothing away
    g.fillStyle = "#f6dfe6"; g.fillRect(ox + R, oy + R, w, h);
    g.fillStyle = "#c2476a"; g.font = `700 ${Math.round(Math.min(w, h) * 0.5)}px Fredoka, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("?", ox + R + w / 2, oy + R + h / 2);
  }
  const sheen = g.createLinearGradient(ox, oy, ox + w * 0.6, oy + h);
  sheen.addColorStop(0, "rgba(255,255,255,.28)"); sheen.addColorStop(0.35, "rgba(255,255,255,0)"); sheen.addColorStop(1, "rgba(80,40,10,.12)");
  g.fillStyle = sheen; g.fillRect(ox + R, oy + R, w, h);
  g.restore();
  rounded(g, ox + R, oy + R, w, h, R * 0.2); g.lineWidth = Math.max(1.5, s * 0.003); g.strokeStyle = INK; g.stroke();
  return { canvas: c, x: -R / k - m / k, y: -R / k - m / k, scale: 1 / k, title, spare: (m - R) / k };
}
