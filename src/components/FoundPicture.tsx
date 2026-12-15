import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import { apply, unitToQuad, type Quad } from '../lib/grid';
import type { StingReading } from '../lib/model';

/** The original screenshot with the board the app found outlined on it (and its 8×8 grid). */
export function FoundPicture({ shotId, reading }: { shotId: string; reading: StingReading }) {
  const shot = useLiveQuery(() => db.shots.get(shotId), [shotId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!shot) return;
    const u = URL.createObjectURL(shot.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [shot]);
  if (!shot || !url) return <div className="found-pic shot-empty" style={{ aspectRatio: '3 / 4' }} />;
  // The stored copy is smaller than the original the corners were found in.
  const k = shot.width / (reading.width || shot.width);
  const q = reading.quad.map(([x, y]) => [x * k, y * k]) as Quad;
  const m = unitToQuad(q);
  const lines: [number, number, number, number][] = [];
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    const a = apply(m, t, 0), b = apply(m, t, 1), c = apply(m, 0, t), d = apply(m, 1, t);
    lines.push([a[0], a[1], b[0], b[1]], [c[0], c[1], d[0], d[1]]);
  }
  return (
    <div className="found-pic">
      <img src={url} alt="Your screenshot, with the board it found outlined" />
      <svg viewBox={`0 0 ${shot.width} ${shot.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <polygon points={q.map((p) => p.join(',')).join(' ')} />
        {lines.map((l, i) => <line key={i} x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} />)}
      </svg>
    </div>
  );
}
