/* Argus GMM — the page: the feed, the reading of the viewer, the triggers. Profile / my page / calculator / data are in views.js.
   Five modules work at the same time and report in the «Агенты» list:
   Наблюдатель (camera → samples) · Аналитик (samples → interest → keys) · Куратор (what to show next)
   · Дизайнер (colours and layout of the personal page) · Сборщик страницы (builds the page while the feed goes on). */
import { catalog, FORMAT, FACET, fieldOfTopic } from './catalog.js';
import { Pool, prepare, styleCard } from './content.js';
import { Sense, SimSense } from './sense.js';
import * as B from './brain.js';
import { renderProfile, renderPage, renderCalc, renderData } from './views.js';

const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const pct = v => (v == null ? '—' : String(Math.round(v * 100)));
const KEY = 'argus.gmm.v1';
const LOCAL = ['127.0.0.1', 'localhost'].includes(location.hostname);
const SIM = LOCAL && new URLSearchParams(location.search).has('sim'); // automatic tests on a developer's machine: a scripted signal instead of a camera

/* ───────── what is kept between sessions: numbers only, in this browser ───────── */
let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
const rand = B.rng((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0);
const ctx = {
  catalog, rand, profile: new B.Profile(saved.profile), habits: new B.Habits(saved.habits), scorer: new B.Scorer(saved.scorer), baseline: new B.Baseline(),
  journal: saved.journal || [], triggers: saved.triggers || [], best: saved.best || {}, settings: Object.assign({ auto: true, showCam: true, showGaze: true }, saved.settings),
  pool: null, page: { extra: {}, builtAt: 0, plan: null }, S: null, faces: null,
};
const { profile, habits, scorer, baseline } = ctx;
B.setFieldOf(fieldOfTopic);
ctx.pool = new Pool({ rand });
const pool = ctx.pool;

const S = ctx.S = {
  mode: 'welcome', tab: 'feed', camera: false, paused: false, pauseWhy: null, sample: null, pt: null, gaze: null, gazeQ: 'none', gazeErr: null, smooth: B.smoother(),
  cur: null, queue: [], teasers: [], recent: [], sinceStyle: 0, filling: false, cold: [], coldRun: null, collect: null, hover: false, pointer: null,
  noAtt: 0, backAtt: 0, closedFor: 0, live: 0, att: 0, lastTick: performance.now(), views: 0, trig: null, hypo: null, offerAt: -1e9, gazeLock: 0, badPicks: 0, lastAct: performance.now(), busy: false,
};
let sense = null, saveTimer = 0, erased = false;
function save() { if (erased) return; try { localStorage.setItem(KEY, JSON.stringify({ v: 1, profile, habits, scorer, journal: ctx.journal.slice(0, 300), triggers: ctx.triggers.slice(0, 100), best: ctx.best, settings: ctx.settings, savedAt: Date.now() })); } catch (e) {} }
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200); };
ctx.save = save;
ctx.erase = () => { erased = true; clearTimeout(saveTimer); try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); };

/* ───────── agents: what each module is doing right now ───────── */
const AG = { eye: ['Наблюдатель', 'камера выключена', 0], mind: ['Аналитик', 'ждёт первых просмотров', 0], curator: ['Куратор', 'подбирает первые материалы', 0], designer: ['Дизайнер', 'ждёт профиль', 0], builder: ['Сборщик страницы', 'ждёт профиль', 0] };
const agent = (id, text) => { AG[id][1] = text; AG[id][2] = Date.now(); };
function drawAgents() {
  const el = $('agents'), now = Date.now();
  if (!el.children.length) el.innerHTML = Object.keys(AG).map(k => `<li data-a="${k}"><i></i><div><b></b><span></span></div></li>`).join('');
  for (const li of el.children) { const a = AG[li.dataset.a]; li.classList.toggle('busy', now - a[2] < 1600); li.querySelector('b').textContent = a[0]; li.querySelector('span').textContent = a[1]; }
}
const METERS = [['att', 'Внимание', ''], ['int', 'Интерес', 'gold'], ['smile', 'Улыбка', ''], ['sur', 'Удивление', ''], ['neg', 'Напряжение', 'bad']];
$('meters').innerHTML = METERS.map(([k, n, c]) => `<div class="meter ${c}" data-m="${k}"><span>${n}</span><div class="track"><i></i></div><b>—</b></div>`).join('');
function meter(k, v) { const m = $('meters').querySelector(`[data-m="${k}"]`); m.querySelector('i').style.width = (v == null ? 0 : Math.round(B.clamp(v) * 100)) + '%'; m.querySelector('b').textContent = pct(v); }
function toast(text, ms = 4200) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms); }
const HOW = { exploit: 'по вашему профилю', explore: 'разведка: новое для вас', probe: 'проверяю гипотезу', random: 'контрольный показ: случайная тема', gaze: 'вы посмотрели — показываю', tap: 'вы выбрали' };
const label = it => (it.sub ? `${it.title} — ${it.sub}` : it.title);

/* ───────── Куратор: what comes next ───────── */
function style() { const item = styleCard(rand, profile); prepare(item); return { item, how: 'explore' }; } // a style card with its colours already read
async function plan(forceTopic) {
  const queued = [...S.queue, ...S.teasers].map(e => e.item.topic && e.item.topic.id).filter(Boolean);
  for (let tries = 0; tries < 3; tries++) {
    const fmt = B.chooseFormat(profile, { rand, sinceStyle: S.sinceStyle });
    if (!forceTopic && (fmt === 'style' || !pool.online())) { S.sinceStyle = 0; return style(); }
    const pick = forceTopic ? { topic: forceTopic, how: 'probe' } : B.chooseTopic(catalog.topics, profile, { recent: [...S.recent, ...queued], rand });
    const item = await pool.take(pick.topic, fmt === 'style' ? 'article' : fmt);
    if (item && await prepare(item, ctx.faces)) { S.sinceStyle++; return { item, how: pick.how }; }
    if (forceTopic) break;
  }
  S.sinceStyle = 0; return style(); // the sources are silent: the feed does not stop
}
async function fill() {
  if (S.filling) return; S.filling = true;
  try {
    while (S.queue.length < 3) S.queue.push(await plan());
    while (S.teasers.length < 3) { S.teasers.push(await plan()); drawTeasers(); }
    const n = S.queue[0];
    if (!pool.online()) agent('curator', `статьи и фото сейчас не отвечают — показываю стиль-карты, попробую снова через ${Math.ceil((pool.coolUntil - Date.now()) / 1000)} с`);
    else if (n) agent('curator', `следующее: «${label(n.item)}» — ${HOW[n.how]}`);
  } finally { S.filling = false; }
}
/* of the prepared materials, the one whose colours suit the viewer goes first — when something reliable is known about colours */
function takeNext() {
  if (!S.queue.length) return style();
  let bi = 0, bs = -1; S.queue.forEach((e, i) => { const s = B.colourFit(profile, e.item.keys) - i * 0.03; if (s > bs) { bs = s; bi = i; } });
  return S.queue.splice(bs > 0.05 ? bi : 0, 1)[0];
}
/* the first 5 seconds need eight pictures from eight different fields, ready before the viewer presses the button */
async function prepareCold() {
  const doms = [...catalog.domains].sort(() => rand() - 0.5).slice(0, 10);
  await Promise.all(doms.map(async d => { const t = rand.pick(catalog.topics.filter(x => x.domain === d.id)); if (!t) return; const it = await pool.take(t, 'article'); if (it && it.img && await prepare(it) && S.cold.length < 8) S.cold.push({ topic: t, item: it }); }));
}

/* ───────── the card on the stage ───────── */
function drawMedia(item) {
  const m = $('media'); m.textContent = '';
  if (item.format === 'style') { const c = document.createElement('canvas'); c.width = 1280; c.height = 800; item.draw(c); m.append(c); return; }
  const pic = cls => { const i = new Image(); if (item.el && item.el.crossOrigin) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.alt = ''; i.className = cls; i.src = item.img; return i; };
  if (item.img) m.append(pic('back'));
  if (item.format === 'video' && item.video) {
    const v = document.createElement('video'); Object.assign(v, { muted: true, loop: true, autoplay: true, playsInline: true, preload: 'auto' }); v.className = 'fit'; if (item.img) v.poster = item.img;
    v.addEventListener('error', () => { v.remove(); $('btn-sound').hidden = true; if (item.img) m.append(pic('fit')); else if (S.cur && S.cur.item === item) next('broken'); }, { once: true });
    v.src = item.video; m.append(v); v.play().catch(() => {});
  } else if (item.img) m.append(pic('fit'));
}
function show(entry, how) {
  const item = entry.item; how = how || entry.how;
  const caps = S.camera ? B.CAP : B.CAP_MANUAL, cap = item.format === 'video' ? Math.min((item.duration || 20) + 0.5, caps.video) : caps[item.format];
  S.cur = { item, how, exp: new B.Exposure({ camera: S.camera, cap }), started: !S.camera, offer: false, labeled: false, idle: false, cap, pick: !!entry.pick };
  drawMedia(item);
  const card = $('card'); card.hidden = false; card.classList.remove('open', 'in'); void card.offsetWidth; card.classList.add('in'); card.dataset.format = item.format; card.dataset.how = how; card.dataset.id = item.id;
  $('c-kicker').textContent = [item.topic ? catalog.domain(item.topic.domain).ru : 'Цвет и стиль', FORMAT[item.format]].join(' · ');
  $('c-how').textContent = HOW[how] || ''; $('c-title').textContent = item.title; $('c-text').textContent = item.text || item.sub || '';
  const a = $('c-src'); a.textContent = [item.sub && item.text ? item.sub : null, item.credit].filter(Boolean).join(' · ') + (item.url ? ' ↗' : ''); if (item.url) a.href = item.url; else a.removeAttribute('href');
  $('offer').hidden = true; $('heat').style.width = '0%'; $('fix-score').textContent = '—';
  $('btn-more').hidden = !(item.full && item.full.length > (item.text || '').length + 40); $('btn-sound').hidden = !(item.format === 'video' && item.video); $('btn-sound').textContent = 'Включить звук';
  if (item.topic) { S.recent.push(item.topic.id); if (S.recent.length > 14) S.recent.shift(); }
  S.live = 0;
}
function drawTeasers() {
  const box = $('teasers'); box.textContent = '';
  S.teasers.forEach((e, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'teaser'; b.dataset.i = i; e.gz = e.gz || 0;
    if (e.item.format === 'style') { const c = document.createElement('canvas'); c.width = 320; c.height = 200; e.item.draw(c); b.append(c); }
    else if (e.item.img) { const im = new Image(); if (e.item.el && e.item.el.crossOrigin) im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer'; im.alt = ''; im.src = e.item.img; b.append(im); }
    const s = document.createElement('span'); s.textContent = e.item.title; b.append(s);
    b.addEventListener('click', () => pickTeaser(S.teasers.indexOf(e), 'tap'));
    e.node = b; box.append(b);
  });
}

/* ───────── Аналитик: the end of one showing ───────── */
function finish(reason) {
  const c = S.cur; if (!c) return; S.cur = null;
  const e = c.exp, it = c.item; e.endedBy = reason; if (reason === 'skip') e.skipped = true;
  if (S.trig) { const w = S.trig, d = e.dur - w.d0; w.tr.held = d >= 1 ? (S.camera ? (e.attT - w.a0) / d >= 0.6 : true) : null; S.trig = null; }
  /* a choice «by the glance» that the viewer then did not look at was a false alarm; two in a row switch the choosing off */
  if (c.pick && reason !== 'camoff') { S.badPicks = e.attT < 1.5 ? S.badPicks + 1 : 0; if (S.badPicks >= 2) zonesOff(); }
  e.trim(); const f = e.features(baseline);
  /* a showing the viewer never looked at says nothing about the material */
  if (reason === 'camoff' || !c.started || c.idle || e.dur < 0.8 || (S.camera && (f.conf < 0.12 || e.attT < 0.6))) { agent('mind', 'показ не засчитан: на материал не смотрели'); return; }
  const interest = scorer.interest(f), how = c.how === 'tap' ? 'gaze' : c.how, col = it.keys.filter(k => /^(hue|tone|sat|temp):/.test(k));
  profile.record(it.keys.filter(k => !col.includes(k)), f, interest, { how });
  profile.record(col, f, B.colourValue(profile, it.topic ? `domain:${it.topic.domain}` : 'format:style', interest), { how, count: false }); // colour: with the subject's effect taken out
  habits.record(e, interest, it.format);
  /* learning this person's habits: what the face did before they stayed to the end, and before they left early */
  if (S.camera) { if (reason === 'max' && f.attn >= 0.85) scorer.tune(f, true); else if (['skip', 'away', 'bored'].includes(reason) && f.part < 0.4) scorer.tune(f, false); }
  ctx.journal.unshift({ t: Date.now(), id: it.id, title: label(it), topic: it.topic ? it.topic.id : null, format: it.format, how: c.how, interest: +interest.toFixed(3), attn: f.attn == null ? null : +f.attn.toFixed(2), smile: f.smile == null ? null : +f.smile.toFixed(2), neg: f.neg == null ? null : +f.neg.toFixed(2), dur: +e.dur.toFixed(1), part: +f.part.toFixed(2), end: reason, keys: it.keys });
  if (ctx.journal.length > 400) ctx.journal.length = 400;
  if (it.topic && interest >= 0.45) { const b = ctx.best[it.topic.id] || (ctx.best[it.topic.id] = []); if (!b.some(x => x.id === it.id)) { b.push({ id: it.id, title: it.title, sub: it.sub || null, text: it.text, img: it.img || null, url: it.url || null, credit: it.credit, format: it.format, interest: +interest.toFixed(2) }); b.sort((x, y) => y.interest - x.interest); b.length = Math.min(b.length, 3); } }
  S.views++;
  agent('mind', `«${label(it)}»: интерес ${pct(interest)} · обновил ${B.plural(it.keys.length, 'ключ', 'ключа', 'ключей')}`);
  think();
  if (S.views % 3 === 0 || S.views === 1) rebuildPage();
  saveSoon();
}
function zonesOff() { if (S.gazeQ !== 'fine') return; S.gazeQ = 'rough'; toast('Выбор взглядом отключён: он дважды сработал, когда вы на тизер не смотрели. Точности камеры для этого не хватает — выбирайте нажатием.', 8000); agent('eye', 'зоны взгляда отключены: ложные срабатывания'); }
function next(reason) {
  if (S.mode !== 'feed') return;
  finish(reason);
  show(takeNext()); fill();
}
function think() {
  const el = $('think'), sg = B.signal(profile);
  if (profile.total < 3) { el.textContent = S.hypo && S.hypo.top.length ? `Первая гипотеза по первым секундам: ${S.hypo.top.map(t => '«' + t.domain.ru + '»').join(' и ')}. Проверяю и смотрю по сторонам.` : 'Знакомлюсь: показываю разное и смотрю на реакцию.'; return; }
  if (!sg.ok) { el.textContent = sg.why === 'flat' ? sg.text + ' Продолжаю показывать разное.' : 'Знакомлюсь: показываю разное и смотрю на реакцию. ' + sg.text; return; }
  const top = B.liked(profile, 'domain', 2, 2), lz = B.lossZones(profile, 1), lat = B.latent(profile, catalog, 1), parts = [], name = k => `${FACET[k.split(':')[0]]}: ${catalog.label(k)}`;
  parts.push(top.length ? `Вам ближе: ${top.map(s => '«' + catalog.label(s.key) + '»').join(', ')}.` : 'Явных любимых областей пока нет — продолжаю разведку.');
  if (lz.length) parts.push(`Теряю вас на «${name(lz[0].key)}».`);
  if (lat.found.length) parts.push(`Открытие вне ваших любимых областей: «${catalog.label(lat.found[0].key)}».`); else if (lat.next.length) parts.push(`Гипотеза: вам зайдёт «${lat.next[0].topic.ru}» — скоро проверю.`);
  el.textContent = parts.join(' ');
}
/* ───────── Дизайнер + Сборщик: the personal page is rebuilt while the feed goes on ───────── */
function rebuildPage() {
  const p = B.pagePlan(profile, habits, catalog); ctx.page.plan = p; ctx.page.builtAt = Date.now();
  if (!p.ready) { agent('designer', 'пока не из чего выбирать цвета'); agent('builder', 'страницу собирать рано: ' + (profile.total < 6 ? 'мало просмотров' : 'нет материала, который держит вас заметно лучше других')); if (S.tab === 'page') renderPage($('view-page'), ctx); return; }
  agent('designer', `цвета: ${[p.tone && catalog.label('tone:' + p.tone), p.hue && catalog.label('hue:' + p.hue)].filter(Boolean).join(', ') || 'по умолчанию — надёжной разницы в реакции на цвета нет'} · раскладка: ${{ grid: 'плотная сетка', longread: 'крупные блоки', mixed: 'смешанная' }[p.layout]}`);
  /* fresh materials for what the viewer has not seen yet but should like */
  for (const t of [...p.found.map(s => catalog.topic(s.key.split(':')[1])), ...p.next.map(x => x.topic)].filter(Boolean).slice(0, 4)) {
    if (ctx.page.extra[t.id] || !pool.online()) continue; ctx.page.extra[t.id] = 'loading';
    pool.take(t, p.format && p.format !== 'style' ? p.format : 'article').then(async it => { ctx.page.extra[t.id] = it && await prepare(it) ? it : null; if (S.tab === 'page') renderPage($('view-page'), ctx); });
  }
  agent('builder', `страница пересобрана по ${B.plural(profile.total, 'показу', 'показам', 'показам')}: главный блок «${catalog.label(p.hero.key)}», ещё блоков: ${p.sections.length + p.found.length + p.next.length}`);
  if (S.tab === 'page') renderPage($('view-page'), ctx);
}

/* ───────── triggers: the glance asked for it — show it ───────── */
function offer(kind) {
  const c = S.cur; if (!c || c.offer || !c.item.topic) return; c.offer = true;
  const t = c.item.topic, name = rand.pick(t.offers);
  $('offer-why').textContent = kind === 'gaze' ? `Триггер: взгляд задержался на «${t.ru}»` : `Триггер: интерес к «${t.ru}» выше порога`;
  $('offer-name').textContent = name; $('offer').hidden = false; $('offer').dataset.kind = kind; $('offer-yes').hidden = false;
  const om = $('offer-media'); om.hidden = true; om.textContent = '';
  if (c.item.format !== 'video' && pool.online()) pool.take(t, 'video').then(v => { if (!v || !S.cur || S.cur !== c) return; if (v.format === 'video') { const el = document.createElement('video'); Object.assign(el, { muted: true, loop: true, autoplay: true, playsInline: true }); if (v.img) el.poster = v.img; el.src = v.video; om.append(el); el.play().catch(() => {}); om.hidden = false; } });
  const tr = { t: Date.now(), kind, topic: t.id, offer: name, held: null, looked: false, tapped: false }; ctx.triggers.unshift(tr); S.trig = { tr, d0: c.exp.dur, a0: c.exp.attT }; c.tr = tr; c.look = 0; S.offerAt = performance.now();
  agent('curator', `триггер (${kind === 'gaze' ? 'взгляд' : 'интерес'}): показал предложение «${name}»`); saveSoon();
}
function pickTeaser(i, by) {
  const e = S.teasers[i]; if (!e || S.mode !== 'feed') return; S.teasers.splice(i, 1);
  if (e.node) e.node.classList.add('hit');
  /* a glance resting on a teaser is itself a sign of interest; a tap is a button — with a camera on, buttons are not counted */
  if (by === 'gaze' || !S.camera) profile.hint(e.item.keys.filter(k => /^(topic|domain|mood|who):/.test(k)), 0.8, 0.5);
  /* the previous choice «by the glance» was not looked at either: the gaze is off, not the viewer's wishes — stop choosing by it */
  if (by === 'gaze' && S.cur && S.cur.pick && S.cur.exp.attT < 1.5 && S.badPicks >= 1) { S.teasers.splice(i, 0, e); e.gz = 0; S.badPicks = 2; zonesOff(); return; }
  e.pick = by === 'gaze'; finish('teaser'); show(e, by); if (by === 'gaze') offer('gaze');
  S.gazeLock = performance.now() + 1500; for (const x of S.teasers) x.gz = 0; // the eyes need a moment to leave the place where the teaser was
  drawTeasers(); fill();
}

/* ───────── the loop: ten times a second ───────── */
const inRect = (p, r, pad) => p.x >= r.left / innerWidth - pad && p.x <= r.right / innerWidth + pad && p.y >= r.top / innerHeight - pad && p.y <= r.bottom / innerHeight + pad;
function tick() {
  const now = performance.now(), dt = Math.min(0.3, (now - S.lastTick) / 1000); S.lastTick = now;
  let s = null;
  if (sense) sense.idle = S.mode === 'feed' && S.paused && S.pauseWhy !== 'absent'; // on a pause asked by the viewer the frames are not even processed
  if (S.camera) {
    s = S.sample && now - S.sample.t < 600 ? S.sample : { present: false };
    if (s.present) {
      baseline.add(s, dt);
      S.closedFor = s.eyesClosed > 0.55 ? S.closedFor + dt : 0; s.closedFor = S.closedFor;
      const raw = s.gazeDirect || (S.gaze ? B.predictGaze(S.gaze, s.feat) : null); S.pt = raw ? (s.gazeDirect ? raw : S.smooth(raw)) : null;
      s.lookAway = S.pt ? S.pt.x < -0.3 || S.pt.x > 1.3 || S.pt.y < -0.3 || S.pt.y > 1.3 : s.lookMax > 0.85;
    } else { S.pt = null; S.closedFor = 0; }
    const g = $('gaze'); g.hidden = !(S.pt && ctx.settings.showGaze && S.gazeQ !== 'none' && S.tab === 'feed'); if (!g.hidden) { g.style.left = B.clamp(S.pt.x) * 100 + 'vw'; g.style.top = B.clamp(S.pt.y) * 100 + 'vh'; }
  }
  if (S.mode === 'cold' && S.coldRun) {
    const R = S.coldRun, byGaze = !!(S.pt && S.gazeQ !== 'none'), p = byGaze ? S.pt : R.moves >= 3 ? S.pointer : null; // a pointer that never moved is not a choice
    if (p) R.source = byGaze ? 'gaze' : 'pointer';
    /* a tile gets the time of the glance, weighted up when the face answers it with a smile or raised brows */
    const w = byGaze && s && s.present && baseline.ready() ? 1 + 0.8 * baseline.rel(s, 'smile') + 0.5 * Math.max(baseline.rel(s, 'browUp', 0.5), baseline.rel(s, 'eyeWide', 0.45)) : 1;
    for (const t of R.tiles) { const hit = !!p && inRect(p, t.node.getBoundingClientRect(), 0); if (hit) t.dwell += dt * w; t.node.style.setProperty('--gz', hit ? 1 : 0); }
  }
  if (S.mode === 'feed' && S.tab === 'feed') {
    if (S.camera && !S.busy) {
      /* nobody is looking — because nobody is there, or the eyes are shut, or the head is turned away: the feed waits */
      const looking = B.attending(s, baseline, null);
      S.noAtt = looking ? 0 : S.noAtt + dt; S.backAtt = looking ? S.backAtt + dt : 0;
      if (!S.paused && S.noAtt >= 4) pause('absent', s.present); else if (S.paused && S.pauseWhy === 'absent' && S.backAtt >= 0.6) resume();
    }
    const c = S.cur;
    if (c && !S.paused) {
      /* where the glance is, when the gaze is precise enough: on the material, on the teasers, or on Argus's own panel and buttons.
         Reading the panel is neither interest in the material nor loss of it — the material's clock simply waits.
         The teaser zone starts the deeper below the material, the less precise the gaze is: a false «you looked» is worse than a missed one */
      const fine = S.gazeQ === 'fine' && S.pt; let zone = null;
      if (fine) { const p = S.pt, card = $('card').getBoundingClientRect(), strip = $('teasers').getBoundingClientRect(), live = $('live').getBoundingClientRect(), H = innerHeight, pad = B.clamp((S.gazeErr || 0.1) * 0.6, 0.02, 0.09);
        zone = inRect(p, live, 0) || p.y < card.top / H ? 'panel' : p.y > strip.top / H + pad ? (p.y < strip.bottom / H + 0.04 ? 'teasers' : 'panel') : inRect(p, card, 0.1) ? 'card' : 'away'; }
      const onCard = fine ? zone === 'card' : null, reading = zone === 'panel';
      if (!c.started && B.attending(s, baseline, onCard)) c.started = true; // the clock of a material starts at the first look
      if (reading) S.att += (0 - S.att) * 0.25;
      else if (c.started) {
        const idleNow = !S.camera && now - S.lastAct > 30000; // without a camera a viewer who has not touched anything for half a minute may be gone
        if (idleNow && !c.idle) { c.idle = true; toast('Вы здесь? Без камеры Аргус не видит, смотрите ли вы. Этот показ не засчитаю.', 6000); }
        const att = c.exp.add(s, dt, baseline, { onCard, hover: S.hover });
        S.att += ((S.camera ? (att ? 1 : 0) : S.hover ? 1 : 0.5) - S.att) * 0.25;
        const f = c.exp.features(baseline); if (c.exp.dur > 0.7) S.live = scorer.live(f);
        $('heat').style.width = Math.round(S.live * 100) + '%'; $('fix-score').textContent = c.exp.dur > 0.7 ? pct(S.live) : '—';
        if (!c.offer && c.item.topic && c.exp.dur >= 4 && S.live >= 0.72 && now - S.offerAt > 15000) offer('interest'); // not more often than once in 15 seconds
        if (S.trig && c.exp.dur - S.trig.d0 >= 3) { const w = S.trig; w.tr.held = S.camera ? (c.exp.attT - w.a0) / (c.exp.dur - w.d0) >= 0.6 : true; S.trig = null; }
        /* did the eyes go to the offered product itself */
        if (c.tr && fine && !$('offer').hidden && inRect(S.pt, $('offer').getBoundingClientRect(), 0.02)) { c.look += dt; if (c.look >= 0.6) c.tr.looked = true; }
        /* with a camera the feed turns its own pages; without one the viewer does — otherwise an empty room would «watch» */
        if (S.camera && ctx.settings.auto) {
          if (c.exp.dur >= c.cap) next('max');
          else if (c.exp.dur >= 2.2) { if (c.exp.awayRun() >= 1.3) next('away'); else if (c.exp.dur >= 5 && S.live < 0.22) next('bored'); }
        }
      } else S.att += (0 - S.att) * 0.25;
      /* a glance resting on a teaser charges it; a full second switches the feed to it */
      if (fine && S.cur && now > S.gazeLock) {
        let near = null, nd = 1; if (zone === 'teasers') for (const e of S.teasers) { if (!e.node) continue; const r = e.node.getBoundingClientRect(), d = Math.abs(S.pt.x - (r.left + r.width / 2) / innerWidth); if (d < nd && d < r.width / innerWidth * 0.75) { nd = d; near = e; } }
        for (const e of S.teasers) { if (!e.node) continue; e.gz = e === near ? e.gz + dt : Math.max(0, e.gz - dt * 0.8); e.node.style.setProperty('--gz', Math.min(1, e.gz).toFixed(2)); }
        if (near && near.gz >= 1) { near.gz = 0; pickTeaser(S.teasers.indexOf(near), 'gaze'); }
      } else if (!fine) for (const e of S.teasers) if (e.node && e.gz) { e.gz = 0; e.node.style.setProperty('--gz', 0); }
    }
  }
}
function panel() {
  const s = S.sample, cam = S.camera && s && s.present && performance.now() - s.t < 600;
  meter('att', S.mode === 'feed' && (S.camera || S.cur) ? S.att : null); meter('int', S.cur && S.cur.exp.dur > 0.7 ? S.live : null);
  meter('smile', cam && baseline.ready() ? baseline.rel(s, 'smile') : null);
  meter('sur', cam && baseline.ready() ? Math.max(baseline.rel(s, 'browUp', 0.5), baseline.rel(s, 'eyeWide', 0.45)) : null);
  meter('neg', cam && baseline.ready() ? Math.max(baseline.rel(s, 'browDown', 0.5), baseline.rel(s, 'frown', 0.45), baseline.rel(s, 'sneer', 0.45)) : null);
  const chip = $('chip-cam'), tog = $('btn-cam-toggle');
  if (!S.camera) { chip.textContent = S.mode === 'welcome' ? 'камера выключена' : 'без камеры: только поведение'; chip.className = 'chip'; }
  else { chip.textContent = cam ? `лицо в кадре · взгляд: ${{ fine: 'по зонам', rough: 'грубо', none: 'общее внимание' }[S.gazeQ]}` : 'лица нет в кадре'; chip.className = 'chip ' + (cam ? 'on' : 'warn'); }
  tog.hidden = S.mode !== 'feed' || SIM; tog.textContent = S.camera ? 'Выключить камеру' : 'Включить камеру';
  $('hint-nocam').hidden = S.camera || S.mode !== 'feed'; $('fix-yes').hidden = $('fix-no').hidden = !S.camera; // corrections teach the reading of the face: without a camera there is nothing to correct
  if (S.camera && sense) agent('eye', cam ? `лицо в кадре · ${B.plural(Math.round(sense.fps || 0), 'кадр', 'кадра', 'кадров')} в секунду · голова ${Math.round(s.yaw - baseline.m.yaw)}°/${Math.round(s.pitch - baseline.m.pitch)}°${S.gazeErr != null && S.gazeQ !== 'none' ? ' · взгляд ±' + Math.round(S.gazeErr * 100) + '% экрана' : ''}${scorer.lessons ? ' · чтение мимики подстроено по ' + B.plural(scorer.lessons, 'вашему действию', 'вашим действиям', 'вашим действиям') : ''}` : 'лица нет в кадре');
  drawAgents();
  const ov = $('cam-ov'), box = $('cam-box'); box.hidden = !(S.camera && ctx.settings.showCam && !SIM); $('live').classList.toggle('with-cam', !box.hidden); $('cam-note').hidden = box.hidden;
  if (!box.hidden) { const w = (ov.width = ov.clientWidth), h = (ov.height = ov.clientHeight), x = ov.getContext('2d'); x.clearRect(0, 0, w, h); if (cam && s.box) { x.strokeStyle = '#1fbfae'; x.lineWidth = 2; x.strokeRect(s.box[0] * w, s.box[1] * h, (s.box[2] - s.box[0]) * w, (s.box[3] - s.box[1]) * h); } }
}

/* ───────── pause ───────── */
function pause(why, present) { if (S.mode !== 'feed' || S.paused) return; S.paused = true; S.pauseWhy = why; $('pause-text').textContent = why === 'absent' ? (present ? 'Вы не смотрите на экран — жду. Посмотрите на него, и я продолжу сам.' : 'Вас нет перед экраном — жду. Вернётесь — продолжу сам.') : 'Пауза'; $('over-pause').hidden = false; $('btn-pause').textContent = 'Продолжить'; for (const v of document.querySelectorAll('#media video')) v.pause(); }
function resume() { if (!S.paused) return; S.paused = false; S.noAtt = 0; $('over-pause').hidden = true; $('btn-pause').textContent = 'Пауза'; S.lastTick = performance.now(); S.lastAct = performance.now(); for (const v of document.querySelectorAll('#media video')) v.play().catch(() => {}); }

/* ───────── the start: camera → calibration → first 5 seconds → feed ───────── */
const overs = ['welcome', 'load', 'calib', 'cold', 'pause'];
const over = name => overs.forEach(o => ($('over-' + o).hidden = o !== name));
const CAM_ERR = { denied: 'Браузер не дал доступ к камере. Разрешите её для этого сайта в настройках браузера. Если страница открыта внутри Telegram или другого приложения — откройте её в Chrome или Safari. Можно продолжить и без камеры.', nocamera: 'Камера не найдена. Если страница открыта внутри Telegram или другого приложения — откройте её в Chrome или Safari. Можно продолжить без неё.', insecure: 'Этот браузер не даёт странице камеру. Откройте адрес в Chrome или Safari.', model: 'Не удалось загрузить распознавание лица. Проверьте сеть или продолжайте без камеры.' };
async function startCamera() {
  over('load'); $('load-text').textContent = 'Спрашиваю разрешение на камеру…';
  try {
    sense = SIM ? new SimSense() : new Sense($('cam'));
    sense.on = s => { S.sample = s; if (S.collect && s.present) S.collect(s); };
    await sense.start(() => ($('load-text').textContent = 'Загружаю распознавание лица (один раз, около 13 МБ)…'));
    S.camera = true; agent('eye', 'камера включена');
    /* the same model also looks at the pictures of the feed: is there a face in the frame */
    if (sense.counter) sense.counter().then(fn => { ctx.faces = fn; });
    return null;
  } catch (e) { sense = null; return CAM_ERR[e && e.code] || 'Камера не запустилась. Можно продолжить без неё.'; }
}
async function begin(withCamera) {
  if (withCamera) {
    const err = await startCamera();
    if (err) { over('welcome'); const n = $('hello-note'); n.classList.add('err'); n.textContent = err; return; }
    await calibrate();
  }
  if (profile.total < 5) await cold(); else toast(`С возвращением. Помню вас по ${B.plural(profile.total, 'показу', 'показам', 'показам')} — продолжаю с того же места.`);
  startFeed();
}
async function calibrate() {
  S.mode = 'calib'; over('calib'); const dot = $('calib-dot'), text = $('calib-text'); dot.hidden = true;
  if (SIM) { S.gazeQ = 'fine'; S.gazeErr = 0.05; await wait(500); return; }
  text.textContent = 'Ищу лицо: сядьте напротив камеры';
  for (let i = 0; i < 80 && !(S.sample && S.sample.present); i++) await wait(100);
  if (!(S.sample && S.sample.present)) { text.textContent = 'Лица не видно — добавьте света или подвиньтесь. Начну без зон взгляда.'; S.gazeQ = 'none'; await wait(2200); return; }
  text.textContent = 'Смотрите на точку глазами, голову не поворачивайте'; dot.hidden = false;
  const samples = [], pts = [[0.5, 0.5], [0.08, 0.12], [0.92, 0.12], [0.92, 0.88], [0.08, 0.88]];
  for (let g = 0; g < pts.length; g++) {
    dot.style.left = pts[g][0] * 100 + '%'; dot.style.top = pts[g][1] * 100 + '%'; await wait(500);
    const r = dot.getBoundingClientRect(), x = (r.left + r.width / 2) / innerWidth, y = (r.top + r.height / 2) / innerHeight;
    S.collect = s => samples.push({ f: s.feat, x, y, g }); await wait(800); S.collect = null;
  }
  dot.hidden = true;
  const m = B.fitGaze(samples); S.gazeErr = m ? m.err : null; S.gazeQ = !m ? 'none' : m.err < 0.12 ? 'fine' : m.err < 0.34 ? 'rough' : 'none'; S.gaze = S.gazeQ === 'none' ? null : m; S.badPicks = 0;
  text.textContent = S.gazeQ === 'fine' ? `Взгляд откалиброван: точность около ±${Math.round(m.err * 100)}% экрана. Выбор взглядом включён.` : S.gazeQ === 'rough' ? `Взгляд читается грубо (±${Math.round(m.err * 100)}% экрана): слежу за общим вниманием, выбор взглядом выключен.` : 'Направление взгляда на этом устройстве читается плохо: работаю по вниманию и мимике.';
  await wait(1700);
}
async function cold() {
  for (let i = 0; i < 30 && S.cold.length < 8 && pool.online(); i++) await wait(100); // give the pictures a moment
  if (S.cold.length < 4) { S.hypo = { top: [], signal: false }; toast('Первые 5 секунд пропущены: картинки для них не загрузились. Начинаю с широкой разведки.', 5000); return; }
  S.mode = 'cold'; over('cold');
  const byGaze = S.camera && S.gazeQ !== 'none';
  $('cold-text').textContent = byGaze ? 'Просто смотрите — что притягивает взгляд?' : 'Наведите указатель или нажмите на то, что цепляет.';
  const rounds = S.cold.length >= 8 ? [S.cold.slice(0, 4), S.cold.slice(4, 8)] : [S.cold.slice(0, 4)], per = 5000 / rounds.length, all = [];
  const bar = $('cold-bar'); bar.style.transition = 'none'; bar.style.width = '0%'; void bar.offsetWidth; bar.style.transition = 'width 5s linear'; bar.style.width = '100%';
  let src = null;
  for (const r of rounds) {
    const box = $('mosaic'); box.textContent = '';
    const tiles = r.map(c => { const d = document.createElement('div'); d.className = 'tile'; const im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; if (c.item.el && c.item.el.crossOrigin) im.crossOrigin = 'anonymous'; im.src = c.item.img; const sp = document.createElement('span'); sp.textContent = catalog.domain(c.topic.domain).ru; d.append(im, sp); box.append(d); const t = { ...c, node: d, dwell: 0 }; d.addEventListener('pointerdown', () => { t.dwell += 1.5; S.coldRun.source = S.coldRun.source || 'pointer'; d.style.setProperty('--gz', 1); }); return t; });
    S.coldRun = { tiles, source: src, moves: 0 }; await wait(per); src = S.coldRun.source || src; all.push(...tiles);
  }
  S.coldRun = null;
  const total = all.reduce((a, t) => a + t.dwell, 0);
  S.hypo = B.coldStart(profile, all.map(t => ({ topic: t.topic, share: total > 0.4 ? t.dwell / total : 0 })), catalog); S.hypo.source = src;
  /* the tiles that drew the eye open the feed: they are already loaded */
  const ranked = [...all].sort((a, b) => b.dwell - a.dwell);
  S.queue = (S.hypo.signal ? ranked.slice(0, 2).filter(t => t.dwell > 0) : []).map(t => ({ item: t.item, how: src === 'gaze' ? 'gaze' : 'tap' }));
  toast(S.hypo.signal && S.hypo.top.length ? `Первая гипотеза за 5 секунд: вас тянет к «${S.hypo.top.map(t => t.domain.ru).join('» и «')}». Уверенность низкая — проверяю.` : 'За 5 секунд сигнала не хватило — начинаю с широкой разведки.', 6000);
  agent('mind', S.hypo.signal ? `первые 5 секунд: ${S.hypo.top.map(t => t.domain.ru + ' ' + pct(t.share) + '%').join(', ') || 'взгляд не задержался'} (${src === 'gaze' ? 'по взгляду и мимике' : 'по указателю'})` : 'первые 5 секунд: сигнала нет');
}
/* a viewer who only watches does not touch the screen: ask the device not to dim it (it may refuse — then nothing changes) */
const stayAwake = () => { if (navigator.wakeLock && !document.hidden && S.mode === 'feed') navigator.wakeLock.request('screen').catch(() => {}); };
function startFeed() {
  S.mode = 'feed'; over(null); habits.startSession(); S.lastTick = S.lastAct = performance.now(); S.noAtt = 0; stayAwake();
  for (const id of ['teasers', 'controls', 'btn-pause']) $(id).hidden = false;
  think(); show(takeNext()); fill(); if (profile.total >= 3) rebuildPage(); saveSoon();
}
/* the camera can be switched off at any moment: the stream is released, the feed goes on by behaviour alone */
async function toggleCamera() {
  if (S.mode !== 'feed' || S.busy) return;
  if (S.camera) {
    finish('camoff'); if (sense) sense.stop(); sense = null; ctx.faces = null; Object.assign(S, { camera: false, gaze: null, gazeQ: 'none', gazeErr: null, pt: null, sample: null, noAtt: 0 });
    if (S.paused && S.pauseWhy === 'absent') resume();
    agent('eye', 'камера выключена'); toast('Камера выключена: поток остановлен. Дальше — только время просмотра и нажатия, листайте сами.', 5000); show(takeNext()); fill(); return;
  }
  S.busy = true; finish('camoff'); $('card').hidden = true;
  const err = await startCamera();
  if (err) { over(null); toast(err, 8000); } else { await calibrate(); over(null); }
  S.mode = 'feed'; S.busy = false; S.noAtt = 0; S.lastTick = performance.now(); show(takeNext()); fill();
}

/* ───────── controls ───────── */
$('btn-cam').addEventListener('click', () => begin(true));
$('btn-nocam').addEventListener('click', () => begin(false));
$('btn-next').addEventListener('click', () => next('skip'));
$('btn-more').addEventListener('click', () => { const c = S.cur; if (!c) return; c.exp.expanded = true; $('c-text').textContent = c.item.full || c.item.text; $('card').classList.add('open'); $('btn-more').hidden = true; });
$('btn-sound').addEventListener('click', () => { const v = document.querySelector('#media video'); if (!v) return; v.muted = !v.muted; $('btn-sound').textContent = v.muted ? 'Включить звук' : 'Выключить звук'; });
$('btn-pause').addEventListener('click', () => (S.paused ? resume() : pause('user')));
$('btn-resume').addEventListener('click', resume);
$('btn-cam-toggle').addEventListener('click', toggleCamera);
$('offer-x').addEventListener('click', () => ($('offer').hidden = true));
$('offer-yes').addEventListener('click', () => { const c = S.cur; if (c && c.tr) { c.tr.tapped = true; saveSoon(); } $('offer-yes').hidden = true; toast('Записал: это вам интересно как покупка.', 2600); });
/* «верно» / «мимо»: the viewer corrects Argus, Argus adjusts how much each sign weighs — for this person */
const fix = right => { const c = S.cur; if (!c || c.labeled || c.exp.dur < 1 || !S.camera) return toast(S.camera ? 'Чуть позже: по этому материалу ещё мало данных.' : 'Поправки учат чтение лица — включите камеру.', 2600); c.labeled = true; const f = c.exp.features(baseline), p = scorer.live(f) >= 0.5; scorer.learn(f, right ? p : !p); toast(right ? 'Учёл: чтение было верным.' : 'Учёл: подстраиваю веса под вас.', 2200); saveSoon(); };
$('fix-yes').addEventListener('click', () => fix(true)); $('fix-no').addEventListener('click', () => fix(false));
document.addEventListener('keydown', e => { S.lastAct = performance.now(); if (S.mode !== 'feed' || S.tab !== 'feed' || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'ArrowRight') next('skip'); else if (e.key === ' ') { e.preventDefault(); S.paused ? resume() : pause('user'); } });
/* the viewer came back to a material that was left open: its clock starts again */
const active = () => { const c = S.cur; if (c && c.idle) { c.idle = false; c.exp = new B.Exposure({ camera: S.camera, cap: c.cap }); } S.lastAct = performance.now(); };
const stage = $('stage'); let sx = null;
stage.addEventListener('pointermove', e => { S.pointer = { x: e.clientX / innerWidth, y: e.clientY / innerHeight }; S.hover = !!e.target.closest('#card'); if (S.coldRun) S.coldRun.moves++; active(); });
stage.addEventListener('pointerleave', () => { S.hover = false; S.pointer = null; });
stage.addEventListener('pointerdown', active);
stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
stage.addEventListener('touchend', e => { if (sx != null && sx - e.changedTouches[0].clientX > 70) next('skip'); sx = null; }, { passive: true });
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => tab(b.dataset.tab));
function tab(name) {
  S.tab = name;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const v of ['feed', 'profile', 'page', 'calc', 'data']) $('view-' + v).hidden = v !== name;
  if (name === 'feed') { S.lastTick = performance.now(); if (S.pauseWhy === 'tab') resume(); } else { if (S.mode === 'feed' && !S.paused) pause('tab'); }
  if (name === 'profile') renderProfile($('view-profile'), ctx); if (name === 'page') { ctx.page.plan = B.pagePlan(profile, habits, catalog); renderPage($('view-page'), ctx); }
  if (name === 'calc') renderCalc($('view-calc'), ctx); if (name === 'data') renderData($('view-data'), ctx);
  $('view-' + name).scrollTop = 0; document.querySelector('main').scrollTop = 0; scrollTo(0, 0);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); if (S.mode === 'feed' && !S.paused) pause('tab'); } else { stayAwake(); if (S.pauseWhy === 'tab' && S.tab === 'feed') resume(); } });
addEventListener('pagehide', save);
/* the height of the top bar differs between a wide screen and a phone: the stage takes exactly what is left */
const top = document.querySelector('.top'), setTop = () => document.documentElement.style.setProperty('--top-h', top.offsetHeight + 'px');
setTop(); if (window.ResizeObserver) new ResizeObserver(setTop).observe(top); addEventListener('resize', setTop);

over('welcome'); drawAgents();
setInterval(tick, 100); setInterval(panel, 400);
prepareCold().then(fill);
if (LOCAL) window.__argus = { S, ctx }; // for the automatic tests on a developer's machine
