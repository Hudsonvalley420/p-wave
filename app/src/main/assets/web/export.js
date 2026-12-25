/* Turns the moving code into a GIF, MP4 or WebM. Everything is made on the device.
   GIF is exact: a colour code uses only eight colours, and GIF keeps them perfectly.
   Video squeezes the picture, so it gets a generous amount of data per frame. */
(function (root) {
'use strict';
const wait = () => new Promise(r => setTimeout(r));
const cat = parts => { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o; };

/* ---------- frames: one byte per square, bits set where red, green or blue is dark ---------- */
const Q = 4;
function plan(box, o) { // o: {v, n, col, tall, fps}
  const C = root.Codec, S = new C.Sender(box, C.capacity(o.v), o.n), side = o.v * 4 + 17, per = o.n * (o.col ? 3 : 1);
  const cols = o.tall ? (o.n === 4 ? 2 : 1) : (o.n === 4 ? 2 : o.n), rows = Math.ceil(o.n / cols);
  return { S, per, side, cols, rows, W: cols * (side + Q) + Q, H: rows * (side + Q) + Q, least: S.K === 1 ? 1 : Math.ceil(C.need(S.K) * 1.1 / per) + 2 };
}
function draw(p, seq, col, s, lang) {
  const C = root.Codec, v = (p.side - 17) / 4;
  if (root.Draw.usable(lang, s)) { const list = []; for (let i = 0; i < p.per; i++) { const pk = p.S.packet(seq + i); p.R?.add(C.Receiver.parse(pk)); list.push(C.qr(pk, v).m); } const r = root.Draw.raster(list, p.side, p.cols, p.rows, col, s, lang, (seq / p.per / p.least) % 1); return { px: r.px, W: r.w, H: r.h, s: 1 }; } // drawn at full size
  const out = new Uint8Array(p.W * p.H);
  for (let i = 0; i < p.per; i++) {
    const cell = col ? Math.floor(i / 3) : i, bit = col ? 1 << (i % 3) : 1, x0 = Q + (cell % p.cols) * (p.side + Q), y0 = Q + Math.floor(cell / p.cols) * (p.side + Q), pk = p.S.packet(seq + i), { m } = C.qr(pk, v);
    p.R?.add(C.Receiver.parse(pk));
    for (let y = 0, k = 0; y < p.side; y++) for (let x = 0, at = (y0 + y) * p.W + x0; x < p.side; x++, k++, at++) if (m[k]) out[at] |= bit;
  }
  return { px: out, W: p.W, H: p.H, s };
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const palette = o => o.col ? Array.from({ length: 8 }, (_, i) => [i & 1 ? 0 : 255, i & 2 ? 0 : 255, i & 4 ? 0 : 255]) : [rgb(o.paper || '#ffffff'), rgb(o.ink || '#000000')];

/* ---------- GIF ---------- */
const tries = {};
function lzw(px, W, H, s, bits) {
  const n = 1 << bits, clear = n, end = n + 1, trie = (tries[n] ||= new Int16Array(4096 * n)).fill(0); let out = new Uint8Array(1 << 16), len = 0, acc = 0, have = 0, width = bits + 1, next = end + 1, cur = -1;
  const put = c => { acc |= c << have; have += width; while (have >= 8) { if (len === out.length) { const b = new Uint8Array(len * 2); b.set(out); out = b; } out[len++] = acc & 255; acc >>>= 8; have -= 8; } };
  put(clear);
  for (let y = 0; y < H; y++) for (let ry = 0; ry < s; ry++) for (let x = 0, at = y * W; x < W; x++, at++) for (let rx = 0; rx < s; rx++) {
    const k = px[at]; if (cur < 0) { cur = k; continue; }
    const t = trie[cur * n + k]; if (t) { cur = t; continue; }
    put(cur); if (next < 4096) { trie[cur * n + k] = next; if (next === 1 << width && width < 12) width++; next++; } else { put(clear); trie.fill(0); width = bits + 1; next = end + 1; } cur = k;
  }
  put(cur); put(end); if (have) { width = 8 - have; put(0); }
  const blocks = Math.ceil(len / 255), r = new Uint8Array(len + blocks + 2); let o = 0; r[o++] = bits;
  for (let i = 0; i < len; i += 255) { const m = Math.min(255, len - i); r[o++] = m; r.set(out.subarray(i, i + m), o); o += m; } r[o++] = 0; return r;
}
const le = n => [n & 255, n >> 8 & 255];
function gifHead(w, h, pal) { const bits = Math.log2(pal.length); return new Uint8Array([...new TextEncoder().encode('GIF89a'), ...le(w), ...le(h), 0xF0 | bits - 1, 0, 0, ...pal.flat(), 0x21, 0xFF, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0]); }
const gifFrame = (f, bits, cs) => cat([new Uint8Array([0x21, 0xF9, 4, 4, ...le(cs), 0, 0, 0x2C, 0, 0, 0, 0, ...le(f.W * f.s), ...le(f.H * f.s), 0]), lzw(f.px, f.W, f.H, f.s, bits)]);
/* Abstract 4 in two colours paints with a picture. L: the picture laid over this frame, or nothing for any other look */
const pictured = (o, p, gif) => root.Draw.tinted(o.lang, o.col) ? gif ? root.Draw.few(root.Draw.look(p.W, p.H)) : root.Draw.look(p.W, p.H) : null;
/* a frame drawn at full size has cells of s pixels; a frame of plain squares has one value a cell */
const cellOf = (f, s) => f.s === 1 ? s : 1;
let nums = null;
function gifOf(f, o, s, L, cs) { // each pixel becomes a number in the GIF's list of colours
  if (!L) return gifFrame(f, o.col ? 3 : 2, cs);
  if (nums?.length !== f.px.length) nums = new Uint8Array(f.px.length); root.Draw.tint(f.px, f.W, f.H, cellOf(f, s), L, nums, true); return gifFrame({ px: nums, W: f.W, H: f.H, s: f.s }, 8, cs);
}

/* ---------- WebM ---------- */
const num = (n, b) => { const o = new Uint8Array(b); for (let i = b - 1; i >= 0; i--) { o[i] = n % 256; n = Math.floor(n / 256); } return o; };
const tag = (id, body) => { const b = Array.isArray(body) ? cat(body) : body, i = []; for (let n = id; n; n = Math.floor(n / 256)) i.unshift(n & 255); const z = num(b.length, 8); z[0] = 1; return cat([new Uint8Array(i), z, b]); };
const str = s => new TextEncoder().encode(s), f64 = n => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return b; };
function webm(list, w, h, fps, codec) {
  const ms = i => Math.round(i * 1000 / fps), info = tag(0x1549A966, [tag(0x2AD7B1, num(1e6, 4)), tag(0x4489, f64(ms(list.length))), tag(0x4D80, str('P-Wave')), tag(0x5741, str('P-Wave'))]);
  const tracks = tag(0x1654AE6B, tag(0xAE, [tag(0xD7, num(1, 1)), tag(0x73C5, num(1, 1)), tag(0x83, num(1, 1)), tag(0x9C, num(0, 1)), tag(0x86, str(codec === 'vp8' ? 'V_VP8' : 'V_VP9')), tag(0x23E383, num(Math.round(1e9 / fps), 4)), tag(0xE0, [tag(0xB0, num(w, 2)), tag(0xBA, num(h, 2))])]));
  const groups = []; list.forEach((c, i) => { if (c.key || !groups.length) groups.push({ t: ms(i), b: [] }); const g = groups.at(-1); g.b.push(tag(0xA3, [new Uint8Array([0x81]), num((ms(i) - g.t) & 0xFFFF, 2), new Uint8Array([c.key ? 0x80 : 0]), c.data])); });
  const clusters = groups.map(g => tag(0x1F43B675, [tag(0xE7, num(g.t, 4)), ...g.b])), cues = at => tag(0x1C53BB6B, groups.map((g, i) => tag(0xBB, [tag(0xB3, num(g.t, 4)), tag(0xB7, [tag(0xF7, num(1, 1)), tag(0xF1, num(at[i], 6))])])));
  let pos = info.length + tracks.length + cues(groups.map(() => 0)).length; const at = clusters.map(c => { const p = pos; pos += c.length; return p; });
  const head = tag(0x1A45DFA3, [tag(0x4286, num(1, 1)), tag(0x42F7, num(1, 1)), tag(0x42F2, num(4, 1)), tag(0x42F3, num(8, 1)), tag(0x4282, str('webm')), tag(0x4287, num(4, 1)), tag(0x4285, num(2, 1))]), z = num(pos, 8); z[0] = 1;
  return new Blob([head, new Uint8Array([0x18, 0x53, 0x80, 0x67]), z, info, tracks, cues(at), ...clusters], { type: 'video/webm' });
}

/* ---------- MP4 ---------- */
const box = (name, ...body) => { const b = cat(body); return cat([num(b.length + 8, 4), str(name), b]); }, n4 = (...a) => cat(a.map(x => num(x, 4))), n2 = (...a) => cat(a.map(x => num(x, 2)));
const MATRIX = n4(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
function mp4(list, w, h, fps, avcC) {
  const step = 1000, scale = Math.round(fps * step), total = list.length * step, ftyp = box('ftyp', str('isom'), n4(512), str('isomiso2avc1mp41')), keys = list.flatMap((c, i) => c.key ? [i + 1] : []); let first = 0;
  const moov = () => box('moov', box('mvhd', n4(0, 0, 0, scale, total, 0x10000), n2(0x100, 0), n4(0, 0), MATRIX, n4(0, 0, 0, 0, 0, 0, 2)),
    box('trak', box('tkhd', n4(3, 0, 0, 1, 0, total, 0, 0), n2(0, 0, 0, 0), MATRIX, n4(w * 65536, h * 65536)),
      box('mdia', box('mdhd', n4(0, 0, 0, scale, total), n2(0x55C4, 0)), box('hdlr', n4(0, 0), str('vide'), n4(0, 0, 0), str('P-Wave\0')),
        box('minf', box('vmhd', n4(1, 0, 0)), box('dinf', box('dref', n4(0, 1), box('url ', n4(1)))),
          box('stbl', box('stsd', n4(0, 1), box('avc1', n4(0), n2(0, 1), n4(0, 0, 0, 0), n2(w, h), n4(0x480000, 0x480000, 0), n2(1), new Uint8Array(32), n2(24, 0xFFFF), box('avcC', avcC))),
            box('stts', n4(0, 1, list.length, step)), box('stss', n4(0, keys.length, ...keys)), box('stsc', n4(0, 1, 1, list.length, 1)), box('stsz', n4(0, 0, list.length, ...list.map(c => c.data.length))), box('stco', n4(0, 1, first)))))));
  first = ftyp.length + moov().length + 8; const size = list.reduce((s, c) => s + c.data.length, 8);
  return new Blob([ftyp, moov(), n4(size), str('mdat'), ...list.map(c => c.data)], { type: 'video/mp4' });
}

/* ---------- making a file ---------- */
const CODECS = { mp4: ['avc1.640028', 'avc1.640033', 'avc1.4D4028', 'avc1.42E028', 'avc1.42E033'], webm: ['vp09.00.40.08', 'vp09.00.51.08', 'vp8'] };
const BPP = { mp4: [1.1, 1.8], webm: [0.9, 2.1] }; // bits per pixel at 4-pixel squares: black and white, colour
const rate = (kind, p, s, o, lang) => Math.round(Math.min(90e6, p.W * p.H * s * s * o.fps * BPP[kind][o.col ? 1 : 0] * 4 / Math.max(2, s) * (lang === 'squares' && !root.Draw.tinted(o.lang, o.col) ? 1 : 2.5))); // curves, thin shapes and a picture's soft colours take more data to keep sharp
async function pick(kind, w, h, bitrate, framerate) {
  if (!root.VideoEncoder) return null;
  for (const codec of CODECS[kind]) { const c = { codec, width: w, height: h, bitrate, framerate, latencyMode: 'quality', ...(kind === 'mp4' ? { avc: { format: 'avc' } } : {}) }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch {} }
  return null;
}
const scaleOf = (kind, p, long) => { let s = Math.max(2, Math.floor(long / Math.max(p.W, p.H))); if (kind !== 'gif' && s > 2) s -= s % 2; return s; }; // even squares line up with video's half-size colour
/* video squeezes colour hardest, so there a language needs bigger cells or it is drawn as squares */
const langFor = (o, s) => root.Draw.usable(o.lang, s) && !(o.kind !== 'gif' && o.col && s < 6) ? o.lang : 'squares';
const gifGap = fps => Math.max(4, Math.round(100 / fps));
/* what it will come to, before making it */
function estimate(data, o) {
  const p = plan(data, o), s = scaleOf(o.kind, p, o.long), fps = o.kind === 'gif' ? 100 / gifGap(o.fps) : o.fps, secs = p.least / fps;
  const lang = langFor(o, s);
  return { frames: p.least, secs, w: p.W * s, h: p.H * s, plain: lang !== (o.lang || 'squares'), bytes: o.kind === 'gif' ? p.least * gifOf(draw(p, 0, o.col, s, lang), o, s, pictured(o, p, true), 7).length : secs * rate(o.kind, p, s, o, lang) / 8 };
}
/* o: {kind, v, n, col, tall, fps, long, ink, paper}; tick(share) may return false to stop */
async function make(data, o, tick) {
  const p = plan(data, o), s = scaleOf(o.kind, p, o.long), L = pictured(o, p, o.kind === 'gif'), pal = L ? [[255, 255, 255], [0, 0, 0]] : palette(o), lang = langFor(o, s); p.R = new root.Codec.Receiver(); let i = 0;
  const more = () => i < p.least || !p.R.done, next = () => draw(p, i++ * p.per, o.col, s, lang), share = () => Math.min(0.99, i / p.least); // keeps going until the file can really be rebuilt from it
  if (o.kind === 'gif') {
    const parts = [gifHead(p.W * s, p.H * s, L ? L.pal : o.col ? pal : pal.concat([[0, 0, 0], [0, 0, 0]]).slice(0, 2))];
    while (more()) { parts.push(gifOf(next(), o, s, L, gifGap(o.fps))); if (i % 2 === 0) { await wait(); if (tick(share()) === false) return null; } }
    parts.push(new Uint8Array([0x3B])); return new Blob(parts, { type: 'image/gif' });
  }
  const w = p.W * s + (p.W * s & 1), h = p.H * s + (p.H * s & 1), c = await pick(o.kind, w, h, rate(o.kind, p, s, o, lang), o.fps); if (!c) throw new Error(o.kind === 'mp4' ? 'this device can’t make MP4. Try WebM or GIF.' : 'this device can’t make WebM. Try MP4 or GIF.');
  const small = document.createElement('canvas'), big = document.createElement('canvas'), full = lang !== 'squares', fw = full ? p.W * s : p.W, fh = full ? p.H * s : p.H; small.width = fw; small.height = fh; big.width = w; big.height = h;
  const sg = small.getContext('2d'), g = big.getContext('2d', { alpha: false }), im = new ImageData(fw, fh), px = new Uint32Array(im.data.buffer), pal32 = pal.map(([r, gr, b]) => (r | gr << 8 | b << 16 | 0xFF000000) >>> 0); g.imageSmoothingEnabled = false; g.fillStyle = `rgb(${pal[0]})`; g.fillRect(0, 0, w, h);
  const list = []; let avcC = null, bad = null;
  const enc = new VideoEncoder({ output(k, m) { if (m?.decoderConfig?.description) { const d = m.decoderConfig.description; avcC = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice(); } const b = new Uint8Array(k.byteLength); k.copyTo(b); list.push({ key: k.type === 'key', data: b }); }, error(e) { bad = e; } });
  enc.configure(c); const every = Math.max(1, Math.round(o.fps));
  try {
    while (more()) {
      const f = next().px; if (L) root.Draw.tint(f, fw, fh, full ? s : 1, L, px); else for (let k = 0; k < f.length; k++) px[k] = pal32[f[k]]; sg.putImageData(im, 0, 0); g.drawImage(small, 0, 0, p.W * s, p.H * s);
      const vf = new VideoFrame(big, { timestamp: Math.round((i - 1) * 1e6 / o.fps), duration: Math.round(1e6 / o.fps) }); enc.encode(vf, { keyFrame: (i - 1) % every === 0 }); vf.close();
      do { await wait(); if (bad) throw bad; } while (enc.encodeQueueSize > 3); if (tick(share()) === false) return null;
    }
    await enc.flush(); if (bad) throw bad;
  } finally { if (enc.state !== 'closed') enc.close(); }
  return o.kind === 'mp4' ? mp4(list, w, h, o.fps, avcC) : webm(list, w, h, o.fps, c.codec.startsWith('vp8') ? 'vp8' : 'vp9');
}
/* codes need dark on light, with enough difference between them */
function readable(ink, paper) { const l = h => { const [r, g, b] = rgb(h); return 0.299 * r + 0.587 * g + 0.114 * b; }, d = l(paper) - l(ink); return d < 0 ? 'dark' : d < 95 ? 'close' : ''; }
root.Export = { make, estimate, readable };
})(typeof self !== 'undefined' ? self : globalThis);
