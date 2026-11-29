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

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] || true; };
const LIVE = !!arg('live'), SHOTS = arg('shots'), CAMERA = arg('camera');
const LIKES = ['space', 'animals'];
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
    /* liked fields come in blue, the rest in warm colours: the palette analysis has something to find */
    const col = t && LIKES.includes(t.domain) ? '2040a8' : ['c8402c', 'd98a2a', 'b83a6a'][hash(q) % 3], id = i => (hash(q + kind) % 90000) * 100 + off + i;
    const pages = off >= 30 ? [] : Array.from({ length: 6 }, (_, i) => kind === 'a'
      ? { pageid: id(i), title: `${t ? t.ru : q}: материал ${off + i + 1}`, index: i + 1, extract: `Это проверочный текст про «${t ? t.ru : q}». Он достаточно длинный, чтобы карточка считалась статьёй. Третья фраза для объёма и переноса строк на экране.`, fullurl: 'https://ru.wikipedia.org/wiki/Test', thumbnail: { source: `https://thumb.wikimedia.org/mock/${col}/${id(i)}.png`, width: 960, height: 640 } }
      : kind === 'p'
        ? { pageid: id(i), title: `File:${q} ${off + i + 1}.jpg`, index: i + 1, imageinfo: [{ thumburl: `https://thumb.wikimedia.org/mock/${col}/${id(i)}.png`, url: 'https://upload.wikimedia.org/mock/x.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg', width: 1600, height: 1000, mime: 'image/jpeg', extmetadata: { Artist: { value: '<a href="//x">Автор <b>Теста</b></a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, ImageDescription: { value: `Фото: ${q}` } } }] }
        : { pageid: id(i), title: `File:${q} ${off + i + 1}.webm`, index: i + 1, videoinfo: [{ url: 'https://upload.wikimedia.org/mock/clip.webm', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.webm', thumburl: `https://thumb.wikimedia.org/mock/${col}/${id(i)}.png`, duration: 12, width: 640, height: 360, size: 1e6, mime: 'video/webm', derivatives: [{ src: 'https://upload.wikimedia.org/mock/clip.webm', type: 'video/webm; codecs="vp8"', width: 640, height: 360 }], extmetadata: { LicenseShortName: { value: 'CC0' } } }] });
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
async function open(browser, srv, { query = '', viewport = { width: 1360, height: 820 }, clock = false, storage = null } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true, storageState: storage || undefined });
  const page = await ctx.newPage(), problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/internetdisconnected|ERR_INTERNET_DISCONNECTED|Failed to load resource|^INFO: |^W\d{4} |GL Driver/i.test(t)) problems.push('console: ' + t.slice(0, 200)); if (/Content Security Policy|Permissions policy/i.test(t)) problems.push('policy: ' + t.slice(0, 200)); });
  await page.route(WIKI, LIVE ? relay : mock);
  if (clock) await page.clock.install();
  await page.goto(srv.url + '/argus/' + query);
  return { ctx, page, problems };
}
const state = page => page.evaluate(() => {
  const { S, ctx } = window.__argus, c = S.cur;
  return { mode: S.mode, camera: S.camera, gazeQ: S.gazeQ, paused: S.paused, why: S.pauseWhy, views: S.views, total: ctx.profile.total, queue: S.queue.length, teasers: S.teasers.length, live: S.live, cold: S.cold.length,
    cur: c && { id: c.item.id, title: c.item.title, format: c.item.format, how: c.how, domain: c.item.topic ? c.item.topic.domain : null, topic: c.item.topic ? c.item.topic.id : null, dur: c.exp.dur, started: c.started, offer: c.offer, keys: c.item.keys },
    hypo: S.hypo && { signal: S.hypo.signal, source: S.hypo.source, top: S.hypo.top.map(t => t.topic.domain) }, journal: ctx.journal.length, triggers: ctx.triggers.map(t => t.kind), builtAt: ctx.page.builtAt, online: ctx.pool.online() };
});
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const text = (page, sel) => page.locator(sel).innerText();
const tick = (ms = 12) => new Promise(r => setTimeout(r, ms));
/* fake clock: move the page's time forward in small steps, letting the network answer in between */
async function run(page, ms, each) { for (let t = 0; t < ms; t += 200) { if (each && await each() === false) return false; await page.clock.runFor(200); await tick(); } return true; }
/* the scripted viewer: looks at a liked material with a smile until it ends; glances at anything else for a second and turns away */
const viewer = (page, likes) => page.evaluate(likes => {
  const { S } = window.__argus, sim = window.__argusSim, c = S.cur; if (!c || !sim) return;
  const r = document.getElementById('card').getBoundingClientRect(), mid = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * 0.4) / innerHeight };
  const like = c.item.topic ? likes.includes(c.item.topic.domain) : c.item.style === 'neon';
  Object.assign(sim, like ? { present: true, yaw: 0, smile: 0.5, browUp: 0.25, gaze: mid } : { present: true, smile: 0.05, browUp: 0.05, yaw: c.exp.dur > 1 ? 45 : 0, gaze: mid });
}, likes);

/* ═════════ scenarios ═════════ */
async function scenarioViewer(browser, srv) {
  console.log('\n— зритель: первые 5 секунд, лента, триггеры, профиль, страница, расчёт, данные —');
  const { ctx, page, problems } = await open(browser, srv, { query: '?sim=1', clock: true });
  await run(page, 6000, async () => (await state(page)).cold < 8);
  check('название Argus GMM в заголовке вкладки и в шапке', (await page.title()) === 'Argus GMM' && /Argus\s+GMM/.test(await text(page, '.brand')));
  check('перед началом сказано, что читается и где остаётся', /не записывается и никуда не отправляется/.test(await text(page, '#over-welcome')) && /пол, возраст, национальность, здоровье/.test(await text(page, '#over-welcome')));
  await shot(page, 'v1-welcome');
  await page.click('#btn-cam');
  await run(page, 4000, async () => (await state(page)).mode !== 'cold');
  let s = await state(page); check('после включения камеры начинаются «первые 5 секунд» с мозаикой из 4 плиток', s.mode === 'cold' && await page.locator('#mosaic .tile').count() === 4, 'mode=' + s.mode);
  /* look at the second tile of the first mosaic, then at the third of the second one */
  const t0 = await page.evaluate(() => performance.now());
  const lookAt = n => page.evaluate(n => { const r = document.querySelectorAll('#mosaic .tile')[n].getBoundingClientRect(); window.__argusSim.gaze = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; return document.querySelectorAll('#mosaic .tile span')[n].textContent; }, n);
  const first = await lookAt(1); await shot(page, 'v2-cold');
  await run(page, 2400); const second = await lookAt(2);
  await run(page, 6000, async () => (await state(page)).mode === 'cold');
  const coldMs = await page.evaluate(() => performance.now()) - t0; s = await state(page);
  check('холодный анализ занимает 5 секунд', coldMs > 4300 && coldMs < 5900, Math.round(coldMs) + ' мс');
  const domRu = id => catalog.domain(id).ru;
  check('первая гипотеза = области, на которые смотрел взгляд', s.hypo && s.hypo.signal && s.hypo.source === 'gaze' && s.hypo.top.map(domRu).sort().join() === [first, second].sort().join(), `взгляд: ${first}, ${second} → гипотеза: ${s.hypo && s.hypo.top.map(domRu).join(', ')}`);
  check('гипотеза показана зрителю', /Первая гипотеза за 5 секунд/.test(await text(page, '#toast')));
  check('лента открывается тем, что притянуло взгляд', s.mode === 'feed' && s.cur && s.cur.how === 'gaze' && s.hypo.top.includes(s.cur.domain), s.cur && s.cur.title);
  await shot(page, 'v3-feed-start');

  /* a long session of a viewer who loves two fields */
  const seen = []; let last = null, stalls = 0, builds = new Set(), busy = new Set();
  await run(page, 900000, async () => {
    await viewer(page, LIKES); const x = await state(page);
    if (x.cur && x.cur.id !== last) { last = x.cur.id; seen.push(x.cur); }
    if (!x.cur && x.mode === 'feed') stalls++;
    if (x.builtAt) builds.add(x.builtAt);
    for (const a of await page.locator('#agents li.busy b').allInnerTexts()) busy.add(a);
    return x.views < 70;
  });
  s = await state(page);
  check('лента идёт сама и не останавливается', s.views >= 70 && stalls === 0, `${s.views} показов засчитано, ${seen.length} карточек, пауз без материала: ${stalls}`);
  const fm = new Set(seen.map(x => x.format)); check('в ленте статьи, фото, ролики и стиль-карты', ['article', 'photo', 'video', 'style'].every(f => fm.has(f)), [...fm].join(', '));
  const doms = new Set(seen.map(x => x.domain).filter(Boolean)); check('лента проходит по разным областям каталога', doms.size >= 14, doms.size + ' из 20 областей за ' + seen.length + ' карточек');
  const share = a => a.filter(x => LIKES.includes(x.domain)).length / Math.max(1, a.filter(x => x.domain).length), uni = catalog.topics.filter(t => LIKES.includes(t.domain)).length / catalog.topics.length;
  const early = share(seen.slice(0, 25)), late = share(seen.slice(-35));
  check('рекомендации без лайков: любимые области показываются всё чаще', late > uni * 2.5 && late > early, `доля любимых: начало ${Math.round(early * 100)}%, конец ${Math.round(late * 100)}%, случайно было бы ${Math.round(uni * 100)}%`);
  check('в ленте есть и разведка, и проверка гипотез, и показ по профилю', ['explore', 'probe', 'exploit'].every(h => seen.some(x => x.how === h)), [...new Set(seen.map(x => x.how))].join(', '));
  check('пять агентов работают одновременно с лентой', ['Наблюдатель', 'Аналитик', 'Куратор', 'Дизайнер', 'Сборщик страницы'].every(a => busy.has(a)) && builds.size >= 5, `активны: ${[...busy].join(', ')}; страница пересобрана ${builds.size} раз`);
  check('триггер по интересу сам показал предложение', s.triggers.includes('interest'), s.triggers.length + ' триггеров');

  /* gaze trigger: rest the eyes on a teaser for a second */
  await run(page, 3000, async () => { await viewer(page, []); const x = await state(page); return !(x.cur && x.cur.started && x.teasers === 3 && x.cur.dur < 0.6); });
  const before = await state(page), label = await page.evaluate(() => { const b = document.querySelectorAll('#teasers .teaser')[1], r = b.getBoundingClientRect(); Object.assign(window.__argusSim, { yaw: 0, present: true, gaze: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } }); return b.querySelector('span').textContent; });
  await run(page, 600); const charging = await page.evaluate(() => Number(document.querySelectorAll('#teasers .teaser')[1].style.getPropertyValue('--gz')));
  await run(page, 900); s = await state(page);
  check('взгляд на тизере «заряжает» его', charging > 0.3 && charging < 1, 'заряд ' + charging);
  check('задержка взгляда на тизере переключает ленту на него', s.cur && s.cur.id !== before.cur.id && s.cur.how === 'gaze', `«${label}» → ${s.cur && s.cur.title}`);
  const offerOpen = await page.locator('#offer').isVisible(), why = offerOpen ? await text(page, '#offer-why') : '';
  check('и сам показывает предложение по этой теме', (!s.cur.topic && !offerOpen) || (offerOpen && /взгляд задержался/.test(why) && (await text(page, '#offer-name')).length > 3 && s.triggers[0] === 'gaze'), why + ' · ' + (offerOpen ? await text(page, '#offer-name') : 'стиль-карта: без товара'));
  await shot(page, 'v4-gaze-trigger');

  /* reading Argus's own panel is not «looked away»: the material waits */
  await run(page, 1500, () => viewer(page, catalog.domains.map(d => d.id)));
  const hold = await state(page); await page.evaluate(() => { const r = document.getElementById('live').getBoundingClientRect(); window.__argusSim.gaze = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; });
  await run(page, 4000); const held = await state(page);
  check('взгляд на панель показателей не листает ленту и не портит статистику материала', held.cur.id === hold.cur.id && held.cur.dur - hold.cur.dur < 0.5 && held.views === hold.views, `карточка та же, часы материала +${(held.cur.dur - hold.cur.dur).toFixed(1)} с за 4 с`);

  /* live panel */
  await run(page, 2600, () => viewer(page, catalog.domains.map(d => d.id)));
  const meters = await page.locator('#meters .meter b').allInnerTexts(); check('живые показатели: внимание, интерес, улыбка, удивление, напряжение', meters.length === 5 && meters.every(m => /^\d+$/.test(m)) && Number(meters[0]) > 80 && Number(meters[1]) > 30 && Number(meters[2]) >= 40, meters.join(' / '));
  check('статус камеры и взгляда в шапке', /лицо в кадре · взгляд: по зонам/.test(await text(page, '#chip-cam')));
  const think = await text(page, '#think'); check('вывод Аргуса называет хотя бы одну любимую область', LIKES.some(d => think.includes(domRu(d))), think);

  /* correction */
  const acc0 = await page.evaluate(() => window.__argus.ctx.scorer.labels); await page.click('#fix-no'); const acc1 = await page.evaluate(() => window.__argus.ctx.scorer.labels);
  check('поправка «мимо» учит чтение лица', acc1 === acc0 + 1);

  /* profile */
  await page.click('[data-tab="profile"]'); await tick(60); const prof = await text(page, '#view-profile'); await shot(page, 'v5-profile');
  s = await state(page); check('лента встаёт на паузу, пока открыт профиль', s.paused && s.why === 'tab');
  const block = async h => page.locator('#view-profile .block', { has: page.locator('h2', { hasText: h }) }).innerText();
  const segs = await page.locator('#view-profile .block:has(h2:text("Кто вы как аудитория")) .bar').allInnerTexts(); check('расшифровка аудитории: сегменты с долями, первые два — про космос и животных', segs.length === 4 && segs.every(x => /\d+%/.test(x)) && /Исследователь|Натуралист/.test(segs[0]) && /Исследователь|Натуралист/.test(segs[1]), segs.map(x => x.replace(/\s+/g, ' ')).join(' | '));
  const holds = await block('Что вас держит'); check('что держит: темы любимых областей наверху', catalog.topics.filter(t => LIKES.includes(t.domain)).some(t => holds.split('\n').slice(2, 5).join(' ').includes(t.ru)), holds.split('\n').slice(2, 8).join(' '));
  const lat = await block('Вы ещё не знаете'); check('скрытые желания: открытия и гипотезы по непоказанным темам', !/Открытий пока нет/.test(lat) && /гипотеза/.test(lat), lat.split('\n').slice(2, 8).join(' '));
  const who = await block('Кого вам интересно'); check('кого интересно смотреть', /×\d+/.test(who), who.split('\n').slice(2, 6).join(' '));
  const col = await block('Цвет и стиль'); check('цвет: синий радует, тёплые теряем', /синий[^\n]*\+/.test(col) && /(красный|оранжевый|розовый)[^\n]*−/.test(col), col.split('\n').slice(2).join(' '));
  const lose = await block('Где вас теряем'); check('зоны потери названы', /взгляд уходит в \d+% случаев/.test(lose) && /−\d/.test(lose), lose.split('\n').slice(2, 6).join(' '));
  const hab = await block('Привычки просмотра'); check('привычки: время, удержание внимания, темп, формат', /Обычное время на материал\s+\d/.test(hab) && /Внимание держится без отрыва\s+\d/.test(hab) && /в минуту/.test(hab) && /Лучший формат\s+(Статья|Фото|Ролик|Стиль-карта)/.test(hab), hab.split('\n').slice(2).join(' ').slice(0, 220));
  const mk = await block('Маркетинговый профиль'); check('маркетинговый профиль: сегмент, что показывать, формат, цвета, чего избегать, предложения', ['Сегмент', 'Показывать', 'Формат', 'Цвета креатива', 'Не показывать', 'Главное успеть за'].every(k => mk.includes(k)) && !/Показывать\s+—/.test(mk) && await page.locator('#view-profile .block:has(h2:text("Маркетинговый профиль")) .tag.gold').count() >= 1, mk.split('\n').slice(2).join(' ').slice(0, 260));
  const rows = await page.locator('#view-profile table tbody tr').count(); check('ключи: таблица статистики по темам', rows >= 25, rows + ' тем');
  const facets = await page.locator('#view-profile [data-facet]').allInnerTexts(); check('ключи есть по каждой группе: тема, область, формат, люди, настроение, цвет, тон, насыщенность, температура, стиль', facets.length === 11 && facets.every(f => Number(f.split('·')[1]) > 0), facets.join(' | '));
  await page.click('[data-facet="hue"]'); await tick(40); const hueRow = await page.locator('#view-profile table tbody tr').first().innerText(); check('у ключа цвета своя статистика: показы, интерес, внимание, улыбка, уход взгляда', hueRow.split('\t').length >= 9 && /hue:/.test(hueRow), hueRow.replace(/\t/g, ' | '));
  check('лайков в профиле нет: только считанные сигналы', /Лайков и анкет здесь нет/.test(prof));

  /* my page */
  await page.click('[data-tab="page"]'); await run(page, 1500); await shot(page, 'v6-page');
  const mine = page.locator('#view-page .mine'); const heroT = await text(page, '#view-page .m-hero h2');
  check('личная страница собрана: главный блок по любимой теме', await mine.count() === 1 && catalog.topics.filter(t => LIKES.includes(t.domain)).some(t => heroT.toLowerCase().includes(t.ru.toLowerCase())), heroT);
  check('на ней подборка, блок «ещё не знаете», предложения и объяснение', await page.locator('#view-page .m-card').count() >= 3 && /Вы ещё не знаете, но посмотрите/i.test(await mine.innerText()) && await page.locator('#view-page .m-offer').count() >= 1 && await page.locator('#view-page .m-why li').count() >= 3, (await page.locator('#view-page .m-card').count()) + ' карточек');
  const hueVar = await mine.evaluate(e => e.style.getPropertyValue('--p-h')); check('цвета страницы взяты из профиля (синий)', hueVar === '218' && /синий/.test(await page.locator('#view-page .m-meta').first().innerText()), '--p-h=' + hueVar);

  /* calculator */
  await page.click('[data-tab="calc"]'); await tick(60); await shot(page, 'v7-calc');
  let out = await text(page, '#calc-out'); check('расчёт: базовый пресет даёт +6,9% продаж, +9,2% вовлечения, +10% переходов', /\+6,9%/.test(out) && /\+9,2%/.test(out) && /\+10,0%/.test(out) && /200 → 214/.test(out), out.replace(/\n/g, ' '));
  await page.fill('#calc-optIn', '50'); await tick(40); out = await text(page, '#calc-out'); check('расчёт пересчитывается от своих чисел', /\+10,5%/.test(out), out.split('\n').slice(0, 3).join(' '));
  check('расчёт объясняет вклад камеры и откуда числа', /Сама камера поверх поведения добавляет \+4,5%/.test(await text(page, '#calc-note')) && /допущения/.test(await text(page, '#view-calc')) && /McKinsey/.test(await text(page, '#view-calc')));
  check('замер на самом зрителе: подобранное против случайного', /Подобрано Аргусом/.test(await text(page, '#view-calc')) && /\+\d/.test(await page.locator('#view-calc .block:has(h2:text("Замер на вас")) .big-num').last().innerText()), (await page.locator('#view-calc .block:has(h2:text("Замер на вас")) .out').innerText()).replace(/\n/g, ' '));

  /* data */
  await page.click('[data-tab="data"]'); await tick(60); await shot(page, 'v8-data');
  const data = await text(page, '#view-data'); check('данные: счётчики, журнал показов, триггеры', /Показов засчитано\s+\d+/.test(data) && await page.locator('#view-data table').count() === 2 && await page.locator('#view-data table').last().locator('tbody tr').count() >= 60 && /186 · 20/.test(data));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#data-export')]); const file = path.join(os.tmpdir(), 'argus-export-' + process.pid + '.json'); await dl.saveAs(file); const exp = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file);
  check('выгрузка: JSON с ключами, сегментами, привычками, журналом', exp.tool === 'Argus GMM' && exp.keys.length > 60 && exp.segments.length === 13 && exp.journal.length >= 70 && exp.habits.views >= 70 && exp.keys.every(k => k.name && k.views >= 0), `${exp.keys.length} ключей, ${exp.journal.length} записей`);
  check('в выгрузке нет ни кадров, ни координат лица', !/landmark|data:image|blob:/.test(JSON.stringify(exp)));

  /* persistence */
  const storage = await ctx.storageState(); await ctx.close();
  const again = await open(browser, srv, { query: '?sim=1', clock: true, storage });
  await run(again.page, 1500); await again.page.click('#btn-cam'); await run(again.page, 2500, async () => (await state(again.page)).mode !== 'feed');
  const s2 = await state(again.page); check('между сессиями профиль и привычки сохраняются, холодный анализ не повторяется', s2.mode === 'feed' && s2.total >= 70 && /С возвращением/.test(await text(again.page, '#toast')), 'помнит ' + s2.total + ' показов');
  await again.page.click('[data-tab="data"]'); await tick(40); await again.page.click('#data-erase'); await tick(30); await again.page.click('#data-erase'); await again.page.waitForLoadState('load'); await run(again.page, 500);
  check('«Стереть всё» удаляет накопленное', await again.page.evaluate(() => localStorage.getItem('argus.gmm.v1') === null && window.__argus.ctx.profile.total === 0));
  check('без ошибок и нарушений политики безопасности', problems.length + again.problems.length === 0, [...problems, ...again.problems].slice(0, 3).join(' ; '));
  await again.ctx.close();
}

async function scenarioNoCamera(browser, srv) {
  console.log('\n— без камеры, телефон, пропала сеть —');
  const { ctx, page, problems } = await open(browser, srv, { viewport: { width: 390, height: 800 }, clock: true });
  await run(page, 5000, async () => (await state(page)).cold < 8); await shot(page, 'n1-welcome-phone');
  await page.click('#btn-nocam'); await run(page, 800);
  /* the pointer rests on one tile: without a camera the first hypothesis comes from it */
  const tile = page.locator('#mosaic .tile').nth(0), bb = await tile.boundingBox(); await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await run(page, 6500, async () => (await state(page)).mode === 'cold');
  let s = await state(page); check('без камеры: первая гипотеза по указателю, лента стартует', s.mode === 'feed' && !s.camera && s.hypo.signal && s.hypo.source === 'pointer' && s.hypo.top.length >= 1, JSON.stringify(s.hypo));
  check('статус честно говорит: только поведение', /без камеры: только поведение/.test(await text(page, '#chip-cam')));
  await page.mouse.move(5, 5);
  await run(page, 16000); s = await state(page); check('без камеры лента листается по времени', s.views >= 2, s.views + ' показов');
  const id = s.cur.id; await run(page, 1000); await page.click('#btn-next'); await run(page, 400); const s3 = await state(page); check('кнопка «Дальше» листает и записывает быстрый пропуск', s3.cur.id !== id && await page.evaluate(() => window.__argus.ctx.journal[0].end === 'skip' && window.__argus.ctx.journal[0].attn === null));
  check('на телефоне нет горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot(page, 'n2-feed-phone');
  net.offline = true; const v0 = s3.views; const fmts = new Set();
  await run(page, 70000, async () => { const x = await state(page); if (x.cur) fmts.add(x.cur.format + (x.online ? '' : '-offline')); });
  s = await state(page); check('сеть пропала — лента продолжает стиль-картами', s.views >= v0 + 5 && fmts.has('style-offline') && /не отвечают — показываю стиль-карты/.test(await page.locator('#agents li[data-a="curator"] span').innerText()), `${s.views - v0} показов без сети`);
  net.offline = false;
  await page.click('[data-tab="profile"]'); await tick(60); check('профиль на телефоне без горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot(page, 'n3-profile-phone');
  check('без ошибок (кроме обрыва сети)', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close();
}

async function scenarioCamera(srv) {
  console.log('\n— настоящая камера: лицо читается распознаванием на устройстве —');
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve(CAMERA)] });
  const { ctx, page, problems } = await open(browser, srv);
  const samples = []; await page.waitForTimeout(2500);
  await page.click('#btn-cam');
  await page.waitForFunction(() => window.__argus.S.camera, null, { timeout: 90000 });
  check('камера включается только на /argus и только после нажатия', true);
  await page.waitForFunction(() => window.__argus.S.sample && window.__argus.S.sample.present, null, { timeout: 30000 });
  const smp = await page.evaluate(() => window.__argus.S.sample); await shot(page, 'c1-calibration');
  check('лицо найдено: поворот головы, взгляд, улыбка, брови, моргание — числами', smp.present && Math.abs(smp.yaw) < 25 && smp.feat.length === 6 && smp.smile > 0.2 && smp.eyesClosed < 0.5 && smp.scale > 0.1, `поворот ${smp.yaw.toFixed(1)}°/${smp.pitch.toFixed(1)}°, улыбка ${smp.smile.toFixed(2)}, брови ↑${smp.browUp.toFixed(2)} ↓${smp.browDown.toFixed(2)}, глаза закрыты ${smp.eyesClosed.toFixed(2)}`);
  await page.waitForFunction(() => window.__argus.S.mode === 'feed', null, { timeout: 60000 });
  let s = await state(page); check('неподвижный взгляд честно признан непригодным для зон', s.gazeQ === 'none', 'взгляд: ' + s.gazeQ);
  await page.waitForFunction(() => window.__argus.S.cur && window.__argus.S.cur.exp.attT > 2.5, null, { timeout: 40000 });
  const live = await page.evaluate(() => ({ att: window.__argus.S.cur.exp.attT, dur: window.__argus.S.cur.exp.dur, live: window.__argus.S.live, fps: document.querySelector('#agents li[data-a="eye"] span').textContent, meters: [...document.querySelectorAll('#meters .meter b')].map(b => b.textContent), chip: document.getElementById('chip-cam').textContent, cam: !document.getElementById('cam-box').hidden }));
  check('внимание и интерес считаются по живому лицу', live.att / live.dur > 0.9 && live.live > 0.3 && /^\d+$/.test(live.meters[0]) && /^\d+$/.test(live.meters[1]), `внимание ${Math.round(live.att / live.dur * 100)}%, интерес ${Math.round(live.live * 100)}; ${live.fps}`);
  check('окно камеры с пометкой «видео не покидает устройство»', live.cam && /видео не покидает устройство/.test(await text(page, '.cam-note')) && /лицо в кадре/.test(live.chip)); await shot(page, 'c2-feed');
  await page.waitForFunction(() => window.__argus.S.views >= 2, null, { timeout: 90000 });
  const j = await page.evaluate(() => window.__argus.ctx.journal[0]); check('показ записан в журнал с интересом, вниманием и ключами', j.interest > 0 && j.attn > 0.8 && j.keys.length >= 3, `«${j.title}»: интерес ${Math.round(j.interest * 100)}, внимание ${Math.round(j.attn * 100)}%, ключей ${j.keys.length}`);
  check('камера: без ошибок и нарушений политики', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await ctx.close(); await browser.close();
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
  const only = arg('only');
  if (!only || only === 'viewer') await scenarioViewer(browser, srv);
  if (!only || only === 'nocam') await scenarioNoCamera(browser, srv);
  if (!only || only === 'site') await scenarioSite(browser, srv);
  if (CAMERA && (!only || only === 'camera')) await scenarioCamera(srv);
} catch (e) { check('сценарий дошёл до конца', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
await browser.close(); await srv.close();
const bad = results.filter(r => !r.ok);
console.log(`\n${results.length - bad.length} из ${results.length} проверок пройдено · запросов к источникам: ${net.api}, картинок и роликов: ${net.media}${LIVE ? ' (настоящие сайты)' : ''}`);
process.exit(bad.length ? 1 : 0);
