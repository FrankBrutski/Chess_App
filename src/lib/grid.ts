/**
 * Find a chessboard's 8×8 grid in a screenshot or a photo of a screen, entirely on the phone.
 *
 * 1. Candidates: squares in the picture whose 8×8 cells alternate light and dark, and whose
 *    pattern stops at the edge (a checkered wall behind a player keeps going, so it loses).
 * 2. Each candidate is refined as a four-cornered shape (a photo of a monitor is seen at an
 *    angle) so that the 14 inner grid lines sit exactly where light and dark squares meet.
 * 3. The best one wins, scored on how cleanly the squares alternate and how sharp the lines are.
 *
 * Everything works on a greyscale copy (`lum`, 0..255, `w`×`h`).
 */

export type Pt = [number, number];
/** Corners in picture order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

export interface GridHit {
  quad: Quad;
  /** 0..1, how sure it is that this is a board (alternation, sharp lines, pattern stops at the edges). */
  score: number;
  /** Part of the board lies outside the picture. */
  cutOff: boolean;
}

// ---------- homography (unit square → quad) ----------

export type H = number[]; // 3×3, row-major, h[8] = 1

/** The projective map sending (0,0),(1,0),(1,1),(0,1) to the quad's corners. */
export function unitToQuad(q: Quad): H {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let g = 0, hh = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    hh = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh, 1];
}

export function apply(m: H, u: number, v: number): Pt {
  const d = m[6] * u + m[7] * v + 1;
  return [(m[0] * u + m[1] * v + m[2]) / d, (m[3] * u + m[4] * v + m[5]) / d];
}

// ---------- sampling helpers ----------

function bilinear(lum: Float32Array, w: number, h: number, x: number, y: number): number {
  if (x < 0) x = 0; else if (x > w - 1.001) x = w - 1.001;
  if (y < 0) y = 0; else if (y > h - 1.001) y = h - 1.001;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i = y0 * w + x0;
  return (lum[i] * (1 - fx) + lum[i + 1] * fx) * (1 - fy) + (lum[i + w] * (1 - fx) + lum[i + w + 1] * fx) * fy;
}

function integral(lum: Float32Array, w: number, h: number) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += lum[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  return (x0: number, y0: number, x1: number, y1: number) => {
    x0 = Math.max(0, Math.min(w, Math.round(x0))); x1 = Math.max(0, Math.min(w, Math.round(x1)));
    y0 = Math.max(0, Math.min(h, Math.round(y0))); y1 = Math.max(0, Math.min(h, Math.round(y1)));
    const a = Math.max(1, (x1 - x0) * (y1 - y0));
    return (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / a;
  };
}

// ---------- 1. candidates ----------

interface Cand { x: number; y: number; size: number; score: number }

/**
 * Axis-aligned square candidates. A cell's mean is taken from its middle (pieces and
 * coordinates matter less), the 8×8 must alternate, and the row of cells just outside each
 * edge must not carry on alternating in step (that would be a bigger checkered pattern).
 */
export function candidates(lum: Float32Array, w: number, h: number, minFrac = 0.14, keep = 6): Cand[] {
  const mean = integral(lum, w, h);
  const short = Math.min(w, h);
  const minSize = Math.max(24, Math.round(short * minFrac));
  const cellAlt = (x: number, y: number, cell: number, pad: number, c0: number, r0: number, nc: number, nr: number) => {
    let alt = 0, n = 0;
    for (let r = r0; r < r0 + nr; r++) {
      for (let c = c0; c < c0 + nc; c++) {
        const m = mean(x + c * cell + pad, y + r * cell + pad, x + (c + 1) * cell - pad, y + (r + 1) * cell - pad);
        alt += ((r + c) & 1 ? -m : m);
        n++;
      }
    }
    return alt / n;
  };
  const all: Cand[] = [];
  for (let size = short; size >= minSize; size = Math.floor(size * 0.97)) {
    const cell = size / 8;
    const step = Math.max(1, Math.round(cell / 4));
    const pad = cell * 0.22;
    for (let y = 0; y + size <= h; y += step) {
      for (let x = 0; x + size <= w; x += step) {
        const a = cellAlt(x, y, cell, pad, 0, 0, 8, 8);
        const s = Math.abs(a);
        if (s < 12) continue;
        // Carrying on past an edge, in step with the board, means this is not the whole pattern.
        const sign = Math.sign(a);
        let cont = 0;
        if (y - cell >= 0) cont = Math.max(cont, sign * cellAlt(x, y, cell, pad, 0, -1, 8, 1));
        if (y + size + cell <= h) cont = Math.max(cont, sign * cellAlt(x, y, cell, pad, 0, 8, 8, 1));
        if (x - cell >= 0) cont = Math.max(cont, sign * cellAlt(x, y, cell, pad, -1, 0, 1, 8));
        if (x + size + cell <= w) cont = Math.max(cont, sign * cellAlt(x, y, cell, pad, 8, 0, 1, 8));
        all.push({ x, y, size, score: s - 1.2 * Math.max(0, cont) + size / short });
      }
    }
  }
  all.sort((a, b) => b.score - a.score);
  // Keep the best few that don't overlap much.
  const out: Cand[] = [];
  for (const c of all) {
    if (out.every((o) => overlap(o, c) < 0.5)) out.push(c);
    if (out.length >= keep) break;
  }
  return out;
}

function overlap(a: Cand, b: Cand) {
  const ix = Math.max(0, Math.min(a.x + a.size, b.x + b.size) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.size, b.y + b.size) - Math.max(a.y, b.y));
  return (ix * iy) / Math.min(a.size * a.size, b.size * b.size);
}

// ---------- 2. refine as a quad ----------

/**
 * Sharpness of the 14 inner grid lines, as a board has them: crossing a line, light turns to dark
 * and dark to light, so the jump's sign flips from one square to the next along the line. Summing
 * the jumps with that sign rewards only an 8×8 checker pattern; an eval bar's edge, a panel border
 * or the stripes in a photo of a screen add up to nothing.
 */
function lineScore(lum: Float32Array, w: number, h: number, m: H): number {
  let e = 0, n = 0;
  const N = 6; // samples per square along a line
  const d = 0.1 / 8; // a tenth of a square either side of the line
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    for (let r = 0; r < 8; r++) {
      const sgn = (r + k) & 1 ? -1 : 1;
      for (let s = 0; s < N; s++) {
        const u = (r + 0.2 + (0.6 * (s + 0.5)) / N) / 8;
        const [ax, ay] = apply(m, t - d, u);
        const [bx, by] = apply(m, t + d, u);
        e += sgn * (bilinear(lum, w, h, bx, by) - bilinear(lum, w, h, ax, ay));
        const [cx, cy] = apply(m, u, t - d);
        const [dx, dy] = apply(m, u, t + d);
        e += sgn * (bilinear(lum, w, h, dx, dy) - bilinear(lum, w, h, cx, cy));
        n += 2;
      }
    }
  }
  return Math.abs(e / n);
}

/**
 * Each square's own colour, sampled through the quad: the median of a ring just inside its edge,
 * where pieces rarely reach (the middle is mostly piece). Outside the picture = NaN.
 */
export function cellStats(lum: Float32Array, w: number, h: number, m: H, over = 0) {
  const cells: number[] = [];
  const ring: [number, number][] = [];
  const N = 6;
  for (const e of [0.12, 0.2]) {
    for (let i = 0; i < N; i++) {
      const t = 0.15 + (0.7 * (i + 0.5)) / N;
      ring.push([t, e], [t, 1 - e], [e, t], [1 - e, t]);
    }
  }
  for (let r = -over; r < 8 + over; r++) {
    for (let c = -over; c < 8 + over; c++) {
      const vals: number[] = [];
      let out = false;
      for (const [fu, fv] of ring) {
        const [x, y] = apply(m, (c + fu) / 8, (r + fv) / 8);
        if (x < 0 || y < 0 || x > w - 1 || y > h - 1) { out = true; break; }
        vals.push(bilinear(lum, w, h, x, y));
      }
      if (out) { cells.push(NaN); continue; }
      vals.sort((a, b) => a - b);
      cells.push(vals[vals.length >> 1]);
    }
  }
  return cells;
}

/** How board-like the squares are: the alternation, minus any of it carrying on outside. */
function checkerScore(lum: Float32Array, w: number, h: number, m: H): { alt: number; cont: number } {
  const cells = cellStats(lum, w, h, m, 1); // 10×10 with a ring outside
  const at = (r: number, c: number) => cells[(r + 1) * 10 + (c + 1)];
  let alt = 0, n = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const v = at(r, c);
    if (Number.isNaN(v)) continue;
    alt += (r + c) & 1 ? -v : v;
    n++;
  }
  // Squares outside the picture count as not alternating.
  alt = n ? alt / 64 : 0;
  const sign = Math.sign(alt) || 1;
  // The ring of cells just outside: if it alternates in step with the board, the pattern carries on.
  const strip = (cells: [number, number][]) => {
    let s = 0, n = 0;
    for (const [r, c] of cells) {
      const v = at(r, c);
      if (Number.isNaN(v)) return 0; // outside the picture
      s += (r + c) & 1 ? -v : v;
      n++;
    }
    return n ? (sign * s) / n : 0;
  };
  const top = strip([...Array(8)].map((_, c) => [-1, c] as [number, number]));
  const bot = strip([...Array(8)].map((_, c) => [8, c] as [number, number]));
  const lef = strip([...Array(8)].map((_, r) => [r, -1] as [number, number]));
  const rig = strip([...Array(8)].map((_, r) => [r, 8] as [number, number]));
  return { alt: Math.abs(alt), cont: Math.max(0, top, bot, lef, rig) };
}

function quadScore(lum: Float32Array, w: number, h: number, q: Quad) {
  const m = unitToQuad(q);
  return lineScore(lum, w, h, m);
}

const add = (q: Quad, i: number, dx: number, dy: number): Quad =>
  q.map((p, j) => (j === i ? [p[0] + dx, p[1] + dy] : p)) as Quad;

/** Hill-climb the four corners (and whole-shape moves) to make the inner lines as sharp as possible. */
export function refine(lum: Float32Array, w: number, h: number, start: Quad): Quad {
  let q = start;
  let best = quadScore(lum, w, h, q);
  const side = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
  for (const frac of [0.08, 0.04, 0.02, 0.01, 0.005, 0.0025]) {
    const st = Math.max(0.25, side * frac);
    let improved = true;
    let rounds = 0;
    while (improved && rounds++ < 30) {
      improved = false;
      const moves: Quad[] = [];
      for (const [dx, dy] of [[st, 0], [-st, 0], [0, st], [0, -st]]) {
        moves.push(q.map((p) => [p[0] + dx, p[1] + dy]) as Quad); // shift
        for (let i = 0; i < 4; i++) moves.push(add(q, i, dx, dy)); // one corner
        // two corners together (one edge)
        for (let i = 0; i < 4; i++) moves.push(add(add(q, i, dx, dy), (i + 1) % 4, dx, dy));
      }
      // grow / shrink about the centre
      const cx = (q[0][0] + q[2][0]) / 2, cy = (q[0][1] + q[2][1]) / 2;
      for (const k of [1 + st / side, 1 - st / side]) moves.push(q.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]) as Quad);
      for (const mq of moves) {
        const s = quadScore(lum, w, h, mq);
        if (s > best + 1e-6) { best = s; q = mq; improved = true; }
      }
    }
  }
  return q;
}

/** Widen the top edge and narrow the bottom one by k of the side (e = 0), or the same for the left and right edges (e = 1). */
function keystone(q: Quad, e: number, k: number): Quad {
  const out = q.map((p) => [...p]) as Quad;
  const pairs = e === 0 ? [[0, 1, 1], [3, 2, -1]] : [[0, 3, 1], [1, 2, -1]];
  for (const [i, j, sg] of pairs) {
    const dx = (q[j][0] - q[i][0]) * k * sg / 2, dy = (q[j][1] - q[i][1]) * k * sg / 2;
    out[i] = [q[i][0] - dx, q[i][1] - dy];
    out[j] = [q[j][0] + dx, q[j][1] + dy];
  }
  return out;
}

/** Shift a quad by whole squares (in its own grid). */
function shiftQuad(q: Quad, du: number, dv: number): Quad {
  const m = unitToQuad(q);
  return [apply(m, du / 8, dv / 8), apply(m, 1 + du / 8, dv / 8), apply(m, 1 + du / 8, 1 + dv / 8), apply(m, du / 8, 1 + dv / 8)];
}
export function boardScore(lum: Float32Array, w: number, h: number, q: Quad) {
  const m = unitToQuad(q);
  const { alt, cont } = checkerScore(lum, w, h, m);
  const lines = lineScore(lum, w, h, m);
  return { alt, cont, lines, total: alt - 1.0 * cont + 0.5 * lines };
}

/** The refined grid lines might be the board's, but off by a square or a few: pick the 8×8 that is the board. */
function settle(lum: Float32Array, w: number, h: number, q: Quad, debug?: (s: string) => void): Quad {
  let best = q;
  let bestS = boardScore(lum, w, h, q).total;
  // The refine step fits an 8×8 grid, but it can sit a whole square off the board: try those shifts.
  for (let it = 0; it < 3; it++) {
    const base = best;
    const tries: Quad[] = [];
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) tries.push(shiftQuad(base, du, dv));
    for (const t of tries) {
      const s = boardScore(lum, w, h, t).total;
      debug?.(`  try ${JSON.stringify(t.map((p) => p.map(Math.round)))} ${JSON.stringify(boardScore(lum, w, h, t))}`);
      if (s > bestS + 0.5) { bestS = s; best = t; }
    }
    if (best === base) break;
  }
  return best;
}

const inside = (q: Quad, w: number, h: number, tol: number) =>
  q.every(([x, y]) => x >= -tol && y >= -tol && x <= w - 1 + tol && y <= h - 1 + tol);

/** Find the board. Returns undefined when nothing in the picture looks like one. */
export function findGrid(lum: Float32Array, w: number, h: number, debug?: (s: string) => void): GridHit | undefined {
  const cands = candidates(lum, w, h);
  const fit = (start: Quad) => {
    let q = refine(lum, w, h, start);
    q = settle(lum, w, h, q, debug);
    q = refine(lum, w, h, q);
    q = settle(lum, w, h, q);
    return { q, s: boardScore(lum, w, h, q) };
  };
  const found: { q: Quad; s: ReturnType<typeof boardScore> }[] = [];
  for (const c of cands) {
    const r = fit([[c.x, c.y], [c.x + c.size, c.y], [c.x + c.size, c.y + c.size], [c.x, c.y + c.size]]);
    debug?.(`cand ${JSON.stringify(c)} -> ${JSON.stringify(r.q.map((p) => p.map(Math.round)))} ${JSON.stringify(r.s)}`);
    found.push(r);
  }
  // A photo of a screen taken at an angle is a trapezoid, and the hill-climb from a square start can
  // stop on a grid that lines up with only some of the board's lines. Restart the best two from tilted shapes.
  found.sort((a, b) => b.s.total - a.s.total);
  for (const f of found.slice(0, 2).filter((x) => x.s.lines < 80)) {
    for (const k of [0.06, -0.06, 0.12, -0.12]) {
      for (const e of [0, 1]) {
        const r = fit(keystone(f.q, e, k));
        debug?.(`tilt ${e} ${k} -> ${JSON.stringify(r.q.map((p) => p.map(Math.round)))} ${JSON.stringify(r.s)}`);
        // Only a clearly better fit of the lines counts: a small gain can come from pushing a row off the picture.
        if (r.s.lines > f.s.lines * 1.15) found.push(r);
      }
    }
  }
  let best: { q: Quad; s: ReturnType<typeof boardScore> } | undefined;
  for (const r of found) if (!best || r.s.total > best.s.total) best = r;
  if (!best) return undefined;
  const { alt, cont, lines } = best.s;
  // alt: typical boards differ by 40..120 between light and dark squares; lines similar.
  const score = Math.max(0, Math.min(1, (alt - cont) / 40)) * Math.max(0, Math.min(1, lines / 25));
  const side = Math.hypot(best.q[1][0] - best.q[0][0], best.q[1][1] - best.q[0][1]);
  return { quad: best.q, score, cutOff: !inside(best.q, w, h, side / 40) };
}
