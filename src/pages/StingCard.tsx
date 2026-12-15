import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { navigate } from '../router';
import { ShotImage } from '../components/ShotImage';
import { CropBoard } from '../components/CropBoard';
import { StingSetup } from '../components/StingSetup';
import { StingExplorer } from '../components/StingExplorer';
import { StingDetails } from '../components/StingDetails';
import { FoundPicture } from '../components/FoundPicture';
import { Board } from '../components/Board';
import { confirmPosition, deleteSting, makePuzzle, saveCrop, SOURCE_KINDS, STATUS_TITLE } from '../lib/stings';
import { turnOf } from '../lib/fen';
import { getStingsNewestFirst } from '../lib/prefs';
import type { Sting } from '../lib/model';

/**
 * One puzzle card. A stored position shows the screenshot with the board it found outlined, next to
 * the position it read: confirm it, fix it, or go on to Make puzzle. A screenshot it couldn't read
 * goes: crop the board → set up the position. In Make puzzle and Finished, the card is explored and
 * its solution built in the reader.
 */
export function StingCard({ id }: { id: string }) {
  const card = useLiveQuery(() => db.stings.get(id), [id]);
  const shot = useLiveQuery(() => (card?.shotId ? db.shots.get(card.shotId) : undefined), [card?.shotId]);
  // The queue to step through: the list you came from, in the same order.
  // It stays the same list while you step through it, even after a card moves on to In progress.
  const [queueStatus, setQueueStatus] = useState<Sting['status']>();
  useEffect(() => { if (card && !queueStatus) setQueueStatus(card.status); }, [card, queueStatus]);
  const status = queueStatus ?? card?.status;
  const listed = useLiveQuery(async () => (status ? db.stings.where('status').equals(status).sortBy('createdAt') : []), [status]);
  const queue = useMemo(() => {
    if (!listed || !card) return listed;
    const list = listed.some((c) => c.id === card.id) ? listed : [...listed, card].sort((a, b) => a.createdAt - b.createdAt);
    return getStingsNewestFirst() ? [...list].reverse() : list;
  }, [listed, card]);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const stepOf = (c: Sting) => (!c.cropped && c.status === 'inbox' ? 'crop' : !c.fen || editing ? 'setup' : c.status === 'inbox' ? 'check' : 'view');
  const stepKey = `${id}|${card ? stepOf(card) : ''}`;
  // Each step (and each card) starts at the top of the page.
  useEffect(() => { window.scrollTo(0, 0); }, [stepKey]);

  if (card === undefined) return <div className="page" />;
  if (!card) return <div className="page"><p>Card not found.</p><button type="button" onClick={() => navigate('/stings')}>Back to Puzzles</button></div>;

  const back = (status ?? card.status) === 'inbox' ? '/stings' : `/stings/${status ?? card.status}`;
  const i = queue?.findIndex((c) => c.id === card.id) ?? -1;
  const prev = i > 0 ? queue![i - 1] : undefined;
  const next = queue && i >= 0 && i < queue.length - 1 ? queue[i + 1] : undefined;
  const step = stepOf(card);
  const orientation = card.orientation ?? (card.fen ? turnOf(card.fen) : 'white');
  const unsureShapes = (card.reading?.unsure ?? []).slice(0, 6).map((sq) => ({ color: 'yellow' as const, orig: sq }));
  const who = card.fen?.split(' ')[1] === 'b' ? 'Black' : 'White';
  const kind = SOURCE_KINDS.find((k) => k.id === card.source?.kind)?.label;
  const src = card.source;

  return (
    <div className={`page${step === 'view' ? ' with-toolbar' : ''}`}>
      <header className="page-header">
        <button type="button" className="icon-btn" onClick={() => navigate(back)} aria-label="Back to Puzzles">‹</button>
        <h1>{card.title ?? (step === 'crop' ? 'Crop the board' : step === 'setup' ? 'Set up the position' : step === 'check' ? (card.confirmed ? 'Stored position' : 'Check the position') : STATUS_TITLE[card.status])}</h1>
        <span className="muted small">{queue && i >= 0 ? `${i + 1}/${queue.length}` : ''}</span>
      </header>

      {step === 'crop' && (shot ? <CropBoard key={shot.id} blob={shot.blob} onDone={(img) => saveCrop(card.id, img)} /> : <ShotImage shotId={card.shotId} className="shot-full" />)}

      {step === 'setup' && <StingSetup key={card.id} card={card} onSaved={() => setEditing(false)} />}

      {step === 'check' && card.fen && (
        <div className="stack">
          {card.fullShotId && card.reading ? (
            <FoundPicture shotId={card.fullShotId} reading={card.reading} />
          ) : (
            card.shotId && <ShotImage shotId={card.shotId} className="setup-shot" alt="The board from the screenshot" />
          )}
          <div className="read-board">
            <Board fen={card.fen} orientation={orientation} shapes={card.confirmed ? [] : unsureShapes} />
          </div>
          {!card.confirmed && card.reading && (
            <>
              <p className="read-note">
                Read from your screenshot. Compare the two boards; the outline shows where it found the board.
                {card.reading.unsure.length > 0 && <> Least sure about {card.reading.unsure.slice(0, 6).join(', ')} (circled).</>}
              </p>
              <p className="read-note">
                {who} to move{card.reading.turnFromHighlight ? ', from the highlighted last move.' : ' is a guess: change it with Fix position if needed.'}
              </p>
              {card.reading.cutOff && <p className="read-note warn">Part of the board was outside the screenshot: check the edge squares.</p>}
              {card.reading.found < 0.4 && <p className="read-note warn">It wasn't sure this is the board. Check the outline.</p>}
            </>
          )}
          <div className="row">
            {!card.confirmed && <button type="button" className="wide" onClick={() => void confirmPosition(card.id)}>Position is right</button>}
            <button type="button" className="wide" onClick={() => setEditing(true)}>Fix position</button>
          </div>
          <button type="button" className="primary wide" onClick={() => void makePuzzle(card.id)}>Make puzzle</button>
          <p className="muted small">
            {card.confirmed
              ? 'Saved. Make puzzle when you want to add the solution.'
              : 'The original screenshot is kept until you confirm the position (Position is right, Fix position or Make puzzle); after that only the board is kept.'}
          </p>
          <StingDetails card={card} />
        </div>
      )}

      {step === 'view' && card.root && (
        <>
          {(kind || src?.timeControl || src?.white || src?.event || src?.date) && (
            <p className="muted small center">
              {[kind, src?.timeControl, src?.platform, src?.white && src?.black ? `${src.white} – ${src.black}` : src?.white || src?.black, src?.event, src?.date, src?.note].filter(Boolean).join(' · ')}
            </p>
          )}
          <StingExplorer key={card.id} card={card} />
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" onClick={() => setEditing(true)}>Edit position</button>
          </div>
          <StingDetails card={card} />
          {card.shotId && <ShotImage shotId={card.shotId} className="setup-shot" alt="Board from the screenshot" />}
        </>
      )}

      <div className="row" style={{ marginTop: 16 }}>
        <button type="button" className="wide" disabled={!prev} onClick={() => prev && navigate(`/sting/${prev.id}`)}>‹ Previous</button>
        <button type="button" className="wide" disabled={!next} onClick={() => next && navigate(`/sting/${next.id}`)}>{step === 'crop' ? 'Skip ›' : 'Next ›'}</button>
      </div>
      <div className="stack" style={{ marginTop: 24 }}>
        {!confirming ? (
          <button type="button" className="danger-link" onClick={() => setConfirming(true)}>Delete this puzzle</button>
        ) : (
          <div className="confirm">
            <span>Delete this puzzle and its screenshot from this phone?</span>
            <button
              type="button"
              className="danger"
              onClick={async () => {
                await deleteSting(card.id);
                navigate(next ? `/sting/${next.id}` : prev ? `/sting/${prev.id}` : back);
              }}
            >
              Delete
            </button>
            <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
