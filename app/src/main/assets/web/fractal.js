/* Fractal codes. The first fractal language is the Carpet: a Sierpinski carpet whose solid parts carry the message and
   whose holes carry what a reader needs. One block is 81 cells square:
   - the middle hole, 27 cells, holds the seed: a small QR code that says "this is a carpet" and gives a reader its first fix
   - the eight 9-cell holes hold eyes, which the reader lines itself up on
   - the sixty-four 3-cell holes hold a dot, and the 512 single holes stay light
   - the 4096 cells that are left hold 512 bytes: one packet, guarded by error correction
   A packet is the same packet a grid code carries, so locking, dialectics and rebuilding the file are shared with the grid. */
(function (root) {
'use strict';
const G = 81, M = 3, N = 255, P = 55, K = N - P, CAP = 2 * K - 2; // cells a side, light margin, error correction (55 spare bytes in every 255), bytes of packet in a block

/* ---------- error correction: Reed-Solomon over 256 values, the kind QR and CDs use ---------- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0, div = (a, b) => a ? EXP[LOG[a] + 255 - LOG[b]] : 0;
const GEN = (() => { let g = [1]; for (let i = 0; i < P; i++) { const n = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { n[j] ^= g[j]; n[j + 1] ^= mul(g[j], EXP[i]); } g = n; } return g; })();
function guard(data) { // K bytes in, N out: the data, then its spare bytes
  const out = new Uint8Array(N), rem = new Uint8Array(P); out.set(data);
  for (let i = 0; i < K; i++) { const f = data[i] ^ rem[0]; rem.copyWithin(0, 1); rem[P - 1] = 0; if (f) for (let j = 0; j < P; j++) rem[j] ^= mul(GEN[j + 1], f); }
  out.set(rem, K); return out;
}
function mend(c) { // puts right up to 27 wrong bytes in place. Returns how many it mended, or -1 if there were too many
  const S = new Uint8Array(P); let any = 0;
  for (let j = 0; j < P; j++) { let s = 0; for (let i = 0; i < N; i++) s = mul(s, EXP[j]) ^ c[i]; S[j] = s; any |= s; }
  if (!any) return 0;
  let sig = [1], B = [1], L = 0, m = 1, b = 1; // Berlekamp and Massey: the shortest rule that explains the errors
  for (let n = 0; n < P; n++) {
    let d = S[n]; for (let i = 1; i <= L; i++) d ^= mul(sig[i] || 0, S[n - i]);
    if (!d) { m++; continue; }
    const T = sig.slice(), f = div(d, b); while (sig.length < B.length + m) sig.push(0); for (let i = 0; i < B.length; i++) sig[i + m] ^= mul(f, B[i]);
    if (2 * L <= n) { L = n + 1 - L; B = T; b = d; m = 1; } else m++;
  }
  if (2 * L > P) return -1;
  const at = []; // where the errors are
  for (let i = 0; i < N; i++) { const inv = EXP[(255 - (N - 1 - i)) % 255]; let v = 0, xp = 1; for (let k = 0; k <= L; k++) { v ^= mul(sig[k] || 0, xp); xp = mul(xp, inv); } if (!v) at.push(i); }
  if (at.length !== L) return -1;
  const om = new Uint8Array(P); for (let i = 0; i < P; i++) { let v = 0; for (let k = 0; k <= Math.min(i, L); k++) v ^= mul(sig[k] || 0, S[i - k]); om[i] = v; }
  for (const i of at) { // and what they are
    const p = N - 1 - i, inv = EXP[(255 - p) % 255], inv2 = mul(inv, inv); let o = 0, xp = 1, dv = 0; for (let k = 0; k < P; k++) { o ^= mul(om[k], xp); xp = mul(xp, inv); }
    xp = 1; for (let k = 1; k <= L; k += 2) { dv ^= mul(sig[k] || 0, xp); xp = mul(xp, inv2); } if (!dv) return -1; c[i] ^= mul(EXP[p], div(o, dv));
  }
  return at.length;
}

/* ---------- the layout of one block ---------- */
const hole = (x, y) => { for (let b = 27; b >= 1; b /= 3) if ((x / b | 0) % 3 === 1 && (y / b | 0) % 3 === 1) return b; return 0; };
const CELLS = [], FIXED = new Uint8Array(G * G), EYES = []; // the data cells in order; 1 where a mark is dark; the middles of the eyes, the four nearest the seed first
for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
  const b = hole(x, y); if (!b) { CELLS.push(y * G + x); continue; }
  if (b === 9) { const m = Math.max(Math.abs(x % 9 - 4), Math.abs(y % 9 - 4)); FIXED[y * G + x] = m === 3 || m === 1 ? 1 : 0; } // an eye: squares inside squares, which no QR reader takes for a QR corner
  else if (b === 3) FIXED[y * G + x] = x % 3 === 1 && y % 3 === 1 ? 1 : 0;
}
for (const near of [true, false]) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if ((i !== 1 || j !== 1) && (i === 1 || j === 1) === near) EYES.push([i * 27 + 13.5, j * 27 + 13.5]);
const MASK = new Uint8Array(CELLS.length); for (let i = 0, s = 0x9E3779B9; i < MASK.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; MASK[i] = s >>> 7 & 1; } // stirs the cells so that half are dark, whatever the message
const seeds = {}, seed = flags => seeds[flags] ||= root.Codec.qr(Uint8Array.of(0xA7, 3, 1, flags), 1).m; // flags: 1 for full colour

/* a packet as the 4096 cells of a block, 1 for dark */
function encode(packet) {
  if (packet.length > CAP) throw new Error('packet too long'); const pay = new Uint8Array(2 * K); pay[0] = packet.length >> 8; pay[1] = packet.length & 255; pay.set(packet, 2);
  const a = guard(pay.subarray(0, K)), b = guard(pay.subarray(K)), bits = new Uint8Array(CELLS.length);
  for (let i = 0; i < bits.length; i++) { const j = i >> 3, byte = j < 2 * N ? (j & 1 ? b : a)[j >> 1] : 0; bits[i] = (byte >> (7 - (i & 7)) & 1) ^ MASK[i]; } // the two guarded halves take turns, so damage in one place is shared between them
  return bits;
}
function decode(bits) {
  const a = new Uint8Array(N), b = new Uint8Array(N); for (let i = 0; i < 2 * N * 8; i++) if (bits[i] ^ MASK[i]) (i >> 3 & 1 ? b : a)[i >> 4] |= 128 >> (i & 7);
  if (mend(a) < 0 || mend(b) < 0) return null; const len = a[0] << 8 | a[1]; if (len > CAP) return null;
  const pay = new Uint8Array(2 * K); pay.set(a.subarray(0, K)); pay.set(b.subarray(0, K), K); return pay.slice(2, 2 + len);
}

/* ---------- drawing ---------- */
/* blocks side by side: 1, 2, 4, or 8 around a hole, which makes the next size of carpet */
function grid(n, tall) {
  if (n === 8) return { cols: 3, rows: 3, at: [0, 1, 2, 3, 5, 6, 7, 8].map(k => [k % 3, k / 3 | 0]) };
  const cols = n === 4 ? 2 : n === 2 && !tall ? 2 : 1, rows = n / cols; return { cols, rows, at: Array.from({ length: n }, (_, k) => [k % cols, k / cols | 0]) };
}
/* list: the cells of each block, three to a block when col. Returns one byte a cell: bit 0, 1, 2 set where red, green, blue is dark */
function cells(list, n, col, tall) {
  const g = grid(n, tall), W = g.cols * G + 2 * M, H = g.rows * G + 2 * M, px = new Uint8Array(W * H), all = col ? 7 : 1, sd = seed(col ? 1 : 0);
  g.at.forEach(([bx, by], k) => {
    const o = (by * G + M) * W + bx * G + M;
    for (let i = 0; i < FIXED.length; i++) if (FIXED[i]) px[o + (i / G | 0) * W + i % G] = all;
    for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) if (sd[y * 21 + x]) px[o + (30 + y) * W + 30 + x] = all;
    for (let c = 0; c < (col ? 3 : 1); c++) { const bits = list[col ? k * 3 + c : k]; for (let i = 0; i < CELLS.length; i++) if (bits[i]) px[o + (CELLS[i] / G | 0) * W + CELLS[i] % G] |= 1 << c; }
  });
  if (n === 8) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const r = (Math.max(Math.abs(x - 40), Math.abs(y - 40)) + 4.5) / 9 | 0; if (r === 3 || r === 1) px[(G + M + y) * W + G + M + x] = all; } // the big hole: one large eye, for the look of it
  return { w: W, h: H, px };
}

/* ---------- reading ---------- */
/* a map from places in a block to places in the picture, fitted to pairs of matching points: [u, v, x, y] */
function fit(pts) {
  let mu = 0, mv = 0, mx = 0, my = 0; for (const p of pts) { mu += p[0]; mv += p[1]; mx += p[2]; my += p[3]; } mu /= pts.length; mv /= pts.length; mx /= pts.length; my /= pts.length;
  let su = 1e-9, sx = 1e-9; for (const p of pts) { su = Math.max(su, Math.abs(p[0] - mu), Math.abs(p[1] - mv)); sx = Math.max(sx, Math.abs(p[2] - mx), Math.abs(p[3] - my)); }
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const p of pts) {
    const u = (p[0] - mu) / su, v = (p[1] - mv) / su, x = (p[2] - mx) / sx, y = (p[3] - my) / sx;
    for (const [r, t] of [[[u, v, 1, 0, 0, 0, -u * x, -v * x], x], [[0, 0, 0, u, v, 1, -u * y, -v * y], y]]) for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += r[i] * r[j]; A[i][8] += r[i] * t; }
  }
  for (let i = 0; i < 8; i++) { // solve
    let best = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[best][i])) best = r; if (Math.abs(A[best][i]) < 1e-12) return null; [A[i], A[best]] = [A[best], A[i]];
    for (let r = 0; r < 8; r++) if (r !== i) { const f = A[r][i] / A[i][i]; if (f) for (let j = i; j < 9; j++) A[r][j] -= f * A[i][j]; }
  }
  return { h: A.map((r, i) => r[8] / r[i]), mu, mv, su, mx, my, sx };
}
const XY = new Float64Array(2); // where the last place asked for landed: kept in one spot, because this is asked a million times a second
function at(m, u0, v0) { const u = (u0 - m.mu) / m.su, v = (v0 - m.mv) / m.su, h = m.h, w = h[6] * u + h[7] * v + 1; XY[0] = (h[0] * u + h[1] * v + h[2]) / w * m.sx + m.mx - 0.5; XY[1] = (h[3] * u + h[4] * v + h[5]) / w * m.sx + m.my - 0.5; }
/* the picture in grey, made once for each picture */
function grey(img) { if (img.g) return img.g; const d = img.data, g = img.g = new Uint8Array(d.length >> 2); for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; return g; }
/* where an eye really is: slides its pattern around the place it should be and keeps the best match. Returns [u, v, x, y] or nothing */
const EYE = []; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const m = Math.max(Math.abs(dx), Math.abs(dy)); EYE.push(dx, dy, m === 3 || m === 1 ? -1 / 32 : 1 / 49); }
function eye(img, map, [cu, cv], reach) {
  const g = grey(img), w = img.width, wm = w - 1, hm = img.height - 1;
  const score = (du, dv) => {
    let s = 0;
    for (let k = 0; k < EYE.length; k += 3) {
      at(map, cu + EYE[k] + du, cv + EYE[k + 1] + dv); const x = XY[0], y = XY[1]; if (!(x >= 0 && y >= 0 && x < wm && y < hm)) return -1e9;
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0; s += EYE[k + 2] * ((g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy);
    }
    return s;
  };
  let best = -1e9, bu = 0, bv = 0;
  for (let dv = -reach; dv <= reach; dv += 0.5) for (let du = -reach; du <= reach; du += 0.5) { const s = score(du, dv); if (s > best) { best = s; bu = du; bv = dv; } }
  for (const step of [0.25, 0.125]) { const u0 = bu, v0 = bv; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) { const s = score(u0 + i * step, v0 + j * step); if (s > best) { best = s; bu = u0 + i * step; bv = v0 + j * step; } } }
  if (best < 12) return null; at(map, cu + bu, cv + bv); return [cu, cv, XY[0] + 0.5, XY[1] + 0.5]; // 12: an eye at a twentieth of full contrast, or nothing there
}
const SHARP = 0.6, TAPS = [0.5, 0.5, 0.3, 0.3, 0.7, 0.3, 0.3, 0.7, 0.7, 0.7]; // how far each cell is pushed away from its neighbours, to undo blur; where in a cell it is looked at
/* every cell of one block, read in grey (one list) or in red, green and blue (three lists). Nothing if the block runs off the picture */
function look(img, map, col) {
  const n = col ? 3 : 1, v = Array.from({ length: n }, () => new Float32Array(G * G)), w = img.width, wm = w - 1, hm = img.height - 1, d = img.data, g = col ? null : grey(img);
  for (let y = 0, c = 0; y < G; y++) for (let x = 0; x < G; x++, c++) {
    let r = 0, gr = 0, b = 0;
    for (let k = 0; k < 10; k += 2) {
      at(map, x + TAPS[k], y + TAPS[k + 1]); const px = XY[0], py = XY[1]; if (!(px >= 0 && py >= 0 && px < wm && py < hm)) return null;
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, a = (1 - fx) * (1 - fy), bb = fx * (1 - fy), cc = (1 - fx) * fy, dd = fx * fy, i = y0 * w + x0;
      if (col) { const o = i * 4, q = o + w * 4; r += d[o] * a + d[o + 4] * bb + d[q] * cc + d[q + 4] * dd; gr += d[o + 1] * a + d[o + 5] * bb + d[q + 1] * cc + d[q + 5] * dd; b += d[o + 2] * a + d[o + 6] * bb + d[q + 2] * cc + d[q + 6] * dd; }
      else r += g[i] * a + g[i + 1] * bb + g[i + w] * cc + g[i + w + 1] * dd;
    }
    v[0][c] = r / 5; if (col) { v[1][c] = gr / 5; v[2][c] = b / 5; }
  }
  return v;
}
const DATA9 = Array.from({ length: 81 }, (_, k) => { const o = []; for (let y = (k / 9 | 0) * 9; y < (k / 9 | 0) * 9 + 9; y++) for (let x = k % 9 * 9; x < k % 9 * 9 + 9; x++) if (!hole(x, y)) o.push(y * G + x); return o; }); // the data cells of each 9-cell patch
const s = new Float32Array(G * G), level = new Float32Array(81), list = new Float32Array(64);
/* the cells of one block in one colour, as dark or light */
function sample(v) {
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x, n = (v[x ? i - 1 : i] + v[x < G - 1 ? i + 1 : i] + v[y ? i - G : i] + v[y < G - 1 ? i + G : i]) / 4; s[i] = v[i] + SHARP * (v[i] - n); }
  for (let k = 0; k < 81; k++) { // each 9-cell patch sets its own level between dark and light: the split that best parts its cells in two
    const cells = DATA9[k]; if (cells.length < 64) continue; let sum = 0, all = 0, top = -1, cut = 32; for (let i = 0; i < 64; i++) all += list[i] = s[cells[i]]; list.sort();
    for (let i = 1; i < 64; i++) { sum += list[i - 1]; const lo = sum / i, hi = (all - sum) / (64 - i), gain = i * (64 - i) * (hi - lo) * (hi - lo); if (gain > top) { top = gain; cut = i; } }
    let lo = 0; for (let i = 0; i < cut; i++) lo += list[i]; level[k] = (lo / cut + (all - lo) / (64 - cut)) / 2;
  }
  const bits = new Uint8Array(CELLS.length); for (let i = 0; i < bits.length; i++) { const c = CELLS[i]; bits[i] = s[c] < level[(c / G / 9 | 0) * 9 + (c % G / 9 | 0)] ? 1 : 0; }
  return bits;
}
/* one block, found by its seed. pos: the seed's four corners in the picture. Returns its packets and where its corners are */
function block(img, pos, col) {
  const pts = [[30, 30, pos.topLeft], [51, 30, pos.topRight], [51, 51, pos.bottomRight], [30, 51, pos.bottomLeft]].map(([u, v, p]) => [u, v, p.x, p.y]);
  let map = fit(pts); if (!map) return null;
  for (let i = 0; i < 4; i++) { const e = eye(img, map, EYES[i], 3); if (e) pts.push(e); } map = fit(pts) || map; // the four eyes beside the seed, then the four at the corners
  for (let i = 4; i < 8; i++) { const e = eye(img, map, EYES[i], 2); if (e) pts.push(e); } map = fit(pts) || map;
  const out = [], v = look(img, map, col); if (v) for (const one of v) { const p = decode(sample(one)); if (p) out.push(p); }
  const c = [[0, 0], [G, 0], [G, G], [0, G]].map(([u, w]) => { at(map, u, w); return { x: XY[0] + 0.5, y: XY[1] + 0.5 }; });
  return { packets: out, pos: { topLeft: c[0], topRight: c[1], bottomRight: c[2], bottomLeft: c[3] }, eyes: pts.length - 4 };
}
/* every carpet block in the picture. Returns its packets, each with where its block is, as the grid reader does */
async function scan(img, isStill) {
  const out = []; let seen = 0;
  for (const f of await root.Scan.find(img, isStill)) {
    if (f.bytes[0] === 0xA7 && f.bytes[1] === 2) { out.push(f); continue; } // a dialectic being shared: any reader takes those
    if (f.bytes.length !== 4 || f.bytes[0] !== 0xA7 || f.bytes[1] !== 3) { if (f.bytes[0] === 0xA7 && f.bytes.length > 17) out.push({ bytes: Uint8Array.of(0xA7, 0xFE), pos: f.pos }); continue; } // a grid code: say so, read nothing
    seen++;
    const col = f.bytes[3] & 1, b = block(img, f.pos, col); if (b) for (const p of b.packets) out.push({ bytes: p, pos: b.pos });
    if (!b || b.packets.length < (col ? 3 : 1)) out.push({ bytes: Uint8Array.of(0xA7, 0xFD), pos: f.pos }); // found, but not all of it could be read: too small or too blurred
  }
  scan.seen = seen; return out;
}
root.Fractal = { G, M, CAP, grid, encode, decode, cells, scan, block, guard, mend };
})(typeof self !== 'undefined' ? self : globalThis);
