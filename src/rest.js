// Where a loose piece (or joined group) comes to rest after a drop: never on the wood. Pure geometry in world px; tested with node --test.

// Returns the move [dx, dy].
// r: the box round its true outline { x0, y0, x1, y1 }; mid: the middle of its cells; flat: [top, right, bottom, left], its straight border sides as it lies now.
// W, H: the opening of the box; rim: the wood round it; walls: what a piece on the table keeps off (the whole box, the lid, trays), `gap` px away.
// near: a straight side this close to the same side of the box goes flush against it. view: the part of the table in sight (or null).
export function restOffset(r, mid, flat, { W, H, rim, walls, gap, near = 0, view = null }) {
  const into = (a0, a1, lo, hi) => (a1 - a0 > hi - lo ? 0 : Math.max(0, lo - a0) - Math.max(0, a1 - hi));   // the shortest move that puts a0..a1 inside lo..hi
  const sx = view ? into(r.x0, r.x1, view.x0, view.x1) : 0, sy = view ? into(r.y0, r.y1, view.y0, view.y1) : 0;
  const axis = (a0, a1, s, len, flat0, flat1) => {   // into the opening of the box
    const d = s + into(a0 + s, a1 + s, 0, len);   // in sight, but off the wood comes first
    if (flat0 && a0 + d <= near) return -a0;
    if (flat1 && len - a1 - d <= near) return len - a1;
    return d;
  };
  const inside = [axis(r.x0, r.x1, sx, W, flat[3], flat[1]), axis(r.y0, r.y1, sy, H, flat[0], flat[2])];
  if (mid[0] > -rim && mid[0] < W + rim && mid[1] > -rim && mid[1] < H + rim) return inside;   // dropped over the box, its rim included
  // dropped past it: the shortest move clear of every wall, kept in sight when there is room
  const e = 1e-6, best = (seen) => {
    let b = null;
    for (const x of [0, sx, ...walls.flatMap((o) => [o.x0 - gap - r.x1, o.x1 + gap - r.x0])]) for (const y of [0, sy, ...walls.flatMap((o) => [o.y0 - gap - r.y1, o.y1 + gap - r.y0])]) {
      const d = Math.hypot(x, y);
      if (b && d >= b.d) continue;
      if (seen && (Math.abs(into(r.x0 + x, r.x1 + x, view.x0, view.x1)) > e || Math.abs(into(r.y0 + y, r.y1 + y, view.y0, view.y1)) > e)) continue;
      if (offWalls({ x0: r.x0 + x, y0: r.y0 + y, x1: r.x1 + x, y1: r.y1 + y }, walls)) b = { d, x, y };
    }
    return b;
  };
  const b = (view && best(true)) || best(false);   // (there is always one: past everything)
  return b.d > Math.hypot(...inside) ? inside : [b.x, b.y];   // between the box and the lid or a tray there may be no room: then the box is nearer
}
export const offWalls = (r, walls) => walls.every((o) => r.x1 <= o.x0 + 1e-6 || r.x0 >= o.x1 - 1e-6 || r.y1 <= o.y0 + 1e-6 || r.y0 >= o.y1 - 1e-6);
