// Board state: piece positions and connected groups. Pure, no DOM; tested with node --test.
// pos[i] = top-left of piece i's cell in world px. Groups are union-find roots with member lists.

export function createBoard(cols, rows, cw, ch) {
  const n = cols * rows;
  return { cols, rows, cw, ch, x: new Float64Array(n), y: new Float64Array(n),
    parent: Int32Array.from({ length: n }, (_, i) => i), members: Array.from({ length: n }, (_, i) => [i]) };
}

export function find(b, i) {
  while (b.parent[i] !== i) i = b.parent[i] = b.parent[b.parent[i]];
  return i;
}

export const group = (b, i) => b.members[find(b, i)];

export function moveGroup(b, i, dx, dy) {
  for (const k of group(b, i)) { b.x[k] += dx; b.y[k] += dy; }
}

function union(b, i, j) {
  let a = find(b, i), c = find(b, j);
  if (a === c) return a;
  if (b.members[a].length < b.members[c].length) [a, c] = [c, a];
  b.parent[c] = a;
  b.members[a].push(...b.members[c]);
  b.members[c] = null;
  return a;
}

function neighbours(b, i) {
  const col = i % b.cols, row = (i / b.cols) | 0, out = [];
  if (col > 0) out.push(i - 1);
  if (col < b.cols - 1) out.push(i + 1);
  if (row > 0) out.push(i - b.cols);
  if (row < b.rows - 1) out.push(i + b.cols);
  return out;
}

// After dropping the group of piece i: join every neighbour within `tol` world px of where it
// belongs. The dropped group moves onto the piece it joins, unless it holds a `fixed` piece (one locked in the frame):
// then the other group moves instead, so fixed pieces never shift. Returns pieces newly joined (0 = no snap).
// `skip(k)`: piece k can't join anything (e.g. still turned the wrong way in hard mode).
export function snap(b, i, tol, fixed = () => false, skip = () => false) {
  let joined = 0;
  for (let again = true; again;) {
    again = false;
    for (const p of group(b, i)) {
      for (const q of neighbours(b, p)) {
        if (find(b, q) === find(b, p) || skip(q) || skip(p)) continue;
        const dx = b.x[q] - ((q % b.cols) - (p % b.cols)) * b.cw - b.x[p];
        const dy = b.y[q] - (((q / b.cols) | 0) - ((p / b.cols) | 0)) * b.ch - b.y[p];
        if (Math.hypot(dx, dy) > tol) continue;
        joined += group(b, q).length;
        const pf = group(b, p).some(fixed), qf = group(b, q).some(fixed);
        if (!pf) moveGroup(b, p, dx, dy);
        else if (!qf) moveGroup(b, q, -dx, -dy);
        union(b, p, q);
        again = true;
        break;
      }
      if (again) break;
    }
  }
  return joined;
}

export const done = (b) => group(b, 0).length === b.cols * b.rows;

export const save = (b) => ({ cols: b.cols, rows: b.rows, x: [...b.x], y: [...b.y], g: b.x.length ? [...b.parent].map((_, i) => find(b, i)) : [] });

export function load(s, cw, ch) {
  const b = createBoard(s.cols, s.rows, cw, ch);
  b.x.set(s.x); b.y.set(s.y);
  s.g.forEach((r, i) => { if (r !== i) union(b, r, i); });
  return b;
}
