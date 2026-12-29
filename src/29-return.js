/* ============================================================
   v90 «YOU ARE AT THE TABLE» — the way back on every screen
   A glass button over the tab bar while a table waits for this person, whatever screen he is on:
   · a player seated at somebody's table  → the table (S.cloud.table: /api/me at the start, /api/ping every 6 s)
   · the host of a running game           → the game
   · the host of an open table            → the table settings
   Not on the table / game / deal / setup themselves, not over the guide, and not on the home screen when the same card is there already.
   Outside the app the bot's menu button says the same (backend/src/table-menu.js).
   ============================================================ */
const RET_T = {
  ru: { at: 'Вы за столом {code}', live: 'Идёт партия', back: 'Вернуться' }, uk: { at: 'Ви за столом {code}', live: 'Триває партія', back: 'Повернутися' },
  en: { at: 'You are at table {code}', live: 'Game in progress', back: 'Return' }, pl: { at: 'Jesteś przy stole {code}', live: 'Gra trwa', back: 'Wróć' },
  hy: { at: 'Դուք {code} սեղանի մոտ եք', live: 'Խաղն ընթացքի մեջ է', back: 'Վերադառնալ' }
};
/* what waits for this person: { a, id, text } or null */
function returnTarget() {
  if (['table', 'game', 'deal', 'setup', 'guide'].includes(S.screen)) return null;
  const t = RET_T[L.code] || RET_T.en, at = code => tt(t.at, { code: esc(code) }), home = S.screen === 'home';
  if (gameLive()) return home ? null : { a: 'continue', id: '', text: t.live }; // the home screen has «Continue the game»
  const tg = typeof TG !== 'undefined' && TG.app && apiBase(); if (!tg) return null;
  const card = home ? tableBannerHTML() : ''; // the home screen shows the table as a card with ✕ to leave
  const l = S.lobby; if (l && l.code && lobbyIsOpen()) return card ? null : { a: 'setup-jump', id: '', text: at(l.code) };
  const c = S.cloud && S.cloud.table; if (c && c.code && !(S.cloud.user && c.hostId === S.cloud.user.id)) return card ? null : { a: 'table-open', id: c.code, text: at(c.code) };
  return null;
}
let RET_HTML = ''; // what the bar shows now
function returnHTML() {
  let r = null; try { r = returnTarget(); } catch (e) {} if (!r) return '';
  return `<button class="ret" data-a="${r.a}"${r.id ? ` data-id="${esc(r.id)}"` : ''}><i class="ret-dot"></i><span class="ret-t">${r.text}</span><b>${(RET_T[L.code] || RET_T.en).back}</b></button>`;
}
{
  const innerBar = tabbar;
  tabbar = function () { return innerBar.apply(this, arguments).replace('<nav class="tabbar">', () => '<nav class="tabbar">' + (RET_HTML = returnHTML())); };
  const innerRender = render;
  render = function () {
    innerRender.apply(this, arguments);
    try { const on = !!document.querySelector('.tabbar .ret'); document.documentElement.classList.toggle('has-ret', on); } catch (e) {}
  };
  /* the ping redraws only the home screen: elsewhere the button appears and goes by itself (never under an open sheet or while typing) */
  if (typeof setInterval === 'function' && typeof document !== 'undefined' && document.addEventListener) setInterval(() => {
    try {
      if (document.visibilityState === 'hidden' || S.ui.sheet || S.screen === 'deal') return; const bar = document.querySelector('.tabbar'); if (!bar) return;
      const cur = bar.querySelector('.ret'), want = returnHTML(); if (RET_HTML === want) return; RET_HTML = want;
      const box = document.createElement('div'); box.innerHTML = want; if (cur) cur.remove(); if (box.firstChild) bar.insertBefore(box.firstChild, bar.firstChild);
      document.documentElement.classList.toggle('has-ret', !!want);
    } catch (e) {}
  }, 1500);
}
