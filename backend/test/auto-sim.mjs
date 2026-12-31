/* v91: whole games led by the program: players answer at random, stay silent or leave — every game must end, with no stuck moments */
import { createGame, tick, view, MODES, engine } from '../src/auto-drive.js';
export function playOne({ mode, n, lang = 'ru', silent = 0, leave = 0, seed, scen }) {
  let t = 1e12; const players = Array.from({ length: n }, (_, i) => ({ tgId: 100 + i, name: 'P' + (i + 1) })); const g0 = createGame({ code: 'TEST01', mode, lang, players, now: t, scen });
  let g = JSON.parse(JSON.stringify(g0)); let id = 0, steps = 0; const start = t; const kinds = new Set(); const members = new Set(players.map(p => p.tgId)); const mute = new Set(players.slice(0, silent).map(p => p.tgId)); const seen = new Map();
  while (steps++ < 4000) {
    t += 1500; players.forEach(p => { if (!mute.has(p.tgId)) seen.set(p.tgId, t); });
    if (leave && steps === 60) members.delete(players[n - 1].tgId);
    const v = view(g, t); if (g.auto.m) kinds.add(g.auto.m.kind); const actions = [];
    for (const p of players) { if (mute.has(p.tgId) || !members.has(p.tgId)) continue; const me = v.priv[p.tgId]; if (!me) continue; const a = me.ask;
      if (a && !a.done && !a.blocked && Math.random() < .5) { const ok = (a.targets || []).filter(x => x.ok).map(x => x.seat).sort(() => Math.random() - .5); let payload;
        if (a.kind === 'lift') payload = { yes: Math.random() < .5 }; else if (a.kind === 'judge') payload = { veto: Math.random() < .3 }; else if (a.kind === 'roulette') payload = { n: [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(x => !a.used.includes(x))[0] };
        else { const mode = a.modes ? a.modes[Math.floor(Math.random() * a.modes.length)] : undefined; const need = a.kind === 'bestmove' ? 2 : a.targetsByMode ? a.targetsByMode[mode] : a.need; payload = Math.random() < .1 ? { skip: true } : { pick: ok.slice(0, need), mode }; }
        actions.push({ id: ++id, tgId: p.tgId, key: a.key, payload }); }
      if (v.pub.auto.key && Math.random() < .15) actions.push({ id: ++id, tgId: p.tgId, key: 'auto:next:' + v.pub.auto.key, payload: {} }); }
    const r = tick(g, t, { actions, seen, members }); g = JSON.parse(JSON.stringify(g)); if (r.over) return { ok: true, g, min: (t - start) / 60000, kinds, aborted: !!r.aborted, steps };
    if (g.auto.m && t > g.auto.m.until + 3000) return { ok: false, why: 'stuck in ' + g.auto.m.kind, g };
  }
  return { ok: false, why: 'too long', g };
}
if (process.argv[1] && process.argv[1].endsWith('auto-sim.mjs')) {
  const err = console.error; const all = new Set(); const N = Number(process.argv[2]) || 60; let bad = 0; const stat = {};
  for (const [mode, m] of Object.entries(MODES)) for (let n = m.min; n <= m.max; n++) for (let i = 0; i < N; i++) {
    let r; try { r = playOne({ mode, n, silent: i % 5 === 0 ? 2 : 0, leave: i % 7 === 0 ? 1 : 0, lang: ['ru', 'uk', 'en', 'pl', 'hy'][i % 5] }); } catch (e) { r = { ok: false, why: e.stack }; }
    if (!r.ok) { bad++; if (bad < 6) err(mode, n, r.why); continue; } r.kinds.forEach(k => all.add(k)); const s = stat[mode + n] = stat[mode + n] || { games: 0, min: 0, city: 0 }; s.games++; s.min += r.min; if (r.g.winner && r.g.winner.side === 'city') s.city++; }
  for (const k of Object.keys(stat)) console.log(k, 'games', stat[k].games, 'avg min', (stat[k].min / stat[k].games).toFixed(1), 'city', Math.round(100 * stat[k].city / stat[k].games) + '%');
  console.log('moments seen:', [...all].sort().join(' ')); console.log(bad ? bad + ' FAILED' : 'ALL OK'); process.exit(bad ? 1 : 0);
}
