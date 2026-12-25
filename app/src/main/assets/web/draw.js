/* Languages: different ways of drawing the same code. Each one puts its ink on the middle of every dark cell,
   which is the only place a reader looks, so one reader understands them all. A language changes how a code
   looks, never who can open it: that is the dialectic's job. */
(function (root) {
'use strict';
const Q = 4; // white margin, in cells
/* id, name, how the corner and alignment marks are drawn: as they come, solid squares, or rings */
const LANGS = [['squares', 'Squares', 'same'], ['dots', 'Dots', 'rings'], ['diamonds', 'Diamonds', 'solid'], ['blobs', 'Blobs', 'same']];
const MIN = 4; // below this many pixels a cell, every language is drawn as squares
const sets = new Map();
/* a stamp is one cell's ink: for each pixel row, where it starts and stops */
function stamps(lang, s) {
  const key = lang + s; if (sets.has(key)) return sets.get(key);
  const h = s / 2, row = f => { const a = new Int16Array(s * 2); for (let y = 0; y < s; y++) { const [l, r] = f(y + 0.5 - h, y); a[y * 2] = Math.max(0, Math.ceil(h + l - 0.5)); a[y * 2 + 1] = Math.min(s, Math.floor(h + r - 0.5) + 1); } return a; };
  const arc = c => Math.sqrt(Math.max(0, h * h - c * c)), full = row(() => [-h, h]); let list;
  if (lang === 'dots') list = [row(c => [-arc(c), arc(c)])];
  else if (lang === 'diamonds') list = [row(c => { const w = Math.min(h, 0.55 * s - Math.abs(c)); return [-w, w]; })];
  else if (lang === 'blobs') list = Array.from({ length: 16 }, (_, r) => row((c, y) => { const top = y < h, L = r & (top ? 1 : 4), R = r & (top ? 2 : 8); return [L ? -arc(c) : -h, R ? arc(c) : h]; })); // a corner is rounded when nothing touches it
  else list = [full];
  const out = { list, full }; sets.set(key, out); return out;
}
let buf = null;
/* list: the codes' cells, three to a place when col. Returns one byte a pixel: bit 0, 1, 2 set where red, green, blue is dark */
function raster(list, n, cols, rows, col, s, lang) {
  const C = root.Codec, style = LANGS.find(l => l[0] === lang)?.[2] || 'same', W = (cols * (n + Q) + Q) * s, H = (rows * (n + Q) + Q) * s, { kind, marks } = C.fixed((n - 17) / 4), st = stamps(lang, s);
  if (!buf || buf.length !== W * H) buf = new Uint8Array(W * H); else buf.fill(0); const px = buf;
  list.forEach((m, i) => {
    const cell = col ? Math.floor(i / 3) : i, bit = col ? 1 << (i % 3) : 1, x0 = (Q + (cell % cols) * (n + Q)) * s, y0 = (Q + Math.floor(cell / cols) * (n + Q)) * s;
    for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) {
      if (!m[k]) continue; let a = st.list[0];
      if (kind[k] && style !== 'same') { if (style === 'rings') continue; a = st.full; }
      else if (lang === 'blobs') { const u = y > 0 && m[k - n], d = y < n - 1 && m[k + n], l = x > 0 && m[k - 1], r = x < n - 1 && m[k + 1]; a = st.list[(!u && !l ? 1 : 0) | (!u && !r ? 2 : 0) | (!d && !l ? 4 : 0) | (!d && !r ? 8 : 0)]; }
      for (let j = 0, o = (y0 + y * s) * W + x0 + x * s; j < s; j++, o += W) for (let p = o + a[j * 2], e = o + a[j * 2 + 1]; p < e; p++) px[p] |= bit;
    }
    if (style === 'rings' && (!col || i % 3 === 0)) for (const [mx, my, type] of marks) { // drawn once, in every colour at the same time
      const R = type === 1 ? 3.5 : 2.5, cx = x0 + (mx + 0.5) * s, cy = y0 + (my + 0.5) * s, all = col ? 7 : 1, r3 = (R * s) ** 2, r2 = ((R - 1) * s) ** 2, r1 = ((R - 2) * s) ** 2;
      for (let y = Math.floor(cy - R * s); y < cy + R * s; y++) for (let x = Math.floor(cx - R * s); x < cx + R * s; x++) { const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2; if (d <= r1 || (d > r2 && d <= r3)) px[y * W + x] |= all; }
    }
  });
  return { w: W, h: H, px };
}
root.Draw = { LANGS, MIN, raster, usable: (lang, s) => lang !== 'squares' && s >= MIN && LANGS.some(l => l[0] === lang) };
})(typeof self !== 'undefined' ? self : globalThis);
