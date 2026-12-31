/* ============================================================
   v93 THE SCENARIO ROULETTE (the owner's request, 31.12.2026) — the line-up is drawn on a running reel, like the choice of a mode in arcade games
   · screen «roulette»: a host picks the number of players, spins, creates the game with what came out
   · a table without a host (30-auto.js): the server draws at the countdown, every phone shows the same reel stopping at the same moment
   The reel is painted from the clock (rlPaint), so a repaint of the screen or a late phone never breaks it.
   ============================================================ */
const RL_T = {
  ru: { t: 'Рулетка сценариев', d: 'Сценарий выберет случай', players: 'Игроков', spin: 'Крутить', again: 'Ещё раз', use: 'Создать игру', any: 'Рулетка', anyD: 'Сценарий выпадет перед стартом', std: 'Стандартный город', stdD: 'Проверенный состав под число игроков', pick: 'Сценарий', got: 'Выпал сценарий', min: 'от {a} игроков', range: '{a}–{b} игроков', mine: 'Ваши сценарии', lock: 'Откройте этот сценарий в магазине', own: 'Участвуют бесплатные составы и сценарии, которые вы купили' },
  uk: { t: 'Рулетка сценаріїв', d: 'Сценарій обере випадок', players: 'Гравців', spin: 'Крутити', again: 'Ще раз', use: 'Створити гру', any: 'Рулетка', anyD: 'Сценарій випаде перед стартом', std: 'Стандартне місто', stdD: 'Перевірений склад під кількість гравців', pick: 'Сценарій', got: 'Випав сценарій', min: 'від {a} гравців', range: '{a}–{b} гравців', mine: 'Ваші сценарії', lock: 'Відкрийте цей сценарій у магазині', own: 'Беруть участь безкоштовні склади та сценарії, які ви купили' },
  en: { t: 'Scenario roulette', d: 'Chance picks the scenario', players: 'Players', spin: 'Spin', again: 'Again', use: 'Create the game', any: 'Roulette', anyD: 'The scenario comes out right before the start', std: 'Standard city', stdD: 'A tested line-up for the number of players', pick: 'Scenario', got: 'The scenario is', min: 'from {a} players', range: '{a}–{b} players', mine: 'Your scenarios', lock: 'Open this scenario in the shop', own: 'Free line-ups and the scenarios you bought take part' },
  pl: { t: 'Ruletka scenariuszy', d: 'Scenariusz wybierze los', players: 'Graczy', spin: 'Zakręć', again: 'Jeszcze raz', use: 'Utwórz grę', any: 'Ruletka', anyD: 'Scenariusz wypadnie tuż przed startem', std: 'Standardowe miasto', stdD: 'Sprawdzony skład pod liczbę graczy', pick: 'Scenariusz', got: 'Wypadł scenariusz', min: 'od {a} graczy', range: '{a}–{b} graczy', mine: 'Twoje scenariusze', lock: 'Otwórz ten scenariusz w sklepie', own: 'Biorą udział darmowe składy i scenariusze, które masz' },
  hy: { t: 'Սցենարների ռուլետկա', d: 'Սցենարը կընտրի պատահականությունը', players: 'Խաղացողներ', spin: 'Պտտել', again: 'Եվս մեկ անգամ', use: 'Ստեղծել խաղ', any: 'Ռուլետկա', anyD: 'Սցենարը կընկնի մեկնարկից առաջ', std: 'Ստանդարտ քաղաք', stdD: 'Ստուգված կազմ՝ ըստ խաղացողների թվի', pick: 'Սցենար', got: 'Ընկավ սցենարը', min: '{a} խաղացողից', range: '{a}–{b} խաղացող', mine: 'Ձեր սցենարները', lock: 'Բացեք այս սցենարը խանութում', own: 'Մասնակցում են անվճար կազմերը և ձեր գնած սցենարները' }
};
const rlT = () => RL_T[L.code] || RL_T.en;
const RL_FACE = { std: 'don', i_first: 'doctor', i_detective: 'sheriff', i_guard: 'bodyguard', i_trumps: 'judge', i_third: 'werewolf', c_town: 'mayor', c_maniac: 'maniac' };
const RL_TINT = ['#7a2b3a', '#3a3f86', '#6a4a1c', '#2c6a55', '#5b2f86', '#7a4a2a', '#2f5f7a', '#6b2f5c'];
/* a line-up by its id (the same ids as on the server): std, i_<theme>, c_<version>, p_<scenario> */
function rlInfo(id, n) {
  const k = String(id || ''); if (k === 'roulette') return { id: k, name: '🎲 ' + rlT().any, lore: rlT().anyD, face: 'jester' }; const x = k.slice(2);
  if (k.startsWith('i_') && INTRO_THEMES.includes(x)) { const s = introText(x); return { id: k, name: s.name, lore: s.lore, face: RL_FACE[k] }; }
  if (k.startsWith('c_') && CIT_THEMES.includes(x)) { const s = citFor(n && n >= 11 ? n : 11).find(y => y.id === x); if (s) return { id: k, name: s.name, lore: s.lore, face: RL_FACE[k] }; }
  if (k.startsWith('p_') && Object.prototype.hasOwnProperty.call(SCENARIO, x)) { const s = SCENARIO[x]; return { id: k, name: s.name, lore: s.lore, face: s.roles[0] }; }
  return { id: 'std', name: rlT().std, lore: rlT().stdD, face: 'don' };
}
/* what may come out for n players on this phone: the free line-ups and the scenarios this person has */
function rlPool(n) { return ['std'].concat(introFor(n).map(s => 'i_' + s.id), citFor(n).map(s => 'c_' + s.id), SCENARIOS.filter(s => ownsScen(s.id) && n >= s.min && n <= s.max).map(s => 'p_' + s.id)); }

/* ---------- the reel ---------- */
const RL = { n: 0, at: 0, dur: 0, pick: '', order: [], raf: 0, tick: -1, done: false, key: '' }; const RL_STOP = 34, RL_W = 132;
const rlSeed = s => { let h = 7; for (const c of String(s)) h = h * 31 + c.charCodeAt(0) >>> 0; return () => { h = h * 1664525 + 1013904223 >>> 0; return h / 4294967296; }; };
function rlSet(key, pool, pick, at, dur) { // the same key — the same order on every phone
  if (RL.key === key) return; const r = rlSeed(key), list = pool.length > 1 ? pool : pool.concat(pool); const order = []; for (let i = 0; i < RL_STOP + 5; i++) { let v; do { v = list[Math.floor(r() * list.length)]; } while (pool.length > 1 && v === order[i - 1]); order.push(v); }
  order[RL_STOP] = pick; for (const i of [RL_STOP - 1, RL_STOP + 1]) if (order[i] === pick && pool.length > 1) order[i] = pool.find(x => x !== pick); Object.assign(RL, { key, order, pick, at, dur, tick: -1, done: false });
}
const rlTile = (id, i) => { const s = rlInfo(id), c = RL_TINT[Math.max(0, [...String(id)].reduce((a, x) => a + x.charCodeAt(0), 0)) % RL_TINT.length]; return `<div class="rl-t" style="--c:${c}" data-i="${i}"><div class="rl-a">${ROLE[s.face] ? roleArt(s.face, 'portrait') : ''}</div><div class="rl-n">${esc(s.name)}</div></div>`; };
function rlReelHTML() { return `<div class="rl"><div class="rl-mark"></div><div class="rl-strip" id="rl-strip">${RL.order.map(rlTile).join('')}</div></div>`; }
const rlNow = () => (typeof auNow === 'function' && RL.key.startsWith('t:') ? auNow() : Date.now());
function rlPos() { const k = RL.dur ? Math.max(0, Math.min(1, (rlNow() - RL.at) / RL.dur)) : 1; return { k, x: (1 - Math.pow(1 - k, 3.6)) * RL_STOP }; }
function rlPaint() {
  RL.raf = 0; const el = document.querySelector('#rl-strip'); if (!el || !RL.order.length) return; const { k, x } = rlPos(); el.style.transform = `translate3d(${-(x * RL_W + RL_W / 2)}px,0,0)`;
  const i = Math.round(x); if (i !== RL.tick) { if (RL.tick >= 0 && !RL.done) tgHaptic('select'); RL.tick = i; }
  if (k >= 1) { const w = el.querySelector(`[data-i="${RL_STOP}"]`); if (w && !w.classList.contains('win')) w.classList.add('win'); if (!RL.done) { RL.done = true; tgHaptic('success'); if (S.screen === 'roulette') render(); } return; }
  if (typeof requestAnimationFrame === 'function') RL.raf = requestAnimationFrame(rlPaint);
}
{ const inner = render; render = function () { const r = inner.apply(this, arguments); if (!RL.raf && RL.order.length && document.querySelector('#rl-strip')) rlPaint(); return r; }; }

/* ---------- the host's roulette ---------- */
function rouletteScreen() {
  const t = rlT(), u = U(); const n = RL.n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, RL.n || S.setup.n || 10)); if (!RL.key.startsWith('h:')) { const p = rlPool(n); rlSet('h:0:' + n, p, p[0], 0, 0); RL.done = true; RL.idle = true; }
  const run = !RL.idle && !RL.done, s = rlInfo(RL.pick, n), won = RL.done && !RL.idle;
  return `${topbar(t.t, t.d)}<div class="stack rl-screen">
    <div class="stepper"><div><div class="lbl">${t.players}</div><div class="val num">${n}</div></div><div class="ctl"><button data-a="rl-n" data-d="-1" aria-label="${u.less}" ${run || n <= MIN_PLAYERS ? 'disabled' : ''}>−</button><button data-a="rl-n" data-d="1" aria-label="${u.more}" ${run || n >= MAX_PLAYERS ? 'disabled' : ''}>+</button></div></div>
    ${rlReelHTML()}
    ${won ? `<div class="panel rl-won"><div class="eyebrow gold">${t.got}</div><h2>${esc(s.name)}</h2><div class="hint">${s.lore}</div></div><button class="btn primary au-go" data-a="rl-use">${t.use}</button><button class="btn ghost" data-a="rl-spin">${t.again}</button>` : `<button class="btn primary au-go" data-a="rl-spin" ${run ? 'disabled' : ''}>🎲 ${t.spin}</button><div class="hint" style="text-align:center">${t.own}</div>`}</div>`;
}
Object.assign(ACT, {
  'rl-n'(el) { RL.n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, RL.n + Number(el.dataset.d))); RL.key = ''; tgHaptic('light'); render(); },
  'rl-spin'() { if (!RL.idle && !RL.done && RL.key.startsWith('h:')) return; const p = rlPool(RL.n), other = p.filter(x => RL.idle || x !== RL.pick); const pick = (other.length ? other : p)[Math.floor(Math.random() * (other.length || p.length))]; RL.idle = false; rlSet(`h:${Date.now()}:${RL.n}`, p, pick, Date.now(), 5200); tgHaptic('light'); render(); },
  'rl-use'() { const id = RL.pick, n = RL.n, x = id.slice(2), d = { dataset: { n: String(n), id: x } }; RL.key = ''; if (id.startsWith('i_')) return ACT['intro-use'](d); if (id.startsWith('c_')) return ACT['cit-use'](d); if (id.startsWith('p_')) { applyScenario(x, n); S.ui.showAll = false; return go('setup'); } S.setup.scenario = null; S.setup.n = n; S.setup.comp = presetFor(n); S.ui.showAll = false; go('setup'); }
});
/* the way in: the top of the Scenarios screen */
{ const inner = scenariosScreen; scenariosScreen = function () { const t = rlT(); return inner.apply(this, arguments).replace('<div class="stack">', () => `<div class="stack"><button class="rl-entry" data-a="go" data-to="roulette"><span class="rl-dice">🎰</span><span class="grow"><b>${t.t}</b><small>${t.d}</small></span><span class="chev">${I.chev}</span></button>`); }; }

/* ---------- a table without a host: which scenario ---------- */
const AU_SCEN = ['roulette', 'std', 'i_first', 'i_detective', 'i_guard', 'i_trumps', 'i_third', 'c_town', 'c_maniac'];
const auScenRange = id => { const k = id.slice(2); if (id === 'c_town') return [9, 12]; if (id === 'c_maniac') return [11, 12]; if (id.startsWith('p_')) return [Math.max(7, SCENARIO[k].min), Math.min(12, SCENARIO[k].max)]; return [7, 12]; };
function auScenPickHTML() {
  const t = rlT(); const paid = SCENARIOS.filter(s => !s.pack && s.min <= 12).map(s => 'p_' + s.id); const sel = AU.scen || 'roulette';
  const row = id => { const s = rlInfo(id, 11), [a, b] = auScenRange(id), own = !id.startsWith('p_') || ownsScen(id.slice(2)); return `<button class="rl-opt ${sel === id ? 'on' : ''} ${own ? '' : 'locked'}" data-a="au-scen" data-id="${id}"><span class="rl-face">${id === 'roulette' ? '🎰' : roleArt(s.face, 'portrait')}</span><span class="grow"><b>${esc(id === 'roulette' ? t.any : s.name)}</b><small>${id === 'roulette' ? t.anyD : tt(a === b ? '{a}' : t.range, { a, b })}</small></span>${own ? (sel === id ? '<span class="rl-ok">✓</span>' : '') : `<span class="rl-lock">${LOCK}</span>`}</button>`; };
  return `<div class="eyebrow">${t.pick}</div><div class="rl-opts">${AU_SCEN.concat(paid).map(row).join('')}</div>`;
}
ACT['au-scen'] = function (el) { const id = el.dataset.id; if (id.startsWith('p_') && !ownsScen(id.slice(2))) { toast(rlT().lock); return go('shop'); } AU.scen = id; tgHaptic('light'); render(); };
/* the reel of the countdown: pub.auto.spin { pick, at } — server time */
function auSpinHTML(a, n) { const s = a.spin; if (!s || !s.pick) return ''; const pool = AU_SCEN.slice(1).filter(id => { const [x, y] = auScenRange(id); return n >= x && n <= y; }); rlSet(`t:${TB.code}:${s.at}`, pool, s.pick, s.at, 6200); return `<div class="au-spin">${rlReelHTML()}</div>`; }
