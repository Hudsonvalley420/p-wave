// Checks the parts that must never break: codes, recovery from missed frames, encryption, old keys.
// Run with: node tools/test.mjs   (Node 20 or newer, nothing to install)
import fs from 'node:fs';
const web = new URL('../app/src/main/assets/web/', import.meta.url), read = f => fs.readFileSync(new URL(f, web), 'utf8');
globalThis.self = globalThis;
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
for (const f of ['codec.js', 'draw.js', 'export.js', 'zxing-wasm.js', 'scan.js', 'fractal.js']) (0, eval)(read(f));
globalThis.ZXingWASM = (0, eval)(`(()=>{${read('zxing.js')};return typeof ZXingWASM==='undefined'?self.ZXingWASM:ZXingWASM})()`);
const C = globalThis.Codec, same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
let failed = 0; const check = (name, ok) => { console.log(ok ? 'ok   ' : 'FAIL ', name); if (!ok) failed++; };
const fill = n => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) b.set(C.rand(Math.min(65536, n - i)), i); return b; };
function picture(list, n, color) { const q = 4, s = 3, W = (n + 2 * q) * s, d = new Uint8ClampedArray(W * W * 4).fill(255); list.forEach((m, c) => { for (let y = 0; y < n * s; y++) for (let x = 0; x < n * s; x++) if (m[(y / s | 0) * n + (x / s | 0)]) { const i = ((y + q * s) * W + x + q * s) * 4; if (color) d[i + c] = 0; else d[i] = d[i + 1] = d[i + 2] = 0; } }); return new ImageData(d, W, W); }

await Scan.init();
const bad = []; for (let v = 1; v <= 40; v++) { const p = C.rand(C.capacity(v)), { n, m } = C.qr(p, v), r = await Scan.scan(picture([m], n), true); if (!r[0] || !same(r[0].bytes, p)) bad.push(v); }
check('all 40 code sizes read back' + (bad.length ? ': failed ' + bad : ''), !bad.length);
{ const p = [0, 1, 2].map(() => C.rand(C.capacity(25))), q = p.map(x => C.qr(x, 25)), r = await Scan.scan(picture(q.map(x => x.m), q[0].n, true), true); check('three codes stacked in color', p.every(x => r.some(y => same(x, y.bytes)))); }
for (const len of [40, 5000, 300000, 8e6]) {
  const box = fill(len), S = new C.Sender(box, C.capacity(25), 2), R = new C.Receiver(); let seq = Math.random() * 1000 | 0, used = 0;
  while (!R.done && used < S.K * 3 + 60) { const p = S.packet(seq++); if (Math.random() < 0.35) continue; used++; R.add(C.Receiver.parse(p)); }
  check(`${len} bytes rebuilt with 35% of frames lost (${(used / S.K).toFixed(2)}x)`, R.done && same(R.done, box));
}
const data = fill(5000), key = C.rand(32), refused = async (b, l) => { try { await C.open(b, l); return false; } catch { return true; } };
for (const [name, l, w] of [['passphrase', { pass: 'naïve café 12' }, { pass: 'naive cafe 12' }], ['circle key', { key }, { key: C.rand(32) }]]) {
  const b = await C.seal({ name: 'a.bin' }, data, l), t = b.slice(); t[60] ^= 1;
  check(`${name}: opens, refuses a wrong one, refuses tampering`, same((await C.open(b, l)).data, data) && await refused(b, w) && await refused(t, l));
}
// A message sealed by the first release (then named Semaphore). It must open forever.
const old = JSON.parse(fs.readFileSync(new URL('first-release.json', import.meta.url))), ub = s => new Uint8Array(Buffer.from(s, 'base64'));
check('a message from the first release still opens', Buffer.from((await C.open(ub(old.box), { key: ub(old.key) })).data).toString() === old.text);
// Languages: every way of drawing a code must read back with the one reader, small and large, in two colors and in full color.
for (const [lang, name] of Draw.LANGS) {
  let ok = true;
  for (const col of [false, true]) for (const s of [4, 7]) {
    const p = Array.from({ length: col ? 6 : 2 }, () => C.rand(C.capacity(25))), r = Draw.raster(p.map(x => C.qr(x, 25).m), 117, 2, 1, col, s, lang, Math.random()), d = new Uint8ClampedArray(r.w * r.h * 4).fill(255);
    for (let i = 0; i < r.px.length; i++) { const v = r.px[i]; if (col) { if (v & 1) d[i * 4] = 0; if (v & 2) d[i * 4 + 1] = 0; if (v & 4) d[i * 4 + 2] = 0; } else if (v) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0; }
    const got = await Scan.scan(new ImageData(d, r.w, r.h), true); ok &&= p.every(x => got.some(y => same(x, y.bytes)));
  }
  check(`language ${name} reads back, in two colors and in full color`, ok);
}
// Abstract 4 paints a two-color code with a picture. It must read back in those colors, whatever the picture: soft, or all hard edges.
const flat = (w, h, f) => ({ w, h, d: Uint8Array.from({ length: w * h * 3 }, (_, i) => f((i / 3 | 0) % w, i / 3 / w | 0)[i % 3]) }), eight = [[0, 0, 0], [255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255]];
const pictures = [['the built-in picture', null], ['a checkerboard', flat(200, 200, (x, y) => ((x / 6 | 0) + (y / 6 | 0)) & 1 ? [255, 255, 255] : [0, 0, 0])], ['blocks of pure color', flat(200, 200, (x, y) => eight[((x / 9 | 0) * 7 + (y / 9 | 0) * 13) % 8])], ['one pure red', flat(4, 4, () => [255, 0, 0])]];
for (const [what, pic] of pictures) {
  let ok = true; Draw.picture(pic);
  for (const [v, cols, s] of [[25, 2, 4], [25, 2, 7], [8, 1, 10], [14, 2, 12], [5, 1, 6]]) {
    const n = v * 4 + 17, p = Array.from({ length: cols }, () => C.rand(C.capacity(v))), r = Draw.raster(p.map(x => C.qr(x, v).m), n, cols, 1, false, s, 'abstract4'), out = new Uint32Array(r.w * r.h);
    Draw.tint(r.px, r.w, r.h, s, Draw.look(r.w / s, r.h / s), out); const d = new Uint8ClampedArray(out.buffer);
    for (const still of [false, true]) { const got = await Scan.scan(new ImageData(d, r.w, r.h), still); ok &&= p.every(x => got.some(y => same(x, y.bytes))); }
  }
  check(`Abstract 4 reads back in the colors of ${what}`, ok);
}
Draw.picture(null);
// Exports: a GIF must hold the whole message. Unpacks the GIF here with a small decoder of its own.
function gifPictures(b) {
  const le = i => b[i] | b[i + 1] << 8, n = 2 << (b[10] & 7), out = []; let p = 13 + n * 3; const pal = b.subarray(13, p);
  while (b[p] !== 0x3B) {
    if (b[p] === 0x21) { p += 2; while (b[p]) p += b[p] + 1; p++; continue; }
    const w = le(p + 5), h = le(p + 7); p += 10; const min = b[p++], bytes = []; while (b[p]) { for (let i = 1; i <= b[p]; i++) bytes.push(b[p + i]); p += b[p] + 1; } p++;
    const px = new Uint8ClampedArray(w * h * 4); let at = 0, bit = 0, size = min + 1, dict = [], prev = null; const clear = 1 << min, reset = () => { dict = Array.from({ length: clear + 2 }, (_, i) => [i]); size = min + 1; prev = null; };
    const code = () => { let c = 0; for (let i = 0; i < size; i++, bit++) c |= (bytes[bit >> 3] >> (bit & 7) & 1) << i; return c; }; reset();
    for (;;) { const c = code(); if (c === clear) { reset(); continue; } if (c === clear + 1) break; const e = c < dict.length ? dict[c] : [...prev, prev[0]]; for (const v of e) { px.set(pal.subarray(v * 3, v * 3 + 3), at); px[at + 3] = 255; at += 4; } if (prev && dict.length < 4096) { dict.push([...prev, e[0]]); if (dict.length === 1 << size && size < 12) size++; } prev = e; }
    out.push(new ImageData(px, w, h));
  } return out;
}
for (const [name, o] of [['two art colors', { col: false, v: 12, n: 2, ink: '#4a0d5e', paper: '#ffd97a', tall: true }], ['full color', { col: true, v: 14, n: 2 }], ['Dots, full color', { col: true, v: 12, n: 1, lang: 'dots' }], ['Diamonds, two colors', { col: false, v: 12, n: 1, lang: 'diamonds' }], ['Abstract 1, full color', { col: true, v: 12, n: 1, lang: 'abstract1' }], ['Abstract 3, two colors', { col: false, v: 12, n: 1, lang: 'abstract3' }], ['Abstract 4, the built-in picture', { col: false, v: 12, n: 2, lang: 'abstract4' }], ['Abstract 4, a checkerboard', { col: false, v: 12, n: 1, lang: 'abstract4', pic: pictures[1][1] }], ['Abstract 4, full color', { col: true, v: 12, n: 1, lang: 'abstract4' }]]) {
  Draw.picture(o.pic || null); const box = fill(2500), gif = new Uint8Array(await (await Export.make(box, { kind: 'gif', fps: 10, long: 400, ...o }, () => true)).arrayBuffer()), R = new C.Receiver();
  for (const im of gifPictures(gif)) for (const f of await Scan.scan(im, false)) { const q = C.Receiver.parse(f.bytes); if (q) R.add(q); }
  check(`GIF in ${name} holds the whole message`, R.done && same(R.done, box));
}
// Fractal codes: the carpet. Its error correction must mend what it promises and never pass off a wrong answer; a carpet must read back.
{
  const F = globalThis.Fractal; let mended = true, honest = true, carried = true;
  for (let t = 0; t < 120; t++) { const data = C.rand(200), c = F.guard(data), e = t % 40, at = new Set(); while (at.size < e) at.add(Math.floor(Math.random() * 255)); for (const i of at) c[i] ^= 1 + Math.floor(Math.random() * 255); const r = F.mend(c), good = same(c.subarray(0, 200), data); if (e <= 27) mended &&= good && r === e; else honest &&= r < 0; }
  check('carpet error correction mends up to 27 wrong bytes in 255', mended); check('and admits it when there are more', honest);
  for (const len of [0, 1, 200, F.CAP]) { const p = C.rand(len); carried &&= same(F.decode(F.encode(p)), p); } check('a packet goes into a carpet block and comes back', carried);
  for (const [n, col] of [[1, false], [2, true], [4, true], [8, false]]) {
    let ok = true;
    for (const s of [4, 7]) {
      const p = Array.from({ length: n * (col ? 3 : 1) }, () => C.rand(F.CAP)), r = F.cells(p.map(F.encode), n, col), W = r.w * s, H = r.h * s, d = new Uint8ClampedArray(W * H * 4).fill(255);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = r.px[(y / s | 0) * r.w + (x / s | 0)], o = (y * W + x) * 4; if (col ? v & 1 : v) d[o] = 0; if (col ? v & 2 : v) d[o + 1] = 0; if (col ? v & 4 : v) d[o + 2] = 0; }
      for (const still of [false, true]) { const got = await F.scan(new ImageData(d, W, H), still); ok &&= p.every(x => got.some(y => same(x, y.bytes))); }
    }
    check(`a carpet of ${n} block${n > 1 ? 's' : ''} in ${col ? 'full color' : 'two colors'} reads back`, ok);
  }
  // a whole message through carpets: lock, split, draw, read, rebuild, open
  const key = C.rand(32), box = await C.seal({ name: 'note.txt', type: 'text/plain', text: true }, new TextEncoder().encode('carpet '.repeat(400)), { key }), S = new C.Sender(box, F.CAP, 2), R = new C.Receiver(); let seq = 0;
  for (let f = 0; f < 60 && !R.done; f++) { const p = [S.packet(seq++), S.packet(seq++)], r = F.cells(p.map(F.encode), 2, false), s = 4, W = r.w * s, H = r.h * s, d = new Uint8ClampedArray(W * H * 4).fill(255); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (r.px[(y / s | 0) * r.w + (x / s | 0)]) { const o = (y * W + x) * 4; d[o] = d[o + 1] = d[o + 2] = 0; } if (f % 3 === 1) continue; // every third frame is missed
    for (const g of await F.scan(new ImageData(d, W, H), false)) { const q = C.Receiver.parse(g.bytes); if (q) R.add(q); } }
  check('a locked note crosses in carpets, with frames missed, and opens', !!R.done && new TextDecoder().decode((await C.open(R.done, { key })).data).startsWith('carpet carpet'));
}
if (failed) { console.error(failed + ' failed'); process.exit(1); }
