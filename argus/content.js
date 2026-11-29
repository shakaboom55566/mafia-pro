/* Argus GMM — the materials of the feed.
   Articles: Russian Wikipedia. Photos and videos: Wikimedia Commons (free licences; the source is shown on every card).
   Style cards: drawn here, no network — pure colour and style without a subject. Nothing about the viewer goes into these requests:
   only the topic of the next card. */
import { catalog, STYLE, STYLE_LINE, HUE_DEG } from './catalog.js';

const WIKI = 'https://ru.wikipedia.org/w/api.php', COMMONS = 'https://commons.wikimedia.org/w/api.php';
const qs = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
const base = { action: 'query', format: 'json', formatversion: 2, origin: '*', generator: 'search' };

export const urls = {
  article: (t, off) => WIKI + '?' + qs({ ...base, gsrsearch: t.q, gsrnamespace: 0, gsrlimit: 10, gsroffset: off, prop: 'pageimages|extracts|info', piprop: 'thumbnail', pithumbsize: 960, pilimit: 10, exintro: 1, explaintext: 1, exchars: 1200, exlimit: 10, inprop: 'url' }),
  photo: (t, off) => COMMONS + '?' + qs({ ...base, gsrsearch: 'filetype:bitmap ' + t.en, gsrnamespace: 6, gsrlimit: 10, gsroffset: off, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1280, iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription' }),
  video: (t, off) => COMMONS + '?' + qs({ ...base, gsrsearch: 'filetype:video ' + t.en, gsrnamespace: 6, gsrlimit: 8, gsroffset: off, prop: 'videoinfo', viprop: 'url|size|mime|derivatives|extmetadata', viurlwidth: 960 }),
};

/* text from the API may carry markup: keep the words only (the page shows them through textContent anyway) */
export const plain = v => String(v == null ? '' : v).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { if (s.length <= n) return s; const c = s.slice(0, n), i = Math.max(c.lastIndexOf('. '), c.lastIndexOf('! '), c.lastIndexOf('? ')); return i > n * 0.5 ? c.slice(0, i + 1) : c.slice(0, c.lastIndexOf(' ')) + '…'; };
/* the opening of an encyclopedia article reads badly on a card: stress marks, a bracket of etymology in five languages, transcriptions.
   Take them out and leave the sentence itself */
export function tidy(v) {
  let s = plain(v).replace(/[\u0300\u0301]/g, '');
  for (let i = 0; i < 4; i++) s = s.replace(/\s*\([^()]{0,500}\)/g, '');
  return s.replace(/\s*\([^)]*$/, '').replace(/\s*\[[^\]]{0,120}\]/g, '').replace(/\s+([,.;:!?])/g, '$1').replace(/([—–-])\s*,/g, '$1').replace(/\s*\.{3}$|\s*…$/, '').replace(/\s{2,}/g, ' ').trim();
}
/* search results often come as a series of near-identical shots («… 034», «… 038», «… 039»): keep one of each */
const stem = s => String(s).toLowerCase().replace(/[^a-zа-яё]+/gi, ' ').trim().split(' ').slice(0, 3).join(' ');
const oneOfEach = items => { const seen = new Set(); return items.filter(i => { const k = stem(i.sub || i.title); if (seen.has(k)) return false; seen.add(k); return true; }); };
const https = u => (typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.(wikimedia|wikipedia)\.org\//.test(u) ? u : null);
const fileTitle = t => cut(plain(String(t || '').replace(/^File:/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ')), 90);
const pages = j => ((j && j.query && j.query.pages) || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
const meta = (m, k) => plain(m && m[k] && m[k].value);

export function parseArticles(j, t) {
  return pages(j).map(p => {
    const img = https(p.thumbnail && p.thumbnail.source), text = tidy(p.extract);
    if (!img || (p.thumbnail.width || 0) < 300 || text.length < 60 || /может означать|многозначн/i.test(text)) return null;
    return { id: 'a' + p.pageid, topic: t, format: 'article', title: plain(p.title), text: cut(text, 300), full: cut(text, 1100), img, url: https(p.fullurl), credit: 'Википедия', keys: [...catalog.topicKeys(t), 'format:article'] };
  }).filter(Boolean);
}
export function parsePhotos(j, t) {
  return oneOfEach(pages(j).map(p => {
    const i = (p.imageinfo || [])[0]; if (!i) return null;
    const img = https(i.thumburl || i.url), r = (i.width || 1) / (i.height || 1);
    if (!img || !/^image\/(jpeg|png|webp)$/.test(i.mime || '') || (i.width || 0) < 700 || r < 0.55 || r > 2.4) return null;
    const by = meta(i.extmetadata, 'Artist'), lic = meta(i.extmetadata, 'LicenseShortName');
    /* the caption of a photo is the Russian name of its topic; the file's own name (usually English) goes below, small */
    return { id: 'p' + p.pageid, topic: t, format: 'photo', title: t.ru, sub: fileTitle(p.title), text: cut(meta(i.extmetadata, 'ImageDescription'), 200), img, url: https(i.descriptionurl), credit: ['Wikimedia Commons', cut(by, 40), lic].filter(Boolean).join(' · '), keys: [...catalog.topicKeys(t), 'format:photo'] };
  }).filter(Boolean));
}
export function parseVideos(j, t) {
  return oneOfEach(pages(j).map(p => {
    const i = (p.videoinfo || [])[0]; if (!i) return null;
    const dur = Number(i.duration) || 0; if (dur < 4 || dur > 900) return null;
    /* a transcoded copy the browser can play, as close to 480 lines as there is; else the original if it is small */
    const dv = (i.derivatives || []).filter(d => /^video\/(webm|mp4)/.test(d.type || '') && https(d.src) && d.height >= 240).sort((a, b) => Math.abs(a.height - 480) - Math.abs(b.height - 480))[0];
    const video = dv ? dv.src : /^video\/(webm|mp4)$/.test(i.mime || '') && (i.size || 1e12) < 30e6 ? https(i.url) : null;
    if (!video) return null;
    const by = meta(i.extmetadata, 'Artist'), lic = meta(i.extmetadata, 'LicenseShortName');
    return { id: 'v' + p.pageid, topic: t, format: 'video', title: t.ru, sub: fileTitle(p.title), text: cut(meta(i.extmetadata, 'ImageDescription'), 200), video, img: https(i.thumburl), duration: dur, url: https(i.descriptionurl), credit: ['Wikimedia Commons', cut(by, 40), lic].filter(Boolean).join(' · '), keys: [...catalog.topicKeys(t), 'format:video'] };
  }).filter(Boolean));
}
const PARSE = { article: parseArticles, photo: parsePhotos, video: parseVideos };

/* ───────── colour of a picture → keys ─────────
   px: RGBA bytes of a small copy of the picture. Hue is averaged with the weight of saturation: grey areas do not vote. */
export function paletteKeys(px) {
  let L = 0, S = 0, hx = 0, hy = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, c = mx - mn;
    const s = c < 1e-6 ? 0 : c / (1 - Math.abs(2 * l - 1) + 1e-6);
    let h = 0; if (c > 1e-6) { h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; h *= 60; if (h < 0) h += 360; }
    const w = c; hx += Math.cos(h * Math.PI / 180) * w; hy += Math.sin(h * Math.PI / 180) * w; L += l; S += Math.min(1, s); n++;
  }
  if (!n) return [];
  L /= n; S /= n; const strength = Math.hypot(hx, hy) / n; let h = Math.atan2(hy, hx) * 180 / Math.PI; if (h < 0) h += 360;
  const hue = strength < 0.035 ? 'neutral' : h < 15 || h >= 345 ? 'red' : h < 40 ? 'orange' : h < 65 ? 'yellow' : h < 160 ? 'green' : h < 195 ? 'cyan' : h < 250 ? 'blue' : h < 290 ? 'purple' : 'pink';
  const temp = hue === 'neutral' || hue === 'green' ? 'neutral' : ['red', 'orange', 'yellow', 'pink'].includes(hue) ? 'warm' : 'cool';
  return [`hue:${hue}`, `tone:${L < 0.36 ? 'dark' : L > 0.62 ? 'light' : 'mid'}`, `sat:${S > 0.36 ? 'vivid' : 'muted'}`, `temp:${temp}`];
}
export function paletteOf(source) { // an <img>, <canvas> or <video>
  try { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(source, 0, 0, 32, 32); return paletteKeys(x.getImageData(0, 0, 32, 32).data); } catch (e) { return []; } // a picture without cross-site permission cannot be read: no colour keys
}

/* ───────── style cards ───────── */
const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
const DRAW = {
  minimal(x, w, h, H, r) { x.fillStyle = hsl(H, 14, 95); x.fillRect(0, 0, w, h); x.fillStyle = hsl(H, 62, 52); const R = Math.min(w, h) * (0.14 + r() * 0.1); x.beginPath(); x.arc(w * (0.3 + r() * 0.4), h * (0.35 + r() * 0.3), R, 0, 7); x.fill(); x.strokeStyle = hsl(H, 20, 30); x.lineWidth = 2; x.beginPath(); x.moveTo(w * 0.12, h * 0.82); x.lineTo(w * 0.88, h * 0.82); x.stroke(); },
  neon(x, w, h, H, r) { x.fillStyle = '#07070d'; x.fillRect(0, 0, w, h); x.lineWidth = 4; for (let i = 0; i < 8; i++) { const c = hsl(H + (i % 2) * 40, 100, 62); x.strokeStyle = c; x.shadowColor = c; x.shadowBlur = 26; x.beginPath(); if (i % 3) { x.moveTo(r() * w, r() * h); x.lineTo(r() * w, r() * h); } else x.arc(r() * w, r() * h, 30 + r() * w * 0.15, 0, 7); x.stroke(); } x.shadowBlur = 0; },
  pastel(x, w, h, H, r) { x.fillStyle = hsl(H, 50, 93); x.fillRect(0, 0, w, h); for (let i = 0; i < 6; i++) { const cx = r() * w, cy = r() * h, R = w * (0.18 + r() * 0.2), g = x.createRadialGradient(cx, cy, 0, cx, cy, R); g.addColorStop(0, hsl(H + (r() - 0.5) * 70, 62, 80, 0.9)); g.addColorStop(1, hsl(H, 60, 90, 0)); x.fillStyle = g; x.fillRect(0, 0, w, h); } },
  brutal(x, w, h, H, r) { x.fillStyle = '#f1f1ee'; x.fillRect(0, 0, w, h); const n = 4, cw = w / n, ch = h / n, hot = Math.floor(r() * n * n); for (let i = 0; i < n * n; i++) { if (r() < 0.45 && i !== hot) continue; x.fillStyle = i === hot ? hsl(H, 92, 50) : '#0c0c0c'; x.fillRect((i % n) * cw + 6, Math.floor(i / n) * ch + 6, cw * (r() < 0.3 ? 2 : 1) - 12, ch - 12); } },
  retro(x, w, h, H) { x.fillStyle = hsl(H + 20, 45, 88); x.fillRect(0, 0, w, h); for (let i = 7; i >= 0; i--) { x.fillStyle = hsl(H + i * 11, 72, 38 + i * 5); x.beginPath(); x.arc(w / 2, h * 1.02, w * (0.12 + i * 0.1), Math.PI, 0); x.fill(); } },
  luxe(x, w, h, H, r) { x.fillStyle = '#0b0a08'; x.fillRect(0, 0, w, h); x.strokeStyle = hsl(H, 48, 62); x.lineWidth = 1.5; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc(w / 2, h * 0.62, w * (0.08 + i * 0.045), Math.PI * (1.05 + r() * 0.05), Math.PI * (1.95 - r() * 0.05)); x.stroke(); } x.fillStyle = hsl(H, 55, 66); x.save(); x.translate(w / 2, h * 0.62); x.rotate(Math.PI / 4); x.fillRect(-9, -9, 18, 18); x.restore(); },
  organic(x, w, h, H, r) { x.fillStyle = hsl(H, 28, 88); x.fillRect(0, 0, w, h); for (let i = 0; i < 7; i++) { const cx = r() * w, cy = r() * h, a = r() * 6.3, L = w * (0.14 + r() * 0.16); x.fillStyle = hsl(H + (r() - 0.5) * 40, 38, 34 + r() * 26, 0.85); x.save(); x.translate(cx, cy); x.rotate(a); x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(L * 0.5, -L * 0.45, L, -L * 0.1, L, 0); x.bezierCurveTo(L, L * 0.1, L * 0.5, L * 0.45, 0, 0); x.fill(); x.restore(); } },
  glitch(x, w, h, H, r) { x.fillStyle = '#0f1014'; x.fillRect(0, 0, w, h); for (let i = 0; i < 46; i++) { const y = r() * h, bh = 2 + r() * h * 0.05, bw = w * (0.1 + r() * 0.7), bx = r() * (w - bw); x.fillStyle = hsl(H + [0, 120, 240][i % 3] * (r() < 0.25 ? 1 : 0), 95, 58, 0.25 + r() * 0.6); x.fillRect(bx, y, bw, bh); } },
  mono(x, w, h, H, r) { const n = 9; for (let i = 0; i < n; i++) { x.fillStyle = hsl(0, 0, 8 + (i * 84) / (n - 1)); x.fillRect((i * w) / n, 0, w / n + 1, h); } x.fillStyle = hsl(0, 0, r() < 0.5 ? 96 : 6); x.beginPath(); x.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.2, 0, 7); x.fill(); },
  candy(x, w, h, H, r) { x.fillStyle = hsl(H, 85, 62); x.fillRect(0, 0, w, h); for (let i = 0; i < 70; i++) { x.fillStyle = hsl(H + 60 + r() * 240, 92, 58); x.beginPath(); x.arc(r() * w, r() * h, 6 + r() * w * 0.035, 0, 7); x.fill(); } },
};
let styleN = 0;
/* which style and which colour to try: half of the time the ones shown least (every style and colour gets its turn),
   otherwise the ones the viewer reacted to best so far */
export function styleCard(rand, profile) {
  const n = k => ((profile && profile.get(k)) || {}).n || 0;
  const choose = (list, prefix) => { if (!profile || rand() < 0.5) { const mn = Math.min(...list.map(x => n(prefix + x))); return rand.pick(list.filter(x => n(prefix + x) === mn)); } let best = list[0], bs = -1; for (const x of list) { const [a, b] = profile.ab(prefix + x), s = rand.beta(a, b); if (s > bs) { bs = s; best = x; } } return best; };
  const style = choose(Object.keys(DRAW), 'style:'), hueName = choose(Object.keys(HUE_DEG).filter(k => k !== 'neutral'), 'hue:'), H = HUE_DEG[hueName] + (rand() - 0.5) * 14, seed = Math.floor(rand() * 1e9);
  return {
    id: 's' + (++styleN) + '-' + seed, topic: null, format: 'style', style, title: STYLE[style], text: STYLE_LINE[style], credit: 'Нарисовано Аргусом', keys: ['format:style', `style:${style}`],
    draw(canvas) { let a = seed; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; const x = canvas.getContext('2d'); x.save(); DRAW[style](x, canvas.width, canvas.height, H, r); x.restore(); },
  };
}

/* ───────── the pool: fetches pages of results per topic and format, hands out one unseen item at a time ───────── */
export class Pool {
  constructor({ rand, fetchJson } = {}) { this.rand = rand; this.cache = new Map(); this.seen = new Set(); this.coolUntil = 0; this.errors = 0; this.requests = 0; this.fetchJson = fetchJson || defaultFetch; this.line = Promise.resolve(); }
  online() { return Date.now() >= this.coolUntil; }
  /* one request at a time with a short breath between them: a free encyclopedia is not to be hammered */
  get(url) { const run = () => (this.online() ? this.fetchJson(url) : Promise.reject(new Error('cooling'))), p = this.line.then(run, run), rest = () => new Promise(r => setTimeout(r, 120)); this.line = p.then(rest, rest); return p; }
  async page(t, format) {
    const key = t.id + ':' + format; let c = this.cache.get(key);
    if (!c) { c = { items: [], off: this.rand.pick(format === 'video' ? [0, 0, 8] : [0, 0, 10, 20]), done: false, loading: null }; this.cache.set(key, c); }
    if (c.items.length || c.done || !this.online()) return c;
    if (!c.loading) c.loading = (async () => {
      try {
        this.requests++;
        const got = PARSE[format](await this.get(urls[format](t, c.off)), t).filter(i => !this.seen.has(i.id));
        if (!got.length && c.off > 0) c.off = 0; else { c.items.push(...got); c.off += format === 'video' ? 8 : 10; if (!got.length) c.done = true; }
        this.errors = 0;
      } catch (e) { if (this.online()) { this.errors++; this.coolUntil = Date.now() + Math.min(90000, e && e.retry ? e.retry * 1000 + 500 : 4000 * 2 ** Math.min(4, this.errors - 1)); } } // the source is busy or the network is gone: wait, the feed continues with style cards
      c.loading = null;
    })();
    await c.loading; return c;
  }
  /* the next unseen material of the topic in the wanted form, or in another form if there is none */
  async take(t, format) {
    for (const f of [format, ...['article', 'photo', 'video'].filter(x => x !== format)]) {
      let c = await this.page(t, f); if (!c.items.length && !c.done && this.online()) c = await this.page(t, f); // the first page was empty at a random offset: once more from the start
      const it = c.items.shift(); if (it) { this.seen.add(it.id); return it; }
      if (!this.online()) return null;
    }
    return null;
  }
}
async function defaultFetch(url) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 9000);
  try { const r = await fetch(url, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw Object.assign(new Error('http ' + r.status), { retry: Number(r.headers.get('retry-after')) || 0 }); return await r.json(); } finally { clearTimeout(timer); }
}

/* load the picture of an item and read its colours; resolves false when the picture cannot be shown at all.
   faces: a function picture → number of faces in it (the camera's own model, when it is loaded): then the key «лицо в кадре»
   comes from what the picture really shows, not from the name of the topic */
export function prepare(item, faces) {
  if (item.ready != null) return Promise.resolve(item.ready);
  if (item.format === 'style') { const c = document.createElement('canvas'); c.width = 96; c.height = 60; item.draw(c); item.keys.push(...paletteOf(c)); item.ready = true; return Promise.resolve(true); } // its colours are read the same way as a photo's
  if (!item.img) { item.ready = !!item.video; return Promise.resolve(item.ready); }
  return new Promise(res => {
    const done = ok => { item.ready = ok; res(ok); };
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.referrerPolicy = 'no-referrer';
    im.onload = () => { item.el = im; item.keys.push(...paletteOf(im)); const n = faces ? faces(im) : null; if (n != null) { item.faces = n; item.keys.push(n > 0 ? 'people:yes' : 'people:no'); } done(true); };
    im.onerror = () => { const p = new Image(); p.referrerPolicy = 'no-referrer'; p.onload = () => { item.el = p; done(true); }; p.onerror = () => done(!!item.video); p.src = item.img; }; // no cross-site permission: show it, skip the colours
    im.src = item.img;
    setTimeout(() => { if (item.ready == null) done(false); }, 12000);
  });
}
