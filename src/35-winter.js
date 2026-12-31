/* ============================================================
   THE NEW YEAR MENU (the owner's request, 31.12.2026) — 24 December … 14 January, by itself, every year: a garland, snow, frost on the buttons,
   greetings. Only the three main tabs; the game itself looks as always. Nothing here takes taps; «less motion» in the phone's settings stops it.
   ============================================================ */
const NY_HI = { ru: 'С Новым годом!', uk: 'З Новим роком!', en: 'Happy New Year!', pl: 'Szczęśliwego Nowego Roku!', hy: 'Շնորհավոր Նոր տարի' };
const WINTER = { force: null }; const winterOn = () => { if (WINTER.force != null) return WINTER.force; const d = new Date(), m = d.getMonth(), k = d.getDate(); return m === 11 && k >= 24 || m === 0 && k <= 14; };
const WINTER_LIGHTS = (() => { const c = ['#ff6b6b', '#ffd166', '#6be38f', '#6bb7ff', '#d68bff']; let h = ''; for (let i = 0; i < 13; i++) { const x = 10 + i * 28.5, y = 9 + Math.sin(i / 12 * Math.PI * 3) ** 2 * 11; h += `<g class="w-l" style="animation-delay:${-(i % 5) * .45}s"><rect x="${x - 2}" y="${y}" width="4" height="4" rx="1" fill="#2b3a2c"/><ellipse cx="${x}" cy="${y + 9}" rx="4.6" ry="6.6" fill="${c[i % 5]}"/><ellipse cx="${x}" cy="${y + 9}" rx="10" ry="12" fill="${c[i % 5]}" opacity=".22"/></g>`; } let p = 'M0 6'; for (let i = 0; i <= 72; i++) { const x = i * 5, t = (x - 10) / 28.5; p += ` L${x} ${(9 + Math.sin(t / 12 * Math.PI * 3) ** 2 * 11).toFixed(1)}`; } return `<svg class="w-garland" viewBox="0 0 360 40" preserveAspectRatio="none" aria-hidden="true"><path d="${p}" fill="none" stroke="#3d5a40" stroke-width="2.4"/>${h}</svg>`; })();
const WINTER_SNOW = (() => { let h = ''; for (let i = 0; i < 26; i++) { const r = n => { const x = Math.sin(i * 91.7 + n * 47.3) * 9973; return x - Math.floor(x); }; h += `<i style="left:${(r(1) * 100).toFixed(1)}%;--s:${(3 + r(2) * 5).toFixed(1)}px;--d:${(9 + r(3) * 11).toFixed(1)}s;--o:${(.35 + r(4) * .5).toFixed(2)};--x:${Math.round(r(5) * 60 - 30)}px;animation-delay:${(-r(6) * 20).toFixed(1)}s"></i>`; } return h; })();
/* outside #app, so the snow does not start over with every repaint */
function winterPaint() {
  const on = winterOn() && ['home', 'cards', 'me'].includes(S.screen); const b = document.body; if (!b || !b.classList) return; b.classList.toggle('winter', on); let el = document.querySelector('#winter'); if (!on) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'winter'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = WINTER_LIGHTS + WINTER_SNOW; b.appendChild(el); }
}
{ const inner = render; render = function () { const r = inner.apply(this, arguments); try { winterPaint(); } catch (e) {} return r; };
  const home = homeScreen; homeScreen = function () { const h = home.apply(this, arguments); if (!winterOn()) return h; const i = h.indexOf('<div class="menu">'); return i < 0 ? h : h.slice(0, i) + `<div class="w-hi">🎄 ${NY_HI[L.code] || NY_HI.en}</div>` + h.slice(i); }; }
