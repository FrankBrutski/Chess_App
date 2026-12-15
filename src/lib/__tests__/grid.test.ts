import { describe, expect, it } from 'vitest';
import { apply, findGrid, unitToQuad, type Quad } from '../grid';

/** Draw a picture: a background, optional clutter, and an 8×8 board seen through `quad`. */
function picture(w: number, h: number, quad: Quad, opts: { backdrop?: boolean; bar?: boolean } = {}) {
  const lum = new Float32Array(w * h).fill(40);
  // Text-like stripes at the top.
  for (let y = 5; y < 40; y++) for (let x = 10; x < w - 10; x++) if (y % 7 < 3 && x % 11 < 7) lum[y * w + x] = 220;
  // A big checkered wall (like the FIDE backdrop) on the right.
  if (opts.backdrop) for (let y = 0; y < h; y++) for (let x = Math.floor(w * 0.62); x < w; x++) lum[y * w + x] = ((Math.floor(x / 60) + Math.floor(y / 60)) % 2) ? 20 : 235;
  // Inverse map: for each pixel, where is it on the board?
  const m = unitToQuad(quad);
  const inv = (x: number, y: number) => {
    // Solve by a few Newton steps from the centre (fine for mild perspective).
    let u = 0.5, v = 0.5;
    for (let k = 0; k < 20; k++) {
      const [px, py] = apply(m, u, v);
      const [ax, ay] = apply(m, u + 1e-3, v);
      const [bx, by] = apply(m, u, v + 1e-3);
      const j00 = (ax - px) / 1e-3, j10 = (ay - py) / 1e-3, j01 = (bx - px) / 1e-3, j11 = (by - py) / 1e-3;
      const det = j00 * j11 - j01 * j10;
      const ex = x - px, ey = y - py;
      u += (j11 * ex - j01 * ey) / det;
      v += (-j10 * ex + j00 * ey) / det;
    }
    return [u, v];
  };
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const [u, v] = inv(x, y);
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      const c = Math.floor(u * 8), r = Math.floor(v * 8);
      let val = (r + c) % 2 ? 110 : 225;
      // Pieces: dark or light blobs on the back ranks.
      const fu = u * 8 - c - 0.5, fv = v * 8 - r - 0.5;
      if ((r < 2 || r > 5) && fu * fu + fv * fv < 0.09) val = r < 2 ? 25 : 250;
      lum[y * w + x] = val;
    }
  }
  if (opts.bar) for (let y = Math.floor(quad[0][1]); y < quad[3][1]; y++) for (let x = Math.floor(quad[0][0] - 14); x < quad[0][0] - 4; x++) lum[y * w + x] = 250; // eval bar
  return lum;
}

const near = (a: Quad, b: Quad, tol: number) => a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) <= tol);

describe('findGrid', () => {
  it('finds an upright board next to an eval bar, with a checkered wall behind', () => {
    const q: Quad = [[60, 70], [330, 70], [330, 340], [60, 340]];
    const hit = findGrid(picture(560, 420, q, { backdrop: true, bar: true }), 560, 420)!;
    expect(near(hit.quad, q, 5)).toBe(true);
    expect(hit.cutOff).toBe(false);
  });

  it('finds a board photographed at an angle', () => {
    const q: Quad = [[80, 60], [330, 75], [320, 330], [70, 310]];
    const hit = findGrid(picture(420, 400, q), 420, 400)!;
    expect(near(hit.quad, q, 6)).toBe(true);
  });

  it('finds a small board in a tall phone screenshot', () => {
    const q: Quad = [[20, 300], [200, 300], [200, 480], [20, 480]];
    const hit = findGrid(picture(368, 800, q), 368, 800)!;
    expect(near(hit.quad, q, 5)).toBe(true);
  });
});
