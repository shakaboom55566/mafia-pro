/* The logo on every account the project's bots can change (the owner, 2.01.2027: «давай везде»): the Telegram bot's photo, the channel's photo,
   the Discord server's icon and the Discord bot's avatar. Run by .github/workflows/avatars.yml when bot/media/avatar-1024.jpg changes.
   Every target is tried on its own; tokens are never printed. */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), env = process.env;
const JPG = fs.readFileSync(path.join(ROOT, 'bot/media/avatar-1024.jpg')); const toml = fs.readFileSync(path.join(ROOT, 'backend/wrangler.toml'), 'utf8');
const conf = k => (new RegExp('^' + k + ' *= *"([^"]*)"', 'm').exec(toml) || [])[1] || '';
const hide = s => [env.BOT_TOKEN, env.DISCORD_BOT_TOKEN].filter(Boolean).reduce((a, x) => a.split(x).join('***'), String(s));
let bad = 0; const step = async (name, f) => { try { await f(); console.log('OK   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + ': ' + hide(e.message).slice(0, 200)); } };
const tg = async (method, fields, file) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); f.append(file, new Blob([JPG], { type: 'image/jpeg' }), 'logo.jpg');
  const d = await (await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', body: f })).json(); if (!d.ok) throw new Error(d.description || 'refused'); };
const dc = async (p, body) => { const r = await fetch((env.DISCORD_API || 'https://discord.com/api/v10') + p, { method: 'PATCH', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://github.com/shakaboom55566/mafia-pro, 1.0)' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 160)); };
const uri = 'data:image/jpeg;base64,' + JPG.toString('base64'); const guild = String(env.DISCORD_GUILD_ID || conf('DISCORD_GUILD_ID') || JSON.parse(fs.readFileSync(path.join(ROOT, 'discord/server.json'), 'utf8')).guild).replace(/\D/g, '');
await step('Telegram bot photo', () => tg('setMyProfilePhoto', { photo: JSON.stringify({ type: 'static', photo: 'attach://logo' }) }, 'logo'));
await step('Telegram channel photo', () => tg('setChatPhoto', { chat_id: conf('CHANNEL_ID') }, 'photo'));
await step('Discord server icon', () => dc('/guilds/' + guild, { icon: uri }));
await step('Discord bot avatar', () => dc('/users/@me', { avatar: uri }));
if (bad) process.exitCode = 1;
