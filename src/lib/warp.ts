import { apply, unitToQuad, type Quad } from './grid';

interface Rgba { data: Uint8ClampedArray | Uint8Array; width: number; height: number }

/**
 * Cut the board out of a picture and straighten it into a size×size square: each output pixel is
 * the average of `ss`×`ss` points mapped through the board's corners (a photo of a screen is seen
 * at an angle, and the averaging also smooths the stripes such photos have).
 */
export function warpBoard(src: Rgba, quad: Quad, size = 256, ss = 3): { data: Uint8ClampedArray; width: number; height: number } {
  const m = unitToQuad(quad);
  const out = new Uint8ClampedArray(size * size * 4);
  const { data, width: W, height: H } = src;
  const px = (x: number, y: number, ch: number) => {
    if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
    if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    const i = (y0 * W + x0) * 4 + ch;
    return (data[i] * (1 - fx) + data[i + 4] * fx) * (1 - fy) + (data[i + W * 4] * (1 - fx) + data[i + W * 4 + 4] * fx) * fy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < ss; j++) {
        for (let i = 0; i < ss; i++) {
          const [sx, sy] = apply(m, (x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size);
          r += px(sx, sy, 0); g += px(sx, sy, 1); b += px(sx, sy, 2);
        }
      }
      const n = ss * ss, o = (y * size + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { data: out, width: size, height: size };
}
