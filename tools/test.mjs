// Checks the parts that must never break: codes, recovery from missed frames, encryption, old keys.
// Run with: node tools/test.mjs   (Node 20 or newer, nothing to install)
import fs from 'node:fs';
const web = new URL('../app/src/main/assets/web/', import.meta.url), read = f => fs.readFileSync(new URL(f, web), 'utf8');
globalThis.self = globalThis;
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
for (const f of ['codec.js', 'zxing-wasm.js', 'scan.js']) (0, eval)(read(f));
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
if (failed) { console.error(failed + ' failed'); process.exit(1); }
