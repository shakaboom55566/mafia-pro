/* Argus GMM — the page: the feed, the reading of the viewer, the triggers. Profile / my page / calculator / data are in views.js.
   The feed is one clip on the whole screen: a swipe up brings the next one, a swipe down the previous one (wheel, arrows and the
   round buttons do the same). With a camera the feed also turns its own pages — when the clip ends or the eyes leave it.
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
/* The numbers of the materials already shown, so that none comes twice — in this session or in a later one, however fast it was flipped
   past. Kept in this browser only, apart from the journal (which holds the showings that were counted, and only the last 300 of them).
   The newest SHOWN_MAX are kept: beyond that the oldest are forgotten and may, much later, come again. */
const SHOWN_MAX = 5000;
const ctx = {
  catalog, rand, profile: new B.Profile(saved.profile), habits: new B.Habits(saved.habits), scorer: new B.Scorer(saved.scorer), baseline: new B.Baseline(),
  journal: saved.journal || [], shown: Array.isArray(saved.shown) ? saved.shown.filter(x => typeof x === 'string').slice(-SHOWN_MAX) : [], triggers: saved.triggers || [], best: saved.best || {}, settings: Object.assign({ auto: true, showCam: true, showGaze: true }, saved.settings),
  pool: null, page: { extra: {}, builtAt: 0, plan: null }, S: null, faces: null,
};
const { profile, habits, scorer, baseline } = ctx;
B.setFieldOf(fieldOfTopic);
ctx.pool = new Pool({ rand });
const pool = ctx.pool;
for (const id of ctx.shown) pool.seen.add(id); for (const j of ctx.journal) pool.seen.add(j.id); // what was shown in earlier sessions does not come again

const S = ctx.S = {
  mode: 'welcome', tab: 'feed', camera: false, paused: false, pauseWhy: null, sample: null, pt: null, gaze: null, gazeQ: 'none', gazeErr: null, smooth: B.smoother(),
  cur: null, queue: [], hist: [], pos: -1, noVideo: new Set(), recent: [], sinceStyle: 0, filling: false, cold: [], coldOver: false, coldRun: null, collect: null, hover: false, pointer: null, sound: false, up: null,
  noAtt: 0, backAtt: 0, closedFor: 0, head: new B.Gestures(), live: 0, att: 0, lastTick: performance.now(), views: 0, trig: null, hypo: null, offerAt: -1e9, gazeLock: 0, badPicks: 0, lastAct: performance.now(), busy: false, wait: 0,
};
let sense = null, saveTimer = 0, erased = false;
/* everything that is kept about the viewer, in one place: what save() writes is what the export of «Данные» hands out (views.js) */
ctx.stored = () => ({ v: 1, profile, habits, scorer, journal: ctx.journal.slice(0, 300), shown: ctx.shown, triggers: ctx.triggers.slice(0, 100), best: ctx.best, settings: ctx.settings, savedAt: Date.now() });
function save() { if (erased) return; try { localStorage.setItem(KEY, JSON.stringify(ctx.stored())); } catch (e) {} }
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200); };
ctx.save = save;
ctx.erase = () => { erased = true; clearTimeout(saveTimer); try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); };

/* ───────── agents: what each module is doing right now ───────── */
const AG = { eye: ['Наблюдатель', 'камера выключена', 0], mind: ['Аналитик', 'ждёт первых просмотров', 0], curator: ['Куратор', 'подбирает первые ролики', 0], designer: ['Дизайнер', 'ждёт профиль', 0], builder: ['Сборщик страницы', 'ждёт профиль', 0] };
const agent = (id, text) => { AG[id][1] = text; AG[id][2] = Date.now(); };
function drawAgents() {
  const el = $('agents'), now = Date.now();
  if (!el.children.length) el.innerHTML = Object.keys(AG).map(k => `<li data-a="${k}"><i></i><div><b></b><span></span></div></li>`).join('');
  for (const li of el.children) { const a = AG[li.dataset.a]; li.classList.toggle('busy', now - a[2] < 1600); li.querySelector('b').textContent = a[0]; li.querySelector('span').textContent = a[1]; }
}
const METERS = [['att', 'Внимание', ''], ['int', 'Интерес', 'gold']];
$('meters').innerHTML = METERS.map(([k, n, c]) => `<div class="meter ${c}" data-m="${k}"><span>${n}</span><div class="track"><i></i></div><b>—</b></div>`).join('');
function meter(k, v) { const m = $('meters').querySelector(`[data-m="${k}"]`); m.querySelector('i').style.width = (v == null ? 0 : Math.round(B.clamp(v) * 100)) + '%'; m.querySelector('b').textContent = pct(v); }
function toast(text, ms = 4200) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; stack(); }, ms); stack(); }
/* One rule for everything that lies on the clip. From the top down: the line of interest (or the hint), the opened product, a message —
   each under the one before it. From the bottom up: the caption. Whatever is left between them is all the room there is, so the caption
   gives way: its description shows fewer lines (opened — a shorter window that scrolls), and a message that would still reach the caption
   is set in smaller type. On the right stand the round buttons: a message or a product that has come down to them is made narrower and
   stands beside them. Nothing lies on anything else, however small the screen and whatever is open at once. */
function stack() {
  if (drag && drag.moved) return; // (not while the clip is travelling with the finger)
  const card = $('card'), t = $('toast'), fx = $('fix'), of = $('offer'), rl = $('rail'), tx = $('c-text'), cap = tx.closest('.cap'), top = card.offsetTop, H = card.clientHeight;
  const onClip = S.mode === 'feed' && !card.hidden && $('over-pause').hidden && !S.wait, beside = () => Math.round(card.clientWidth - rl.offsetLeft + 8);
  /* the product: under the line of interest or the hint, however many lines that takes (the places they are laid out at, not where their opening movement has got to) */
  let y = fx.hidden ? 6 : fx.offsetTop + fx.offsetHeight;
  if (!of.hidden) { of.style.right = ''; if (of.offsetTop < y + 8) of.style.top = y + 8 + 'px'; if (of.offsetTop + of.offsetHeight > rl.offsetTop - 8) of.style.right = beside() + 'px'; y = of.offsetTop + of.offsetHeight; }
  /* the caption as it would stand with the whole of its description: two lines, or the opened window */
  const at = tx.scrollTop; tx.hidden = false; tx.style.maxHeight = tx.style.webkitLineClamp = '';
  const open = card.classList.contains('open'), line = parseFloat(getComputedStyle(tx).lineHeight) || 20, full = tx.offsetHeight, rest = cap.offsetHeight - parseFloat(getComputedStyle(cap).paddingTop) - full;
  /* the message: under whatever is there; beside the round buttons when it has come down to them; in smaller type when it would reach the caption */
  t.classList.remove('tight'); t.style.left = t.style.right = '';
  if (!t.hidden) {
    /* a message over the clip keeps within the clip, which may be narrower than the stage (a tablet, a wide screen) */
    const st = $('stage').getBoundingClientRect(), within = S.mode === 'feed' && !card.hidden && $('over-pause').hidden, side = () => { t.style.left = within ? card.offsetLeft + 14 + 'px' : ''; t.style.right = within ? Math.round(st.width - card.offsetLeft - card.offsetWidth) + 14 + 'px' : ''; };
    const place = () => { side(); t.style.top = Math.max(18, onClip ? top + y + 8 : 18) + 'px'; if (onClip && t.offsetTop + t.offsetHeight > top + rl.offsetTop - 8) t.style.right = Math.round(st.right - rl.getBoundingClientRect().left + 8) + 'px'; return t.offsetTop + t.offsetHeight - top; };
    let b = place(); if (onClip && b + 8 > H - rest - Math.min(full, 2 * line)) { t.classList.add('tight'); b = place(); }
    if (onClip) y = b;
  }
  if (!onClip) return;
  /* the description takes the room that is left */
  const room = H - y - 8 - rest;
  if (open) { if (room < line) tx.hidden = true; else if (room < full) tx.style.maxHeight = Math.floor(room) + 'px'; tx.scrollTop = at; } // (an opened description that was scrolled stays where it was read)
  else if (room < full - 1) { const n = Math.floor((room + 1) / line); if (n < 1) tx.hidden = true; else tx.style.webkitLineClamp = n; }
}
const HOW = { exploit: 'по вашему профилю', explore: 'разведка: новое для вас', probe: 'проверяю гипотезу', random: 'контрольный показ: случайная тема', gaze: 'вы посмотрели — показываю', tap: 'вы выбрали', back: 'вы вернулись к ролику', again: 'вы это уже видели' };
const label = it => (it.sub ? `${it.title} — ${it.sub}` : it.title);
const PHONE = matchMedia('(max-width: 900px)');

/* ───────── Куратор: what comes next ─────────
   The feed is a feed of clips. Whatever is not a clip — a style card, a photo, an article — comes at most once in six showings; every
   other place is a clip's. A topic that turns out to have no clip (it never had one, or they have all been shown) is not passed over:
   it is owed a turn among those «other» showings and comes there with what it has — a photo or an article — while the clip is taken
   from another topic that suits the viewer and still has clips. */
const GAP = 5; // clips between two materials that are not clips
const ASK = 12; // topics asked in a row for one clip, at most
Object.assign(S, { owed: [], forgot: false });
function style(filler) { const item = styleCard(rand, profile); prepare(item); S.sinceStyle = 0; return { item, how: 'explore', filler }; } // a style card with its colours already read; filler: it stands in for a clip while the sources are silent
/* the sources answer again: the style cards that were lined up in their silence give way — the next one is a clip */
const unfill = () => { for (let i = S.queue.length; i--;) if (S.queue[i].filler) S.queue.splice(i, 1); };
const mayOther = () => { const tail = [...S.hist, ...S.queue].slice(-GAP); return tail.length >= GAP && tail.every(e => e.item.format === 'video'); };
/* «по вашему профилю» is said only when there is a profile: with fewer than three counted showings a choice «by the profile» is looking around */
const howOf = pick => (pick.how === 'exploit' && profile.total < 3 ? 'explore' : pick.how);
/* what a topic has besides clips: a photo or an article — the form the viewer has answered better so far first */
async function other(pick) {
  const f = B.chooseFormat(profile, { rand, available: ['article', 'photo'], mostly: null });
  for (const k of [f, f === 'photo' ? 'article' : 'photo']) { const item = await pool.take(pick.topic, k, { strict: true }); if (item && await prepare(item, ctx.faces)) { S.sinceStyle++; return { item, how: howOf(pick) }; } if (!pool.online()) break; }
  return null;
}
async function plan() {
  if (!pool.online()) return style(true);
  const recent = [...S.recent, ...S.queue.map(e => e.item.topic && e.item.topic.id).filter(Boolean)], choose = topics => B.chooseTopic(topics, profile, { recent, rand });
  const fmt = B.chooseFormat(profile, { rand, sinceStyle: S.sinceStyle });
  if (mayOther() && (fmt !== 'video' || S.owed.length)) {
    if (fmt === 'style') return style();
    /* first the topics that are owed their turn, in the order the curator wanted them; then any topic, in the form chosen */
    while (S.owed.length && pool.online()) { const e = await other(S.owed.shift()); if (e) return e; }
    if (fmt !== 'video' && pool.online()) { const pick = choose(catalog.topics), item = await pool.take(pick.topic, fmt); if (item && await prepare(item, ctx.faces)) { S.sinceStyle++; return { item, how: howOf(pick) }; } }
  }
  /* a clip: of a topic chosen for the viewer among those that may still have one. That a topic has none is learnt on the way and does
     not cost the clip its place: the next topic is asked, and the next (each is asked once — the answer is kept). The place goes to what
     there is only when a dozen topics in a row had nothing, or when the viewer has caught up with the feed and has been waiting for a
     moment: then a photo now is better than a clip later. */
  const open = catalog.topics.filter(t => !pool.dry(t)), late = () => S.wait && performance.now() - S.wait > 1500;
  for (let n = 0; n < ASK && open.length && pool.online() && !late(); n++) {
    const pick = choose(open), item = await pool.take(pick.topic, 'video', { strict: true });
    if (item) { S.sinceStyle++; await prepare(item, ctx.faces); return { item, how: howOf(pick) }; }
    open.splice(open.indexOf(pick.topic), 1);
    if (pool.dry(pick.topic)) { S.noVideo.add(pick.topic.id); if (!S.owed.some(o => o.topic === pick.topic)) S.owed.push(pick); }
  }
  /* no clip this time (or none is left anywhere): the feed does not stop and does not go empty — a topic is shown with what it has */
  while (S.owed.length && pool.online()) { const e = await other(S.owed.shift()); if (e) return e; }
  if (pool.online()) { const e = await other(choose(catalog.topics)); if (e) return e; }
  return style(true); // the sources are silent: the feed does not stop
}
async function fill() {
  if (S.filling) return; S.filling = true;
  try {
    while (S.queue.length < 3) { const e = await plan(); if (!e.filler) unfill(); S.queue.push(e); if (S.wait && S.mode === 'feed' && !S.paused) advance(); }
    const n = S.queue[0];
    if (!pool.online()) agent('curator', `ролики и фото сейчас не отвечают — показываю стиль-карты, попробую снова через ${Math.ceil((pool.coolUntil - Date.now()) / 1000)} с`);
    else if (n) agent('curator', `следующее: «${label(n.item)}» — ${HOW[n.how]}`);
  } finally { S.filling = false; }
}
/* of the prepared materials, the one whose colours suit the viewer goes first — when something reliable is known about colours */
function takeNext() {
  if (!S.queue.length) return style();
  /* one subject never comes twice in a row: a clip on the subject just shown waits for a turn (the clips that open the feed after
     the first 5 seconds were prepared apart from the ones already standing in the line, so the two may meet) */
  const was = S.hist[Math.min(S.pos, S.hist.length - 1)], last = was && was.item.topic, same = e => !!(last && e.item.topic && e.item.topic.id === last.id);
  const up = S.up; S.up = null; if (up && S.queue.includes(up) && !same(up)) return S.queue.splice(S.queue.indexOf(up), 1)[0]; // the one already seen coming from under the finger
  let first = -1, bi = -1, bs = -1; S.queue.forEach((e, i) => { if (same(e)) return; if (first < 0) first = i; const s = B.colourFit(profile, e.item.keys) - i * 0.03; if (s > bs) { bs = s; bi = i; } });
  return S.queue.splice(first < 0 ? 0 : bs > 0.05 ? bi : first, 1)[0];
}
/* what a swipe would bring: the next clip (fixed from the moment it is first seen coming, so that it is the one that comes) or the previous one */
function upNext() { if (S.pos < S.hist.length - 1) return S.hist[S.pos + 1]; if (!S.queue.length) return null; if (!S.up || !S.queue.includes(S.up)) { const e = takeNext(); S.queue.unshift(e); S.up = e; } return S.up; }
/* the first 5 seconds need eight pictures from eight different fields, ready before the viewer presses the button:
   the opening frames of eight clips — the ones that draw the eye then open the feed */
async function prepareCold() {
  if (profile.total >= 5) return; // a viewer who is known already is not asked the first 5 seconds again: nothing is taken for them
  const doms = [...catalog.domains].sort(() => rand() - 0.5).slice(0, 10);
  /* ten are asked for, eight are needed: the two to spare, a frame that came too late and one whose picture did not load go back to the
     line of their topic — nothing that was found is used up unseen */
  await Promise.all(doms.map(async d => { const t = rand.pick(catalog.topics.filter(x => x.domain === d.id)); if (!t) return; const it = await pool.take(t, 'video', { quick: true }); if (!it) return; if (it.img && await prepare(it) && !S.coldOver && S.cold.length < 8) S.cold.push({ topic: t, item: it }); else { if (it.ready === false) it.ready = null; pool.put(it); } }));
}

/* ───────── the clip on the stage ───────── */
const tall = el => !!el && el.naturalHeight > el.naturalWidth * 1.15;
/* an article without a picture is a page of text drawn to the very size of the clip, so that its type is the size it was set in */
function sheet(item, box) { const c = document.createElement('canvas'), k = Math.min(3, devicePixelRatio || 1), w = box.clientWidth || 360, h = box.clientHeight || 640; c.width = Math.round(w * k); c.height = Math.round(h * k); item.draw(c, k); return c; }
function drawMedia(item) {
  const m = $('media'); m.textContent = '';
  if (item.format === 'style') { const c = document.createElement('canvas'); c.width = 720; c.height = 1280; item.draw(c); m.append(c); return; }
  if (!item.img && item.draw) { m.append(sheet(item, m)); return; }
  const pic = cls => { const i = new Image(); if (item.el && item.el.crossOrigin) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.alt = ''; i.className = cls; i.src = item.img; return i; };
  const still = () => pic('fit' + (tall(item.el) ? ' fill' : '')); // a tall picture fills the screen; a wide one is shown whole over its own blurred copy
  if (item.img) m.append(pic('back'));
  if (item.format === 'video' && item.video) {
    const v = document.createElement('video'); Object.assign(v, { muted: !S.sound, loop: true, autoplay: true, playsInline: true, preload: 'auto' }); v.setAttribute('playsinline', ''); v.className = 'fit' + (item.tall ? ' fill' : ''); if (item.img) v.poster = item.img;
    /* this browser plays none of the copies: the opening frame stays as a photo — and is counted as a photo */
    const broken = () => { if (!v.isConnected) return; v.remove(); $('btn-sound').hidden = true; if (!item.img) { if (S.cur && S.cur.item === item) next('broken'); return; } item.format = 'photo'; item.video = null; item.keys = item.keys.map(k => (k === 'format:video' ? 'format:photo' : k)); m.append(still()); if (S.cur && S.cur.item === item) kicker(item); };
    const list = item.sources && item.sources.length ? item.sources : [{ src: item.video }];
    /* the browser goes through the copies by itself; when it has run out of them the player is left with «no source» (state 3).
       Not every browser reports the failure of the last copy, so the state is looked at a moment after any copy has failed */
    const gone = () => { for (const ms of [300, 1500, 5000]) setTimeout(() => { if (v.isConnected && v.networkState === 3) broken(); }, ms); };
    for (const s of list) { const el = document.createElement('source'); el.src = s.src; if (s.type) el.type = s.type; el.addEventListener('error', gone); v.append(el); }
    v.addEventListener('error', broken, { once: true });
    m.append(v); const p = v.play(); if (p) p.catch(() => { if (!v.muted) { v.muted = true; v.play().catch(() => {}); if (S.cur && S.cur.item === item) soundButton(); } }); // sound without a touch may be refused: then silently
  } else if (item.img) m.append(still());
}
const kicker = item => { $('c-kicker').textContent = [item.topic ? catalog.domain(item.topic.domain).ru : 'Цвет и стиль', FORMAT[item.format]].join(' · '); $('card').dataset.format = item.format; };
function soundButton() { const b = $('btn-sound'), v = document.querySelector('#media video'), on = S.sound && !(v && v.muted); b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Выключить звук' : 'Включить звук'); b.title = on ? 'Звук включён' : 'Звук выключен'; }
/* dir: 'up' — the clip comes from below (the next one), 'down' — from above (the previous one) */
function show(entry, how, dir = 'up') {
  const item = entry.item; how = how || entry.how;
  const caps = S.camera ? B.CAP : B.CAP_MANUAL, cap = item.format === 'video' ? Math.min(Math.max(item.duration || 20, 4) + 0.5, caps.video) : caps[item.format]; // (a clip of a second or two goes round until four have passed)
  S.cur = { entry, item, how, exp: new B.Exposure({ camera: S.camera, cap }), started: !S.camera, offer: false, labeled: false, idle: false, cap, product: item.topic ? rand.pick(item.topic.offers) : null, gz: 0, judged: false };
  S.wait = 0; card.hidden = false; card.style.transform = ''; card.classList.remove('open', 'settle', 'wait', 'from-below', 'from-above'); void card.offsetWidth; card.classList.add(dir === 'down' ? 'from-above' : 'from-below'); card.dataset.how = how; card.dataset.id = item.id;
  drawMedia(item);
  kicker(item);
  $('c-how').textContent = HOW[how] || ''; $('c-title').textContent = item.title;
  const tx = $('c-text'); tx.hidden = false; tx.style.maxHeight = tx.style.webkitLineClamp = ''; tx.textContent = item.text || item.sub || '';
  const a = $('c-src'); a.textContent = [item.sub && item.text ? item.sub : null, item.credit].filter(Boolean).join(' · ') + (item.url ? ' ↗' : ''); if (item.url) a.href = item.url; else a.removeAttribute('href');
  $('offer').hidden = true; $('pin').hidden = true; $('pin').style.setProperty('--gz', 0); $('heat').style.width = '0%'; $('fix-score').textContent = '—';
  card.scrollTop = 0; $('media').scrollTop = 0; peek.hidden = true;
  /* the caption shows two lines; whatever does not fit can be read in full — by the button or by a tap on the text, as «ещё» in any feed of clips */
  const long = (item.full || '').length > (item.text || '').length + 40 || tx.scrollHeight > tx.clientHeight + 1; card.classList.toggle('more', long);
  $('btn-more').hidden = !long; $('btn-sound').hidden = !(item.format === 'video' && item.video); soundButton(); $('wait-more').hidden = true;
  stack();
  $('btn-prev').disabled = S.pos <= 0;
  if (item.topic) { S.recent.push(item.topic.id); if (S.recent.length > 14) S.recent.shift(); }
  S.live = 0;
}

/* ───────── Аналитик: the end of one showing ───────── */
function finish(reason) {
  const c = S.cur; if (!c) return; S.cur = null;
  const e = c.exp, it = c.item; e.endedBy = reason; if (reason === 'skip') e.skipped = true;
  if (S.trig) { const w = S.trig, d = e.dur - w.d0; w.tr.held = d >= 1 ? (S.camera ? (e.attT - w.a0) / d >= 0.6 : true) : null; S.trig = null; }
  if (reason !== 'camoff') judge(c, reason === 'skip' && performance.now() - S.offerAt < 1500);
  e.trim(); const f = e.features(baseline);
  /* a showing the viewer never looked at says nothing about the material */
  if (reason === 'camoff' || !c.started || c.idle || e.dur < 0.8 || (S.camera && (f.conf < 0.12 || e.attT < 0.6))) { agent('mind', 'показ не засчитан: на ролик не смотрели'); return; }
  const interest = scorer.interest(f), how = c.how === 'tap' ? 'gaze' : c.how, col = it.keys.filter(k => /^(hue|tone|sat|temp):/.test(k));
  profile.record(it.keys.filter(k => !col.includes(k)), f, interest, { how });
  profile.record(col, f, B.colourValue(profile, it.topic ? `domain:${it.topic.domain}` : 'format:style', interest), { how, count: false }); // colour: with the subject's effect taken out
  habits.record(e, interest, it.format);
  /* learning this person's habits: what the face did before they stayed to the end, and before they left early. A page the feed turned
     by itself because the interest fell is not a lesson: that was Argus's own reading, and it must not teach itself */
  if (S.camera) { if (reason === 'max' && f.attn >= 0.85) scorer.tune(f, true); else if (['skip', 'away'].includes(reason) && f.part < 0.4) scorer.tune(f, false); }
  const r2 = v => (v == null ? null : +v.toFixed(2));
  ctx.journal.unshift({ t: Date.now(), id: it.id, title: label(it), topic: it.topic ? it.topic.id : null, format: it.format, how: c.how, interest: +interest.toFixed(3), attn: r2(f.attn), smile: r2(f.smile), neg: r2(f.neg), dur: +e.dur.toFixed(1), part: +f.part.toFixed(2), end: reason,
    /* what the face did on this showing — every sign, for «как отвечает ваше лицо» */
    face: f.attn == null ? null : Object.fromEntries(['smile', ...B.XF].map(k => [k, r2(f[k]) || 0])), keys: it.keys });
  if (ctx.journal.length > 400) ctx.journal.length = 400;
  if (it.topic && interest >= 0.45) { const b = ctx.best[it.topic.id] || (ctx.best[it.topic.id] = []); if (!b.some(x => x.id === it.id)) { b.push({ id: it.id, title: it.title, sub: it.sub || null, text: it.text, img: it.img || null, url: it.url || null, credit: it.credit, format: it.format, interest: +interest.toFixed(2) }); b.sort((x, y) => y.interest - x.interest); b.length = Math.min(b.length, 3); } }
  S.views++;
  agent('mind', `«${label(it)}»: интерес ${pct(interest)} · обновил ${B.plural(it.keys.length, 'ключ', 'ключа', 'ключей')}`);
  think();
  if (S.views % 3 === 0 || S.views === 1) rebuildPage();
  saveSoon();
}
/* a product opened «by the glance» that the viewer then did not look at (or shut at once) was a false alarm; two in a row switch it off */
function judge(c, shut) {
  if (!c.tr || c.tr.kind !== 'gaze' || c.judged) return; c.judged = true;
  S.badPicks = shut || !(c.tr.looked || c.tr.tapped) ? S.badPicks + 1 : 0; if (S.badPicks >= 2) zonesOff();
}
function zonesOff() { if (S.gazeQ !== 'fine') return; S.gazeQ = 'rough'; toast('Показ товара по взгляду отключён: он дважды сработал, когда вы на товар не смотрели. Точности камеры для этого не хватает — открывайте товар нажатием.', 8000); agent('eye', 'зоны взгляда отключены: ложные срабатывания'); }
/* The feed keeps what was shown: a swipe down goes back through it, a swipe up — forward again and then on to new clips.
   When the feed turns the page itself (the clip ended, the eyes left), it always brings a new one. */
function advance() {
  const e = takeNext(); S.hist.push(e); if (S.hist.length > 40) { S.hist.shift(); S.forgot = true; } S.pos = S.hist.length - 1; // (forgot: the feed no longer holds its very first clip)
  if (e.item.topic) { ctx.shown.push(e.item.id); if (ctx.shown.length > SHOWN_MAX) ctx.shown.splice(0, ctx.shown.length - SHOWN_MAX); saveSoon(); } // remembered the moment it is shown, not when (and if) the showing is counted
  show(e, null, 'up'); fill();
}
function next(reason) {
  if (S.mode !== 'feed') return;
  /* the clip is already being fetched and will open by itself: one more press cannot bring it sooner, and it is not taken for «skip the
     one I have not seen yet» — nothing found is used up unseen. The press is answered: the waiting clip says so */
  if (S.wait) { $('wait-more').hidden = false; return settle(); }
  finish(reason);
  if (reason === 'skip' && S.pos < S.hist.length - 1) { S.pos++; show(S.hist[S.pos], 'again', 'up'); return; }
  /* the viewer turns the pages faster than the sources answer: the feed waits a moment for the clip rather than fill the gap with a style card */
  if (!S.queue.length && pool.online()) { S.wait = performance.now(); S.pos = S.hist.length; $('media').textContent = ''; card.classList.add('wait'); card.style.transform = ''; $('offer').hidden = true; $('wait-more').hidden = true; $('btn-prev').disabled = S.pos <= 0; stack(); fill(); return; }
  advance();
}
function prev() {
  if (S.mode !== 'feed') return;
  if (S.pos <= 0) { settle(); toast(S.forgot ? 'Дальше назад вернуться нельзя: лента помнит 40 последних роликов.' : 'Это первый ролик — раньше ничего не было.', S.forgot ? 3200 : 2200); return; }
  finish('skip'); S.pos--; const e = S.hist[S.pos];
  /* coming back to a clip is the viewer's own choice — without a camera it is one of the few signs there are; with one the face speaks for itself */
  if (!S.camera) profile.hint(e.item.keys.filter(k => /^(topic|domain|mood|who):/.test(k)), 0.8, 0.5);
  show(e, 'back', 'down');
}
/* the viewer's own hand — a swipe, the wheel, a key: the next clip or the previous one. On a pause the page is turned all the same and
   the feed goes on, as in any feed of clips (only «there is nothing before the first clip» leaves the pause as it is) */
function turn(back) {
  if (S.mode !== 'feed') return;
  if (S.paused && !(back && S.pos <= 0)) { const awaited = S.wait; resume(); if (awaited && !S.wait) return; } // (the clip that was being waited for came with the resume: that is the page turned)
  if (back) prev(); else next('skip');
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
/* The fresh materials of the page — of the topics the viewer does not know yet but should like — are pointed at, not taken: a tile shows
   the material that stands first in the line of its topic, and the material stays in that line, at its place, for the feed to show when
   it comes to the topic (a clip does not play on a tile — it would be lost to the feed for nothing). ctx.page.extra holds those pointers
   and only for the topics of the present plan: a topic that has left the plan leaves nothing behind. */
const pageTopics = p => (p && p.ready ? [...p.found.map(s => catalog.topic(s.key.split(':')[1])), ...p.next.map(x => x.topic)].filter(Boolean).slice(0, 4) : []);
function planPage() {
  const p = ctx.page.plan = B.pagePlan(profile, habits, catalog), on = pageTopics(p);
  for (const id of Object.keys(ctx.page.extra)) if (ctx.page.extra[id] !== 'loading' && !on.some(t => t.id === id)) delete ctx.page.extra[id];
  return p;
}
function rebuildPage() {
  const p = planPage(); ctx.page.builtAt = Date.now();
  if (!p.ready) { agent('designer', 'пока не из чего выбирать цвета'); agent('builder', 'страницу собирать рано: ' + (profile.total < 6 ? 'мало просмотров' : 'нет материала, который держит вас заметно лучше других')); if (S.tab === 'page') renderPage($('view-page'), ctx); return; }
  agent('designer', `цвета: ${[p.tone && catalog.label('tone:' + p.tone), p.hue && catalog.label('hue:' + p.hue)].filter(Boolean).join(', ') || 'по умолчанию — надёжной разницы в реакции на цвета нет'} · раскладка: ${{ grid: 'плотная сетка', longread: 'крупные блоки', mixed: 'смешанная' }[p.layout]}`);
  /* fresh materials for what the viewer has not seen yet but should like: a topic gets a tile when it has none, and a new one when the
     feed has since shown the material its tile pointed at */
  for (const t of pageTopics(p)) {
    const was = ctx.page.extra[t.id]; if (was === 'loading' || (was && !pool.seen.has(was.id)) || !pool.online()) continue; ctx.page.extra[t.id] = 'loading';
    pool.take(t, p.format && p.format !== 'style' ? p.format : 'article', { quick: true }).then(async it => {
      if (it) pool.put(it); // looked at and left where it stood: the page keeps a pointer, the line of the topic keeps the material
      const ok = !!it && await prepare(it, ctx.faces); if (it && !ok) pool.seen.add(it.id); // (a photo whose picture does not load is nothing: the feed would drop it as well)
      if (pageTopics(ctx.page.plan).some(x => x.id === t.id)) ctx.page.extra[t.id] = ok ? it : was || null; else delete ctx.page.extra[t.id];
      if (S.tab === 'page') renderPage($('view-page'), ctx);
    });
  }
  agent('builder', `страница пересобрана по ${B.plural(profile.total, 'показу', 'показам', 'показам')}: главный блок «${catalog.label(p.hero.key)}», ещё блоков: ${p.sections.length + p.found.length + p.next.length}`);
  if (S.tab === 'page') renderPage($('view-page'), ctx);
}

/* ───────── triggers: the glance asked for it — show it ─────────
   Every clip with a subject carries a product pin (as shops do in Reels). The product opens when the glance rests on the pin for
   a second, when the interest in the clip crosses the threshold, or when the viewer taps the pin. */
const WHY = { gaze: t => `Триггер: взгляд задержался на товаре к «${t.ru}»`, interest: t => `Триггер: интерес к «${t.ru}» выше порога`, tap: t => `Вы открыли товар к «${t.ru}»` };
function offer(kind) {
  const c = S.cur; if (!c || c.offer || !c.item.topic) return; c.offer = true;
  const t = c.item.topic, name = c.product || rand.pick(t.offers);
  $('offer-why').textContent = WHY[kind](t);
  const fx = $('fix'); $('offer').style.top = (fx.hidden ? 14 : fx.offsetTop + fx.offsetHeight + 8) + 'px'; // under the line of interest or the hint, however many lines it takes
  $('offer-name').textContent = name; $('offer').hidden = false; $('offer').dataset.kind = kind; $('offer-yes').hidden = false; $('pin').hidden = true; stack();
  const om = $('offer-media'); om.hidden = true; om.textContent = '';
  if (c.item.format !== 'video' && pool.online()) pool.take(t, 'video', { strict: true, quick: true }).then(v => {
    if (!v) return; pool.put(v); // the clip stays in the line of its topic: the feed will still show it — also when the viewer has gone on before the source answered
    if (!S.cur || S.cur !== c || v.format !== 'video') return; const el = document.createElement('video'); Object.assign(el, { muted: true, loop: true, autoplay: true, playsInline: true }); el.setAttribute('playsinline', ''); if (v.img) el.poster = v.img; for (const s of v.sources || [{ src: v.video }]) { const so = document.createElement('source'); so.src = s.src; if (s.type) so.type = s.type; el.append(so); } om.append(el); el.play().catch(() => {}); om.hidden = false; });
  /* a product the viewer opened with their own hand was certainly looked at */
  const tr = { t: Date.now(), kind, topic: t.id, offer: name, held: null, looked: kind === 'tap', tapped: false }; ctx.triggers.unshift(tr); S.trig = { tr, d0: c.exp.dur, a0: c.exp.attT }; c.tr = tr; c.look = 0; S.offerAt = performance.now();
  agent('curator', `триггер (${{ gaze: 'взгляд', interest: 'интерес', tap: 'нажатие' }[kind]}): показал предложение «${name}»`); saveSoon();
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
      /* the head is watched by the feed, not by each clip: a nod that begins on one clip and ends on the next is one nod, and goes to the clip it ends on */
      s.gesture = S.mode === 'feed' && !S.paused ? S.head.add(s.yaw, s.pitch, now / 1000) : null;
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
  if (S.mode === 'feed' && S.wait && !S.paused && now - S.wait > 4000) advance(); // the sources are slow: a style card is drawn here and needs no network — the feed does not stand still
  if (S.mode === 'feed' && S.tab === 'feed') {
    if (S.camera && !S.busy) {
      /* nobody is looking — because nobody is there, or the eyes are shut, or the head is turned away: the feed waits */
      const looking = B.attending(s, baseline, null);
      S.noAtt = looking ? 0 : S.noAtt + dt; S.backAtt = looking ? S.backAtt + dt : 0;
      if (!S.paused && S.noAtt >= 4) pause('absent', s.present); else if (S.paused && S.pauseWhy === 'absent' && S.backAtt >= 0.6) resume();
    }
    const c = S.cur;
    if (c && !S.paused) {
      /* where the glance is, when the gaze is precise enough: on the clip, on its product pin, or on Argus's own panel and bars.
         Reading the panel is neither interest in the clip nor loss of it — the clip's clock simply waits.
         The pin's zone reaches only down and sideways from the pin (the caption is above it), and the wider, the less precise the gaze */
      const fine = S.gazeQ === 'fine' && S.pt, pinEl = $('pin'); let zone = null;
      if (fine) {
        const p = S.pt, W = innerWidth, H = innerHeight, card = $('card').getBoundingClientRect(), pad = B.clamp((S.gazeErr || 0.1) * 0.6, 0.02, 0.09);
        const liveOn = !PHONE.matches || $('live').classList.contains('open'), pr = !pinEl.hidden && pinEl.getBoundingClientRect();
        zone = (liveOn && inRect(p, $('live').getBoundingClientRect(), 0)) || p.y < card.top / H - 0.02 || (card.bottom < H - 30 && p.y > card.bottom / H + 0.02 && p.y <= 1.02) ? 'panel'
          : pr && p.x >= pr.left / W - pad && p.x <= pr.right / W + pad && p.y >= pr.top / H - pad * 0.3 && p.y <= card.bottom / H + pad ? 'pin'
          : inRect(p, card, 0.1) ? 'card' : 'away';
      }
      const onCard = fine ? zone === 'card' || zone === 'pin' : null, reading = zone === 'panel';
      if (!c.started && B.attending(s, baseline, onCard)) c.started = true; // the clock of a clip starts at the first look
      if (reading) S.att += (0 - S.att) * 0.25;
      else if (c.started) {
        const idleNow = !S.camera && now - S.lastAct > 1000 * Math.max(30, Math.min(c.item.duration || 0, 120) + 10); // without a camera a viewer who has not touched anything for half a minute (a longer clip — until it has played through) may be gone
        if (idleNow && !c.idle) { c.idle = true; toast('Вы здесь? Без камеры Аргус не видит, смотрите ли вы. Этот показ не засчитаю.', 6000); }
        const att = c.exp.add(s, dt, baseline, { onCard, hover: S.hover, gesture: S.camera && s.present ? s.gesture : undefined });
        S.att += ((S.camera ? (att ? 1 : 0) : S.hover ? 1 : 0.5) - S.att) * 0.25;
        const f = c.exp.features(baseline); if (c.exp.dur > 0.7) S.live = scorer.live(f);
        /* the bar on top and the number are the reading of the face: without a camera there is nothing to show */
        $('heat').style.width = S.camera ? Math.round(S.live * 100) + '%' : '0%'; $('fix-score').textContent = c.exp.dur > 0.7 ? pct(S.live) : '—';
        /* the product pin comes to a clip the viewer has been watching for a moment */
        if (c.product && !c.offer && pinEl.hidden && c.exp.dur >= 2.5) { $('pin-name').textContent = c.product; pinEl.hidden = false; c.gz = 0; S.gazeLock = now + 600; }
        if (!c.offer && c.item.topic && c.exp.dur >= 4 && S.live >= 0.72 && now - S.offerAt > 15000) offer('interest'); // not more often than once in 15 seconds
        if (S.trig && c.exp.dur - S.trig.d0 >= 3) { const w = S.trig; w.tr.held = S.camera ? (c.exp.attT - w.a0) / (c.exp.dur - w.d0) >= 0.6 : true; S.trig = null; }
        /* did the eyes go to the offered product itself */
        if (c.tr && fine && !$('offer').hidden && inRect(S.pt, $('offer').getBoundingClientRect(), 0.02)) { c.look += dt; if (c.look >= 0.6) c.tr.looked = true; }
        if (c.tr && !c.judged && now - S.offerAt > 4000) judge(c, false);
        /* with a camera the feed turns its own pages; without one the viewer does — otherwise an empty room would «watch» */
        if (S.camera && ctx.settings.auto && !drag) {
          if (c.exp.dur >= c.cap) next('max');
          else if (c.exp.dur >= 2.2) { if (c.exp.awayRun() >= 1.3) next('away'); else if (c.exp.dur >= 5 && S.live < 0.22) next('bored'); }
        }
      } else S.att += (0 - S.att) * 0.25;
      /* a glance resting on the pin charges it; a full second opens the product */
      if (S.cur === c && !pinEl.hidden) {
        c.gz = fine && now > S.gazeLock ? (zone === 'pin' ? c.gz + dt : Math.max(0, c.gz - dt * 0.8)) : 0;
        pinEl.style.setProperty('--gz', Math.min(1, c.gz).toFixed(2));
        if (c.gz >= 1) { c.gz = 0; offer('gaze'); }
      }
    }
  }
}
/* the face by zones, the head, and the expressions they add up to — what the camera reads right now */
function drawFace(s, cam) {
  const zs = $('zones'), fs = $('faces');
  if (!cam || !baseline.ready()) {
    const why = S.camera || S.mode === 'welcome' ? 'Появится, когда камера увидит лицо.' : 'Камера выключена: мимика не читается.';
    if (zs.dataset.on !== why) { zs.dataset.on = why; zs.innerHTML = '<p class="empty"></p>'; zs.firstChild.textContent = why; fs.dataset.t = ''; fs.innerHTML = '<span class="empty">—</span>'; }
    return;
  }
  const c = S.cur, list = B.zones(s, baseline, c ? c.exp.gestureNow() : null);
  if (zs.dataset.on !== 'face') { zs.dataset.on = 'face'; zs.innerHTML = list.map(z => `<div class="zone" data-z="${z.id}"><span>${z.ru}</span><div class="what"><div class="track"><i></i></div><span></span></div></div>`).join(''); }
  for (const z of list) { const el = zs.querySelector(`[data-z="${z.id}"]`), t = el.querySelector('.what span'); el.classList.toggle('on', z.on.length > 0); el.querySelector('i').style.width = Math.round(z.v * 100) + '%'; t.textContent = z.text; t.title = z.on.join(', '); }
  const e = B.expressions(s, baseline), yawning = !!(c && c.exp._yawned); if (yawning) e.awe = 0; // a mouth open in a yawn is a yawn
  const on = Object.entries(e).filter(([k, v]) => B.FACE_RU[k] && v >= 0.2).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${B.FACE_RU[k]} ${Math.round(v * 100)}`);
  /* first the face of the moment, then what the head and the jaw have done during this showing. A face is «спокойное» only while none of
     its zones moves (the head's posture is not mimic); a movement that adds up to none of the named expressions — eyes opened wide
     alone, a mild frown — is «без явного выражения», calm it is not. Eyes shut are called just that: neither boredom nor concentration */
  if (yawning) on.unshift('зевок'); else if (!on.length) on.push(list.some(z => z.id === 'eyes' && z.on.includes('закрыты')) ? 'глаза закрыты' : list.some(z => z.id !== 'head' && z.on.length) ? 'без явного выражения' : 'спокойное лицо');
  if (c && c.exp.nods) on.push(`кивок ×${c.exp.nods}`); if (c && c.exp.shakes) on.push(`покачивание головой ×${c.exp.shakes}`); if (c && c.exp.yawns && !yawning) on.push('зевок' + (c.exp.yawns > 1 ? ' ×' + c.exp.yawns : ''));
  const text = on.join('|');
  if (fs.dataset.t !== text) { fs.dataset.t = text; fs.textContent = ''; for (const t of text.split('|')) { const sp = document.createElement('span'); sp.className = 'tag'; sp.textContent = t; fs.append(sp); } }
}
function panel() {
  const s = S.sample, cam = S.camera && s && s.present && performance.now() - s.t < 600;
  meter('att', S.mode === 'feed' && (S.camera || S.cur) ? S.att : null); meter('int', S.camera && S.cur && S.cur.exp.dur > 0.7 ? S.live : null);
  drawFace(s, cam);
  const chip = $('chip-cam'), tog = $('btn-cam-toggle');
  if (!S.camera) { chip.textContent = S.mode === 'welcome' ? 'камера выключена' : 'без камеры: только поведение'; chip.className = 'chip'; }
  else { chip.textContent = cam ? `лицо в кадре · взгляд: ${{ fine: 'по зонам', rough: 'грубо', none: 'общее внимание' }[S.gazeQ]}` : 'лица нет в кадре'; chip.className = 'chip ' + (cam ? 'on' : 'warn'); }
  tog.hidden = S.mode !== 'feed' || SIM; tog.textContent = S.camera ? 'Выключить камеру' : 'Включить камеру';
  /* corrections teach the reading of the face: without a camera there is nothing to correct — a hint how to turn the pages stands there instead */
  $('fix-box').hidden = !S.camera; $('hint-nocam').hidden = S.camera || S.views >= 3; $('fix').hidden = $('fix-box').hidden && $('hint-nocam').hidden;
  if (S.camera && sense) agent('eye', cam ? `лицо в кадре · ${B.plural(Math.round(sense.fps || 0), 'кадр', 'кадра', 'кадров')} в секунду · голова ${Math.round(s.yaw - baseline.m.yaw)}°/${Math.round(s.pitch - baseline.m.pitch)}°${S.gazeErr != null && S.gazeQ !== 'none' ? ' · взгляд ±' + Math.round(S.gazeErr * 100) + '% экрана' : ''}${scorer.lessons ? ' · чтение мимики подстроено по ' + B.plural(scorer.lessons, 'вашему действию', 'вашим действиям', 'вашим действиям') : ''}${sense.check && sense.check.unknown.length ? ' · распознавание не даёт чисел: ' + sense.check.unknown.join(', ') + ' — они читаются как ноль' : ''}` : 'лица нет в кадре');
  drawAgents(); stack();
  const ov = $('cam-ov'), box = $('cam-box'); box.hidden = !(S.camera && ctx.settings.showCam && !SIM); $('live').classList.toggle('with-cam', !box.hidden); $('cam-note').hidden = box.hidden;
  if (!box.hidden) { const w = (ov.width = ov.clientWidth), h = (ov.height = ov.clientHeight), x = ov.getContext('2d'); x.clearRect(0, 0, w, h); if (cam && s.box) { x.strokeStyle = '#1fbfae'; x.lineWidth = 2; x.strokeRect(s.box[0] * w, s.box[1] * h, (s.box[2] - s.box[0]) * w, (s.box[3] - s.box[1]) * h); } }
}

/* ───────── pause ───────── */
function pause(why, present) { if (S.mode !== 'feed' || S.paused) return; S.paused = true; S.pauseWhy = why; $('pause-text').textContent = why === 'absent' ? (present ? 'Вы не смотрите на экран — жду. Посмотрите на него, и я продолжу сам.' : 'Вас нет перед экраном — жду. Вернётесь — продолжу сам.') : 'Пауза'; $('over-pause').hidden = false; $('btn-pause').textContent = 'Продолжить'; for (const v of document.querySelectorAll('#media video')) v.pause(); }
function resume() { if (!S.paused) return; S.paused = false; S.noAtt = 0; $('over-pause').hidden = true; $('btn-pause').textContent = 'Пауза'; S.lastTick = performance.now(); S.lastAct = performance.now(); for (const v of document.querySelectorAll('#media video')) v.play().catch(() => {}); if (S.wait && S.queue.length) advance(); } // (a clip that arrived during the pause is shown now)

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
    baseline.reset(); S.head = new B.Gestures(); // a camera switched on again is a new acquaintance with the face: its calm level is taken anew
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
  for (const c of S.cold) if (!S.queue.some(e => e.item === c.item)) pool.put(c.item); S.cold = []; S.coldOver = true; // whatever was prepared for the first 5 seconds and did not open the feed waits for the turn of its topic
  startFeed();
}
async function calibrate() {
  S.mode = 'calib'; over('calib'); const dot = $('calib-dot'), text = $('calib-text'); dot.hidden = true;
  if (SIM) { S.gazeQ = 'fine'; S.gazeErr = 0.05; await wait(500); return; }
  text.textContent = 'Ищу лицо: сядьте напротив камеры';
  for (let i = 0; i < 80 && !(S.sample && S.sample.present); i++) await wait(100);
  if (!(S.sample && S.sample.present)) { text.textContent = 'Лица не видно — добавьте света или подвиньтесь. Начну без зон взгляда.'; S.gazeQ = 'none'; await wait(2200); return; }
  text.textContent = 'Смотрите на точку глазами, голову не поворачивайте, лицо спокойное'; dot.hidden = false;
  const samples = [], pts = [[0.5, 0.5], [0.08, 0.12], [0.92, 0.12], [0.92, 0.88], [0.08, 0.88]];
  for (let g = 0; g < pts.length; g++) {
    dot.style.left = pts[g][0] * 100 + '%'; dot.style.top = pts[g][1] * 100 + '%'; await wait(500);
    const r = dot.getBoundingClientRect(), x = (r.left + r.width / 2) / innerWidth, y = (r.top + r.height / 2) / innerHeight;
    S.collect = s => samples.push({ f: s.feat, x, y, g }); await wait(800); S.collect = null;
  }
  dot.hidden = true;
  const m = B.fitGaze(samples); S.gazeErr = m ? m.err : null; S.gazeQ = !m ? 'none' : m.err < 0.12 ? 'fine' : m.err < 0.34 ? 'rough' : 'none'; S.gaze = S.gazeQ === 'none' ? null : m; S.badPicks = 0;
  text.textContent = S.gazeQ === 'fine' ? `Взгляд откалиброван: точность около ±${Math.round(m.err * 100)}% экрана. Показ товара по взгляду включён.` : S.gazeQ === 'rough' ? `Взгляд читается грубо (±${Math.round(m.err * 100)}% экрана): слежу за общим вниманием и мимикой, товар открывается нажатием.` : 'Направление взгляда на этом устройстве читается плохо: работаю по вниманию и мимике.';
  await wait(1700);
}
async function cold() {
  for (let i = 0; i < 30 && S.cold.length < 8 && pool.online(); i++) await wait(100); // give the pictures a moment
  if (S.cold.length < 4) { S.hypo = { top: [], signal: false }; toast('Первые 5 секунд пропущены: кадры для них не загрузились. Начинаю с широкой разведки.', 5000); return; }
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
  /* the clips whose opening frames drew the eye open the feed: they are already loaded */
  const ranked = [...all].sort((a, b) => b.dwell - a.dwell), opens = S.hypo.signal ? ranked.slice(0, 2).filter(t => t.dwell > 0) : [];
  S.queue.unshift(...opens.map(t => ({ item: t.item, how: src === 'gaze' ? 'gaze' : 'tap' }))); // (the rest are not thrown away — see begin())
  toast(S.hypo.signal && S.hypo.top.length ? `Первая гипотеза за 5 секунд: вас тянет к «${S.hypo.top.map(t => t.domain.ru).join('» и «')}». Уверенность низкая — проверяю.` : 'За 5 секунд сигнала не хватило — начинаю с широкой разведки.', 6000);
  agent('mind', S.hypo.signal ? `первые 5 секунд: ${S.hypo.top.map(t => t.domain.ru + ' ' + pct(t.share) + '%').join(', ') || 'взгляд не задержался'} (${src === 'gaze' ? 'по взгляду и мимике' : 'по указателю'})` : 'первые 5 секунд: сигнала нет');
}
/* a viewer who only watches does not touch the screen: ask the device not to dim it (it may refuse — then nothing changes) */
const stayAwake = () => { if (navigator.wakeLock && !document.hidden && S.mode === 'feed') navigator.wakeLock.request('screen').catch(() => {}); };
function startFeed() {
  S.mode = 'feed'; over(null); habits.startSession(); S.lastTick = S.lastAct = performance.now(); S.noAtt = 0; stayAwake();
  $('btn-pause').hidden = false;
  think(); advance(); if (profile.total >= 3) rebuildPage(); saveSoon();
}
/* the camera can be switched off at any moment: the stream is released, the feed goes on by behaviour alone */
async function toggleCamera() {
  if (S.mode !== 'feed' || S.busy) return;
  if (S.camera) {
    finish('camoff'); if (sense) sense.stop(); sense = null; ctx.faces = null; Object.assign(S, { camera: false, gaze: null, gazeQ: 'none', gazeErr: null, pt: null, sample: null, noAtt: 0 });
    if (S.paused && S.pauseWhy === 'absent') resume();
    agent('eye', 'камера выключена'); toast('Камера выключена: поток остановлен. Дальше — только время просмотра и свайпы, листайте сами.', 5000); advance(); return;
  }
  S.busy = true; finish('camoff'); $('card').hidden = true;
  const err = await startCamera();
  if (err) { over(null); toast(err, 8000); } else { await calibrate(); over(null); }
  S.mode = 'feed'; S.busy = false; S.noAtt = 0; S.lastTick = performance.now(); advance();
}

/* ───────── controls ───────── */
$('btn-cam').addEventListener('click', () => begin(true));
$('btn-nocam').addEventListener('click', () => begin(false));
$('btn-next').addEventListener('click', () => turn(false));
$('btn-prev').addEventListener('click', () => turn(true));
const more = on => { const c = S.cur; if (!c) return; if (on) c.exp.expanded = true; $('c-text').textContent = (on && c.item.full) || c.item.text || c.item.sub || ''; card.classList.toggle('open', on); $('c-text').scrollTop = 0; $('btn-more').hidden = on; stack(); };
$('btn-more').addEventListener('click', () => more(true));
/* sound is the viewer's choice and stays for the following clips, as in any feed of clips */
$('btn-sound').addEventListener('click', () => { const v = document.querySelector('#media video'); S.sound = !(S.sound && !(v && v.muted)); if (v) { v.muted = !S.sound; if (S.sound) v.play().catch(() => {}); } soundButton(); });
$('pin').addEventListener('click', () => offer('tap'));
$('btn-face').addEventListener('click', () => $('live').classList.toggle('open'));
$('live-x').addEventListener('click', () => $('live').classList.remove('open'));
$('btn-pause').addEventListener('click', () => (S.paused ? resume() : pause('user')));
$('btn-resume').addEventListener('click', resume);
$('over-pause').addEventListener('click', e => { if (e.target.closest('button')) return; if (S.pauseWhy === 'user') resume(); });
$('btn-cam-toggle').addEventListener('click', toggleCamera);
$('offer-x').addEventListener('click', () => { const c = S.cur; if (c) judge(c, performance.now() - S.offerAt < 1500); $('offer').hidden = true; stack(); });
$('offer-yes').addEventListener('click', () => { const c = S.cur; if (c && c.tr) { c.tr.tapped = true; saveSoon(); } $('offer-yes').hidden = true; toast('Записал: это вам интересно как покупка.', 2600); });
/* whatever changes its size on the clip — the hint that goes, the product pin that comes, a caption that wraps, a turned screen — the rule of the layout is run again */
if (window.ResizeObserver) { const ro = new ResizeObserver(() => stack()); for (const el of [$('card'), $('fix'), $('rail'), $('pin'), $('c-title'), $('c-src'), document.querySelector('.kicker')]) ro.observe(el); }
/* «верно» / «мимо»: the viewer corrects Argus, Argus adjusts how much each sign weighs — for this person */
const fix = right => { const c = S.cur; if (!c || c.labeled || c.exp.dur < 1 || !S.camera) return toast(S.camera ? 'Чуть позже: по этому ролику ещё мало данных.' : 'Поправки учат чтение лица — включите камеру.', 2600); c.labeled = true; const f = c.exp.features(baseline), p = scorer.live(f) >= 0.5; scorer.learn(f, right ? p : !p); toast(right ? 'Учёл: чтение было верным.' : 'Учёл: подстраиваю веса под вас.', 2200); saveSoon(); };
$('fix-yes').addEventListener('click', () => fix(true)); $('fix-no').addEventListener('click', () => fix(false));
const feedOn = () => S.mode === 'feed' && S.tab === 'feed' && !S.busy;
document.addEventListener('keydown', e => {
  S.lastAct = performance.now(); if (!feedOn() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === ' ') { if (e.target.closest('button, a')) return; e.preventDefault(); S.paused ? resume() : pause('user'); return; } // (on a focused button the space bar presses that button)
  if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); turn(false); } else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); turn(true); } // (on a pause too)
});
/* the viewer came back to a clip that was left open: its clock starts again */
const active = () => { const c = S.cur; if (c && c.idle) { c.idle = false; c.exp = new B.Exposure({ camera: S.camera, cap: c.cap }); } S.lastAct = performance.now(); };
const stage = $('stage'), card = $('card'), peek = $('peek');
stage.addEventListener('pointermove', e => { S.pointer = { x: e.clientX / innerWidth, y: e.clientY / innerHeight }; S.hover = !!e.target.closest('#card'); if (S.coldRun) S.coldRun.moves++; active(); });
stage.addEventListener('pointerleave', () => { S.hover = false; S.pointer = null; });
stage.addEventListener('pointerdown', active);
/* The swipe. It starts anywhere on the clip — the picture, the caption, the line of the source, a round button, the product — and on the
   pause screen too. The clip follows the finger; let go past a fifth of a hand's travel (or with a quick flick) — and it is the next
   clip (upwards) or the previous one (downwards). A touch that did not travel is a tap: on a button or a link it presses it, on the
   picture it pauses, as in any feed of clips. */
let drag = null, swipedAt = -1e9;
const free = t => !t.closest('button, a, .offer, .fix') && !(card.classList.contains('open') && t.closest('.cap')); // where a tap means «pause»
const pauseScreen = $('over-pause');
/* the opened description is read by moving it: while there is more of it that way, the finger (or the wheel) moves the text, not the clip */
const reads = (t, down) => { const p = card.classList.contains('open') && t.closest && t.closest('#c-text'); return p && (down ? p.scrollTop + p.clientHeight < p.scrollHeight - 1 : p.scrollTop > 0) ? p : null; };
function settle() { card.classList.add('settle'); card.style.transform = ''; pauseScreen.hidden = !S.paused; if (!peek.hidden) { peek.classList.add('settle'); peek.style.transform = `translateY(${peek.dataset.dir === 'next' ? '100%' : '-100%'})`; } }
stage.addEventListener('pointerdown', e => { swipedAt = -1e9; if (!feedOn() || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || !e.target.closest('#card, #over-pause')) return; drag = { id: e.pointerId, y: e.clientY, t: performance.now(), dy: 0, moved: false, from: e.target, text: null, at: 0 }; card.classList.remove('settle', 'from-below', 'from-above'); });
/* Under the finger, beyond the edge of the clip, the one the swipe would bring is seen coming: its opening frame and its name — a picture
   that is already loaded, no clip is fetched for it, and looking at it is not a showing. */
function peekAt(dy) {
  const dir = dy < 0 ? 'next' : 'prev', off = Math.round(dy * 0.85);
  if (peek.dataset.dir !== dir || peek.hidden) {
    const e = dir === 'next' ? upNext() : S.pos > 0 ? S.hist[S.pos - 1] : null; peek.dataset.dir = dir; peek.textContent = ''; peek.classList.remove('settle'); peek.hidden = !e; if (!e) return;
    const it = e.item, m = document.createElement('div'), cap = document.createElement('div'), k = document.createElement('span'), h = document.createElement('b'); m.className = 'media'; cap.className = 'peek-cap';
    if (it.format === 'style') { const c = document.createElement('canvas'); c.width = 360; c.height = 640; it.draw(c); m.append(c); }
    else if (!it.img && it.draw) m.append(sheet(it, card));
    else if (it.img) for (const cls of ['back', 'fit' + (it.tall || tall(it.el) ? ' fill' : '')]) { const i = new Image(); if (it.el && it.el.crossOrigin) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.alt = ''; i.className = cls; i.src = it.img; m.append(i); }
    k.textContent = [it.topic ? catalog.domain(it.topic.domain).ru : 'Цвет и стиль', FORMAT[it.format]].join(' · '); h.textContent = it.title; cap.append(k, h); peek.append(m, cap);
  }
  peek.style.transform = `translateY(calc(${dir === 'next' ? '100% + 8px' : '-100% - 8px'} + ${off}px))`;
}
stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return; drag.dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(drag.dy) > 8) {
    drag.moved = true; try { card.setPointerCapture(e.pointerId); } catch (x) {}
    drag.text = reads(drag.from, drag.dy < 0); if (drag.text) drag.at = drag.text.scrollTop; else if (S.paused) pauseScreen.hidden = true; // (on a pause the clip is seen moving from under its screen)
  }
  if (drag.text) drag.text.scrollTop = drag.at - drag.dy;
  else if (drag.moved) { card.style.transform = `translateY(${Math.round(drag.dy * 0.85)}px)`; peekAt(drag.dy); }
});
const drop = e => {
  if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null;
  if (e.type === 'pointerup') d.dy = e.clientY - d.y;
  if (d.moved || Math.abs(d.dy) > 8) swipedAt = performance.now();
  if (d.text) return; // the description was moved: neither a swipe nor a tap
  const quick = performance.now() - d.t < 350, far = Math.abs(d.dy) >= (quick ? 28 : 70);
  if (e.type !== 'pointerup' || !far || !feedOn()) return settle();
  turn(d.dy > 0); pauseScreen.hidden = !S.paused;
};
stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', drop);
card.addEventListener('dragstart', e => e.preventDefault()); // neither a picture nor a link is to be dragged out of the clip with the mouse
/* The click that the browser sends when a swipe ends is not a tap: it presses nothing — not a button, not a link, not the pause.
   A new touch is a new gesture, and its click is never taken for the end of the swipe before it. */
stage.addEventListener('click', e => { if (performance.now() - swipedAt < 400) { e.preventDefault(); e.stopPropagation(); } }, true);
/* the tap is taken from the click, which the browser sends after the finger is lifted: the pause screen that it opens is then not hit
   by that same click */
card.addEventListener('click', e => {
  if (!feedOn() || S.paused || S.wait) return;
  if (e.target.closest('#c-text') && card.classList.contains('more')) return more(!card.classList.contains('open')); // «ещё»: the whole description, and back
  if (free(e.target)) pause('user');
});
/* the wheel and the touchpad turn the pages too: one clip per gesture — a stream of wheel events with no pause in it (a touchpad goes on
   sending them for a second after the fingers have left) */
const wheel = { at: -1e9, sum: 0, done: false };
stage.addEventListener('wheel', e => {
  if (!feedOn() || (e.target.closest('.over') && !e.target.closest('#over-pause'))) return;
  const now = performance.now(); if (now - wheel.at > 220) { wheel.sum = 0; wheel.done = false; } wheel.at = now;
  if (reads(e.target, e.deltaY > 0)) { wheel.done = true; return; } // the opened description scrolls first; the gesture that scrolled it does not go on to turn the page
  e.preventDefault(); if (wheel.done) return;
  wheel.sum += e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? innerHeight : 1); if (Math.abs(wheel.sum) < 40) return; // (some browsers count in lines or pages)
  wheel.done = true; active(); turn(wheel.sum < 0);
}, { passive: false });
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => tab(b.dataset.tab));
function tab(name) {
  S.tab = name;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const v of ['feed', 'profile', 'page', 'calc', 'data']) $('view-' + v).hidden = v !== name;
  $('btn-pause').hidden = name !== 'feed' || S.mode !== 'feed'; // the feed stands still while another section is open: there is nothing to pause or resume from there
  if (name === 'feed') { S.lastTick = performance.now(); if (S.pauseWhy === 'tab') resume(); } else { $('live').classList.remove('open'); if (S.mode === 'feed' && !S.paused) pause('tab'); }
  if (name === 'profile') renderProfile($('view-profile'), ctx); if (name === 'page') { planPage(); renderPage($('view-page'), ctx); }
  if (name === 'calc') renderCalc($('view-calc'), ctx); if (name === 'data') renderData($('view-data'), ctx);
  $('view-' + name).scrollTop = 0; document.querySelector('main').scrollTop = 0; scrollTo(0, 0);
}
/* the browser says the network is back: the pause taken because requests did not get through is over, and the feed returns to clips at
   once (a pause the source itself asked for — it answered with a refusal — is kept to its end: content.js, Pool.back) */
addEventListener('online', () => { if (!pool.back()) return; unfill(); agent('curator', 'сеть вернулась — снова подбираю ролики'); fill(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); if (S.mode === 'feed' && !S.paused) pause('tab'); } else { stayAwake(); if (S.pauseWhy === 'tab' && S.tab === 'feed') resume(); } });
addEventListener('pagehide', save);
/* the bars differ between a wide screen and a phone (where the sections sit at the bottom): the stage takes exactly what is left */
const top = document.querySelector('.top'), nav = document.querySelector('.tabs'), root = document.documentElement.style;
const setBars = () => { root.setProperty('--top-h', top.offsetHeight + 'px'); root.setProperty('--nav-h', (PHONE.matches ? nav.offsetHeight : 0) + 'px'); };
setBars(); if (window.ResizeObserver) { const ro = new ResizeObserver(setBars); ro.observe(top); ro.observe(nav); } addEventListener('resize', setBars);

over('welcome'); drawAgents();
setInterval(tick, 100); setInterval(panel, 400);
prepareCold().then(fill);
if (LOCAL) window.__argus = { S, ctx, get sense() { return sense; } }; // for the automatic tests on a developer's machine
