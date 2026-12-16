// Where a dropped piece comes to rest at the wooden box (muted, headless, real mouse / touch drags): a straight side goes flush against the
// wood at the spot where it was dropped, tabs stay off the wood, a drop over the rim goes inside, the right slot still locks with the same
// reach, and both co-op tables end up the same. node tools/restcheck.mjs [WxH[m] ...] [--root=dir]   (m = touch phone)
import { launch, sleep } from "./cdp.mjs";
const args = process.argv.slice(2), root = args.find((a) => a.startsWith("--root="))?.slice(7) ?? process.cwd(), sizes = args.filter((a) => !a.startsWith("--"));
let bad = 0;
for (const size of sizes.length ? sizes : ["1440x900", "390x844m"]) {
  const mobile = size.endsWith("m"), [w, h] = size.replace("m", "").split("x").map(Number), t = await launch({ width: w, height: h, mobile, root });
  const checks = {}, check = (name, ok, info = "") => { checks[name] = ok ? "ok" : `FAIL ${typeof info === "string" ? info : JSON.stringify(info)}`; if (!ok) bad++; };
  const R = (v) => Math.round(v * 10) / 10;
  try {
    const open = async (q) => {
      await t.open(q); await t.ev("document.getElementById('coach').hidden = true, 1"); await sleep(600);
      await t.ev(`(window.q = { x: [...pd.scene.board.x], y: [...pd.scene.board.y],
        sounds: [], sent: [],
        at(x, y) { const s = pd.scene, p = s.toScreen(x + s.puz.cw / 2, y + s.puz.ch / 2); return [p.x / pd.DPR, p.y / pd.DPR]; },
        back(...ids) { const s = pd.scene, b = s.board; for (const i of ids) { b.x[i] = q.x[i]; b.y[i] = q.y[i]; s.sync(i); } },
        // the true outline of piece i as it lies, from its own curve (not the game's sums)
        out(i) { const s = pd.scene, { cw, ch } = s.puz, p = s.puz.pieces[i], a = (s.rot[i] * Math.PI) / 2, c = document.createElementNS("http://www.w3.org/2000/svg", "path"), o = p.outline;
          c.setAttribute("d", "M" + o[0] + o.slice(1).map((q, k) => (k % 3 ? " " : "C") + q[0] + "," + q[1]).join("")); const n = 800, len = c.getTotalLength(), r = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
          for (let k = 0; k <= n; k++) { const q = c.getPointAtLength((len * k) / n), dx = q.x - p.x - cw / 2, dy = q.y - p.y - ch / 2, X = s.board.x[i] + cw / 2 + dx * Math.cos(a) - dy * Math.sin(a), Y = s.board.y[i] + ch / 2 + dx * Math.sin(a) + dy * Math.cos(a);
            r.x0 = Math.min(r.x0, X); r.x1 = Math.max(r.x1, X); r.y0 = Math.min(r.y0, Y); r.y1 = Math.max(r.y1, Y); } return r; } },
        (() => { const p = pd.audio.play.bind(pd.audio); pd.audio.play = (n) => { q.sounds.push(n); return p(n); }; const s = pd.coop.send.bind(pd.coop); pd.coop.send = (k, d) => { q.sent.push([k, d]); return s(k, d); }; })(), 1)`);
    };
    const P = async () => t.ev("(({ W, H, cw, ch, pad, rim, cols, rows }) => ({ W, H, cw, ch, pad, rim, cols, rows, tol: Math.min(Math.min(cw, ch) * 0.3, (24 * pd.DPR) / pd.scene.cameras.main.zoom), px: pd.DPR / pd.scene.cameras.main.zoom }))(pd.scene.puz)");
    const pos = (i) => t.ev(`[pd.scene.board.x[${i}], pd.scene.board.y[${i}]]`);
    const put = async (i, x, y) => {   // drag piece i so its cell's top-left corner is let go at (x, y); returns where it came to rest
      await t.ev("q.sounds.length = q.sent.length = 0, 1");
      await t.drag(await t.ev(`pd.at(${i})`), await t.ev(`q.at(${x}, ${y})`)); await sleep(60);
      return pos(i);
    };
    const near = (a, b, e) => Math.abs(a - b) <= e;

    await open("?n=48&seed=7&img=pack/cafe/storefront&new");
    let { W, H, cw, ch, pad, rim, cols, rows, tol, px } = await P();
    const e = px * 1.5;   // a drag lands within about a screen pixel
    // each side, three spots along it: dropped a little inside, across the wood, and with its middle over the wood
    const mid = Math.floor(cols / 2), midR = Math.floor(rows / 2), sides = { top: mid, bottom: (rows - 1) * cols + mid, left: midR * cols, right: midR * cols + cols - 1 };
    for (const [side, i] of Object.entries(sides)) {
      const flat = side === "top" || side === "left" ? 0 : side === "right" ? W - cw : H - ch, out = side === "top" || side === "left" ? -1 : 1, across = side === "top" || side === "bottom", own = across ? (i % cols) * cw : Math.floor(i / cols) * ch, got = [];
      for (const [u, d] of [[0.14, 0.12], [0.36, -0.35], [0.8, -0.62]]) {
        let a = u * ((across ? W : H) - (across ? cw : ch)); if (Math.abs(a - own) < tol * 1.6) a = own + tol * 1.8;
        const f = flat + out * -d * (across ? ch : cw), r = await put(i, across ? a : f, across ? f : a), [along, deep] = across ? r : [r[1], r[0]];
        got.push({ ok: near(deep, flat, 0.01) && near(along, a, e) && !(await t.ev(`pd.scene.locked(${i})`)), along: [R(a), R(along)], deep: [R(f), R(deep), R(flat)] });
      }
      check(`${side} side: flush at 3 spots, right where it was dropped, not locked`, got.every((g) => g.ok), got);
      await t.ev(`q.back(${i}), 1`);
    }
    // the recording: the top right corner is in; a top piece let go beside it with its middle over the wood
    await put(cols - 1, W - cw, 0);
    check("a corner locks in its slot", await t.ev(`pd.scene.locked(${cols - 1})`));
    const top = 2;
    let r = await put(top, W - 2.16 * cw, -0.69 * ch);
    check("dropped over the rim beside the corner: goes inside, flush, not over the corner", near(r[0], W - 2.16 * cw, e) && near(r[1], 0, 0.01), r.map(R));
    r = await put(top, -0.1 * cw, -0.2 * ch);
    const o1 = await t.ev(`q.out(${top})`);
    check("top left, across both rims: flush on top, its left tab just off the wood", near(r[1], 0, 0.01) && o1.x0 >= 0 && o1.x0 <= pad * 0.2, [r.map(R), o1]);
    await t.ev(`q.back(${top}), 1`);
    // the corners, let go across both rims, go into their slot (flush on both sides)
    const corners = [[0, -1, -1], [(rows - 1) * cols, -1, 1], [rows * cols - 1, 1, 1]], cs = [];
    for (const [i, sx, sy] of corners) { const x = sx < 0 ? 0 : W - cw, y = sy < 0 ? 0 : H - ch, c = await put(i, x + sx * 0.4 * cw, y + sy * 0.4 * ch); cs.push([near(c[0], x, 0.01) && near(c[1], y, 0.01) && (await t.ev(`pd.scene.locked(${i})`)), c.map(R)]); }
    check("the other corners, across both rims: flush on both sides, in their slot", cs.every((c) => c[0]), cs);
    // pieces with tabs, on all four rims: the outline ends up inside the opening
    const inner = await t.ev(`pd.scene.puz.pieces.filter((p) => p.row && p.col && p.row < ${rows - 1} && p.col < ${cols - 1}).map((p) => { const o = q.out(p.i), x = pd.scene.board.x[p.i], y = pd.scene.board.y[p.i]; return [p.i, [y - o.y0, o.x1 - x - ${cw}, o.y1 - y - ${ch}, x - o.x0]]; })`), tabs = [];
    const big = (s) => inner.find(([, q]) => q[s] > pad * 0.5)[0], half = [W * 0.42, H * 0.42];
    for (const [s, x, y] of [[0, half[0], -0.3 * ch], [1, W - 0.7 * cw, half[1]], [2, half[0], H - 0.7 * ch], [3, -0.3 * cw, half[1]]]) {
      const i = big(s); await put(i, x, y); const q = await t.ev(`q.out(${i})`), gap = [q.y0, W - q.x1, H - q.y1, q.x0][s];
      tabs.push([gap > 0 && gap <= pad * 0.2, R(gap)]); await t.ev(`q.back(${i}), 1`);
    }
    check("tab sides keep their room on all four sides: the tab is just off the wood", tabs.every((q) => q[0]), tabs);
    // outside: a piece let go with its middle past the wood stays on the table, clear of everything, close to where it was dropped
    // (tall screens have the trays right under the box: no room for a piece between them, so there the box itself is the nearest place)
    const outs = [];
    for (const [x, y] of [[W + rim - cw * 0.3, H * 0.4], [W * 0.5, H + rim - ch * 0.4], [W * 0.95, -rim - ch * 0.6]]) {
      const i = big(0), a = await put(i, x, y), q = await t.ev(`q.out(${i})`), hit = await t.ev(`(() => { const r = ${JSON.stringify(q)}; return pd.scene.walls?.().some((o) => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0) ?? null; })()`), inBox = q.x0 > 0 && q.x1 < W && q.y0 > 0 && q.y1 < H;
      outs.push([(hit === false || inBox) && Math.hypot(a[0] - x, a[1] - y) < Math.max(cw, ch) * 1.2 && (q.x0 > W + rim || q.y0 > H + rim || q.y1 < -rim || (h > w && y > H && q.y0 > 0 && q.y1 < H)), R(a[0] - x), R(a[1] - y)]); await t.ev(`q.back(${i}), 1`);
    }
    check("let go past the wood: stays on the table, clear of box, lid and trays, close by", outs.every((q) => q[0]), outs);
    // a tray's wood counts as the tray, like the rim of the box
    const tw = big(0), tr = await t.ev("pd.scene.trays.map((o) => [(o.ix0 + o.ix1) / 2, (o.y0 + o.iy0) / 2])[0]"); await put(tw, tr[0] - cw / 2, tr[1] - ch / 2); await sleep(700);
    check("let go over the wood of a tray: in that tray", (await t.ev(`pd.scene.trayOf(${tw})`)) === 0, await pos(tw)); await t.ev(`q.back(${tw}), 1`);
    // the right slot: same reach (24 screen px, at most 30% of a piece), sound and event as ever; just past it: no lock
    const lock = big(0), home = [(lock % cols) * cw, Math.floor(lock / cols) * ch];
    r = await put(lock, home[0] + tol * 1.25, home[1]);
    check("past the snap reach of its slot: stays loose where it was dropped", !(await t.ev(`pd.scene.locked(${lock})`)) && near(r[0], home[0] + tol * 1.25, e), r.map(R));
    await t.ev("window.pdEvents = [], 1"); await put(lock, home[0] + tol * 0.85, home[1]);
    const ev = await t.ev("[pdEvents.find((v) => v.t === 'drop'), q.sounds]");
    check("inside it: locks, with the click", (await t.ev(`pd.scene.locked(${lock})`)) && ev[0]?.framed && ev[1].includes("click"), ev);
    const edge = mid;   // an edge piece let go across the wood over its own slot comes to rest in it: it locks too
    await put(edge, edge * cw + tol * 0.5, -0.4 * ch);
    check("an edge piece over the wood at its own slot: in and locked", await t.ev(`pd.scene.locked(${edge})`), await pos(edge));
    // a joined strip of the top row and one of the left side: joined on the board, then dropped across the wood at another spot
    for (const [name, ids, to, want] of [["top", [1, 2, 3], [W * 0.31, -0.3 * ch], (p) => near(p[0][1], 0, 0.01) && near(p[0][0], W * 0.31, e)], ["left", [cols, 2 * cols, 3 * cols], [-0.35 * cw, H * 0.27], (p) => near(p[0][0], 0, 0.01) && near(p[0][1], H * 0.27, e)]]) {
      await t.ev("pd.scene.fit(false), 1"); ({ px, tol } = await P());
      const [a, ...rest] = ids; await put(a, W * 0.3, H * 0.4 - (name === "left" ? ch : 0)); for (const i of rest) { const g = await t.ev(`pd.goal(${i}, ${i - (name === "top" ? 1 : cols)})`); await t.drag(await t.ev(`pd.at(${i})`), [g[0] + 2, g[1] - 2]); }
      const joined = await t.ev(`new Set(${JSON.stringify(ids)}.map((i) => { let k = i; const p = pd.scene.board.parent; while (p[k] !== k) k = p[k]; return k; })).size`);
      await put(a, ...to); const p = await Promise.all(ids.map(pos)), lined = name === "top" ? p.every((q, k) => near(q[0], p[0][0] + k * cw, 0.01) && near(q[1], p[0][1], 0.01)) : p.every((q, k) => near(q[1], p[0][1] + k * ch, 0.01) && near(q[0], p[0][0], 0.01));
      check(`a joined strip on the ${name} side: flush, in one line, not locked`, joined === 1 && want(p) && lined && !(await t.ev(`pd.scene.lockedGroup(${a})`)), [joined, ...p.map((q) => q.map(R))]);
    }
    // co-op: the message of a drop, played on a table that shows another part of the table, ends in the same place
    const same = [];
    for (const [i, x, y] of [[sides.bottom, W * 0.2, H - 0.4 * ch], [sides.right, W + rim - cw * 0.2, H * 0.2], [inner.findLast(([, q]) => q[3] > pad * 0.5)[0], W * 0.2, H + rim - ch * 0.45]]) {
      const before = await t.ev("[[...pd.scene.board.x], [...pd.scene.board.y]]"), mine = await put(i, x, y), msg = (await t.ev("q.sent")).filter(([k]) => k === "drop").pop()?.[1];
      const other = await t.ev(`(() => { const s = pd.scene, b = s.board, c = s.cameras.main, z = c.zoom, v = [c.scrollX, c.scrollY], d = ${JSON.stringify(msg)}; b.x.set(${JSON.stringify(before[0])}); b.y.set(${JSON.stringify(before[1])});
        c.zoom = z * 2.4; c.scrollX += 900; s.remoteDrop(d.i, d.x, d.y, d.tol, d.rest); c.zoom = z; [c.scrollX, c.scrollY] = v; s.syncAll(); return [b.x[${i}], b.y[${i}]]; })()`);
      same.push([near(mine[0], other[0], 0.01) && near(mine[1], other[1], 0.01), mine.map(R), other.map(R)]); await t.ev(`q.back(${i}), 1`);
    }
    check("co-op: the other player's table ends up the same", same.every((q) => q[0]), same);

    // Tidy is still sliding the pieces along when one is picked up and put down: it stays where the player put it
    await t.ev("(pd.scene.tweens.timeScale = 0.15, pd.scene.organize(), 1)"); await sleep(150);
    const held = inner.find(([i]) => i !== lock)[0]; r = await put(held, W * 0.5, H * 0.5); await t.ev("pd.scene.tweens.timeScale = 3, 1"); await sleep(900);
    const after = await pos(held); await t.ev("pd.scene.tweens.timeScale = 1, 1");
    check("a piece caught while Tidy slides it stays where it is put down", near(r[0], after[0], 0.01) && near(r[1], after[1], 0.01) && near(r[0], W * 0.5, e * 2), [r.map(R), after.map(R)]);

    // hard mode: the straight side counts as the piece is turned now
    await open("?n=24&seed=5&img=pack/cafe/storefront&new&hard"); ({ W, H, cw, ch, pad, rim, cols, rows, tol, px } = await P());
    const turn = (i, k) => t.ev(`(pd.scene.rot[${i}] = ${k}, pd.scene.sync(${i}), 1)`), hard = [], sq = (cw - ch) / 2;   // a piece on its side is as wide as it was tall
    await turn(2, 2); r = await put(2, W * 0.3, H - 0.6 * ch); hard.push(["upside down, bottom", near(r[1], H - ch, 0.01), r.map(R)]);
    await turn(2, 1); r = await put(2, W - 0.6 * cw, H * 0.3); hard.push(["quarter turn, right", near(r[0] + cw / 2 + ch / 2, W, 0.01), r.map(R)]);
    await turn(2, 3); r = await put(2, -0.5 * cw, H * 0.3); hard.push(["three quarters, left", near(r[0] + cw / 2 - ch / 2, 0, 0.01), r.map(R)]);
    await turn(0, 1); r = await put(0, W - 0.7 * cw, -0.35 * ch); hard.push(["corner turned, top right", near(r[0] + cw / 2 + ch / 2, W, 0.01) && near(r[1] + ch / 2 - cw / 2, 0, 0.01), [...r.map(R), R(sq)]]);
    check("turned pieces: the side that is straight now goes flush", hard.every((q) => q[1]), hard);
    // turning a flush piece: no tab ends up on the wood
    await turn(2, 2); await put(2, W * 0.3, H - 0.6 * ch); await sleep(300);
    for (let k = 0; k < 2; k++) { const p = await t.ev("pd.at(2)"); await t.tap0(p); await sleep(60); await t.tap0(p); await sleep(700); }
    const o2 = await t.ev("[pd.scene.rot[2], q.out(2)]");
    check("turned by a double tap at the wood: its tab moves off the wood", o2[0] === 0 && o2[1].y1 <= H, o2);
    console.log(JSON.stringify({ size, checks, errors: t.errors }, null, 1)); bad += t.errors.length;
  } catch (err) { bad++; console.log(size, "crash", err.stack, JSON.stringify(checks), JSON.stringify(t.errors)); }
  finally { t.close(); }
}
process.exitCode = bad ? 1 : 0;
