/* ============================================================
   v91 «ИГРА БЕЗ ВЕДУЩЕГО» — people gather, everybody presses «Ready», the program deals the cards and runs the game
   The game itself is on the server (backend/src/auto.js, auto-drive.js — the same engine). Here is what a player sees:
   · the Game tab → «Game without a host» (screen auto): role 7–12 or classic 10, find a game / a table for friends
   · the gathering at the table: who is ready, the big button, the countdown
   · in the game: one line at the top — what happens now, how much time is left, «Next» (two thirds of the living end a stage early)
   Everything else at the table is the usual player's screen (09-online.js), wrapped here only when pub.auto is set.
   ============================================================ */
const AU_T = {
  ru: { item: 'Игра без ведущего', itemD: 'Собрались, нажали «Готов» — играем', sub: 'Игру ведёт сама программа', find: 'Найти игру', friends: 'Стол для друзей', friendsD: 'Чужих за него не посадим — позовите своих по ссылке.', role: 'Ролевая', classic: 'Классика', roleD: '7–12 игроков. Ночью все ходят одновременно, днём — общий разговор и голосование.', classicD: '10 игроков. Речи по очереди, выставление кандидатур и голосование.',
    how: ['Садитесь за стол и ждите остальных', 'Каждый нажимает «Готов»', 'Карты раздаются сами, и игра начинается'], gather: 'Собираем стол', readyN: 'Готовы {k} из {n}', ready: 'Готов', notReady: 'Я пока не готов', iam: 'Вы готовы', need: 'До начала не хватает игроков: {n}', waitR: 'Ждём, когда все нажмут «Готов»', kick: 'Кто не нажмёт «Готов» за {s} с, освободит место', start: 'Начинаем через {s}', starting: 'Раздаём карты…', stay: 'Не закрывайте приложение: кто вышел, тот не готов.', invite: 'Позвать друзей', inviteText: 'Садись за стол Mafia Pro — ведущий не нужен, игру ведёт программа', noHost: 'Без ведущего', closed: 'Игра закрыта: за столом никого не осталось', again: 'Ещё партия', next: 'Дальше', nextN: 'Дальше · {k}/{n}', nextOn: 'Ждём остальных · {k}/{n}', endMine: 'Закончить речь', abst: 'Воздержаться', absted: 'Вы воздержались', gone: 'Вышли из игры: {list}', wait: 'Ждём остальных', left: 'Вас нет за этим столом: место освободилось, пока вы не были готовы.', judge: 'Судья, стол изгоняет место {seat}', veto: 'Отменить изгнание', noVeto: 'Пусть уходит', done: 'Принято', full: 'Мест за этим столом уже нет',
    k: { deal: 'Посмотрите свою карту', meet: 'Чёрные знакомятся', night: 'Ночь. Ходите, если ваш черёд', morning: 'Утро', best: 'Лучший ход', last: 'Последнее слово, место {seat}', talk: 'Обсуждение: кто мафия?', speech: 'Говорит место {seat}', vote: 'Голосуем', verdict: 'Стол решил: уходит место {target}', defence: 'Оправдывается место {seat}', lift: 'Уходят ли все сразу?', roulette: 'Рулетка', trig: 'Карта выбывшего действует', result: 'Итог дня' } },
  uk: { item: 'Гра без ведучого', itemD: 'Зібралися, натиснули «Готовий» — граємо', sub: 'Гру веде сама програма', find: 'Знайти гру', friends: 'Стіл для друзів', friendsD: 'Чужих за нього не посадимо — покличте своїх за посиланням.', role: 'Рольова', classic: 'Класика', roleD: '7–12 гравців. Вночі всі ходять одночасно, вдень — спільна розмова й голосування.', classicD: '10 гравців. Промови по черзі, виставлення кандидатур і голосування.',
    how: ['Сідайте за стіл і чекайте на решту', 'Кожен натискає «Готовий»', 'Карти роздаються самі, і гра починається'], gather: 'Збираємо стіл', readyN: 'Готові {k} з {n}', ready: 'Готовий', notReady: 'Я поки не готовий', iam: 'Ви готові', need: 'До початку бракує гравців: {n}', waitR: 'Чекаємо, коли всі натиснуть «Готовий»', kick: 'Хто не натисне «Готовий» за {s} с, звільнить місце', start: 'Починаємо за {s}', starting: 'Роздаємо карти…', stay: 'Не закривайте застосунок: хто вийшов, той не готовий.', invite: 'Покликати друзів', inviteText: 'Сідай за стіл Mafia Pro — ведучий не потрібен, гру веде програма', noHost: 'Без ведучого', closed: 'Гру закрито: за столом нікого не лишилося', again: 'Ще партія', next: 'Далі', nextN: 'Далі · {k}/{n}', nextOn: 'Чекаємо на решту · {k}/{n}', endMine: 'Закінчити промову', abst: 'Утриматися', absted: 'Ви утрималися', gone: 'Вийшли з гри: {list}', wait: 'Чекаємо на решту', left: 'Вас немає за цим столом: місце звільнилося, поки ви не були готові.', judge: 'Суддя, стіл виганяє місце {seat}', veto: 'Скасувати вигнання', noVeto: 'Нехай іде', done: 'Прийнято', full: 'Місць за цим столом уже немає',
    k: { deal: 'Подивіться свою карту', meet: 'Чорні знайомляться', night: 'Ніч. Ходіть, якщо ваша черга', morning: 'Ранок', best: 'Найкращий хід', last: 'Останнє слово, місце {seat}', talk: 'Обговорення: хто мафія?', speech: 'Говорить місце {seat}', vote: 'Голосуємо', verdict: 'Стіл вирішив: іде місце {target}', defence: 'Виправдовується місце {seat}', lift: 'Чи йдуть усі одразу?', roulette: 'Рулетка', trig: 'Карта вибулого діє', result: 'Підсумок дня' } },
  en: { item: 'Game without a host', itemD: 'Gather, press “Ready” and play', sub: 'The app runs the game itself', find: 'Find a game', friends: 'Table for friends', friendsD: 'We will not seat strangers there: invite your people with a link.', role: 'Role game', classic: 'Classic', roleD: '7–12 players. At night everybody moves at once, by day you talk and vote.', classicD: '10 players. Speeches in turn, nominations and a vote.',
    how: ['Take a seat and wait for the others', 'Everybody presses “Ready”', 'The cards are dealt by themselves and the game begins'], gather: 'Gathering the table', readyN: 'Ready: {k} of {n}', ready: 'Ready', notReady: 'I am not ready yet', iam: 'You are ready', need: 'Players still needed: {n}', waitR: 'Waiting for everybody to press “Ready”', kick: 'Anyone not ready in {s} s gives up the seat', start: 'Starting in {s}', starting: 'Dealing the cards…', stay: 'Keep the app open: whoever leaves it is not ready.', invite: 'Invite friends', inviteText: 'Join my Mafia Pro table — no host needed, the app runs the game', noHost: 'No host', closed: 'The game is closed: nobody is left at the table', again: 'Play again', next: 'Next', nextN: 'Next · {k}/{n}', nextOn: 'Waiting for the others · {k}/{n}', endMine: 'End my speech', abst: 'Abstain', absted: 'You abstained', gone: 'Left the game: {list}', wait: 'Waiting for the others', left: 'You are not at this table: the seat was freed while you were not ready.', judge: 'Judge, the table expels seat {seat}', veto: 'Cancel the expulsion', noVeto: 'Let them go', done: 'Accepted', full: 'No seats left at this table',
    k: { deal: 'Look at your card', meet: 'The blacks meet', night: 'Night. Move if it is your turn', morning: 'Morning', best: 'Best move', last: 'Last words, seat {seat}', talk: 'Discussion: who is the mafia?', speech: 'Seat {seat} is speaking', vote: 'Voting', verdict: 'The table has decided: seat {target} leaves', defence: 'Seat {seat} is defending', lift: 'Do they all leave?', roulette: 'Roulette', trig: 'The eliminated player’s card acts', result: 'Result of the day' } },
  pl: { item: 'Gra bez prowadzącego', itemD: 'Zbierzcie się, naciśnijcie „Gotowe” i grajcie', sub: 'Grę prowadzi sama aplikacja', find: 'Znajdź grę', friends: 'Stół dla znajomych', friendsD: 'Obcych tam nie posadzimy — zaproś swoich linkiem.', role: 'Z rolami', classic: 'Klasyka', roleD: '7–12 graczy. W nocy wszyscy działają naraz, w dzień wspólna rozmowa i głosowanie.', classicD: '10 graczy. Przemowy po kolei, wystawianie kandydatur i głosowanie.',
    how: ['Usiądź przy stole i poczekaj na resztę', 'Każdy naciska „Gotowe”', 'Karty rozdają się same i gra się zaczyna'], gather: 'Zbieramy stół', readyN: 'Gotowi: {k} z {n}', ready: 'Gotowe', notReady: 'Jeszcze nie teraz', iam: 'Wszystko gotowe', need: 'Brakuje graczy: {n}', waitR: 'Czekamy, aż wszyscy nacisną „Gotowe”', kick: 'Kto nie naciśnie „Gotowe” w {s} s, zwolni miejsce', start: 'Start za {s}', starting: 'Rozdajemy karty…', stay: 'Nie zamykaj aplikacji: kto wyszedł, nie jest gotowy.', invite: 'Zaproś znajomych', inviteText: 'Dołącz do stołu Mafia Pro — bez prowadzącego, grę prowadzi aplikacja', noHost: 'Bez prowadzącego', closed: 'Gra zamknięta: przy stole nikt nie został', again: 'Jeszcze jedna partia', next: 'Dalej', nextN: 'Dalej · {k}/{n}', nextOn: 'Czekamy na resztę · {k}/{n}', endMine: 'Kończę mówić', abst: 'Wstrzymuję się', absted: 'Głos wstrzymany', gone: 'Wyszli z gry: {list}', wait: 'Czekamy na resztę', left: 'Nie ma cię przy tym stole: miejsce zwolniło się, bo nie było gotowości.', judge: 'Sędzio, stół wyrzuca miejsce {seat}', veto: 'Anuluj wyrzucenie', noVeto: 'Niech odejdzie', done: 'Przyjęto', full: 'Przy tym stole nie ma już miejsc',
    k: { deal: 'Zobacz swoją kartę', meet: 'Czarni się poznają', night: 'Noc. Działaj, jeśli to twoja kolej', morning: 'Ranek', best: 'Najlepszy ruch', last: 'Ostatnie słowo, miejsce {seat}', talk: 'Dyskusja: kto jest mafią?', speech: 'Mówi miejsce {seat}', vote: 'Głosujemy', verdict: 'Stół zdecydował: odchodzi miejsce {target}', defence: 'Broni się miejsce {seat}', lift: 'Czy odchodzą wszyscy?', roulette: 'Ruletka', trig: 'Działa karta wyeliminowanego', result: 'Wynik dnia' } },
  hy: { item: 'Խաղ առանց վարողի', itemD: 'Հավաքվեցիք, սեղմեցիք «Պատրաստ եմ»՝ խաղում ենք', sub: 'Խաղը վարում է ինքը ծրագիրը', find: 'Գտնել խաղ', friends: 'Սեղան ընկերների համար', friendsD: 'Օտարների այնտեղ չենք նստեցնի. կանչեք ձերոնց հղումով։', role: 'Դերային', classic: 'Դասական', roleD: '7–12 խաղացող։ Գիշերը բոլորը քայլում են միաժամանակ, ցերեկը՝ ընդհանուր զրույց և քվեարկություն։', classicD: '10 խաղացող։ Ելույթներ հերթով, թեկնածուների առաջադրում և քվեարկություն։',
    how: ['Նստեք սեղանի մոտ և սպասեք մյուսներին', 'Ամեն մեկը սեղմում է «Պատրաստ եմ»', 'Քարտերն ինքնուրույն բաժանվում են, և խաղը սկսվում է'], gather: 'Հավաքում ենք սեղանը', readyN: 'Պատրաստ են՝ {k} / {n}', ready: 'Պատրաստ եմ', notReady: 'Դեռ պատրաստ չեմ', iam: 'Դուք պատրաստ եք', need: 'Պակասում է խաղացող՝ {n}', waitR: 'Սպասում ենք, որ բոլորը սեղմեն «Պատրաստ եմ»', kick: 'Ով {s} վայրկյանում չսեղմի «Պատրաստ եմ», կազատի տեղը', start: 'Սկսում ենք {s} վայրկյանից', starting: 'Բաժանում ենք քարտերը…', stay: 'Մի փակեք հավելվածը. ով դուրս եկավ, պատրաստ չէ։', invite: 'Կանչել ընկերներին', inviteText: 'Նստիր Mafia Pro սեղանի մոտ․ վարող պետք չէ, խաղը վարում է ծրագիրը', noHost: 'Առանց վարողի', closed: 'Խաղը փակված է. սեղանի մոտ ոչ ոք չի մնացել', again: 'Եվս մեկ խաղ', next: 'Առաջ', nextN: 'Առաջ · {k}/{n}', nextOn: 'Սպասում ենք մյուսներին · {k}/{n}', endMine: 'Ավարտել ելույթը', abst: 'Ձեռնպահ մնալ', absted: 'Դուք ձեռնպահ մնացիք', gone: 'Դուրս են եկել խաղից՝ {list}', wait: 'Սպասում ենք մյուսներին', left: 'Դուք այս սեղանի մոտ չեք. տեղն ազատվեց, քանի դեռ պատրաստ չէիք։', judge: 'Դատավոր, սեղանը վտարում է {seat} տեղը', veto: 'Չեղարկել վտարումը', noVeto: 'Թող գնա', done: 'Ընդունված է', full: 'Այս սեղանի մոտ տեղ չկա',
    k: { deal: 'Նայեք ձեր քարտը', meet: 'Սևերը ծանոթանում են', night: 'Գիշեր։ Քայլեք, եթե ձեր հերթն է', morning: 'Առավոտ', best: 'Լավագույն քայլ', last: 'Վերջին խոսք, տեղ {seat}', talk: 'Քննարկում. ո՞վ է մաֆիան', speech: 'Խոսում է {seat} տեղը', vote: 'Քվեարկում ենք', verdict: 'Սեղանը որոշեց. հեռանում է {target} տեղը', defence: 'Արդարանում է {seat} տեղը', lift: 'Բոլո՞րն են հեռանում', roulette: 'Ռուլետկա', trig: 'Գործում է դուրս եկածի քարտը', result: 'Օրվա արդյունքը' } }
};
const auT = () => AU_T[L.code] || AU_T.en;
const AU = { mode: 'role', busy: false, readyBusy: false };
const auPub = () => { const p = TB.data && TB.data.pub; return p && p.auto ? p : null; };
const auNow = () => Date.now() + (TB.skew || 0); // the server's clock: the time left is counted from its moments
const auLeft = at => Math.max(0, Math.ceil((at - auNow()) / 1000));

/* ---------- the Game tab → «Game without a host» ---------- */
function autoScreen() {
  const t = auT(), u = U(), c = AU.mode === 'classic'; if (!TG.app || !apiBase()) return `${topbar(t.item, t.sub)}<div class="stack"><div class="panel"><div class="hint">${u.frOnlyTg}</div></div></div>`;
  return `${topbar(t.item, t.sub)}<div class="stack au-screen">
    <div class="segment n2"><button class="${c ? '' : 'active'}" data-a="au-mode" data-id="role">${t.role}</button><button class="${c ? 'active' : ''}" data-a="au-mode" data-id="classic">${t.classic}</button></div>
    <div class="hint" style="text-align:center">${c ? t.classicD : t.roleD}</div>
    ${!c && typeof auScenPickHTML === 'function' ? auScenPickHTML() : ''}
    <div class="panel"><ol class="au-how">${t.how.map((x, i) => `<li><b class="num">${i + 1}</b><span>${x}</span></li>`).join('')}</ol></div>
    <button class="btn primary au-go" data-a="au-find" ${AU.busy ? 'disabled' : ''}>${AU.busy ? u.tbLoading : t.find}</button>
    <button class="btn" data-a="au-find" data-fresh="1" ${AU.busy ? 'disabled' : ''}>${t.friends}</button><div class="hint" style="text-align:center;margin-top:-4px">${t.friendsD}</div></div>`;
}
async function autoQuick(opt) {
  if (AU.busy) return; AU.busy = true; render(); let d = null; try { d = await api('/api/auto/quick', Object.assign({ mode: AU.mode, scen: AU.scen || 'roulette', lang: L.code }, opt)); } catch (e) { d = null; } finally { AU.busy = false; }
  if (!d || !d.ok) { toast(U().tgOffline); render(); return; }
  tgHaptic('success'); S.cloud = S.cloud || {}; S.cloud.table = { code: d.code, status: 'open', host: 'Mafia Pro', auto: true }; LB.at = 0; tableOpen(d.code);
}
async function autoAct(key, payload) { const d = await api('/api/table/act', { code: TB.code, key, payload: payload || {} }); if (!d.ok) { toast(U().tgOffline); return false; } setTimeout(tableFetch, 350); return true; }
Object.assign(ACT, {
  'au-mode'(el) { AU.mode = el.dataset.id === 'classic' ? 'classic' : 'role'; tgHaptic('light'); render(); },
  'au-find'(el) { return autoQuick(el.dataset.fresh ? { fresh: true } : {}); },
  'au-again'() { const p = auPub(); if (p) { AU.mode = p.mode === 'classic' ? 'classic' : 'role'; } return autoQuick({ after: TB.code }); },
  async 'au-ready'(el) {
    const p = auPub(); if (!p || AU.readyBusy) return; const want = el.dataset.on === '1', id = S.cloud && S.cloud.user ? S.cloud.user.id : 0; AU.readyBusy = true; const was = (p.auto.ready || []).slice();
    p.auto.ready = want ? was.concat(id) : was.filter(x => x !== id); if (!want) p.auto.startAt = 0; tgHaptic(want ? 'success' : 'light'); render();
    const d = await api('/api/auto/ready', { code: TB.code, ready: want }); AU.readyBusy = false; if (!d.ok && d.error !== 'started') { p.auto.ready = was; toast(U().tgOffline); render(); return; } tableFetch();
  },
  'au-invite'() { const url = `https://t.me/${LB.bot || 'mafiaprof_bot'}?start=join_${TB.code}`; const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(auT().inviteText)}`; try { if (TG.app.openTelegramLink) TG.app.openTelegramLink(share); else window.open(share, '_blank', 'noopener'); } catch (e) {} },
  async 'au-next'() { const p = auPub(), me = TB.data && TB.data.me; if (!p || !me || me.next) return; me.next = true; tgHaptic('light'); render(); if (!await autoAct('auto:next:' + p.auto.key)) { me.next = false; render(); } },
  async 'au-abst'() { const ask = TB.data && TB.data.me && TB.data.me.ask; if (!ask) return; TB.sent[ask.key] = { skip: true, pick: [] }; tgHaptic('light'); render(); if (!await autoAct(ask.key, { skip: true })) { delete TB.sent[ask.key]; render(); } },
  async 'au-judge'(el) { const ask = TB.data && TB.data.me && TB.data.me.ask; if (!ask) return; TB.sent[ask.key] = { veto: el.dataset.v === '1' }; tgHaptic('success'); render(); if (!await autoAct(ask.key, TB.sent[ask.key])) { delete TB.sent[ask.key]; render(); } }
});

/* ---------- the gathering ---------- */
function autoLobbyHTML(d) {
  const t = auT(), u = U(), pub = d.pub, a = pub.auto, ready = new Set(a.ready || []), myId = S.cloud && S.cloud.user ? S.cloud.user.id : 0; const seats = pub.seats || [], n = seats.filter(s => s.tgId).length, k = ready.size, on = ready.has(myId), mySeat = (seats.find(s => s.tgId === myId) || {}).seat;
  const marks = {}; seats.forEach(s => { marks[s.seat] = { mine: s.seat === mySeat, joined: !!s.tgId && ready.has(s.tgId) }; });
  const line = a.startAt ? '' : n < a.min ? tt(t.need, { n: a.min - n }) : a.kickAt ? tt(t.kick, { s: `<b class="num" id="au-kick">${auLeft(a.kickAt)}</b>` }) : t.waitR;
  const center = a.startAt ? `<div class="rt-host">${t.gather}</div><div class="au-cd num" id="au-cd">${auLeft(a.startAt) || '…'}</div>` : `<div class="rt-brand">Mafia <em>PRO</em></div><div class="rt-host">${a.scen && a.scen !== 'classic' && typeof rlInfo === 'function' ? esc(rlInfo(a.scen, 11).name) : t.noHost}</div><div class="rt-n">${tt(t.readyN, { k, n: Math.max(n, a.min) })}</div>`;
  return `${topbar(tt(u.tbTitle, { code: TB.code }), `${d.flag ? d.flag + ' ' : ''}${pub.mode === 'classic' ? t.classic : t.role} · ${t.gather}`)}<div class="stack au-lobby">
    ${a.startAt && typeof auSpinHTML === 'function' ? auSpinHTML(a, n) : ''}
    ${roundTableHTML(seats, d.profiles || {}, center, marks, typeof tbRoom === 'function' ? tbRoom() : null, typeof tbTable === 'function' ? tbTable() : null)}
    <div class="au-line">${a.startAt ? tt(t.start, { s: `<b class="num" id="au-st">${auLeft(a.startAt)}</b>` }) : line}</div>
    ${on ? `<div class="okbox au-on">✓ ${t.iam}</div><button class="btn ghost sm" data-a="au-ready" data-on="0">${t.notReady}</button>` : `<button class="btn primary au-go" data-a="au-ready" data-on="1">${t.ready}</button>`}
    <div class="hint" style="text-align:center">${t.stay}</div>
    <button class="btn" data-a="au-invite">${t.invite}</button>${typeof chatCallHTML === 'function' ? chatCallHTML(TB.code) : ''}
    ${typeof tbVoiceHTML === 'function' ? tbVoiceHTML(d, true) : ''}
    ${tbChatHTML(pub, d.me || { alive: true })}
    <div class="btn-row" style="justify-content:center"><button class="btn ghost sm" data-a="tb-leave" data-code="${esc(TB.code)}">${u.tbLeaveTable}</button></div></div>`;
}
/* ---------- the line at the top of the game ---------- */
function autoBarHTML(d, withTimer) {
  const t = auT(), pub = d.pub, a = pub.auto, me = d.me || {}, dead = me.alive === false; const title = t.k[a.kind] ? tt(t.k[a.kind], { seat: a.seat || '', target: a.target || '' }) : '';
  const mine = a.seat && me.seat === a.seat && ['speech', 'defence', 'last'].includes(a.kind); let btn = '';
  if (mine) btn = `<button class="btn sm ${me.next ? 'ghost' : 'primary'}" data-a="au-next" ${me.next ? 'disabled' : ''}>${t.endMine}</button>`;
  else if (!dead && a.need) btn = `<button class="btn sm ${me.next ? 'ghost' : ''}" data-a="au-next" ${me.next ? 'disabled' : ''}>${tt(me.next ? t.nextOn : t.nextN, { k: Math.min(a.n || 0, a.need), n: a.need })}</button>`;
  return `<div class="au-bar ${mine ? 'mine' : ''}"><div class="au-now"><div class="au-t">${title}</div>${withTimer ? `<div class="rt-timer au-tm" id="tb-timer">0:00</div>` : ''}</div>${btn}</div>${a.gone && a.gone.length ? `<div class="hint" style="text-align:center">${tt(t.gone, { list: esc(a.gone.join(', ')) })}</div>` : ''}`;
}
{
  const innerAsk = tbAskHTML;
  tbAskHTML = function (ask, seats) {
    if (!ask || !auPub()) return innerAsk.apply(this, arguments); const t = auT(), u = U(), sent = TB.sent[ask.key];
    if (ask.kind === 'judge') return `<div class="panel raised"><div style="font-weight:800">${tt(t.judge, { seat: ask.seat })}</div>${ask.done || sent ? `<div class="okbox" style="margin-top:8px">${t.done}</div>` : `<div class="btn-row" style="margin-top:10px"><button class="btn ghost" data-a="au-judge" data-v="0">${t.noVeto}</button><button class="btn danger" data-a="au-judge" data-v="1">${t.veto}</button></div>`}</div>`;
    if (ask.kind === 'vote') {
      const done = ask.done || sent, none = sent ? sent.skip : done && !(ask.picked && ask.picked.length);
      if (done && none) return `<div class="panel raised"><div class="eyebrow gold">${ask.round === 2 ? u.tbRevote : u.tbVote}</div><div class="okbox" style="margin-top:8px">${t.absted}</div><button class="btn ghost sm" style="margin-top:8px" data-a="tb-change" data-key="${esc(ask.key)}">${u.tbChange}</button></div>`;
      if (!done) return innerAsk.apply(this, arguments).replace(/(<div class="btn-row"[^>]*>)(?=<button class="btn primary" data-a="tb-confirm")/, (m, a) => `${a}<button class="btn ghost" data-a="au-abst">${t.abst}</button>`);
    }
    return innerAsk.apply(this, arguments);
  };
  const innerTable = tableScreen;
  tableScreen = function () {
    const d = TB.data, t = auT(), u = U(); if (TB.err === 'not_seated' && S.ui.auWas === TB.code && !d) return `${topbar(tt(u.tbTitle, { code: TB.code || '' }), t.item)}<div class="stack"><div class="panel"><div class="hint">${t.left}</div></div><button class="btn primary" data-a="go" data-to="auto">${t.find}</button><button class="btn ghost" data-a="go" data-to="home">${u.tbBackHome}</button></div>`;
    if (!d || !d.auto || !d.pub) return innerTable.apply(this, arguments); S.ui.auWas = TB.code; const pub = d.pub, me = d.me;
    if (d.status === 'closed' && pub.phase !== 'end') return innerTable.apply(this, arguments).replace(u.tbClosedByHost, () => t.closed).replace('<button class="btn ghost" data-a="go" data-to="home">', () => `<button class="btn primary" data-a="go" data-to="auto">${t.find}</button><button class="btn ghost" data-a="go" data-to="home">`);
    if (pub.phase === 'lobby' && pub.auto) return autoLobbyHTML(d);
    let html = innerTable.apply(this, arguments); html = html.split(u.tbWaitHostNext).join(t.wait).split(u.tbWaitHost).join(t.starting);
    if (pub.phase === 'end') return html.replace('<button class="btn primary" data-a="go" data-to="home">', () => `<button class="btn primary au-go" data-a="au-again" ${AU.busy ? 'disabled' : ''}>${AU.busy ? u.tbLoading : t.again}</button><button class="btn ghost" data-a="go" data-to="home">`);
    if (!pub.auto) return html; const dead = me && me.alive === false; const k = html.indexOf('<div class="stack">'); if (k < 0) return html;
    let head = html.slice(0, k + 19), body = html.slice(k + 19); const chip = hostChipHTML(d); if (body.includes(chip)) body = body.replace(chip, () => ''); // «the host» is the program
    const inner = body.includes('id="tb-timer"'); if (inner && !dead) body = body.replace(/<div class="rt-timer" id="tb-timer">0:00<\/div>/, ''); // one clock, always in the same place
    body = body.replace('<div class="rt-host">Mafia Pro</div>', () => `<div class="rt-host">${t.noHost}</div>`);
    return head + autoBarHTML(d, !dead || !inner && !!pub.timer) + (dead && me.ask ? tbAskHTML(me.ask, pub.seats || []) : '') + body;
  };
  /* the time left by the server's clock */
  const innerLeft = tbTimerLeft; tbTimerLeft = function (tm) { return tm && auPub() ? Math.max(0, Math.round(tm.left - (tm.running ? (auNow() - tm.at) / 1000 : 0))) : innerLeft.apply(this, arguments); };
  const innerPaint = tbTimerPaint;
  tbTimerPaint = function () {
    innerPaint.apply(this, arguments); const p = auPub(); if (!p) return; const a = p.auto, put = (id, v) => { const el = document.querySelector(id); if (el) el.textContent = v; };
    if (a.startAt) { const s = auLeft(a.startAt); put('#au-cd', s || '…'); put('#au-st', s); if (s > 0 && s <= 3) tgHaptic('light'); } if (a.kickAt) put('#au-kick', auLeft(a.kickAt));
    if (a.startAt && !auLeft(a.startAt) || p.timer && tbTimerLeft(p.timer) <= 0) tableFetch(); // the moment has come: ask at once
  };
  const innerFetch = tableFetch;
  tableFetch = async function () { const was = TB.data, wk = was && was.pub && was.pub.auto && was.pub.auto.key; const r = await innerFetch.apply(this, arguments); const d = TB.data; if (d && d !== was) { if (typeof d.now === 'number') TB.skew = d.now - Date.now(); const a = d.pub && d.pub.auto; if (a) { if (a.startAt || a.kickAt) TB.at = 0; if (wk && a.key !== wk && S.screen === 'table') tgHaptic('light'); tbTimerPaintSafe(); } } return r; };
  function tbTimerPaintSafe() { try { innerPaint(); } catch (e) {} }
  /* the finder: such a table is named by what it is */
  const innerList = lobbiesHTML; lobbiesHTML = function () { (LB.list || []).forEach(l => { if (l.auto && l.host) l.host.name = auT().noHost; }); return innerList.apply(this, arguments); };
  const innerBanner = tableBannerHTML; tableBannerHTML = function () { return innerBanner.apply(this, arguments).replace('Mafia Pro', () => auT().noHost.toLowerCase()); };
}
/* the Game tab: right after the main button */
function autoMenuItemHTML() { if (!apiBase() || !TG.app) return ''; const t = auT(); return `<button class="menu-item" data-a="go" data-to="auto"><div class="ico">${I.users || I.friends}</div><div><div class="t">${t.item}</div><div class="d">${t.itemD}</div></div><span class="chev">${I.chev}</span></button>`; }
