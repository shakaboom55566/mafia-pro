/* Argus GMM — the page in a real browser, under the headers of site/_headers.
   node argus/test/e2e.mjs [--live] [--shots <dir>] [--camera <file.y4m>]
   By default Wikipedia and Commons are answered by the test itself, so the run repeats exactly. --live relays the page's requests to the real
   sites (slowly, one at a time). --camera: a video of a face that the browser offers as its camera; without it the «камера» scenario is skipped.
   The viewer is scripted through ?sim=1 (sense.js → SimSense): the test moves the face and the gaze, the page does everything else itself. */
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
import { catalog } from '../catalog.js';
import { GATE, GATE_KEY, GATE_SALT } from '../gate.js';
import crypto from 'node:crypto';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] || true; };
const LIVE = !!arg('live'), SHOTS = arg('shots'), CAMERA = arg('camera');
const LIKES = ['space', 'animals'], SURPRISE = ['drone', 'vr', 'coffee', 'sushi', 'surfing', 'climbing', 'ceramics', 'streetart', 'jazz', 'vinyl', 'moto', 'yacht', 'chess', 'lego', 'vikings', 'maps']; // two loved fields and a few loved topics scattered over other fields
/* the entry code is not written in the repository: the test finds it by trying all four-digit codes against the fingerprint */
const CODE = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0')).find(c => crypto.createHash('sha256').update(GATE_SALT + c).digest('hex') === GATE);
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); };

/* ───────── the network the page sees ───────── */
const crc = (() => { const t = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); return b => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
function png(r, g, b, w = 48, h = 32) { // a flat colour: enough for the page to read a palette from
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]), raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
const byQ = Object.fromEntries(catalog.topics.flatMap(t => [[t.q, t], [t.en, t]]));
const CORS = { 'access-control-allow-origin': '*' };
const net = { api: 0, media: 0, offline: false };
async function mock(route) {
  const u = new URL(route.request().url());
  if (net.offline) return route.abort('internetdisconnected');
  if (u.pathname === '/w/api.php') {
    net.api++;
    const raw = u.searchParams.get('gsrsearch') || '', q = raw.replace(/^filetype:\w+ /, ''), off = Number(u.searchParams.get('gsroffset')) || 0, t = byQ[q], kind = raw.startsWith('filetype:video') ? 'v' : raw.startsWith('filetype:bitmap') ? 'p' : 'a';
    /* the colour of a picture does not depend on its topic: six colours handed out by the number of the page */
    const id = i => (hash(q + kind) % 90000) * 100 + off + i, colOf = n => ['2040a8', 'c8402c', 'd98a2a', 'b83a6a', '2f8f4a', '30a7b8'][hash('c' + n) % 6];
    const pages = off >= 30 ? [] : Array.from({ length: 6 }, (_, i) => kind === 'a'
      ? { pageid: id(i), title: `${t ? t.ru : q}: материал ${off + i + 1}`, index: i + 1, extract: `Это проверочный текст про «${t ? t.ru : q}» (лат. Testus, от др.-греч. τέστος). Он достаточно длинный, чтобы карточка считалась статьёй. ` + 'Ещё одна фраза для объёма и переноса строк на экране. '.repeat(9) + '...', fullurl: 'https://ru.wikipedia.org/wiki/Test', thumbnail: { source: `https://thumb.wikimedia.org/mock/${colOf(id(i))}/${id(i)}.png`, width: 960, height: 640 } }
      : kind === 'p'
        ? { pageid: id(i), title: `File:${['alpha', 'bravo', 'cedar', 'delta', 'ember', 'fjord'][i]} ${q} ${off + i + 1}.jpg`, index: i + 1, imageinfo: [{ thumburl: `https://thumb.wikimedia.org/mock/${colOf(id(i))}/${id(i)}.png`, url: 'https://upload.wikimedia.org/mock/x.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg', width: 1600, height: 1000, mime: 'image/jpeg', extmetadata: { Artist: { value: '<a href="//x">Автор <b>Теста</b></a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, ImageDescription: { value: `Фото: ${q}` } } }] }
        : { pageid: id(i), title: `File:${['alpha', 'bravo', 'cedar', 'delta', 'ember', 'fjord'][i]} ${q} ${off + i + 1}.webm`, index: i + 1, videoinfo: [{ url: 'https://upload.wikimedia.org/mock/clip.webm', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.webm', thumburl: `https://thumb.wikimedia.org/mock/${colOf(id(i))}/${id(i)}.png`, duration: 12, width: 640, height: 360, size: 1e6, mime: 'video/webm', derivatives: [{ src: 'https://upload.wikimedia.org/mock/clip.webm', type: 'video/webm; codecs="vp8"', width: 640, height: 360 }], extmetadata: { LicenseShortName: { value: 'CC0' } } }] });
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ batchcomplete: true, query: { pages } }) });
  }
  net.media++;
  if (u.pathname.endsWith('.webm')) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'video/webm' }, body: fs.readFileSync(path.join(here, 'fixtures/clip.webm')) });
  const m = /\/mock\/([0-9a-f]{6})\//.exec(u.pathname), c = m ? m[1] : '808080';
  return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: png(parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)) });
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
async function open(browser, srv, { query = '', viewport = { width: 1360, height: 820 }, clock = false, storage = null, init = null, onRequest = null, gate = true } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true, storageState: storage || undefined });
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
  return { mode: S.mode, camera: S.camera, gazeQ: S.gazeQ, paused: S.paused, why: S.pauseWhy, views: S.views, total: ctx.profile.total, queue: S.queue.length, teasers: S.teasers.length, live: S.live, cold: S.cold.length, bad: S.badPicks,
    cur: c && { id: c.item.id, title: c.item.title, format: c.item.format, how: c.how, domain: c.item.topic ? c.item.topic.domain : null, topic: c.item.topic ? c.item.topic.id : null, dur: c.exp.dur, att: c.exp.attT, started: c.started, offer: c.offer, keys: c.item.keys, idle: c.idle, pick: c.pick },
    hypo: S.hypo && { signal: S.hypo.signal, source: S.hypo.source, top: S.hypo.top.map(t => t.topic.domain) }, journal: ctx.journal.length, triggers: ctx.triggers.map(t => t.kind), builtAt: ctx.page.builtAt, online: ctx.pool.online(), lessons: ctx.scorer.lessons };
});
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const text = (page, sel) => page.locator(sel).innerText();
const tick = (ms = 12) => new Promise(r => setTimeout(r, ms));
/* fake clock: move the page's time forward in small steps, letting the network answer in between */
async function run(page, ms, each) { for (let t = 0; t < ms; t += 200) { if (each && await each() === false) return false; await page.clock.runFor(200); await tick(); } return true; }
/* The scripted viewer. taste(c) → 'love' | 'watch' | 'leave' for the material on the screen, given what the page knows about it.
   love: looks at it with a smile to the end; watch: looks with a still face to the end; leave: a glance of a second, then turns away. */
const viewer = (page, taste) => page.evaluate(taste => {
  const { S } = window.__argus, sim = window.__argusSim, c = S.cur; if (!c || !sim) return;
  const r = document.getElementById('card').getBoundingClientRect(), mid = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.4) / innerHeight }, it = c.item;
  const kind = taste.all || (taste.domains && it.topic && (taste.domains.includes(it.topic.domain) || taste.topics.includes(it.topic.id)) ? 'love' : taste.hue && it.keys.includes('hue:' + taste.hue) ? 'love' : taste.else || 'leave');
  Object.assign(sim, { present: true, eyesClosed: 0.05, gaze: mid }, kind === 'love' ? { yaw: 0, smile: 0.5, browUp: 0.25 } : kind === 'watch' ? { yaw: 0, smile: 0.05, browUp: 0.05 } : { smile: 0.05, browUp: 0.05, yaw: c.exp.dur > 1 ? 45 : 0 });
}, taste);
const TASTE = { domains: LIKES, topics: SURPRISE };
const block = (page, h) => page.locator('#view-profile .block', { has: page.locator('h2', { hasText: h }) });
const startSim = async (page) => { await run(page, 6000, async () => (await state(page)).cold < 8); await page.click('#btn-cam'); await run(page, 4000, async () => (await state(page)).mode !== 'cold'); };

/* ═════════ scenarios ═════════ */
const domRu = id => catalog.domain(id).ru, lovedTopic = t => LIKES.includes(t.domain) || SURPRISE.includes(t.id), lovedNames = catalog.topics.filter(lovedTopic).map(t => t.ru);

async function scenarioViewer(browser, srv) {
  console.log('\n— зритель с ясным вкусом: первые 5 секунд, лента, триггеры, профиль, страница, расчёт, данные —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await run(page, 6000, async () => (await state(page)).cold < 8);
  check('название Argus GMM в заголовке вкладки и в шапке', (await page.title()) === 'Argus GMM' && /Argus\s+GMM/.test(await text(page, '.brand')));
  const hello = await text(page, '#over-welcome'); check('перед началом сказано, что читается, где остаётся и что камеру можно выключить', /не записывается и никуда не отправляется/.test(hello) && /пол, возраст, национальность, здоровье/.test(hello) && /Камеру можно выключить в любой момент/.test(hello));
  await shot(page, 'v1-welcome');
  await page.click('#btn-cam');
  await run(page, 4000, async () => (await state(page)).mode !== 'cold');
  let s = await state(page); check('после включения камеры начинаются «первые 5 секунд» с мозаикой из 4 плиток', s.mode === 'cold' && await page.locator('#mosaic .tile').count() === 4 && /Просто смотрите/.test(await text(page, '#cold-text')), 'mode=' + s.mode);
  const t0 = await page.evaluate(() => performance.now());
  const lookAt = (n, smile) => page.evaluate(([n, smile]) => { const r = document.querySelectorAll('#mosaic .tile')[n].getBoundingClientRect(); Object.assign(window.__argusSim, { smile, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } }); return document.querySelectorAll('#mosaic .tile span')[n].textContent; }, [n, smile]);
  const first = await lookAt(1, 0.05); await shot(page, 'v2-cold');
  await run(page, 2400); const second = await lookAt(2, 0.6); // the second mosaic is met with a smile
  await run(page, 6000, async () => (await state(page)).mode === 'cold');
  const coldMs = await page.evaluate(() => performance.now()) - t0; s = await state(page);
  check('холодный анализ занимает 5 секунд', coldMs > 4300 && coldMs < 5900, Math.round(coldMs) + ' мс');
  check('первая гипотеза = области, на которые смотрел взгляд', s.hypo && s.hypo.signal && s.hypo.source === 'gaze' && s.hypo.top.map(domRu).sort().join() === [first, second].sort().join(), `взгляд: ${first}, ${second} → гипотеза: ${s.hypo && s.hypo.top.map(domRu).join(', ')}`);
  check('в первые секунды учитывается и мимика: плитка, встреченная улыбкой, весит больше', s.hypo.top.map(domRu)[0] === second && /по взгляду и мимике/.test(await page.locator('#agents li[data-a="mind"] span').innerText()), `первая в гипотезе: ${domRu(s.hypo.top[0])}`);
  check('гипотеза показана зрителю с пометкой о низкой уверенности', /Первая гипотеза за 5 секунд/.test(await text(page, '#toast')) && /Уверенность низкая/.test(await text(page, '#toast')));
  check('лента открывается тем, что притянуло взгляд', s.mode === 'feed' && s.cur && s.cur.how === 'gaze' && s.hypo.top.includes(s.cur.domain), s.cur && s.cur.title);
  await shot(page, 'v3-feed-start');

  /* a long session of a viewer who loves two fields and a few topics elsewhere */
  const seen = []; let last = null, stalls = 0, mid = null; const builds = new Set(), busy = new Set();
  await run(page, 1500000, async () => {
    await viewer(page, TASTE); const x = await state(page);
    if (x.cur && x.cur.id !== last) { last = x.cur.id; seen.push(x.cur); }
    if (!x.cur && x.mode === 'feed') stalls++;
    if (x.builtAt) builds.add(x.builtAt);
    for (const a of await page.locator('#agents li.busy b').allInnerTexts()) busy.add(a);
    /* a look into the profile in the middle of the session: hypotheses about topics not shown yet */
    if (x.views === 45 && !mid) { await page.click('[data-tab="profile"]'); await tick(60); mid = { hyp: await block(page, 'Вы ещё не знаете').locator('.bar').allInnerTexts(), unseen: await page.evaluate(() => window.__argus.ctx.catalog.topics.filter(t => !(window.__argus.ctx.profile.get('topic:' + t.id) || {}).n).map(t => t.ru)) }; await shot(page, 'v5a-profile-mid'); await page.click('[data-tab="feed"]'); await tick(40); }
    return x.views < 130;
  });
  s = await state(page); const jr = await page.evaluate(() => window.__argus.ctx.journal);
  check('лента идёт сама и не останавливается', s.views >= 130 && stalls === 0, `${s.views} показов засчитано, ${seen.length} карточек, пауз без материала: ${stalls}`);
  const fm = new Set(seen.map(x => x.format)); check('в ленте статьи, фото, ролики и стиль-карты', ['article', 'photo', 'video', 'style'].every(f => fm.has(f)), [...fm].join(', '));
  const doms = new Set(seen.map(x => x.domain).filter(Boolean)); check('лента проходит по областям каталога', doms.size >= 18, doms.size + ' из 23 областей за ' + seen.length + ' карточек');
  check('у каждого материала есть ключи: тема, область, настроение, формат, цвет', seen.every(x => x.keys.some(k => k.startsWith('format:')) && (!x.topic || ['topic:', 'domain:', 'mood:'].every(p => x.keys.some(k => k.startsWith(p))))) && jr.filter(x => x.keys.some(k => k.startsWith('hue:'))).length > jr.length * 0.9, `ключей на материал: ${Math.min(...jr.map(x => x.keys.length))}–${Math.max(...jr.map(x => x.keys.length))}`);
  const lovedCard = x => LIKES.includes(x.domain) || SURPRISE.includes(x.topic), share = a => a.filter(lovedCard).length / Math.max(1, a.filter(x => x.domain).length), uni = catalog.topics.filter(lovedTopic).length / catalog.topics.length;
  const early = share(seen.slice(0, 25)), late = share(seen.slice(-50));
  check('рекомендации без лайков: любимое показывается всё чаще', late > 0.45 && late > uni * 2.5 && late > early + 0.25, `доля любимого: начало ${Math.round(early * 100)}%, конец ${Math.round(late * 100)}%, случайно было бы ${Math.round(uni * 100)}%`);
  check('в ленте разведка, проверка гипотез, показ по профилю и контрольные случайные показы', ['explore', 'probe', 'exploit', 'random'].every(h => seen.some(x => x.how === h)), [...new Set(seen.map(x => x.how))].join(', '));
  check('пять агентов работают одновременно с лентой', ['Наблюдатель', 'Аналитик', 'Куратор', 'Дизайнер', 'Сборщик страницы'].every(a => busy.has(a)) && builds.size >= 5, `активны: ${[...busy].join(', ')}; страница пересобрана ${builds.size} раз`);
  check('триггер по интересу сам показал предложение', s.triggers.includes('interest'), s.triggers.length + ' триггеров');
  const same = jr.filter(x => x.format === 'article' && x.end === 'max' && lovedTopic(catalog.topic(x.topic) || {})).map(x => x.interest);
  check('одинаковое поведение — одинаковая оценка: первый и сотый показ не различаются', same.length >= 3 && Math.max(...same) - Math.min(...same) < 0.08, `${same.length} любимых статей, досмотренных с улыбкой: интерес ${Math.round(Math.min(...same) * 100)}–${Math.round(Math.max(...same) * 100)}`);
  check('Аргус учится на поведении зрителя без кнопок', s.lessons >= 20 && /чтение мимики подстроено по \d+ ваш/.test(await page.locator('#agents li[data-a="eye"] span').innerText()), s.lessons + ' уроков');

  /* gaze trigger: rest the eyes on a teaser for a second */
  await run(page, 3000, async () => { await viewer(page, { all: 'leave' }); const x = await state(page); return !(x.cur && x.cur.started && x.teasers === 3 && x.cur.dur < 0.6); });
  const before = await state(page), label = await page.evaluate(() => { const b = document.querySelectorAll('#teasers .teaser')[1], r = b.getBoundingClientRect(); Object.assign(window.__argusSim, { yaw: 0, present: true, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.6) / innerHeight } }); return b.querySelector('span').textContent; });
  await run(page, 600); const charging = await page.evaluate(() => Number(document.querySelectorAll('#teasers .teaser')[1].style.getPropertyValue('--gz')));
  await run(page, 900); s = await state(page);
  check('взгляд на тизере «заряжает» его', charging > 0.3 && charging < 1, 'заряд ' + charging);
  check('задержка взгляда на тизере переключает ленту на него', s.cur && s.cur.id !== before.cur.id && s.cur.how === 'gaze', `«${label}» → ${s.cur && s.cur.title}`);
  const offerOpen = await page.locator('#offer').isVisible(), why = offerOpen ? await text(page, '#offer-why') : '';
  check('и сам показывает предложение по этой теме', (!s.cur.topic && !offerOpen) || (offerOpen && /взгляд задержался/.test(why) && (await text(page, '#offer-name')).length > 3 && s.triggers[0] === 'gaze'), why + ' · ' + (offerOpen ? await text(page, '#offer-name') : 'стиль-карта: без товара'));
  await shot(page, 'v4-gaze-trigger');
  /* make sure a product is on the screen, look at it, then press «Хочу такое» */
  await run(page, 40000, async () => { await viewer(page, { all: 'love' }); return !(await page.locator('#offer').isVisible()); });
  await page.evaluate(() => { const r = document.getElementById('offer').getBoundingClientRect(); window.__argusSim.gaze = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; }); await run(page, 1200);
  await page.click('#offer-yes'); const tr0 = await page.evaluate(() => window.__argus.ctx.triggers[0]);
  check('покупательский интерес: взгляд на товар и «Хочу такое» записаны отдельно от интереса', tr0.looked === true && tr0.tapped === true, JSON.stringify({ looked: tr0.looked, tapped: tr0.tapped, offer: tr0.offer }));

  /* reading Argus's own panel is not «looked away»: the material waits */
  await run(page, 1500, () => viewer(page, { all: 'love' }));
  const hold = await state(page); await page.evaluate(() => { const r = document.getElementById('live').getBoundingClientRect(); window.__argusSim.gaze = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; });
  await run(page, 4000); const held = await state(page);
  check('взгляд на панель показателей не листает ленту и не портит статистику материала', held.cur.id === hold.cur.id && held.cur.dur - hold.cur.dur < 0.5 && held.views === hold.views, `карточка та же, часы материала +${(held.cur.dur - hold.cur.dur).toFixed(1)} с за 4 с`);

  /* live panel */
  await run(page, 2600, () => viewer(page, { all: 'love' }));
  const meters = await page.locator('#meters .meter b').allInnerTexts(); check('живые показатели: внимание, интерес, улыбка, удивление, напряжение', meters.length === 5 && meters.every(m => /^\d+$/.test(m)) && Number(meters[0]) > 80 && Number(meters[1]) > 60 && Number(meters[2]) >= 40, meters.join(' / '));
  check('статус камеры и взгляда в шапке', /лицо в кадре · взгляд: по зонам/.test(await text(page, '#chip-cam')));
  const think = await text(page, '#think'); check('вывод Аргуса называет любимую область', LIKES.some(d => think.includes(domRu(d))), think);
  const acc0 = await page.evaluate(() => window.__argus.ctx.scorer.labels); await page.click('#fix-no'); const acc1 = await page.evaluate(() => window.__argus.ctx.scorer.labels);
  check('поправка «мимо» учит чтение лица', acc1 === acc0 + 1);
  /* «Подробнее» */
  await run(page, 400000, async () => { const art = (await state(page)).cur.format === 'article'; await viewer(page, { all: art ? 'love' : 'leave' }); return !(art && await page.locator('#btn-more').isVisible()); });
  const short = (await text(page, '#c-text')).length; await page.click('#btn-more'); const long = (await text(page, '#c-text')).length;
  check('«Подробнее» раскрывает заметно больше текста, без скобок и транскрипций', long > short + 150 && !/[()]/.test(await text(page, '#c-text')), `${short} → ${long} знаков`);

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
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#data-export')]); const file = path.join(os.tmpdir(), 'argus-export-' + process.pid + '.json'); await dl.saveAs(file); const exp = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file);
  check('выгрузка: JSON с ключами, сегментами, привычками, покупательским интересом, журналом', exp.tool === 'Argus GMM' && exp.keys.length > 80 && exp.keys.every(k => k.name && k.views > 0) && exp.segments.length === 14 && exp.journal.length >= 130 && exp.habits.views >= 130 && exp.buying.length >= 1 && exp.reading.lessonsFromBehaviour >= 20 && exp.signal === true, `${exp.keys.length} ключей, ${exp.journal.length} записей`);
  check('в выгрузке нет ни кадров, ни координат лица', !/landmark|data:image|blob:/.test(JSON.stringify(exp)));

  /* persistence */
  const storage = await ctx.storageState(); await ctx.close();
  const again = await open(browser, srv, { query: '?sim=1', clock: true, storage });
  await run(again.page, 1500); await again.page.click('#btn-cam'); await run(again.page, 2500, async () => (await state(again.page)).mode !== 'feed');
  const s2 = await state(again.page); check('между сессиями профиль и привычки сохраняются, холодный анализ не повторяется', s2.mode === 'feed' && s2.total >= 130 && /С возвращением/.test(await text(again.page, '#toast')), 'помнит ' + s2.total + ' показов');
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
  /* watched for a while, then left: the showing is kept, without the seconds nobody watched */
  await run(page, 60000, async () => { await viewer(page, { all: 'watch' }); const x = await state(page); return !(x.cur && x.cur.format === 'article' && x.cur.dur > 0.3 && x.cur.dur < 1); });
  const jn = (await state(page)).journal; await run(page, 6000, () => viewer(page, { all: 'watch' })); await page.evaluate(() => Object.assign(window.__argusSim, { present: false })); await run(page, 3000);
  const j0 = await page.evaluate(() => window.__argus.ctx.journal[0]); await page.evaluate(() => Object.assign(window.__argusSim, { present: true })); await run(page, 800);
  check('ушёл на шестой секунде: показ записан как «посмотрел треть», без штрафа за пустые секунды', (await state(page)).journal === jn + 1 && j0.end === 'away' && j0.attn > 0.95 && j0.part > 0.25 && j0.part < 0.45 && j0.interest > 0.15 && j0.interest < 0.35, JSON.stringify({ end: j0.end, dur: j0.dur, part: j0.part, attn: j0.attn, interest: j0.interest }));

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
  console.log('\n— взгляд смещён, как бывает у веб-камеры —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await startSim(page); await run(page, 6000, async () => (await state(page)).mode !== 'feed');
  const read = shift => page.evaluate(shift => { const r = document.getElementById('c-text').getBoundingClientRect(); Object.assign(window.__argusSim, { present: true, yaw: 0, smile: 0.05, eyesClosed: 0.05, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight + shift } }); }, shift);
  let picks = 0, last = null; const count = async () => { const x = await state(page); if (x.cur && x.cur.id !== last) { last = x.cur.id; if (x.cur.pick) picks++; } };
  /* reading the caption with the gaze estimated 8% of the screen lower than it is */
  const v0 = (await state(page)).views; await run(page, 60000, async () => { await read(0.08); await count(); });
  let s = await state(page); check('смещение взгляда на 8% экрана при чтении подписи не вызывает ложных «вы посмотрели»', picks === 0 && s.views - v0 >= 3 && s.gazeQ === 'fine', `ложных переключений: ${picks}, засчитано показов: ${s.views - v0}`);
  /* a shift far beyond the measured precision: the page must notice and switch the choosing off */
  picks = 0; const v1 = s.views; await run(page, 60000, async () => { await read(0.2); await count(); }); s = await state(page);
  check('при грубом сбое взгляда выбор взглядом сам отключается после двух ложных срабатываний', picks <= 2 && s.gazeQ === 'rough' && /взгляд: грубо/.test(await text(page, '#chip-cam')), `ложных переключений: ${picks}, взгляд: ${s.gazeQ}`);
  check('после отключения лента продолжает считать показы по общему вниманию', s.views - v1 >= 3, `засчитано: ${s.views - v1}`);
  check('без ошибок', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close();
}

async function scenarioNoCamera(browser, srv) {
  console.log('\n— без камеры, телефон 390×800, пропала сеть —');
  const phone = { width: 390, height: 800 };
  let { ctx, page, problems } = await open(browser, srv, { viewport: phone, clock: true });
  await run(page, 5000, async () => (await state(page)).cold < 8); await shot(page, 'n1-welcome-phone');
  const tabs = await page.locator('.tabs button').evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent, l: r.left, r: r.right, w: b.scrollWidth - b.clientWidth }; }));
  check('телефон: все пять разделов видны без прокрутки', tabs.length === 5 && tabs.every(t => t.l >= 0 && t.r <= 390 && t.w <= 0) && tabs[4].t === 'Данные', tabs.map(t => `${t.t} ${Math.round(t.l)}–${Math.round(t.r)}`).join(', '));
  await page.click('#btn-nocam'); await run(page, 1000);
  const tiles = await page.locator('#mosaic .tile').evaluateAll(ts => ts.map(t => { const r = t.getBoundingClientRect(), l = t.querySelector('span').getBoundingClientRect(); return { b: r.bottom, lb: l.bottom, h: r.height }; }));
  check('телефон: мозаика первых секунд целиком на экране, подписи видны', tiles.length === 4 && tiles.every(t => t.b <= 800 && t.lb <= 800 && t.h > 120) && /Наведите указатель или нажмите/.test(await text(page, '#cold-text')), tiles.map(t => Math.round(t.b)).join(', ')); await shot(page, 'n2-cold-phone');
  await run(page, 6500, async () => (await state(page)).mode === 'cold');
  await run(page, 800); let s = await state(page); const tw = await page.locator('#toast').evaluate(e => e.getBoundingClientRect().width);
  check('без камеры и без движения указателя гипотеза не выдумывается', s.mode === 'feed' && !s.camera && s.hypo.signal === false && /сигнала не хватило/.test(await text(page, '#toast')) && s.cur.how !== 'gaze', JSON.stringify(s.hypo));
  check('телефон: всплывающая подсказка — нормальная строка, не узкий столбик', tw > 280, Math.round(tw) + ' px');
  check('статус честно говорит: только поведение; подсказка, что листать надо самому', /без камеры: только поведение/.test(await text(page, '#chip-cam')) && await page.locator('#hint-nocam').isVisible());
  /* an empty room */
  const id0 = s.cur.id; await run(page, 600000); s = await state(page);
  check('пустая комната без камеры: за 10 минут ни одного показа, лента стоит', s.views === 0 && s.cur.id === id0 && s.total === 0 && s.cur.idle === true, `показов: ${s.views}`);
  await page.click('#btn-next'); await run(page, 400); check('брошенный материал не засчитывается и после возвращения', (await state(page)).views === 0);
  /* a living viewer without a camera: stays on what they like, flips the rest at once */
  const liked = [];
  for (let i = 0; i < 26; i++) {
    const x = await state(page), like = x.cur.format !== 'style' && i % 2 === 0; const bb = await page.locator('#card').boundingBox(); await page.mouse.move(bb.x + 40 + i, bb.y + 60);
    await run(page, like ? 9000 : 900); liked.push([x.cur.id, like]); await page.click('#btn-next'); await run(page, 300);
  }
  const jr = await page.evaluate(() => window.__argus.ctx.journal), by = Object.fromEntries(liked), m = a => a.reduce((x, y) => x + y.interest, 0) / a.length, hi = jr.filter(x => by[x.id] === true), lo = jr.filter(x => by[x.id] === false);
  check('без камеры: оценка по времени и нажатиям — задержался выше, пролистал ниже', hi.length >= 8 && lo.length >= 8 && m(hi) > m(lo) + 0.3 && jr.every(x => x.attn === null), `задержался: ${Math.round(m(hi) * 100)}, пролистал: ${Math.round(m(lo) * 100)}`);
  check('на телефоне нет горизонтальной прокрутки в ленте', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot(page, 'n3-feed-phone');
  const meterW = await page.locator('#meters .track').first().evaluate(e => e.getBoundingClientRect().width); check('телефон: шкалы показателей во всю ширину', meterW > 150, Math.round(meterW) + ' px');
  for (const t of ['profile', 'page', 'calc', 'data']) { await page.click(`[data-tab="${t}"]`); await tick(60); const ok = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && scrollY === 0); if (t === 'profile') await shot(page, 'n4-profile-phone'); check(`телефон: раздел «${{ profile: 'Профиль', page: 'Страница', calc: 'Расчёт', data: 'Данные' }[t]}» без горизонтальной прокрутки, открывается сверху`, ok); }
  await page.click('[data-tab="profile"]'); await tick(60);
  const kv = await page.locator('#view-profile .kv.stack').evaluateAll(ds => ds.flatMap(d => { const k = [...d.children], out = []; for (let i = 0; i + 1 < k.length; i += 2) { const a = k[i].getBoundingClientRect(), b = k[i + 1].getBoundingClientRect(); out.push(b.top >= a.bottom - 1); } return out; }));
  check('телефон: в маркетинговом профиле значения стоят под подписями, без наложений', kv.length === 0 ? /почти одинаково|не держит|Ни одна тема/.test(await block(page, 'Маркетинговый профиль').innerText()) : kv.every(Boolean), kv.length + ' пар');
  /* the network is gone */
  await page.click('[data-tab="feed"]'); await run(page, 400); net.offline = true; const fmts = new Set(); const v0 = (await state(page)).views;
  for (let i = 0; i < 14; i++) { const bb = await page.locator('#card').boundingBox(); await page.mouse.move(bb.x + 30 + i, bb.y + 50); await run(page, 2500); const x = await state(page); fmts.add(x.cur.format + (x.online ? '' : '-offline')); await page.click('#btn-next'); await run(page, 300); }
  s = await state(page); check('сеть пропала — лента продолжает стиль-картами', s.views >= v0 + 10 && fmts.has('style-offline') && /не отвечают — показываю стиль-карты/.test(await page.locator('#agents li[data-a="curator"] span').innerText()), `${s.views - v0} показов без сети`);
  net.offline = false; check('без ошибок (кроме обрыва сети)', problems.length === 0, problems.slice(0, 3).join(' ; ')); await ctx.close();
  /* a tap during the first seconds is a choice */
  ({ ctx, page, problems } = await open(browser, srv, { viewport: phone, clock: true }));
  await run(page, 5000, async () => (await state(page)).cold < 8); await page.click('#btn-nocam'); await run(page, 800);
  const want = await page.locator('#mosaic .tile span').nth(2).innerText(); await page.locator('#mosaic .tile').nth(2).click(); await run(page, 6500, async () => (await state(page)).mode === 'cold'); s = await state(page);
  check('без камеры нажатие на плитку — это выбор: гипотеза и первая карточка по нему', s.hypo.signal && s.hypo.source === 'pointer' && domRu(s.hypo.top[0]) === want && s.cur.how === 'tap' && /вы выбрали/.test(await text(page, '#c-how')), `нажал «${want}» → ${s.hypo.top.map(domRu).join(', ')}`);
  await ctx.close();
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
  check('окно камеры с пометкой «видео не покидает устройство», кнопка «Выключить камеру»', live.cam && /не покидает устройство/.test(await text(page, '#cam-note')) && /лицо в кадре/.test(live.chip) && /Выключить камеру/.test(await text(page, '#btn-cam-toggle'))); await shot(page, 'c2-feed');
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
  if (want('site')) await scenarioSite(browser, srv);
  if (want('gate')) await scenarioGate(browser);
  if (CAMERA && want('camera')) await scenarioCamera(srv);
} catch (e) { check('сценарий дошёл до конца', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
await browser.close(); await srv.close();
const bad = results.filter(r => !r.ok);
console.log(`\n${results.length - bad.length} из ${results.length} проверок пройдено · запросов к источникам: ${net.api}, картинок и роликов: ${net.media}${LIVE ? ' (настоящие сайты)' : ''}`);
process.exit(bad.length ? 1 : 0);
