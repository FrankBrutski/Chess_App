import { boardImage, readPicture } from './readShot';
import { normalizeFen } from './positions';
import { setupFenOf } from '../components/PositionSetup';
import type { AutoRead } from './stings';

/** Below this the "board" is more likely something else (a photo, a page of text): keep the screenshot as it is. */
const MIN_FOUND = 0.15;

/**
 * Read one screenshot on the phone: find the board, cut it out straightened, read the pieces, and
 * make a legal position of them when it can. Side to move comes from the highlighted last move
 * when there is one; otherwise it is a guess (the side at the bottom) that you can change.
 */
export async function autoRead(file: Blob): Promise<AutoRead | undefined> {
  const img = await createImageBitmap(file);
  try {
    const r = await readPicture(img);
    if (!r || r.found < MIN_FOUND) return undefined;
    const board = await boardImage(img, r.quad);
    let fen: string | undefined;
    let turn = r.turn;
    for (const t of r.turnFromHighlight ? [turn] : [turn, turn === 'w' ? 'b' : 'w'] as const) {
      const n = normalizeFen(setupFenOf(r.board, t));
      if ('fen' in n) { fen = n.fen; turn = t; break; }
    }
    return {
      board,
      fen,
      orientation: r.orientation,
      reading: {
        quad: r.quad.map(([x, y]) => [Math.round(x), Math.round(y)]),
        width: img.width,
        height: img.height,
        unsure: r.unsure,
        turnFromHighlight: r.turnFromHighlight && turn === r.turn,
        found: Math.round(r.found * 100) / 100,
        cutOff: r.cutOff || undefined,
      },
    };
  } finally {
    img.close?.();
  }
}
