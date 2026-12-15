import { db, newId } from './db';
import type { Sting, StingReading, StingStatus } from './model';

/** Longest side of a stored screenshot. Enough to read the board; about 100 KB as JPEG. */
export const SHOT_MAX = 1280;
const QUALITY = 0.82;

export const STATUS_LABEL: Record<StingStatus, string> = { inbox: 'To complete', progress: 'Make puzzle', ready: 'Finished' };
/** Longer names, for headings and empty lists. */
export const STATUS_TITLE: Record<StingStatus, string> = { inbox: 'Stored positions to complete', progress: 'Make puzzle', ready: 'Finished puzzles' };

/** What reading one screenshot gives: the board cut out and straightened, and the position, if found. */
export interface AutoRead {
  board: { blob: Blob; width: number; height: number };
  /** A legal position, or undefined when the pieces read don't make one (you set it up by hand). */
  fen?: string;
  orientation: 'white' | 'black';
  reading: StingReading;
}
export type Reader = (file: Blob) => Promise<AutoRead | undefined>;

/** Shrink and re-encode an image on the phone (nothing leaves the device). */
export async function compressImage(file: Blob, max = SHOT_MAX): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const width = Math.max(1, Math.round(bmp.width * scale));
  const height = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, width, height);
  bmp.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', QUALITY));
  if (!blob) throw new Error('Could not read that image.');
  return { blob, width, height };
}

/**
 * Add screenshots, one card each, to Stored positions to complete. With a reader, each one is read
 * straight away: the board is found, cut out and the position saved; the original screenshot is kept
 * until you confirm the position. Returns how many were added, how many positions were read, and
 * which files failed.
 */
export async function addScreenshots(
  files: File[],
  compress: (f: Blob) => Promise<{ blob: Blob; width: number; height: number }> = compressImage,
  onProgress?: (done: number) => void,
  read?: Reader,
): Promise<{ added: number; read: number; failed: string[] }> {
  let added = 0;
  let readN = 0;
  const failed: string[] = [];
  const now = Date.now();
  for (const [i, f] of files.entries()) {
    try {
      const img = await compress(f);
      let auto: AutoRead | undefined;
      try { auto = await read?.(f); } catch { auto = undefined; }
      const shotId = newId();
      // Keep the picker's order: the first picked file is the oldest card.
      const sting: Sting = { id: newId(), status: 'inbox', createdAt: now + i, updatedAt: now + i, shotId };
      await db.transaction('rw', db.stings, db.shots, async () => {
        if (auto) {
          const fullShotId = newId();
          await db.shots.add({ id: fullShotId, ...img });
          await db.shots.add({ id: shotId, ...auto.board });
          Object.assign(sting, { cropped: true, fullShotId, orientation: auto.orientation, reading: auto.reading });
          if (auto.fen) Object.assign(sting, { fen: auto.fen, root: rootOf(auto.fen) });
        } else {
          await db.shots.add({ id: shotId, ...img });
        }
        await db.stings.add(sting);
      });
      added++;
      if (auto?.fen) readN++;
    } catch {
      failed.push(f.name || `image ${i + 1}`);
    }
    onProgress?.(i + 1);
  }
  return { added, read: readN, failed };
}

/** Read cards that are still just a screenshot (added before reading on upload, or not found then). */
export async function readStored(ids: string[], read: Reader, onProgress?: (done: number) => void): Promise<number> {
  let n = 0;
  for (const [i, id] of ids.entries()) {
    const s = await db.stings.get(id);
    const shot = s?.shotId ? await db.shots.get(s.shotId) : undefined;
    if (s && shot && !s.fen && !s.cropped) {
      let auto: AutoRead | undefined;
      try { auto = await read(shot.blob); } catch { auto = undefined; }
      if (auto) {
        const boardId = newId();
        await db.transaction('rw', db.stings, db.shots, async () => {
          await db.shots.add({ id: boardId, ...auto.board });
          const patch: Partial<Sting> = { shotId: boardId, fullShotId: shot.id, cropped: true, orientation: auto.orientation, reading: auto.reading, updatedAt: Date.now() };
          if (auto.fen) Object.assign(patch, { fen: auto.fen, root: rootOf(auto.fen) });
          await db.stings.update(id, patch);
        });
        if (auto.fen) n++;
      }
    }
    onProgress?.(i + 1);
  }
  return n;
}

function rootOf(fen: string): import('./model').RootNode {
  const parts = fen.split(' ');
  const ply = (Math.max(1, +parts[5] || 1) - 1) * 2 + (parts[1] === 'b' ? 1 : 0);
  return { id: 'root', ply, fen, comments: [], shapes: [], children: [] };
}

/** The position is right: forget the reading notes and drop the original screenshot (the board crop stays). */
export async function confirmPosition(id: string) {
  await db.transaction('rw', db.stings, db.shots, async () => {
    const s = await db.stings.get(id);
    if (!s) return;
    if (s.fullShotId) await db.shots.delete(s.fullShotId);
    await db.stings.update(id, { confirmed: true, reading: undefined, fullShotId: undefined, updatedAt: Date.now() });
  });
}

/** Start building the solution by hand: the card moves to Make puzzle (its position counts as confirmed). */
export async function makePuzzle(id: string) {
  await confirmPosition(id);
  await db.stings.update(id, { status: 'progress', updatedAt: Date.now() });
}

export async function deleteSting(id: string) {
  await db.transaction('rw', db.stings, db.shots, async () => {
    const s = await db.stings.get(id);
    if (s?.shotId) await db.shots.delete(s.shotId);
    if (s?.fullShotId) await db.shots.delete(s.fullShotId);
    await db.stings.delete(id);
  });
}

export async function stingCounts(): Promise<Record<StingStatus, number>> {
  const [inbox, progress, ready] = await Promise.all(
    (['inbox', 'progress', 'ready'] as const).map((s) => db.stings.where('status').equals(s).count()),
  );
  return { inbox, progress, ready };
}

export const SOURCE_KINDS: { id: import('./model').SourceKind; label: string }[] = [
  { id: 'mine', label: 'My game' },
  { id: 'online', label: 'Online game' },
  { id: 'otb', label: 'OTB' },
  { id: 'video', label: 'YouTube or stream' },
  { id: 'book', label: 'Book or course' },
];
export const TIME_CONTROLS = ['Bullet', 'Blitz', 'Rapid', 'Classical', 'Correspondence'];

/**
 * Save the position set up for a card (you checked it, so it counts as confirmed). It stays in its
 * list unless `toPuzzle` moves it on to Make puzzle. A new position gets an empty move tree.
 */
export async function savePosition(id: string, fen: string, patch: Partial<import('./model').Sting> = {}, toPuzzle = false) {
  await db.stings.where('id').equals(id).modify((s) => {
    const samePos = s.fen === fen && s.root;
    Object.assign(s, patch);
    s.fen = fen;
    // Keep lines already explored when the position didn't change.
    if (!samePos) s.root = rootOf(fen);
    if (toPuzzle && s.status === 'inbox') s.status = 'progress';
    s.reading = undefined;
    s.confirmed = true;
    s.updatedAt = Date.now();
  });
  const s = await db.stings.get(id);
  if (s?.fullShotId) {
    await db.shots.delete(s.fullShotId);
    await db.stings.update(id, { fullShotId: undefined });
  }
}

/** Replace a card's screenshot with its board crop (the rest of the screenshot is not kept). */
export async function saveCrop(id: string, img: { blob: Blob; width: number; height: number }) {
  await db.transaction('rw', db.stings, db.shots, async () => {
    const s = await db.stings.get(id);
    if (!s) return;
    const shotId = s.shotId ?? newId();
    await db.shots.put({ id: shotId, ...img });
    await db.stings.update(id, { shotId, cropped: true, updatedAt: Date.now() });
  });
}

/**
 * A starting point for the puzzle's rating (FIDE classical scale), which you can change: the
 * players' average rating (or 1500 when unknown), plus about 75 points for each move of the solution
 * after the first, plus 150 when it was missed in the game (100 less when it was found).
 */
export function suggestRating(s: Pick<Sting, 'source' | 'root' | 'foundInGame'>): number | undefined {
  const rs = [s.source?.whiteRating, s.source?.blackRating].filter((r): r is number => !!r);
  const base = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 1500;
  // Length of the best line, in the solver's moves.
  let node = s.root?.children.find((c) => c.tag === 'best');
  if (!node && !rs.length) return undefined;
  let plies = 0;
  while (node) { plies++; node = node.children[0]; }
  const moves = Math.max(1, Math.ceil(plies / 2));
  const found = s.foundInGame === 'yes' ? -100 : s.foundInGame === 'no' ? 150 : 0;
  return Math.round(Math.min(2900, Math.max(600, base + 75 * (moves - 1) + found)) / 25) * 25;
}
