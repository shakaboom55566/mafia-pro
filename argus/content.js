/* Argus GMM — the materials of the feed.
   Clips and photos: Wikimedia Commons (free licences; the source is shown on every card). Articles: Russian Wikipedia.
   The feed is a feed of clips, so a clip is looked for first among the portrait ones (what a phone shoots), and among those found
   the ones the Commons community marked as its best come first.
   Style cards: drawn here, no network — pure colour and style without a subject. Nothing about the viewer goes into these requests:
   only the topic of the next card. */
import { catalog, STYLE, STYLE_LINE, HUE_DEG } from './catalog.js';

const WIKI = 'https://ru.wikipedia.org/w/api.php', COMMONS = 'https://commons.wikimedia.org/w/api.php';
const qs = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
const base = { action: 'query', format: 'json', formatversion: 2, origin: '*', generator: 'search' }, STEP = 10; // results per request

export const urls = {
  article: (t, off) => WIKI + '?' + qs({ ...base, gsrsearch: t.q, gsrnamespace: 0, gsrlimit: STEP, gsroffset: off, prop: 'pageimages|extracts|info', piprop: 'thumbnail', pithumbsize: 960, pilimit: 10, exintro: 1, explaintext: 1, exchars: 1200, exlimit: 10, inprop: 'url' }),
  photo: (t, off) => COMMONS + '?' + qs({ ...base, gsrsearch: 'filetype:bitmap ' + t.en, gsrnamespace: 6, gsrlimit: STEP, gsroffset: off, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1280, iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription' }),
  video: (t, off) => clips('filetype:video ' + t.en, off),
  /* portrait clips only — taller than 1100 px and narrower than that: 1080×1920 and 720×1280, the frame of a phone held upright */
  tall: (t, off) => clips('filetype:video fileh:>1100 filew:<1100 ' + t.en, off),
};
function clips(search, off) { return COMMONS + '?' + qs({ ...base, gsrsearch: search, gsrnamespace: 6, gsrlimit: STEP, gsroffset: off, prop: 'videoinfo', viprop: 'url|size|mime|derivatives|extmetadata', viurlwidth: 960 }); }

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
/* search results often come as a series of near-identical shots («… 034», «… 038», «… 039»): the first of a series stands in its place,
   the others wait behind the rest of what was found */
const stem = s => String(s).toLowerCase().replace(/[^a-zа-яё]+/gi, ' ').trim().split(' ').slice(0, 3).join(' ');
/* Nothing that can be shown is thrown away. What is weak — a second shot of a series, a small or oddly shaped photo, an article with
   no picture or with a line of text — is marked «late» and goes to the end of its topic's line (the sort keeps the order of the search). */
const lateLast = (x, y) => (x.late || 0) - (y.late || 0);
const https = u => (typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.(wikimedia|wikipedia)\.org\//.test(u) ? u : null);
const fileTitle = t => cut(plain(String(t || '').replace(/^File:/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ')), 90);
const pages = j => ((j && j.query && j.query.pages) || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
const meta = (m, k) => plain(m && m[k] && m[k].value);

/* An article is dropped only when it is a page of meanings: that is a list of links, not a material. One with no picture (or with a
   picture from an address the page may not load) is shown as a page of text; it and one with a small picture or a line of text come last. */
export function parseArticles(j, t) {
  return pages(j).map(p => {
    const text = tidy(p.extract); if (/может означать|многозначн/i.test(text)) return null;
    const img = https(p.thumbnail && p.thumbnail.source), it = { id: 'a' + p.pageid, topic: t, format: 'article', title: plain(p.title), text: cut(text, 300), full: cut(text, 1100), img, url: https(p.fullurl), credit: 'Википедия', keys: [...catalog.topicKeys(t), 'format:article'],
      late: !img || (p.thumbnail.width || 0) < 300 || text.length < 60 ? 1 : 0 };
    if (!img) textPage(it);
    return it;
  }).filter(Boolean).sort(lateLast);
}
/* A photo is dropped only when the browser cannot draw it: no copy Commons has rendered for the web (JPEG, PNG, GIF, WebP — it renders
   TIFF and the like into these) and the file itself is not in a form browsers draw. Narrow ones, panoramas, tall strips and further
   shots of one series are kept and come last. */
const DRAWN = /\.(jpe?g|png|gif|webp)$/i, DRAWS = /^image\/(jpeg|png|gif|webp|avif|bmp|svg\+xml)$/;
export function parsePhotos(j, t) {
  const seen = new Set();
  return pages(j).map(p => {
    const i = (p.imageinfo || [])[0]; if (!i) return null;
    const thumb = https(i.thumburl), img = thumb && DRAWN.test(thumb.split(/[?#]/)[0]) ? thumb : DRAWS.test(i.mime || '') ? https(i.url) : null, r = (i.width || 1) / (i.height || 1);
    if (!img) return null;
    const by = meta(i.extmetadata, 'Artist'), lic = meta(i.extmetadata, 'LicenseShortName'), sub = fileTitle(p.title), k = stem(sub), again = seen.has(k); seen.add(k);
    /* the caption of a photo is the Russian name of its topic; the file's own name (usually English) goes below, small */
    return { id: 'p' + p.pageid, topic: t, format: 'photo', title: t.ru, sub, text: cut(meta(i.extmetadata, 'ImageDescription'), 200), full: cut(meta(i.extmetadata, 'ImageDescription'), 1100), img, url: https(i.descriptionurl), credit: ['Wikimedia Commons', cut(by, 40), lic].filter(Boolean).join(' · '), keys: [...catalog.topicKeys(t), 'format:photo'],
      late: again || (i.width || 0) < 700 || r < 0.55 || r > 2.4 ? 1 : 0 };
  }).filter(Boolean).sort(lateLast);
}
/* A clip goes to the player as a short list of copies, the first one the browser can play wins. Commons transcodes every upload
   to WebM (VP9) in several sizes and, for Safari, to QuickTime. The copy whose short side is nearest to 600 px is sharp on a phone
   held upright and is not the multi-gigabyte original. */
const PLAYS = /^video\/(webm|mp4|quicktime)\b/, TYPE = /^video\/[a-z0-9.+-]+(; codecs="[a-z0-9., -]+")?$/i;
const fit = d => Math.abs(Math.min(d.width || 0, d.height || 0) - 600);
export function sourcesOf(i) {
  const dv = (i.derivatives || []).filter(d => PLAYS.test(d.type || '') && https(d.src)).sort((x, y) => fit(x) - fit(y));
  const mov = d => /quicktime/.test(d.type), web = dv.filter(d => !mov(d));
  const list = [web[0], dv.find(mov), web[1]].filter(Boolean).map(d => ({ src: d.src, type: TYPE.test(d.type) ? d.type : d.type.split(';')[0] }));
  /* no transcoded copy yet: the uploaded file itself, when it is in a form browsers play */
  if (!web.length && /^video\/(webm|mp4)$/.test(i.mime || '') && https(i.url)) list.unshift({ src: i.url, type: i.mime });
  return list;
}
/* the marks of the Commons community: featured, picture / media of the day or of the year weigh more than «quality» and «valued» */
const marks = v => plain(v).toLowerCase().split('|').map(x => x.trim()).filter(Boolean);
const grade = m => (m.some(x => /featured|potd|motd|poty/.test(x)) ? 2 : m.length ? 1 : 0);
/* Everything found is kept, except what cannot be played. The order: marked as the best → portrait → short (up to a minute) → the order
   of the search; one more shot of a series already in the list («… 034», «… 038») waits behind its peers, and a clip of under four seconds
   (or of unknown length) — behind everything else of its topic. The same order holds across the pages and the two searches of a topic. */
const brief = x => (x.duration <= 60 ? 1 : 0);
export const clipOrder = (x, y) => (x.late > 1) - (y.late > 1) || y.best - x.best || y.tall - x.tall || brief(y) - brief(x) || x.late - y.late;
export function parseVideos(j, t) {
  const seen = new Set();
  return pages(j).map(p => {
    const i = (p.videoinfo || [])[0]; if (!i) return null;
    const dur = Number(i.duration) || 0, sources = sourcesOf(i); if (!sources.length) return null;
    const by = meta(i.extmetadata, 'Artist'), lic = meta(i.extmetadata, 'LicenseShortName'), sub = fileTitle(p.title), k = stem(sub), again = seen.has(k); seen.add(k);
    return { id: 'v' + p.pageid, topic: t, format: 'video', title: t.ru, sub, text: cut(meta(i.extmetadata, 'ImageDescription'), 200), full: cut(meta(i.extmetadata, 'ImageDescription'), 1100), video: sources[0].src, sources, img: https(i.thumburl), duration: dur,
      tall: (i.height || 0) > (i.width || 1) * 1.15, best: grade(marks(i.extmetadata && i.extmetadata.Assessments && i.extmetadata.Assessments.value)), url: https(i.descriptionurl), credit: ['Wikimedia Commons', cut(by, 40), lic].filter(Boolean).join(' · '), keys: [...catalog.topicKeys(t), 'format:video'],
      late: dur < 4 ? 2 : again ? 1 : 0 };
  }).filter(Boolean).sort(clipOrder);
}
const PARSE = { article: parseArticles, photo: parsePhotos, video: parseVideos, tall: parseVideos }, ORDER = { article: lateLast, photo: lateLast, video: clipOrder, tall: clipOrder };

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

/* ───────── an article without a picture: a page of text ─────────
   Drawn here, as a style card is: a quiet dark sheet in a colour of its own, the name of the article in large type, its opening words
   under it. k: canvas pixels per CSS pixel — the type keeps its size whatever the shape of the clip. */
const hashOf = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
function wrap(x, text, w, max) {
  const out = []; let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) { const t = line ? line + ' ' + word : word; if (line && x.measureText(t).width > w) { out.push(line); line = word; } else line = t; }
  if (line) out.push(line);
  if (out.length > max) { out.length = Math.max(0, max); if (max > 0) out[max - 1] = out[max - 1].replace(/[\s,;:.—–-]+$/, '') + '…'; }
  return out;
}
export function textPage(it) {
  const H = hashOf(it.id) % 360; it.img = null;
  it.draw = (canvas, k = canvas.width / 360) => {
    const x = canvas.getContext('2d'), w = canvas.width, h = canvas.height, font = (px, wt) => `${wt} ${Math.round(px * k)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`, left = 20 * k, wide = w - 44 * k;
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, hsl(H, 34, 21)); g.addColorStop(1, hsl(H + 40, 38, 8)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    let y = 84 * k; x.fillStyle = hsl(H, 62, 62); x.fillRect(left, y, 40 * k, 3 * k); y += 18 * k; // (the top of the clip belongs to the line of interest)
    x.textBaseline = 'top'; x.fillStyle = '#f3f6f9'; x.font = font(27, 700); for (const l of wrap(x, it.title, wide, 3)) { x.fillText(l, left, y); y += 34 * k; }
    y += 10 * k; x.fillStyle = hsl(H, 24, 82, 0.92); x.font = font(16.5, 400);
    for (const l of wrap(x, it.text || '', wide, Math.floor((h * 0.54 - y) / (25 * k)))) { x.fillText(l, left, y); y += 25 * k; } // (the lower part belongs to the caption)
  };
  return it;
}

/* ───────── the pool: fetches pages of results per topic and format, hands out one unseen item at a time ───────── */
export class Pool {
  constructor({ rand, fetchJson } = {}) { this.rand = rand; this.cache = new Map(); this.seen = new Set(); this.coolUntil = 0; this.errors = 0; this.refused = false; this.requests = 0; this.fetchJson = fetchJson || defaultFetch; this.line = this.gate = Promise.resolve(); }
  online() { return Date.now() >= this.coolUntil; }
  /* The browser reports that the network has come back. A pause that began because a request did not get through at all ends here — there
     is no reason left to wait. A pause the source asked for (it answered, and the answer was a refusal: 429 and the like) is kept to its
     end, whatever the network does. Returns true when the pause was lifted. */
  back() { if (this.online() || this.refused) return false; this.coolUntil = 0; this.errors = 0; return true; }
  /* One turn at a time with a short breath between turns: a free encyclopedia is not to be hammered. A turn is one request — or the two
     searches of one topic for clips, which go out side by side (beside: this request shares the turn of the one queued just before it;
     the next turn begins when both have answered and the breath has passed). */
  get(url, beside) {
    const run = () => (this.online() ? this.fetchJson(url) : Promise.reject(new Error('cooling'))), rest = () => new Promise(r => setTimeout(r, 120));
    if (!beside) this.gate = this.line; const p = this.gate.then(run, run), after = p.then(rest, rest), was = this.line;
    this.line = beside ? after.then(() => was) : after; return p;
  }
  /* kind: article | photo | video | tall (portrait clips). The search is read page by page. For photos and articles a random start gives
     two viewers of one topic different materials, and a start that turned out to be past the end goes round to the beginning once. */
  lineOf(t, kind) {
    const key = t.id + ':' + kind; let c = this.cache.get(key);
    if (!c) { const from = kind === 'tall' || kind === 'video' ? 0 : this.rand.pick([0, 0, STEP, 2 * STEP]); c = { items: [], off: from, from, round: false, done: false, loading: null }; this.cache.set(key, c); } // clips are read from the first page on: a random start would put the best clip of a topic behind ten plain ones
    return c;
  }
  async page(t, kind, beside) {
    const c = this.lineOf(t, kind);
    if (c.items.length || c.done || !this.online()) return c;
    if (!c.loading) c.loading = (async () => {
      try {
        this.requests++;
        const j = await this.get(urls[kind](t, c.off), beside), got = PARSE[kind](j, t).filter(i => !this.seen.has(i.id));
        c.items.push(...got); c.off += STEP; c.items.sort(ORDER[kind]); // (the sort keeps the order of arrival among equals)
        if (!(j && j.continue && j.continue.gsroffset != null)) { if (c.from > 0 && !c.round) { c.round = true; c.off = 0; } else c.done = true; } // the search has no further pages
        else if (c.round && c.off >= c.from) c.done = true;
        if (this.online()) this.errors = 0; // (an answer that came while the pool waits after its neighbour's failure does not start the count of failures anew)
      } catch (e) { if (this.online()) { this.errors++; this.refused = !!(e && e.status); this.coolUntil = Date.now() + Math.min(90000, e && e.retry ? e.retry * 1000 + 500 : 4000 * 2 ** Math.min(4, this.errors - 1)); } } // the source is busy or the network is gone: wait, the feed continues with style cards
      c.loading = null;
    })();
    await c.loading; return c;
  }
  /* The next unseen material of the topic in the wanted form; when the topic has none — in another one: a clip, else a photo, else an
     article. strict: this form or nothing. quick: the plain search of clips alone — the first 5 seconds, the personal page and the
     picture of a product ask in a hurry and take what that search has (its marked clips first); the portrait search of the topic is then
     read by the first unhurried choice. */
  async take(t, format, { strict = false, quick = false } = {}) {
    for (const f of strict ? [format] : [format, ...['video', 'photo', 'article'].filter(x => x !== format)]) {
      const it = f === 'video' ? await this.clip(t, quick) : await this.one(t, f);
      if (it) { this.seen.add(it.id); return it; }
      if (!this.online()) return null;
    }
    return null;
  }
  fresh(c) { if (c.items.some(i => this.seen.has(i.id))) c.items = c.items.filter(i => !this.seen.has(i.id)); return c; } // (a portrait clip comes back in the plain search too)
  async one(t, kind) {
    let c = await this.page(t, kind); if (!c.items.length && !c.done && this.online()) c = await this.page(t, kind); // an empty page with more behind it, or a start past the end: once more
    return this.fresh(c).items.shift() || null;
  }
  /* A clip: the first of everything the two searches of the topic — the portrait clips and all clips — have brought, in the order
     best → portrait → short → the order of the search, whichever search and whichever page a clip came with. «The best first»: before the
     first clip of a topic is chosen BOTH searches are read — their first pages, side by side in one turn, so the first clip waits for the
     slower of two answers, not for one after the other. A marked clip that only the plain search knows is therefore the first of its
     topic. Further pages are read as before, when they are needed: the portrait search is read on while it has pages (portrait clips go
     first), the plain one — when there is nothing left to choose from; a marked clip on a further page comes with that page. */
  async clip(t, quick) {
    const T = this.fresh(this.lineOf(t, 'tall')), V = this.fresh(this.lineOf(t, 'video')), unread = c => !c.off && !c.done && !c.items.length;
    if (!quick) { const pair = unread(T) && unread(V) && !T.loading && !V.loading && this.online(); await Promise.all([this.page(t, 'tall'), unread(V) ? this.page(t, 'video', pair) : null]); }
    for (let n = 0; n < 3 && this.online() && !V.done && !this.fresh(T).items.length && !this.fresh(V).items.length; n++) await this.page(t, 'video'); // (a page whose clips were all seen already: the next one, a few at a time)
    const a = this.fresh(T).items[0], b = this.fresh(V).items[0];
    return !a && !b ? null : (!b || (a && clipOrder(a, b) <= 0) ? T : V).items.shift();
  }
  /* the topic has no clip left to show and its searches have no further pages */
  dry(t) { const T = this.cache.get(t.id + ':tall'), V = this.cache.get(t.id + ':video'); return !!(T && V && T.done && V.done && !this.fresh(T).items.length && !this.fresh(V).items.length); }
  /* a material that was taken but not shown (a frame of the first 5 seconds nobody chose) goes back to the head of its topic's line */
  put(it) { if (!it || !it.topic) return; const c = this.cache.get(it.topic.id + ':' + it.format); this.seen.delete(it.id); if (c && !c.items.includes(it)) { c.items.unshift(it); c.items.sort(ORDER[it.format]); } }
}
async function defaultFetch(url) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 9000);
  try { const r = await fetch(url, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw Object.assign(new Error('http ' + r.status), { status: r.status, retry: Number(r.headers.get('retry-after')) || 0 }); return await r.json(); } finally { clearTimeout(timer); }
}

/* load the picture of an item and read its colours; resolves false when the picture cannot be shown at all.
   faces: a function picture → number of faces in it (the camera's own model, when it is loaded): then the key «лицо в кадре»
   comes from what the picture really shows, not from the name of the topic */
export function prepare(item, faces) {
  if (item.ready != null) return Promise.resolve(item.ready);
  if (item.loading) return item.loading; // asked for twice at once (the feed and the personal page look at one material): one loading, one answer for both
  if (item.format === 'style') { const c = document.createElement('canvas'); c.width = 96; c.height = 60; item.draw(c); item.keys.push(...paletteOf(c)); item.ready = true; return Promise.resolve(true); } // its colours are read the same way as a photo's
  if (!item.img) { item.ready = !!(item.video || item.draw); return Promise.resolve(item.ready); } // (a clip without an opening frame plays; an article without a picture is a page of text)
  return (item.loading = new Promise(res => {
    const done = ok => { item.ready = ok; item.loading = null; res(ok); };
    /* the picture did not come: a clip plays without its opening frame, an article is shown as a page of text; only a photo is nothing without its picture */
    const lost = () => { if (item.ready != null) return; if (item.format === 'article') textPage(item); done(!!(item.video || item.draw)); };
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.referrerPolicy = 'no-referrer';
    im.onload = () => { if (item.ready != null) return; item.el = im; item.keys.push(...paletteOf(im)); const n = faces ? faces(im) : null; if (n != null) { item.faces = n; item.keys.push(n > 0 ? 'people:yes' : 'people:no'); } done(true); };
    im.onerror = () => { const p = new Image(); p.referrerPolicy = 'no-referrer'; p.onload = () => { if (item.ready != null) return; item.el = p; done(true); }; p.onerror = lost; p.src = item.img; }; // no cross-site permission: show it, skip the colours
    im.src = item.img;
    setTimeout(lost, 12000);
  }));
}
