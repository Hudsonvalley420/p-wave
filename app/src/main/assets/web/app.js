{
'use strict';
const $ = id => document.getElementById(id), C = self.Codec;
const size = n => n < 1000 ? n + ' bytes' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
const dur = s => s < 1.5 ? '1 second' : s < 90 ? Math.round(s) + ' seconds' : (s / 60).toFixed(s < 600 ? 1 : 0) + ' minutes';
const say = (el, msg) => { el.hidden = !msg; el.textContent = msg || ''; };
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let downloads = null; Promise.resolve(self.claude?.use?.('downloads')).then(d => { downloads = d; }, () => {});
const inClaude = !!self.claude?.use;
/* inside the Android app this object handles keys, saving, sharing and the screen; on the web it is missing */
const N = self.PWaveApp || null, screenMode = m => { try { N?.screen(m); } catch {} };
async function copyText(t, secret) { if (N) { N.copy(t, !!secret); return; } await navigator.clipboard.writeText(t); }

/* ---------- tabs ---------- */
const tabs = ['send', 'get', 'keys', 'frac'];
let kind = 'grid'; // what the camera is looking for: grid codes, or fractal ones
function show(t) {
  for (const x of tabs) { $('p-' + x).hidden = x !== t; $('t-' + x).setAttribute('aria-selected', x === t); } if (t !== 'get' && t !== 'frac') stopCam(); if (t === 'send') resize(); kind = t === 'frac' ? 'fractal' : 'grid';
  if (t === 'frac') { $('frA').append($('rxa')); $('fr').append($('rxb')); flit = 0; } else if (t === 'get') { $('getA').append($('rxa')); $('p-get').append($('rxb')); } // the Fractal tab has a reader of its own: the same parts, set to look for fractals
  if ((t === 'get' || t === 'frac') && got && !out) unlock(); if (t !== 'keys') drawKeys();
}
for (const t of tabs) $('t-' + t).onclick = () => show(t);

/* ---------- dialectics: a secret key and the group that shares it, under one name (called circles before 1.2) ---------- */
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let ring = [], canStore = true, open = null, dying = null, naming = null, picked = null;
const store = () => { try { const j = JSON.stringify(ring.map(k => ({ key: b64(k.key), name: k.name }))); if (N) { if (!N.saveKeys(j)) throw 0; } else localStorage.setItem('semaphore.keys.v1', j); canStore = true; } catch { canStore = false; } };
/* no two on a device may share a name; capitals and spacing don't make a name different */
const tidy = s => s.normalize('NFKC').replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30).trim(), taken = (name, but) => ring.find(k => k !== but && tidy(k.name).toLowerCase() === tidy(name).toLowerCase());
const nameProblem = (name, but) => !tidy(name) ? 'Give it a name.' : taken(name, but) ? `You already have “${taken(name, but).name}”. Give this one its own name.` : '';
const letter = i => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26), nextName = () => { let i = 0; while (taken('Dialectic ' + letter(i))) i++; return 'Dialectic ' + letter(i); };
const automatic = name => /^my circle( \d+)?$/i.test(tidy(name)) ? 'old' : /^dialectic [a-z]{1,2}$/i.test(tidy(name)) ? 'letter' : ''; // names nobody chose may be swapped for the next free letter
const suggest = name => !tidy(name) || automatic(name) === 'old' || (automatic(name) && taken(name)) ? nextName() : tidy(name);
function freeName(name) { const base = suggest(name); let n = base; for (let i = 2; taken(n); i++) n = base.slice(0, 26).trim() + ' ' + i; return n; }
async function addKey(key, name) {
  const id = C.hex(await C.keyId(key)), had = ring.find(k => k.id === id); if (had) return `You already have “${had.name}”.`;
  const bad = nameProblem(name); if (bad) return bad;
  ring.push({ key, name: tidy(name), id }); picked = id; store(); drawKeys(); return `Added “${ring.at(-1).name}”.` + (canStore ? '' : (N ? ' It could not be stored, so it lasts only until you close the app.' : ' This browser is blocking storage, so it lasts only until you close the page.'));
}
async function loadKeys() {
  let numbered = false;
  try { for (const k of JSON.parse((N ? N.loadKeys() : localStorage.getItem('semaphore.keys.v1')) || '[]')) { const key = unb64(k.key); const n = freeName(k.name); if (n !== tidy(k.name)) numbered = true; ring.push({ key, name: n, id: C.hex(await C.keyId(key)) }); } if (numbered) { store(); $('dups').hidden = false; } } catch { ring = []; }
  if (!ring.length) await addKey(C.rand(32), nextName());
}
function drawKeys() {
  const sel = $('lock'), was = sel.value;
  sel.replaceChildren(...ring.map(k => el('option', { value: k.id, textContent: k.name })), el('option', { value: 'pass', textContent: 'A passphrase' }));
  sel.value = [...sel.options].some(o => o.value === was) ? was : sel.options[0].value; $('passbox').hidden = sel.value !== 'pass'; if (was && sel.value !== was) queue();
  const hear = $('hear').value; $('hear').replaceChildren(el('option', { value: '', textContent: 'Any of mine' }), ...ring.map(k => el('option', { value: k.id, textContent: k.name }))); $('hear').value = ring.some(k => k.id === hear) ? hear : '';
  const fl = $('flock').value; $('flock').replaceChildren(...ring.map(k => el('option', { value: k.id, textContent: k.name }))); if (ring.some(k => k.id === fl)) $('flock').value = fl; else if (fl) fqueue();
  if (!ring.some(k => k.id === picked)) picked = ring[0]?.id || null; $('which').replaceChildren(...ring.map(k => el('option', { value: k.id, textContent: k.name }))); $('which').value = picked; $('which').closest('label').hidden = ring.length < 2; $('mkname').placeholder = nextName();
  $('list').replaceChildren(...ring.filter(k => k.id === picked).map(k => {
    let title = el('b', { textContent: k.name });
    if (naming === k.id) {
      const input = el('input', { id: 'rename', value: k.name, maxLength: 30, ariaLabel: 'New name for ' + k.name, autocomplete: 'off' }), err = el('p', { className: 'err', hidden: true });
      title = el('form', { className: 'stackv', onsubmit(e) { e.preventDefault(); const bad = nameProblem(input.value, k); if (bad) return say(err, bad); k.name = tidy(input.value); naming = null; $('dups').hidden = true; store(); drawKeys(); encode(); } }, input, err, el('div', { className: 'row' }, el('button', { className: 'go', textContent: 'Save name' }), el('button', { type: 'button', textContent: 'Cancel', onclick() { naming = null; drawKeys(); } })));
      setTimeout(() => { input.focus(); input.select(); });
    }
    const box = el('div', { className: 'key' }, el('div', {}, title, el('div', { className: 'dim', textContent: 'ID ' + k.id })));
    if (open === k.id) { const c = el('canvas', { ariaLabel: 'Code that shares ' + k.name }); paint(c, [C.qr(C.keyPacket(k.key, k.name), 6)], 1, 1, false, 5); box.append(c, el('p', { className: 'dim', textContent: 'On the other device, open Dialectics and press “Scan one”. Hide this when done.' }), el('button', { textContent: 'Save as a picture', onclick() { keyPicture(k); } })); }
    const del = el('button', { textContent: dying === k.id ? 'Really delete?' : 'Delete', onclick() { if (dying !== k.id) { dying = k.id; return drawKeys(); } ring = ring.filter(x => x !== k); dying = open = null; store(); drawKeys(); } });
    box.append(el('div', { className: 'row' }, el('button', { textContent: open === k.id ? 'Hide' : 'Share', onclick() { open = open === k.id ? null : k.id; dying = null; drawKeys(); } }),
      el('button', { textContent: 'Copy backup', async onclick(e) { try { await copyText(`pwave1:${b64(k.key)}:${encodeURIComponent(k.name)}`, true); e.target.textContent = 'Copied. Keep it private'; } catch { e.target.textContent = 'Copying was blocked'; } } }), el('button', { textContent: 'Rename', onclick() { naming = k.id; dying = null; drawKeys(); } }), del));
    return box;
  }));
}
$('which').onchange = () => { picked = $('which').value; open = dying = naming = null; drawKeys(); }; $('hear').onchange = () => { if (got && !out) unlock(); };
$('mk').onsubmit = async e => { e.preventDefault(); const name = tidy($('mkname').value) || nextName(), bad = nameProblem(name); $('keymsg').textContent = bad || await addKey(C.rand(32), name); if (!bad) $('mkname').value = ''; };
const parseKey = t => { const m = t.trim().match(/^(?:pwave1|semaphore1):([\w-]{43}):(.*)$/); try { return m && { type: 'key', key: unb64(m[1]), name: decodeURIComponent(m[2]) }; } catch { return null; } };
$('paste').onsubmit = async e => {
  e.preventDefault(); const k = parseKey($('secret-paste').value);
  if (k) { $('keymsg').textContent = ''; $('secret-paste').value = ''; offerKey(k); } else $('keymsg').textContent = "That isn't a P-Wave backup. One starts with “pwave1:”.";
};
function keyPicture(k) {
  const a = document.createElement('canvas'), c = document.createElement('canvas'); paint(a, [C.qr(C.keyPacket(k.key, k.name), 6)], 1, 1, false, 14); c.width = a.width; c.height = a.height + 110;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(a, 0, 0); g.fillStyle = '#a51525'; g.textAlign = 'center'; g.font = '700 34px sans-serif'; g.fillText('Key: ' + k.name, c.width / 2, a.height + 20, c.width - 40); g.font = '26px sans-serif'; g.fillText('Private. Whoever has this can open everything.', c.width / 2, a.height + 66, c.width - 40);
  c.toBlob(b => save(k.name.replace(/[^\p{L}\p{N} _-]/gu, '_') + ' secret.png', b, $('keymsg')), 'image/png');
}
async function keyFromPicture(f) {
  $('keymsg').textContent = 'Reading the picture…';
  try { const all = (await readPicture(f)).map(x => x.bytes), k = all.map(keyIn).find(Boolean); if (k) { $('keymsg').textContent = ''; offerKey(k); } else $('keymsg').textContent = all.length ? 'That picture holds a file or note, not a dialectic. Load it under Receive.' : "Couldn't find a dialectic in that picture. Try a sharper one with the whole code in view."; }
  catch (e) { $('keymsg').textContent = "Couldn't read that picture: " + e.message; }
}
$('keypic').onchange = () => { const f = $('keypic').files[0]; $('keypic').value = ''; if (f) keyFromPicture(f); };
$('secret-paste').addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); keyFromPicture(f); } });
$('scankey').onclick = () => openCam('key');

/* ---------- writer ---------- */
const PRE = [['Calm', 27, 2, 5, true], ['Normal', 22, 2, 10, false], ['Fast', 30, 2, 12, false], ['Color', 25, 2, 10, true], ['Turbo', 25, 2, 15, true], ['Surge', 27, 2, 16, true]];
let pick = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : N ? 4 : 1; try { const p = localStorage.getItem('semaphore.speed'); if (p !== null && PRE[p]) pick = +p; } catch {}
let tune = null; try { tune = JSON.parse(localStorage.getItem('semaphore.tune')); } catch {} // the person's own slider settings, if those were used last
const Q = 4; // white margin, in modules
let box = null, label = '', sender = null, seq = 0, job = 0, timer = 0, last = 0, grid = [1, 1], lit = null, hasPic = false, file = null;
$('presets').append(...PRE.map(([n, v, c, f, col], i) => { const r = el('input', { type: 'radio', name: 'pre', id: 'pre-' + i, checked: !tune && i === pick }); r.onchange = () => { preset(i); try { localStorage.setItem('semaphore.speed', i); localStorage.removeItem('semaphore.tune'); } catch {} }; return el('label', {}, r, n, el('small', { textContent: Math.round((C.capacity(v) - C.POVER) * c * f * (col ? 3 : 1) / 1e3) + ' KB/s' })); }));
function preset(i) { const [, v, n, f, c] = PRE[i]; $('ver').value = v; $('num').value = n; $('fps').value = f; $('col').checked = c; tuned(); }
const dials = () => ({ v: +$('ver').value, n: +$('num').value, fps: +$('fps').value, col: $('col').checked });
/* anything that fits in one code gets the smallest single black and white one */
function cfg() { const c = dials(); if (box && box.length + C.POVER <= C.capacity(c.v)) { while (c.v > 5 && box.length + C.POVER <= C.capacity(c.v - 1)) c.v--; c.n = 1; c.col = false; } return c; }
function tuned() { const c = dials(); $('v-ver').textContent = size(C.capacity(c.v)); $('v-num').textContent = c.n; $('v-fps').textContent = c.fps; rebuild(); }
for (const i of ['ver', 'num', 'fps', 'col']) $(i).addEventListener('input', () => { document.querySelectorAll('[name=pre]').forEach(r => { r.checked = false; }); tuned(); try { localStorage.setItem('semaphore.tune', JSON.stringify(dials())); } catch {} });
function queue() { clearTimeout(timer); timer = setTimeout(encode, 250); }
async function encode() {
  const me = ++job; say($('senderr')); const lk = $('lock').value, isFile = $('w-file').checked;
  let meta, data;
  try {
    if (isFile) { if (!file) return blank('Choose a file to light up the code.'); if (file.size > 20e6) return blank('That file is over 20 MB. It would take too long to send this way.'); meta = { name: file.name, type: file.type }; data = new Uint8Array(await file.arrayBuffer()); }
    else { const t = $('note').value; if (!t) return blank('Write a note to light up the code.'); meta = { name: 'note.txt', type: 'text/plain', text: true }; data = new TextEncoder().encode(t); }
    let lock; if (lk === 'pass') { const p = $('pass').value; $('passnote').textContent = p && p.length < 12 ? 'Short passphrases can be guessed. Use 12 or more characters.' : ''; if (!p) return blank('Type a passphrase to lock this with.'); lock = { pass: p }; label = 'passphrase'; } else { const k = ring.find(x => x.id === lk); lock = { key: k.key }; label = k.name; }
    const b = await C.seal(meta, data, lock); if (me !== job) return; box = b; rebuild();
  } catch (e) { if (me === job) { blank(''); say($('senderr'), "Couldn't prepare that: " + e.message); } }
}
function blank(msg) { box = sender = null; $('est').textContent = msg; $('still').hidden = true; $('full').disabled = true; xshow(); const c = $('code'); c.width = c.width; }
function rebuild() {
  if (!box) return; const c = cfg(); sender = new C.Sender(box, C.capacity(c.v), c.n); seq = 0; $('full').disabled = false;
  const per = c.n * (c.col ? 3 : 1), need = C.need(sender.K), rate = per * c.fps * sender.B;
  $('est').textContent = sender.K === 1 ? `${size(box.length)}, locked with ${label}. One clear look is enough.` : `${size(box.length)}, locked with ${label}. About ${dur(need / per / c.fps)} at best (${size(rate)} a second), longer when frames are missed. This preview is still: it starts moving in full screen.`;
  $('barinfo').textContent = $('est').textContent.split('. ')[1]; $('still').hidden = need > 24; resize(); lit = null; xshow();
}
const LUT = { bw: Uint32Array.of(0xFFFFFFFF, 0xFF000000), col: Uint32Array.from({ length: 8 }, (_, i) => (0xFF000000 | (i & 1 ? 0 : 0xFF) | (i & 2 ? 0 : 0xFF00) | (i & 4 ? 0 : 0xFF0000)) >>> 0) };
/* lang: how the cells are drawn (see draw.js). Squares take the quick path below */
function paint(cv, codes, cols, rows, col, s, lang) {
  const L = self.Draw.tinted(lang, col) ? self.Draw.look(cols * (codes[0].n + Q) + Q, rows * (codes[0].n + Q) + Q) : null; // Abstract 4 in two colors: the picture's own colors
  if (self.Draw.usable(lang, s)) {
    const r = self.Draw.raster(codes.map(c => c.m), codes[0].n, cols, rows, col, s, lang, (performance.now() / 4000) % 1), t = col ? LUT.col : LUT.bw; if (cv.width !== r.w || cv.height !== r.h) { cv.width = r.w; cv.height = r.h; }
    if (paint.im?.width !== r.w || paint.im.height !== r.h) { paint.im = new ImageData(r.w, r.h); paint.px = new Uint32Array(paint.im.data.buffer); }
    const px = paint.px, src = r.px; if (L) self.Draw.tint(src, r.w, r.h, s, L, px); else for (let i = 0; i < src.length; i++) px[i] = t[src[i]]; cv.getContext('2d').putImageData(paint.im, 0, 0); return;
  }
  const n = codes[0].n, W = cols * (n + Q) + Q, H = rows * (n + Q) + Q, im = new ImageData(W, H), px = new Uint32Array(im.data.buffer).fill(0xFFFFFFFF);
  codes.forEach(({ m }, i) => {
    const cell = col ? Math.floor(i / 3) : i, x0 = Q + (cell % cols) * (n + Q), y0 = Q + Math.floor(cell / cols) * (n + Q), kill = col ? ~(255 << (i % 3) * 8) : 0xFF000000;
    for (let y = 0, k = 0; y < n; y++) for (let x = 0, o = (y0 + y) * W + x0; x < n; x++, k++, o++) if (m[k]) px[o] = (px[o] & kill) >>> 0;
  });
  if (L) for (let o = 0; o < px.length; o++) px[o] = px[o] === 0xFFFFFFFF ? L.light[o] : L.dark[o];
  const t = paint.t ||= document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').putImageData(im, 0, 0);
  if (cv.width !== W * s || cv.height !== H * s) { cv.width = W * s; cv.height = H * s; } const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, W * s, H * s);
}
let scale = 1;
function resize() {
  if (!sender) return; const c = cfg(), st = $('stage'), full = st.classList.contains('full'), dpr = devicePixelRatio || 1, w = st.clientWidth * dpr, h = (st.clientHeight - (full ? 64 : 0)) * dpr, n = c.v * 4 + 17;
  let best = 0; for (let cols = 1; cols <= c.n; cols++) { if (c.n % cols && c.n !== 3) continue; const rows = Math.ceil(c.n / cols), s = Math.min(w / (cols * (n + Q) + Q), h / (rows * (n + Q) + Q)); if (s > best) { best = s; grid = [cols, rows]; } }
  scale = Math.max(1, Math.floor(best)); langNote(); const cv = $('code'), k = best < 1 ? best : scale; cv.style.width = (grid[0] * (n + Q) + Q) * k / dpr + 'px'; lit = null;
}
new ResizeObserver(resize).observe($('stage'));
function tick(t) {
  requestAnimationFrame(tick); if (!sender || $('p-send').hidden) return; const c = cfg(), gap = 1000 / c.fps; if (lit && (sender.K === 1 || !$('stage').classList.contains('full'))) return; // the preview stays still, and so does anything that fits in one code
  if (lit && t - last < gap - 4) return; last = lit && t - last < 2 * gap ? last + gap : t; lit = 1;
  const codes = []; for (let i = c.n * (c.col ? 3 : 1); i--;) codes.push(C.qr(sender.packet(seq++), c.v)); paint($('code'), codes, ...grid, c.col, scale, $('lang').value);
}
requestAnimationFrame(tick);
let wake = null; const awake = async on => { try { if (on) wake = await navigator.wakeLock.request('screen'); else { await wake?.release(); wake = null; } } catch {} };
function full(on) { $('stage').classList.toggle('full', on); screenMode(on ? 'show' : 'off'); document.body.style.overflow = on ? 'hidden' : ''; awake(on); if (on && !N) $('stage').requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); resize(); (on ? $('exit') : $('full')).focus(); }
/* fast flashing can trigger seizures: say so first, and offer a speed that stays under three flashes a second */
const CALM = 5; let warned = false; try { warned = localStorage.getItem('semaphore.flash') === 'ok'; } catch {}
let asked = 'grid'; // which tab the warning was raised for
$('full').onclick = () => { const c = cfg(); if (!sender) return; if (warned || sender.K === 1 || c.fps <= CALM) return full(true); asked = 'grid'; $('frate').textContent = c.fps; $('flash').showModal(); };
const agree = () => { if ($('fskip').checked) { warned = true; try { localStorage.setItem('semaphore.flash', 'ok'); } catch {} } $('flash').close(); };
$('fgo').onclick = () => { agree(); (asked === 'frac' ? ffull : full)(true); }; $('fno').onclick = () => $('flash').close();
$('fcalm').onclick = () => { agree(); if (asked === 'frac') { $('fs-0').click(); ffull(true); } else { $('pre-0').click(); full(true); } }; $('exit').onclick = () => full(false);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && $('stage').classList.contains('full')) full(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('stage').classList.contains('full')) full(false); });
/* language: how the code looks. The reader needs no setting for it */
$('lang').append(...self.Draw.LANGS.map(([id, name]) => el('option', { value: id, textContent: name }))); try { const l = localStorage.getItem('semaphore.lang'); if (self.Draw.LANGS.some(x => x[0] === l)) $('lang').value = l; } catch {}
function langNote() { const l = $('lang').value, name = $('lang').selectedOptions[0]?.textContent, small = sender && l !== 'squares' && scale < self.Draw.MIN; say($('langnote'), small ? l === 'abstract4' && !cfg().col ? 'There isn’t room for Abstract 4’s dots at this size, so its cells are square, in the picture’s colors. Go full screen, or use less detail or fewer codes.' : `There isn’t room to draw ${name} at this size, so it shows squares. Go full screen, or use less detail or fewer codes.` : l === 'abstract4' ? `${self.Draw.LANGS.find(x => x[0] === l)[3]} Any P-Wave reads this. ` + (cfg().col ? 'In full color the colors carry the message, so only the picture’s light and shade show. Choose Normal or Fast to see its colors.' : 'Bold shapes and colors show best; fine detail gets lost. The picture is only decoration: it isn’t locked, so anyone who sees the code sees it.') : l !== 'squares' ? `${self.Draw.LANGS.find(x => x[0] === l)?.[3] || ''} Any P-Wave reads this. In full color it needs the camera a little closer than squares do.`.trim() : ''); picShow(); }
/* Abstract 4's picture: shrunk, and kept on this device only */
function picShow() {
  const four = $('lang').value === 'abstract4'; $('picbox').hidden = !four; if (!four) { say($('picmsg'), ''); return; } $('picback').hidden = !hasPic;
  const L = self.Draw.look(72, 48), im = new ImageData(72, 48), px = new Uint32Array(im.data.buffer); for (let i = 0; i < px.length; i++) px[i] = (0xFF000000 | L.rgb[i * 3] | L.rgb[i * 3 + 1] << 8 | L.rgb[i * 3 + 2] << 16) >>> 0; $('picthumb').getContext('2d').putImageData(im, 0, 0);
}
function picSet(p, keep) {
  self.Draw.picture(p); hasPic = !!p; lit = null;
  if (keep) try { if (p) { let t = ''; for (let i = 0; i < p.d.length; i += 8190) t += btoa(String.fromCharCode(...p.d.subarray(i, i + 8190))); localStorage.setItem('semaphore.pic', p.w + ',' + p.h + ',' + t); } else localStorage.removeItem('semaphore.pic'); } catch {}
}
try { const [w, h, d] = (localStorage.getItem('semaphore.pic') || '').split(','); if (d) picSet({ w: +w, h: +h, d: Uint8Array.from(atob(d), c => c.charCodeAt(0)) }); } catch {}
$('picfile').onchange = async () => {
  const f = $('picfile').files[0]; $('picfile').value = ''; if (!f) return;
  try {
    const bmp = await createImageBitmap(f), k = Math.min(1, 200 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k)), cv = el('canvas', { width: w, height: h }), g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h); bmp.close?.();
    const im = g.getImageData(0, 0, w, h).data, d = new Uint8Array(w * h * 3); for (let i = 0, o = 0; i < im.length; i += 4) { d[o++] = im[i]; d[o++] = im[i + 1]; d[o++] = im[i + 2]; }
    picSet({ w, h, d }, true); say($('picmsg'), ''); langNote(); xshow();
  } catch { say($('picmsg'), 'Couldn’t open that as a picture. Try a JPEG or PNG.'); }
};
$('picback').onclick = () => { picSet(null, true); say($('picmsg'), ''); langNote(); xshow(); };
$('lang').onchange = () => { try { localStorage.setItem('semaphore.lang', $('lang').value); } catch {} lit = null; langNote(); xshow(); };
$('note').oninput = queue; $('pass').oninput = queue;
$('lock').onchange = () => { $('passbox').hidden = $('lock').value !== 'pass'; encode(); };
const what = () => { $('notebox').hidden = $('w-file').checked; $('filebox').hidden = !$('w-file').checked; encode(); }; $('w-note').onchange = $('w-file').onchange = what;
$('file').onchange = () => { file = $('file').files[0] || null; $('fileinfo').textContent = file ? `${file.name}, ${size(file.size)}` : 'No file chosen.'; encode(); };
$('suggest').onclick = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; while (s.replace(/-/g, '').length < 16) { const [x] = C.rand(1); if (x < 248) { if (s.replace(/-/g, '').length % 4 === 0 && s) s += '-'; s += A[x % 31]; } } $('pass').value = s; encode(); };
$('still').onclick = async () => {
  const v = cfg().v, s = new C.Sender(box, C.capacity(v)), r = new C.Receiver(), codes = []; let i = 0;
  while (!r.done) { const p = s.packet(i++); r.add(C.Receiver.parse(p)); codes.push(C.qr(p, v)); }
  const cols = Math.ceil(Math.sqrt(codes.length)), cv = document.createElement('canvas'); paint(cv, codes, cols, Math.ceil(codes.length / cols), false, 6, $('lang').value);
  cv.toBlob(b => save('p-wave.png', b, $('senderr')), 'image/png');
};

/* ---------- video and GIF ---------- */
let making = 0;
const xo = () => { const c = cfg(), col = $('xl-col').checked && !(c.n === 1 && box && box.length + C.POVER <= C.capacity(c.v)); return { kind: ['gif', 'mp4', 'webm'].find(k => $('xk-' + k).checked), v: c.v, n: c.n, lang: $('lang').value, fps: $('xcalm').checked ? Math.min(5, c.fps) : c.fps, col, tall: $('xshape').value === 'tall', long: +$('xsize').value, ink: $('ink').value, paper: $('paper').value }; };
function xshow() {
  if (!$('xp').open || making) return; const four = self.Draw.tinted($('lang').value, box ? xo().col : $('xl-col').checked); // Abstract 4 brings its own colors
  $('inks').hidden = $('xl-col').checked || four; const bad = $('xl-col').checked || four ? '' : self.Export.readable($('ink').value, $('paper').value);
  say($('inkmsg'), bad === 'dark' ? 'Make the squares darker than the background, or cameras won’t find the code.' : bad === 'close' ? 'Those two colors are too close for a camera to tell apart.' : '');
  if (!box) { $('xest').textContent = 'Add a note or file first.'; $('xgo').disabled = true; return; }
  const e = self.Export.estimate(box, xo()); $('xwarn').hidden = xo().fps <= 5 || e.frames === 1; const big = e.bytes > 250e6; $('xgo').disabled = !!bad || big;
  $('xest').textContent = `${e.w} by ${e.h}, ${e.frames === 1 ? 'one still picture' : dur(e.secs) + ' per loop'}, about ${size(Math.round(e.bytes))}. ` + (e.plain ? four ? 'There isn’t room for Abstract 4’s dots at this size, so its cells will be square, in the picture’s colors. Choose a larger size for the dots. ' : `There isn’t room for ${$('lang').selectedOptions[0].textContent} at this size, so it will be squares. Choose a larger size to keep it. ` : four ? 'The colors come from the picture. ' : '') + (big ? 'That’s too big to make here. Use a smaller file, a smaller size, or full color.' : $('xl-col').checked ? 'Keep the original file: if a site shrinks it, full color stops working.' : four ? 'Holds up to most squashing by sites. Plain two-color squares hold up best.' : 'Holds up well when sites squash it.');
}
for (const i of ['xk-gif', 'xk-mp4', 'xk-webm', 'xl-bw', 'xl-col', 'ink', 'paper', 'xshape', 'xsize', 'xcalm']) $(i).addEventListener('input', xshow); $('xp').addEventListener('toggle', xshow);
$('pairs').append(...[['Black on white', '#000000', '#ffffff'], ['Wine on cream', '#7a1020', '#fff1d6'], ['Plum on gold', '#4a0d5e', '#ffd97a'], ['Navy on ice', '#0b2a5b', '#d8f1ff'], ['Forest on lime', '#0f3d2a', '#d9f26b'], ['Ink on coral', '#26120f', '#ff9c84']].map(([n, i, p]) => { const b = el('button', { title: n, ariaLabel: n, onclick() { $('ink').value = i; $('paper').value = p; xshow(); } }); b.style.background = `linear-gradient(135deg, ${i} 50%, ${p} 50%)`; return b; }));
$('xstop').onclick = () => { making = 0; };
$('xgo').onclick = async () => {
  const o = xo(), id = making = Date.now(); $('xgo').disabled = true; $('xstop').hidden = $('xbar').hidden = false; $('xfill').style.width = 0; say($('xmsg'), 'Making it. Keep this open.'); awake(true);
  try { const b = await self.Export.make(box, o, p => { $('xfill').style.width = p * 100 + '%'; return making === id; }); if (b) await save('p-wave.' + o.kind, b, $('xmsg')); else say($('xmsg'), 'Cancelled.'); }
  catch (e) { say($('xmsg'), 'Couldn’t make it: ' + e.message); }
  making = 0; $('xstop').hidden = $('xbar').hidden = true; awake(false); xshow();
};

/* ---------- saving ---------- */
const OK = new Set('gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig ics mp3 m4a tif tiff otf woff2 psd ai sketch step stp stl 3mf'.split(' '));
const ext = n => (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
function crc(b) { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; }
function zip(name, data) { // one stored file
  const n = new TextEncoder().encode(name), c = crc(data), L = new DataView(new ArrayBuffer(30)), D = new DataView(new ArrayBuffer(46)), E = new DataView(new ArrayBuffer(22));
  const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, c, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, n.length, true); };
  L.setUint32(0, 0x04034b50, true); common(L, 4); D.setUint32(0, 0x02014b50, true); D.setUint16(4, 20, true); common(D, 6);
  E.setUint32(0, 0x06054b50, true); E.setUint16(8, 1, true); E.setUint16(10, 1, true); E.setUint32(12, 46 + n.length, true); E.setUint32(16, 30 + n.length + data.length, true);
  return new Blob([L, n, data, D, n, E]);
}
async function save(name, blob, out) {
  try {
    if (N) {
      say(out, 'Saving…'); if (!N.saveStart(name, blob.type || '')) throw new Error('Android refused the file.');
      const step = 393216; let ok = true; // a multiple of 3, so the base64 pieces join cleanly
      for (let i = 0; ok && i < blob.size; i += step) { const b = new Uint8Array(await blob.slice(i, i + step).arrayBuffer()); let s = ''; for (let j = 0; j < b.length; j += 8192) s += String.fromCharCode.apply(null, b.subarray(j, j + 8192)); ok = N.saveChunk(btoa(s)); }
      const at = N.saveEnd(ok); if (!at) throw new Error('the phone may be out of space.'); return say(out, `Saved to Downloads as ${at}.`);
    }
    if (downloads) { await downloads.save({ filename: name, data: blob }); say(out, 'Saved ' + name + '.'); }
    else if (inClaude) say(out, "Saving isn't available in this view. Open the page in your phone's browser instead.");
    else { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); say(out, 'Saved ' + name + '.'); }
  } catch (e) { say(out, e.code === 'declined' ? 'Not saved.' : e.code === 'host_unavailable' ? "This app can't save files. Open the page in your phone's browser instead." : "Couldn't save: " + (e.message || e.code)); }
}

/* ---------- reader ---------- */
const rx = new C.Receiver(), vid = $('vid'), shot = document.createElement('canvas'), sg = shot.getContext('2d', { willReadFrequently: true });
let pool = null, stream = null, running = false, roi = null, frames = 0, miss = 0, since = 0, got = null, nk = null, out = null, run = 0, phase = 'aim', spent = 0, news = [];
function inline() { // no workers: scan in the page
  let p = null; const load = src => new Promise((r, j) => document.head.append(el('script', { src, onload: r, onerror: () => j(new Error('A part of the page did not load.')) })));
  return { busy: false, async scan(im, st) { await (p ||= load('zxing.js').then(() => load('zxing-wasm.js')).then(() => load('scan.js'))); return (kind === 'fractal' ? self.Fractal : self.Scan).scan(im, st); } };
}
function makePool() {
  return pool ||= (async () => {
    const one = () => new Promise(res => {
      let w; try { w = new Worker('worker.js'); } catch { return res(null); }
      const wait = new Map(); let id = 0; const bad = () => { res(null); for (const r of wait.values()) r([]); wait.clear(); };
      w.onerror = bad; setTimeout(() => res(null), 20000);
      w.onmessage = ({ data: d }) => { if (d.ready) return res(me); if (d.failed) return bad(); wait.get(d.id)?.(d.found); wait.delete(d.id); };
      const me = { busy: false, scan: (im, st) => new Promise(r => { wait.set(++id, r); w.postMessage({ id, w: im.width, h: im.height, buf: im.data.buffer, still: st, kind }, [im.data.buffer]); }) };
    });
    const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)), a = (await Promise.all(Array.from({ length: n }, one))).filter(Boolean);
    self.__workers = a.length; return a.length ? a : [inline()];
  })();
}
const shrink = (w, h) => Math.min(1, 1920 / Math.max(w, h)); // 4K film is cropped at full detail, then brought down to a size that reads quickly
function grab(src, x, y, w, h, k) { const a = Math.round(w * k), b = Math.round(h * k); if (shot.width !== a || shot.height !== b) { shot.width = a; shot.height = b; } sg.drawImage(src, x, y, w, h, 0, 0, a, b); return sg.getImageData(0, 0, a, b); }
async function frame(ws) {
  const w = ws.find(x => !x.busy), W = vid.videoWidth, H = vid.videoHeight; if (!w || !W) return; const now = performance.now(); tally.read++;
  const r = roi && (locked || frames++ % 12) ? roi : null, ox = r?.x || 0, oy = r?.y || 0, cw = r?.w || W, ch = r?.h || H, k = shrink(cw, ch), me = run; w.busy = true;
  let found = []; try { found = await w.scan(grab(vid, ox, oy, cw, ch, k), false); } catch (e) { say($('camerr'), e.message); } w.busy = false; if (!running || me !== run) return;
  if (vid.videoWidth !== W || vid.videoHeight !== H) { roi = null; return; } // the phone was turned: what was found belongs to the old shape
  if (found.length) {
    miss = 0; const xs = [], ys = []; for (const f of found) for (const p of [f.pos.topLeft, f.pos.topRight, f.pos.bottomLeft, f.pos.bottomRight]) { xs.push(p.x / k + ox); ys.push(p.y / k + oy); }
    let a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys); if (locked && roi) return seen(found, now, k, ox, oy, me);
    if (roi && !(r === null && found.length >= shown)) { a = Math.min(a, roi.a); b = Math.max(b, roi.b); c = Math.min(c, roi.c); d = Math.max(d, roi.d); }
    const m = Math.max(b - a, d - c) * 0.06 + 12, x = Math.max(0, Math.floor(a - m)), y = Math.max(0, Math.floor(c - m)); roi = { a, b, c, d, x, y, w: Math.min(W, Math.ceil(b + m)) - x, h: Math.min(H, Math.ceil(d + m)) - y };
  } else if (++miss > 8 && !locked) roi = null;
  seen(found, now, k, ox, oy, me);
}
function seen(found, now, k, ox, oy, me) { if (stream) aim(found, now, k, ox, oy); for (const f of found) if (running && me === run) take(f.bytes); }
/* ---- aiming: what the camera sees, against how many codes the sender says it is showing ---- */
const VER = new Map(Array.from({ length: 40 }, (_, i) => [C.capacity(i + 1), i + 1]));
let past = [], shown = 0, goodSince = 0, marks = null, buzzed = false;
const buzz = ms => { try { if (N) return N.buzz(ms); navigator.vibrate?.(ms); } catch {} };
const other = b => b[0] === 0xA7 && ((b.length === 2 && b[1] === 0xFE) || (b.length === 4 && b[1] === 3)); // a code of the other kind: a grid code seen from the Fractal tab, or a fractal's seed seen from Receive
const faint = b => b.length === 2 && b[0] === 0xA7 && b[1] === 0xFD; // a fractal block that was found but couldn't all be read
function aim(found, now, k, ox, oy) {
  const at = [], wrong = found.some(f => other(f.bytes)), dim = found.some(f => faint(f.bytes));
  for (const { bytes, pos } of found) {
    if (other(bytes) || faint(bytes)) continue;
    const q = C.Receiver.parse(bytes); if (q?.shown) shown = q.shown; const c = [pos.topLeft, pos.topRight, pos.bottomRight, pos.bottomLeft].map(p => [p.x / k + ox, p.y / k + oy]);
    const x = (c[0][0] + c[2][0]) / 2, y = (c[0][1] + c[2][1]) / 2, side = Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]), same = at.find(a => Math.hypot(a.x - x, a.y - y) < side / 2);
    if (same) same.n++; else at.push({ x, y, c, n: 1, dot: side / (kind === 'fractal' ? F.G : (VER.get(bytes.length) || 25) * 4 + 17) });
  }
  /* codes that lie across the short side of the picture have no room to get bigger: turning helps, moving closer doesn't */
  const X = at.flatMap(a => a.c.map(p => p[0])), Y = at.flatMap(a => a.c.map(p => p[1])), bw = Math.max(...X) - Math.min(...X), bh = Math.max(...Y) - Math.min(...Y), across = vid.videoWidth < vid.videoHeight ? bw > bh * 1.2 : bh > bw * 1.2;
  if (at.length) past.push({ t: now, across, all: at.length >= Math.max(1, shown) && at.every(a => a.n >= 3), n: at.length, dot: Math.min(...at.map(a => a.dot)), col: at.some(a => a.n > 1), dim });
  past = past.filter(p => now - p.t < 1500); const near = past.filter(p => now - p.t < 500), most = Math.max(0, ...near.map(p => p.n)), want = Math.max(1, shown), dot = Math.max(0, ...near.map(p => p.dot)), small = near.filter(p => p.dim).length > near.length / 2 || dot < (near.some(p => p.col) ? 5 : 3) && near.filter(p => p.all).length < near.length / 2, // small squares are fine if every layer reads anyway
     good = most >= want && !small, turn = near.at(-1)?.across;
  goodSince = good ? goodSince || now : 0; if (dot) tally.dot = dot;
  if ($('stand').checked && phase !== 'key') { if (!locked && goodSince && now - goodSince > 700 && now > lockTry && at.length >= want) { const m = Math.max(bw, bh) * 0.08 + 16, x = Math.max(0, Math.floor(Math.min(...X) - m)), y = Math.max(0, Math.floor(Math.min(...Y) - m)); roi = { a: Math.min(...X), b: Math.max(...X), c: Math.min(...Y), d: Math.max(...Y), x, y, w: Math.min(vid.videoWidth, Math.ceil(Math.max(...X) + m)) - x, h: Math.min(vid.videoHeight, Math.ceil(Math.max(...Y) + m)) - y }; lockOn(true); } else if (locked && !past.length) { lockOn(false); roi = null; lockTry = now + 2500; } } // wait a little before trying again
  if (at.length) marks = { t: now, at }; draw(marks && now - marks.t < 350 ? marks.at : [], good);
  let msg = '', ok = false;
  if (phase === 'key') msg = near.length ? "That's a file or note, not a dialectic." : 'Point at the code the other device is sharing.';
  else if (phase === 'aim') { ok = good; msg = !most ? vid.videoWidth < vid.videoHeight ? "Point at the sender's screen. If it shows two codes side by side, turn the phone sideways." : "Point at the sender's screen, filling the picture." : most < want ? `${most} of ${want} codes in view. Move back, or turn the phone sideways.` : small ? turn ? 'All in view, but small. Turn the phone sideways.' : 'All in view, but small. Move closer.' : 'Lined up. Start when you’re ready.'; if (good && $('auto').checked && now - goodSince > 800) begin(); }
  else { const lost = !past.length; msg = lost ? 'Lost the code. Get it back in the picture.' : Math.max(...past.map(p => p.n)) < want ? `Only ${Math.max(...past.map(p => p.n))} of ${want} codes in view. Move back a little.` : small ? turn ? 'Reading, but small. Turn the phone sideways for more speed.' : 'Reading, but small. Move closer for more speed.' : 'Good. Hold it there.'; ok = !lost && good; if (lost && !buzzed) buzz(80); buzzed = lost; rates(now, lost); }
  if (dim && !most && phase !== 'key') { msg = 'Found the carpet, but it’s too small or blurred to read. Move closer and hold steady.'; ok = false; }
  if (wrong && !most && phase !== 'key') { msg = kind === 'fractal' ? 'That’s a grid code. Close this and read it from the Receive tab.' : 'That’s a fractal. Close this and read it from the Fractal tab.'; ok = false; }
  const a = $('aim'); if (a.textContent !== msg) a.textContent = msg; a.classList.toggle('ok', ok);
}
let drawn = 0;
function draw(at, good) { // small and, while receiving, only a few times a second: reading comes first
  const t = performance.now(); if (phase === 'go' && t - drawn < 300) return; drawn = t;
  const c = $('marks'), g = c.getContext('2d'), W = vid.videoWidth, H = vid.videoHeight, k = 480 / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.scale(k, k);
  g.lineWidth = Math.max(W, H) / 130; g.lineJoin = 'round'; g.strokeStyle = good ? '#3ddc62' : '#ffcf33'; for (const { c: p } of at) { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.stroke(); }
}
/* speed over the last three seconds, so the person can feel out the best spot */
let rated = 0;
function rates(now, lost) {
  if (now - rated < 300) return; rated = now;
  news = news.filter(t => now - t < 3000); { const p = rx.progress * 100; $('lpct').textContent = Math.floor(p) + '%'; $('lfill').style.width = p + '%'; } if (!since || rx.session == null || rx.done) return;
  const rate = news.length * rx.B / Math.min(3, Math.max(0.5, (now - since) / 1000)), left = Math.max(0, C.need(rx.K) - rx.seen.size) * rx.B;
  $('lrate').textContent = size(Math.round(rate)) + '/s'; $('leta').textContent = !left ? 'Filling the last gaps' : !lost && rate > 200 ? `About ${dur(left / rate)} to go` : 'Waiting for the code';
}
function begin() {
  if (!stream || phase !== 'aim') return; phase = 'go'; tally = fresh(); past = []; news = []; since = 0; buzzed = true; $('start').hidden = $('autobox').hidden = true; $('live').hidden = false; $('lrate').textContent = $('leta').textContent = ''; buzz(40);
  screenMode('receive'); try { screen.orientation.lock(screen.orientation.type).catch(() => {}); } catch {} // keep the view from spinning mid-transfer
}
/* ---- taking in codes ---- */
function keyIn(bytes) { const q = C.Receiver.parse(bytes); if (q) return q.type === 'key' ? q : null; return bytes.length < 400 ? parseKey(new TextDecoder().decode(bytes)) : null; }
function offerKey(q) {
  if (nk) return; const spot = $('p-keys').hidden ? $('p-get') : $('p-keys'), had = ring.find(k => b64(k.key) === b64(q.key));
  if (had) { stopCam(); $(spot.id === 'p-keys' ? 'keymsg' : 'stat').textContent = `You already have “${had.name}”.`; return; }
  nk = q; stopCam(); spot.lastElementChild.prepend($('newkey')); const sug = suggest(q.name); $('nkmsg').textContent = `The other device calls it “${tidy(q.name) || 'nothing'}”.${sug === tidy(q.name) ? '' : ' Here it gets the next free letter, unless you give it a name.'} Once added, you can open whatever is sent in it. Add it only if you trust the person sharing it.`; $('nkname').value = sug; $('newkey').hidden = false; nkCheck(); ($('nkadd').disabled ? $('nkname') : $('nkadd')).focus(); $('newkey').scrollIntoView({ block: 'center' });
}
function take(bytes) {
  const key = keyIn(bytes); if (key) return offerKey(key);
  const q = C.Receiver.parse(bytes); if (!q || got || (stream && phase !== 'go')) return;
  const now = performance.now(); $('camerr').hidden = true; if (rx.session !== q.session) spent = since = 0; if (!rx.add(q)) return; since ||= now; news.push(now); tally.lo = Math.min(tally.lo, q.seq); tally.hi = Math.max(tally.hi, q.seq); tally.got++;
  const s = (spent + now - since) / 1000, p = rx.progress; if (stream && !rx.done) return; // the camera view has its own readout
  $('pct').textContent = Math.floor(p * 100) + '%'; $('fill').style.width = p * 100 + '%';
  if (rx.done) { got = rx.done; $('stat').textContent = `${size(got.length)} received${!stream ? ' from the recording' : s > 0.5 ? ` in ${dur(s)} (${size(Math.round(got.length / s))} a second)` : ''}.`; say($('tech'), details()); if (stream) buzz(250); stopCam(); unlock(); }
  else if (rx.seen.size >= C.need(rx.K)) $('stat').textContent = `${rx.seen.size} pieces. Nearly there, filling the last gaps.`;
  else $('stat').textContent = `${rx.seen.size} pieces of about ${C.need(rx.K)}.`;
}
async function unlock(pass) {
  say($('needErr')); try {
    const { mode, keyId } = C.peek(got); let lock;
    if (mode === 1) { if (pass == null) { $('needmsg').textContent = 'Type the passphrase the sender used.'; $('unlock').hidden = false; $('need').hidden = false; return; } lock = { pass }; }
    else { const k = ring.find(x => x.id === keyId); if (!k) { $('needmsg').textContent = `It was sent in a dialectic this device doesn't have (ID ${keyId}). Ask the sender to share it, add it under Dialectics or scan it here, and this will open.`; $('unlock').hidden = true; $('need').hidden = false; return; }
      if ($('hear').value && $('hear').value !== keyId) { $('needmsg').textContent = `It was sent in “${k.name}”, and you're listening for something else. Choose “Any of mine” or “${k.name}” to open it.`; $('unlock').hidden = true; $('need').hidden = false; return; } lock = { key: k.key }; }
    const r = await C.open(got, lock); $('need').hidden = true; present(r);
  } catch (e) { $('need').hidden = false; say($('needErr'), e.wrongKey ? "That passphrase doesn't open it. Check for typos and try again." : e.message); }
}
function present({ meta, data }) {
  const name = String(meta.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_').slice(-120), e = ext(name), body = $('rbody'), type = String(meta.type || ''); body.replaceChildren();
  out = { name, data, text: null }; $('rname').textContent = meta.text ? 'Note received' : name; $('rinfo').textContent = `${size(data.length)}. Unlocked, and checked that nothing was altered.`;
  if (meta.text) { out.text = new TextDecoder().decode(data); body.append(el('pre', { textContent: out.text })); }
  else if (/^image\/(png|jpeg|gif|webp)$/.test(type)) body.append(el('img', { src: URL.createObjectURL(new Blob([data], { type })), alt: 'Received picture' }));
  $('copy').hidden = !meta.text; $('save').textContent = OK.has(e) || !inClaude ? 'Save file' : 'Save inside a .zip'; say($('savemsg')); $('result').hidden = false; self.__result = out;
}
$('save').onclick = () => { const z = inClaude && !OK.has(ext(out.name)); save(z ? out.name + '.zip' : out.name, z ? zip(out.name, out.data) : new Blob([out.data]), $('savemsg')); };
$('copy').onclick = async () => { try { await copyText(out.text); say($('savemsg'), 'Copied.'); } catch { say($('savemsg'), 'Copying was blocked. Select the text instead.'); } };
$('unlock').onsubmit = e => { e.preventDefault(); unlock($('pass-in').value); };
function nkCheck() { const bad = nameProblem($('nkname').value); say($('nkerr'), bad); $('nkadd').disabled = !!bad; }
$('nkname').oninput = nkCheck; $('nkname').onkeydown = e => { if (e.key === 'Enter' && !$('nkadd').disabled) $('nkadd').click(); };
$('nkadd').onclick = async () => { $($('p-keys').hidden ? 'stat' : 'keymsg').textContent = await addKey(nk.key, $('nkname').value); nk = null; $('newkey').hidden = true; if (got && $('result').hidden) unlock(); }; $('nkno').onclick = () => { $('newkey').hidden = true; nk = null; };
function clear() { say($('tech')); rx.reset(); got = out = null; roi = null; $('result').hidden = $('need').hidden = true; $('pass-in').value = ''; $('pct').textContent = '0%'; $('fill').style.width = 0; $('lpct').textContent = '0%'; $('lfill').style.width = 0; spent = since = 0; $('stat').textContent = 'Nothing received yet.'; }
$('drop').onclick = clear;
$('again').onclick = () => { clear(); openCam('aim'); };
function stopCam() {
  const live = !!stream; lockOn(false); running = false; run++; stream?.getTracks().forEach(t => t.stop()); stream = null; vid.pause(); vid.srcObject = null; if (vid.src) { URL.revokeObjectURL(vid.src); vid.removeAttribute('src'); }
  if (since) spent += performance.now() - since; since = 0; $('view').hidden = true; awake(false);
  if (live || !$('eye').hidden) { $('eye').hidden = true; document.body.style.overflow = ''; screenMode('off'); try { screen.orientation.unlock(); } catch {} if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
  const part = rx.session != null && !rx.done; if (part) { const p = rx.progress * 100; $('pct').textContent = Math.floor(p) + '%'; $('fill').style.width = p + '%'; } $('cam').textContent = part ? 'Open camera to carry on' : 'Open camera'; if (part && live) $('stat').textContent = `${rx.seen.size} pieces of about ${C.need(rx.K)}. Paused, nothing is lost.`;
}
async function pumpVid() {
  const me = ++run; running = true; roi = null; past = []; shown = goodSince = 0; marks = null; awake(true);
  const film = !stream; if (film) vid.pause(); const ws = await makePool(); if (!running || me !== run) return;
  let held = false; const resume = () => { if (held && running && me === run) { held = false; vid.play().catch(() => {}); } };
  /* a recording waits for the readers, so no frame is skipped; a live camera can't wait */
  const next = () => {
    if (!running || me !== run) return; tally.seen++; frame(ws).then(film ? resume : () => {});
    if (film && !ws.some(x => !x.busy) && !vid.ended) { held = true; vid.pause(); }
    vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(next) : requestAnimationFrame(next);
  };
  if (film) { vid.currentTime = 0; vid.play().catch(() => {}); } next();
}
async function openCam(want) {
  const err = want === 'key' ? $('keymsg') : $('camerr'); say($('camerr')); $('keymsg').textContent = ''; if (out && want !== 'key') clear(); phase = want;
  $('start').hidden = $('autobox').hidden = want === 'key'; $('live').hidden = true; $('start').textContent = rx.session != null && !rx.done ? 'Carry on receiving' : 'Start receiving'; $('aim').textContent = 'Opening the camera…'; $('aim').className = '';
  $('lens').prepend(vid); $('eye').hidden = false; document.body.style.overflow = 'hidden'; screenMode('camera'); if (!N) $('eye').requestFullscreen?.().catch(() => {}); $('shut').focus(); const me = ++run;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NotAllowedError' });
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: $('fast').checked ? 60 : 30 } } });
    if (me !== run) return s.getTracks().forEach(t => t.stop()); // closed while the camera was still opening
    stream = s; vid.srcObject = s; vid.loop = false; vid.playbackRate = 1; await vid.play(); pumpVid();
  } catch (e) { if (me !== run) return; stopCam(); err.hidden = false; err.textContent = e.name === 'NotFoundError' ? 'No camera found on this device.' : e.name === 'NotAllowedError' && N ? "P-Wave isn't allowed to use the camera. Turn it on in Android Settings, Apps, P-Wave, Permissions." : e.name === 'NotAllowedError' ? "The camera isn't available here. If you're in the Claude app, open this page in Chrome or Safari and allow the camera. Or use a picture or video instead." : "The camera didn't start: " + e.message; }
}
const fresh = () => ({ t: performance.now(), seen: 0, read: 0, got: 0, lo: Infinity, hi: -1, dot: 0 }); let tally = fresh();
/* what held a transfer back, in one line */
function details() {
  if (!stream) return ''; const s = Math.max(0.5, (performance.now() - tally.t) / 1000), set = stream.getVideoTracks()[0]?.getSettings?.() || {}, n = x => Math.round(x / s);
  return `Camera ${vid.videoWidth}×${vid.videoHeight}${set.frameRate ? ` at ${Math.round(set.frameRate)}` : ''}: ${n(tally.seen)} pictures a second came in, ${n(tally.read)} were read. ` + (tally.hi > tally.lo ? `Caught ${Math.min(100, Math.round(100 * tally.got / (tally.hi - tally.lo + 1)))}% of the codes shown. ` : '') + (tally.dot ? `Squares ${tally.dot.toFixed(1)} pixels wide.` : '') + (locked ? ' Locked on.' : '');
}
/* on a stand: once lined up, hold the focus and read only the code's own area. Let go if the code is lost */
let locked = false, lockTry = 0;
function lockOn(on) {
  if (on === locked) return; locked = on; const t = stream?.getVideoTracks()[0], modes = t?.getCapabilities?.().focusMode || [], label = $('stand').closest('label'); label.classList.toggle('on', on); $('standtxt').textContent = on ? 'Locked on' : 'Phone is on a stand';
  if (!t) return; const d = t.getSettings?.().focusDistance; if (on ? modes.includes('manual') && d > 0 : modes.includes('continuous')) t.applyConstraints({ advanced: [on ? { focusMode: 'manual', focusDistance: d } : { focusMode: 'continuous' }] }).catch(() => {});
}
$('stand').onchange = () => { if (!$('stand').checked) lockOn(false); lockTry = 0; };
try { $('fast').checked = localStorage.getItem('semaphore.fast') === '1'; } catch {} $('fast').onchange = () => { try { localStorage.setItem('semaphore.fast', $('fast').checked ? '1' : '0'); } catch {} };
$('cam').onclick = () => openCam('aim'); $('start').onclick = begin; $('shut').onclick = stopCam;
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('eye').hidden) stopCam(); });
vid.addEventListener('resize', () => { lockOn(false); roi = null; past = []; marks = null; }); // the picture changes shape when the phone turns
try { $('auto').checked = localStorage.getItem('semaphore.auto') === '1'; } catch {} $('auto').onchange = () => { try { localStorage.setItem('semaphore.auto', $('auto').checked ? '1' : '0'); } catch {} };
/* a GIF made here holds many codes: read every picture in it */
async function readGif(f) {
  const d = new ImageDecoder({ data: await f.arrayBuffer(), type: 'image/gif' }); await d.tracks.ready; const n = d.tracks.selectedTrack.frameCount, ws = await makePool(), me = ++run; let any = false;
  for (let i = 0; i < n && !got && !nk && me === run; i++) { const { image: v } = await d.decode({ frameIndex: i }), k = shrink(v.displayWidth, v.displayHeight), im = grab(v, 0, 0, v.displayWidth, v.displayHeight, k); v.close(); const r = await ws[0].scan(im, false); any ||= r.length > 0; r.forEach(x => take(x.bytes)); }
  d.close(); return any;
}
async function readPicture(f) { const b = await createImageBitmap(f), ws = await makePool(), k = Math.min(1, Math.sqrt(16e6 / (b.width * b.height))), W = Math.round(b.width * k), H = Math.round(b.height * k); shot.width = W; shot.height = H; sg.drawImage(b, 0, 0, W, H); return ws[0].scan(sg.getImageData(0, 0, W, H), true); }
$('load').onchange = async () => {
  const f = $('load').files[0]; $('load').value = ''; if (!f) return; stopCam(); if (out) clear(); say($('camerr'));
  if (f.type.startsWith('image/')) {
    $('stat').textContent = 'Reading the picture…';
    if (f.type === 'image/gif' && self.ImageDecoder) { try { const any = await readGif(f); if (!got && !nk) say($('camerr'), any ? 'Read part of it, but some codes were too damaged. A larger or less squashed copy may work.' : "Couldn't find a code in that GIF."); } catch (e) { say($('camerr'), "Couldn't read that GIF: " + e.message); } return; }
    try { const r = await readPicture(f); r.forEach(x => take(x.bytes)); if (!got && !nk) say($('camerr'), r.some(x => other(x.bytes)) ? kind === 'fractal' ? 'That’s a grid code. Load it from the Receive tab.' : 'That’s a fractal. Load it from the Fractal tab.' : r.length ? 'Read part of it. Load another picture, closer or sharper, to add the rest.' : "Couldn't find a code in that picture. Try a sharper one with the whole code in view."); }
    catch (e) { say($('camerr'), "Couldn't read that picture: " + e.message); } return;
  }
  $('view').prepend(vid); $('view').hidden = false; $('stat').textContent = 'Reading the recording…'; vid.src = URL.createObjectURL(f); vid.loop = false; let pass = 0;
  vid.onended = () => { if (!running || stream || got) return; if (++pass < 4) { vid.playbackRate = [1, 0.4, 0.15, 0.0625][pass]; vid.play().catch(() => {}); } else { stopCam(); say($('camerr'), rx.session == null ? "Couldn't find a code in that video." : 'The video ran out before everything arrived. Load a longer one and it will carry on from here.'); } };
  try { vid.playbackRate = 1; await vid.play(); pumpVid(); } catch { stopCam(); say($('camerr'), "This browser can't play that video."); }
};

/* ---------- Android app ---------- */
if (N) {
  $('where').textContent = "Dialectics are kept in this phone's secure storage, inside this app only. Uninstalling the app deletes them, so copy a backup somewhere safe.";
  /* something arrived through another app's Share button */
  self.pwaveShared = async () => {
    const s = JSON.parse(N.shared() || 'null'); if (!s) return; if (!$('eye').hidden) stopCam(); show('send');
    if (s.text != null) { $('w-note').checked = true; $('note').value = s.text; return what(); }
    $('w-file').checked = true; $('notebox').hidden = true; $('filebox').hidden = false; file = null; blank(`Opening ${s.name}…`); $('fileinfo').textContent = s.name;
    try { if (s.size > 20e6) file = { name: s.name, size: s.size }; else { const r = await fetch('shared?' + Date.now()); if (!r.ok) throw 0; file = new File([await r.blob()], s.name, { type: s.type }); } $('fileinfo').textContent = `${s.name}, ${size(file.size)}`; encode(); }
    catch { blank(''); say($('senderr'), "Couldn't open what was shared. Try choosing the file here instead."); }
  };
  /* the phone's Back: close what is open, then go to the first tab, then leave */
  self.pwaveBack = () => { if ($('flash').open) { $('flash').close(); return true; } if (!$('eye').hidden) { stopCam(); return true; } if ($('stage').classList.contains('full')) { full(false); return true; } if ($('fstage').classList.contains('full')) { ffull(false); return true; } if ($('p-send').hidden) { show('send'); return true; } return false; };
}
/* ---------- the Fractal tab: a writer of its own. Its reader is the camera above, set to look for fractals ---------- */
const F = self.Fractal, FS = [['Calm', 5], ['Steady', 10], ['Quick', 15]]; let fbox = null, fsend = null, fseq = 0, flast = 0, flit = 0, fjob = 0, ffile = null, ftimer = 0, flabel = '';
$('fblocks').append(...[1, 2, 4, 8].map((n, i) => el('label', {}, el('input', { type: 'radio', name: 'fb', id: 'fb-' + n, value: n, checked: i === 0 }), String(n))));
$('fspeeds').append(...FS.map(([n, f], i) => el('label', {}, el('input', { type: 'radio', name: 'fs', id: 'fs-' + i, value: i, checked: i === (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1) }), n, el('small', { textContent: f + ' a second' }))));
/* a message that fits in one block is shown as one block, in two colors, and never moves */
const fcfg = () => { const c = { n: +document.querySelector('[name=fb]:checked').value, fps: FS[+document.querySelector('[name=fs]:checked').value][1], col: $('fcol').checked }; if (fbox && fbox.length + C.POVER <= F.CAP) { c.n = 1; c.col = false; } return c; };
function fqueue() { clearTimeout(ftimer); ftimer = setTimeout(fencode, 250); }
function fblank(msg) { fbox = fsend = null; $('fest').textContent = msg; $('ffull').disabled = true; $('fsmall').hidden = true; const c = $('fcode'); c.width = c.width; }
async function fencode() {
  const me = ++fjob; say($('ferr'));
  try {
    let meta, data; const k = ring.find(x => x.id === $('flock').value) || ring[0]; if (!k) return fblank('');
    if ($('fw-file').checked) { if (!ffile) return fblank('Choose a file to light up the carpet.'); if (ffile.size > 20e6) return fblank('That file is over 20 MB. It would take too long to send this way.'); meta = { name: ffile.name, type: ffile.type }; data = new Uint8Array(await ffile.arrayBuffer()); }
    else { const t = $('fnote').value; if (!t) return fblank('Write a note to light up the carpet.'); meta = { name: 'note.txt', type: 'text/plain', text: true }; data = new TextEncoder().encode(t); }
    const b = await C.seal(meta, data, { key: k.key }); if (me !== fjob) return; fbox = b; flabel = k.name; fbuild();
  } catch (e) { if (me === fjob) { fblank(''); say($('ferr'), "Couldn't prepare that: " + e.message); } }
}
function fbuild() {
  if (!fbox) return; const c = fcfg(); fsend = new C.Sender(fbox, F.CAP, c.n); fseq = 0; flit = 0; $('ffull').disabled = false; const per = c.n * (c.col ? 3 : 1), need = C.need(fsend.K);
  $('fest').textContent = fsend.K === 1 ? `${size(fbox.length)}, locked with ${flabel}. One clear look is enough.` : `${size(fbox.length)}, locked with ${flabel}. About ${dur(need / per / c.fps)} at best (${size(per * c.fps * fsend.B)} a second), longer when frames are missed. This preview is still: it starts moving in full screen.`;
  $('fbarinfo').textContent = $('fest').textContent.split('. ')[1];
}
function fpaint(r, col) {
  const st = $('fstage'), dpr = devicePixelRatio || 1, w = st.clientWidth * dpr, h = (st.clientHeight - (st.classList.contains('full') ? 64 : 0)) * dpr, best = Math.min(w / r.w, h / r.h), s = Math.max(1, Math.floor(best)), cv = $('fcode');
  const im = new ImageData(r.w, r.h), px = new Uint32Array(im.data.buffer), t = col ? LUT.col : LUT.bw; for (let i = 0; i < px.length; i++) px[i] = t[r.px[i]];
  const c = fpaint.t ||= document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').putImageData(im, 0, 0);
  if (cv.width !== r.w * s || cv.height !== r.h * s) { cv.width = r.w * s; cv.height = r.h * s; } const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, cv.width, cv.height);
  cv.style.width = r.w * (best < 1 ? best : s) / dpr + 'px'; $('fsmall').hidden = best >= 3;
}
function ftick(t) {
  requestAnimationFrame(ftick); if (!fsend || $('p-frac').hidden || $('fw').hidden) return; const c = fcfg(), gap = 1000 / c.fps, st = $('fstage'); if (flit && (fsend.K === 1 || !st.classList.contains('full'))) return; // the preview stays still
  if (flit && t - flast < gap - 4) return; flast = flit && t - flast < 2 * gap ? flast + gap : t; flit = 1;
  const list = []; for (let i = c.n * (c.col ? 3 : 1); i--;) list.push(F.encode(fsend.packet(fseq++))); fpaint(F.cells(list, c.n, c.col, st.clientHeight > st.clientWidth * 1.2), c.col);
}
requestAnimationFrame(ftick); new ResizeObserver(() => { flit = 0; }).observe($('fstage'));
function ffull(on) { $('fstage').classList.toggle('full', on); screenMode(on ? 'show' : 'off'); document.body.style.overflow = on ? 'hidden' : ''; awake(on); if (on && !N) $('fstage').requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); flit = 0; (on ? $('fexit') : $('ffull')).focus(); }
$('ffull').onclick = () => { const c = fcfg(); if (!fsend) return; if (warned || fsend.K === 1 || c.fps <= CALM) return ffull(true); asked = 'frac'; $('frate').textContent = c.fps; $('flash').showModal(); };
$('fexit').onclick = () => ffull(false);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && $('fstage').classList.contains('full')) ffull(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('fstage').classList.contains('full')) ffull(false); });
$('fnote').oninput = fqueue; $('flock').onchange = fencode; $('fcol').onchange = fbuild; for (const r of document.querySelectorAll('[name=fb],[name=fs]')) r.onchange = fbuild;
const fwhat = () => { $('fnotebox').hidden = $('fw-file').checked; $('ffilebox').hidden = !$('fw-file').checked; fencode(); }; $('fw-note').onchange = $('fw-file').onchange = fwhat;
$('ffile').onchange = () => { ffile = $('ffile').files[0] || null; $('ffileinfo').textContent = ffile ? `${ffile.name}, ${size(ffile.size)}` : 'No file chosen.'; fencode(); };
$('fm-w').onchange = $('fm-r').onchange = () => { const r = $('fm-r').checked; $('fw').hidden = r; $('fr').hidden = !r; if (!r) { stopCam(); flit = 0; } };
loadKeys().then(() => { drawKeys(); fencode(); preset(pick); if (tune) { $('ver').value = tune.v; $('num').value = tune.n; $('fps').value = tune.fps; $('col').checked = !!tune.col; tuned(); } encode(); self.pwaveShared?.(); });
}
