/* ============================================================
   Mafia Pro backend — Cloudflare Worker + D1.
   - POST /webhook            Telegram updates (guarded by X-Telegram-Bot-Api-Secret-Token)
   - POST /api/me             who am I + purchases + rating (initData)
   - POST /api/invoice        create a Telegram Stars invoice link (initData, kind, id, title, description)
   - POST /api/game/result    record a finished game, update ratings of Telegram-linked players
   - POST /api/lobby          open a table: players join via t.me/<bot>?start=join_<code>
   - POST /api/lobby/status   who has joined
   - POST /api/lobby/again    v87: the finished table's players move to the host's next table, nobody re-joins (offline «same seats»)
   - POST /api/lobby/deal     send each player their card in a private message
   - POST /api/friends        my friends + my invite link (t.me/<bot>?start=friend_<code>)
   - POST /api/friends/accept accept an invite code opened inside the Mini App (?startapp=friend_<code>)
   - POST /api/friends/remove drop a friend (both directions)
   - POST /api/friends/invite DM selected friends a "join table" button for my open lobby
   - POST /api/friends/search find players by @username / name (who opened the bot)
   - POST /api/friends/request send a friend request (accepted in the bot or in the app)
   - POST /api/friends/requests incoming / outgoing requests
   - POST /api/friends/respond accept or decline a request in the app
   - POST /api/ping            presence heartbeat (online = seen in the last few minutes)
   - POST /api/profile         a player's public game profile (rating, per-role stats, recent games, worn skins)
   - POST /api/skin/equip      v56: put a card skin on / take it off (role, skin | null; the player must own it)
   - POST /api/skins           v56: the skins several players wear (ids) — the host's table shows each player's own card face
   - POST /api/skin/buy        v63: an Epic skin for emeralds (emeralds.js); /api/emeralds — the balance, the ledger, the packs
   - POST /api/admin/skins     v68 (admins): a player's skins — owned, given by admins, worn; /api/admin/skin — give (one or all) / take a gift back
   - POST /api/official        v77: official hosts (official.js): my status, the list, the rules; /apply — the application; /license — buy 30 days; /admin — approve, appoint, revoke, punish
   - POST /api/tournament      v63: the weekly tournament (tournament.js): state, standings, my table; /join — register; /admin — format, draw, hosts, close
   - POST /api/players         everyone who opened the bot: name, @username, presence, rating (paged, optional prefix filter)
   - POST /api/admin/grant|revoke|grants  full access for a player (admins only, ADMIN_IDS var)
   - POST /api/referrals       my referral link, invited / qualified counts, milestones, credits
   - POST /api/partner         partner programme: status, link, stats, earnings; /apply to join
   - POST /api/admin/partners|partner  list / approve / reject partner applications
   - POST /api/clubs, /api/club, /api/club/apply|update|join|leave|respond|invite|kick|approve|requests, /api/club/chat, /api/club/chat/send
   - POST /api/admin/clubs|club    list / approve / reject club applications
   - POST /api/table/publish   host: publish the table state (public + per-player private); cards live in the app
   - POST /api/table/state     player: public state, my private state (card, prompt), chat, invites, peers (teammates' live answers for the keys in me.peerKeys), server time
   - POST /api/table/act       player: answer a prompt (night pick, vote, roulette number …)
   - POST /api/table/actions   host: players' answers since an id; with chatSince — the table chat too (v66: the host reads the chat)
   - POST /api/table/chat/send player: table chat (open from the free discussion until the vote); the host writes at any moment
   - POST /api/table/invite/respond  accept / decline an in-app table invitation
   - POST /api/lobbies         open tables I can see (friends, club mates, invitations, my seats)
   - POST /api/table/join      sit down at an open table by code
   - POST /posts/draft         channel post draft from the "Channel posts" workflow (X-Posts-Key); admins approve it in the bot, cron publishes (posts.js)
   - POST /posts/stats         per channel post: people who came through its button, new players, played (X-Posts-Key; no personal data; growth.js)
   - GET  /social/cb/meta|tiktok  OAuth return from Facebook Login / TikTok Login (state minted by /social in the bot; social.js)
   - POST /social/creds|report|stats  the "Social" workflow: tokens for one run, what it published, visits from the profile links (X-Social-Key)
   - POST /api/click          the ad landing page (mafiapro.app/uk/dnipro/): a token for the bot link start=fb_<src>_<token> (ads.js)
   - POST /ads/creds|stats    the "Ads" workflow: switches (pause, notices) and per-ad numbers: visits → bot → new players → played (X-Ads-Key)
   - POST /api/lobby/discord   host: Discord voice room of an online table on / off / resize (seats + 1)
   - POST /api/lobby/voice-confirm  host: everyone is on voice → the deal opens
   - POST /api/table/voice     player: "I'm on voice"
   - GET  /api/leaderboard    top ratings (public; cached, rebuilt every 10 minutes)
   - POST /api/leaderboard/country  the rating of one country + the list of countries with players (signed; cached 10 minutes) — v83
   - POST /api/leaderboard/city     the rating of one city + the list of cities with players, names in the asker's language (signed; same cache) — v85
   - GET  /                   health
   ============================================================ */
import { Bot, verifyInitData, checkInitData, esc } from './tg.js';
import { guardRequest, userGate, authForged, webhookGate, keyGate, secKey, secEvent, secAudit, stat, isLockdown, LOCKED_TEXT, cleanTableJSON, cleanStr, looksLikeXss, bannedTg, botFlood, runSecurityWatch, onSecurityCommand, onSecurityCallback, securityReport, securityAct, MAX_BODY } from './security.js';
import { onPrivacyText, onPrivacyCallback, onSupportReply, privacyHelp } from './privacy.js';
import { apiPostDraft, onPostCallback, onPostReply, listPosts, runPostsCron, postsKey } from './posts.js';
import { trackStart, trackApp, trackGameNames, runGrowthCron, onPlayersCommand, postStats } from './growth.js';
import { t, pickLang } from './texts.js';
import { onBroadcastCommand, onBroadcastCallback, runBroadcastCron } from './broadcast.js';
import { onSocialCommand, onSocialCallback, socialCallback, socialCreds, socialReport, socialStats, runSocialCron, socialKey } from './social.js';
import { apiAdClick, adStart, adsCreds, adsStats, onAdsCommand, onAdsCallback, runAdsCron, adsKey } from './ads.js';
import { LANGS, flagOf, discordReady, createVoice, setVoiceLimit, deleteVoice, limitFor, hookSend, hookLang, cardT, dcall, verifyInteraction, snowflakeTime, handleButton } from './discord.js';
import { ROLE_NAMES } from './role-names.js';
import { rankIdx, rankName, rankLabel, rankNext, hostLevel, rankRoleName, RANK_MIN, RANK_EMOJI, HOST_LEVELS, RANK_NOVICE_GAMES, seasonAt } from './ranks.js';
import { ownedSkins, equippedSkins, equippedOf, equipSkin, grantSeasonSkin, skinName, SKINS, isSkin, buySkinStmts, giftedSkins, giftSkinStmts, takeGiftedSkins, serialsOf, skinCounters, isNumbered, roomOf, isRoom, isFrame, framesOf, tableSkinOf, isTable } from './skins.js';
import { PACK, isPack, packGrant, boughtPacks, changeStmts, balanceOf, ledgerOf, emeraldsInfo, epicPrice, skinPrice, framePrice, PACKS as EM_PACKS } from './emeralds.js';
import { officialInfo, officialSet, officialList, pendingApps, applyForm, decideApp, buyLicense, appoint, revoke as revokeOfficial, punish, pardon, penaltiesList, rewardGame, estimateFor, officialsText, runOfficialCron, license as officialLicense, limits as officialLimits, OFFICIAL_RANK_K } from './official.js';
import { tournamentView, joinTournament, openTournament, drawRound, setTableHost, closeTournament, setTournament, creditGame, borrowsSkins, runTournamentCron, tournamentStatusText, currentTournament, takeTable } from './tournament.js';
import { runNewYearCron, giftOf, openGift, giftsReport, sendGiftsOnce } from './newyear.js';
import { makeChats } from './chats.js'; // v92: Telegram groups — their clubs, results as a GIF
import { makeAuto, isAuto } from './auto.js'; // v91: tables without a host — the program runs the game
import { runTableMenuCron } from './table-menu.js'; // v90: «You are at the table» on the bot's menu button
import { CITY_INFO, cityKey, cityLabel } from './cities.js'; // v85: one key per city however it is written

const VERSION = '0.1.0';
const KINDS = ['role', 'scenario', 'pack', 'emeralds'];
const ID_RE = /^[a-z][a-z0-9_]{1,31}$/;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const now = () => Math.floor(Date.now() / 1000);

function stars(env, kind) { // prices in Telegram Stars; overridable with STARS_ROLE / STARS_SCENARIO / STARS_PACK vars
  const d = { role: 100, scenario: 500, pack: 1750 };
  const v = Number(env['STARS_' + kind.toUpperCase()]); return Number.isFinite(v) && v > 0 ? Math.round(v) : d[kind];
}
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' };
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC_HEADERS, extra) });
}
/* the request body as text, at most MAX_BODY bytes (a lying or missing Content-Length cannot get more through) */
async function readBody(req) {
  const r = req.body ? req.body.getReader() : null; if (!r) return '';
  const parts = []; let size = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; size += value.byteLength; if (size > MAX_BODY) { try { r.cancel(); } catch (e) {} const e = new Error('too big'); e.tooBig = true; throw e; } parts.push(value); }
  const all = new Uint8Array(size); let o = 0; for (const p of parts) { all.set(p, o); o += p.byteLength; }
  return new TextDecoder().decode(all);
}
const withCors = (env, req, r) => { for (const [k, v] of Object.entries(corsHeaders(env, req))) r.headers.set(k, v); return r; };
const VERIFIED = new WeakMap(); // request body object → its checked initData (filled by the router; a client cannot forge a WeakMap entry)
function corsHeaders(env, req) {
  const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get('Origin') || '';
  const ok = allowed.length === 0 || allowed.includes(origin) || allowed.includes('*');
  return ok ? { 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' } : {};
}
function randomCode(n = 6) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join(''); }
function randomId(n = 16) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); }

/* ---------- users / data ---------- */
async function touchUser(env, u) {
  const ts = now();
  await env.DB.prepare(`INSERT INTO users (tg_id, username, first_name, last_name, lang, photo_url, created_at, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
    ON CONFLICT(tg_id) DO UPDATE SET username = ?2, first_name = ?3, last_name = ?4, lang = ?5, photo_url = COALESCE(?6, photo_url), seen_at = ?7`)
    .bind(u.id, u.username || null, u.first_name || null, u.last_name || null, u.language_code || null, u.photo_url || null, ts).run();
}
const ONLINE_SEC = 180; // seen within 3 minutes = online (the app pings every minute while open)
const isAdmin = (env, tgId) => String(env.ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean).includes(String(tgId));
async function grantFor(env, tgId) { const g = await env.DB.prepare('SELECT until, granted_by FROM grants WHERE tg_id = ?1 AND until > ?2').bind(tgId, now()).first(); return g ? { until: g.until } : null; }
async function ownedFor(env, tgId) {
  const rows = (await env.DB.prepare("SELECT kind, item FROM purchases WHERE tg_id = ?1 AND status IN ('paid', 'reward')").bind(tgId).all()).results || [];
  const owned = { roles: [], scenarios: [], packs: [], allUntil: 0 };
  for (const r of rows) { if (r.kind === 'skin') continue; const k = r.kind === 'role' ? 'roles' : r.kind === 'scenario' ? 'scenarios' : 'packs'; if (!owned[k].includes(r.item)) owned[k].push(r.item); } // skins: ownedSkins (skins.js)
  const g = await grantFor(env, tgId); if (g) owned.allUntil = g.until * 1000;
  return owned;
}
const fmtDate = (sec, lang) => { try { return new Date(sec * 1000).toLocaleDateString({ ru: 'ru-RU', uk: 'uk-UA', en: 'en-GB', pl: 'pl-PL', hy: 'hy-AM' }[lang] || 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return new Date(sec * 1000).toISOString().slice(0, 10); } };
async function findUser(env, q) { // "@name", "name" or a numeric id
  q = String(q || '').trim().replace(/^@/, ''); if (!q) return null;
  if (/^\d+$/.test(q)) return userRow(env, Number(q));
  return env.DB.prepare('SELECT tg_id, username, first_name, last_name, lang, photo_url FROM users WHERE lower(username) = ?1').bind(q.toLowerCase()).first();
}
async function setGrant(env, bot, adminId, target, days, revoke) {
  const lang = pickLang(target.lang);
  if (revoke) { await env.DB.prepare('DELETE FROM grants WHERE tg_id = ?1').bind(target.tg_id).run(); await bot.send(target.tg_id, t(lang, 'grantRevoked')); return null; }
  const until = now() + Math.max(1, Math.min(3650, days | 0)) * 86400;
  await env.DB.prepare('INSERT INTO grants (tg_id, until, granted_by, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(tg_id) DO UPDATE SET until = ?2, granted_by = ?3, created_at = ?4').bind(target.tg_id, until, adminId, now()).run();
  await bot.send(target.tg_id, t(lang, 'grantGiven', { until: fmtDate(until, lang) }), bot.playButton(t(lang, 'play'), env.APP_URL));
  return until;
}
async function listGrants(env) {
  return ((await env.DB.prepare('SELECT g.tg_id, g.until, g.created_at, g.granted_by, u.username, u.first_name, u.last_name FROM grants g LEFT JOIN users u ON u.tg_id = g.tg_id WHERE g.until > ?1 ORDER BY g.until').bind(now()).all()).results || [])
    .map(r => ({ tgId: r.tg_id, name: rowName(r) || String(r.tg_id), username: r.username || '', until: r.until * 1000, since: r.created_at * 1000, by: isAdmin(env, r.granted_by) ? 'admin' : 'invite' })); // by: an admin's VIP or the free days for an invitation
}
/* 31.12.2026 (the owner): the VIP list — who has the paid cards open; it never makes anyone an admin */
function vipListText(list, lang) {
  if (!list.length) return t(lang, 'vipNone');
  const row = x => `• ${esc(x.name)}${x.username ? ' @' + esc(x.username) : ''} — ${fmtDate(x.until / 1000, lang)}`, part = by => list.filter(x => x.by === by).slice(0, 40).map(row).join('\n'); const a = part('admin'), b = part('invite');
  return [t(lang, 'vipHead', { n: list.length }), a && t(lang, 'vipByAdmin') + '\n' + a, b && t(lang, 'vipByInvite') + '\n' + b, t(lang, 'vipHow')].filter(Boolean).join('\n\n');
}
async function ratingFor(env, tgId) {
  const r = await env.DB.prepare('SELECT points, games, wins, hosted FROM ratings WHERE tg_id = ?1').bind(tgId).first();
  return r ? { points: r.points, games: r.games, wins: r.wins, hosted: r.hosted } : { points: 0, games: 0, wins: 0, hosted: 0 };
}
/* v88: a rating change as statements — crediting a game runs them in one transaction with its credit row (all or nothing) */
function ratingStmts(env, tgId, dPoints, dGames, dWins, dHosted, ts = now()) {
  const out = [env.DB.prepare(`INSERT INTO ratings (tg_id, points, games, wins, hosted, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(tg_id) DO UPDATE SET points = points + ?2, games = games + ?3, wins = wins + ?4, hosted = hosted + ?5, updated_at = ?6`)
    .bind(tgId, dPoints | 0, dGames | 0, dWins | 0, dHosted | 0, ts)];
  if (dPoints > 0) out.push(env.DB.prepare(`INSERT INTO season_peak (season, tg_id, peak, peak_at) SELECT ?1, tg_id, points, ?3 FROM ratings WHERE tg_id = ?2
    ON CONFLICT(season, tg_id) DO UPDATE SET peak = excluded.peak, peak_at = excluded.peak_at WHERE excluded.peak > season_peak.peak`).bind(seasonNow(env).n, tgId, ts)); // v55: the season's best
  return out;
}
async function bumpRating(env, tgId, dPoints, dGames, dWins, dHosted) {
  await env.DB.batch(ratingStmts(env, tgId, dPoints, dGames, dWins, dHosted));
  if (dPoints || dGames || dWins) await dropLeaderboard(env); // a new result shows on the next request, not after the 10-minute rebuild
}
/* ---------- v55 seasons (calendar in ranks.js): the season now, a player's best of the season ---------- */
const seasonNow = env => seasonAt(Number(env.SEASON_NOW_MS) || Date.now()); // SEASON_NOW_MS: tests only
const seasonInfo = sz => ({ n: sz.n, phase: sz.phase, start: sz.start, end: sz.end, next: sz.next });
/* the best rating (1000-based) of the season: live — the higher of the stored peak and the rating now; in the break — what the season's results kept */
async function peakOf(env, id, sz, rating) {
  if (!rating || !rating.games) return null;
  if (sz.phase === 'break') { const f = await env.DB.prepare('SELECT peak FROM season_results WHERE season = ?1 AND tg_id = ?2').bind(sz.n, id).first('peak'); if (f != null) return { points: 1000 + Math.max(0, f), season: sz.n, final: true }; }
  const pk = await env.DB.prepare('SELECT peak FROM season_peak WHERE season = ?1 AND tg_id = ?2').bind(sz.n, id).first('peak');
  const best = Math.max(pk == null ? 0 : pk, sz.phase === 'live' ? rating.points : 0, 0); return { points: 1000 + best, season: sz.n, final: sz.phase === 'break' }; // every season starts at 1000 — the best is never below it
}

const displayName = u => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || String(u.id);
async function inviteCodeFor(env, tgId) {
  const r = await env.DB.prepare('SELECT code FROM invites WHERE tg_id = ?1').bind(tgId).first();
  if (r) return r.code;
  for (let i = 0; i < 5; i++) {
    const code = randomCode(8);
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO invites (code, tg_id, created_at) VALUES (?1, ?2, ?3)').bind(code, tgId, now()).run();
    if (ins.meta && ins.meta.changes > 0) return code;
    const again = await env.DB.prepare('SELECT code FROM invites WHERE tg_id = ?1').bind(tgId).first(); if (again) return again.code;
  }
  throw new Error('invite code');
}
async function befriend(env, a, b) { // symmetric; returns true when the pair is new
  if (!a || !b || a === b) return false;
  const ts = now();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO friends (tg_id, friend_id, created_at) VALUES (?1, ?2, ?3)').bind(a, b, ts).run();
  await env.DB.prepare('INSERT OR IGNORE INTO friends (tg_id, friend_id, created_at) VALUES (?1, ?2, ?3)').bind(b, a, ts).run();
  return !!(r.meta && r.meta.changes > 0);
}
async function userRow(env, tgId) { if (isAuto(tgId)) return { tg_id: tgId, first_name: 'Mafia Pro', last_name: null, username: null, lang: null, photo_url: null, seen_at: now(), created_at: 0 }; return env.DB.prepare('SELECT tg_id, username, first_name, last_name, lang, photo_url, seen_at, created_at FROM users WHERE tg_id = ?1').bind(tgId).first(); }
const rowName = r => (r ? ([r.first_name, r.last_name].filter(Boolean).join(' ') || r.username || String(r.tg_id)) : '');
async function friendsOf(env, tgId) {
  const rows = (await env.DB.prepare(`SELECT u.tg_id, u.username, u.first_name, u.last_name, u.lang, u.photo_url, u.seen_at, f.created_at, r.points, r.games, r.wins, r.hosted
    FROM friends f JOIN users u ON u.tg_id = f.friend_id LEFT JOIN ratings r ON r.tg_id = f.friend_id WHERE f.tg_id = ?1 ORDER BY (u.seen_at > ?2) DESC, u.seen_at DESC`).bind(tgId, now() - ONLINE_SEC).all()).results || [];
  const ts = now();
  return rows.map(r => ({ tgId: r.tg_id, name: rowName(r), username: r.username || '', photo: r.photo_url || '', lang: r.lang || 'ru', since: r.created_at, points: 1000 + (r.points || 0), games: r.games || 0, wins: r.wins || 0, hosted: r.hosted || 0, online: ts - (r.seen_at || 0) <= ONLINE_SEC, seenAgo: Math.max(0, ts - (r.seen_at || 0)) }));
}
let botUsernameCache = null;
/* ---------- referrals & rewards ---------- */
const REF_WELCOME_DAYS = 7;
// milestones by number of qualified invitees (played at least one game through the bot)
const MILESTONES = [
  { n: 1, kind: 'days', days: 7 }, { n: 3, kind: 'days', days: 30 }, { n: 5, kind: 'role' }, { n: 10, kind: 'scenario' }, { n: 25, kind: 'pack', item: 'diplomacy' }, { n: 50, kind: 'days', days: 365 }
];
async function extendGrant(env, tgId, days, by) {
  const cur = await env.DB.prepare('SELECT until FROM grants WHERE tg_id = ?1').bind(tgId).first();
  const base = Math.max(now(), cur ? cur.until : 0); const until = base + days * 86400;
  await env.DB.prepare('INSERT INTO grants (tg_id, until, granted_by, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(tg_id) DO UPDATE SET until = ?2, granted_by = ?3, created_at = ?4').bind(tgId, until, by, now()).run();
  return until;
}
async function addCredit(env, tgId, kind, n = 1) { await env.DB.prepare('INSERT INTO credits (tg_id, kind, count) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id, kind) DO UPDATE SET count = count + ?3').bind(tgId, kind, n).run(); }
async function creditsFor(env, tgId) { const rows = (await env.DB.prepare('SELECT kind, count FROM credits WHERE tg_id = ?1').bind(tgId).all()).results || []; const c = { role: 0, scenario: 0 }; rows.forEach(r => { c[r.kind] = r.count; }); return c; }
/* attribute a brand-new user to an inviter (by invite code); gives the invitee a welcome trial */
async function attachReferral(env, bot, u, code, lang) {
  const inv = await env.DB.prepare('SELECT tg_id FROM invites WHERE code = ?1').bind(code).first();
  if (!inv || inv.tg_id === u.id) return false;
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO referrals (tg_id, ref_by, code, created_at) VALUES (?1, ?2, ?3, ?4)').bind(u.id, inv.tg_id, code, now()).run();
  if (!(ins.meta && ins.meta.changes > 0)) return false;
  await extendGrant(env, u.id, REF_WELCOME_DAYS, inv.tg_id);
  const by = await userRow(env, inv.tg_id);
  await bot.send(u.id, t(lang, 'refWelcome', { name: esc(rowName(by) || 'Mafia Pro') }), bot.playButton(t(lang, 'play'), env.APP_URL));
  return true;
}
/* the invitee played: count it once, then pay the inviter every milestone reached */
async function qualifyReferral(env, bot, tgId) {
  const r = await env.DB.prepare('SELECT ref_by, qualified_at FROM referrals WHERE tg_id = ?1').bind(tgId).first();
  if (!r || r.qualified_at) return;
  await env.DB.prepare('UPDATE referrals SET qualified_at = ?1 WHERE tg_id = ?2').bind(now(), tgId).run();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM referrals WHERE ref_by = ?1 AND qualified_at IS NOT NULL').bind(r.ref_by).first('n');
  const inviter = await userRow(env, r.ref_by); const il = pickLang(inviter && inviter.lang); const who = await userRow(env, tgId);
  await bot.send(r.ref_by, t(il, 'refQualified', { name: esc(rowName(who)), n }));
  for (const m of MILESTONES) {
    if (n < m.n) continue;
    const done = await env.DB.prepare('INSERT OR IGNORE INTO milestones (tg_id, level, created_at) VALUES (?1, ?2, ?3)').bind(r.ref_by, m.n, now()).run();
    if (!(done.meta && done.meta.changes > 0)) continue;
    let reward = '';
    if (m.kind === 'days') { await extendGrant(env, r.ref_by, m.days, 0); reward = t(il, 'rwDays', { d: m.days }); }
    else if (m.kind === 'role') { await addCredit(env, r.ref_by, 'role'); reward = t(il, 'rwCard'); }
    else if (m.kind === 'scenario') { await addCredit(env, r.ref_by, 'scenario'); reward = t(il, 'rwScen'); }
    else if (m.kind === 'pack') { await env.DB.prepare('INSERT OR IGNORE INTO purchases (tg_id, kind, item, stars, payload, status, created_at, paid_at) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?6)').bind(r.ref_by, 'pack', m.item, 'rw_' + r.ref_by + '_' + m.n, 'reward', now()).run(); reward = t(il, 'rwPack'); }
    await bot.send(r.ref_by, t(il, 'refReward', { n: m.n, reward }), bot.playButton(t(il, 'play'), env.APP_URL));
  }
}
async function referralStats(env, tgId) {
  const rows = (await env.DB.prepare('SELECT r.tg_id, r.created_at, r.qualified_at, u.first_name, u.last_name, u.username FROM referrals r LEFT JOIN users u ON u.tg_id = r.tg_id WHERE r.ref_by = ?1 ORDER BY r.created_at DESC LIMIT 200').bind(tgId).all()).results || [];
  const qualified = rows.filter(r => r.qualified_at).length;
  const next = MILESTONES.find(m => m.n > qualified) || null;
  return { invited: rows.length, qualified, next, milestones: MILESTONES, credits: await creditsFor(env, tgId), list: rows.slice(0, 50).map(r => ({ tgId: r.tg_id, name: rowName(r) || String(r.tg_id), username: r.username || '', at: r.created_at * 1000, qualified: !!r.qualified_at })) };
}
/* ---------- clubs ---------- */
const CLUB_LOGO_MAX = 24000; // data URL bytes (the app resizes to 96px)
async function clubRow(env, id) { return env.DB.prepare('SELECT * FROM clubs WHERE id = ?1').bind(id).first(); }
async function membershipOf(env, tgId) { return env.DB.prepare('SELECT m.club_id, m.role, c.name, c.status, c.city, c.logo, c.owner_id FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.tg_id = ?1').bind(tgId).first(); }
/* public top of clubs by members (ratings tab) */
async function apiClubsTop(env, url) {
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || 20));
  const rows = (await env.DB.prepare('SELECT c.id, c.name, c.city, c.logo, c.owner_id, c.created_at, COUNT(m.tg_id) AS n, SUM(CASE WHEN u.seen_at > ?2 THEN 1 ELSE 0 END) AS online, COALESCE(SUM(r.points), 0) AS points, COALESCE(SUM(r.games), 0) AS games FROM clubs c LEFT JOIN club_members m ON m.club_id = c.id LEFT JOIN users u ON u.tg_id = m.tg_id LEFT JOIN ratings r ON r.tg_id = m.tg_id WHERE c.status = ?1 GROUP BY c.id ORDER BY n DESC, online DESC, points DESC, c.created_at LIMIT ?3').bind('active', now() - ONLINE_SEC, limit).all()).results || [];
  const partners = new Set(((await env.DB.prepare('SELECT tg_id FROM partners WHERE status = ?1').bind('active').all()).results || []).map(r => r.tg_id));
  return json({ ok: true, top: rows.map((c, i) => ({ rank: i + 1, id: c.id, name: c.name, city: c.city || '', logo: c.logo || '', members: c.n || 0, online: c.online || 0, points: c.points || 0, games: c.games || 0, partner: partners.has(c.owner_id) })) });
}
async function clubMembers(env, clubId) {
  const ts = now();
  const rows = (await env.DB.prepare('SELECT m.tg_id, m.role, m.joined_at, u.username, u.first_name, u.last_name, u.photo_url, u.seen_at, r.points, r.games, r.wins, r.hosted FROM club_members m LEFT JOIN users u ON u.tg_id = m.tg_id LEFT JOIN ratings r ON r.tg_id = m.tg_id WHERE m.club_id = ?1 ORDER BY (m.role = ?2) DESC, (u.seen_at > ?3) DESC, u.seen_at DESC').bind(clubId, 'owner', ts - ONLINE_SEC).all()).results || [];
  return rows.map(r => ({ tgId: r.tg_id, role: r.role, name: rowName(r) || String(r.tg_id), username: r.username || '', photo: r.photo_url || '', online: ts - (r.seen_at || 0) <= ONLINE_SEC, seenAgo: Math.max(0, ts - (r.seen_at || 0)), points: 1000 + (r.points || 0), games: r.games || 0, wins: r.wins || 0, hosted: r.hosted || 0, joinedAt: r.joined_at * 1000 }));
}
async function clubCard(env, c) {
  const ts = now();
  const m = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(CASE WHEN u.seen_at > ?2 THEN 1 ELSE 0 END) AS online FROM club_members m LEFT JOIN users u ON u.tg_id = m.tg_id WHERE m.club_id = ?1').bind(c.id, ts - ONLINE_SEC).first();
  return { id: c.id, name: c.name, city: c.city || '', about: c.about || '', link: c.link || '', logo: c.logo || '', ownerId: c.owner_id, status: c.status, members: m.n || 0, online: m.online || 0, createdAt: c.created_at * 1000 };
}
async function addMember(env, clubId, tgId, role) { // one club per player: an existing membership is replaced only when explicitly leaving
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO club_members (tg_id, club_id, role, joined_at) VALUES (?1, ?2, ?3, ?4)').bind(tgId, clubId, role, now()).run();
  return !!(ins.meta && ins.meta.changes > 0);
}
async function clubSystem(env, clubId, text) { await env.DB.prepare('INSERT INTO club_messages (club_id, tg_id, kind, text, created_at) VALUES (?1, 0, ?2, ?3, ?4)').bind(clubId, 'system', text, now()).run(); }
function cleanClubFields(body) {
  const name = String(body.name || '').trim().slice(0, 48), city = String(body.city || '').trim().slice(0, 48), about = String(body.about || '').trim().slice(0, 300), link = String(body.link || '').trim().slice(0, 160);
  let logo = String(body.logo || ''); if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > CLUB_LOGO_MAX) logo = '';
  return { name, city, about, link, logo, xss: looksLikeXss(name + ' ' + city + ' ' + about + ' ' + link) };
}
async function notifyAdmins(env, bot, key, vars) {
  for (const adm of String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean)) { const a = await userRow(env, adm); try { await bot.send(adm, t(pickLang(a && a.lang), key, vars)); } catch (e) {} }
}
async function apiClubs(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const rows = (await env.DB.prepare('SELECT * FROM clubs WHERE status = ?1 ORDER BY created_at').bind('active').all()).results || [];
  const clubs = []; for (const c of rows) clubs.push(await clubCard(env, c));
  clubs.sort((a, b) => b.online - a.online || b.members - a.members || a.name.localeCompare(b.name));
  const mine = await membershipOf(env, v.user.id);
  const own = await env.DB.prepare('SELECT id, name, status FROM clubs WHERE owner_id = ?1 ORDER BY created_at DESC LIMIT 1').bind(v.user.id).first();
  const invites = (await env.DB.prepare('SELECT r.club_id, c.name, c.city, c.logo FROM club_requests r JOIN clubs c ON c.id = r.club_id WHERE r.tg_id = ?1 AND r.kind = ?2 AND r.status = ?3').bind(v.user.id, 'invite', 'pending').all()).results || [];
  return json({ ok: true, clubs, mine: mine ? { id: mine.club_id, role: mine.role, name: mine.name } : null, mineClub: mine && mine.status !== 'active' ? await clubCard(env, await clubRow(env, mine.club_id)) : null, chatLink: `https://t.me/${await botUsername(env, bot)}?startgroup=club`, own: own ? { id: own.id, name: own.name, status: own.status } : null, invites: invites.map(r => ({ id: r.club_id, name: r.name, city: r.city || '', logo: r.logo || '' })) });
}
async function apiClub(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const c = await clubRow(env, Number(body.id)); if (!c) return json({ ok: false, error: 'not_found' }, 404);
  const mine = await membershipOf(env, v.user.id); const myRole = mine && mine.club_id === c.id ? mine.role : null;
  if (c.status !== 'active' && !myRole && c.owner_id !== v.user.id && !isAdmin(env, v.user.id)) return json({ ok: false, error: 'not_found' }, 404);
  const card = await clubCard(env, c); const members = await clubMembers(env, c.id);
  const canManage = myRole === 'owner' || myRole === 'admin' || isAdmin(env, v.user.id);
  const requests = canManage ? ((await env.DB.prepare('SELECT r.tg_id, r.kind, r.created_at, u.username, u.first_name, u.last_name, u.photo_url FROM club_requests r LEFT JOIN users u ON u.tg_id = r.tg_id WHERE r.club_id = ?1 AND r.status = ?2 ORDER BY r.created_at').bind(c.id, 'pending').all()).results || []).map(r => ({ tgId: r.tg_id, kind: r.kind, name: rowName(r) || String(r.tg_id), username: r.username || '', photo: r.photo_url || '', at: r.created_at * 1000 })) : [];
  const myReq = await env.DB.prepare('SELECT kind, status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2').bind(c.id, v.user.id).first();
  return json({ ok: true, club: card, members, myRole, canManage, requests, myRequest: myReq && myReq.status === 'pending' ? myReq.kind : null, inOtherClub: !!(mine && mine.club_id !== c.id) });
}
async function apiClubApply(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const f = cleanClubFields(body); if (f.name.length < 2) return json({ ok: false, error: 'bad_name' }, 400);
  if (f.xss) secEvent(env, 'xss_attempt', 'high', { tg: v.user.id, path: '/api/club/apply' });
  const mine = await membershipOf(env, v.user.id); if (mine) return json({ ok: false, error: 'in_club' }, 409);
  const existing = await env.DB.prepare('SELECT id, status FROM clubs WHERE owner_id = ?1 AND status != ?2').bind(v.user.id, 'rejected').first();
  if (existing) return json({ ok: false, error: 'has_club', id: existing.id, status: existing.status }, 409);
  const ins = await env.DB.prepare('INSERT INTO clubs (name, city, about, link, logo, owner_id, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)').bind(f.name, f.city, f.about, f.link, f.logo, v.user.id, 'pending', now()).run();
  const id = ins.meta.last_row_id;
  const lang = pickLang(v.user.language_code);
  await bot.send(v.user.id, t(lang, 'clubApplied', { name: esc(f.name) }));
  await notifyAdmins(env, bot, 'adminClubNew', { name: esc(f.name), city: esc(f.city || '—'), owner: esc(displayName(v.user)), username: v.user.username ? ' @' + esc(v.user.username) : '', about: esc(f.about || ''), id });
  return json({ ok: true, id, status: 'pending' });
}
async function apiClubUpdate(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const c = await clubRow(env, Number(body.id)); if (!c) return json({ ok: false, error: 'not_found' }, 404);
  if (c.owner_id !== v.user.id && !isAdmin(env, v.user.id)) return json({ ok: false, error: 'forbidden' }, 403);
  const f = cleanClubFields(Object.assign({ name: c.name, city: c.city, about: c.about, link: c.link, logo: c.logo }, body)); if (f.name.length < 2) return json({ ok: false, error: 'bad_name' }, 400);
  if (f.xss) secEvent(env, 'xss_attempt', 'high', { tg: v.user.id, path: '/api/club/update' });
  if (body.logo === '') f.logo = '';
  await env.DB.prepare('UPDATE clubs SET name = ?1, city = ?2, about = ?3, link = ?4, logo = ?5 WHERE id = ?6').bind(f.name, f.city, f.about, f.link, f.logo, c.id).run();
  return json({ ok: true, club: await clubCard(env, await clubRow(env, c.id)) });
}
async function setClubStatus(env, bot, c, approve) {
  await env.DB.prepare('UPDATE clubs SET status = ?1, approved_at = ?2 WHERE id = ?3').bind(approve ? 'active' : 'rejected', approve ? now() : null, c.id).run();
  const owner = await userRow(env, c.owner_id); const lang = pickLang(owner && owner.lang);
  if (approve) { await addMember(env, c.id, c.owner_id, 'owner'); await clubSystem(env, c.id, '🏛'); await bot.send(c.owner_id, t(lang, 'clubApproved', { name: esc(c.name) }), bot.playButton(t(lang, 'play'), env.APP_URL)); }
  else { await chats.unlink(env, c.id); await bot.send(c.owner_id, t(lang, 'clubRejected', { name: esc(c.name) })); }
}
async function listClubsAdmin(env) {
  const rows = (await env.DB.prepare('SELECT c.*, u.username, u.first_name, u.last_name FROM clubs c LEFT JOIN users u ON u.tg_id = c.owner_id ORDER BY (c.status = ?1) DESC, c.created_at DESC LIMIT 200').bind('pending').all()).results || [];
  const out = []; for (const c of rows) { const card = await clubCard(env, c); out.push(Object.assign(card, { owner: rowName(c) || String(c.owner_id), ownerUsername: c.username || '' })); }
  return out;
}
async function apiAdminClubs(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'admin' }); return json({ ok: false, error: 'forbidden' }, 403); }
  if (action !== 'list' && action !== 'grants') { secAudit(env, v.user.id, 'app_club', { detail: action }); if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423); }
  if (action === 'list') return json({ ok: true, clubs: await listClubsAdmin(env) });
  const c = await clubRow(env, Number(body.id)); if (!c) return json({ ok: false, error: 'not_found' }, 404);
  await setClubStatus(env, bot, c, !!body.approve);
  return json({ ok: true, clubs: await listClubsAdmin(env) });
}
/* invitations (from the club) and applications (from players) */
async function apiClubInvite(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine || (mine.role !== 'owner' && mine.role !== 'admin')) return json({ ok: false, error: 'forbidden' }, 403);
  const c = await clubRow(env, mine.club_id); const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  const tm = await membershipOf(env, target.tg_id); if (tm) return json({ ok: false, error: tm.club_id === c.id ? 'already_member' : 'in_other_club' }, 409);
  const pending = await env.DB.prepare('SELECT kind, status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2').bind(c.id, target.tg_id).first();
  if (pending && pending.status === 'pending' && pending.kind === 'apply') { // they already asked to join → accept right away
    await env.DB.prepare('UPDATE club_requests SET status = ?1 WHERE club_id = ?2 AND tg_id = ?3').bind('accepted', c.id, target.tg_id).run();
    await addMember(env, c.id, target.tg_id, 'member'); await clubSystem(env, c.id, '+' + rowName(target));
    await bot.send(target.tg_id, t(pickLang(target.lang), 'clubApplyOk', { club: esc(c.name) }), bot.playButton(t(pickLang(target.lang), 'play'), env.APP_URL));
    return json({ ok: true, status: 'joined' });
  }
  await env.DB.prepare('INSERT INTO club_requests (club_id, tg_id, kind, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(club_id, tg_id) DO UPDATE SET kind = ?3, status = ?4, created_at = ?5').bind(c.id, target.tg_id, 'invite', 'pending', now()).run();
  const tl = pickLang(target.lang);
  await bot.send(target.tg_id, t(tl, 'clubInvite', { name: esc(displayName(v.user)), club: esc(c.name), city: c.city ? ' (' + esc(c.city) + ')' : '' }), { reply_markup: { inline_keyboard: [[{ text: t(tl, 'btnAccept'), callback_data: `cl_acc_${c.id}` }, { text: t(tl, 'btnDecline'), callback_data: `cl_dec_${c.id}` }]] } });
  return json({ ok: true, status: 'invited' });
}
async function respondClubInvite(env, bot, u, clubId, accept) { // returns 'gone' | { name }
  const r = await env.DB.prepare('SELECT status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2 AND kind = ?3').bind(clubId, u.id, 'invite').first();
  if (!r || r.status !== 'pending') return 'gone';
  const c = await clubRow(env, clubId); if (!c) return 'gone';
  if (accept) { const mine = await membershipOf(env, u.id); if (mine) return 'in_club'; }
  await env.DB.prepare('UPDATE club_requests SET status = ?1 WHERE club_id = ?2 AND tg_id = ?3').bind(accept ? 'accepted' : 'declined', clubId, u.id).run();
  if (accept) {
    await addMember(env, clubId, u.id, 'member'); await clubSystem(env, clubId, '+' + displayName(u));
    const owner = await userRow(env, c.owner_id); await bot.send(c.owner_id, t(pickLang(owner && owner.lang), 'clubMemberJoined', { name: esc(displayName(u)), club: esc(c.name) }));
  }
  return { name: c.name };
}
async function apiClubRespond(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const r = await respondClubInvite(env, bot, v.user, Number(body.id), !!body.accept);
  if (r === 'in_club') return json({ ok: false, error: 'in_club' }, 409);
  return json({ ok: true, gone: r === 'gone', club: r === 'gone' ? null : r });
}
async function apiClubJoin(env, bot, body) { // a player asks to join
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const c = await clubRow(env, Number(body.id)); if (!c || c.status !== 'active') return json({ ok: false, error: 'not_found' }, 404);
  const mine = await membershipOf(env, v.user.id); if (mine) return json({ ok: false, error: 'in_club' }, 409);
  const pending = await env.DB.prepare('SELECT kind, status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2').bind(c.id, v.user.id).first();
  if (pending && pending.status === 'pending' && pending.kind === 'invite') { await respondClubInvite(env, bot, v.user, c.id, true); return json({ ok: true, status: 'joined' }); }
  await env.DB.prepare('INSERT INTO club_requests (club_id, tg_id, kind, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(club_id, tg_id) DO UPDATE SET kind = ?3, status = ?4, created_at = ?5').bind(c.id, v.user.id, 'apply', 'pending', now()).run();
  const owner = await userRow(env, c.owner_id); await bot.send(c.owner_id, t(pickLang(owner && owner.lang), 'clubApplyNew', { name: esc(displayName(v.user)), club: esc(c.name) }), bot.playButton(t(pickLang(owner && owner.lang), 'play'), env.APP_URL));
  return json({ ok: true, status: 'applied' });
}
async function apiClubApprove(env, bot, body) { // the head answers an application
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine || (mine.role !== 'owner' && mine.role !== 'admin')) return json({ ok: false, error: 'forbidden' }, 403);
  const c = await clubRow(env, mine.club_id); const tgId = Number(body.tgId);
  const r = await env.DB.prepare('SELECT status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2 AND kind = ?3').bind(c.id, tgId, 'apply').first();
  if (!r || r.status !== 'pending') return json({ ok: true, gone: true });
  const accept = !!body.accept; const target = await userRow(env, tgId); const tl = pickLang(target && target.lang);
  if (accept && await membershipOf(env, tgId)) { await env.DB.prepare('UPDATE club_requests SET status = ?1 WHERE club_id = ?2 AND tg_id = ?3').bind('declined', c.id, tgId).run(); return json({ ok: false, error: 'in_other_club' }, 409); }
  await env.DB.prepare('UPDATE club_requests SET status = ?1 WHERE club_id = ?2 AND tg_id = ?3').bind(accept ? 'accepted' : 'declined', c.id, tgId).run();
  if (accept) { await addMember(env, c.id, tgId, 'member'); await clubSystem(env, c.id, '+' + rowName(target)); }
  await bot.send(tgId, t(tl, accept ? 'clubApplyOk' : 'clubApplyNo', { club: esc(c.name) }), accept ? bot.playButton(t(tl, 'play'), env.APP_URL) : undefined);
  return json({ ok: true });
}
async function apiClubKick(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine || (mine.role !== 'owner' && mine.role !== 'admin')) return json({ ok: false, error: 'forbidden' }, 403);
  const tgId = Number(body.tgId); const tm = await membershipOf(env, tgId); if (!tm || tm.club_id !== mine.club_id || tm.role === 'owner') return json({ ok: false, error: 'bad_member' }, 400);
  await env.DB.prepare('DELETE FROM club_members WHERE tg_id = ?1').bind(tgId).run(); await chats.outOf(env, mine.club_id, tgId, 'kicked');
  const target = await userRow(env, tgId); await bot.send(tgId, t(pickLang(target && target.lang), 'clubKicked', { club: esc(mine.name) }));
  return json({ ok: true });
}
async function apiClubLeave(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine) return json({ ok: true });
  if (mine.role === 'owner') return json({ ok: false, error: 'owner' }, 400);
  await env.DB.prepare('DELETE FROM club_members WHERE tg_id = ?1').bind(v.user.id).run(); await chats.outOf(env, mine.club_id, v.user.id, 'left');
  return json({ ok: true });
}
/* chat: last 100 messages, or everything after `since`; a lobby message carries a join code */
async function apiClubChat(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine) return json({ ok: false, error: 'no_club' }, 403);
  const since = Number(body.since) || 0;
  const rows = since
    ? (await env.DB.prepare('SELECT m.*, u.username, u.first_name, u.last_name FROM club_messages m LEFT JOIN users u ON u.tg_id = m.tg_id WHERE m.club_id = ?1 AND m.id > ?2 ORDER BY m.id LIMIT 200').bind(mine.club_id, since).all()).results || []
    : ((await env.DB.prepare('SELECT m.*, u.username, u.first_name, u.last_name FROM club_messages m LEFT JOIN users u ON u.tg_id = m.tg_id WHERE m.club_id = ?1 ORDER BY m.id DESC LIMIT 100').bind(mine.club_id).all()).results || []).reverse();
  return json({ ok: true, messages: rows.map(m => ({ id: m.id, tgId: m.tg_id, name: m.tg_id ? (rowName(m) || String(m.tg_id)) : '', kind: m.kind, text: m.text || '', code: m.code || '', at: m.created_at * 1000, me: m.tg_id === v.user.id })) });
}
async function apiClubChatSend(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const mine = await membershipOf(env, v.user.id); if (!mine) return json({ ok: false, error: 'no_club' }, 403);
  const last = await env.DB.prepare('SELECT created_at FROM club_messages WHERE club_id = ?1 AND tg_id = ?2 ORDER BY id DESC LIMIT 1').bind(mine.club_id, v.user.id).first();
  if (last && now() - last.created_at < 1) return json({ ok: false, error: 'slow_down' }, 429);
  let kind = 'text', text = String(body.text || '').trim().slice(0, 500), code = '';
  if (body.lobby) { code = String(body.lobby).toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400); const lob = await env.DB.prepare('SELECT host_id, status FROM lobbies WHERE code = ?1').bind(code).first(); if (!lob || lob.host_id !== v.user.id || lob.status !== 'open') return json({ ok: false, error: 'no_lobby' }, 404); kind = 'lobby'; text = ''; }
  else if (!text) return json({ ok: false, error: 'empty' }, 400);
  if (looksLikeXss(text)) secEvent(env, 'xss_attempt', 'high', { tg: v.user.id, path: '/api/club/chat/send' });
  const ins = await env.DB.prepare('INSERT INTO club_messages (club_id, tg_id, kind, text, code, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(mine.club_id, v.user.id, kind, text, code || null, now()).run();
  await env.DB.prepare('DELETE FROM club_messages WHERE club_id = ?1 AND id < (SELECT MIN(id) FROM (SELECT id FROM club_messages WHERE club_id = ?1 ORDER BY id DESC LIMIT 300))').bind(mine.club_id).run();
  if (kind === 'lobby') { // a table call also goes to every online member's Telegram, with a join button
    const members = await clubMembers(env, mine.club_id);
    for (const m of members) { if (m.tgId === v.user.id || !m.online) continue; const ml = await userRow(env, m.tgId); if (!ml || await isAtTable(env, code, m.tgId)) continue; try { await inviteToTable(env, bot, v.user, ml, code, 'club'); } catch (e) {} }
  }
  return json({ ok: true, id: ins.meta.last_row_id, now: Date.now() });
}
/* ---------- partners ---------- */
async function partnerRow(env, tgId) { return env.DB.prepare('SELECT * FROM partners WHERE tg_id = ?1').bind(tgId).first(); }
async function partnerStats(env, tgId, share) {
  const since = now() - 365 * 86400;
  const ref = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(CASE WHEN qualified_at IS NOT NULL THEN 1 ELSE 0 END) AS q FROM referrals WHERE ref_by = ?1').bind(tgId).first();
  const buy = await env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(p.stars), 0) AS stars FROM purchases p JOIN referrals r ON r.tg_id = p.tg_id WHERE r.ref_by = ?1 AND p.status = 'paid' AND p.paid_at >= ?2 AND p.paid_at >= r.created_at AND p.paid_at <= r.created_at + 365 * 86400`).bind(tgId, since).first();
  const paid = await env.DB.prepare('SELECT COALESCE(SUM(stars), 0) AS s FROM payouts WHERE tg_id = ?1').bind(tgId).first('s');
  const earned = Math.floor((buy.stars || 0) * share / 100);
  return { invited: ref.n || 0, qualified: ref.q || 0, purchases: buy.n || 0, purchasedStars: buy.stars || 0, earnedStars: earned, paidStars: paid || 0, balanceStars: earned - (paid || 0) };
}
async function botUsername(env, bot) {
  if (env.BOT_USERNAME) return env.BOT_USERNAME;
  if (botUsernameCache) return botUsernameCache;
  const me = await bot.call('getMe'); if (me && me.ok && me.result && me.result.username) botUsernameCache = me.result.username;
  return botUsernameCache || 'MafiaProBot';
}

const chats = makeChats({ now, esc, pickLang, displayName, touchUser, userRow, membershipOf, clubRow, addMember, clubSystem, notifyAdmins, json, auth, isAtTable, lobbyAny, tableOf, seatsOf: async (env, code) => env.DB.prepare('SELECT a.max_n, a.mode, (SELECT COUNT(*) FROM lobby_players p WHERE p.code = ?1) AS n FROM lobbies l LEFT JOIN auto_games a ON a.code = l.code WHERE l.code = ?1').bind(code).first(), botUsername, bannedTg, botFlood });
/* ---------- Telegram updates ---------- */
async function handleUpdate(env, bot, upd) {
  const msg = upd.message;
  if (upd.pre_checkout_query) return onPreCheckout(env, bot, upd.pre_checkout_query);
  if (msg && msg.successful_payment) return onPaid(env, bot, msg);
  if (msg && msg.text && msg.chat && msg.chat.type === 'private') return onText(env, bot, msg);
  if (upd.my_chat_member) return chats.onMyMember(env, bot, upd.my_chat_member); // v92
  if (msg && chats.isGroup(msg.chat)) return chats.onMessage(env, bot, msg);
  if (upd.callback_query) return onCallback(env, bot, upd.callback_query);
}
async function onCallback(env, bot, q) {
  const u = q.from || {}; const lang = pickLang(u.language_code);
  if (await bannedTg(env, u.id) || botFlood(env, u.id)) return bot.call('answerCallbackQuery', { callback_query_id: q.id });
  if (await chats.onCallback(env, bot, q)) return;
  if (/^sec_/.test(q.data || '') && await onSecurityCallback(env, bot, q, id => isAdmin(env, id))) return;
  if (/^pv_/.test(q.data || '') && await onPrivacyCallback(env, bot, q, lang)) return;
  const oh = /^oh_(ok|no)_(\d+)$/.exec(q.data || ''); // v77: an official host's application — the admin's buttons
  if (oh) {
    if (!isAdmin(env, u.id)) return bot.call('answerCallbackQuery', { callback_query_id: q.id });
    secAudit(env, u.id, 'official_' + (oh[1] === 'ok' ? 'approve' : 'reject'), { detail: oh[2] });
    if (await isLockdown(env)) return bot.call('answerCallbackQuery', { callback_query_id: q.id, text: '🔒 Режим блокировки: действие отключено', show_alert: true });
    const r = await decideApp(env, bot, Number(oh[2]), oh[1] === 'ok', u.id, '');
    const done = r.ok ? (oh[1] === 'ok' ? '✅ Анкета одобрена — ведущему отправлено приглашение купить лицензию.' : '✖ Анкета отклонена.') : 'Анкета уже рассмотрена.';
    await bot.call('answerCallbackQuery', { callback_query_id: q.id, text: done.slice(0, 190) });
    if (q.message) await bot.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text: (q.message.text || '').slice(0, 3500) + '\n\n' + done });
    return;
  }
  if (/^(cp|bc|sm|ads)_/.test(q.data || '') && isAdmin(env, u.id)) { // admin powers: audited, off in lockdown
    secAudit(env, u.id, /^bc_go/.test(q.data) ? 'broadcast_send' : /^cp_/.test(q.data) ? 'post_' + String(q.data).split('_')[1] : /^sm_/.test(q.data) ? 'social_' + String(q.data).split('_')[1] : /^ads_/.test(q.data) ? 'ads_' + String(q.data).split('_')[1] : 'broadcast', { detail: String(q.data).slice(0, 40) });
    if (await isLockdown(env)) return bot.call('answerCallbackQuery', { callback_query_id: q.id, text: '🔒 Режим блокировки: действие отключено', show_alert: true });
  }
  if (/^cp_/.test(q.data || '') && await onPostCallback(env, bot, q, id => isAdmin(env, id))) return;
  if (/^bc_/.test(q.data || '') && await onBroadcastCallback(env, bot, q, id => isAdmin(env, id))) return;
  if (/^sm_/.test(q.data || '') && await onSocialCallback(env, bot, q, id => isAdmin(env, id))) return; // social media: pause, TikTok mode, delete a post
  if (/^ads_/.test(q.data || '') && await onAdsCallback(env, bot, q, id => isAdmin(env, id))) return; // paid ads: pause, notices
  const cm = /^cl_(acc|dec)_(\d+)$/.exec(q.data || '');
  if (cm) {
    const r = await respondClubInvite(env, bot, u, Number(cm[2]), cm[1] === 'acc');
    const text = r === 'gone' ? t(lang, 'clubInviteGone') : r === 'in_club' ? t(lang, 'clubInvite', { name: '', club: '', city: '' }).split('.').pop().trim() || t(lang, 'clubInviteGone') : cm[1] === 'acc' ? t(lang, 'clubJoined', { club: esc(r.name) }) : t(lang, 'clubInviteDeclined');
    await bot.call('answerCallbackQuery', { callback_query_id: q.id, text: text.replace(/<[^>]+>/g, '') });
    if (q.message) await bot.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text, parse_mode: 'HTML' });
    return;
  }
  const th = /^th_(acc|dec)_([A-Z0-9]{4,8})$/.exec(q.data || '');
  if (th) {
    const code = th[2]; const accept = th[1] === 'acc';
    const inv = await env.DB.prepare('SELECT status, kind FROM table_invites WHERE code = ?1 AND tg_id = ?2').bind(code, u.id).first();
    let text, extra;
    if (!inv || inv.status !== 'pending' || inv.kind !== 'host') text = t(lang, 'inviteGone');
    else if (!accept) { await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind('declined', code, u.id).run(); text = t(lang, 'inviteDeclined'); }
    else { await touchUser(env, u); const lob = await transferHost(env, bot, code, u); if (!lob) text = t(lang, 'inviteGone'); else { await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind('accepted', code, u.id).run(); text = t(lang, 'hostingNow', { code }); extra = tableButton(env, lang, code); } }
    await bot.call('answerCallbackQuery', { callback_query_id: q.id, text: text.replace(/<[^>]+>/g, '').slice(0, 190) });
    if (q.message) await bot.call('editMessageText', Object.assign({ chat_id: q.message.chat.id, message_id: q.message.message_id, text, parse_mode: 'HTML' }, extra || {}));
    return;
  }
  const tb = /^tb_(acc|dec)_([A-Z0-9]{4,8})$/.exec(q.data || '');
  if (tb) {
    const code = tb[2]; const accept = tb[1] === 'acc';
    const inv = await env.DB.prepare('SELECT status FROM table_invites WHERE code = ?1 AND tg_id = ?2').bind(code, u.id).first();
    const lobby = await lobbyAny(env, code); const open = lobby && (lobby.status === 'open' || lobby.status === 'dealt');
    let text, extra;
    if (!inv || inv.status !== 'pending') { text = t(lang, 'inviteGone'); }
    else if (!accept) { await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind('declined', code, u.id).run(); text = t(lang, 'inviteDeclined'); }
    else if (!open) { await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind('declined', code, u.id).run(); text = t(lang, 'inviteGone'); }
    else { await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind('accepted', code, u.id).run(); await touchUser(env, u); const r = await seatPlayer(env, bot, code, u, lang); text = t(lang, r === 'full' ? 'lobbyClosed' : r === true ? (isAuto(lobby.host_id) ? 'autoJoined' : 'joined') : 'alreadyJoined', { code }); extra = tableButton(env, lang, code); }
    await bot.call('answerCallbackQuery', { callback_query_id: q.id, text: text.replace(/<[^>]+>/g, '').slice(0, 190) });
    if (q.message) await bot.call('editMessageText', Object.assign({ chat_id: q.message.chat.id, message_id: q.message.message_id, text, parse_mode: 'HTML' }, extra || {}));
    return;
  }
  const m = /^fr_(acc|dec)_(\d+)$/.exec(q.data || '');
  if (!m) return bot.call('answerCallbackQuery', { callback_query_id: q.id });
  const fromId = Number(m[2]); const accept = m[1] === 'acc';
  const r = await respondRequest(env, bot, u, fromId, accept);
  const text = r === 'gone' ? t(lang, 'requestGone') : accept ? t(lang, 'requestAccepted', { name: esc(r.name) }) : t(lang, 'requestDeclined');
  await bot.call('answerCallbackQuery', { callback_query_id: q.id, text: text.replace(/<[^>]+>/g, '') });
  if (q.message) await bot.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text, parse_mode: 'HTML' });
}
/* accept / decline a pending request addressed to `u` from `fromId`; returns 'gone' or { name } of the requester */
async function respondRequest(env, bot, u, fromId, accept) {
  const req = await env.DB.prepare('SELECT status FROM friend_requests WHERE from_id = ?1 AND to_id = ?2').bind(fromId, u.id).first();
  if (!req || req.status !== 'pending') return 'gone';
  await env.DB.prepare('UPDATE friend_requests SET status = ?1 WHERE from_id = ?2 AND to_id = ?3').bind(accept ? 'accepted' : 'declined', fromId, u.id).run();
  const from = await userRow(env, fromId);
  if (accept) { await befriend(env, u.id, fromId); if (from) { const fl = pickLang(from.lang); await bot.send(fromId, t(fl, 'requestAcceptedBy', { name: esc(displayName(u)) }), bot.playButton(t(fl, 'play'), env.APP_URL)); } }
  return { name: rowName(from) };
}
async function sendRequest(env, bot, me, target) { // me: Telegram user object; target: users row
  if (me.id === target.tg_id) return 'self';
  const already = await env.DB.prepare('SELECT 1 FROM friends WHERE tg_id = ?1 AND friend_id = ?2').bind(me.id, target.tg_id).first();
  if (already) return 'friends';
  const incoming = await env.DB.prepare('SELECT status FROM friend_requests WHERE from_id = ?1 AND to_id = ?2').bind(target.tg_id, me.id).first();
  if (incoming && incoming.status === 'pending') { await respondRequest(env, bot, me, target.tg_id, true); return 'friends'; }
  const ins = await env.DB.prepare('INSERT INTO friend_requests (from_id, to_id, status, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(from_id, to_id) DO UPDATE SET status = ?3, created_at = ?4 WHERE status != ?3').bind(me.id, target.tg_id, 'pending', now()).run();
  if (!(ins.meta && ins.meta.changes > 0)) return 'pending';
  const tl = pickLang(target.lang);
  await bot.send(target.tg_id, t(tl, 'friendRequest', { name: esc(displayName(me)) }), { reply_markup: { inline_keyboard: [[{ text: t(tl, 'btnAccept'), callback_data: `fr_acc_${me.id}` }, { text: t(tl, 'btnDecline'), callback_data: `fr_dec_${me.id}` }]] } });
  return 'sent';
}
async function onText(env, bot, msg) {
  const u = msg.from || {}; const lang = pickLang(u.language_code); const chat = msg.chat.id;
  const text = msg.text.trim();
  if (await bannedTg(env, u.id) || botFlood(env, u.id)) return; // blocked by the security layer, or a flood: silence
  if (looksLikeXss((u.first_name || '') + ' ' + (u.last_name || '') + ' ' + (u.username || ''))) secEvent(env, 'xss_name', 'medium', { tg: u.id, detail: 'telegram name' });
  const isNew = !(await userRow(env, u.id));
  await touchUser(env, u);
  const play = bot.playButton(t(lang, 'play'), env.APP_URL);
  const m = /^\/start(?:@\w+)?(?:\s+(\S+))?/.exec(text);
  await trackStart(env, u, m ? (m[1] || '') : '', isNew); // where new players come from; visitors of tracked links (growth.js)
  if (m && /^fb_[a-z]{2,4}_/.test(m[1] || '')) { const ap = adStart(env, u, m[1], isNew); if (env.bg) env.bg(ap); else await ap; } // a player from our Meta ads: the click → Lead (ads.js)
  if (m) {
    const param = m[1] || '';
    const j = /^join_([A-Z0-9]{4,8})$/i.exec(param);
    if (j) return joinLobby(env, bot, chat, u, lang, j[1].toUpperCase());
    const gc = /^chat_([0-9a-f]{24})$/.exec(param); if (gc) return chats.onStart(env, bot, u, lang, gc[1], play); // v92
    const dl = /^dlink_([0-9a-f]{24})$/.exec(param);
    if (dl) return linkDiscord(env, bot, chat, u, dl[1]);
    const f = /^(friend|ref)_([A-Z0-9]{6,10})$/i.exec(param);
    if (f) {
      if (isNew) await attachReferral(env, bot, u, f[2].toUpperCase(), lang);
      if (f[1].toLowerCase() === 'friend') return acceptFriend(env, bot, chat, u, lang, f[2].toUpperCase(), play);
      return isNew ? undefined : bot.send(chat, t(lang, 'welcome'), play);
    }
    return bot.send(chat, t(lang, 'welcome'), play);
  }
  if (await onPrivacyText(env, bot, msg, lang)) return; // /privacy /mydata /deletedata /unsubscribe /subscribe /support (privacy.js)
  if (/^\/(help|rules)/.test(text)) return bot.send(chat, (isAdmin(env, u.id) ? t(lang, 'help') + '\n\n' + t(lang, 'adminHelp') + '\n' + t(lang, 'adminHelpPartner') + '\n' + t(lang, 'adminHelpClub') + '\n' + t(lang, 'adminHelpGrowth') + '\n' + t(lang, 'adminHelpBroadcast') + '\n' + t(lang, 'adminHelpEmeralds') + '\n' + t(lang, 'adminHelpRating') + '\n' + t(lang, 'adminHelpSkins') + '\n' + t(lang, 'adminHelpTrn') + '\n' + t(lang, 'adminHelpOfficial') + '\n🛡 /security — безопасность: инциденты, блокировки, режим\n📱 /social — Instagram, Facebook, TikTok: подключение, пауза, режим TikTok\n📣 /ads — реклама Meta: пауза, уведомления, кто пришёл' : t(lang, 'help')) + '\n\n' + privacyHelp(lang), play);
  if (isAdmin(env, u.id)) {
    if (/^\/security(?:@\w+)?(?:\s|$)/.test(text)) return onSecurityCommand(env, bot, msg);
    const power = /^\/(players|broadcast|social|ads|gifts|grant|revoke|vip(?=(?:@\w+)?\s+\S)|partner|partner_no|club_ok|club_no|emeralds|rating|official|official_off|cheat|uncheat)(?:@\w+)?(?:\s|$)/.exec(text);
    if (power || (msg.reply_to_message && !text.startsWith('/'))) { // admin powers: every use is audited; all off in lockdown
      secAudit(env, u.id, power ? (power[1] === 'players' ? 'players_export' : power[1]) : 'post_reply', { detail: text.split(/\s+/).slice(0, 2).join(' ').slice(0, 60) });
      if (await isLockdown(env)) return bot.send(chat, LOCKED_TEXT);
    }
    if (msg.reply_to_message && await onSupportReply(env, bot, msg)) return; // the answer to a player's /support message
    if (msg.reply_to_message && await onPostReply(env, bot, msg)) return;
    if (/^\/posts(?:@\w+)?$/.test(text)) return bot.send(chat, await listPosts(env));
    if (/^\/players(?:@\w+)?(?:\s|$)/.test(text)) return onPlayersCommand(env, bot, msg);
    if (/^\/broadcast(?:@\w+)?(?:\s|$)/.test(text)) return onBroadcastCommand(env, bot, msg);
    if (/^\/social(?:@\w+)?(?:\s|$)/.test(text)) return onSocialCommand(env, bot, msg); // Instagram, Facebook, TikTok (social.js)
    if (/^\/ads(?:@\w+)?(?:\s|$)/.test(text)) return onAdsCommand(env, bot, msg); // paid ads in Meta: pause, notices, numbers (ads.js)
    if (/^\/emeralds(?:@\w+)?(?:\s|$)/.test(text)) return onEmeraldsCommand(env, bot, msg); // v63: a player's emeralds
    if (/^\/rating(?:@\w+)?(?:\s|$)/.test(text)) return onRatingCommand(env, bot, msg); // v88: an admin changes a player's rating
    if (/^\/(officials?|official_off|cheat|uncheat)(?:@\w+)?(?:\s|$)/.test(text)) return onOfficialCommand(env, bot, msg); // v77: official hosts, punishment for cheating
    if (/^\/skins?(?:@\w+)?(?:\s|$)/.test(text)) return onSkinCommand(env, bot, msg); // v68: give a player skins
    if (/^\/tournament(?:@\w+)?(?:\s|$)/.test(text)) return bot.send(chat, await tournamentStatusText(env)); // v63: the week's tournament
    if (/^\/gifts(?:@\w+)?\s*$/.test(text)) { for (const x of await giftsReport(env)) await bot.send(chat, x); return; } // 1.01.2027: who opened the New Year box
    if (/^\/vip(?:@\w+)?\s*$/.test(text)) return bot.send(chat, vipListText(await listGrants(env), lang)); // the VIP list; /vip @user [days], /vip @user off — as /grant and /revoke
    const g = /^\/(grant|revoke|vip)(?:@\w+)?\s+(\S+)(?:\s+(\d+|off))?/.exec(text);
    if (g) {
      const target = await findUser(env, g[2]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(g[2]) }));
      if (g[1] === 'revoke' || g[3] === 'off') { await setGrant(env, bot, u.id, target, 0, true); return bot.send(chat, t(lang, 'adminRevoked', { name: esc(rowName(target)) })); }
      const until = await setGrant(env, bot, u.id, target, Number(g[3]) || 30, false);
      return bot.send(chat, t(lang, 'adminGranted', { name: esc(rowName(target)), until: fmtDate(until, lang) }));
    }
    const pc = /^\/(partner|partner_no)(?:@\w+)?\s+(\S+)/.exec(text);
    if (pc) { const target = await findUser(env, pc[2]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(pc[2]) })); await setPartner(env, bot, target, pc[1] === 'partner'); return bot.send(chat, t(lang, pc[1] === 'partner' ? 'adminPartnerOk' : 'adminPartnerNo', { name: esc(rowName(target)) })); }
    const cc = /^\/(club_ok|club_no)(?:@\w+)?\s+(\d+)/.exec(text);
    if (cc) { const c = await clubRow(env, Number(cc[2])); if (!c) return bot.send(chat, t(lang, 'adminNoUser', { q: cc[2] })); await setClubStatus(env, bot, c, cc[1] === 'club_ok'); return bot.send(chat, t(lang, cc[1] === 'club_ok' ? 'adminClubOk' : 'adminClubNo', { name: esc(c.name) })); }
    if (/^\/clubs/.test(text)) { const list = await listClubsAdmin(env); return bot.send(chat, list.length ? t(lang, 'adminClubs', { list: list.map(x => `• #${x.id} ${esc(x.name)}${x.city ? ' (' + esc(x.city) + ')' : ''} — ${x.status} · ${x.members} · ${esc(x.owner)}${x.ownerUsername ? ' @' + esc(x.ownerUsername) : ''}`).join('\n') }) : t(lang, 'adminClubsNone')); }
    if (/^\/partners/.test(text)) { const list = await listPartners(env); return bot.send(chat, list.length ? t(lang, 'adminPartners', { list: list.map(x => `• ${esc(x.name)}${x.username ? ' @' + esc(x.username) : ''} — ${x.status}${x.stats ? ` · ${x.stats.invited} / ${x.stats.qualified} · ${x.stats.earnedStars}⭐` : ''}`).join('\n') }) : t(lang, 'adminPartnersNone')); }
    if (/^\/grants/.test(text)) { const list = await listGrants(env); return bot.send(chat, list.length ? t(lang, 'adminGrants', { list: list.map(x => `• ${esc(x.name)}${x.username ? ' @' + esc(x.username) : ''} — ${fmtDate(x.until / 1000, lang)}`).join('\n') }) : t(lang, 'adminNone')); }
  }
  // partners can write to the team straight through the bot: the text is forwarded to the admins
  const pr = await partnerRow(env, u.id);
  if (pr && pr.status === 'active' && !text.startsWith('/')) {
    for (const adm of String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean)) { const a = await userRow(env, adm); await bot.send(adm, t(pickLang(a && a.lang), 'adminFwd', { name: esc(displayName(u)), username: u.username ? ' @' + esc(u.username) : '', id: u.id, text: esc(text).slice(0, 3000) })); }
    return bot.send(chat, t(lang, 'fwd'));
  }
  return bot.send(chat, t(lang, 'unknown'), play);
}
async function acceptFriend(env, bot, chat, u, lang, code, play) {
  const inv = await env.DB.prepare('SELECT tg_id FROM invites WHERE code = ?1').bind(code).first();
  if (!inv) return bot.send(chat, t(lang, 'inviteNotFound'), play);
  if (inv.tg_id === u.id) return bot.send(chat, t(lang, 'friendSelf'), play);
  const isNew = await befriend(env, u.id, inv.tg_id);
  const inviter = await userRow(env, inv.tg_id);
  await bot.send(chat, t(lang, 'friendAccepted', { name: esc(rowName(inviter) || '…') }), play);
  if (isNew && inviter) { const il = pickLang(inviter.lang); await bot.send(inv.tg_id, t(il, 'friendJoined', { name: esc(displayName(u)) }), bot.playButton(t(il, 'play'), env.APP_URL)); }
}
async function joinLobby(env, bot, chat, u, lang, code) {
  const lobby = await env.DB.prepare('SELECT code, status, host_id FROM lobbies WHERE code = ?1').bind(code).first();
  if (!lobby) return bot.send(chat, t(lang, 'lobbyNotFound', { code }));
  if (lobby.status !== 'open' && lobby.status !== 'dealt') return bot.send(chat, t(lang, 'lobbyClosed', { code })); // seats can still be taken while the host deals; closed once the game runs
  const inserted = await seatPlayer(env, bot, code, u, lang);
  if (inserted === 'host') return bot.send(chat, t(lang, 'hostSelf', { code }), bot.playButton(t(lang, 'play'), env.APP_URL));
  if (inserted === 'full') return bot.send(chat, t(lang, 'lobbyClosed', { code }), bot.playButton(t(lang, 'play'), env.APP_URL));
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3 AND status = ?4').bind('accepted', code, u.id, 'pending').run();
  if (isAuto(lobby.host_id)) await autoTables.poll(env, bot, lobby);
  await bot.send(chat, t(lang, inserted ? (isAuto(lobby.host_id) ? 'autoJoined' : 'joined') : 'alreadyJoined', { code }), tableButton(env, lang, code));
}
async function onPreCheckout(env, bot, q) {
  const p = await env.DB.prepare('SELECT id, status, stars FROM purchases WHERE payload = ?1').bind(q.invoice_payload || '').first();
  const ok = !!p && p.status === 'pending' && q.currency === 'XTR' && Number(q.total_amount) === p.stars;
  const lang = pickLang(q.from && q.from.language_code);
  return bot.call('answerPreCheckoutQuery', ok ? { pre_checkout_query_id: q.id, ok: true } : { pre_checkout_query_id: q.id, ok: false, error_message: t(lang, 'payFail') });
}
async function onPaid(env, bot, msg) {
  const sp = msg.successful_payment; const u = msg.from || {}; const lang = pickLang(u.language_code);
  const pend = await env.DB.prepare('SELECT id, tg_id, kind, item FROM purchases WHERE payload = ?1 AND status = ?2').bind(sp.invoice_payload || '', 'pending').first();
  const r = await env.DB.prepare('UPDATE purchases SET status = ?1, charge_id = ?2, paid_at = ?3 WHERE payload = ?4 AND status = ?5')
    .bind('paid', sp.telegram_payment_charge_id || null, now(), sp.invoice_payload || '', 'pending').run();
  if (!(r.meta && r.meta.changes > 0)) { // unknown payload: still record it so nothing paid is ever lost
    await env.DB.prepare('INSERT OR IGNORE INTO purchases (tg_id, kind, item, stars, payload, status, charge_id, created_at, paid_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)')
      .bind(u.id, 'unknown', 'unknown', Number(sp.total_amount) || 0, sp.invoice_payload || ('orphan_' + randomId(6)), 'paid', sp.telegram_payment_charge_id || null, now()).run();
  } else if (pend && pend.kind === 'emeralds' && isPack(pend.item)) { // v63: the emeralds land on the account (this row just turned paid — a repeated update cannot credit twice)
    const pk = PACK[pend.item]; const ts = now();
    const earlier = await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases WHERE tg_id = ?1 AND kind = 'emeralds' AND item = ?2 AND status = 'paid' AND id != ?3").bind(pend.tg_id, pend.item, pend.id).first('n');
    const g = packGrant(pk, !earlier);
    const stmts = changeStmts(env, pend.tg_id, g.emeralds, 'pack', pend.item, ts); if (g.bonus) stmts.push(...changeStmts(env, pend.tg_id, g.bonus, 'bonus', pend.item, ts));
    await env.DB.batch(stmts);
    const balance = await balanceOf(env, pend.tg_id);
    return bot.send(msg.chat.id, t(lang, 'emPaid', { n: g.total, bonus: g.bonus ? t(lang, 'emBonus', { b: g.bonus }) : '', balance }), bot.playButton(t(lang, 'play'), env.APP_URL));
  }
  return bot.send(msg.chat.id, t(lang, 'paid'), bot.playButton(t(lang, 'play'), env.APP_URL));
}

/* ---------- Mini App API ---------- */
async function auth(env, body) {
  const v = (body && typeof body === 'object' && VERIFIED.get(body)) || await verifyInitData(body && body.initData, env.BOT_TOKEN);
  if (!v) return null;
  await touchUser(env, v.user);
  return v;
}
/* v75: where the player opens the app from — Cloudflare's geolocation of the request (country code, city). A hint for the profile only; nothing is stored from it by itself */
const CC_RE = /^[A-Z]{2}$/;
function geoOf(req, g) {
  const cf = (req && req.cf) || {}; const cc = String((g && g.country) || cf.country || '').toUpperCase();
  return { country: CC_RE.test(cc) && cc !== 'T1' && cc !== 'XX' ? cc : '', city: cleanStr(String(cf.city || '')).slice(0, 48) };
}
async function apiMe(env, bot, body, geo) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const [owned, rating, code, username] = await Promise.all([ownedFor(env, v.user.id), ratingFor(env, v.user.id), inviteCodeFor(env, v.user.id), botUsername(env, bot)]);
  const u = v.user;
  await trackApp(env, u, v.startParam);
  if (isAdmin(env, u.id)) owned.allUntil = Math.max(owned.allUntil || 0, Date.now() + 3650 * 86400000); // admins own everything
  try { await Promise.race([chats.onEnter(env, bot, u), new Promise(r => setTimeout(r, 2500))]); } catch (e) { console.error('chats enter', e && e.stack || e); } // v92: the clubs of his chats, before his club is read
  const credits = await creditsFor(env, u.id); const club = await membershipOf(env, u.id);
  const partner = club && club.owner_id ? await env.DB.prepare('SELECT 1 FROM partners WHERE tg_id = ?1 AND status = ?2').bind(club.owner_id, 'active').first() : null;
  if (typeof body.city === 'string') { const city = cleanStr(body.city.trim()).slice(0, 48); /* v85: others see it (seats, the city rating) */ await env.DB.prepare('INSERT INTO user_cities (tg_id, city, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET city = ?2, updated_at = ?3').bind(u.id, city, now()).run(); }
  if (typeof body.country === 'string') { const cc = body.country.trim().toUpperCase(); if (cc === '' || CC_RE.test(cc)) await env.DB.prepare('INSERT INTO user_countries (tg_id, country, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET country = ?2, updated_at = ?3').bind(u.id, cc, now()).run(); } // v75: the profile's country (the app fills it from geo at the first open)
  const table = await tableOf(env, u.id); const invites = await pendingInvites(env, u.id);
  const sz = seasonNow(env); const peak = await peakOf(env, v.user.id, sz, rating);
  const borrow = await borrowsSkins(env, u.id); // v63: a tournament participant wears any Epic skin while the games are on
  const skins = { owned: await ownedSkins(env, u.id, isAdmin(env, u.id), borrow ? epicSkinIds() : []), equipped: await equippedSkins(env, u.id), borrowed: borrow ? borrow.until : 0 }; // v56
  Object.assign(skins, await mySerialsInfo(env, u.id)); // v69: the numbers of my numbered copies, how many are sold
  const emeralds = await emeraldsInfo(env, u.id); // v63
  const tournament = await tournamentBrief(env, u.id);
  const official = await officialInfo(env, u.id); // v77
  return json({ ok: true, gift: await giftOf(env, u.id), official, geo: geo || { country: '', city: '' }, season: seasonInfo(sz), peak, skins, favCard: await favCardOf(env, u.id), emeralds, tournament, table, invites, user: { id: u.id, name: displayName(u), username: u.username || '', lang: u.language_code || '', photo: u.photo_url || '' }, owned, rating, startParam: v.startParam, bot: username, invite: { code, link: `https://t.me/${username}?start=friend_${code}`, ref: `https://t.me/${username}?start=ref_${code}` }, admin: isAdmin(env, u.id), discord: discordReady(env), channel: env.CHANNEL_ID && /^@\w{4,}$/.test(env.CHANNEL_ID) ? 'https://t.me/' + env.CHANNEL_ID.slice(1) : '', credits, club: club ? { id: club.club_id, role: club.role, name: club.name, city: club.city || '', logo: club.logo || '', partner: !!partner } : null });
}
/* a Mini App opened directly with ?startapp=ref_<code> (no /start in the bot): attribute if this account is brand new */
async function apiRefAttach(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{6,10}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const u = await env.DB.prepare('SELECT created_at FROM users WHERE tg_id = ?1').bind(v.user.id).first();
  const fresh = u && now() - u.created_at < 600;
  const existing = await env.DB.prepare('SELECT ref_by FROM referrals WHERE tg_id = ?1').bind(v.user.id).first();
  if (!fresh || existing) return json({ ok: true, attached: false });
  const done = await attachReferral(env, bot, v.user, code, pickLang(v.user.language_code));
  return json({ ok: true, attached: done, welcomeDays: REF_WELCOME_DAYS });
}
async function apiReferrals(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const [code, username, st] = await Promise.all([inviteCodeFor(env, v.user.id), botUsername(env, bot), referralStats(env, v.user.id)]);
  return json(Object.assign({ ok: true, code, link: `https://t.me/${username}?start=ref_${code}`, welcomeDays: REF_WELCOME_DAYS }, st));
}
async function apiPartner(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  let p = await partnerRow(env, v.user.id);
  if (action === 'apply') {
    if (p && p.status === 'active') return json({ ok: true, status: 'active' });
    const name = String(body.name || displayName(v.user)).slice(0, 80), channel = String(body.channel || '').slice(0, 160), audience = String(body.audience || '').slice(0, 160);
    await env.DB.prepare('INSERT INTO partners (tg_id, status, name, channel, audience, share, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 20, ?6) ON CONFLICT(tg_id) DO UPDATE SET status = ?2, name = ?3, channel = ?4, audience = ?5, created_at = ?6').bind(v.user.id, 'pending', name, channel, audience, now()).run();
    const lang = pickLang(v.user.language_code);
    await bot.send(v.user.id, t(lang, 'partnerApplied'));
    for (const adm of String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean)) { const a = await userRow(env, adm); await bot.send(adm, t(pickLang(a && a.lang), 'adminPartnerNew', { name: esc(name), username: v.user.username ? ' @' + esc(v.user.username) : '', channel: esc(channel || '—'), audience: esc(audience || '—'), id: v.user.id })); }
    p = await partnerRow(env, v.user.id);
  }
  const [code, username] = await Promise.all([inviteCodeFor(env, v.user.id), botUsername(env, bot)]);
  const share = p ? p.share : 20;
  const stats = p && p.status === 'active' ? await partnerStats(env, v.user.id, share) : null;
  let club = null;
  if (p && p.status === 'active') { // partners always have a club (created on approval; repaired here if it is missing)
    try { club = await partnerClub(env, bot, Object.assign({ tg_id: v.user.id, lang: v.user.language_code, first_name: v.user.first_name, last_name: v.user.last_name, username: v.user.username }, await userRow(env, v.user.id) || {}), p); } catch (e) { console.error('partner club', e); }
    if (club) club = { id: club.id, name: club.name };
  }
  return json({ ok: true, status: p ? p.status : 'none', share, name: p ? p.name : '', channel: p ? p.channel : '', link: `https://t.me/${username}?start=ref_${code}`, appLink: `${env.APP_URL}?startapp=ref_${code}`, stats, minPayout: 1000, support: env.SUPPORT_USERNAME || username, club });
}
/* an approved partner gets a club straight away: their pending club is approved, otherwise one is created from the application (name, channel link) */
async function partnerClub(env, bot, target, p) {
  const mine = await membershipOf(env, target.tg_id);
  if (mine) return { id: mine.club_id, name: mine.name, created: false };
  const own = await env.DB.prepare('SELECT * FROM clubs WHERE owner_id = ?1 AND status != ?2 ORDER BY created_at DESC LIMIT 1').bind(target.tg_id, 'rejected').first();
  if (own) { if (own.status !== 'active') await setClubStatus(env, bot, own, true); else await addMember(env, own.id, target.tg_id, 'owner'); return { id: own.id, name: own.name, created: false }; }
  const f = cleanClubFields({ name: (p && p.name) || rowName(target) || ('Club ' + target.tg_id), link: /^(https?:\/\/|@|t\.me)/i.test(String((p && p.channel) || '')) ? p.channel : '' });
  if (f.name.length < 2) f.name = 'Club ' + target.tg_id;
  const ins = await env.DB.prepare('INSERT INTO clubs (name, city, about, link, logo, owner_id, status, created_at, approved_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)').bind(f.name, '', '', f.link, '', target.tg_id, 'active', now()).run();
  const id = ins.meta.last_row_id;
  await addMember(env, id, target.tg_id, 'owner'); await clubSystem(env, id, '🏛');
  return { id, name: f.name, created: true };
}
async function setPartner(env, bot, target, approve) {
  const lang = pickLang(target.lang);
  if (approve) {
    await env.DB.prepare('INSERT INTO partners (tg_id, status, name, share, created_at, approved_at) VALUES (?1, ?2, ?3, 20, ?4, ?4) ON CONFLICT(tg_id) DO UPDATE SET status = ?2, approved_at = ?4').bind(target.tg_id, 'active', rowName(target), now()).run();
    const p = await partnerRow(env, target.tg_id);
    await bot.send(target.tg_id, t(lang, 'partnerApproved', { share: p.share }), bot.playButton(t(lang, 'play'), env.APP_URL));
    let club = null; try { club = await partnerClub(env, bot, target, p); } catch (e) { console.error('partner club', e); }
    if (club && club.created) { try { await bot.send(target.tg_id, t(lang, 'partnerClub', { name: esc(club.name) }), bot.playButton(t(lang, 'play'), env.APP_URL)); } catch (e) {} }
  } else {
    await env.DB.prepare('UPDATE partners SET status = ?1 WHERE tg_id = ?2').bind('rejected', target.tg_id).run();
    await bot.send(target.tg_id, t(lang, 'partnerRejected'));
  }
}
async function listPartners(env) {
  const rows = (await env.DB.prepare('SELECT p.*, u.username, u.first_name, u.last_name FROM partners p LEFT JOIN users u ON u.tg_id = p.tg_id ORDER BY p.created_at DESC LIMIT 100').all()).results || [];
  const out = [];
  for (const r of rows) out.push({ tgId: r.tg_id, name: rowName(r) || r.name || String(r.tg_id), username: r.username || '', status: r.status, share: r.share, channel: r.channel || '', audience: r.audience || '', at: r.created_at * 1000, stats: r.status === 'active' ? await partnerStats(env, r.tg_id, r.share) : null });
  return out;
}
async function apiAdminPartners(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'admin' }); return json({ ok: false, error: 'forbidden' }, 403); }
  if (action !== 'list' && action !== 'grants') { secAudit(env, v.user.id, 'app_partner', { detail: action }); if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423); }
  if (action === 'list') return json({ ok: true, partners: await listPartners(env) });
  const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  await setPartner(env, bot, target, !!body.approve);
  return json({ ok: true, partners: await listPartners(env) });
}
async function apiProfile(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const id = Number(body.tgId); if (!id) return json({ ok: false, error: 'bad_id' }, 400);
  const d = await profileData(env, id); if (!d) return json({ ok: false, error: 'not_found' }, 404);
  const isFriend = !!(await env.DB.prepare('SELECT 1 FROM friends WHERE tg_id = ?1 AND friend_id = ?2').bind(v.user.id, id).first());
  return json(Object.assign({ ok: true }, d, { isFriend, grant: !!(await grantFor(env, id)) }));
}
/* a player's public game profile: rating, per-role results, recent games, win streaks, club (the app's profile screen and Discord /stats) */
/* v76: the favourite card on the profile — a role id (letters and _), or null for «the best card» */
const FAV_RE = /^[a-z_]{3,24}$/;
async function favCardOf(env, id) { const r = await env.DB.prepare('SELECT role FROM user_fav_card WHERE tg_id = ?1').bind(id).first(); return r && FAV_RE.test(r.role) ? r.role : null; }
async function apiFavCard(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const role = body.role == null || body.role === '' ? null : String(body.role);
  if (role && !FAV_RE.test(role)) return json({ ok: false, error: 'bad_role' }, 400);
  if (role) await env.DB.prepare('INSERT INTO user_fav_card (tg_id, role, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET role = ?2, updated_at = ?3').bind(v.user.id, role, now()).run();
  else await env.DB.prepare('DELETE FROM user_fav_card WHERE tg_id = ?1').bind(v.user.id).run();
  return json({ ok: true, fav: role });
}
async function profileData(env, id) {
  const u = await userRow(env, id); if (!u) return null;
  const seen = await env.DB.prepare('SELECT seen_at, created_at FROM users WHERE tg_id = ?1').bind(id).first();
  const rating = await ratingFor(env, id);
  const rows = (await env.DB.prepare("SELECT game_id, mode, winner, summary, created_at FROM games WHERE summary LIKE ?1 ORDER BY created_at DESC LIMIT 300").bind('%"tgId":' + id + ',%').all()).results || [];
  const byRole = {}; const recent = [];
  for (const g of rows) {
    let players = []; try { players = JSON.parse(g.summary || '[]'); } catch (e) { continue; }
    const p = players.find(x => Number(x.tgId) === id); if (!p) continue;
    const r = byRole[p.roleId] = byRole[p.roleId] || { roleId: p.roleId, games: 0, wins: 0, points: 0 };
    r.games++; if (p.won) r.wins++; r.points += Number(p.points) || 0;
    if (recent.length < 12) recent.push({ at: g.created_at * 1000, mode: g.mode, roleId: p.roleId, won: !!p.won, points: Number(p.points) || 0, n: players.length, winner: g.winner });
  }
  const roles = Object.values(byRole).sort((a, b) => b.wins - a.wins || b.games - a.games || b.points - a.points);
  const ts = now();
  const club = await membershipOf(env, id);
  const loc = await env.DB.prepare('SELECT (SELECT city FROM user_cities WHERE tg_id = ?1) AS city, (SELECT country FROM user_countries WHERE tg_id = ?1) AS country').bind(id).first(); // v75
  return { user: { tgId: id, name: rowName(u), username: u.username || '', photo: u.photo_url || '', lang: u.lang || 'ru', online: ts - (seen.seen_at || 0) <= ONLINE_SEC, seenAgo: Math.max(0, ts - (seen.seen_at || 0)), since: (seen.created_at || 0) * 1000, club: club ? club.name : '', clubLogo: club ? club.logo || '' : '', city: (loc && loc.city) || '', country: (loc && loc.country) || '' },
    rating: Object.assign({}, rating, { points: 1000 + rating.points }), roles, recent, streaks: await streaksOf(env, id), peak: await peakOf(env, id, seasonNow(env), rating), season: seasonInfo(seasonNow(env)), skins: await equippedSkins(env, id), fav: await favCardOf(env, id), serials: await wornSerials(env, id), official: (await officialSet(env)).has(id) }; // v77: the official host's mark
}
/* ---------- v56 card skins (skins.js) ---------- */
const epicSkinIds = () => Object.keys(SKINS).filter(id => SKINS[id].rarity === 'epic');
/* New Year 2027: the gift box of the app */
async function apiGiftOpen(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401); const r = await openGift(env, v.user.id); if (!r.ok) return json(r, 404);
  const borrow = await borrowsSkins(env, v.user.id); return json({ ok: true, skin: r.skin, skins: { owned: await ownedSkins(env, v.user.id, isAdmin(env, v.user.id), borrow ? epicSkinIds() : []), equipped: r.equipped } });
}
async function apiSkinEquip(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const borrow = await borrowsSkins(env, v.user.id); // v63: the tournament's weekend — any Epic skin
  const r = await equipSkin(env, v.user.id, body.role, body.skin == null ? null : String(body.skin), isAdmin(env, v.user.id), now(), borrow ? epicSkinIds() : []);
  if (!r.ok) return json(r, 400);
  return json({ ok: true, equipped: await equippedSkins(env, v.user.id) });
}
/* ---------- v63 emeralds: the balance and the ledger; an Epic skin for emeralds ---------- */
async function apiEmeralds(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  return json(Object.assign({ ok: true }, await emeraldsInfo(env, v.user.id), { ledger: await ledgerOf(env, v.user.id, 30), packs: EM_PACKS }));
}
/* v69: the numbers of the numbered copies a player wears (for his public profile) */
async function wornSerials(env, id) { const worn = await equippedSkins(env, id); return (await serialsOf(env, [id], x => isAdmin(env, x), { [id]: worn }))[id] || {}; }
/* v69: the numbers of a player's numbered copies (admins: 000000 for the ones they have no bought copy of) and how many are sold */
async function mySerialsInfo(env, tgId) {
  const admin = isAdmin(env, tgId); const mine = (await serialsOf(env, [tgId]))[tgId] || {};
  if (admin) for (const id of Object.keys(SKINS)) if (isNumbered(id) && mine[id] == null) mine[id] = 0;
  return { serials: mine, sold: await skinCounters(env) };
}
async function apiSkinBuy(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const skin = String(body.skin || ''); if (!isSkin(skin)) return json({ ok: false, error: 'bad_skin' }, 400);
  const itemPrice = isFrame(skin) ? framePrice(env) : skinPrice(env, SKINS[skin].rarity); // v74: frames have their own price
  if (itemPrice == null || SKINS[skin].season) return json({ ok: false, error: 'not_for_sale' }, 400); // Epic and Mythic are sold; the season's reward is earned; rooms are not
  const admin = isAdmin(env, v.user.id);
  const own = (await ownedSkins(env, v.user.id, false)).includes(skin); if (own || admin) return json({ ok: true, owned: true, balance: await balanceOf(env, v.user.id), skins: Object.assign({ owned: await ownedSkins(env, v.user.id, admin, (await borrowsSkins(env, v.user.id)) ? epicSkinIds() : []), equipped: await equippedSkins(env, v.user.id) }, await mySerialsInfo(env, v.user.id)) });
  const price = itemPrice; const balance = await balanceOf(env, v.user.id);
  if (balance < price) return json({ ok: false, error: 'not_enough', price, balance, short: price - balance }, 402);
  const ts = now();
  try { await env.DB.batch([...changeStmts(env, v.user.id, -price, 'skin', skin, ts), ...buySkinStmts(env, v.user.id, skin, 'em_' + randomId(10), ts)]); }
  catch (e) { return json({ ok: false, error: 'busy' }, 409); } // a numbered copy bought twice at once: the second transaction fails as a whole (nothing charged)
  secAudit(env, v.user.id, 'skin_buy', { detail: skin });
  const info = await mySerialsInfo(env, v.user.id);
  return json({ ok: true, bought: skin, price, balance: await balanceOf(env, v.user.id), serial: info.serials[skin] != null ? info.serials[skin] : null, skins: Object.assign({ owned: await ownedSkins(env, v.user.id, false, (await borrowsSkins(env, v.user.id)) ? epicSkinIds() : []), equipped: await equippedSkins(env, v.user.id) }, info) });
}
/* ---------- v68: an admin gives a player skins (one, several or all) and can take his gifts back ---------- */
async function playerSkinsView(env, target) {
  return { user: { tgId: target.tg_id, name: rowName(target) || String(target.tg_id), username: target.username || '' }, owned: await ownedSkins(env, target.tg_id, false), gifted: await giftedSkins(env, target.tg_id), equipped: await equippedSkins(env, target.tg_id) };
}
/* give: the skins not owned yet get an admin's gift row (worn at once if the role has none on); the player gets a message in the bot */
async function giveSkins(env, bot, adminId, target, skins) {
  const owned = await ownedSkins(env, target.tg_id, false); const add = [...new Set(skins)].filter(s => isSkin(s) && !owned.includes(s));
  if (!add.length) return [];
  for (let i = 0; i < add.length; i += 40) await env.DB.batch(giftSkinStmts(env, target.tg_id, add.slice(i, i + 40), adminId, now(), randomId(4) + i));
  const lang = pickLang(target.lang);
  const text = add.length === 1 ? t(lang, isRoom(add[0]) ? 'roomGift' : isFrame(add[0]) ? 'frameGift' : isTable(add[0]) ? 'tableGift' : 'skinGift', { skin: esc(skinName(add[0], lang)) }) : t(lang, 'skinGiftMany', { n: add.length }); // v71/v74/v84: a room, a frame and a table have their own words
  try { await bot.send(target.tg_id, text, bot.playButton(t(lang, 'play'), env.APP_URL)); } catch (e) {}
  return add;
}
async function apiAdminSkins(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'skins' }); return json({ ok: false, error: 'forbidden' }, 403); }
  const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  if (action === 'list') return json(Object.assign({ ok: true }, await playerSkinsView(env, target)));
  secAudit(env, v.user.id, 'skin_gift', { detail: `${body.give === false ? '-' : '+'}${String(body.skin || '').slice(0, 40)} → ${target.tg_id}` });
  if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423);
  const want = String(body.skin || ''); const list = want === 'all' ? Object.keys(SKINS) : [want];
  if (!list.every(isSkin)) return json({ ok: false, error: 'bad_skin' }, 400);
  let changed = [];
  if (body.give === false) changed = await takeGiftedSkins(env, target.tg_id, list);
  else changed = await giveSkins(env, bot, v.user.id, target, list);
  return json(Object.assign({ ok: true, changed, give: body.give !== false }, await playerSkinsView(env, target)));
}
/* /skin in the bot (admins): /skin @user — the list; /skin @user <id|all> — give; /skin @user -<id> — take a gift back */
async function onSkinCommand(env, bot, msg) {
  const u = msg.from || {}; const lang = pickLang(u.language_code); const chat = msg.chat.id;
  const m = /^\/skins?(?:@\w+)?\s+(\S+)(?:\s+(-?)([a-z0-9_]{2,40}))?\s*$/.exec(msg.text.trim());
  if (!m) return bot.send(chat, t(lang, 'adminHelpSkins') + '\n\n' + Object.keys(SKINS).map(id => `<code>${id}</code> — ${esc(skinName(id, 'ru'))}`).join('\n'));
  const target = await findUser(env, m[1]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(m[1]) }));
  const who = `${esc(rowName(target) || String(target.tg_id))}${target.username ? ' @' + esc(target.username) : ''}`;
  if (m[3]) {
    const list = m[3] === 'all' ? Object.keys(SKINS) : [m[3]]; if (!list.every(isSkin)) return bot.send(chat, `Нет такого скина: <code>${esc(m[3])}</code>. Список — /skin`);
    secAudit(env, u.id, 'skin_gift', { detail: `${m[2] ? '-' : '+'}${m[3]} → ${target.tg_id}` });
    if (await isLockdown(env)) return bot.send(chat, '🔒 Режим блокировки — изменения отключены.');
    const changed = m[2] ? await takeGiftedSkins(env, target.tg_id, list) : await giveSkins(env, bot, u.id, target, list);
    if (!changed.length) return bot.send(chat, m[2] ? `У ${who} нет такого подарка от админов (купленный или выигранный скин не забирается).` : `У ${who} это уже есть.`);
    return bot.send(chat, `🎁 ${who}: ${m[2] ? 'забрано' : 'выдано'} — ${changed.map(id => esc(skinName(id, 'ru'))).join(', ')}`);
  }
  const view = await playerSkinsView(env, target);
  return bot.send(chat, `🎨 ${who}: скинов ${view.owned.length} из ${Object.keys(SKINS).length}${view.owned.length ? '\n' + view.owned.map(id => `• ${esc(skinName(id, 'ru'))}${view.gifted.includes(id) ? ' 🎁' : ''}${Object.values(view.equipped).includes(id) ? ' (надет)' : ''}`).join('\n') : ''}`);
}
/* ---------- v63 the weekly tournament (tournament.js) ---------- */
/* a line for /api/me and the home screen: the tournament's state and whether I am in */
async function tournamentBrief(env, tgId) {
  const tr = await currentTournament(env); if (!tr || !['reg', 'live'].includes(tr.status)) return null;
  const me = await env.DB.prepare('SELECT role, status FROM tournament_players WHERE tid = ?1 AND tg_id = ?2').bind(tr.id, tgId).first();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM tournament_players WHERE tid = ?1 AND role = 'player' AND status = 'in'").bind(tr.id).first('n');
  const ms = env.TRN_NOW_MS ? Number(env.TRN_NOW_MS) : Date.now();
  return { week: tr.week, status: tr.status, phase: ms >= tr.closes_at * 1000 ? 'over' : ms >= tr.games_at * 1000 ? 'games' : 'reg', mode: tr.mode, scenario: tr.scenario, n: tr.n, fund: tr.fund, round: tr.round || 0, players: n || 0, gamesAt: tr.games_at * 1000, closesAt: tr.closes_at * 1000, me: me ? { in: me.status === 'in', role: me.role } : null };
}
async function apiTournament(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  return json(await tournamentView(env, v.user.id, isAdmin(env, v.user.id)));
}
async function apiTournamentJoin(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const tr = await currentTournament(env); const r = await joinTournament(env, tr, v.user, body);
  if (!r.ok) return json(r, 409);
  return json(Object.assign(r, await tournamentView(env, v.user.id, isAdmin(env, v.user.id))));
}
/* the host of a tournament table opens it in his app: the table becomes his newest open lobby (then /api/lobby returns it) */
async function apiTournamentTable(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const r = await takeTable(env, await currentTournament(env), v.user.id);
  return json(r, r.ok ? 200 : 409);
}
/* ---------- v77 official hosts (official.js) ---------- */
async function apiOfficial(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const admin = isAdmin(env, v.user.id);
  const out = { ok: true, me: await officialInfo(env, v.user.id), list: await officialList(env, false), license: officialLicense(env), limits: officialLimits(env), k: OFFICIAL_RANK_K, balance: await balanceOf(env, v.user.id) };
  if (admin) out.admin = { apps: await pendingApps(env), all: await officialList(env, true), penalties: await penaltiesList(env) };
  return json(out);
}
async function apiOfficialApply(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const r = await applyForm(env, bot, v.user, body, await bannedTg(env, v.user.id));
  if (!r.ok) return json(Object.assign(r, { me: await officialInfo(env, v.user.id) }), 409);
  return json(Object.assign(r, { me: await officialInfo(env, v.user.id) }));
}
async function apiOfficialLicense(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const r = await buyLicense(env, v.user);
  if (r.ok) secAudit(env, v.user.id, 'official_license', { detail: String(r.until) });
  return json(Object.assign(r, { me: await officialInfo(env, v.user.id) }), r.ok ? 200 : r.error === 'not_enough' ? 402 : 409);
}
async function apiOfficialAdmin(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'official' }); return json({ ok: false, error: 'forbidden' }, 403); }
  const action = String(body.action || ''); secAudit(env, v.user.id, 'official_' + action.slice(0, 12), { detail: String(body.q || body.tgId || body.id || '').slice(0, 40) });
  if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423);
  let r;
  if (action === 'approve' || action === 'reject') r = await decideApp(env, bot, Number(body.id) || 0, action === 'approve', v.user.id, body.note);
  else {
    const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
    if (action === 'appoint') r = await appoint(env, bot, v.user.id, target, Number(body.days) || 30);
    else if (action === 'revoke') r = await revokeOfficial(env, bot, target, body.note);
    else if (action === 'punish') { if (isAdmin(env, target.tg_id)) return json({ ok: false, error: 'admin' }, 409); r = await punish(env, bot, v.user.id, target, body.reason, Number(body.days) || 0); }
    else if (action === 'unban') r = await pardon(env, target);
    else return json({ ok: false, error: 'bad_action' }, 400);
    if (r && r.ok) r.target = { tgId: target.tg_id, name: rowName(target), username: target.username || '' };
  }
  if (!r.ok) return json(r, 409);
  return json(Object.assign(r, { admin: { apps: await pendingApps(env), all: await officialList(env, true), penalties: await penaltiesList(env) } }));
}
/* the bot: /official @user [days], /official_off @user, /officials, /cheat @user [days] reason, /uncheat @user */
async function onOfficialCommand(env, bot, msg) {
  const u = msg.from || {}; const lang = pickLang(u.language_code); const chat = msg.chat.id; const text = msg.text.trim();
  if (/^\/officials(?:@\w+)?$/.test(text)) return bot.send(chat, await officialsText(env));
  const m = /^\/(official|official_off|cheat|uncheat)(?:@\w+)?(?:\s+(\S+))?(?:\s+([\s\S]*))?$/.exec(text);
  if (!m || !m[2]) return bot.send(chat, t(lang, 'adminHelpOfficial'));
  const target = await findUser(env, m[2]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(m[2]) }));
  const who = `${esc(rowName(target) || String(target.tg_id))}${target.username ? ' @' + esc(target.username) : ''}`;
  if (m[1] === 'official') { const r = await appoint(env, bot, u.id, target, Number((m[3] || '').trim()) || 30); return bot.send(chat, `🎩 ${who} — официальный ведущий до ${fmtDate(r.until / 1000, 'ru')}.`); }
  if (m[1] === 'official_off') { const r = await revokeOfficial(env, bot, target, ''); return bot.send(chat, r.ok ? `Статус официального ведущего снят: ${who}.` : `${who} не был официальным ведущим.`); }
  if (m[1] === 'uncheat') { const r = await pardon(env, target); return bot.send(chat, r.unbanned ? `Бан снят: ${who}. Обнулённое не возвращается.` : `${who} не заблокирован.`); }
  if (isAdmin(env, target.tg_id)) return bot.send(chat, 'Администратора наказать нельзя.');
  const rest = (m[3] || '').trim(); const dm = /^(\d{1,4})\s+([\s\S]+)$/.exec(rest); const days = dm ? Number(dm[1]) : 0; const reason = dm ? dm[2] : rest;
  if (!reason) return bot.send(chat, 'Укажите причину: /cheat @user [дней] причина');
  const r = await punish(env, bot, u.id, target, reason, days);
  return bot.send(chat, `⛔ ${who}: бан ${r.forever ? 'навсегда' : 'до ' + fmtDate(r.until / 1000, 'ru')}, обнулено — ${r.emeralds} 💎, предметов за изумруды: ${r.items}, рейтинг (было ${1000 + r.rating}) → 1000, статус ведущего и турнир сняты.`);
}
async function apiTournamentAdmin(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'tournament' }); return json({ ok: false, error: 'forbidden' }, 403); }
  const action = String(body.action || '');
  secAudit(env, v.user.id, 'tournament', { detail: action }); if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423);
  let tr = await currentTournament(env); let r = { ok: true };
  if (action === 'open') { tr = await openTournament(env, bot, body); r = { ok: true, week: tr.week }; }
  else if (action === 'settings') r = await setTournament(env, tr, body);
  else if (action === 'draw') r = await drawRound(env, bot, tr, { final: !!body.final });
  else if (action === 'host') r = tr ? await setTableHost(env, bot, tr, Number(body.round) || tr.round, Number(body.idx) || 0, Number(body.tgId) || 0) : { ok: false, error: 'closed' };
  else if (action === 'close') r = await closeTournament(env, bot, tr, displayName(v.user));
  else if (action === 'kick') { if (!tr) r = { ok: false, error: 'closed' }; else { await env.DB.prepare("UPDATE tournament_players SET status = 'out', updated_at = ?3 WHERE tid = ?1 AND tg_id = ?2").bind(tr.id, Number(body.tgId) || 0, now()).run(); r = { ok: true }; } }
  else return json({ ok: false, error: 'bad_action' }, 400);
  if (!r.ok) return json(r, 409);
  return json(Object.assign(r, await tournamentView(env, v.user.id, true)));
}
/* ---------- v88: an admin adds or takes away rating points — from a player's profile in the app or with /rating in the bot ----------
   the rating moves at once (and the leaderboard with it), the player gets a message, every change is logged (rating_grants) */
const RATING_ADMIN_MAX = 1000;
async function ratingView(env, target) {
  const r = await ratingFor(env, target.tg_id);
  const log = ((await env.DB.prepare('SELECT delta, reason, created_at FROM rating_grants WHERE tg_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 10').bind(target.tg_id).all()).results || []).map(x => ({ delta: x.delta, reason: x.reason || '', at: x.created_at * 1000 }));
  return { user: { tgId: target.tg_id, name: rowName(target) || String(target.tg_id), username: target.username || '' }, rating: { points: 1000 + r.points, games: r.games, wins: r.wins }, log };
}
async function grantRating(env, bot, adminId, target, delta, reason) {
  delta = Math.round(Number(delta) || 0); if (!delta || Math.abs(delta) > RATING_ADMIN_MAX) return { ok: false, error: 'bad_delta' };
  const before = await ratingFor(env, target.tg_id); const rating = 1000 + before.points + delta;
  if (rating < 0) return { ok: false, error: 'too_low', rating: 1000 + before.points };
  const ts = now(); const why = cleanStr(String(reason || '').replace(/\s+/g, ' ').trim()).slice(0, 120);
  await env.DB.batch([...ratingStmts(env, target.tg_id, delta, 0, 0, 0, ts), env.DB.prepare('INSERT INTO rating_grants (tg_id, admin_id, delta, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(target.tg_id, adminId, delta, why || null, ts)]);
  await dropLeaderboard(env);
  secAudit(env, adminId, 'rating', { detail: `${target.tg_id} ${delta > 0 ? '+' : ''}${delta}` });
  const lang = pickLang(target.lang); const a = rankIdx(1000 + before.points, before.games), b = rankIdx(rating, before.games);
  bg(env, (async () => { // after the answer: the player's message and, the first time a rank is reached, the rank message
    try { await bot.send(target.tg_id, t(lang, 'ratingAdmin', { delta: (delta > 0 ? '+' : '') + delta, rating, reason: why ? t(lang, 'ratingAdminWhy', { reason: esc(why) }) : '' }), bot.playButton(t(lang, 'play'), env.APP_URL)); } catch (e) {}
    if (b > a) { try { await noteRankUp(env, bot, target.tg_id, b, a, rating); } catch (e) {} }
  })());
  return { ok: true, delta, rating };
}
async function apiAdminRating(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'rating' }); return json({ ok: false, error: 'forbidden' }, 403); }
  const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  if (action === 'set') {
    if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423);
    const r = await grantRating(env, bot, v.user.id, target, body.delta, body.reason); if (!r.ok) return json(r, 400);
    return json(Object.assign({ ok: true, granted: { delta: r.delta, rating: r.rating } }, await ratingView(env, target)));
  }
  return json(Object.assign({ ok: true }, await ratingView(env, target)));
}
/* /rating in the bot (admins): /rating @user — the rating and the last changes; /rating @user +50 [reason] — add (or −50 take away) */
async function onRatingCommand(env, bot, msg) {
  const u = msg.from || {}; const lang = pickLang(u.language_code); const chat = msg.chat.id;
  const m = /^\/rating(?:@\w+)?\s+(\S+)(?:\s+([+\-\u2212]?\d{1,5}))?(?:\s+([\s\S]+))?$/.exec(msg.text.trim());
  if (!m) return bot.send(chat, t(lang, 'adminHelpRating'));
  const target = await findUser(env, m[1]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(m[1]) }));
  const who = `${esc(rowName(target) || String(target.tg_id))}${target.username ? ' @' + esc(target.username) : ''}`;
  if (m[2] == null) { const vw = await ratingView(env, target); return bot.send(chat, `⭐ ${who}: <b>${vw.rating.points}</b> · ${vw.rating.games} 🎲${vw.log.length ? '\n' + vw.log.map(x => `${x.delta > 0 ? '+' : ''}${x.delta}${x.reason ? ' — ' + esc(x.reason) : ''}`).join('\n') : ''}`); }
  if (await isLockdown(env)) return bot.send(chat, LOCKED_TEXT);
  const r = await grantRating(env, bot, u.id, target, Number(m[2].replace('\u2212', '-')), m[3] || '');
  if (!r.ok) return bot.send(chat, r.error === 'too_low' ? t(lang, 'ratingTooLow', { rating: r.rating }) : t(lang, 'adminHelpRating'));
  return bot.send(chat, `⭐ ${who}: ${r.delta > 0 ? '+' : ''}${r.delta} → <b>${r.rating}</b>`);
}
/* /emeralds in the bot (admins): a balance, or a change with a signed number */
async function onEmeraldsCommand(env, bot, msg) {
  const u = msg.from || {}; const lang = pickLang(u.language_code); const chat = msg.chat.id;
  const m = /^\/emeralds(?:@\w+)?\s+(\S+)(?:\s+([+-]?\d{1,7}))?/.exec(msg.text.trim());
  if (!m) return bot.send(chat, t(lang, 'adminHelpEmeralds'));
  const target = await findUser(env, m[1]); if (!target) return bot.send(chat, t(lang, 'adminNoUser', { q: esc(m[1]) }));
  if (m[2] == null) return bot.send(chat, `💎 ${esc(rowName(target) || String(target.tg_id))}${target.username ? ' @' + esc(target.username) : ''}: <b>${await balanceOf(env, target.tg_id)}</b> 💎`);
  const delta = Number(m[2]); if (!delta) return bot.send(chat, t(lang, 'adminHelpEmeralds'));
  const bal = await balanceOf(env, target.tg_id); if (bal + delta < 0) return bot.send(chat, `На счету только ${bal} 💎 — списать ${-delta} нельзя.`);
  await env.DB.batch(changeStmts(env, target.tg_id, delta, 'admin', 'admin:' + u.id, now()));
  const balance = await balanceOf(env, target.tg_id);
  try { await bot.send(target.tg_id, t(pickLang(target.lang), 'emAdmin', { delta: (delta > 0 ? '+' : '') + delta, balance }), bot.playButton(t(pickLang(target.lang), 'play'), env.APP_URL)); } catch (e) {}
  return bot.send(chat, `💎 ${esc(rowName(target) || String(target.tg_id))}: ${delta > 0 ? '+' : ''}${delta} → <b>${balance}</b> 💎`);
}
async function apiSkinsOf(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!Array.isArray(body.ids)) return json({ ok: false, error: 'bad_ids' }, 400);
  const skins = await equippedOf(env, body.ids);
  return json({ ok: true, skins, serials: await serialsOf(env, body.ids, id => isAdmin(env, id), skins) }); // v69: the numbers of the numbered copies they wear
}
async function apiPlayers(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const limit = Math.max(1, Math.min(100, Number(body.limit) || 50)), offset = Math.max(0, Number(body.offset) || 0);
  const q = String(body.q || '').trim().replace(/^@/, '').toLowerCase().replace(/[%_]/g, '');
  const cap = q ? q.charAt(0).toUpperCase() + q.slice(1) : '';
  const where = q ? 'WHERE (lower(u.username) LIKE ?3 OR lower(u.first_name) LIKE ?3 OR u.first_name LIKE ?4 OR u.first_name LIKE ?5)' : '';
  const args = q ? [limit, offset, q + '%', cap + '%', q.toUpperCase() + '%'] : [limit, offset];
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u ${where}`).bind(...args.slice(2)).first('n');
  const online = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE seen_at > ?1').bind(now() - ONLINE_SEC).first('n');
  const rows = (await env.DB.prepare(`SELECT u.tg_id, u.username, u.first_name, u.last_name, u.photo_url, u.seen_at, u.created_at, r.points, r.games, r.wins, r.hosted FROM users u LEFT JOIN ratings r ON r.tg_id = u.tg_id ${where} ORDER BY u.seen_at DESC LIMIT ?1 OFFSET ?2`).bind(...args).all()).results || [];
  const ts = now(); const mine = new Set((await friendsOf(env, v.user.id)).map(f => f.tgId));
  return json({ ok: true, total, online, offset, players: rows.map(r => ({ tgId: r.tg_id, name: rowName(r), username: r.username || '', photo: r.photo_url || '', online: ts - (r.seen_at || 0) <= ONLINE_SEC, seenAgo: Math.max(0, ts - (r.seen_at || 0)), points: 1000 + (r.points || 0), games: r.games || 0, wins: r.wins || 0, hosted: r.hosted || 0, isFriend: mine.has(r.tg_id), me: r.tg_id === v.user.id })) });
}
async function apiPing(env, bot, body) { const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401); try { await sweepVoice(env); } catch (e) {} if (discordReady(env)) bg(env, sweepPosts(env, bot)); return json({ ok: true, invites: await pendingInvites(env, v.user.id), table: await tableOf(env, v.user.id) }); }
async function apiFriendSearch(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const q = String(body.q || '').trim().replace(/^@/, '').toLowerCase().replace(/[%_]/g, ''); if (q.length < 2) return json({ ok: true, results: [] });
  // SQLite lower()/LIKE are case-insensitive for ASCII only, so non-Latin names are matched by their capitalised form too
  const cap = q.charAt(0).toUpperCase() + q.slice(1);
  const rows = (await env.DB.prepare(`SELECT tg_id, username, first_name, last_name, photo_url, seen_at FROM users WHERE tg_id != ?2 AND (lower(username) LIKE ?1 OR lower(first_name) LIKE ?1 OR first_name LIKE ?4 OR first_name LIKE ?5) ORDER BY (lower(username) = ?3) DESC, seen_at DESC LIMIT 10`).bind(q + '%', v.user.id, q, cap + '%', q.toUpperCase() + '%').all()).results || [];
  const mine = new Set((await friendsOf(env, v.user.id)).map(f => f.tgId));
  const reqs = (await env.DB.prepare('SELECT from_id, to_id, status FROM friend_requests WHERE (from_id = ?1 OR to_id = ?1) AND status = ?2').bind(v.user.id, 'pending').all()).results || [];
  const out = new Set(reqs.filter(r => r.from_id === v.user.id).map(r => r.to_id)), inc = new Set(reqs.filter(r => r.to_id === v.user.id).map(r => r.from_id));
  const ts = now();
  return json({ ok: true, results: rows.map(r => ({ tgId: r.tg_id, name: rowName(r), username: r.username || '', photo: r.photo_url || '', online: ts - (r.seen_at || 0) <= ONLINE_SEC, seenAgo: Math.max(0, ts - (r.seen_at || 0)), isFriend: mine.has(r.tg_id), requested: out.has(r.tg_id), incoming: inc.has(r.tg_id) })) });
}
async function apiFriendRequest(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const target = await userRow(env, Number(body.tgId)); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  const status = await sendRequest(env, bot, v.user, target);
  return json({ ok: true, status });
}
async function apiFriendRequests(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const rows = (await env.DB.prepare(`SELECT r.from_id, r.to_id, r.created_at, u.tg_id, u.username, u.first_name, u.last_name, u.photo_url FROM friend_requests r JOIN users u ON u.tg_id = CASE WHEN r.from_id = ?1 THEN r.to_id ELSE r.from_id END WHERE (r.from_id = ?1 OR r.to_id = ?1) AND r.status = ?2 ORDER BY r.created_at DESC`).bind(v.user.id, 'pending').all()).results || [];
  const item = r => ({ tgId: r.tg_id, name: rowName(r), username: r.username || '', photo: r.photo_url || '', at: r.created_at });
  return json({ ok: true, incoming: rows.filter(r => r.to_id === v.user.id).map(item), outgoing: rows.filter(r => r.from_id === v.user.id).map(item) });
}
async function apiFriendRespond(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const r = await respondRequest(env, bot, v.user, Number(body.tgId), !!body.accept);
  return json({ ok: true, gone: r === 'gone', friend: r === 'gone' ? null : r });
}
async function apiAdmin(env, bot, body, action) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isAdmin(env, v.user.id)) { secEvent(env, 'admin_denied', 'medium', { tg: v.user.id, path: 'admin' }); return json({ ok: false, error: 'forbidden' }, 403); }
  if (action !== 'list' && action !== 'grants') { secAudit(env, v.user.id, 'app_grant', { detail: action }); if (await isLockdown(env)) return json({ ok: false, error: 'lockdown' }, 423); }
  if (action === 'grants') return json({ ok: true, grants: await listGrants(env) });
  const target = await findUser(env, body.q || body.tgId); if (!target) return json({ ok: false, error: 'not_found' }, 404);
  if (action === 'revoke') { await setGrant(env, bot, v.user.id, target, 0, true); return json({ ok: true, revoked: { tgId: target.tg_id, name: rowName(target) }, grants: await listGrants(env) }); }
  const until = await setGrant(env, bot, v.user.id, target, Number(body.days) || 30, false);
  return json({ ok: true, granted: { tgId: target.tg_id, name: rowName(target), username: target.username || '', until: until * 1000 }, grants: await listGrants(env) });
}
/* ---------- friends ---------- */
async function apiFriends(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const [list, code, username] = await Promise.all([friendsOf(env, v.user.id), inviteCodeFor(env, v.user.id), botUsername(env, bot)]);
  return json({ ok: true, friends: list, bot: username, invite: { code, link: `https://t.me/${username}?start=friend_${code}` } });
}
async function apiFriendAccept(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{6,10}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const inv = await env.DB.prepare('SELECT tg_id FROM invites WHERE code = ?1').bind(code).first();
  if (!inv) return json({ ok: false, error: 'not_found' }, 404);
  if (inv.tg_id === v.user.id) return json({ ok: true, self: true });
  const isNew = await befriend(env, v.user.id, inv.tg_id);
  const inviter = await userRow(env, inv.tg_id);
  if (isNew && inviter) { const il = pickLang(inviter.lang); await bot.send(inv.tg_id, t(il, 'friendJoined', { name: esc(displayName(v.user)) }), bot.playButton(t(il, 'play'), env.APP_URL)); }
  return json({ ok: true, isNew, friend: { tgId: inv.tg_id, name: rowName(inviter) } });
}
async function apiFriendRemove(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const fid = Number(body.friendId); if (!fid) return json({ ok: false, error: 'bad_friend' }, 400);
  await env.DB.prepare('DELETE FROM friends WHERE (tg_id = ?1 AND friend_id = ?2) OR (tg_id = ?2 AND friend_id = ?1)').bind(v.user.id, fid).run();
  return json({ ok: true });
}
async function apiFriendInvite(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby || lobby.status !== 'open') return json({ ok: false, error: 'no_lobby' }, 404);
  const kind = body.kind === 'host' ? 'host' : 'friend';
  const ids = (Array.isArray(body.friendIds) ? body.friendIds : []).map(Number).filter(Boolean).slice(0, kind === 'host' ? 1 : 40);
  const mine = new Set((await friendsOf(env, v.user.id)).map(f => f.tgId));
  const sent = [], failed = [];
  const via = {};
  for (const fid of ids) {
    if (!mine.has(fid)) { failed.push({ tgId: fid, error: 'not_friend' }); continue; }
    const fr = await userRow(env, fid); if (!fr) { failed.push({ tgId: fid, error: 'not_found' }); continue; }
    if (kind !== 'host' && await isAtTable(env, lobby.code, fid)) { sent.push(fid); via[fid] = 'seated'; continue; }
    const r = await inviteToTable(env, bot, v.user, fr, lobby.code, kind);
    if (r.ok) { sent.push(fid); via[fid] = r.via; } else failed.push({ tgId: fid, error: r.error || 'send_failed' });
  }
  return json({ ok: true, sent, failed, via });
}
async function apiInvoice(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const kind = String(body.kind || ''), item = String(body.id || '');
  if (!KINDS.includes(kind) || !ID_RE.test(item)) return json({ ok: false, error: 'bad_item' }, 400);
  if (kind === 'emeralds') { // v63: a pack of emeralds — bought any number of times; the first purchase of a pack carries its bonus
    if (!isPack(item)) return json({ ok: false, error: 'bad_item' }, 400);
    const pk = PACK[item]; const first = !(await boughtPacks(env, v.user.id)).includes(item); const g = packGrant(pk, first);
    const title = String(body.title || `${pk.emeralds} 💎`).slice(0, 32), description = String(body.description || 'Mafia Pro').slice(0, 255) || 'Mafia Pro';
    const payload = 'p_' + randomId(12);
    await env.DB.prepare('INSERT INTO purchases (tg_id, kind, item, stars, payload, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(v.user.id, kind, item, pk.stars, payload, 'pending', now()).run();
    const r = await bot.call('createInvoiceLink', { title, description, payload, currency: 'XTR', prices: [{ label: title, amount: pk.stars }] });
    if (!r || !r.ok) return json({ ok: false, error: 'telegram', detail: r && r.description }, 502);
    return json({ ok: true, link: r.result, stars: pk.stars, payload, emeralds: g.emeralds, bonus: g.bonus, first });
  }
  const owned = await ownedFor(env, v.user.id);
  if ((kind === 'role' && owned.roles.includes(item)) || (kind === 'scenario' && owned.scenarios.includes(item)) || (kind === 'pack' && owned.packs.includes(item))) return json({ ok: true, owned: true });
  if (body.useCredit && (kind === 'role' || kind === 'scenario')) { // a free card / scenario earned through referrals
    const c = await creditsFor(env, v.user.id); if (!c[kind]) return json({ ok: false, error: 'no_credit' }, 400);
    await env.DB.prepare('UPDATE credits SET count = count - 1 WHERE tg_id = ?1 AND kind = ?2 AND count > 0').bind(v.user.id, kind).run();
    await env.DB.prepare('INSERT INTO purchases (tg_id, kind, item, stars, payload, status, created_at, paid_at) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?6)').bind(v.user.id, kind, item, 'cr_' + randomId(8), 'reward', now()).run();
    return json({ ok: true, owned: true, credit: true, credits: await creditsFor(env, v.user.id) });
  }
  const amount = stars(env, kind);
  const title = String(body.title || item).slice(0, 32) || item, description = String(body.description || 'Mafia Pro').slice(0, 255) || 'Mafia Pro';
  const payload = 'p_' + randomId(12);
  await env.DB.prepare('INSERT INTO purchases (tg_id, kind, item, stars, payload, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(v.user.id, kind, item, amount, payload, 'pending', now()).run();
  const r = await bot.call('createInvoiceLink', { title, description, payload, currency: 'XTR', prices: [{ label: title, amount }] });
  if (!r || !r.ok) return json({ ok: false, error: 'telegram', detail: r && r.description }, 502);
  return json({ ok: true, link: r.result, stars: amount, payload });
}
async function apiResult(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const gameId = String((body.game || {}).id || '').slice(0, 64); if (!gameId) return json({ ok: false, error: 'bad_game' }, 400);
  return json(await recordResult(env, bot, v.user.id, body.game));
}
/* v91: auto — the game was run by the program (auto.js): the players are its own, nobody is credited for hosting */
async function recordResult(env, bot, hostId, g, auto) {
  const gameId = String(g.id || '').slice(0, 64); const code = g.code && /^[A-Z0-9]{4,8}$/i.test(String(g.code)) ? String(g.code).toUpperCase() : null;
  // anti-cheat: points go only to the host, players seated or dealt at the host's own table, the host's friends, invitees and club mates;
  // anyone else in the report keeps the seat but loses the Telegram id (no rating, no referral reward)
  const allowed = new Set([hostId]);
  if (code) { const lob = await lobbyAny(env, code); if (lob && lob.host_id === hostId) {
    for (const r of (await env.DB.prepare('SELECT tg_id FROM lobby_players WHERE code = ?1').bind(code).all()).results || []) allowed.add(r.tg_id);
    const tr = await tableRow(env, code); if (tr) for (const k of Object.keys(parseJSON(tr.priv, {}) || {})) if (Number(k)) allowed.add(Number(k));
  } }
  for (const r of (await env.DB.prepare('SELECT friend_id AS id FROM friends WHERE tg_id = ?1 UNION SELECT tg_id AS id FROM referrals WHERE ref_by = ?1 UNION SELECT m.tg_id AS id FROM club_members m JOIN club_members me ON me.club_id = m.club_id WHERE me.tg_id = ?1').bind(hostId).all()).results || []) allowed.add(r.id);
  let rejected = 0;
  const players = (Array.isArray(g.players) ? g.players.slice(0, 40) : []).filter(p => p && typeof p === 'object').map(p => {
    let tgId = Number(p.tgId) || null; if (tgId && !allowed.has(tgId)) { tgId = null; rejected++; }
    return { seat: Number(p.seat) || null, name: cleanStr(String(p.name == null ? '' : p.name).slice(0, 64)), tgId, roleId: ID_RE.test(String(p.roleId || '')) ? String(p.roleId) : null, won: !!p.won, points: Math.max(-60, Math.min(90, Number(p.points) || 0)), side: ['city', 'mafia', 'neutral'].includes(p.side) ? p.side : '' };
  });
  if (rejected) secEvent(env, 'result_reject', 'medium', { tg: hostId, path: '/api/game/result', detail: { rejected, code } });
  const gap = env.SEC_RESULT_GAP != null ? Number(env.SEC_RESULT_GAP) || 0 : 120; // seconds: no game is that short
  // v88: the app keeps an unsent result and sends it later (no network at the club, an expired session, the app closed) —
  // such a report carries the game's own start and end, so several games sent together are not taken for a flood
  const ts = now(); const sec = x => { const n = Math.floor(Number(x) / 1000); return n > 0 && n <= ts + 300 && n >= ts - 14 * 86400 ? n : 0; };
  const endedAt = sec(g.endedAt), startedAt = sec(g.startedAt); const late = endedAt > 0 && ts - endedAt > 600;
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM games WHERE host_id = ?1 AND created_at > ?2').bind(hostId, ts - 86400).first();
  const tooMany = !!recent && recent.n >= 40;
  const tooShort = gap > 0 && startedAt > 0 && endedAt > startedAt && endedAt - startedAt < gap; // the game itself lasted less than the gap
  const tooSoon = gap > 0 && !late && !!recent && !!recent.last && ts - recent.last < gap; // a fresh report right after the previous one
  const flood = tooMany || tooShort || tooSoon;
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO games (game_id, host_id, code, mode, players, winner, summary, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
    .bind(gameId, hostId, code, String(g.mode || '').slice(0, 16), players.length, String(g.winner || '').slice(0, 32), JSON.stringify(players).slice(0, 20000), ts).run();
  const first = !!(ins.meta && ins.meta.changes > 0);
  if (flood && first && !auto) secEvent(env, 'result_flood', 'medium', { tg: hostId, path: '/api/game/result', detail: { last24h: recent ? recent.n : 0, short: tooShort || undefined } });
  const ratings = {}; const rankUp = {}; const beforeR = {}; const sz = seasonNow(env); const live = sz.phase === 'live'; // v55: between seasons games count, the rating does not move
  if (first) await trackGameNames(env, players);
  // v88: crediting is recorded per player (game_credits). The first report marks the game as counted; a repeated report of a
  // counted game (the answer never reached the phone, the request was cut off half-way) credits whoever is still missing —
  // from the players stored with the first report, never from the repeat. Nobody is credited twice.
  let counted = false, credit = [];
  if (first) { if (!flood) { await env.DB.prepare('INSERT OR IGNORE INTO game_credits (game_id, tg_id, kind, created_at) VALUES (?1, 0, ?2, ?3)').bind(gameId, 'game', ts).run(); counted = true; credit = players; } }
  else {
    const row = await env.DB.prepare('SELECT host_id, summary FROM games WHERE game_id = ?1').bind(gameId).first();
    if (row && row.host_id === hostId && await env.DB.prepare("SELECT 1 FROM game_credits WHERE game_id = ?1 AND tg_id = 0 AND kind = 'game'").bind(gameId).first()) { counted = true; credit = (parseJSON(row.summary, []) || []).filter(p => p && typeof p === 'object'); }
  }
  if (counted) {
    const done = new Set(((await env.DB.prepare('SELECT tg_id, kind FROM game_credits WHERE game_id = ?1').bind(gameId).all()).results || []).map(r => r.kind + ':' + r.tg_id));
    const once = async (tgId, kind, stmts) => { // the credit row and the rating change commit together: a second attempt fails as a whole
      if (done.has(kind + ':' + tgId)) return false; done.add(kind + ':' + tgId);
      try { await env.DB.batch([env.DB.prepare('INSERT INTO game_credits (game_id, tg_id, kind, created_at) VALUES (?1, ?2, ?3, ?4)').bind(gameId, tgId, kind, ts), ...stmts]); return true; } catch (e) { return false; }
    };
    let moved = false;
    const hb = auto ? null : await ratingFor(env, hostId);
    if (!auto && await once(hostId, 'host', ratingStmts(env, hostId, 0, 0, 0, 1, ts))) { const lv = hostLevel(hb.hosted + 1); if (lv > hostLevel(hb.hosted)) bg(env, noteHostUp(env, bot, hostId, lv)); }
    for (const p of credit) {
      const tgId = Number(p.tgId); if (!tgId) continue;
      const pts = live ? Math.max(-60, Math.min(90, Number(p.points) || 0)) : 0; const before = await ratingFor(env, tgId);
      if (!(await once(tgId, 'player', ratingStmts(env, tgId, pts, 1, p.won ? 1 : 0, 0, ts)))) continue;
      beforeR[tgId] = before; moved = true;
      // v54: a new rank → a mark in the results (rankUp) and, the first time this rank is reached, a message from the bot —
      // v88: the messages go out after the answer, so a slow Telegram cannot hold the result up until the phone gives up
      const a = rankIdx(1000 + before.points, before.games), b = rankIdx(1000 + before.points + pts, before.games + 1);
      if (b > a) { rankUp[tgId] = b; bg(env, noteRankUp(env, bot, tgId, b, a, 1000 + before.points + pts)); }
      try { await qualifyReferral(env, bot, tgId); } catch (e) { console.error('qualify', e); } // usually one lookup: only a referred player's first game does more
    }
    if (moved) await dropLeaderboard(env); // a new result shows on the next request, not after the 10-minute rebuild
  }
  let official = null; // v77: a game at an official host's table — emeralds for the seated players (official.js)
  if (first && counted && code) { try { official = await rewardGame(env, bot, { gameId, hostId, code, players, before: beforeR }); } catch (e) { console.error('official reward', e); } }
  let tournament = null; // v63: a game at a tournament table (the host's own, by its code) counts in the standings — once per table
  if (first && counted && code) { try { tournament = await creditGame(env, code, hostId, players); } catch (e) { console.error('trn credit', e); } }
  if (first && counted && players.length) bg(env, chats.sendResult(env, bot, { gameId, side: String(g.winner || ''), classic: g.mode === 'classic', players, hostId })); // v92
  const streaks = {};
  for (const p of (first ? players : credit)) { const tgId = Number(p.tgId); if (!tgId) continue; if (!ratings[tgId]) ratings[tgId] = await ratingFor(env, tgId); const side = String(p.side || ''); if (side) streaks[tgId] = { side, n: (await streaksOf(env, tgId))[side] || 0 }; }
  return { ok: true, recorded: first, counted, ratings, streaks, rankUp, season: seasonInfo(sz), tournament, official };
}
/* v54: the bot congratulates on a rank reached for the first time (rank_best keeps the highest one announced: going down and back up
   near a threshold does not repeat the message) and on a new host badge */
async function noteRankUp(env, bot, tgId, idx, prev, rating) {
  const row = await env.DB.prepare('SELECT best, host FROM rank_best WHERE tg_id = ?1').bind(tgId).first();
  const best = row ? row.best : prev;
  if (idx <= best) { if (!row) await env.DB.prepare('INSERT OR IGNORE INTO rank_best (tg_id, best, host, updated_at) VALUES (?1, ?2, 0, ?3)').bind(tgId, Math.max(prev, idx), now()).run(); return false; }
  await env.DB.prepare('INSERT INTO rank_best (tg_id, best, host, updated_at) VALUES (?1, ?2, 0, ?3) ON CONFLICT(tg_id) DO UPDATE SET best = ?2, updated_at = ?3').bind(tgId, idx, now()).run();
  const u = await userRow(env, tgId); const lang = pickLang(u && u.lang); const nx = rankNext(rating, 99); // idx ≥ 1: five games are behind
  const next = nx && nx.idx > idx ? t(lang, 'rankUpNext', { rank: rankName(lang, nx.idx), n: RANK_MIN[nx.idx] }) : t(lang, 'rankUpTop');
  await bot.send(tgId, t(lang, 'rankUp', { rank: rankLabel(lang, idx), rating, next }), bot.playButton(t(lang, 'play'), env.APP_URL));
  return true;
}
async function noteHostUp(env, bot, tgId, lvl) {
  const row = await env.DB.prepare('SELECT host FROM rank_best WHERE tg_id = ?1').bind(tgId).first();
  if (row && row.host >= lvl) return false;
  await env.DB.prepare('INSERT INTO rank_best (tg_id, best, host, updated_at) VALUES (?1, 0, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET host = ?2, updated_at = ?3').bind(tgId, lvl, now()).run();
  const u = await userRow(env, tgId); const lang = pickLang(u && u.lang);
  await bot.send(tgId, t(lang, 'hostUp', { badge: t(lang, 'hostLvl' + lvl), n: HOST_LEVELS[lvl - 1] }), bot.playButton(t(lang, 'play'), env.APP_URL));
  return true;
}
/* current win streaks per side (city / mafia / neutral): consecutive wins while playing for that side, latest game first */
async function streaksOf(env, tgId) {
  const rows = (await env.DB.prepare("SELECT summary FROM games WHERE summary LIKE ?1 ORDER BY created_at DESC, id DESC LIMIT 80").bind('%"tgId":' + tgId + ',%').all()).results || [];
  const out = { city: 0, mafia: 0, neutral: 0 }; const open = { city: true, mafia: true, neutral: true };
  for (const g of rows) {
    let players = []; try { players = JSON.parse(g.summary || '[]'); } catch (e) { continue; }
    const p = players.find(x => Number(x.tgId) === tgId); if (!p || !p.side || !(p.side in out) || !open[p.side]) continue;
    if (p.won) out[p.side]++; else open[p.side] = false;
  }
  return out;
}
async function apiLobbyCreate(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  // one open lobby per host: reuse it
  let lobby = await env.DB.prepare('SELECT code FROM lobbies WHERE host_id = ?1 AND status = ?2 ORDER BY created_at DESC LIMIT 1').bind(v.user.id, 'open').first();
  if (!lobby || body.fresh) {
    await env.DB.prepare("UPDATE lobbies SET status = ?1 WHERE host_id = ?2 AND status IN ('open', 'dealt', 'live')").bind('closed', v.user.id).run(); // one table per host: older ones close
    let code = randomCode(); for (let i = 0; i < 5; i++) { const ex = await env.DB.prepare('SELECT 1 FROM lobbies WHERE code = ?1').bind(code).first(); if (!ex) break; code = randomCode(); }
    await env.DB.prepare('INSERT INTO lobbies (code, host_id, status, created_at) VALUES (?1, ?2, ?3, ?4)').bind(code, v.user.id, 'open', now()).run();
    lobby = { code };
  }
  try { await setLobbyLang(env, lobby.code, v.user.id, typeof body.lang === 'string' ? body.lang : pickLang(v.user.language_code), typeof body.lang === 'string'); } catch (e) { console.error('lobby lang', e); }
  try { await sweepVoice(env); } catch (e) {}
  const username = await botUsername(env, bot);
  return json({ ok: true, code: lobby.code, link: `https://t.me/${username}?start=join_${lobby.code}`, players: await lobbyPlayers(env, lobby.code), flag: flagOf(await lobbyLang(env, lobby.code)) });
}
async function lobbyPlayers(env, code) {
  return ((await env.DB.prepare('SELECT tg_id, name, username, lang, joined_at FROM lobby_players WHERE code = ?1 ORDER BY joined_at').bind(code).all()).results || [])
    .map(r => ({ tgId: r.tg_id, name: r.name, username: r.username || '', lang: r.lang || 'ru', joinedAt: r.joined_at }));
}
async function hostLobby(env, v, body) {
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return null;
  const lobby = await env.DB.prepare('SELECT code, host_id, status FROM lobbies WHERE code = ?1').bind(code).first();
  return lobby && lobby.host_id === v.user.id ? lobby : null;
}
async function apiLobbyStatus(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body);
  if (!lobby) { // not mine (any more): if I sit at it, somebody else took over hosting
    const code = String(body.code || '').toUpperCase(); const any = /^[A-Z0-9]{4,8}$/.test(code) ? await lobbyAny(env, code) : null;
    if (any && (any.status === 'open' || any.status === 'dealt' || any.status === 'live') && await isAtTable(env, code, v.user.id)) { const h = await userRow(env, any.host_id); return json({ ok: false, error: 'host_changed', code, status: any.status, host: { tgId: any.host_id, name: rowName(h) || String(any.host_id) } }, 409); }
    return json({ ok: false, error: 'no_lobby' }, 404);
  }
  try { await flushStaleInvites(env, bot, lobby.code); } catch (e) {}
  const opts = await lobbyOpts(env, lobby.code);
  const players = await lobbyPlayers(env, lobby.code); const profiles = await seatProfiles(env, players.map(p => p.tgId));
  const hostInvite = await env.DB.prepare('SELECT i.tg_id, i.status, u.first_name, u.last_name, u.username FROM table_invites i LEFT JOIN users u ON u.tg_id = i.tg_id WHERE i.code = ?1 AND i.kind = ?2 ORDER BY i.created_at DESC LIMIT 1').bind(lobby.code, 'host').first();
  const voice = await voiceInfo(env, lobby.code, v.user.id); const flag = flagOf(await lobbyLang(env, lobby.code));
  if (opts.online) bg(env, announceTable(env, bot, lobby.code, { seats: Math.round(Number(body.seats)) || null }));
  return json({ ok: true, code: lobby.code, status: lobby.status, hostPlays: opts.hostPlays, online: opts.online, flag, voice, hostInvite: hostInvite ? { tgId: hostInvite.tg_id, name: rowName(hostInvite) || String(hostInvite.tg_id), status: hostInvite.status } : null, players: players.map(p => Object.assign({}, p, profiles[p.tgId] ? { photo: profiles[p.tgId].photo, points: profiles[p.tgId].points, games: profiles[p.tgId].games, hosted: profiles[p.tgId].hosted, city: profiles[p.tgId].city, country: profiles[p.tgId].country, club: profiles[p.tgId].club, online: profiles[p.tgId].online, frame: profiles[p.tgId].frame || '' } : {})) });
}
/* cards go to the app: each player's role is stored in their private table state; a short DM (no role text) pings those not looking at the table */
async function apiLobbyDeal(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  if (lobby.status === 'open' && await voiceBlocks(env, lobby.code)) return json({ ok: false, error: 'voice_unconfirmed' }, 409); // Discord table: the host confirms everyone is on voice first
  const members = new Map((await lobbyPlayers(env, lobby.code)).map(p => [p.tgId, p]));
  const cards = Array.isArray(body.cards) ? body.cards.slice(0, 40) : [];
  const row = await tableRow(env, lobby.code); const pub = row ? parseJSON(row.pub, {}) : { phase: 'deal', code: lobby.code }; const priv = row ? parseJSON(row.priv, {}) : {};
  const seen = new Map(((await env.DB.prepare('SELECT tg_id, seen_at FROM table_seen WHERE code = ?1').bind(lobby.code).all()).results || []).map(r => [r.tg_id, r.seen_at]));
  const sent = [], failed = [], notified = [], ts = now();
  for (const c of cards) {
    const tgId = Number(c.tgId); const m = members.get(tgId);
    if (!m) { failed.push({ tgId, error: 'not_in_lobby' }); continue; }
    const roleId = String(c.roleId || '').slice(0, 32); if (!ID_RE.test(roleId)) { failed.push({ tgId, error: 'bad_role' }); continue; }
    const had = priv[tgId] && priv[tgId].roleId;
    priv[tgId] = Object.assign({}, priv[tgId] || {}, { seat: Number(c.seat) || null, roleId, family: c.family ? cleanStr(String(c.family).slice(0, 32)) : null, alive: true, dealtAt: ts * 1000 });
    sent.push(tgId);
    if (had === roleId) continue;
    if (ts - (seen.get(tgId) || 0) > TABLE_SEEN_SEC) { try { const r = await bot.send(tgId, t(m.lang, 'cardReady', { code: lobby.code }), tableButton(env, m.lang, lobby.code)); if (r && r.ok) notified.push(tgId); } catch (e) {} }
  }
  if (pub.phase === 'lobby' || !pub.phase) pub.phase = 'deal';
  const version = (row ? row.version : 0) + 1;
  await env.DB.prepare('INSERT INTO table_state (code, host_id, version, pub, priv, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(code) DO UPDATE SET version = ?3, pub = ?4, priv = ?5, updated_at = ?6').bind(lobby.code, v.user.id, version, JSON.stringify(pub), JSON.stringify(priv), ts).run();
  if (sent.length) await env.DB.prepare('UPDATE lobbies SET status = ?1 WHERE code = ?2').bind('dealt', lobby.code).run();
  for (const id of sent) { try { await qualifyReferral(env, bot, id); } catch (e) { console.error('qualify', e); } }
  return json({ ok: true, sent, failed, notified, version });
}
/* ---------- live tables: host publishes, players read and answer ---------- */
const TABLE_SEEN_SEC = 25; // a player polling the table within this window gets no DM about the card
async function tableRow(env, code) { return env.DB.prepare('SELECT * FROM table_state WHERE code = ?1').bind(code).first(); }
async function lobbyAny(env, code) { return env.DB.prepare('SELECT code, host_id, status, created_at FROM lobbies WHERE code = ?1').bind(code).first(); }
async function isAtTable(env, code, tgId) { return !!(await env.DB.prepare('SELECT 1 FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(code, tgId).first()); }
function parseJSON(txt, fallback) { try { return txt ? JSON.parse(txt) : fallback; } catch (e) { return fallback; } }
function tableAppUrl(env, code) { return `${env.APP_URL}${env.APP_URL.includes('?') ? '&' : '?'}startapp=table_${code}`; }
function tableButton(env, lang, code) { return { reply_markup: { inline_keyboard: [[{ text: t(lang, 'btnOpenTable', { code }), web_app: { url: tableAppUrl(env, code) } }]] } }; }
/* seat enrichment for the waiting room: photo, rating, city, club */
async function seatProfiles(env, ids) {
  ids = [...new Set(ids.map(Number).filter(Boolean))].slice(0, 40); if (!ids.length) return {};
  const q = ids.map((_, i) => '?' + (i + 1)).join(',');
  const rows = (await env.DB.prepare(`SELECT u.tg_id, u.username, u.first_name, u.last_name, u.photo_url, u.seen_at, r.points, r.games, r.wins, r.hosted, uc.city, uco.country, c.name AS club, c.logo AS clubLogo FROM users u LEFT JOIN ratings r ON r.tg_id = u.tg_id LEFT JOIN user_cities uc ON uc.tg_id = u.tg_id LEFT JOIN user_countries uco ON uco.tg_id = u.tg_id LEFT JOIN club_members m ON m.tg_id = u.tg_id LEFT JOIN clubs c ON c.id = m.club_id AND c.status = 'active' WHERE u.tg_id IN (${q})`).bind(...ids).all()).results || [];
  const ts = now(); const out = {};
  for (const r of rows) out[r.tg_id] = { tgId: r.tg_id, name: rowName(r) || String(r.tg_id), username: r.username || '', photo: r.photo_url || '', points: 1000 + (r.points || 0), games: r.games || 0, hosted: r.hosted || 0, wins: r.wins || 0, city: r.city || '', country: r.country || '', club: r.club || '', clubLogo: r.clubLogo || '', online: ts - (r.seen_at || 0) <= ONLINE_SEC };
  const fr = await framesOf(env, ids); for (const id of Object.keys(fr)) if (out[id]) out[id].frame = fr[id]; // v74: the avatar frame everyone at the table sees
  const off = await officialSet(env); for (const id of Object.keys(out)) if (off.has(Number(id))) out[id].official = true; // v77: the official host's mark
  return out;
}
async function pendingInvites(env, tgId) {
  const rows = (await env.DB.prepare('SELECT i.code, i.from_id, i.kind, i.created_at, u.first_name, u.last_name, u.username, u.photo_url, l.status FROM table_invites i LEFT JOIN users u ON u.tg_id = i.from_id LEFT JOIN lobbies l ON l.code = i.code WHERE i.tg_id = ?1 AND i.status = ?2 AND i.created_at > ?3 ORDER BY i.created_at DESC LIMIT 5').bind(tgId, 'pending', now() - 6 * 3600).all()).results || [];
  const out = [];
  for (const r of rows.filter(x => x.status === 'open' || x.status === 'dealt')) { const m = await tableModeOf(env, r.code); out.push({ code: r.code, fromId: r.from_id, from: rowName(r) || String(r.from_id), username: r.username || '', photo: r.photo_url || '', kind: r.kind, at: r.created_at * 1000, mode: m.mode, open: m.open }); }
  return out;
}
/* the table a player currently sits at (latest open / dealt / live lobby, last 8 hours) */
async function tableOf(env, tgId) {
  const rows = (await env.DB.prepare(`SELECT l.code, l.status, l.host_id, l.created_at, u.first_name, u.last_name, u.username FROM lobby_players p JOIN lobbies l ON l.code = p.code LEFT JOIN users u ON u.tg_id = l.host_id WHERE p.tg_id = ?1 AND l.status IN ('open', 'dealt', 'live') AND l.created_at > ?2 ORDER BY l.created_at DESC, l.rowid DESC LIMIT 5`).bind(tgId, now() - 8 * 3600).all()).results || [];
  for (const r of rows) {
    if (await supersededTable(env, r.code, r.host_id)) continue; // the host has moved on to a newer table: this one is history
    if (r.host_id !== tgId && await staleTable(env, { code: r.code, status: r.status, host_id: r.host_id })) continue;
    return { code: r.code, status: r.status, hostId: r.host_id, host: isAuto(r.host_id) ? 'Mafia Pro' : rowName(r) || String(r.host_id), auto: isAuto(r.host_id) || undefined };
  }
  return null;
}
/* a host runs one table at a time: any table older than his newest one is closed on sight */
async function supersededTable(env, code, hostId) {
  const newest = await env.DB.prepare('SELECT code FROM lobbies WHERE host_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(hostId).first('code');
  if (!newest || newest === code) return false;
  await env.DB.prepare("UPDATE lobbies SET status = ?1 WHERE code = ?2 AND status IN ('open', 'dealt', 'live')").bind('closed', code).run();
  return true;
}
/* per-table options: does the creator sit as a player (looking for a host)? which format? */
/* the table's mode (classic / role game) and open / closed game, from the state the host publishes */
async function tableModeOf(env, code) { const row = await tableRow(env, code); const pub = row ? parseJSON(row.pub, {}) || {} : {}; return { mode: pub.mode === 'classic' ? 'classic' : 'extended', open: typeof pub.open === 'boolean' ? pub.open : typeof pub.openRoles === 'boolean' ? pub.openRoles : true }; }
function modeLine(lang, m) { return t(lang, 'modeLine', { mode: t(lang, m.mode === 'classic' ? 'modeClassic' : 'modeRole'), open: t(lang, m.open ? 'modeOpen' : 'modeClosed') }); }
async function lobbyOpts(env, code) { const r = await env.DB.prepare('SELECT host_plays, online FROM lobby_opts WHERE code = ?1').bind(code).first(); return { hostPlays: !!(r && r.host_plays), online: !!(r && r.online) }; }
async function setLobbyOpts(env, code, o) {
  const cur = await lobbyOpts(env, code); const hp = typeof o.hostPlays === 'boolean' ? o.hostPlays : cur.hostPlays; const on = typeof o.online === 'boolean' ? o.online : cur.online;
  await env.DB.prepare('INSERT INTO lobby_opts (code, host_plays, online, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(code) DO UPDATE SET host_plays = ?2, online = ?3, updated_at = ?4').bind(code, hp ? 1 : 0, on ? 1 : 0, now()).run();
  return { hostPlays: hp, online: on };
}
const STALE_HOST_SEC = 300; // a table whose host has been offline for 5 minutes with nobody else at it is abandoned
async function staleTable(env, lobby) {
  if (!lobby || (lobby.status !== 'open' && lobby.status !== 'dealt')) return false;
  const host = await env.DB.prepare('SELECT seen_at FROM users WHERE tg_id = ?1').bind(lobby.host_id).first();
  if (host && now() - (host.seen_at || 0) < STALE_HOST_SEC) return false;
  const others = await env.DB.prepare('SELECT COUNT(*) AS n FROM lobby_players WHERE code = ?1 AND tg_id != ?2').bind(lobby.code, lobby.host_id).first('n');
  if (others > 0) return false;
  await env.DB.prepare("UPDATE lobbies SET status = ?1 WHERE code = ?2 AND status IN ('open', 'dealt')").bind('closed', lobby.code).run();
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND status = ?3').bind('declined', lobby.code, 'pending').run();
  return true;
}
/* the creator asked someone to host: the table moves to the new host, the creator keeps his seat as a player */
async function transferHost(env, bot, code, newHost) {
  const lobby = await lobbyAny(env, code); if (!lobby || (lobby.status !== 'open' && lobby.status !== 'dealt')) return null;
  if (lobby.host_id === newHost.id) return lobby;
  await env.DB.prepare("UPDATE lobbies SET status = ?1 WHERE host_id = ?2 AND status IN ('open', 'dealt', 'live')").bind('closed', newHost.id).run(); // one table per host
  await env.DB.prepare('UPDATE lobbies SET host_id = ?1, created_at = ?2 WHERE code = ?3').bind(newHost.id, now(), code).run(); // now the newest table of its new host
  await env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(code, newHost.id).run(); // the host never sits
  await setLobbyOpts(env, code, { hostPlays: false });
  await env.DB.prepare("UPDATE table_invites SET status = ?1 WHERE code = ?2 AND kind = ?3 AND status = ?4").bind('declined', code, 'host', 'pending').run(); // other host invitations lapse
  const creator = await userRow(env, lobby.host_id);
  try { await bot.send(lobby.host_id, t(pickLang(creator && creator.lang), 'hostTaken', { name: esc(displayName(newHost)), code }), tableButton(env, pickLang(creator && creator.lang), code)); } catch (e) {}
  return await lobbyAny(env, code);
}
/* the host removes a player from the table before the game: seat freed, the player told */
async function apiLobbyKick(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  const tgId = Number(body.tgId) || 0; if (!tgId || tgId === v.user.id) return json({ ok: false, error: 'bad_id' }, 400);
  const r = await env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(lobby.code, tgId).run();
  await env.DB.prepare('DELETE FROM table_seen WHERE code = ?1 AND tg_id = ?2').bind(lobby.code, tgId).run();
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3 AND status = ?4').bind('declined', lobby.code, tgId, 'pending').run();
  const kicked = !!(r.meta && r.meta.changes > 0);
  if (kicked) { const u = await userRow(env, tgId); try { await bot.send(tgId, t(pickLang(u && u.lang), 'kicked', { code: lobby.code, name: esc(displayName(v.user)) })); } catch (e) {} }
  return json({ ok: true, kicked, code: lobby.code });
}
async function apiLobbyRole(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  const o = await setLobbyOpts(env, lobby.code, { hostPlays: typeof body.plays === 'boolean' ? body.plays : undefined, online: typeof body.online === 'boolean' ? body.online : undefined });
  if (!o.online) { try { await voiceClose(env, lobby.code); } catch (e) {} } // the voice room exists for the online game only
  if (typeof body.online === 'boolean') bg(env, announceTable(env, bot, lobby.code, { force: true, seats: Math.round(Number(body.seats)) || null }));
  if (typeof body.plays === 'boolean') {
    if (body.plays) await env.DB.prepare('INSERT OR IGNORE INTO lobby_players (code, tg_id, name, username, lang, joined_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(lobby.code, v.user.id, displayName(v.user), v.user.username || null, pickLang(v.user.language_code), now()).run();
    else await env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(lobby.code, v.user.id).run();
  }
  return json({ ok: true, code: lobby.code, hostPlays: o.hostPlays, online: o.online });
}
/* a player stands up from a table: the seat is freed, the host is told */
async function apiTableLeave(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase().trim(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const lobby = await lobbyAny(env, code); if (!lobby) return json({ ok: false, error: 'not_found' }, 404);
  const r = await env.DB.prepare('DELETE FROM lobby_players WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).run();
  await env.DB.prepare('DELETE FROM table_seen WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).run();
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3 AND status = ?4').bind('declined', code, v.user.id, 'pending').run();
  const left = !!(r.meta && r.meta.changes > 0);
  if (left && isAuto(lobby.host_id)) { await env.DB.prepare('DELETE FROM auto_ready WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).run(); await autoTables.answered(env, code); await autoTables.poll(env, bot, lobby); }
  else if (left && (lobby.status === 'open' || lobby.status === 'dealt' || lobby.status === 'live')) {
    const host = await userRow(env, lobby.host_id); const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM lobby_players WHERE code = ?1').bind(code).first('n');
    try { await bot.send(lobby.host_id, t(pickLang(host && host.lang), 'hostLeft', { code, name: esc(displayName(v.user)), n })); } catch (e) {}
  }
  return json({ ok: true, left, code });
}
/* invite a player to a table: in the app when they are online, otherwise a DM with a join button; unanswered in-app invites get the DM later */
async function inviteToTable(env, bot, from, target, code, kind) {
  const ts = now(); const online = ts - (target.seen_at || 0) <= ONLINE_SEC;
  await env.DB.prepare('INSERT INTO table_invites (code, tg_id, from_id, kind, status, created_at, dm_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL) ON CONFLICT(code, tg_id) DO UPDATE SET from_id = ?3, kind = ?4, status = ?5, created_at = ?6, dm_at = NULL').bind(code, target.tg_id, from.id, kind, 'pending', ts).run();
  if (online) return { ok: true, via: 'app' };
  return inviteDm(env, bot, from, target, code, kind);
}
async function inviteDm(env, bot, from, target, code, kind) {
  const fl = pickLang(target.lang);
  if (!kind) kind = (await env.DB.prepare('SELECT kind FROM table_invites WHERE code = ?1 AND tg_id = ?2').bind(code, target.tg_id).first('kind')) || 'friend';
  const host = kind === 'host';
  let ml = ''; try { ml = '\n' + modeLine(fl, await tableModeOf(env, code)); } catch (e) { ml = ''; }
  const r = await bot.send(target.tg_id, t(fl, host ? 'hostInvite' : 'friendInvite', { name: esc(displayName(from)), code }) + ml, { reply_markup: { inline_keyboard: [[{ text: t(fl, host ? 'btnHostYes' : 'btnPlayNow'), callback_data: `${host ? 'th' : 'tb'}_acc_${code}` }, { text: t(fl, 'btnNoThanks'), callback_data: `${host ? 'th' : 'tb'}_dec_${code}` }]] } });
  await env.DB.prepare('UPDATE table_invites SET dm_at = ?1 WHERE code = ?2 AND tg_id = ?3').bind(now(), code, target.tg_id).run();
  return r && r.ok ? { ok: true, via: 'dm' } : { ok: false, error: (r && r.description) || 'send_failed' };
}
/* in-app invites unanswered for 20 s fall back to a DM with "I'm in / Decline" buttons (checked whenever the host polls the table) */
async function flushStaleInvites(env, bot, code) {
  const rows = (await env.DB.prepare('SELECT i.tg_id, i.from_id FROM table_invites i WHERE i.code = ?1 AND i.status = ?2 AND i.dm_at IS NULL AND i.created_at < ?3 LIMIT 20').bind(code, 'pending', now() - 20).all()).results || [];
  for (const r of rows) { const target = await userRow(env, r.tg_id); const from = await userRow(env, r.from_id); if (!target || !from) continue; try { await inviteDm(env, bot, { id: from.tg_id, first_name: from.first_name, last_name: from.last_name, username: from.username }, target, code); } catch (e) {} }
}
async function seatPlayer(env, bot, code, u, lang) { // returns true when newly seated, 'host' for the table's own host
  const lob0 = await lobbyAny(env, code); if (lob0 && lob0.host_id === u.id && !(await lobbyOpts(env, code)).hostPlays) return 'host';
  if (lob0 && isAuto(lob0.host_id) && !(await isAtTable(env, code, u.id)) && await autoTables.isFull(env, code)) return 'full';
  const name = cleanStr(displayName(u)).slice(0, 130); // shown in the host's app: no markup can come through a Telegram name
  const r = await env.DB.prepare('INSERT OR IGNORE INTO lobby_players (code, tg_id, name, username, lang, joined_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(code, u.id, name, u.username || null, lang, now()).run();
  const inserted = !!(r.meta && r.meta.changes > 0);
  const lobby = await lobbyAny(env, code);
  if (inserted && lobby && lobby.status === 'open') await env.DB.prepare("UPDATE table_voice SET confirmed = 0, updated_at = ?1 WHERE code = ?2 AND status = 'on'").bind(now(), code).run(); // a newcomer is not on voice yet: the host confirms again
  if (inserted && lobby && lobby.host_id !== u.id && !isAuto(lobby.host_id)) {
    const host = await userRow(env, lobby.host_id); const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM lobby_players WHERE code = ?1').bind(code).first('n');
    try { await bot.send(lobby.host_id, t(pickLang(host && host.lang), 'hostJoined', { code, name: esc(name), n })); } catch (e) {}
  }
  return inserted;
}
/* open tables I can see: hosted by friends or club mates, or where I am invited / seated */
async function apiLobbies(env, bot, body) {
  const v = await auth(env, body);
  const pub0 = !v && !!(body && body.all); // the web version (no Telegram account): the public table finder, seats go through the bot
  if (!v && !pub0) return json({ ok: false, error: 'unauthorized' }, 401);
  const me = v ? v.user.id : 0; const ts = now();
  const friends = v ? (await friendsOf(env, me)).map(f => f.tgId) : [];
  const club = v ? await membershipOf(env, me) : null;
  const mates = club ? ((await env.DB.prepare('SELECT tg_id FROM club_members WHERE club_id = ?1').bind(club.club_id).all()).results || []).map(r => r.tg_id) : [];
  const invited = v ? ((await env.DB.prepare('SELECT code FROM table_invites WHERE tg_id = ?1 AND status = ?2').bind(me, 'pending').all()).results || []).map(r => r.code) : [];
  const seated = v ? ((await env.DB.prepare('SELECT code FROM lobby_players WHERE tg_id = ?1').bind(me).all()).results || []).map(r => r.code) : [];
  const all = !!body.all; // the table finder: every online table on the server (joinable ones first, running ones marked), not only friends'
  const rows = (await env.DB.prepare(`SELECT l.code, l.host_id, l.status, l.created_at, u.first_name, u.last_name, u.username, u.photo_url, u.seen_at, (SELECT COUNT(*) FROM lobby_players p WHERE p.code = l.code) AS n, ts.pub, o.online AS opt_online, o.host_plays, u.lang AS host_lang, mt.lang AS meta_lang, tv.status AS voice, ag.private AS ag_private FROM lobbies l LEFT JOIN users u ON u.tg_id = l.host_id LEFT JOIN auto_games ag ON ag.code = l.code LEFT JOIN table_state ts ON ts.code = l.code LEFT JOIN lobby_opts o ON o.code = l.code LEFT JOIN lobby_meta mt ON mt.code = l.code LEFT JOIN table_voice tv ON tv.code = l.code WHERE l.status IN (${all ? "'open', 'dealt', 'live'" : "'open', 'dealt'"}) AND l.created_at > ?1 AND (u.tg_id IS NOT NULL OR ag.code IS NOT NULL) ORDER BY l.created_at DESC, l.rowid DESC LIMIT 300`).bind(ts - 8 * 3600).all()).results || [];
  const out = []; const hosts = new Set(); const offs = await officialSet(env); // v77: official tables are marked and come first
  for (const r of rows) {
    if (hosts.has(r.host_id)) { await supersededTable(env, r.code, r.host_id); continue; } hosts.add(r.host_id); // the newest table of each host; older ones are closed
    if (await staleTable(env, { code: r.code, status: r.status, host_id: r.host_id })) continue; // host gone for 5 minutes, nobody else at the table
    const via = seated.includes(r.code) ? 'seated' : invited.includes(r.code) ? 'invite' : friends.includes(r.host_id) ? 'friend' : mates.includes(r.host_id) ? 'club' : r.host_id === me ? 'own' : null;
    const pub = parseJSON(r.pub, {}) || {};
    const online = !!(r.opt_online || pub.online);
    if (all ? !online : !via) continue; const auto = isAuto(r.host_id); if (auto && r.ag_private && !via) continue; // v91: a table opened for friends
    out.push({ auto: auto || undefined, code: r.code, status: r.status, at: r.created_at * 1000, via, host: auto ? { tgId: 0, name: 'Mafia Pro', username: '', photo: '', online: true } : { tgId: pub0 ? 0 : r.host_id, name: rowName(r) || (pub0 ? '…' : String(r.host_id)), username: pub0 ? '' : r.username || '', photo: r.photo_url || '', online: ts - (r.seen_at || 0) <= ONLINE_SEC }, players: r.n || 0, seats: Number(pub.n) || null, online, hostPlays: !!r.host_plays, flag: flagOf(r.meta_lang || pickLang(r.host_lang)), discord: r.voice === 'on', mode: pub.mode || null, open: typeof pub.open === 'boolean' ? pub.open : typeof pub.openRoles === 'boolean' ? pub.openRoles : true, phase: pub.phase || 'lobby', alive: Array.isArray(pub.seats) ? pub.seats.filter(x => x.alive !== false).length : null, official: offs.has(r.host_id) });
    if (out.length >= 60) break;
  }
  if (all) out.sort((a, b) => (a.status === 'live' ? 1 : 0) - (b.status === 'live' ? 1 : 0) || (b.official ? 1 : 0) - (a.official ? 1 : 0) || b.at - a.at); // joinable first, official tables first among them
  try { await sweepVoice(env); } catch (e) {}
  if (pub0) { let b = ''; try { b = await botUsername(env, bot); } catch (e) {} return json({ ok: true, lobbies: out, bot: b, public: true }); }
  return json({ ok: true, lobbies: out });
}
/* sit down at an open table from the app (the list of open tables or a typed code) */
/* the host closes an open table: players at it see "table closed" and it leaves everyone's open-tables list */
async function apiLobbyClose(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  if (lobby.status === 'open' || lobby.status === 'dealt') await env.DB.prepare('UPDATE lobbies SET status = ?1 WHERE code = ?2').bind('closed', lobby.code).run();
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND status = ?3').bind('declined', lobby.code, 'pending').run();
  try { await voiceClose(env, lobby.code); } catch (e) {}
  bg(env, announceTable(env, null, lobby.code, { force: true }));
  return json({ ok: true, code: lobby.code, status: lobby.status === 'open' || lobby.status === 'dealt' ? 'closed' : lobby.status });
}
/* v87 «Ещё партия — те же места»: the players of a finished table move to the host's next table in one tap — no new link, nobody re-joins;
   the host's app seats each one at the number he had, the old table points their apps to the new one (apiTableState → next) */
async function apiLobbyAgain(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const old = await hostLobby(env, v, body); if (!old) return json({ ok: false, error: 'no_lobby' }, 404);
  if (await env.DB.prepare('SELECT 1 FROM tournament_tables WHERE code = ?1').bind(old.code).first()) return json({ ok: false, error: 'tournament' }, 409); // the tournament seats its own rounds
  const username = await botUsername(env, bot); const link = c => `https://t.me/${username}?start=join_${c}`;
  if (old.status === 'open') return json({ ok: true, code: old.code, link: link(old.code), players: await lobbyPlayers(env, old.code), flag: flagOf(await lobbyLang(env, old.code)), moved: 0 }); // nothing was played here: it is still the waiting room
  const ts = now(); const opts = await lobbyOpts(env, old.code); const lang = await lobbyLang(env, old.code); const oldAt = ((await lobbyAny(env, old.code)) || {}).created_at || 0;
  // a second tap (or a table he opened meanwhile): the host's newest table, still waiting, takes the players; otherwise a fresh one
  const newest = await env.DB.prepare('SELECT code, status, created_at FROM lobbies WHERE host_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(v.user.id).first();
  let code = newest && newest.code !== old.code && newest.status === 'open' && newest.created_at >= oldAt ? newest.code : null;
  const stmts = [];
  if (!code) {
    code = randomCode(); for (let i = 0; i < 5; i++) { const ex = await env.DB.prepare('SELECT 1 FROM lobbies WHERE code = ?1').bind(code).first(); if (!ex) break; code = randomCode(); }
    stmts.push(env.DB.prepare("UPDATE lobbies SET status = 'closed' WHERE host_id = ?1 AND code != ?2 AND status IN ('open', 'dealt', 'live')").bind(v.user.id, old.code)); // one table per host (the finished one keeps its result)
    stmts.push(env.DB.prepare("INSERT INTO lobbies (code, host_id, status, created_at) VALUES (?1, ?2, 'open', ?3)").bind(code, v.user.id, ts));
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO lobby_meta (code, creator_id, lang, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(code, v.user.id, lang, ts));
    stmts.push(env.DB.prepare('INSERT INTO lobby_opts (code, host_plays, online, updated_at) VALUES (?1, 0, ?2, ?3) ON CONFLICT(code) DO UPDATE SET host_plays = 0, online = ?2, updated_at = ?3').bind(code, opts.online ? 1 : 0, ts));
  }
  const players = (await lobbyPlayers(env, old.code)).filter(p => p.tgId !== v.user.id); // the host hosts again
  players.forEach((p, i) => stmts.push(env.DB.prepare('INSERT OR IGNORE INTO lobby_players (code, tg_id, name, username, lang, joined_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(code, p.tgId, p.name, p.username || null, p.lang || 'ru', ts + i))); // the same order as at the old table
  if (stmts.length) await env.DB.batch(stmts);
  try { await sweepVoice(env); } catch (e) {}
  return json({ ok: true, code, link: link(code), players: await lobbyPlayers(env, code), flag: flagOf(await lobbyLang(env, code)), moved: players.length });
}
async function apiTableJoin(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase().trim(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const lobby = await lobbyAny(env, code); if (!lobby) return json({ ok: false, error: 'not_found' }, 404);
  if (lobby.status !== 'open' && lobby.status !== 'dealt') return json({ ok: false, error: 'lobby_closed' }, 409);
  if (await staleTable(env, lobby)) return json({ ok: false, error: 'lobby_closed' }, 409);
  const r = await seatPlayer(env, bot, code, v.user, pickLang(v.user.language_code)); if (r === 'host') return json({ ok: false, error: 'host' }, 409); if (r === 'full') return json({ ok: false, error: 'lobby_closed' }, 409);
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3 AND status = ?4').bind('accepted', code, v.user.id, 'pending').run();
  return json({ ok: true, joined: r === true, code });
}
async function apiTablePublish(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  // the host's app builds this state, but a hostile host could send anything: every string is defused for HTML before players see it
  const info = { hit: false };
  const pub = body.pub && typeof body.pub === 'object' && !Array.isArray(body.pub) ? cleanTableJSON(body.pub, info) : {}; const priv = body.priv && typeof body.priv === 'object' && !Array.isArray(body.priv) ? cleanTableJSON(body.priv, info) : {};
  if (info.hit) secEvent(env, 'xss_attempt', 'high', { tg: v.user.id, path: '/api/table/publish', detail: { code: lobby.code } });
  const pubTxt = JSON.stringify(pub), privTxt = JSON.stringify(priv);
  if (pubTxt.length > 120000 || privTxt.length > 120000) return json({ ok: false, error: 'too_big' }, 413);
  const ph0 = String(pub.phase || 'lobby');
  if (lobby.status === 'open' && ph0 !== 'lobby' && ph0 !== 'end' && await voiceBlocks(env, lobby.code)) return json({ ok: false, error: 'voice_unconfirmed' }, 409); // no game before the host confirms voice
  const prev = await tableRow(env, lobby.code); const prevPriv = prev ? parseJSON(prev.priv, {}) : {};
  const version = (prev ? prev.version : 0) + 1;
  await env.DB.prepare('INSERT INTO table_state (code, host_id, version, pub, priv, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(code) DO UPDATE SET version = ?3, pub = ?4, priv = ?5, updated_at = ?6').bind(lobby.code, v.user.id, version, pubTxt, privTxt, now()).run();
  const phase = String(pub.phase || 'lobby');
  const status = phase === 'end' ? 'finished' : ['night0', 'night', 'day', 'day0'].includes(phase) ? 'live' : phase === 'deal' ? 'dealt' : lobby.status;
  if (status !== lobby.status) { await env.DB.prepare('UPDATE lobbies SET status = ?1 WHERE code = ?2').bind(status, lobby.code).run(); bg(env, announceTable(env, bot, lobby.code, { force: true, seats: Number(pub.n) || null })); }
  if (status === 'finished') bg(env, postResult(env, lobby.code, pub));
  // cards: players who just received a role see it in the app; those not looking at the table get a short DM (no role text)
  const members = new Map((await lobbyPlayers(env, lobby.code)).map(p => [p.tgId, p]));
  const seen = new Map(((await env.DB.prepare('SELECT tg_id, seen_at FROM table_seen WHERE code = ?1').bind(lobby.code).all()).results || []).map(r => [r.tg_id, r.seen_at]));
  const delivered = [], notified = [], ts = now();
  for (const [id, me] of Object.entries(priv)) {
    const tgId = Number(id); if (!tgId || !me || !me.roleId || !members.has(tgId)) continue;
    delivered.push(tgId);
    const had = prevPriv[id] && prevPriv[id].roleId;
    if (had) continue;
    try { await qualifyReferral(env, bot, tgId); } catch (e) {}
    if (ts - (seen.get(tgId) || 0) <= TABLE_SEEN_SEC) continue;
    const m = members.get(tgId); try { const r = await bot.send(tgId, t(m.lang, 'cardReady', { code: lobby.code }), tableButton(env, m.lang, lobby.code)); if (r && r.ok) notified.push(tgId); } catch (e) {}
  }
  return json({ ok: true, version, delivered, notified, now: Date.now() });
}
/* what a seated player (or the host) sees; eliminated players get only the seats still at the table */
function spectatorPub(pub) {
  const seats = (pub.seats || []).filter(s => s.alive !== false);
  return { phase: pub.phase, day: pub.day, night: pub.night, code: pub.code, host: pub.host, n: pub.n, mode: pub.mode, seats, spectator: true, result: pub.phase === 'end' ? pub.result : undefined, roles: pub.phase === 'end' ? pub.roles : undefined };
}
async function apiTableState(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const lobby = await lobbyAny(env, code); if (!lobby) return json({ ok: false, error: 'not_found' }, 404);
  const isHost = lobby.host_id === v.user.id; const seated = isHost || await isAtTable(env, code, v.user.id);
  if (!seated) return json({ ok: false, error: 'not_seated' }, 403);
  await env.DB.prepare('INSERT INTO table_seen (code, tg_id, seen_at) VALUES (?1, ?2, ?3) ON CONFLICT(code, tg_id) DO UPDATE SET seen_at = ?3').bind(code, v.user.id, now()).run();
  if (isAuto(lobby.host_id) && !isHost) { await autoTables.poll(env, bot, lobby); const l2 = await lobbyAny(env, code); if (l2) lobby.status = l2.status; if (!(await isAtTable(env, code, v.user.id)) && lobby.status === 'open') return json({ ok: false, error: 'not_seated' }, 403); } // v91: the poll moves the game
  const row = await tableRow(env, code); const players = await lobbyPlayers(env, code);
  const host = await userRow(env, lobby.host_id);
  let pub = row ? parseJSON(row.pub, {}) : { phase: 'lobby' }; const priv = row ? parseJSON(row.priv, {}) : {};
  const me = priv[String(v.user.id)] || null;
  const dead = !!(me && me.alive === false) && pub.phase !== 'end';
  const mySay = dead && pub.lastWord && pub.lastWord.seat === me.seat; const pub0 = pub;
  if (dead && !isHost) { pub = spectatorPub(pub); if (mySay && pub0.auto) Object.assign(pub, { lastWord: pub0.lastWord, lastSeat: pub0.lastSeat, chat: pub0.chat, timer: pub0.timer, online: pub0.online }); if (pub0.auto) pub.auto = { on: true, key: pub0.auto.key, kind: pub0.auto.kind, seat: pub0.auto.seat }; } // v91: the one leaving sees that it is his last word
  const profiles = await seatProfiles(env, players.map(p => p.tgId).concat([lobby.host_id]));
  const since = Number(body.since) || 0;
  const chat = (dead && !(mySay && pub0.auto)) || !row ? [] : await tableChatRows(env, code, since, v.user.id, lobby.host_id);
  const invites = await pendingInvites(env, v.user.id);
  // peers: teammates' live answers for the keys the host opened to me (the Don's gestures, the family's hands at night) — straight from the queue, without the host's round trip
  const peerKeys = me && Array.isArray(me.peerKeys) ? me.peerKeys.map(String).filter(k => /^[A-Za-z0-9:_.-]{1,64}$/.test(k)).slice(0, 4) : [];
  let peers = [];
  if (peerKeys.length && !dead) { const q = peerKeys.map((k, i) => '?' + (i + 2)).join(', '); peers = ((await env.DB.prepare(`SELECT tg_id, key, payload, created_at FROM table_actions WHERE code = ?1 AND key IN (${q}) ORDER BY id LIMIT 60`).bind(code, ...peerKeys).all()).results || []).map(r => ({ tgId: r.tg_id, key: r.key, payload: parseJSON(r.payload, {}), at: r.created_at * 1000 })); }
  const mySeat = me && me.seat ? me.seat : null; const opts = await lobbyOpts(env, code);
  const voice = await voiceInfo(env, code, v.user.id); const flag = flagOf(await lobbyLang(env, code));
  // v87: the host moved this finished table's players to his next table («Ещё партия — те же места»): my app follows
  const next = !isHost && (lobby.status === 'finished' || lobby.status === 'closed' || pub.phase === 'end') ? await env.DB.prepare("SELECT l.code FROM lobbies l JOIN lobby_players p ON p.code = l.code AND p.tg_id = ?2 WHERE l.host_id = ?1 AND l.code != ?3 AND l.status IN ('open', 'dealt', 'live') AND l.created_at >= ?4 ORDER BY l.created_at DESC, l.rowid DESC LIMIT 1").bind(lobby.host_id, v.user.id, code, lobby.created_at).first('code') : null;
  let official = null; // v77: an official host's table — what a game here brings me
  if (profiles[lobby.host_id] && profiles[lobby.host_id].official) { const lim = officialLimits(env); const today = isHost ? 0 : (await env.DB.prepare("SELECT COUNT(*) AS n FROM emerald_ledger WHERE tg_id = ?1 AND kind = 'game' AND created_at > ?2").bind(v.user.id, now() - 86400).first('n')) || 0; official = Object.assign({ on: true, left: Math.max(0, lim.dayGames - today), limits: lim }, isHost ? {} : estimateFor(profiles, players.map(p => p.tgId).filter(id => id !== lobby.host_id), v.user.id) || {}); }
  return json({ ok: true, now: Date.now(), official, peers, next: next || null, code, status: lobby.status, hostPlays: opts.hostPlays, flag, voice, version: row ? row.version : 0, hostId: isAuto(lobby.host_id) ? 0 : lobby.host_id, auto: isAuto(lobby.host_id) || undefined, room: await roomOf(env, lobby.host_id), tableSkin: await tableSkinOf(env, lobby.host_id), host: isAuto(lobby.host_id) ? { tgId: 0, name: 'Mafia Pro' } : Object.assign({ tgId: lobby.host_id, name: rowName(host) || String(lobby.host_id) }, profiles[lobby.host_id] || {}), isHost, players, profiles, pub, me: dead ? Object.assign({ seat: mySeat, alive: false, roleId: me.roleId }, pub.auto && me.ask && ['trig', 'bestmove'].includes(me.ask.kind) ? { ask: me.ask } : {}) : me, // v91: without a host the dead man's last action is his own
     chat, invites });
}
async function apiTableAct(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  if (!(await isAtTable(env, code, v.user.id))) return json({ ok: false, error: 'not_seated' }, 403);
  const key = String(body.key || '').slice(0, 64); if (!key) return json({ ok: false, error: 'bad_key' }, 400);
  const payload = JSON.stringify(body.payload && typeof body.payload === 'object' ? body.payload : {}).slice(0, 2000);
  await env.DB.prepare('DELETE FROM table_actions WHERE code = ?1 AND tg_id = ?2 AND key = ?3').bind(code, v.user.id, key).run();
  const ins = await env.DB.prepare('INSERT INTO table_actions (code, tg_id, key, payload, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(code, v.user.id, key, payload, now()).run();
  await autoTables.answered(env, code); // v91: a table without a host has something to do
  return json({ ok: true, id: ins.meta.last_row_id, now: Date.now() });
}
/* the table chat after `since` (the latest 60 when since is 0 — the host joining the chat mid-game); the host's own lines are marked */
async function tableChatRows(env, code, since, meId, hostId) {
  const rows = since > 0
    ? (await env.DB.prepare('SELECT id, tg_id, name, text, created_at FROM table_chat WHERE code = ?1 AND id > ?2 ORDER BY id LIMIT 100').bind(code, since).all()).results || []
    : ((await env.DB.prepare('SELECT id, tg_id, name, text, created_at FROM table_chat WHERE code = ?1 ORDER BY id DESC LIMIT 60').bind(code).all()).results || []).reverse();
  return rows.map(m => ({ id: m.id, tgId: m.tg_id, name: m.name || '', text: m.text, at: m.created_at * 1000, me: m.tg_id === meId, host: m.tg_id === hostId }));
}
async function apiTableActions(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  const since = Number(body.since) || 0;
  const rows = (await env.DB.prepare('SELECT id, tg_id, key, payload, created_at FROM table_actions WHERE code = ?1 AND id > ?2 ORDER BY id LIMIT 200').bind(lobby.code, since).all()).results || [];
  try { await flushStaleInvites(env, bot, lobby.code); } catch (e) {}
  const seen = ((await env.DB.prepare('SELECT tg_id, seen_at FROM table_seen WHERE code = ?1 AND seen_at > ?2').bind(lobby.code, now() - TABLE_SEEN_SEC).all()).results || []).map(r => r.tg_id);
  // v66: the host reads the table chat with the same poll (chatSince — the last line he has; absent — no chat wanted)
  const chatSince = body.chatSince === undefined || body.chatSince === null ? null : Number(body.chatSince) || 0;
  const chat = chatSince === null ? undefined : await tableChatRows(env, lobby.code, chatSince, v.user.id, lobby.host_id);
  return json({ ok: true, now: Date.now(), actions: rows.map(r => ({ id: r.id, tgId: r.tg_id, key: r.key, payload: parseJSON(r.payload, {}), at: r.created_at * 1000 })), watching: seen, chat });
}
function timerLeft(tm) { if (!tm) return 0; const gone = tm.running ? Math.round((Date.now() - (tm.at || 0)) / 1000) : 0; return (tm.left || 0) - gone; }
/* who may write: everyone (free discussion, morning), only the speaking seat while their speech timer runs, nobody from the vote on; the eliminated never — except their own last words (v62) */
function chatAllowed(pub, me) {
  if (pub && me && pub.chat === 'last') return !!(pub.lastSeat && me.seat === pub.lastSeat && timerLeft(pub.timer) > 0); // v62: last words — only the one leaving, even out of the game
  if (!pub || !me || me.alive === false) return false;
  if (pub.chat === true || pub.chat === 'all') return true;
  if (pub.chat === 'speaker') return !!(pub.chatSeat && me.seat === pub.chatSeat && timerLeft(pub.timer) > 0);
  return false;
}
async function apiTableChatSend(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const lobby = await lobbyAny(env, code); if (!lobby) return json({ ok: false, error: 'not_found' }, 404);
  const isHost = lobby.host_id === v.user.id; if (!isHost && !(await isAtTable(env, code, v.user.id))) return json({ ok: false, error: 'not_seated' }, 403);
  const row = await tableRow(env, code); const pub = row ? parseJSON(row.pub, {}) : {}; const priv = row ? parseJSON(row.priv, {}) : {}; const me = priv[String(v.user.id)];
  if (!isHost && !chatAllowed(pub, me)) return json({ ok: false, error: 'chat_closed' }, 403);
  const text = String(body.text || '').trim().slice(0, 300); if (!text) return json({ ok: false, error: 'empty' }, 400);
  if (looksLikeXss(text)) secEvent(env, 'xss_attempt', 'high', { tg: v.user.id, path: '/api/table/chat/send', detail: { code } });
  const last = await env.DB.prepare('SELECT created_at FROM table_chat WHERE code = ?1 AND tg_id = ?2 ORDER BY id DESC LIMIT 1').bind(code, v.user.id).first();
  if (last && now() - last.created_at < 1) return json({ ok: false, error: 'slow_down' }, 429);
  const name = (me && me.seat ? me.seat + ' · ' : '') + displayName(v.user);
  const ins = await env.DB.prepare('INSERT INTO table_chat (code, tg_id, name, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(code, v.user.id, name, text, now()).run();
  await env.DB.prepare('DELETE FROM table_chat WHERE code = ?1 AND id < (SELECT MIN(id) FROM (SELECT id FROM table_chat WHERE code = ?1 ORDER BY id DESC LIMIT 500))').bind(code).run();
  return json({ ok: true, id: ins.meta.last_row_id, now: Date.now() });
}
async function apiTableInviteRespond(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  const inv = await env.DB.prepare('SELECT status, kind FROM table_invites WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).first();
  if (!inv || inv.status !== 'pending') return json({ ok: true, gone: true });
  const accept = !!body.accept;
  await env.DB.prepare('UPDATE table_invites SET status = ?1 WHERE code = ?2 AND tg_id = ?3').bind(accept ? 'accepted' : 'declined', code, v.user.id).run();
  if (!accept) return json({ ok: true, joined: false });
  if (inv.kind === 'host') { const lob = await transferHost(env, bot, code, v.user); if (!lob) return json({ ok: false, error: 'lobby_closed' }, 409); const o = await lobbyOpts(env, code); return json({ ok: true, hosting: true, code, online: o.online }); }
  const lobby = await lobbyAny(env, code); if (!lobby || (lobby.status !== 'open' && lobby.status !== 'dealt')) return json({ ok: false, error: 'lobby_closed' }, 409);
  const seated = await seatPlayer(env, bot, code, v.user, pickLang(v.user.language_code)); if (seated === 'host') return json({ ok: false, error: 'host' }, 409); if (seated === 'full') return json({ ok: false, error: 'lobby_closed' }, 409);
  return json({ ok: true, joined: true, code });
}
/* ---------- table flag + Discord voice room (v33, online tables only) ---------- */
async function lobbyLang(env, code) {
  const m = await env.DB.prepare('SELECT lang FROM lobby_meta WHERE code = ?1').bind(code).first('lang'); if (m) return m;
  const l = await lobbyAny(env, code); const u = l ? await userRow(env, l.host_id) : null; return pickLang(u && u.lang); // tables from before v33: the host's Telegram language
}
async function setLobbyLang(env, code, creatorId, lang, force) {
  lang = LANGS.includes(lang) ? lang : 'ru';
  const cur = await env.DB.prepare('SELECT creator_id, lang FROM lobby_meta WHERE code = ?1').bind(code).first();
  if (!cur) { await env.DB.prepare('INSERT OR IGNORE INTO lobby_meta (code, creator_id, lang, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(code, creatorId, lang, now()).run(); return lang; }
  if (cur.lang === lang || cur.creator_id !== creatorId || !force) return cur.lang; // the creator's language only, and only while no voice room carries the flag yet
  const room = await voiceRow(env, code); if (room && room.status === 'on') return cur.lang;
  await env.DB.prepare('UPDATE lobby_meta SET lang = ?1, updated_at = ?2 WHERE code = ?3').bind(lang, now(), code).run(); return lang;
}
async function voiceRow(env, code) { return env.DB.prepare('SELECT * FROM table_voice WHERE code = ?1').bind(code).first(); }
async function voiceOkIds(env, code) { return ((await env.DB.prepare('SELECT tg_id FROM table_voice_ok WHERE code = ?1 ORDER BY at').bind(code).all()).results || []).map(r => r.tg_id); }
/* what the app shows: null when the table has no voice room */
async function voiceInfo(env, code, meId) {
  const r = await voiceRow(env, code); if (!r || (r.status !== 'on' && r.status !== 'error')) return null;
  const ok = await voiceOkIds(env, code);
  return { on: r.status === 'on', error: r.status === 'error' ? (r.error || 'error') : null, invite: r.status === 'on' ? r.invite : '', limit: limitFor(r.seats), seats: r.seats, confirmed: !!r.confirmed, ok, mine: !!(meId && ok.includes(meId)) };
}
const voiceBlocks = async (env, code) => { const r = await voiceRow(env, code); return !!(r && r.status === 'on' && !r.confirmed); };
async function voiceClose(env, code) {
  const r = await voiceRow(env, code); if (!r || r.status === 'deleted') return false;
  if (r.channel_id && discordReady(env)) { const gone = await deleteVoice(env, r.channel_id); if (!gone) { console.error('discord delete failed', code); return false; } }
  await env.DB.prepare('UPDATE table_voice SET status = ?1, confirmed = 0, updated_at = ?2 WHERE code = ?3').bind('deleted', now(), code).run();
  await env.DB.prepare('DELETE FROM table_voice_ok WHERE code = ?1').bind(code).run();
  return true;
}
const VOICE_GRACE_SEC = 180; // after the game the room lives 3 more minutes (goodbyes), then it is removed
/* rooms of tables that are over (closed / finished / older than 8 h) go away; checked on every heartbeat, a few at a time */
async function sweepVoice(env) {
  const ts = now();
  const rows = (await env.DB.prepare(`SELECT v.code FROM table_voice v LEFT JOIN lobbies l ON l.code = v.code LEFT JOIN table_state s ON s.code = v.code WHERE v.status IN ('on', 'error') AND (l.code IS NULL OR l.status = 'closed' OR (l.status = 'finished' AND COALESCE(s.updated_at, 0) < ?1) OR v.created_at < ?2) LIMIT 5`).bind(ts - VOICE_GRACE_SEC, ts - 8 * 3600).all()).results || [];
  for (const r of rows) { try { await voiceClose(env, r.code); } catch (e) { console.error('voice sweep', e); } }
  return rows.length;
}
/* ---------- Discord server channels (webhooks made by discord/setup.mjs): #ищу-игру announcements and #результаты ---------- */
const bg = (env, p) => { const q = Promise.resolve(p).catch(e => console.error('discord bg', e && e.stack || e)); if (env.bg) env.bg(q); return q; }; // after the response (ctx.waitUntil)
/* user text inside Discord embeds: no markdown, no masked links, no mentions */
const dmd = x => String(x == null ? '' : x).replace(/[\\`*_~|[\]()<>#@:]/g, '\\$&');
const TABLE_COLOR = { open: 0xd4a24c, dealt: 0xe0a33c, live: 0x5865f2, finished: 0x4f545c, closed: 0x4f545c };
async function postRow(env, code, kind) { return env.DB.prepare('SELECT * FROM discord_posts WHERE code = ?1 AND kind = ?2').bind(code, kind).first(); }
async function savePost(env, code, kind, o) {
  await env.DB.prepare('INSERT INTO discord_posts (code, kind, message_id, hash, seats, final, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(code, kind) DO UPDATE SET message_id = ?3, hash = ?4, seats = ?5, final = ?6, updated_at = ?7').bind(code, kind, o.message_id || null, o.hash || null, o.seats || null, o.final ? 1 : 0, now()).run();
}
/* the #ищу-игру card of an online table: posted when the table opens online, edited as players sit, the room appears, the game starts, the table closes */
async function announceTable(env, bot, code, opt = {}) {
  if (!discordReady(env)) return null;
  const lobby = await lobbyAny(env, code); if (!lobby) return null;
  const o = await lobbyOpts(env, code); let post = await postRow(env, code, 'table');
  if (post && post.final) return null;
  if (!post && !(o.online && lobby.status === 'open')) return null; // announced only while seats are being filled online
  const seats = Number(opt.seats) || (post && post.seats) || null;
  const ended = !o.online || lobby.status === 'closed' || lobby.status === 'finished';
  const st = !o.online ? 'closed' : lobby.status; const color = TABLE_COLOR[st] || TABLE_COLOR.open;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM lobby_players WHERE code = ?1').bind(code).first('n');
  const host = await userRow(env, lobby.host_id); const tlang = await lobbyLang(env, code); const flag = flagOf(tlang); const voice = await voiceRow(env, code);
  const hl = post && post.hash ? (/"_hl":"([a-z]{2})"/.exec(post.hash) || [])[1] || 'ru' : await hookLang(env, 'tables', tlang); // the card stays in the channel it was posted to
  const T = cardT(hl); const label = T.status[st] || T.status.open;
  const username = ended || !bot ? '' : await botUsername(env, bot);
  const fields = [{ name: T.players, value: `${n}${seats ? ' / ' + seats : ''}${o.hostPlays ? ' · ' + T.seekHost : ''}`, inline: true }, { name: T.host, value: dmd(rowName(host).slice(0, 80)) || '—', inline: true }];
  try { const m = await tableModeOf(env, code); fields.push({ name: T.mode || 'Mode', value: `${t(hl, m.mode === 'classic' ? 'modeClassic' : 'modeRole')} · ${t(hl, m.open ? 'modeOpen' : 'modeClosed')}`, inline: true }); } catch (e) {}
  if (!ended && voice && voice.status === 'on' && voice.invite) fields.push({ name: T.voice, value: `🎧 [${T.voiceLink}](${voice.invite})`, inline: false });
  if (!ended && lobby.status === 'open' && username) fields.push({ name: T.sit, value: `▶️ [${T.openTg}](https://t.me/${username}?start=join_${code})`, inline: false });
  const payload = { embeds: [{ title: `${flag} ${T.table} ${code} · ${label}`, description: ended ? T.ended : T.about, color, fields, timestamp: new Date(lobby.created_at * 1000).toISOString() }] };
  const hash = JSON.stringify(payload) + JSON.stringify({ _hl: hl });
  if (post && post.hash === hash) return null;
  const statusChanged = !!post && !String(post.hash || '').includes(` · ${label}"`);
  if (post && !opt.force && !ended && !statusChanged && now() - post.updated_at < 8) return null; // only the count changed: at most one edit per 8 s
  let r = await hookSend(env, 'tables', payload, post && post.message_id, hl);
  if (!r.ok && r.gone) r = await hookSend(env, 'tables', payload, null, hl);
  if (!r.ok) { console.error('discord announce', r.error); return null; }
  await savePost(env, code, 'table', { message_id: r.id, hash, seats, final: ended });
  return r.id;
}
/* the #результаты card once a game at an online table is over */
async function postResult(env, code, pub) {
  if (!discordReady(env) || !pub || !pub.result || pub.aborted) return null;
  if (await postRow(env, code, 'result')) return null;
  if (!(await lobbyOpts(env, code)).online && !pub.online) return null;
  await savePost(env, code, 'result', { final: true }); // claim first: one card per game even if two publishes race
  const lobby = await lobbyAny(env, code); const host = lobby ? await userRow(env, lobby.host_id) : null; const tlang = await lobbyLang(env, code); const flag = flagOf(tlang);
  const hl = await hookLang(env, 'results', tlang); const T = cardT(hl);
  const side = pub.result.side; const color = side === 'mafia' ? 0x8b1e2d : side === 'city' ? 0xd4a24c : 0x7a7f8c;
  const roles = (Array.isArray(pub.roles) ? pub.roles : []).slice().sort((a, b) => (a.place || 99) - (b.place || 99) || a.seat - b.seat);
  const medal = p => (p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : '▫️');
  const rk = await ranksOf(env, roles.map(r => Number(r.tgId)).filter(Boolean)); // v54: the rank of every Telegram player, from the server's own ratings
  const line = r => `${medal(r.place)} \`${String(r.seat).padStart(2)}\` ${rk[Number(r.tgId)] != null ? RANK_EMOJI[rk[Number(r.tgId)]] + ' ' : ''}${dmd(String(r.name || '—').slice(0, 32))} — ${dmd(String(r.rn || r.roleId || '').slice(0, 32))} ${r.won ? '✅' : '❌'}${typeof r.total === 'number' ? ` ${r.total > 0 ? '+' : ''}${r.total}` : ''}`;
  let list = ''; for (const r of roles) { const l = line(r) + '\n'; if (list.length + l.length > 3800) { list += '…'; break; } list += l; }
  const payload = { embeds: [{ title: `🏆 ${String(pub.result.title || T.results).slice(0, 200)}`, description: `${flag} ${T.table} **${code}** · ${T.host_l} ${dmd(rowName(host).slice(0, 60)) || '—'}${pub.day ? ` · ${T.days}: ${pub.day}` : ''}\n\n${list}`, color, timestamp: new Date().toISOString(), footer: { text: T.footer } }] };
  const r = await hookSend(env, 'results', payload, null, hl);
  if (!r.ok) { console.error('discord result', r.error); await env.DB.prepare('DELETE FROM discord_posts WHERE code = ?1 AND kind = ?2').bind(code, 'result').run(); return null; }
  await savePost(env, code, 'result', { message_id: r.id, final: true });
  return r.id;
}
/* cards of tables that ended without anyone polling (closed by the heartbeat, superseded, abandoned) get their final state */
async function sweepPosts(env, bot) {
  const rows = (await env.DB.prepare("SELECT p.code FROM discord_posts p JOIN lobbies l ON l.code = p.code WHERE p.kind = 'table' AND p.final = 0 AND l.status IN ('closed', 'finished') LIMIT 3").all()).results || [];
  for (const r of rows) { try { await announceTable(env, bot, r.code, { force: true }); } catch (e) { console.error('post sweep', e); } }
}
/* ---------- v55 seasons: closing a finished season (5-minute cron) ---------- */
/* season 1 started with ratings already earned: its best so far is rebuilt once from the games (only where the games add up to the rating now) */
async function backfillPeaks(env) {
  const rows = (await env.DB.prepare('SELECT summary FROM games ORDER BY created_at, id LIMIT 50000').all()).results || [];
  const cum = {}, best = {};
  for (const g of rows) { let pl = []; try { pl = JSON.parse(g.summary || '[]'); } catch (e) { continue; } for (const p of pl) { const id = Number(p && p.tgId); if (!id) continue; cum[id] = (cum[id] || 0) + (Number(p.points) || 0); best[id] = Math.max(best[id] == null ? 0 : best[id], cum[id]); } }
  const rat = (await env.DB.prepare('SELECT tg_id, points FROM ratings WHERE games > 0').all()).results || []; const ts = now(); const vals = [];
  const int = x => { const v = Math.trunc(Number(x)); return Number.isSafeInteger(v) ? v : null; }; // numbers only go into the SQL text
  for (const r of rat) { const id = int(r.tg_id), pts = int(r.points); if (id == null || pts == null) continue; const peak = cum[id] === pts ? Math.max(best[id], pts) : pts; vals.push(`(1, ${id}, ${int(peak)}, ${ts})`); }
  for (let i = 0; i < vals.length; i += 800) await env.DB.prepare(`INSERT INTO season_peak (season, tg_id, peak, peak_at) VALUES ${vals.slice(i, i + 800).join(', ')} ON CONFLICT(season, tg_id) DO UPDATE SET peak = MAX(season_peak.peak, excluded.peak)`).run();
  await cfgSet(env, 'season:peakfill:1', String(vals.length)); return vals.length;
}
const fmtDay = d => `${String(d.d).padStart(2, '0')}.${String(d.m).padStart(2, '0')}.${d.y}`;
async function runSeasonCron(env, bot) {
  const sz = seasonNow(env);
  if (!(await cfgGet(env, 'season:peakfill:1'))) await backfillPeaks(env);
  const last = sz.phase === 'break' ? sz.n : sz.n - 1; if (last < 1) return null;
  const key = 'season:closed:' + last; if (await cfgGet(env, key)) return null;
  const ts = now();
  await env.DB.batch([ // one transaction: the results, every rating back to 1000, the mark
    env.DB.prepare('INSERT OR IGNORE INTO season_results (season, tg_id, points, games, wins, peak, created_at) SELECT ?1, r.tg_id, r.points, r.games, r.wins, MAX(r.points, COALESCE(p.peak, r.points)), ?2 FROM ratings r LEFT JOIN season_peak p ON p.season = ?1 AND p.tg_id = r.tg_id WHERE r.games > 0').bind(last, ts),
    env.DB.prepare('UPDATE ratings SET points = 0, updated_at = ?1 WHERE points != 0').bind(ts),
    env.DB.prepare('INSERT INTO discord_cfg (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3').bind(key, String(ts), ts),
    env.DB.prepare('DELETE FROM discord_cfg WHERE key = ?1').bind(LB_KEY)
  ]);
  const legends = (await env.DB.prepare('SELECT s.tg_id, s.points, u.first_name, u.last_name, u.username, u.lang FROM season_results s LEFT JOIN users u ON u.tg_id = s.tg_id WHERE s.season = ?1 AND s.games >= ?2 AND s.points >= ?3 ORDER BY s.points DESC').bind(last, RANK_NOVICE_GAMES, RANK_MIN[RANK_MIN.length - 1] - 1000).all()).results || [];
  const nx = seasonAt(sz.next); const nextDay = fmtDay(sz.phase === 'break' ? sz.nextDay : nx.firstDay);
  const skin = await grantSeasonSkin(env, last, legends.map(l => l.tg_id), ts); // v56: the season's skin — owned and worn at once
  for (const l of legends.slice(0, 300)) { try { const lang = pickLang(l.lang); await bot.send(l.tg_id, t(lang, skin ? 'seasonLegendSkin' : 'seasonLegend', { n: last, rating: 1000 + l.points, next: nextDay, skin: skin ? skinName(skin, lang) : '' }), bot.playButton(t(lang, 'play'), env.APP_URL)); } catch (e) { console.error('season legend', e); } }
  const list = legends.map((l, i) => `${i + 1}. ${esc(rowName(l) || String(l.tg_id))}${l.username ? ' @' + esc(l.username) : ''} (id <code>${l.tg_id}</code>) — ${1000 + l.points}`);
  const head = `🏁 <b>Сезон ${last} завершён.</b> Рейтинг всех игроков сброшен до 1000, межсезонье до начала сезона ${last + 1} — ${nextDay}.\n👑 Легенд в конце сезона: <b>${legends.length}</b>${legends.length ? (skin ? ` — им выдан и надет Epic-скин «${esc(skinName(skin, 'ru'))}»:` : ' — им обещан Epic-скин:') : '.'}`;
  const chunks = [head]; for (const line of list) { if ((chunks[chunks.length - 1] + '\n' + line).length > 3800) chunks.push(line); else chunks[chunks.length - 1] += '\n' + line; }
  const admins = String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean);
  for (const a of admins) for (const c of chunks) { try { await bot.send(a, c); } catch (e) { console.error('season admin', e); } }
  return { closed: last, legends: legends.length, skin };
}
/* ---------- v54 ranks on the Discord server ---------- */
async function ranksOf(env, ids) {
  ids = [...new Set(ids)].slice(0, 40); const out = {}; if (!ids.length) return out;
  const rows = (await env.DB.prepare(`SELECT tg_id, points, games FROM ratings WHERE tg_id IN (${ids.map((_, i) => '?' + (i + 1)).join(',')})`).bind(...ids).all()).results || [];
  for (const r of rows) out[r.tg_id] = rankIdx(1000 + (r.points || 0), r.games || 0);
  for (const id of ids) if (out[id] == null) out[id] = 0;
  return out;
}
async function topPlace(env, tgId) { try { const { top } = await cachedLeaderboard(env); const r = top.slice(0, 3).find(x => x.tgId === Number(tgId)); return r ? r.rank : 0; } catch (e) { return 0; } }
/* the eight rank roles (made by discord/setup.mjs, found by name, cached in discord_cfg for 6 hours) */
async function rankRoleIds(env, fresh) {
  const key = 'rank_roles'; const ts = now();
  if (!fresh) { const c = await env.DB.prepare('SELECT value, updated_at FROM discord_cfg WHERE key = ?1').bind(key).first(); if (c && ts - c.updated_at < (c.value ? 6 * 3600 : 600)) { try { return c.value ? JSON.parse(c.value) : null; } catch (e) {} } }
  const r = await dcall(env, 'GET', `/guilds/${String(env.DISCORD_GUILD_ID).trim()}/roles`); if (!r.ok || !Array.isArray(r.data)) return null;
  const ids = RANK_EMOJI.map((_, i) => { const x = r.data.find(y => y && y.name === rankRoleName(i)); return x ? String(x.id) : null; });
  const val = ids.every(Boolean) ? JSON.stringify(ids) : '';
  await cfgSet(env, key, val); return val ? ids : null;
}
/* every 15 minutes: a linked member gets the role of his rank, the old one goes; an unlinked one loses it (≤ 15 changes a run) */
async function syncRankRoles(env) {
  if (!discordReady(env)) return { ok: false, error: 'no_discord' };
  const roles = await rankRoleIds(env, false); if (!roles) return { ok: false, error: 'no_roles' };
  const g = String(env.DISCORD_GUILD_ID).trim(); let changed = 0, failed = 0; const LIMIT = 15;
  const rows = (await env.DB.prepare(`SELECT m.user_id, r.points, r.games, d.rank AS cur FROM discord_members m LEFT JOIN ratings r ON r.tg_id = m.tg_id LEFT JOIN discord_rank d ON d.user_id = m.user_id
    WHERE m.status = 'in' AND m.tg_id IS NOT NULL ORDER BY m.updated_at DESC LIMIT 1000`).all()).results || [];
  for (const m of rows) {
    if (changed + failed >= LIMIT) break;
    const want = rankIdx(1000 + (m.points || 0), m.games || 0); if (m.cur === want) continue;
    const put = await dcall(env, 'PUT', `/guilds/${g}/members/${m.user_id}/roles/${roles[want]}`);
    if (!put.ok) {
      failed++; if (put.status === 404 && /role/i.test(String(put.error || ''))) { await rankRoleIds(env, true); break; } // a rank role deleted by hand: look again next time
      if (put.status === 404) await env.DB.prepare('INSERT INTO discord_rank (user_id, rank, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET rank = ?2, updated_at = ?3').bind(m.user_id, want, now()).run(); // not on the server any more: no retry until the rank changes
      continue;
    }
    if (m.cur != null && roles[m.cur] && m.cur !== want) await dcall(env, 'DELETE', `/guilds/${g}/members/${m.user_id}/roles/${roles[m.cur]}`);
    await env.DB.prepare('INSERT INTO discord_rank (user_id, rank, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET rank = ?2, updated_at = ?3').bind(m.user_id, want, now()).run();
    changed++;
  }
  // unlinked (/deletedata, another account) or gone: the role is taken back while the member is still on the server
  const stale = (await env.DB.prepare(`SELECT d.user_id, d.rank, m.status FROM discord_rank d LEFT JOIN discord_members m ON m.user_id = d.user_id WHERE m.user_id IS NULL OR m.tg_id IS NULL OR m.status != 'in' LIMIT 10`).all()).results || [];
  for (const d of stale) {
    if (d.status === 'in' && roles[d.rank]) await dcall(env, 'DELETE', `/guilds/${g}/members/${d.user_id}/roles/${roles[d.rank]}`);
    await env.DB.prepare('DELETE FROM discord_rank WHERE user_id = ?1').bind(d.user_id).run();
  }
  return { ok: true, changed, failed, removed: stale.length };
}
/* ---------- Discord server analytics (v35): who joined through whose invite, who left — polled every minute by the cron ---------- */
async function cfgGet(env, key) { return env.DB.prepare('SELECT value FROM discord_cfg WHERE key = ?1').bind(key).first('value'); }
async function cfgSet(env, key, value) { await env.DB.prepare('INSERT INTO discord_cfg (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3').bind(key, value == null ? null : String(value), now()).run(); }
const dname = u => (u && (u.global_name || u.username)) || '—';
const tgLabel = r => (r ? `${rowName(r)}${r.username ? ' (@' + r.username + ')' : ''}` : '');
async function guildMembers(env) {
  const out = []; let after = '0';
  for (let i = 0; i < 25; i++) {
    const r = await dcall(env, 'GET', `/guilds/${String(env.DISCORD_GUILD_ID).trim()}/members?limit=1000&after=${after}`);
    if (!r.ok) return { error: r.error, status: r.status };
    out.push(...(r.data || [])); if (!r.data || r.data.length < 1000) break; after = r.data[r.data.length - 1].user.id;
  }
  return { members: out };
}
/* where an invite code came from, in words: a personal app link, a member's invite, a table's voice room */
async function inviteSource(env, inv, row) {
  if (row && row.tg_id) { const u = await userRow(env, row.tg_id); return { via: `личная ссылка из приложения · ${tgLabel(u) || row.tg_id}`, inviterTg: row.tg_id, inviterId: null }; }
  const room = await env.DB.prepare('SELECT code FROM table_voice WHERE invite = ?1').bind('https://discord.gg/' + inv.code).first('code');
  if (room) return { via: `голосовой канал стола ${room}`, inviterTg: null, inviterId: null };
  if (inv.inviter && inv.inviter.bot) return { via: `ссылка бота (${inv.channel ? '#' + inv.channel.name : inv.code})`, inviterTg: null, inviterId: null };
  if (inv.inviter) return { via: `приглашение от ${dname(inv.inviter)} (@${inv.inviter.username})`, inviterTg: null, inviterId: inv.inviter.id };
  return { via: `ссылка ${inv.code}`, inviterTg: null, inviterId: null };
}
async function postAnalytics(env, embed) { try { await hookSend(env, 'analytics', { embeds: [Object.assign({ timestamp: new Date().toISOString() }, embed)] }); } catch (e) { console.error('analytics post', e); } }
async function syncDiscordMembers(env) {
  if (!discordReady(env)) return { skipped: true };
  const g = String(env.DISCORD_GUILD_ID).trim(); const ts = now();
  const mem = await guildMembers(env);
  if (mem.error) { // "Server Members Intent" switched off in the Developer Portal: say so once a day
    const last = Number(await cfgGet(env, 'members_error_at')) || 0;
    if (ts - last > 86400) { await cfgSet(env, 'members_error_at', ts); await postAnalytics(env, { title: '⚠️ Аналитика не видит участников', color: 0xe0a33c, description: `Discord ответил: ${String(mem.error).slice(0, 200)}.\nВключите **Server Members Intent**: Developer Portal → приложение → Бот → Privileged Gateway Intents.` }); }
    return { error: mem.error };
  }
  const invR = await dcall(env, 'GET', `/guilds/${g}/invites`); const invites = invR.ok && Array.isArray(invR.data) ? invR.data : [];
  const known = new Map(((await env.DB.prepare('SELECT * FROM discord_invites').all()).results || []).map(r => [r.code, r]));
  const members = mem.members.filter(m => m.user && !m.user.bot);
  const inside = new Map(((await env.DB.prepare("SELECT * FROM discord_members WHERE status = 'in'").all()).results || []).map(r => [r.user_id, r]));
  const saveInvites = async () => { for (const inv of invites) { const k = known.get(inv.code); if (!k) await env.DB.prepare('INSERT INTO discord_invites (code, uses, inviter_id, inviter_name, channel_id, tg_id, kind, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7, ?7)').bind(inv.code, inv.uses || 0, inv.inviter ? inv.inviter.id : null, inv.inviter ? dname(inv.inviter) : null, inv.channel ? inv.channel.id : null, inv.inviter && inv.inviter.bot ? 'bot' : 'member', ts).run(); else if (k.uses !== (inv.uses || 0)) await env.DB.prepare('UPDATE discord_invites SET uses = ?1, updated_at = ?2 WHERE code = ?3').bind(inv.uses || 0, ts, inv.code).run(); } };
  if (!(await cfgGet(env, 'members_baseline'))) { // first look at the server: everyone already inside is the baseline, no events
    for (const m of members) await env.DB.prepare("INSERT INTO discord_members (user_id, username, display, status, joined_at, via, updated_at) VALUES (?1, ?2, ?3, 'in', ?4, 'до запуска аналитики', ?5) ON CONFLICT(user_id) DO UPDATE SET status = 'in', username = ?2, display = ?3").bind(m.user.id, m.user.username, dname(m.user), m.joined_at ? Math.floor(Date.parse(m.joined_at) / 1000) : ts, ts).run();
    await saveInvites(); await cfgSet(env, 'members_baseline', ts); await cfgSet(env, 'members_count', members.length);
    return { baseline: members.length };
  }
  const fresh = members.filter(m => !inside.has(m.user.id)).sort((a, b) => Date.parse(a.joined_at || 0) - Date.parse(b.joined_at || 0));
  const gone = [...inside.values()].filter(r => !members.some(m => m.user.id === r.user_id));
  // which invites were used since the last look: their uses grew (a code unknown so far counts from 0)
  const pool = []; for (const inv of invites) { const k = known.get(inv.code); const d = (inv.uses || 0) - (k ? k.uses : 0); for (let i = 0; i < d; i++) pool.push(inv); }
  const exact = pool.length === fresh.length && (fresh.length <= 1 || new Set(pool.map(x => x.code)).size === 1); // several people through different links in one minute: the pairing is a guess (≈)
  for (let i = 0; i < fresh.length; i++) {
    const m = fresh[i]; const inv = pool[i] || null; const row = inv ? known.get(inv.code) || null : null;
    const src = inv ? await inviteSource(env, inv, row) : { via: 'неизвестно (ванити-ссылка, виджет или приглашение уже истекло)', inviterTg: null, inviterId: null };
    if (inv && !exact) src.via += ' ≈';
    const prev = await env.DB.prepare('SELECT tg_id FROM discord_members WHERE user_id = ?1').bind(m.user.id).first('tg_id');
    let tg = prev || null; // a personal app link ties the newcomer to its Telegram owner, unless that account is tied to someone else already
    if (!tg && src.inviterTg && exact) { const taken = await env.DB.prepare('SELECT 1 FROM discord_members WHERE tg_id = ?1').bind(src.inviterTg).first(); if (!taken) tg = src.inviterTg; }
    const joined = m.joined_at ? Math.floor(Date.parse(m.joined_at) / 1000) : ts;
    await env.DB.prepare("INSERT INTO discord_members (user_id, username, display, status, joined_at, left_at, invite_code, via, inviter_id, inviter_tg, tg_id, updated_at) VALUES (?1, ?2, ?3, 'in', ?4, NULL, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT(user_id) DO UPDATE SET username = ?2, display = ?3, status = 'in', joined_at = ?4, left_at = NULL, invite_code = ?5, via = ?6, inviter_id = ?7, inviter_tg = ?8, tg_id = ?9, updated_at = ?10")
      .bind(m.user.id, m.user.username, dname(m.user), joined, inv ? inv.code : null, src.via, src.inviterId, src.inviterTg, tg, ts).run();
    await env.DB.prepare('INSERT INTO discord_events (kind, user_id, invite_code, via, inviter_id, inviter_tg, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind('join', m.user.id, inv ? inv.code : null, src.via, src.inviterId, src.inviterTg, ts).run();
    const age = snowflakeTime(m.user.id); const tgRow = tg ? await userRow(env, tg) : null;
    const fields = [{ name: 'Откуда', value: src.via.slice(0, 1000) }];
    if (src.inviterId) fields.push({ name: 'Пригласил', value: `<@${src.inviterId}>`, inline: true });
    if (inv) fields.push({ name: 'Код', value: inv.code, inline: true });
    fields.push({ name: 'Участников', value: String(members.length), inline: true });
    if (tgRow) fields.push({ name: 'Telegram', value: tgLabel(tgRow).slice(0, 200), inline: true });
    if (age) fields.push({ name: 'Аккаунт Discord', value: `<t:${Math.floor(age / 1000)}:R>`, inline: true });
    await postAnalytics(env, { title: '📥 Новый участник', color: 0x3ba55d, description: `<@${m.user.id}> · ${dname(m.user)} (@${m.user.username})`, fields });
  }
  for (const r of gone) {
    await env.DB.prepare("UPDATE discord_members SET status = 'left', left_at = ?1, updated_at = ?1 WHERE user_id = ?2").bind(ts, r.user_id).run();
    await env.DB.prepare('INSERT INTO discord_events (kind, user_id, invite_code, via, inviter_id, inviter_tg, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind('leave', r.user_id, r.invite_code, r.via, r.inviter_id, r.inviter_tg, ts).run();
    const days = r.joined_at ? Math.max(0, Math.round((ts - r.joined_at) / 86400)) : null; const tgRow = r.tg_id ? await userRow(env, r.tg_id) : null;
    const fields = [{ name: 'Пришёл', value: String(r.via || 'неизвестно').slice(0, 1000) }];
    if (days !== null) fields.push({ name: 'Был на сервере', value: days ? `${days} дн.` : 'меньше суток', inline: true });
    fields.push({ name: 'Участников', value: String(members.length), inline: true });
    if (tgRow) fields.push({ name: 'Telegram', value: tgLabel(tgRow).slice(0, 200), inline: true });
    await postAnalytics(env, { title: '📤 Вышел с сервера', color: 0x8b1e2d, description: `<@${r.user_id}> · ${r.display || r.username || r.user_id}${r.username ? ` (@${r.username})` : ''}`, fields });
  }
  await saveInvites(); await cfgSet(env, 'members_count', members.length);
  return { joined: fresh.length, left: gone.length, members: members.length };
}
/* the finder's Discord panel: who is online on the server and who sits in voice rooms (the server widget, cached for 30 s) */
const WIDGET_TTL = 30;
async function apiDiscordWidget(env) {
  if (!discordReady(env)) return json({ ok: false, error: 'discord_off' }, 503);
  const c = await env.DB.prepare("SELECT value, updated_at FROM discord_cfg WHERE key = 'widget'").first();
  if (c && c.value && now() - c.updated_at < WIDGET_TTL) return json(JSON.parse(c.value), 200, { 'Cache-Control': 'public, max-age=20' });
  const r = await dcall(env, 'GET', `/guilds/${String(env.DISCORD_GUILD_ID).trim()}/widget.json`);
  if (!r.ok || !r.data) { if (c && c.value) return json(JSON.parse(c.value)); return json({ ok: false, error: r.status === 403 ? 'widget_disabled' : 'discord_failed' }, 502); }
  const w = r.data; const members = Array.isArray(w.members) ? w.members : []; const chans = Array.isArray(w.channels) ? w.channels : [];
  const rooms = chans.map(ch => ({ name: String(ch.name || '').slice(0, 60), n: members.filter(m => m.channel_id === ch.id).length, table: /Mafia · [A-Z0-9]{4,8}$/.test(ch.name || '') })).filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 8);
  const out = { ok: true, name: w.name || 'Mafia Pro', online: Number(w.presence_count) || members.length, inVoice: members.filter(m => m.channel_id).length, rooms,
    avatars: members.slice(0, 12).map(m => ({ name: String(m.username || '').slice(0, 32), avatar: /^https:\/\//.test(m.avatar_url || '') ? m.avatar_url : '', voice: !!m.channel_id })), invite: w.instant_invite || null, at: now() * 1000 };
  await env.DB.prepare("INSERT INTO discord_cfg (key, value, updated_at) VALUES ('widget', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2").bind(JSON.stringify(out), now()).run();
  return json(out, 200, { 'Cache-Control': 'public, max-age=20' });
}
/* the app's Discord button: a personal invite per Telegram user (whoever joins through it first is tied to that Telegram account) */
async function welcomeChannel(env) {
  const c = await cfgGet(env, 'welcome_channel'); if (c) return c;
  const g = await dcall(env, 'GET', `/guilds/${String(env.DISCORD_GUILD_ID).trim()}`); const id = g.ok && g.data ? g.data.system_channel_id : null;
  if (id) await cfgSet(env, 'welcome_channel', id); return id;
}
async function apiDiscordInvite(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!discordReady(env)) return json({ ok: false, error: 'discord_off' }, 503);
  const linked = await env.DB.prepare("SELECT user_id, display, status FROM discord_members WHERE tg_id = ?1 ORDER BY status = 'in' DESC LIMIT 1").bind(v.user.id).first();
  const mine = await env.DB.prepare("SELECT code FROM discord_invites WHERE tg_id = ?1 AND kind = 'app' ORDER BY created_at DESC LIMIT 1").bind(v.user.id).first('code');
  if (mine) return json({ ok: true, url: 'https://discord.gg/' + mine, linked: linked ? { name: linked.display, inside: linked.status === 'in' } : null });
  const ch = await welcomeChannel(env); if (!ch) return json({ ok: false, error: 'no_channel' }, 502);
  const r = await dcall(env, 'POST', `/channels/${ch}/invites`, { max_age: 0, max_uses: 0, unique: true, temporary: false });
  if (!r.ok || !r.data || !r.data.code) { if (r.status === 404) await cfgSet(env, 'welcome_channel', null); return json({ ok: false, error: 'discord_failed', detail: r.error }, 502); }
  await env.DB.prepare("INSERT INTO discord_invites (code, uses, inviter_id, inviter_name, channel_id, tg_id, kind, created_at, updated_at) VALUES (?1, 0, ?2, ?3, ?4, ?5, 'app', ?6, ?6) ON CONFLICT(code) DO UPDATE SET tg_id = ?5, kind = 'app'").bind(r.data.code, r.data.inviter ? r.data.inviter.id : null, 'Mafia Pro', ch, v.user.id, now()).run();
  return json({ ok: true, url: 'https://discord.gg/' + r.data.code, linked: linked ? { name: linked.display, inside: linked.status === 'in' } : null });
}
/* ---------- slash commands: /stats [player], /link, /invites (admins) ---------- */
const ephemeral = (content, extra = {}) => json(Object.assign({ type: 4, data: Object.assign({ content, flags: 64, allowed_mentions: { parse: [] } }, extra) }));
const ruPl = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; };
function pct(a, b) { return b ? Math.round(100 * a / b) + '%' : '—'; }
async function statsEmbed(env, tgId, member) {
  const d = await profileData(env, tgId); if (!d) return null;
  const r = d.rating; const top = (d.roles || []).slice(0, 3).map(x => `${ROLE_NAMES[x.roleId] || x.roleId} — ${x.wins}/${x.games}`).join('\n');
  const st = d.streaks || {}; const best = Object.entries(st).filter(([, n]) => n >= 2).map(([k, n]) => `${{ city: 'город', mafia: 'мафия', neutral: 'нейтрал' }[k]} ×${n}`).join(', ');
  const recent = (d.recent || []).slice(0, 5).map(g => (g.won ? '✅' : '❌')).join(' ');
  const ri = rankIdx(r.points, r.games); const nx = rankNext(r.points, r.games); const place = await topPlace(env, tgId);
  const rankVal = `**${rankLabel('ru', ri)}**${place ? ` · ${['', '🥇', '🥈', '🥉'][place]} №${place} в рейтинге` : ''}${nx && nx.games != null ? `\nещё ${nx.games} ${ruPl(nx.games, 'партия', 'партии', 'партий')} — и появится ранг` : nx ? `\nдо «${rankName('ru', nx.idx)}» — ${nx.points} ${ruPl(nx.points, 'очко', 'очка', 'очков')}` : ''}`;
  const fields = [{ name: 'Ранг', value: rankVal }, { name: 'Рейтинг', value: String(r.points) + (d.peak ? ` · максимум сезона ${d.peak.season}: ${d.peak.points}` : ''), inline: true }, { name: 'Игр', value: String(r.games || 0), inline: true }, { name: 'Побед', value: `${r.wins || 0} · ${pct(r.wins || 0, r.games || 0)}`, inline: true }];
  if (r.hosted) fields.push({ name: 'Вёл партий', value: `${r.hosted}${hostLevel(r.hosted) ? ` · 🎩 ${t('ru', 'hostLvl' + hostLevel(r.hosted))}` : ''}`, inline: true });
  if (d.user.club) fields.push({ name: 'Клуб', value: dmd(d.user.club.slice(0, 100)), inline: true });
  if (best) fields.push({ name: 'Серия побед', value: best, inline: true });
  if (top) fields.push({ name: 'Лучшие роли', value: top.slice(0, 1000) });
  if (recent) fields.push({ name: 'Последние партии', value: recent });
  return { title: `📊 ${d.user.name}`.slice(0, 250), url: d.user.username ? `https://t.me/${d.user.username}` : undefined, description: `${member ? `<@${member}> · ` : ''}игрок Mafia Pro${d.user.since ? ` с <t:${Math.floor(d.user.since / 1000)}:D>` : ''}`, color: 0xd4a24c, thumbnail: d.user.photo && /^https:\/\//.test(d.user.photo) ? { url: d.user.photo } : undefined, fields, footer: { text: 'Mafia Pro · статистика из приложения' } };
}
async function onInteraction(env, bot, it) {
  if (it.type === 1) return json({ type: 1 }); // PING from Discord when the endpoint is saved
  if (it.type === 3) return json(await handleButton(env, it)); // buttons in 🌐・language: language and game roles (v34)
  if (it.type !== 2 || !it.data) return ephemeral('Неизвестное действие.');
  const me = (it.member && it.member.user) || it.user || {}; const name = it.data.name;
  if (name === 'stats') {
    const opt = (it.data.options || []).find(o => o.name === 'player'); const target = opt ? String(opt.value) : String(me.id);
    const tu = opt && it.data.resolved && it.data.resolved.users ? it.data.resolved.users[target] : me;
    const row = await env.DB.prepare('SELECT tg_id FROM discord_members WHERE user_id = ?1').bind(target).first('tg_id');
    if (!row) return ephemeral(target === String(me.id) ? 'Ваш Discord ещё не привязан к Mafia Pro. Введите **/link** — бот пришлёт ссылку в Telegram, откройте её, и статистика появится.' : `У **${dname(tu)}** Discord не привязан к Mafia Pro, поэтому статистики нет. Привязать можно командой **/link**.`);
    const e = await statsEmbed(env, row, target); if (!e) return ephemeral('Игрок ещё не открывал приложение Mafia Pro.');
    return json({ type: 4, data: { embeds: [e], allowed_mentions: { parse: [] } } });
  }
  if (name === 'link') {
    const token = randomId(12); await env.DB.prepare('INSERT INTO discord_links (token, user_id, username, created_at) VALUES (?1, ?2, ?3, ?4)').bind(token, String(me.id), dname(me), now()).run();
    await env.DB.prepare('DELETE FROM discord_links WHERE created_at < ?1').bind(now() - 86400).run();
    const username = await botUsername(env, bot); const url = `https://t.me/${username}?start=dlink_${token}`;
    return ephemeral('Откройте ссылку в Telegram и нажмите «Старт» — бот привяжет этот Discord к вашему аккаунту Mafia Pro. Ссылка действует 30 минут.', { components: [{ type: 1, components: [{ type: 2, style: 5, label: '🔗 Привязать в Telegram', url }] }] });
  }
  if (name === 'invites') {
    let perms = 0n; try { perms = BigInt((it.member && it.member.permissions) || 0); } catch (e) {}
    if (!(perms & 0x20n) && !(perms & 0x8n)) return ephemeral('Команда только для администраторов сервера.');
    const days = Math.max(1, Math.min(365, Number(((it.data.options || []).find(o => o.name === 'days') || {}).value) || 30)); const since = now() - days * 86400;
    const ev = (await env.DB.prepare('SELECT kind, via, inviter_id, inviter_tg FROM discord_events WHERE at > ?1').bind(since).all()).results || [];
    const by = {}; for (const e of ev) { const k = e.inviter_id ? `<@${e.inviter_id}>` : String(e.via || 'неизвестно').replace(/ ≈$/, '').slice(0, 80); const x = by[k] = by[k] || { join: 0, leave: 0 }; x[e.kind]++; }
    const rows = Object.entries(by).sort((a, b) => b[1].join - a[1].join).slice(0, 15).map(([k, x], i) => `${i + 1}. ${k} — пришло ${x.join}${x.leave ? `, ушло ${x.leave}` : ''}`);
    const joins = ev.filter(e => e.kind === 'join').length, leaves = ev.filter(e => e.kind === 'leave').length;
    return ephemeral('', { embeds: [{ title: `📈 Приглашения за ${days} дн.`, color: 0x5865f2, description: (rows.join('\n') || 'Пока никто не пришёл.').slice(0, 3900), fields: [{ name: 'Пришло', value: String(joins), inline: true }, { name: 'Ушло', value: String(leaves), inline: true }, { name: 'Сейчас на сервере', value: String((await cfgGet(env, 'members_count')) || '—'), inline: true }] }] });
  }
  return ephemeral('Неизвестная команда.');
}
/* the Telegram side of /link: /start dlink_<token> */
async function linkDiscord(env, bot, chat, u, token) {
  const row = await env.DB.prepare('SELECT * FROM discord_links WHERE token = ?1').bind(token).first();
  if (!row || now() - row.created_at > 1800) return bot.send(chat, 'Ссылка для привязки Discord устарела. Введите /link в Discord ещё раз.');
  await env.DB.prepare('DELETE FROM discord_links WHERE token = ?1').bind(token).run();
  await env.DB.prepare('UPDATE discord_members SET tg_id = NULL WHERE tg_id = ?1 AND user_id != ?2').bind(u.id, row.user_id).run(); // one Discord account per Telegram account
  await env.DB.prepare("INSERT INTO discord_members (user_id, username, display, status, tg_id, updated_at) VALUES (?1, ?2, ?2, 'in', ?3, ?4) ON CONFLICT(user_id) DO UPDATE SET tg_id = ?3, updated_at = ?4").bind(row.user_id, row.username, u.id, now()).run();
  return bot.send(chat, `✅ Discord <b>${esc(row.username || row.user_id)}</b> привязан к вашему аккаунту Mafia Pro. Теперь <b>/stats</b> в Discord показывает вашу статистику.`);
}
/* host: switch the Discord room on / off, or update its size (seats + 1) */
/* v91: a table without a host gets its voice room by itself; nobody has to confirm it */
async function autoVoice(env, bot, code, seats) {
  if (!discordReady(env)) return; const cur = await voiceRow(env, code); if (cur && cur.status === 'on') return;
  const made = await createVoice(env, code, await lobbyLang(env, code), seats); if (!made.ok) { console.error('auto voice', made.status, made.error); return; } const ts = now();
  await env.DB.prepare("INSERT INTO table_voice (code, channel_id, invite, seats, confirmed, status, error, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, 'on', NULL, ?5, ?5) ON CONFLICT(code) DO UPDATE SET channel_id = ?2, invite = ?3, seats = ?4, confirmed = 1, status = 'on', error = NULL, updated_at = ?5").bind(code, made.channelId, made.invite, seats, ts).run();
  await announceTable(env, bot, code, { force: true, seats });
}
const autoTables = makeAuto({ json, auth, now, pickLang, randomCode, lobbyPlayers, setLobbyOpts, setLobbyLang, seatPlayer, tableOf, recordResult, ownedFor, isAdmin, announceTable, postResult, tableButton, voiceOpen: autoVoice, t, bg });
async function apiLobbyDiscord(env, bot, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  if (!discordReady(env)) return json({ ok: false, error: 'discord_off' }, 503);
  const code = lobby.code; const seats = Math.max(1, Math.min(98, Math.round(Number(body.seats) || 0) || 10));
  if (!body.on) { await voiceClose(env, code); bg(env, announceTable(env, bot, code, { force: true })); return json({ ok: true, code, voice: null }); }
  if (lobby.status !== 'open' && lobby.status !== 'dealt') return json({ ok: false, error: 'lobby_closed' }, 409);
  if (!(await lobbyOpts(env, code)).online) return json({ ok: false, error: 'not_online' }, 409); // Discord only for the online game
  const cur = await voiceRow(env, code);
  if (cur && cur.status === 'on') {
    if (cur.seats !== seats) { const r = await setVoiceLimit(env, cur.channel_id, seats); if (r.ok) await env.DB.prepare('UPDATE table_voice SET seats = ?1, updated_at = ?2 WHERE code = ?3').bind(seats, now(), code).run(); else if (r.status === 404) { await env.DB.prepare('UPDATE table_voice SET status = ?1, updated_at = ?2 WHERE code = ?3').bind('deleted', now(), code).run(); return apiLobbyDiscord(env, bot, body); } } // the channel was removed by hand in Discord: make a new one
    return json({ ok: true, code, voice: await voiceInfo(env, code, v.user.id) });
  }
  if (typeof body.lang === 'string') await setLobbyLang(env, code, v.user.id, body.lang, true);
  const lang = await lobbyLang(env, code);
  const made = await createVoice(env, code, lang, seats); const ts = now();
  if (!made.ok) {
    console.error('discord create failed', made.status, made.error);
    await env.DB.prepare('INSERT INTO table_voice (code, channel_id, invite, seats, confirmed, status, error, created_at, updated_at) VALUES (?1, NULL, NULL, ?2, 0, ?3, ?4, ?5, ?5) ON CONFLICT(code) DO UPDATE SET channel_id = NULL, invite = NULL, seats = ?2, confirmed = 0, status = ?3, error = ?4, updated_at = ?5').bind(code, seats, 'error', made.error, ts).run();
    return json({ ok: false, error: 'discord_failed', detail: made.error }, 502);
  }
  await env.DB.prepare('INSERT INTO table_voice (code, channel_id, invite, seats, confirmed, status, error, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, NULL, ?6, ?6) ON CONFLICT(code) DO UPDATE SET channel_id = ?2, invite = ?3, seats = ?4, confirmed = 0, status = ?5, error = NULL, created_at = ?6, updated_at = ?6').bind(code, made.channelId, made.invite, seats, 'on', ts).run();
  await env.DB.prepare('DELETE FROM table_voice_ok WHERE code = ?1').bind(code).run();
  bg(env, announceTable(env, bot, code, { force: true, seats }));
  return json({ ok: true, code, voice: await voiceInfo(env, code, v.user.id) });
}
/* host: "everyone is on voice" — the deal opens only after this (taken back with confirmed:false) */
async function apiLobbyVoiceConfirm(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const lobby = await hostLobby(env, v, body); if (!lobby) return json({ ok: false, error: 'no_lobby' }, 404);
  const r = await voiceRow(env, lobby.code); if (!r || r.status !== 'on') return json({ ok: false, error: 'no_voice' }, 409);
  const yes = body.confirmed !== false;
  await env.DB.prepare('UPDATE table_voice SET confirmed = ?1, updated_at = ?2 WHERE code = ?3').bind(yes ? 1 : 0, now(), lobby.code).run();
  return json({ ok: true, code: lobby.code, voice: await voiceInfo(env, lobby.code, v.user.id) });
}
/* player: "I'm on voice" (or not any more) — the host sees a mark at the seat */
async function apiTableVoice(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const code = String(body.code || '').toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);
  if (!(await isAtTable(env, code, v.user.id))) return json({ ok: false, error: 'not_seated' }, 403);
  const r = await voiceRow(env, code); if (!r || r.status !== 'on') return json({ ok: false, error: 'no_voice' }, 409);
  if (body.ok === false) await env.DB.prepare('DELETE FROM table_voice_ok WHERE code = ?1 AND tg_id = ?2').bind(code, v.user.id).run();
  else await env.DB.prepare('INSERT INTO table_voice_ok (code, tg_id, at) VALUES (?1, ?2, ?3) ON CONFLICT(code, tg_id) DO UPDATE SET at = ?3').bind(code, v.user.id, now()).run();
  return json({ ok: true, code, voice: await voiceInfo(env, code, v.user.id) });
}
/* the public leaderboard (top 100) is rebuilt by the cron every 10 minutes and served from discord_cfg 'lb:top';
   a new game result or a deleted account drops the cache, so the next request rebuilds it */
const LB_KEY = 'lb:top', LB_EVERY = 600, LB_MAX = 100;
async function buildLeaderboard(env) {
  const sz = seasonNow(env); const final = sz.phase === 'break'; // v55: between seasons the top is the finished season's results
  const rows = (await (final ? env.DB.prepare('SELECT s.tg_id, s.points, s.games, s.wins, r.hosted, u.first_name, u.username, u.photo_url FROM season_results s LEFT JOIN ratings r ON r.tg_id = s.tg_id LEFT JOIN users u ON u.tg_id = s.tg_id WHERE s.season = ?2 AND s.games > 0 ORDER BY s.points DESC, s.wins DESC LIMIT ?1').bind(LB_MAX, sz.n)
    : env.DB.prepare('SELECT r.tg_id, r.points, r.games, r.wins, r.hosted, u.first_name, u.username, u.photo_url FROM ratings r LEFT JOIN users u ON u.tg_id = r.tg_id WHERE r.games > 0 ORDER BY r.points DESC, r.wins DESC LIMIT ?1').bind(LB_MAX)).all()).results || [];
  const top = rows.map((r, i) => ({ rank: i + 1, tgId: r.tg_id, name: r.first_name || r.username || '—', username: r.username || '', photo: r.photo_url || '', points: 1000 + r.points, games: r.games, wins: r.wins, hosted: r.hosted || 0 }));
  const at = now();
  await env.DB.prepare('INSERT INTO discord_cfg (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3').bind(LB_KEY, JSON.stringify({ top, n: sz.n, final }), at).run();
  return { top, at, final, season: seasonInfo(sz) };
}
async function cachedLeaderboard(env) {
  const r = await env.DB.prepare('SELECT value, updated_at FROM discord_cfg WHERE key = ?1').bind(LB_KEY).first();
  const sz = seasonNow(env);
  if (r && r.value && now() - r.updated_at < LB_EVERY + 60) { try { const v = JSON.parse(r.value); if (v && !Array.isArray(v) && v.n === sz.n && v.final === (sz.phase === 'break')) return { top: v.top, at: r.updated_at, final: v.final, season: seasonInfo(sz) }; } catch (e) {} } // another season or phase: rebuild
  return buildLeaderboard(env);
}
async function dropLeaderboard(env) { await env.DB.prepare('DELETE FROM discord_cfg WHERE key IN (?1, ?2)').bind(LB_KEY, LB_GEO).run(); } // v83: the country and city boards too
async function apiLeaderboard(env, url) {
  const limit = Math.max(1, Math.min(LB_MAX, Number(url.searchParams.get('limit')) || 20));
  const { top, at, final, season } = await cachedLeaderboard(env);
  return json({ ok: true, top: top.slice(0, limit), at: at * 1000, every: LB_EVERY * 1000, final: !!final, season });
}
/* v83: the rating by country — the same points as the overall top (between seasons the finished season's results), grouped by the
   profile's country (user_countries: set from the network at the first open since v75, the player may change or clear it).
   v85: and by city — the profile's city (user_cities, since v85 also set from the network) under one key however it is written
   (cities.js: Київ = Киев = Kyiv), its name in the asker's language; a city not in the dictionary keeps its most common spelling.
   Built on request, kept in discord_cfg 'lb:geo' for 10 minutes (a game result drops it with the top); up to 50 players a country / a city. */
const LB_GEO = 'lb:geo', LB_GEO_MAX = 50, GEO_LANGS = ['ru', 'uk', 'en', 'pl', 'hy'];
const own = (o, k) => typeof k === 'string' && !!o && Object.prototype.hasOwnProperty.call(o, k);
async function buildGeoBoard(env) {
  const sz = seasonNow(env); const final = sz.phase === 'break';
  const rows = (await (final ? env.DB.prepare("SELECT s.tg_id, s.points, s.games, s.wins, r.hosted, u.first_name, u.username, u.photo_url, c.country, ci.city FROM season_results s LEFT JOIN user_countries c ON c.tg_id = s.tg_id LEFT JOIN user_cities ci ON ci.tg_id = s.tg_id LEFT JOIN ratings r ON r.tg_id = s.tg_id LEFT JOIN users u ON u.tg_id = s.tg_id WHERE s.season = ?1 AND s.games > 0 ORDER BY s.points DESC, s.wins DESC").bind(sz.n)
    : env.DB.prepare("SELECT r.tg_id, r.points, r.games, r.wins, r.hosted, u.first_name, u.username, u.photo_url, c.country, ci.city FROM ratings r LEFT JOIN user_countries c ON c.tg_id = r.tg_id LEFT JOIN user_cities ci ON ci.tg_id = r.tg_id LEFT JOIN users u ON u.tg_id = r.tg_id WHERE r.games > 0 ORDER BY r.points DESC, r.wins DESC")).all()).results || [];
  const by = {}, count = {}, cityBy = {}, cityN = {}, spell = {}, ccOf = {};
  const row = (r, list) => ({ rank: list.length + 1, tgId: r.tg_id, name: r.first_name || r.username || '—', username: r.username || '', photo: r.photo_url || '', points: 1000 + r.points, games: r.games, wins: r.wins, hosted: r.hosted || 0 });
  const tally = (m, k) => { m[k] = (m[k] || 0) + 1; };
  for (const r of rows) {
    const cc = String(r.country || '');
    if (CC_RE.test(cc)) { tally(count, cc); const list = by[cc] = by[cc] || []; if (list.length < LB_GEO_MAX) list.push(row(r, list)); }
    const raw = cleanStr(String(r.city || '')).trim().slice(0, 48); const ck = cityKey(raw);
    if (ck) { tally(cityN, ck); const list = cityBy[ck] = cityBy[ck] || []; if (list.length < LB_GEO_MAX) list.push(row(r, list)); tally(spell[ck] = spell[ck] || {}, raw); if (CC_RE.test(cc)) tally(ccOf[ck] = ccOf[ck] || {}, cc); }
  }
  const top1 = m => Object.keys(m || {}).sort((a, b) => m[b] - m[a] || (a < b ? -1 : 1))[0] || '';
  const countries = Object.keys(count).map(c => ({ country: c, players: count[c] })).sort((a, b) => b.players - a.players || (a.country < b.country ? -1 : 1));
  const cities = Object.keys(cityN).map(k => ({ key: k, players: cityN[k], cc: CITY_INFO[k] ? CITY_INFO[k].cc : top1(ccOf[k]), spell: top1(spell[k]) })).sort((a, b) => b.players - a.players || (a.key < b.key ? -1 : 1));
  const at = now(); const v = { by, countries, cityBy, cities, n: sz.n, final };
  await env.DB.prepare('INSERT INTO discord_cfg (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3').bind(LB_GEO, JSON.stringify(v), at).run();
  return Object.assign(v, { at });
}
async function cachedGeoBoard(env) {
  const r = await env.DB.prepare('SELECT value, updated_at FROM discord_cfg WHERE key = ?1').bind(LB_GEO).first(); const sz = seasonNow(env);
  if (r && r.value && now() - r.updated_at < LB_EVERY + 60) { try { const v = JSON.parse(r.value); if (v && v.by && v.cityBy && v.n === sz.n && v.final === (sz.phase === 'break')) return Object.assign(v, { at: r.updated_at }); } catch (e) {} } // a board without cities (built before v85) is rebuilt
  return buildGeoBoard(env);
}
async function apiGeoBoard(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const b = await cachedGeoBoard(env); const sz = seasonNow(env);
  const mineRow = await env.DB.prepare('SELECT country FROM user_countries WHERE tg_id = ?1').bind(v.user.id).first(); const mine = mineRow && CC_RE.test(mineRow.country || '') ? mineRow.country : '';
  const want = typeof body.country === 'string' ? body.country.trim().toUpperCase() : '';
  const country = CC_RE.test(want) ? want : mine || (b.countries[0] ? b.countries[0].country : '');
  const limit = Math.max(1, Math.min(LB_GEO_MAX, Number(body.limit) || 30));
  return json({ ok: true, countries: b.countries, country, mine, top: (own(b.by, country) ? b.by[country] : []).slice(0, limit), at: b.at * 1000, every: LB_EVERY * 1000, final: !!b.final, season: seasonInfo(sz) });
}
/* v85: the rating of one city + every city with players (names in the asker's language, the city's country for the flag) */
async function apiCityBoard(env, body) {
  const v = await auth(env, body); if (!v) return json({ ok: false, error: 'unauthorized' }, 401);
  const b = await cachedGeoBoard(env); const sz = seasonNow(env);
  const lang = GEO_LANGS.includes(body.lang) ? body.lang : (GEO_LANGS.includes(v.user.language_code) ? v.user.language_code : 'ru');
  const mineRow = await env.DB.prepare('SELECT city FROM user_cities WHERE tg_id = ?1').bind(v.user.id).first(); const mine = cityKey(mineRow && mineRow.city);
  const want = typeof body.city === 'string' && body.city.length <= 60 ? body.city : '';
  const city = want && (own(b.cityBy, want) || own(CITY_INFO, want)) ? want : (mine && own(b.cityBy, mine) ? mine : (b.cities[0] ? b.cities[0].key : mine));
  const limit = Math.max(1, Math.min(LB_GEO_MAX, Number(body.limit) || 30));
  const cities = b.cities.map(c => ({ key: c.key, name: cityLabel(c.key, lang, c.spell), cc: c.cc || '', players: c.players }));
  return json({ ok: true, cities, city, mine, top: (own(b.cityBy, city) ? b.cityBy[city] : []).slice(0, limit), at: b.at * 1000, every: LB_EVERY * 1000, final: !!b.final, season: seasonInfo(sz) });
}

/* ---------- router ---------- */
export default {
  async fetch(req, rawEnv, ctx) {
    const env = Object.create(rawEnv, { bg: { value: p => { try { if (ctx && ctx.waitUntil) ctx.waitUntil(p); } catch (e) {} } } }); // background work (Discord posts) after the response
    const url = new URL(req.url); const path = url.pathname.replace(/\/+$/, '') || '/';
    const bot = new Bot(env);
    let g = null;
    try {
      g = await guardRequest(env, req, path); // bans, per-IP limits, body size (security.js)
      if (g.deny) return path.startsWith('/api/') ? withCors(env, req, g.deny) : g.deny;
      if (path === '/webhook' && req.method === 'POST') {
        const no = await webhookGate(env, req, g, bot); if (no) return no; // only Telegram's networks, with the secret
        let upd = null; try { upd = JSON.parse(await readBody(req)); } catch (e) { return new Response('bad request', { status: 400 }); }
        try { await handleUpdate(env, bot, upd); } catch (e) { console.error('update failed', e && e.stack || e); stat(env, '5xx'); }
        return new Response('ok'); // always 200 so Telegram does not retry forever
      }
      if (path === '/posts/draft' && req.method === 'POST') {
        if (!env.BOT_TOKEN || !(await keyGate(env, g, req.headers.get('X-Posts-Key'), await postsKey(env.BOT_TOKEN), 'posts'))) return json({ ok: false, error: 'forbidden' }, 403);
        const r = await apiPostDraft(env, bot, req); return json(r.body, r.status);
      }
      if (path === '/posts/stats' && req.method === 'POST') { // aggregated per-post numbers for the posting agent (no personal data)
        if (!env.BOT_TOKEN || !(await keyGate(env, g, req.headers.get('X-Posts-Key'), await postsKey(env.BOT_TOKEN), 'posts'))) return json({ ok: false, error: 'forbidden' }, 403);
        let b = {}; try { b = JSON.parse(await readBody(req)); } catch (e) {}
        return json(await postStats(env, b && b.days));
      }
      const scb = /^\/social\/cb\/(meta|tiktok)$/.exec(path);
      if (scb && req.method === 'GET') return socialCallback(env, bot, url, scb[1], await isLockdown(env)); // OAuth return (one-use state from /social)
      if ((path === '/social/creds' || path === '/social/report' || path === '/social/stats') && req.method === 'POST') { // the "Social" workflow
        if (!env.BOT_TOKEN || !(await keyGate(env, g, req.headers.get('X-Social-Key'), await socialKey(env.BOT_TOKEN), 'social'))) return json({ ok: false, error: 'forbidden' }, 403);
        let b = {}; try { b = JSON.parse(await readBody(req)); } catch (e) {}
        if (path === '/social/creds') return json(await socialCreds(env, await isLockdown(env))); // lockdown: no tokens leave the vault
        if (path === '/social/report') return json(await socialReport(env, b || {}));
        return json(await socialStats(env, b && b.days));
      }
      if ((path === '/ads/creds' || path === '/ads/stats') && req.method === 'POST') { // the "Ads" workflow (ads/run.mjs)
        if (!env.BOT_TOKEN || !(await keyGate(env, g, req.headers.get('X-Ads-Key'), await adsKey(env.BOT_TOKEN), 'ads'))) return json({ ok: false, error: 'forbidden' }, 403);
        let b = {}; try { b = JSON.parse(await readBody(req)); } catch (e) {}
        return json(path === '/ads/creds' ? await adsCreds(env, b || {}, await isLockdown(env)) : await adsStats(env, b || {}));
      }
      if ((path === '/sec/report' || path === '/sec/act') && req.method === 'POST') { // the "Security" workflow (on-call agent): no personal data in the report
        if (!env.BOT_TOKEN || !(await keyGate(env, g, req.headers.get('X-Sec-Key'), await secKey(env.BOT_TOKEN), 'security'))) return json({ ok: false, error: 'forbidden' }, 403);
        let b = {}; try { b = JSON.parse(await readBody(req)); } catch (e) {}
        return json(path === '/sec/report' ? await securityReport(env, b && b.hours) : await securityAct(env, bot, b || {}));
      }
      if (path === '/discord/interactions' && req.method === 'POST') { // Discord slash commands (Interactions Endpoint URL of the application)
        const raw = await readBody(req);
        if (!(await verifyInteraction(env, req.headers.get('X-Signature-Ed25519'), req.headers.get('X-Signature-Timestamp'), raw))) { secEvent(env, 'discord_sig_fail', 'low', { ih: g.ih, country: g.country, path }); return new Response('invalid request signature', { status: 401 }); }
        let it = null; try { it = JSON.parse(raw); } catch (e) { return new Response('bad request', { status: 400 }); }
        return onInteraction(env, bot, it);
      }
      if (path.startsWith('/api/')) {
        const cors = corsHeaders(env, req);
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        const wrap = p => p.then(r => { for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); if (r.status >= 500) stat(env, '5xx'); return r; });
        if (req.method === 'GET' && path === '/api/leaderboard') return wrap(apiLeaderboard(env, url));
        if (req.method === 'GET' && path === '/api/discord/widget') return wrap(apiDiscordWidget(env));
        if (req.method === 'GET' && path === '/api/clubs/top') return wrap(apiClubsTop(env, url));
        if (req.method !== 'POST') return wrap(Promise.resolve(json({ ok: false, error: 'method' }, 405)));
        let body = null; try { body = JSON.parse(await readBody(req)); } catch (e) { return wrap(Promise.resolve(json({ ok: false, error: e && e.tooBig ? 'too_big' : 'bad_json' }, e && e.tooBig ? 413 : 400))); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return wrap(Promise.resolve(json({ ok: false, error: 'bad_json' }, 400)));
        if (body.initData) { // checked once here: forged signatures are counted, a signed-in player gets their own limit
          const c = await checkInitData(body.initData, env.BOT_TOKEN);
          if (c.ok) { VERIFIED.set(body, c.v); const no = await userGate(env, g, c.v.user.id, path, isAdmin(env, c.v.user.id)); if (no) return wrap(Promise.resolve(no)); }
          else if (c.reason === 'bad_hash' || c.reason === 'too_long') authForged(env, g);
        }
        switch (path) {
          case '/api/me': return wrap(apiMe(env, bot, body, geoOf(req, g)));
          case '/api/friends': return wrap(apiFriends(env, bot, body));
          case '/api/friends/accept': return wrap(apiFriendAccept(env, bot, body));
          case '/api/friends/remove': return wrap(apiFriendRemove(env, body));
          case '/api/friends/invite': return wrap(apiFriendInvite(env, bot, body));
          case '/api/friends/search': return wrap(apiFriendSearch(env, body));
          case '/api/friends/request': return wrap(apiFriendRequest(env, bot, body));
          case '/api/friends/requests': return wrap(apiFriendRequests(env, body));
          case '/api/friends/respond': return wrap(apiFriendRespond(env, bot, body));
          case '/api/ping': return wrap(apiPing(env, bot, body));
          case '/api/profile': return wrap(apiProfile(env, body));
          case '/api/profile/fav': return wrap(apiFavCard(env, body));
          case '/api/leaderboard/country': return wrap(apiGeoBoard(env, body)); // v83
          case '/api/leaderboard/city': return wrap(apiCityBoard(env, body)); // v85
          case '/api/gift/open': return wrap(apiGiftOpen(env, body));
          case '/api/skin/equip': return wrap(apiSkinEquip(env, body));
          case '/api/skins': return wrap(apiSkinsOf(env, body));
          case '/api/skin/buy': return wrap(apiSkinBuy(env, bot, body)); // v63: an Epic skin for emeralds
          case '/api/admin/skins': return wrap(apiAdminSkins(env, bot, body, 'list')); // v68: an admin gives skins
          case '/api/admin/skin': return wrap(apiAdminSkins(env, bot, body, 'set'));
          case '/api/admin/rating': return wrap(apiAdminRating(env, bot, body, 'view')); // v88: an admin changes a player's rating
          case '/api/admin/rating/set': return wrap(apiAdminRating(env, bot, body, 'set'));
          case '/api/emeralds': return wrap(apiEmeralds(env, body));
          case '/api/tournament': return wrap(apiTournament(env, body));
          case '/api/tournament/join': return wrap(apiTournamentJoin(env, bot, body));
          case '/api/tournament/table': return wrap(apiTournamentTable(env, body));
          case '/api/tournament/admin': return wrap(apiTournamentAdmin(env, bot, body));
          case '/api/official': return wrap(apiOfficial(env, body)); // v77: official hosts
          case '/api/official/apply': return wrap(apiOfficialApply(env, bot, body));
          case '/api/official/license': return wrap(apiOfficialLicense(env, body));
          case '/api/official/admin': return wrap(apiOfficialAdmin(env, bot, body));
          case '/api/players': return wrap(apiPlayers(env, body));
          case '/api/admin/grant': return wrap(apiAdmin(env, bot, body, 'grant'));
          case '/api/admin/revoke': return wrap(apiAdmin(env, bot, body, 'revoke'));
          case '/api/admin/grants': return wrap(apiAdmin(env, bot, body, 'grants'));
          case '/api/referrals': return wrap(apiReferrals(env, bot, body));
          case '/api/ref/attach': return wrap(apiRefAttach(env, bot, body));
          case '/api/partner': return wrap(apiPartner(env, bot, body, 'get'));
          case '/api/partner/apply': return wrap(apiPartner(env, bot, body, 'apply'));
          case '/api/admin/partners': return wrap(apiAdminPartners(env, bot, body, 'list'));
          case '/api/admin/partner': return wrap(apiAdminPartners(env, bot, body, 'set'));
          case '/api/clubs': return wrap(apiClubs(env, bot, body));
          case '/api/club': return wrap(apiClub(env, body));
          case '/api/club/apply': return wrap(apiClubApply(env, bot, body));
          case '/api/club/update': return wrap(apiClubUpdate(env, body));
          case '/api/club/invite': return wrap(apiClubInvite(env, bot, body));
          case '/api/club/respond': return wrap(apiClubRespond(env, bot, body));
          case '/api/club/join': return wrap(apiClubJoin(env, bot, body));
          case '/api/club/approve': return wrap(apiClubApprove(env, bot, body));
          case '/api/club/kick': return wrap(apiClubKick(env, bot, body));
          case '/api/club/leave': return wrap(apiClubLeave(env, body));
          case '/api/club/chat': return wrap(apiClubChat(env, body));
          case '/api/club/chat/send': return wrap(apiClubChatSend(env, bot, body));
          case '/api/admin/clubs': return wrap(apiAdminClubs(env, bot, body, 'list'));
          case '/api/admin/club': return wrap(apiAdminClubs(env, bot, body, 'set'));
          case '/api/invoice': return wrap(apiInvoice(env, bot, body));
          case '/api/game/result': return wrap(apiResult(env, bot, body));
          case '/api/auto/quick': return wrap(autoTables.apiQuick(env, bot, body)); // v91
          case '/api/chat/call': return wrap(chats.apiCall(env, bot, body)); // v93: call everybody of a chat to the table
          case '/api/auto/ready': return wrap(autoTables.apiReady(env, bot, body));
          case '/api/lobby': return wrap(apiLobbyCreate(env, bot, body));
          case '/api/lobby/status': return wrap(apiLobbyStatus(env, bot, body));
          case '/api/lobby/deal': return wrap(apiLobbyDeal(env, bot, body));
          case '/api/lobby/close': return wrap(apiLobbyClose(env, body));
          case '/api/lobby/again': return wrap(apiLobbyAgain(env, bot, body));
          case '/api/lobby/role': return wrap(apiLobbyRole(env, bot, body));
          case '/api/lobby/kick': return wrap(apiLobbyKick(env, bot, body));
          case '/api/lobbies': return wrap(apiLobbies(env, bot, body));
          case '/api/discord/invite': return wrap(apiDiscordInvite(env, body));
          case '/api/lobby/discord': return wrap(apiLobbyDiscord(env, bot, body));
          case '/api/lobby/voice-confirm': return wrap(apiLobbyVoiceConfirm(env, body));
          case '/api/table/voice': return wrap(apiTableVoice(env, body));
          case '/api/table/join': return wrap(apiTableJoin(env, bot, body));
          case '/api/table/leave': return wrap(apiTableLeave(env, bot, body));
          case '/api/table/publish': return wrap(apiTablePublish(env, bot, body));
          case '/api/table/state': return wrap(apiTableState(env, bot, body));
          case '/api/table/act': return wrap(apiTableAct(env, body));
          case '/api/table/actions': return wrap(apiTableActions(env, bot, body));
          case '/api/table/chat/send': return wrap(apiTableChatSend(env, body));
          case '/api/table/invite/respond': return wrap(apiTableInviteRespond(env, bot, body));
          case '/api/click': return wrap(apiAdClick(env, req, body).then(r => json(r.body, r.status))); // the ad landing page: no login (ads.js)
          default: return wrap(Promise.resolve(json({ ok: false, error: 'not_found' }, 404)));
        }
      }
      if (path === '/' && req.method === 'GET') return json({ ok: true, service: 'mafia-pro-api', version: VERSION, app: env.APP_URL || null, interactions: !!env.DISCORD_PUBLIC_KEY, pk: env.DISCORD_PUBLIC_KEY ? String(env.DISCORD_PUBLIC_KEY).slice(0, 8) : null });
      return new Response('not found', { status: 404, headers: SEC_HEADERS });
    } catch (e) {
      console.error(e && e.stack || e); stat(env, '5xx');
      return json({ ok: false, error: 'internal' }, 500);
    }
  },
  /* cron (wrangler.toml [triggers]): channel posts whose time has come, new players (growth.js), Discord members, /broadcast portions (broadcast.js) */
  async scheduled(event, env, ctx) {
    if (event && event.cron === '*/15 * * * *') { ctx.waitUntil(syncRankRoles(env).catch(e => console.error('rank roles', e && e.stack || e))); return; } // v54: Discord rank roles, on a trigger of their own
    const minute = !!(event && event.cron === '* * * * *'); // every minute: Discord members; every 5 minutes: channel posts
    if (!minute) ctx.waitUntil(runPostsCron(env, new Bot(env)).catch(e => console.error('posts cron', e && e.stack || e)));
    if (!minute && (!event || !event.scheduledTime || new Date(event.scheduledTime).getUTCMinutes() % 10 === 0)) ctx.waitUntil(buildLeaderboard(env).catch(e => console.error('leaderboard', e && e.stack || e))); // the rating every 10 minutes
    if (!minute) ctx.waitUntil(runGrowthCron(env, new Bot(env)).catch(e => console.error('growth cron', e && e.stack || e))); // new players: notice to admins, daily digest with the table
    if (!minute) ctx.waitUntil(runSocialCron(env, new Bot(env)).catch(e => console.error('social cron', e && e.stack || e))); // social media tokens: twice a day
    if (!minute) ctx.waitUntil(runAdsCron(env).catch(e => console.error('ads cron', e && e.stack || e))); // ad clicks: Meta match data erased after 7 days
    if (!minute) ctx.waitUntil(runSeasonCron(env, new Bot(env)).catch(e => console.error('season cron', e && e.stack || e))); // v55: a finished season → results, ratings back to 1000
    if (!minute) ctx.waitUntil(runTournamentCron(env, new Bot(env)).catch(e => console.error('tournament cron', e && e.stack || e))); // v63: Monday 12:00 registration opens, Saturday the games begin, Monday 00:00 prizes
    if (!minute) ctx.waitUntil(runOfficialCron(env, new Bot(env)).catch(e => console.error('official cron', e && e.stack || e))); // v77: the official host's licence ends soon / ended
    if (minute) ctx.waitUntil(sendGiftsOnce(env, new Bot(env)).catch(e => console.error('gifts report', e && e.stack || e))); // 1.01.2027
    if (minute) ctx.waitUntil(runNewYearCron(env, new Bot(env)).catch(e => console.error('new year', e && e.stack || e))); // 31.12.2026
    if (minute) ctx.waitUntil(chats.cron(env, new Bot(env)).catch(e => console.error('chats cron', e && e.stack || e))); // v92
    if (minute) ctx.waitUntil(autoTables.cron(env, new Bot(env)).catch(e => console.error('auto cron', e && e.stack || e))); // v91
    if (minute) ctx.waitUntil(runTableMenuCron(env, new Bot(env), async l => await supersededTable(env, l.code, l.host_id) || await staleTable(env, l)).catch(e => console.error('table menu', e && e.stack || e)));
    if (minute || !event || !event.cron) ctx.waitUntil(syncDiscordMembers(env).catch(e => console.error('discord members', e && e.stack || e)));
    if (minute || !event || !event.cron) ctx.waitUntil(runBroadcastCron(env, new Bot(env)).catch(e => console.error('broadcast cron', e && e.stack || e))); // /broadcast: the next portion
    if (minute || !event || !event.cron) ctx.waitUntil(runSecurityWatch(env, new Bot(env)).catch(e => console.error('security watch', e && e.stack || e))); // incidents → response → alerts (security.js)
  }
};
