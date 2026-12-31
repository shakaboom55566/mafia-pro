/* v92: the bot in people's Telegram groups.
   - added to a group (t.me/<bot>?startgroup=club, a button in the app) → one message with buttons: the chat's club, results on / off;
   - an admin of the group makes the chat's club in one tap: the name is the chat's title. It works for the chat at once and is listed for
     everybody after the usual approval (clubs.status 'pending' → 'active');
   - people of the chat get into the club by themselves when they open the app or the bot: membership is asked from Telegram (getChatMember).
     One club per player, as everywhere: nobody is moved from another club; who left or was removed is not put back;
   - after a game its result goes as a GIF to the groups the players are from: two or more people of the group played, or the host runs its club.
   We keep the group's id and title and, only for people who already use Mafia Pro, whether they are in it. Messages of a group are not kept. */
import { resultGif, winText, roleText } from './result-gif.js';
import { cleanStr } from './security.js';

const T = {
  ru: { hi: '🎲 <b>Mafia Pro теперь в этом чате</b>\n\n• Создайте клуб чата: участники попадут в него сами, когда откроют Mafia Pro.\n• После партий сюда будет приходить гифка с итогами.', club: '🏛 <b>Клуб «{name}»</b>\n\nУчастники этого чата попадают в клуб сами, когда открывают Mafia Pro. Нажмите кнопку, чтобы вступить сейчас.', bNew: '🏛 Создать клуб чата', bJoin: '🙋 Вступить и играть', bPlay: '🎲 Играть', on: '🎬 Гифки с итогами: включены', off: '🎬 Гифки с итогами: выключены', admin: 'Это может сделать только администратор чата', made: 'Клуб создан', linked: 'Ваш клуб связан с этим чатом', has: 'У этого чата уже есть клуб', other: 'Вы уже в клубе «{name}». Сначала выйдите из него в приложении', gOn: 'Итоги партий будут приходить сюда', gOff: 'Итоги партий сюда больше не приходят', joined: '🏛 Вы в клубе «{name}» — это клуб чата «{chat}».', already: 'Вы уже в клубе «{name}».', kicked: 'Глава клуба «{name}» удалил вас из него. Вернуться можно по приглашению.', notIn: 'Сначала вступите в чат «{chat}», тогда попадёте и в его клуб.', noClub: 'У чата «{chat}» пока нет клуба. Его может создать администратор чата.', gone: 'Этот чат больше не связан с Mafia Pro.', review: '🏛 Клуб «{name}» создан, вы — глава. Участники чата попадают в него сами. В общем списке клубов он появится после проверки.' },
  uk: { hi: '🎲 <b>Mafia Pro тепер у цьому чаті</b>\n\n• Створіть клуб чату: учасники потраплять до нього самі, коли відкриють Mafia Pro.\n• Після партій сюди надходитиме гіфка з підсумками.', club: '🏛 <b>Клуб «{name}»</b>\n\nУчасники цього чату потрапляють до клубу самі, коли відкривають Mafia Pro. Натисніть кнопку, щоб вступити зараз.', bNew: '🏛 Створити клуб чату', bJoin: '🙋 Вступити і грати', bPlay: '🎲 Грати', on: '🎬 Гіфки з підсумками: увімкнено', off: '🎬 Гіфки з підсумками: вимкнено', admin: 'Це може зробити лише адміністратор чату', made: 'Клуб створено', linked: 'Ваш клуб пов’язано з цим чатом', has: 'У цього чату вже є клуб', other: 'Ви вже в клубі «{name}». Спершу вийдіть із нього в застосунку', gOn: 'Підсумки партій надходитимуть сюди', gOff: 'Підсумки партій сюди більше не надходять', joined: '🏛 Ви в клубі «{name}» — це клуб чату «{chat}».', already: 'Ви вже в клубі «{name}».', kicked: 'Голова клубу «{name}» видалив вас із нього. Повернутися можна за запрошенням.', notIn: 'Спершу вступіть до чату «{chat}», тоді потрапите і до його клубу.', noClub: 'У чату «{chat}» поки немає клубу. Його може створити адміністратор чату.', gone: 'Цей чат більше не пов’язаний із Mafia Pro.', review: '🏛 Клуб «{name}» створено, ви — голова. Учасники чату потрапляють до нього самі. У загальному списку клубів він з’явиться після перевірки.' },
  en: { hi: '🎲 <b>Mafia Pro is now in this chat</b>\n\n• Create the chat’s club: members get into it by themselves when they open Mafia Pro.\n• After games a GIF with the results will come here.', club: '🏛 <b>Club “{name}”</b>\n\nMembers of this chat get into the club by themselves when they open Mafia Pro. Tap the button to join now.', bNew: '🏛 Create the chat’s club', bJoin: '🙋 Join and play', bPlay: '🎲 Play', on: '🎬 Result GIFs: on', off: '🎬 Result GIFs: off', admin: 'Only an admin of the chat can do this', made: 'The club is created', linked: 'Your club is linked to this chat', has: 'This chat already has a club', other: 'You are already in the club “{name}”. Leave it in the app first', gOn: 'Game results will come here', gOff: 'Game results no longer come here', joined: '🏛 You are in the club “{name}” — the club of the chat “{chat}”.', already: 'You are already in the club “{name}”.', kicked: 'The head of the club “{name}” removed you from it. You can come back by invitation.', notIn: 'Join the chat “{chat}” first, then you will get into its club.', noClub: 'The chat “{chat}” has no club yet. An admin of the chat can create it.', gone: 'This chat is no longer linked to Mafia Pro.', review: '🏛 The club “{name}” is created and you are its head. Members of the chat get into it by themselves. It appears in the public list after a review.' },
  pl: { hi: '🎲 <b>Mafia Pro jest teraz na tym czacie</b>\n\n• Utwórz klub czatu: uczestnicy trafią do niego sami, gdy otworzą Mafia Pro.\n• Po partiach będzie tu przychodził GIF z wynikami.', club: '🏛 <b>Klub „{name}”</b>\n\nUczestnicy tego czatu trafiają do klubu sami, gdy otwierają Mafia Pro. Naciśnij przycisk, żeby dołączyć teraz.', bNew: '🏛 Utwórz klub czatu', bJoin: '🙋 Dołącz i graj', bPlay: '🎲 Graj', on: '🎬 GIF-y z wynikami: włączone', off: '🎬 GIF-y z wynikami: wyłączone', admin: 'Może to zrobić tylko administrator czatu', made: 'Klub utworzony', linked: 'Twój klub jest połączony z tym czatem', has: 'Ten czat ma już klub', other: 'Jesteś już w klubie „{name}”. Najpierw opuść go w aplikacji', gOn: 'Wyniki partii będą tu przychodzić', gOff: 'Wyniki partii już tu nie przychodzą', joined: '🏛 Jesteś w klubie „{name}” — to klub czatu „{chat}”.', already: 'Jesteś już w klubie „{name}”.', kicked: 'Szef klubu „{name}” usunął cię z niego. Wrócić można na zaproszenie.', notIn: 'Najpierw dołącz do czatu „{chat}”, wtedy trafisz też do jego klubu.', noClub: 'Czat „{chat}” nie ma jeszcze klubu. Może go utworzyć administrator czatu.', gone: 'Ten czat nie jest już połączony z Mafia Pro.', review: '🏛 Klub „{name}” utworzony, jesteś szefem. Uczestnicy czatu trafiają do niego sami. Na wspólnej liście klubów pojawi się po sprawdzeniu.' },
  hy: { hi: '🎲 <b>Mafia Pro-ն այժմ այս չատում է</b>\n\n• Ստեղծեք չատի ակումբը. մասնակիցներն ինքնուրույն կհայտնվեն այնտեղ, երբ բացեն Mafia Pro-ն։\n• Խաղերից հետո այստեղ կգա արդյունքներով գիֆ։', club: '🏛 <b>«{name}» ակումբ</b>\n\nԱյս չատի մասնակիցներն ինքնուրույն հայտնվում են ակումբում, երբ բացում են Mafia Pro-ն։ Սեղմեք կոճակը՝ հիմա միանալու համար։', bNew: '🏛 Ստեղծել չատի ակումբը', bJoin: '🙋 Միանալ և խաղալ', bPlay: '🎲 Խաղալ', on: '🎬 Արդյունքների գիֆեր՝ միացված', off: '🎬 Արդյունքների գիֆեր՝ անջատված', admin: 'Դա կարող է անել միայն չատի ադմինիստրատորը', made: 'Ակումբը ստեղծված է', linked: 'Ձեր ակումբը կապված է այս չատի հետ', has: 'Այս չատն արդեն ունի ակումբ', other: 'Դուք արդեն «{name}» ակումբում եք։ Նախ դուրս եկեք այնտեղից հավելվածում', gOn: 'Խաղերի արդյունքները կգան այստեղ', gOff: 'Խաղերի արդյունքներն այլևս չեն գա այստեղ', joined: '🏛 Դուք «{name}» ակումբում եք. դա «{chat}» չատի ակումբն է։', already: 'Դուք արդեն «{name}» ակումբում եք։', kicked: '«{name}» ակումբի ղեկավարը հեռացրել է ձեզ։ Վերադառնալ կարելի է հրավերով։', notIn: 'Նախ միացեք «{chat}» չատին, այդ ժամանակ կհայտնվեք նաև նրա ակումբում։', noClub: '«{chat}» չատը դեռ ակումբ չունի։ Այն կարող է ստեղծել չատի ադմինիստրատորը։', gone: 'Այս չատն այլևս կապված չէ Mafia Pro-ի հետ։', review: '🏛 «{name}» ակումբը ստեղծված է, դուք ղեկավարն եք։ Չատի մասնակիցներն ինքնուրույն են հայտնվում այնտեղ։ Ակումբների ընդհանուր ցանկում այն կհայտնվի ստուգումից հետո։' }
};
const isGroup = c => !!c && (c.type === 'group' || c.type === 'supergroup'); const IN = ['creator', 'administrator', 'member'];
const inside = m => !!m && (IN.includes(m.status) || (m.status === 'restricted' && m.is_member === true));

/* D: helpers of index.js — passed in, so this file imports nothing back */
export function makeChats(D) {
  const { now, esc, pickLang, displayName, touchUser, userRow, membershipOf, clubRow, addMember, clubSystem, notifyAdmins, botUsername, bannedTg, botFlood } = D;
  const tx = (lang, k, v) => { let s = (T[lang] || T.ru)[k]; for (const x of Object.keys(v || {})) s = s.split('{' + x + '}').join(v[x]); return s; };
  const row = (env, id) => env.DB.prepare('SELECT * FROM tg_chats WHERE chat_id = ?1').bind(id).first();
  const byKey = (env, key) => env.DB.prepare('SELECT * FROM tg_chats WHERE key = ?1').bind(key).first();
  const note = (env, chatId, tgId, isIn) => env.DB.prepare('INSERT INTO chat_people (chat_id, tg_id, inside, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(chat_id, tg_id) DO UPDATE SET inside = ?3, at = ?4').bind(chatId, tgId, isIn ? 1 : 0, now()).run();
  const plain = s => s.replace(/<[^>]+>/g, '');

  async function ensure(env, chat, u) { // the group's row, made when it is first seen
    const title = cleanStr(String(chat.title || '')).slice(0, 128), un = /^\w{4,40}$/.test(chat.username || '') ? chat.username : ''; const a = new Uint8Array(12); crypto.getRandomValues(a); const key = [...a].map(b => b.toString(16).padStart(2, '0')).join('');
    await env.DB.prepare("INSERT INTO tg_chats (chat_id, title, username, lang, key, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'in', ?6) ON CONFLICT(chat_id) DO UPDATE SET title = ?2, username = ?3, status = 'in'").bind(chat.id, title, un, pickLang(u && u.language_code), key, now()).run(); return row(env, chat.id);
  }
  /* true / false — Telegram's answer; null — it would not say (the bot is not an admin of a group with hidden members, a network error) */
  async function askMember(bot, chatId, tgId) { let r = null; try { r = await bot.call('getChatMember', { chat_id: chatId, user_id: tgId }); } catch (e) {} if (r && r.ok && r.result) return r.result; return r && /user not found|participant_id_invalid|member not found/i.test(r.description || '') ? { status: 'left' } : null; }
  const isChatAdmin = async (bot, chatId, tgId) => { const m = await askMember(bot, chatId, tgId); return !!m && (m.status === 'creator' || m.status === 'administrator'); };

  async function panel(env, bot, c) { // the one message of the bot in a group
    const club = c.club_id ? await clubRow(env, c.club_id) : null; const L = c.lang, name = await botUsername(env, bot); const join = { text: tx(L, club ? 'bJoin' : 'bPlay'), url: `https://t.me/${name}?start=chat_${c.key}` };
    return { text: club ? tx(L, 'club', { name: esc(club.name) }) : tx(L, 'hi'), extra: { reply_markup: { inline_keyboard: [...(club ? [] : [[{ text: tx(L, 'bNew'), callback_data: 'gc_new' }]]), [join], [{ text: tx(L, c.gif ? 'on' : 'off'), callback_data: 'gc_gif' }]] } } };
  }
  async function greet(env, bot, c, force) { if (!force && !(await env.DB.prepare('UPDATE tg_chats SET greeted_at = ?2 WHERE chat_id = ?1 AND greeted_at < ?3').bind(c.chat_id, now(), now() - 60).run()).meta.changes) return; const p = await panel(env, bot, c); return bot.send(c.chat_id, p.text, p.extra); }

  /* put a player into the chat's club; explicit — he asked for it himself */
  async function toClub(env, c, u, explicit) {
    const club = c.club_id ? await clubRow(env, c.club_id) : null; if (!club || !['pending', 'active'].includes(club.status)) return { s: 'noClub' };
    const mine = await membershipOf(env, u.id); if (mine) return mine.club_id === club.id ? { s: 'already', name: club.name } : { s: 'other', name: mine.name };
    const r = await env.DB.prepare("SELECT status FROM club_requests WHERE club_id = ?1 AND tg_id = ?2 AND kind = 'chat'").bind(club.id, u.id).first(); if (r && (r.status === 'kicked' || (r.status === 'left' && !explicit))) return { s: r.status === 'kicked' ? 'kicked' : 'left', name: club.name };
    if (!(await addMember(env, club.id, u.id, 'member'))) return { s: 'already', name: club.name };
    if (r) await env.DB.prepare("DELETE FROM club_requests WHERE club_id = ?1 AND tg_id = ?2 AND kind = 'chat'").bind(club.id, u.id).run();
    await clubSystem(env, club.id, '+' + displayName(u)); return { s: 'joined', name: club.name };
  }
  const outOf = (env, clubId, tgId, how) => env.DB.prepare("INSERT INTO club_requests (club_id, tg_id, kind, status, created_at) SELECT ?1, ?2, 'chat', ?3, ?4 WHERE EXISTS (SELECT 1 FROM tg_chats WHERE club_id = ?1) ON CONFLICT(club_id, tg_id) DO UPDATE SET kind = 'chat', status = ?3, created_at = ?4").bind(clubId, tgId, how, now()).run(); // left / kicked: not put back by itself

  /* /start chat_<key>: the button under the bot's message in the group */
  async function onStart(env, bot, u, lang, key, play) {
    const c = await byKey(env, key); if (!c || c.status !== 'in') return bot.send(u.id, tx(lang, 'gone'), play); const chat = esc(c.title);
    const m = await askMember(bot, c.chat_id, u.id); if (m) await note(env, c.chat_id, u.id, inside(m)); const known = m ? inside(m) : !!(await env.DB.prepare('SELECT 1 FROM chat_people WHERE chat_id = ?1 AND tg_id = ?2 AND inside = 1').bind(c.chat_id, u.id).first());
    if (!known) return bot.send(u.id, tx(lang, 'notIn', { chat }), play); const r = await toClub(env, c, u, true); return bot.send(u.id, tx(lang, r.s, { name: esc(r.name || ''), chat }), play);
  }
  /* the app is opened: which groups is this player from? Asked once per group (again after a week; «not there» — after 6 hours), at most 20 at a time */
  async function onEnter(env, bot, u) {
    const ts = now(); const list = (await env.DB.prepare("SELECT c.*, p.inside AS pin, p.at AS pat FROM tg_chats c LEFT JOIN chat_people p ON p.chat_id = c.chat_id AND p.tg_id = ?1 WHERE c.status = 'in' ORDER BY (p.tg_id IS NULL) DESC, p.at LIMIT 200").bind(u.id).all()).results || []; if (!list.length) return;
    const due = list.filter(c => c.pin == null || ts - c.pat > (c.pin ? 7 * 86400 : 6 * 3600)).slice(0, 20);
    await Promise.all(due.map(async c => { const m = await askMember(bot, c.chat_id, u.id); if (m) { c.pin = inside(m) ? 1 : 0; await note(env, c.chat_id, u.id, c.pin); } }));
    const mine = list.filter(c => c.pin && c.club_id).sort((a, b) => a.created_at - b.created_at); if (!mine.length || await membershipOf(env, u.id)) return;
    for (const c of mine) { const r = await toClub(env, c, u, false); if (r.s === 'joined') { const L = pickLang(u.language_code); const p = bot.send(u.id, tx(L, 'joined', { name: esc(r.name), chat: esc(c.title) })).catch(() => {}); if (env.bg) env.bg(p); else await p; return; } }
  }

  /* updates from groups */
  async function onMyMember(env, bot, x) {
    if (!isGroup(x.chat)) return; const was = inside(x.old_chat_member), is = inside(x.new_chat_member);
    if (!is) { await env.DB.prepare("UPDATE tg_chats SET status = 'left' WHERE chat_id = ?1").bind(x.chat.id).run(); return; }
    if (await bannedTg(env, x.from && x.from.id)) return; const c = await ensure(env, x.chat, x.from); if (!was) await greet(env, bot, c);
  }
  async function onMessage(env, bot, msg) { // only service messages and our commands; nothing people write is kept
    const id = msg.chat.id;
    if (msg.migrate_to_chat_id) { const to = msg.migrate_to_chat_id; await env.DB.batch([env.DB.prepare('DELETE FROM tg_chats WHERE chat_id = ?2 AND EXISTS (SELECT 1 FROM tg_chats WHERE chat_id = ?1)').bind(id, to), env.DB.prepare('UPDATE tg_chats SET chat_id = ?2 WHERE chat_id = ?1').bind(id, to), env.DB.prepare('UPDATE OR REPLACE chat_people SET chat_id = ?2 WHERE chat_id = ?1').bind(id, to)]); return; }
    if (msg.new_chat_title) { await env.DB.prepare('UPDATE tg_chats SET title = ?2 WHERE chat_id = ?1').bind(id, cleanStr(String(msg.new_chat_title)).slice(0, 128)).run(); return; }
    if (msg.left_chat_member) { await env.DB.prepare('UPDATE chat_people SET inside = 0, at = ?3 WHERE chat_id = ?1 AND tg_id = ?2').bind(id, msg.left_chat_member.id, now()).run(); return; }
    if (msg.new_chat_members) { const c = await row(env, id); if (c) for (const u of msg.new_chat_members.slice(0, 20)) if (!u.is_bot && await userRow(env, u.id)) { await note(env, id, u.id, true); await toClub(env, c, u, false); } return; }
    const m = /^\/(start|club|results|help)(@\w+)?(?:\s|$)/.exec(msg.text || ''); if (!m) return; const u = msg.from || {}; if (m[2] && m[2].slice(1).toLowerCase() !== String(await botUsername(env, bot)).toLowerCase()) return; if (await bannedTg(env, u.id) || botFlood(env, u.id)) return;
    await greet(env, bot, await ensure(env, msg.chat, u)); // «/start@bot club» comes right after the bot is added: the greeting goes out once a minute
  }
  async function onCallback(env, bot, q) {
    if (!/^gc_(new|gif)$/.test(q.data || '')) return false; const u = q.from || {}, chat = q.message && q.message.chat; const say = (s, alert) => bot.call('answerCallbackQuery', { callback_query_id: q.id, text: plain(s).slice(0, 190), show_alert: !!alert });
    if (!isGroup(chat)) { await say(''); return true; } let c = await ensure(env, chat, null); const L = pickLang(u.language_code); // the row keeps the language of the one who added the bot
    if (!(await isChatAdmin(bot, chat.id, u.id))) { await say(tx(L, 'admin'), true); return true; }
    if (q.data === 'gc_gif') { await env.DB.prepare('UPDATE tg_chats SET gif = 1 - gif WHERE chat_id = ?1').bind(chat.id).run(); c = await row(env, chat.id); await say(tx(L, c.gif ? 'gOn' : 'gOff')); }
    else {
      await touchUser(env, u); await note(env, chat.id, u.id, true); const cur = c.club_id ? await clubRow(env, c.club_id) : null;
      if (cur && ['pending', 'active'].includes(cur.status)) await say(tx(L, 'has'));
      else {
        const mine = await membershipOf(env, u.id); if (mine && mine.owner_id !== u.id) { await say(tx(L, 'other', { name: mine.name }), true); return true; }
        let id = mine ? mine.club_id : null, made = false; if (!id) { const own = await env.DB.prepare("SELECT id FROM clubs WHERE owner_id = ?1 AND status IN ('pending', 'active') LIMIT 1").bind(u.id).first(); if (own) id = own.id; }
        if (!id) { const name = (c.title.trim().slice(0, 48).trim() || 'Mafia Club'), link = c.username ? 'https://t.me/' + c.username : ''; made = true;
          id = (await env.DB.prepare("INSERT INTO clubs (name, city, about, link, logo, owner_id, status, created_at) VALUES (?1, '', '', ?2, '', ?3, 'pending', ?4)").bind(name, link, u.id, now()).run()).meta.last_row_id; }
        if (!(await env.DB.prepare('UPDATE tg_chats SET club_id = ?2 WHERE chat_id = ?1 AND club_id IS ?3').bind(chat.id, id, c.club_id).run()).meta.changes) { if (made) await env.DB.prepare('DELETE FROM clubs WHERE id = ?1').bind(id).run(); await say(tx(L, 'has')); return true; } // two admins at once
        if (!mine) await addMember(env, id, u.id, 'owner'); c = await row(env, chat.id); const club = await clubRow(env, id); await say(tx(L, made ? 'made' : 'linked'));
        if (made) { await clubSystem(env, id, '🏛'); await bot.send(u.id, tx(L, 'review', { name: esc(club.name) })).catch(() => {}); await notifyAdmins(env, bot, 'adminClubNew', { name: esc(club.name), city: '—', owner: esc(displayName(u)), username: u.username ? ' @' + esc(u.username) : '', about: esc('💬 ' + c.title + (c.username ? ' · @' + c.username : '')), id }); }
        const known = (await env.DB.prepare('SELECT u.tg_id AS id, u.first_name, u.last_name, u.username FROM chat_people p JOIN users u ON u.tg_id = p.tg_id WHERE p.chat_id = ?1 AND p.inside = 1 AND p.tg_id != ?2 LIMIT 100').bind(chat.id, u.id).all()).results || []; for (const p of known) await toClub(env, c, p, false); // the chat's people who have played already
      }
    }
    const p = await panel(env, bot, c); await bot.call('editMessageText', Object.assign({ chat_id: chat.id, message_id: q.message.message_id, text: p.text, parse_mode: 'HTML' }, p.extra)); return true;
  }

  const playMarkup = (name, c) => ({ inline_keyboard: [[{ text: tx(c.lang, 'bPlay'), url: `https://t.me/${name}?start=chat_${c.key}` }]] });
  async function done(env, chatId, gameId, r) { await env.DB.prepare("UPDATE chat_results SET sent = 1, text = '' WHERE chat_id = ?1 AND game_id = ?2").bind(chatId, gameId).run(); if (r && r.error_code === 403) await env.DB.prepare("UPDATE tg_chats SET status = 'left' WHERE chat_id = ?1").bind(chatId).run(); }
  /* every minute: a result whose GIF never went out (the free plan's processor limit cut it off) goes as text */
  async function cron(env, bot) {
    const rows = (await env.DB.prepare("SELECT r.game_id, r.text, c.* FROM chat_results r JOIN tg_chats c ON c.chat_id = r.chat_id WHERE r.sent = 0 AND r.at < ?1 AND r.at > ?2 AND c.status = 'in' LIMIT 5").bind(now() - 90, now() - 86400).all()).results || []; if (!rows.length) return 0; const name = await botUsername(env, bot);
    for (const c of rows) { const got = await env.DB.prepare('UPDATE chat_results SET sent = 1 WHERE chat_id = ?1 AND game_id = ?2 AND sent = 0').bind(c.chat_id, c.game_id).run(); if (got.meta.changes) await done(env, c.chat_id, c.game_id, await bot.send(c.chat_id, c.text, { reply_markup: playMarkup(name, c) })); } return rows.length;
  }

  /* the result of a counted game → the groups of those who played */
  async function sendResult(env, bot, { gameId, side, classic, players, hostId }) {
    const ids = [...new Set(players.map(p => Number(p.tgId)).concat(hostId).filter(x => x > 0))]; if (!ids.length) return 0;
    const list = (await env.DB.prepare(`SELECT c.*, COUNT(p.tg_id) AS n, (SELECT 1 FROM club_members m WHERE m.tg_id = ?1 AND m.club_id = c.club_id AND m.role IN ('owner', 'admin')) AS runs FROM tg_chats c JOIN chat_people p ON p.chat_id = c.chat_id AND p.inside = 1 AND p.tg_id IN (${ids.map((_, i) => '?' + (i + 2)).join(',')}) WHERE c.status = 'in' AND c.gif = 1 GROUP BY c.chat_id ORDER BY n DESC LIMIT 20`).bind(hostId, ...ids).all()).results || [];
    const to = list.filter(c => c.n >= 2 || c.runs).slice(0, 5); if (!to.length) return 0; const h = hostId > 0 ? await userRow(env, hostId) : null, name = await botUsername(env, bot), best = players.slice().sort((a, b) => b.points - a.points || a.seat - b.seat)[0], gifs = {}; let sent = 0;
    const jobs = []; const P = s => (s > 0 ? '+' : '') + (s || 0);
    for (const c of to) { // first the words, kept for the case when the picture does not come out
      const cap = `🏆 <b>${winText(c.lang, side)}</b>\n⭐ MVP: <b>${esc(best.name || '№' + best.seat)}</b>${roleText(c.lang, best.roleId) ? ' — ' + esc(roleText(c.lang, best.roleId)) : ''} · ${P(best.points)}`; const full = cap + '\n\n' + players.slice().sort((a, b) => b.points - a.points || a.seat - b.seat).slice(1, 24).map((p, i) => `${i + 2}. ${esc(p.name || '№' + p.seat)}${roleText(c.lang, p.roleId) ? ' — ' + esc(roleText(c.lang, p.roleId)) : ''} · ${P(p.points)}`).join('\n');
      if ((await env.DB.prepare('INSERT OR IGNORE INTO chat_results (chat_id, game_id, at, text) VALUES (?1, ?2, ?3, ?4)').bind(c.chat_id, gameId, now(), full).run()).meta.changes) jobs.push({ c, cap, full }); // once per game
    }
    if (!jobs.length) return 0; await new Promise(r => setTimeout(r, env.GIF_DELAY_MS != null ? Number(env.GIF_DELAY_MS) : 3000)); // drawing takes the processor: everything else of this request goes first
    for (const { c, cap, full } of jobs) {
      const markup = playMarkup(name, c); let r = null;
      try { const g = gifs[c.lang] = gifs[c.lang] || resultGif({ side, lang: c.lang, classic, host: h ? displayName(h) : '', bot: name, players }); r = await bot.upload('sendAnimation', { chat_id: c.chat_id, caption: cap, parse_mode: 'HTML', reply_markup: markup }, 'animation', 'mafia-pro.gif', g, 'image/gif'); } catch (e) { console.error('chat result', e && e.stack || e); }
      if (!r || (!r.ok && r.error_code === 400)) r = await bot.send(c.chat_id, full, { reply_markup: markup }); // GIFs may be forbidden in the group
      await done(env, c.chat_id, gameId, r); if (r && r.ok) sent++;
    }
    return sent;
  }
  const unlink = async (env, clubId) => { if (!(await env.DB.prepare('UPDATE tg_chats SET club_id = NULL WHERE club_id = ?1').bind(clubId).run()).meta.changes) return; await env.DB.prepare('DELETE FROM club_members WHERE club_id = ?1').bind(clubId).run(); }; // a rejected club of a chat
  return { isGroup, onMyMember, onMessage, onCallback, onStart, onEnter, sendResult, cron, outOf, unlink };
}
