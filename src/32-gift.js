/* ============================================================
   THE GIFT BOX — New Year 2027 (the owner's request, 31.12.2026): at midnight the bot congratulates and calls to the app; here a box waits,
   a tap opens it and a random Epic skin comes out. The server (backend/src/newyear.js) says there is a gift in /api/me (gift), draws the skin
   at the moment of opening (POST /api/gift/open) and gives it once.
   ============================================================ */
const GF_T = {
  ru: { eye: 'С Новым 2027 годом!', t: 'Вам подарок', d: 'Внутри — случайный эпический облик на карту', b: 'Открыть подарок', busy: 'Открываем…', got: 'Эпический облик', worn: 'Он уже надет на карту «{role}»', keep: 'Для карты «{role}». Надеть можно прямо сейчас', wear: 'Надеть', ok: 'Отлично', later: 'Открыть позже', err: 'Не получилось открыть. Проверьте интернет и нажмите ещё раз', all: 'У вас уже есть все эпические облики. С Новым годом!' },
  uk: { eye: 'З Новим 2027 роком!', t: 'Вам подарунок', d: 'Усередині — випадковий епічний образ на карту', b: 'Відкрити подарунок', busy: 'Відкриваємо…', got: 'Епічний образ', worn: 'Він уже на карті «{role}»', keep: 'Для карти «{role}». Надягнути можна просто зараз', wear: 'Надягнути', ok: 'Чудово', later: 'Відкрити пізніше', err: 'Не вдалося відкрити. Перевірте інтернет і натисніть ще раз', all: 'У вас уже є всі епічні образи. З Новим роком!' },
  en: { eye: 'Happy New Year 2027!', t: 'A gift for you', d: 'Inside is a random Epic skin for a card', b: 'Open the gift', busy: 'Opening…', got: 'Epic skin', worn: 'It is already on your “{role}” card', keep: 'For the “{role}” card. You can put it on right now', wear: 'Put it on', ok: 'Great', later: 'Open later', err: 'Could not open it. Check your connection and tap again', all: 'You already have every Epic skin. Happy New Year!' },
  pl: { eye: 'Szczęśliwego Nowego Roku 2027!', t: 'Prezent dla Ciebie', d: 'W środku jest losowa epicka skórka na kartę', b: 'Otwórz prezent', busy: 'Otwieramy…', got: 'Epicka skórka', worn: 'Jest już na karcie „{role}”', keep: 'Do karty „{role}”. Możesz ją założyć od razu', wear: 'Załóż', ok: 'Super', later: 'Otwórz później', err: 'Nie udało się otworzyć. Sprawdź internet i naciśnij jeszcze raz', all: 'Masz już wszystkie epickie skórki. Szczęśliwego Nowego Roku!' },
  hy: { eye: 'Շնորհավոր Նոր տարի՝ 2027', t: 'Նվեր ձեզ համար', d: 'Ներսում պատահական էպիկական սքին է քարտի համար', b: 'Բացել նվերը', busy: 'Բացում ենք…', got: 'Էպիկական սքին', worn: 'Այն արդեն «{role}» քարտի վրա է', keep: '«{role}» քարտի համար է։ Կարող եք հագցնել հենց հիմա', wear: 'Հագցնել', ok: 'Հիանալի է', later: 'Բացել ավելի ուշ', err: 'Չհաջողվեց բացել։ Ստուգեք ինտերնետը և սեղմեք կրկին', all: 'Դուք արդեն ունեք բոլոր էպիկական սքինները։ Շնորհավոր Նոր տարի' }
};
const gfT = () => GF_T[L.code] || GF_T.en;
const GF = { st: '', skin: '', busy: false, later: false };
const GF_BOX = `<svg viewBox="0 0 240 240" class="gf-svg" aria-hidden="true"><defs><linearGradient id="gfa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a5cf0"/><stop offset="1" stop-color="#4a2496"/></linearGradient><linearGradient id="gfb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3a0"/><stop offset="1" stop-color="#d79b3c"/></linearGradient></defs>
<ellipse cx="120" cy="222" rx="86" ry="10" fill="#000" opacity=".35"/><g class="gf-body"><rect x="42" y="106" width="156" height="112" rx="10" fill="url(#gfa)"/><rect x="42" y="106" width="156" height="16" fill="#000" opacity=".22"/><rect x="106" y="106" width="28" height="112" fill="url(#gfb)"/><g fill="#fff" opacity=".16"><circle cx="70" cy="150" r="5"/><circle cx="88" cy="190" r="4"/><circle cx="168" cy="146" r="4"/><circle cx="178" cy="192" r="5"/><circle cx="154" cy="176" r="3"/></g></g>
<g class="gf-lid"><rect x="32" y="78" width="176" height="36" rx="9" fill="#9a70f6"/><rect x="104" y="78" width="32" height="36" fill="url(#gfb)"/><path d="M120 80C96 80 60 66 66 44c5-18 38-10 54 36Z" fill="url(#gfb)"/><path d="M120 80c24 0 60-14 54-36-5-18-38-10-54 36Z" fill="url(#gfb)"/><path d="M118 78C104 72 82 62 82 50M122 78c14-6 36-16 36-28" stroke="#a8701f" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/><circle cx="120" cy="78" r="12" fill="#ffd98a" stroke="#c98d30" stroke-width="3"/></g></svg>`;
function giftHTML() {
  const t = gfT(); if (GF.st === 'open') {
    const s = SKIN[GF.skin]; if (!s) return `<div class="gf-in"><div class="gf-eye">${t.eye}</div><h2>${t.all}</h2><button class="btn primary" data-gf="close">${t.ok}</button></div>`;
    const role = ROLE[s.role], worn = mySkin(s.role) === s.id;
    return `<div class="gf-in opened"><div class="gf-rays"></div><div class="gf-eye">${t.got}</div><div class="gf-card">${card3dFor(role, 'gift-' + s.id, s.id)}</div><h2 class="sk-name ${s.rarity}">${esc(s.name)}</h2><div class="gf-d">${tt(worn ? t.worn : t.keep, { role: role.name })}</div>${worn ? `<button class="btn primary" data-gf="close">${t.ok}</button>` : `<div class="btn-row"><button class="btn ghost" data-gf="close">${t.ok}</button><button class="btn primary" data-gf="wear">${t.wear}</button></div>`}</div>`;
  }
  return `<div class="gf-in"><div class="gf-eye">${t.eye}</div><h2>${t.t}</h2><button class="gf-box ${GF.busy ? 'go' : ''}" data-gf="open" aria-label="${t.b}">${GF_BOX}</button><div class="gf-d">${GF.st === 'err' ? t.err : t.d}</div><button class="btn primary" data-gf="open" ${GF.busy ? 'disabled' : ''}>${GF.busy ? t.busy : t.b}</button><button class="btn ghost sm" data-gf="later" ${GF.busy ? 'disabled' : ''}>${t.later}</button></div>`;
}
function giftDraw() {
  let el = document.querySelector('#gift'); if (!GF.st) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'gift'; el.setAttribute('role', 'dialog'); el.addEventListener('click', giftClick); document.body.appendChild(el); }
  el.innerHTML = giftHTML(); if (typeof skinsAfterRender === 'function') skinsAfterRender();
}
function giftBits(el) { const c = ['#f0cd7a', '#b48cf0', '#ec6864', '#96dca0', '#fff']; let h = ''; for (let i = 0; i < 44; i++) h += `<i style="left:${Math.random() * 100}%;background:${c[i % 5]};animation-delay:${(Math.random() * .5).toFixed(2)}s;animation-duration:${(1.8 + Math.random() * 1.6).toFixed(2)}s;--x:${Math.round(Math.random() * 120 - 60)}px"></i>`; const d = document.createElement('div'); d.className = 'gf-bits'; d.innerHTML = h; el.appendChild(d); }
async function giftOpen() {
  if (GF.busy) return; GF.busy = true; GF.st = 'box'; giftDraw(); tgHaptic('light'); const [d] = await Promise.all([api('/api/gift/open', {}), new Promise(r => setTimeout(r, 1100))]); GF.busy = false;
  if (!d || !d.ok) { GF.st = 'err'; tgHaptic('error'); giftDraw(); return; }
  if (d.skins) { S.skins.owned = d.skins.owned || S.skins.owned; S.skins.equipped = d.skins.equipped || S.skins.equipped; } if (S.cloud) S.cloud.gift = null; if (typeof CLOUD !== 'undefined' && CLOUD.me) CLOUD.me.gift = null;
  GF.skin = d.skin || ''; GF.st = 'open'; save(); render(); giftDraw(); const el = document.querySelector('#gift'); if (el) giftBits(el); tgHaptic('success');
}
function giftClick(e) {
  const b = e.target.closest && e.target.closest('[data-gf]'); if (!b) return; const a = b.dataset.gf; if (a === 'open') return void giftOpen();
  if (a === 'wear') { const s = SKIN[GF.skin]; GF.st = ''; giftDraw(); if (s && ACT['skin-wear']) ACT['skin-wear']({ dataset: { id: s.id, on: '1' } }); return; }
  if (a === 'later') GF.later = true; if (GF.busy) return; GF.st = ''; giftDraw();
}
/* a gift waits: shown over the app once per opening; never over a running game */
function giftCheck() { const g = typeof CLOUD !== 'undefined' && CLOUD.me && CLOUD.me.gift; if (!g || GF.st || GF.later || GF.busy) return; if (S.screen === 'table' || (S.screen === 'game' && S.game && !S.game.winner)) return; GF.st = 'box'; giftDraw(); }
{ const inner = cloudSync; cloudSync = async function () { const r = await inner.apply(this, arguments); try { giftCheck(); } catch (e) {} return r; }; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && TG.app && Date.now() > 1798740000000 && Date.now() < 1798740000000 + 86400000 && !GF.st && !GF.later) cloudSync(); }); // the app was already open at midnight
