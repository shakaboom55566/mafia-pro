/* ============================================================
   v89 LIQUID GLASS — the living part of the shell (styles: the end of 01-head.html)
   · .amb        the ambient light behind the glass: club / night / day, follows the phase header on the screen
   · lens        slides between the tabs and stretches on the way; a finger can drag it along the bar
   · refraction  Chromium only (Telegram for Android and desktop): the rim of the tab bar bends what is under it
   · sheet       is dragged down by its grabber; on closing it slides away instead of vanishing
   · nav         push / pop / tab animation by the direction of the move
   Everything here is decoration: any failure leaves a working app. Lite graphics turns the motion and the refraction off.
   ============================================================ */
const GLASS = { tab: -1, segs: null, screen: null, nav: 'tab', skipClick: 0, w: 0, amb: null };

/* the night city of Castelmar for the home screen: three rows of houses with lit windows, always the same (seeded) */
const skylineSVG = (() => {
  let cache = '';
  return () => {
    if (cache) return cache;
    let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const row = (base, hMin, hMax, wMin, wMax, fill, lit, op) => {
      let x = -8, d = '', win = '';
      while (x < 398) {
        const w = Math.round(wMin + rnd() * (wMax - wMin)), h = Math.round(hMin + rnd() * (hMax - hMin)), y = base - h, k = rnd();
        d += `M${x} 340V${y}` + (k < .2 ? `l${w / 2} -${Math.round(w * .55)}l${w / 2} ${Math.round(w * .55)}` : k < .45 ? `h${Math.round(w * .28)}v-9h${Math.round(w * .44)}v9h${w - Math.round(w * .28) - Math.round(w * .44)}` : k < .55 ? `h${w / 2 - 1}v-24h2v24h${w / 2 - 1}` : `h${w}`) + `V340z`;
        if (lit) for (let wy = y + 9; wy < 330; wy += 11) for (let wx = x + 6; wx < x + w - 6; wx += 8) if (rnd() < lit) win += `M${wx} ${wy}h3v5h-3z`;
        x += w + (rnd() < .3 ? 3 : 0);
      }
      return `<path d="${d}" fill="${fill}"/>${win ? `<path d="${win}" fill="#f3c46c" opacity="${op}"/>` : ''}`;
    };
    cache = `<svg viewBox="0 0 390 330" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="gsk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a090d" stop-opacity="0"/><stop offset=".55" stop-color="#2c1a2e" stop-opacity=".75"/><stop offset="1" stop-color="#8a4a30"/></linearGradient><radialGradient id="gmo"><stop offset="0" stop-color="#ffe9bd" stop-opacity=".55"/><stop offset=".3" stop-color="#f0c67c" stop-opacity=".2"/><stop offset="1" stop-color="#f0c67c" stop-opacity="0"/></radialGradient><linearGradient id="gfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d98a4a" stop-opacity="0"/><stop offset="1" stop-color="#d98a4a" stop-opacity=".34"/></linearGradient></defs>`
      + `<rect width="390" height="330" fill="url(#gsk)"/><circle cx="346" cy="103" r="96" fill="url(#gmo)"/><circle cx="346" cy="103" r="18" fill="#fbe6bd"/><circle cx="341" cy="98" r="4" fill="#e6c88f" opacity=".6"/><circle cx="351" cy="109" r="6" fill="#e6c88f" opacity=".45"/>`
      + row(262, 34, 92, 20, 40, '#3a2436', 0, 0) + `<rect y="170" width="390" height="160" fill="url(#gfg)"/>` + row(292, 40, 104, 26, 48, '#22172a', .2, .5) + row(326, 30, 88, 34, 62, '#120d18', .26, .85) + `</svg>`;
    return cache;
  };
})();

{
  const doc = typeof document !== 'undefined' ? document : null;
  const live = () => !!(doc && doc.documentElement && doc.documentElement.setAttribute && doc.body && doc.body.appendChild);
  const calm = () => LITE.on || !(typeof Element !== 'undefined' && Element.prototype.animate);
  const SPRING = 'cubic-bezier(.3,1.35,.5,1)', EASE = 'cubic-bezier(.32,.72,0,1)';

  /* ---------- markup ---------- */
  const origTop = topbar;
  topbar = function (title, sub, back = true) { const h = origTop(title, sub, back); return back ? h : h.replace('class="topbar"', 'class="topbar root"'); };
  const origBar = tabbar;
  tabbar = function () { const i = MAIN_TABS.indexOf(mainTab()); return i < 0 ? origBar() : origBar().replace('<div class="inner">', `<div class="inner"><i class="lens" style="--i:${i}"></i>`); };
  const origHome = homeScreen;
  homeScreen = function () { return origHome().replace('<div class="skyline"></div>', () => `<div class="skyline">${skylineSVG()}</div>`); };

  /* ---------- ambient light ---------- */
  const ambient = () => {
    if (!GLASS.amb) { GLASS.amb = doc.createElement('div'); GLASS.amb.className = 'amb'; GLASS.amb.setAttribute('aria-hidden', 'true'); GLASS.amb.innerHTML = '<i class="a-club"></i><i class="a-night"></i><i class="a-day"></i>'; doc.body.insertBefore(GLASS.amb, doc.body.firstChild); }
    const mood = doc.querySelector('.phase-head.night') ? 'night' : doc.querySelector('.phase-head.day') ? 'day' : 'club';
    if (mood === GLASS.mood) return; GLASS.mood = mood;
    GLASS.amb.childNodes.forEach(n => n.classList.toggle('on', n.classList.contains('a-' + mood)));
  };

  /* ---------- the lens ---------- */
  const moveLens = () => {
    const inner = doc.querySelector('.tabbar .inner'), lens = inner && inner.querySelector('.lens'); const to = MAIN_TABS.indexOf(mainTab()), from = GLASS.tab; GLASS.tab = lens ? to : -1;
    if (!lens || from < 0 || from === to || calm()) return;
    const mid = (from + to) / 2, st = 1 + Math.min(.55, Math.abs(to - from) * .16);
    lens.animate([{ transform: `translateX(${from * 100}%)` }, { transform: `translateX(${mid * 100}%) scale(${st}, .86)`, offset: .4 }, { transform: `translateX(${to * 100}%)` }], { duration: 460, easing: 'cubic-bezier(.3,1.1,.4,1)' });
  };
  const segState = () => Array.prototype.map.call(doc.querySelectorAll('.segment'), sg => ({ n: sg.children.length, i: Array.prototype.findIndex.call(sg.children, b => b.classList.contains('active')) }));
  const moveSegs = (was, now) => {
    if (!was || calm() || was.length !== now.length) return;
    doc.querySelectorAll('.segment').forEach((sg, k) => { const a = was[k], b = now[k]; if (a.n !== b.n || a.i === b.i || a.i < 0 || b.i < 0) return; const from = sg.children[a.i], to = sg.children[b.i]; const dx = from.offsetLeft - to.offsetLeft, dy = from.offsetTop - to.offsetTop; try { to.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 380, easing: SPRING, pseudoElement: '::before' }); } catch (e) {} });
  };

  /* ---------- refraction (Chromium: backdrop-filter takes an SVG filter) ---------- */
  const canRefract = () => { const ua = navigator.userAgent || ''; return /Chrome\/(\d+)/.test(ua) && Number(RegExp.$1) >= 113 && !/iPhone|iPad|iPod/.test(ua); };
  const refract = () => {
    const inner = doc.querySelector('.tabbar .inner'); if (!inner || !inner.style) return;
    if (LITE.on || !canRefract()) return;
    const w = inner.offsetWidth, h = inner.offsetHeight; if (!w || !h) return;
    if (GLASS.w !== w) {
      GLASS.w = w;
      // displacement map: neutral grey inside, the last 16 px of the capsule push the sample towards the middle — a thick glass rim
      const cv = doc.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); const im = cx.createImageData(w, h), r = h / 2, rim = 16;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const px = x + .5, py = y + .5, qx = Math.min(Math.max(px, r), w - r), dx = px - qx, dy = py - r, d = Math.sqrt(dx * dx + dy * dy) || 1, e = Math.max(0, 1 - (r - d) / rim), k = Math.min(1, e) * Math.min(1, e), i = (y * w + x) * 4;
        im.data[i] = 128 - 127 * k * dx / d; im.data[i + 1] = 128 - 127 * k * dy / d; im.data[i + 2] = 128; im.data[i + 3] = 255;
      }
      cx.putImageData(im, 0, 0);
      let box = doc.getElementById('glass-fx'); if (!box) { box = doc.createElement('div'); box.id = 'glass-fx'; box.setAttribute('aria-hidden', 'true'); box.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; doc.body.appendChild(box); }
      box.innerHTML = `<svg width="0" height="0"><filter id="glass-rim" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b"/><feImage href="${cv.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="m"/><feDisplacementMap in="b" in2="m" scale="46" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
    }
    inner.style.backdropFilter = 'url(#glass-rim) saturate(1.7)';
  };

  /* ---------- the sheet leaves the way it came ---------- */
  const ghost = old => {
    if (!old || calm() || doc.querySelector('.sheet-bg')) return;
    const g = doc.createElement('div'); g.className = 'sheet-ghost'; g.setAttribute('aria-hidden', 'true'); const top = old.scrollTop, y = GLASS.dragY || 0;
    old.querySelectorAll('[id]').forEach(n => n.removeAttribute('id')); old.style.animation = 'none'; old.style.transform = '';
    g.appendChild(old); doc.body.appendChild(g); old.scrollTop = top;
    const a = old.animate([{ transform: `translateY(${y}px)` }, { transform: 'translateY(105%)' }], { duration: 280, easing: EASE, fill: 'forwards' });
    const off = () => { if (g.parentNode) g.parentNode.removeChild(g); }; a.onfinish = off; setTimeout(off, 500);
  };

  const origRender = render;
  render = function () {
    let old = null, segs = null;
    try { if (live()) {
      const mt = mainTab(); GLASS.nav = GLASS.back ? 'pop' : (GLASS.tabWas !== mt && MAIN_TABS.concat('home').includes(S.screen)) || (['cards', 'shop'].includes(S.screen) && ['cards', 'shop'].includes(GLASS.screen)) ? 'tab' : 'push'; GLASS.tabWas = mt; GLASS.back = false;
      if (GLASS.screen !== S.screen) doc.documentElement.setAttribute('data-nav', GLASS.nav);
      old = !S.ui.sheet ? doc.querySelector('.sheet-bg .sheet') : null; if (GLASS.screen === S.screen) segs = segState(); GLASS.screen = S.screen;
    } } catch (e) {}
    origRender.apply(this, arguments);
    try { if (live()) { ambient(); refract(); moveLens(); if (segs) moveSegs(segs, segState()); ghost(old); GLASS.dragY = 0; onScroll(); } } catch (e) {}
  };
  const origBack = ACT.back; ACT.back = function () { GLASS.back = true; try { return origBack.apply(this, arguments); } finally { GLASS.back = false; } };

  /* ---------- scroll edge ---------- */
  const onScroll = () => doc.documentElement.classList.toggle('scrolled', (window.pageYOffset || 0) > 14);

  if (doc && doc.addEventListener && typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('scroll', () => { try { onScroll(); } catch (e) {} }, { passive: true });
    window.addEventListener('resize', () => { try { refract(); } catch (e) {} });

    /* fingers: the lens along the bar, the sheet by its grabber */
    let drag = null;
    doc.addEventListener('pointerdown', e => {
      const t = e.target; if (!t || !t.closest || e.button) return;
      const inner = t.closest('.tabbar .inner');
      if (inner && !LITE.on) { drag = { kind: 'tab', x: e.clientX, el: inner, lens: inner.querySelector('.lens'), on: false }; return; }
      const grab = t.closest('.sheet .grab'); if (grab) drag = { kind: 'sheet', y: e.clientY, t: Date.now(), el: grab.closest('.sheet'), on: true };
    });
    const tabPos = (d, x) => { const r = d.el.getBoundingClientRect(), w = (r.width - 8) / MAIN_TABS.length; return Math.max(0, Math.min(MAIN_TABS.length - 1, (x - r.left - 4) / w - .5)); };
    doc.addEventListener('pointermove', e => {
      if (!drag) return; const d = drag;
      if (!d.el.isConnected) { drag = null; return; }
      if (d.kind === 'tab') {
        if (!d.on && Math.abs(e.clientX - d.x) < 9) return; if (!d.lens) return;
        if (!d.on) { d.on = true; d.el.classList.add('drag'); }
        const p = tabPos(d, e.clientX), i = Math.round(p); d.lens.style.transform = `translateX(${p * 100}%) scale(1.12, 1.06)`; if (d.i !== undefined && d.i !== i) tgHaptic('select'); d.i = i;
      } else { const y = Math.max(0, e.clientY - d.y); d.dy = y; d.el.style.animation = 'none'; d.el.style.transform = `translateY(${y}px)`; }
    });
    const up = e => {
      if (!drag) return; const d = drag; drag = null; if (!d.el.isConnected) return;
      if (d.kind === 'tab') {
        if (!d.on) return; d.el.classList.remove('drag'); GLASS.skipClick = Date.now(); const id = MAIN_TABS[d.i === undefined ? MAIN_TABS.indexOf(mainTab()) : d.i];
        d.lens.style.transform = ''; if (e.type === 'pointerup' && id !== mainTab()) { GLASS.tab = d.i; ACT.tab({ dataset: { id } }); }
      } else {
        const dy = d.dy || 0, v = dy / Math.max(1, Date.now() - d.t);
        if (e.type === 'pointerup' && (dy > 110 || (dy > 24 && v > .55))) { GLASS.dragY = dy; ACT['sheet-close']({ dataset: {} }); }
        else { d.el.style.transform = ''; if (dy && !calm()) d.el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 360, easing: SPRING }); }
      }
    };
    doc.addEventListener('pointerup', up); doc.addEventListener('pointercancel', up);
    // the click that follows a drag along the bar is not a tap on a tab
    doc.addEventListener('click', e => { if (GLASS.skipClick && Date.now() - GLASS.skipClick < 400 && e.target.closest && e.target.closest('.tabbar')) { e.stopPropagation(); e.preventDefault(); } GLASS.skipClick = 0; }, true);
  }
}
