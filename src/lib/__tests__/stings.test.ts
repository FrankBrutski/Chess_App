import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { addScreenshots, confirmPosition, deleteSting, makePuzzle, saveCrop, savePosition, stingCounts, suggestRating, type Reader } from '../stings';

const fakeCompress = async (f: Blob) => ({ blob: f, width: 10, height: 20 });
const file = (name: string, bad = false) => Object.assign(new Blob([bad ? '' : 'x']), { name }) as File;

describe('stings inbox', () => {
  beforeEach(async () => {
    await db.stings.clear();
    await db.shots.clear();
  });

  it('adds one Inbox card per screenshot, in picker order, and reports failures', async () => {
    const compress = async (f: Blob) => {
      if ((f as File).name === 'bad.png') throw new Error('nope');
      return fakeCompress(f);
    };
    const res = await addScreenshots([file('a.png'), file('bad.png'), file('b.png')], compress);
    expect(res).toEqual({ added: 2, read: 0, failed: ['bad.png'] });
    const cards = await db.stings.orderBy('createdAt').toArray();
    expect(cards.map((c) => c.status)).toEqual(['inbox', 'inbox']);
    expect(await db.shots.count()).toBe(2);
    expect(await stingCounts()).toEqual({ inbox: 2, progress: 0, ready: 0 });
  });

  it('deleting a card removes its screenshot too', async () => {
    await addScreenshots([file('a.png')], fakeCompress);
    const [c] = await db.stings.toArray();
    await deleteSting(c.id);
    expect(await db.stings.count()).toBe(0);
    expect(await db.shots.count()).toBe(0);
  });

  it('cropping replaces the screenshot; saving a position keeps the card stored, or moves it to Make puzzle', async () => {
    await addScreenshots([file('a.png')], fakeCompress);
    const [c] = await db.stings.toArray();
    await saveCrop(c.id, { blob: new Blob(['crop']), width: 8, height: 8 });
    expect((await db.shots.get(c.shotId!))?.width).toBe(8);
    expect(await db.shots.count()).toBe(1);
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    await savePosition(c.id, fen, { title: 'Scholar' });
    let s = (await db.stings.get(c.id))!;
    expect([s.status, s.cropped, s.confirmed, s.title, s.root?.ply, s.root?.fen]).toEqual(['inbox', true, true, 'Scholar', 6, fen]);
    // Explored lines survive re-saving the same position, and reset when it changes.
    await db.stings.update(c.id, { root: { ...s.root!, comments: ['kept'] } });
    await savePosition(c.id, fen);
    expect((await db.stings.get(c.id))!.root!.comments).toEqual(['kept']);
    await savePosition(c.id, fen.replace(' w ', ' b '));
    s = (await db.stings.get(c.id))!;
    expect([s.root!.comments, s.root!.ply]).toEqual([[], 7]);
    await savePosition(c.id, fen, {}, true);
    expect((await db.stings.get(c.id))!.status).toBe('progress');
  });

  const FEN = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const reading = { quad: [[0, 0], [8, 0], [8, 8], [0, 8]] as [number, number][], width: 10, height: 20, unsure: ['e4'], turnFromHighlight: true, found: 0.9 };
  const reader: Reader = async (f) =>
    (f as File).name === 'none.png' ? undefined
      : { board: { blob: new Blob(['board']), width: 8, height: 8 }, fen: (f as File).name === 'odd.png' ? undefined : FEN, orientation: 'white', reading };

  it('reads each screenshot on upload: board crop, position, and the original kept until confirmed', async () => {
    const res = await addScreenshots([file('a.png'), file('odd.png'), file('none.png')], fakeCompress, undefined, reader);
    expect(res).toEqual({ added: 3, read: 1, failed: [] });
    const [a, odd, none] = await db.stings.orderBy('createdAt').toArray();
    expect([a.status, a.fen, a.cropped, a.root?.fen, a.reading?.unsure, !!a.fullShotId]).toEqual(['inbox', FEN, true, FEN, ['e4'], true]);
    expect((await db.shots.get(a.shotId!))?.width).toBe(8); // the board
    expect((await db.shots.get(a.fullShotId!))?.width).toBe(10); // the whole screenshot
    // Found the board but the pieces didn't make a legal position: cropped, set up by hand.
    expect([odd.fen, odd.cropped, !!odd.fullShotId]).toEqual([undefined, true, true]);
    // No board found: just the screenshot, to crop by hand.
    expect([none.fen, none.cropped, none.fullShotId]).toEqual([undefined, undefined, undefined]);
    expect(await db.shots.count()).toBe(5);

    await confirmPosition(a.id);
    const c = (await db.stings.get(a.id))!;
    expect([c.confirmed, c.reading, c.fullShotId, c.status]).toEqual([true, undefined, undefined, 'inbox']);
    expect(await db.shots.count()).toBe(4);

    await makePuzzle(odd.id);
    expect((await db.stings.get(odd.id))!.status).toBe('progress');
    await deleteSting(none.id);
    expect(await db.shots.count()).toBe(2);
  });

  it('suggests a puzzle rating from the players and the solution length', () => {
    const node = (tag?: 'best', child?: object) => ({ id: 'x', ply: 1, san: 'Rd8+', uci: '', fen: '', key: '', comments: [], startingComments: [], nags: [], shapes: [], children: child ? [child] : [], tag });
    const root = { id: 'root' as const, ply: 0, fen: FEN, comments: [], shapes: [], children: [node('best', node(undefined, node()))] };
    expect(suggestRating({})).toBeUndefined();
    expect(suggestRating({ root: root as never })).toBe(1575); // 3 plies = 2 moves
    expect(suggestRating({ root: root as never, source: { whiteRating: 2000, blackRating: 2100 }, foundInGame: 'no' })).toBe(2275);
  });
});
