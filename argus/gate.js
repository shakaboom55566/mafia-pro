/* Argus GMM — the door. The program opens after a four-digit code: it is asked here, and by the «Взгляд» button on the
   Hypnotist's card on the website (seo/build-site.mjs takes GATE from this file, so there is one place to change the code).

   This is a latch against a chance visitor, not protection: the check runs in the browser, and four digits can be tried one by one.
   The code itself is written nowhere in the repository — only its SHA-256 fingerprint.
   To change the code: node -e "console.log(require('crypto').createHash('sha256').update('argus-gmm:'+process.argv[1]).digest('hex'))" <new code> */
export const GATE = '55ee042f7fc1cce33984e3cfd46ff3187d646a1aebb19aa6607145391c796378';
export const GATE_KEY = 'argus.gate';   // localStorage: set once the right code was entered on this device
export const GATE_SALT = 'argus-gmm:';
/* exactly what was typed: the code with a space, or with a fifth digit, is another code */
export async function fingerprint(code) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(GATE_SALT + String(code)));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}

if (typeof document !== 'undefined') {
  const el = id => document.getElementById(id);
  const remember = () => { try { localStorage.setItem(GATE_KEY, GATE); } catch (e) {} };
  /* the «Взгляд» button brings the visitor here with the fingerprint in the address (#…): the code was already checked on the card,
     and this also works in a browser that keeps no storage. The mark is taken out of the address at once. */
  const byCard = () => { if (location.hash.slice(1) !== GATE) return false; remember(); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} return true; };
  const passed = () => { try { return localStorage.getItem(GATE_KEY) === GATE; } catch (e) { return false; } };
  /* the program itself is loaded only behind the door: until then it asks for nothing and requests nothing,
     and what lies under the door can be neither clicked nor reached with the keyboard */
  const under = [...document.querySelectorAll('header.top, main')];
  const enter = () => { el('over-gate').hidden = true; for (const u of under) u.inert = false; import('./app.js'); };
  if (byCard() || passed()) enter();
  else {
    const form = el('gate-form'), input = el('gate-code'), err = el('gate-err'); form.hidden = false; input.focus();
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      if (!(window.crypto && crypto.subtle)) { err.textContent = 'Этот браузер не может проверить код. Откройте страницу в Chrome или Safari.'; return; }
      if (await fingerprint(input.value) === GATE) { remember(); enter(); }
      else { err.textContent = 'Неверный код'; input.value = ''; input.focus(); }
    });
  }
}
