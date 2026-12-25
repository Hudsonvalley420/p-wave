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
  ['abstract3', 'Abstract 3', 'rings', 'A whorl: leaf shapes that turn around the middle.'],
  ['abstract4', 'Abstract 4', 'solid', 'A picture: its colors tint the cells, and its light and shade set their size.']];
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
  else if (lang === 'abstract1' || lang === 'abstract4') list = [round(0), round(0.17 * s), round(0.34 * s), disc(h), disc(TIDE[0] * s), disc(TIDE[1] * s), disc(TIDE[2] * s)]; // from square to small dot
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
/* ---------- Abstract 4: a picture ---------- */
/* Dark cells take the picture's colour at INK of its strength, with GREY of the colour taken out. Light cells take it as it is,
   made paler until red, green and blue each reach FLOOR and the whole reaches LIGHT. So a dark cell is always well below a light one */
const INK = 0.3, GREY = 0.35, FLOOR = 0.56, LIGHT = 0.68;
let pic = null; const looks = new Map();
/* p: {w, h, d}, with red, green and blue for each pixel in d. Nothing: the picture that is built in */
function picture(p) { pic = p && p.w > 0 && p.h > 0 && p.d.length >= p.w * p.h * 3 ? p : null; looks.clear(); }
const SKY = [[0, 30, 18, 84], [0.34, 132, 30, 120], [0.58, 232, 84, 62], [0.8, 255, 168, 56], [1, 255, 232, 150]], SUN = [255, 246, 214];
/* built in: a sky at dusk, in bands that roll like a wave, with a low sun. u and v run 0 to 1, a is width over height */
function dusk(u, v, a, out, o) {
  const t = Math.min(1, Math.max(0, v + 0.07 * Math.sin((u * a * 1.3 + v) * 2 * Math.PI))); let i = 1; while (SKY[i][0] < t) i++;
  const A = SKY[i - 1], B = SKY[i], f = (t - A[0]) / (B[0] - A[0]), d = Math.hypot((u - 0.5) * a - 0.22 * Math.min(a, 1.6), v - 0.6), sun = d < 0.15 ? 1 : 0.6 * Math.max(0, 1 - (d - 0.15) / 0.22) ** 2;
  for (let k = 0; k < 3; k++) { const c = A[k + 1] + (B[k + 1] - A[k + 1]) * f; out[o + k] = Math.round(c + (SUN[k] - c) * sun); }
}
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const ink = (r, g, b) => { const y = luma(r, g, b), c = [r, g, b].map(c => (c + (y - c) * GREY) * INK), least = 0.4 * c[0]; return [c[0], Math.max(c[1], least), Math.max(c[2], least)]; }; // never a pure red: flashing red is the hardest on the eyes
const paper = (r, g, b) => { const y = luma(r, g, b) / 255, m = Math.min(r, g, b) / 255, t = Math.max(0, (FLOOR - m) / (1 - m), (LIGHT - y) / (1 - y)); return [r, g, b].map(c => c + (255 - c) * t); };
/* the same colour, made lighter (towards a grey of `top`) or darker until its lightness is `to` */
const lit = (c, to, top = 255) => { const y = luma(c[0], c[1], c[2]); return c.map(to >= y ? v => Math.round(v + (top - v) * (y < top ? (to - y) / (top - y) : 0)) : v => Math.round(v * to / y)); };
const pack = ([r, g, b]) => (r | g << 8 | b << 16 | 0xFF000000) >>> 0;
/* A reader sets its level for dark and light from what is around it, and when cells are large it takes a sharp step between
   two light colours, or two dark ones, for the edge of a cell. So the picture's colours stay sharp, but the lightness of the light
   cells and of the dark cells changes gently: this is a lightness averaged over SOFT cells each way */
const SOFT = 3;
function soft(v, GW, GH) {
  const a = new Float32Array(v.length), b = new Float32Array(v.length), n = SOFT * 2 + 1;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let t = 0; for (let u = x - SOFT; u <= x + SOFT; u++) t += v[y * GW + Math.min(GW - 1, Math.max(0, u))]; a[y * GW + x] = t / n; }
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let t = 0; for (let w = y - SOFT; w <= y + SOFT; w++) t += a[Math.min(GH - 1, Math.max(0, w)) * GW + x]; b[y * GW + x] = t / n; }
  return b;
}
/* the picture laid over a frame of GW by GH cells, cropped to fit: for each cell its colour, how dark it is (0 to 6), and its dark and light colours */
function look(GW, GH) {
  const key = GW + 'x' + GH; let L = looks.get(key); if (L) return L;
  const N = GW * GH, rgb = new Uint8Array(N * 3), tone = new Uint8Array(N), dark = new Uint32Array(N), light = new Uint32Array(N), lum = new Float32Array(N), a = GW / GH;
  if (!pic) for (let y = 0, i = 0; y < GH; y++) for (let x = 0; x < GW; x++, i += 3) dusk((x + 0.5) / GW, (y + 0.5) / GH, a, rgb, i);
  else {
    const { w, h, d } = pic, cw = Math.min(w, h * a), ch = Math.min(h, w / a), x0 = (w - cw) / 2, y0 = (h - ch) / 2, sx = cw / GW, sy = ch / GH;
    for (let y = 0, i = 0; y < GH; y++) for (let x = 0; x < GW; x++, i += 3) { // the average of the part of the picture under each cell
      const xa = Math.min(w - 1, Math.floor(x0 + x * sx)), xb = Math.min(w, Math.max(xa + 1, Math.round(x0 + (x + 1) * sx))), ya = Math.min(h - 1, Math.floor(y0 + y * sy)), yb = Math.min(h, Math.max(ya + 1, Math.round(y0 + (y + 1) * sy)));
      let r = 0, g = 0, b = 0; for (let v = ya; v < yb; v++) for (let u = xa, q = (v * w + xa) * 3; u < xb; u++, q += 3) { r += d[q]; g += d[q + 1]; b += d[q + 2]; }
      const n = (xb - xa) * (yb - ya); rgb[i] = r / n; rgb[i + 1] = g / n; rgb[i + 2] = b / n;
    }
  }
  let lo = 1, hi = 0; for (let i = 0; i < N; i++) { const y = lum[i] = luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) / 255; if (y < lo) lo = y; if (y > hi) hi = y; }
  const wide = hi - lo > 0.25, page = new Array(N), want = new Float32Array(N); // a picture with real light and shade uses the whole run of cell sizes
  for (let i = 0; i < N; i++) { page[i] = paper(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); want[i] = luma(page[i][0], page[i][1], page[i][2]); }
  const gentle = soft(want, GW, GH), shade = soft(lum, GW, GH);
  for (let i = 0; i < N; i++) {
    tone[i] = Math.max(0, Math.min(6, Math.floor((wide ? (lum[i] - lo) / (hi - lo) : lum[i]) * 7))); // the sizes follow the picture exactly: that keeps its edges crisp
    dark[i] = pack(lit(ink(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), shade[i] * 255 * INK, 255 * INK)); light[i] = pack(lit(page[i], gentle[i]));
  }
  if (looks.size > 5) looks.clear(); L = { GW, GH, rgb, tone, dark, light }; looks.set(key, L); return L;
}
/* GIF holds 256 colours: 64 for the dark cells and 192 for the light ones, picked from the colours in use. Lightness counts
   for more than colour when picking, so that the light cells keep changing gently. Adds qd and ql, a colour number for each cell, and pal */
function pick(colours, max, pal, from) {
  const bins = new Map(), q = new Uint8Array(colours.length);
  colours.forEach(c => { let e = bins.get(c); if (!e) { const r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255; bins.set(c, e = [0, r, g, b, luma(r, g, b) * 3, c]); } e[0]++; });
  const boxes = [[...bins.values()]], span = (box, c) => { let lo = 1e9, hi = -1; for (const e of box) { if (e[c] < lo) lo = e[c]; if (e[c] > hi) hi = e[c]; } return hi - lo; };
  while (boxes.length < max) { // split the group of colours that is furthest apart, half its cells each way
    let at = -1, ch = 1, far = 0; boxes.forEach((box, i) => { if (box.length > 1) for (let c = 1; c <= 4; c++) { const s = span(box, c); if (s > far) { far = s; at = i; ch = c; } } }); if (at < 0) break;
    const box = boxes[at].sort((x, y) => x[ch] - y[ch]); let half = box.reduce((s, e) => s + e[0], 0) / 2, cut = 0; while (cut < box.length - 1 && half > 0) half -= box[cut++][0];
    cut = Math.min(box.length - 1, Math.max(1, cut)); boxes.splice(at, 1, box.slice(0, cut), box.slice(cut));
  }
  const to = new Map(); boxes.forEach((box, k) => { let n = 0, r = 0, g = 0, b = 0; for (const e of box) { n += e[0]; r += e[1] * e[0]; g += e[2] * e[0]; b += e[3] * e[0]; to.set(e[5], from + k); } pal[from + k] = [r, g, b].map(v => Math.round(v / n)); });
  for (let i = 0; i < q.length; i++) q[i] = to.get(colours[i]); return q;
}
function few(L) { if (!L.pal) { const pal = Array.from({ length: 256 }, () => [0, 0, 0]); L.qd = pick(L.dark, 64, pal, 0); L.ql = pick(L.light, 192, pal, 64); L.pal = pal; } return L; }
/* px: one value a pixel, not zero where dark, in cells of `cell` pixels. Fills out with each pixel's colour, or with its number in pal */
function tint(px, W, H, cell, L, out, numbers) {
  const GW = W / cell, GH = H / cell, d = L.dark, l = L.light, qd = L.qd, ql = L.ql; let p = 0;
  for (let cy = 0; cy < GH; cy++) for (let j = 0; j < cell; j++) for (let cx = 0, c = cy * GW; cx < GW; cx++, c++) {
    if (numbers) { const a = qd[c], b = ql[c]; for (let i = 0; i < cell; i++, p++) out[p] = px[p] ? a : b; } else { const a = d[c], b = l[c]; for (let i = 0; i < cell; i++, p++) out[p] = px[p] ? a : b; }
  }
  return out;
}
let buf = null;
/* list: the codes' cells, three to a place when col. t: 0 to 1, how far the wave has drifted.
   Returns one byte a pixel: bit 0, 1, 2 set where red, green, blue is dark */
function raster(list, n, cols, rows, col, s, lang, t = 0) {
  const C = root.Codec, style = LANGS.find(l => l[0] === lang)?.[2] || 'same', W = (cols * (n + Q) + Q) * s, H = (rows * (n + Q) + Q) * s, { kind, marks } = C.fixed((n - 17) / 4), st = stamps(lang, s);
  const f = lang === 'abstract2' || lang === 'abstract3' ? field(lang, n) : null, drift = Math.floor(t * 256), GW = W / s, tone = lang === 'abstract4' ? look(GW, H / s).tone : null;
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
      else if (lang === 'abstract4') a = st.list[tone[(cy0 + y) * GW + cx0 + x]]; // big where the picture is dark, small where it is light
      for (let j = 0, o = (y0 + y * s) * W + x0 + x * s; j < s; j++, o += W) for (let p = o + a[j * 2], e = o + a[j * 2 + 1]; p < e; p++) px[p] |= bit;
    }
    if (style === 'rings' && (!col || i % 3 === 0)) for (const [mx, my, type] of marks) { // drawn once, in every colour at the same time
      const R = type === 1 ? 3.5 : 2.5, cx = x0 + (mx + 0.5) * s, cy = y0 + (my + 0.5) * s, all = col ? 7 : 1, r3 = (R * s) ** 2, r2 = ((R - 1) * s) ** 2, r1 = ((R - 2) * s) ** 2;
      for (let y = Math.floor(cy - R * s); y < cy + R * s; y++) for (let x = Math.floor(cx - R * s); x < cx + R * s; x++) { const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2; if (d <= r1 || (d > r2 && d <= r3)) px[y * W + x] |= all; }
    }
  });
  return { w: W, h: H, px };
}
/* in two colours Abstract 4 paints with the picture, even when its cells have to be plain squares */
root.Draw = { LANGS, MIN, raster, picture, look, few, tint, tinted: (lang, col) => lang === 'abstract4' && !col, usable: (lang, s) => lang !== 'squares' && s >= MIN && LANGS.some(l => l[0] === lang) };
})(typeof self !== 'undefined' ? self : globalThis);
