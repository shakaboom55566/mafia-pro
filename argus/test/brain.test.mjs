/* Argus GMM — tests of the logic (no browser): node argus/test/brain.test.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../brain.js';
import { catalog, MOOD, WHO } from '../catalog.js';
import { parseArticles, parsePhotos, parseVideos, paletteKeys, plain, urls } from '../content.js';
import { sampleFrom } from '../sense.js';
import { parseHeaders, headersFor } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), fx = n => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', n), 'utf8'));
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const face = (o = {}) => ({ present: true, yaw: 0, pitch: 0, smile: 0.05, browUp: 0.05, browDown: 0.03, eyeWide: 0.05, frown: 0.02, sneer: 0.02, eyesClosed: 0.05, scale: 0.2, lookMax: 0, ...o });
const base = () => { const b = new B.Baseline(); for (let i = 0; i < 40; i++) b.add(face(), 0.1); return b; };
/* one showing: seconds of a given face, 10 samples a second */
const view = (segments, { camera = true, ref = 5, skip = false } = {}) => { const b = base(), e = new B.Exposure({ camera, ref }); for (const [sec, s, opt] of segments) for (let i = 0; i < sec * 10; i++) e.add(camera ? s : null, 0.1, b, opt || {}); if (skip) e.skipped = true; return { e, f: e.features(b) }; };

test('каталог: 186 тем в 20 областях, ссылки целы', () => {
  assert.equal(catalog.topics.length, 186); assert.equal(catalog.domains.length, 20); assert.equal(new Set(catalog.topics.map(t => t.id)).size, 186);
  for (const t of catalog.topics) { assert.ok(catalog.domain(t.domain), t.id); assert.ok(MOOD[t.mood], t.id + ' mood'); assert.ok(!t.who || WHO[t.who], t.id + ' who'); assert.ok(t.offers.length >= 2 && t.q && t.en, t.id); }
  for (const d of catalog.domains) assert.ok(catalog.topics.filter(t => t.domain === d.id).length >= 6, d.id);
  for (const a of catalog.archetypes) for (const d of Object.keys(a.domains)) assert.ok(catalog.domain(d), a.id + ' ' + d);
  assert.deepEqual(catalog.topicKeys(catalog.topic('coffee')), ['topic:coffee', 'domain:food', 'mood:cozy', 'who:masters', 'people:yes']);
});

test('случайность с зерном повторяется; бета-распределение сходится к среднему', () => {
  const a = B.rng(7), b = B.rng(7); for (let i = 0; i < 5; i++) assert.equal(a(), b());
  const r = B.rng(1); let s = 0; for (let i = 0; i < 4000; i++) s += r.beta(8, 2); assert.ok(Math.abs(s / 4000 - 0.8) < 0.02);
});

test('интерес: живой просмотр выше нейтрального, нейтральный выше отведённого взгляда', () => {
  const sc = new B.Scorer();
  const engaged = sc.interest(view([[12, face({ smile: 0.6, browUp: 0.3, scale: 0.215 })]]).f);
  const neutral = sc.interest(view([[5, face()]]).f);
  const away = sc.interest(view([[1, face()], [2, face({ yaw: 45 })]]).f);
  const gone = sc.interest(view([[1, face()], [0.6, face({ yaw: 45 })], [0.5, face()], [1.5, face({ lookAway: true })]], { skip: true }).f);
  assert.ok(engaged > 0.85, 'engaged ' + engaged); assert.ok(neutral > 0.4 && neutral < 0.7, 'neutral ' + neutral); assert.ok(away < 0.3, 'away ' + away); assert.ok(gone < away + 0.05 && gone < 0.2, 'gone ' + gone);
  assert.ok(engaged > neutral && neutral > away);
});

test('долгая улыбка не становится «нейтральным лицом»', () => {
  const b = base(); for (let i = 0; i < 3000; i++) b.add(face({ smile: i % 10 < 6 ? 0.5 : 0.05 }), 0.1); // five minutes, smiling 60% of the time
  assert.ok(b.m.smile < 0.15, 'нейтральный уровень улыбки ' + b.m.smile); assert.ok(b.rel(face({ smile: 0.5 }), 'smile') > 0.55);
});

test('признаки: внимание, уход взгляда, моргания, зона взгляда вне карточки', () => {
  const v = view([[2, face()], [1, face({ yaw: 50 })], [2, face()]]);
  assert.ok(Math.abs(v.f.attn - 0.8) < 0.03); assert.equal(v.e.awayCount, 1); assert.ok(Math.abs(v.e.firstAwayAt - 2) < 0.15);
  const off = view([[3, face(), { onCard: false }]]); assert.equal(off.f.attn, 0);
  const b = base(), e = new B.Exposure({}); for (let i = 0; i < 100; i++) e.add(face({ eyesClosed: i % 20 === 0 ? 0.9 : 0.05 }), 0.1, b); assert.equal(e.blinks, 5);
  const absent = view([[3, { present: false }]]); assert.equal(absent.f.conf, 0);
});

test('без камеры: долгий просмотр выше быстрого пролистывания', () => {
  const sc = new B.Scorer(), long = sc.interest(view([[12, null]], { camera: false }).f), fast = sc.interest(view([[1.2, null]], { camera: false, skip: true }).f);
  assert.ok(long > 0.75 && fast < 0.1, long + ' ' + fast); assert.equal(view([[3, null]], { camera: false }).f.attn, null);
});

test('поправки зрителя сдвигают веса и считаются в точность', () => {
  const sc = new B.Scorer(), f = view([[6, face({ smile: 0.6 })]]).f, before = sc.interest(f);
  for (let i = 0; i < 6; i++) sc.learn(f, false);
  assert.ok(sc.interest(f) < before - 0.1); assert.equal(sc.labels, 6); assert.ok(sc.accuracy() < 1);
  const back = new B.Scorer(JSON.parse(JSON.stringify(sc))); assert.equal(back.interest(f), sc.interest(f));
});

/* a viewer who loves two fields and is cold to the rest, watched through the same pipeline as the page uses */
function session(likes, views, seed = 3) {
  const rand = B.rng(seed), p = new B.Profile(), sc = new B.Scorer(), h = new B.Habits(), recent = [], shown = []; h.startSession();
  for (let i = 0; i < views; i++) {
    const { topic, how } = B.chooseTopic(catalog.topics, p, { recent, rand });
    const like = likes.includes(topic.domain), v = like ? view([[9 + rand() * 4, face({ smile: 0.45 + rand() * 0.2, browUp: 0.25 })]]) : view([[1.2, face()], [1.6, face({ yaw: 45 })]]);
    const interest = sc.interest(v.f); p.record([...catalog.topicKeys(topic), 'format:article', like ? 'hue:blue' : 'hue:red'], v.f, interest, { how }); h.record(v.e, interest, 'article');
    recent.push(topic.id); shown.push({ topic, how, interest });
  }
  return { p, h, shown };
}

test('рекомендации только по сигналам: любимые области показываются всё чаще', () => {
  const { shown } = session(['space', 'animals'], 160), share = a => a.filter(x => ['space', 'animals'].includes(x.topic.domain)).length / a.length;
  const first = share(shown.slice(0, 30)), last = share(shown.slice(-60)), uniform = catalog.topics.filter(t => ['space', 'animals'].includes(t.domain)).length / catalog.topics.length;
  assert.ok(last > uniform * 3, `last ${last} vs uniform ${uniform}`); assert.ok(last > first, `${first} → ${last}`);
  assert.ok(shown.slice(-60).some(x => x.how === 'explore'), 'разведка не прекращается');
});

test('подбор не ломается на крошечном каталоге', () => {
  const two = catalog.topics.slice(0, 2), p = new B.Profile(), rand = B.rng(2), recent = [];
  for (let i = 0; i < 40; i++) { const r = B.chooseTopic(two, p, { recent, rand }); assert.ok(r.topic && two.includes(r.topic)); recent.push(r.topic.id); }
});

test('профиль: ключи, сегмент, скрытые желания, цвета, зоны потери', () => {
  const { p, h } = session(['tech', 'science'], 150, 11);
  const st = p.stat('domain:tech'); assert.ok(st.n >= 5 && st.interest > 0.75 && st.lift > 0.2 && st.attn > 0.9 && st.smile > 0.3);
  assert.ok(p.list('topic').length > 30 && p.list('domain').length === 20 && p.list('hue').length === 2 && p.list('mood').length >= 8);
  const seg = B.segments(p, catalog); assert.ok(['techie', 'explorer'].includes(seg.list[0].id) && ['techie', 'explorer'].includes(seg.list[1].id), seg.list.slice(0, 2).map(s => s.id).join());
  const zoo = B.segments(session(['space', 'animals'], 150, 21).p, catalog).list.slice(0, 2).map(s => s.id).sort().join(); assert.equal(zoo, 'explorer,naturalist'); assert.ok(Math.abs(seg.list.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
  const lat = B.latent(p, catalog); assert.ok(lat.found.length > 0 && lat.found.every(s => ['tech', 'science'].includes(catalog.topic(s.key.split(':')[1]).domain)));
  for (const x of lat.next) assert.ok(['tech', 'science'].includes(x.topic.domain) && !p.get('topic:' + x.topic.id));
  const unseenTech = catalog.topics.find(t => t.domain === 'tech' && !p.get('topic:' + t.id)), unseenKids = catalog.topics.find(t => t.domain === 'kids' && !p.get('topic:' + t.id));
  if (unseenTech && unseenKids) assert.ok(B.predictTopic(unseenTech, p).pred > B.predictTopic(unseenKids, p).pred + 0.2);
  const pal = B.palette(p); assert.equal(pal.joy[0].key, 'hue:blue'); assert.equal(pal.lose[0].key, 'hue:red');
  const lz = B.lossZones(p); assert.ok(lz.length > 0 && lz.every(s => s.lift < 0));
  const plan = B.pagePlan(p, h, catalog); assert.ok(plan.ready && plan.hue === 'blue' && plan.why.length >= 2 && ['tech', 'science'].includes(catalog.topic(plan.hero.key.split(':')[1]).domain));
  const br = B.brief(p, h, catalog); assert.ok(br.segment.length === 2 && br.show.length && br.offers.length && br.avoid.length);
  const again = new B.Profile(JSON.parse(JSON.stringify(p))); assert.equal(again.stat('domain:tech').interest, st.interest);
});

test('привычки: своё обычное время на формат, темп, сохранение', () => {
  const { h } = session(['food'], 60, 5), s = h.summary();
  assert.equal(s.views, 60); assert.ok(s.medianDwell > 2 && s.medianDwell < 4); assert.ok(s.span > 0.9 && s.span < 1.6); assert.equal(s.tempo, 'fast');
  assert.equal(h.ref('photo'), 5); assert.ok(h.ref('article') < 9);
  assert.equal(new B.Habits(JSON.parse(JSON.stringify(h))).ref('article'), h.ref('article'));
});

test('первые 5 секунд: плитка, собравшая взгляд, даёт фору своей области', () => {
  const p = new B.Profile(), tiles = ['coffee', 'rocket', 'cats', 'chess'].map((id, i) => ({ topic: catalog.topic(id), share: [0.1, 0.6, 0.25, 0.05][i] }));
  const r = B.coldStart(p, tiles, catalog); assert.ok(r.signal); assert.equal(r.top[0].topic.id, 'rocket'); assert.equal(r.top.length, 2);
  assert.ok(p.mean('domain:space') > p.mean('domain:games') + 0.4); assert.equal(p.total, 0);
  const before = p.mean('domain:space'), cold = view([[1.2, face()], [1.6, face({ yaw: 45 })]]); for (let i = 0; i < 3; i++) p.record(['domain:space'], cold.f, 0.1);
  assert.ok(before > 0.85 && p.mean('domain:space') < 0.25, 'подсказка первых секунд уступает настоящим просмотрам: ' + p.mean('domain:space'));
  assert.equal(B.coldStart(new B.Profile(), tiles.map(t => ({ ...t, share: 0 })), catalog).signal, false);
});

test('взгляд: калибровка по точкам находит точку на экране; мёртвый сигнал честно даёт большую ошибку', () => {
  const r = B.rng(5), pts = [[0.5, 0.5], [0.08, 0.12], [0.92, 0.12], [0.92, 0.88], [0.08, 0.88]], S = [];
  const feat = (x, y) => [(x - 0.5) * 0.3 + r.normal() * 0.004, (y - 0.5) * 0.2 + r.normal() * 0.004, (x - 0.5) * 0.8 + r.normal() * 0.02, (0.5 - y) * 0.7 + r.normal() * 0.02, r.normal() * 0.01, r.normal() * 0.01];
  pts.forEach(([x, y], g) => { for (let i = 0; i < 14; i++) S.push({ f: feat(x, y), x, y, g }); });
  const m = B.fitGaze(S); assert.ok(m.err < 0.1, 'err ' + m.err);
  const q = B.predictGaze(m, feat(0.7, 0.3)); assert.ok(Math.hypot(q.x - 0.7, q.y - 0.3) < 0.1);
  const dead = B.fitGaze(S.map(s => ({ ...s, f: [0.01, 0.02, 0, 0, 0.1, 0.1] }))); assert.ok(dead.err > 0.4, 'dead ' + dead.err);
  assert.equal(B.fitGaze(S.slice(0, 4)), null);
});

test('расчёт: формула двух слоёв', () => {
  const r = B.uplift({ visitors: 10000, baseCR: 0.02, aov: 1500, adClicks: 5000, ...B.UPLIFT_PRESETS.base });
  assert.ok(Math.abs(r.salesLift - (0.9 * 0.06 + 0.1 * 0.15)) < 1e-12); assert.ok(Math.abs(r.extraOrders - 200 * 0.069) < 1e-9); assert.ok(Math.abs(r.extraRevenue - 200 * 0.069 * 1500) < 1e-6);
  assert.ok(Math.abs(r.camPart - 0.009) < 1e-12); assert.ok(Math.abs(r.engagementLift - (0.9 * 0.08 + 0.1 * 0.2)) < 1e-12); assert.equal(r.extraClicks, 500); assert.ok(Math.abs(r.optInForOnePct - 1 / 9) < 1e-9);
  assert.equal(B.uplift({ visitors: 1, baseCR: 0.1, aov: 1, optIn: 0, liftCam: 0.5, liftBehav: 0, engCam: 0, engBehav: 0, ctrLift: 0 }).salesLift, 0);
});

test('материалы: настоящие ответы Википедии и Commons разбираются в карточки с ключами', () => {
  const t = catalog.topic('coffee'), a = parseArticles(fx('articles.json'), t);
  assert.ok(a.length >= 3); assert.equal(a[0].title, 'Кофе'); assert.ok(a[0].img.startsWith('https://') && a[0].url.startsWith('https://ru.wikipedia.org/') && a[0].text.length > 40 && a[0].text.length <= 281);
  assert.deepEqual(a[0].keys, ['topic:coffee', 'domain:food', 'mood:cozy', 'who:masters', 'people:yes', 'format:article']);
  const v = parseVideos(fx('videos.json'), catalog.topic('surfing')); assert.ok(v.length >= 2); for (const x of v) { assert.match(x.video, /^https:\/\/upload\.wikimedia\.org\/.*\.webm/); assert.ok(x.duration >= 4 && x.keys.includes('format:video') && x.credit.startsWith('Wikimedia Commons')); assert.ok(!/[<>]/.test(x.credit + x.title + x.text)); }
  const ph = parsePhotos(fx('photos.json'), catalog.topic('craftsman')); assert.ok(ph.length >= 3); for (const x of ph) { assert.match(x.img, /^https:\/\/(thumb|upload)\.wikimedia\.org\//); assert.ok(!/[<>]/.test(x.credit + x.title + x.text)); }
  assert.equal(parseArticles({ query: { pages: [{ pageid: 1, title: 'x', extract: 'y'.repeat(90), thumbnail: { source: 'http://evil.example/a.jpg', width: 900 } }, { pageid: 2, title: 'z', extract: 'q'.repeat(90), thumbnail: { source: 'https://evil.example/upload.wikimedia.org/a.jpg', width: 900 } }] } }, t).length, 0);
  assert.equal(plain('<a href="x">Имя</a> &amp; <b>Ко</b>'), 'Имя & Ко'); assert.deepEqual(parseArticles(null, t), []);
  for (const f of ['article', 'photo', 'video']) { const u = new URL(urls[f](t, 10)); assert.ok(['ru.wikipedia.org', 'commons.wikimedia.org'].includes(u.hostname)); assert.equal(u.searchParams.get('origin'), '*'); assert.equal(u.searchParams.get('gsroffset'), '10'); }
});

test('цвет картинки → ключи', () => {
  const fill = (r, g, b) => { const a = new Uint8ClampedArray(64 * 4); for (let i = 0; i < a.length; i += 4) { a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; } return a; };
  assert.deepEqual(paletteKeys(fill(220, 30, 30)), ['hue:red', 'tone:mid', 'sat:vivid', 'temp:warm']);
  assert.deepEqual(paletteKeys(fill(20, 40, 120)), ['hue:blue', 'tone:dark', 'sat:vivid', 'temp:cool']);
  assert.deepEqual(paletteKeys(fill(235, 235, 235)), ['hue:neutral', 'tone:light', 'sat:muted', 'temp:neutral']);
  assert.deepEqual(paletteKeys(fill(250, 215, 120)).slice(0, 2), ['hue:yellow', 'tone:light']);
  assert.deepEqual(paletteKeys(new Uint8ClampedArray(16)), []);
});

test('кадр без лица и кадр с лицом', () => {
  assert.equal(sampleFrom({ faceLandmarks: [] }, 5).present, false); assert.equal(sampleFrom(null, 5).present, false);
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })); Object.assign(lm[33], { x: 0.40 }); Object.assign(lm[133], { x: 0.46 }); Object.assign(lm[362], { x: 0.54 }); Object.assign(lm[263], { x: 0.60 }); Object.assign(lm[468], { x: 0.445 }); Object.assign(lm[473], { x: 0.585 });
  const s = sampleFrom({ faceLandmarks: [lm], faceBlendshapes: [{ categories: [{ categoryName: 'mouthSmileLeft', score: 0.8 }, { categoryName: 'mouthSmileRight', score: 0.6 }, { categoryName: 'eyeBlinkLeft', score: 1 }, { categoryName: 'eyeBlinkRight', score: 1 }] }], facialTransformationMatrixes: [{ data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] }, 9, 1);
  assert.ok(s.present && Math.abs(s.smile - 0.7) < 1e-9 && s.eyesClosed === 1 && s.yaw === 0 && s.pitch === 0); assert.ok(Math.abs(s.feat[0] - 0.25) < 1e-9, 'зрачки сдвинуты вправо: ' + s.feat[0]); assert.ok(Math.abs(s.scale - 0.2) < 1e-9);
});

test('сайт: камера разрешена только на /argus, там же своя строгая политика; остальной сайт без изменений', () => {
  const rules = parseHeaders(fs.readFileSync(path.join(here, '../../site/_headers'), 'utf8'));
  for (const p of ['/', '/ru/', '/ru/roles/don/', '/version.json', '/cards/ru/don.png', '/argusx/', '/argus']) { const h = headersFor(rules, p); assert.equal(h['permissions-policy'], 'camera=(), microphone=(), geolocation=(), payment=()', p); assert.match(h['content-security-policy'], /^frame-ancestors 'self' https:\/\/web\.telegram\.org/, p); assert.equal(h['x-robots-tag'], undefined, p); }
  for (const p of ['/argus/', '/argus/app.js', '/argus/vendor/wasm/vision_wasm_internal.wasm']) {
    const h = headersFor(rules, p); assert.equal(h['permissions-policy'], 'camera=(self), microphone=(), geolocation=(), payment=()', p); assert.match(h['x-robots-tag'], /noindex/);
    const csp = h['content-security-policy']; assert.match(csp, /^default-src 'none'/); assert.match(csp, /script-src 'self' 'wasm-unsafe-eval';/); assert.match(csp, /connect-src 'self' https:\/\/ru\.wikipedia\.org https:\/\/commons\.wikimedia\.org;/); assert.match(csp, /frame-ancestors 'none'/); assert.ok(!/unsafe-eval'(?<!wasm-unsafe-eval')|\*\s|http:/.test(csp), csp);
  }
  assert.equal(headersFor(rules, '/argus/vendor/face_landmarker.task')['cache-control'], 'public, max-age=604800'); assert.equal(headersFor(rules, '/argus/')['cache-control'], 'no-cache');
});

console.log(`\n${n} tests passed`);
