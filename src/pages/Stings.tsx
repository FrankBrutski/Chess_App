import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { navigate } from '../router';
import { StingMark } from '../components/HexMark';
import { ShotImage } from '../components/ShotImage';
import { addScreenshots, deleteSting, readStored, STATUS_LABEL, STATUS_TITLE } from '../lib/stings';
import type { StingStatus } from '../lib/model';
import { getStingsNewestFirst, setStingsNewestFirst } from '../lib/prefs';
import { useDrillCount } from './StingDrill';

const TABS: StingStatus[] = ['inbox', 'progress', 'ready'];

/** Read screenshots with the on-device reader (loaded on first use). */
const reader = (f: Blob) => import('../lib/autoRead').then((m) => m.autoRead(f));

/**
 * Puzzles home. Add screenshots: each board is found and read on the phone and lands in Stored
 * positions to complete. Make puzzle is where you build the solution; Finished puzzles are trained.
 */
export function StingsPage({ tab: tabParam }: { tab?: string }) {
  const tab: StingStatus = TABS.includes(tabParam as StingStatus) ? (tabParam as StingStatus) : 'inbox';
  const [newestFirst, setNewestFirstState] = useState(getStingsNewestFirst);
  const setNewestFirst = (on: boolean) => { setNewestFirstState(on); setStingsNewestFirst(on); };
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<{ done: number; total: number }>();
  const [note, setNote] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const drill = useDrillCount();

  const counts = useLiveQuery(async () => {
    const all = await db.stings.orderBy('status').keys();
    const c: Record<StingStatus, number> = { inbox: 0, progress: 0, ready: 0 };
    for (const k of all as StingStatus[]) c[k]++;
    return c;
  }, []);
  const cards = useLiveQuery(async () => {
    const list = await db.stings.where('status').equals(tab).sortBy('createdAt');
    return newestFirst ? list.reverse() : list;
  }, [tab, newestFirst]);

  const onFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])];
    if (!list.length) return;
    setNote(undefined);
    setBusy({ done: 0, total: list.length });
    const res = await addScreenshots(list, undefined, (done) => setBusy({ done, total: list.length }), reader);
    setBusy(undefined);
    if (fileRef.current) fileRef.current.value = '';
    const missed = res.added - res.read;
    setNote(
      `Added ${res.added} screenshot${res.added === 1 ? '' : 's'}: read ${res.read === res.added ? 'every' : res.read} position${res.read === 1 ? '' : 's'}` +
        (missed ? `, ${missed} to set up by hand` : '') + '. Check each one against its screenshot.' +
        (res.failed.length ? ` Couldn't open ${res.failed.length}: ${res.failed.slice(0, 3).join(', ')}${res.failed.length > 3 ? '…' : ''}.` : ''),
    );
    if (tab !== 'inbox') navigate('/stings');
  };

  // Cards from before reading on upload (or where no board was found): offer to read them now.
  const unread = useLiveQuery(async () => (await db.stings.where('status').equals('inbox').toArray()).filter((c) => !c.fen && !c.cropped).map((c) => c.id), []);
  const readOld = async () => {
    if (!unread?.length) return;
    setNote(undefined);
    setBusy({ done: 0, total: unread.length });
    const n = await readStored(unread, reader, (done) => setBusy({ done, total: unread.length }));
    setBusy(undefined);
    setNote(`Read ${n} of ${unread.length}. Check each one against its screenshot.`);
  };

  return (
    <div className="page">
      <header className="page-header">
        <h1 className="brand"><StingMark /> Puzzles</h1>
      </header>

      {(counts?.ready ?? 0) > 0 && (
        <button type="button" className="primary wide drill-cta" onClick={() => navigate('/stings/drill')}>
          {drill ? `Train puzzles · ${drill} due` : 'Train puzzles · nothing due'}
        </button>
      )}
      <label className={`primary-file${busy ? ' busy' : ''}${(counts?.ready ?? 0) > 0 ? ' secondary' : ''}`}>
        <input ref={fileRef} type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => void onFiles(e.target.files)} />
        {busy ? `Reading ${busy.done} of ${busy.total}…` : 'Add screenshots'}
      </label>
      {!busy && tab === 'inbox' && (unread?.length ?? 0) > 0 && (
        <button type="button" className="wide" onClick={() => void readOld()}>
          Read {unread!.length} screenshot{unread!.length === 1 ? '' : 's'} not read yet
        </button>
      )}
      {note && <p className="muted small center">{note}</p>}

      <div className="segmented" role="tablist" aria-label="Card status">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? 'on' : undefined}
            onClick={() => navigate(t === 'inbox' ? '/stings' : `/stings/${t}`)}
          >
            {STATUS_LABEL[t]}{counts ? ` ${counts[t]}` : ''}
          </button>
        ))}
      </div>

      {cards && cards.length > 1 && (
        <div className="row list-tools">
          <button type="button" className="link-btn" onClick={() => setNewestFirst(!newestFirst)}>
            {newestFirst ? 'Newest first' : 'Oldest first'}
          </button>
          <button type="button" className="link-btn" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Delete…'}</button>
        </div>
      )}

      <h2 className="list-title">{STATUS_TITLE[tab]}</h2>

      {cards?.length === 0 && (
        <div className="empty">
          {tab === 'inbox' ? (
            <>
              <p>No stored positions yet.</p>
              <p className="muted">
                Tap Add screenshots and pick as many as you like from Photos. The app finds each board, reads the
                pieces and saves the position here. Only the images you pick are read, on this phone.
              </p>
            </>
          ) : tab === 'progress' ? (
            <p className="muted">Positions you're turning into puzzles wait here while you add the solution and notes.</p>
          ) : (
            <p className="muted">Finished puzzles with a best line land here, ready to train.</p>
          )}
        </div>
      )}

      <ul className="shot-grid">
        {cards?.map((c) => (
          <li key={c.id}>
            <button type="button" className="shot-card" onClick={() => !editing && navigate(`/sting/${c.id}`)} aria-label={c.title ?? 'Open card'}>
              <ShotImage shotId={c.shotId} className="shot-thumb" />
              {c.status === 'inbox' && (!c.fen ? <span className="shot-badge todo">Set up</span> : !c.confirmed ? <span className="shot-badge check">Check</span> : null)}
              {c.title && <span className="shot-title">{c.title}</span>}
            </button>
            {editing && (
              <button type="button" className="shot-delete" onClick={() => void deleteSting(c.id)} aria-label="Delete this card">✕</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
