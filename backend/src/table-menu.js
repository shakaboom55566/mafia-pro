/* v90: «You are at the table» in the chat with the bot. While a player sits at a table, the bot's menu button (next to the message field)
   says so and opens the app right at that table; when the table is over or he left, the button goes back to the usual one.
   A cron reconciles once a minute: who sits where now ↔ what the button was set to (menu_state). At most MAX changes a run. */
import { pickLang } from './texts.js';

const TEXT = { ru: '🎲 Вы за столом', uk: '🎲 Ви за столом', en: '🎲 You’re at a table', pl: '🎲 Jesteś przy stole', hy: '🎲 Դուք սեղանի մոտ եք' };
const MAX = 15;
const now = () => Math.floor(Date.now() / 1000);

/* tableOver(row) → true when the table is history (a newer table of the same host, an abandoned one) */
export async function runTableMenuCron(env, bot, tableOver) {
  if (!env.APP_URL) return { set: 0, reset: 0 };
  const seats = (await env.DB.prepare(`SELECT p.tg_id, p.lang, l.code, l.status, l.host_id FROM lobby_players p JOIN lobbies l ON l.code = p.code WHERE l.status IN ('open', 'dealt', 'live') AND l.created_at > ?1 AND p.tg_id != l.host_id ORDER BY l.created_at DESC, l.rowid DESC LIMIT 2000`).bind(now() - 8 * 3600).all()).results || [];
  const over = new Map(), want = new Map();
  for (const s of seats) {
    if (want.has(s.tg_id)) continue;
    if (!over.has(s.code)) over.set(s.code, await tableOver(s));
    if (!over.get(s.code)) want.set(s.tg_id, s);
  }
  const have = new Map(((await env.DB.prepare('SELECT tg_id, code FROM menu_state').all()).results || []).map(r => [r.tg_id, r.code]));
  let set = 0, reset = 0;
  for (const [id, code] of have) {
    if (want.has(id) || set + reset >= MAX) continue;
    await bot.call('setChatMenuButton', { chat_id: id, menu_button: { type: 'default' } });
    await env.DB.prepare('DELETE FROM menu_state WHERE tg_id = ?1 AND code = ?2').bind(id, code).run(); reset++;
  }
  for (const [id, s] of want) {
    if (have.get(id) === s.code || set + reset >= MAX) continue;
    const url = `${env.APP_URL}${env.APP_URL.includes('?') ? '&' : '?'}startapp=table_${s.code}`;
    await bot.call('setChatMenuButton', { chat_id: id, menu_button: { type: 'web_app', text: TEXT[pickLang(s.lang)] || TEXT.en, web_app: { url } } });
    // written even when Telegram refuses (the chat was never opened, the bot is blocked): no retry every minute
    await env.DB.prepare('INSERT INTO menu_state (tg_id, code, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET code = ?2, updated_at = ?3').bind(id, s.code, now()).run(); set++;
  }
  return { set, reset };
}
