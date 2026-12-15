// Render random boards with many piece sets / themes, extract features with the app's own code.
// usage: node gen.cjs out.bin sets(comma) boards seed [keepEmpty]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const R = __dirname; // sets/ and rec.js live here
const [out, setsArg, nBoards, seedArg, keepEmptyArg] = process.argv.slice(2);
const sets = setsArg.split(',');
const keepEmpty = Number(keepEmptyArg ?? 0.25);
let seed = Number(seedArg) || 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const PIECES = ['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p'];
const file = (p) => (p === p.toUpperCase() ? 'w' : 'b') + p.toUpperCase();
const svgs = {};
for (const s of sets) {
  svgs[s] = {};
  for (const p of PIECES) {
    const t = fs.readFileSync(path.join(R, 'sets', s, file(p) + '.svg'));
    svgs[s][p] = 'data:image/svg+xml;base64,' + t.toString('base64');
  }
}
const THEMES = [
  ['#f0d9b5', '#b58863'], ['#dee3e6', '#8ca2ad'], ['#ffffdd', '#86a666'], ['#9f90b0', '#7d4a8d'],
  ['#eeeed2', '#769656'], ['#edd6b0', '#b88762'], ['#ececec', '#c1c18e'], ['#97b2c7', '#546f82'],
  ['#e8e8e8', '#7d8796'], ['#f5efe1', '#c9a26b'], ['#e0c391', '#a2703d'], ['#d9e4e8', '#7b9eb0'],
  ['#ebecd0', '#779556'], ['#f0f1f0', '#8476ba'], ['#c8c8c8', '#5a5a5a'], ['#fce4b2', '#d08b18'],
  ['#e9edcc', '#5d9948'], ['#f2e6d0', '#966f48'], ['#ecddb7', '#d29a44'], // last: Apiary's own board
];
const HL = ['rgba(155,199,0,0.41)', 'rgba(255,255,51,0.5)', 'rgba(20,85,30,0.5)', 'rgba(246,246,105,0.8)', 'rgba(130,151,105,0.6)'];

function randomPosition() {
  const board = Array(64).fill('');
  const r = rnd();
  const n = r < 0.15 ? 32 : 3 + Math.floor(rnd() * 26);
  if (r < 0.15) {
    const start = 'rnbqkbnrpppppppp' + ''.padEnd(32, '.') + 'PPPPPPPPRNBQKBNR';
    for (let i = 0; i < 64; i++) board[i] = start[i] === '.' ? '' : start[i];
    if (rnd() < 0.5) board.reverse();
    return board;
  }
  const free = () => { let i; do i = Math.floor(rnd() * 64); while (board[i]); return i; };
  board[free()] = 'K';
  board[free()] = 'k';
  const bag = ['Q', 'R', 'R', 'B', 'B', 'N', 'N', 'P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'];
  for (let k = 2; k < n; k++) {
    let p = pick(bag);
    if (rnd() < 0.5) p = p.toLowerCase();
    let i, tries = 0;
    do { i = free(); tries++; } while ((p === 'P' || p === 'p') && (i < 8 || i >= 56) && tries < 50);
    board[i] = p;
  }
  return board;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.setContent('<html><body style="margin:0;background:#333"></body></html>');
  await page.addScriptTag({ path: path.join(R, 'rec.js') });
  const fd = fs.openSync(out, 'w');
  let count = 0;
  for (let b = 0; b < Number(nBoards); b++) {
    const set = sets[b % sets.length];
    const pos = randomPosition();
    const [light, dark] = process.env.APIARY && rnd() < 0.7 ? THEMES[THEMES.length - 1] : pick(THEMES);
    const size = 200 + Math.floor(rnd() * 500);
    const scale = 0.82 + rnd() * 0.18;
    const coords = rnd() < 0.6;
    const hl = rnd() < 0.5 ? [Math.floor(rnd() * 64), Math.floor(rnd() * 64)] : [];
    const hlc = pick(HL);
    const check = rnd() < 0.08;
    const jpegQ = 0.5 + rnd() * 0.45;
    const off = [(rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.03];
    const border = rnd() < 0.3 ? Math.floor(rnd() * 12) : 0;
    const texture = rnd() < 0.2;
    const ex = Array.from({ length: 64 }, rnd); // extra randomness for overlays
    const res = await page.evaluate(async (o) => {
      const { pos, light, dark, size, scale, coords, hl, hlc, check, jpegQ, off, border, svgs, texture, ex } = o; let ei = 0; const X = () => ex[ei++ % ex.length];
      const W = size + 2 * border;
      const c = document.createElement('canvas');
      c.width = W; c.height = W;
      const g = c.getContext('2d');
      g.fillStyle = '#3a2a1a'; g.fillRect(0, 0, W, W);
      const sq = size / 8;
      const imgs = {};
      await Promise.all(Object.entries(svgs).map(([k, u]) => new Promise((res) => { const im = new Image(); im.onload = () => { imgs[k] = im; res(); }; im.onerror = res; im.src = u; })));
      for (let i = 0; i < 64; i++) {
        const r = i >> 3, f = i & 7;
        const x = border + f * sq, y = border + r * sq;
        g.fillStyle = (r + f) % 2 ? dark : light;
        g.fillRect(x, y, sq + 0.5, sq + 0.5);
        if (texture) {
          for (let t = 0; t < 6; t++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.04)`; g.fillRect(x, y + Math.random() * sq, sq, 1 + Math.random() * 3); }
        }
        if (hl.includes(i)) { g.fillStyle = hlc; g.fillRect(x, y, sq + 0.5, sq + 0.5); }
        if (coords) {
          g.font = `${Math.round(sq * 0.2)}px sans-serif`;
          g.fillStyle = (r + f) % 2 ? light : dark;
          if (f === 0) { g.textBaseline = 'top'; g.textAlign = 'left'; g.fillText(String(8 - r), x + sq * 0.05, y + sq * 0.04); }
          if (r === 7) { g.textBaseline = 'bottom'; g.textAlign = 'right'; g.fillText('abcdefgh'[f], x + sq * 0.96, y + sq * 0.98); }
        }
        const p = pos[i];
        if (p) {
          if (check && (p === 'K' || p === 'k')) {
            const gr = g.createRadialGradient(x + sq / 2, y + sq / 2, 0, x + sq / 2, y + sq / 2, sq * 0.7);
            gr.addColorStop(0, 'rgba(255,0,0,1)'); gr.addColorStop(0.25, 'rgba(231,0,0,1)'); gr.addColorStop(0.9, 'rgba(169,0,0,0)');
            g.fillStyle = gr; g.fillRect(x, y, sq, sq);
          }
          const s = sq * scale;
          if (imgs[p]) g.drawImage(imgs[p], x + (sq - s) / 2, y + (sq - s) * 0.6, s, s);
        }
      }

      // ---- overlays seen in real screenshots ----
      const ctr = (i) => [border + (i & 7) * sq + sq / 2, border + (i >> 3) * sq + sq / 2];
      // arrows (lichess / chess.com style), drawn over the pieces
      if (X() < 0.5) {
        const nA = 1 + Math.floor(X() * 3);
        for (let k = 0; k < nA; k++) {
          const a = Math.floor(X() * 64); let b2 = Math.floor(X() * 64); if (a === b2) b2 = (a + 9) % 64;
          const [x1, y1] = ctr(a); let [x2, y2] = ctr(b2);
          const col = ['21,120,27', '0,48,136', '136,32,32', '230,143,0', '255,170,0', '150,190,70', '120,140,180'][Math.floor(X() * 7)];
          const al = 0.45 + X() * 0.45; const lw = sq * (0.1 + X() * 0.15);
          const ang = Math.atan2(y2 - y1, x2 - x1); const hl2 = lw * 2.2;
          g.strokeStyle = `rgba(${col},${al})`; g.fillStyle = `rgba(${col},${al})`; g.lineWidth = lw; g.lineCap = 'butt';
          const lx = x2 - Math.cos(ang) * hl2, ly = y2 - Math.sin(ang) * hl2;
          if (X() < 0.3) { // knight-style L arrow
            g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y1); g.lineTo(x2, y2 - Math.sign(y2 - y1) * hl2); g.stroke();
            const a2 = Math.sign(y2 - y1) * Math.PI / 2; g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - Math.cos(a2) * hl2 + Math.sin(a2) * hl2 * 0.7, y2 - Math.sin(a2) * hl2 - Math.cos(a2) * hl2 * 0.7); g.lineTo(x2 - Math.cos(a2) * hl2 - Math.sin(a2) * hl2 * 0.7, y2 - Math.sin(a2) * hl2 + Math.cos(a2) * hl2 * 0.7); g.fill();
          } else {
            g.beginPath(); g.moveTo(x1, y1); g.lineTo(lx, ly); g.stroke();
            g.beginPath(); g.moveTo(x2, y2); g.lineTo(lx + Math.sin(ang) * hl2 * 0.7, ly - Math.cos(ang) * hl2 * 0.7); g.lineTo(lx - Math.sin(ang) * hl2 * 0.7, ly + Math.cos(ang) * hl2 * 0.7); g.fill();
          }
        }
      }
      // circles
      if (X() < 0.15) { const [cx2, cy2] = ctr(Math.floor(X() * 64)); g.strokeStyle = 'rgba(21,120,27,0.8)'; g.lineWidth = sq * 0.08; g.beginPath(); g.arc(cx2, cy2, sq * 0.44, 0, 7); g.stroke(); }
      // move-quality badges in a square's top-right corner
      if (X() < 0.35) {
        const nB = 1 + Math.floor(X() * 2);
        for (let k = 0; k < nB; k++) { const i = Math.floor(X() * 64); const x = border + (i & 7) * sq + sq * (0.72 + X() * 0.2), y = border + (i >> 3) * sq + sq * (0.0 + X() * 0.15);
          g.fillStyle = ['#e58f2a', '#ca3431', '#26c2a3', '#5c8bb0', '#81b64c', '#f7c631'][Math.floor(X() * 6)]; g.beginPath(); g.arc(x, y, sq * 0.17, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `bold ${Math.round(sq * 0.22)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(['?', '??', '!!', '✓', '✕', '!'][Math.floor(X() * 6)], x, y); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; }
      }
      // social video apps: a column of white outline icons with counts down one edge, a caption, an avatar
      if (X() < 0.25) {
        const right = X() < 0.75; const xc = right ? W - sq * (0.25 + X() * 0.5) : sq * (0.25 + X() * 0.5);
        const ic = sq * (0.3 + X() * 0.3); let yy = W * (0.1 + X() * 0.3);
        g.lineWidth = Math.max(1.5, ic * (0.1 + X() * 0.1)); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.fillStyle = 'rgba(255,255,255,0.95)';
        g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 3;
        for (let k = 0; k < 5 && yy < W; k++) {
          const kind = Math.floor(X() * 5); g.beginPath();
          if (kind === 0) { g.moveTo(xc, yy + ic * 0.8); g.bezierCurveTo(xc - ic * 1.2, yy, xc - ic * 0.4, yy - ic * 0.8, xc, yy - ic * 0.2); g.bezierCurveTo(xc + ic * 0.4, yy - ic * 0.8, xc + ic * 1.2, yy, xc, yy + ic * 0.8); }
          else if (kind === 1) g.arc(xc, yy, ic * 0.7, 0, 7);
          else if (kind === 2) { g.moveTo(xc - ic * 0.7, yy - ic * 0.3); g.lineTo(xc + ic * 0.5, yy - ic * 0.3); g.moveTo(xc + ic * 0.7, yy + ic * 0.3); g.lineTo(xc - ic * 0.5, yy + ic * 0.3); }
          else if (kind === 3) { g.moveTo(xc - ic * 0.7, yy); g.lineTo(xc + ic * 0.7, yy - ic * 0.6); g.lineTo(xc + ic * 0.1, yy + ic * 0.7); g.closePath(); }
          else { g.moveTo(xc - ic * 0.5, yy - ic * 0.7); g.lineTo(xc + ic * 0.5, yy - ic * 0.7); g.lineTo(xc + ic * 0.5, yy + ic * 0.7); g.lineTo(xc, yy + ic * 0.3); g.lineTo(xc - ic * 0.5, yy + ic * 0.7); g.closePath(); }
          g.stroke();
          if (X() < 0.7) { g.font = `${Math.round(ic * 0.7)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(String(Math.floor(X() * 3000)).replace(/(\d)(\d{3})$/, '$1,$2'), xc, yy + ic * 1.1); }
          yy += ic * (2.6 + X() * 1.2);
        }
        g.shadowBlur = 0; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      }
      if (X() < 0.15) {
        const yb = W - sq * (0.2 + X() * 0.9); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3; g.fillStyle = 'rgba(255,255,255,0.95)';
        g.font = `${X() < 0.3 ? 'bold ' : ''}${Math.round(sq * (0.2 + X() * 0.25))}px sans-serif`;
        if (X() < 0.6) { g.beginPath(); g.arc(sq * 0.4, yb, sq * 0.25, 0, 7); g.fillStyle = `hsl(${X() * 360},60%,55%)`; g.fill(); g.fillStyle = 'rgba(255,255,255,0.95)'; }
        g.fillText(['chessclips', 'Follow', 'brilliant move!!', 'RD1', 'mate in 3', 'puzzle of the day'][Math.floor(X() * 6)], sq * 0.75, yb + sq * 0.08);
        g.shadowBlur = 0;
      }
      // video player: dimmed frame, translucent round buttons, a scrubber bar
      if (X() < 0.15) { g.fillStyle = `rgba(0,0,0,${0.15 + X() * 0.35})`; g.fillRect(0, 0, W, W); }
      if (X() < 0.22) { const nb = 1 + Math.floor(X() * 2); for (let k = 0; k < nb; k++) { const cx2 = X() * W, cy2 = X() * W, rr = sq * (0.5 + X() * 0.9); g.fillStyle = `rgba(230,230,230,${0.25 + X() * 0.35})`; g.beginPath(); g.arc(cx2, cy2, rr, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,0.9)'; const icon = X(); if (icon < 0.4) { g.fillRect(cx2 - rr * 0.25, cy2 - rr * 0.4, rr * 0.18, rr * 0.8); g.fillRect(cx2 + rr * 0.08, cy2 - rr * 0.4, rr * 0.18, rr * 0.8); } else if (icon < 0.8) { g.beginPath(); g.moveTo(cx2 - rr * 0.25, cy2 - rr * 0.4); g.lineTo(cx2 + rr * 0.4, cy2); g.lineTo(cx2 - rr * 0.25, cy2 + rr * 0.4); g.closePath(); g.fill(); } else { g.lineWidth = rr * 0.08; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(cx2, cy2, rr * 0.45, -2.6, 2.2); g.stroke(); g.font = `${Math.round(rr * 0.45)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('10', cx2, cy2); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; } } }
      if (X() < 0.1) { const yb = X() * W; g.fillStyle = `rgba(200,200,200,${0.3 + X() * 0.4})`; g.fillRect(0, yb, W, sq * (0.3 + X() * 0.5)); }
      // photo of a screen: stripes (moire), colour cast, blur
      if (X() < 0.2) {
        const per = 3 + X() * 6, ang = X() * Math.PI, amp = 0.05 + X() * 0.12;
        const idata = g.getImageData(0, 0, W, W); const dd = idata.data; const ca = Math.cos(ang), sa = Math.sin(ang);
        const cast = [1 + (X() - 0.5) * 0.15, 1 + (X() - 0.5) * 0.15, 1 + (X() - 0.5) * 0.15];
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const f = 1 + amp * Math.sin((x * ca + y * sa) / per * 6.283); const ii = (y * W + x) * 4; dd[ii] *= f * cast[0]; dd[ii + 1] *= f * cast[1]; dd[ii + 2] *= f * cast[2]; }
        g.putImageData(idata, 0, 0);
      }
      if (X() < 0.2) { const t = document.createElement('canvas'); t.width = W; t.height = W; const tg = t.getContext('2d'); tg.filter = `blur(${(0.5 + X() * 1.5) * size / 400}px)`; tg.drawImage(c, 0, 0); g.clearRect(0, 0, W, W); g.drawImage(t, 0, 0); }
      // JPEG round trip, then the app's own crop-to-256 with a small misalignment.
      const url = c.toDataURL('image/jpeg', jpegQ);
      const im = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = url; });
      const cs = size * (1 + off[2]);
      const cx = border + off[0] * size, cy = border + off[1] * size;
      const d = document.createElement('canvas');
      d.width = 256; d.height = 256;
      const dg = d.getContext('2d', { willReadFrequently: true });
      dg.imageSmoothingQuality = 'high';
      dg.drawImage(im, cx, cy, cs, cs, 0, 0, 256, 256);
      const id = dg.getImageData(0, 0, 256, 256);
      const feats = [];
      for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
        const ft = Rec.squareFeatures(id, r, f).feat;
        feats.push(Array.from(ft, (v) => Math.max(0, Math.min(255, Math.round(v * 255)))));
      }
      return feats;
    }, { pos, light, dark, size, scale, coords, hl, hlc, check, jpegQ, off, border, svgs: svgs[set], texture, ex });
    const setIdx = sets.indexOf(set);
    for (let i = 0; i < 64; i++) {
      const label = pos[i] ? 1 + PIECES.indexOf(pos[i]) : 0;
      if (!label && rnd() > keepEmpty) continue;
      fs.writeSync(fd, Buffer.from([label, setIdx, ...res[i]]));
      count++;
    }
    if (b % 100 === 0) process.stderr.write(`${b} `);
  }
  fs.closeSync(fd);
  console.log(`\n${count} samples`);
  await browser.close();
})();
