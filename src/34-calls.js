/* ============================================================
   v93 CALL EVERYBODY — from the table to the Telegram chat: the bot writes there that a game is gathering, with a button to this table
   (backend/src/chats.js, /api/chat/call). For admins of the chat and officers of its club, once in ten minutes.
   ============================================================ */
const CC_T = {
  ru: { b: '📣 Позвать чат', pick: 'Какой чат позвать?', all: 'Весь чат «{chat}» получил уведомление', some: 'Написали в «{chat}» и упомянули: {n}. Чтобы звать весь чат, дайте боту право закреплять сообщения', wait: 'Чат уже звали. Снова можно через {n} мин', no: 'Позвать всех может администратор чата или глава его клуба', none: 'Добавьте бота в ваш чат — тогда сможете звать всех одной кнопкой', add: 'Добавить в чат' },
  uk: { b: '📣 Покликати чат', pick: 'Який чат покликати?', all: 'Увесь чат «{chat}» отримав сповіщення', some: 'Написали в «{chat}» і згадали: {n}. Щоб кликати весь чат, дайте боту право закріплювати повідомлення', wait: 'Чат уже кликали. Знову можна через {n} хв', no: 'Покликати всіх може адміністратор чату або голова його клубу', none: 'Додайте бота до вашого чату — тоді зможете кликати всіх однією кнопкою', add: 'Додати до чату' },
  en: { b: '📣 Call the chat', pick: 'Which chat to call?', all: 'The whole chat “{chat}” is notified', some: 'Posted in “{chat}”, mentioned: {n}. To call the whole chat, let the bot pin messages', wait: 'The chat has just been called. Again in {n} min', no: 'An admin of the chat or the head of its club can call everybody', none: 'Add the bot to your chat, then you can call everybody with one button', add: 'Add to a chat' },
  pl: { b: '📣 Zawołaj czat', pick: 'Który czat zawołać?', all: 'Cały czat „{chat}” dostał powiadomienie', some: 'Napisaliśmy na „{chat}”, wspomniano: {n}. Aby wołać cały czat, pozwól botowi przypinać wiadomości', wait: 'Czat był już wołany. Znowu można za {n} min', no: 'Wszystkich może zawołać administrator czatu albo szef jego klubu', none: 'Dodaj bota do swojego czatu, a zawołasz wszystkich jednym przyciskiem', add: 'Dodaj do czatu' },
  hy: { b: '📣 Կանչել չատը', pick: 'Ո՞ր չատը կանչել', all: '«{chat}» ամբողջ չատը ծանուցում ստացավ', some: 'Գրեցինք «{chat}» չատում և նշեցինք՝ {n}։ Ամբողջ չատը կանչելու համար բոտին տվեք հաղորդագրություններ ամրացնելու իրավունք', wait: 'Չատն արդեն կանչել են։ Կրկին կարելի է {n} րոպեից', no: 'Բոլորին կարող է կանչել չատի ադմինիստրատորը կամ նրա ակումբի ղեկավարը', none: 'Ավելացրեք բոտը ձեր չատում, և կկարողանաք կանչել բոլորին մեկ կոճակով', add: 'Ավելացնել չատ' }
};
const ccT = () => CC_T[L.code] || CC_T.en; const CC = { busy: false, code: '', choose: null, link: '' };
function chatCallHTML(code) {
  if (!code || !TG.app || !apiBase()) return ''; const t = ccT(), mine = CC.code === code;
  if (mine && CC.choose) return `<div class="panel"><div class="eyebrow">${t.pick}</div><div class="stack-s" style="margin-top:8px">${CC.choose.map(c => `<button class="btn" data-a="chat-call" data-code="${esc(code)}" data-key="${esc(c.key)}">${esc(c.title)}</button>`).join('')}</div></div>`;
  if (mine && CC.link) return `<div class="panel"><div class="hint" style="margin:0 0 10px">${t.none}</div><button class="btn" data-a="chat-call-add">${t.add}</button></div>`;
  return `<button class="btn" data-a="chat-call" data-code="${esc(code)}" ${CC.busy ? 'disabled' : ''}>${t.b}</button>`;
}
ACT['chat-call'] = async function (el) {
  if (CC.busy) return; const t = ccT(), code = el.dataset.code; CC.busy = true; CC.code = code; CC.choose = null; CC.link = ''; render(); let d = null; try { d = await api('/api/chat/call', { code, key: el.dataset.key || undefined }); } catch (e) { d = null; } CC.busy = false;
  if (d && d.choose) CC.choose = d.choose; else if (d && d.ok) { toast(tt(d.everyone ? t.all : t.some, { chat: d.chat, n: d.n || 0 })); tgHaptic('success'); } else if (d && d.error === 'no_chat') CC.link = d.link || ''; else toast(d && d.error === 'cooldown' ? tt(t.wait, { n: Math.ceil((d.left || 60) / 60) }) : d && d.error === 'not_admin' ? t.no : U().tgOffline); render();
};
ACT['chat-call-add'] = function () { try { if (TG.app && TG.app.openTelegramLink) TG.app.openTelegramLink(CC.link); else window.open(CC.link, '_blank', 'noopener'); } catch (e) {} };
/* the host's own table: under «Share» wherever the open table is shown */
{ const inner = lobbyPanelHTML; lobbyPanelHTML = function (g) { const h = inner.apply(this, arguments); return g && g.tg && g.tg.code && lobbyIsOpen() ? h + chatCallHTML(g.tg.code) : h; }; }
