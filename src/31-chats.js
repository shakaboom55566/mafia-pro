/* ============================================================
   v92 MAFIA PRO IN A CHAT — the Clubs screen: add the bot to a Telegram group, make the chat's club there
   The rest happens in the group and on the server (backend/src/chats.js): the club is made by the chat's admin with a button under the
   bot's message, its people get into the club when they open the app, results of games come to the group as a GIF.
   ============================================================ */
const CH_T = {
  ru: { t: 'Mafia Pro в вашем чате', d: 'Добавьте бота в чат Telegram и создайте там клуб. Участники чата попадут в него сами, когда откроют Mafia Pro, а итоги партий будут приходить в чат гифкой.', b: 'Добавить в чат', mine: 'Мой клуб', wait: 'клуб чата, на проверке' },
  uk: { t: 'Mafia Pro у вашому чаті', d: 'Додайте бота до чату Telegram і створіть там клуб. Учасники чату потраплять до нього самі, коли відкриють Mafia Pro, а підсумки партій надходитимуть у чат гіфкою.', b: 'Додати до чату', mine: 'Мій клуб', wait: 'клуб чату, на перевірці' },
  en: { t: 'Mafia Pro in your chat', d: 'Add the bot to a Telegram chat and create its club there. Members of the chat get into it by themselves when they open Mafia Pro, and game results come to the chat as a GIF.', b: 'Add to a chat', mine: 'My club', wait: 'the chat’s club, under review' },
  pl: { t: 'Mafia Pro na waszym czacie', d: 'Dodaj bota do czatu w Telegramie i utwórz tam klub. Uczestnicy czatu trafią do niego sami, gdy otworzą Mafia Pro, a wyniki partii będą przychodzić na czat jako GIF.', b: 'Dodaj do czatu', mine: 'Mój klub', wait: 'klub czatu, w trakcie sprawdzania' },
  hy: { t: 'Mafia Pro-ն ձեր չատում', d: 'Ավելացրեք բոտը Telegram-ի չատում և այնտեղ ստեղծեք ակումբ։ Չատի մասնակիցներն ինքնուրույն կհայտնվեն ակումբում, երբ բացեն Mafia Pro-ն, իսկ խաղերի արդյունքները կգան չատ գիֆով։', b: 'Ավելացնել չատ', mine: 'Իմ ակումբը', wait: 'չատի ակումբ, ստուգվում է' }
};
const chT = () => CH_T[L.code] || CH_T.en;
{
  const innerClubs = clubsScreen;
  clubsScreen = function () {
    const html = innerClubs.apply(this, arguments); if (!TG.app || !apiBase() || !CL.chatLink) return html; const t = chT(), u = U(), c = CL.mineClub; const k = html.indexOf('<div class="stack">'); if (k < 0) return html;
    const mine = c ? `<div class="eyebrow">${t.mine}</div><div class="fr-row" role="button" data-a="club-open" data-id="${c.id}" style="padding:10px">${clubLogoHTML(c)}<div class="grow" style="min-width:0"><div style="font-weight:800;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name)}</div><div class="hint" style="margin:0">${tt(u.clubMembers, { n: c.members })} · ${t.wait}</div></div><span class="chev">${I.chev}</span></div>` : ''; // not in the public list yet
    const add = `<div class="panel ch-add"><div style="font-weight:800;font-size:16px">${t.t}</div><div class="hint" style="margin:4px 0 12px">${t.d}</div><button class="btn primary" data-a="chat-add">${t.b}</button></div>`;
    return html.slice(0, k + 19) + mine + add + html.slice(k + 19);
  };
  ACT['chat-add'] = function () { if (!CL.chatLink) return; tgHaptic('light'); try { if (TG.app && TG.app.openTelegramLink) TG.app.openTelegramLink(CL.chatLink); else window.open(CL.chatLink, '_blank', 'noopener'); } catch (e) {} };
}
