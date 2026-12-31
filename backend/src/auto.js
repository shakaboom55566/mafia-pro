/* v91: tables without a host — people gather, everybody presses «Ready», the game deals the cards and runs itself.
   The host of such a table is not a user: lobbies.host_id is a negative number of its own for every table (isAuto).
   There is no permanent process in a worker: a table moves when somebody at it polls /api/table/state (every 1.5 s), answers, or once a minute
   by the cron. auto_games keeps the whole game (state), when it has to move next (due), and a short lock, so that one of the polls does the work. */
import { MODES, scens, spinFor, createGame, tick, view, payloadOf } from './auto-drive.js';

export const isAuto = hostId => Number(hostId) < 0;
const START_MS = 5000, SPIN_MS = 9000, WAIT_MS = 60000, READY_AWAY_SEC = 45, UNSEAT_SEC = 600, LOCK_MS = 8000;
const parse = (x, f) => { try { return x ? JSON.parse(x) : f; } catch (e) { return f; } };

/* deps: helpers of index.js — passed in, so this file imports nothing back */
export function makeAuto(D) {
  const { json, auth, now, pickLang, randomCode, lobbyPlayers, setLobbyOpts, setLobbyLang, seatPlayer, tableOf, recordResult, ownedFor, isAdmin, announceTable, postResult, tableButton, voiceOpen, t: T, bg } = D;
  const row = (env, code) => env.DB.prepare('SELECT * FROM auto_games WHERE code = ?1').bind(code).first();
  /* v93: the line-up of a gathering table: 'roulette' (drawn at the countdown, kept in pick) or one of scens() */
  const scenRow = async (env, code) => (await env.DB.prepare('SELECT scen, pick FROM auto_scen WHERE code = ?1').bind(code).first()) || { scen: 'std', pick: null };
  const seenMap = async (env, code) => new Map(((await env.DB.prepare('SELECT tg_id, seen_at FROM table_seen WHERE code = ?1').bind(code).all()).results || []).map(r => [r.tg_id, r.seen_at * 1000]));

  async function writeTable(env, code, hostId, pub, priv) { // a new version only when something changed
    const a = JSON.stringify(pub), b = JSON.stringify(priv); const cut = s => s.replace(/"left":\d+,"running":true,"at":\d+/, '');
    const cur = await env.DB.prepare('SELECT version, pub, priv FROM table_state WHERE code = ?1').bind(code).first(); if (cur && cut(cur.pub) === cut(a) && cur.priv === b) return false;
    await env.DB.prepare('INSERT INTO table_state (code, host_id, version, pub, priv, updated_at) VALUES (?1, ?2, 1, ?3, ?4, ?5) ON CONFLICT(code) DO UPDATE SET version = version + 1, pub = ?3, priv = ?4, updated_at = ?5').bind(code, hostId, a, b, now()).run(); return true;
  }

  async function create(env, bot, user, mode, lang, scen) {
    let code = randomCode(); for (let i = 0; i < 5; i++) { if (!(await env.DB.prepare('SELECT 1 FROM lobbies WHERE code = ?1').bind(code).first())) break; code = randomCode(); }
    const r = new Uint32Array(2); crypto.getRandomValues(r); const hostId = -(1e6 + (r[0] % 0xfffff) * 4096 + (r[1] % 4096)); const m = mode === 'role' && scens()[scen] || MODES[mode];
    await env.DB.batch([
      env.DB.prepare("INSERT INTO lobbies (code, host_id, status, created_at) VALUES (?1, ?2, 'open', ?3)").bind(code, hostId, now()),
      env.DB.prepare("INSERT INTO auto_games (code, mode, min_n, max_n, lang, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'lobby', ?6, ?6)").bind(code, mode, m.min, m.max, lang, now()),
      env.DB.prepare('INSERT OR REPLACE INTO auto_scen (code, scen) VALUES (?1, ?2)').bind(code, mode === 'role' ? scen : 'classic')
    ]);
    await setLobbyOpts(env, code, { online: true, hostPlays: false }); await setLobbyLang(env, code, user.id, lang, true); return { code, host_id: hostId };
  }

  /* the line-up asked for: an unknown one — the roulette; a bought one only for its owner */
  async function askedScen(env, id, x) { x = String(x || ''); if (!Object.prototype.hasOwnProperty.call(scens(), x)) return 'roulette'; if (!x.startsWith('p_') || isAdmin(env, id)) return x; const o = await ownedFor(env, id); return o.allUntil > Date.now() || o.scenarios.includes(x.slice(2)) ? x : null; }
  /* POST /api/auto/quick { mode, fresh, lang } — sit down at a gathering table of this kind, or open a new one */
  async function apiQuick(env, bot, body) {
    const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
    const mode = body.mode === 'classic' ? 'classic' : 'role'; const lang = pickLang(typeof body.lang === 'string' ? body.lang : v.user.language_code);
    const scen = mode === 'role' ? await askedScen(env, v.user.id, body.scen) : 'classic'; if (!scen) return json({ ok: false, error: 'not_owned' }, 402);
    const at = await tableOf(env, v.user.id);
    if (at) { const g = await row(env, at.code); if (!g || g.status !== 'lobby' || (g.mode === mode && !body.fresh && (scen === 'roulette' || scen === 'classic' || (await scenRow(env, at.code)).scen === scen))) return json({ ok: true, code: at.code, already: true, auto: !!g }); // one table at a time: a running or somebody's table is not left silently
      await env.DB.batch([env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(at.code, v.user.id), env.DB.prepare('DELETE FROM auto_ready WHERE code = ?1 AND tg_id = ?2').bind(at.code, v.user.id)]); await syncLobby(env, bot, at.code); }
    let found = null, prev = null; const after = String(body.after || '').toUpperCase();
    if (/^[A-Z0-9]{4,8}$/.test(after)) { // «Play again» after a game: those who played it gather at one table
      prev = await row(env, after); const pr = prev && prev.status === 'done' ? parse(((await env.DB.prepare('SELECT priv FROM table_state WHERE code = ?1').bind(after).first()) || {}).priv, {}) : {}; if (!pr[v.user.id]) prev = null;
      if (prev && prev.next_code) { const nx = await row(env, prev.next_code); if (nx && nx.status === 'lobby' && !(await isFull(env, nx.code))) found = { code: nx.code }; }
    }
    if (!found && !body.fresh && !(prev && prev.private)) { const list = (await env.DB.prepare("SELECT a.code, a.lang, a.max_n, (SELECT scen FROM auto_scen s WHERE s.code = a.code) AS scen, l.host_id, (SELECT COUNT(*) FROM lobby_players p WHERE p.code = a.code) AS n FROM auto_games a JOIN lobbies l ON l.code = a.code WHERE a.status = 'lobby' AND l.status = 'open' AND a.mode = ?1 AND a.start_at = 0 AND a.private = 0 AND a.created_at > ?2 LIMIT 50").bind(mode, now() - 8 * 3600).all()).results || [];
      found = list.filter(x => x.n > 0 && x.n < x.max_n && (scen === 'roulette' || scen === 'classic' || x.scen === scen)).sort((a, b) => (b.lang === lang) - (a.lang === lang) || b.n - a.n)[0] || null; }
    let lobby = found; const priv = !!body.fresh || !!(prev && prev.private); if (!lobby) { lobby = await create(env, bot, v.user, mode, lang, scen); if (priv) await env.DB.prepare('UPDATE auto_games SET private = 1 WHERE code = ?1').bind(lobby.code).run(); }
    const s = await seatPlayer(env, bot, lobby.code, v.user, lang); if (s === 'full') { lobby = await create(env, bot, v.user, mode, lang, scen); await seatPlayer(env, bot, lobby.code, v.user, lang); }
    await touch(env, lobby.code, v.user.id); await syncLobby(env, bot, lobby.code); if (prev) await env.DB.prepare('UPDATE auto_games SET next_code = ?2 WHERE code = ?1').bind(after, lobby.code).run(); if (!found && !priv) bg(env, announceTable(env, bot, lobby.code, { force: true, seats: MODES[mode].max }));
    return json({ ok: true, code: lobby.code, created: !found });
  }
  const touch = (env, code, id) => env.DB.prepare('INSERT INTO table_seen (code, tg_id, seen_at) VALUES (?1, ?2, ?3) ON CONFLICT(code, tg_id) DO UPDATE SET seen_at = ?3').bind(code, id, now()).run();

  /* POST /api/auto/ready { code, ready } */
  async function apiReady(env, bot, body) {
    const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
    const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
    const g = await row(env, code); if (!g) return json({ ok: false, error: 'not_found' }, 404); if (g.status !== 'lobby') return json({ ok: false, error: 'started' }, 409);
    if (!(await env.DB.prepare('SELECT 1 FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).first())) return json({ ok: false, error: 'not_seated' }, 403);
    await touch(env, code, v.user.id);
    if (body.ready === false) await env.DB.prepare('DELETE FROM auto_ready WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).run(); else await env.DB.prepare('INSERT OR IGNORE INTO auto_ready (code, tg_id, at) VALUES (?1, ?2, ?3)').bind(code, v.user.id, now()).run();
    await syncLobby(env, bot, code); return json({ ok: true, ready: body.ready !== false });
  }

  /* the gathering: who is ready, the countdown, those who keep the ready ones waiting; starts the game when the time comes */
  async function syncLobby(env, bot, code) {
    const g = await row(env, code); if (!g || g.status !== 'lobby') return; const ms = Date.now(), ts = now(); const lob = await env.DB.prepare('SELECT host_id, status FROM lobbies WHERE code = ?1').bind(code).first();
    if (!lob || lob.status !== 'open') { await env.DB.prepare("UPDATE auto_games SET status = 'done' WHERE code = ?1").bind(code).run(); return; }
    let players = await lobbyPlayers(env, code); const seen = await seenMap(env, code); const away = p => ts - Math.max((seen.get(p.tgId) || 0) / 1000, p.joinedAt);
    const drop = async (list, unseat) => { for (const p of list) { await env.DB.prepare('DELETE FROM auto_ready WHERE code = ?1 AND tg_id = ?2').bind(code, p.tgId).run(); if (unseat) await env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(code, p.tgId).run(); } };
    const gone = players.filter(p => away(p) > UNSEAT_SEC); if (gone.length) { await drop(gone, true); players = players.filter(p => !gone.includes(p)); }
    if (!players.length) { await env.DB.batch([env.DB.prepare("UPDATE auto_games SET status = 'done' WHERE code = ?1").bind(code), env.DB.prepare("UPDATE lobbies SET status = 'closed' WHERE code = ?1 AND status = 'open'").bind(code)]); bg(env, announceTable(env, bot, code, { force: true })); return; }
    if (players.length > g.max_n) { await drop(players.slice(g.max_n), true); players = players.slice(0, g.max_n); } // two people took the last seat at once
    let ready = new Set(((await env.DB.prepare('SELECT tg_id FROM auto_ready WHERE code = ?1').bind(code).all()).results || []).map(r => r.tg_id));
    const asleep = players.filter(p => ready.has(p.tgId) && away(p) > READY_AWAY_SEC); if (asleep.length) { await drop(asleep, false); asleep.forEach(p => ready.delete(p.tgId)); } // closed the app — not ready any more
    ready = new Set(players.filter(p => ready.has(p.tgId)).map(p => p.tgId));
    let wait = g.wait_from; const lag = players.filter(p => !ready.has(p.tgId)); const enough = ready.size >= g.min_n || (g.min_n === g.max_n && players.length === g.max_n && ready.size >= g.max_n / 2);
    if (lag.length && enough) { if (!wait) wait = ms; else if (ms - wait > WAIT_MS) { await drop(lag, true); players = players.filter(p => ready.has(p.tgId)); wait = 0; } } else wait = 0; // enough are ready and somebody is not for a minute: the table goes on without him
    const all = players.length >= g.min_n && players.every(p => ready.has(p.tgId)); const sc = g.mode === 'role' ? await scenRow(env, code) : { scen: 'classic' }; let pick = sc.pick || null; const spin = sc.scen === 'roulette'; const start = all ? g.start_at || ms + (spin ? SPIN_MS : START_MS) : 0;
    if (spin && all !== !!pick) { const p = all ? spinFor(players.length) : null; await env.DB.prepare(all ? 'UPDATE auto_scen SET pick = ?2 WHERE code = ?1 AND pick IS NULL' : 'UPDATE auto_scen SET pick = ?2 WHERE code = ?1').bind(code, p).run(); pick = all ? (await scenRow(env, code)).pick : null; } // two polls at once — one draw
    if (start !== g.start_at || wait !== g.wait_from || ts - g.updated_at > 20) await env.DB.prepare("UPDATE auto_games SET start_at = ?2, wait_from = ?3, updated_at = ?4 WHERE code = ?1 AND status = 'lobby'").bind(code, start, wait, ts).run();
    if (enough && lag.length && !g.nudged && (await env.DB.prepare('UPDATE auto_games SET nudged = 1 WHERE code = ?1 AND nudged = 0').bind(code).run()).meta.changes) for (const p of lag) if (away(p) > 25) { try { await bot.send(p.tgId, T(p.lang, 'autoNudge', { code }), tableButton(env, p.lang, code)); } catch (e) {} }
    if (start && ms >= start) return begin(env, bot, g, lob.host_id, players, ms, spin ? pick : sc.scen);
    const seats = []; for (let i = 0; i < g.max_n; i++) { const p = players[i]; seats.push({ seat: i + 1, name: p ? p.name : '', tgId: p ? p.tgId : null, alive: true }); }
    const pub = { v: 2, phase: 'lobby', code, n: g.max_n, mode: g.mode === 'classic' ? 'classic' : 'extended', open: g.mode !== 'classic', online: true, host: 'Mafia Pro', seats, chat: 'all', auto: { on: true, scen: sc.scen, spin: spin && start ? { pick, at: start - SPIN_MS } : null, min: g.min_n, max: g.max_n, ready: players.filter(p => ready.has(p.tgId)).map(p => p.tgId), startAt: start || 0, kickAt: wait ? wait + WAIT_MS : 0 } };
    const priv = {}; players.forEach((p, i) => { priv[p.tgId] = { seat: i + 1, alive: true }; }); await writeTable(env, code, lob.host_id, pub, priv);
    if (players.length >= g.min_n && !g.voice && (await env.DB.prepare('UPDATE auto_games SET voice = 1 WHERE code = ?1 AND voice = 0').bind(code).run()).meta.changes) bg(env, voiceOpen(env, bot, code, g.max_n));
  }

  async function begin(env, bot, g, hostId, players, ms, scen) {
    const won = await env.DB.prepare("UPDATE auto_games SET status = 'live', lock_until = ?2 WHERE code = ?1 AND status = 'lobby'").bind(g.code, ms + LOCK_MS).run(); if (!won.meta.changes) return; // somebody else's poll starts it
    const seated = players.map(p => ({ p, k: Math.random() })).sort((a, b) => a.k - b.k).map(x => x.p); // seats by lot
    const game = createGame({ code: g.code, mode: g.mode, lang: g.lang, players: seated, now: ms, scen }); const v = view(game, ms);
    await env.DB.prepare('UPDATE auto_games SET state = ?2, due = ?3, rev = rev + 1, lock_until = 0, updated_at = ?4 WHERE code = ?1').bind(g.code, JSON.stringify(game), game.auto.m.until, now()).run();
    await env.DB.prepare('DELETE FROM table_chat WHERE code = ?1').bind(g.code).run(); await env.DB.prepare('DELETE FROM auto_ready WHERE code = ?1').bind(g.code).run();
    await writeTable(env, g.code, hostId, v.pub, v.priv); await env.DB.prepare("UPDATE lobbies SET status = 'live' WHERE code = ?1").bind(g.code).run(); bg(env, announceTable(env, bot, g.code, { force: true, seats: seated.length }));
  }

  /* one step of a running game: only when it is due or somebody answered; the lock lets one request in */
  async function step(env, bot, code, hostId) {
    const ms = Date.now(); const lock = await env.DB.prepare("UPDATE auto_games SET lock_until = ?2, dirty = 0 WHERE code = ?1 AND status = 'live' AND lock_until < ?3 AND (due <= ?3 OR dirty = 1)").bind(code, ms + LOCK_MS, ms).run(); if (!lock.meta.changes) return;
    const g = await row(env, code); const game = parse(g && g.state, null); if (!game) return;
    const acts = ((await env.DB.prepare('SELECT id, tg_id, key, payload FROM table_actions WHERE code = ?1 AND id > ?2 ORDER BY id LIMIT 200').bind(code, game.auto.since || 0).all()).results || []).map(r => ({ id: r.id, tgId: r.tg_id, key: r.key, payload: parse(r.payload, {}) }));
    const members = new Set((await lobbyPlayers(env, code)).map(p => p.tgId)); const seen = await seenMap(env, code);
    const r = tick(game, ms, { actions: acts, seen, members }); const save = (status, state, due) => env.DB.prepare('UPDATE auto_games SET state = ?2, due = ?3, status = ?4, rev = rev + 1, lock_until = 0, updated_at = ?5 WHERE code = ?1 AND rev = ?6').bind(code, state, due, status, now(), g.rev).run();
    if (!r.over) { if ((await save('live', JSON.stringify(game), r.due)).meta.changes && (r.changed || acts.length)) { const v = view(game, ms); await writeTable(env, code, hostId, v.pub, v.priv); } return; }
    if (r.aborted) { await save('done', '', 0); await env.DB.prepare("UPDATE lobbies SET status = 'closed' WHERE code = ?1").bind(code).run(); bg(env, announceTable(env, bot, code, { force: true })); return; } // everybody has gone: no result
    if (!(await save('done', '', 0)).meta.changes) return;
    try { const d = await recordResult(env, bot, hostId, payloadOf(game), true); game.cloudRatings = d.ratings; game.streaks = d.streaks; game.cloudRankUp = d.rankUp; } catch (e) { console.error('auto result', e && e.stack || e); }
    const v = view(game, ms); await writeTable(env, code, hostId, v.pub, v.priv); await env.DB.prepare("UPDATE lobbies SET status = 'finished' WHERE code = ?1").bind(code).run();
    bg(env, postResult(env, code, v.pub)); bg(env, announceTable(env, bot, code, { force: true }));
  }
  /* called by every poll of a player at such a table */
  async function poll(env, bot, lobby) { try { if (lobby.status === 'open') await syncLobby(env, bot, lobby.code); else if (lobby.status === 'live') await step(env, bot, lobby.code, lobby.host_id); } catch (e) { console.error('auto poll', e && e.stack || e); } }
  const answered = (env, code) => env.DB.prepare("UPDATE auto_games SET dirty = 1 WHERE code = ?1 AND status = 'live'").bind(code).run();
  async function cron(env, bot) { // tables nobody looks at: finish or close them
    const rows = (await env.DB.prepare("SELECT a.code, l.host_id, l.status FROM auto_games a JOIN lobbies l ON l.code = a.code WHERE (a.status = 'live' AND a.due < ?1) OR (a.status = 'lobby' AND a.updated_at < ?2) ORDER BY a.updated_at LIMIT 6").bind(Date.now() - 20000, now() - 60).all()).results || [];
    for (const l of rows) await poll(env, bot, l); return rows.length;
  }
  const isFull = async (env, code) => { const g = await row(env, code); if (!g) return false; const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM lobby_players WHERE code = ?1').bind(code).first('n'); return g.status !== 'lobby' || n >= g.max_n; };
  return { apiQuick, apiReady, poll, answered, cron, isFull };
}
