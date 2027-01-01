/* New Year 2027 (the owner's request, 31.12.2026): at 00:00 in Yerevan, Kyiv and Warsaw every player of that country gets greetings in his
   language and a call to open a gift box in the app (src/32-gift.js): a random Epic skin he does not have yet (not the season's one), drawn when
   he opens it. Country — from the profile; without one, by the language
   (uk / pl / hy). Once per player (ny_gifts); in portions from the every-minute cron; who switched the news off finds the box in the app without a message. */
import { SKINS, skinName, equippedSkins, isRoom, isFrame, isTable, ownedSkins } from './skins.js';
import { newsOptOutSql } from './privacy.js';
import { pickLang } from './texts.js';

export const NY = [['AM', 'hy', Date.UTC(2026, 11, 31, 20) / 1000], ['UA', 'uk', Date.UTC(2026, 11, 31, 22) / 1000], ['PL', 'pl', Date.UTC(2026, 11, 31, 23) / 1000]]; // [country, its language, midnight]
export const PROMO_END = Date.UTC(2027, 0, 7, 23) / 1000; // the owner, 31.12 21:45: whoever got no gift takes it from the Sheriff on the home screen, through 7 January (Warsaw); one gift per account
const LAST = 12 * 3600; // the queue is served for 12 hours, new names are added in the first hour only
export const NY_SKINS = Object.keys(SKINS).filter(id => SKINS[id].rarity === 'epic' && !SKINS[id].season && !isRoom(id) && !isFrame(id) && !isTable(id));
export const NY_TEXT = {
  ru: { t: '🎄 <b>С Новым 2027 годом!</b>\n\nПусть в новом году город просыпается без потерь, друзья всегда будут за столом, а мафия — только в игре.', g: '🎁 Для вас есть подарок — случайный эпический облик на карту. Нажмите кнопку и откройте коробку в приложении.', b: '🎁 Получить подарок' },
  uk: { t: '🎄 <b>З Новим 2027 роком!</b>\n\nНехай у новому році місто прокидається без втрат, друзі завжди будуть за столом, а мафія — лише у грі.', g: '🎁 Для вас є подарунок — випадковий епічний образ на карту. Натисніть кнопку й відкрийте коробку в застосунку.', b: '🎁 Отримати подарунок' },
  en: { t: '🎄 <b>Happy New Year 2027!</b>\n\nMay the city wake up without losses, may your friends always be at the table, and may the mafia stay in the game only.', g: '🎁 There is a gift for you: a random Epic skin for a card. Tap the button and open the box in the app.', b: '🎁 Get the gift' },
  pl: { t: '🎄 <b>Szczęśliwego Nowego Roku 2027!</b>\n\nNiech w nowym roku miasto budzi się bez strat, przyjaciele zawsze będą przy stole, a mafia — tylko w grze.', g: '🎁 Mamy dla Ciebie prezent: losową epicką skórkę na kartę. Naciśnij przycisk i otwórz pudełko w aplikacji.', b: '🎁 Odbierz prezent' },
  hy: { t: '🎄 <b>Շնորհավոր Նոր տարի՝ 2027</b>\n\nԹող նոր տարում քաղաքն արթնանա առանց կորուստների, ընկերները միշտ լինեն սեղանի շուրջ, իսկ մաֆիան՝ միայն խաղում։', g: '🎁 Ձեզ համար նվեր կա՝ պատահական էպիկական սքին քարտի համար։ Սեղմեք կոճակը և բացեք տուփը հավելվածում։', b: '🎁 Ստանալ նվերը' }
};
export async function runNewYearCron(env, bot, ts = Math.floor(Date.now() / 1000)) {
  const on = NY.filter(x => ts >= x[2] && ts < x[2] + LAST); if (!on.length) return null;
  for (const [cc, lang, at] of on) if (ts < at + 3600) await env.DB.prepare("INSERT INTO ny_gifts (tg_id, country, status, at) SELECT u.tg_id, ?1, 'pending', ?3 FROM users u LEFT JOIN user_countries c ON c.tg_id = u.tg_id WHERE c.country = ?1 OR (COALESCE(c.country, '') = '' AND substr(COALESCE(u.lang, ''), 1, 2) = ?2) ON CONFLICT(tg_id) DO UPDATE SET country = ?1, status = 'pending' WHERE ny_gifts.status = 'promo' AND ny_gifts.at < ?4").bind(cc, lang, ts, at).run(); // took the gift before midnight: the greetings still come, without a second gift
  const rows = (await env.DB.prepare(`SELECT g.tg_id, g.country, g.skin, u.lang, (u.${newsOptOutSql}) AS news FROM ny_gifts g JOIN users u ON u.tg_id = g.tg_id WHERE g.status = 'pending' ORDER BY u.seen_at DESC LIMIT ?1`).bind(Math.max(1, Number(env.NY_BATCH) || 35)).all()).results || []; let sent = 0;
  for (const r of rows) {
    if (!(await env.DB.prepare("UPDATE ny_gifts SET status = 'working', at = ?2 WHERE tg_id = ?1 AND status = 'pending'").bind(r.tg_id, ts).run()).meta.changes) continue;
    let st = 'quiet', m = null;
    if (r.news) { const L = NY_TEXT[pickLang(r.lang)] || NY_TEXT.ru; try { m = await bot.send(r.tg_id, L.t + (r.skin == null ? '\n\n' + L.g : ''), bot.playButton(r.skin == null ? L.b : '🎲 Mafia Pro', env.APP_URL)); } catch (e) {} st = m && m.ok ? 'sent' : m && m.error_code === 429 ? 'pending' : m && [400, 403].includes(m.error_code) ? 'blocked' : 'failed'; }
    await env.DB.prepare('UPDATE ny_gifts SET status = ?2 WHERE tg_id = ?1').bind(r.tg_id, st).run(); if (st === 'sent') sent++; if (st === 'pending') break; // Telegram asks to slow down: the rest next minute
  }
  for (const [cc, , at] of on) if (ts >= at + 180) await report(env, bot, cc, at, ts);
  return { sent, taken: rows.length };
}
/* once per country, to the admins only: how the greetings went (when the queue is empty, or half an hour after midnight if it is not) */
const CITY = { AM: '🇦🇲 Армения', UA: '🇺🇦 Украина', PL: '🇵🇱 Польша' };
async function report(env, bot, cc, at, ts) {
  const key = 'ny:report:' + cc; if (await env.DB.prepare('SELECT 1 FROM discord_cfg WHERE key = ?1').bind(key).first()) return;
  const rows = (await env.DB.prepare('SELECT status, COUNT(*) AS n, SUM(skin IS NOT NULL) AS o FROM ny_gifts WHERE country = ?1 GROUP BY status').bind(cc).all()).results || []; const n = s => (rows.find(r => r.status === s) || { n: 0 }).n, all = rows.reduce((a, r) => a + r.n, 0), left = n('pending') + n('working'); if (n('pending') && ts < at + 1800) return;
  if (!(await env.DB.prepare('INSERT OR IGNORE INTO discord_cfg (key, value, updated_at) VALUES (?1, ?2, ?3)').bind(key, String(ts), ts).run()).meta.changes) return;
  const text = `🎄 <b>${CITY[cc]}: поздравления</b>\n\nИгроков: ${all}\n✅ Отправлено: ${n('sent')}\n🚫 Не дошло (закрыли бота или не запускали его): ${n('blocked')}\n🔕 Выключили рассылки, коробка ждёт в приложении: ${n('quiet')}\n⚠️ Ошибка отправки: ${n('failed')}\n⏳ Ещё в очереди: ${left}\n🎁 Открыли коробку: ${rows.reduce((a, r) => a + (r.o || 0), 0)}`;
  for (const id of String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean)) await bot.send(id, text).catch(() => {});
}

/* a box not opened yet: /api/me → gift */
export async function giftOf(env, tgId, ts = Math.floor(Date.now() / 1000)) { const r = await env.DB.prepare('SELECT skin FROM ny_gifts WHERE tg_id = ?1').bind(tgId).first(); return r ? (r.skin == null ? { kind: 'ny2027' } : ts < PROMO_END ? { kind: 'taken' } : null) : ts < PROMO_END ? { kind: 'promo' } : null; }
/* open it: the skin is drawn once and given once, however many times the button is tapped or the answer is lost */
export async function openGift(env, tgId, ts = Math.floor(Date.now() / 1000)) {
  if (ts < PROMO_END) await env.DB.prepare("INSERT OR IGNORE INTO ny_gifts (tg_id, country, status, at) VALUES (?1, 'XX', 'promo', ?2)").bind(tgId, ts).run(); // no gift yet — the promotion
  const row = await env.DB.prepare('SELECT skin FROM ny_gifts WHERE tg_id = ?1').bind(tgId).first(); if (!row) return { ok: false, error: 'no_gift' };
  const own = await ownedSkins(env, tgId, false), free = NY_SKINS.filter(x => !own.includes(x)); const pick = free.length ? free[crypto.getRandomValues(new Uint32Array(1))[0] % free.length] : '';
  await env.DB.batch([env.DB.prepare('UPDATE ny_gifts SET skin = ?2 WHERE tg_id = ?1 AND skin IS NULL').bind(tgId, pick),
    env.DB.prepare("INSERT INTO purchases (tg_id, kind, item, stars, payload, status, created_at, paid_at) SELECT tg_id, 'skin', skin, 0, ?2, 'reward', ?3, ?3 FROM ny_gifts WHERE tg_id = ?1 AND skin != '' AND NOT EXISTS (SELECT 1 FROM purchases WHERE tg_id = ?1 AND payload = ?2)").bind(tgId, `ny2027:${tgId}`, ts)]);
  const skin = (await env.DB.prepare('SELECT skin FROM ny_gifts WHERE tg_id = ?1').bind(tgId).first()).skin; if (skin && row.skin == null) await env.DB.prepare('INSERT OR IGNORE INTO user_skins (tg_id, role, skin, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(tgId, SKINS[skin].role, skin, ts).run();
  return { ok: true, skin, equipped: await equippedSkins(env, tgId) };
}

/* 1.01.2027 (the owner): everyone who opened the box — who, which skin, when; to an admin in private only (/gifts), in messages under Telegram's limit */
const gEsc = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export async function giftsReport(env) {
  const rows = (await env.DB.prepare("SELECT g.tg_id, g.country, g.status, g.skin, u.username, u.first_name, u.last_name, (SELECT MAX(p.paid_at) FROM purchases p WHERE p.tg_id = g.tg_id AND p.payload = 'ny2027:' || g.tg_id) AS opened FROM ny_gifts g LEFT JOIN users u ON u.tg_id = g.tg_id WHERE g.skin IS NOT NULL ORDER BY opened DESC, g.tg_id").all()).results || [];
  const wait = ((await env.DB.prepare('SELECT COUNT(*) AS n FROM ny_gifts WHERE skin IS NULL').first()) || { n: 0 }).n;
  const when = ts => ts ? new Date(ts * 1000).toLocaleString('ru-RU', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const line = (r, i) => `${i + 1}. ${gEsc([r.first_name, r.last_name].filter(Boolean).join(' ').slice(0, 60) || r.tg_id)}${r.username ? ' @' + gEsc(r.username) : ` (id ${r.tg_id})`} — ${r.skin ? '«' + gEsc(skinName(r.skin, 'ru')) + '»' : 'все эпики уже были'}${r.opened ? ', ' + when(r.opened) : ''}`;
  const parts = [['AM', CITY.AM], ['UA', CITY.UA], ['PL', CITY.PL], ['XX', '⭐ У Шерифа на главном экране']];
  const lines = [`🎁 <b>Новогодние подарки</b>\n\nПолучили: ${rows.length}\nЕщё не открыли коробку из поздравления: ${wait}\nВремя — по Варшаве.`];
  for (const [cc, title] of parts) { const l = rows.filter(r => r.country === cc); if (l.length) lines.push(`\n<b>${title}: ${l.length}</b>`, ...l.map(line)); }
  const out = ['']; for (const l of lines) { if (out[out.length - 1].length + l.length > 3800) out.push(''); out[out.length - 1] += (out[out.length - 1] ? '\n' : '') + l; }
  return out;
}
/* the owner asked for it on 1 January: sent once by itself, later by /gifts */
export async function sendGiftsOnce(env, bot, ts = Math.floor(Date.now() / 1000)) {
  if (ts > Date.UTC(2027, 0, 2) / 1000) return false;
  if (!(await env.DB.prepare("INSERT OR IGNORE INTO discord_cfg (key, value, updated_at) VALUES ('ny:gifts:0101', ?1, ?2)").bind(String(ts), ts).run()).meta.changes) return false;
  const texts = await giftsReport(env); for (const id of String(env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean)) for (const x of texts) await bot.send(id, x).catch(() => {});
  return true;
}
