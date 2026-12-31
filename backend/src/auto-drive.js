/* v91: the host that is not a person. Pure logic, no database: takes a game (the same object the host's phone keeps), the time and the players'
   answers, and moves the game by its own clock. The rules are the app's engine (auto-engine.gen.js); here is only what a human host does —
   whose turn it is, how long to wait, what to do when somebody is silent.
   A game stands in one «moment» (g.auto.m): { key, kind, at, min, until }. A moment ends when everybody asked has answered (not before min) or at until.
   Night: everybody acts at the same time — the answers are kept and then applied in the engine's order, so nobody sees whose turn it is
   and a night takes under a minute. */
import { makeEngine } from './auto-engine.gen.js';

let X = null; export const engine = () => X || (X = makeEngine());

export const MODES = { role: { min: 7, max: 12 }, classic: { min: 10, max: 10 } };
export const SEC = { deal: 20, meet: 25, night: 50, nightMin: 12, blocked: 0, morning: 14, best: 25, last: 30, talkBase: 60, talkEach: 8, talkMax: 150, talkMin: 15, speech: 45, defence: 25, vote: 40, verdict: 7, lift: 25, roulette: 15, trig: 25, result: 12, revoteGap: 0 };
const MISS_OUT = 3, GONE_MS = 60000; // three silent turns in a row and not at the table for a minute → out
const EVERYONE_GONE_MS = 180000;

const tgIds = g => Object.keys(g.tg.map).map(Number);
const seatOfTg = (g, id) => Number(g.tg.map[id]) || 0;
const playerOf = (g, id) => g.players.find(p => p.seat === seatOfTg(g, id)) || null;
const tgOf = (g, p) => X.seatTg(g, p.seat);

/* v93: { id: { min, max } } of every line-up for 7–12 players; the roulette takes a free one that fits the number at the table */
let SC = null; export const scens = () => { if (!SC) { engine(); SC = {}; for (let n = MODES.role.min; n <= MODES.role.max; n++) for (const s of X.autoScens(n)) { const o = SC[s.id] = SC[s.id] || { min: n, max: n }; o.max = n; } } return SC; };
export const spinFor = (n, not) => { const l = Object.keys(scens()).filter(id => !id.startsWith('p_') && n >= SC[id].min && n <= SC[id].max), f = l.filter(id => id !== not); return (f.length ? f : l)[Math.floor(Math.random() * (f.length || l.length))]; };
export function createGame({ code, mode, lang, players, now, scen }) { // players: [{ tgId, name }] in seat order
  engine(); X.setLang(lang); const n = players.length; const classic = mode === 'classic';
  const sc = classic ? null : X.autoScens(n).find(s => s.id === scen) || X.autoScens(n)[0]; const comp = classic ? X.CLASSIC.comp.slice() : sc.comp;
  const g = X.newGame(n, comp, players.map(p => p.name), {}, [], classic ? Object.assign({}, X.CLASSIC.mods || {}, { classic: true }) : sc.mods);
  g.online = true; g.openRoles = !classic; g.createdAt = now; g.tg = { code, map: {} }; players.forEach((p, i) => { g.tg.map[p.tgId] = i + 1; });
  g.auto = { lang, scen: sc ? sc.id : '', m: null, ans: {}, next: {}, miss: {}, since: 0, seq: 0, last: now };
  enter(g, 'deal', now, SEC.deal); return g;
}

function enter(g, kind, t, sec, min = 0, extra = {}) { g.auto.seq += 1; g.auto.m = Object.assign({ key: `m${g.auto.seq}`, kind, at: t, min: t + min * 1000, until: t + sec * 1000 }, extra); g.auto.next = {}; }

/* ---------- night: everybody's prompts at once ---------- */
function nightAsks(g) { // { tgId: [ask, …] } in the order of the steps
  const out = {}; const keep = g.stepIdx;
  g.steps.forEach((step, i) => { if (step.type !== 'act') return; g.stepIdx = i; const asks = X.buildAsks(g);
    for (const id of Object.keys(asks)) { const a = asks[id]; const mine = g.auto.ans[a.key + ':' + id]; if (mine && a.kind !== 'propose') { a.done = true; a.picked = mine.pick || []; } (out[id] = out[id] || []).push(a); } });
  g.stepIdx = keep; return out;
}
/* the family's shot when its shooter is silent: what most of the family proposed */
function familyChoice(g, step, key) {
  const props = X.onlState(g).proposals[key] || {}; const cnt = {}; Object.values(props).forEach(s => { cnt[s] = (cnt[s] || 0) + 1; });
  const okSeats = new Set(X.stepTargets(g, step).filter(x => x.ok).map(x => x.p.seat));
  const list = Object.keys(cnt).map(Number).filter(s => okSeats.has(s)).sort((a, b) => cnt[b] - cnt[a] || a - b);
  return list.length >= step.targets ? list.slice(0, step.targets) : null;
}
function applyNight(g) {
  const S = X.S; S.game = g;
  for (let i = 0; i < g.steps.length; i++) {
    g.stepIdx = i; const step = g.steps[i]; if (step.type !== 'act') continue; const actor = X.P(g, step.actorId); const id = actor ? tgOf(g, actor) : null;
    const key = `${X.phaseTag(g)}:s${i}:${step.id}`; let a = id ? g.auto.ans[key + ':' + id] : null;
    const blocked = !actor || !actor.alive || step.disabled || !!X.stolenFrom(g, step.actorId) || g.actions.some(x => (x.ability === 'block' || x.ability === 'jail') && x.targets[0] === step.actorId);
    if (step.ability === 'shoot' && step.members && !a) { const pick = familyChoice(g, step, key); if (pick) a = { pick }; }
    if (blocked) { if (a && !a.skip && id) (X.onlState(g).results[id] = X.onlState(g).results[id] || []).push({ night: g.night, kind: 'text', text: X.blockedText() }); X.logSkip(g, step); continue; }
    let done = false; if (a && !a.skip && id) { try { done = X.applyTableAction({ tgId: id, key, payload: { pick: a.pick, mode: a.mode } }); } catch (e) { done = false; } }
    if (!done) X.logSkip(g, step);
  }
  g.stepIdx = g.steps.length; g.auto.ans = {};
}

/* ---------- what each player is asked now ---------- */
function voteAsks(g) { // role game, first round: any living player may be voted for — the vote itself puts him on the ballot
  const b = g.ballot, out = {}; const free = !X.isClassic(g) && (b.round || 1) === 1;
  X.alive(g).filter(v => X.canVoteNow(g, v.id)).forEach(v => { const id = tgOf(g, v); if (!id) return;
    const list = X.alive(g).filter(c => c.id !== v.id && X.voteAllowed(g, v.id, c.id) && (free ? X.canNominate(g, c.id) : b.candidates.includes(c.id))); if (!list.length) return;
    out[id] = { key: `${X.phaseTag(g)}:vote:r${b.round || 1}`, kind: 'vote', need: 1, targets: list.map(c => ({ seat: c.seat, ok: true })), done: !!b.votes[v.id] || !!g.auto.ans['abst:' + v.id], picked: b.votes[v.id] ? [X.P(g, b.votes[v.id]).seat] : null, round: b.round || 1 }; });
  return out;
}
const judgeOf = g => X.alive(g).find(p => p.roleId === 'judge' && !p.judgeUsed && !X.dayAbilityBlocked(g, p.id) && !X.foulMuted(p)) || null;
export function asksOf(g) {
  engine(); const m = g.auto.m; if (!m || g.winner || !g.dealt) return {};
  if (m.kind === 'night') { const all = nightAsks(g), out = {}; for (const id of Object.keys(all)) out[id] = all[id].find(a => !a.done && !a.blocked) || all[id][all[id].length - 1]; return out; }
  if (g.phase !== 'day') return {};
  if (m.kind === 'vote') return voteAsks(g);
  if (m.kind === 'verdict') { const j = judgeOf(g), id = j && tgOf(g, j); return id ? { [id]: { key: `${X.phaseTag(g)}:judge:${m.key}`, kind: 'judge', done: g.auto.ans.judge !== undefined, seat: X.P(g, m.id).seat } } : {}; }
  if (['best', 'speech', 'lift', 'roulette', 'trig'].includes(m.kind)) return X.buildAsks(g);
  return {};
}

/* ---------- one answer ---------- */
function answer(g, a, t) {
  const id = Number(a.tgId), p = playerOf(g, id); if (!p) return false; const m = g.auto.m, key = String(a.key), pl = a.payload || {}; if (!m) return false;
  if (key === `auto:next:${m.key}`) { // «go on»: the discussion ends when two thirds of the living want to; the speaker ends his own minute
    if (m.kind === 'speech' || m.kind === 'defence' || m.kind === 'last') { if (p.seat !== m.seat) return false; m.until = t; g.auto.miss[id] = 0; return true; }
    if (!p.alive || !['talk', 'morning', 'deal', 'meet'].includes(m.kind)) return false; g.auto.next[id] = 1; g.auto.miss[id] = 0; return true;
  }
  if (m.kind === 'night') {
    const ask = (nightAsks(g)[id] || []).find(x => x.key === key); if (!ask || ask.blocked) return false;
    const pick = (Array.isArray(pl.pick) ? pl.pick : []).map(Number).filter(Boolean); g.auto.miss[id] = 0;
    if (ask.kind === 'propose') { if (pick.length !== 1 || !ask.targets.some(x => x.seat === pick[0] && x.ok)) return false; const pr = X.onlState(g).proposals; (pr[key] = pr[key] || {})[id] = pick[0]; return true; }
    if (ask.done) return false; if (pl.skip) { g.auto.ans[key + ':' + id] = { skip: true, pick: [] }; return true; }
    const mode = ask.modes ? (ask.modes.includes(pl.mode) ? pl.mode : ask.modes[0]) : undefined; const need = ask.targetsByMode ? ask.targetsByMode[mode] : ask.need;
    if (pick.length !== need || new Set(pick).size !== pick.length || pick.some(s => !ask.targets.some(x => x.seat === s && x.ok))) return false;
    if (ask.ban && ask.ban.length === 2 && pick.length === 2 && pick.every(s => ask.ban.includes(s))) return false;
    g.auto.ans[key + ':' + id] = { pick, mode }; return true;
  }
  const ask = asksOf(g)[id]; if (!ask || ask.key !== key) return false; g.auto.miss[id] = 0;
  if (ask.kind === 'judge') { if (ask.done) return false; g.auto.ans.judge = !!pl.veto; return true; }
  if (ask.kind === 'vote') {
    if (pl.skip) { const b = g.ballot; if (b.votes[p.id]) X.castVote(g, p.id, b.votes[p.id]); g.auto.ans['abst:' + p.id] = 1; return true; }
    const c = g.players.find(x => x.seat === Number((pl.pick || [])[0])); if (!c || !ask.targets.some(x => x.seat === c.seat)) return false;
    delete g.auto.ans['abst:' + p.id]; if (g.ballot.votes[p.id] === c.id) return false; return X.castVote(g, p.id, c.id);
  }
  X.S.game = g; return !!X.applyTableAction({ tgId: id, key, payload: pl });
}

/* ---------- is the moment over? ---------- */
function complete(g) {
  const m = g.auto.m;
  if (m.kind === 'night') { const all = nightAsks(g); return Object.values(all).every(l => l.every(a => a.done || a.blocked)); }
  if (['talk', 'morning', 'deal', 'meet'].includes(m.kind)) return nextState(g).n >= nextState(g).need;
  if (m.kind === 'speech') return false; // his minute: ends by the clock or by his own button
  if (['vote', 'lift', 'best', 'trig', 'roulette'].includes(m.kind)) { if (m.kind === 'best' && g.bestMove) return true; if (m.kind === 'trig' && !(g.pendingTriggers || []).length) return true; const l = Object.values(asksOf(g)); return m.kind === 'vote' || m.kind === 'lift' ? l.every(a => a.done) : !l.length || l.every(a => a.done); }
  return false;
}
export function nextState(g) { const al = X.alive(g).filter(p => tgOf(g, p)); return { n: al.filter(p => g.auto.next[tgOf(g, p)]).length, need: Math.max(1, Math.ceil(al.length * 2 / 3)) }; }

/* who was asked and said nothing (counted once per moment) */
function countSilent(g) { if (!['night', 'vote', 'lift'].includes(g.auto.m.kind)) return; const all = g.auto.m.kind === 'night' ? nightAsks(g) : Object.fromEntries(Object.entries(asksOf(g)).map(([id, a]) => [id, [a]])); for (const id of Object.keys(all)) if (all[id].some(a => !a.done && !a.blocked)) g.auto.miss[id] = (g.auto.miss[id] || 0) + 1; }

/* ---------- the end of a moment → the next one ---------- */
const rnd = n => Math.floor(Math.random() * n);
function finish(g, w, t) { X.S.game = g; g.endedAt = t; X.finishGame(g, w); g.auto.m = null; }
function toNight(g, t) { X.startNight(g); g.auto.ans = {}; enter(g, 'night', t, SEC.night, SEC.nightMin); }
function toTalk(g, t) {
  const w = X.checkWin(g); if (w) return finish(g, w, t); X.lastWordsClear(g);
  if (X.isClassic(g)) { g.dayStage = 'speeches'; g.speechIdx = 0; return toSpeech(g, t); }
  g.dayStage = 'balagan'; enter(g, 'talk', t, Math.min(SEC.talkMax, SEC.talkBase + SEC.talkEach * X.alive(g).length), SEC.talkMin);
}
function toSpeech(g, t) { // classic: minutes one by one with a nomination each
  const order = X.speakOrder(g); while (g.speechIdx < order.length && X.foulMuted(order[g.speechIdx])) g.speechIdx += 1;
  const p = order[g.speechIdx]; if (!p) return toVote(g, t); enter(g, 'speech', t, SEC.speech, 0, { seat: p.seat });
}
function toVote(g, t) {
  g.dayStage = 'vote'; Object.keys(g.auto.ans).forEach(k => { if (k.startsWith('abst:')) delete g.auto.ans[k]; });
  if (X.isClassic(g)) { const o = X.voteOutcome(g); if (o.kind === 'empty' || o.kind === 'skip1') { X.finishVote(g, null); return toResult(g, t); } }
  enter(g, 'vote', t, SEC.vote, 5);
}
function closeVote(g, t) {
  if (X.isClassic(g)) { const r = X.resolveVoteAuto(g); if (r === 'tie') return toDefence(g, t); if (r === 'lift') return enter(g, 'lift', t, SEC.lift, 3); if (r !== 'done') X.finishVote(g, null); return toResult(g, t); }
  const o = X.voteOutcome(g), again = (g.ballot.round || 1) > 1;
  if (o.kind === 'leader') { delete g.auto.ans.judge; return enter(g, 'verdict', t, SEC.verdict, SEC.verdict, { id: o.id }); } // the same short pause for every table: a living Judge may cancel the vote
  if (o.kind === 'tie' && !again) { X.startTiebreak(g); return toDefence(g, t); }
  if (again) { X.startRoulette(g); return enter(g, 'roulette', t, SEC.roulette); }
  X.finishVote(g, null); toResult(g, t);
}
function toDefence(g, t) { const ids = g.ballot.tiedIds || []; while (g.speechIdx < ids.length && (!X.P(g, ids[g.speechIdx]).alive || X.foulMuted(X.P(g, ids[g.speechIdx])))) g.speechIdx += 1; const p = ids[g.speechIdx] && X.P(g, ids[g.speechIdx]); if (!p) { X.startRevote(g); return enter(g, 'vote', t, SEC.vote, 5); } enter(g, 'defence', t, SEC.defence, 0, { seat: p.seat }); }
function toResult(g, t) { g.dayStage = 'result'; if ((g.pendingTriggers || []).length) return enter(g, 'trig', t, SEC.trig); enter(g, 'result', t, SEC.result); }
function lastWords(g, t, then) { const lw = X.lastWordsNow(g); if (!lw) return false; enter(g, 'last', t, SEC.last, 0, { seat: lw.p.seat, then }); return true; }

function advance(g, t) {
  const m = g.auto.m; countSilent(g); X.S.game = g;
  switch (m.kind) {
    case 'deal': g.dealt = true; X.startNight0(g); return enter(g, 'meet', t, SEC.meet, 5);
    case 'meet': if (X.isClassic(g)) { g.day0FirstSeat = 0; X.startDay(g); return toSpeech(g, t); } return toNight(g, t); // no introductions at an automatic table: the first talk is after the first night
    case 'night': { applyNight(g); X.resolveNight(g); X.startDay(g); return enter(g, 'morning', t, SEC.morning, 5); }
    case 'morning': {
      const w = X.checkWin(g); if (w) return finish(g, w, t);
      if (X.isClassic(g) && Object.values(X.buildAsks(g)).some(a => a.kind === 'bestmove')) return enter(g, 'best', t, SEC.best);
      return lastWords(g, t, 'talk') || toTalk(g, t);
    }
    case 'best': if (!g.bestMove) X.recordBestMove(g, g.nightResult.removed[0].id, []); return lastWords(g, t, 'talk') || toTalk(g, t);
    case 'last': X.lastWordsNext(g); return lastWords(g, t, m.then) || (m.then === 'talk' ? toTalk(g, t) : afterDay(g, t));
    case 'talk': g.speechIdx = 0; return toVote(g, t);
    case 'speech': g.speechIdx += 1; return toSpeech(g, t);
    case 'vote': return closeVote(g, t);
    case 'verdict': { const j = judgeOf(g); if (g.auto.ans.judge && j) X.useJudge(g, j.id); else X.finishVote(g, m.id); delete g.auto.ans.judge; return toResult(g, t); }
    case 'defence': g.speechIdx += 1; return toDefence(g, t);
    case 'lift': X.finishLiftAll(g); return toResult(g, t);
    case 'roulette': {
      if (g.ballot.roulette && !g.ballot.roulette.hitId) { if (g.auto.rouTurn === g.ballot.roulette.turn || g.auto.rouTurn === undefined) { const free = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(n => !g.ballot.roulette.guesses.some(x => x.n === n)); X.rouletteGuess(g, free[rnd(free.length)]); } }
      return afterRoulette(g, t);
    }
    case 'trig': { const tr = g.pendingTriggers[0]; if (tr && !(tr.night && X.skipTrigger(g, tr))) { const al = X.alive(g); if (al.length) X.applyTrigger(g, tr, al[rnd(al.length)].id); else g.pendingTriggers.shift(); } return toResult(g, t); }
    case 'result': { const w = X.checkWin(g); if (w) return finish(g, w, t); return lastWords(g, t, 'night') || afterDay(g, t); }
  }
}
function afterRoulette(g, t) { delete g.auto.rouTurn; if (g.dayStage === 'result' || !g.ballot.roulette || g.ballot.roulette.hitId) return toResult(g, t); g.auto.rouTurn = g.ballot.roulette.turn; enter(g, 'roulette', t, SEC.roulette); }
function afterDay(g, t) { const w = X.checkWin(g); if (w) return finish(g, w, t); toNight(g, t); }

/* a player who left or fell silent goes out the way four fouls do: no last words, no triggers */
function removeGone(g, t, ctx) {
  let any = false;
  for (const id of tgIds(g)) { const p = playerOf(g, id); if (!p || !p.alive) continue; const left = ctx.members && !ctx.members.has(id); const away = t - (ctx.seen.get(id) || 0) > GONE_MS;
    if (!left && !((g.auto.miss[id] || 0) >= MISS_OUT && away)) continue;
    X.setFouls(g, p.id, 4); (g.auto.gone = g.auto.gone || []).push(p.seat); any = true; }
  if (any && g.dealt) { const w = X.checkWin(g); if (w) { finish(g, w, t); return true; } const m = g.auto.m; if (m && m.seat && ['speech', 'defence'].includes(m.kind)) { const p = g.players.find(x => x.seat === m.seat); if (p && !p.alive) { g.speechIdx -= 1; m.until = t; } } // disqualify() has already moved the queue
    if (m && m.kind === 'verdict' && !X.P(g, m.id).alive) { X.finishVote(g, null); toResult(g, t); }
    if (m && m.kind === 'roulette' && g.ballot.roulette && !g.ballot.roulette.order.length) { X.finishVote(g, null); toResult(g, t); } }
  return any;
}

/* ctx: { actions: [{ id, tgId, key, payload }], seen: Map(tgId → ms), members: Set(tgId) } → { changed, over, due } */
export function tick(g, t, ctx) {
  engine(); X.setLang(g.auto.lang || 'ru'); let changed = false; if (g.winner) return { changed, over: true, due: 0 };
  for (const a of ctx.actions || []) { g.auto.since = Math.max(g.auto.since, a.id); const rt = g.ballot && g.ballot.roulette ? g.ballot.roulette.turn : null; let r = false; try { r = answer(g, a, t); } catch (e) { r = false; }
    if (r) { changed = true; if (g.auto.m && g.auto.m.kind === 'roulette' && g.ballot.roulette && (g.dayStage === 'result' || g.ballot.roulette.turn !== rt)) afterRoulette(g, t); } }
  const lastSeen = Math.max(0, ...tgIds(g).map(id => ctx.seen.get(id) || 0)); if (t - lastSeen > EVERYONE_GONE_MS) { g.aborted = true; return { changed: true, over: true, aborted: true, due: 0 }; }
  if (removeGone(g, t, ctx)) changed = true;
  for (let i = 0; i < 40 && !g.winner; i++) { const m = g.auto.m; if (!m) break; const c = complete(g); if (!(t >= m.until || (c && t >= m.min))) break; advance(g, t); changed = true; }
  if (g.winner) return { changed: true, over: true, due: 0 };
  const m = g.auto.m; return { changed, over: false, due: complete(g) ? Math.min(m.until, m.min) : m.until };
}

/* ---------- what everybody and each one sees ---------- */
export function view(g, t) {
  engine(); X.setLang(g.auto.lang || 'ru'); X.S.game = g; const asks = asksOf(g), m = g.auto.m;
  const pub = X.tablePub(g), priv = X.tablePriv(g); pub.auto = { on: true, scen: g.auto.scen || '' };
  if (g.winner || !m) return { pub, priv };
  pub.timer = { key: m.key, total: Math.round((m.until - m.at) / 1000), left: Math.max(0, Math.ceil((m.until - t) / 1000)), running: true, at: t };
  pub.auto = Object.assign({ on: true, scen: g.auto.scen || '', key: m.key, kind: m.kind }, m.seat ? { seat: m.seat } : {}, ['talk', 'morning', 'deal', 'meet'].includes(m.kind) ? nextState(g) : {});
  if (m.kind === 'verdict') pub.auto.target = X.P(g, m.id).seat;
  if (g.auto.gone && g.auto.gone.length) pub.auto.gone = g.auto.gone.slice(-3);
  if (g.phase === 'night' || g.phase === 'night0') { pub.step = { i: 0, n: 1, roleId: null, type: 'act' }; pub.waiting = []; pub.chat = false; } // nobody learns who acts tonight
  else if (m.kind === 'vote' || m.kind === 'lift') pub.waiting = Object.entries(asks).filter(([, a]) => !a.done).map(([id]) => seatOfTg(g, id)).sort((a, b) => a - b);
  else pub.waiting = [];
  if (m.kind === 'morning' || m.kind === 'talk') pub.chat = 'all'; else if (m.kind === 'speech' || m.kind === 'defence') { pub.chat = 'speaker'; pub.chatSeat = m.seat; } else if (m.kind === 'last') { pub.chat = 'last'; pub.lastSeat = m.seat; } else pub.chat = false;
  if (m.kind !== 'last') { delete pub.lastWord; delete pub.lastSeat; }
  for (const id of Object.keys(priv)) { priv[id].ask = asks[id] || null; if (g.auto.next[id]) priv[id].next = true; }
  return { pub, priv };
}
export const payloadOf = g => { X.S.game = g; return X.resultPayload(g, g.winner); };
