/* New Year 2027 (the owner's request, 31.12.2026): at 00:00 in Yerevan, Kyiv and Warsaw every player of that country gets greetings in his
   language and one random Epic skin he does not have yet (not the season's one). Country — from the profile; without one, by the language
   (uk / pl / hy). Once per player (ny_gifts); in portions from the every-minute cron; who switched the news off gets the skin without a message. */
import { SKINS, SKIN_NAMES, isRoom, isFrame, isTable, ownedSkins } from './skins.js';
import { newsOptOutSql } from './privacy.js';
import { pickLang } from './texts.js';
import { esc } from './tg.js';

export const NY = [['AM', 'hy', Date.UTC(2026, 11, 31, 20) / 1000], ['UA', 'uk', Date.UTC(2026, 11, 31, 22) / 1000], ['PL', 'pl', Date.UTC(2026, 11, 31, 23) / 1000]]; // [country, its language, midnight]
const LAST = 12 * 3600; // the queue is served for 12 hours, new names are added in the first hour only
export const NY_SKINS = Object.keys(SKINS).filter(id => SKINS[id].rarity === 'epic' && !SKINS[id].season && !isRoom(id) && !isFrame(id) && !isTable(id));
export const NY_TEXT = {
  ru: { t: '🎄 <b>С Новым 2027 годом!</b>\n\nПусть в новом году город просыпается без потерь, друзья всегда будут за столом, а мафия — только в игре.', g: '🎁 Наш подарок — эпический скин <b>«{skin}»</b>. Он уже ваш: «Карты» → «Скины».', b: '🎲 Открыть подарок' },
  uk: { t: '🎄 <b>З Новим 2027 роком!</b>\n\nНехай у новому році місто прокидається без втрат, друзі завжди будуть за столом, а мафія — лише у грі.', g: '🎁 Наш подарунок — епічний скін <b>«{skin}»</b>. Він уже ваш: «Карти» → «Скіни».', b: '🎲 Відкрити подарунок' },
  en: { t: '🎄 <b>Happy New Year 2027!</b>\n\nMay the city wake up without losses, may your friends always be at the table, and may the mafia stay in the game only.', g: '🎁 Our gift is the Epic skin <b>“{skin}”</b>. It is already yours: Cards → Skins.', b: '🎲 Open the gift' },
  pl: { t: '🎄 <b>Szczęśliwego Nowego Roku 2027!</b>\n\nNiech w nowym roku miasto budzi się bez strat, przyjaciele zawsze będą przy stole, a mafia — tylko w grze.', g: '🎁 Nasz prezent to epicka skórka <b>„{skin}”</b>. Już należy do Ciebie: Karty → Skórki.', b: '🎲 Otwórz prezent' },
  hy: { t: '🎄 <b>Շնորհավոր Նոր տարի՝ 2027</b>\n\nԹող նոր տարում քաղաքն արթնանա առանց կորուստների, ընկերները միշտ լինեն սեղանի շուրջ, իսկ մաֆիան՝ միայն խաղում։', g: '🎁 Մեր նվերը էպիկական սքին է՝ <b>«{skin}»</b>։ Այն արդեն ձերն է՝ «Քարտեր» → «Սքիններ»։', b: '🎲 Բացել նվերը' }
};
export async function runNewYearCron(env, bot, ts = Math.floor(Date.now() / 1000)) {
  const on = NY.filter(x => ts >= x[2] && ts < x[2] + LAST); if (!on.length) return null;
  for (const [cc, lang, at] of on) if (ts < at + 3600) await env.DB.prepare("INSERT OR IGNORE INTO ny_gifts (tg_id, country, status, at) SELECT u.tg_id, ?1, 'pending', ?3 FROM users u LEFT JOIN user_countries c ON c.tg_id = u.tg_id WHERE c.country = ?1 OR (COALESCE(c.country, '') = '' AND substr(COALESCE(u.lang, ''), 1, 2) = ?2)").bind(cc, lang, ts).run();
  const rows = (await env.DB.prepare(`SELECT g.tg_id, g.country, g.skin, u.lang, (u.${newsOptOutSql}) AS news FROM ny_gifts g JOIN users u ON u.tg_id = g.tg_id WHERE g.status = 'pending' ORDER BY u.seen_at DESC LIMIT ?1`).bind(Math.max(1, Number(env.NY_BATCH) || 35)).all()).results || []; let sent = 0;
  for (const r of rows) {
    if (!(await env.DB.prepare("UPDATE ny_gifts SET status = 'working', at = ?2 WHERE tg_id = ?1 AND status = 'pending'").bind(r.tg_id, ts).run()).meta.changes) continue; let skin = r.skin;
    if (!skin) { const own = await ownedSkins(env, r.tg_id, false), free = NY_SKINS.filter(x => !own.includes(x)); skin = free.length ? free[crypto.getRandomValues(new Uint32Array(1))[0] % free.length] : '';
      if (skin) await env.DB.batch([env.DB.prepare("INSERT INTO purchases (tg_id, kind, item, stars, payload, status, created_at, paid_at) VALUES (?1, 'skin', ?2, 0, ?3, 'reward', ?4, ?4)").bind(r.tg_id, skin, `ny2027:${r.tg_id}`, ts), env.DB.prepare('INSERT OR IGNORE INTO user_skins (tg_id, role, skin, updated_at) VALUES (?1, ?2, ?3, ?4)').bind(r.tg_id, SKINS[skin].role, skin, ts), env.DB.prepare('UPDATE ny_gifts SET skin = ?2 WHERE tg_id = ?1').bind(r.tg_id, skin)]); }
    let st = 'quiet', m = null;
    if (r.news) { const L = NY_TEXT[pickLang(r.lang)] || NY_TEXT.ru, nm = skin ? SKIN_NAMES[skin][pickLang(r.lang)] || SKIN_NAMES[skin].ru : ''; try { m = await bot.send(r.tg_id, L.t + (skin ? '\n\n' + L.g.replace('{skin}', esc(nm)) : ''), bot.playButton(L.b, env.APP_URL)); } catch (e) {} st = m && m.ok ? 'sent' : m && m.error_code === 429 ? 'pending' : m && [400, 403].includes(m.error_code) ? 'blocked' : 'failed'; }
    await env.DB.prepare('UPDATE ny_gifts SET status = ?2 WHERE tg_id = ?1').bind(r.tg_id, st).run(); if (st === 'sent') sent++; if (st === 'pending') break; // Telegram asks to slow down: the rest next minute
  }
  return { sent, taken: rows.length };
}
