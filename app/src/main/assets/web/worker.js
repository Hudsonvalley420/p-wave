importScripts('zxing.js', 'zxing-wasm.js', 'scan.js');
Scan.init().then(() => postMessage({ ready: true }), e => postMessage({ failed: String(e) }));
onmessage = async e => {
  const { id, w, h, buf, still } = e.data;
  try { postMessage({ id, found: await Scan.scan(new ImageData(new Uint8ClampedArray(buf), w, h), still) }); }
  catch (err) { postMessage({ id, found: [], error: String(err) }); }
};
