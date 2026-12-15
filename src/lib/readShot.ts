import { SIDE, loadModel, readBoard, type Model, type Reading } from './recognize';
import { findGrid, type Quad } from './grid';
import { warpBoard } from './warp';
import type { Crop } from './crop';

let model: Promise<Model> | undefined;
/** The piece model ships with the app (a separate file, loaded the first time it's needed). */
const getModel = () => (model ??= import('./pieceModel.json').then((m) => loadModel(m.default as never)));

/** Longest side of the copy the board is looked for in. */
const FIND = 800;
/** Longest side of the copy the board is cut out of. */
const SOURCE = 2400;

export interface PictureReading extends Reading {
  /** The board's corners in the picture's own pixels (top-left, top-right, bottom-right, bottom-left). */
  quad: Quad;
  /** 0..1: how sure it is that this is the board. */
  found: number;
  /** Part of the board is outside the picture. */
  cutOff: boolean;
}

function canvasOf(img: CanvasImageSource, W: number, H: number, max: number) {
  const k = Math.min(1, max / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return { g, w, h, k };
}

const sizeOf = (img: ImageBitmap | HTMLImageElement) =>
  'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height];

/**
 * Find the board anywhere in a screenshot or photo, straighten it and read the pieces.
 * Returns undefined when nothing in the picture looks like a board.
 */
export async function readPicture(img: ImageBitmap | HTMLImageElement): Promise<PictureReading | undefined> {
  const [W, H] = sizeOf(img);
  const small = canvasOf(img, W, H, FIND);
  const d = small.g.getImageData(0, 0, small.w, small.h).data;
  const lum = new Float32Array(small.w * small.h);
  for (let i = 0; i < lum.length; i++) lum[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const hit = findGrid(lum, small.w, small.h);
  if (!hit) return undefined;
  const big = canvasOf(img, W, H, SOURCE);
  const s = big.k / small.k;
  const q = hit.quad.map(([x, y]) => [x * s, y * s]) as Quad;
  const board = warpBoard(big.g.getImageData(0, 0, big.w, big.h), q, SIDE, 3);
  const r = readBoard(board, await getModel());
  return { ...r, quad: hit.quad.map(([x, y]) => [x / small.k, y / small.k]) as Quad, found: hit.score, cutOff: hit.cutOff };
}

/** Read the position off an image that is already just the board (or the given square of it). */
export async function readShot(img: ImageBitmap | HTMLImageElement, crop?: Crop): Promise<Reading> {
  const [W, H] = sizeOf(img);
  const c = crop ?? { x: 0, y: 0, size: Math.min(W, H) };
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, c.x, c.y, c.size, c.size, 0, 0, SIDE, SIDE);
  const m = await getModel();
  return readBoard(g.getImageData(0, 0, SIDE, SIDE), m);
}

/** Cut the board out of the picture, straightened, as a square JPEG (what the card shows). */
export async function boardImage(img: ImageBitmap | HTMLImageElement, quad: Quad, out = 800): Promise<{ blob: Blob; width: number; height: number }> {
  const [W, H] = sizeOf(img);
  const side = Math.max(...quad.map((p, i) => Math.hypot(p[0] - quad[(i + 1) % 4][0], p[1] - quad[(i + 1) % 4][1])));
  const size = Math.round(Math.min(out, Math.max(256, side)));
  const big = canvasOf(img, W, H, SOURCE);
  const q = quad.map(([x, y]) => [x * big.k, y * big.k]) as Quad;
  const warped = warpBoard(big.g.getImageData(0, 0, big.w, big.h), q, size, 2);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  c.getContext('2d')!.putImageData(new ImageData(warped.data, size, size), 0, 0);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.86));
  if (!blob) throw new Error('Could not cut out the board.');
  return { blob, width: size, height: size };
}

const FILES = 'abcdefgh';
/** Square name of a picture-order index for a board shown with `orientation` at the bottom. */
export const squareAt = (i: number, orientation: 'white' | 'black') => {
  const r = i >> 3, c = i & 7;
  return orientation === 'white' ? `${FILES[c]}${8 - r}` : `${FILES[7 - c]}${r + 1}`;
};

/** A short line for the person: what was read and where to look. */
export function readingNote(r: Reading): string {
  const who = r.turn === 'w' ? 'White' : 'Black';
  const turn = r.turnFromHighlight ? `${who} to move, from the highlighted last move.` : `${who} to move is a guess: change it if needed.`;
  const unsure = r.unsure.length ? ` Least sure about ${r.unsure.slice(0, 4).join(', ')}.` : '';
  return `Read from the screenshot. Check it against the picture and fix any square with the palette.${unsure} ${turn}`;
}
