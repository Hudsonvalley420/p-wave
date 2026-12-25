/* Languages: different ways of drawing the same code. Each one puts its ink on the middle of every dark cell,
   which is the only place a reader looks, so one reader understands them all. A language changes how a code
   looks, never who can open it: that is the dialectic's job. */
(function (root) {
'use strict';
const Q = 4; // white margin, in cells
/* id, name, how the corner and alignment marks are drawn (as they come, solid squares, or rings), and what to say about it */
const LANGS = [['squares', 'Squares', 'same', ''], ['dots', 'Dots', 'rings', ''], ['diamonds', 'Diamonds', 'solid', ''], ['blobs', 'Blobs', 'same', ''],
  ['abstract1', 'Abstract 1', 'rings', 'A slow wave: cells swell into squares and shrink into dots, in bands that drift across.'],
  ['abstract2', 'Abstract 2', 'solid', 'A weave: strokes that run across in some patches and down in others.'],
  ['abstract3', 'Abstract 3', 'rings', 'A whorl: leaf shapes that turn around the middle.']];
const MIN = 4; // below this many pixels a cell, every language is drawn as squares
const sets = new Map(), fields = new Map();
/* a stamp is one cell's ink: for each pixel row, where it starts and stops */
function stamps(lang, s) {
  const key = lang + s; if (sets.has(key)) return sets.get(key);
  const h = s / 2, row = f => { const a = new Int16Array(s * 2); for (let y = 0; y < s; y++) { const [l, r] = f(y + 0.5 - h, y); a[y * 2] = Math.max(0, Math.ceil(h + l - 0.5)); a[y * 2 + 1] = Math.min(s, Math.floor(h + r - 0.5) + 1); } return a; };
  const arc = c => Math.sqrt(Math.max(0, h * h - c * c)), full = row(() => [-h, h]), none = [1, -1];
  const corners = () => Array.from({ length: 16 }, (_, r) => row((c, y) => { const top = y < h, L = r & (top ? 1 : 4), R = r & (top ? 2 : 8); return [L ? -arc(c) : -h, R ? arc(c) : h]; })); // bit set: that corner is rounded
  const round = q => row(c => { const e = Math.abs(c) - (h - q); if (e <= 0) return [-h, h]; const w = h - q + Math.sqrt(Math.max(0, q * q - e * e)); return [-w, w]; }); // a square with corners of radius q
  const disc = r => row(c => { if (Math.abs(c) > r) return none; const w = Math.sqrt(r * r - c * c); return [-w, w]; });
  const leaf = flip => row(c => { const y = c + h, a = s - Math.sqrt(Math.max(0, s * s - y * y)), b = Math.sqrt(Math.max(0, s * s - (s - y) * (s - y))); return flip ? [s - b - h, s - a - h] : [a - h, b - h]; }); // a lens from one corner to the opposite one
  let list;
  if (lang === 'dots') list = [disc(h)];
  else if (lang === 'diamonds') list = [row(c => { const w = Math.min(h, 0.55 * s - Math.abs(c)); return [-w, w]; })];
  else if (lang === 'blobs' || lang === 'abstract2') list = corners();
  else if (lang === 'abstract1') list = [round(0), round(0.17 * s), round(0.34 * s), disc(h), disc(TIDE[0] * s), disc(TIDE[1] * s), disc(TIDE[2] * s)]; // from square to small dot
  else if (lang === 'abstract3') list = [leaf(false), leaf(true)];
  else list = [full];
  const out = { list, full }; sets.set(key, out); return out;
}
const TIDE = [0.47, 0.44, 0.41], WAVE = 30, SIN = Uint8Array.from({ length: 256 }, (_, i) => Math.round((0.5 + 0.5 * Math.sin(i / 256 * 2 * Math.PI)) * 6)); // dot sizes, cells per wave, and the wave itself as stamp numbers
/* which way each cell faces, for the languages with a pattern larger than one cell */
function field(lang, n) {
  const key = lang + n; if (fields.has(key)) return fields.get(key); const f = new Uint8Array(n * n), mid = (n - 1) / 2;
  for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++)
    f[k] = lang === 'abstract2' ? ((x / 7 | 0) + (y / 7 | 0)) & 1 : Math.floor(Math.atan2(y - mid, x - mid) / Math.PI * 3 + Math.hypot(x - mid, y - mid) / 9 + 64) & 1; // patches, or spiral arms
  fields.set(key, f); return f;
}
let buf = null;
/* list: the codes' cells, three to a place when col. t: 0 to 1, how far the wave has drifted.
   Returns one byte a pixel: bit 0, 1, 2 set where red, green, blue is dark */
function raster(list, n, cols, rows, col, s, lang, t = 0) {
  const C = root.Codec, style = LANGS.find(l => l[0] === lang)?.[2] || 'same', W = (cols * (n + Q) + Q) * s, H = (rows * (n + Q) + Q) * s, { kind, marks } = C.fixed((n - 17) / 4), st = stamps(lang, s);
  const f = lang === 'abstract2' || lang === 'abstract3' ? field(lang, n) : null, drift = Math.floor(t * 256);
  if (!buf || buf.length !== W * H) buf = new Uint8Array(W * H); else buf.fill(0); const px = buf;
  list.forEach((m, i) => {
    const cell = col ? Math.floor(i / 3) : i, bit = col ? 1 << (i % 3) : 1, cx0 = Q + (cell % cols) * (n + Q), cy0 = Q + Math.floor(cell / cols) * (n + Q), x0 = cx0 * s, y0 = cy0 * s;
    for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k++) {
      if (!m[k]) continue; let a = st.list[0];
      if (kind[k] && style !== 'same') { if (style === 'rings') continue; a = st.full; }
      else if (lang === 'blobs') { const u = y > 0 && m[k - n], d = y < n - 1 && m[k + n], l = x > 0 && m[k - 1], r = x < n - 1 && m[k + 1]; a = st.list[(!u && !l ? 1 : 0) | (!u && !r ? 2 : 0) | (!d && !l ? 4 : 0) | (!d && !r ? 8 : 0)]; }
      else if (lang === 'abstract1') a = st.list[SIN[(Math.floor((x + cx0 + y + cy0) * 256 / WAVE) - drift) & 255]];
      else if (lang === 'abstract2') a = st.list[f[k] ? (y > 0 && m[k - n] ? 0 : 3) | (y < n - 1 && m[k + n] ? 0 : 12) : (x > 0 && m[k - 1] ? 0 : 5) | (x < n - 1 && m[k + 1] ? 0 : 10)]; // rounded only at the ends of a stroke
      else if (lang === 'abstract3') a = st.list[f[k]];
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
