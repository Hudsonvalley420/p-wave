/* P-Wave codec (first called Semaphore; the labels inside the key steps keep that name so old keys and codes still open): container encryption, fountain packets, fast QR writer.
   Plain script: works in the page, in workers and in Node. */
(function (root) {
'use strict';
const te = new TextEncoder(), td = new TextDecoder();
const subtle = () => root.crypto.subtle;
const rand = n => root.crypto.getRandomValues(new Uint8Array(n));
const concat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

/* ---------- CRC32 ---------- */
const CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c >>> 0; }
function crc32(b, n) { let c = 0xFFFFFFFF; for (let i = 0; i < n; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

/* ---------- Encryption ----------
   AES-256-GCM (the browser's own implementation).
   mode 1: key = PBKDF2-SHA256(passphrase, salt, 600k rounds)
   mode 2: key = HKDF-SHA256(circle key, salt)
   Fresh salt and nonce per message. The header is authenticated too.
   Header: 'S' ver mode flags | keyId(4) | rounds/1000 (2) | salt(16) | iv(12) = 38 bytes */
const HEAD = 38, ROUNDS_K = 600;
async function keyId(raw) { return new Uint8Array(await subtle().digest('SHA-256', concat(te.encode('semaphore key id'), raw))).slice(0, 4); }
async function deriveKey(mode, secret, salt, roundsK, use) {
  if (mode === 1) {
    const k = await subtle().importKey('raw', te.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: roundsK * 1000 }, k, { name: 'AES-GCM', length: 256 }, false, [use]);
  }
  const k = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('semaphore v1 message') }, k, { name: 'AES-GCM', length: 256 }, false, [use]);
}
async function pump(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
/* meta = {name, type, text?:true}; lock = {pass} or {key: Uint8Array(32)} */
async function seal(meta, data, lock) {
  const m = te.encode(JSON.stringify(meta));
  let body = concat(new Uint8Array([m.length & 255, m.length >> 8]), m, data), flags = 0;
  if (root.CompressionStream) { const z = await pump(body, new CompressionStream('deflate')); if (z.length < body.length * 0.98) { body = z; flags = 1; } }
  const mode = lock.pass != null ? 1 : 2, salt = rand(16), iv = rand(12);
  const id = mode === 2 ? await keyId(lock.key) : new Uint8Array(4);
  const head = concat(new Uint8Array([0x53, 1, mode, flags]), id, new Uint8Array([ROUNDS_K & 255, ROUNDS_K >> 8]), salt, iv);
  const key = await deriveKey(mode, mode === 1 ? lock.pass : lock.key, salt, ROUNDS_K, 'encrypt');
  return concat(head, new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: head }, key, body)));
}
function peek(box) {
  if (box.length < HEAD + 16 || box[0] !== 0x53 || box[1] !== 1) throw new Error('This was made by a different version of the app.');
  return { mode: box[2], keyId: hex(box.subarray(4, 8)) };
}
async function open(box, lock) {
  const { mode } = peek(box), head = box.slice(0, HEAD), roundsK = head[8] | head[9] << 8;
  if (mode === 1 && (roundsK < 100 || roundsK > 5000)) throw new Error('Damaged header.');
  const key = await deriveKey(mode, mode === 1 ? lock.pass : lock.key, head.slice(10, 26), roundsK, 'decrypt');
  let body;
  try { body = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: head.slice(26, 38), additionalData: head }, key, box.subarray(HEAD))); }
  catch { const e = new Error('Wrong key'); e.wrongKey = true; throw e; }
  if (head[3] & 1) body = await pump(body, new DecompressionStream('deflate'));
  const n = body[0] | body[1] << 8;
  return { meta: JSON.parse(td.decode(body.subarray(2, 2 + n))), data: body.slice(2 + n) };
}

/* ---------- Fountain code (LT code, robust soliton, elimination finish) ----------
   Every packet is a mix of random blocks, so frames may be missed or arrive in any order. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; }; }
/* ln built from + * / only, so every browser gets bit-identical tables */
function ln(x) { let e = 0; while (x > 1.5) { x /= 2; e++; } const y = (x - 1) / (x + 1), y2 = y * y; let s = 0, p = y; for (let i = 1; i < 60; i += 2) { s += p / i; p *= y2; } return 2 * s + e * 0.6931471805599453; }
const tables = new Map();
function degreeTable(K) {
  if (tables.has(K)) return tables.get(K);
  const R = Math.max(1, 0.03 * ln(K / 0.5 + 1) * Math.sqrt(K)), spike = Math.max(1, Math.min(K, Math.round(K / R)));
  const w = new Float64Array(K + 1); let sum = 0;
  for (let d = 1; d <= K; d++) { let v = d === 1 ? 1 / K : 1 / (d * (d - 1)); if (d < spike) v += R / (d * K); else if (d === spike) v += R * ln(R / 0.5 + 1) / K; w[d] = v; sum += v; }
  const cdf = new Uint32Array(K + 1); let c = 0;
  for (let d = 1; d <= K; d++) { c += w[d]; cdf[d] = Math.min(4294967295, Math.floor(c / sum * 4294967296)); }
  cdf[K] = 4294967295; tables.set(K, cdf); return cdf;
}
/* mix 3 (small and mid-size files): each packet starts from the next block in turn, so none is left out by bad luck.
   mix 1: fully random, which needs fewer frames once there are thousands of blocks */
function blocksOf(session, seq, K, mix) {
  if (K === 1) return [0];
  const r = rng((session ^ Math.imul(seq + 1, 0x9E3779B1)) >>> 0); r();
  const cdf = degreeTable(K), u = r(); let lo = 1, hi = K;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] >= u) hi = m; else lo = m + 1; }
  const s = new Set(mix === 3 ? [seq % K] : []); while (s.size < lo) s.add(r() % K); return [...s];
}
const PHEAD = 14, POVER = PHEAD + 4; // magic type session(4) seq(4) total(4) ... crc(4)
/* roughly how many codes it takes to rebuild K blocks */
const need = K => K === 1 ? 1 : Math.ceil(K * (K < 40 ? 1.2 : 1.03) + 2);
class Sender {
  constructor(box, packetSize, shown = 0) { // shown: codes on screen at once, so the reader can say when one is out of view
    this.shown = shown; this.mix = Math.ceil(box.length / (packetSize - POVER)) < 2000 ? 3 : 1;
    this.box = box; this.B = packetSize - POVER; this.K = Math.ceil(box.length / this.B);
    this.session = new DataView(rand(4).buffer).getUint32(0); this.size = packetSize;
  }
  packet(seq) {
    const p = new Uint8Array(this.size), v = new DataView(p.buffer);
    p[0] = 0xA7; p[1] = this.mix | this.shown << 4; v.setUint32(2, this.session); v.setUint32(6, seq); v.setUint32(10, this.box.length);
    for (const b of blocksOf(this.session, seq, this.K, this.mix)) { const o = b * this.B, n = Math.min(this.B, this.box.length - o); for (let i = 0; i < n; i++) p[PHEAD + i] ^= this.box[o + i]; }
    v.setUint32(this.size - 4, crc32(p, this.size - 4)); return p;
  }
}
function xor(a, b) { for (let i = 0; i < a.length; i++) a[i] ^= b[i]; }
const MAX_BOX = 64 * 1024 * 1024;
class Receiver {
  constructor() { this.reset(); }
  reset() { this.session = null; this.done = null; }
  static parse(p) {
    if (p.length < 20 || p[0] !== 0xA7) return null;
    const v = new DataView(p.buffer, p.byteOffset, p.length);
    if (v.getUint32(p.length - 4) !== crc32(p, p.length - 4)) return null;
    if (p[1] === 2) return { type: 'key', key: p.slice(2, 34), name: td.decode(p.subarray(34, p.length - 4)) };
    const mix = p[1] & 15; if (mix !== 1 && mix !== 3) return null;
    return { type: 'data', mix, shown: p[1] >> 4, session: v.getUint32(2), seq: v.getUint32(6), total: v.getUint32(10), body: p.subarray(PHEAD, p.length - 4) };
  }
  /* returns true when the packet was new */
  add(q) {
    if (this.done && q.session === this.session) return false;
    if (q.session !== this.session || q.total !== this.total || q.body.length !== this.B) {
      if (!q.total || q.total > MAX_BOX) return false;
      this.session = q.session; this.total = q.total; this.B = q.body.length; this.K = Math.ceil(q.total / this.B);
      this.seen = new Set(); this.known = new Array(this.K).fill(null); this.nKnown = 0; this.wait = Array.from({ length: this.K }, () => []); this.live = new Set(); this.done = null; this.nextTry = this.K;
    }
    if (this.seen.has(q.seq)) return false;
    this.seen.add(q.seq);
    const words = new Uint32Array(Math.ceil(this.B / 4)); new Uint8Array(words.buffer).set(q.body);
    const row = { set: new Set(), w: words };
    for (const b of blocksOf(q.session, q.seq, this.K, q.mix)) { if (this.known[b]) xor(words, this.known[b]); else row.set.add(b); }
    if (row.set.size) { this.live.add(row); for (const b of row.set) this.wait[b].push(row); if (row.set.size === 1) this.peel(row); }
    if (this.nKnown < this.K && this.seen.size >= this.nextTry) this.eliminate();
    if (this.nKnown === this.K) this.finish();
    return true;
  }
  peel(first) {
    const stack = [first];
    while (stack.length) {
      const r = stack.pop(); if (!this.live.delete(r) || r.set.size !== 1) continue;
      const [b] = r.set; if (this.known[b]) continue;
      this.known[b] = r.w; this.nKnown++;
      for (const o of this.wait[b]) if (o !== r && o.set.delete(b)) { xor(o.w, r.w); if (o.set.size === 1) stack.push(o); else if (!o.set.size) this.live.delete(o); }
      this.wait[b] = [];
    }
  }
  /* solve what peeling left behind; a bit-only pass first decides if it is solvable */
  eliminate() {
    const un = []; const idx = new Int32Array(this.K).fill(-1);
    for (let i = 0; i < this.K; i++) if (!this.known[i]) { idx[i] = un.length; un.push(i); }
    const U = un.length; this.nextTry = this.seen.size + Math.max(1, Math.ceil(this.K * 0.004));
    if (this.live.size < U || U > 2500) return;
    const W = Math.ceil(U / 32), rows = [...this.live].map(r => { const m = new Uint32Array(W); for (const b of r.set) { const i = idx[b]; m[i >> 5] |= 1 << (i & 31); } return { m, w: r.w }; });
    const run = (rs, pay) => {
      const ops = []; let at = 0;
      for (let c = 0; c < U; c++) {
        let p = at; while (p < rs.length && !(rs[p][c >> 5] >>> (c & 31) & 1)) p++;
        if (p === rs.length) return null;
        if (p !== at) { const t = rs[p]; rs[p] = rs[at]; rs[at] = t; } ops.push(p);
        for (let r = 0; r < rs.length; r++) if (r !== at && (rs[r][c >> 5] >>> (c & 31) & 1)) { xor(rs[r], rs[at]); ops.push(~r); }
        at++;
      } return ops;
    };
    const ops = run(rows.map(r => r.m)); if (!ops) return;
    const w = rows.map(r => r.w.slice()); let at = -1;
    for (const o of ops) { if (o >= 0) { at++; if (o !== at) { const t = w[o]; w[o] = w[at]; w[at] = t; } } else xor(w[~o], w[at]); }
    un.forEach((b, i) => { this.known[b] = w[i]; }); this.nKnown = this.K;
  }
  finish() {
    const out = new Uint8Array(this.K * this.B);
    this.known.forEach((w, i) => out.set(new Uint8Array(w.buffer, 0, this.B), i * this.B));
    this.done = out.slice(0, this.total); this.known = this.wait = this.live = null;
  }
  get progress() { return this.session == null ? 0 : this.done ? 1 : Math.min(0.99, this.seen.size / need(this.K)); }
}
function keyPacket(key, name) { const n = te.encode(name).slice(0, 60), p = concat(new Uint8Array([0xA7, 2]), key, n, new Uint8Array(4)); new DataView(p.buffer).setUint32(p.length - 4, crc32(p, p.length - 4)); return p; }

/* ---------- QR writer: byte mode, level L, fixed mask, layout cached per version ---------- */
const ECW = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const NBL = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const layouts = [];
function rawModules(v) { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; } return r; }
const dataWords = v => (rawModules(v) >> 3) - ECW[v] * NBL[v];
const capacity = v => dataWords(v) - (v < 10 ? 2 : 3);
function layout(v) {
  if (layouts[v]) return layouts[v];
  const n = v * 4 + 17, base = new Uint8Array(n * n), fn = new Uint8Array(n * n), kind = new Uint8Array(n * n), marks = []; // kind and marks: where the finder (1) and alignment (2) patterns sit, for drawing them in other styles
  const set = (x, y, d) => { if (x >= 0 && y >= 0 && x < n && y < n) { base[y * n + x] = d ? 1 : 0; fn[y * n + x] = 1; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); if (d <= 3) kind[(cy + dy) * n + cx + dx] = 1; if (!d) marks.push([cx, cy, 1]); }
  if (v > 1) {
    const c = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((n - 13) / (c * 2 - 2)) * 2, pos = [6]; for (let i = 0, p = n - 7; i < c - 1; i++, p -= step) pos.splice(1, 0, p);
    pos.forEach((x, i) => pos.forEach((y, j) => { if ((!i && !j) || (!i && j === c - 1) || (i === c - 1 && !j)) return; marks.push([x, y, 2]); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); kind[(y + dy) * n + x + dx] = 2; } }));
  }
  const mask = 0; let rem = (1 << 3) | mask; const d5 = rem; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const f = (d5 << 10 | rem) ^ 0x5412, bit = i => (f >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i)); set(8, n - 8, 1);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25); const b = v << 12 | r; for (let i = 0; i < 18; i++) { const d = (b >>> i) & 1, a = n - 11 + i % 3, c = Math.floor(i / 3); set(a, c, d); set(c, a, d); } }
  const order = [];
  for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert; if (!fn[y * n + x]) order.push(y * n + x); } }
  for (const o of order) { const y = Math.floor(o / n), x = o % n; if ((x + y) % 2 === 0) base[o] = 1; } // mask pre-applied
  const ec = ECW[v]; let g = new Uint8Array(ec); g[ec - 1] = 1; let r = 1;
  for (let i = 0; i < ec; i++) { for (let j = 0; j < ec; j++) { g[j] = g[j] ? EXP[LOG[g[j]] + LOG[r]] : 0; if (j + 1 < ec) g[j] ^= g[j + 1]; } r = r << 1; if (r & 256) r ^= 0x11D; }
  return layouts[v] = { n, kind, marks, base, order: Int32Array.from(order), glog: Array.from(g, x => x ? LOG[x] : -1) };
}
/* returns {n, m}: m[i] = 1 for a dark module */
function qr(bytes, v) {
  const L = layout(v), dw = dataWords(v), ec = ECW[v], nb = NBL[v], raw = rawModules(v) >> 3;
  if (bytes.length > capacity(v)) throw new Error('too long for version ' + v);
  const d = new Uint8Array(dw); let p; const len = bytes.length;
  if (v < 10) { d[0] = 0x40 | len >> 4; p = 1; } else { d[0] = 0x40 | len >> 12; d[1] = len >> 4; p = 2; }
  d[p] = (len & 15) << 4; for (let i = 0; i < len; i++) { d[p + i] |= bytes[i] >> 4; d[p + i + 1] = (bytes[i] & 15) << 4; }
  for (let i = p + len + 1, k = 0; i < dw; i++, k++) d[i] = k % 2 ? 0x11 : 0xEC;
  const short = nb - raw % nb, sl = Math.floor(raw / nb) - ec, blocks = []; let at = 0;
  for (let b = 0; b < nb; b++) {
    const dat = d.subarray(at, at += sl + (b < short ? 0 : 1)), r = new Uint8Array(ec);
    for (const x of dat) { const f = x ^ r[0]; r.copyWithin(0, 1); r[ec - 1] = 0; if (f) { const l = LOG[f]; for (let j = 0; j < ec; j++) if (L.glog[j] >= 0) r[j] ^= EXP[L.glog[j] + l]; } }
    blocks.push([dat, r]);
  }
  const out = new Uint8Array(raw); let o = 0;
  for (let i = 0; i <= sl; i++) for (const [x] of blocks) if (i < x.length) out[o++] = x[i];
  for (let i = 0; i < ec; i++) for (const [, x] of blocks) out[o++] = x[i];
  const m = L.base.slice(), ord = L.order, bits = raw * 8;
  for (let i = 0; i < bits; i++) if (out[i >> 3] >>> (7 - (i & 7)) & 1) m[ord[i]] ^= 1;
  return { n: L.n, m };
}
root.Codec = { fixed: v => layout(v), seal, open, peek, keyId, hex, rand, Sender, Receiver, keyPacket, qr, capacity, need, POVER };
})(typeof self !== 'undefined' ? self : globalThis);
