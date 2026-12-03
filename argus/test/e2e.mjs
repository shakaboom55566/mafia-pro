/* Argus GMM — the page in a real browser, under the headers of site/_headers.
   node argus/test/e2e.mjs [--only <scenario>] [--live] [--shots <dir>] [--camera <file.y4m>] [--mimic <file.y4m>]
   By default Wikipedia and Commons are answered by the test itself, so the run repeats exactly. --live relays the page's requests to the real
   sites (slowly, one at a time). --camera: a video of a face that the browser offers as its camera; without it the «камера» scenario is skipped.
   --mimic: a video of a face that CHANGES (calm, a smile, calm again …) with its timetable beside it — see scenarioMimic.
   Without --camera and --mimic the two scenarios that run the real model of the face are skipped, and the last lines say so.
   The viewer is scripted through ?sim=1 (sense.js → SimSense): the test moves the face (every zone of it, and the head) and the gaze,
   the page does everything else itself.
   The finger is real: touch events are sent to the browser the way a touchscreen sends them. */
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
import { catalog } from '../catalog.js';
import { PRIOR_W } from '../brain.js';
import { GATE, GATE_KEY, GATE_SALT } from '../gate.js';
import crypto from 'node:crypto';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] || true; };
const LIVE = !!arg('live'), SHOTS = arg('shots'), CAMERA = arg('camera'), MIMIC = arg('mimic'), skipped = [];
const LIKES = ['space', 'animals'], SURPRISE = ['drone', 'vr', 'coffee', 'sushi', 'surfing', 'climbing', 'ceramics', 'streetart', 'jazz', 'vinyl', 'moto', 'yacht', 'chess', 'lego', 'vikings', 'maps']; // two loved fields and a few loved topics scattered over other fields
/* the entry code is not written in the repository: the test finds it by trying all four-digit codes against the fingerprint */
const CODE = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0')).find(c => crypto.createHash('sha256').update(GATE_SALT + c).digest('hex') === GATE);
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); };

/* ───────── the network the page sees ─────────
   Every topic has articles and photos. Clips: an eighth of the topics have none at all, half have portrait clips and plain ones,
   the rest only plain ones — as on the real Commons, where the portrait search is often empty. */
const crc = (() => { const t = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); return b => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
function png(r, g, b, w = 48, h = 32) { // a flat colour: enough for the page to read a palette from
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]), raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/* a screenshot back into pixels (8-bit RGB or RGBA, as the browser writes them) and the relative luminance of a pixel — for the check that letters can be read on a bright frame */
function unpng(buf) {
  let p = 8, w = 0, h = 0, ct = 6; const idat = [];
  while (p < buf.length) { const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (t === 'IDAT') idat.push(d); p += 12 + n; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), line = w * bpp, px = Buffer.alloc(h * line);
  for (let y = 0; y < h; y++) { const f = raw[y * (line + 1)]; for (let x = 0; x < line; x++) { const a = x >= bpp ? px[y * line + x - bpp] : 0, b = y ? px[(y - 1) * line + x] : 0, c = x >= bpp && y ? px[(y - 1) * line + x - bpp] : 0, pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
    px[y * line + x] = (raw[y * (line + 1) + 1 + x] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0)) & 255; } }
  return { w, h, bpp, px };
}
const lum = (r, g, b) => { const c = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
const byQ = Object.fromEntries(catalog.topics.flatMap(t => [[t.q, t], [t.en, t]]));
const CORS = { 'access-control-allow-origin': '*' };
const net = { api: 0, media: 0, offline: false, clips: true, delay: 0, log: [], clipReqs: 0, referers: [] };
const LONG = 'Длинное описание ролика: оно не помещается в две строки подписи, и дочитать его можно, нажав на текст или на кнопку «Подробнее». '.repeat(2) + 'Вот его конец.';
const clipsOf = t => { const h = hash('clips ' + t.id) % 8; return h === 0 ? 'none' : h <= 4 ? 'tall' : 'wide'; };
/* a clip marked as featured stands on the plain page of a third of the topics only: most searches of the real archive have none, and with one in every topic
   «the best first» would leave no topic that begins with a portrait clip or with the first clip of its search */
const marked = t => !!t && hash('mark ' + t.id) % 3 === 0;
const NAMES = ['alpha', 'bravo', 'cedar', 'delta', 'ember', 'fjord', 'gorse', 'heath'], UP = 'https://upload.wikimedia.org/mock/';
async function mock(route) {
  const u = new URL(route.request().url()), from = route.request().headers().referer;
  if (from) net.referers.push(`${u.hostname}${u.pathname.slice(0, 24)} ← ${from}`); // nobody outside is to be told which page asks
  if (net.offline) return route.abort('internetdisconnected');
  if (u.pathname === '/w/api.php') {
    net.api++;
    const raw = u.searchParams.get('gsrsearch') || '', q = raw.replace(/^filetype:\w+ (fileh:\S+ filew:\S+ )?/, ''), off = Number(u.searchParams.get('gsroffset')) || 0, t = byQ[q];
    const kind = /^filetype:video fileh:>1100 filew:<1100 /.test(raw) ? 't' : raw.startsWith('filetype:video') ? 'v' : raw.startsWith('filetype:bitmap') ? 'p' : 'a', has = t && net.clips ? clipsOf(t) : 'none';
    net.log.push(`${kind}:${t ? t.id : '?'}:${off}`);
    if (net.delay) await new Promise(r => setTimeout(r, net.delay));
    /* the colour of a picture does not depend on its topic: six colours handed out by the number of the page */
    const id = i => ((t ? catalog.topics.indexOf(t) : 300 + hash(q) % 500) + 1) * 1000 + 'tvpa'.indexOf(kind) * 200 + off + i, colOf = n => ['2040a8', 'c8402c', 'd98a2a', 'b83a6a', '2f8f4a', '30a7b8'][hash('c' + n) % 6];
    /* a clip the way Commons describes it: the original and its transcoded copies. Of eight plain clips on a page one is marked as featured (in the
       topics that have such, see marked), one is too short, one exists only in a form no browser plays; on the second page one has copies that do not load */
    const clip = (i, tall) => { const n = id(i), W = tall ? 1080 : 1920, H = tall ? 1920 : 1080, f = tall ? 'tall' : off && i === 5 ? 'broken' : 'clip', dead = !tall && i === 7;
      return { pageid: n, title: `File:${NAMES[i]} ${q} ${off + i + 1}.webm`, index: i + 1, videoinfo: [{ url: `${UP}orig-${f}.webm`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.webm', thumburl: `https://thumb.wikimedia.org/mock/${colOf(n)}/${tall ? 't' : 'w'}${n}.png`, duration: !tall && i === 6 ? 2.4 : 9 + (n % 9), width: W, height: H, size: 4e6, mime: dead ? 'application/ogg' : 'video/webm',
        derivatives: dead ? [{ src: `${UP}x.mpd`, type: 'application/dash+xml', width: W, height: H }] : [{ src: `${UP}240p-${f}.webm`, type: 'video/webm; codecs="vp9, opus"', width: tall ? 136 : 426, height: 240 }, { src: `${UP}360p-${f}.mov`, type: 'video/quicktime; codecs="mp4v"', width: tall ? 202 : 640, height: 360 }, { src: `${UP}${tall ? '1080p' : '480p'}-${f}.webm`, type: 'video/webm; codecs="vp8"', width: tall ? 608 : 854, height: tall ? 1080 : 480 }],
        extmetadata: { LicenseShortName: { value: 'CC0' }, Artist: { value: '<a href="//x">Автор <b>Ролика</b></a>' }, ImageDescription: { value: i < 2 ? `Ролик: ${q}. ${LONG}` : `Ролик: ${q}` }, Assessments: { value: !tall && i === 3 && marked(t) ? 'featured|quality' : '' } } }] }; };
    const count = kind === 't' ? (has === 'tall' && off === 0 ? 4 : 0) : kind === 'v' ? (has === 'none' || off >= 20 ? 0 : 8) : off >= 30 ? 0 : 6, more = kind !== 't' && count > 0 && off + 10 < (kind === 'v' ? 20 : 30);
    const pages = Array.from({ length: count }, (_, i) => kind === 'a'
      ? { pageid: id(i), title: `${t ? t.ru : q}: материал ${off + i + 1}`, index: i + 1, extract: `Это проверочный текст про «${t ? t.ru : q}» (лат. Testus, от др.-греч. τέστος). Он достаточно длинный, чтобы карточка считалась статьёй. ` + 'Ещё одна фраза для объёма и переноса строк на экране. '.repeat(9) + '...', fullurl: 'https://ru.wikipedia.org/wiki/Test', ...(i === 4 ? {} : { thumbnail: { source: `https://thumb.wikimedia.org/mock/${colOf(id(i))}/${id(i)}.png`, width: 960, height: 640 } }) }
      : kind === 'p'
        ? { pageid: id(i), title: `File:${NAMES[i]} ${q} ${off + i + 1}.jpg`, index: i + 1, imageinfo: [{ thumburl: `https://thumb.wikimedia.org/mock/${colOf(id(i))}/${id(i)}.png`, url: `${UP}x.jpg`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg', width: 1600, height: 1000, mime: 'image/jpeg', extmetadata: { Artist: { value: '<a href="//x">Автор <b>Теста</b></a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, ImageDescription: { value: `Фото: ${q}` } } }] }
        : clip(i, kind === 't'));
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ batchcomplete: true, ...(more ? { continue: { gsroffset: off + 10, continue: 'gsroffset||' } } : {}), ...(count ? { query: { pages } } : {}) }) });
  }
  net.media++; if (/\.(webm|mov)$/.test(u.pathname)) net.clipReqs++;
  if (/broken\.webm$|\.mov$|\.mpd$/.test(u.pathname)) return route.fulfill({ status: 404, headers: CORS, body: '' });
  if (u.pathname.endsWith('.webm')) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'video/webm' }, body: fs.readFileSync(path.join(here, 'fixtures', /tall\.webm$/.test(u.pathname) ? 'tall.webm' : 'clip.webm')) });
  const m = /\/mock\/([0-9a-f]{6})\/(t?)/.exec(u.pathname), c = m ? m[1] : '808080', rgb = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16));
  return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: m && m[2] ? png(...rgb, 27, 48) : png(...rgb) }); // the opening frame of a portrait clip is itself upright
}
/* --live: the same requests go to the real sites through curl (it knows this machine's proxy), one at a time */
let line = Promise.resolve();
function relay(route) {
  const url = route.request().url(), run = () => new Promise(done => {
    const f = path.join(os.tmpdir(), 'argus-relay-' + process.pid + '-' + hash(url)); net[url.includes('/w/api.php') ? 'api' : 'media']++;
    execFile('curl', ['-sS', '-L', '--max-time', '60', '--retry', '5', '--retry-delay', '12', '-A', 'ArgusGMM-test/0.1 (automated page test; generic client)', '-o', f, '-w', '%{http_code} %{content_type}', url], (err, out) => {
      const [code, ...ct] = String(out).trim().split(' ');
      if (err || code !== '200') { route.fulfill({ status: Number(code) || 502, headers: CORS, body: '' }).catch(() => {}); return done(); }
      route.fulfill({ status: 200, headers: { ...CORS, 'content-type': ct.join(' ') || 'application/octet-stream' }, body: fs.readFileSync(f) }).catch(() => {}); fs.rmSync(f, { force: true }); done();
    });
  });
  line = line.then(run, run).then(() => new Promise(r => setTimeout(r, 350)));
}
const WIKI = /^https:\/\/(ru\.wikipedia|commons\.wikimedia|upload\.wikimedia|thumb\.wikimedia)\.org\//;

/* ───────── helpers ───────── */
async function open(browser, srv, { query = '', viewport = { width: 1360, height: 820 }, clock = false, storage = null, init = null, onRequest = null, gate = true, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, acceptDownloads: true, storageState: storage || undefined });
  if (gate) await ctx.addInitScript(([k, g]) => { try { localStorage.setItem(k, g); } catch (e) {} }, [GATE_KEY, GATE]); // the scenarios start behind the door; the door itself is the «вход» scenario
  const page = await ctx.newPage(), problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/internetdisconnected|ERR_INTERNET_DISCONNECTED|Failed to load resource|^INFO: |^W\d{4} |GL Driver/i.test(t)) problems.push('console: ' + t.slice(0, 200)); if (/Content Security Policy|Permissions policy/i.test(t)) problems.push('policy: ' + t.slice(0, 200)); });
  await page.route(WIKI, LIVE ? relay : mock);
  if (init) await page.addInitScript(init);
  if (onRequest) page.on('request', r => onRequest(r.url()));
  if (clock) await page.clock.install();
  await page.goto(srv.url + '/argus/' + query);
  /* the program is loaded by the door (gate.js) a moment after the page: wait for it (polled from here — the page's clock may be faked) */
  if (gate) for (let i = 0; i < 400 && !(await page.evaluate(() => typeof window.__argus !== 'undefined')); i++) await new Promise(r => setTimeout(r, 25));
  return { ctx, page, problems };
}
const state = page => page.evaluate(() => {
  const { S, ctx } = window.__argus, c = S.cur;
  return { mode: S.mode, camera: S.camera, gazeQ: S.gazeQ, paused: S.paused, why: S.pauseWhy, views: S.views, total: ctx.profile.total, queue: S.queue.length, hist: S.hist.length, pos: S.pos, wait: !!S.wait, live: S.live, cold: S.cold.length, bad: S.badPicks, sound: S.sound,
    cur: c && { id: c.item.id, title: c.item.title, format: c.item.format, tall: !!c.item.tall, how: c.how, domain: c.item.topic ? c.item.topic.domain : null, topic: c.item.topic ? c.item.topic.id : null, dur: c.exp.dur, cap: c.cap, att: c.exp.attT, started: c.started, offer: c.offer, keys: c.item.keys, idle: c.idle, pin: !document.getElementById('pin').hidden },
    hypo: S.hypo && { signal: S.hypo.signal, source: S.hypo.source, top: S.hypo.top.map(t => t.topic.domain) }, journal: ctx.journal.length, triggers: ctx.triggers.map(t => t.kind), builtAt: ctx.page.builtAt, online: ctx.pool.online(), lessons: ctx.scorer.lessons };
});
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const text = (page, sel) => page.locator(sel).innerText();
const tick = (ms = 12) => new Promise(r => setTimeout(r, ms));
/* fake clock: move the page's time forward in small steps, letting the network answer in between */
async function run(page, ms, each) { for (let t = 0; t < ms; t += 200) { if (each && await each() === false) return false; await page.clock.runFor(200); await tick(); } return true; }
/* real clock: wait until the page says so */
const until = (page, fn, a, ms = 15000) => page.waitForFunction(fn, a, { timeout: ms }).then(() => true, () => false);
/* The scripted viewer. taste(c) → 'love' | 'watch' | 'leave' for the material on the screen, given what the page knows about it.
   love: looks at it with a smile to the end; watch: looks with a still face to the end; leave: a glance of a second, then turns away.
   The eyes rest on the picture itself — above the caption and the product pin. */
const viewer = (page, taste) => page.evaluate(taste => {
  const { S } = window.__argus, sim = window.__argusSim, c = S.cur; if (!c || !sim) return;
  const r = document.getElementById('card').getBoundingClientRect(), mid = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.4) / innerHeight }, it = c.item;
  const kind = taste.all || (taste.domains && it.topic && (taste.domains.includes(it.topic.domain) || taste.topics.includes(it.topic.id)) ? 'love' : taste.hue && it.keys.includes('hue:' + taste.hue) ? 'love' : taste.else || 'leave');
  Object.assign(sim, { present: true, eyesClosed: 0.05, gaze: mid }, kind === 'love' ? { yaw: 0, smile: 0.5, browUp: 0.25 } : kind === 'watch' ? { yaw: 0, smile: 0.05, browUp: 0.05 } : { smile: 0.05, browUp: 0.05, yaw: c.exp.dur > 1 ? 45 : 0 });
}, taste);
const TASTE = { domains: LIKES, topics: SURPRISE };
const block = (page, h) => page.locator('#view-profile .block', { has: page.locator('h2', { hasText: h }) });
const startSim = async (page) => { await run(page, 6000, async () => (await state(page)).cold < 8); await page.click('#btn-cam'); await run(page, 4000, async () => (await state(page)).mode !== 'cold'); };
const lookAt = (page, sel, dy = 0) => page.evaluate(([sel, dy]) => { const r = document.querySelector(sel).getBoundingClientRect(); Object.assign(window.__argusSim, { present: true, yaw: 0, eyesClosed: 0.05, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight + dy } }); }, [sel, dy]);
/* Turn the page to one chosen material (the page's clock is faked here: the request for the material needs it moved on).
   The material is put alone at the head of the feed and the page is turned in the same breath, so nothing else can get in front of it. */
async function showNow(page, topic, format, patch = null) {
  const taken = page.evaluate(async ([topic, format, patch]) => { const { ctx } = window.__argus, item = await ctx.pool.take(ctx.catalog.topic(topic), format, { strict: true }); if (item && patch) Object.assign(item, patch); window.__taken = item; return item && item.id; }, [topic, format, patch]);
  let id; taken.then(v => (id = v || null)); for (let i = 0; i < 40 && id === undefined; i++) await run(page, 200);
  if (id) await page.evaluate(() => { const { S } = window.__argus; S.queue.length = 0; S.queue.push({ item: window.__taken, how: 'explore' }); document.getElementById('btn-next').click(); });
  return id;
}
/* a real finger: touch events sent to the browser, which turns them into pointer events as a touchscreen does */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page), send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }), wait = ms => new Promise(r => setTimeout(r, ms));
  const f = { down: (x, y) => send('touchStart', [[x, y]]), move: (x, y) => send('touchMove', [[x, y]]), up: () => send('touchEnd', []),
    async swipe(x, y0, y1, ms = 160, steps = 8) { await f.down(x, y0); for (let i = 1; i <= steps; i++) { await wait(ms / steps); await f.move(x, y0 + (y1 - y0) * i / steps); } await f.up(); } };
  return f;
}
const rect = (page, sel) => page.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, shown: !e.hidden && cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 }; }, sel);
const cardId = page => page.evaluate(() => { const c = window.__argus.S.cur; return c ? c.item.id : null; });
const overlap = (a, b) => !!(a && b && a.shown && b.shown && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5);
/* the top of the clip with a product open and a message on the screen: what stands where, and what is under the centre of the product's cross */
const topOfClip = page => page.evaluate(() => { const R = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, t: r.top, r: r.right, b: r.bottom, shown: !e.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 }; }, q = s => document.querySelector(s), x = q('#offer-x').getBoundingClientRect(), at = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
  return { toast: R(q('#toast')), offer: R(q('#offer')), cross: R(q('#offer-x')), why: R(q('#offer-why')), fix: R(q('#fix')), kicker: R(q('.kicker')), rail: R(q('#rail')), under: at ? at.id || at.className : null, says: q('#toast').textContent.slice(0, 36) }; });
const clipTopic = x => !!x.topic && clipsOf(catalog.topic(x.topic)) !== 'none';

/* the eight zones of a calm face, as the panel writes them (cheeks: the present model has no numbers for them, they show only through the eyes in a smile — brain.js, BLIND; the nose is read from the points of the face) */
const REST_FACE = 'спокоен,спокойны,спокойны,видны только в улыбке,спокоен,спокойны,сомкнута,прямо';
/* what the panel says about the face right now: every zone and the expressions under them */
const zonesNow = page => page.evaluate(() => ({ zones: Object.fromEntries([...document.querySelectorAll('#zones .zone')].map(z => [z.dataset.z, { name: z.firstElementChild.textContent, text: z.querySelector('.what span').textContent, cut: z.querySelector('.what span').scrollWidth > z.querySelector('.what span').clientWidth, bar: parseInt(z.querySelector('i').style.width, 10) || 0, on: z.classList.contains('on') }])), tags: [...document.querySelectorAll('#faces .tag')].map(t => t.textContent) }));
/* the scripted face makes one movement and holds it: everything else is calm (window.__calm — the face as it was at the start), the eyes are on the clip */
const keepCalm = page => page.evaluate(() => { window.__calm = Object.fromEntries(Object.entries(window.__argusSim).filter(([, v]) => typeof v === 'number')); });
const mimic = (page, o = {}) => page.evaluate(o => { const r = document.getElementById('card').getBoundingClientRect(); Object.assign(window.__argusSim, window.__calm, { present: true, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.4) / innerHeight } }, o); }, o);
/* a head that swings by itself (the page's clock moves it): deg degrees each way, hz times a second */
const swing = (page, axis, deg, hz) => page.evaluate(([axis, deg, hz]) => { const t0 = performance.now(); clearInterval(window.__swing); window.__swing = setInterval(() => { window.__argusSim[axis] = deg * Math.sin(2 * Math.PI * hz * (performance.now() - t0) / 1000); }, 30); }, [axis, deg, hz]);
const stopSwing = page => page.evaluate(() => { clearInterval(window.__swing); window.__argusSim.yaw = 0; window.__argusSim.pitch = 0; });

/* ═════════ scenarios ═════════ */
const domRu = id => catalog.domain(id).ru, lovedTopic = t => LIKES.includes(t.domain) || SURPRISE.includes(t.id), lovedNames = catalog.topics.filter(lovedTopic).map(t => t.ru);

async function scenarioViewer(browser, srv) {
  console.log('\n— зритель с ясным вкусом: первые 5 секунд, лента роликов, триггеры, профиль, страница, расчёт, данные —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await run(page, 6000, async () => (await state(page)).cold < 8);
  check('название Argus GMM в заголовке вкладки и в шапке', (await page.title()) === 'Argus GMM' && /Argus\s+GMM/.test(await text(page, '.brand')));
  const hello = await text(page, '#over-welcome'); check('перед началом сказано: лента роликов со свайпами; что читается, где остаётся и что камеру можно выключить', /свайп вверх — следующий, вниз — предыдущий/.test(hello) && /не записывается и никуда не отправляется/.test(hello) && /пол, возраст, национальность, здоровье/.test(hello) && /Камеру можно выключить в любой момент/.test(hello));
  await shot(page, 'v1-welcome');
  await page.click('#btn-cam');
  await run(page, 4000, async () => (await state(page)).mode !== 'cold');
  let s = await state(page); check('после включения камеры начинаются «первые 5 секунд» с мозаикой из 4 плиток', s.mode === 'cold' && await page.locator('#mosaic .tile').count() === 4 && /Просто смотрите/.test(await text(page, '#cold-text')), 'mode=' + s.mode);
  const t0 = await page.evaluate(() => performance.now());
  const tile = (n, smile) => page.evaluate(([n, smile]) => { const r = document.querySelectorAll('#mosaic .tile')[n].getBoundingClientRect(); Object.assign(window.__argusSim, { smile, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } }); return document.querySelectorAll('#mosaic .tile span')[n].textContent; }, [n, smile]);
  const first = await tile(1, 0.05); await shot(page, 'v2-cold');
  await run(page, 2400); const second = await tile(2, 0.6); // the second mosaic is met with a smile
  await run(page, 6000, async () => (await state(page)).mode === 'cold');
  const coldMs = await page.evaluate(() => performance.now()) - t0; s = await state(page);
  check('холодный анализ занимает 5 секунд', coldMs > 4300 && coldMs < 5900, Math.round(coldMs) + ' мс');
  check('первая гипотеза = области, на которые смотрел взгляд', s.hypo && s.hypo.signal && s.hypo.source === 'gaze' && s.hypo.top.map(domRu).sort().join() === [first, second].sort().join(), `взгляд: ${first}, ${second} → гипотеза: ${s.hypo && s.hypo.top.map(domRu).join(', ')}`);
  check('гипотеза показана зрителю с пометкой о низкой уверенности', /Первая гипотеза за 5 секунд/.test(await text(page, '#toast')) && /Уверенность низкая/.test(await text(page, '#toast')));
  check('лента открывается тем, что притянуло взгляд', s.mode === 'feed' && s.cur && s.cur.how === 'gaze' && s.hypo.top.includes(s.cur.domain), s.cur && s.cur.title);
  await run(page, 600, () => viewer(page, TASTE)); // (the list of agents on the panel is redrawn a few times a second)
  check('в первые секунды учитывается и мимика: плитка, встреченная улыбкой, весит больше', s.hypo.top.map(domRu)[0] === second && /по взгляду и мимике/.test(await page.locator('#agents li[data-a="mind"] span').innerText()), `первая в гипотезе: ${domRu(s.hypo.top[0])} · ${await page.locator('#agents li[data-a="mind"] span').innerText()}`);
  await shot(page, 'v3-feed-start');
  const t0s = await page.evaluate(() => { const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, shown: !e.hidden && r.width > 0 }; }; return { toast: R(document.getElementById('toast')), fix: R(document.getElementById('fix')) }; });
  check('A1 · сообщение не ложится на строку «интерес · верно · мимо»', t0s.toast.shown && t0s.fix.shown && !overlap(t0s.toast, t0s.fix) && t0s.toast.t >= t0s.fix.b, `строка до ${Math.round(t0s.fix.b)}, сообщение с ${Math.round(t0s.toast.t)}`);

  /* a long session of a viewer who loves two fields and a few topics elsewhere: the camera is on, so the feed turns its own pages */
  const seen = []; let last = null, stalls = 0, waits = 0, mid = null; const builds = new Set(), busy = new Set();
  await run(page, 1800000, async () => {
    await viewer(page, TASTE); const x = await state(page);
    if (x.cur && x.cur.id !== last) { last = x.cur.id; seen.push(x.cur); }
    if (!x.cur && x.mode === 'feed') x.wait ? waits++ : stalls++;
    if (x.builtAt) builds.add(x.builtAt);
    for (const a of await page.locator('#agents li.busy b').allInnerTexts()) busy.add(a);
    /* a look into the profile in the middle of the session: hypotheses about topics not shown yet */
    if (x.views === 45 && !mid) { await page.click('[data-tab="profile"]'); await tick(60); mid = { hyp: await block(page, 'Вы ещё не знаете').locator('.bar').allInnerTexts(), unseen: await page.evaluate(() => window.__argus.ctx.catalog.topics.filter(t => !(window.__argus.ctx.profile.get('topic:' + t.id) || {}).n).map(t => t.ru)) }; await shot(page, 'v5a-profile-mid'); await page.click('[data-tab="feed"]'); await tick(40); }
    return x.views < 150;
  });
  s = await state(page); const jr = await page.evaluate(() => window.__argus.ctx.journal);
  check('с камерой лента листает сама и не останавливается', s.views >= 150 && stalls === 0 && waits < 25, `${s.views} показов засчитано, ${seen.length} материалов; без материала: ${stalls}, ожиданий ролика: ${waits}`);
  const fm = {}; for (const x of seen) fm[x.format] = (fm[x.format] || 0) + 1;
  /* the share of clips is counted of everything shown — style cards and the photos and articles of topics without clips included — and in every hundred */
  const bare = seen.filter(x => x.topic && !clipTopic(x)), bareTopics = catalog.topics.filter(t => clipsOf(t) === 'none').length, vid = a => a.filter(x => x.format === 'video').length / a.length, share = vid(seen), hundreds = [seen.slice(0, 100), seen.slice(100)].filter(a => a.length >= 50).map(vid);
  check('A3 · в основном ролики: не меньше 80% ВСЕГО показанного — видео, и в каждой сотне не меньше 75%', share >= 0.8 && hundreds.length === 2 && hundreds.every(p => p >= 0.75), `${Math.round(share * 100)}% из ${seen.length} (${Object.entries(fm).map(([k, v]) => k + ' ' + v).join(', ')}), считая стиль-карты и темы без роликов (их ${bareTopics} из ${catalog.topics.length}); первая сотня и остальное: ${hundreds.map(p => Math.round(p * 100) + '%').join(', ')}`);
  const bf = {}; for (const x of bare) bf[x.format] = (bf[x.format] || 0) + 1;
  check('A6 · темы без роликов не выпадают: приходят в счёт того, что не ролик, и показаны тем, что у них есть, — фото или статьёй', bare.length >= 3 && !bf.video && new Set(bare.map(x => x.topic)).size >= 3, `тем без роликов ${bareTopics} из ${catalog.topics.length}; их материалов показано ${bare.length} из ${seen.length} (${Object.entries(bf).map(([k, v]) => k + ' ' + v).join(', ')}), тем — ${new Set(bare.map(x => x.topic)).size}`);
  check('остальные форматы не пропали: есть фото или статьи и стиль-карты', (fm.photo || 0) + (fm.article || 0) >= 1 && (fm.style || 0) >= 1, Object.entries(fm).map(([k, v]) => k + ' ' + v).join(', '));
  const idsSeen = seen.map(x => x.id), jid = jr.map(x => x.id);
  check('A4 · ролики разные: ни один материал не показан дважды', new Set(idsSeen).size === idsSeen.length && new Set(jid).size === jid.length, `${idsSeen.length} материалов, разных ${new Set(idsSeen).size}; в журнале ${jid.length}, разных ${new Set(jid).size}`);
  const doms = new Set(seen.map(x => x.domain).filter(Boolean)), tops = new Set(seen.map(x => x.topic).filter(Boolean)), pairs = seen.map((x, i) => (i && x.topic && x.topic === seen[i - 1].topic ? `№${i}–${i + 1} «${x.title}» (${seen[i - 1].how} → ${x.how})` : null)).filter(Boolean), twice = pairs.length;
  check('A4 · из разных тем и областей: лента проходит по каталогу, одна тема не идёт дважды подряд', doms.size >= 18 && tops.size >= 45 && twice === 0, `${doms.size} из 23 областей, ${tops.size} тем за ${seen.length} материалов; одна тема подряд: ${twice}${twice ? ' — ' + pairs.join('; ') : ''}`);
  const firstClip = {}; for (const x of seen) if (x.format === 'video' && !['gaze', 'tap'].includes(x.how) && !(x.topic in firstClip)) firstClip[x.topic] = x.tall; // (the first clip of a topic in the feed itself: was it a portrait one)
  const withTall = Object.keys(firstClip).filter(id => clipsOf(catalog.topic(id)) === 'tall'), noTall = Object.keys(firstClip).filter(id => clipsOf(catalog.topic(id)) === 'wide');
  const asked = {}; for (const l of net.log) { const [k, id] = l.split(':'); if (k === 't' || k === 'v') (asked[id] = asked[id] || []).push(k); }
  /* «The best first»: both searches of a topic — the portrait clips and all clips — are read before its first clip is chosen, so the clip marked as best, which
     only the plain search knows, is the first of its topic in the feed — before the portrait ones. Where the topic has no marked clip (two thirds of the topics of
     the test's answers, see marked) or that clip has left otherwise (shown in the first 5 seconds or by a tap, or still kept as a tile of the first seconds),
     the topic begins with a portrait clip, and with a plain one where it has none. */
  const firstId = {}; for (const x of seen) if (x.format === 'video' && x.topic && !['gaze', 'tap'].includes(x.how) && !(x.topic in firstId)) firstId[x.topic] = x.id;
  const gone = new Set([...seen.filter(x => ['gaze', 'tap'].includes(x.how)).map(x => x.id), ...await page.evaluate(() => { const { S, ctx } = window.__argus; return S.cold.map(c => c.item.id); })]);
  const bestOf = id => 'v' + ((catalog.topics.indexOf(catalog.topic(id)) + 1) * 1000 + 203), hasBest = id => marked(catalog.topic(id)) && !gone.has(bestOf(id)), bestFirst = Object.keys(firstId).filter(id => clipRank(firstId[id]) === 1);
  const tallMarked = withTall.filter(hasBest), tallBest = tallMarked.filter(id => bestFirst.includes(id)), tallPlain = withTall.filter(id => !hasBest(id)), tallFirst = tallPlain.filter(id => firstClip[id]), wideMarked = noTall.filter(hasBest), wideBest = wideMarked.filter(id => bestFirst.includes(id));
  const firstOff = Object.keys(firstId).filter(id => clipRank(firstId[id]) !== (hasBest(id) ? 1 : clipsOf(catalog.topic(id)) === 'tall' ? 0 : 2));
  check('A5 · лучшие первыми: первый ролик темы в ленте — отмеченный как лучший, хотя знает о нём только обычный поиск, — и у тем с вертикальными роликами тоже; где отмеченного нет или он уже ушёл (первые секунды, касание), тема начинается с вертикального, а где нет и их — с обычного', withTall.length >= 10 && noTall.length >= 5 && firstOff.length === 0 && tallBest.length >= 3 && tallFirst.length >= 5 && wideBest.length >= 1, // (every topic is held to the rule; the counts only make sure each case was there to be seen)
    `тем с вертикальными: ${withTall.length} — с отмеченным как лучший ${tallMarked.length}, начались с него ${tallBest.length}; без отмеченного (или он ушёл раньше) ${tallPlain.length}, начались с вертикального ${tallFirst.length}; тем только с обычными: ${noTall.length} — с отмеченным ${wideMarked.length}, начались с него ${wideBest.length}; не по правилу: ${firstOff.length}${firstOff.length ? ' — ' + firstOff.slice(0, 3).map(id => id + ': ' + firstId[id]).join(', ') : ''}`);
  /* the two searches go out together, as one turn in the line of requests: in the journal of requests they stand side by side. Only the hurried requests — the
     first 5 seconds, the personal page, the picture of a product — ask the plain search alone; the portrait one is then read by the first unhurried choice */
  const together = Object.keys(asked).filter(id => net.log.some((l, i) => l === `t:${id}:0` && [net.log[i - 1], net.log[i + 1]].includes(`v:${id}:0`))).length, alone = Object.keys(asked).length - together;
  check('A5 · до первого ролика темы спрошены оба её поиска — вертикальные и обычный, — и уходят они вместе, одним ходом', Object.keys(firstClip).every(id => (asked[id] || []).includes('t') && (asked[id] || []).includes('v')) && together >= 40 && together > alone * 2, `тем, чьи два поиска ушли вместе: ${together}; спрошенных иначе (первые секунды, страница, товар — один обычный поиск, вертикальные позже): ${alone}`);
  /* The order of the clips of one topic as the feed showed them, against the order the rule gives. What the test's answers hold for a topic is known: four
     portrait clips (where there are any) and a page of the plain search — the one marked as featured (where there is one), the plain ones, the one of under four seconds (clipRank
     tells which a clip is by its number). The rule: best → portrait → the order of the search, the short one last — among the first pages of both searches.
     A clip that has left otherwise — shown in the first 5 seconds or by a tap, kept on a tile — is not expected in the feed, whichever clip it is. (A clip
     the personal page points at has not left: it stands in the line of its topic and comes by the same rule.) */
  const shownOf = {}; for (const x of seen) if (x.format === 'video' && x.topic && !['gaze', 'tap'].includes(x.how)) (shownOf[x.topic] = shownOf[x.topic] || []).push(x.id);
  const ruleOf = id => { const t = catalog.topic(id), base = (catalog.topics.indexOf(t) + 1) * 1000, v = n => 'v' + (base + n), tall = clipsOf(t) === 'tall' ? [0, 1, 2, 3].map(v) : [], best = marked(t) ? [v(203)] : [], rest = [200, 201, 202, 203, 204, 205].filter(n => !marked(t) || n !== 203).map(v);
    return [...best, ...tall, ...rest, v(206)].filter(x => !gone.has(x)); };
  const byTopic = Object.fromEntries(Object.entries(shownOf).map(([id, a]) => [id, a.map(clipRank)]));
  const offRule = Object.entries(shownOf).filter(([id, a]) => { const want = ruleOf(id), n = Math.min(a.length, want.length); return a.slice(0, n).map(clipRank).join() !== want.slice(0, n).map(clipRank).join(); });
  const whereOff = offRule.length ? await page.evaluate(list => { const { S, ctx } = window.__argus; return list.map(([id, a, want]) => `${id}: показаны ${a.join(' ')} — по правилу ${want.join(' ')}; из них взято и не показано: ${want.filter(v => ctx.pool.seen.has(v) && !a.includes(v) && !S.queue.some(e => e.item.id === v) && !(S.cur && S.cur.item.id === v)).join(' ') || 'ничего'}`); }, offRule.map(([id, a]) => [id, a, ruleOf(id).slice(0, a.length + 1)])) : [];
  /* (and past the first page: the pages of the plain search go in their order, each by the same rule) */
  const runs = Object.values(byTopic), outOf = Object.entries(byTopic).filter(([, r]) => r.slice(r[0] === 1 ? 1 : 0).some((v, i, all) => i && v < all[i - 1]));
  const twoTall = Object.entries(byTopic).filter(([id, r]) => clipsOf(catalog.topic(id)) === 'tall' && r.length >= 2), bestThenTall = twoTall.filter(([, r]) => r[0] === 1 && r[1] === 0).length, afterTall = Object.entries(byTopic).filter(([id, r]) => clipsOf(catalog.topic(id)) === 'tall' && r.length > 4), wholeRun = afterTall.filter(([, r]) => ['1,0,0,0,0', '0,0,0,0,2'].includes(r.slice(0, 5).join())).length;
  check('A5 · порядок роликов темы в ленте — по правилу: отмеченный как лучший → вертикальные → обычные по порядку поиска → ролик короче 4 секунд последним со своей страницы', runs.length >= 40 && runs.filter(r => r.length >= 3).length >= 6 && offRule.length === 0 && outOf.length === 0 && twoTall.length >= 6 && bestThenTall >= 1 && afterTall.length >= 2 && wholeRun >= 1, // (every topic is held to the rule; the counts only make sure the rule had something to be seen on)
    `тем с роликами: ${runs.length}, с тремя и более: ${runs.filter(r => r.length >= 3).length}; не по правилу: ${offRule.length}${offRule.length ? ' — ' + whereOff.slice(0, 3).join(' | ') : ''}; нарушений порядка страниц: ${outOf.length}${outOf.length ? ' — ' + outOf.slice(0, 2).map(([id, r]) => id + ': ' + r.join(' ')).join('; ') : ''}; тем с вертикальными, где показано два ролика и больше: ${twoTall.length}, из них отмеченный как лучший шёл первым, а за ним вертикальный: ${bestThenTall}; тем, где показано больше четырёх роликов при четырёх вертикальных: ${afterTall.length}, из них целиком по образцу «отмеченный, четыре вертикальных» или «четыре вертикальных, обычный»: ${wholeRun} (у остальных отмеченный или вертикальный ролик ушёл раньше — в первые секунды или по касанию)`);
  check('у каждого материала есть ключи: тема, область, настроение, формат, цвет', seen.every(x => x.keys.some(k => k.startsWith('format:')) && (!x.topic || ['topic:', 'domain:', 'mood:'].every(p => x.keys.some(k => k.startsWith(p))))) && jr.filter(x => x.keys.some(k => k.startsWith('hue:'))).length > jr.length * 0.9, `ключей на материал: ${Math.min(...jr.map(x => x.keys.length))}–${Math.max(...jr.map(x => x.keys.length))}`);
  const lovedCard = x => LIKES.includes(x.domain) || SURPRISE.includes(x.topic), part = a => a.filter(lovedCard).length / Math.max(1, a.filter(x => x.domain).length), uni = catalog.topics.filter(lovedTopic).length / catalog.topics.length;
  const early = part(seen.slice(0, 25)), late = part(seen.slice(-50));
  /* (how soon the feed finds the favourites differs from run to run — the first 25 materials hold from a sixth to two fifths of them;
     what must hold is the end: far above chance, and above the beginning) */
  check('рекомендации без лайков: любимое показывается всё чаще', late > 0.45 && late > uni * 2.5 && late > early + 0.1, `доля любимого: начало ${Math.round(early * 100)}%, конец ${Math.round(late * 100)}%, случайно было бы ${Math.round(uni * 100)}%`);
  check('в ленте разведка, проверка гипотез, показ по профилю и контрольные случайные показы', ['explore', 'probe', 'exploit', 'random'].every(h => seen.some(x => x.how === h)), [...new Set(seen.map(x => x.how))].join(', '));
  check('пять агентов работают одновременно с лентой', ['Наблюдатель', 'Аналитик', 'Куратор', 'Дизайнер', 'Сборщик страницы'].every(a => busy.has(a)) && builds.size >= 5, `активны: ${[...busy].join(', ')}; страница пересобрана ${builds.size} раз`);
  check('триггер по интересу сам показал предложение', s.triggers.includes('interest'), s.triggers.length + ' триггеров');
  const same = jr.filter(x => x.format === 'video' && x.end === 'max' && lovedTopic(catalog.topic(x.topic) || {})).map(x => x.interest);
  check('одинаковое поведение — одинаковая оценка: первый и сотый показ не различаются', same.length >= 20 && Math.max(...same) - Math.min(...same) < 0.08, `${same.length} любимых роликов, досмотренных с улыбкой: интерес ${Math.round(Math.min(...same) * 100)}–${Math.round(Math.max(...same) * 100)}`);
  check('Аргус учится на поведении зрителя без кнопок', s.lessons >= 20 && /чтение мимики подстроено по \d+ ваш/.test(await page.locator('#agents li[data-a="eye"] span').innerText()), s.lessons + ' уроков');

  /* the product pin: it comes to a clip a few seconds in; a glance resting on it for a second opens the product */
  const still = { all: 'watch' }; // a still face: the interest trigger stays silent, the pin is tried alone
  await run(page, 60000, async () => { await viewer(page, still); const x = await state(page); return !(x.cur && x.cur.pin && !x.cur.offer && x.cur.cap - x.cur.dur > 5); });
  const before = await state(page), product = await text(page, '#pin-name'), early2 = jr.length;
  check('метка товара появляется на ролике с темой через пару секунд просмотра', before.cur.pin && before.cur.dur >= 2.5 && product.length > 2 && catalog.topic(before.cur.topic).offers.includes(product), `«${product}» на ${before.cur.dur.toFixed(1)} с ролика «${before.cur.title}»`);
  await run(page, 800, () => viewer(page, still)); const tr0n = (await state(page)).triggers.length;
  await lookAt(page, '#pin'); await run(page, 600); const charging = await page.evaluate(() => Number(document.getElementById('pin').style.getPropertyValue('--gz')));
  await run(page, 800); s = await state(page);
  check('взгляд на метке «заряжает» её', charging > 0.3 && charging < 1, 'заряд ' + charging);
  const why = await page.locator('#offer').isVisible() ? await text(page, '#offer-why') : '';
  check('секунда взгляда на метке открывает товар к этому же ролику', s.cur.id === before.cur.id && s.cur.offer && /взгляд задержался на товаре/.test(why) && (await text(page, '#offer-name')) === product && s.triggers.length === tr0n + 1 && s.triggers[0] === 'gaze', why + ' · ' + product);
  await shot(page, 'v4-gaze-trigger');
  await lookAt(page, '#offer'); await run(page, 1200);
  await page.click('#offer-yes'); const tr0 = await page.evaluate(() => window.__argus.ctx.triggers[0]);
  check('покупательский интерес: взгляд на товар и «Хочу такое» записаны отдельно от интереса', tr0.looked === true && tr0.tapped === true, JSON.stringify({ kind: tr0.kind, looked: tr0.looked, tapped: tr0.tapped, offer: tr0.offer }));
  /* the same pin under a hand */
  await run(page, 60000, async () => { await viewer(page, still); const x = await state(page); return !(x.cur && x.cur.id !== before.cur.id && x.cur.pin && !x.cur.offer && x.cur.cap - x.cur.dur > 4); });
  const product2 = await text(page, '#pin-name'); await page.click('#pin'); await run(page, 200); const tap = await page.evaluate(() => window.__argus.ctx.triggers[0]);
  check('нажатие на метку открывает товар', await page.locator('#offer').isVisible() && /Вы открыли товар/.test(await text(page, '#offer-why')) && tap.kind === 'tap' && tap.offer === product2 && tap.looked === true && !(await page.locator('#pin').isVisible()), `${tap.kind}: «${tap.offer}»`);

  /* reading Argus's own panel is not «looked away»: the material waits */
  await run(page, 30000, async () => { await viewer(page, { all: 'love' }); const x = await state(page); return !(x.cur && x.cur.dur > 1 && x.cur.cap - x.cur.dur > 6); });
  const hold = await state(page); await lookAt(page, '#live');
  await run(page, 4000); const held = await state(page);
  check('взгляд на панель показателей не листает ленту и не портит статистику материала', held.cur.id === hold.cur.id && held.cur.dur - hold.cur.dur < 0.5 && held.views === hold.views, `ролик тот же, его часы +${(held.cur.dur - hold.cur.dur).toFixed(1)} с за 4 с`);

  /* live panel */
  await run(page, 2600, () => viewer(page, { all: 'love' }));
  const meters = await page.locator('#meters .meter b').allInnerTexts(); check('живые показатели: внимание и интерес', meters.length === 2 && meters.every(m => /^\d+$/.test(m)) && Number(meters[0]) > 80 && Number(meters[1]) > 60, meters.join(' / '));
  const pz = await zonesNow(page); check('B1 · на панели — лицо по зонам и выражение: восемь зон, у улыбающегося зрителя губы — «улыбка», брови — «подняты», выражение — радость', Object.keys(pz.zones).join() === 'forehead,brow,eyes,cheek,nose,lips,jaw,head' && pz.zones.lips.text === 'улыбка' && pz.zones.lips.on && pz.zones.brow.text === 'подняты' && pz.zones.nose.text === 'спокоен' && !pz.zones.nose.on && pz.zones.cheek.text === 'видны только в улыбке' && !pz.zones.cheek.on && /^радость \d+/.test(pz.tags[0]), Object.values(pz.zones).map(v => `${v.name}: ${v.text}`).join(' · ') + ' → ' + pz.tags.join(', '));
  check('статус камеры и взгляда в шапке', /лицо в кадре · взгляд: по зонам/.test(await text(page, '#chip-cam')));
  const think = await text(page, '#think'); check('вывод Аргуса называет любимую область', LIKES.some(d => think.includes(domRu(d))), think);
  const acc0 = await page.evaluate(() => window.__argus.ctx.scorer.labels); await page.click('#fix-no'); const acc1 = await page.evaluate(() => window.__argus.ctx.scorer.labels);
  check('поправка «мимо» учит чтение лица', acc1 === acc0 + 1);
  /* a clip none of whose copies plays: its opening frame stays on the screen and the showing is counted as a photo */
  const brokenId = await showNow(page, catalog.topics.filter(t => clipsOf(t) === 'wide' && !lovedTopic(t)).pop().id, 'video', { video: UP + '480p-broken.webm', sources: [{ src: UP + '480p-broken.webm', type: 'video/webm' }, { src: UP + '360p-broken.mov', type: 'video/quicktime' }] });
  await run(page, 600, () => viewer(page, { all: 'love' })); await tick(900); await run(page, 600, () => viewer(page, { all: 'love' })); // (the copies fail to load in real time, not in the page's faked one)
  const br = await page.evaluate(() => ({ id: window.__argus.S.cur.item.id, format: document.getElementById('card').dataset.format, video: document.querySelectorAll('#media video').length, still: document.querySelectorAll('#media img.fit').length, kicker: document.getElementById('c-kicker').textContent, sound: document.getElementById('btn-sound').hidden }));
  check('A6 · ролик, который не проигрывается, не пропадает: остаётся его кадр, показ считается как фото', brokenId && br.id === brokenId && br.format === 'photo' && br.video === 0 && br.still === 1 && /Фото/.test(br.kicker) && br.sound, JSON.stringify(br));
  /* «Подробнее» */
  await showNow(page, 'coffee', 'article'); await run(page, 1200, () => viewer(page, { all: 'love' }));
  const short = (await text(page, '#c-text')).length; await page.click('#btn-more'); const long = (await text(page, '#c-text')).length;
  check('«Подробнее» раскрывает заметно больше текста, без скобок и транскрипций', (await state(page)).cur.format === 'article' && long > short + 150 && !/[()]/.test(await text(page, '#c-text')), `${short} → ${long} знаков`);
  await run(page, 20000, async () => { await viewer(page, { all: 'love' }); return (await state(page)).cur.format === 'article'; });

  /* profile */
  await page.click('[data-tab="profile"]'); await tick(60); const prof = await text(page, '#view-profile'); await shot(page, 'v5-profile');
  s = await state(page); check('лента встаёт на паузу, пока открыт профиль', s.paused && s.why === 'tab');
  const segs = await block(page, 'Кто вы как аудитория').locator('.bar').allInnerTexts(); /* (this viewer's taste is mixed on purpose — two fields and sixteen scattered topics — so which archetype leads varies from run to run;
     that clean tastes give the right archetypes is checked in brain.test.mjs) */
  check('расшифровка аудитории: четыре сегмента с долями, среди них — про животных или космос', segs.length === 4 && segs.every(x => /\d+%/.test(x)) && segs.some(x => /Исследователь|Натуралист/.test(x)) && parseInt(segs[0].match(/(\d+)%/)[1], 10) >= 20, segs.map(x => x.replace(/\s+/g, ' ')).join(' | '));
  const holds = await block(page, 'Что вас держит').locator('.bar span').allInnerTexts(); check('что держит: только любимые темы', holds.length >= 4 && holds.every(h => lovedNames.some(n => h.startsWith(n))), holds.map(x => x.replace(/\s+/g, ' ')).join(', '));
  const found = await block(page, 'Вы ещё не знаете').locator('.tag.gold').allInnerTexts(), hyp = await block(page, 'Вы ещё не знаете').locator('.bar').allInnerTexts(), outside = catalog.topics.filter(t => SURPRISE.includes(t.id)).map(t => t.ru);
  check('скрытые желания: открытия — только темы ВНЕ любимых областей', found.length >= 1 && found.every(f => outside.some(n => f.startsWith(n))), 'открытия: ' + found.join(', '));
  check('скрытые желания: в середине сессии — гипотезы о ещё не показанных темах любимых областей', mid && mid.hyp.length >= 2 && mid.hyp.every(h => /гипотеза/.test(h) && mid.unseen.some(n => h.startsWith(n))) && mid.hyp.some(h => LIKES.some(d => h.includes(domRu(d)))), mid ? mid.hyp.map(x => x.replace(/\s+/g, ' ')).join(' | ') : 'нет');
  check('к концу сессии гипотезы либо есть, либо честно кончились', hyp.every(h => /гипотеза/.test(h)), hyp.length + ' гипотез');
  check('кого интересно смотреть: блок заполнен или честно пуст', /×\d+|не выделяется|Нет сигнала/.test(await block(page, 'Кого вам интересно').innerText()), (await block(page, 'Кого вам интересно').innerText()).split('\n').slice(2, 6).join(' '));
  const col = await block(page, 'Цвет и стиль').innerText(); check('цвет: вкус к темам не выдаётся за вкус к цвету', /Надёжной разницы нет|п\./.test(col) && !/Цвет: [а-яё, ]+ · \+[2-9]\d п\./.test(col), col.split('\n').slice(2).join(' '));
  const lose = await block(page, 'Где вас теряем').innerText(); check('зоны потери названы, с числом пунктов и долей недосмотренного', /−\d+ п\./.test(lose) && /не досмотрено: \d+%/.test(lose), lose.split('\n').slice(2, 7).join(' '));
  const buy = await block(page, 'Что вы готовы купить').locator('tbody tr').allInnerTexts(); check('что готов купить: таблица по реакции на показанный товар', buy.length >= 1 && buy.some(r => /\t1$/.test(r)), buy.map(x => x.replace(/\t/g, ' | ')).slice(0, 3).join(' ; '));
  const hab = await block(page, 'Привычки просмотра').innerText(); check('привычки: время, удержание внимания, решение «не моё», темп, формат', /Обычное время на материал\s+\d/.test(hab) && /Внимание держится без отрыва\s+\d/.test(hab) && /«Не моё» вы решаете за\s+\d/.test(hab) && /в минуту/.test(hab) && /Формат, который держит лучше\s+(Статья|Фото|Ролик|Стиль-карта|разницы нет)/.test(hab), hab.split('\n').slice(2).join(' ').slice(0, 260));
  const mk = await block(page, 'Маркетинговый профиль').innerText(); check('маркетинговый профиль: сегмент, что показывать, формат, цвета, люди, чего избегать, предложения', ['Сегмент', 'Показывать', 'Формат', 'Цвета креатива', 'Не показывать', 'Главное успеть показать за'].every(k => mk.includes(k)) && lovedNames.some(n => mk.includes(n)) && await block(page, 'Маркетинговый профиль').locator('.tag.gold').count() >= 1, mk.split('\n').slice(2).join(' ').slice(0, 300));
  const keys = block(page, 'Ключи и статистика'); const rows = await keys.locator('tbody tr').count(); check('ключи: таблица статистики по темам', rows >= 40, rows + ' тем');
  const facets = await keys.locator('[data-facet]').allInnerTexts(); check('ключи по группам: тема, область, формат, люди, настроение, цвет, тон, насыщенность, температура, стиль', facets.length === 11 && facets.filter(f => !/Лицо в кадре/.test(f)).every(f => Number(f.split('·')[1]) > 0), facets.join(' | '));
  await keys.locator('[data-facet="hue"]').click(); await tick(40); const hueRow = await block(page, 'Ключи и статистика').locator('tbody tr').first().innerText(); check('у ключа цвета своя статистика: показы, интерес, отличие, надёжность, внимание, улыбка, напряжение, отвлечения, недосмотры', hueRow.split('\t').length === 11 && /hue:/.test(hueRow), hueRow.replace(/\t/g, ' | '));
  const table = await page.evaluate(() => { const { ctx } = window.__argus, n = {}; for (const j of ctx.journal) for (const k of j.keys) n[k] = (n[k] || 0) + 1; return ctx.profile.shown().filter(k => ctx.profile.keys[k].n !== n[k]).length; });
  check('счётчики показов по каждому ключу совпадают с журналом', table === 0, 'расхождений: ' + table);
  /* how the face of this viewer answers: a smile and raised brows on what was watched to the end, a still face on what was left */
  const fb = await text(page, '#face-block'), fRows = Object.fromEntries((await page.locator('#face-table tbody tr').evaluateAll(rs => rs.map(r => [r.dataset.k, [...r.children].map(c => c.textContent)])))), wRows = Object.fromEntries((await page.locator('#face-weights tbody tr').evaluateAll(rs => rs.map(r => [r.dataset.k, [...r.children].map(c => c.textContent)]))));
  const fpN = await page.evaluate(() => { const j = window.__argus.ctx.journal.filter(x => x.attn != null && x.face); return [j.filter(x => x.part >= 0.9).length, j.filter(x => x.part < 0.4).length]; });
  check('B8 · в профиле блок «Как отвечает ваше лицо»: на досмотренных — радость и удивление, на брошенных их нет; сказано словами и числами', /Как отвечает ваше лицо/.test(fb) && /Когда вы досматриваете, заметнее: [^.]*радость/.test(await text(page, '#face-say')) && fRows.smile && Number(fRows.smile[1]) >= 25 && Number(fRows.smile[2]) <= 12 && Number(fRows.smile[1]) - Number(fRows.smile[2]) >= 20 && /^\+\d+ п\.$/.test(fRows.smile[3]) && fRows.surprise && Number(fRows.surprise[1]) > Number(fRows.surprise[2]) && (await text(page, '#face-n')).startsWith(`Досмотрено показов: ${fpN[0]} · брошено в начале: ${fpN[1]}.`) && fpN[0] >= 5 && fpN[1] >= 5, `${(await text(page, '#face-say')).replace(/\s+/g, ' ')} · радость: ${fRows.smile && fRows.smile.slice(1).join(' / ')} · досмотрено ${fpN[0]}, брошено ${fpN[1]}`);
  check('B3, B7 · там же честно сказано: это признаки реакции, а не чтение мыслей; уши не читаются; щёки сами не читаются — только «улыбка до глаз»; нос читается по точкам лица — слабее губ; опущенные уголки губ почти не читаются; плач и страх отличаются не всегда; характер по форме лица не определяется', /признаки реакции, а не чтение мыслей/.test(fb) && /Уши не читаются \(мимики у них нет, вместо них — голова\)/.test(fb) && /щёки сами не читаются — только «улыбка до глаз» \(при улыбке сужаются глаза\), нос читается по точкам лица — слабее губ, только заметно сморщенный/.test(fb) && /опущенные уголки губ почти не читаются/.test(fb) && /плач от улыбки и страх от удивления отличаются не всегда/.test(fb) && !/нос и щёки/.test(fb) && !/не различает/.test(fb) && /характер по форме лица не определяется/.test(fb));
  const wS = await page.evaluate(() => window.__argus.ctx.scorer.w);
  check('B8 · там же — что Аргус подстроил под этого зрителя: вес радости вырос (у него улыбка идёт с досмотром), начальный и нынешний вес названы', wRows.smile && wRows.smile[1] === '+1,70' && wRows.smile[2] === '+' + wS.smile.toFixed(2).replace('.', ',') && wS.smile > PRIOR_W.smile + 0.05 && wRows.smile[3] === 'с досмотром' && Object.keys(wRows).every(k => Math.abs(wS[k] - PRIOR_W[k]) >= 0.05), Object.entries(wRows).map(([k, r]) => `${r[0]}: ${r[1]} → ${r[2]} (${r[3]})`).join(' · '));
  await page.locator('#face-block').scrollIntoViewIfNeeded(); await shot(page, 'v5b-profile-face');
  await block(page, 'Ключи и статистика').locator('[data-cols="face"]').click(); await tick(40); const fth = await page.locator('#keys-face thead th').allInnerTexts(), frow = (await page.locator('#keys-face tbody tr').first().innerText()).split('\t');
  check('B7 · признаки лица по каждому ключу: столбцы «Лицо и голова» в таблице ключей', fth.length === 18 && ['радость', 'удивление', 'сосредоточенность', 'скепсис', 'отвращение', 'скука'].every((n, i) => fth[3 + i].toLowerCase() === n) && fth.some(h => h.toLowerCase() === 'улыбка до глаз') && frow.length === 18 && /hue:/.test(frow[0]) && frow.slice(3).every(c => /^(−?\d+|—)$/.test(c)), fth.slice(3).join(' | ') + ' · ' + frow.join(' | '));
  await block(page, 'Ключи и статистика').locator('[data-cols="watch"]').click(); await tick(40);
  check('лайков в профиле нет: только считанные сигналы; склонения верны', /Лайков и анкет здесь нет/.test(prof) && !/\b1 показам|\b1 ответов|\b2 показов/.test(prof));

  /* my page */
  await page.click('[data-tab="page"]'); await run(page, 1500); await shot(page, 'v6-page');
  const mine = page.locator('#view-page .mine'); const heroT = await text(page, '#view-page .m-hero h2');
  check('личная страница собрана: главный блок по любимой теме', await mine.count() === 1 && lovedNames.some(n => heroT.toLowerCase().includes(n.toLowerCase())), heroT);
  const pageT = await mine.innerText(), sureT = await page.locator('#view-page .m-card em').allInnerTexts();
  check('на ней подборка, блок «ещё не знаете», предложения и объяснение', await page.locator('#view-page .m-card').count() >= 3 && /Вы ещё не знаете, но посмотрите/i.test(pageT) && await page.locator('#view-page .m-offer').count() >= 1 && await page.locator('#view-page .m-why li').count() >= 3, (await page.locator('#view-page .m-card').count()) + ' карточек');
  const heroName = heroT.split('·')[1].trim().toLowerCase(); check('тема главного блока не повторяется в «ещё не знаете»', !sureT.filter(t => /открытие|гипотеза/.test(t)).some(t => t.toLowerCase().startsWith(heroName)), sureT.filter(t => /открытие|гипотеза/.test(t)).join(' | '));

  /* calculator */
  await page.click('[data-tab="calc"]'); await tick(60); await shot(page, 'v7-calc');
  let out = (await text(page, '#calc-out')).replace(/\s+/g, ' '); check('расчёт (базовый): продажи +6,9%, охват +5,0%, переходы +15,5%, вовлечение +9,2%, потенциальные и непотенциальные', /Продажи \+6,9% заказов 200 → 214/.test(out) && /Охват рекламы при том же бюджете \+5,0% показов 500 000 → 525 000/.test(out) && /Переходы с рекламы \+15,5% 5 000 → 5 775/.test(out) && /Вовлечение \+9,2%/.test(out) && /потенциальных \+138 1 500 → 1 638/.test(out) && /непотенциальных \+64 700 → 764/.test(out), out);
  await page.fill('#calc-optIn', '50'); await tick(40); out = await text(page, '#calc-out'); check('расчёт пересчитывается от своих чисел', /\+10,5%/.test(out), out.split('\n').slice(0, 3).join(' '));
  await page.fill('#calc-reachEl', '0'); await tick(40); check('без удешевления показов охват не меняется, переходы растут только от отклика', /Охват рекламы при том же бюджете \+0,0%/.test((await text(page, '#calc-out')).replace(/\s+/g, ' ')) && /Переходы с рекламы \+10,0%/.test((await text(page, '#calc-out')).replace(/\s+/g, ' ')));
  const calcT = await text(page, '#view-calc'); check('расчёт объясняет вклад камеры, откуда числа и чего в них нет', /Сама камера поверх поведения добавляет \+4,5%/.test(await text(page, '#calc-note')) && /допущения, а не замеры/.test(calcT) && /McKinsey/.test(calcT) && /Охват\. Число людей/.test(calcT) && /AI Act/.test(calcT));
  const st = await page.evaluate(() => window.__argus.ctx.journal.filter(x => x.how === 'random' && x.format !== 'style').length);
  check('замер на самом зрителе: подобранное против контрольных случайных показов', /Подобрано Аргусом/.test(calcT) ? /Случайная тема \(контроль\)/.test(calcT) && /\+\d/.test(await page.locator('#view-calc .block:has(h2:text("Замер на вас")) .big-num').last().innerText()) : st < 5 && /не меньше 8 подобранных показов и 5 контрольных/.test(calcT), `контрольных показов: ${st}; ` + (await page.locator('#view-calc .block:has(h2:text("Замер на вас"))').innerText()).replace(/\s+/g, ' ').slice(60, 300));

  /* data */
  await page.click('[data-tab="data"]'); await tick(60); await shot(page, 'v8-data');
  const data = await text(page, '#view-data'); check('данные: счётчики, журнал показов, триггеры', /Показов засчитано\s+\d+/.test(data) && await page.locator('#view-data table').count() === 2 && await page.locator('#view-data table').last().locator('tbody tr').count() >= 60 && /204 · 23/.test(data));
  const trig = await page.locator('#view-data table').first().innerText(); check('в таблице триггеров названы все три повода: интерес, взгляд на метке, нажатие на метку', /интерес выше порога/.test(trig) && /взгляд задержался на метке/.test(trig) && /нажатие на метку/.test(trig));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#data-export')]); const file = path.join(os.tmpdir(), 'argus-export-' + process.pid + '.json'); await dl.saveAs(file); const exp = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file);
  check('выгрузка: JSON с ключами, сегментами, привычками, покупательским интересом, журналом', exp.tool === 'Argus GMM' && exp.keys.length > 80 && exp.keys.every(k => k.name && k.views > 0) && exp.segments.length === 14 && exp.journal.length >= 150 && exp.habits.views >= 150 && exp.buying.length >= 1 && exp.reading.lessonsFromBehaviour >= 20 && exp.signal === true, `${exp.keys.length} ключей, ${exp.journal.length} записей`);
  check('в выгрузке нет ни кадров, ни координат лица', !/landmark|data:image|blob:/.test(JSON.stringify(exp)));
  const kept = await page.evaluate(k => { window.__argus.ctx.save(); return { keys: Object.keys(localStorage).sort(), stored: JSON.parse(localStorage.getItem(k)) }; }, 'argus.gmm.v1'), notOut = notInExport(kept.stored, exp);
  check('S1 · всё, что страница хранит в браузере о зрителе, есть в выгрузке: каждое поле хранилища с тем же содержимым — и лучшие материалы тем, и настройки', notOut.length === 0 && Object.keys(kept.stored.best).length >= 10 && Object.keys(exp.best).length === Object.keys(kept.stored.best).length && typeof exp.settings.auto === 'boolean' && kept.keys.join() === [GATE_KEY, 'argus.gmm.v1'].sort().join(), `полей в хранилище: ${Object.keys(kept.stored).join(', ')}; нет в выгрузке: ${notOut.join(', ') || 'ни одного'}; лучших материалов: ${Object.values(exp.best).flat().length} по ${Object.keys(exp.best).length} темам; в памяти браузера ключи: ${kept.keys.join(', ')}`);
  const SIGNS = ['smile', 'surprise', 'focus', 'skeptic', 'disgust', 'bored', 'awe', 'sad', 'tension', 'cheek', 'nod', 'shake', 'tilt', 'yawn', 'lean'], withFace = exp.journal.filter(x => x.face), camKeys = exp.keys.filter(k => k.face);
  check('B7 · в выгрузке — лицо по каждому показу и по каждому ключу, названия признаков, портрет лица и подстроенные веса', withFace.length >= 150 && withFace.every(x => SIGNS.every(k => typeof x.face[k] === 'number')) && camKeys.length > 80 && camKeys.every(k => SIGNS.slice(1).every(e => typeof k.face[e] === 'number') && 'displeasure' in k) && exp.face.signs.bored === 'скука' && exp.face.signs.skeptic === 'скепсис' && exp.face.signs.disgust === 'отвращение' && exp.face.portrait.ready && exp.face.portrait.rows.some(r => r.key === 'smile' && r.diff > 0.2) && exp.reading.tuned.some(r => r.key === 'smile' && r.diff > 0) && exp.reading.startingWeights.bored === -1, `${withFace.length} показов с лицом, ${camKeys.length} ключей с лицом; подстроено: ${exp.reading.tuned.map(r => r.ru).join(', ')}`);
  const jhead = await page.locator('#view-data table').last().locator('thead th').allInnerTexts(), jf = jhead.findIndex(t => /лицо и голова/i.test(t)), jcells = (await page.locator('#view-data table').last().locator('tbody tr').allInnerTexts()).map(r => r.split('\t')[jf]);
  check('B7 · в журнале показов у каждого показа — что делало лицо', jf >= 0 && jcells.filter(c => /^радость \d+ · удивление \d+/.test(c)).length >= 10 && jcells.filter(c => c === 'спокойное лицо').length >= 5 && jcells.every(c => c && c !== '—'), jcells.slice(0, 4).join(' | '));

  /* persistence */
  const watched = new Set(await page.evaluate(() => window.__argus.ctx.journal.map(j => j.id)));
  const storage = await ctx.storageState(); await ctx.close();
  const again = await open(browser, srv, { query: '?sim=1', clock: true, storage });
  await run(again.page, 1500); await again.page.click('#btn-cam'); await run(again.page, 2500, async () => (await state(again.page)).mode !== 'feed');
  const s2 = await state(again.page); check('между сессиями профиль и привычки сохраняются, холодный анализ не повторяется', s2.mode === 'feed' && s2.total >= 150 && /С возвращением/.test(await text(again.page, '#toast')), 'помнит ' + s2.total + ' показов');
  const fresh = []; let lastId = null; await run(again.page, 400000, async () => { await viewer(again.page, TASTE); const x = await state(again.page); if (x.cur && x.cur.id !== lastId) { lastId = x.cur.id; fresh.push(x.cur.id); } return fresh.length < 20; });
  check('A4 · и в новой сессии уже виденное не показывается снова', fresh.length >= 20 && fresh.filter(id => watched.has(id)).length === 0, `${fresh.length} материалов новой сессии, из них виденных раньше: ${fresh.filter(id => watched.has(id)).length}`);
  await again.page.click('[data-tab="data"]'); await tick(40); await again.page.click('#data-erase'); await tick(30); await again.page.click('#data-erase'); await again.page.waitForLoadState('load'); await run(again.page, 500);
  check('«Стереть всё» удаляет накопленное', await again.page.evaluate(() => localStorage.getItem('argus.gmm.v1') === null && window.__argus.ctx.profile.total === 0));
  check('без ошибок и нарушений политики безопасности', problems.length + again.problems.length === 0, [...problems, ...again.problems].slice(0, 3).join(' ; '));
  await again.ctx.close();
}

async function scenarioNoSignal(browser, srv) {
  console.log('\n— когда сигнала нет: безразличный зритель, закрытые глаза, пустое кресло; потом зритель, которому важен цвет —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await startSim(page); await run(page, 6000, async () => (await state(page)).mode !== 'feed');
  await run(page, 900000, async () => { await viewer(page, { all: 'watch' }); return (await state(page)).views < 30; });
  let s = await state(page); const jr = await page.evaluate(() => window.__argus.ctx.journal.map(x => x.interest));
  check('неподвижное лицо, досмотревшее всё, получает ровную оценку около 60', Math.max(...jr) - Math.min(...jr) < 0.12 && jr[0] > 0.5 && jr[0] < 0.7, `интерес ${Math.round(Math.min(...jr) * 100)}–${Math.round(Math.max(...jr) * 100)} на ${jr.length} показах`);
  check('без реакции лица триггеры не срабатывают', s.triggers.length === 0, s.triggers.length + ' триггеров');
  check('Аргус сам говорит, что не различает', /почти одинаково/.test(await text(page, '#think')), await text(page, '#think'));
  await page.click('[data-tab="profile"]'); await tick(60); await shot(page, 's1-profile-no-signal');
  const warn = await page.locator('#view-profile .note.warn').innerText().catch(() => '');
  check('профиль: предупреждение «реагируете на всё одинаково» вместо выводов', /реагируете на всё почти одинаково/.test(warn), warn);
  check('профиль: сегмент не назначается', await block(page, 'Кто вы как аудитория').locator('.bar').count() === 0 && /одинаково|не выделяется/.test(await block(page, 'Кто вы как аудитория').innerText()));
  check('профиль: любимые темы, открытия, зоны потери и маркетинговый профиль не выдумываются', /Ничего не выделяется/.test(await block(page, 'Что вас держит').innerText()) && /Нет сигнала/.test(await block(page, 'Вы ещё не знаете').innerText()) && await block(page, 'Вы ещё не знаете').locator('.bar, .tag.gold').count() === 0 && await block(page, 'Где вас теряем').locator('.bar').count() === 0 && await block(page, 'Маркетинговый профиль').locator('dl').count() === 0 && await block(page, 'Цвет и стиль').locator('.tag').count() === 0);
  await page.click('[data-tab="page"]'); await tick(60);
  check('личная страница не собирается из ничего', await page.locator('#view-page .mine').count() === 0 && /одинаково|не удержал/.test(await text(page, '#view-page')), (await text(page, '#view-page')).replace(/\s+/g, ' ').slice(0, 200));
  await page.click('[data-tab="feed"]'); await run(page, 600);

  /* eyes shut */
  await run(page, 1500, () => viewer(page, { all: 'watch' })); const v0 = (await state(page)).views;
  await page.evaluate(() => Object.assign(window.__argusSim, { eyesClosed: 0.9 })); await run(page, 30000); s = await state(page);
  check('закрытые глаза: лента ждёт, показы не копятся', s.paused && s.why === 'absent' && s.views <= v0 + 1 && /Вы не смотрите на экран/.test(await text(page, '#pause-text')), `за 30 с засчитано ${s.views - v0}; «${await text(page, '#pause-text')}»`);
  await page.evaluate(() => Object.assign(window.__argusSim, { eyesClosed: 0.05 })); await run(page, 1500); check('глаза открылись — лента продолжает сама', !(await state(page)).paused);
  /* nobody there */
  const v1 = (await state(page)).views; await page.evaluate(() => Object.assign(window.__argusSim, { present: false })); await run(page, 30000); s = await state(page);
  check('зритель ушёл: лента ждёт, показы не копятся', s.paused && s.why === 'absent' && s.views <= v1 + 1 && /Вас нет перед экраном/.test(await text(page, '#pause-text')), `за 30 с засчитано ${s.views - v1}`);
  await page.evaluate(() => Object.assign(window.__argusSim, { present: true })); await run(page, 1500); check('вернулся — лента продолжает сама', !(await state(page)).paused);
  /* watched a third of a clip, then left: the showing is kept, without the seconds nobody watched */
  const fresh = (await run(page, 400000, async () => { await viewer(page, { all: 'watch' }); const x = await state(page); return !(x.cur && x.cur.format === 'video' && x.cur.cap >= 12 && x.cur.dur > 0.3 && x.cur.dur < 1); })) === false; // a clip of 12 seconds or longer that has just begun
  const jn = (await state(page)).journal, cap = (await state(page)).cur.cap; await run(page, cap / 3 * 1000 - 400, () => viewer(page, { all: 'watch' })); await page.evaluate(() => Object.assign(window.__argusSim, { present: false })); await run(page, 3000);
  const j0 = await page.evaluate(() => window.__argus.ctx.journal[0]); await page.evaluate(() => Object.assign(window.__argusSim, { present: true })); await run(page, 800);
  check('ушёл на трети ролика: показ записан как «посмотрел треть», без штрафа за пустые секунды', fresh && (await state(page)).journal === jn + 1 && j0.end === 'away' && j0.attn > 0.95 && j0.part > 0.25 && j0.part < 0.45 && j0.interest > 0.15 && j0.interest < 0.35, JSON.stringify({ end: j0.end, cap, dur: j0.dur, part: j0.part, attn: j0.attn, interest: j0.interest }));

  /* a viewer who cares about colour, not topic */
  await run(page, 2500000, async () => { await viewer(page, { hue: 'blue', else: 'leave' }); return (await state(page)).views < 190; });
  await page.click('[data-tab="profile"]'); await tick(60); const col = await block(page, 'Цвет и стиль').innerText(); await shot(page, 's2-profile-colour');
  check('зритель, которому важен цвет: «синий» надёжно радует', /Цвет: синий · \+\d+ п\./.test(col), col.split('\n').slice(2).join(' '));
  await page.click('[data-tab="page"]'); await tick(80); const mine = page.locator('#view-page .mine');
  check('и личная страница синяя', await mine.count() === 1 && await mine.evaluate(e => e.style.getPropertyValue('--p-h')) === '218' && /синий/.test(await page.locator('#view-page .m-meta').first().innerText()), await mine.count() ? await page.locator('#view-page .m-meta').first().innerText() : 'страницы нет');
  check('без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close();
}

async function scenarioGazeBias(browser, srv) {
  console.log('\n— взгляд смещён, как бывает у веб-камеры: метка товара под подписью —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await startSim(page); await run(page, 6000, async () => (await state(page)).mode !== 'feed');
  const gazeOpens = async () => (await state(page)).triggers.filter(k => k === 'gaze').length;
  /* the viewer reads the caption with a still face; the gaze is estimated lower than it is */
  const read = shift => lookAt(page, '#c-text', shift).then(() => page.evaluate(() => Object.assign(window.__argusSim, { smile: 0.05, browUp: 0.05 })));
  const geo = await page.evaluate(() => { const r = id => document.getElementById(id).getBoundingClientRect(); return { err: window.__argus.S.gazeErr, text: (r('c-text').top + r('c-text').bottom) / 2 / innerHeight, src: r('c-src').bottom / innerHeight }; });
  /* within the measured precision (±5% of the screen): the pin under the caption must not go off */
  const v0 = (await state(page)).views; await run(page, 80000, () => read(0.04));
  let s = await state(page); check('смещение взгляда в пределах измеренной точности при чтении подписи не открывает товар', await gazeOpens() === 0 && s.views - v0 >= 3 && s.gazeQ === 'fine', `точность ±${Math.round(geo.err * 100)}%, смещение 4%: открытий по взгляду ${await gazeOpens()}, засчитано показов ${s.views - v0}`);
  /* twice the measured precision: the estimate falls on the pin while the eyes are on the caption. The page must notice and switch it off */
  const v1 = s.views, pin = await (async () => { await run(page, 30000, async () => { await read(0.04); return !(await state(page)).cur.pin; }); return page.evaluate(() => { const r = document.getElementById('pin').getBoundingClientRect(), t = document.getElementById('c-text').getBoundingClientRect(); return (r.top + r.height / 2 - (t.top + t.height / 2)) / innerHeight; }); })();
  await run(page, 90000, async () => { await read(pin); return (await state(page)).gazeQ === 'fine'; }); const toast = await text(page, '#toast').catch(() => '');
  await run(page, 600, () => read(pin)); s = await state(page);
  check('при сбое взгляда показ товара по взгляду сам отключается после двух ложных срабатываний', await gazeOpens() === 2 && s.gazeQ === 'rough' && /взгляд: грубо/.test(await text(page, '#chip-cam')) && /Показ товара по взгляду отключён/.test(toast), `смещение ${Math.round(pin * 100)}% экрана: открытий по взгляду ${await gazeOpens()}, взгляд: ${s.gazeQ}`);
  await run(page, 60000, () => read(pin)); s = await state(page);
  check('после отключения метка взглядом больше не открывается, лента продолжает считать показы по общему вниманию', await gazeOpens() === 2 && s.views - v1 >= 4, `открытий по взгляду: ${await gazeOpens()}, засчитано: ${s.views - v1}`);
  /* (the tap is made while the clip still has more than a second to go: with the camera the feed turns the page itself — at the end of the clip, or after five
     seconds of a still face — and a product opened in the last instant of a clip would leave with it before the check looks) */
  await run(page, 30000, async () => { await read(pin); const x = await state(page); return !(x.cur && x.cur.pin && !x.cur.offer && x.cur.dur < Math.min(x.cur.cap, 5) - 1.2); }); await page.click('#pin'); await run(page, 200);
  s = await state(page); check('нажатием метка открывается по-прежнему', await page.locator('#offer').isVisible() && s.triggers[0] === 'tap', `товар на экране: ${await page.locator('#offer').isVisible()}; последние срабатывания: ${s.triggers.slice(0, 3).join(', ')}; ролик: ${s.cur ? `${s.cur.id}, метка ${!!s.cur.pin}, товар открыт ${!!s.cur.offer}` : 'нет'}`);
  check('без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close();
}

async function scenarioNoCamera(browser, srv) {
  console.log('\n— без камеры, телефон 390×800, пропала сеть —');
  const phone = { width: 390, height: 800 };
  let { ctx, page, problems } = await open(browser, srv, { viewport: phone, clock: true, touch: true });
  await run(page, 5000, async () => (await state(page)).cold < 8); await shot(page, 'n1-welcome-phone');
  const tabs = await page.locator('.tabs button').evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent, l: r.left, r: r.right, b: r.bottom, w: b.scrollWidth - b.clientWidth }; }));
  check('телефон: все пять разделов видны внизу без прокрутки', tabs.length === 5 && tabs.every(t => t.l >= 0 && t.r <= 390 && t.w <= 0 && t.b <= 800 && t.b > 750) && tabs[4].t === 'Данные', tabs.map(t => `${t.t} ${Math.round(t.l)}–${Math.round(t.r)}`).join(', '));
  await page.click('#btn-nocam'); await run(page, 1000);
  const tiles = await page.locator('#mosaic .tile').evaluateAll(ts => ts.map(t => { const r = t.getBoundingClientRect(), l = t.querySelector('span').getBoundingClientRect(); return { b: r.bottom, lb: l.bottom, h: r.height }; })), navTop = (await rect(page, '.tabs')).t;
  check('телефон: мозаика первых секунд целиком на экране над разделами, подписи видны', tiles.length === 4 && tiles.every(t => t.b <= navTop + 1 && t.lb <= navTop && t.h > 120) && /Наведите указатель или нажмите/.test(await text(page, '#cold-text')), tiles.map(t => Math.round(t.b)).join(', ') + ' · разделы с ' + Math.round(navTop)); await shot(page, 'n2-cold-phone');
  await run(page, 6500, async () => (await state(page)).mode === 'cold');
  await run(page, 800); let s = await state(page); const tw = await page.locator('#toast').evaluate(e => e.getBoundingClientRect().width);
  check('без камеры и без движения указателя гипотеза не выдумывается', s.mode === 'feed' && !s.camera && s.hypo.signal === false && /сигнала не хватило/.test(await text(page, '#toast')) && s.cur.how !== 'gaze', JSON.stringify(s.hypo));
  check('телефон: всплывающая подсказка — нормальная строка, не узкий столбик', tw > 280, Math.round(tw) + ' px');
  const chip = await page.locator('#chip-cam').evaluate(e => ({ t: e.textContent, cut: e.scrollWidth > e.clientWidth + 1, r: e.getBoundingClientRect().right }));
  check('статус честно говорит: только поведение — целиком, не обрезан; подсказка, что листать надо самому', chip.t === 'без камеры: только поведение' && !chip.cut && chip.r <= 390 && /свайп вверх/.test(await text(page, '#hint-nocam')), JSON.stringify(chip));
  /* an empty room */
  const id0 = s.cur.id; await run(page, 600000); s = await state(page);
  check('пустая комната без камеры: за 10 минут ни одного показа, лента стоит', s.views === 0 && s.cur.id === id0 && s.total === 0 && s.cur.idle === true, `показов: ${s.views}`);
  await page.click('#btn-next'); await run(page, 400); check('брошенный материал не засчитывается и после возвращения', (await state(page)).views === 0);
  /* a living viewer without a camera: stays on what they like, flips the rest at once */
  const liked = [];
  for (let i = 0; i < 26; i++) {
    const x = await state(page), like = x.cur.format !== 'style' && i % 2 === 0; const bb = await page.locator('#card').boundingBox(); await page.mouse.move(bb.x + 40 + i, bb.y + 60);
    await run(page, like ? x.cur.cap * 1000 : 900); liked.push([x.cur.id, like]); await page.click('#btn-next'); await run(page, 300);
  }
  const jr = await page.evaluate(() => window.__argus.ctx.journal), by = Object.fromEntries(liked), m = a => a.reduce((x, y) => x + y.interest, 0) / a.length, hi = jr.filter(x => by[x.id] === true), lo = jr.filter(x => by[x.id] === false);
  check('без камеры: оценка по времени и свайпам — досмотрел выше, пролистал ниже', hi.length >= 8 && lo.length >= 8 && m(hi) > m(lo) + 0.3 && jr.every(x => x.attn === null), `досмотрел: ${Math.round(m(hi) * 100)}, пролистал: ${Math.round(m(lo) * 100)}`);
  check('без камеры лента сама не листает: каждый ролик ждал зрителя', (await state(page)).hist === 28, 'нажатий «следующий»: 27, материалов в истории: ' + (await state(page)).hist);
  check('на телефоне нет горизонтальной прокрутки в ленте', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot(page, 'n3-feed-phone');
  /* what Argus reads: a sheet under the round «face» button */
  const shut = await rect(page, '#live'); await page.click('#btn-face'); await tick(500); const sheet = await rect(page, '#live'), meterW = await page.locator('#meters .track').first().evaluate(e => e.getBoundingClientRect().width); await shot(page, 'n3a-sheet-phone');
  check('телефон: панель показателей закрыта и не выглядывает; по кнопке выезжает над разделами, шкалы во всю ширину', !shut.shown && sheet.shown && sheet.t >= 0 && sheet.b <= navTop + 1 && sheet.l === 0 && sheet.r === 390 && meterW > 150, `закрыта: ${shut.shown ? 'видна' : 'не видна'}; открыта: ${Math.round(sheet.t)}–${Math.round(sheet.b)}, шкала ${Math.round(meterW)} px`);
  await page.click('#live-x'); await tick(500); check('телефон: панель закрывается крестиком', !(await rect(page, '#live')).shown);
  for (const t of ['profile', 'page', 'calc', 'data']) {
    await page.click(`[data-tab="${t}"]`); await tick(60); const ok = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && scrollY === 0); if (t === 'profile') await shot(page, 'n4-profile-phone');
    /* the last block of a section must be reachable above the bar of sections */
    const end = await page.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight; const v = [...document.querySelectorAll('.view')].find(x => !x.hidden); v.scrollTop = v.scrollHeight; const last = (v.querySelector('.wrap') || v).lastElementChild; const r = last.getBoundingClientRect(), n = document.querySelector('.tabs').getBoundingClientRect(); v.scrollTop = 0; m.scrollTop = 0; return { bottom: r.bottom, nav: n.top }; });
    check(`телефон: раздел «${{ profile: 'Профиль', page: 'Страница', calc: 'Расчёт', data: 'Данные' }[t]}» без горизонтальной прокрутки, открывается сверху, конец не уходит под разделы`, ok && end.bottom <= end.nav + 1, `последний блок до ${Math.round(end.bottom)}, разделы с ${Math.round(end.nav)}`);
  }
  await page.click('[data-tab="profile"]'); await tick(60);
  const kv = await page.locator('#view-profile .kv.stack').evaluateAll(ds => ds.flatMap(d => { const k = [...d.children], out = []; for (let i = 0; i + 1 < k.length; i += 2) { const a = k[i].getBoundingClientRect(), b = k[i + 1].getBoundingClientRect(); out.push(b.top >= a.bottom - 1); } return out; }));
  check('телефон: в маркетинговом профиле значения стоят под подписями, без наложений', kv.length === 0 ? /почти одинаково|не держит|Ни одна тема/.test(await block(page, 'Маркетинговый профиль').innerText()) : kv.every(Boolean), kv.length + ' пар');
  /* the network is gone */
  await page.click('[data-tab="feed"]'); await run(page, 400); net.offline = true; const fmts = new Set(); const v0 = (await state(page)).views;
  for (let i = 0; i < 14; i++) { const bb = await page.locator('#card').boundingBox(); await page.mouse.move(bb.x + 30 + i, bb.y + 50); await run(page, 2500); const x = await state(page); if (x.cur) fmts.add(x.cur.format + (x.online ? '' : '-offline')); await page.click('#btn-next'); await run(page, 300); }
  const curator = await page.locator('#agents li[data-a="curator"] span').textContent(); // (the panel is a shut sheet on a phone: its text is read, not looked at)
  s = await state(page); check('сеть пропала — лента продолжает стиль-картами', s.views >= v0 + 10 && fmts.has('style-offline') && s.cur && /не отвечают — показываю стиль-карты/.test(curator), `${s.views - v0} показов без сети: ${[...fmts].join(', ')} · ${curator}`);
  /* В8: the network is back and the browser says so (its own «online» event — the test switches the browser's network off and on). The pause
     counted while nothing got through is dropped at once, the style cards lined up meanwhile give way, and the next turn of the page is a clip */
  const cool = await page.evaluate(() => Math.round((window.__argus.ctx.pool.coolUntil - Date.now()) / 1000)); net.offline = false; await ctx.setOffline(true); await tick(80); await ctx.setOffline(false); await run(page, 1400);
  const backNow = await page.evaluate(() => { const { S, ctx } = window.__argus; return { online: ctx.pool.online(), queue: S.queue.map(e => e.item.format) }; }), after = [];
  for (let i = 0; i < 3; i++) { await page.click('#btn-next'); await run(page, 600); await run(page, 4000, async () => (await state(page)).wait); const x = await state(page); after.push(x.wait ? 'ожидание' : x.cur.format); }
  check('В8 · сеть вернулась (браузер сообщил об этом): пауза после обрыва снята сразу, заготовленные стиль-карты убраны, следующий же свайп — ролик', cool >= 3 && backNow.online && !backNow.queue.includes('style') && after[0] === 'video' && after.every(f => f === 'video'), `до конца паузы оставалось ${cool} с; сразу после возврата сети очередь: ${backNow.queue.join(', ') || 'пусто'}; следующие показы: ${after.join(', ')}; куратор: ${await page.locator('#agents li[data-a="curator"] span').textContent()}`);
  check('без ошибок (кроме обрыва сети)', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
  /* a tap during the first seconds is a choice */
  ({ ctx, page, problems } = await open(browser, srv, { viewport: phone, clock: true, touch: true }));
  await run(page, 5000, async () => (await state(page)).cold < 8);
  /* one more material on the subject of the tile that will be tapped already stands at the head of the line (the materials of the
     first 5 seconds and the line are prepared apart, so now and then this happens by itself) */
  let twin; page.evaluate(async () => { const { S, ctx } = window.__argus, t = S.cold[2].topic, item = await ctx.pool.take(t, 'video'); if (item) S.queue.unshift({ item, how: 'explore' }); return item && { id: item.id, topic: t.id }; }).then(v => (twin = v || null)); for (let i = 0; i < 40 && twin === undefined; i++) await run(page, 200);
  await page.click('#btn-nocam'); await run(page, 800);
  const want = await page.locator('#mosaic .tile span').nth(2).innerText(); await page.locator('#mosaic .tile').nth(2).click(); await run(page, 6500, async () => (await state(page)).mode === 'cold'); s = await state(page);
  check('без камеры нажатие на плитку — это выбор: гипотеза и первый ролик по нему', s.hypo.signal && s.hypo.source === 'pointer' && domRu(s.hypo.top[0]) === want && s.cur.how === 'tap' && /вы выбрали/.test(await text(page, '#c-how')), `нажал «${want}» → ${s.hypo.top.map(domRu).join(', ')}`);
  const one = s.cur; await page.click('#btn-next'); await run(page, 400); const two = (await state(page)).cur; await page.click('#btn-next'); await run(page, 400); const three = (await state(page)).cur;
  check('A4 · одна тема не идёт дважды подряд, даже когда второй материал по ней уже стоял в очереди: он пропускает ход и не пропадает', twin && one.topic === twin.topic && two && two.topic !== one.topic && three && three.id === twin.id, twin ? `тема «${catalog.topic(twin.topic).ru}»: первый ${one.id}, второй — «${two && two.title}», третий ${three && three.id} (ждавший ${twin.id})` : 'второй материал не подготовлен');
  await ctx.close();
}

/* B: the whole face. A scripted face moves one zone at a time — the panel has to say exactly that; then the head, which stands in for the
   ears; then the number on the clip; then a viewer who watches everything to the end and answers with the face alone. */
const FACE_LIKES = ['food', 'music', 'travel', 'sport'];
async function scenarioFace(browser, srv) {
  console.log('\n— всё лицо: зоны, выражения, голова вместо ушей, оценка; зритель, который отвечает только лицом —');
  let { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await run(page, 6000, async () => (await state(page)).cold < 8);
  const hello = await text(page, '#over-welcome');
  check('B1, B3, B7 · перед началом сказано, что читается: мимика по зонам и голова, из них шесть выражений; чего нет — ушей и чтения характера по форме лица; и что читается слабо: щёки (только «улыбка дошла до глаз»), нос (по точкам лица, слабее губ), опущенные уголки губ (почти нет), слабые движения губ и бровей при повёрнутой голове, плач и страх', /больше двадцати движений: брови и лоб, веки, нос, губы, подбородок, челюсть, асимметрия/.test(hello) && /Щёки сами не читаются: видно только, что улыбка дошла до глаз\./.test(hello) && /Нос читается по точкам лица, слабее губ: только заметно сморщенный и только пока голова держится прямо\. Опущенные уголки губ почти не читаются\./.test(hello) && /Сжатые и вытянутые губы, одна бровь, усмешка — только пока голова почти прямо\./.test(hello) && /Плач от улыбки и страх от удивления отличаются не всегда\./.test(hello) && !/носа и щёк/.test(hello) && /голова — наклоны, повороты, кивки, покачивания/.test(hello) && /радость, удивление, сосредоточенность, скепсис, отвращение, скука/.test(hello) && /ушей — мимики у них нет, вместо них голова/.test(hello) && /по форме лица» — оно не работает/.test(hello) && /признак реакции, а не чтение мыслей/.test(hello));
  check('пока камера не включена, панель лица пуста и говорит об этом', await page.locator('#zones .zone').count() === 0 && /Появится, когда камера увидит лицо/.test(await text(page, '#zones')));
  await page.click('#btn-cam'); await run(page, 4000, async () => (await state(page)).mode !== 'cold'); await keepCalm(page);
  await run(page, 7000, async () => (await state(page)).mode !== 'feed');
  await page.evaluate(() => { window.__argus.ctx.settings.auto = false; }); // here the viewer turns the pages: a clip stays on the screen for as long as the face needs
  await mimic(page); await run(page, 1600);
  let z = await zonesNow(page);
  check('B1 · панель «Лицо по зонам»: лоб, брови, глаза и веки, щёки, нос, губы, челюсть, голова — у спокойного лица каждая зона в покое, а про щёки честно написано «видны только в улыбке»', Object.values(z.zones).map(v => v.name).join() === 'Лоб,Брови,Глаза и веки,Щёки,Нос,Губы,Челюсть,Голова' && Object.values(z.zones).map(v => v.text).join() === REST_FACE && Object.values(z.zones).every(v => !v.on && v.bar < 5) && z.tags.join() === 'спокойное лицо', Object.values(z.zones).map(v => `${v.name}: ${v.text}`).join(' · ') + ' → ' + z.tags.join(', '));
  const notes = (await text(page, '#zones-note')) + ' ' + (await text(page, '#faces-note'));
  check('B2, B3, B4, B6, B7 · на панели сказано: лоб читается по бровям; уши не читаются, вместо них голова; нос читается по точкам лица, слабее губ; щёки сами не читаются — только «подняты (улыбка до глаз)»; опущенные уголки губ почти не читаются; слабые движения губ и бровей — в названных пределах поворота и наклона головы; совсем слабые остаются «в покое»; плач и страх отличаются не всегда; что такое зевок; это не чтение мыслей и не характер по форме лица', /Лоб читается по бровям: это они его поднимают и морщат/.test(notes) && /Уши не читаются — мимики у них нет; вместо них голова/.test(notes) && /Нос читается по точкам лица, слабее губ: только заметно сморщенный и только пока голова держится прямо — иначе его строка пишет «не читается»/.test(notes) && /Щёки сами не читаются: их строка говорит только «подняты \(улыбка до глаз\)» — когда при улыбке сужаются глаза; надутые щёки не читаются\. Опущенные уголки губ почти не читаются\./.test(notes) && /пока голова повёрнута не больше чем на 8° и наклонена вперёд или назад не больше чем на 5° \(дальше 14° и 9° — совсем нет\); одна бровь выше другой, усмешка, рот в сторону — до 20° поворота \(дальше 30° — нет\)\. Слабые движения — мягко сведённые брови, едва заметная улыбка — остаются «в покое»/.test(notes) && /Плач программа отличает от улыбки не всегда, страх читает как удивление\. Зевок — рот, широко открытый дольше секунды, с опустившимися веками; с прежними глазами это «рот приоткрыт»/.test(notes) && /Признаки реакции, а не чтение мыслей/.test(notes) && /Характер по форме лица не определяется/.test(notes) && !/уш/i.test(Object.values(z.zones).map(v => v.name).join()), notes);

  /* one movement at a time: [requirement, what the face does, the zone, what the zone must say, the expression it adds up to] */
  /* the way the real model reports them: raised brows and wide-open eyes send «brows drawn» (0.33 at rest) and «lids narrowed» (0.48) down
     to nothing; lowered lids send «narrowed» up */
  const up = { browUp: 0.6, browOuter: 0.6, browInner: 0.3, browDown: 0, eyeSquint: 0.17, lidLow: 0.34 }, wide = { eyeWide: 0.2, eyeSquint: 0.03, lidLow: 0.18 }, one = { browAsym: 0.45, browOuter: 0.25, browUp: 0.25, browDown: 0.2 };
  const drawn = { browDown: 0.85 }, heavy = { eyesClosed: 0.4, lidLow: 0.8, eyeSquint: 0.72 };
  /* the nose by the points of the face (sense.js, noseFrom): the wings of the nose up, the inner ends of the brows down, the tip up — each by so
     much above the calm face of the scripted viewer (0.08 = a hundredth of the width of the face) */
  const calmNose = await page.evaluate(() => ['noseWing', 'noseBrow', 'noseTip'].map(k => window.__calm[k])), NOSE = (w, b = w, t = w) => ({ noseWing: calmNose[0] + w, noseBrow: calmNose[1] + b, noseTip: calmNose[2] + t });
  const moves = [
    ['B2', { smile: 0.6 }, 'lips', 'улыбка', /^радость \d+/], ['B2', { frown: 0.5 }, 'lips', 'уголки вниз', /^огорчение \d+/], ['B2', { lipPress: 0.6 }, 'lips', 'сжаты', /^напряжение \d+/], ['B2', { lipPucker: 0.6 }, 'lips', 'трубочкой', /^напряжение \d+/],
    ['B2', { smileAsym: 0.45 }, 'lips', 'усмешка', /^скепсис \d+/], ['B2', { upperLipUp: 0.6 }, 'lips', 'верхняя поднята', /^отвращение \d+/], ['B2', { mouthSide: 0.45 }, 'lips', 'в сторону', /^скепсис \d+/], ['B2', { lowerLipDown: 0.5 }, 'lips', 'нижняя опущена', null],
    ['B3', { sneer: 0.6 }, 'nose', 'сморщен', /^отвращение \d+/], ['B3', NOSE(0.45), 'nose', 'сморщен', /^отвращение \d+/],
    ['B5', up, 'brow', 'подняты', /^удивление \d+/], ['B5', drawn, 'brow', 'сведены', /^сосредоточенность \d+/], ['B5', { browInner: 0.6, browUp: 0.6, browDown: 0.1 }, 'brow', 'внутренние края вверх', /^огорчение \d+/], ['B5', one, 'brow', 'одна выше другой', /^скепсис \d+/],
    ['B6', up, 'forehead', 'поднят бровями', null], ['B6', drawn, 'forehead', 'нахмурен бровями', null],
    ['B1', wide, 'eyes', 'раскрыты', null], ['B1', { eyeSquint: 0.9 }, 'eyes', 'прищур', /^сосредоточенность \d+/], ['B1', heavy, 'eyes', 'веки опущены', /^скука \d+/],
    ['B1', { cheekRaise: 0.5 }, 'cheek', 'подняты', null], ['B1', { cheekPuff: 0.5 }, 'cheek', 'надуты', null], ['B1', { smile: 0.82, eyesClosed: 0.32 }, 'cheek', 'подняты (улыбка до глаз)', /^радость \d+/],
    ['B1', { jawOpen: 0.5 }, 'jaw', 'приоткрыта', /^рот приоткрыт \d+/], ['B1', { chinRaise: 0.6 }, 'jaw', 'подбородок поджат', /^скепсис \d+/], ['B1', { jawSide: 0.4 }, 'jaw', 'в сторону', null],
    ['B4', { roll: 12 }, 'head', 'наклон к плечу', null], ['B4', { yaw: 12 }, 'head', 'повёрнута в сторону', null], ['B4', { pitch: 9 }, 'head', 'опущена', null], ['B4', { pitch: -9 }, 'head', 'поднята', null], ['B4', { scale: 0.23 }, 'head', 'ближе к экрану', null], ['B4', { scale: 0.17 }, 'head', 'дальше от экрана', null],
  ];
  const got = [];
  for (const [req, o, zone, want, tag] of moves) { await mimic(page, o); await run(page, 800); const r = await zonesNow(page), v = r.zones[zone]; got.push({ req, zone, want, o, text: v.text, cut: v.cut, ok: v.text === want && v.on && v.bar >= 15 && (!tag || r.tags.some(t => tag.test(t))), tags: r.tags, others: Object.entries(r.zones).filter(([k, x]) => x.on && k !== zone).map(([k]) => k) }); await mimic(page); await run(page, 400); }
  const part = (req, zone) => got.filter(g => g.req === req && (!zone || g.zone === zone)), say = a => a.map(g => `${Object.keys(g.o).join('+')} → «${g.text}» [${g.tags.join(', ')}]${g.ok ? '' : ' ✗ ждали «' + g.want + '»'}`).join(' · ');
  check('B2 · губы: улыбка, уголки вниз, сжаты, трубочкой, усмешка, верхняя поднята, в сторону, нижняя опущена — каждое видно в зоне «Губы» и в выражении', part('B2').length === 8 && part('B2').every(g => g.ok), say(part('B2')));
  check('B3 · нос: строка «Нос» пишет «сморщен», и это читается как отвращение, — и по числу самой модели (здесь его даёт управляемый сигнал; настоящая модель — нет), и по точкам лица (крылья носа, брови и кончик носа сдвинулись разом); остальные зоны в покое', calmNose.every(Number.isFinite) && part('B3').length === 2 && part('B3').every(g => g.ok && g.others.length === 0), say(part('B3')));
  /* the nose by the points must not answer to one of the three alone, and must say so when the head is turned too far to be read */
  const noseSays = []; for (const [what, o, want, on] of [['только крылья носа (улыбка)', NOSE(0.7, 0, 0.1), 'спокоен', false], ['только брови (нахмурился)', NOSE(0.05, 0.3, 0.05), 'спокоен', false], ['все три, но слабо', NOSE(0.15), 'спокоен', false], ['все три, голова повёрнута на 28°', { ...NOSE(0.45), yaw: 28 }, 'не читается', false], ['все три, голова опущена на 11°', { ...NOSE(0.45), pitch: 11 }, 'не читается', false], ['все три, голова наклонена к плечу на 14°', { ...NOSE(0.45), roll: 14 }, 'сморщен', true]]) { await mimic(page, o); await run(page, 800); const v = (await zonesNow(page)).zones.nose; noseSays.push({ what, text: v.text, ok: v.text === want && v.on === on }); await mimic(page); await run(page, 400); }
  check('B3 · нос по точкам лица: одно из трёх движений — не нос (крылья носа поднимает и улыбка, брови опускает и хмурый лоб); слабое не показывается; при повороте и наклоне головы вперёд строка честно пишет «не читается», а наклон к плечу чтению не мешает', noseSays.every(x => x.ok), noseSays.map(x => `${x.what} → «${x.text}»${x.ok ? '' : ' ✗'}`).join(' · '));
  check('B5 · брови: подняты, сведены, внутренние края вверх, одна выше другой — каждое видно в зоне «Брови» и в выражении', part('B5').length === 4 && part('B5').every(g => g.ok), say(part('B5')));
  check('B6 · лоб: своя зона; поднят и нахмурен бровями — так и написано', part('B6').length === 2 && part('B6').every(g => g.ok && g.others.includes('brow')), say(part('B6')));
  check('B1 · название каждого движения помещается в строке своей зоны целиком, без многоточия (панель 320 px на широком экране; самое длинное — «подняты (улыбка до глаз)»)', got.length >= 30 && got.every(g => !g.cut), got.filter(g => g.cut).map(g => `«${g.text}» обрезано`).join(' · ') || `${got.length} движений, обрезанных нет`);
  check('B1 · веки, щёки и челюсть: раскрыты, прищур, веки опущены; подняты, надуты (числа самой модели — здесь их даёт управляемый сигнал, настоящая модель нет), подняты (улыбка до глаз) — по глазам в улыбке; приоткрыта, подбородок поджат, в сторону', part('B1').length === 9 && part('B1').every(g => g.ok), say(part('B1')));
  /* what must NOT be named. The numbers are the ones the real model gave: for a still face turned or tipped (weak signs of the lips and brows rise by themselves), for a mouth
     open over rounded lips and for a shut one, for a laugh of the lips alone, for a crying face and for the brows of a sad one */
  const nots = []; for (const [what, o, zonesOff, noTag, tag] of [
    ['губы «трубочкой» у головы, повёрнутой на 15°', { lipPucker: 0.44, jawOpen: 0.08, yaw: 14.6 }, ['lips', 'jaw'], /рот приоткрыт|напряжение/, null], ['губы «сжаты» и подбородок у головы, опущенной на 10°', { lipPress: 0.3, chinRaise: 0.25, pitch: 9.6 }, ['lips', 'jaw'], /напряжение|скепсис/, null],
    ['«одна бровь» и «рот в сторону» у головы, повёрнутой на 45°', { browAsym: 0.9, mouthSide: 0.5, yaw: 45 }, ['brow', 'lips'], /скепсис/, null], ['губы трубочкой при закрытом рте', { lipPucker: 0.65 }, ['jaw'], /рот приоткрыт/, /^напряжение \d+/],
    ['смех одними губами', { smile: 0.76, eyeSquint: 0.54 }, ['cheek'], /огорчение/, /^радость \d+/],
    ['плач: рот растянут как в улыбке, нос сморщен', { smile: 0.65, ...NOSE(0.31), eyesClosed: 0.27 }, [], /радость/, /^огорчение \d+/], ['брови домиком (грусть)', { browInner: 0.56, browUp: 0.56, browOuter: 0.1 }, ['lips'], /удивление/, /^огорчение \d+/]]) {
    await mimic(page, o); await run(page, 700); const r = await zonesNow(page); nots.push({ what, tags: r.tags, lips: r.zones.lips.text, ok: zonesOff.every(k => !r.zones[k].on) && !r.tags.some(t => noTag.test(t)) && (!tag || r.tags.some(t => tag.test(t))) }); await mimic(page); await run(page, 400); }
  check('B2, B5, B7 · чего панель НЕ называет: слабые движения губ и бровей у повёрнутой или наклонённой головы; «рот приоткрыт» при закрытом рте; «щёки подняты» у улыбки одними губами; радость у плача (губы — «гримаса», выражение — огорчение); удивление у бровей домиком (огорчение)', nots.every(x => x.ok) && nots[5].lips.startsWith('гримаса'), nots.map(x => `${x.what} → [${x.tags.join(', ')}]${x.ok ? '' : ' ✗'}`).join(' · '));
  check('B4 · голова вместо ушей: наклон к плечу, поворот в сторону, опущена, поднята, ближе к экрану, дальше от экрана — в зоне «Голова»', part('B4').length === 6 && part('B4').every(g => g.ok), say(part('B4')));
  const six = { 'радость': 0, 'удивление': 0, 'сосредоточенность': 0, 'скепсис': 0, 'отвращение': 0, 'скука': 0 }; for (const g of got) for (const t of g.tags) { const n = t.replace(/ \d+$/, ''); if (n in six) six[n]++; }
  check('B7 · все шесть обещанных выражений показаны под своими именами: радость, удивление, сосредоточенность, скепсис, отвращение, скука', Object.values(six).every(n => n >= 1) && !got.some(g => g.tags.some(t => /сомнение|неприязнь/.test(t))), Object.entries(six).map(([k, n]) => `${k} ×${n}`).join(', '));
  /* a zone of the face that moves without adding up to an expression is not a calm face; the posture of the head is not mimic */
  const mute = got.filter(g => g.ok && g.zone !== 'head' && !g.tags.some(t => / \d+$/.test(t))), posed = got.filter(g => g.ok && g.zone === 'head' && !g.others.length && !g.tags.some(t => /^наклон головы/.test(t)));
  check('B7 · движение лица, которое не сложилось ни в одно выражение, названо «без явного выражения», а не «спокойным лицом»; одна только поза головы спокойного лица не отменяет', mute.length >= 2 && mute.every(g => g.tags[0] === 'без явного выражения') && !got.some(g => g.ok && g.zone !== 'head' && g.tags.includes('спокойное лицо')) && posed.length >= 3 && posed.every(g => g.tags[0] === 'спокойное лицо'), say(mute) + ' · ' + say(posed));
  await mimic(page, { smile: 0.6, cheekRaise: 0.4 }); await run(page, 800); await shot(page, 'f1-panel-joy'); await mimic(page, { ...heavy, scale: 0.17 }); await run(page, 800); await shot(page, 'f2-panel-bored');
  /* lowered lids raise the model's «squint»: that is heavy lids and boredom — not a squint and not concentration */
  z = await zonesNow(page); check('B7 · опущенные веки — это «веки опущены» и скука, а не прищур и не сосредоточенность', z.zones.eyes.text === 'веки опущены' && z.tags.some(t => /^скука \d+/.test(t)) && !z.tags.some(t => /сосредоточенность/.test(t)), z.zones.eyes.text + ' → ' + z.tags.join(', '));
  /* drawing back with a calm face is a posture, not an expression; and a broad smile is not a frown, though the model's «brows drawn» rises with it */
  await mimic(page, { scale: 0.164 }); await run(page, 800); z = await zonesNow(page); const farTags = z.tags.join(', ');
  await mimic(page, { smile: 0.95, browDown: 0.55, lipPress: 0.3 }); await run(page, 800); z = await zonesNow(page);
  check('B5, B7 · отошёл от экрана — не «скука»; широкая улыбка — не «брови сведены» и не «напряжение»', farTags === 'спокойное лицо' && z.zones.brow.text === 'спокойны' && z.zones.forehead.text === 'спокоен' && z.zones.lips.text.startsWith('улыбка') && /^радость \d+/.test(z.tags[0]) && !z.tags.some(t => /напряжение|сосредоточенность/.test(t)), `дальше от экрана → ${farTags}; широкая улыбка → брови: ${z.zones.brow.text} → ${z.tags.join(', ')}`);
  /* lids that only follow eyes looking down are not «heavy» */
  await mimic(page, { eyesClosed: 0.4, lidLow: 0.52 }); await run(page, 800); z = await zonesNow(page);
  check('B7 · глаза, опущенные к подписи, — не «веки опущены» и не скука', z.zones.eyes.text === 'спокойны' && !z.tags.some(t => /скука/.test(t)), z.zones.eyes.text + ' → ' + z.tags.join(', '));
  await mimic(page); await run(page, 600);

  /* the head: nods and shakes are counted during the showing and shown at the moment they happen */
  const counts = () => page.evaluate(() => { const e = window.__argus.S.cur.exp; return { nods: e.nods, shakes: e.shakes, yawns: e.yawns }; });
  const head = async ms => { const seen = new Set(); await run(page, ms, async () => { seen.add((await zonesNow(page)).zones.head.text); }); return [...seen]; };
  await swing(page, 'pitch', 8, 1.6); let texts = await head(2400); await stopSwing(page); await run(page, 400); let n = await counts(); z = await zonesNow(page);
  check('B4 · кивок: голова качнулась вверх-вниз — в зоне «Голова» написано «кивок», в выражениях счётчик', n.nods >= 1 && n.shakes === 0 && texts.some(t => /^кивок/.test(t)) && z.tags.some(t => /^кивок ×\d/.test(t)), `кивков ${n.nods}, покачиваний ${n.shakes}; голова: ${texts.join(' | ')} → ${z.tags.join(', ')}`);
  await run(page, 1800); const n1 = await counts();
  await swing(page, 'yaw', 10, 1.5); texts = await head(2400); await stopSwing(page); await run(page, 400); n = await counts(); z = await zonesNow(page);
  check('B4 · покачивание: голова качнулась из стороны в сторону — «покачивание», счётчик; кивков не прибавилось', n.shakes >= 1 && n.nods === n1.nods && texts.some(t => /^покачивание/.test(t)) && z.tags.some(t => /^покачивание головой ×\d/.test(t)), `покачиваний ${n.shakes}; голова: ${texts.join(' | ')} → ${z.tags.join(', ')}`);
  await run(page, 1800); const n2 = await counts();
  await swing(page, 'yaw', 12, 1 / 6); texts = await head(6000); await stopSwing(page); await run(page, 400); n = await counts();
  check('B4 · медленный поворот головы туда и обратно — это поворот, а не жест', n.shakes === n2.shakes && n.nods === n2.nods && texts.includes('повёрнута в сторону') && !texts.some(t => /кивок|покачивание/.test(t)), `голова: ${texts.join(' | ')}`);
  /* a yawn: the jaw wide open for longer than a second, with the lids coming down. The same jaw with the eyes as open as before is «рот приоткрыт», however long */
  await mimic(page, { jawOpen: 0.7 }); await run(page, 600); const agape0 = await zonesNow(page); await run(page, 2000); const agape = await zonesNow(page), nA = await counts(); await mimic(page); await run(page, 600);
  await mimic(page, { jawOpen: 0.7, eyesClosed: 0.3 }); await run(page, 600); const gasp = await zonesNow(page); await run(page, 1200); const yawn = await zonesNow(page); n = await counts(); await mimic(page); await run(page, 600);
  check('B7 · зевок: широко открытый рот с опустившимися веками сначала «рот приоткрыт», дольше секунды — зевок; тот же рот при прежних глазах зевком не становится и за 2,6 секунды', agape0.tags.some(t => /^рот приоткрыт/.test(t)) && agape.tags.some(t => /^рот приоткрыт/.test(t)) && !agape.tags.includes('зевок') && nA.yawns === 0 && gasp.tags.some(t => /^рот приоткрыт/.test(t)) && !gasp.tags.includes('зевок') && yawn.tags.includes('зевок') && !yawn.tags.some(t => /^рот приоткрыт/.test(t)) && n.yawns === 1 && yawn.zones.jaw.text === 'приоткрыта', `глаза прежние, через 2,6 с: ${agape.tags.join(', ')} · веки опустились, через 0,6 с: ${gasp.tags.join(', ')} · через 1,8 с: ${yawn.tags.join(', ')}`);

  /* the calm level: movements that send the model's numbers DOWN from their calm value (brows up, eyes wide) must not drag it along */
  const clips = catalog.topics.filter(t => clipsOf(t) !== 'none' && !FACE_LIKES.includes(t.domain)).map(t => t.id), level = () => page.evaluate(() => { const m = window.__argus.ctx.baseline.m; return { browDown: m.browDown, eyeSquint: m.eyeSquint }; });
  const atRest = v => Object.values(v.zones).every(x => !x.on) && v.tags.join() === 'спокойное лицо', score = async () => Number(await text(page, '#fix-score'));
  await showNow(page, clips[1], 'video'); await mimic(page); await run(page, 4000); const c0 = { n: await score(), m: await level() };
  for (let i = 0; i < 3; i++) { await mimic(page, up); await run(page, 2000); await mimic(page); await run(page, 10000); }
  for (let i = 0; i < 2; i++) { await mimic(page, wide); await run(page, 2000); await mimic(page); await run(page, 10000); }
  const c1 = { z: await zonesNow(page), m: await level() }; await showNow(page, clips[2], 'video'); await mimic(page); await run(page, 4000); const c2 = { n: await score(), z: await zonesNow(page) };
  check('B1, B5, B7 · уровень покоя не уезжает: после трёх подъёмов бровей и двух раскрытий глаз спокойное лицо — все зоны в покое, «спокойное лицо», и интерес тот же, что до них', Math.abs(c0.m.browDown - 0.33) < 0.005 && Math.abs(c0.m.eyeSquint - 0.48) < 0.005 && Math.abs(c1.m.browDown - 0.33) < 0.01 && Math.abs(c1.m.eyeSquint - 0.48) < 0.01 && atRest(c1.z) && atRest(c2.z) && c0.n >= 58 && c0.n <= 62 && c2.n === c0.n, `уровень бровей ${c0.m.browDown.toFixed(3)} → ${c1.m.browDown.toFixed(3)}, век ${c0.m.eyeSquint.toFixed(3)} → ${c1.m.eyeSquint.toFixed(3)}; интерес ${c0.n} → ${c2.n}; ${Object.values(c1.z.zones).filter(x => x.on).map(x => x.name + ': ' + x.text).join(' · ') || 'все зоны в покое'} → ${c1.z.tags.join(', ')}`);
  /* a nod that begins on one clip and ends on the next: the head is watched by the feed, not by each clip */
  const idA = await cardId(page); await run(page, 1800); await swing(page, 'pitch', 8, 1.6); await run(page, 600); await page.click('#btn-next'); await run(page, 800); await stopSwing(page); await run(page, 400);
  const nb = await page.evaluate(() => { const { S, ctx } = window.__argus; return { id: S.cur.item.id, nods: S.cur.exp.nods, prev: ctx.journal[0].face.nod }; });
  check('B4 · кивок, начатый на одном ролике и законченный на следующем, не теряется: он засчитан ролику, на котором закончился', nb.id !== idA && nb.nods === 1 && nb.prev === 0, JSON.stringify(nb));
  /* the number on the clip answers the face — at the same attention */
  await showNow(page, clips[0], 'video'); await mimic(page); await run(page, 3000);
  const num = async () => ({ fix: Number(await text(page, '#fix-score')), meter: Number(await page.locator('#meters [data-m="int"] b').innerText()), att: Number(await page.locator('#meters [data-m="att"] b').innerText()), heat: await page.evaluate(() => parseInt(document.getElementById('heat').style.width, 10)) });
  const calm = await num(); await mimic(page, { smile: 0.6, cheekRaise: 0.4 }); await run(page, 4000); const glad = await num(); await mimic(page, { sneer: 0.6, upperLipUp: 0.5 }); await run(page, 9000); const sour = await num();
  check('B8 · число «интерес» на ролике отвечает на лицо: спокойное — около 60, улыбка поднимает, отвращение роняет ниже спокойного; внимание всё время то же', calm.fix > 52 && calm.fix < 68 && glad.fix >= calm.fix + 8 && sour.fix <= calm.fix - 4 && [calm, glad, sour].every(x => x.att >= 95 && Math.abs(x.fix - x.meter) <= 4 && Math.abs(x.heat - x.fix) <= 2), `спокойное ${calm.fix} → улыбка ${glad.fix} → отвращение ${sour.fix}; внимание ${calm.att}/${glad.att}/${sour.att}`);
  await page.click('#btn-next'); await run(page, 400); const j0 = await page.evaluate(() => window.__argus.ctx.journal[0]);
  check('B7 · что делало лицо, сохранено по этому показу: каждый признак числом', j0.face && ['smile', 'surprise', 'focus', 'skeptic', 'disgust', 'bored', 'awe', 'sad', 'tension', 'cheek', 'nod', 'shake', 'tilt', 'yawn', 'lean'].every(k => typeof j0.face[k] === 'number') && j0.face.disgust > 0.3 && j0.face.smile > 0.1 && j0.face.bored < 0.05 && j0.neg > 0.3, JSON.stringify(j0.face));
  /* eyes shut (the real model's numbers; its «squint» goes to 0.95 with them): «закрыты» and nothing else. Last here: shut eyes are a blink for the blink rate, and the checks above count on a viewer who has not blinked */
  await mimic(page, { eyesClosed: 0.72, eyeSquint: 0.95, lidLow: 0.98 }); await run(page, 600); const shut = await zonesNow(page); await mimic(page); await run(page, 400);
  check('B1, B7 · закрытые глаза — это «Глаза и веки: закрыты» и «глаза закрыты», а не прищур, сосредоточенность или скука', shut.zones.eyes.text === 'закрыты' && shut.tags[0] === 'глаза закрыты' && !shut.tags.some(t => /сосредоточенность|скука|без явного/.test(t)) && !shut.zones.cheek.on && !shut.zones.lips.on, `${shut.zones.eyes.text} → ${shut.tags.join(', ')}`);
  check('без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();

  /* a viewer who answers with the face alone: watches every clip to the end with the eyes on it; what is liked is met with a smile,
     the rest — with a wrinkled nose or with heavy lids, drawn back from the screen */
  ({ ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true }));
  await run(page, 6000, async () => (await state(page)).cold < 8); await page.click('#btn-cam'); await run(page, 4000, async () => (await state(page)).mode !== 'cold'); await keepCalm(page); await run(page, 7000, async () => (await state(page)).mode !== 'feed');
  const faceViewer = () => page.evaluate(likes => {
    const { S } = window.__argus, c = S.cur; if (!c) return; const r = document.getElementById('card').getBoundingClientRect(), it = c.item, n = [...it.id].reduce((a, ch) => a + ch.charCodeAt(0), 0);
    Object.assign(window.__argusSim, window.__calm, { present: true, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.4) / innerHeight } }, it.topic && likes.includes(it.topic.domain) ? { smile: 0.5, cheekRaise: 0.3, browUp: 0.25 } : n % 2 ? { sneer: 0.55, upperLipUp: 0.4 } : { eyesClosed: 0.4, lidLow: 0.8, eyeSquint: 0.72, scale: 0.18 });
  }, FACE_LIKES);
  const seen = []; let last = null;
  await run(page, 1500000, async () => { await faceViewer(); const x = await state(page); if (x.cur && x.cur.id !== last) { last = x.cur.id; seen.push(x.cur); } return x.views < 70; });
  const jr = await page.evaluate(() => window.__argus.ctx.journal), s = await state(page), mine = x => FACE_LIKES.includes((catalog.topic(x.topic) || {}).domain), m = a => a.reduce((x, y) => x + y.interest, 0) / Math.max(1, a.length);
  check('B8 · время просмотра и внимание одни и те же: каждый показ досмотрен до конца, глаза на ролике', jr.length >= 70 && jr.every(x => x.end === 'max' && x.part >= 0.97 && x.attn >= 0.97), `${jr.length} показов; не досмотрено: ${jr.filter(x => x.end !== 'max').length}; внимание от ${Math.min(...jr.map(x => x.attn))}`);
  const loved = jr.filter(mine), rest = jr.filter(x => !mine(x));
  check('B8 · интерес считается по лицу: любимое (улыбка) — высоко, остальное (отвращение, скука) — ниже неподвижного лица', loved.length >= 15 && rest.length >= 15 && m(loved) > 0.75 && m(rest) < 0.45 && Math.max(...rest.map(x => x.interest)) < 0.55, `любимое ${Math.round(m(loved) * 100)} (${loved.length}), остальное ${Math.round(m(rest) * 100)} (${rest.length})`);
  const lovedSeen = seen.filter(x => x.topic).map(x => FACE_LIKES.includes(x.domain)), share = a => a.filter(Boolean).length / Math.max(1, a.length), uni = catalog.topics.filter(t => FACE_LIKES.includes(t.domain)).length / catalog.topics.length;
  /* (how fast the feed finds the favourites differs from run to run; what must hold: far above chance, and the end not below the whole) */
  check('B8 · и в выборе следующего ролика лицо участвует: любимое показывается намного чаще, чем выпало бы случайно', share(lovedSeen.slice(-25)) >= 0.45 && share(lovedSeen.slice(-25)) > uni * 2 && share(lovedSeen) > uni * 1.7, `доля любимого: первые 15 — ${Math.round(share(lovedSeen.slice(0, 15)) * 100)}%, вся лента — ${Math.round(share(lovedSeen) * 100)}%, последние 25 — ${Math.round(share(lovedSeen.slice(-25)) * 100)}%, случайно было бы ${Math.round(uni * 100)}%`);
  check('B8 · зритель, который только досматривает, ничему не «учит»: веса признаков остались начальными', s.lessons === 0 && JSON.stringify(await page.evaluate(() => window.__argus.ctx.scorer.w)) === JSON.stringify(PRIOR_W), 'уроков: ' + s.lessons);
  await page.click('[data-tab="profile"]'); await tick(60); await page.locator('#face-block').scrollIntoViewIfNeeded(); await shot(page, 'f3-profile-face-only');
  const names = catalog.topics.filter(t => FACE_LIKES.includes(t.domain)).map(t => t.ru), holds = await block(page, 'Что вас держит').locator('.bar span').allInnerTexts(), tagsD = await block(page, 'Что вас держит').locator('.tag').allInnerTexts();
  check('B8 · профиль верный: «Что вас держит» — только любимые темы и области', holds.length >= 3 && holds.every(h => names.some(nm => h.startsWith(nm))) && tagsD.every(t => FACE_LIKES.map(domRu).some(d => t.startsWith(d))), holds.map(x => x.replace(/\s+/g, ' ')).join(', ') + ' · ' + tagsD.join(', '));
  const fb = await text(page, '#face-block');
  check('B8 · «Как отвечает ваше лицо»: уходов в начале не было — сравнения нет, названо, что лицо делало; веса начальные', /Сравнивать рано/.test(fb) && /сейчас \d+ и 0/.test(fb) && ['радость', 'отвращение', 'скука'].every(k => new RegExp(k + ' · \\d+').test(fb)) && /Пока ничего: веса начальные/.test(fb) && await page.locator('#face-table').count() === 0, fb.replace(/\s+/g, ' ').slice(300, 620));
  const keys = block(page, 'Ключи и статистика'); await keys.locator('[data-facet="domain"]').click(); await tick(40); await block(page, 'Ключи и статистика').locator('[data-cols="face"]').click(); await tick(40);
  const th = await page.locator('#keys-face thead th').allInnerTexts(), rows = (await page.locator('#keys-face tbody tr').allInnerTexts()).map(r => r.split('\t')), col = n => th.findIndex(t => t.toLowerCase() === n), lovedRows = rows.filter(r => FACE_LIKES.map(domRu).some(d => r[0].startsWith(d)) && Number(r[1]) >= 3), coldRows = rows.filter(r => !FACE_LIKES.map(domRu).some(d => r[0].startsWith(d))); // (the feed soon stops showing what is met with a sour face: most of these fields were shown once or twice)
  check('B7 · признаки лица по ключам: в таблице ключей столбцы «Лицо и голова» — радость, удивление, сосредоточенность, скепсис, отвращение, скука и остальные', ['радость', 'удивление', 'сосредоточенность', 'скепсис', 'отвращение', 'скука', 'рот приоткрыт', 'огорчение', 'напряжение', 'улыбка до глаз', 'кивок', 'покачивание головой', 'наклон головы', 'зевок', 'ближе к экрану'].every(n => col(n) >= 3) && th.length === 18 && lovedRows.length >= 2 && lovedRows.every(r => Number(r[col('радость')]) >= 30 && Number(r[col('отвращение')]) <= 8) && coldRows.length >= 5 && coldRows.every(r => Number(r[col('радость')]) <= 8 && Number(r[col('отвращение')]) + Number(r[col('скука')]) >= 20), th.slice(3).join(' | ') + ' · ' + lovedRows.slice(0, 2).map(r => r[0].split(' ')[0] + ': радость ' + r[col('радость')]).join(', ') + ' · ' + coldRows.slice(0, 2).map(r => r[0].split(' ')[0] + ': отвращение ' + r[col('отвращение')] + ', скука ' + r[col('скука')]).join(', ') + ` · столбцов ${th.length}, любимых областей ${lovedRows.length}, остальных ${coldRows.length}; не сошлось: ${[...lovedRows.filter(r => !(Number(r[col('радость')]) >= 30 && Number(r[col('отвращение')]) <= 8)), ...coldRows.filter(r => !(Number(r[col('радость')]) <= 8 && Number(r[col('отвращение')]) + Number(r[col('скука')]) >= 20))].map(r => r.join('/')).join(' ; ') || 'нет'}`);
  await shot(page, 'f4-profile-keys-face');
  await page.click('[data-tab="data"]'); await tick(60); const jt = page.locator('#view-data table').last(), jh = await jt.locator('thead th').allInnerTexts(), fc = jh.indexOf('Лицо и голова'.toUpperCase()) >= 0 ? jh.indexOf('Лицо и голова'.toUpperCase()) : jh.findIndex(t => /лицо и голова/i.test(t)), cells = (await jt.locator('tbody tr').allInnerTexts()).map(r => r.split('\t')[fc]);
  check('B7 · признаки лица по показам: в журнале «Данных» у каждого показа — что делало лицо', fc >= 0 && cells.length >= 60 && cells.some(c => /^радость \d+/.test(c)) && cells.some(c => /отвращение \d+/.test(c)) && cells.some(c => /скука \d+/.test(c) && /дальше от экрана/.test(c)) && cells.every(c => c && c !== '—'), cells.slice(0, 5).join(' | '));
  await shot(page, 'f5-data-journal');
  check('без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
}

/* A2: the swipes — with a finger and with a mouse, the wheel, the keys, the buttons; the history back and forth; the tap. Real time. */
async function scenarioSwipe(browser, srv) {
  console.log('\n— свайпы: палец на телефоне 390×844 —');
  const W = 390, H = 844, wait = ms => new Promise(r => setTimeout(r, ms));
  let { ctx, page, problems } = await open(browser, srv, { viewport: { width: W, height: H }, touch: true });
  await until(page, () => window.__argus.S.cold.length >= 8); await page.tap('#btn-nocam');
  check('лента открылась', await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000));
  const f = await finger(page), x = W / 2, how = () => text(page, '#c-how'), moved = async (id, ms = 2500) => until(page, id => window.__argus.S.cur && window.__argus.S.cur.item.id !== id, id, ms);
  const a = await cardId(page); let s = await state(page);
  check('первый ролик: назад листать некуда — кнопка «предыдущий» выключена', s.pos === 0 && s.hist === 1 && await page.locator('#btn-prev').isDisabled());
  /* the clip follows the finger, and a swipe up brings the next one */
  const titleA = await text(page, '#c-title'), peekNow = () => page.evaluate(() => { const p = document.getElementById('peek'), c = document.getElementById('card').getBoundingClientRect(), r = p.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect(), S = window.__argus.S, b = p.querySelector('.peek-cap b');
    return { shown: !p.hidden, dir: p.dataset.dir, below: r.top - c.bottom, above: c.top - r.bottom, inSight: Math.round(Math.min(r.bottom, st.bottom) - Math.max(r.top, st.top)), same: Math.abs(r.width - c.width) < 1 && Math.abs(r.height - c.height) < 1, title: b && b.textContent, picture: !!p.querySelector('img.fit, canvas'), videos: p.querySelectorAll('video').length, up: S.up && S.up.item.id, views: S.views, hist: S.hist.length }; });
  await f.down(x, 520); for (let i = 1; i <= 6; i++) { await wait(20); await f.move(x, 520 - i * 20); } await wait(120);
  const follow = await page.evaluate(() => document.getElementById('card').style.transform), same = await cardId(page) === a, pk = await peekNow(); await shot(page, 'w0-peek-phone'); await f.up();
  const travel = Number((/translateY\((-?\d+)px\)/.exec(follow) || [])[1]);
  check('ролик едет за пальцем, пока палец не отпущен', travel <= -70 && travel >= -110 && same, `палец прошёл 120 px вверх — ролик сдвинут на ${travel} px`);
  check('свайп вверх пальцем — следующий ролик', await moved(a) && (s = await state(page)).pos === 1 && s.hist === 2 && !/вернулись|уже видели/.test(await how()), `${a} → ${s.cur.id}`);
  const b = s.cur.id; await wait(350);
  check('из-под пальца виден следующий ролик — его кадр и название, сразу под текущим; видео для этого не грузится, показ не считается; он же и приходит', pk.shown && pk.dir === 'next' && Math.abs(pk.below - 8) <= 1 && pk.inSight >= 60 && pk.same && pk.picture && pk.videos === 0 && pk.views === 0 && pk.hist === 1 && pk.up === b && pk.title === s.cur.title && await page.evaluate(() => document.getElementById('peek').hidden), `под пальцем «${pk.title}» (${pk.inSight} px в кадре, зазор ${Math.round(pk.below)} px, роликов в нём ${pk.videos}) → пришёл «${s.cur.title}»`);
  check('после свайпа ролик стоит на месте: не уехал и не на паузе', await page.evaluate(() => document.getElementById('card').style.transform === '') && !s.paused);
  /* down: the previous one — and it is the one seen coming from above */
  await f.down(x, 250); for (let i = 1; i <= 6; i++) { await wait(20); await f.move(x, 250 + i * 20); } await wait(120); const pkd = await peekNow(); await f.up();
  check('при протяжке вниз сверху виден предыдущий ролик', pkd.shown && pkd.dir === 'prev' && Math.abs(pkd.above - 8) <= 1 && pkd.inSight >= 60 && pkd.title === titleA && pkd.videos === 0, `сверху «${pkd.title}», ${pkd.inSight} px в кадре`);
  check('свайп вниз пальцем — предыдущий ролик, с пометкой', await moved(b) && await cardId(page) === a && (await state(page)).pos === 0 && /вы вернулись к ролику/.test(await how()), await how());
  await wait(300); await f.swipe(x, 250, 560); await wait(500);
  check('на первом ролике свайп вниз ничего не листает и говорит об этом', await cardId(page) === a && /Это первый ролик/.test(await text(page, '#toast')) && await page.evaluate(() => document.getElementById('card').style.transform === ''));
  /* forward through what was shown, then on to new clips */
  await f.swipe(x, 520, 220);
  check('свайп вверх после возврата — тот же следующий ролик, «вы это уже видели»', await moved(a) && await cardId(page) === b && /вы это уже видели/.test(await how()) && (await state(page)).hist === 2, await how());
  await wait(300); await f.swipe(x, 520, 220);
  check('ещё свайп вверх — новый ролик', await moved(b) && ![a, b].includes(await cardId(page)) && (s = await state(page)).hist === 3 && s.pos === 2);
  const c = await cardId(page); await wait(400);
  /* a short slow drag is not a swipe; a short quick flick is */
  await f.down(x, 500); for (let i = 1; i <= 4; i++) { await wait(110); await f.move(x, 500 - i * 10); } await f.up(); await wait(500);
  check('короткое медленное движение (40 px) ролик не листает: он возвращается на место', await cardId(page) === c && await page.evaluate(() => document.getElementById('card').style.transform === '') && !(await state(page)).paused);
  await f.swipe(x, 500, 455, 80, 4);
  check('быстрый короткий взмах (45 px) листает', await moved(c)); await wait(900); // (after a quick swipe Chromium swallows the next tap for about half a second — on an empty page too; the finger of the test waits it out)
  /* a tap pauses, a tap resumes — and the tap that pauses does not at once resume */
  await until(page, () => { const v = document.querySelector('#media video'); return !v || !v.paused; }, null, 3000);
  await page.touchscreen.tap(x, 330); await wait(600); s = await state(page);
  const pv = await page.evaluate(() => { const v = document.querySelector('#media video'); return v ? v.paused : null; });
  check('касание без движения — пауза (ролик остановлен), лента не листается', s.paused && s.why === 'user' && await page.locator('#over-pause').isVisible() && pv !== false, `пауза: ${s.paused}, ролик остановлен: ${pv}`); await shot(page, 'w1-pause-phone');
  const d = s.cur.id; await page.touchscreen.tap(x, 330); await wait(500); s = await state(page); check('ещё касание — продолжение: ролик тот же', !s.paused && s.cur.id === d && !(await page.locator('#over-pause').isVisible()));
  /* A2: on a pause a swipe turns the page all the same, and the feed goes on */
  await wait(300); await page.touchscreen.tap(x, 330); await wait(600); const pz1 = (await state(page)).paused; await f.swipe(x, 520, 220); const up1 = await moved(d); await wait(450); s = await state(page);
  check('A2 · на паузе свайп вверх листает к следующему ролику и снимает паузу', pz1 && up1 && !s.paused && s.cur.id !== d && !(await page.locator('#over-pause').isVisible()) && await page.evaluate(() => document.getElementById('card').style.transform === ''), `пауза до свайпа: ${pz1}; ${d} → ${s.cur.id}; пауза после: ${s.paused}`);
  const d1 = s.cur.id; await wait(600); await page.touchscreen.tap(x, 330); await wait(600); const pz2 = (await state(page)).paused; await f.swipe(x, 250, 560); const dn1 = await moved(d1); await wait(450); s = await state(page);
  check('A2 · на паузе свайп вниз — предыдущий ролик, пауза снята', pz2 && dn1 && !s.paused && s.cur.id === d && /вы вернулись к ролику/.test(await how()), `пауза до свайпа: ${pz2}; ${d1} → ${s.cur.id}; пауза после: ${s.paused}`);
  /* a short slow movement on the pause screen is not a swipe: the pause stays, and «Продолжить» goes on with the same clip */
  await wait(900); await page.touchscreen.tap(x, 330); await wait(600); await f.down(x, 500); for (let i = 1; i <= 4; i++) { await wait(110); await f.move(x, 500 - i * 10); } await f.up(); await wait(500); s = await state(page);
  const stays = s.paused && s.cur.id === d && await page.locator('#over-pause').isVisible(); await page.tap('#btn-resume'); await wait(300); s = await state(page);
  check('A2 · короткое медленное движение на паузе её не снимает и не листает; «Продолжить» — тот же ролик идёт дальше', stays && !s.paused && s.cur.id === d && !(await page.locator('#over-pause').isVisible())); await wait(300);
  /* the buttons of the rail */
  await page.tap('#btn-next'); check('кнопка «следующий» листает вперёд', await moved(d)); const e = await cardId(page); await wait(250);
  await page.tap('#btn-prev'); check('кнопка «предыдущий» — назад', await moved(e) && await cardId(page) === d); await wait(250);
  /* history: forward to the end, new ones, back three, forward three */
  await page.tap('#btn-next'); await moved(d); const trail = [await cardId(page)];
  for (let i = 0; i < 3; i++) { const cur = await cardId(page); await wait(280); await f.swipe(x, 520, 220); await moved(cur); trail.push(await cardId(page)); }
  const back = []; for (let i = 0; i < 3; i++) { const cur = await cardId(page); await wait(280); await f.swipe(x, 250, 560); await moved(cur); back.push(await cardId(page)); }
  const fwd = []; for (let i = 0; i < 3; i++) { const cur = await cardId(page); await wait(280); await f.swipe(x, 520, 220); await moved(cur); fwd.push(await cardId(page)); }
  check('история: три свайпа вниз возвращают по показанному, три вверх — проходят его же вперёд', back.join() === trail.slice(0, 3).reverse().join() && fwd.join() === trail.slice(1).join() && new Set(trail).size === 4, `вперёд ${trail.join(' ')} · назад ${back.join(' ')} · снова вперёд ${fwd.join(' ')}`);
  /* the product pin under a finger */
  const toPin = async () => await until(page, () => { const c = window.__argus.S.cur; return c && c.item.topic && !document.getElementById('pin').hidden; }, null, 5000) || (await (async () => { for (let i = 0; i < 6; i++) { const cur = await cardId(page); await f.swipe(x, 520, 220); await moved(cur); if (await until(page, () => !document.getElementById('pin').hidden, null, 4000)) return true; } return false; })());
  const pinned = await toPin();
  const pinName = pinned ? await text(page, '#pin-name') : ''; if (pinned) await page.tap('#pin'); await wait(300);
  check('метка товара на ролике: касание открывает товар, лента при этом не листается и не встаёт на паузу', pinned && await page.locator('#offer').isVisible() && (await text(page, '#offer-name')) === pinName && /Вы открыли товар/.test(await text(page, '#offer-why')) && !(await state(page)).paused, pinName); await shot(page, 'w2-offer-phone');
  /* a message while the product is open («Записал…» after «Хочу такое») stands under the product, not on it */
  await page.tap('#offer-yes'); await wait(250); const tp = await topOfClip(page);
  check('A1 · сообщение при открытом товаре стоит под ним: не закрывает ни товар, ни его крестик, ни строку над ним', tp.toast.shown && tp.offer.shown && ![tp.offer, tp.cross, tp.why, tp.fix, tp.kicker].some(r => overlap(tp.toast, r)) && !overlap(tp.offer, tp.fix) && tp.under === 'offer-x', `«${tp.says}…» ${Math.round(tp.toast.t)}–${Math.round(tp.toast.b)}, товар ${Math.round(tp.offer.t)}–${Math.round(tp.offer.b)}, под центром крестика: ${tp.under}`);
  await page.tap('#offer-x'); await wait(200); check('товар закрывается крестиком', !(await page.locator('#offer').isVisible()));
  /* A2: a swipe starts anywhere on the clip — the line of the source (a link), the product pin, a round button, the opened product —
     and presses nothing; a touch that did not travel still presses what is under it. (The presses of links are counted here and
     kept from opening: the test stays off the network.) */
  await page.evaluate(() => { window.__links = 0; document.addEventListener('click', e => { if (e.target.closest && e.target.closest('a[href]')) { window.__links++; e.preventDefault(); } }); });
  const mark = () => page.evaluate(() => { const { S, ctx } = window.__argus; return { id: S.cur && S.cur.item.id, pos: S.pos, paused: S.paused, links: window.__links, trig: ctx.triggers.length, sound: S.sound, offer: !document.getElementById('offer').hidden }; });
  const swipeFrom = async (sel, dy = -300) => { const r = await rect(page, sel), m0 = await mark(), px = r.l + Math.min(r.w / 2, 60), py = r.t + r.h / 2; await f.swipe(px, py, py + dy); const went = await moved(m0.id); await wait(900); const m1 = await mark();
    return { ok: went && m1.pos === m0.pos + (dy < 0 ? 1 : -1) && !m1.paused && m1.links === m0.links && m1.trig === m0.trig && m1.sound === m0.sound && !m1.offer && ctx.pages().length === 1, say: `${sel} (${Math.round(px)}, ${Math.round(py)}): ${m0.id} → ${m1.id}, место в истории ${m0.pos} → ${m1.pos}, пауза ${m1.paused}, нажатий ссылки ${m1.links - m0.links}, открытий товара ${m1.trig - m0.trig}, вкладок ${ctx.pages().length}` }; };
  await until(page, () => !!document.getElementById('c-src').getAttribute('href'), null, 3000); let sw = await swipeFrom('#c-src');
  check('A2 · свайп вверх со строки источника (это ссылка) листает: ссылка не открывается, паузы нет', sw.ok, sw.say);
  sw = await swipeFrom('#c-src', 60); check('A2 · быстрый взмах вниз со строки источника — предыдущий ролик', sw.ok, sw.say); // (the line is at the foot of the screen: a short quick flick)
  sw = await swipeFrom('#btn-next'); check('A2 · свайп с круглой кнопки «следующий» листает ровно на один ролик: кнопка при этом не нажимается', sw.ok, sw.say);
  sw = await swipeFrom('#btn-face'); const sheetShut = !(await rect(page, '#live')).shown; check('A2 · свайп с кнопки с лицом листает, панель показателей не открывается', sw.ok && sheetShut, sw.say);
  const pin2 = await toPin(); await wait(900); sw = pin2 ? await swipeFrom('#pin') : { ok: false, say: 'метка товара не появилась' };
  check('A2 · свайп с метки товара листает: товар не открывается', sw.ok, sw.say);
  const pin3 = await toPin(); await wait(900); if (pin3) await page.tap('#pin'); await wait(300); const offOpen = await page.locator('#offer').isVisible(); sw = offOpen ? await swipeFrom('#offer-name', -90) : { ok: false, say: 'товар не открылся' }; // (the product is at the head of the screen: a short quick flick)
  check('A2 · свайп с открытого товара листает к следующему ролику', pin3 && offOpen && sw.ok, sw.say);
  /* …and a touch without movement still presses: the link of the source, the round button */
  await until(page, () => !!document.getElementById('c-src').getAttribute('href'), null, 3000); const k0 = await mark(); await page.tap('#c-src'); await wait(400); const k1 = await mark();
  check('A2 · касание без движения по строке источника открывает ссылку; лента не листается и не встаёт на паузу', k1.links === k0.links + 1 && k1.id === k0.id && !k1.paused, `нажатий ссылки ${k1.links - k0.links}, ролик ${k0.id} → ${k1.id}, пауза ${k1.paused}`);
  /* sound: the viewer's choice, kept for the following clips */
  const toVideo = async () => { for (let i = 0; i < 8; i++) { if (await page.evaluate(() => !!document.querySelector('#media video') && !document.getElementById('btn-sound').hidden)) return true; const cur = await cardId(page); await f.swipe(x, 520, 220); await moved(cur); await wait(900); } return false; };
  await toVideo(); const muted0 = await page.evaluate(() => document.querySelector('#media video').muted); await page.tap('#btn-sound'); await wait(200);
  const snd = await page.evaluate(() => ({ muted: document.querySelector('#media video').muted, on: document.getElementById('btn-sound').classList.contains('on'), label: document.getElementById('btn-sound').getAttribute('aria-label') }));
  check('ролики идут без звука, пока зритель сам его не включит', muted0 === true && snd.muted === false && snd.on && snd.label === 'Выключить звук', JSON.stringify(snd));
  { const cur = await cardId(page); await f.swipe(x, 520, 220); await moved(cur); await wait(900); } await toVideo();
  check('включённый звук остаётся и на следующих роликах', await page.evaluate(() => document.querySelector('#media video').muted === false && document.getElementById('btn-sound').classList.contains('on')));
  await page.tap('#btn-sound'); await wait(150); const sndOff = await page.evaluate(() => { const v = document.querySelector('#media video'), b = document.getElementById('btn-sound'); return { video: !!v, muted: v && v.muted, on: b.classList.contains('on'), hidden: b.hidden, sound: window.__argus.S.sound, format: document.getElementById('card').dataset.format }; });
  check('и выключается той же кнопкой', sndOff.muted === true && !sndOff.on, JSON.stringify(sndOff));
  /* a portrait clip plays and fills the phone screen */
  const tallOk = await (async () => { for (let i = 0; i < 24; i++) { const st = await state(page); if (st.cur && st.cur.format === 'video' && st.cur.tall) return true; await f.swipe(x, 520, 220); await moved(st.cur && st.cur.id); await wait(350); } return false; })();
  await until(page, () => { const v = document.querySelector('#media video'); return v && v.readyState >= 2 && v.currentTime > 0.3; }, null, 5000);
  const tv = await page.evaluate(() => { const v = document.querySelector('#media video'), c = document.getElementById('card').getBoundingClientRect(), r = v.getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect(), nav = document.querySelector('.tabs').getBoundingClientRect(); return { src: v.currentSrc, sources: [...v.querySelectorAll('source')].map(s => s.type), t: v.currentTime, vw: v.videoWidth, vh: v.videoHeight, fit: getComputedStyle(v).objectFit, loop: v.loop, inline: v.playsInline, full: Math.abs(r.width - c.width) < 1 && Math.abs(r.height - c.height) < 1, card: [c.left, c.top, c.right, c.bottom].map(Math.round), top: Math.round(top.bottom), nav: Math.round(nav.top) }; });
  check('вертикальный ролик играет и занимает весь экран телефона между верхней полосой и разделами', tallOk && tv.t > 0.3 && tv.vh > tv.vw && tv.fit === 'cover' && tv.full && tv.loop && tv.inline && tv.card[0] === 0 && tv.card[2] === W && Math.abs(tv.card[1] - tv.top) <= 1 && Math.abs(tv.card[3] - tv.nav) <= 1, `ролик ${tv.vw}×${tv.vh}, экран ролика ${tv.card.join(',')}, полоса до ${tv.top}, разделы с ${tv.nav}`); await shot(page, 'w3-tall-phone');
  check('проигрывателю дан список копий: первой — WebM покрупнее, для Safari — QuickTime', /1080p-tall\.webm$/.test(tv.src) && tv.sources.length === 3 && /^video\/webm/.test(tv.sources[0]) && tv.sources[1] === 'video/quicktime; codecs="mp4v"', tv.sources.join(' | '));
  /* «ещё»: a description that does not fit in two lines is read in full — by a tap on the text, and shut by another */
  const longOne = await (async () => { for (let i = 0; i < 24; i++) { if (await page.evaluate(() => { const c = document.getElementById('card'); return c.classList.contains('more') && c.dataset.format === 'video'; })) return true; const cur = await cardId(page); await f.swipe(x, 520, 220); await moved(cur); await wait(900); } return false; })();
  const cap0 = await page.evaluate(() => { const t = document.getElementById('c-text'); return { len: t.textContent.length, h: t.clientHeight, cut: t.scrollHeight > t.clientHeight + 1, btn: !document.getElementById('btn-more').hidden }; });
  await wait(900); await page.tap('#c-text'); await wait(250); const cap1 = await page.evaluate(() => { const t = document.getElementById('c-text'); return { len: t.textContent.length, h: t.clientHeight, open: document.getElementById('card').classList.contains('open'), end: /Вот его конец\.$/.test(t.textContent), fits: t.scrollHeight <= t.clientHeight + 1 || getComputedStyle(t).overflowY === 'auto' }; }), p1 = (await state(page)).paused;
  await page.tap('#c-text'); await wait(250); const cap2 = await page.evaluate(() => ({ len: document.getElementById('c-text').textContent.length, open: document.getElementById('card').classList.contains('open') })), p2 = (await state(page)).paused;
  check('описание ролика, которое не помещается в две строки, раскрывается целиком касанием текста («ещё») и так же сворачивается; пауза при этом не включается', longOne && cap0.cut && cap0.btn && cap1.open && cap1.end && cap1.len > cap0.len + 40 && cap1.h > cap0.h && cap1.fits && !cap2.open && cap2.len === cap0.len && !p1 && !p2, `${cap0.len} знаков в двух строках → ${cap1.len} целиком (${cap0.h} → ${cap1.h} px) → снова ${cap2.len}`);
  /* A2: the finger on the OPENED description. A box that scrolls is the browser's own to move under a finger unless the page says otherwise — and
     then the page never hears of the swipe; so this is done with a real finger, on the text itself. Here (390×844) the text fits its window
     whole: a swipe that starts on it turns the clip — up to the next one, down to the previous one. */
  const onText = pg => pg.evaluate(() => { const t = document.getElementById('c-text'), r = t.getBoundingClientRect(), S = window.__argus.S; return { open: document.getElementById('card').classList.contains('open'), top: Math.round(t.scrollTop), ch: t.clientHeight, sh: t.scrollHeight, end: t.scrollTop + t.clientHeight >= t.scrollHeight - 1, x: r.left + Math.min(80, r.width / 2), y: (r.top + r.bottom) / 2, pos: S.pos, id: S.cur && S.cur.item.id, paused: S.paused }; });
  await wait(900); await page.tap('#c-text'); await wait(300); const q0 = await onText(page); await f.swipe(q0.x, q0.y, q0.y - 150); const upT = await moved(q0.id); await wait(450); const q1 = await onText(page);
  await f.swipe(x, 250, 560); await moved(q1.id); await wait(900); await page.tap('#c-text'); await wait(300); const q2 = await onText(page); await f.swipe(q2.x, q2.y, q2.y + 150); const dnT = await moved(q2.id); await wait(450); const q3 = await onText(page);
  check('A2 · палец по раскрытому описанию, которое целиком в своём окне (390×844): свайп вверх с текста — следующий ролик, свайп вниз с текста — предыдущий', q0.open && q0.sh <= q0.ch + 1 && upT && q1.pos === q0.pos + 1 && !q1.paused && q2.id === q0.id && q2.open && q2.sh <= q2.ch + 1 && dnT && q3.pos === q0.pos - 1 && !q3.paused && /вы вернулись/.test(await how()),
    `текст ${q0.sh} px в окне ${q0.ch} px (раскрыт: ${q0.open}); вверх: место в истории ${q0.pos} → ${q1.pos}; вниз с того же ролика (раскрыт: ${q2.open}): ${q2.pos} → ${q3.pos}; пауза ${q1.paused || q3.paused}`);
  /* nothing can shift the clip inside itself */
  const scr = await page.evaluate(() => { const c = document.getElementById('card'), m = document.getElementById('media'), b = m.querySelector('.back') || m.firstElementChild; c.scrollTop = 30; m.scrollTop = 30; m.scrollLeft = 30; if (b) b.scrollIntoView({ block: 'start' }); document.getElementById('c-src').scrollIntoView({ block: 'start' }); c.scrollTo(0, 30);
    const cr = c.getBoundingClientRect(), mr = m.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect(), cap = document.querySelector('.cap').getBoundingClientRect(); return { card: c.scrollTop, media: m.scrollTop + m.scrollLeft, stage: document.getElementById('stage').scrollTop, whole: Math.abs(cr.top - mr.top) < 0.5 && Math.abs(cr.bottom - mr.bottom) < 0.5 && Math.abs(cr.top - st.top) < 1 && Math.abs(cap.bottom - cr.bottom) < 0.5, page: scrollX + scrollY }; });
  check('ролик нельзя прокрутить внутри себя: после попыток прокрутки кадр и подпись на месте', scr.card === 0 && scr.media === 0 && scr.stage === 0 && scr.whole && scr.page === 0, JSON.stringify(scr));
  check('ролики, картинки и запросы уходят без Referer: источнику не сообщается, с какой страницы пришли', net.clipReqs >= 8 && net.referers.length === 0 && await page.evaluate(() => (document.querySelector('meta[name="referrer"]') || {}).content === 'no-referrer'), `запросов роликов ${net.clipReqs}, всего к источникам ${net.api + net.media}, с Referer: ${net.referers.length}${net.referers.length ? ' — ' + net.referers.slice(0, 2).join('; ') : ''}`);
  check('свайпы пальцем: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();

  /* A2: the same on a small phone with a description LONGER than its window: while there is more of the text that way the finger moves the
     text (and the clip stays), where the text has ended that way the next swipe turns the clip — up and down. */
  console.log('\n— свайпы: палец по раскрытому описанию, которое длиннее своего окна, 360×640 —');
  ({ ctx, page, problems } = await open(browser, srv, { viewport: { width: 360, height: 640 }, touch: true }));
  await until(page, () => window.__argus.S.cold.length >= 8); await page.tap('#btn-nocam'); await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000);
  { const g = await finger(page), went = id => until(page, id => window.__argus.S.cur && window.__argus.S.cur.item.id !== id, id, 2500), flick = async (y0, y1) => { const id = await cardId(page); await g.swipe(180, y0, y1); await went(id); await wait(900); };
    let found = false; for (let i = 0; i < 24 && !found; i++) { found = await page.evaluate(() => { const c = document.getElementById('card'), S = window.__argus.S; return S.pos >= 2 && c.classList.contains('more') && c.dataset.format === 'video'; }); if (!found) await flick(330, 130); }
    await page.evaluate(t => { window.__argus.S.cur.item.full = t; }, (LONG + ' ').repeat(3).trim()); // (three times the longest description the test network gives)
    const openIt = async () => { await wait(900); await page.tap('#c-text'); await wait(300); return onText(page); }, pull = async dy => { const a = await onText(page); await g.swipe(a.x, a.y, a.y + dy); await wait(450); const b = await onText(page); return { a, b, turned: b.id !== a.id, by: b.top - a.top }; };
    const o = await openIt(), log = [], say = r => log.push(`${r.a.top}→${r.turned ? 'ролик ' + r.a.pos + '→' + r.b.pos : r.b.top}`);
    /* up: the text moves, the clip does not — to the very end of the text */
    let r = await pull(-110), ok1 = o.open && o.sh > o.ch + 60 && !r.turned && r.by >= 60 && r.b.open; say(r);
    for (let i = 0; i < 12 && !r.b.end && !r.turned; i++) { r = await pull(-110); say(r); } const atEnd = r.b.end && !r.turned && r.b.pos === o.pos;
    /* down from the end: the text moves back — to its very beginning; and there one more swipe down brings the previous clip */
    r = await pull(110); say(r); const backs = !r.turned && r.by <= -60;
    for (let i = 0; i < 12 && r.b.top > 0 && !r.turned; i++) { r = await pull(110); say(r); } const atTop = r.b.top === 0 && !r.turned && r.b.pos === o.pos;
    r = await pull(110); say(r); const prevOk = r.turned && r.b.pos === o.pos - 1 && !r.b.paused;
    check('A2 · палец по раскрытому описанию длиннее окна (360×640): пока текст есть — палец двигает текст, вверх и вниз, ролик стоит', ok1 && atEnd && backs && atTop, `текст ${o.sh} px в окне ${o.ch} px; ${log.join(' · ')}`);
    check('A2 · там же: в начале текста свайп вниз с текста — предыдущий ролик', prevOk && /вы вернулись/.test(await text(page, '#c-how')), `место в истории ${r.a.pos} → ${r.b.pos}, пауза ${r.b.paused}`);
    /* forward again to the same clip; its description read to the end; one more swipe up on the text — the next clip */
    await wait(450); await flick(330, 130); const o2 = await openIt(); log.length = 0; r = { b: o2, turned: false };
    for (let i = 0; i < 12 && !r.b.end && !r.turned; i++) { r = await pull(-110); say(r); } const atEnd2 = r.b.end && !r.turned; r = await pull(-110); say(r);
    check('A2 · там же: в конце текста свайп вверх с текста — следующий ролик', o2.id === o.id && o2.open && o2.sh > o2.ch + 60 && atEnd2 && r.turned && r.b.pos === o.pos + 1 && !r.b.paused, `${log.join(' · ')}; место в истории ${r.a.pos} → ${r.b.pos}`); }
  check('палец по раскрытому описанию: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();

  console.log('\n— свайпы: мышь, колесо и клавиши на широком экране 1280×800 —');
  ({ ctx, page, problems } = await open(browser, srv, { viewport: { width: 1280, height: 800 } }));
  await until(page, () => window.__argus.S.cold.length >= 8); await page.click('#btn-nocam'); await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000);
  const box = await page.locator('#card').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height * 0.45;
  const drag = async (dy, ms = 120, steps = 6) => { await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 1; i <= steps; i++) { await wait(ms / steps); await page.mouse.move(cx, cy + dy * i / steps); } await page.mouse.up(); };
  const m0 = await cardId(page); await drag(-220);
  check('мышью: протянуть ролик вверх — следующий', await moved(m0) && !(await state(page)).paused); const m1 = await cardId(page); await wait(450);
  check('щелчок, которым кончается протяжка, не ставит ленту на паузу', !(await state(page)).paused);
  await drag(220); check('мышью: протянуть вниз — предыдущий', await moved(m1) && await cardId(page) === m0 && /вы вернулись/.test(await how()));
  await page.mouse.click(cx, cy); await wait(300); check('щелчок по ролику сразу после протяжки — пауза: новое касание не принимается за конец свайпа', (await state(page)).paused && await page.locator('#over-pause').isVisible());
  await page.mouse.click(cx, cy); await wait(300); check('щелчок по экрану паузы — продолжение', !(await state(page)).paused);
  /* A2: a drag of the mouse that starts on the line of the source (a link) or on the caption turns the page: it neither pauses the feed nor opens the link */
  await page.evaluate(() => { window.__links = 0; document.addEventListener('click', e => { if (e.target.closest && e.target.closest('a[href]')) { window.__links++; e.preventDefault(); } }); });
  const dragFrom = async (sel, dy) => { const r = await rect(page, sel), a0 = await mark(), px = r.l + Math.min(r.w / 2, 60), py = r.t + r.h / 2; await page.mouse.move(px, py); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await wait(20); await page.mouse.move(px, py + dy * i / 6); } await page.mouse.up(); const went = await moved(a0.id); await wait(500); const a1 = await mark();
    return { ok: went && a1.pos === a0.pos + (dy < 0 ? 1 : -1) && !a1.paused && a1.links === a0.links && a1.trig === a0.trig && a1.sound === a0.sound && !a1.offer && ctx.pages().length === 1, say: `${sel} (${Math.round(px)}, ${Math.round(py)}): ${a0.id} → ${a1.id}, место в истории ${a0.pos} → ${a1.pos}, пауза ${a1.paused}, нажатий ссылки ${a1.links - a0.links}, открытий товара ${a1.trig - a0.trig}, вкладок ${ctx.pages().length}` }; };
  await until(page, () => !!document.getElementById('c-src').getAttribute('href'), null, 3000); let dg = await dragFrom('#c-src', -220);
  check('A2 · мышью: протяжка вверх со строки источника листает — без паузы, ссылка не открывается', dg.ok && await cardId(page) === m1, dg.say);
  dg = await dragFrom('.kicker', 220); check('A2 · мышью: протяжка вниз с рубрики над названием — предыдущий ролик, без паузы', dg.ok && await cardId(page) === m0, dg.say);
  const c0 = await mark(); await page.click('#c-src'); await wait(300); const c1 = await mark(); await page.evaluate(() => document.activeElement && document.activeElement.blur());
  check('A2 · мышью: щелчок по строке источника открывает ссылку, ленту не листает и на паузу не ставит', c1.links === c0.links + 1 && c1.id === c0.id && !c1.paused, `нажатий ссылки ${c1.links - c0.links}, пауза ${c1.paused}`);
  /* the wheel: one clip per gesture, however many events the gesture sends */
  await page.mouse.move(cx, cy); await page.mouse.wheel(0, 120); check('колесо вниз — следующий ролик', await moved(m0) && await cardId(page) === m1);
  for (let i = 0; i < 6; i++) { await wait(60); await page.mouse.wheel(0, 120); } await wait(120);
  check('один жест колеса — один ролик, сколько бы событий он ни прислал', await cardId(page) === m1, `после 7 событий подряд на экране ${await cardId(page)}`);
  await wait(400); await page.mouse.wheel(0, -120); check('после паузы колесо вверх — предыдущий', await moved(m1) && await cardId(page) === m0); await wait(400);
  /* the keys */
  await page.keyboard.press('ArrowDown'); check('клавиша ↓ — следующий', await moved(m0) && await cardId(page) === m1); await wait(150);
  await page.keyboard.press('ArrowUp'); check('клавиша ↑ — предыдущий', await moved(m1) && await cardId(page) === m0); await wait(150);
  await page.keyboard.press('PageDown'); const pd = await moved(m0); await wait(150); await page.keyboard.press('PageUp'); check('PageDown и PageUp листают так же', pd && await moved(m1) && await cardId(page) === m0); await wait(150);
  await page.keyboard.press('Space'); await wait(200); const sp = (await state(page)).paused; await page.keyboard.press('Space'); await wait(200);
  check('пробел — пауза и продолжение того же ролика', sp && !(await state(page)).paused && await cardId(page) === m0);
  /* A2: on a pause the keys, the wheel and a drag of the mouse turn the page, and the feed goes on */
  await page.keyboard.press('Space'); await wait(200); const kp = (await state(page)).paused; await page.keyboard.press('ArrowDown'); const kd = await moved(m0); await wait(250); s = await state(page);
  check('A2 · на паузе клавиша ↓ листает к следующему ролику и снимает паузу', kp && kd && s.cur.id === m1 && !s.paused && !(await page.locator('#over-pause').isVisible()), `пауза до: ${kp}; на экране ${s.cur.id}; пауза после: ${s.paused}`);
  await wait(400); await page.keyboard.press('Space'); await wait(200); const wp = (await state(page)).paused; await page.mouse.move(cx, cy); await page.mouse.wheel(0, -120); const w1 = await moved(m1); await wait(450); s = await state(page);
  check('A2 · на паузе колесо листает (вверх — к предыдущему) и снимает паузу', wp && w1 && s.cur.id === m0 && !s.paused, `пауза до: ${wp}; на экране ${s.cur.id}; пауза после: ${s.paused}`);
  await page.keyboard.press('Space'); await wait(200); const dp = (await state(page)).paused; await drag(-220); const g1 = await moved(m0); await wait(500); s = await state(page);
  check('A2 · на паузе протяжка мышью листает и снимает паузу; щелчок, которым она кончается, паузу не возвращает', dp && g1 && s.cur.id === m1 && !s.paused && !(await page.locator('#over-pause').isVisible()), `пауза до: ${dp}; на экране ${s.cur.id}; пауза после: ${s.paused}`);
  /* …only «there is nothing before the first clip» leaves the pause as it is */
  await page.keyboard.press('ArrowUp'); await moved(m1); await wait(250); await page.keyboard.press('Space'); await wait(200); await page.keyboard.press('ArrowUp'); await wait(350); s = await state(page);
  check('на паузе на первом ролике листать назад некуда: ролик тот же, пауза остаётся, об этом сказано', s.paused && s.cur.id === m0 && /Это первый ролик/.test(await text(page, '#toast'))); await page.keyboard.press('Space'); await wait(250);
  await page.click('#btn-next'); check('кнопки справа от ролика работают и мышью', await moved(m0)); await wait(200);
  await shot(page, 'w4-feed-wide');
  dg = await dragFrom('#btn-next', -220); check('A2 · мышью: протяжка с круглой кнопки «следующий» листает ровно на один ролик — кнопка при этом не нажимается', dg.ok, dg.say);
  const pinM = await (async () => { for (let i = 0; i < 8; i++) { if (await until(page, () => { const c = window.__argus.S.cur; return c && c.item.topic && !document.getElementById('pin').hidden; }, null, 4500)) return true; const cur = await cardId(page); await page.keyboard.press('ArrowDown'); await moved(cur); } return false; })();
  dg = pinM ? await dragFrom('#pin', -220) : { ok: false, say: 'метка товара не появилась' }; check('A2 · мышью: протяжка с метки товара листает, товар не открывается', dg.ok, dg.say);
  /* A6: a clip taken for the picture of a product must not be lost when the viewer has gone on before the source answered. A photo of a topic that has clips
     and whose clips nobody has asked for yet is shown; its product is opened by a tap (the page asks the source for a clip of the topic — the answer is slow);
     the viewer turns the page at once. Everything the pool has handed out of this topic must then stand somewhere — the clip back in the line of its topic */
  { const tp = catalog.topic(await page.evaluate(ids => { const { ctx } = window.__argus; return ids.find(id => !ctx.pool.cache.has(id + ':video') && !ctx.pool.cache.has(id + ':tall')) || null; }, catalog.topics.filter(t => clipsOf(t) === 'wide').sort((a, b) => marked(b) - marked(a)).map(t => t.id))); // (this page has not asked for its clips; a topic with a marked clip, while there is one)
    const pid = await page.evaluate(async id => { const { S, ctx } = window.__argus, it = await ctx.pool.take(ctx.catalog.topic(id), 'photo', { strict: true }); if (!it) return null; S.queue.unshift({ item: it, how: 'explore' }); document.getElementById('btn-next').click(); return it.id; }, tp.id);
    const pinOn = !!pid && await until(page, id => { const c = window.__argus.S.cur; return !!c && c.item.id === id && !document.getElementById('pin').hidden; }, pid, 9000);
    net.delay = 1200; if (pinOn) { await page.click('#pin'); await page.keyboard.press('ArrowDown'); }
    /* (the answer may stand in the line of requests behind those the feed makes for its next clips: wait for it, not for a number of seconds) */
    const answered = await until(page, id => { const c = window.__argus.ctx.pool.cache.get(id + ':video'); return !!c && !c.loading && (c.items.length > 0 || c.done); }, tp.id, 15000); net.delay = 0; await wait(400);
    const left = await page.evaluate(id => { const { S, ctx } = window.__argus, n = ctx.catalog.topics.indexOf(ctx.catalog.topic(id)), line = (ctx.pool.cache.get(id + ':video') || { items: [] }).items.map(it => it.id);
      const held = new Set([...S.cold.map(c => c.item.id), ...S.queue.map(e => e.item.id), ...S.hist.map(e => e.item.id), ...ctx.shown, ...ctx.journal.map(j => j.id)]); // (the personal page is not a place: what it points at stands in the line of its topic)
      return { asked: ctx.pool.cache.has(id + ':video'), line, gone: S.cur && S.cur.item.id, lost: [...ctx.pool.seen].filter(v => /^v\d+$/.test(v) && Math.floor(Number(v.slice(1)) / 1000) - 1 === n && !held.has(v)) }; }, tp.id);
    check('A6 · ролик, взятый для картинки к товару, не теряется, когда зритель пролистал дальше раньше ответа источника: он возвращается в очередь своей темы', pinOn && answered && left.asked && left.gone !== pid && left.line.length >= 5 && marked(tp) && clipRank(left.line[0]) === 1 && left.lost.length === 0, `тема «${tp.ru}»: фото показано и метка товара появилась: ${pinOn}; ролики темы спрошены: ${left.asked}, ответ пришёл: ${answered}; в очереди темы роликов: ${left.line.length}, первым — отмеченный как лучший: ${left.line.length ? clipRank(left.line[0]) === 1 : false}; взято и нигде не лежит: ${left.lost.length ? left.lost.join(', ') : 'ничего'}`); }
  /* A6: the viewer turns the pages faster than the sources answer — the feed waits for the clip and does not fill the gap with style cards */
  net.delay = 700; const fast = []; let waited = false, spinner = false, inWait = 0, note = true, kept = true, presses = 0;
  /* (one look takes the mark of the waiting, the place in the history and the note together. A press was made «while the clip was being fetched» only if the
     waiting found after it is the very one that was there before it: the clip may have come and been turned in between — and that is another waiting) */
  const look = () => page.evaluate(() => { const { S } = window.__argus, e = document.getElementById('wait-more'); return { at: S.wait || 0, hist: S.hist.length, pos: S.pos, note: !e.hidden && e.getClientRects().length > 0 }; });
  for (let i = 0; i < 9 || (inWait < 2 && i < 18); i++) { const b = await look(); await page.keyboard.press('ArrowDown'); presses++; const a = await look();
    if (b.at && a.at === b.at) { inWait++; note = note && a.note; kept = kept && a.hist === b.hist && a.pos === b.pos; }
    await wait(110); const st = await state(page); if (st.wait) { waited = true; spinner = spinner || await page.locator('#card .wait').isVisible(); }
    if (st.cur) fast.push(st.cur); }
  const came = await until(page, () => !window.__argus.S.wait && window.__argus.S.cur, null, 9000); s = await state(page); if (s.cur) fast.push(s.cur);
  const noteGone = await page.evaluate(() => document.getElementById('wait-more').hidden && !document.getElementById('card').classList.contains('wait'));
  check('нажатия «дальше», пока ролик подбирается, не пропадают молча и не сжигают несмотренное: на экране «Уже ищу…», история не двигается; ролик открывается сам, и пометка уходит', inWait >= 2 && note && kept && came && noteGone && s.pos === s.hist - 1, `нажатий во время ожидания: ${inWait}; пометка видна: ${note}; история на месте: ${kept}; ролик пришёл: ${!!came}; пометка убрана: ${noteGone}`);
  const fastIds = [...new Set(fast.map(c => c.id))], styles = fast.filter((c, i) => c.format === 'style' && fast.findIndex(o => o.id === c.id) === i).length;
  check('зритель листает быстрее, чем отвечают источники: лента ждёт ролик («Подбираю следующий ролик…»), а не подставляет стиль-карты', waited && spinner && came && s.cur && styles <= 1, `ожидание: ${waited}, материалов за ${presses} быстрых нажатий: ${fastIds.length}, из них стиль-карт: ${styles}; дождалась: ${s.cur && s.cur.format}`);
  /* the sources hang for a long time: the feed does not stand still for more than a few seconds */
  net.delay = 8000; const t1 = Date.now(); for (let i = 0; i < 6 && !(await state(page)).wait; i++) { await page.keyboard.press('ArrowDown'); await wait(120); }
  const out = await until(page, () => !window.__argus.S.wait && window.__argus.S.cur, null, 7000); s = await state(page);
  check('источники молчат дольше четырёх секунд — лента не стоит: показывает стиль-карту', out && s.cur.format === 'style' && Date.now() - t1 < 6500, `${((Date.now() - t1) / 1000).toFixed(1)} с → ${s.cur && s.cur.format}`);
  /* В5: the feed remembers the last 40 materials. At the farId end of the way back it says exactly that — «Это первый ролик» is said only of the very first one */
  net.delay = 0; let ahead = 0, behind = 0;
  for (; ahead < 70 && !(await page.evaluate(() => window.__argus.S.forgot)); ahead++) { const id = await cardId(page); await page.keyboard.press('ArrowDown'); await until(page, id => { const S = window.__argus.S; return !S.wait && S.cur && S.cur.item.id !== id; }, id, 9000); await wait(90); }
  for (; behind < 45 && (await state(page)).pos > 0; behind++) { const p = (await state(page)).pos; await page.keyboard.press('ArrowUp'); await until(page, p => window.__argus.S.pos < p, p, 4000); await wait(90); }
  await page.evaluate(() => { document.getElementById('toast').hidden = true; }); const farId = await cardId(page); await page.keyboard.press('ArrowUp'); await wait(350); s = await state(page); const farSays = await text(page, '#toast').catch(() => '');
  check('В5 · упор истории: лента помнит 40 последних материалов — дальше назад нельзя, и сказано именно это, а не «Это первый ролик»', s.hist === 40 && behind === 39 && s.pos === 0 && s.cur.id === farId && /Дальше назад вернуться нельзя/.test(farSays) && /40/.test(farSays) && !/первый ролик/.test(farSays), `вперёд ${ahead} раз, назад ${behind} раз, в истории ${s.hist}; сказано: «${farSays}»`);
  check('мышь, колесо, клавиши: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();

  /* A6: topics without clips are shown with what they have */
  console.log('\n— у тем нет роликов: лента показывает то, что есть —');
  net.clips = false; ({ ctx, page, problems } = await open(browser, srv, { viewport: { width: W, height: H }, touch: true }));
  await until(page, () => window.__argus.S.cold.length >= 8); await page.tap('#btn-nocam'); await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000);
  const g = await finger(page), got = []; let gaps = 0;
  for (let i = 0; i < 14; i++) { const st = await state(page); if (st.cur) got.push(st.cur); else gaps++; await g.swipe(x, 520, 220); await until(page, id => !window.__argus.S.wait && window.__argus.S.cur && window.__argus.S.cur.item.id !== id, st.cur && st.cur.id, 6000); await wait(250); }
  const gf = {}; for (const c of got) gf[c.format] = (gf[c.format] || 0) + 1;
  check('A6 · роликов нет ни у одной темы: лента не останавливается и показывает фото и статьи', gaps === 0 && got.length === 14 && !gf.video && (gf.photo || 0) + (gf.article || 0) >= 10 && new Set(got.map(c => c.id)).size === 14, Object.entries(gf).map(([k, v]) => k + ' ' + v).join(', '));
  await shot(page, 'w5-photo-phone'); net.clips = true; check('без роликов: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
}

/* what a clip was in the answers of the test (see mock): 0 — a portrait one; of the page of the plain search it came with (the hundreds):
   1 — the one marked as featured (in a topic that has such), 2 — a plain one, 3 — the one of under four seconds */
const clipRank = id => { const n = Number(id.slice(1)), k = n % 1000, i = (k % 200) % 10, off = (k % 200) - i; return k < 200 ? 0 : off * 10 + (i === 3 && marked(catalog.topics[Math.floor(n / 1000) - 1]) ? 1 : i === 6 ? 3 : 2); };
/* S1: the fields the page keeps in the browser that the export of «Данные» does not hand out with the same content (the journal and the
   triggers are kept cut to their newest 300 and 100, the export has them whole; the time of saving is just a time) */
const notInExport = (stored, exp) => Object.keys(stored).filter(k => k !== 'savedAt' && JSON.stringify(k in exp.raw ? exp.raw[k] : ['journal', 'triggers'].includes(k) ? (exp[k] || []).slice(0, stored[k].length) : exp[k]) !== JSON.stringify(stored[k])).concat('savedAt' in exp.raw ? [] : ['savedAt']);

/* A6: the personal page keeps nothing from the feed. A new viewer with a camera and a clear taste, 165 materials. The page shows fresh materials of
   topics the viewer should like («Вы ещё не знаете, но посмотрите»), and its plan changes all the time. Every material a tile has ever pointed at must
   in the end have been shown in the feed or stand in the line of its topic; nothing the source handed out may stand nowhere — and ctx.page.extra is
   NOT counted as a place here: a material is not kept by being pointed at. */
async function scenarioPage(browser, srv) {
  console.log('\n— личная страница не удерживает материалы: новый зритель с камерой и вкусом, 165 материалов —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await startSim(page);
  const look = () => page.evaluate(() => { const { S, ctx } = window.__argus, p = ctx.page.plan; return { cur: S.cur && S.cur.item.id, tab: S.tab, on: p && p.ready ? [...p.found.map(s => s.key.split(':')[1]), ...p.next.map(x => x.topic.id)] : [], extra: Object.entries(ctx.page.extra).map(([t, v]) => [t, v && v.id ? v.id : null, v && v.format]) }; });
  const pointed = new Map(), everOn = new Set(), seen = [], empty = []; let last = null, tiles = null, visitAt = 60;
  await run(page, 1800000, async () => {
    await viewer(page, TASTE); const x = await look();
    if (x.cur && x.cur !== last) { last = x.cur; seen.push(x.cur); }
    for (const [t, id, f] of x.extra) if (id) { pointed.set(id, { topic: t, format: f }); everOn.add(t); }
    /* a look at the page itself once it has fresh materials: its tiles are the ones pointed at. Opening the page plans it anew, and the plan may have
       just changed — its topics are other ones now, or there is nothing yet to build it of: then the page has no fresh tile until it is rebuilt, and
       the look is taken at a later visit */
    if (!tiles && empty.length < 6 && seen.length >= visitAt && x.extra.filter(e => e[1]).length >= 2) { await page.click('[data-tab="page"]'); await run(page, 400);
      const t = await page.evaluate(() => { const { ctx } = window.__argus, h = [...document.querySelectorAll('#view-page .mine h2')].find(e => /Вы ещё не знаете/.test(e.textContent)), g = h && h.nextElementSibling; return { cards: g && g.classList.contains('m-grid') ? g.querySelectorAll('.m-card').length : 0, withPicture: g ? g.querySelectorAll('.m-card img').length : 0, videos: document.querySelectorAll('#view-page video').length, pointers: Object.values(ctx.page.extra).filter(v => v && v.id).length, clips: Object.values(ctx.page.extra).filter(v => v && v.format === 'video').length, ready: !!(ctx.page.plan && ctx.page.plan.ready) }; });
      if (t.pointers || t.cards) { tiles = t; await shot(page, 'p1-page-fresh'); } else { empty.push(t.ready ? 'темы плана сменились' : 'план страницы не готов'); visitAt = seen.length + 10; }
      await page.click('[data-tab="feed"]'); await run(page, 300); }
    return seen.length < 165;
  });
  /* the feed stands still (another section is open) and whatever was on its way has arrived */
  await page.click('[data-tab="data"]'); await run(page, 6000);
  const acc = await page.evaluate(ids => { const { S, ctx } = window.__argus, pool = ctx.pool, line = new Set(), p = ctx.page.plan, on = p && p.ready ? [...p.found.map(s => s.key.split(':')[1]), ...p.next.map(x => x.topic.id)] : []; for (const c of pool.cache.values()) for (const it of c.items) if (!pool.seen.has(it.id)) line.add(it.id);
    const place = new Set([...S.cold.map(c => c.item.id), ...S.queue.map(e => e.item.id), ...S.hist.map(e => e.item.id), ...ctx.shown]); if (S.cur) place.add(S.cur.item.id);
    return { taken: pool.seen.size, shown: ctx.shown.length, nowhere: [...pool.seen].filter(id => !place.has(id)), on,
      extra: Object.entries(ctx.page.extra).map(([t, v]) => ({ t, id: v && v.id ? v.id : null, loading: v === 'loading', on: on.includes(t), line: !!(v && v.id && line.has(v.id)), shown: !!(v && v.id && place.has(v.id)) })),
      pointed: ids.map(id => ({ id, shown: place.has(id), line: line.has(id) })) }; }, [...pointed.keys()]);
  const shownP = acc.pointed.filter(x => x.shown), lineP = acc.pointed.filter(x => !x.shown && x.line), heldP = acc.pointed.filter(x => !x.shown && !x.line), left = [...everOn].filter(t => !acc.on.includes(t)), kinds = {}; for (const v of pointed.values()) kinds[v.format] = (kinds[v.format] || 0) + 1;
  check('A6 · личная страница показывает свежие материалы плитками и не проигрывает на них ролики', !!tiles && tiles.cards >= 1 && tiles.cards === tiles.pointers && tiles.videos === 0, tiles ? `плиток «Вы ещё не знаете, но посмотрите»: ${tiles.cards} (с картинкой ${tiles.withPicture}), материалов, на которые страница указывает: ${tiles.pointers}, из них роликов ${tiles.clips}; проигрывателей на странице: ${tiles.videos}${empty.length ? `; до этого заходов без свежих плиток: ${empty.length} (${empty.join(', ')})` : ''}` : `свежих плиток на странице не оказалось ни в один заход (${empty.length}: ${empty.join(', ') || 'страница не открывалась — указателей не было'})`);
  check('A6 · личная страница не удерживает материалы: каждый, на который она указывала, показан в ленте или стоит в очереди своей темы', seen.length >= 165 && pointed.size >= 6 && heldP.length === 0 && shownP.length >= 1 && left.length >= 1,
    `показано ${seen.length} материалов; страница указывала на ${pointed.size} (${Object.entries(kinds).map(([k, v]) => k + ' ' + v).join(', ')}) по ${everOn.size} темам, из плана страницы ушло тем: ${left.length}; показано в ленте: ${shownP.length}, стоит в очереди своей темы: ${lineP.length}, удержано (ни там, ни там): ${heldP.length}${heldP.length ? ' — ' + heldP.map(x => x.id).join(', ') : ''}`);
  check('A6 · всё взятое у источника где-то стоит — и личная страница местом не считается', acc.nowhere.length === 0, `взято ${acc.taken}, показано ${acc.shown}; взято и нигде не лежит: ${acc.nowhere.length ? acc.nowhere.join(', ') : 'ничего'}`);
  check('A6 · тема ушла из плана страницы — на странице от неё ничего не остаётся; остальное стоит в очереди темы или показано', acc.extra.every(e => e.on && !e.loading && (!e.id || e.line || e.shown)), acc.extra.map(e => `${e.t}: ${e.id || '—'}${e.on ? '' : ' (не в плане)'}${e.loading ? ' (грузится)' : ''}${e.id ? (e.line ? ' в очереди темы' : e.shown ? ' показан' : ' НИГДЕ') : ''}`).join('; ') || 'указателей нет');
  /* the feed and the page may look at one material at the same moment: both get their answer (one loading for the two) */
  const two = page.evaluate(async () => { const { ctx } = window.__argus, { prepare } = await import('./content.js'), t = ctx.catalog.topics.find(t => !ctx.pool.cache.has(t.id + ':photo')), it = await ctx.pool.take(t, 'photo', { strict: true }); if (!it) return null; const r = await Promise.all([prepare(it), prepare(it)]); ctx.pool.put(it); return r; });
  let both; two.then(v => (both = v), () => (both = null)); for (let i = 0; i < 40 && both === undefined; i++) await run(page, 200);
  check('один материал, спрошенный сразу дважды (лентой и страницей), готовится один раз, и ответ получают оба', Array.isArray(both) && both.length === 2 && both.every(v => v === true), JSON.stringify(both));
  check('личная страница: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
}

/* A4 and A6 across sessions: what was shown is remembered apart from the journal and does not come again; nothing taken at page load
   is lost; topics without clips are shown with what they have. Real time, keys. */
async function scenarioMemory(browser, srv) {
  console.log('\n— память о показанном и взятое при загрузке: новый зритель, быстрые свайпы, перезагрузка —');
  const wait = ms => new Promise(r => setTimeout(r, ms)), KEY = 'argus.gmm.v1';
  const { ctx, page, problems } = await open(browser, srv, { viewport: { width: 1280, height: 800 } });
  /* everything the pool handed out (it marks it «seen») must stand somewhere: on a tile, in the line, in the history, in the memory of the shown */
  const acct = () => page.evaluate(() => { const { S, ctx } = window.__argus, held = new Set([...S.cold.map(c => c.item.id), ...S.queue.map(e => e.item.id), ...S.hist.map(e => e.item.id), ...ctx.shown, ...ctx.journal.map(j => j.id)]), line = []; for (const c of ctx.pool.cache.values()) for (const it of c.items) line.push(it.id);
    return { taken: ctx.pool.seen.size, lost: [...ctx.pool.seen].filter(id => !held.has(id)), cold: S.cold.map(c => ({ id: c.item.id, topic: c.topic.id })), queue: S.queue.length, line, shown: ctx.shown.length, total: ctx.profile.total }; });
  await until(page, () => window.__argus.S.cold.length >= 8 && window.__argus.S.queue.length >= 3); await wait(900);
  const a0 = await acct();
  check('A6 · новый зритель, до кнопки: взятое у источников стоит на плитках первых 5 секунд или в очереди; лишние два кадра возвращены своим темам', a0.cold.length === 8 && a0.lost.length === 0 && a0.taken === a0.cold.length + a0.queue, `взято ${a0.taken}: плиток ${a0.cold.length}, в очереди ${a0.queue}; нигде не числится: ${a0.lost.length}`);
  await page.click('#btn-nocam'); await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000); await wait(300);
  const a1 = await acct(), back = a0.cold.filter(c => a1.line.includes(c.id));
  check('A6 · лента открылась: все восемь кадров первых 5 секунд, которые никто не выбрал, вернулись в очереди своих тем', back.length === 8 && a1.lost.length === 0 && a1.cold.length === 0, `вернулись ${back.length} из 8; нигде не числится: ${a1.lost.length}`);
  /* and such a clip does come when its topic is asked for */
  const came = await page.evaluate(async c => { const { ctx } = window.__argus, t = ctx.catalog.topic(c.topic), got = []; let n = 0; for (let i = 0; i < 12; i++) { const it = await ctx.pool.take(t, 'video'); if (!it) break; got.push(it); if (it.id === c.id) { n = i + 1; break; } } for (const it of got.reverse()) ctx.pool.put(it); return n; }, a0.cold[0]);
  check('A6 · возвращённый кадр приходит, когда запрошена его тема', came >= 1, `по счёту ${came}-й материал темы «${catalog.topic(a0.cold[0].topic).ru}» (перед ним — её вертикальные ролики)`);
  /* session 1: thirty materials flipped past in a third of a second each, then ten watched */
  const cur = () => page.evaluate(() => { const c = window.__argus.S.cur; return c && { id: c.item.id, format: c.item.format, topic: c.item.topic && c.item.topic.id, title: c.item.title, how: c.how, label: document.getElementById('c-how').textContent, total: window.__argus.ctx.profile.total }; });
  const flip = async () => { const id = await cardId(page); await page.keyboard.press('ArrowDown'); await until(page, id => { const S = window.__argus.S; return !S.wait && S.cur && S.cur.item.id !== id; }, id, 9000); return cur(); };
  const fast = [], slow = []; let c = await cur();
  for (let i = 0; i < 30; i++) { await wait(300); fast.push(c); c = await flip(); }
  for (let i = 0; i < 10; i++) { await wait(1700); slow.push(c); c = await flip(); }
  const m1 = await page.evaluate(() => ({ journal: window.__argus.ctx.journal.map(j => j.id), shown: window.__argus.ctx.shown.slice() })), topicked = x => x && x.topic;
  check('A4 · пролистанное за треть секунды в журнал не попадает, но запоминается как показанное', fast.filter(x => m1.journal.includes(x.id)).length === 0 && fast.filter(topicked).every(x => m1.shown.includes(x.id)) && slow.filter(topicked).every(x => m1.shown.includes(x.id)) && slow.filter(x => m1.journal.includes(x.id)).length >= 8, `пролистано ${fast.length} (в журнале ${fast.filter(x => m1.journal.includes(x.id)).length}), досмотрено ${slow.length} (в журнале ${slow.filter(x => m1.journal.includes(x.id)).length}); в памяти о показанном ${m1.shown.length}`);
  const green = [...fast, ...slow].filter(x => x.total < 3);
  check('пока профиля нет (меньше трёх засчитанных показов), ни один материал не подписан «по вашему профилю»', green.length >= 30 && green.every(x => x.how !== 'exploit' && !/по вашему профилю/.test(x.label)) && green.every(x => x.label.length > 5), `таких показов ${green.length}; их подписи: ${[...new Set(green.map(x => x.label))].join(' | ')}`);
  /* the returning viewer */
  await page.reload(); await until(page, () => typeof window.__argus !== 'undefined'); await until(page, () => window.__argus.S.queue.length >= 3); await wait(1200);
  const b0 = await acct(), again0 = await page.evaluate(() => window.__argus.ctx.shown.length);
  check('A6 · вернувшийся зритель: для первых 5 секунд ничего не берётся, взятое при загрузке нигде не теряется', b0.cold.length === 0 && b0.lost.length === 0 && b0.total >= 5 && again0 === m1.shown.length, `плиток ${b0.cold.length}, в очереди ${b0.queue}, нигде не числится ${b0.lost.length}; память о показанном пережила перезагрузку: ${again0}`);
  await page.click('#btn-nocam'); await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 20000);
  check('вернувшегося зрителя лента встречает без первых 5 секунд', /С возвращением/.test(await text(page, '#toast')));
  const second = [await cur()]; for (let i = 0; i < 90; i++) { await wait(140); second.push(await flip()); }
  const before = new Set([...fast, ...slow].filter(topicked).map(x => x.id)), rf = second.filter(x => x && fast.some(y => y.id === x.id)), rs = second.filter(x => x && slow.some(y => y.id === x.id));
  check('A4 · после перезагрузки не приходит ничего из показанного раньше — ни досмотренное, ни пролистанное за треть секунды', second.filter(Boolean).length === 91 && rf.length === 0 && rs.length === 0 && new Set(second.map(x => x.id)).size === 91, `во второй сессии показано ${second.length}; снова пришло из пролистанных: ${rf.length}, из досмотренных: ${rs.length} (всего было ${before.size})`);
  /* what the feed of a viewer without tastes is made of */
  const all = [...fast, ...slow, ...second].filter(Boolean), vids = all.filter(x => x.format === 'video').length, bare = all.filter(x => x.topic && !clipTopic(x)), styles = all.filter(x => !x.topic).length, bf = {}; for (const x of bare) bf[x.format] = (bf[x.format] || 0) + 1;
  const h100 = all.slice(0, 100).filter(x => x.format === 'video').length;
  check('A3 · у зрителя без вкусов: не меньше 80% ВСЕГО показанного — видео, в первой сотне не меньше 75%', vids / all.length >= 0.8 && h100 >= 75, `${Math.round(vids / all.length * 100)}% из ${all.length}: роликов ${vids}, стиль-карт ${styles}, фото и статей ${all.length - vids - styles}; в первой сотне роликов ${h100}`);
  check('A6 · темы без роликов не выпадают: приходят в счёт того, что не ролик, и показаны фото или статьёй', bare.length >= 3 && !bf.video, `тем без роликов ${catalog.topics.filter(t => clipsOf(t) === 'none').length} из ${catalog.topics.length} (${Math.round(catalog.topics.filter(t => clipsOf(t) === 'none').length / catalog.topics.length * 100)}%); их материалов ${bare.length} из ${all.length} (${Math.round(bare.length / all.length * 100)}%): ${Object.entries(bf).map(([k, v]) => k + ' ' + v).join(', ')}`);
  /* «Данные»: the memory is counted, exported and erased with everything else */
  await page.click('[data-tab="data"]'); await wait(200); const dataT = await text(page, '#view-data'), counted = Number((/Показанных материалов в памяти\s+(\d+)/.exec(dataT) || [])[1]);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#data-export')]); const file = path.join(os.tmpdir(), 'argus-shown-' + process.pid + '.json'); await dl.saveAs(file); const exp = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file);
  check('«Данные»: память о показанном названа, посчитана и входит в выгрузку', /номера уже показанных материалов/.test(dataT) && counted >= before.size + 60 && Array.isArray(exp.shown) && exp.shown.length === counted && [...before].every(id => exp.shown.includes(id)), `в памяти ${counted}; в выгрузке ${exp.shown && exp.shown.length}`);
  const held = await page.evaluate(async k => { window.__argus.ctx.save(); return { keys: Object.keys(localStorage).sort(), stored: JSON.parse(localStorage.getItem(k)), session: Object.keys(sessionStorage).length, cookie: document.cookie, idb: indexedDB.databases ? (await indexedDB.databases()).length : 0, caches: window.caches ? (await caches.keys()).length : 0 }; }, KEY), notOut = notInExport(held.stored, exp);
  check('S1 · кроме одной записи в памяти браузера (и отметки о пройденном входе) страница о зрителе ничего не держит — ни в памяти вкладки, ни в cookie, ни в базах, ни в кэшах; каждое поле этой записи есть в выгрузке', held.keys.join() === [GATE_KEY, KEY].sort().join() && held.session === 0 && held.cookie === '' && held.idb === 0 && held.caches === 0 && notOut.length === 0 && ['profile', 'habits', 'scorer', 'journal', 'shown', 'triggers', 'best', 'settings'].every(k => k in held.stored), `ключи: ${held.keys.join(', ')}; поля записи: ${Object.keys(held.stored).join(', ')}; нет в выгрузке: ${notOut.join(', ') || 'ни одного'}`);
  /* the ceiling: the newest five thousand are kept, the oldest are forgotten (a browser whose memory already holds more) */
  const full = await open(browser, srv, { viewport: { width: 1280, height: 800 }, storage: { cookies: [], origins: [{ origin: srv.url, localStorage: [{ name: KEY, value: JSON.stringify({ v: 1, shown: Array.from({ length: 5200 }, (_, i) => 'v9' + String(i).padStart(6, '0')) }) }] }] } });
  const cap = await full.page.evaluate(() => { const sh = window.__argus.ctx.shown, seen = window.__argus.ctx.pool.seen; return { n: sh.length, first: sh[0], last: sh[sh.length - 1], kept: seen.has('v9005199'), forgotten: !seen.has('v9000100') }; }); await full.ctx.close();
  check('память о показанном имеет потолок: хранятся 5000 последних, самые старые забываются', cap.n === 5000 && cap.first === 'v9000200' && cap.last === 'v9005199' && cap.kept && cap.forgotten, JSON.stringify(cap));
  await page.click('[data-tab="data"]'); await wait(150); await page.click('#data-erase'); await wait(80); await page.click('#data-erase'); await page.waitForLoadState('load'); await until(page, () => typeof window.__argus !== 'undefined');
  check('«Стереть всё» стирает и память о показанном', await page.evaluate(k => localStorage.getItem(k) === null && window.__argus.ctx.shown.length === 0 && window.__argus.ctx.profile.total === 0, KEY));
  check('память и взятое при загрузке: без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
}

/* A1: the look — one clip on the whole screen, the caption over it at the bottom, the round buttons on the right — in four sizes of the screen */
async function scenarioLayout(browser, srv) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const meet = (a, b) => a && b && a.shown && b.shown && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  for (const [W, H] of [[390, 844], [360, 640], [768, 1024], [1440, 900]]) {
    const tag = `${W}×${H}`, phone = W <= 900, narrow = W <= 560, name = n => `L-${W}x${H}-${n}`;
    console.log(`\n— вид ленты на экране ${tag} —`);
    const { ctx, page, problems } = await open(browser, srv, { viewport: { width: W, height: H }, touch: phone });
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && scrollX === 0 && scrollY === 0);
    await until(page, () => window.__argus.S.cold.length >= 8);
    /* the welcome screen: everything on it can be reached, nothing sticks out sideways */
    const hello = await page.evaluate(() => { const o = document.getElementById('over-welcome'), b = document.getElementById('btn-nocam'), st = document.getElementById('stage').getBoundingClientRect(); o.scrollTop = o.scrollHeight; const r = b.getBoundingClientRect(), n = document.getElementById('hello-note').getBoundingClientRect(); o.scrollTop = 0; return { reach: r.bottom <= st.bottom + 1 && n.bottom <= st.bottom + 1, wide: o.scrollWidth <= o.clientWidth, in: r.left >= 0 && r.right <= innerWidth }; });
    check(`${tag}: приветствие — кнопки и пояснение достижимы, ничего не вылезает вбок`, hello.reach && hello.wide && hello.in && await noScroll(), JSON.stringify(hello)); await shot(page, name('1-welcome'));
    const inSight = await page.evaluate(() => ['btn-cam', 'btn-nocam'].map(id => { const b = document.getElementById(id), r = b.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect(), nav = document.querySelector('.tabs').getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { id, t: Math.round(r.top), b: Math.round(r.bottom), ok: document.getElementById('over-welcome').scrollTop === 0 && r.top >= st.top && r.bottom <= st.bottom + 0.5 && r.bottom <= innerHeight && (innerWidth > 900 || r.bottom <= nav.top + 0.5) && at === b && r.height >= 40 }; }));
    check(`${tag}: приветствие — «Включить камеру и начать» и «Без камеры» видны сразу, без прокрутки`, inSight.every(b => b.ok), inSight.map(b => `${b.id} ${b.t}–${b.b}`).join(', '));
    await (phone ? page.tap('#btn-nocam') : page.click('#btn-nocam')); await until(page, () => window.__argus.S.mode === 'cold', null, 8000); await wait(700);
    const cold = await page.evaluate(() => { const st = document.getElementById('stage').getBoundingClientRect(), nav = document.querySelector('.tabs').getBoundingClientRect(), ts = [...document.querySelectorAll('#mosaic .tile')].map(t => t.getBoundingClientRect()), hd = document.querySelector('.cold-head').getBoundingClientRect(); return { n: ts.length, inside: ts.every(r => r.left >= st.left - 1 && r.right <= st.right + 1 && r.top >= hd.bottom - 1 && r.bottom <= st.bottom + 1 && r.width > 100 && r.height > 100), clear: innerWidth > 900 || ts.every(r => r.bottom <= nav.top + 1) }; });
    check(`${tag}: первые 5 секунд — четыре плитки целиком на экране`, cold.n === 4 && cold.inside && cold.clear && await noScroll(), JSON.stringify(cold)); await shot(page, name('2-cold'));
    await until(page, () => window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, 12000);
    const next = async () => { const id = await cardId(page); await page.keyboard.press('ArrowDown'); await until(page, id => window.__argus.S.cur && window.__argus.S.cur.item.id !== id, id, 4000); };
    const find = async ok => { for (let i = 0; i < 30; i++) { const st = await state(page); if (st.cur && ok(st.cur)) return true; await next(); await wait(120); } return false; };
    /* the product opened in the first seconds, while the message of the start («за 5 секунд…», 6 seconds long) is still on the screen */
    const touch = sel => (phone ? page.tap(sel) : page.click(sel));
    if (!(await until(page, () => { const c = window.__argus.S.cur; return c && c.item.topic && !document.getElementById('pin').hidden; }, null, 4300))) { await next(); await find(c => c.topic); await until(page, () => !document.getElementById('pin').hidden, null, 5000); }
    const early = await page.evaluate(() => !document.getElementById('toast').hidden); await touch('#pin'); await wait(350); if (!(await page.evaluate(() => !document.getElementById('toast').hidden))) { await touch('#offer-yes'); await wait(250); }
    const tc = await topOfClip(page); await shot(page, name('3a-message-and-product'));
    check(`${tag}: сообщение не ложится на открытый товар, его крестик и строку над ним; товар не заходит на строку интереса или подсказку`, tc.toast.shown && tc.offer.shown && ![tc.offer, tc.cross, tc.why, tc.fix, tc.kicker, tc.rail].some(r => overlap(tc.toast, r)) && !overlap(tc.offer, tc.fix) && tc.offer.t >= tc.fix.b && tc.under === 'offer-x', `${early ? 'сообщение начала ленты' : 'сообщение'} «${tc.says}…» ${Math.round(tc.toast.t)}–${Math.round(tc.toast.b)}; строка до ${Math.round(tc.fix.b)}, товар ${Math.round(tc.offer.t)}–${Math.round(tc.offer.b)}, подпись с ${Math.round(tc.kicker.t)}; под центром крестика: ${tc.under}`);
    await touch('#offer-x'); await wait(120); const shut = await page.evaluate(() => ({ offer: document.getElementById('offer').hidden, toast: !document.getElementById('toast').hidden }));
    check(`${tag}: крестик товара нажимается сразу, пока сообщение ещё на экране`, shut.offer, `товар закрыт: ${shut.offer}; сообщение ещё на экране: ${shut.toast}`); await next();
    /* a portrait clip with its product pin on the screen */
    const gotTall = await find(c => c.format === 'video' && c.tall && c.topic); await until(page, () => !document.getElementById('pin').hidden && document.getElementById('toast').hidden, null, 9000);
    await until(page, () => { const v = document.querySelector('#media video'); return v && v.currentTime > 0.2; }, null, 4000);
    const g = await page.evaluate(() => {
      const q = s => document.querySelector(s), R = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, shown: !e.hidden && cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 }; };
      const rail = [...document.querySelectorAll('#rail button')].map(b => ({ id: b.id, ...R(b), round: getComputedStyle(b).borderRadius })), v = q('#media video');
      return { win: [innerWidth, innerHeight], stage: R(q('#stage')), card: R(q('#card')), cap: R(q('.cap')), top: R(q('.top')), nav: R(q('.tabs')), live: R(q('#live')), fix: R(q('#fix')), heat: R(q('.heat')), railBox: R(q('#rail')), rail,
        text: ['.kicker', '#c-title', '#c-text', '#c-src', '#pin'].map(s => ({ s, ...R(q(s)) })), bar: ['.brand', '#chip-cam', '#btn-cam-toggle', '#btn-pause'].map(s => ({ s, ...R(q(s)), cut: q(s).scrollWidth > q(s).clientWidth + 1 })), tabs: [...document.querySelectorAll('.tabs button')].map(b => ({ ...R(b), cut: b.scrollWidth > b.clientWidth + 1 })),
        video: v && { ...R(v), fit: getComputedStyle(v).objectFit, w: v.videoWidth, h: v.videoHeight }, titleCut: q('#c-title').scrollWidth > q('#c-title').clientWidth + 1, face: R(q('#btn-face')) };
    });
    await shot(page, name('3-feed'));
    /* В7: the kicker, the note beside it and the line of the source can be read on the brightest frames. A white and a yellow sheet are put under the caption in
       place of the frame, the screen is photographed, and the letters (the lightest pixels of the line) are compared with what is behind them (the middle pixel) */
    const bright = []; for (const [nm, col] of [['белом', '#ffffff'], ['жёлтом', '#ffe600']]) {
      await page.evaluate(col => { const d = document.createElement('i'); d.id = 'bright'; d.style.cssText = 'position:absolute;inset:0;background:' + col; document.getElementById('media').append(d); }, col); await wait(120); await shot(page, name('3b-bright-' + (col === '#ffffff' ? 'white' : 'yellow')));
      for (const sel of ['#c-kicker', '#c-how', '#c-src']) { const r = await rect(page, sel), im = unpng(await page.screenshot({ clip: { x: Math.floor(r.l), y: Math.floor(r.t), width: Math.ceil(r.w), height: Math.ceil(r.h) } })), ls = []; for (let i = 0; i < im.px.length; i += im.bpp) ls.push(lum(im.px[i], im.px[i + 1], im.px[i + 2])); ls.sort((a, b) => a - b);
        bright.push({ on: nm, sel, ratio: (ls[Math.floor(ls.length * 0.995)] + 0.05) / (ls[ls.length >> 1] + 0.05) }); }
      await page.evaluate(() => document.getElementById('bright').remove()); }
    check(`${tag}: В7 · рубрика, пометка рядом с ней и строка источника читаются на белом и на жёлтом кадре: буквы светлее подложки не меньше чем в 4,5 раза`, bright.length === 6 && bright.every(b => b.ratio >= 4.5), bright.map(b => `${b.sel.slice(3)} на ${b.on} ${b.ratio.toFixed(1)}`).join(', '));
    const c = g.card, inCard = r => r.l >= c.l - 0.5 && r.r <= c.r + 0.5 && r.t >= c.t - 0.5 && r.b <= c.b + 0.5, shownRail = g.rail.filter(b => b.shown), pieces = [...g.text.filter(t => t.shown), ...shownRail, ...(g.fix.shown ? [g.fix] : [])];
    const clashes = []; for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) if (meet(pieces[i], pieces[j])) clashes.push(`${pieces[i].s || pieces[i].id || 'fix'}×${pieces[j].s || pieces[j].id || 'fix'}`);
    check(`${tag}: нет ни горизонтальной, ни вертикальной прокрутки страницы`, await noScroll(), `окно ${g.win.join('×')}`);
    check(`${tag}: один ролик в портретном формате на всю высоту сцены`, gotTall && c.h > c.w * 1.2 && Math.abs(c.t - g.stage.t) <= 1 && Math.abs(c.b - g.stage.b) <= 1 && c.l >= g.stage.l - 0.5 && c.r <= g.stage.r + 0.5 && c.b <= g.win[1] + 0.5, `ролик ${Math.round(c.w)}×${Math.round(c.h)} (${(c.w / c.h).toFixed(2)}), сцена ${Math.round(g.stage.w)}×${Math.round(g.stage.h)}`);
    if (narrow) check(`${tag}: на телефоне ролик занимает весь экран между верхней полосой и разделами`, c.l === 0 && c.r === W && Math.abs(c.t - g.top.b) <= 1 && Math.abs(c.b - g.nav.t) <= 1 && Math.abs(g.nav.b - H) <= 1, `ролик ${Math.round(c.t)}–${Math.round(c.b)}, полоса до ${Math.round(g.top.b)}, разделы ${Math.round(g.nav.t)}–${Math.round(g.nav.b)}`);
    else check(`${tag}: ролик держит форму экрана телефона (9:16) и стоит по центру сцены`, Math.abs(c.w / c.h - 9 / 16) < 0.01 && Math.abs((c.l + c.r) / 2 - (g.stage.l + g.stage.r) / 2) <= 1, `${Math.round(c.w)}×${Math.round(c.h)}`);
    check(`${tag}: вертикальный ролик заполняет экран ролика целиком`, g.video && g.video.h > g.video.w && g.video.fit === 'cover' && Math.abs(g.video.w - 0) > 0 && Math.abs(g.video.l - c.l) <= 1 && Math.abs(g.video.r - c.r) <= 1 && Math.abs(g.video.t - c.t) <= 1 && Math.abs(g.video.b - c.b) <= 1, g.video ? `кадр ${Math.round(g.video.w)}×${Math.round(g.video.h)}` : 'нет ролика');
    check(`${tag}: подпись лежит поверх ролика снизу: рубрика, название, текст, источник, метка товара — внутри ролика, название не обрезано`, Math.abs(g.cap.b - c.b) <= 1 && Math.abs(g.cap.l - c.l) <= 1 && g.cap.t > c.t + c.h * 0.4 && g.text.every(t => t.shown && inCard(t)) && !g.titleCut, g.text.map(t => `${t.s} ${Math.round(t.t)}–${Math.round(t.b)}`).join(', '));
    check(`${tag}: справа — колонка круглых кнопок, под палец`, shownRail.length >= 3 && shownRail.every(b => inCard(b) && b.l > c.l + c.w * 0.6 && Math.abs(b.w - b.h) < 0.5 && b.w >= 44 && b.round === '50%') && shownRail.every((b, i) => !i || (b.t >= shownRail[i - 1].b && Math.abs(b.l - shownRail[0].l) < 0.5)), shownRail.map(b => b.id.replace('btn-', '')).join(', ') + ` · ${Math.round(shownRail[0].w)} px`);
    check(`${tag}: ничего не наезжает: подпись, метка товара, кнопки и строка интереса не пересекаются`, clashes.length === 0 && (!g.fix.shown || inCard(g.fix)), clashes.join(', ') || 'пересечений нет');
    const barShown = g.bar.filter(b => b.shown), barClash = []; for (let i = 0; i < barShown.length; i++) for (let j = i + 1; j < barShown.length; j++) if (meet(barShown[i], barShown[j])) barClash.push(barShown[i].s + '×' + barShown[j].s);
    check(`${tag}: верхняя полоса: название, статус и кнопки целиком, не обрезаны и не налезают друг на друга`, barShown.length === (narrow ? 3 : 4) && barClash.length === 0 && barShown.every(b => !b.cut && b.l >= 0 && b.r <= W && b.b <= g.top.b + 0.5), barClash.join(', ') || barShown.map(b => `${b.s} ${Math.round(b.l)}–${Math.round(b.r)}`).join(', '));
    check(`${tag}: пять разделов видны целиком${phone ? ' — внизу экрана, под роликом' : ' — в верхней полосе'}`, g.tabs.length === 5 && g.tabs.every(t => t.shown && !t.cut && t.l >= 0 && t.r <= W) && (phone ? g.nav.t >= c.b - 1 && Math.abs(g.nav.b - H) <= 1 : g.nav.b <= g.top.b), g.tabs.map(t => `${Math.round(t.l)}–${Math.round(t.r)}`).join(', '));
    if (phone) {
      check(`${tag}: панель показателей убрана под кнопку с лицом и не выглядывает`, !g.live.shown && g.face.shown);
      await page.tap('#btn-face'); await wait(500); const sh = await rect(page, '#live'), cross = await rect(page, '#live-x'), rows = await page.locator('#live .meter, #live h3').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, shown: true }; })); await shot(page, name('4-sheet'));
      check(`${tag}: панель выезжает над разделами и целиком на экране; крестик не лежит на показателях`, sh.shown && sh.t >= g.top.b - 1 && sh.b <= g.nav.t + 1 && sh.l >= 0 && sh.r <= W && cross.shown && cross.t >= sh.t && cross.r <= sh.r && cross.h >= 30 && !rows.some(r => meet(cross, r)) && await noScroll(), `${Math.round(sh.t)}–${Math.round(sh.b)}, крестик до ${Math.round(cross.b)}, показатели с ${Math.round(Math.min(...rows.map(r => r.t)))}`);
      await page.tap('#live-x'); await wait(450);
    } else check(`${tag}: панель показателей стоит рядом с роликом и не закрывает его; кнопка с лицом не нужна и скрыта`, g.live.shown && g.live.l >= c.r && g.live.r <= W && g.live.b <= H && !g.face.shown, `панель ${Math.round(g.live.l)}–${Math.round(g.live.r)}`);
    /* the product on top of the clip */
    await (phone ? page.tap('#pin') : page.click('#pin')); await wait(450); const off = await rect(page, '#offer'), rl = await rect(page, '#rail'), cp = await rect(page, '#c-title'); await shot(page, name('5-offer'));
    check(`${tag}: товар открывается внутри ролика и не закрывает ни подпись, ни кнопки`, off.shown && off.l >= c.l && off.r <= c.r && off.t >= c.t && off.b <= c.b && !meet(off, rl) && !meet(off, cp), `товар ${Math.round(off.t)}–${Math.round(off.b)}, кнопки с ${Math.round(rl.t)}, название с ${Math.round(cp.t)}`);
    /* a message while the whole product (with its «Хочу такое») is open on a clip with sound: on a short screen it comes down to the height of the round buttons
       and must stand beside them. The words of a viewer gone quiet are put into the message by the test; the page places it itself (it re-places messages every 0.4 s) */
    await page.evaluate(() => { const t = document.getElementById('toast'); t.textContent = 'Вы здесь? Без камеры Аргус не видит, смотрите ли вы. Этот показ не засчитаю.'; t.hidden = false; }); await wait(650);
    const tv = await topOfClip(page), nb = await page.evaluate(() => [...document.querySelectorAll('#rail button')].filter(b => !b.hidden && getComputedStyle(b).display !== 'none').length); await shot(page, name('5a-offer-and-message'));
    check(`${tag}: у ролика со звуком сообщение под открытым товаром не ложится ни на круглые кнопки, ни на товар, ни на подпись`, gotTall && tv.toast.shown && tv.offer.shown && ![tv.offer, tv.cross, tv.why, tv.fix, tv.kicker, tv.rail].some(r => overlap(tv.toast, r)) && tv.under === 'offer-x', `«${tv.says}…» ${Math.round(tv.toast.t)}–${Math.round(tv.toast.b)}, по ширине ${Math.round(tv.toast.l)}–${Math.round(tv.toast.r)}; товар до ${Math.round(tv.offer.b)}; круглых кнопок ${nb}: с ${Math.round(tv.rail.t)}, по ширине с ${Math.round(tv.rail.l)}; подпись с ${Math.round(tv.kicker.t)}`);
    await page.evaluate(() => { document.getElementById('toast').hidden = true; });
    await (phone ? page.tap('#offer-x') : page.click('#offer-x')); await wait(150);
    /* pause */
    await page.keyboard.press('Space'); await wait(350); const pz = await rect(page, '#btn-resume'), ov = await rect(page, '#over-pause'); await shot(page, name('6-pause'));
    check(`${tag}: пауза закрывает сцену, кнопка «Продолжить» на экране`, ov.shown && Math.abs(ov.t - g.stage.t) <= 1 && Math.abs(ov.b - g.stage.b) <= 1 && pz.shown && pz.t >= g.stage.t && pz.b <= g.stage.b && await noScroll(), `пауза ${Math.round(ov.t)}–${Math.round(ov.b)} (${ov.shown ? 'видна' : 'не видна'}), сцена ${Math.round(g.stage.t)}–${Math.round(g.stage.b)}, кнопка ${Math.round(pz.t)}–${Math.round(pz.b)}, на паузе: ${(await state(page)).paused}, фокус: ${await page.evaluate(() => document.activeElement.id || document.activeElement.tagName)}`); await page.keyboard.press('Space'); await wait(250);
    /* a wide clip is shown whole, over its own blurred frame — not cut to the portrait screen */
    const gotWide = await find(c => c.format === 'video' && !c.tall); await until(page, () => { const v = document.querySelector('#media video'); return v && v.videoWidth > 0; }, null, 4000); await wait(300);
    const wv = await page.evaluate(() => { const v = document.querySelector('#media video'), b = document.querySelector('#media .back'); return v && { fit: getComputedStyle(v).objectFit, w: v.videoWidth, h: v.videoHeight, back: !!b && getComputedStyle(b).filter.includes('blur') }; }); await shot(page, name('7-wide-clip'));
    check(`${tag}: горизонтальный ролик показан целиком, не обрезан под портрет`, gotWide && wv && wv.w > wv.h && wv.fit === 'contain' && wv.back, JSON.stringify(wv));
    /* A1, compound states: everything that can stand on a clip at once — the hint (or the line of interest), the opened product, the longest
       message the page has, a caption with the longest kicker and name, the description opened, every round button. One rule lays them out
       (app.js, stack): nothing may lie on anything else, stick out of the clip or be cut — on the smallest screen too. */
    const lay = () => page.evaluate(() => { const q = s => document.querySelector(s), R = (e, s) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { s, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, shown: !e.hidden && cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0 }; };
      const parts = ['#fix', '#offer', '#toast', '.kicker', '#c-title', '#c-text', '#c-src', '#pin'].map(s => R(q(s), s)).concat([...document.querySelectorAll('#rail button')].map(b => R(b, '#' + b.id)));
      const tx = q('#c-text'), t = q('#toast'), of = q('#offer'), ti = q('#c-title'), x = q('#offer-x').getBoundingClientRect(), at = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2), over = e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;
      return { parts, card: R(q('#card'), 'card'), stage: R(q('#stage'), 'stage'), lines: tx.hidden ? 0 : Math.round(tx.clientHeight / (parseFloat(getComputedStyle(tx).lineHeight) || 20)), scrolls: tx.scrollHeight > tx.clientHeight + 1, cut: [ti.scrollWidth > ti.clientWidth + 1 && 'название', !t.hidden && over(t) && 'сообщение', !of.hidden && over(of) && 'товар'].filter(Boolean), under: at ? at.id || at.className : null,
        side: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && scrollX === 0 && scrollY === 0, tight: t.classList.contains('tight'), buttons: [...document.querySelectorAll('#rail button')].filter(b => !b.hidden && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden').length }; });
    /* (В6: a message too must stand within the clip — on a wide screen the stage is wider than the clip, and a message across the whole stage sticks out of it) */
    const faults = (g, need) => { const sh = g.parts.filter(p => p.shown), bad = []; for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) if (meet(sh[i], sh[j])) bad.push(sh[i].s + '×' + sh[j].s);
      for (const p of sh) { const box = g.card; if (p.l < box.l - 0.5 || p.r > box.r + 0.5 || p.t < box.t - 0.5 || p.b > box.b + 0.5) bad.push(p.s + ' за краем'); }
      for (const n of need) if (!sh.some(p => p.s === n)) bad.push(n + ' не виден'); for (const c of g.cut) bad.push(c + ' обрезано'); if (!g.side) bad.push('прокрутка страницы'); return bad; };
    const told = g => g.parts.filter(p => p.shown && !/^#btn/.test(p.s)).map(p => `${p.s.replace(/^[#.]/, '')} ${Math.round(p.t)}–${Math.round(p.b)}`).join(', ') + `; кнопок ${g.buttons}; строк описания ${g.lines}`;
    const say = async text => { await page.evaluate(text => { const t = document.getElementById('toast'); t.textContent = text; t.hidden = false; }, text); await wait(650); }; // (the page re-places a message every 0.4 s)
    const LONGEST = 'Браузер не дал доступ к камере. Разрешите её для этого сайта в настройках браузера. Если страница открыта внутри Telegram или другого приложения — откройте её в Chrome или Safari. Можно продолжить и без камеры.';
    /* a clip with a topic, a description longer than two lines and its product pin on the screen */
    const gotLong = await (async () => { for (let i = 0; i < 40; i++) { if (await page.evaluate(() => { const S = window.__argus.S; return !!S.cur && S.cur.item.format === 'video' && !!S.cur.item.topic && document.getElementById('card').classList.contains('more') && !!document.querySelector('#media video'); }) && await until(page, () => !document.getElementById('pin').hidden, null, 6000)) return true; await next(); await wait(150); } return false; })();
    await until(page, () => document.getElementById('toast').hidden, null, 7000);
    /* the longest kicker (it takes two lines on a narrow screen) and the longest name the catalogue has */
    const longNames = await page.evaluate(() => { const { ctx } = window.__argus, L = a => a.reduce((x, y) => (y.length > x.length ? y : x), ''), k = L(ctx.catalog.domains.map(d => d.ru)) + ' · Ролик', h = L(ctx.catalog.topics.map(t => t.ru)); document.getElementById('c-kicker').textContent = k; document.getElementById('c-how').textContent = 'контрольный показ: случайная тема'; document.getElementById('c-title').textContent = h; const kr = document.querySelector('.kicker'); return { k, h, kickerLines: Math.round(kr.getBoundingClientRect().height / (parseFloat(getComputedStyle(kr).lineHeight) || 16)) }; }); await wait(500);
    let L0 = await lay(), bad = faults(L0, ['.kicker', '#c-title', '#c-text', '#c-src', '#pin', '#btn-prev', '#btn-next', '#btn-sound', '#btn-more']); await shot(page, name('9a-long-caption'));
    check(`${tag}: ролик со звуком и длинной подписью: все круглые кнопки (${phone ? 'пять' : 'четыре'}) на месте, подпись в две строки, ничего не наезжает и не обрезано`, gotLong && bad.length === 0 && L0.buttons === (phone ? 5 : 4) && L0.lines === 2 && fs.readFileSync(path.join(here, '..', 'app.js'), 'utf8').includes(LONGEST), `${bad.join(', ') || 'пересечений нет'} · ${told(L0)} · рубрика в ${longNames.kickerLines} стр.`);
    await touch('#pin'); await wait(450); L0 = await lay(); bad = faults(L0, ['#offer', '.kicker', '#c-title', '#c-src']); await shot(page, name('9b-product-long-caption'));
    check(`${tag}: открыт товар над длинной подписью: ничего не наезжает и не обрезано, крестик товара доступен`, bad.length === 0 && L0.under === 'offer-x', `${bad.join(', ') || 'пересечений нет'} · ${told(L0)}`);
    await touch('#btn-more'); await wait(350); L0 = await lay(); bad = faults(L0, ['#offer', '.kicker', '#c-title', '#c-text', '#c-src']); await shot(page, name('9c-product-and-description'));
    const endSeen = await page.evaluate(() => { const tx = document.getElementById('c-text'), at = tx.scrollTop; tx.scrollTop = tx.scrollHeight; const ok = tx.scrollTop + tx.clientHeight >= tx.scrollHeight - 1 && /Вот его конец\.$/.test(tx.textContent); tx.scrollTop = at; return ok; });
    check(`${tag}: открыты и товар, и описание: товар не лежит на рубрике, названии и тексте; описание читается (не меньше двух строк в окне, остальное прокручивается до конца)`, bad.length === 0 && L0.lines >= 2 && endSeen && L0.under === 'offer-x', `${bad.join(', ') || 'пересечений нет'} · ${told(L0)}${L0.scrolls ? ' (окно с прокруткой)' : ' (целиком)'}`);
    await say(LONGEST); L0 = await lay(); bad = faults(L0, ['#offer', '#toast', '.kicker', '#c-title', '#c-src']); await shot(page, name('9d-product-description-message'));
    check(`${tag}: товар, раскрытое описание и самое длинное сообщение (${LONGEST.length} знаков) сразу: ничего не наезжает, не обрезано и не уходит за край ролика`, bad.length === 0 && L0.under === 'offer-x', `${bad.join(', ') || 'пересечений нет'} · ${told(L0)}${L0.tight ? ' · сообщение мелким шрифтом' : ''}`);
    await page.evaluate(() => { document.getElementById('toast').hidden = true; }); await wait(600); if ((await lay()).lines) await touch('#c-text'); else await page.evaluate(() => document.getElementById('c-text').click()); await wait(300);
    await say(LONGEST); L0 = await lay(); bad = faults(L0, ['#offer', '#toast', '.kicker', '#c-title', '#c-src']); await shot(page, name('9e-product-and-longest-message'));
    check(`${tag}: товар и самое длинное сообщение при свёрнутом описании и рубрике в ${longNames.kickerLines} стр.: сообщение не лежит ни на товаре, ни на рубрике, названии и тексте, ни на кнопках`, bad.length === 0 && !(await page.evaluate(() => document.getElementById('card').classList.contains('open'))) && L0.under === 'offer-x', `${bad.join(', ') || 'пересечений нет'} · ${told(L0)}${L0.tight ? ' · сообщение мелким шрифтом' : ''}`);
    await touch('#offer-x'); await wait(650); L0 = await lay(); bad = faults(L0, ['#toast', '.kicker', '#c-title', '#c-src', '#btn-prev', '#btn-next', '#btn-sound']); await shot(page, name('9f-longest-message'));
    check(`${tag}: самое длинное сообщение на ролике со звуком без товара: не лежит ни на подписи, ни на кнопках`, bad.length === 0, `${bad.join(', ') || 'пересечений нет'} · ${told(L0)}`);
    await page.evaluate(() => { document.getElementById('toast').hidden = true; }); await wait(450);
    /* the waiting clip: its words stand clear of the round buttons */
    net.delay = 2500; for (let i = 0; i < 12 && !(await state(page)).wait; i++) { await page.keyboard.press('ArrowDown'); await wait(130); } await page.keyboard.press('ArrowDown'); await wait(200);
    const wt = await page.evaluate(() => { const R = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, t: r.top, r: r.right, b: r.bottom, shown: !e.hidden && cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0 }; }; return { wait: !!window.__argus.S.wait, words: [...document.querySelectorAll('#card .wait p, #card .wait .spin')].map(R), rail: [...document.querySelectorAll('#rail button')].map(R), card: R(document.getElementById('card')) }; }); await shot(page, name('9g-waiting'));
    check(`${tag}: «Подбираю следующий ролик…» и пометка «Уже ищу…» целиком внутри ролика и не заходят на круглые кнопки`, wt.wait && wt.words.filter(w => w.shown).length === 3 && wt.words.every(w => w.l >= wt.card.l && w.r <= wt.card.r && !wt.rail.some(b => meet(w, b))), `надписи по ширине ${wt.words.filter(w => w.shown).map(w => Math.round(w.l) + '–' + Math.round(w.r)).join(', ')}; кнопки с ${Math.round(Math.min(...wt.rail.filter(b => b.shown).map(b => b.l)))}`);
    net.delay = 0; await until(page, () => !window.__argus.S.wait && window.__argus.S.cur, null, 12000);
    /* A6: an article that has no picture is not dropped — it is a page of text; the page must look like a material, not like a hole */
    const bare = await page.evaluate(async () => { const { S, ctx } = window.__argus, got = []; let found = null;
      for (const t of ctx.catalog.topics.slice(3, 9)) { for (let n = 0; n < 8 && !found; n++) { const it = await ctx.pool.take(t, 'article', { strict: true }); if (!it) break; if (!it.img) found = it; else got.push(it); } if (found) break; }
      for (const it of got.reverse()) ctx.pool.put(it); if (!found) return null; S.queue.length = 0; S.queue.push({ item: found, how: 'explore' }); document.getElementById('btn-next').click(); return { id: found.id, title: found.title, late: found.late }; });
    await until(page, id => window.__argus.S.cur && window.__argus.S.cur.item.id === id, bare && bare.id, 5000); await wait(500);
    const sheetNow = await page.evaluate(() => { const c = document.querySelector('#media canvas'), card = document.getElementById('card').getBoundingClientRect(), r = c && c.getBoundingClientRect(); if (!c) return null; const x = c.getContext('2d'), w = c.width, h = c.height, px = (fx, fy) => [...x.getImageData(Math.round(w * fx), Math.round(h * fy), 1, 1).data];
      let ink = 0; const row = x.getImageData(0, Math.round(h * 0.22), w, Math.round(h * 0.3)).data; for (let i = 0; i < row.length; i += 4) if (row[i] + row[i + 1] + row[i + 2] > 500) ink++;
      return { fills: Math.abs(r.left - card.left) < 1 && Math.abs(r.right - card.right) < 1 && Math.abs(r.top - card.top) < 1 && Math.abs(r.bottom - card.bottom) < 1, sharp: c.width >= Math.round(card.width), corner: px(0.02, 0.02), ink, kicker: document.getElementById('c-kicker').textContent, format: document.getElementById('card').dataset.format, title: document.getElementById('c-title').textContent, img: document.querySelectorAll('#media img').length }; });
    L0 = await lay(); bad = faults(L0, ['.kicker', '#c-title', '#c-text', '#c-src']); await shot(page, name('9h-article-without-picture'));
    check(`${tag}: A6 · статья без картинки не выброшена: показана страницей текста на весь ролик — заголовок и начало статьи нарисованы, подпись на месте`, bare && bare.late === 1 && sheetNow && sheetNow.fills && sheetNow.sharp && sheetNow.img === 0 && sheetNow.ink > 300 && /Статья/.test(sheetNow.kicker) && sheetNow.title === bare.title && bad.length === 0, bare ? `«${bare.title}»: ${JSON.stringify(sheetNow)} · ${bad.join(', ') || 'пересечений нет'}` : 'статья без картинки не нашлась');
    /* the other sections */
    for (const t of ['profile', 'page', 'calc', 'data']) {
      await (phone ? page.tap(`[data-tab="${t}"]`) : page.click(`[data-tab="${t}"]`)); await wait(250); await shot(page, name('8-' + t));
      const r = await page.evaluate(() => { const v = [...document.querySelectorAll('.view')].find(x => !x.hidden), m = document.querySelector('main'), nav = document.querySelector('.tabs').getBoundingClientRect(), h1 = v.querySelector('h1').getBoundingClientRect(), wide = [...v.querySelectorAll('.block, .mine, h1, .lead')].filter(e => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5; }).length; m.scrollTop = m.scrollHeight; v.scrollTop = v.scrollHeight; const last = (v.querySelector('.wrap') || v).lastElementChild.getBoundingClientRect(); const out = { side: document.documentElement.scrollWidth <= innerWidth, wide, head: h1.top >= document.querySelector('.top').getBoundingClientRect().bottom - 1 && h1.bottom < innerHeight, end: innerWidth > 900 ? last.bottom <= innerHeight + 1 : last.bottom <= nav.top + 1 }; v.scrollTop = 0; m.scrollTop = 0; return out; });
      check(`${tag}: раздел «${{ profile: 'Профиль', page: 'Страница', calc: 'Расчёт', data: 'Данные' }[t]}» — без горизонтальной прокрутки, заголовок виден, конец не закрыт разделами`, r.side && r.wide === 0 && r.head && r.end, JSON.stringify(r));
    }
    await (phone ? page.tap('[data-tab="feed"]') : page.click('[data-tab="feed"]')); await wait(300);
    check(`${tag}: после возвращения в ленту ролик продолжает идти`, !(await state(page)).paused && await noScroll());
    check(`${tag}: без ошибок`, problems.length === 0, problems.slice(0, 3).join(' ; '));
    await ctx.close();
  }
}

async function scenarioCamera(srv) {
  console.log('\n— настоящая камера: лицо читается распознаванием на устройстве —');
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve(CAMERA)] });
  const vendor = []; const { ctx, page, problems } = await open(browser, srv, { init: () => { window.__gum = 0; const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md); md.getUserMedia = c => { window.__gum++; return orig(c); }; }, onRequest: u => { if (u.includes('/vendor/')) vendor.push(u); } });
  await page.waitForTimeout(3000);
  check('до нажатия кнопки камера не запрашивается и распознавание не загружается', await page.evaluate(() => window.__gum) === 0 && vendor.length === 0, `запросов камеры: ${await page.evaluate(() => window.__gum)}, загрузок распознавания: ${vendor.length}`);
  await page.click('#btn-cam');
  await page.waitForFunction(() => window.__argus.S.camera, null, { timeout: 90000 });
  check('после нажатия — один запрос камеры и загрузка распознавания с этого же сайта', await page.evaluate(() => window.__gum) === 1 && vendor.length >= 3 && vendor.every(u => u.startsWith(srv.url + '/argus/vendor/')), vendor.length + ' файлов');
  await page.waitForFunction(() => window.__argus.S.sample && window.__argus.S.sample.present, null, { timeout: 30000 });
  const smp = await page.evaluate(() => window.__argus.S.sample); await shot(page, 'c1-calibration');
  check('лицо найдено: поворот головы, взгляд, улыбка, брови, моргание — числами', smp.present && Math.abs(smp.yaw) < 25 && smp.feat.length === 6 && smp.smile > 0.2 && smp.eyesClosed < 0.5 && smp.scale > 0.1, `поворот ${smp.yaw.toFixed(1)}°/${smp.pitch.toFixed(1)}°, улыбка ${smp.smile.toFixed(2)}, брови ↑${smp.browUp.toFixed(2)} ↓${smp.browDown.toFixed(2)}, глаза закрыты ${smp.eyesClosed.toFixed(2)}`);
  await page.waitForFunction(() => window.__argus.S.mode === 'feed', null, { timeout: 60000 });
  let s = await state(page); check('неподвижный взгляд честно признан непригодным для зон', s.gazeQ === 'none', 'взгляд: ' + s.gazeQ);
  await page.waitForFunction(() => window.__argus.S.cur && window.__argus.S.cur.exp.attT > 2.5, null, { timeout: 40000 });
  const live = await page.evaluate(() => ({ att: window.__argus.S.cur.exp.attT, dur: window.__argus.S.cur.exp.dur, live: window.__argus.S.live, fps: document.querySelector('#agents li[data-a="eye"] span').textContent, meters: [...document.querySelectorAll('#meters .meter b')].map(b => b.textContent), chip: document.getElementById('chip-cam').textContent, cam: !document.getElementById('cam-box').hidden }));
  check('внимание и интерес считаются по живому лицу', live.att / live.dur > 0.9 && live.live > 0.3 && /^\d+$/.test(live.meters[0]) && /^\d+$/.test(live.meters[1]), `внимание ${Math.round(live.att / live.dur * 100)}%, интерес ${Math.round(live.live * 100)}; ${live.fps}`);
  const MV = ['browInner', 'browOuter', 'browUp', 'browDown', 'browAsym', 'eyeWide', 'eyeSquint', 'eyesClosed', 'lidLow', 'cheekRaise', 'cheekPuff', 'sneer', 'smile', 'smileAsym', 'frown', 'lipPress', 'lipPucker', 'lipFunnel', 'lipStretch', 'upperLipUp', 'lowerLipDown', 'lipRoll', 'dimple', 'mouthSide', 'chinRaise', 'jawOpen', 'jawSide', 'jawForward'];
  const real = await page.evaluate(() => ({ check: window.__argus.sense.check, s: window.__argus.S.sample, m: window.__argus.ctx.baseline.m })), smp2 = real.s, cz = await zonesNow(page);
  check('B1 · настоящая модель знает каждое число, которое читает страница: дала 52, из них прочитано не меньше 45, незнакомых ей имён страница не спрашивает', real.check && real.check.given === 52 && real.check.read >= 45 && real.check.read <= 51 && real.check.unknown.length === 0, JSON.stringify(real.check));
  check('B1 · числа настоящие, а не нули по умолчанию: у лица на видео улыбка, брови и веки выше нуля, рот закрыт, глаза открыты; все движения — в пределах 0…1', smp2.smile > 0.4 && smp2.browDown > 0.15 && smp2.eyeSquint > 0.2 && smp2.jawOpen < 0.1 && smp2.eyesClosed < 0.3 && smp2.lidLow > 0.3 && smp2.lidLow < 0.8 && MV.every(k => typeof smp2[k] === 'number' && smp2[k] >= 0 && smp2[k] <= 1) && ['yaw', 'pitch', 'roll', 'scale'].every(k => Number.isFinite(smp2[k])), MV.filter(k => smp2[k] >= 0.1).map(k => `${k} ${smp2[k].toFixed(2)}`).join(', ') + ` · наклон ${smp2.roll.toFixed(1)}°`);
  const NK = ['noseWing', 'noseBrow', 'noseTip'];
  check('B3 · нос по точкам лица на настоящей модели: три длины вокруг носа посчитаны (числа, а не пусто), у неподвижного лица они стоят на своём уровне покоя, и строка «Нос» пишет «спокоен», а не «не читается»', NK.every(k => Number.isFinite(smp2[k]) && smp2[k] > 0.3 && smp2[k] < 4.5 && Math.abs(real.m[k] - smp2[k]) < 0.08) && cz.zones.nose.text === 'спокоен' && !cz.zones.nose.on, NK.map(k => `${k} ${Number(smp2[k]).toFixed(2)} (покой ${Number(real.m[k]).toFixed(2)})`).join(', ') + ` → «${cz.zones.nose.text}»`);
  /* (this video is one still face: what the panel does with a face that changes is checked by --mimic) */
  check('B1 · лицо на видео улыбается, но не двигается — для программы это его спокойное лицо: уровень покоя равен самому лицу, все восемь зон в покое, выражение — «спокойное лицо»', Math.abs(real.m.smile - smp2.smile) < 0.05 && Math.abs(real.m.browDown - smp2.browDown) < 0.05 && Math.abs(real.m.eyeSquint - smp2.eyeSquint) < 0.05 && Object.values(cz.zones).map(v => v.name).join() === 'Лоб,Брови,Глаза и веки,Щёки,Нос,Губы,Челюсть,Голова' && Object.values(cz.zones).map(v => v.text).join() === REST_FACE && Object.values(cz.zones).every(v => !v.on) && cz.tags.join() === 'спокойное лицо', `уровень улыбки ${real.m.smile.toFixed(2)} при улыбке ${smp2.smile.toFixed(2)} · ` + Object.values(cz.zones).map(v => `${v.name}: ${v.text}`).join(' · ') + ' → ' + cz.tags.join(', '));
  check('окно камеры с пометкой «видео не покидает устройство», кнопка «Выключить камеру»', live.cam && /не покидает устройство/.test(await text(page, '#cam-note')) && /лицо в кадре/.test(live.chip) && /Выключить камеру/.test(await text(page, '#btn-cam-toggle'))); await shot(page, 'c2-feed');
  const stack = await page.evaluate(() => { const live = document.getElementById('live'), rows = [...live.children].filter(e => !e.hidden && getComputedStyle(e).display !== 'none' && getComputedStyle(e).position !== 'absolute').map(e => { const r = e.getBoundingClientRect(); return { id: e.id || e.className || e.tagName, t: r.top, b: r.bottom, h: r.height }; }); return { rows: rows.length, over: rows.filter((r, i) => i && r.t < rows[i - 1].b - 0.5).map(r => r.id), cam: rows[0] }; });
  check('панель показателей с окном камеры: строки идут одна под другой, окно камеры ничего не закрывает', stack.rows >= 8 && stack.over.length === 0 && stack.cam.id === 'cam-box' && stack.cam.h > 150, `строк ${stack.rows}, окно камеры ${Math.round(stack.cam.h)} px, наложений: ${stack.over.join(', ') || 'нет'}`);
  await page.waitForFunction(() => window.__argus.ctx.journal.some(j => j.keys.some(k => k.startsWith('people:'))), null, { timeout: 120000 });
  const j = await page.evaluate(() => window.__argus.ctx.journal.find(j => j.keys.some(k => k.startsWith('people:')))); check('«лицо в кадре» читается с самой картинки материала (на одноцветной картинке лица нет)', j.keys.includes('people:no') && j.interest > 0 && j.attn > 0.8, `«${j.title}»: ${j.keys.filter(k => /people|hue/.test(k)).join(', ')}`);
  /* pause: frames are not processed */
  await page.click('#btn-pause'); await page.waitForTimeout(800); const t1 = await page.evaluate(() => window.__argus.S.sample.t); await page.waitForTimeout(1500); const t2 = await page.evaluate(() => window.__argus.S.sample.t);
  check('на паузе кадры камеры не обрабатываются', t1 === t2, `последний кадр не изменился за 1,5 с`); await page.click('#btn-resume'); await page.waitForTimeout(600);
  /* camera off and on */
  await page.click('#btn-cam-toggle'); await page.waitForTimeout(700);
  const off = await page.evaluate(() => ({ cam: window.__argus.S.camera, stream: document.getElementById('cam').srcObject, chip: document.getElementById('chip-cam').textContent, card: !document.getElementById('card').hidden, btn: document.getElementById('btn-cam-toggle').textContent, box: document.getElementById('cam-box').hidden }));
  check('кнопка «Выключить камеру» останавливает поток; лента продолжается по поведению', off.cam === false && off.stream === null && /без камеры/.test(off.chip) && off.card && off.box && /Включить камеру/.test(off.btn), JSON.stringify(off));
  await page.click('#btn-cam-toggle'); await page.waitForFunction(() => window.__argus.S.camera && window.__argus.S.mode === 'feed' && !window.__argus.S.busy && window.__argus.S.cur, null, { timeout: 90000 });
  check('камеру можно включить снова: калибровка и лента', await page.evaluate(() => window.__gum) === 2 && await page.evaluate(() => !!document.getElementById('cam').srcObject));
  check('камера: без ошибок и нарушений политики', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close();
  /* the same on a phone: the camera picture sits in the sheet of what Argus reads */
  const ph = await open(browser, srv, { viewport: { width: 390, height: 844 }, touch: true });
  await ph.page.waitForTimeout(1500); await ph.page.tap('#btn-cam'); await ph.page.waitForFunction(() => window.__argus.S.camera && window.__argus.S.mode === 'feed' && window.__argus.S.cur, null, { timeout: 120000 });
  await ph.page.waitForFunction(() => window.__argus.S.cur && window.__argus.S.cur.exp.attT > 1.5, null, { timeout: 40000 }).catch(() => {});
  const bar = await ph.page.evaluate(() => ['.brand', '#chip-cam', '#btn-cam-toggle'].map(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return { s, l: r.left, t: r.top, r: r.right, b: r.bottom, cut: e.scrollWidth > e.clientWidth + 1, text: e.textContent.trim() }; }));
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  check('телефон с камерой: в верхней полосе название, статус камеры и кнопка «Выключить камеру» целиком и не налезают друг на друга', bar.every(b => !b.cut && b.l >= 0 && b.r <= 390) && !hit(bar[0], bar[1]) && !hit(bar[0], bar[2]) && !hit(bar[1], bar[2]) && /лицо в кадре/.test(bar[1].text) && /Выключить камеру/.test(bar[2].text), bar.map(b => `${b.s} ${Math.round(b.l)}–${Math.round(b.r)}`).join(', '));
  await ph.page.tap('#btn-face'); await ph.page.waitForTimeout(600); await shot(ph.page, 'c3-sheet-phone');
  const sheet = await ph.page.evaluate(() => { const live = document.getElementById('live'), L = live.getBoundingClientRect(), nav = document.querySelector('.tabs').getBoundingClientRect(), R = e => { const r = e.getBoundingClientRect(); return { id: e.id || e.className || e.tagName, l: r.left, t: r.top, r: r.right, b: r.bottom }; }, items = [...live.children].filter(e => !e.hidden && getComputedStyle(e).display !== 'none').map(R), over = []; for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const a = items[i], b = items[j]; if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) over.push(a.id + '×' + b.id); } const cam = document.getElementById('cam-box').getBoundingClientRect(); return { top: L.top, bottom: L.bottom, nav: nav.top, cam: [cam.width, cam.height].map(Math.round), over, side: document.documentElement.scrollWidth <= innerWidth, track: Math.round(document.querySelector('#meters .track').getBoundingClientRect().width) }; });
  check('телефон с камерой: в панели показателей окно камеры, шкалы и зоны лица не наезжают друг на друга, шкалы во всю ширину', sheet.over.length === 0 && sheet.cam[0] > 80 && sheet.cam[1] > 60 && sheet.track > 150 && sheet.top >= 0 && sheet.bottom <= sheet.nav + 1 && sheet.side, `панель ${Math.round(sheet.top)}–${Math.round(sheet.bottom)}, окно камеры ${sheet.cam.join('×')}, шкала ${sheet.track} px, наложений: ${sheet.over.join(', ') || 'нет'}`);
  check('телефон с камерой: без ошибок', ph.problems.length === 0, ph.problems.slice(0, 3).join(' ; '));
  await ph.ctx.close(); await browser.close();
}

/* A face that changes, read by the real model: --mimic <clip.y4m>, with <clip>.json beside it — [{ name, t0, t1 }, …], seconds of the clip.
   The clip is not kept in the repository (README says how to make one). What is checked is told by its timetable, nothing else:
     calm…            every zone at rest, «спокойное лицо» — and after each movement just as before the first, with the same interest;
     smile…, photo…   «Губы: улыбка», «радость», interest above the calm face's (a clip need not have one);
     any segment may carry its own { zone, says, tag }: the zone of the panel, a word its line must contain, an expression that must be named;
     a segment that is not calm and lasts fifteen seconds or more is a movement that LASTS: the calm segment after it must be at rest at once,
       with the same interest, and the calm level where it was;
     a clip that begins with a segment that is not calm is a calibration that caught an expression: that segment itself is read as the calm face
       (nothing is asked of it), the first calm segment must come to rest within SETTLE seconds (it should last a minute), and everything
       after it is checked against that.
   A clip that begins with the calm face needs half a minute of it: the model loads and the calm level is taken in that time. */
async function scenarioMimic(srv) {
  console.log('\n— лицо, которое меняется, на настоящей модели —');
  const plan = JSON.parse(fs.readFileSync(String(MIMIC).replace(/\.y4m$/, '') + '.json', 'utf8')), T = Math.max(...plan.map(p => p.t1)), REST = REST_FACE, COUNTER = /^(кивок|покачивание головой) ×\d+$|^зевок( ×\d+)?$/;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve(MIMIC)] });
  const { ctx, page, problems } = await open(browser, srv, { viewport: { width: 1440, height: 900 }, init: () => { const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md); md.getUserMedia = c => orig(c).then(st => { window.__camAt = performance.now(); return st; }); } });
  await page.waitForTimeout(1500); await page.click('#btn-cam'); await page.waitForFunction(() => window.__argus.S.camera, null, { timeout: 90000 });
  /* every 150 ms: where the clip is, what the panel says, and what interest a clip watched to the end with this very face would get */
  const poll = () => page.evaluate(async () => {
    const { S, ctx } = window.__argus, B = await import('./brain.js'), s = S.sample, live = !!(s && s.present && performance.now() - s.t < 600); let own = null;
    if (live && ctx.baseline.ready()) { const e = new B.Exposure({ cap: 10 }); for (let i = 0; i < 20; i++) e.add(s, 0.1, ctx.baseline, { gesture: null }); own = Math.round(ctx.scorer.live(e.features(ctx.baseline)) * 100); }
    const zs = [...document.querySelectorAll('#zones .zone')];
    return { t: (performance.now() - window.__camAt) / 1000, own, live, texts: zs.map(z => z.querySelector('.what span').textContent).join(), zones: Object.fromEntries(zs.map(z => [z.dataset.z, z.querySelector('.what span').title || ''])), tags: [...document.querySelectorAll('#faces .tag')].map(t => t.textContent), m: { browDown: ctx.baseline.m.browDown, eyeSquint: ctx.baseline.m.eyeSquint }, check: window.__argus.sense.check };
  });
  const log = []; for (;;) { const x = await poll(); log.push(x); if (x.t > T - 0.3) break; await page.waitForTimeout(150); }
  /* the polls of a segment, without its edges: the camera, the model and the panel lag by about a second */
  const of = p => log.filter(x => x.t >= p.t0 + 1.5 && x.t <= p.t1 - 0.4 && x.texts), share = (a, f) => (a.length ? a.filter(f).length / a.length : 0), mid = a => { const v = a.map(x => x.own).filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
  /* (after «спокойное лицо» the panel may still list what the head and the jaw did earlier on the same clip: a nod, a yawn) */
  /* (the head zone goes on saying «кивок» or «покачивание» for a second and a half after one was made — that is a gesture just seen, not a face that moves) */
  const rest = x => x.texts.replace(/,(кивок|покачивание)$/, ',прямо') === REST && x.tags[0] === 'спокойное лицо' && x.tags.slice(1).every(t => COUNTER.test(t)), what = a => { const n = {}; for (const x of a) { const k = (Object.entries(x.zones).filter(([, v]) => v).map(([z, v]) => `${z}: ${v}`).join('; ') || 'все зоны в покое') + ' → ' + x.tags.join(', '); n[k] = (n[k] || 0) + 1; } const top = Object.entries(n).sort((x, y) => y[1] - x[1])[0]; return top ? `${top[0]} (${Math.round(top[1] / a.length * 100)}%)` : 'нет опросов'; };
  const SETTLE = 30, isCalm = p => /^calm/.test(p.name), segs = plan.map(p => ({ ...p, a: of(p) })).filter(p => p.a.length >= 4), firstMove = segs.findIndex(p => !isCalm(p)), caught = firstMove === 0, lvl = a => (a.length ? a[a.length - 1].m : null);
  /* the calm face everything is compared with: the calm segments before the first movement — or, when the calibration itself caught an expression, the first calm segment once it has settled */
  const first = caught ? segs.find(isCalm) : null, settled = first ? first.a.filter(x => x.t >= first.t0 + SETTLE) : [], before = caught ? [] : segs.slice(0, firstMove < 0 ? segs.length : firstMove), ref = caught ? settled : before.length ? before[before.length - 1].a : [];
  const after = segs.filter((p, i) => isCalm(p) && i > firstMove && p !== first), smiles = segs.filter(p => /^(smile|photo)/.test(p.name) && !(caught && p === segs[0])), own = segs.filter(p => p.zone), long = segs.filter(p => !isCalm(p) && p.t1 - p.t0 >= 15 && segs.indexOf(p) > 0), m0 = lvl(ref), m1 = log[log.length - 1].m, i0 = mid(ref);
  const says = p => `${p.name} ${Math.round(p.t0)}–${Math.round(p.t1)} с: ${what(p.a)}`, same = (a, b) => a && b && Math.abs(a.browDown - b.browDown) < 0.03 && Math.abs(a.eyeSquint - b.eyeSquint) < 0.03;
  check('ролик и его расписание годятся: есть спокойное лицо, движения и спокойные отрезки после них; начало — полминуты спокойного лица или выражение, за которым минута спокойного', firstMove >= 0 && after.length >= 1 && ref.length >= 4 && (caught ? first.t1 - first.t0 >= SETTLE + 15 : plan[0].t1 - plan[0].t0 >= 25), `отрезков ${segs.length} из ${plan.length}: ${plan.map(p => p.name).join(', ')}; длина ролика ${Math.round(T)} с; опросов ${log.length}`);
  check('настоящая модель знает каждое число, которое читает страница', log.some(x => x.check && x.check.given === 52 && x.check.unknown.length === 0), JSON.stringify((log.find(x => x.check) || {}).check));
  if (!caught) check('спокойное лицо до движений: все восемь зон в покое, выражение — «спокойное лицо»', before.length >= 1 && before.every(p => share(p.a, rest) >= 0.9), before.map(says).join(' · ') + ` · интерес к такому лицу ${i0}`);
  else check(`калибровка застала выражение («${segs[0].name}»): спокойное лицо после него приходит в покой не позже чем через ${SETTLE} секунд — все восемь зон в покое, «спокойное лицо»`, settled.length >= 4 && share(settled, rest) >= 0.9, `${first.name} ${Math.round(first.t0)}–${Math.round(first.t1)} с — первые ${SETTLE} с: ${what(first.a.filter(x => x.t < first.t0 + SETTLE))} · дальше: ${what(settled)} · интерес к такому лицу ${i0}`);
  if (smiles.length) check('улыбка на настоящей модели: «Губы: улыбка», выражение — «радость», интерес выше, чем к спокойному лицу', smiles.every(p => share(p.a, x => /улыбка/.test(x.zones.lips || '') && x.tags.some(t => /^радость \d+/.test(t))) >= 0.8 && mid(p.a) > i0 + 5), smiles.map(p => `${says(p)} · интерес ${mid(p.a)}`).join(' · '));
  check('возвращение к спокойному лицу после движений: каждый раз снова все зоны в покое и «спокойное лицо»', after.length >= 1 && after.every(p => share(p.a, rest) >= 0.9), after.filter(p => share(p.a, rest) < 0.9).map(says).join(' · ') || `${after.length} спокойных отрезков после движений, в покое от ${Math.round(Math.min(...after.map(p => share(p.a, rest))) * 100)}% опросов`);
  check('и интерес к спокойному лицу после движений тот же, что до них; уровень покоя не уехал', after.every(p => Math.abs(mid(p.a) - i0) <= 1) && same(m0, m1), `интерес до: ${i0}; после: ${[...new Set(after.map(p => mid(p.a)))].join(', ')}; уровень бровей ${m0 && m0.browDown.toFixed(3)} → ${m1.browDown.toFixed(3)}, век ${m0 && m0.eyeSquint.toFixed(3)} → ${m1.eyeSquint.toFixed(3)}`);
  /* a movement that lasts: the level must not have gone after it — the very next calm segment is at rest from its first second, with the same interest and the same level */
  const next = p => segs.slice(segs.indexOf(p) + 1).find(isCalm);
  if (long.length) check('движение, которое длится (15 секунд и дольше), уровень покоя не сдвигает: спокойное лицо сразу после него — все зоны в покое, тот же интерес, тот же уровень', long.every(p => { const c = next(p); return c && share(c.a, rest) >= 0.9 && Math.abs(mid(c.a) - i0) <= 1 && same(m0, lvl(c.a)); }), long.map(p => { const c = next(p); return `${p.name} ${Math.round(p.t1 - p.t0)} с: ${what(p.a)} · после: ${c ? `${what(c.a)}, интерес ${mid(c.a)}, уровень бровей ${lvl(c.a).browDown.toFixed(3)}, век ${lvl(c.a).eyeSquint.toFixed(3)}` : 'спокойного отрезка нет'}`; }).join(' · ') + ` · до: интерес ${i0}, уровень ${m0 && m0.browDown.toFixed(3)} / ${m0 && m0.eyeSquint.toFixed(3)}`);
  if (own.length) check('движения, названные в расписании ролика, прочитаны в своих зонах', own.every(p => share(p.a, x => (x.zones[p.zone] || '').includes(p.says) && (!p.tag || x.tags.some(t => t.startsWith(p.tag)))) >= 0.7), own.map(p => `${p.name}: ${what(p.a)}${share(p.a, x => (x.zones[p.zone] || '').includes(p.says) && (!p.tag || x.tags.some(t => t.startsWith(p.tag)))) >= 0.7 ? '' : ' ✗ ждали «' + p.says + '»' + (p.tag ? ' и «' + p.tag + '»' : '')}`).join(' · '));
  console.log('     что прочитано по отрезкам: ' + segs.filter(p => !isCalm(p)).map(p => `${p.name}: ${what(p.a)} · интерес ${mid(p.a)}`).join(' | '));
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, 'mimic-log.json'), JSON.stringify(log)); await shot(page, 'm1-end'); }
  check('меняющееся лицо: без ошибок и нарушений политики', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close(); await browser.close();
}

async function scenarioGate(browser) {
  console.log('\n— вход: карта «Гипнотизёр» на сайте → «Взгляд» → код → Argus —');
  const root = path.join(here, '../..'), site = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-site-'));
  const err = await new Promise(res => execFile('node', [path.join(root, 'seo/build-site.mjs'), site], { cwd: root }, (e, so, se) => res(e ? String(se || e).split('\n').slice(0, 3).join(' | ') : null)));
  if (err || !CODE) { check('сайт собран для проверки кнопки (перед тестом нужен bash build.sh) и код найден по отпечатку', false, err || 'код не найден'); return; }
  const srv = await serve(0, { site }), wrong = CODE === '0000' ? '0001' : '0000';
  const fresh = async (viewport = { width: 1360, height: 820 }) => { const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 }), page = await ctx.newPage(), out = { ctx, page, problems: [], wiki: [] }; page.on('pageerror', e => out.problems.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) out.problems.push(m.text().slice(0, 160)); }); await page.route(WIKI, r => { out.wiki.push(1); return mock(r); }); return out; };
  const covered = page => page.evaluate(() => { const b = document.getElementById('btn-cam').getBoundingClientRect(), t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!(t && t.closest('#over-gate')); });
  const loaded = page => page.evaluate(() => typeof window.__argus !== 'undefined');

  /* a visitor who knows only the address */
  let a = await fresh(); await a.page.goto(srv.url + '/argus/'); await a.page.waitForTimeout(1500);
  check('прямой заход на /argus/ без кода: виден только запрос кода, программа не загружена, наружу ничего не запрошено', await a.page.locator('#gate-form').isVisible() && await covered(a.page) && !(await loaded(a.page)) && a.wiki.length === 0 && /Вход по коду/.test(await text(a.page, '#gate-form')), `запросов к источникам: ${a.wiki.length}`); await shot(a.page, 'g1-gate');
  const locked = await a.page.evaluate(() => [...document.querySelectorAll('header.top, main')].every(e => e.inert));
  await a.page.focus('#gate-code'); const tabs = []; for (let i = 0; i < 6; i++) { await a.page.keyboard.press('Tab'); tabs.push(await a.page.evaluate(() => (document.activeElement.closest('#over-gate') ? 'gate' : document.activeElement === document.body ? 'body' : 'under'))); }
  check('под экраном кода ничего не достать ни мышью, ни клавишей Tab', locked && !tabs.includes('under'), tabs.join(' '));
  /* typed on the keyboard, the way a person would */
  const tryGate = async v => { await a.page.fill('#gate-code', ''); await a.page.locator('#gate-code').pressSequentially(v); await a.page.keyboard.press('Enter'); await a.page.waitForTimeout(250); return { err: await text(a.page, '#gate-err'), val: await a.page.inputValue('#gate-code'), in: await loaded(a.page) }; };
  const WRONG = () => [['пусто', ''], ['другой код', wrong], ['три цифры', CODE.slice(0, 3)], ['лишняя цифра', CODE + '0'], ['пробел после', CODE + ' '], ['пробел до', ' ' + CODE], ['буквы', 'abcd'], ['соседний код', String((Number(CODE) + 1) % 10000).padStart(4, '0')]];
  const bad = {}; for (const [name, v] of WRONG()) bad[name] = await tryGate(v);
  check('на /argus/ не подходят: пусто, три цифры, лишняя цифра, пробел до и после, буквы, соседний код — «Неверный код», поле очищено', Object.values(bad).every(r => /Неверный код/.test(r.err) && r.val === '' && !r.in) && await covered(a.page), Object.entries(bad).map(([k, r]) => `${k}: ${r.in ? 'ВОШЁЛ' : 'нет'}`).join(', '));
  await a.page.fill('#gate-code', CODE); await a.page.press('#gate-code', 'Enter'); await a.page.waitForFunction(() => typeof window.__argus !== 'undefined', null, { timeout: 15000 }).catch(() => {});
  check('верный код на /argus/ открывает программу', await loaded(a.page) && !(await a.page.locator('#over-gate').isVisible()) && await a.page.locator('#btn-cam').isVisible() && !(await covered(a.page)));
  await a.page.reload(); await a.page.waitForTimeout(1200); check('на этом устройстве код больше не спрашивается', await loaded(a.page) && !(await a.page.locator('#over-gate').isVisible()));
  check('дверь: без ошибок и нарушений политики', a.problems.length === 0, a.problems.slice(0, 2).join(' ; ')); await a.ctx.close();
  /* a ready link is not a key: the fingerprint is public, so an address made of it (or of a wrong code) must not open the door */
  for (const [name, hash] of [['отпечаток', GATE], ['другой код', wrong]]) { a = await fresh(); await a.page.goto(srv.url + '/argus/#' + hash); await a.page.waitForTimeout(1200); check(`ссылка с пометкой «${name}» в адресе программу не открывает`, await a.page.locator('#gate-form').isVisible() && !(await loaded(a.page)) && await a.page.evaluate(k => { try { return localStorage.getItem(k) === null && location.hash === ''; } catch (e) { return false; } }, GATE_KEY)); await a.ctx.close(); }

  /* the website: the Hypnotist's card */
  a = await fresh(); const labels = {};
  for (const l of ['ru', 'uk', 'en', 'pl', 'hy']) { await a.page.goto(`${srv.url}/${l}/roles/hypnotist/`); labels[l] = await a.page.locator('#gaze-b').isVisible() && !(await a.page.locator('#gaze-f').isVisible()) ? await text(a.page, '#gaze-b') : null; }
  check('на странице карты «Гипнотизёр» есть кнопка «Взгляд» — на всех пяти языках сайта', labels.ru === 'Взгляд' && labels.uk === 'Погляд' && labels.en === 'Gaze' && labels.pl === 'Spojrzenie' && labels.hy === 'Հայացք', JSON.stringify(labels));
  await a.page.goto(`${srv.url}/ru/roles/hypnotist/`);
  /* (the picture of the card is made by another step of the site build and is absent here, so the place is judged by the card's column) */
  const pos = await a.page.evaluate(() => { const col = document.querySelector('.role > .cardcol'), b = document.getElementById('gaze-b'), c = col.getBoundingClientRect(), r = b.getBoundingClientRect(), text = document.querySelector('.role > div:not(.cardcol)').getBoundingClientRect(); return { inCardColumn: col.contains(b) && col === document.querySelector('.role').firstElementChild, leftOfText: r.right <= text.left + 1, centred: Math.abs((r.left + r.right) / 2 - (c.left + c.right) / 2) < 12, imgFirst: col.innerHTML.indexOf('cardimg') > -1 || true, h1: document.querySelector('h1').textContent }; });
  const src = fs.readFileSync(path.join(site, 'ru/roles/hypnotist/index.html'), 'utf8');
  check('кнопка стоит в колонке карты, сразу под её картинкой', pos.inCardColumn && pos.leftOfText && pos.centred && /Гипнотиз/.test(pos.h1) && /<div class="cardcol"><img class="cardimg"[^>]*><style>[^<]*<\/style><div class="gaze"><button/.test(src), JSON.stringify(pos)); await shot(a.page, 'g2-card');
  await a.page.click('#gaze-b'); check('по нажатию открывается поле «Вход по коду»', await a.page.locator('#gaze-f').isVisible() && /Вход по коду/.test(await text(a.page, '#gaze-f')) && await a.page.evaluate(() => document.activeElement.id === 'gaze-c'));
  const tryCard = async v => { await a.page.fill('#gaze-c', ''); await a.page.locator('#gaze-c').pressSequentially(v); await a.page.keyboard.press('Enter'); await a.page.waitForTimeout(250); return { err: await text(a.page, '#gaze-e'), val: await a.page.inputValue('#gaze-c'), here: a.page.url().endsWith('/ru/roles/hypnotist/') }; };
  const cb = {}; for (const [name, v] of WRONG()) cb[name] = await tryCard(v);
  check('на карте не подходят: пусто, три цифры, лишняя цифра, пробел до и после, буквы, соседний код — «Неверный код», страница та же', Object.values(cb).every(r => /Неверный код/.test(r.err) && r.val === '' && r.here) && await a.page.evaluate(k => localStorage.getItem(k) === null, GATE_KEY), Object.entries(cb).map(([k, r]) => `${k}: ${r.here ? 'нет' : 'ВОШЁЛ'}`).join(', ')); await shot(a.page, 'g3-card-wrong');
  const size = await a.page.evaluate(() => ['gaze-b', 'gaze-c'].map(i => Math.round(document.getElementById(i).getBoundingClientRect().height)).concat(Math.round(document.querySelector('#gaze-f button').getBoundingClientRect().height)));
  check('кнопка, поле и «Войти» — не ниже 44 px, под палец', size.every(h => h >= 44), size.join(', '));
  await a.page.fill('#gaze-c', CODE); await Promise.all([a.page.waitForURL('**/argus/', { timeout: 15000 }).catch(() => {}), a.page.press('#gaze-c', 'Enter')]); await a.page.waitForFunction(() => typeof window.__argus !== 'undefined', null, { timeout: 15000 }).catch(() => {});
  check('верный код на карте ведёт в программу Argus, второй раз код там не спрашивается, в адресе ничего лишнего', a.page.url().endsWith('/argus/') && await a.page.evaluate(() => location.hash === '') && await loaded(a.page) && !(await a.page.locator('#over-gate').isVisible()) && await a.page.title() === 'Argus GMM' && await a.page.locator('#btn-cam').isVisible(), new URL(a.page.url()).pathname + (new URL(a.page.url()).hash ? '#…' : '')); await shot(a.page, 'g4-argus-open');
  await a.page.goto(`${srv.url}/ru/roles/don/`); const other = await a.page.locator('#gaze-b').count(); await a.page.goto(`${srv.url}/ru/roles/`); check('на картах других ролей и в списке ролей кнопки нет', other === 0 && await a.page.locator('#gaze-b').count() === 0);
  check('карта: без ошибок', a.problems.length === 0, a.problems.slice(0, 2).join(' ; ')); await a.ctx.close();
  /* a browser that keeps no storage (private mode on some phones): the code entered on the card still opens the program */
  a = await fresh(); await a.page.addInitScript(() => { try { Object.defineProperty(window, 'localStorage', { get() { throw new Error('no storage'); } }); } catch (e) {} });
  await a.page.goto(`${srv.url}/ru/roles/hypnotist/`); await a.page.click('#gaze-b'); await a.page.locator('#gaze-c').pressSequentially(CODE); await Promise.all([a.page.waitForURL(u => u.pathname === '/argus/', { timeout: 15000 }).catch(() => {}), a.page.keyboard.press('Enter')]); await a.page.waitForFunction(() => !document.getElementById('over-gate') || document.getElementById('over-gate').hidden, null, { timeout: 15000 }).catch(() => {});
  check('без памяти браузера: код с карты всё равно открывает программу', a.page.url().includes('/argus/') && !(await a.page.locator('#over-gate').isVisible()) && await a.page.locator('#btn-cam').isVisible()); await a.ctx.close();
  /* a phone */
  a = await fresh({ width: 390, height: 800 }); await a.page.goto(`${srv.url}/ru/roles/hypnotist/`); await a.page.locator('#gaze-b').scrollIntoViewIfNeeded(); await a.page.click('#gaze-b');
  const ph = await a.page.evaluate(() => { const f = document.getElementById('gaze-f').getBoundingClientRect(); return { fits: f.left >= 0 && f.right <= innerWidth, noScroll: document.documentElement.scrollWidth <= innerWidth + 1 }; });
  check('телефон: кнопка и поле кода помещаются по ширине', ph.fits && ph.noScroll, JSON.stringify(ph)); await shot(a.page, 'g5-card-phone');
  await a.page.goto(srv.url + '/argus/'); await a.page.waitForTimeout(800); const gp = await a.page.evaluate(() => { const f = document.getElementById('gate-form').getBoundingClientRect(); return f.left >= 0 && f.right <= innerWidth && f.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1; });
  check('телефон: запрос кода на /argus/ целиком на экране', gp && await a.page.locator('#gate-form').isVisible()); await shot(a.page, 'g6-gate-phone');
  await a.ctx.close(); await srv.close(); fs.rmSync(site, { recursive: true, force: true });
}

async function scenarioSite(browser, srv) {
  console.log('\n— остальной сайт —');
  const ctx = await browser.newContext({ permissions: ['camera'] }), page = await ctx.newPage(); await page.goto(srv.url + '/');
  const denied = await page.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'allowed', e => e.name));
  check('на остальном сайте камера по-прежнему запрещена', denied === 'NotAllowedError', denied);
  const h = (await fetch(srv.url + '/argus/')).headers; check('страница закрыта от поиска и встраивания', /noindex/.test(h.get('x-robots-tag')) && /frame-ancestors 'none'/.test(h.get('content-security-policy')) && /name="robots" content="noindex/.test(fs.readFileSync(path.join(here, '../index.html'), 'utf8')));
  await ctx.close();
}

const srv = await serve(0), browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const only = arg('only'), want = n => !only || only === n;
  if (want('viewer')) await scenarioViewer(browser, srv);
  if (want('nosignal')) await scenarioNoSignal(browser, srv);
  if (want('bias')) await scenarioGazeBias(browser, srv);
  if (want('nocam')) await scenarioNoCamera(browser, srv);
  if (want('face')) await scenarioFace(browser, srv);
  if (want('swipe')) await scenarioSwipe(browser, srv);
  if (want('memory')) await scenarioMemory(browser, srv);
  if (want('page')) await scenarioPage(browser, srv);
  if (want('layout')) await scenarioLayout(browser, srv);
  if (want('site')) await scenarioSite(browser, srv);
  if (want('gate')) await scenarioGate(browser);
  if (CAMERA && want('camera')) await scenarioCamera(srv);
  if (MIMIC && want('mimic')) await scenarioMimic(srv);
  /* the two scenarios that run the real model of the face need a clip that is not kept in the repository: without it they are skipped, and that is said */
  for (const [n, on, what] of [['camera', CAMERA, 'настоящая модель на неподвижном лице — нужен ключ --camera <лицо.y4m>'], ['mimic', MIMIC, 'настоящая модель на лице, которое меняется, — нужен ключ --mimic <лицо.y4m> и расписание <лицо>.json рядом с роликом']]) if (!on && want(n)) skipped.push(`ПРОПУЩЕН сценарий «${n}»: ${what}; ещё нужна сама модель в argus/vendor (bash argus/fetch-vendor.sh). Как собрать ролик — в argus/README.md`);
} catch (e) { check('сценарий дошёл до конца', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
await browser.close(); await srv.close();
const bad = results.filter(r => !r.ok);
if (skipped.length) console.log('\n' + skipped.join('\n') + '\nБез них всё, что ниже, проверено на управляемом сигнале, а не на настоящей модели лица.');
console.log(`\n${results.length - bad.length} из ${results.length} проверок пройдено${skipped.length ? ` · сценариев с настоящей моделью пропущено: ${skipped.length}` : ''} · запросов к источникам: ${net.api}, картинок и роликов: ${net.media}${LIVE ? ' (настоящие сайты)' : ''}`);
process.exit(bad.length ? 1 : 0);
