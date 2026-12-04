// Reads a Call of Duty "Combat Record" screenshot in the browser: which tab is selected
// (Lifetime / Season NN), whether it's Ranked Play, and the wins, losses, eliminations,
// deaths and both ratios. Then it checks the ratios against the counts.
// Nothing leaves the player's device: OCR runs locally with Tesseract.js.

// Pinned so a changed copy on the CDN can't slip in. Update deliberately (and the CSP in index.html).
const TJS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/';
const CORE = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1';
const LANG = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';

// ---------- pixels ----------
// img: { width, height, data } RGBA, like ImageData.
const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const isWhite = ([r, g, b]) => Math.min(r, g, b) >= 150 && Math.max(r, g, b) - Math.min(r, g, b) <= 60;
const isInk = ([r, g, b]) => Math.max(r, g, b) >= 120;
const clampBox = (img, b) => ({ x0: Math.max(0, Math.floor(b.x0)), y0: Math.max(0, Math.floor(b.y0)), x1: Math.min(img.width, Math.ceil(b.x1)), y1: Math.min(img.height, Math.ceil(b.y1)) });

// Bilinear sample, so enlarged small screenshots stay smooth for OCR.
function smooth(img, fx, fy) {
  const x = Math.min(Math.max(fx, 0), img.width - 1), y = Math.min(Math.max(fy, 0), img.height - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, img.width - 1), y1 = Math.min(y0 + 1, img.height - 1), dx = x - x0, dy = y - y0;
  const a = px(img, x0, y0), b = px(img, x1, y0), c = px(img, x0, y1), d = px(img, x1, y1);
  return a.map((v, i) => v * (1 - dx) * (1 - dy) + b[i] * dx * (1 - dy) + c[i] * (1 - dx) * dy + d[i] * dx * dy);
}
// Grey copy of a region, dark text on white, scaled up `k` times for OCR.
// mode 'max': any bright colour counts as text (cyan wins, red losses, white).  'white': only white text.
function prep(img, box, mode, k = 1) {
  const b = clampBox(img, box), w = b.x1 - b.x0, h = b.y1 - b.y0;
  const W = Math.max(1, w * k), H = Math.max(1, h * k), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = k === 1 ? px(img, b.x0 + x, b.y0 + y) : smooth(img, b.x0 + (x + 0.5) / k - 0.5, b.y0 + (y + 0.5) / k - 0.5);
    const v = mode === 'white' ? (isWhite(p) ? 0 : 255) : 255 - Math.max(...p);
    const i = (y * W + x) * 4; out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
  }
  return { width: W, height: H, data: out, box: b, k };
}
// Share of text pixels in a box that are white (selected tab) rather than coloured (other tabs).
function whiteShare(img, box) {
  const b = clampBox(img, box); let ink = 0, white = 0;
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { const p = px(img, x, y); if (isInk(p)) { ink++; if (isWhite(p)) white++; } }
  return ink ? white / ink : 0;
}

// ---------- words ----------
const norm = t => String(t).toUpperCase().replace(/[‘’'"`]/g, '').trim();
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const like = (w, target, tol = target.length > 5 ? 2 : 1) => lev(norm(w.text).replace(/[^A-Z/]/g, ''), target) <= tol;
const H = w => w.y1 - w.y0, CX = w => (w.x0 + w.x1) / 2, CY = w => (w.y0 + w.y1) / 2;
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const digits = t => { const s = norm(t).replace(/[O]/g, '0').replace(/[IL|]/g, '1').replace(/,/g, ''); return /^\d+$/.test(s) ? Number(s) : null; };

// The number printed under a label (nearest, overlapping horizontally, within a few label heights).
function valueBelow(words, label) {
  const h = H(label);
  const c = words.filter(w => w !== label && digits(w.text) != null && w.y0 >= label.y1 - h * 0.2 && w.y0 <= label.y1 + h * 5 && overlap(w, { x0: label.x0 - h, x1: label.x1 + h }) > 0);
  c.sort((a, b) => (a.y0 - b.y0) || (Math.abs(CX(a) - CX(label)) - Math.abs(CX(b) - CX(label))));
  return c[0] ? digits(c[0].text) : null;
}

// ---------- the season tab ----------
function readTabs(img, words) {
  const tabs = words.filter(w => like(w, 'SEASON') || like(w, 'LIFETIME'));
  if (!tabs.length) return { error: 'tabs' };
  // The tab row is the line with the most tab words.
  let row = [];
  for (const t of tabs) { const same = tabs.filter(u => Math.abs(CY(u) - CY(t)) < H(t) * 0.8); if (same.length > row.length) row = same; }
  const h = Math.max(...row.map(H)), y0 = Math.min(...row.map(w => w.y0)) - h * 0.4, y1 = Math.max(...row.map(w => w.y1)) + h * 0.4;
  // Each slot: the tab word plus its number just to the right.
  const slots = row.sort((a, b) => a.x0 - b.x0).map(t => {
    const life = like(t, 'LIFETIME');
    const numW = life ? null : words.find(w => w !== t && Math.abs(CY(w) - CY(t)) < h * 0.6 && w.x0 >= t.x1 - 2 && w.x0 - t.x1 < h * 1.5);
    const num = numW ? digits(numW.text.replace(/S/gi, '5')) : null;
    const box = { x0: t.x0, x1: numW ? numW.x1 : t.x1 + (t.x1 - t.x0) * 0.45, y0, y1 };
    return { life, num, box, white: whiteShare(img, box) > 0.5 };
  });
  // Selected tab = white text. OCR can miss it (a cursor over it, say), so also look for white text
  // in the row that no coloured tab covers.
  let sel = slots.find(s => s.white);
  if (!sel) {
    const cols = [];
    for (let x = 0; x < img.width; x++) { let n = 0; for (let y = Math.max(0, Math.floor(y0)); y < Math.min(img.height, y1); y++) if (isWhite(px(img, x, y))) n++; cols.push(n >= 2); }
    const segs = []; let start = -1, gap = 0;
    for (let x = 0; x <= cols.length; x++) {
      if (x < cols.length && cols[x]) { if (start < 0) start = x; gap = 0; }
      else if (start >= 0 && (++gap > h || x === cols.length)) { segs.push({ x0: start, x1: x - gap + 1 }); start = -1; gap = 0; }
    }
    const left = Math.min(...slots.map(s => s.box.x0)) - h * 12, right = Math.max(...slots.map(s => s.box.x1)) + h * 12;
    const free = segs.filter(s => s.x1 - s.x0 >= h * 2 && s.x0 > left && s.x1 < right && !slots.some(t => overlap(t.box, s) > (s.x1 - s.x0) * 0.3));
    free.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0));
    if (free[0]) { sel = { life: false, num: null, box: { ...free[0], y0, y1 }, white: true, found: 'color' }; slots.push(sel); slots.sort((a, b) => a.box.x0 - b.box.x0); }
  }
  if (!sel) return { error: 'selected' };
  if (sel.life) return { lifetime: true };
  // Tabs run Lifetime, newest season … oldest, one apart, so every other tab predicts the selected number.
  const k = slots.indexOf(sel), votes = new Map();
  slots.forEach((s, i) => { if (s !== sel && !s.life && s.num != null) { const v = s.num + (i - k); votes.set(v, (votes.get(v) || 0) + 1); } });
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  return { sel, inferred: best && best[1] >= 2 ? best[0] : null, read: sel.num, h };
}

// ---------- main ----------
// ocr(image, { psm, whitelist }) → [{ text, conf, x0, y0, x1, y1 }] in that image's pixels.
export async function analyze(img, ocr) {
  const res = { ok: false, problems: [], notes: [] };
  const scale = Math.min(3, Math.max(1, Math.ceil(2400 / img.width)));
  const full = prep(img, { x0: 0, y0: 0, x1: img.width, y1: img.height }, 'max', scale);
  const words = (await ocr(full, { psm: 11 })).map(w => ({ ...w, x0: w.x0 / scale, x1: w.x1 / scale, y0: w.y0 / scale, y1: w.y1 / scale })).filter(w => norm(w.text));
  const find = t => words.filter(w => like(w, t));

  if (!find('COMBAT').length && !find('RECORD').length) res.problems.push('This doesn’t look like the Combat Record screen.');
  // Ranked Play: the top menu tab is white when it's selected.
  const top = find('RANKED').filter(w => w.y0 < img.height * 0.15);
  const mp = find('MULTIPLAYER').filter(w => w.y0 < img.height * 0.15);
  if (top.length) res.ranked = whiteShare(img, top[0]) > 0.5;
  else res.ranked = !mp.some(w => whiteShare(img, w) > 0.5) && find('RANKED').length > 0;
  if (!res.ranked) res.problems.push('Ranked Play isn’t selected. Switch the top menu to Ranked Play.');

  const tab = readTabs(img, words);
  if (tab.lifetime) res.problems.push('Lifetime is selected. Pick the season tab instead.');
  else if (tab.error) res.problems.push('Couldn’t find the season tabs. Include the whole top of the screen.');
  else {
    if (tab.sel.white && tab.read == null && tab.inferred == null) {
      // Last try: read only the white text of the selected tab.
      const crop = prep(img, { x0: tab.sel.box.x0 - tab.h, x1: tab.sel.box.x1 + tab.h, y0: tab.sel.box.y0, y1: tab.sel.box.y1 }, 'white', 3);
      const t = (await ocr(crop, { psm: 7 })).map(w => norm(w.text)).join(' ');
      const m = t.match(/(\d{1,2})\s*$/); if (m) tab.read = Number(m[1]);
    }
    res.season = tab.inferred ?? tab.read;
    if (tab.inferred != null && tab.read != null && tab.read !== tab.inferred) res.notes.push(`Tab text read as ${tab.read}; tab order says ${tab.inferred}.`);
    if (res.season == null) res.problems.push('Couldn’t tell which season is selected. Take the screenshot again without the cursor over the tabs.');
  }

  const wins = find('WINS'), losses = find('LOSSES'), deaths = find('DEATHS');
  const dl = deaths.sort((a, b) => b.y0 - a.y0)[0];
  const elimL = dl && words.filter(w => (like(w, 'ELIMINATIONS') || like(w, 'KILLS')) && Math.abs(CY(w) - CY(dl)) < H(dl) && w.x1 <= dl.x0).sort((a, b) => b.x1 - a.x1)[0];
  const wl = wins[0], ll = losses.sort((a, b) => b.y0 - a.y0)[0];
  res.wins = wl ? valueBelow(words, wl) : null;
  res.losses = ll ? valueBelow(words, ll) : null;
  res.elims = elimL ? valueBelow(words, elimL) : null;
  res.deaths = dl ? valueBelow(words, dl) : null;
  for (const [k, n] of [['wins', 'wins'], ['losses', 'losses'], ['elims', 'eliminations'], ['deaths', 'deaths']]) if (res[k] == null) res.problems.push(`Couldn’t read your ${n}. Use a clear, full-screen screenshot.`);

  // Ratios sit inside the two circles above the counts; read only their white text.
  const ratio = async (label, from, to) => {
    if (!label || !wl) return null;
    const h = H(label), c = CX(label);
    const crop = prep(img, { x0: c - h * 7, x1: c + h * 7, y0: label.y1 + h * 0.5, y1: wl.y0 - h * 0.5 }, 'white', 2);
    const t = (await ocr(crop, { psm: 6, whitelist: '0123456789.' })).map(w => w.text).join(' ');
    const m = t.match(/\d{1,2}\.\d{2}/); return m ? Number(m[0]) : null;
  };
  const above = w => wl && w.y1 < wl.y0 && wl.y0 - w.y1 < H(wl) * 25;
  const wlLabel = words.filter(w => like(w, 'W/L', 0) && above(w) && CX(w) > wl.x0 - H(wl) * 4 && CX(w) < (ll ? ll.x1 : wl.x1 + H(wl) * 20)).sort((a, b) => b.y0 - a.y0)[0];
  const kdLabel = elimL && words.filter(w => (like(w, 'ELIM/D', 1) || like(w, 'K/D', 0)) && above(w) && CX(w) > elimL.x0 - H(wl) * 4 && CX(w) < (dl ? dl.x1 : elimL.x1) + H(wl) * 4).sort((a, b) => b.y0 - a.y0)[0];
  res.wl = await ratio(wlLabel); res.kd = await ratio(kdLabel);

  // The game shows ratios to 2 places (rounded or cut); both counts must agree with what's shown.
  const agrees = (a, b, shown) => { const r = a / b; return [Math.round(r * 100) / 100, Math.floor(r * 100) / 100].some(v => Math.abs(v - shown) < 0.005); };
  if (res.wins != null && res.losses > 0 && res.wl != null) { res.wlOk = agrees(res.wins, res.losses, res.wl); if (!res.wlOk) res.problems.push(`Wins ${res.wins} ÷ losses ${res.losses} doesn’t match the W/L ${res.wl.toFixed(2)} shown.`); }
  else res.notes.push('W/L ratio not checked (couldn’t read it).');
  if (res.elims != null && res.deaths > 0 && res.kd != null) { res.kdOk = agrees(res.elims, res.deaths, res.kd); if (!res.kdOk) res.problems.push(`Eliminations ${res.elims} ÷ deaths ${res.deaths} doesn’t match the K/D ${res.kd.toFixed(2)} shown.`); }
  else res.notes.push('K/D ratio not checked (couldn’t read it).');
  const games = find('GAMES').map(g => valueBelow(words, g)).find(v => v != null);
  if (games != null && res.wins != null && res.losses != null && res.wins + res.losses > games) res.problems.push(`Wins + losses (${res.wins + res.losses}) is more than games played (${games}).`);
  res.games = games ?? null;
  res.ok = !res.problems.length;
  if (!res.ok && img.width < 1500) res.problems.push('The screenshot is small. Upload the original full-size screenshot, not a resized copy.');
  return res;
}

// ---------- browser ----------
let workerP = null;
async function worker() {
  if (!workerP) workerP = (async () => {
    const T = await import(TJS + 'tesseract.esm.min.js');
    return (T.default || T).createWorker('eng', 1, { workerPath: TJS + 'worker.min.js', corePath: CORE, langPath: LANG });
  })().catch(e => { workerP = null; throw e; });
  return workerP;
}
async function browserOcr(img, { psm, whitelist }) {
  const w = await worker();
  await w.setParameters({ tessedit_pageseg_mode: String(psm), tessedit_char_whitelist: whitelist || '' });
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  const { data } = await w.recognize(c);
  return (data.words || []).map(x => ({ text: x.text, conf: x.confidence, ...x.bbox }));
}
// file: an image File. Returns the analyze() result.
export async function scanFile(file) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bmp, 0, 0);
  return analyze(ctx.getImageData(0, 0, c.width, c.height), browserOcr);
}

// file: a video File. Steps through it and returns the first frame that reads cleanly with
// season `want` selected (that frame's analyze() result), or the best failed attempt.
// onProgress(i, n) is called before each frame.
export async function scanVideo(file, want, onProgress) {
  const url = URL.createObjectURL(file), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((ok, bad) => { v.onloadedmetadata = ok; v.onerror = () => bad(new Error('This video format can’t be read here.')); });
    // iPhones only load video data once playback starts; a muted inline play is allowed.
    await v.play().then(() => v.pause()).catch(() => {});
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    const n = Math.max(1, Math.min(40, Math.floor(dur / 1.5)));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    let last = null, lastFrame = null;
    for (let i = 0; i < n; i++) {
      onProgress?.(i + 1, n);
      const t = n === 1 ? 0 : (dur - 0.1) * i / (n - 1);
      await new Promise(ok => { v.onseeked = ok; v.currentTime = t; });
      ctx.drawImage(v, 0, 0);
      const img = ctx.getImageData(0, 0, c.width, c.height);
      // Skip frames that haven't changed (a held screen), so long clips stay quick.
      if (lastFrame && sameFrame(lastFrame, img)) continue;
      lastFrame = img;
      const r = await analyze(img, browserOcr);
      if (r.ok && r.season === want) return r;
      if (r.season != null) last = r.season === want ? r : (last || r);
    }
    const r = last || { ok: false, problems: [] };
    if (r.season != null && r.season !== want) r.problems = [`The video shows Season ${String(r.season).padStart(2, '0')}, not Season ${String(want).padStart(2, '0')}.`, ...(r.problems || [])];
    return { ...r, ok: false };
  } finally { URL.revokeObjectURL(url); }
}
function sameFrame(a, b) {
  let diff = 0, n = 0;
  for (let i = 0; i < a.data.length; i += 4 * 97) { n++; if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 30) diff++; }
  return diff / n < 0.01;
}
