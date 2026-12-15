import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import type { Sting, StingSource, SourceKind } from '../lib/model';
import { SOURCE_KINDS, TIME_CONTROLS, suggestRating } from '../lib/stings';

const num = (v: string) => {
  const n = Math.round(Number(v));
  return v.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * The puzzle's details, all optional and saved as you go: the players and their ratings (FIDE
 * classical scale, actual or estimated), the time control, whether the solution was found in the
 * game, and your preliminary rating for the puzzle.
 */
export function StingDetails({ card }: { card: Sting }) {
  const [src, setSrc] = useState<StingSource>(card.source ?? {});
  const [rating, setRating] = useState(card.rating ? String(card.rating) : '');
  useEffect(() => { setSrc(card.source ?? {}); setRating(card.rating ? String(card.rating) : ''); }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (patch: Partial<Sting>) => void db.stings.update(card.id, { ...patch, updatedAt: Date.now() });
  const saveSrc = (next: StingSource) => {
    setSrc(next);
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== '')) as StingSource;
    save({ source: clean });
  };
  const set = (patch: Partial<StingSource>) => setSrc((s) => ({ ...s, ...patch }));
  const blur = () => saveSrc(src);
  const suggested = suggestRating(card);

  return (
    <details className="source-box" open={card.status !== 'inbox'}>
      <summary>Puzzle details</summary>
      <div className="stack">
        <div className="detail-grid">
          <label className="field"><span>White</span><input value={src.white ?? ''} onChange={(e) => set({ white: e.target.value })} onBlur={blur} /></label>
          <label className="field"><span>Rating</span><input inputMode="numeric" value={src.whiteRating ?? ''} placeholder="FIDE classical"
            onChange={(e) => set({ whiteRating: num(e.target.value) })} onBlur={blur} /></label>
          <label className="field"><span>Black</span><input value={src.black ?? ''} onChange={(e) => set({ black: e.target.value })} onBlur={blur} /></label>
          <label className="field"><span>Rating</span><input inputMode="numeric" value={src.blackRating ?? ''} placeholder="FIDE classical"
            onChange={(e) => set({ blackRating: num(e.target.value) })} onBlur={blur} /></label>
        </div>
        <p className="muted small">Ratings are on the FIDE classical scale: an estimate is fine for online players.</p>
        <div className="chips" role="radiogroup" aria-label="Where it's from">
          {SOURCE_KINDS.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={src.kind === k.id} className={`chip${src.kind === k.id ? ' on' : ''}`}
              onClick={() => saveSrc({ ...src, kind: src.kind === k.id ? undefined : (k.id as SourceKind) })}>{k.label}</button>
          ))}
        </div>
        <div className="chips" role="radiogroup" aria-label="Time control">
          {TIME_CONTROLS.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={src.timeControl === t} className={`chip${src.timeControl === t ? ' on' : ''}`}
              onClick={() => saveSrc({ ...src, timeControl: src.timeControl === t ? undefined : t })}>{t}</button>
          ))}
        </div>
        <div className="row">
          <span className="small">Solution found in the game?</span>
          <div className="segmented small-seg" role="radiogroup" aria-label="Solution found in the game">
            {(['yes', 'no'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={card.foundInGame === v} className={card.foundInGame === v ? 'on' : ''}
                onClick={() => save({ foundInGame: card.foundInGame === v ? undefined : v })}>{v === 'yes' ? 'Yes' : 'No'}</button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Puzzle rating (preliminary)</span>
          <input inputMode="numeric" value={rating} placeholder={suggested ? `Suggested ${suggested}` : 'e.g. 1800'}
            onChange={(e) => setRating(e.target.value)} onBlur={() => save({ rating: num(rating) })} />
        </label>
        {suggested && !card.rating && (
          <button type="button" className="link-btn small" onClick={() => { setRating(String(suggested)); save({ rating: suggested }); }}>
            Use the suggested {suggested}
          </button>
        )}
        <label className="field"><span>Event, video or book</span><input value={src.event ?? ''} onChange={(e) => set({ event: e.target.value })} onBlur={blur} /></label>
        <label className="field"><span>Notes</span><input value={src.note ?? ''} onChange={(e) => set({ note: e.target.value })} onBlur={blur} /></label>
      </div>
    </details>
  );
}
