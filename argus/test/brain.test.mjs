/* Argus GMM — tests of the logic (no browser): node argus/test/brain.test.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../brain.js';
import { catalog, MOOD, WHO, fieldOfTopic } from '../catalog.js';
import { parseArticles, parsePhotos, parseVideos, sourcesOf, Pool, paletteKeys, plain, tidy, urls } from '../content.js';
import { sampleFrom, namesCheck, noseFrom, calmFace, CALM } from '../sense.js';
import { parseHeaders, headersFor } from './serve.mjs';
import { GATE, GATE_SALT, fingerprint } from '../gate.js';
import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url)), fx = n => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', n), 'utf8'));
B.setFieldOf(fieldOfTopic);
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
/* a calm face the way the real model gives it (sense.js → CALM): drawn brows near a third, narrowed lids near a half — not zeros */
const face = (o = {}) => ({ present: true, yaw: 0, pitch: 0, roll: 0, ...calmFace(), scale: 0.2, lookMax: 0, ...o });
const base = () => { const b = new B.Baseline(); for (let i = 0; i < 40; i++) b.add(face(), 0.1); return b; };
/* one showing, the way the page does it: seconds of a given face (10 samples a second), then the unattended tail is cut */
const view = (segments, { camera = true, cap = 10, skip = false, expand = false, end = null } = {}) => { const b = base(), e = new B.Exposure({ camera, cap }); for (const [sec, s, opt] of segments) for (let i = 0; i < Math.round(sec * 10); i++) e.add(camera ? s : null, 0.1, b, opt || {}); e.skipped = skip; e.expanded = expand; e.endedBy = end; e.trim(); return { e, f: e.features(b), b }; };
/* three ways to watch: with a smile to the end, with a still face to the end, a glance and away */
const love = cap => view([[cap, face({ smile: 0.5, browUp: 0.25 })]], { cap, end: 'max' });
const watch = cap => view([[cap, face()]], { cap, end: 'max' });
const leave = cap => view([[1.2, face()], [1.3, face({ yaw: 45 })]], { cap, end: 'away' });
/* and two ways to watch to the end without liking it: with a wrinkled nose, and with heavy lids, drawn back from the screen */
const grim = cap => view([[cap, face({ sneer: 0.55, upperLipUp: 0.4 })]], { cap, end: 'max' });
const dull = cap => view([[cap, face({ eyesClosed: 0.4, lidLow: 0.8, scale: 0.18 })]], { cap, end: 'max' });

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

/* ───────── the whole face: brows and forehead, lids, cheeks, nose, lips, chin, jaw — and the head in place of the ears ───────── */
const read = (o, b = base()) => B.expressions(face(o), b);
/* movements the way the real model gives them — a rise of one number takes others with it:
   raised brows and wide-open eyes send «brows drawn» and «lids narrowed» DOWN from their calm third and half; lowered lids send «narrowed» up */
const UP = { browUp: 0.6, browOuter: 0.6, browInner: 0.3, browDown: 0, eyeSquint: 0.17, lidLow: 0.34 }, WIDE = { eyeWide: 0.2, eyeSquint: 0.03, lidLow: 0.18 };
const SQUINT = { eyeSquint: 0.9 }, DRAWN = { browDown: 0.85 }, HEAVY = { eyesClosed: 0.4, lidLow: 0.8, eyeSquint: 0.72 };
/* the nose by the points of the face: the wings up, the brows down and the tip up, each by so much (0.08 = a hundredth of the width of the face) */
const NOSE = (w, br = w, t = w) => ({ noseWing: CALM.noseWing + w, noseBrow: CALM.noseBrow + br, noseTip: CALM.noseTip + t });
const lead = e => Object.entries(e).filter(([k]) => k !== 'tilt').sort((x, y) => y[1] - x[1])[0][0];
/* a head that swings: deg degrees each way, hz times a second — fed to one showing the way the page does it */
const swing = (axis, deg, hz, sec, cap = 10) => { const b = base(), e = new B.Exposure({ cap }); for (let i = 0; i < sec * 10; i++) e.add(face({ [axis]: deg * Math.sin(2 * Math.PI * hz * i / 10) }), 0.1, b); for (let i = sec * 10; i < cap * 10; i++) e.add(face(), 0.1, b); e.endedBy = 'max'; return { e, f: e.features(b), b }; };

/* The calm level. With the numbers a real calm face has (brows drawn 0.33, lids narrowed 0.48) a movement can push a number DOWN as
   well as up — and the level must stay where it was either way. */
const calmReads = b => ({ zones: B.zones(face(), b).filter(z => z.on.length).map(z => z.ru + ': ' + z.text), tags: Object.entries(B.expressions(face(), b)).filter(([k, v]) => B.FACE_RU[k] && v >= 0.2).map(([k]) => B.FACE_RU[k]) });
const interestOfCalm = b => { const e = new B.Exposure({ cap: 10 }); for (let i = 0; i < 100; i++) e.add(face(), 0.1, b); return new B.Scorer().interest(e.features(b)); };
const feeder = b => (o, sec) => { const s = face(o); for (let i = 0; i < Math.round(sec * 10); i++) b.add(s, 0.1); };
test('уровень покоя не уезжает от коротких движений ни вверх, ни вниз: после бровей вверх и раскрытых глаз спокойное лицо остаётся спокойным, интерес тот же', () => {
  assert.ok(CALM.browDown >= 0.3 && CALM.eyeSquint >= 0.45, 'покой сценарного лица — как у настоящей модели, не нули');
  const b = new B.Baseline(), feed = feeder(b); feed({}, 20);
  assert.ok(Math.abs(b.m.browDown - CALM.browDown) < 1e-9 && Math.abs(b.m.eyeSquint - CALM.eyeSquint) < 1e-9); const i0 = interestOfCalm(b); assert.deepEqual(calmReads(b), { zones: [], tags: [] });
  /* three times the brows go up for two seconds, twice the eyes open wide: «brows drawn» and «lids narrowed» fall to nothing each time */
  for (let i = 0; i < 3; i++) { feed(UP, 2); feed({}, 10); } for (let i = 0; i < 2; i++) { feed(WIDE, 2); feed({}, 10); }
  assert.ok(Math.abs(b.m.browDown - CALM.browDown) < 0.01 && Math.abs(b.m.eyeSquint - CALM.eyeSquint) < 0.01, `уровень покоя: брови ${b.m.browDown.toFixed(3)}, веки ${b.m.eyeSquint.toFixed(3)}`);
  assert.deepEqual(calmReads(b), { zones: [], tags: [] }, 'спокойное лицо после движений'); assert.equal(interestOfCalm(b), i0, 'и интерес к спокойно досмотренному тот же');
  /* and upwards: smiles, drawn brows, a squint, an open mouth, heavy lids — six seconds each, four seconds of calm between, twenty in a row */
  const kinds = [{ smile: 0.6, browDown: 0.5 }, DRAWN, SQUINT, { jawOpen: 0.5 }, HEAVY, UP, WIDE, { lipPress: 0.6 }, { lipPucker: 0.6 }, { smile: 0.95, eyeSquint: 0.3 }];
  for (let i = 0; i < 20; i++) { feed(kinds[i % kinds.length], 6); feed({}, 4); }
  assert.deepEqual(calmReads(b), { zones: [], tags: [] }, 'после двадцати разных выражений'); assert.equal(interestOfCalm(b), i0);
  for (const k of B.MOVES) assert.ok(Math.abs(b.m[k] - face()[k]) < 0.03, `уровень «${k}» ушёл: ${b.m[k].toFixed(3)} при покое ${face()[k]}`);
  /* no rest at all for more than three minutes: one expression after another, ten seconds each */
  const c = new B.Baseline(), feedC = feeder(c); feedC({}, 20); for (let i = 0; i < 20; i++) feedC(kinds[i % kinds.length], 10);
  assert.deepEqual(calmReads(c), { zones: [], tags: [] }, 'после трёх минут без единой паузы'); assert.equal(interestOfCalm(c), i0);
  /* a long calm, then long movements: the level that had rested for minutes must not run after a ten-second movement */
  const d = new B.Baseline(), feedD = feeder(d); feedD({}, 300); feedD(UP, 10); assert.ok(Math.abs(d.m.browDown - CALM.browDown) < 0.01, 'сразу после десяти секунд поднятых бровей: ' + d.m.browDown.toFixed(3)); feedD({}, 3); feedD(WIDE, 10); feedD({}, 1);
  assert.ok(Math.abs(d.m.eyeSquint - CALM.eyeSquint) < 0.015); assert.deepEqual(calmReads(d), { zones: [], tags: [] });
  /* the trembling of a real camera and blinks do not move it either, and do not stop it from standing still */
  const t = new B.Baseline(), r = B.rng(5); for (let i = 0; i < 1800; i++) { const s = face(); for (const k of B.MOVES) s[k] = Math.max(0, s[k] + r.normal() * 0.03); if (i % 40 < 2) s.eyesClosed = 0.9; t.add(s, 0.1); }
  assert.ok(Math.abs(t.m.browDown - CALM.browDown) < 0.02 && Math.abs(t.m.eyeSquint - CALM.eyeSquint) < 0.02 && Math.abs(t.m.eyesClosed - CALM.eyesClosed) < 0.03); assert.deepEqual(calmReads(t), { zones: [], tags: [] });
});

test('уровень покоя — лицо, которое человек носит чаще всего: ни ровная улыбка, ни двадцать минут улыбок подряд покоем не становятся; калибровка, заставшая улыбку или раскрытые глаза, выправляется за полминуты покоя — по всем числам сразу', () => {
  /* the first four seconds are the calibration: the face seen longest, so a blink or a second of a grin in them changes nothing */
  const a = new B.Baseline(), feedA = feeder(a); feedA({}, 1.5); feedA({ smile: 0.6 }, 1); feedA({ eyesClosed: 0.9 }, 0.3); feedA({}, 1.2);
  assert.ok(Math.abs(a.m.smile - CALM.smile) < 1e-9 && Math.abs(a.m.eyesClosed - CALM.eyesClosed) < 1e-9, 'самое частое, а не среднее');
  /* a smile held for a minute and a half without a break is the same smile at its end */
  const e = new B.Baseline(), feedE = feeder(e); feedE({}, 8); const s0 = read({ smile: 0.6 }, e).smile; feedE({ smile: 0.6 }, 90); assert.equal(read({ smile: 0.6 }, e).smile, s0, 'полторы минуты ровной улыбки');
  /* a fan: twenty minutes of one favourite clip after another — thirteen seconds of a smile with raised brows, under three seconds of calm */
  const d = new B.Baseline(), feedD = feeder(d), fan = { smile: 0.5, browUp: 0.25, eyeSquint: 0.4, lipRoll: 0.01 }; feedD({}, 8); const f0 = read(fan, d); for (let i = 0; i < 77; i++) { feedD(fan, 13); feedD({}, 2.6); }
  assert.ok(Math.abs(read(fan, d).smile - f0.smile) < 0.01 && Math.abs(read(fan, d).surprise - f0.surprise) < 0.01, `улыбка в начале ${f0.smile.toFixed(2)}, через двадцать минут ${read(fan, d).smile.toFixed(2)}`); assert.deepEqual(calmReads(d), { zones: [], tags: [] });
  /* slow changes close to the level (light, tiredness) are followed: the calm face stays calm when a number creeps by 0.07 over two minutes */
  const g = new B.Baseline(), feedG = feeder(g); feedG({}, 8); for (let i = 0; i <= 120; i++) feedG({ eyeSquint: CALM.eyeSquint + 0.07 * i / 120, browDown: CALM.browDown - 0.07 * i / 120 }, 1);
  assert.ok(Math.abs(g.m.eyeSquint - (CALM.eyeSquint + 0.07)) < 0.03 && Math.abs(g.m.browDown - (CALM.browDown - 0.07)) < 0.03, `уровень пошёл за лицом: ${g.m.eyeSquint.toFixed(3)}, ${g.m.browDown.toFixed(3)}`);
  /* the calibration caught a smile: the level stands too high — and comes down once the calm face has rested for twenty seconds */
  const c = new B.Baseline(), feedC = feeder(c); feedC({ smile: 0.6 }, 4); assert.ok(read({ smile: 0.6 }, c).smile < 0.05); feedC({}, 15); assert.ok(c.m.smile > 0.5, 'пятнадцати секунд мало'); feedC({}, 10);
  assert.ok(c.m.smile < 0.1 && read({ smile: 0.6 }, c).smile > 0.5, 'после двадцати пяти секунд покоя улыбка читается: ' + read({ smile: 0.6 }, c).smile.toFixed(2));
  /* but an expression — raised brows held for a minute, lowered lids for forty seconds — moves nothing, however little calm came before it,
     and neither does a face seen half-turned */
  const h = new B.Baseline(), feedH = feeder(h); feedH({}, 8); feedH(UP, 60); assert.ok(Math.abs(h.m.browDown - CALM.browDown) < 1e-9 && Math.abs(h.m.eyeSquint - CALM.eyeSquint) < 1e-9, 'минута поднятых бровей'); feedH({ ...HEAVY, browDown: 0.1 }, 40); assert.ok(Math.abs(h.m.browDown - CALM.browDown) < 1e-9, 'сорок секунд опущенных век');
  feedH({ yaw: 20, eyeSquint: 0.3 }, 40); assert.ok(Math.abs(h.m.eyeSquint - CALM.eyeSquint) < 1e-9, 'сорок секунд вполоборота');
  /* a calibration that caught the eyes wide open reads the calm face as a squint — for the first twenty seconds of calm, no longer */
  const b = new B.Baseline(), feed = feeder(b); feed(WIDE, 4); assert.ok(calmReads(b).zones.join().includes('прищур'), 'сразу после такой калибровки спокойное лицо читается неверно');
  feed({}, 25); assert.ok(Math.abs(b.m.eyeSquint - CALM.eyeSquint) < 1e-9 && Math.abs(b.m.lidLow - CALM.lidLow) < 1e-9, 'через двадцать пять секунд покоя уровень — спокойное лицо: ' + b.m.eyeSquint.toFixed(3)); assert.deepEqual(calmReads(b), { zones: [], tags: [] });
  /* … or at once, when the camera is switched on again: that is a new calibration */
  const k = new B.Baseline(), feedK = feeder(k); feedK(WIDE, 4); k.reset(); assert.equal(k.ready(), false); feedK({}, 4); assert.ok(Math.abs(k.m.eyeSquint - CALM.eyeSquint) < 1e-9); assert.deepEqual(calmReads(k), { zones: [], tags: [] });
  /* a level saved and read back goes on from where it stood */
  const j = new B.Baseline(JSON.parse(JSON.stringify(k))); assert.ok(j.ready() && Math.abs(j.m.browDown - CALM.browDown) < 1e-9); feeder(j)(UP, 20); feeder(j)({}, 1); assert.ok(Math.abs(j.m.browDown - CALM.browDown) < 1e-9); assert.deepEqual(calmReads(j), { zones: [], tags: [] });
});

/* The numbers below are what the real model gave ON THE PAGE for one face and its altered copies (films of the second review: the calm
   face, brows lifted a little, eyes opened a little, a broad smile, an open mouth, pressed lips; the photograph's own smile) —
   only the numbers that differ from the calm face by more than a hundredth are written out */
const REAL = { browDown: 0.331, eyeSquint: 0.488, eyesClosed: 0.09, lidLow: 0.56, noseWing: 1.35, noseBrow: 2.91, noseTip: 1.31, lipPress: 0.1, lipPucker: 0.04, jawOpen: 0.02, browUp: 0.01, browOuter: 0.01, eyeWide: 0.01, smile: 0 };
const MILD_BROWS = { browUp: 0.04, browOuter: 0.04, eyeWide: 0.06, eyesClosed: 0.01, browDown: 0.127, eyeSquint: 0.094, lidLow: 0.26, noseWing: 1.24, noseBrow: 2.63, noseTip: 1.05, lipPucker: 0.02 };
const MILD_EYES = { eyeWide: 0.09, eyesClosed: 0.01, eyeSquint: 0.07, lidLow: 0.27, noseWing: 1.45, noseBrow: 2.82, noseTip: 1.29, lipPress: 0.14, lipPucker: 0.01 };
const BROAD = { smile: 0.99, browDown: 0.64, eyeSquint: 0.34, eyesClosed: 0.12, lidLow: 0.54, noseWing: 2.02, noseBrow: 3.0, noseTip: 1.62, lipPress: 0.25, lipPucker: 0.01, jawOpen: 0 };
const PHOTO_SMILE = { smile: 0.572, browDown: 0.448, eyeSquint: 0.351, eyesClosed: 0.07, lidLow: 0.53, noseWing: 1.68, noseBrow: 3.03, noseTip: 1.51, lipPress: 0.13, lipPucker: 0, jawOpen: 0 };
const JAW = { jawOpen: 0.32, browDown: 0.45, eyeSquint: 0.47, lidLow: 0.54, noseBrow: 3.08, lipPress: 0.02 }, PRESSED = { smile: 0.04, jawOpen: 0, browDown: 0.47, eyeSquint: 0.34, noseWing: 1.47, noseBrow: 3.1, lipPress: 0.19, lipPucker: 0 };
test('уровень покоя и зритель, который не бывает спокоен: двадцать пять минут подряд — улыбка на любимом, сморщенный нос или тяжёлые веки на остальном, ни секунды спокойного лица — уровень стоит, улыбка остаётся улыбкой', () => {
  const b = base(), lvl = JSON.stringify(b.m), love = face({ smile: 0.5, cheekRaise: 0.3, browUp: 0.25 }), sour = face({ sneer: 0.55, upperLipUp: 0.4 }), dull = face({ eyesClosed: 0.4, lidLow: 0.8, eyeSquint: 0.72, scale: 0.18 });
  for (let n = 0; n < 75; n++) { const s = n % 5 < 3 ? love : n % 2 ? sour : dull; for (let i = 0; i < 300; i++) b.add(s, 1 / 15); } // 75 showings of twenty seconds
  for (const k of B.MOVES) assert.ok(Math.abs(b.m[k] - JSON.parse(lvl)[k]) < 1e-9, 'уровень сдвинулся: ' + k + ' ' + b.m[k]);
  assert.ok(B.expressions(love, b).smile > 0.7 && B.expressions(sour, b).disgust > 0.6 && B.expressions(dull, b).bored > 0.6 && B.zones(face(), b).every(z => !z.on.length));
});

test('уровень покоя не уезжает от слабого движения, которое длится (числа настоящей модели): после 26 секунд слегка поднятых бровей или слегка раскрытых глаз спокойное лицо — в покое, интерес тот же, улыбка не морщит нос, открытый рот и сжатые губы не сводят брови', () => {
  const real = (o = {}) => face({ ...REAL, ...o }), says = (b, o) => B.zones(real(o), b).filter(z => z.on.length).map(z => z.ru + ': ' + z.on.join(', ')).join(' · '), tags = (b, o) => Object.entries(B.expressions(real(o), b)).filter(([k, v]) => B.FACE_RU[k] && v >= 0.2).map(([k]) => B.FACE_RU[k]).join();
  const own = (b, o) => { const e = new B.Exposure({ cap: 10 }); for (let i = 0; i < 100; i++) e.add(real(o), 0.1, b); return new B.Scorer().interest(e.features(b)); };
  const fed = b => (o, sec) => { const s = real(o); for (let i = 0; i < Math.round(sec * 15); i++) b.add(s, 1 / 15); };
  for (const [name, mild] of [['брови', MILD_BROWS], ['глаза', MILD_EYES]]) for (const before of [29, 6]) { // the model loads in three seconds — or, on a slow phone, in twenty-six
    const b = new B.Baseline(), feed = fed(b); feed({}, before); const i0 = own(b, {}), m0 = { ...b.m };
    assert.equal(says(b, mild), '', name + ': пока слабое движение длится, панель показывает покой — а два числа упали на 0,2–0,4'); feed(mild, 26);
    for (const k of B.MOVES.concat('lidLow', 'noseWing', 'noseBrow', 'noseTip')) assert.ok(Math.abs(b.m[k] - m0[k]) < 1e-9, `${name}, ${before} с покоя до движения: уровень «${k}» ушёл с ${m0[k]} на ${b.m[k]}`);
    feed({}, 2); assert.equal(says(b, {}), '', name + ': спокойное лицо после движения'); assert.equal(tags(b, {}), ''); assert.equal(own(b, {}), i0, 'и тот же интерес');
    assert.equal(says(b, BROAD), 'Губы: улыбка, сжаты', 'широкая улыбка после него: нос не «сморщен»'); assert.equal(tags(b, BROAD), 'радость');
    assert.equal(says(b, JAW), 'Челюсть: приоткрыта', 'открытый рот: брови не «сведены»'); assert.equal(says(b, PRESSED), '', 'сжатые губы (слабо): брови не «сведены»');
  }
  /* where this ends, said as it is: a mild movement held for longer than half a minute AND for more than twice as long as the face was
     calm before it becomes the level — it cannot be told from a calm face — and the calm face then reads off until it has been back twice as long */
  const b = new B.Baseline(), feed = fed(b); feed({}, 20); feed(MILD_BROWS, 35); assert.ok(Math.abs(b.m.eyeSquint - REAL.eyeSquint) < 1e-9, '35 секунд после 20 секунд покоя — ещё нет'); feed(MILD_BROWS, 10);
  assert.ok(Math.abs(b.m.eyeSquint - MILD_BROWS.eyeSquint) < 1e-9, '45 секунд после 20 секунд покоя — уровень ушёл'); assert.ok(says(b, {}).includes('прищур')); feed({}, 60); assert.ok(says(b, {}).includes('прищур'), 'минуты покоя ещё мало'); feed({}, 40); assert.equal(says(b, {}), '', 'через сто секунд покоя уровень вернулся');
  /* after five minutes of calm the same movement has to last four minutes — and a real change of the calm face (another light) is taken in then */
  const l = new B.Baseline(), feedL = fed(l); feedL({}, 300); feedL(MILD_EYES, 180); assert.ok(Math.abs(l.m.eyeSquint - REAL.eyeSquint) < 1e-9, 'три минуты после пяти минут покоя — уровень на месте'); feedL(MILD_EYES, 90); assert.ok(Math.abs(l.m.eyeSquint - MILD_EYES.eyeSquint) < 1e-9, 'четыре с половиной минуты — новое спокойное лицо принято');
});

test('калибровка застала улыбку (числа настоящей модели): через полминуты спокойного лица уровень — спокойное лицо по ВСЕМ числам, включая веки и нос; до того оно читается со сдвигом', () => {
  const real = (o = {}) => face({ ...REAL, ...o }), says = (b, o) => B.zones(real(o), b).filter(z => z.on.length).map(z => z.ru + ': ' + z.on.join(', ')).join(' · ');
  const own = (b, o) => { const e = new B.Exposure({ cap: 10 }); for (let i = 0; i < 100; i++) e.add(real(o), 0.1, b); return new B.Scorer().interest(e.features(b)); };
  const good = new B.Baseline(); for (let i = 0; i < 450; i++) good.add(real(), 1 / 15);
  const b = new B.Baseline(), feed = (o, sec) => { const s = real(o); for (let i = 0; i < Math.round(sec * 15); i++) b.add(s, 1 / 15); };
  feed(PHOTO_SMILE, 19); assert.ok(b.m.smile > 0.5 && says(b, {}).includes('прищур'), 'уровень снят с улыбки: спокойное лицо читается «прищуренным»'); feed({}, 15); assert.ok(b.m.smile > 0.5, 'пятнадцати секунд покоя мало'); feed({}, 10);
  for (const k of B.MOVES.concat('lidLow', 'noseWing', 'noseBrow', 'noseTip')) assert.ok(Math.abs(b.m[k] - good.m[k]) < 1e-9, `через 25 секунд покоя уровень «${k}» — ${b.m[k]}, у верной калибровки ${good.m[k]}`);
  assert.equal(says(b, {}), ''); assert.equal(own(b, {}), own(good, {}), 'интерес спокойного лица — как при верной калибровке'); assert.equal(says(b, PHOTO_SMILE), says(good, PHOTO_SMILE)); assert.ok(says(b, PHOTO_SMILE).startsWith('Губы: улыбка'));
  /* and the smile that comes afterwards does not take the level back, however long it lasts */
  feed(PHOTO_SMILE, 120); assert.ok(b.m.smile < 0.01 && Math.abs(b.m.eyeSquint - REAL.eyeSquint) < 1e-9);
});

test('мимика: шесть выражений — радость, удивление, сосредоточенность, скепсис, отвращение, скука — и ещё три; каждое складывается из движений своих зон', () => {
  for (const [k, v] of Object.entries(read({}))) assert.ok(v < 0.02, `спокойное лицо ничего не выражает: ${k} ${v}`);
  assert.deepEqual(['smile', 'surprise', 'focus', 'skeptic', 'disgust', 'bored'].map(k => B.FACE_RU[k]), ['радость', 'удивление', 'сосредоточенность', 'скепсис', 'отвращение', 'скука']);
  const cases = {
    smile: [{ smile: 0.6 }, { smile: 0.6, cheekRaise: 0.5 }, { smile: 0.45, eyeSquint: 0.85 }],                       // lips; lips and cheeks; lips and eyes
    surprise: [UP, { ...UP, browUp: 0.5, browOuter: 0.5, ...WIDE, jawOpen: 0.3 }], // brows; brows, lids and jaw
    focus: [SQUINT, { eyeSquint: 0.85, browDown: 0.75 }],                                                   // lids; lids and brows
    skeptic: [{ browAsym: 0.45, browOuter: 0.25, browUp: 0.25 }, { smileAsym: 0.4, smile: 0.25 }, { mouthSide: 0.4 }, { chinRaise: 0.6, lipPress: 0.5, roll: 14 }], // one brow; one corner of the mouth; the mouth aside; chin, lips and a tilted head
    disgust: [{ sneer: 0.6 }, { sneer: 0.4, upperLipUp: 0.5 }, { upperLipUp: 0.6 }],                                    // nose; nose and upper lip; upper lip
    bored: [{ eyesClosed: 0.4, lidLow: 0.8 }, HEAVY, { ...HEAVY, scale: 0.17 }],                                         // heavy lids; the way the model gives them, with its «squint» up; and drawn back from the screen
    awe: [{ jawOpen: 0.5 }, { lipFunnel: 0.6, jawOpen: 0.2 }],
    sad: [{ frown: 0.5 }, { frown: 0.4, browInner: 0.5, browUp: 0.5 }, { browInner: 0.56, browUp: 0.56, browOuter: 0.1 }, { smile: 0.65, ...NOSE(0.31), eyesClosed: 0.27 }], // corners down; with the brows; the brows of sorrow alone (the numbers of a real sad face); the grimace of crying (a real one)
    tension: [{ lipPress: 0.65 }, { lipRoll: 0.55, browDown: 0.8 }, { lipPucker: 0.65, lipRoll: 0.35, jawOpen: 0.03 }],                // …and lips pursed over a shut mouth (a real angry face)
  };
  for (const [name, list] of Object.entries(cases)) for (const o of list) { const e = read(o); assert.equal(lead(e), name, `${B.FACE_RU[name]} ← ${JSON.stringify(o)}: ${JSON.stringify(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, +v.toFixed(2)])))}`); assert.ok(e[name] >= 0.3, `${name} ${e[name]}`); }
  /* a smile that reaches the cheeks or the eyes is worth more than a smile of the lips alone */
  assert.ok(read({ smile: 0.6, cheekRaise: 0.5 }).smile > read({ smile: 0.6 }).smile + 0.2);
  /* what an expression is not */
  const laugh = read({ smile: 0.7, upperLipUp: 0.5 }); assert.ok(laugh.disgust < 0.05 && lead(laugh) === 'smile', 'поднятая верхняя губа в широкой улыбке — смех, а не отвращение');
  /* a mouth stretched like a smile with the nose bunched up is the grimace of crying: no joy, and no disgust either — by the points of the face or by the model's own number */
  for (const o of [{ smile: 0.65, ...NOSE(0.31) }, { smile: 0.65, ...NOSE(0.25) }, { smile: 0.7, sneer: 0.5, upperLipUp: 0.5 }]) { /* (0.25: the nose just named «сморщен» — the grimace is already whole) */ const e = read(o); assert.ok(e.smile < 0.15 && e.disgust < 0.05 && lead(e) === 'sad' && e.sad >= 0.3, 'гримаса плача — не радость: ' + JSON.stringify(o) + ' ' + e.smile.toFixed(2) + ' ' + e.sad.toFixed(2)); }
  assert.ok(read({ smile: 0.82, ...NOSE(0.12), eyesClosed: 0.32 }).smile > 0.9 && read({ smile: 0.82, ...NOSE(0.12) }).sad < 0.02, 'смех: нос по точкам ниже порога — радость');
  /* brows raised whole are surprise, the inner ends alone are sorrow (a real pair: fear 0.57 / 0.47, sadness 0.56 / 0.10) */
  { const fear = read({ browInner: 0.57, browUp: 0.57, browOuter: 0.47 }), sad = read({ browInner: 0.56, browUp: 0.56, browOuter: 0.1 }); assert.ok(lead(fear) === 'surprise' && fear.sad < 0.02 && sad.surprise < 0.2 && sad.sad > 0.4, JSON.stringify([fear.sad, sad.surprise, sad.sad])); }
  /* eyes shut are not concentration and not boredom, however high the model's «squint» goes with them (real: 0.72 and 0.69) */
  { const shut = read({ eyesClosed: 0.72, eyeSquint: 0.95, lidLow: 0.98 }); assert.ok(shut.focus === 0 && shut.bored < 0.02, JSON.stringify(shut)); }
  /* eyes narrowed over a mouth wide open (a yawn; on the page with the real model: jaw 0.76, «squint» 0.81 over a calm 0.49) are not concentration */
  { const yawn = read({ jawOpen: 0.76, eyeSquint: 0.81, eyesClosed: 0.21 }), sq = read({ eyeSquint: 0.81 }); assert.ok(sq.focus > 0.25 && yawn.focus < 0.05, JSON.stringify([sq.focus, yawn.focus])); }
  /* lips rounded over a shut mouth are not «рот приоткрыт» */
  assert.ok(read({ lipPucker: 0.65 }).awe < 0.02 && read({ lipFunnel: 0.6 }).awe < 0.02 && read({ lipPucker: 0.65, jawOpen: 0.3 }).awe > 0.4, 'рот закрыт — «рот приоткрыт» не называется');
  /* weak signs are not read from a head turned or tipped beyond the range they were checked in (the numbers the model gave for a still face: +0.40 «pucker» at 15° aside, +0.20 «press» in a nod, +0.85 «one brow» at 45°) */
  for (const [o, k] of [[{ lipPucker: 0.44, jawOpen: 0.08, yaw: 14.6 }, 'awe'], [{ lipPucker: 0.44, yaw: -14.6 }, 'tension'], [{ lipPress: 0.3, chinRaise: 0.25, pitch: 9.6 }, 'tension'], [{ lipPress: 0.3, chinRaise: 0.25, pitch: -14 }, 'skeptic'], [{ browAsym: 0.9, mouthSide: 0.5, yaw: 45 }, 'skeptic']]) assert.ok(read(o)[k] < 0.05, 'поза — не мимика: ' + JSON.stringify(o) + ' ' + read(o)[k]);
  assert.ok(B.lipsSeen(face({ yaw: 8, pitch: -5 }), base()) === 1 && B.lipsSeen(face({ yaw: 14 }), base()) === 0 && B.lipsSeen(face({ pitch: 9 }), base()) === 0 && B.lipsSeen(face({ yaw: 11 }), base()) === 0.5 && B.sidesSeen(face({ yaw: 20 }), base()) === 1 && B.sidesSeen(face({ yaw: -30 }), base()) === 0);
  assert.ok(read({ lipPress: 0.65, yaw: 7, pitch: 4 }).tension >= 0.3 && read({ browAsym: 0.45, yaw: 18 }).skeptic >= 0.3, 'а в проверенных пределах читаются в полную силу');
  assert.ok(read({ roll: 16 }).skeptic < 0.02, 'наклон головы без мимики — не скепсис'); assert.ok(read({ browAsym: 0.45, roll: 16 }).skeptic > read({ browAsym: 0.45 }).skeptic + 0.1, 'но к приподнятой брови он добавляет');
  assert.ok(read({ lipPress: 0.6, chinRaise: 0.6 }).skeptic >= 0.3, 'поджатые губы и подбородок: и скепсис, и напряжение');
  assert.ok(read({ eyesClosed: 0.4, lidLow: 0.52 }).bored < 0.02, 'глаза опущены к подписи, веко ушло вниз вместе с радужкой — не скука');
  assert.ok(read({ eyesClosed: 0.9, lidLow: 0.95 }).bored < 0.02, 'моргание — не скука');
  const lively = read({ smile: 0.6, eyesClosed: 0.4, lidLow: 0.8 }); assert.ok(lively.bored < 0.25 && lead(lively) === 'smile', 'тяжёлые веки на улыбающемся лице — не скука: ' + lively.bored);
  assert.ok(read({ ...SQUINT, smile: 0.6 }).focus < 0.2, 'прищур в улыбке — радость, не сосредоточенность');
  /* lowered lids raise the model's «squint» too — that is boredom, not concentration; a squint without lowered lids stays concentration */
  const heavy = read(HEAVY); assert.ok(heavy.focus < 0.05 && heavy.bored > 0.6, `опущенные веки: сосредоточенность ${heavy.focus.toFixed(2)}, скука ${heavy.bored.toFixed(2)}`); assert.ok(read(SQUINT).bored < 0.02 && read(SQUINT).focus > 0.5);
  /* drawing back from the screen is not boredom by itself — it only adds to heavy lids */
  assert.ok(read({ scale: 0.165 }).bored < 0.02, 'отодвинулся от экрана со спокойным лицом — ещё не скука'); assert.ok(read({ eyesClosed: 0.3, lidLow: 0.8, scale: 0.165 }).bored > read({ eyesClosed: 0.3, lidLow: 0.8 }).bored + 0.1);
  /* a broad smile: the model's «brows drawn» and «lips pressed» rise with it by a fifth — that is neither a frown nor tension */
  const grin = read({ smile: 0.95, browDown: 0.55, lipPress: 0.3, eyeSquint: 0.6 }); assert.ok(grin.tension < 0.05 && grin.focus < 0.05 && lead(grin) === 'smile', JSON.stringify(grin));
});

test('лицо по зонам: лоб, брови, веки, щёки, нос, губы, челюсть и голова; каждое движение, которое читает камера, видно в своей зоне; у ушей зоны нет', () => {
  const b = base(), Z = (o, g) => Object.fromEntries(B.zones(face(o), b, g).map(z => [z.id, z]));
  assert.deepEqual(B.zones(face(), b).map(z => z.ru), ['Лоб', 'Брови', 'Глаза и веки', 'Щёки', 'Нос', 'Губы', 'Челюсть', 'Голова']);
  const idle = Object.values(Z({})); assert.deepEqual(idle.map(z => z.text), ['спокоен', 'спокойны', 'спокойны', 'видны только в улыбке', 'спокоен', 'спокойны', 'сомкнута', 'прямо'], 'своих чисел для щёк у нынешней модели нет, они видны только по глазам в улыбке — так и написано (BLIND); нос читается по точкам лица'); assert.ok(idle.every(z => z.v < 0.05 && z.on.length === 0));
  const table = [
    ['brow', UP, 'подняты'], ['forehead', UP, 'поднят бровями'],
    ['brow', { browUp: 0.6, browInner: 0.6, browDown: 0.1 }, 'внутренние края вверх'], ['forehead', { browUp: 0.6, browInner: 0.6, browDown: 0.1 }, 'поднят бровями'],
    ['brow', DRAWN, 'сведены'], ['forehead', DRAWN, 'нахмурен бровями'],
    ['brow', { browAsym: 0.4, browOuter: 0.25, browUp: 0.25 }, 'одна выше другой'],
    ['eyes', WIDE, 'раскрыты'], ['eyes', SQUINT, 'прищур'], ['eyes', { eyesClosed: 0.4, lidLow: 0.8 }, 'веки опущены'], ['eyes', HEAVY, 'веки опущены'], ['eyes', { eyesClosed: 0.9 }, 'закрыты'], ['eyes', { eyesClosed: 0.4, lidLow: 0.52 }, 'спокойны'],
    ['cheek', { cheekRaise: 0.5 }, 'подняты'], ['cheek', { cheekPuff: 0.5 }, 'надуты'], ['cheek', { smile: 0.82, eyesClosed: 0.32 }, 'подняты (улыбка до глаз)'], ['cheek', { smile: 0.83, eyeSquint: 0.64 }, 'подняты (улыбка до глаз)'],
    ['lips', { smile: 0.65, ...NOSE(0.31) }, 'гримаса'], ['eyes', { eyesClosed: 0.72, eyeSquint: 0.95, lidLow: 0.98 }, 'закрыты'],
    ['nose', { sneer: 0.5 }, 'сморщен'], ['nose', NOSE(0.45), 'сморщен'], ['nose', NOSE(0.3), 'сморщен'],
    ['lips', { smile: 0.6 }, 'улыбка'], ['lips', { frown: 0.5 }, 'уголки вниз'], ['lips', { lipPress: 0.5 }, 'сжаты'], ['lips', { lipRoll: 0.5 }, 'сжаты'], ['lips', { lipPucker: 0.5 }, 'трубочкой'], ['lips', { lipFunnel: 0.5 }, 'трубочкой'],
    ['lips', { smileAsym: 0.4 }, 'усмешка'], ['lips', { mouthSide: 0.4 }, 'в сторону'], ['lips', { upperLipUp: 0.5 }, 'верхняя поднята'], ['lips', { lowerLipDown: 0.5 }, 'нижняя опущена'], ['lips', { lipStretch: 0.5 }, 'растянуты'], ['lips', { dimple: 0.5 }, 'уголки поджаты'],
    ['lips', { smile: 0.7, smileAsym: 0.3 }, 'улыбка, усмешка'],
    ['jaw', { jawOpen: 0.5 }, 'приоткрыта'], ['jaw', { jawSide: 0.4 }, 'в сторону'], ['jaw', { jawForward: 0.5 }, 'выдвинута'], ['jaw', { chinRaise: 0.5 }, 'подбородок поджат'],
    ['head', { roll: 12 }, 'наклон к плечу'], ['head', { roll: -12 }, 'наклон к плечу'], ['head', { yaw: 14 }, 'повёрнута в сторону'], ['head', { yaw: -14 }, 'повёрнута в сторону'], ['head', { pitch: 10 }, 'опущена'], ['head', { pitch: -10 }, 'поднята'],
    ['head', { scale: 0.23 }, 'ближе к экрану'], ['head', { scale: 0.17 }, 'дальше от экрана'],
  ];
  { const z = Z({ browAsym: 0.4, browOuter: 0.25, browUp: 0.25 }).brow; assert.deepEqual(z.on, ['одна выше другой', 'подняты'], 'в строке — самое сильное; всё, что зона делает, — в списке'); assert.ok(Object.values(Z({ smile: 0.7, upperLipUp: 0.6, lowerLipDown: 0.5, lipStretch: 0.4 })).every(v => v.text.length <= 22), 'строка зоны короткая: панель узкая'); }
  for (const [id, o, text] of table) { const z = Z(o)[id]; assert.equal(z.text, text, `${id} ← ${JSON.stringify(o)}`); assert.ok(z.v >= 0.15 || text === 'спокойны', `${id} ${z.v}`); }
  /* The cheeks through the eyes (the real numbers above a calm level of «squint» 0.48, «eyes shut» 0.06): a laugh that reaches the eyes;
     a laugh of the lips alone, a posed smile, narrowed or lowered lids without a smile — not */
  for (const o of [{ smile: 0.76, eyeSquint: 0.54 }, { smile: 0.86, eyeSquint: 0.56, eyesClosed: 0.09 }, { smile: 0.6 }, { eyeSquint: 0.9 }, { eyesClosed: 0.4, lidLow: 0.8 }]) assert.ok(!Z(o).cheek.on.length && B.raised(face(o), b) < 0.15, 'ложное «щёки подняты»: ' + JSON.stringify(o));
  assert.ok(Math.abs(B.raised(face({ smile: 0.82, eyesClosed: 0.32 }), b) - 0.44) < 0.01 && Z({ smile: 0.9, eyesClosed: 0.7, eyeSquint: 0.86 }).cheek.text === 'подняты (улыбка до глаз)', 'смех с зажмуренными глазами — по прищуру');
  /* eyes shut are «закрыты» and nothing else; the mouth of a crying face is not called a smile */
  assert.deepEqual(Z({ eyesClosed: 0.72, eyeSquint: 0.95, lidLow: 0.98 }).eyes.on, ['закрыты']); assert.ok(!Z({ smile: 0.65, ...NOSE(0.31) }).lips.on.includes('улыбка') && Z({ smile: 0.65, ...NOSE(0.31) }).nose.text === 'сморщен');
  /* weak signs beyond the pose they were checked in are not named: what the model gave for a still face turned or tipped */
  for (const [o, id] of [[{ lipPucker: 0.44, yaw: 14.6 }, 'lips'], [{ lipPress: 0.3, pitch: 9.6 }, 'lips'], [{ lipPress: 0.28, chinRaise: 0.25, pitch: -14 }, 'jaw'], [{ lipPress: 0.28, chinRaise: 0.25, pitch: -14 }, 'lips'], [{ browAsym: 0.9, yaw: 45 }, 'brow'], [{ mouthSide: 0.5, smileAsym: 0.4, yaw: -42 }, 'lips'], [{ jawSide: 0.5, yaw: 35 }, 'jaw']]) assert.ok(!Z(o)[id].on.length, 'поза — не мимика: ' + id + ' ' + JSON.stringify(o));
  assert.equal(Z({ lipPucker: 0.5, yaw: 7 }).lips.text, 'трубочкой'); assert.equal(Z({ browAsym: 0.4, yaw: 19 }).brow.text, 'одна выше другой'); assert.equal(Z({ smile: 0.6, yaw: 25, pitch: 12 }).lips.text, 'улыбка', 'сильные движения читаются и в повороте');
  /* a movement of one zone leaves the others at rest */
  assert.deepEqual(Object.values(Z({ sneer: 0.5 })).filter(z => z.on.length).map(z => z.id), ['nose']); assert.deepEqual(Object.values(Z({ lipPucker: 0.5 })).filter(z => z.on.length).map(z => z.id), ['lips']);
  assert.deepEqual(Object.values(Z(DRAWN)).filter(z => z.on.length).map(z => z.id), ['forehead', 'brow'], 'лоб своего числа не имеет: его двигают брови');
  /* The model's «brows drawn» rises with things that are no frown. The numbers are the ones the real model gave ON THE PAGE for one face
     altered each way (calm 0.33): a broad smile 0.63, the photograph's smile 0.44, a smirk 0.41, pressed lips 0.44, an open mouth 0.45,
     a chin tipped up 0.39 — and brows really drawn, mildly: 0.51 */
  for (const o of [{ smile: 0.99, browDown: 0.63 }, { smile: 0.57, browDown: 0.44 }, { smile: 0.51, smileAsym: 0.6, browDown: 0.41 }, { lipPress: 0.25, browDown: 0.44 }, { jawOpen: 0.5, browDown: 0.45 }, { pitch: -10, browDown: 0.39 }]) assert.ok(!Z(o).brow.on.includes('сведены') && !Z(o).forehead.on.length, 'ложное «сведены»: ' + JSON.stringify(o));
  assert.ok(Z({ browDown: 0.51 }).brow.on.includes('сведены') && Z({ browDown: 0.51 }).forehead.text === 'нахмурен бровями', 'а брови, сведённые даже слегка (0,51 при покое 0,33), — сведены');
  /* The nose by the points: all three must move at once — the wings alone are a smile or a raised lip, the brows alone a frown, and what
     a still face trembles by is nothing. A head turned or lowered too far is not read at all, and the row says so; nor is a face without points */
  for (const o of [NOSE(0.7, 0, 0.1), NOSE(0.05, 0.3, 0.05), NOSE(0.6, 0.05, 0.5), NOSE(0.14), NOSE(-0.5), NOSE(0.2)]) { const z = Z(o).nose; assert.ok(!z.on.length && z.text === 'спокоен', 'ложное «нос сморщен»: ' + JSON.stringify(o)); }
  assert.ok(B.wrinkled(face(NOSE(0.3)), b) > 0.3 && B.wrinkled(face(NOSE(0.53)), b) === 1 && B.wrinkled(face(NOSE(0.19)), b) === 0, 'считается с 0,19, показывается с 0,24, в полную силу — 0,53');
  for (const o of [{ yaw: 26 }, { yaw: -30 }, { pitch: 11 }, { pitch: -12 }]) { const z = Z({ ...NOSE(0.6), ...o }).nose; assert.ok(!z.on.length && z.text === 'не читается' && B.noseSeen(face(o), b) === 0, 'голова отвёрнута или опущена — нос не читается: ' + JSON.stringify(o)); }
  assert.equal(Z({ ...NOSE(0.6), roll: 25 }).nose.text, 'сморщен', 'наклон к плечу носу не мешает'); assert.equal(Z({ ...NOSE(0.6), yaw: 12, pitch: 4 }).nose.text, 'сморщен'); assert.ok(B.wrinkled(face({ ...NOSE(0.6), pitch: 7.5 }), b) === 0.5, 'между 5° и 10° — частью');
  { const s = face(); for (const k of ['noseWing', 'noseBrow', 'noseTip']) delete s[k]; const z = Object.fromEntries(B.zones(s, b).map(x => [x.id, x])).nose; assert.equal(z.text, 'не читается', 'точек нет — так и написано'); assert.equal(B.zones({ ...s, sneer: 0.5 }, b)[4].text, 'сморщен', 'а число самой модели, если она его даст, читается по-прежнему'); }
  assert.deepEqual(Object.values(Z(NOSE(0.45))).filter(z => z.on.length).map(z => z.id), ['nose'], 'нос по точкам остальные зоны не трогает');
  for (const k of B.MOVES) assert.ok(Object.values(Z({ [k]: 0.9 })).some(z => z.on.length), 'движение не показано ни в одной зоне: ' + k);
  assert.ok(B.MOVES.length >= 20, 'движений лица: ' + B.MOVES.length);
  assert.ok(!Z({ roll: 2.5, yaw: 3.5, pitch: -3.5, scale: 0.206 }).head.on.length && !Z({ scale: 0.194 }).head.on.length, 'голова никогда не стоит совсем неподвижно: мелкие отклонения — это «прямо»');
  assert.equal(Z({}, 'nod').head.text, 'кивок'); assert.equal(Z({}, 'shake').head.text, 'покачивание'); assert.equal(Z({ roll: 12 }, 'nod').head.text, 'кивок, наклон к плечу');
  assert.ok(!B.zones(face(), b).some(z => /уш/i.test(z.ru)) && !B.MOVES.some(k => /ear/i.test(k)), 'ушей нет: мимики они не выражают, камера их не читает');
});

test('голова вместо ушей: кивок и покачивание; медленный дрейф, один взгляд вниз и дрожание — не жест', () => {
  const run = (fn, sec) => { const g = new B.Gestures(), out = []; for (let i = 0; i <= sec * 15; i++) { const t = i / 15, [yaw, pitch] = fn(t), r = g.add(yaw, pitch, t); if (r) out.push(r); } return out; };
  const wave = (deg, hz) => t => deg * Math.sin(2 * Math.PI * hz * t);
  assert.deepEqual(run(t => [0, wave(8, 1.6)(t)], 2), ['nod']); assert.deepEqual(run(t => [wave(10, 1.5)(t), 0], 2), ['shake']);
  assert.deepEqual(run(t => [wave(3, 1.6)(t), wave(9, 1.6)(t)], 2), ['nod'], 'кивок с лёгким уводом в сторону — кивок'); assert.deepEqual(run(t => [wave(12, 1.5)(t), wave(2, 1.5)(t)], 2), ['shake']);
  const long = run(t => [0, wave(8, 1.6)(t)], 8); assert.ok(long.length >= 3 && long.length <= 5 && long.every(g => g === 'nod'), 'долгое кивание считается раз в полторы-две секунды: ' + long.length);
  assert.deepEqual(run(t => [wave(14, 1 / 6)(t), wave(12, 1 / 6)(t)], 14), [], 'медленный дрейф головы');
  assert.deepEqual(run(t => [0, t > 1 && t < 3 ? 15 : 0], 6), [], 'опустил голову и поднял — один раз');
  const r = B.rng(3); assert.deepEqual(run(() => [r.normal() * 1.2, r.normal() * 1.0], 12), [], 'дрожание распознавания');
  assert.deepEqual(run(t => [0, wave(2.5, 1.6)(t)], 4), [], 'слишком мелкое качание');
  /* inside a showing: counted, kept for the screen for a moment, and the viewer is still «watching» */
  const nod = swing('pitch', 8, 1.6, 2), shake = swing('yaw', 10, 1.5, 2);
  assert.equal(nod.e.nods, 1); assert.equal(nod.e.shakes, 0); assert.equal(nod.f.nod, 1); assert.ok(nod.f.attn > 0.97); assert.equal(shake.e.shakes, 1); assert.equal(shake.f.shake, 1); assert.ok(shake.f.attn > 0.97);
  const b = base(), e = new B.Exposure({ cap: 10 }), seen = []; for (let i = 0; i < 60; i++) { e.add(face({ pitch: i < 20 ? 8 * Math.sin(2 * Math.PI * 1.6 * i / 10) : 0 }), 0.1, b); seen.push(e.gestureNow()); }
  assert.ok(seen.includes('nod') && seen[59] === null, 'жест виден на экране полторы секунды и гаснет');
});

test('кивок на границе двух показов не теряется: за головой следит лента, жест достаётся ролику, на котором он закончился', () => {
  const nodAt = i => (i >= 30 && i < 43 ? 8 * Math.sin(2 * Math.PI * 1.6 * (i - 30) / 10) : 0), CUT = 36; // a nod of a second and a quarter; the clip changes in the middle of it
  /* the page: one watcher of the head for the whole feed, each showing is told what it saw */
  const b = base(), head = new B.Gestures(), one = new B.Exposure({ cap: 10 }), two = new B.Exposure({ cap: 10 });
  for (let i = 0; i < 80; i++) { const s = face({ pitch: nodAt(i) }), e = i < CUT ? one : two; e.add(s, 0.1, b, { gesture: head.add(s.yaw, s.pitch, i / 10) }); }
  assert.deepEqual([one.nods, two.nods, one.shakes + two.shakes], [0, 1, 0]); assert.equal(two.features(b).nod, 1);
  /* a showing left to watch the head on its own sees half a nod on either side — and counts nothing */
  const alone1 = new B.Exposure({ cap: 10 }), alone2 = new B.Exposure({ cap: 10 }); for (let i = 0; i < 80; i++) (i < CUT ? alone1 : alone2).add(face({ pitch: nodAt(i) }), 0.1, b);
  assert.equal(alone1.nods + alone2.nods, 0, 'так кивок терялся');
  /* told «nothing» by the page, a showing does not look for gestures itself (no double count) */
  const told = new B.Exposure({ cap: 10 }); for (let i = 0; i < 80; i++) told.add(face({ pitch: 8 * Math.sin(2 * Math.PI * 1.6 * i / 10) }), 0.1, b, { gesture: null }); assert.equal(told.nods, 0);
});

test('зевок и медленное моргание: рот, широко открытый дольше секунды, с опустившимися веками — зевок, а не «рот приоткрыт»; слово, рот, открытый при прежних глазах, и обычное моргание не считаются', () => {
  const YAWN = { jawOpen: 0.7, eyesClosed: 0.3 }; // the lids come down with a yawn: the model's «eyes shut» 0.24 above the calm level
  const yawn = view([[3, face()], [1.6, face(YAWN)], [3, face()]]); assert.equal(yawn.e.yawns, 1); assert.equal(yawn.f.yawn, 1); assert.ok(yawn.f.awe < 0.005, '«рот приоткрыт» за зевок не начисляется: ' + yawn.f.awe); assert.ok(yawn.f.attn > 0.97);
  const word = view([[3, face()], [0.6, face({ jawOpen: 0.7 })], [3, face()]]); assert.equal(word.e.yawns, 0); assert.equal(word.f.yawn, 0); assert.ok(word.f.awe > 0.04, 'короткое «о!» — это «рот приоткрыт»: ' + word.f.awe);
  const open = view([[3, face()], [0.8, face({ jawOpen: 0.7 })]]); assert.equal(open.e.yawns, 0); assert.ok(open.f.awe > 0.1, 'показ кончился с приоткрытым ртом — он засчитан');
  assert.equal(view([[2, face()], [1.5, face(YAWN)], [2, face()], [1.5, face(YAWN)], [2, face()]]).e.yawns, 2);
  assert.equal(view([[2, face()], [1.6, face({ ...YAWN, yaw: 50 })], [2, face()]]).e.yawns, 1, 'зевок в сторону — тоже зевок');
  assert.equal(view([[2, face()], [0.8, face({ jawOpen: 0.7 })], [0.8, face({ jawOpen: 0.7, eyesClosed: 0.9 })], [2, face()]]).e.yawns, 1, 'глаза закрылись посреди зевка');
  /* a mouth held wide open with the eyes as open as before is not a yawn, however long: it is «рот приоткрыт» (the real model's numbers for a jaw dropped on a still face: 0.69, «eyes shut» 0.06 against 0.09) */
  const agape = view([[3, face()], [2.6, face({ jawOpen: 0.69, eyesClosed: 0.03 })], [3, face()]]); assert.equal(agape.e.yawns, 0); assert.equal(agape.f.yawn, 0); assert.ok(agape.f.awe > 0.15, 'открытый рот без опущенных век: ' + agape.f.awe);
  assert.equal(view([[3, face()], [2.6, face({ jawOpen: 0.69, eyesClosed: 0.15 })], [3, face()]]).e.yawns, 0, 'веки дрогнули на 0,09 — ещё не зевок'); assert.equal(view([[3, face()], [2.6, face({ jawOpen: 0.69, eyesClosed: 0.22 })], [3, face()]]).e.yawns, 1, 'опустились на 0,16 (настоящий снимок) — зевок');
  const slow = view([[2, face()], [0.5, face({ eyesClosed: 0.9 })], [2, face()], [0.5, face({ eyesClosed: 0.9 })], [5, face()]]); assert.equal(slow.e.slow, 2); assert.equal(slow.e.blinks, 2); assert.ok(slow.f.attn > 0.97 && Math.abs(slow.f.bored - 0.5) < 0.01, 'два медленных моргания за десять секунд: скука ' + slow.f.bored);
  const quick = view([[2, face()], [0.2, face({ eyesClosed: 0.9 })], [2, face()], [0.1, face({ eyesClosed: 0.9 })], [2, face()], [0.3, face({ eyesClosed: 0.9 })], [3.4, face()]]); assert.equal(quick.e.slow, 0); assert.equal(quick.e.blinks, 3); assert.equal(quick.f.bored, 0);
});

test('признаки показа: всё, что делали лицо и голова, записано числами по каждому показу; без камеры этих чисел нет', () => {
  const v = view([[5, face({ smile: 0.6 })], [5, face({ sneer: 0.6 })]], { cap: 10, end: 'max' }), e1 = read({ smile: 0.6 }).smile, e2 = read({ sneer: 0.6 }).disgust;
  assert.ok(Math.abs(v.f.smile - e1 / 2) < 0.01 && Math.abs(v.f.disgust - e2 / 2) < 0.01, 'средняя сила за показ');
  for (const k of B.FACE) assert.ok(k === 'blink' ? v.f[k] === null : typeof v.f[k] === 'number' && v.f[k] >= -1 && v.f[k] <= 1, k + ' ' + v.f[k]);
  for (const k of ['smile', ...B.XF]) assert.ok(B.FACE.includes(k) && B.FEATS.includes(k) && B.FACE_RU[k], 'признак без веса или без названия: ' + k);
  assert.ok(Math.abs(view([[10, face({ roll: 9 })]]).f.tilt - 0.4) < 0.01, 'наклон 9° из 18°, первые 3° не в счёт'); assert.equal(view([[10, face({ roll: 2.5, yaw: 3, pitch: -3, scale: 0.205 })]]).f.tilt, 0); assert.ok(Math.abs(view([[10, face({ scale: 0.22 })]]).f.lean - 0.6) < 0.01); assert.ok(Math.abs(view([[10, face({ scale: 0.18 })]]).f.lean + 0.6) < 0.01);
  const dull = view([[10, face(HEAVY)]]).f; assert.ok(dull.bored > 0.5 && dull.focus < 0.05 && dull.neg > 0.35 && dull.smile === 0);
  const none = view([[10, null]], { camera: false, cap: 10 }).f; for (const k of B.FACE) assert.equal(none[k], null, 'без камеры: ' + k); assert.equal(none.neg, null);
});

test('оценка: при том же времени и том же внимании лицо сдвигает интерес — радость, удивление, кивок вверх; отвращение, скука, зевок, скепсис вниз', () => {
  const sc = new B.Scorer(), still = sc.interest(watch(10).f);
  const I = v => { assert.ok(v.f.attn > 0.97 && Math.abs(v.f.part - 1) < 1e-9, 'время и внимание те же'); return sc.interest(v.f); }, all = o => I(view([[10, face(o)]], { cap: 10, end: 'max' }));
  const up = { 'радость': all({ smile: 0.5 }), 'удивление': all({ ...UP, ...WIDE }), 'сосредоточенность': all(SQUINT), 'рот приоткрыт': all({ lipFunnel: 0.6, jawOpen: 0.25 }), 'кивок': I(swing('pitch', 8, 1.6, 2)), 'ближе к экрану': all({ scale: 0.225 }) };
  const down = { 'отвращение': all({ sneer: 0.6, upperLipUp: 0.4 }), 'скука (тяжёлые веки)': all(HEAVY), 'отошёл от экрана': all({ scale: 0.17 }), 'скука (медленные моргания)': I(view([[3, face()], [0.5, face({ eyesClosed: 0.9 })], [3, face()], [0.5, face({ eyesClosed: 0.9 })], [3, face()]], { cap: 10, end: 'max' })),
    'зевок': I(view([[4, face()], [1.6, face({ jawOpen: 0.7, eyesClosed: 0.3 })], [4.4, face()]], { cap: 10, end: 'max' })), 'скепсис': all({ browAsym: 0.45, mouthSide: 0.3 }), 'огорчение': all({ frown: 0.5 }), 'огорчение (брови домиком)': all({ browInner: 0.56, browUp: 0.56, browOuter: 0.1 }), 'гримаса плача': all({ smile: 0.65, ...NOSE(0.31), eyesClosed: 0.27 }), 'напряжение': all({ lipPress: 0.6, lipRoll: 0.4 }), 'губы трубочкой при закрытом рте': all({ lipPucker: 0.65, lipRoll: 0.35 }), 'покачивание головой': I(swing('yaw', 10, 1.5, 2)) };
  for (const [k, v] of Object.entries(up)) assert.ok(v > still + 0.04, `${k} должно повышать: ${v.toFixed(2)} при ${still.toFixed(2)}`);
  for (const [k, v] of Object.entries(down)) assert.ok(v < still - 0.04, `${k} должно понижать: ${v.toFixed(2)} при ${still.toFixed(2)}`);
  assert.ok(down['отвращение'] < 0.35 && down['скука (тяжёлые веки)'] < 0.5 && down['зевок'] < 0.4, JSON.stringify(down));
  assert.ok(Math.abs(all({ roll: 12 }) - still) < 1e-9, 'наклон головы сам по себе интерес не двигает: у него нет веса, пока он не выучен');
  /* posture is a weak sign: the same calm face a fifth further from the screen, or a fifth closer, moves the score by a few points, not by twenty */
  const far = all({ scale: 0.2 * 0.82 }), near = all({ scale: 0.2 * 1.18 }); assert.ok(still - far > 0.03 && still - far < 0.09 && near - still > 0.03 && near - still < 0.09, `на 18% дальше: ${Math.round(far * 100)}, на 18% ближе: ${Math.round(near * 100)}, спокойно: ${Math.round(still * 100)}`);
  assert.equal(view([[10, face({ scale: 0.2 * 0.82 })]], { cap: 10 }).f.bored, 0, 'расстояние само по себе — не скука'); assert.ok(still - down['отвращение'] > 3 * (still - far), 'мимика весит больше позы');
  /* the number on the screen answers the face while the clip is still running */
  const b = base(), e = new B.Exposure({ cap: 30 }), live = []; for (let i = 0; i < 120; i++) { e.add(face(i < 40 ? {} : i < 80 ? { smile: 0.6 } : { sneer: 0.6, upperLipUp: 0.5 }), 0.1, b); if (i === 39 || i === 79 || i === 119) live.push(sc.live(e.features(b))); }
  assert.ok(live[1] > live[0] + 0.06 && live[2] < live[1] - 0.06, 'спокойное → улыбка → отвращение: ' + live.map(x => x.toFixed(2)));
});

test('вес признака подстраивается под человека: у кого приподнятая бровь идёт с досмотром — у того скепсис перестаёт понижать; список сдвигов назван', () => {
  const t = new B.Scorer(); assert.deepEqual(B.tuned(t), [], 'сначала веса у всех одинаковые');
  const stay = view([[10, face({ browAsym: 0.45, mouthSide: 0.3 })]], { cap: 10 }).f, go = view([[2, face({ eyesClosed: 0.4, lidLow: 0.8 })]], { cap: 10 }).f, before = t.interest(stay);
  for (let i = 0; i < 80; i++) { t.tune(stay, true); t.tune(go, false); }
  assert.ok(t.w.skeptic > B.PRIOR_W.skeptic + 0.4 && t.w.bored < B.PRIOR_W.bored - 0.2, `скепсис ${t.w.skeptic.toFixed(2)}, скука ${t.w.bored.toFixed(2)}`); assert.ok(t.interest(stay) > before + 0.05);
  const tw = B.tuned(t), by = Object.fromEntries(tw.map(r => [r.key, r])); assert.ok(by.skeptic && by.skeptic.diff > 0 && by.skeptic.ru === 'скепсис' && by.skeptic.prior === B.PRIOR_W.skeptic && by.bored && by.bored.diff < 0); assert.ok(tw.every(r => Math.abs(r.diff) >= 0.05 && B.FACE.includes(r.key)));
  for (const k of B.FACE) assert.ok(Math.abs(t.w[k] - B.PRIOR_W[k]) <= 1.2 + 1e-9, 'в пределах: ' + k);
  /* someone who watches everything to the end — with a glad face or a sour one — shows no difference to learn from: nothing moves */
  const one = new B.Scorer(), sour = view([[10, face({ sneer: 0.6, upperLipUp: 0.4 })]], { cap: 10 }).f; for (let i = 0; i < 60; i++) { one.tune(sour, true); one.tune(love(10).f, true); }
  assert.deepEqual(one.w, B.PRIOR_W, 'одни досмотры — не урок'); assert.equal(one.lessons, 0); assert.deepEqual(B.tuned(one), []);
  one.tune(go, false); assert.equal(one.lessons, 2, 'первый же уход даёт пару «досмотрел — ушёл»'); one.tune(go, false); one.tune(go, false); assert.equal(one.lessons, 2, 'лишние уходы ждут своего досмотра');
  /* a tilted head starts with no weight and gets one only from this person's own behaviour */
  const h = new B.Scorer(), tilted = view([[10, face({ roll: 12 })]], { cap: 10 }).f, straight = view([[2, face()]], { cap: 10 }).f; assert.equal(B.PRIOR_W.tilt, 0);
  for (let i = 0; i < 80; i++) { h.tune(tilted, true); h.tune(straight, false); } assert.ok(h.w.tilt > 0.3, 'наклон головы у этого человека идёт с досмотром: ' + h.w.tilt.toFixed(2));
  const back = new B.Scorer(JSON.parse(JSON.stringify(h))); assert.equal(back.w.tilt, h.w.tilt); assert.equal(new B.Scorer({ w: { doubt: -3, smile: 2 } }).w.skeptic, B.PRIOR_W.skeptic, 'веса из старой версии с другими именами не ломают новые');
});

test('портрет лица: что лицо делает на досмотренных и на брошенных показах; пока тех или других меньше пяти — сравнения нет', () => {
  const J = (part, f, attn = 1) => ({ part, attn, face: f }), rep = (n, x) => Array.from({ length: n }, () => x);
  const stay = rep(6, J(1, { smile: 0.5, nod: 0.4, bored: 0, lean: 0.3 })), left = rep(6, J(0.2, { smile: 0.02, bored: 0.4, disgust: 0.3, lean: -0.3 }));
  const fp = B.facePortrait([...stay, ...left, J(0.6, { smile: 0.2 }), { part: 1, attn: null, face: null }, { part: 1, attn: 0.9 }]);
  assert.ok(fp.ready); assert.deepEqual([fp.seen, fp.stayed, fp.left], [13, 6, 6]);
  const by = Object.fromEntries(fp.rows.map(r => [r.key, r]));
  assert.ok(Math.abs(by.smile.diff - 0.48) < 1e-9 && by.smile.ru === 'радость' && Math.abs(by.bored.diff + 0.4) < 1e-9 && by.bored.ru === 'скука' && Math.abs(by.disgust.diff + 0.3) < 1e-9 && Math.abs(by.nod.diff - 0.4) < 1e-9 && Math.abs(by.lean.diff - 0.6) < 1e-9);
  assert.deepEqual(fp.rows.slice(0, 2).map(r => r.key), ['lean', 'smile'], 'сначала — что отличается сильнее'); assert.ok(!by.yawn && !by.shake, 'чего лицо не делало, того в портрете нет');
  assert.ok(Math.abs(by.smile.all - (6 * 0.5 + 6 * 0.02 + 0.2) / 13) < 1e-9);
  const few = B.facePortrait([...stay.slice(0, 4), ...left]); assert.equal(few.ready, false); assert.deepEqual([few.stayed, few.left], [4, 6]); assert.ok(few.rows.length >= 3);
  const nocam = B.facePortrait([{ part: 1, attn: null, face: null }, { part: 0.1, attn: null, face: null }]); assert.deepEqual([nocam.ready, nocam.seen, nocam.rows.length], [false, 0, 0]);
  assert.deepEqual(B.facePortrait([]).rows, []);
});

test('статистика по ключу помнит лицо: по каждому ключу — средняя сила каждого признака; у показов без камеры её нет', () => {
  const p = new B.Profile(), grim = view([[10, face({ sneer: 0.6, upperLipUp: 0.4 })]], { cap: 10 }).f, glad = swing('pitch', 8, 1.6, 2).f, sc = new B.Scorer();
  for (let i = 0; i < 4; i++) { p.record(['topic:a', 'hue:red'], grim, sc.interest(grim)); p.record(['topic:b', 'hue:red'], glad, sc.interest(glad)); }
  const a = p.stat('topic:a'), b = p.stat('topic:b'), red = p.stat('hue:red');
  assert.deepEqual(Object.keys(a.face), B.XF); assert.ok(Math.abs(a.face.disgust - grim.disgust) < 1e-9 && a.face.nod === 0 && a.neg > 0.5); assert.ok(Math.abs(b.face.nod - 1) < 1e-9 && b.face.disgust === 0);
  assert.ok(Math.abs(red.face.disgust - grim.disgust / 2) < 1e-9 && Math.abs(red.face.nod - 0.5) < 1e-9, 'ключ, общий для обоих, — среднее');
  const again = new B.Profile(JSON.parse(JSON.stringify(p))); assert.deepEqual(again.stat('topic:a').face, a.face);
  const q = new B.Profile(); q.record(['topic:a'], view([[10, null]], { camera: false, cap: 10 }).f, 0.6); assert.equal(q.stat('topic:a').face, null); assert.equal(q.stat('topic:a').smile, null);
  /* a profile saved before the face was read by zones still opens */
  const old = new B.Profile({ keys: { 'topic:a': { n: 3, w: 3, s: 2, q: 1.4, cw: 3, attn: 3, smile: 1, neg: 0.2, away: 0, cut: 0, cold: 0, coldS: 0, how: 'explore', last: 1 } }, total: 3, wsum: 3, ssum: 2, qsum: 1.4 }); assert.equal(old.stat('topic:a').face.bored, 0);
});

/* What the real model returned, saved (fixtures/blendshapes.json, made by running the model itself): the names of its numbers and its
   answers for one face. The model does NOT run here — these tests recount saved numbers; the model itself runs in e2e.mjs (--camera, --mimic). */
const real = fx('blendshapes.json'), cats = score => real.names.map((n, i) => ({ categoryName: n, score: score(n, i) }));
const mesh = () => { const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })); Object.assign(lm[33], { x: 0.40 }); Object.assign(lm[133], { x: 0.46 }); Object.assign(lm[362], { x: 0.54 }); Object.assign(lm[263], { x: 0.60 }); Object.assign(lm[468], { x: 0.445 }); Object.assign(lm[473], { x: 0.585 }); Object.assign(lm[159], { x: 0.43, y: 0.491 }); Object.assign(lm[386], { x: 0.57, y: 0.491 }); return lm; };
test('имена чисел, которые читает страница, есть в сохранённом списке настоящей модели (список — из её прогона); чисел для ушей и языка в нём нет; незнакомое имя ловится', () => {
  assert.equal(real.names.length, 52); assert.equal(new Set(real.names).size, 52);
  const src = fs.readFileSync(path.join(here, '../sense.js'), 'utf8'), body = src.slice(src.indexOf('export function sampleFrom'), src.indexOf('const MODEL'));
  const used = [...new Set([...body.matchAll(/\bb\.([A-Za-z_]+)|'((?:brow|eye|cheek|nose|mouth|jaw|tongue|ear)[A-Za-z]+)'/g)].map(m => m[1] || m[2]))];
  assert.ok(used.length >= 45, 'имён в sense.js: ' + used.length); for (const n of used) assert.ok(real.names.includes(n), 'такого коэффициента в модели нет: ' + n);
  assert.deepEqual(real.names.filter(n => !used.includes(n)).sort(), ['_neutral', 'mouthClose'], 'всё остальное, что даёт модель, прочитано');
  assert.ok(!real.names.some(n => /tongue|ear/i.test(n)), 'ушей и языка модель не читает');
  /* the check the page itself makes on the first frame with a face: a name the model does not return would read as zero for ever */
  const whole = { faceLandmarks: [mesh()], faceBlendshapes: [{ categories: cats(() => 0.5) }] }, ok = namesCheck(whole, 1);
  assert.deepEqual([ok.given, ok.unknown], [52, []]); assert.equal(ok.read, used.length, 'прочитано ровно то, что названо в коде'); assert.equal(namesCheck({ faceLandmarks: [] }), null);
  const cut = namesCheck({ faceLandmarks: [mesh()], faceBlendshapes: [{ categories: cats(() => 0.5).filter(c => c.categoryName !== 'jawOpen' && c.categoryName !== 'noseSneerLeft') }] }, 1);
  assert.deepEqual(cut.unknown.sort(), ['jawOpen', 'noseSneerLeft'], 'имя, которого модель не дала, названо');
  /* every coefficient at full strength: each movement is at full, each asymmetry at zero; only the left side: the other way round */
  const S = score => sampleFrom({ faceLandmarks: [mesh()], faceBlendshapes: [{ categories: cats(score) }], facialTransformationMatrixes: [{ data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] }, 0, 1);
  const full = S(() => 1), leftOnly = S(n => (/Left$/.test(n) ? 1 : 0)), ASYM = ['browAsym', 'smileAsym', 'mouthSide', 'jawSide'], ONE = ['browInner', 'cheekPuff', 'lipPucker', 'lipFunnel', 'jawOpen', 'jawForward'];
  for (const k of B.MOVES) { assert.equal(typeof full[k], 'number', k); assert.equal(full[k], ASYM.includes(k) ? 0 : 1, 'все коэффициенты в полную силу: ' + k); }
  for (const k of B.MOVES) assert.equal(leftOnly[k], ASYM.includes(k) ? 1 : ONE.includes(k) ? 0 : k === 'lipRoll' || k === 'chinRaise' ? 0 : 0.5, 'только левая сторона: ' + k);
  assert.ok(Math.abs(full.lidLow - 0.5) < 1e-9, 'веко над радужкой: ' + full.lidLow); const low = mesh(); low[159].y = low[386].y = 0.497; assert.ok(Math.abs(sampleFrom({ faceLandmarks: [low] }, 0, 1).lidLow - (1 - 0.05 / 0.3)) < 1e-9, 'веко опустилось на радужку');
});

test('сохранённые ответы настоящей модели (пересчёт чисел, модель здесь не запускается): улыбка на фотографии — улыбка; брови, одна бровь, усмешка, рот, губы и веки — каждое в своей зоне; посторонние движения не дают «брови сведены»', () => {
  const S = k => { const f = real.faces[k], s = sampleFrom({ faceLandmarks: [mesh()], faceBlendshapes: [{ categories: cats((n, i) => f.scores[i]) }], facialTransformationMatrixes: [{ data: f.matrix }] }, 0, 4 / 3); s.lidLow = f.lidLow; [s.noseWing, s.noseBrow, s.noseTip] = f.nose; return s; };
  const b = new B.Baseline(); for (let i = 0; i < 40; i++) b.add(S('calm'), 0.1);
  const Z = k => Object.fromEntries(B.zones(S(k), b).map(z => [z.id, z])), E = k => B.expressions(S(k), b), say = k => `${k}: ${B.zones(S(k), b).filter(z => z.on.length).map(z => z.ru + ' — ' + z.text).join('; ')} · ${Object.entries(E(k)).filter(([n, v]) => v >= 0.15 && n !== 'tilt').map(([n, v]) => B.FACE_RU[n] + ' ' + Math.round(v * 100)).join(', ')}`;
  assert.ok(Object.values(Z('calm')).every(z => z.on.length === 0), say('calm')); assert.ok(Object.entries(E('calm')).every(([, v]) => v < 0.1), say('calm'));
  assert.equal(Z('photo').lips.on[0], 'улыбка', say('photo')); assert.equal(lead(E('photo')), 'smile', say('photo')); assert.ok(E('photo').smile >= 0.5, say('photo'));
  assert.equal(Z('grin').lips.on[0], 'улыбка', say('grin')); assert.ok(E('grin').smile > E('photo').smile, say('grin'));
  assert.equal(Z('browsUp').brow.on[0], 'подняты', say('browsUp')); assert.equal(Z('browsUp').forehead.text, 'поднят бровями'); assert.equal(lead(E('browsUp')), 'surprise', say('browsUp'));
  assert.equal(Z('browsDown').brow.on[0], 'сведены', say('browsDown')); assert.equal(Z('browsDown').forehead.text, 'нахмурен бровями');
  assert.ok(Z('oneBrow').brow.on.includes('одна выше другой'), say('oneBrow')); assert.ok(E('oneBrow').skeptic >= 0.2, say('oneBrow'));
  assert.ok(Z('smirk').lips.on.includes('усмешка'), say('smirk')); assert.equal(lead(E('smirk')), 'skeptic', say('smirk'));
  assert.equal(Z('jawOpen').jaw.on[0], 'приоткрыта', say('jawOpen')); assert.equal(lead(E('jawOpen')), 'awe', say('jawOpen'));
  assert.equal(Z('pucker').lips.on[0], 'трубочкой', say('pucker')); assert.ok(E('pucker').awe < 0.05 && !Z('pucker').jaw.on.length, 'губы трубочкой при закрытом рте — не «рот приоткрыт»: ' + say('pucker'));
  /* lowered lids: the model's «squint» rises with them — the page must call that heavy lids and boredom, not concentration */
  assert.deepEqual(Z('heavyLids').eyes.on, ['веки опущены'], say('heavyLids')); assert.equal(lead(E('heavyLids')), 'bored', say('heavyLids')); assert.ok(E('heavyLids').bored >= 0.4 && E('heavyLids').focus < 0.1, say('heavyLids'));
  /* the photograph smiles, the grin is broader, the smirk pulls the mouth aside: the model's «brows drawn» rises with each by 0.1–0.2 — the brows did not move */
  for (const k of ['photo', 'grin', 'smirk', 'pucker', 'jawOpen']) { assert.ok(!Z(k).brow.on.includes('сведены') && !Z(k).forehead.on.length, 'ложное «брови сведены»: ' + say(k)); assert.ok((k === 'pucker' || E(k).tension < 0.15) && E(k).focus < 0.15, say(k)); }
  assert.ok(S('grin').browDown - S('calm').browDown > 0.12, 'у самой модели это число на широкой улыбке выросло: ' + (S('grin').browDown - S('calm').browDown).toFixed(2));
  /* the nose by the points of the face: none of these faces wrinkles it. A broad smile lifts the wings of the nose by 0.38 and drawn brows
     lower the brows by 0.26 — one of the three alone is not a wrinkled nose */
  for (const k of Object.keys(real.faces)) { assert.equal(real.faces[k].nose.length, 3); assert.ok(!Z(k).nose.on.length && Z(k).nose.text === 'спокоен' && B.wrinkled(S(k), b) === 0, 'ложное «нос сморщен»: ' + say(k)); }
  assert.ok(S('grin').noseWing - S('calm').noseWing > 0.3 && S('browsDown').noseBrow - S('calm').noseBrow > 0.2, 'крылья носа на широкой улыбке и брови на сведённых бровях: ' + (S('grin').noseWing - S('calm').noseWing).toFixed(2) + ' / ' + (S('browsDown').noseBrow - S('calm').noseBrow).toFixed(2));
  assert.ok(Math.abs(CALM.noseWing - real.faces.calm.nose[0]) < 0.01 && Math.abs(CALM.noseBrow - real.faces.calm.nose[1]) < 0.01 && Math.abs(CALM.noseTip - real.faces.calm.nose[2]) < 0.01, 'спокойное лицо управляемого зрителя — с числами носа настоящего спокойного лица');
  /* and after the brows went up (the model's «brows drawn» and «narrowed» fall to nothing), the calm face is calm */
  const after = new B.Baseline(); for (let i = 0; i < 100; i++) after.add(S('calm'), 0.1); for (let n = 0; n < 5; n++) { for (let i = 0; i < 20; i++) after.add(S('browsUp'), 0.1); for (let i = 0; i < 100; i++) after.add(S('calm'), 0.1); }
  assert.ok(B.zones(S('calm'), after).every(z => !z.on.length) && Math.abs(after.m.browDown - S('calm').browDown) < 0.01 && Math.abs(after.m.eyeSquint - S('calm').eyeSquint) < 0.01, 'уровень покоя на числах настоящей модели: ' + after.m.browDown.toFixed(3) + ' / ' + after.m.eyeSquint.toFixed(3));
});

test('сохранённые ответы настоящей модели на настоящих фотографиях выражений (Wikimedia Commons, только числа; модель здесь не запускается): своих чисел для носа и щёк она не даёт вовсе — сами щёки не читаются (строка «Щёки» — «видны только в улыбке»), нос читается по точкам лица (следующий тест); по числам модели отвращение видно только по верхней губе; уголки губ вниз — не всегда', () => {
  const P = real.photos.list, at = (p, n) => p.scores[real.names.indexOf(n)], both = (p, n) => (at(p, n + 'Left') + at(p, n + 'Right')) / 2;
  assert.ok(P.length >= 10 && P.every(p => p.scores.length === 52 && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(p.page) && p.licence && p.shows), 'у каждой фотографии — страница на Commons, лицензия и что на ней');
  /* the nose is visibly wrinkled on four of them; the model's numbers for the nose are zero on all ten, and so are the numbers for the cheeks */
  assert.ok(P.filter(p => p.has.nose).length >= 4);
  for (const p of P) { assert.ok(Math.max(at(p, 'noseSneerLeft'), at(p, 'noseSneerRight')) < 0.01, 'модель дала число носа — обновите тексты: ' + p.file); assert.ok(Math.max(at(p, 'cheekSquintLeft'), at(p, 'cheekSquintRight'), at(p, 'cheekPuff')) < 0.01, 'модель дала число щёк — обновите BLIND и тексты: ' + p.file); }
  assert.deepEqual(B.BLIND, { cheek: 'видны только в улыбке' }, 'поэтому строка «Щёки» на панели так и говорит: сами щёки не читаются, только их подъём в улыбке — по глазам'); assert.equal(B.UNSEEN, 'не читается');
  /* what the page makes of each face. Every photograph is another person, there is no calm face of their own: the calm face of the scripted viewer
     stands in — for the model's numbers. The points of these faces are not kept and would mean nothing against another person's calm
     face, so here the nose has nothing to be read from, and its row says so */
  const b = base(), S = p => ({ ...sampleFrom({ faceLandmarks: [mesh()], faceBlendshapes: [{ categories: cats((n, i) => p.scores[i]) }] }, 0, 1), yaw: 0, pitch: 0, roll: 0, scale: 0.2, lidLow: 0.5 });
  const Z = p => Object.fromEntries(B.zones(S(p), b).map(z => [z.id, z])), E = p => B.expressions(S(p), b), by = n => P.find(p => p.file.startsWith(n));
  for (const p of P) { assert.equal(Z(p).nose.text, 'не читается'); assert.ok(!Z(p).cheek.on.includes('подняты') && !Z(p).cheek.on.includes('надуты'), 'своих чисел для щёк модель не дала'); }
  /* disgust by the model's own numbers: the raised upper lip is read, and it alone */
  const lip = P.filter(p => p.has.upperLip); assert.equal(lip.length, 3); for (const p of lip) { assert.ok(Z(p).lips.on.includes('верхняя поднята'), p.file + ': ' + both(p, 'mouthUpperUp').toFixed(2)); assert.ok(E(p).disgust > 0.15, p.file + ' отвращение ' + E(p).disgust.toFixed(2)); }
  assert.ok(E(by('Disgust_expression_cropped')).disgust >= 0.3 && E(by('GalSneer')).disgust >= 0.25);
  const noseOnly = by('A_woman_with_a_look'); assert.ok(noseOnly.has.nose && !noseOnly.has.upperLip && E(noseOnly).disgust < 0.05, 'по числам самой модели сморщенный нос без поднятой губы отвращением не выходит — модель его не видит');
  /* corners of the mouth down: read on some faces, missed on others just as plain */
  const frown = P.filter(p => p.has.frown), seen = frown.filter(p => Z(p).lips.on.includes('уголки вниз')); assert.ok(frown.length >= 6 && seen.length >= 2 && frown.length - seen.length >= 3, `уголки вниз прочитаны на ${seen.length} из ${frown.length}`);
  assert.ok(both(by('Frown_(4379487517)'), 'mouthFrown') > 0.4 && both(by('Frown.JPG'), 'mouthFrown') < 0.05);
  /* and a known misreading: a face crying, seen from the side, comes out as a smile */
  const cry = P.find(p => p.has.cry); assert.ok(both(cry, 'mouthSmile') > 0.5 && lead(E(cry)) === 'smile' && Math.abs(cry.yaw) > 20, 'плач в профиль: улыбка ' + both(cry, 'mouthSmile').toFixed(2) + ', поворот ' + cry.yaw);
});

test('нос по точкам лица: три длины вокруг носа считаются в собственных осях лица — наклон к плечу, размер лица в кадре и пропорции кадра их не меняют; сморщенный нос укорачивает все три', () => {
  /* a flat face drawn by hand: the outer and inner corners of the eyes, the inner ends of the brows, the bridge, the tip and the base of the nose, its wings */
  const draw = (o = {}, turn = 0, size = 1, aspect = 1) => { const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })), at = (i, x, y) => { const c = Math.cos(turn), q = Math.sin(turn); lm[i] = { x: 0.5 + size * (x * c - y * q) / aspect, y: 0.5 + size * (x * q + y * c), z: 0 }; };
    const g = { wing: 0.086, brow: 0.05, tip: 0.09, ...o }; at(33, -0.1, 0); at(263, 0.1, 0); at(133, -0.04, 0); at(362, 0.04, 0); at(107, -0.03, -g.brow); at(336, 0.03, -g.brow); at(168, 0, -0.005); at(4, 0, -0.005 + g.tip); at(2, 0, 0.1); at(48, -0.035, g.wing); at(278, 0.035, g.wing); return noseFrom(lm, aspect); };
  const near = (a, c, eps = 1e-9) => Object.keys(a).every(k => Math.abs(a[k] - c[k]) < eps), calm = draw();
  /* lengths in widths of the face between the outer corners of the eyes (0.2 here): the wings 0.43 below the inner corners, the brows 0.25 above, the tip 0.45 below the bridge */
  assert.ok(near(calm, { noseWing: 8 * (0.6 - 0.43), noseBrow: 8 * (0.6 - 0.25), noseTip: 8 * (0.6 - 0.45) }), JSON.stringify(calm));
  for (const [turn, size, aspect] of [[0.35, 1, 1], [-0.5, 1, 1], [0, 0.6, 1], [0, 1.7, 1], [0.2, 0.8, 4 / 3], [0, 1, 16 / 9], [-0.3, 1.2, 3 / 4]]) assert.ok(near(draw({}, turn, size, aspect), calm), 'наклон ' + turn + ', размер ' + size + ', кадр ' + aspect.toFixed(2));
  /* the nose wrinkles: the wings rise by a twentieth of the width, the brows come down and the tip rises by as much — each number grows by 8 × 0.05 */
  const up = draw({ wing: 0.076, brow: 0.04, tip: 0.08 }, 0.2, 0.9, 4 / 3); for (const k of Object.keys(calm)) assert.ok(Math.abs(up[k] - calm[k] - 0.4) < 1e-9, k + ' ' + (up[k] - calm[k]));
  assert.equal(noseFrom(mesh()), null, 'точки не складываются в лицо — чисел нет'); const none = sampleFrom({ faceLandmarks: [mesh()] }, 0, 1); assert.ok(none.present && none.noseWing === undefined);
  /* and the sample carries them, next to the model's own (dead) number */
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })); for (const [i, x, y] of [[33, 0.4, 0.5], [263, 0.6, 0.5], [133, 0.46, 0.5], [362, 0.54, 0.5], [107, 0.47, 0.45], [336, 0.53, 0.45], [168, 0.5, 0.495], [4, 0.5, 0.585], [2, 0.5, 0.6], [48, 0.465, 0.586], [278, 0.535, 0.586], [468, 0.445, 0.5], [473, 0.585, 0.5], [159, 0.43, 0.491], [386, 0.57, 0.491]]) lm[i] = { x, y, z: 0 };
  const s = sampleFrom({ faceLandmarks: [lm] }, 0, 1); assert.ok(near(s, calm) || near({ noseWing: s.noseWing, noseBrow: s.noseBrow, noseTip: s.noseTip }, calm), JSON.stringify([s.noseWing, s.noseBrow, s.noseTip])); assert.equal(s.sneer, 0);
});

/* the middle face of several: each number is the median of theirs */
const middle = list => { const o = { ...list[0] }; for (const k of Object.keys(o)) if (typeof o[k] === 'number') o[k] = B.median(list.map(q => q[k])); return o; };
test('нос по точкам лица на настоящих парах «тот же человек: спокойное лицо → выражение» (Wikimedia Commons и проверочные фильмы, только числа; модель здесь не запускается): сморщенный нос назван на трёх людях из трёх, у кого голова прямо; улыбки, смех, брови, веки, рот, повороты, наклоны и расстояние его не дают; при сильном повороте нос не читается', () => {
  const sets = real.pairs.sets, S = f => face({ noseWing: f.n[0], noseBrow: f.n[1], noseTip: f.n[2], yaw: f.pose[0], pitch: f.pose[1], roll: f.pose[2], smile: f.smile, upperLipUp: f.upLip });
  assert.ok(sets.length >= 10 && sets.every(x => x.file && x.licence && x.what && x.faces.length >= 3 && x.faces.every(f => f.n.length === 3 && f.pose.length === 3 && f.shows)), 'у каждого набора — файл, лицензия и что на снимках'); assert.ok(sets.filter(x => /^https:\/\/commons\.wikimedia\.org\/wiki\//.test(x.page || '')).length >= 6);
  /* the calm level of each person: the middle of their own calm faces (a set with no calm face: the middle of all its faces) */
  const level = x => { const calm = x.level === 'median' ? x.faces : x.faces.filter(f => f.calm), b = new B.Baseline(); assert.ok(calm.length >= 1, x.id); const m = middle(calm.map(S)); for (let i = 0; i < 60; i++) b.add(m, 0.1); return b; };
  const least = (f, b) => Math.min(f.n[0] - b.m.noseWing, f.n[1] - b.m.noseBrow, f.n[2] - b.m.noseTip), row = (f, b) => Object.fromEntries(B.zones(S(f), b).map(z => [z.id, z])).nose, out = [], seen = [], others = [], far = [];
  for (const x of sets) { const b = level(x);
    for (const f of x.faces) { const z = row(f, b), v = B.wrinkled(S(f), b), l = least(f, b), tag = `${x.id}/${f.at} ${l.toFixed(2)}→${v.toFixed(2)}`;
      if (f.nose === true) { seen.push({ x: x.id, l, v }); assert.equal(z.text, 'сморщен', 'сморщенный нос не назван: ' + tag); assert.ok(B.expressions(S(f), b).disgust >= 0.2 || f.smile > 0.3, 'и в «отвращение» не попал: ' + tag); }
      else if (f.nose === 'far') { far.push(tag); assert.equal(z.text, 'не читается', 'голова повёрнута далеко: ' + tag); assert.ok(l > 0.24, 'а сами точки нос показывают: ' + tag); }
      else { assert.ok(!z.on.length, 'ложное «нос сморщен»: ' + tag + ' — ' + f.shows); if (!f.calm && B.noseSeen(S(f), b) === 1) others.push({ tag, l }); }
      out.push(tag); } }
  /* three people with the head straight: 0.34–0.64 above their calm level; every other face read in full stays under the 0.19 it counts from */
  assert.deepEqual([...new Set(seen.map(q => q.x))].sort(), ['mosaic8', 'series4', 'seven']); assert.equal(seen.length, 4); assert.equal(far.length, 1);
  const lo = Math.min(...seen.map(q => q.l)), hi = Math.max(...seen.map(q => q.l)), top = others.sort((a, c) => c.l - a.l)[0];
  assert.ok(lo > 0.33 && hi < 0.66 && Math.min(...seen.map(q => q.v)) >= 0.4, `сморщенный нос: ${lo.toFixed(2)}…${hi.toFixed(2)}`); assert.ok(others.length >= 60 && top.l < 0.17, `остальные лица, ${others.length}: самое высокое — ${top.tag}`);
  /* a still face that sways: the number trembles far below that */
  const sway = sets.find(x => x.id === 'film-sway'), bs = level(sway); assert.ok(least(sway.faces.find(f => f.at === 'highest'), bs) < 0.05, sway.what);
  /* the films of one photograph altered: a nod and a head tipped back by ten degrees (the photograph squeezed) shorten the nose on the picture —
     0.21–0.23, past the 0.19 — and that is exactly where the pose switches the reading off */
  for (const id of ['film-faces', 'film-faces2', 'film-mimic']) { const x = sets.find(q => q.id === id), b = level(x); for (const f of x.faces) assert.ok(B.wrinkled(S(f), b) < 0.02, id + '/' + f.at + ' ' + B.wrinkled(S(f), b).toFixed(3)); }
  const ff = sets.find(x => x.id === 'film-faces'), bf = level(ff), low = ff.faces.find(f => f.at === 'pitchM22'); assert.ok(least(low, bf) > 0.19 && Math.abs(low.pose[1] - ff.faces[0].pose[1]) >= 9.5 && B.noseSeen(S(low), bf) < 0.1, 'голова запрокинута: ' + least(low, bf).toFixed(2) + ' при наклоне ' + (low.pose[1] - ff.faces[0].pose[1]).toFixed(1) + '°');
  /* what is missed, and says so in the README: a face crying, and a wrinkled nose in a grimace seen from far aside */
  const du = sets.find(x => x.id === 'duchenne'), bd = level(du); assert.ok(du.faces.filter(f => /плач/.test(f.shows)).every(f => !row(f, bd).on.length));
});

test('нос по точкам лица: уровень покоя держится тем же правилом, что у остальных чисел; сморщенный нос попадает в «отвращение» показа и сохраняется числом, как остальные признаки', () => {
  const NOSE = w => ({ noseWing: CALM.noseWing + w, noseBrow: CALM.noseBrow + w, noseTip: CALM.noseTip + w }), lvl = b => [b.m.noseWing, b.m.noseBrow, b.m.noseTip].map(x => +x.toFixed(2));
  /* a nose held wrinkled for a minute does not pull the level up; small drift does */
  const b = base(); assert.deepEqual(lvl(b), [CALM.noseWing, CALM.noseBrow, CALM.noseTip]); for (let i = 0; i < 600; i++) b.add(face(NOSE(0.45)), 0.1); assert.deepEqual(lvl(b), [CALM.noseWing, CALM.noseBrow, CALM.noseTip], 'минута сморщенного носа уровень не сдвинула'); assert.ok(B.wrinkled(face(NOSE(0.45)), b) > 0.7);
  for (let i = 0; i < 3000; i++) b.add(face(NOSE(0.05)), 0.1); assert.ok(Math.abs(b.m.noseWing - CALM.noseWing - 0.05) < 0.01, 'медленный сдвиг на 0,05 уровень догнал: ' + b.m.noseWing.toFixed(3));
  /* the calibration caught a wrinkled nose: the level is too high, the calm face rests below it — twenty seconds of that, and the level comes down */
  const hi = new B.Baseline(); for (let i = 0; i < 40; i++) hi.add(face(NOSE(0.45)), 0.1); assert.ok(Math.abs(hi.m.noseWing - CALM.noseWing - 0.45) < 0.01); assert.equal(B.wrinkled(face(NOSE(0.45)), hi), 0);
  for (let i = 0; i < 190; i++) hi.add(face(), 0.1); assert.ok(hi.m.noseWing - CALM.noseWing > 0.44, 'раньше двадцати секунд уровень не трогается'); for (let i = 0; i < 260; i++) hi.add(face(), 0.1); assert.ok(Math.abs(hi.m.noseWing - CALM.noseWing) < 0.085 && B.wrinkled(face(NOSE(0.45)), hi) > 0.5, 'уровень, снятый со сморщенного носа, спустился: ' + hi.m.noseWing.toFixed(3));
  for (let i = 0; i < 1800; i++) hi.add(face(), 0.1); assert.ok(Math.abs(hi.m.noseWing - CALM.noseWing) < 0.01, 'а остаток (в пределах 0,08) дотянулся за минуты, как у остальных чисел: ' + hi.m.noseWing.toFixed(3));
  /* the showing: ten seconds with the nose wrinkled — «отвращение» in its numbers, and a lower interest than the same ten seconds with a still face */
  const sour = view([[10, face(NOSE(0.45))]], { cap: 10, end: 'max' }), still = watch(10), sc = new B.Scorer();
  assert.ok(sour.f.disgust > 0.5 && still.f.disgust === 0, 'отвращение за показ: ' + sour.f.disgust.toFixed(2)); assert.ok(sc.interest(sour.f) < sc.interest(still.f) - 0.1, `интерес ${sc.interest(sour.f).toFixed(2)} против ${sc.interest(still.f).toFixed(2)}`);
  /* with a mouth stretched like a smile a bunched nose is the grimace of crying — neither disgust nor joy, as with the model's own number; with the upper lip raised as well the disgust is stronger */
  const e = o => B.expressions(face(o), base()); assert.ok(e({ ...NOSE(0.45), smile: 0.7 }).disgust < 0.1 && e({ ...NOSE(0.45), smile: 0.7 }).smile < 0.1 && lead(e({ ...NOSE(0.45), smile: 0.7 })) === 'sad'); assert.ok(e({ ...NOSE(0.45), upperLipUp: 0.5 }).disgust > e(NOSE(0.45)).disgust + 0.1);
  /* the real numbers of one pair, through a showing: the calm face of the set, then its wrinkled nose */
  const u = real.pairs.sets.find(x => x.id === 'seven'), S = f => face({ noseWing: f.n[0], noseBrow: f.n[1], noseTip: f.n[2], yaw: f.pose[0], pitch: f.pose[1], roll: f.pose[2], smile: f.smile, upperLipUp: f.upLip }), bu = new B.Baseline(), mu = middle(u.faces.map(S)); for (let i = 0; i < 49; i++) bu.add(mu, 0.1);
  const ex = new B.Exposure({ cap: 10 }); for (let i = 0; i < 100; i++) ex.add(S(u.faces.find(f => f.nose)), 0.1, bu); const fu = ex.features(bu); assert.ok(fu.disgust >= 0.25 && fu.attn > 0.9, 'настоящая пара за показ: отвращение ' + fu.disgust.toFixed(2));
});

/* a viewer run through the same steps as the page: choose → show → read → record */
const CAPS = { article: 18, photo: 10, video: 12 };
function session(react, views, seed = 3) {
  const rand = B.rng(seed), p = new B.Profile(), sc = new B.Scorer(), h = new B.Habits(), recent = [], shown = [], journal = []; h.startSession();
  for (let i = 0; i < views; i++) {
    const { topic, how } = B.chooseTopic(catalog.topics, p, { recent, rand }), format = ['article', 'photo', 'video'][i % 3], cap = CAPS[format];
    /* the colour of a showing does not depend on its topic: every second one is blue, the others red */
    const kind = react(topic, i), v = kind === 'love' ? love(cap) : kind === 'watch' ? watch(cap) : kind === 'grim' ? grim(cap) : kind === 'dull' ? dull(cap) : leave(cap), interest = sc.interest(v.f), hue = i % 2 ? 'hue:blue' : 'hue:red';
    p.record([...catalog.topicKeys(topic), 'format:' + format], v.f, interest, { how }); p.record([hue], v.f, B.colourValue(p, 'domain:' + topic.domain, interest), { how, count: false }); h.record(v.e, interest, format);
    recent.push(topic.id); shown.push({ topic, how, interest, f: v.f }); journal.push({ how, interest, format, part: v.f.part, attn: v.f.attn, face: Object.fromEntries(['smile', ...B.XF].map(k => [k, v.f[k] || 0])) });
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

test('зритель, который отвечает только лицом: смотрит всё до конца с тем же вниманием — профиль верный, любимое показывается всё чаще', () => {
  const likes = ['tech', 'science'], { p, h, shown, journal } = session((t, i) => (likes.includes(t.domain) ? 'love' : i % 2 ? 'grim' : 'dull'), 200, 11), mine = x => likes.includes(x.topic.domain);
  assert.ok(shown.every(x => Math.abs(x.f.part - 1) < 1e-9 && x.f.attn > 0.97 && x.f.away === 0 && Math.abs(x.f.dwell - 0.3) < 1e-9), 'время просмотра и внимание у всех показов одни и те же');
  const m = a => a.reduce((x, y) => x + y.interest, 0) / a.length, loved = shown.filter(mine), rest = shown.filter(x => !mine(x));
  assert.ok(m(loved) > 0.75 && m(rest) < 0.4 && Math.max(...rest.map(x => x.interest)) < 0.45, `интерес: любимое ${m(loved).toFixed(2)}, остальное ${m(rest).toFixed(2)}`);
  assert.ok(B.signal(p).ok); const seg = B.segments(p, catalog); assert.ok(!seg.flat); assert.deepEqual(seg.list.slice(0, 2).map(s => s.id).sort(), ['explorer', 'techie']);
  const lk = B.liked(p, 'topic', 7); assert.ok(lk.length >= 5 && lk.every(s => likes.includes(catalog.topic(s.key.split(':')[1]).domain)), 'что держит — только любимое'); assert.ok(B.pagePlan(p, h, catalog).ready && B.lossZones(p).length > 0);
  const share = a => a.filter(mine).length / a.length, first = share(shown.slice(0, 30)), last = share(shown.slice(-80)); assert.ok(last > 0.6 && last > first + 0.3, `доля любимого: начало ${first.toFixed(2)} → конец ${last.toFixed(2)}`);
  const tech = p.stat('domain:tech'), cold = p.list('domain', 3).filter(s => !likes.includes(s.key.split(':')[1])).sort((a, b) => b.n - a.n)[0];
  assert.ok(tech.smile > 0.3 && tech.face.disgust < 0.01 && tech.face.bored < 0.01 && tech.neg < 0.05); assert.ok(cold.smile < 0.01 && cold.neg > 0.4 && Math.max(cold.face.disgust, cold.face.bored) > 0.3, 'по нелюбимой области записано, что делало лицо: ' + JSON.stringify(cold.face));
  const fp = B.facePortrait(journal); assert.deepEqual([fp.ready, fp.seen, fp.left], [false, 200, 0], 'никто не уходил в начале — сравнивать не с чем'); assert.ok(['smile', 'disgust', 'bored'].every(k => fp.rows.some(r => r.key === k && r.all >= 0.03)), 'что лицо делало в среднем: ' + fp.rows.map(r => r.ru + ' ' + r.all.toFixed(2)).join(', '));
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
  assert.equal(a.length, 10, 'все десять найденных статей остались'); assert.equal(a[0].title, 'Кофе'); assert.equal(a[0].text, 'Кофе — напиток из жареных и перемолотых зёрен кофейного дерева или кофейного куста.');
  for (const x of a) { assert.ok((x.img === null ? typeof x.draw === 'function' : x.img.startsWith('https://')) && x.url.startsWith('https://ru.wikipedia.org/') && x.text.length >= 60 && x.text.length <= 301 && x.full.length <= 1101 && x.full.startsWith(x.text.replace(/…$/, '').slice(0, 50))); assert.ok(!/[()[\]́]|араб\.|лат\./.test(x.text), x.text); }
  assert.deepEqual(a.map(x => x.late), [0, 0, 0, 0, 0, 0, 0, 0, 1, 1]); assert.deepEqual(a.slice(-2).map(x => [x.title, x.img === null]), [['Кофезаменители', false], ['Напиток', true]], 'статья с маленькой картинкой и статья без картинки не выброшены: они идут последними, вторая — страницей текста');
  assert.ok(a.some(x => x.full.length > x.text.length + 100), '«Подробнее» есть что раскрыть'); assert.deepEqual(a[0].keys, ['topic:coffee', 'domain:food', 'mood:cozy', 'who:masters', 'format:article']);
  const sf = catalog.topic('surfing'), v = parseVideos(fx('videos.json'), sf); assert.ok(v.length >= 2); for (const x of v) { assert.match(x.video, /^https:\/\/upload\.wikimedia\.org\/.*\.webm/); assert.equal(x.title, sf.ru); assert.ok(x.sub && x.duration >= 4 && x.keys.includes('format:video') && x.credit.startsWith('Wikimedia Commons')); assert.ok(!/[<>]/.test(x.credit + x.sub + x.text)); }
  assert.equal(v.length, 4, 'ничего из найденного не выброшено'); assert.deepEqual(v.map(x => /^Surfing-10126/.test(x.sub)), [true, false, false, true], 'второй ролик той же серии не выброшен, а ждёт за остальными');
  const cr = catalog.topic('craftsman'), ph = parsePhotos(fx('photos.json'), cr); assert.equal(ph.length, 5, 'все пять найденных фотографий остались'); assert.deepEqual(ph.map(x => x.late), [0, 0, 0, 0, 1]); assert.match(ph[4].sub, /unmask'd .* 1\)$/, 'второй снимок той же серии — последним'); for (const x of ph) { assert.match(x.img, /^https:\/\/(thumb|upload)\.wikimedia\.org\//); assert.equal(x.title, cr.ru); assert.ok(!/[<>]/.test(x.credit + x.sub + x.text)); }
  const evil = parseArticles({ query: { pages: [{ pageid: 1, title: 'x', extract: 'y'.repeat(90), thumbnail: { source: 'http://evil.example/a.jpg', width: 900 } }, { pageid: 2, title: 'z', extract: 'q'.repeat(90), thumbnail: { source: 'https://evil.example/upload.wikimedia.org/a.jpg', width: 900 } }] } }, t);
  assert.equal(evil.length, 2); assert.ok(evil.every(x => x.img === null && x.late === 1 && typeof x.draw === 'function' && !/evil/.test(JSON.stringify(x))), 'картинка с чужого адреса или по http не загружается никогда: статья показывается страницей текста');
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
  /* what is dropped — only what cannot be played (made from a real record); a clip of under 4 seconds is kept and waits behind the rest */
  const rec = clips['surfing:tall'].query.pages[0], vi = rec.videoinfo[0], one = o => parseVideos({ query: { pages: [{ ...rec, videoinfo: [{ ...vi, ...o }] }] } }, sf);
  assert.equal(one({})[0].late, 0); assert.equal(one({ duration: 3.9 })[0].late, 2); assert.equal(one({ duration: undefined })[0].late, 2, 'длина неизвестна — тоже в конец'); assert.equal(one({ duration: 4 })[0].late, 0); assert.equal(one({ duration: 5400 })[0].late, 0);
  assert.equal(one({ derivatives: [], mime: 'application/ogg' }).length, 0, 'Theora без перекодированной копии браузеры не играют');
  assert.equal(one({ derivatives: [{ src: vi.url, type: 'application/dash+xml', width: 1080, height: 1920 }], mime: 'video/mpeg' }).length, 0);
  assert.deepEqual(one({ derivatives: [] })[0].sources, [{ src: vi.url, type: 'video/webm' }], 'копий ещё нет — играет сам файл');
  assert.equal(one({ derivatives: [{ src: 'https://evil.example/upload.wikimedia.org/a.webm', type: 'video/webm', width: 608, height: 1080 }, { src: 'http://upload.wikimedia.org/a.webm', type: 'video/webm', width: 608, height: 1080 }], mime: 'video/x' }).length, 0, 'чужой адрес и http — не источник');
  assert.deepEqual(sourcesOf({ derivatives: [{ src: vi.url, type: 'video/webm; codecs="vp9"><script>', width: 608, height: 1080 }] }), [{ src: vi.url, type: 'video/webm' }], 'тип с посторонними знаками обрезан до вида файла');
});

import { clipOrder, textPage } from '../content.js';
import { exportData, renderPage } from '../views.js';
test('ролики Commons: разбор одного ответа — отмеченные как лучшие → вертикальные → короткие → порядок поиска', () => {
  const g = catalog.topic('guitar'), wide = parseVideos(clips['guitar:video'], g), order = ids(clips['guitar:video']);
  assert.equal(wide.length, 10); assert.ok(wide.every(x => !x.tall));
  assert.equal(wide[0].best, 2); assert.equal(order.indexOf(wide[0].id), 8, 'избранный ролик Commons стоял в поиске девятым — в разобранном ответе он первый'); assert.ok(wide[0].duration > 300, 'и он первый, хотя длинный');
  const short = wide.slice(1).filter(x => x.duration <= 60); assert.deepEqual(wide.slice(1, 1 + short.length), short, 'за ним — короткие'); assert.equal(short.length, 2);
  for (const part of [short, wide.slice(1 + short.length)]) assert.deepEqual(part.map(x => order.indexOf(x.id)), part.map(x => order.indexOf(x.id)).sort((a, b) => a - b), 'внутри группы — порядок поиска');
  /* the two real answers for one topic in one list: the portrait clip goes between the featured one and the short ones */
  const both = { query: { pages: [...clips['guitar:video'].query.pages, ...clips['guitar:tall'].query.pages.map(p => ({ ...p, index: 99 }))] } }, mix = parseVideos(both, g);
  assert.equal(mix.length, 11); assert.deepEqual(mix.slice(0, 4).map(x => [x.best, x.tall, x.duration <= 60]), [[2, false, false], [0, true, true], [0, false, true], [0, false, true]]);
  const cats = parseVideos(clips['cats:video'], catalog.topic('cats')); assert.equal(cats[0].best, 1, '«quality» — тоже отметка, но ниже избранного'); assert.equal(cats.length, 4);
  /* the rule itself: a mark outweighs the shape, the shape — the length, the length — a further shot of a series; a clip of under four seconds is behind everything */
  const c = o => ({ best: 0, tall: false, duration: 30, late: 0, ...o }), before = (x, y) => assert.ok(clipOrder(c(x), c(y)) < 0 && clipOrder(c(y), c(x)) > 0, JSON.stringify([x, y]));
  before({ best: 1, duration: 900 }, { tall: true }); before({ best: 2 }, { best: 1, tall: true }); before({ tall: true, duration: 900 }, { duration: 10 }); before({ duration: 10 }, { duration: 61 }); before({}, { late: 1 }); before({ duration: 900, late: 1 }, { best: 2, tall: true, duration: 3, late: 2 });
  assert.equal(clipOrder(c({}), c({})), 0, 'равные остаются в порядке поиска');
});

test('материалы: выбрасывается только то, что нельзя показать; слабое идёт последним в своей теме', () => {
  const t = catalog.topic('coffee'), long = 'Кофе — напиток из жареных зёрен. '.repeat(4), pic = (w, src = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/A.jpg/960px-A.jpg') => ({ source: src, width: w });
  const a = parseArticles({ query: { pages: [
    { index: 1, pageid: 1, title: 'Кофе (значения)', extract: 'Кофе может означать: напиток; род растений; цвет.', thumbnail: pic(960) },
    { index: 2, pageid: 2, title: 'Без картинки', extract: long },
    { index: 3, pageid: 3, title: 'С маленькой картинкой', extract: long, thumbnail: pic(120) },
    { index: 4, pageid: 4, title: 'Одна строка', extract: 'Сорт кофе.', thumbnail: pic(960) },
    { index: 5, pageid: 5, title: 'Обычная', extract: long, thumbnail: pic(960) },
    { index: 6, pageid: 6, title: 'Пустая' }] } }, t);
  assert.deepEqual(a.map(x => x.title), ['Обычная', 'Без картинки', 'С маленькой картинкой', 'Одна строка', 'Пустая'], 'выброшена только страница значений: это список ссылок, а не материал');
  assert.deepEqual(a.map(x => [x.late, x.img === null, typeof x.draw]), [[0, false, 'undefined'], [1, true, 'function'], [1, false, 'undefined'], [1, false, 'undefined'], [1, true, 'function']]);
  /* photos: made from a real record */
  const rec = fx('photos.json').query.pages[2], ii = rec.imageinfo[0], cr = catalog.topic('craftsman'), one = (o, title = rec.title) => parsePhotos({ query: { pages: [{ ...rec, title, imageinfo: [{ ...ii, ...o }] }] } }, cr);
  const tiffThumb = ii.thumburl.replace(/\/[^/?]+(\?|$)/, '/lossy-page1-960px-Scan.tif.jpg$1'), rawThumb = ii.thumburl.replace(/\/[^/?]+(\?|$)/, '/960px-Scan.tif$1');
  assert.equal(one({})[0].late, 0); assert.equal(one({ mime: 'image/tiff', thumburl: tiffThumb })[0].img, tiffThumb, 'TIFF не выброшен: Commons отдаёт его копию в JPEG');
  assert.equal(one({ mime: 'image/tiff', thumburl: rawThumb }).length, 0, 'TIFF без копии для показа браузер не нарисует'); assert.equal(one({ mime: 'image/x-xcf', thumburl: undefined }).length, 0);
  assert.equal(one({ mime: 'image/png', thumburl: undefined })[0].img, ii.url, 'копии нет, но сам файл браузер рисует — показывается он');
  assert.equal(one({ thumburl: 'https://evil.example/a.jpg', url: 'http://upload.wikimedia.org/a.jpg' }).length, 0, 'чужой адрес и http — не картинка');
  for (const o of [{ width: 400, height: 300 }, { width: 6000, height: 900 }, { width: 800, height: 3000 }]) { const p = one(o); assert.equal(p.length, 1, 'узкая, панорама, высокая полоса — не выброшены'); assert.equal(p[0].late, 1); }
  assert.equal(parsePhotos({ query: { pages: [{ ...rec, imageinfo: [] }] } }, cr).length, 0);
  const series = parsePhotos({ query: { pages: [1, 2, 3].map(n => ({ ...rec, index: n, pageid: n, title: n === 3 ? 'File:Other shot.jpg' : `File:Workshop series 0${n}.jpg` })) } }, cr); assert.deepEqual(series.map(x => x.id), ['p1', 'p3', 'p2'], 'ещё один кадр той же серии ждёт за остальными');
  /* clips: one of under four seconds is kept and comes after everything else of its topic */
  const sf = catalog.topic('surfing'), pages = clips['surfing:tall'].query.pages, quick = { query: { pages: pages.map((p, i) => (i === 0 ? { ...p, videoinfo: [{ ...p.videoinfo[0], duration: 2.4 }] } : p)) } }, v = parseVideos(quick, sf);
  assert.equal(v.length, 9); assert.equal(v[8].id, 'v' + pages.slice().sort((x, y) => x.index - y.index)[0].pageid); assert.equal(v[8].late, 2); assert.ok(v.slice(0, 8).every(x => x.late < 2));
});

test('статья без картинки: страница текста — заголовок и начало статьи в верхней половине ролика, строки не шире листа', () => {
  const it = textPage({ id: 'a77', format: 'article', title: 'Очень длинное название статьи про кофейные традиции разных стран и народов мира, которое не помещается', text: 'Кофе — напиток из жареных и перемолотых зёрен кофейного дерева. '.repeat(12), img: 'https://upload.wikimedia.org/x.jpg' });
  assert.equal(it.img, null); const drawn = [], fills = []; let font = '';
  const x = { set font(v) { font = v; }, get font() { return font; }, measureText: s => ({ width: s.length * parseFloat(/(\d+)px/.exec(font)[1]) * 0.55 }), fillText: (s, px, py) => drawn.push({ s, px, py, size: parseFloat(/(\d+)px/.exec(font)[1]), w: s.length * parseFloat(/(\d+)px/.exec(font)[1]) * 0.55 }), fillRect: (...r) => fills.push(r), createLinearGradient: () => ({ addColorStop() {} }) };
  for (const [w, h] of [[360, 531], [390, 735], [414, 736]]) {
    drawn.length = fills.length = 0; it.draw({ width: w, height: h, getContext: () => x });
    assert.deepEqual(fills[0], [0, 0, w, h], 'лист закрашен целиком'); const head = drawn.filter(d => d.size >= 26), body = drawn.filter(d => d.size < 26);
    assert.ok(head.length >= 2 && head.length <= 3 && /…$/.test(head[head.length - 1].s), 'заголовок — не больше трёх строк, обрезан многоточием'); assert.ok(body.length >= 2 && /…$/.test(body[body.length - 1].s), 'текст обрезан многоточием: ' + body.length);
    for (const d of drawn) { assert.ok(d.px + d.w <= w - 20, `строка шире листа: «${d.s}»`); assert.ok(d.py >= 84 && d.py + d.size * 1.5 <= h * 0.58, 'строка вне своей части листа: ' + d.py); }
    assert.ok(head[0].s.startsWith('Очень длинное') && body[0].s.startsWith('Кофе — напиток'));
  }
  const short = textPage({ id: 'a78', format: 'article', title: 'Кофе', text: '' }); drawn.length = 0; short.draw({ width: 360, height: 531, getContext: () => x }); assert.deepEqual(drawn.map(d => d.s), ['Кофе'], 'статья без текста — лист с одним заголовком');
});

test('данные: всё, что хранится о зрителе в браузере, входит в выгрузку — и то, что добавят в хранилище позже', () => {
  const ctx = { catalog, profile: new B.Profile(), habits: new B.Habits(), scorer: new B.Scorer(), journal: [{ id: 'v1', how: 'explore', interest: 0.4, format: 'video' }], shown: ['v1', 'p2'], triggers: [{ topic: 'coffee', held: true }], best: { coffee: [{ id: 'v1', title: 'Кофе', interest: 0.4 }] }, settings: { auto: false, showCam: true, showGaze: false } };
  ctx.profile.record(['topic:coffee', 'domain:food'], watch(10).f, 0.6);
  /* the very shape the page writes to the browser's memory (app.js, ctx.stored), with one field nobody has thought of yet */
  ctx.stored = () => ({ v: 1, profile: ctx.profile, habits: ctx.habits, scorer: ctx.scorer, journal: ctx.journal.slice(0, 300), shown: ctx.shown, triggers: ctx.triggers.slice(0, 100), best: ctx.best, settings: ctx.settings, savedAt: 5, somethingNew: { x: 1 } });
  const kept = JSON.parse(JSON.stringify(ctx.stored())), out = JSON.parse(JSON.stringify(exportData(ctx)));
  for (const k of Object.keys(kept)) assert.deepEqual(k in out.raw ? out.raw[k] : out[k], kept[k], 'в выгрузке нет того, что хранится под «' + k + '»');
  assert.deepEqual(out.best, kept.best); assert.deepEqual(out.settings, kept.settings); assert.deepEqual(out.raw.somethingNew, { x: 1 }); assert.deepEqual(out.raw.profile, kept.profile);
  const bare = exportData({ ...ctx, stored: undefined }); assert.deepEqual(bare.best, {}); assert.deepEqual(bare.settings, {});
});

test('личная страница: материал без картинки — карточка текста, без пустой рамки на месте картинки', () => {
  const el = { innerHTML: '' }, t = catalog.topics[0], W = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/', U = 'https://ru.wikipedia.org/wiki/';
  const plan = { ready: true, hero: { key: 'topic:' + t.id }, sections: [], found: [], next: [], tone: 'dark', hue: 'neutral', layout: 'mixed', why: ['потому что'], avoid: [] };
  const best = { [t.id]: [{ id: 'a1', title: 'Главное', text: 'т', img: W + 'a.jpg', url: U + 'A' }, { id: 'a2', title: 'С картинкой', text: 'тт', img: W + 'b.jpg', url: U + 'B' }, { id: 'a3', title: 'Без картинки', text: 'Текст статьи', img: null, url: U + 'C' }] };
  renderPage(el, { catalog, profile: { total: 12 }, habits: null, best, page: { plan, extra: {}, builtAt: 1 } });
  const cards = el.innerHTML.split('class="m-card"').slice(1).map(c => c.slice(0, c.indexOf('</a>')));
  assert.equal(cards.length, 2); assert.match(cards[0], /<img [^>]*b\.jpg/); assert.match(cards[0], /С картинкой/);
  assert.doesNotMatch(cards[1], /<img|<canvas/); assert.match(cards[1], /Без картинки/); assert.match(cards[1], /Текст статьи/); assert.match(el.innerHTML, /href="[^"]*wiki\/C"[^>]*class="m-card"><div>/); // (still a link to its source)
  /* the main block does the same when its material has no picture */
  best[t.id][0].img = null; renderPage(el, { catalog, profile: { total: 12 }, habits: null, best, page: { plan, extra: {}, builtAt: 1 } });
  assert.doesNotMatch(el.innerHTML.split('class="m-hero"')[1].split('<h2>')[0], /<img|<canvas/); assert.match(el.innerHTML, /Главное/);
});

const atest = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
/* a pool over the real answers of Commons; extra: answers by «topic:kind:offset» that stand in for (or add to) the real ones */
const lines = []; let busy = 0, peak = 0;
const netOf = (log, extra = {}) => { const starts = []; lines.push(starts); return async url => {
  const u = new URL(url), q = u.searchParams.get('gsrsearch'), off = u.searchParams.get('gsroffset'), t = catalog.topics.find(x => q.endsWith(' ' + x.en) || q === x.q), kind = /fileh:/.test(q) ? 'tall' : /^filetype:video/.test(q) ? 'video' : /^filetype:bitmap/.test(q) ? 'photo' : 'article';
  busy++; peak = Math.max(peak, busy); starts.push({ at: Date.now(), ask: `${t.id}:${kind}:${off}` }); await new Promise(r => setTimeout(r, 5)); busy--;
  log.push(`${t.id}:${kind}:${off}`);
  if (extra[`${t.id}:${kind}:${off}`]) return extra[`${t.id}:${kind}:${off}`];
  if (off !== '0') return { batchcomplete: true };
  return clips[`${t.id}:${kind}`] || (kind === 'photo' ? fx('photos.json') : kind === 'article' ? fx('articles.json') : { batchcomplete: true });
}; };
await atest('пул: «лучшие первыми» — оба поиска роликов темы (вертикальные и все) спрашиваются вместе, до первого выбора; strict, quick, запасной порядок, без повторов; ходы идут по одному, с паузой', async () => {
  const rand = B.rng(1); rand.pick = a => a[0];
  const log = [], g = catalog.topic('guitar'), pool = new Pool({ rand, fetchJson: netOf(log) }), got = [];
  assert.equal(pool.dry(g), false, 'о теме ещё ничего не известно — она не считается пустой');
  got.push(await pool.take(g, 'video')); assert.deepEqual(log, ['guitar:tall:0', 'guitar:video:0'], 'до первого выбора спрошены оба поиска темы'); assert.equal(got[0].best, 2, 'первым по теме идёт избранный, о котором знает только обычный поиск'); assert.ok(!got[0].tall);
  got.push(await pool.take(g, 'video')); assert.equal(log.length, 2, 'оба поиска уже прочитаны — запросов нет'); assert.ok(got[1].tall && /Barockgitarre/.test(got[1].sub), 'за избранным — вертикальный');
  for (let i = 0; i < 9; i++) got.push(await pool.take(g, 'video', { strict: true }));
  assert.equal(new Set(got.map(x => x.id)).size, 11, 'одиннадцать разных роликов, ни одного повтора'); assert.ok(got.every(x => x.format === 'video')); assert.equal(log.length, 2, 'пока есть из чего выбирать, новых запросов нет'); assert.equal(pool.dry(g), false, 'у обычного поиска есть следующая страница');
  assert.equal(await pool.take(g, 'video', { strict: true }), null, 'ролики темы кончились: strict не подменяет формат'); assert.deepEqual(log.slice(2), ['guitar:video:10']); assert.equal(pool.dry(g), true, 'роликов у темы больше нет, и искать их негде');
  const other = await pool.take(g, 'video'); assert.equal(other.format, 'photo', 'запасной порядок: ролик → фото → статья'); assert.equal((await pool.take(g, 'article', { strict: true })).format, 'article');
  pool.put(other); assert.equal((await pool.take(g, 'photo')).id, other.id, 'взятое, но не показанное возвращается в очередь своей темы');
  /* quick (the first 5 seconds, the personal page, the picture of a product): the plain search alone, at once */
  const fast = new Pool({ rand, fetchJson: netOf(log) }); log.length = 0; const q = await fast.take(g, 'video', { quick: true }); assert.deepEqual(log, ['guitar:video:0']); assert.equal(q.best, 2);
  /* …and the portrait search, read by the next unhurried choice, takes its place in the same order */
  const q2 = await fast.take(g, 'video', { strict: true }); assert.deepEqual(log, ['guitar:video:0', 'guitar:tall:0']); assert.ok(q2.tall, 'вертикальный — раньше обычных роликов, полученных до него');
  /* a topic with no portrait clips and a single plain one; then nothing */
  const cf = catalog.topic('coffee'); log.length = 0; const c1 = await fast.take(cf, 'video', { strict: true }); assert.deepEqual(log, ['coffee:tall:0', 'coffee:video:0']); assert.ok(c1 && c1.duration > 600);
  assert.equal(fast.dry(cf), true); assert.equal(await fast.take(cf, 'video', { strict: true }), null); assert.equal(log.length, 2, 'у пустой темы поиск не повторяется'); assert.equal((await fast.take(cf, 'video')).format, 'photo', 'у темы нет роликов — показывается то, что есть');
  fast.put(c1); assert.equal(fast.dry(cf), false, 'взятый, но не показанный ролик вернулся — тема снова с роликом'); assert.equal((await fast.take(cf, 'video', { strict: true })).id, c1.id);
  /* a portrait clip that the plain search returns too is handed out once */
  const twice = new Pool({ rand, fetchJson: netOf(log, { 'guitar:video:0': { batchcomplete: true, query: { pages: [...clips['guitar:tall'].query.pages, ...clips['guitar:video'].query.pages.slice(0, 2)] } } }) }), seen = [];
  for (let i = 0; i < 4; i++) { const it = await twice.take(g, 'video', { strict: true }); if (it) seen.push(it.id); } assert.equal(seen.length, 3); assert.equal(new Set(seen).size, 3);
  /* a turn is one request or the two searches of one topic side by side; turns go one at a time with a breath between them */
  const steps = lines.flatMap(st => st.slice(1).map((x, i) => ({ gap: x.at - st[i].at, pair: /:tall:0$/.test(st[i].ask) && x.ask === st[i].ask.replace(':tall:', ':video:') }))), pairs = steps.filter(x => x.pair), apart = steps.filter(x => !x.pair);
  assert.equal(peak, 2, 'одновременно идут самое большее два запроса'); assert.ok(pairs.length >= 3 && pairs.every(x => x.gap < 60), 'и это два поиска одной темы, ушедшие вместе');
  assert.ok(apart.length >= 6 && Math.min(...apart.map(x => x.gap)) >= 100, 'между ходами пауза: ' + Math.min(...apart.map(x => x.gap)) + ' мс');
});

await atest('пул: порядок выдачи по теме — отмеченные как лучшие → вертикальные → короткие → порядок поиска — среди первых страниц обоих поисков сразу, а дальше — с какой бы страницы ролик ни пришёл; следующие страницы читаются, когда они нужны', async () => {
  const g = catalog.topic('guitar'), first = clips['guitar:video'], tallFirst = clips['guitar:tall'], take = pool => pool.take(g, 'video', { strict: true }), all = async pool => { const out = []; for (let i = 0; i < 60; i++) { const it = await take(pool); if (!it) break; out.push(it); } return out; };
  const copy = (p, n, o = {}) => ({ ...p, pageid: p.pageid + n * 1e9, title: p.title.replace('File:', `File:Zz page ${n} `), videoinfo: [{ ...p.videoinfo[0], extmetadata: { ...p.videoinfo[0].extmetadata, Assessments: { value: o.mark || '' } } }] });
  const searchOrder = ids(first), pos = x => searchOrder.indexOf(x.id), kind = x => [x.best, x.tall, x.duration <= 60];
  /* 1. the real answers: one unmarked portrait clip in the portrait search, a featured landscape one — ninth in the plain search.
        Both searches are read before the first choice, so the featured clip is the first of the topic, the portrait one comes after it. */
  for (const pick of [0, 1, 2, 3]) { // whatever the pool's dice say, both searches for clips start at their first page
    const rand = B.rng(pick + 1); rand.pick = a => a[Math.min(pick, a.length - 1)]; const log = [], pool = new Pool({ rand, fetchJson: netOf(log) }), out = await all(pool);
    assert.deepEqual(log, ['guitar:tall:0', 'guitar:video:0', 'guitar:video:10'], 'три запроса на одиннадцать роликов: оба поиска сразу, следующая страница — только когда выбирать стало не из чего'); assert.equal(pool.cache.get('guitar:video').from, 0); assert.equal(pool.cache.get('guitar:tall').from, 0);
    assert.equal(out.length, 11, 'выдано всё найденное'); assert.deepEqual(out.slice(0, 4).map(kind), [[2, false, false], [0, true, true], [0, false, true], [0, false, true]], 'избранный из обычного поиска — первый по теме → вертикальный → короткие'); assert.equal(pos(out[0]), 8, 'в самом поиске избранный стоит девятым');
    const rest = out.slice(4); assert.ok(rest.every(x => !x.best && !x.tall && x.duration > 60)); assert.deepEqual(rest.map(pos), rest.map(pos).sort((a, b) => a - b), 'остальные — в порядке поиска'); assert.deepEqual(out.slice(2, 4).map(pos), out.slice(2, 4).map(pos).sort((a, b) => a - b));
  }
  /* 2. the plain search is already read (the first 5 seconds ask it in a hurry) and a marked clip waits in it: the portrait clips that
        the portrait search brings afterwards do not get ahead of it */
  { const rand = B.rng(5); rand.pick = a => a[0]; const log = [], many = { batchcomplete: true, query: { pages: [0, 1, 2, 3, 4, 5].map(n => ({ ...copy(tallFirst.query.pages[0], n + 1), index: n + 1 })) } };
    const marked = { ...first, query: { pages: first.query.pages.map((p, i) => (i === 0 ? copy(p, 9, { mark: 'quality' }) : p)) } }, pool = new Pool({ rand, fetchJson: netOf(log, { 'guitar:tall:0': many, 'guitar:video:0': marked }) });
    const head = await pool.take(g, 'video', { quick: true }); assert.deepEqual(log, ['guitar:video:0']); assert.equal(head.best, 2);
    const out = await all(pool); assert.deepEqual(log.slice(1, 2), ['guitar:tall:0']); assert.equal(out.length, 15); assert.deepEqual(kind(out[0]).slice(0, 2), [1, false], 'отмеченный «quality» горизонтальный, полученный раньше, — впереди шести вертикальных без отметок');
    assert.ok(out.slice(1, 7).every(x => x.tall && !x.best)); assert.ok(out.slice(7).every(x => !x.tall && !x.best)); }
  /* 3. a marked clip on a further page of the plain search: the page is asked for only when the first one is used up, and the marked
        clip is the first of everything it brings */
  { const rand = B.rng(6); rand.pick = a => a[0]; const log = [], second = { batchcomplete: true, query: { pages: first.query.pages.map((p, i) => copy(p, 1, i === 4 ? { mark: 'featured' } : {})) } };
    const pool = new Pool({ rand, fetchJson: netOf(log, { 'guitar:video:10': second }) }), out = []; for (let i = 0; i < 11; i++) out.push(await take(pool));
    assert.deepEqual(log, ['guitar:tall:0', 'guitar:video:0'], 'одиннадцать роликов — два запроса'); out.push(...await all(pool)); assert.deepEqual(log, ['guitar:tall:0', 'guitar:video:0', 'guitar:video:10']);
    assert.equal(out.length, 21); assert.equal(out[0].best, 2); assert.equal(out.findIndex((x, i) => i > 0 && x.best === 2), 11, 'избранный со второй страницы обычного поиска приходит с ней — после одиннадцати роликов первых страниц — и идёт первым из неё'); assert.ok(/Zz page 1/.test(out[11].sub)); }
  /* 4. two searches and two pages at once: a «quality» landscape clip waits in the plain search, the portrait search brings an unmarked
        clip with its first page and a featured one with its second */
  { const rand = B.rng(7); rand.pick = a => a[0]; const log = [], tp = tallFirst.query.pages[0], marked = { ...first, query: { pages: first.query.pages.map((p, i) => (i === 0 ? copy(p, 9, { mark: 'quality' }) : p)) } };
    const pool = new Pool({ rand, fetchJson: netOf(log, { 'guitar:video:0': marked, 'guitar:tall:0': { ...tallFirst, continue: { gsroffset: 10 } }, 'guitar:tall:10': { batchcomplete: true, query: { pages: [{ ...copy(tp, 2, { mark: 'featured' }), index: 1 }, { ...copy(tp, 3), index: 2 }] } } }) });
    const out = [await pool.take(g, 'video', { quick: true })]; for (let i = 0; i < 6; i++) out.push(await take(pool));
    assert.deepEqual(out.map(kind), [[2, false, false], [1, false, false], [0, true, true], [2, true, true], [0, true, true], [0, false, true], [0, false, true]], 'избранный → «quality» → вертикальный; со второй страницы вертикальных — избранный вертикальный, за ним обычный вертикальный; потом короткие');
    assert.deepEqual(log, ['guitar:video:0', 'guitar:tall:0', 'guitar:tall:10'], 'следующая страница вертикальных — когда вертикальные кончились'); assert.ok(/Zz page 2/.test(out[3].sub)); assert.equal(pool.cache.get('guitar:video').items.length, 6, 'шесть обычных роликов первой страницы ждали — и пропустили вперёд пришедшие позже');
    /* …and the same without the hurry: both first pages are read together, the order is the same */
    const log2 = [], calm = new Pool({ rand, fetchJson: netOf(log2, { 'guitar:video:0': marked, 'guitar:tall:0': { ...tallFirst, continue: { gsroffset: 10 } }, 'guitar:tall:10': { batchcomplete: true, query: { pages: [{ ...copy(tp, 2, { mark: 'featured' }), index: 1 }, { ...copy(tp, 3), index: 2 }] } } }) }), out2 = []; for (let i = 0; i < 7; i++) out2.push(await take(calm));
    assert.deepEqual(out2.map(kind), out.map(kind)); assert.deepEqual(log2, ['guitar:tall:0', 'guitar:video:0', 'guitar:tall:10']); }
  /* 5. a clip that was taken and not shown returns to its place in the order, not to the end */
  { const rand = B.rng(8); rand.pick = a => a[0]; const pool = new Pool({ rand, fetchJson: netOf([]) }), a = await take(pool), b = await take(pool), c = await take(pool);
    assert.deepEqual([a, b, c].map(kind), [[2, false, false], [0, true, true], [0, false, true]]); pool.put(c); pool.put(b); pool.put(a); assert.deepEqual([await take(pool), await take(pool), await take(pool)].map(x => x.id), [a.id, b.id, c.id], 'вернувшиеся встали по порядку: избранный, вертикальный, короткий'); }
});

await atest('пул: запрос не дошёл — пауза; сеть вернулась (об этом сообщает браузер) — пауза снимается сразу; отказ самого источника (429) возвращением сети не снимается', async () => {
  const g = catalog.topic('guitar'), j = catalog.topic('jazz'), rand = B.rng(3); rand.pick = a => a[0]; let mode = 'down'; const log = [], answer = netOf(log);
  const pool = new Pool({ rand, fetchJson: async url => { if (mode === 'down' || (mode === 'half' && /fileh/.test(url))) throw new TypeError('Failed to fetch'); if (mode === 'busy') throw { status: 429, retry: 30 }; return answer(url); } });
  assert.equal(pool.back(), false, 'паузы нет — снимать нечего');
  assert.equal(await pool.take(g, 'video', { strict: true }), null); assert.equal(pool.online(), false, 'запрос не дошёл: пул ждёт'); assert.ok(pool.coolUntil - Date.now() > 3000, 'первая пауза — около четырёх секунд'); assert.equal(pool.errors, 1, 'два поиска темы ушли вместе и не дошли оба — это одна неудача, а не две');
  mode = 'ok'; assert.equal(await pool.take(g, 'video', { strict: true }), null); assert.equal(log.length, 0, 'пока идёт пауза, источник не спрашивается — даже если сеть уже есть');
  assert.equal(pool.back(), true, 'сеть вернулась: пауза снята'); assert.equal(pool.online(), true); assert.equal(pool.errors, 0, 'и счёт неудач начат заново'); assert.equal((await pool.take(g, 'video', { strict: true })).format, 'video', 'ролик берётся сразу');
  mode = 'busy'; assert.equal(await pool.take(j, 'video', { strict: true }), null); const until = pool.coolUntil; assert.ok(until - Date.now() > 29000, 'источник ответил отказом и просил подождать 30 с');
  assert.equal(pool.back(), false, 'отказ источника возвращением сети не снимается'); assert.equal(pool.coolUntil, until); assert.equal(pool.online(), false);
  /* of the two searches that went out together one fails and the other answers: the pause is taken, the answer is kept, and the count of failures is not started anew by it */
  const half = new Pool({ rand, fetchJson: pool.fetchJson }); mode = 'half'; const first = await half.take(g, 'video', { strict: true });
  assert.equal(half.online(), false, 'один из двух запросов не дошёл: пул ждёт'); assert.equal(half.errors, 1, 'ответ соседнего запроса счёт неудач не обнуляет'); assert.ok(first && !first.tall, 'а пришедший ответ не пропал: ролик из него выдан');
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
