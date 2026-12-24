/* Finds codes in one frame. Runs in a worker, or in the page if workers are blocked. */
(function (root) {
'use strict';
let ready;
function init() {
  return ready ||= (async () => {
    const s = atob(root.ZXING_WASM), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    root.ZXING_WASM = null;
    await root.ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: b.buffer }, fireImmediately: true });
  })();
}
const live = { formats: ['QRCode'], tryHarder: false, tryRotate: true, tryInvert: false, tryDownscale: false, maxNumberOfSymbols: 4 };
const still = { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 60 };
let color = false, misses = 0, plain = 0;
async function read(img, opt) {
  return (await root.ZXingWASM.readBarcodes(img, opt)).filter(r => r.isValid && r.bytes.length).map(r => ({ bytes: r.bytes.slice(), pos: r.position }));
}
/* red, green and blue each carry their own code in colour mode */
function channel(img, c) { const s = new Uint32Array(img.data.buffer), o = new Uint32Array(s.length), sh = c * 8; for (let i = 0; i < s.length; i++) { const v = s[i] >>> sh & 255; o[i] = v * 0x10101 | 0xFF000000; } return new ImageData(new Uint8ClampedArray(o.buffer), img.width, img.height); }
/* three stacked codes mix red, green and blue freely, so many of the eight on/off combinations turn up. Two colours, however bright, give only two */
function layered(img) {
  const d = img.data, lo = [255, 255, 255], hi = [0, 0, 0], step = 4 * Math.max(1, Math.floor(d.length / 4 / 3000) | 1); for (let i = 0; i < d.length; i += step) for (let c = 0; c < 3; c++) { const v = d[i + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  const mid = lo.map((v, c) => (v + hi[c]) / 2), n = new Array(8).fill(0); let all = 0; for (let i = 0; i < d.length; i += step, all++) n[(d[i] > mid[0]) | (d[i + 1] > mid[1]) << 1 | (d[i + 2] > mid[2]) << 2]++;
  return n.filter(x => x > all * 0.035).length >= 6;
}
async function scan(img, isStill) {
  await init();
  const opt = isStill ? still : live;
  if (isStill) { const a = await read(img, opt); if (a.length && !layered(img)) return a; return a.concat(await read(channel(img, 0), opt), await read(channel(img, 1), opt), await read(channel(img, 2), opt)); }
  if (!color) {
    const a = await read(img, opt); if (plain > 0) plain--;
    if (a.length) {
      /* a crisp colour code can read as black and white, because grey is mostly green: that is one layer of three */
      if (plain || !layered(img)) return a;
      color = true; misses = 0; return a.concat(await read(channel(img, 0), opt), await read(channel(img, 1), opt), await read(channel(img, 2), opt));
    }
    const g = await read(channel(img, 1), opt); if (!g.length) return [];
    color = true; misses = 0; return g.concat(await read(channel(img, 0), opt), await read(channel(img, 2), opt));
  }
  const r = await read(channel(img, 0), opt), g = await read(channel(img, 1), opt), b = await read(channel(img, 2), opt), all = r.concat(g, b);
  if (r.length && g.length && r.some(x => g.some(y => x.bytes.length === y.bytes.length && x.bytes.every((v, i) => v === y.bytes[i])))) { color = false; plain = 8; } // same code in every channel: black and white
  misses = all.length ? 0 : misses + 1; if (misses > 6) { color = false; misses = 0; }
  return all;
}
root.Scan = { init, scan };
})(self);
