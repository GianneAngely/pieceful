import { test } from "node:test";
import assert from "node:assert/strict";
import { cut, gridFor } from "../src/cut.js";
import { createBoard, done, find, group, load, moveGroup, save, snap } from "../src/board.js";

test("gridFor stays close to the asked count with near-square cells", () => {
  for (const n of [12, 24, 48, 100, 200, 300, 500, 1000]) for (const [w, h] of [[2048, 1536], [1536, 2048], [2048, 1152]]) {
    const { cols, rows } = gridFor(n, w, h);
    assert.ok(Math.abs(cols * rows - n) / n < 0.2, `${n} ${w}x${h} gave ${cols}x${rows}`);
    const aspect = (w / cols) / (h / rows);
    assert.ok(aspect > 0.75 && aspect < 1.34, `cell aspect ${aspect}`);
  }
});

test("neighbouring pieces share the exact same edge (tab fits blank)", () => {
  const p = cut(1000, 800, 5, 4, 3);
  const key = ([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`;
  for (const a of p.pieces) {
    if (a.col < 4) {
      const b = p.pieces[a.i + 1];
      // outline = top 0..9, right 9..18, bottom 18..27, left 27..36 (each edge shares its start point)
      assert.deepEqual(a.outline.slice(9, 19).map(key), b.outline.slice(27, 37).reverse().map(key), `piece ${a.i}`);
    }
    if (a.row < 3) {
      const b = p.pieces[a.i + 5];
      assert.deepEqual(a.outline.slice(18, 28).map(key), b.outline.slice(0, 10).reverse().map(key), `piece ${a.i} down`);
    }
  }
});

test("border edges are straight, inner edges have a tab", () => {
  const p = cut(1000, 800, 5, 4, 9);
  const top = p.pieces[0].outline.slice(0, 10);
  assert.ok(top.every(([, y]) => y === 0));
  const right = p.pieces[0].outline.slice(9, 19);
  assert.ok(right.some(([x]) => Math.abs(x - 200) > 10), "inner edge must bulge");
});

test("same seed gives same cut, other seed differs", () => {
  assert.deepEqual(cut(800, 600, 4, 3, 5).pieces[5].outline, cut(800, 600, 4, 3, 5).pieces[5].outline);
  assert.notDeepEqual(cut(800, 600, 4, 3, 5).pieces[5].outline, cut(800, 600, 4, 3, 6).pieces[5].outline);
});

function scattered() {
  const b = createBoard(3, 2, 100, 80);
  for (let i = 0; i < 6; i++) { b.x[i] = 1000 + i * 300; b.y[i] = 500; }
  return b;
}

test("snap joins a near neighbour and lines it up exactly", () => {
  const b = scattered();
  b.x[1] = b.x[0] + 100 + 7; b.y[1] = b.y[0] - 5; // 8.6 px off
  assert.equal(snap(b, 1, 10), 1);
  assert.equal(b.x[1], b.x[0] + 100);
  assert.equal(b.y[1], b.y[0]);
  assert.equal(find(b, 0), find(b, 1));
});

test("no snap when too far or when not a neighbour", () => {
  const b = scattered();
  b.x[1] = b.x[0] + 100 + 20; b.y[1] = b.y[0];
  assert.equal(snap(b, 1, 10), 0);
  b.x[5] = b.x[0] + 100; b.y[5] = b.y[0]; // piece 5 is not next to piece 0
  assert.equal(snap(b, 5, 10), 0);
});

test("groups move together and chain-merge; done when one group", () => {
  const b = scattered();
  b.x[1] = b.x[0] + 100; b.y[1] = b.y[0];
  snap(b, 1, 10);
  moveGroup(b, 0, 37, 11);
  assert.equal(b.x[1] - b.x[0], 100);
  // drop piece 3 under piece 0: joins 0 (and so 1)
  b.x[3] = b.x[0] + 2; b.y[3] = b.y[0] + 80 + 3;
  assert.equal(snap(b, 3, 10), 2);
  assert.equal(group(b, 0).length, 3);
  assert.ok(!done(b));
  for (const i of [2, 4, 5]) { b.x[i] = b.x[0] + (i % 3) * 100 + 1; b.y[i] = b.y[0] + ((i / 3) | 0) * 80 - 1; snap(b, i, 10); }
  assert.ok(done(b));
});

test("save/load keeps positions and groups", () => {
  const b = scattered();
  b.x[1] = b.x[0] + 100; b.y[1] = b.y[0];
  snap(b, 1, 10);
  const c = load(JSON.parse(JSON.stringify(save(b))), 100, 80);
  assert.deepEqual([...c.x], [...b.x]);
  assert.equal(find(c, 0), find(c, 1));
  assert.notEqual(find(c, 0), find(c, 2));
  moveGroup(c, 1, 5, 5);
  assert.equal(c.x[0], b.x[0] + 5);
});

test("snap never moves a fixed (framed) piece: the loose group moves to it", () => {
  const b = createBoard(3, 2, 100, 80);
  b.x.set([0, 400, 600, 0, 700, 800]); b.y.set([0, 300, 300, 80, 300, 300]);
  b.x[1] = 104; b.y[1] = 3;                       // piece 1 dropped near fixed piece 0
  const fixed = (k) => k === 0 || k === 3;          // 0 and 3 sit in the frame
  assert.ok(snap(b, 1, 10, fixed));
  assert.deepEqual([b.x[0], b.y[0], b.x[1], b.y[1]], [0, 0, 100, 0]);
  // a group holding a fixed piece meets a loose one: the loose one moves
  b.x[4] = 103; b.y[4] = 84;                      // piece 4 is right of 3 and under 1
  assert.ok(snap(b, 0, 10, fixed));
  assert.deepEqual([b.x[0], b.y[0], b.x[3], b.y[3], b.x[4], b.y[4]], [0, 0, 0, 80, 100, 80]);
});
