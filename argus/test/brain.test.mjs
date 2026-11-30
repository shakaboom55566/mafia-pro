/* Argus GMM — tests of the logic (no browser): node argus/test/brain.test.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../brain.js';
import { catalog, MOOD, WHO, fieldOfTopic } from '../catalog.js';
import { parseArticles, parsePhotos, parseVideos, sourcesOf, Pool, paletteKeys, plain, tidy, urls } from '../content.js';
import { sampleFrom } from '../sense.js';
import { parseHeaders, headersFor } from './serve.mjs';
import { GATE, GATE_SALT, fingerprint } from '../gate.js';
import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url)), fx = n => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', n), 'utf8'));
B.setFieldOf(fieldOfTopic);
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const face = (o = {}) => ({ present: true, yaw: 0, pitch: 0, smile: 0.05, browUp: 0.05, browDown: 0.03, eyeWide: 0.05, frown: 0.02, sneer: 0.02, eyesClosed: 0.05, scale: 0.2, lookMax: 0, ...o });
const base = () => { const b = new B.Baseline(); for (let i = 0; i < 40; i++) b.add(face(), 0.1); return b; };
/* one showing, the way the page does it: seconds of a given face (10 samples a second), then the unattended tail is cut */
const view = (segments, { camera = true, cap = 10, skip = false, expand = false, end = null } = {}) => { const b = base(), e = new B.Exposure({ camera, cap }); for (const [sec, s, opt] of segments) for (let i = 0; i < Math.round(sec * 10); i++) e.add(camera ? s : null, 0.1, b, opt || {}); e.skipped = skip; e.expanded = expand; e.endedBy = end; e.trim(); return { e, f: e.features(b), b }; };
/* three ways to watch: with a smile to the end, with a still face to the end, a glance and away */
const love = cap => view([[cap, face({ smile: 0.5, browUp: 0.25 })]], { cap, end: 'max' });
const watch = cap => view([[cap, face()]], { cap, end: 'max' });
const leave = cap => view([[1.2, face()], [1.3, face({ yaw: 45 })]], { cap, end: 'away' });

test('каталог: 204 темы в 23 областях, ссылки целы', () => {
  assert.equal(catalog.topics.length, 204); assert.equal(catalog.domains.length, 23); assert.equal(new Set(catalog.topics.map(t => t.id)).size, 204); assert.equal(catalog.archetypes.length, 14);
  for (const t of catalog.topics) { assert.ok(catalog.domain(t.domain), t.id); assert.ok(MOOD[t.mood], t.id + ' mood'); assert.ok(!t.who || WHO[t.who], t.id + ' who'); assert.ok(t.offers.length >= 2 && t.q && t.en, t.id); }
  for (const d of catalog.domains) assert.ok(catalog.topics.filter(t => t.domain === d.id).length >= 6, d.id);
  for (const a of catalog.archetypes) for (const d of Object.keys(a.domains)) assert.ok(catalog.domain(d), a.id + ' ' + d);
  assert.deepEqual(catalog.topicKeys(catalog.topic('coffee')), ['topic:coffee', 'domain:food', 'mood:cozy', 'who:masters']);
  for (const bad of ['политик', 'религи', 'болезн']) assert.ok(!catalog.topics.some(t => t.ru.toLowerCase().includes(bad) || t.q.toLowerCase().includes(bad)), bad);
});

test('случайность с зерном повторяется; бета-распределение сходится к среднему; склонения', () => {
  const a = B.rng(7), b = B.rng(7); for (let i = 0; i < 5; i++) assert.equal(a(), b());
  const r = B.rng(1); let s = 0; for (let i = 0; i < 4000; i++) s += r.beta(8, 2); assert.ok(Math.abs(s / 4000 - 0.8) < 0.02);
  assert.deepEqual([1, 2, 5, 11, 21, 22, 104].map(x => B.plural(x, 'показ', 'показа', 'показов')), ['1 показ', '2 показа', '5 показов', '11 показов', '21 показ', '22 показа', '104 показа']);
});

test('интерес: улыбка до конца > неподвижное лицо до конца > ушёл в начале', () => {
  const sc = new B.Scorer(), l = sc.interest(love(10).f), w = sc.interest(watch(10).f), g = sc.interest(leave(10).f);
  assert.ok(l > 0.75 && l < 0.92, 'love ' + l); assert.ok(w > 0.52 && w < 0.68, 'watch ' + w); assert.ok(g < 0.22, 'leave ' + g);
});

test('интерес не растёт от одного времени и не зависит от того, какой это по счёту показ', () => {
  const sc = new B.Scorer(), w = [8, 10, 18, 30].map(c => sc.interest(watch(c).f));
  assert.ok(Math.max(...w) - Math.min(...w) < 0.01, 'досмотрел с неподвижным лицом — одинаково для любого формата: ' + w.map(x => x.toFixed(2)));
  const b = base(), e = new B.Exposure({ cap: 18 }), live = []; for (let i = 0; i < 170; i++) { e.add(face(), 0.1, b); if (i === 15 || i === 80 || i === 165) live.push(sc.live(e.features(b))); }
  assert.ok(Math.abs(live[0] - live[2]) < 0.02 && live[1] > 0.5 && live[1] < 0.68, 'число на экране при неподвижном лице стоит на месте: ' + live.map(x => x.toFixed(2)));
  const half = sc.interest(view([[9, face()]], { cap: 18, end: 'skip' }).f); assert.ok(half < w[0] - 0.15 && half > 0.2, 'половина — между: ' + half);
});

test('признаки: внимание, отвлечение посреди просмотра, уход в конце не штрафуется дважды, моргания, взгляд мимо', () => {
  const v = view([[2, face()], [1, face({ yaw: 50 })], [2, face()]]);
  assert.ok(Math.abs(v.f.attn - 0.8) < 0.03); assert.equal(v.e.awayCount, 1); assert.ok(Math.abs(v.e.firstAwayAt - 2) < 0.15); assert.ok(v.f.away > 0.9, 'отвлёкся и вернулся');
  const gone = view([[6, face()], [1.3, face({ yaw: 50 })]], { cap: 18, end: 'away' });
  assert.ok(Math.abs(gone.e.dur - 6) < 0.05 && gone.f.attn > 0.99 && gone.f.away === 0 && Math.abs(gone.f.part - 1 / 3) < 0.01, 'хвост без взгляда отрезан, уход виден только в «досмотрено»');
  const sc = new B.Scorer(); assert.ok(sc.interest(gone.f) > 0.15 && sc.interest(gone.f) < 0.3, 'смотрел 6 с из 18 и ушёл: ' + sc.interest(gone.f));
  const off = view([[3, face(), { onCard: false }]]); assert.equal(off.e.attT, 0);
  const b = base(), e = new B.Exposure({}); for (let i = 0; i < 100; i++) e.add(face({ eyesClosed: i % 20 === 0 ? 0.9 : 0.05 }), 0.1, b); assert.equal(e.blinks, 5);
  assert.equal(view([[3, { present: false }]]).e.attT, 0);
  assert.equal(B.attending(face({ eyesClosed: 0.9, closedFor: 2 }), base()), false); assert.equal(B.attending(face({ eyesClosed: 0.9, closedFor: 0.2 }), base()), true); assert.equal(B.attending({ present: false }, base()), false);
});

test('с камерой кнопки в оценку не входят; без камеры — время и кнопки', () => {
  const sc = new B.Scorer(), a = watch(10), b = view([[10, face()]], { cap: 10, expand: true, end: 'max' });
  assert.equal(a.f.action, null); assert.equal(sc.interest(a.f), sc.interest(b.f));
  const full = sc.interest(view([[10, null]], { camera: false, cap: 10 }).f), more = sc.interest(view([[10, null]], { camera: false, cap: 10, expand: true }).f), fast = sc.interest(view([[1.2, null]], { camera: false, cap: 10, skip: true }).f);
  assert.ok(full > 0.6 && full < 0.72 && more > 0.88 && fast < 0.05, [full, more, fast].join(' ')); assert.equal(view([[3, null]], { camera: false }).f.attn, null);
  const late = sc.interest(view([[10, null]], { camera: false, cap: 10, skip: true }).f); assert.equal(late, full, 'без камеры «Дальше» после досмотра — не минус');
});

test('долгая улыбка не становится «нейтральным лицом»', () => {
  const b = base(); for (let i = 0; i < 3000; i++) b.add(face({ smile: i % 10 < 6 ? 0.5 : 0.05 }), 0.1); // five minutes, smiling 60% of the time
  assert.ok(b.m.smile < 0.2, 'нейтральный уровень улыбки ' + b.m.smile); assert.ok(b.rel(face({ smile: 0.5 }), 'smile') > 0.45);
});

test('обучение: поправки зрителя и его собственное поведение сдвигают веса мимики, в пределах', () => {
  const sc = new B.Scorer(), f = love(10).f, before = sc.live(f);
  for (let i = 0; i < 6; i++) sc.learn(f, false);
  assert.ok(sc.live(f) < before - 0.1); assert.equal(sc.labels, 6); assert.ok(sc.accuracy() < 1);
  const back = new B.Scorer(JSON.parse(JSON.stringify(sc))); assert.equal(back.interest(f), sc.interest(f));
  /* a person whose brows go up before they leave, and who smiles before they stay */
  const t = new B.Scorer(), stay = view([[10, face({ smile: 0.5 })]], { cap: 10 }).f, go = view([[2, face({ browUp: 0.6 })]], { cap: 10 }).f;
  for (let i = 0; i < 60; i++) { t.tune(stay, true); t.tune(go, false); }
  assert.ok(t.w.smile > B.PRIOR_W.smile + 0.1 && t.w.surprise < B.PRIOR_W.surprise - 0.3, `улыбка ${t.w.smile.toFixed(2)}, брови ${t.w.surprise.toFixed(2)}`); assert.equal(t.lessons, 120);
  assert.ok(t.w.surprise >= B.PRIOR_W.surprise - 1.2 && t.w.attn === B.PRIOR_W.attn && t.w.dwell === B.PRIOR_W.dwell, 'остальные веса на месте');
});

/* a viewer run through the same steps as the page: choose → show → read → record */
const CAPS = { article: 18, photo: 10, video: 12 };
function session(react, views, seed = 3) {
  const rand = B.rng(seed), p = new B.Profile(), sc = new B.Scorer(), h = new B.Habits(), recent = [], shown = [], journal = []; h.startSession();
  for (let i = 0; i < views; i++) {
    const { topic, how } = B.chooseTopic(catalog.topics, p, { recent, rand }), format = ['article', 'photo', 'video'][i % 3], cap = CAPS[format];
    /* the colour of a showing does not depend on its topic: every second one is blue, the others red */
    const kind = react(topic, i), v = kind === 'love' ? love(cap) : kind === 'watch' ? watch(cap) : leave(cap), interest = sc.interest(v.f), hue = i % 2 ? 'hue:blue' : 'hue:red';
    p.record([...catalog.topicKeys(topic), 'format:' + format], v.f, interest, { how }); p.record([hue], v.f, B.colourValue(p, 'domain:' + topic.domain, interest), { how, count: false }); h.record(v.e, interest, format);
    recent.push(topic.id); shown.push({ topic, how, interest }); journal.push({ how, interest, format });
  }
  return { p, h, shown, journal };
}
const lover = likes => t => (likes.includes(t.domain) ? 'love' : 'leave');

test('рекомендации только по сигналам: любимые области показываются всё чаще, разведка и контроль остаются', () => {
  const { shown } = session(lover(['space', 'animals']), 220), share = a => a.filter(x => ['space', 'animals'].includes(x.topic.domain)).length / a.length;
  const first = share(shown.slice(0, 30)), last = share(shown.slice(-80)), uniform = catalog.topics.filter(t => ['space', 'animals'].includes(t.domain)).length / catalog.topics.length;
  assert.ok(last > 0.6 && last > uniform * 5 && last > first + 0.3, `начало ${first.toFixed(2)} → конец ${last.toFixed(2)}, случайно ${uniform.toFixed(2)}`);
  const tail = shown.slice(-120).map(x => x.how); assert.ok(tail.includes('explore') && tail.includes('random') && tail.includes('exploit'));
  const ctl = shown.filter(x => x.how === 'random').length / (shown.length - 10); assert.ok(ctl > 0.02 && ctl < 0.12, 'контрольных ' + ctl);
});

test('профиль зрителя с ясным вкусом: ключи, надёжность, сегмент, цвет, зоны потери, страница, бриф', () => {
  const { p, h } = session(lover(['tech', 'science']), 200, 11);
  assert.ok(B.signal(p).ok && p.spread() > 0.2);
  const st = p.stat('domain:tech'); assert.ok(st.n >= 8 && st.interest > 0.75 && st.lift > 0.04 && st.sig && st.attn > 0.95 && st.smile > 0.3);
  assert.ok(p.list('topic').length > 40 && p.list('domain').length === 23 && p.list('hue').length === 2 && p.list('mood').length >= 8);
  const seg = B.segments(p, catalog); assert.ok(!seg.flat && seg.confidence > 0.5); assert.deepEqual(seg.list.slice(0, 2).map(s => s.id).sort(), ['explorer', 'techie']); assert.ok(Math.abs(seg.list.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
  const zoo = B.segments(session(lover(['space', 'animals']), 200, 21).p, catalog).list.slice(0, 2).map(s => s.id).sort().join(); assert.equal(zoo, 'explorer,naturalist');
  const lk = B.liked(p, 'topic', 7); assert.ok(lk.length >= 5 && lk.every(s => ['tech', 'science'].includes(catalog.topic(s.key.split(':')[1]).domain)));
  const unseenTech = catalog.topics.find(t => t.domain === 'tech' && !p.get('topic:' + t.id)), unseenKids = catalog.topics.find(t => t.domain === 'kids' && !p.get('topic:' + t.id));
  if (unseenTech && unseenKids) assert.ok(B.predictTopic(unseenTech, p).pred > B.predictTopic(unseenKids, p).pred + 0.2);
  const pal = B.palette(p); assert.ok(!pal.joy.some(s => s.key.startsWith('hue:')) && !pal.lose.some(s => s.key.startsWith('hue:')), 'вкус к темам не выдаётся за вкус к цвету: ' + JSON.stringify(p.list('hue').map(s => [s.key, +s.lift.toFixed(2), s.sig])));
  const lz = B.lossZones(p); assert.ok(lz.length > 0 && lz.every(s => s.lift < 0 && s.sig));
  const plan = B.pagePlan(p, h, catalog); assert.ok(plan.ready && plan.hue === null && plan.why.length >= 3 && plan.why.some(w => /по умолчанию/.test(w)) && ['tech', 'science'].includes(catalog.topic(plan.hero.key.split(':')[1]).domain));
  const taken = new Set([plan.hero.key, ...plan.sections.map(s => s.key)]); for (const s of plan.found) assert.ok(!taken.has(s.key)); for (const x of plan.next) assert.ok(!taken.has('topic:' + x.topic.id));
  const br = B.brief(p, h, catalog); assert.ok(br.ok && br.segment.length === 2 && br.show.length && br.offers.length && br.avoid.length);
  const again = new B.Profile(JSON.parse(JSON.stringify(p))); assert.equal(again.stat('domain:tech').interest, st.interest); assert.equal(again.spread(), p.spread());
});

test('нет сигнала — нет выводов: зритель с неподвижным лицом, зритель, который от всего отворачивается, и три показа', () => {
  for (const [who, react, level] of [['безразличный', () => 'watch', [0.5, 0.7]], ['отвергающий', () => 'leave', [0.05, 0.25]]]) {
    const { p, h } = session(react, 90, 5), sg = B.signal(p);
    assert.ok(!sg.ok && sg.why === 'flat', who + ': ' + JSON.stringify(sg)); assert.ok(p.overall() > level[0] && p.overall() < level[1], who + ' средний ' + p.overall());
    const seg = B.segments(p, catalog); assert.ok(seg.flat && seg.confidence === 0 && seg.why, who + ' сегмент');
    assert.deepEqual(B.liked(p, 'topic'), [], who); assert.deepEqual(B.liked(p, 'domain'), []);
    assert.deepEqual(B.latent(p, catalog), { found: [], next: [] }); assert.deepEqual(B.lossZones(p), []);
    const pal = B.palette(p); assert.ok(!pal.joy.length && !pal.lose.length, who + ' цвет');
    const plan = B.pagePlan(p, h, catalog); assert.ok(!plan.ready && plan.why, who + ' страница'); assert.ok(!B.brief(p, h, catalog).ok, who + ' бриф');
  }
  const { p } = session(lover(['food']), 3, 2); assert.equal(B.signal(p).why, 'few');
});

test('скрытые желания: открытие — тема ВНЕ уже любимых областей, найденная не по профилю; гипотезы — не больше двух на область', () => {
  const surprise = catalog.topics.filter(t => t.domain === 'games').slice(0, 3).map(t => t.id);
  const { p } = session(t => (['space', 'animals'].includes(t.domain) || surprise.includes(t.id) ? 'love' : 'leave'), 260, 9), lat = B.latent(p, catalog, 6);
  assert.ok(lat.found.length >= 1, 'есть открытия'); for (const s of lat.found) { const t = catalog.topic(s.key.split(':')[1]); assert.ok(!['space', 'animals'].includes(t.domain), 'не из любимых: ' + t.id); assert.ok(surprise.includes(t.id) && s.how !== 'gaze' && s.interest > 0.7); }
  const per = {}; for (const x of lat.next) { per[x.topic.domain] = (per[x.topic.domain] || 0) + 1; assert.ok(!p.get('topic:' + x.topic.id)); } assert.ok(Object.values(per).every(v => v <= 2));
});

test('зритель, которому важен цвет, а не тема: синий надёжно радует, красный надёжно теряет, страница синяя', () => {
  const { p, h } = session((t, i) => (i % 2 ? 'love' : 'leave'), 120, 9), pal = B.palette(p);
  assert.equal(pal.joy[0].key, 'hue:blue'); assert.equal(pal.lose[0].key, 'hue:red'); assert.ok(pal.joy[0].sig && pal.joy[0].lift > 0.15, 'синий ' + pal.joy[0].lift);
  assert.ok(B.colourFit(p, ['hue:blue']) > 0.15 && B.colourFit(p, ['hue:red']) < -0.15);
  assert.ok(B.segments(p, catalog).confidence < 0.5, 'к областям он равнодушен'); assert.ok(B.lossZones(p).some(s => s.key === 'hue:red'));
});

test('цвет: надёжность требует трёх показов; влияние темы вычитается', () => {
  const p = new B.Profile(), f = love(10).f, g = leave(10).f;
  for (let i = 0; i < 6; i++) { p.record(['domain:food'], f, 0.85); p.record(['domain:auto'], g, 0.15); }
  p.record(['hue:pink'], f, 0.85, { count: false }); p.record(['hue:pink'], f, 0.85, { count: false });
  assert.equal(p.stat('hue:pink').sig, false, 'два показа — не вывод'); assert.equal(B.palette(p).joy.length, 0);
  assert.ok(Math.abs(B.colourValue(p, 'domain:food', 0.85) - p.overall()) < 0.01 && Math.abs(B.colourValue(p, 'domain:auto', 0.15) - p.overall()) < 0.01, 'цвет любимой темы не получает её заслуг, цвет нелюбимой — её вины');
  assert.equal(B.colourValue(p, 'domain:tech', 0.7), 0.7); assert.equal(B.colourFit(p, ['hue:pink', 'topic:x']), 0);
});

test('привычки: время на материал, удержание, решение «не моё», формат', () => {
  const { h } = session(lover(['food']), 80, 5), s = h.summary();
  assert.equal(s.views, 80); assert.ok(s.medianDwell > 1 && s.medianDwell < 2); assert.ok(s.decision > 1 && s.decision < 1.5, '«не моё» за ' + s.decision); assert.equal(s.tempo, 'fast'); assert.equal(s.formats.length, 3);
  assert.equal(new B.Habits(JSON.parse(JSON.stringify(h))).summary().decision, s.decision);
  assert.equal(session(() => 'watch', 30, 1).h.summary().bestFormat, null, 'без разницы между форматами лучший не называется');
});

test('первые 5 секунд: плитка, собравшая взгляд, даёт фору своей области; фора уступает настоящим просмотрам', () => {
  const p = new B.Profile(), tiles = ['coffee', 'rocket', 'cats', 'chess'].map((id, i) => ({ topic: catalog.topic(id), share: [0.1, 0.6, 0.25, 0.05][i] }));
  const r = B.coldStart(p, tiles, catalog); assert.ok(r.signal); assert.equal(r.top[0].topic.id, 'rocket'); assert.equal(r.top.length, 2);
  assert.ok(p.mean('domain:space') > p.mean('domain:games') + 0.4); assert.equal(p.total, 0); assert.equal(p.shown().length, 0, 'подсказка — не показ');
  const before = p.mean('domain:space'), cold = leave(10); for (let i = 0; i < 3; i++) p.record(['domain:space'], cold.f, 0.1);
  assert.ok(before > 0.85 && p.mean('domain:space') < before - 0.45, 'после трёх настоящих показов: ' + p.mean('domain:space'));
  assert.equal(B.coldStart(new B.Profile(), tiles.map(t => ({ ...t, share: 0 })), catalog).signal, false);
});

test('подбор не ломается на крошечном каталоге', () => {
  const two = catalog.topics.slice(0, 2), p = new B.Profile(), rand = B.rng(2), recent = [];
  for (let i = 0; i < 40; i++) { const r = B.chooseTopic(two, p, { recent, rand }); assert.ok(r.topic && two.includes(r.topic)); recent.push(r.topic.id); p.record(['topic:' + r.topic.id, 'domain:' + r.topic.domain], watch(10).f, 0.6); }
});

test('взгляд: калибровка по точкам находит точку на экране; мёртвый сигнал честно даёт большую ошибку', () => {
  const r = B.rng(5), pts = [[0.5, 0.5], [0.08, 0.12], [0.92, 0.12], [0.92, 0.88], [0.08, 0.88]], S = [];
  const feat = (x, y) => [(x - 0.5) * 0.3 + r.normal() * 0.004, (y - 0.5) * 0.2 + r.normal() * 0.004, (x - 0.5) * 0.8 + r.normal() * 0.02, (0.5 - y) * 0.7 + r.normal() * 0.02, r.normal() * 0.01, r.normal() * 0.01];
  pts.forEach(([x, y], g) => { for (let i = 0; i < 12; i++) S.push({ f: feat(x, y), x, y, g }); });
  const m = B.fitGaze(S); assert.ok(m.err < 0.1, 'err ' + m.err);
  const q = B.predictGaze(m, feat(0.7, 0.3)); assert.ok(Math.hypot(q.x - 0.7, q.y - 0.3) < 0.1);
  const dead = B.fitGaze(S.map(s => ({ ...s, f: [0.01, 0.02, 0, 0, 0.1, 0.1] }))); assert.ok(dead.err > 0.4, 'dead ' + dead.err);
  assert.equal(B.fitGaze(S.slice(0, 4)), null);
});

test('замер на зрителе: подобранное против контрольных случайных показов, без стиль-карт', () => {
  const { journal } = session(lover(['space', 'animals']), 240, 4), t = B.selfTest([...journal, { how: 'explore', interest: 0.01, format: 'style' }, { how: 'exploit', interest: 0.99, format: 'style' }]);
  assert.ok(t.ready && t.chance.n >= 5 && t.chosen.n > 100); assert.ok(t.chosen.mean > t.chance.mean + 0.2 && t.lift > 0.5, `подобрано ${t.chosen.mean.toFixed(2)} · случайно ${t.chance.mean.toFixed(2)}`);
  const none = B.selfTest(session(() => 'watch', 120, 6).journal); assert.ok(Math.abs(none.lift) < 0.05, 'у безразличного зрителя подбор ничего не даёт: ' + none.lift);
  assert.equal(B.selfTest([]).ready, false);
});

test('покупательский интерес: считается по реакции на показанный товар', () => {
  const b = B.buying([{ topic: 'coffee', held: true, looked: true, tapped: true }, { topic: 'pizza', held: true }, { topic: 'rocket', held: false }, { topic: 'nope' }], catalog);
  assert.equal(b[0].domain, 'food'); assert.deepEqual([b[0].shown, b[0].held, b[0].looked, b[0].tapped], [2, 2, 1, 1]); assert.equal(b[1].domain, 'space'); assert.equal(b[1].score, 0); assert.equal(b.length, 2);
});

test('расчёт: два слоя, охват через удешевление показов, потенциальные и непотенциальные', () => {
  const r = B.uplift({ visitors: 10000, baseCR: 0.02, aov: 1500, adImpr: 500000, baseCTR: 0.01, potShare: 0.3, potEng: 0.5, coldEng: 0.1, ...B.UPLIFT_PRESETS.base });
  assert.ok(Math.abs(r.salesLift - (0.9 * 0.06 + 0.1 * 0.15)) < 1e-12); assert.ok(Math.abs(r.extraOrders - 200 * 0.069) < 1e-9); assert.ok(Math.abs(r.extraRevenue - 200 * 0.069 * 1500) < 1e-6);
  assert.ok(Math.abs(r.camPart - 0.009) < 1e-12 && Math.abs(r.behavPart - 0.054) < 1e-12 && Math.abs(r.camShare - 0.015) < 1e-12); assert.ok(Math.abs(r.engagementLift - 0.092) < 1e-12);
  assert.ok(Math.abs(r.reachLift - 0.05) < 1e-12 && Math.abs(r.impr1 - 525000) < 1e-6 && Math.abs(r.clicksLift - (1.05 * 1.1 - 1)) < 1e-12 && Math.abs(r.clicks1 - 5000 * 1.155) < 1e-6);
  assert.ok(Math.abs(r.pot0 - 1500) < 1e-9 && Math.abs(r.pot1 - 1500 * 1.092) < 1e-9 && Math.abs(r.cold0 - 700) < 1e-9 && Math.abs(r.cold1 - 700 * 1.092) < 1e-9); assert.ok(Math.abs(r.optInPerPct - 1 / 9) < 1e-9);
  const zero = B.uplift({ visitors: 1000, baseCR: 0.1, aov: 1, optIn: 0, liftCam: 0.5, liftBehav: 0, engCam: 0, engBehav: 0, ctrLift: 0.2, reachEl: 0, adImpr: 100, baseCTR: 0.1, potShare: 1, potEng: 0.99 });
  assert.equal(zero.salesLift, 0); assert.equal(zero.reachLift, 0); assert.ok(Math.abs(zero.clicksLift - 0.2) < 1e-12); assert.equal(zero.pot1, zero.pot0, 'вовлечь больше, чем есть людей, нельзя — и без роста ничего не меняется');
});

test('материалы: настоящие ответы Википедии и Commons разбираются в карточки с ключами', () => {
  const t = catalog.topic('coffee'), a = parseArticles(fx('articles.json'), t);
  assert.ok(a.length >= 5); assert.equal(a[0].title, 'Кофе'); assert.equal(a[0].text, 'Кофе — напиток из жареных и перемолотых зёрен кофейного дерева или кофейного куста.');
  for (const x of a) { assert.ok(x.img.startsWith('https://') && x.url.startsWith('https://ru.wikipedia.org/') && x.text.length >= 60 && x.text.length <= 301 && x.full.length <= 1101 && x.full.startsWith(x.text.replace(/…$/, '').slice(0, 50))); assert.ok(!/[()[\]́]|араб\.|лат\./.test(x.text), x.text); }
  assert.ok(a.some(x => x.full.length > x.text.length + 100), '«Подробнее» есть что раскрыть'); assert.deepEqual(a[0].keys, ['topic:coffee', 'domain:food', 'mood:cozy', 'who:masters', 'format:article']);
  const sf = catalog.topic('surfing'), v = parseVideos(fx('videos.json'), sf); assert.ok(v.length >= 2); for (const x of v) { assert.match(x.video, /^https:\/\/upload\.wikimedia\.org\/.*\.webm/); assert.equal(x.title, sf.ru); assert.ok(x.sub && x.duration >= 4 && x.keys.includes('format:video') && x.credit.startsWith('Wikimedia Commons')); assert.ok(!/[<>]/.test(x.credit + x.sub + x.text)); }
  assert.equal(v.length, 4, 'ничего из найденного не выброшено'); assert.deepEqual(v.map(x => /^Surfing-10126/.test(x.sub)), [true, false, false, true], 'второй ролик той же серии не выброшен, а ждёт за остальными');
  const cr = catalog.topic('craftsman'), ph = parsePhotos(fx('photos.json'), cr); assert.ok(ph.length >= 3); for (const x of ph) { assert.match(x.img, /^https:\/\/(thumb|upload)\.wikimedia\.org\//); assert.equal(x.title, cr.ru); assert.ok(!/[<>]/.test(x.credit + x.sub + x.text)); }
  assert.equal(parseArticles({ query: { pages: [{ pageid: 1, title: 'x', extract: 'y'.repeat(90), thumbnail: { source: 'http://evil.example/a.jpg', width: 900 } }, { pageid: 2, title: 'z', extract: 'q'.repeat(90), thumbnail: { source: 'https://evil.example/upload.wikimedia.org/a.jpg', width: 900 } }] } }, t).length, 0);
  assert.equal(plain('<a href="x">Имя</a> &amp; <b>Ко</b>'), 'Имя & Ко'); assert.deepEqual(parseArticles(null, t), []);
  assert.equal(tidy('Лесно́й кот (лат. Felis silvestris), или ди́кий кот [fɛlis] — хищное млекопитающее.'), 'Лесной кот, или дикий кот — хищное млекопитающее.'); assert.equal(tidy('Ко́фе (от араб. قهوة‎ [qahwa], через нид. koffie, англ.'), 'Кофе');
  for (const f of ['article', 'photo', 'video', 'tall']) { const u = new URL(urls[f](t, 10)); assert.ok(['ru.wikipedia.org', 'commons.wikimedia.org'].includes(u.hostname)); assert.equal(u.searchParams.get('origin'), '*'); assert.equal(u.searchParams.get('gsroffset'), '10'); assert.ok(![...u.searchParams.values()].some(x => /viewer|profile|interest/i.test(x))); }
});

test('лента роликов: формат «ролик» выбирается почти в девяти случаях из десяти, остальные форматы не исчезают', () => {
  for (const seed of [1, 2, 3]) {
    const rand = B.rng(seed), p = new B.Profile(), c = { video: 0, photo: 0, article: 0, style: 0 }, N = 6000; let since = 0;
    for (let i = 0; i < N; i++) { const f = B.chooseFormat(p, { rand, sinceStyle: since }); c[f]++; since = f === 'style' ? 0 : since + 1; } // the way the page plans the feed
    assert.ok(c.video / N > 0.85 && c.video / N < 0.92, 'роликов ' + (c.video / N).toFixed(3)); assert.ok(c.style / N > 0.04 && c.style / N < 0.09, 'стиль-карт ' + (c.style / N).toFixed(3)); assert.ok(c.photo / N > 0.01 && c.article / N > 0.01, 'фото и статьи остаются');
  }
  const rand = B.rng(4), p = new B.Profile(); for (let i = 0; i < 300; i++) assert.notEqual(B.chooseFormat(p, { rand, available: ['article', 'photo'] }), 'video', 'когда роликов нет, формат «ролик» не назначается');
});

/* The answers of Wikimedia Commons below are real (saved on 2026-11-29, cut down to the fields the page reads): fixtures/commons-clips.json.
   «tall» is the search for portrait clips, «video» — the plain search for clips. */
const clips = fx('commons-clips.json'), ids = j => j.query.pages.slice().sort((a, b) => a.index - b.index).map(p => 'v' + p.pageid);
test('ролики Commons: запрос вертикальных; из настоящих ответов — копии для проигрывателя, признак «вертикальный», ничего лишнего не выброшено', () => {
  const sf = catalog.topic('surfing'), u = new URL(urls.tall(sf, 0)), plainU = new URL(urls.video(sf, 0));
  assert.equal(u.hostname, 'commons.wikimedia.org'); assert.equal(u.searchParams.get('gsrsearch'), 'filetype:video fileh:>1100 filew:<1100 ' + sf.en); assert.equal(plainU.searchParams.get('gsrsearch'), 'filetype:video ' + sf.en); assert.match(u.searchParams.get('viprop'), /derivatives/); assert.match(u.searchParams.get('viprop'), /extmetadata/);
  const tall = parseVideos(clips['surfing:tall'], sf);
  assert.equal(tall.length, 9, 'все девять найденных вертикальных роликов остались'); assert.ok(tall.every(x => x.tall && x.format === 'video' && x.title === sf.ru && x.duration >= 4 && x.best === 0));
  assert.deepEqual(tall.map(x => x.id), ids(clips['surfing:tall']), 'все вертикальные и короче минуты — порядок поиска сохранён');
  for (const x of tall) {
    assert.ok(x.sources.length >= 1 && x.sources.length <= 3 && x.video === x.sources[0].src); assert.match(x.sources[0].type, /^video\/webm; codecs="[a-z0-9., ]+"$/i); assert.match(x.img, /^https:\/\/(thumb|upload)\.wikimedia\.org\//);
    for (const so of x.sources) { assert.match(so.src, /^https:\/\/upload\.wikimedia\.org\//); assert.match(so.type, /^video\/(webm|quicktime)/); } assert.ok(!/[<>]/.test(x.credit + x.sub + x.text));
  }
  const full = tall.filter(x => x.sources.length === 3); assert.ok(full.length >= 5);
  for (const x of full) { assert.match(x.sources[0].src, /\.1080p\.vp9\.webm/, 'первая копия — 608×1080: резкая на телефоне'); assert.equal(x.sources[1].type, 'video/quicktime; codecs="mp4v"', 'вторая — для Safari'); assert.match(x.sources[2].src, /\.480p\.vp9\.webm/); }
  const alone = tall.find(x => /Hannover/.test(x.sub)); assert.deepEqual(alone.sources.map(so => so.type), ['video/webm; codecs="vp9, opus"'], 'у ролика одна копия — сам файл: он показан, а не выброшен');
  assert.ok(tall.some(x => /av01/.test(x.sources[0].type)), 'ролик в AV1 оставлен: решает браузер');
  /* a topic with one long clip and no portrait ones */
  const cf = catalog.topic('coffee'); assert.deepEqual(parseVideos(clips['coffee:tall'], cf), []); const long = parseVideos(clips['coffee:video'], cf); assert.equal(long.length, 1); assert.ok(long[0].duration > 600 && !long[0].tall, 'длинный ролик не выброшен');
  /* what is dropped — only what cannot be played and clips under 4 seconds (made from a real record) */
  const rec = clips['surfing:tall'].query.pages[0], vi = rec.videoinfo[0], one = o => parseVideos({ query: { pages: [{ ...rec, videoinfo: [{ ...vi, ...o }] }] } }, sf);
  assert.equal(one({}).length, 1); assert.equal(one({ duration: 3.9 }).length, 0); assert.equal(one({ duration: 4 }).length, 1); assert.equal(one({ duration: 5400 }).length, 1);
  assert.equal(one({ derivatives: [], mime: 'application/ogg' }).length, 0, 'Theora без перекодированной копии браузеры не играют');
  assert.equal(one({ derivatives: [{ src: vi.url, type: 'application/dash+xml', width: 1080, height: 1920 }], mime: 'video/mpeg' }).length, 0);
  assert.deepEqual(one({ derivatives: [] })[0].sources, [{ src: vi.url, type: 'video/webm' }], 'копий ещё нет — играет сам файл');
  assert.equal(one({ derivatives: [{ src: 'https://evil.example/upload.wikimedia.org/a.webm', type: 'video/webm', width: 608, height: 1080 }, { src: 'http://upload.wikimedia.org/a.webm', type: 'video/webm', width: 608, height: 1080 }], mime: 'video/x' }).length, 0, 'чужой адрес и http — не источник');
  assert.deepEqual(sourcesOf({ derivatives: [{ src: vi.url, type: 'video/webm; codecs="vp9"><script>', width: 608, height: 1080 }] }), [{ src: vi.url, type: 'video/webm' }], 'тип с посторонними знаками обрезан до вида файла');
});

test('ролики Commons: порядок выдачи — отмеченные как лучшие → вертикальные → короткие → порядок поиска', () => {
  const g = catalog.topic('guitar'), wide = parseVideos(clips['guitar:video'], g), order = ids(clips['guitar:video']);
  assert.equal(wide.length, 10); assert.ok(wide.every(x => !x.tall));
  assert.equal(wide[0].best, 2); assert.equal(order.indexOf(wide[0].id), 8, 'избранный ролик Commons стоял в поиске девятым — в ленте он первый'); assert.ok(wide[0].duration > 300, 'и он первый, хотя длинный');
  const short = wide.slice(1).filter(x => x.duration <= 60); assert.deepEqual(wide.slice(1, 1 + short.length), short, 'за ним — короткие'); assert.equal(short.length, 2);
  for (const part of [short, wide.slice(1 + short.length)]) assert.deepEqual(part.map(x => order.indexOf(x.id)), part.map(x => order.indexOf(x.id)).sort((a, b) => a - b), 'внутри группы — порядок поиска');
  /* the two real answers for one topic in one list: the portrait clip goes between the featured one and the short ones */
  const both = { query: { pages: [...clips['guitar:video'].query.pages, ...clips['guitar:tall'].query.pages.map(p => ({ ...p, index: 99 }))] } }, mix = parseVideos(both, g);
  assert.equal(mix.length, 11); assert.deepEqual(mix.slice(0, 4).map(x => [x.best, x.tall, x.duration <= 60]), [[2, false, false], [0, true, true], [0, false, true], [0, false, true]]);
  const cats = parseVideos(clips['cats:video'], catalog.topic('cats')); assert.equal(cats[0].best, 1, '«quality» — тоже отметка, но ниже избранного'); assert.equal(cats.length, 4);
});

const atest = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
await atest('пул: ролик ищется сначала среди вертикальных, потом среди всех; strict, quick, запасной порядок, без повторов, запросы по одному', async () => {
  const rand = B.rng(1); rand.pick = a => a[0];
  const log = [], lines = []; let busy = 0, peak = 0;
  const net = extra => { const starts = []; lines.push(starts); return async url => {
    busy++; peak = Math.max(peak, busy); starts.push(Date.now()); await new Promise(r => setTimeout(r, 5)); busy--;
    const u = new URL(url), q = u.searchParams.get('gsrsearch'), off = u.searchParams.get('gsroffset'), t = catalog.topics.find(x => q.endsWith(' ' + x.en) || q === x.q), kind = /fileh:/.test(q) ? 'tall' : /^filetype:video/.test(q) ? 'video' : /^filetype:bitmap/.test(q) ? 'photo' : 'article';
    log.push(`${t.id}:${kind}:${off}`);
    if (off !== '0') return { batchcomplete: true };
    return (extra && extra[`${t.id}:${kind}`]) || clips[`${t.id}:${kind}`] || (kind === 'photo' ? fx('photos.json') : kind === 'article' ? fx('articles.json') : { batchcomplete: true });
  }; };
  const g = catalog.topic('guitar'), pool = new Pool({ rand, fetchJson: net() }), got = [];
  got.push(await pool.take(g, 'video')); assert.deepEqual(log, ['guitar:tall:0'], 'первый запрос — вертикальные'); assert.ok(got[0].tall && /Barockgitarre/.test(got[0].sub));
  got.push(await pool.take(g, 'video')); assert.deepEqual(log, ['guitar:tall:0', 'guitar:video:0'], 'вертикальные кончились — обычный поиск'); assert.equal(got[1].best, 2, 'из обычных первым идёт избранный');
  for (let i = 0; i < 9; i++) got.push(await pool.take(g, 'video', { strict: true }));
  assert.equal(new Set(got.map(x => x.id)).size, 11, 'одиннадцать разных роликов, ни одного повтора'); assert.ok(got.every(x => x.format === 'video')); assert.equal(log.length, 2, 'пока страница не кончилась, новых запросов нет');
  assert.equal(await pool.take(g, 'video', { strict: true }), null, 'ролики темы кончились: strict не подменяет формат'); assert.deepEqual(log.slice(2), ['guitar:video:10']);
  const other = await pool.take(g, 'video'); assert.equal(other.format, 'photo', 'запасной порядок: ролик → фото → статья'); assert.equal((await pool.take(g, 'article', { strict: true })).format, 'article');
  pool.put(other); assert.equal((await pool.take(g, 'photo')).id, other.id, 'взятое, но не показанное возвращается в очередь своей темы');
  /* quick: no separate request for portrait clips */
  const fast = new Pool({ rand, fetchJson: net() }); log.length = 0; const q = await fast.take(g, 'video', { quick: true }); assert.deepEqual(log, ['guitar:video:0']); assert.equal(q.best, 2);
  /* a topic with no portrait clips and a single plain one; then nothing */
  const cf = catalog.topic('coffee'); log.length = 0; const c1 = await fast.take(cf, 'video', { strict: true }); assert.deepEqual(log, ['coffee:tall:0', 'coffee:video:0']); assert.ok(c1 && c1.duration > 600);
  assert.equal(await fast.take(cf, 'video', { strict: true }), null); assert.equal((await fast.take(cf, 'video')).format, 'photo', 'у темы нет роликов — показывается то, что есть');
  /* a portrait clip that the plain search returns too is handed out once */
  const twice = new Pool({ rand, fetchJson: net({ 'guitar:video': { batchcomplete: true, query: { pages: [...clips['guitar:tall'].query.pages, ...clips['guitar:video'].query.pages.slice(0, 2)] } } }) }), seen = [];
  for (let i = 0; i < 4; i++) { const it = await twice.take(g, 'video', { strict: true }); if (it) seen.push(it.id); } assert.equal(seen.length, 3); assert.equal(new Set(seen).size, 3);
  assert.equal(peak, 1, 'запросы идут по одному'); const gaps = lines.flatMap(st => st.slice(1).map((t, i) => t - st[i])); assert.ok(gaps.length >= 6 && Math.min(...gaps) >= 100, 'с паузой между ними: ' + Math.min(...gaps) + ' мс');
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

/* The entry code is not written in the repository. The test finds it the way anyone could — by trying all four-digit codes
   against the fingerprint — which is also the honest measure of this lock: a latch, not protection. */
const sha = x => crypto.createHash('sha256').update(GATE_SALT + x).digest('hex');
const codes = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0')).filter(c => sha(c) === GATE);
test('вход по коду: ровно один четырёхзначный код подходит к отпечатку, сам код нигде в исходниках не записан', () => {
  assert.equal(codes.length, 1); assert.match(GATE, /^[0-9a-f]{64}$/);
  const root = path.join(here, '..', '..'), files = [...fs.readdirSync(path.join(root, 'argus')).filter(f => /\.(js|html|css|md|sh)$/.test(f)).map(f => path.join(root, 'argus', f)), path.join(root, 'argus/test/e2e.mjs'), path.join(root, 'argus/test/serve.mjs'), fileURLToPath(import.meta.url), path.join(root, 'seo/build-site.mjs'), path.join(root, 'seo/texts.mjs'), path.join(root, 'seo/test-site.mjs'), path.join(root, 'site/_headers'), path.join(root, 'CLAUDE.md')];
  for (const f of files) assert.ok(!new RegExp('(^|[^0-9a-f])' + codes[0] + '([^0-9a-f]|$)', 'm').test(fs.readFileSync(f, 'utf8')), 'код записан открытым текстом в ' + path.relative(root, f));
});
await (async () => {
  const ok = await fingerprint(codes[0]), spaced = await fingerprint(' ' + codes[0] + ' '), bad = await fingerprint(String((Number(codes[0]) + 1) % 10000).padStart(4, '0')), empty = await fingerprint('');
  const longer = await fingerprint(codes[0] + '0'), tail = await fingerprint(codes[0] + ' ');
  test('вход по коду: подходит только сам код — с пробелом, с лишней цифрой, соседний и пустой не подходят', () => { assert.equal(ok, GATE); for (const x of [spaced, tail, longer, bad, empty]) assert.notEqual(x, GATE); });
})();

console.log(`\n${n} tests passed`);
