/* ============================================================
   v89 THREE TABS — «Игра» · «Карты» · «Профиль»; everything else is one tap deeper, where people look for it
   · Игра      only how to play: role / classic / small table, find a table, scenarios, the tournament
   · Карты     Cards | Skins | Shop — one switch
   · Профиль   my card on top, then friends, clubs, ratings · official hosts, the rules · settings
   Screens under a tab have a Back button that returns to where they were opened from (S.ui.trail).
   S.tab keeps the old fine-grained names (friends, clubs, …) — other modules and saves know them; the bar shows mainTab().
   The core calls navPush / navPop / tabOf / mainTab from go() and ACT.back (04-ui.js).
   ============================================================ */
const MAIN_TABS = ['game', 'cards', 'me'];
const NAV_ME = ['me', 'friends', 'clubs', 'club', 'ratings', 'settings', 'official'];
const NAV_CHILD = ['friends', 'clubs', 'ratings', 'settings', 'shop', 'official']; // Back leads to where they were opened from
const NAV_KEEP = NAV_CHILD.concat(['club', 'profile', 'myprofile', 'pstats', 'profiles', 'guide']); // going there does not forget the way back
function tabOf(screen) { return screen === 'club' ? 'clubs' : screen === 'shop' ? 'cards' : ['cards', 'me', 'settings', 'clubs', 'ratings', 'friends'].includes(screen) ? screen : screen === 'official' ? 'me' : 'game'; }
function mainTab() {
  if (['cards', 'shop'].includes(S.screen)) return 'cards'; if (NAV_ME.includes(S.screen)) return 'me';
  if (['profile', 'myprofile', 'pstats', 'profiles', 'guide'].includes(S.screen)) return S.tab === 'cards' ? 'cards' : !S.tab || S.tab === 'game' ? 'game' : 'me';
  return 'game';
}
function navPush(from, to) {
  let t = S.ui.trail || []; if (!NAV_KEEP.includes(to)) t = [];
  else if (NAV_CHILD.includes(to) && from !== to) { const k = t.indexOf(to); if (k >= 0) t = t.slice(0, k); else if (from && from !== 'deal') t = t.concat(from).slice(-8); }
  S.ui.trail = t;
}
function navPop(screen) {
  const t = (S.ui.trail || []).slice(); let to = t.pop(); S.ui.trail = t;
  if (to === 'game' && !gameLive()) to = 'home'; if (['profile', 'myprofile', 'pstats', 'club', 'guide'].includes(to)) { const r = tabOf(screen); to = r === 'cards' ? 'cards' : 'me'; S.ui.trail = []; }
  return to && to !== screen ? to : (screen === 'shop' ? 'cards' : 'me');
}
const navBadge = () => (typeof FR !== 'undefined' && FR.incoming ? FR.incoming.length : 0) + (typeof CL !== 'undefined' && CL.invites ? CL.invites.length : 0);

const NAV_T = {
  ru: { tabMe: 'Профиль', meOpen: 'Статистика и история партий' }, uk: { tabMe: 'Профіль', meOpen: 'Статистика та історія партій' },
  en: { tabMe: 'Profile', meOpen: 'Statistics and game history' }, pl: { tabMe: 'Profil', meOpen: 'Statystyki i historia partii' },
  hy: { tabMe: 'Պրոֆիլ', meOpen: 'Վիճակագրություն և խաղերի պատմություն' }
};
const navT = () => NAV_T[L.code] || NAV_T.en;

{
  const itemsOf = html => { const o = {}; (html.match(/<button class="menu-item[\s\S]*?<\/button>/g) || []).forEach(b => { const a = (b.match(/data-a="([^"]+)"/) || [])[1], to = (b.match(/data-to="([^"]+)"/) || [])[1]; o[to || a] = b; }); return o; };
  const plain = b => b ? b.replace('menu-item primary', 'menu-item') : '';
  const group = list => { const h = list.filter(Boolean).join(''); return h ? `<div class="menu nav-group">${h}</div>` : ''; };

  /* ---------- the Game tab: only ways to play ---------- */
  const innerHome = homeScreen;
  homeScreen = function () {
    const html = innerHome.apply(this, arguments); const i = html.indexOf('<div class="menu">'); if (i < 0) return html;
    const m = itemsOf(html.slice(i)); const cont = m.continue && m.continue.includes('menu-item primary');
    return html.slice(0, i) + `<div class="menu">${cont ? m.continue : m.new}</div>`
      + group([cont ? plain(m.new) : '', m['scen-use'], m.tables, typeof autoMenuItemHTML === 'function' ? autoMenuItemHTML() : '', m.mini, m.scenarios]) + group([m.tournament, cont ? '' : m.continue]);
  };

  /* ---------- the Cards tab: Cards | Skins | Shop ---------- */
  const seg = on => { const u = U(); return `<div class="segment n3 nav-cards">${[['cards', u.skSegCards], ['skins', u.skSegSkins]].map(([id, l]) => `<button class="${on === id ? 'active' : ''}" data-a="cards-tab" data-v="${id}">${l}</button>`).join('')}<button class="${on === 'shop' ? 'active' : ''}" data-a="go" data-to="shop">${u.shop}</button></div>`; };
  const innerCards = cardsScreen;
  cardsScreen = function () {
    return innerCards.apply(this, arguments).replace(/<div class="segment"><button class="[^"]*" data-a="cards-tab"[\s\S]*?<\/div>/, () => seg(S.ui.cardsTab === 'skins' ? 'skins' : 'cards'))
      .replace(/<button class="btn xs ghost" data-a="go" data-to="shop">[^<]*<\/button>/, '');
  };
  const innerShop = shopScreen;
  shopScreen = function () {
    const t = S.ui.trail || [], from = t[t.length - 1]; let html = innerShop.apply(this, arguments);
    if (from && from !== 'cards') return html; // opened from a locked card at the setup and so on: a separate screen with Back
    html = html.replace(/<div class="topbar">([\s\S]*?)<button class="back"[\s\S]*?<\/button>/, '<div class="topbar root">$1');
    return html.replace('<div class="stack">', () => '<div class="stack">' + seg('shop'));
  };
  const origTab = ACT['cards-tab'];
  ACT['cards-tab'] = function (el) { if (S.screen === 'shop') { S.screen = 'cards'; S.tab = 'cards'; S.ui.trail = []; } return origTab.apply(this, arguments); };

  /* ---------- the Profile tab ---------- */
  meScreen = function () {
    const u = U(), t = navT(), me = S.meId ? profById(S.meId) : null, tg = typeof TG !== 'undefined' && TG.app && apiBase();
    if (tg) { if (!FR.list && !FR.busy) setTimeout(() => loadFriends(false), 0); if (!CL.list && !CL.busy) setTimeout(() => loadClubs(false), 0); }
    const row = (to, ico, title, val, n) => `<button class="menu-item" data-a="go" data-to="${to}"><div class="ico">${ico}</div><div class="grow"><div class="t">${title}</div></div>${val ? `<span class="nav-v">${val}</span>` : ''}${n ? `<span class="nav-n num">${n}</span>` : ''}<span class="chev">${I.chev}</span></button>`;
    const rk = me ? profRank(me) : null;
    const card = me ? `<button class="me-card" data-a="go" data-to="myprofile">${typeof myFrame === 'function' && myFrame() ? frameWrap(avatarHTML(me, 'lg'), myFrame(), 72) : avatarHTML(me, 'lg')}<div class="grow"><div class="nm">${rankIco(rk, 22)}<span>${esc(me.name)}</span></div>${me.username ? `<div class="un">@${esc(me.username)}</div>` : ''}<div class="d"><b class="num">${rk && rk.points ? rk.points : profStats(me).rating}</b> ${u.rating.toLowerCase()} · ${t.meOpen.toLowerCase()}</div></div><span class="chev">${I.chev}</span></button>`
      : `<div class="panel" style="text-align:center"><div class="hint" style="margin-bottom:12px">${u.profilesEmpty}</div><button class="btn primary" data-a="prof-new" data-me="1">${u.createMy}</button></div>`;
    const fr = tg && FR.incoming ? FR.incoming.length : 0, inv = tg && CL.invites ? CL.invites.length : 0, club = tg && CL.mine ? esc(CL.mine.name) : '';
    const home = itemsOf(innerHome()); const lang = (LANGS.find(x => x[0] === L.code) || ['', ''])[1];
    const guide = typeof guideButtonHTML === 'function' ? guideButtonHTML('host', 'role').replace(/<div class="d">[\s\S]*?<\/div>/, '').replace(' gd-entry', '') : '';
    return `${topbar(t.tabMe, '', false)}<div class="nav-me">${card}
      ${group([row('friends', I.friends, u.tabFriends, '', fr), row('clubs', I.club, u.tabClubs, club, inv), row('ratings', I.trophy, u.tabRatings, '')])}
      ${group([home.official, guide])}
      ${group([row('settings', I.gear, u.tabSettings, lang)])}</div>`;
  };

  tabbar = function () {
    const on = mainTab(), n = navBadge(), u = U(); const t = (id, ico, lbl, b) => `<button class="tab ${on === id ? 'active' : ''}" data-a="tab" data-id="${id}"${on === id ? ' aria-current="page"' : ''}>${ico}${b ? '<i class="tab-dot"></i>' : ''}<span>${lbl}</span></button>`;
    return `<nav class="tabbar"><div class="inner">${t('game', I.game, u.tabGame)}${t('cards', I.cards, u.tabCards)}${t('me', I.person, navT().tabMe, n)}</div></nav>`;
  };

  /* screens that used to be tabs get a Back button */
  const back = fn => function () { const h = fn.apply(this, arguments); return h.includes('class="back"') ? h : h.replace('<div class="topbar root">', '<div class="topbar">').replace('<div class="topbar">', () => '<div class="topbar">' + backBtn()); };
  const backBtn = () => { const m = topbar('', '', true).match(/<button class="back"[\s\S]*?<\/button>/); return m ? m[0] : ''; };
  friendsScreen = back(friendsScreen); ratingsScreen = back(ratingsScreen);
  const innerSettings = settingsScreen;
  settingsScreen = back(function () { return innerSettings.apply(this, arguments).replace(/<button class="menu-item" data-a="go" data-to="myprofile">[\s\S]*?<\/button>/, ''); }); // my profile is the tab itself now
}
