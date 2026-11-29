/* Argus GMM — the documents: profile, the personal page, the calculator, the data. Everything is drawn from the numbers in ctx
   (profile, habits, journal); text that came from outside (titles, descriptions) goes through esc(). */
import { FACET, HUE_DEG, FORMAT } from './catalog.js';
import * as B from './brain.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = v => (v == null || Number.isNaN(v) ? '—' : String(Math.round(v * 100)));
const sec = v => (v == null ? '—' : v.toFixed(1).replace('.', ',') + ' с');
const num = v => Math.round(v).toLocaleString('ru-RU');
const signed = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1).replace('.', ',') + '%';
const safeUrl = u => (typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.(wikimedia|wikipedia)\.org\//.test(u) ? u : '');
const bar = (name, v, right, cls = '', sub = '', below = false) => `<div class="bar ${cls}"><span>${esc(name)}${sub ? ` <small${below ? ' class="blk"' : ''}>${esc(sub)}</small>` : ''}</span><div class="track"><i style="width:${Math.round(B.clamp(v) * 100)}%"></i></div><b>${esc(right)}</b></div>`;
const swatch = key => { const [f, v] = key.split(':'); const c = f === 'hue' ? (v === 'neutral' ? '#8a8f96' : `hsl(${HUE_DEG[v]} 72% 52%)`) : f === 'tone' ? { dark: '#1d2228', mid: '#7b828a', light: '#e6e9ec' }[v] : f === 'temp' ? { warm: '#e08a3c', cool: '#3c8de0', neutral: '#8a8f96' }[v] : f === 'sat' ? (v === 'vivid' ? '#17c964' : '#8fa39a') : null; return c ? `<i class="sw" style="background:${c}"></i>` : ''; };
const HOW = { exploit: 'по профилю', explore: 'разведка', probe: 'гипотеза', gaze: 'взгляд', tap: 'выбор' };
const END = { max: 'досмотрел', away: 'отвёл взгляд', bored: 'интерес упал', skip: 'пролистал', teaser: 'переключился', time: 'время вышло', broken: 'не загрузилось' };

/* ───────── Профиль ───────── */
let facet = 'topic';
export function renderProfile(el, ctx) {
  const { profile: p, habits, catalog: cat, scorer } = ctx, L = k => cat.label(k);
  const seg = B.segments(p, cat), lat = B.latent(p, cat, 5), pal = B.palette(p), lz = B.lossZones(p, 6), h = habits.summary(), br = B.brief(p, habits, cat);
  const topT = B.topKeys(p, 'topic', 7), topD = B.topKeys(p, 'domain', 5), who = B.topKeys(p, 'who', 6, 1);
  const none = t => `<p class="empty">${t}</p>`;
  const conf = seg.confidence < 0.25 ? 'низкая' : seg.confidence < 0.6 ? 'средняя' : 'высокая';
  const rows = p.list(facet).sort((a, b) => b.n - a.n || b.interest - a.interest);
  const acc = scorer.accuracy();
  el.innerHTML = `<div class="wrap">
  <h1>Профиль зрителя</h1>
  <p class="lead">Собран по ${p.total} показ${p.total % 10 === 1 && p.total % 100 !== 11 ? 'у' : 'ам'} только из того, как вы смотрели: внимание, взгляд, мимика, время. Лайков и анкет здесь нет. Числа интереса — от 0 до 100.${acc != null ? ` По вашим поправкам Аргус читает вас верно в ${pct(acc)}% случаев (${scorer.labels} ответов).` : ''}</p>
  <div class="grid">
    <div class="block"><h2>Кто вы как аудитория</h2><p class="sub">Сегменты по интересам · уверенность ${conf} (${seg.seenDomains} из ${cat.domains.length} областей показано)</p>
      ${p.total < 4 ? none('Нужно хотя бы несколько просмотров.') : `<div class="bars">${seg.list.slice(0, 4).map(s => bar(s.ru, s.share / (seg.list[0].share || 1), pct(s.share) + '%', 'gold', s.about, true)).join('')}</div>`}</div>
    <div class="block"><h2>Что вас держит</h2><p class="sub">Темы и области с самым высоким интересом</p>
      ${topT.length ? `<div class="bars">${topT.map(s => bar(L(s.key), s.interest, pct(s.interest), '', '×' + s.n)).join('')}</div><div class="tags">${topD.map(s => `<span class="tag">${esc(L(s.key))} · ${pct(s.interest)}</span>`).join('')}</div>` : none('Пока пусто.')}</div>
    <div class="block"><h2>Вы ещё не знаете, но хотите</h2><p class="sub">Открытия — Аргус показал сам, а вы смотрели живее обычного. Гипотезы — ещё не показано, ожидаю высокий интерес.</p>
      ${lat.found.length ? `<div class="tags">${lat.found.map(s => `<span class="tag gold">${esc(L(s.key))} · ${pct(s.interest)}</span>`).join('')}</div>` : none('Открытий пока нет — они появляются, когда разведка попадает в цель.')}
      ${lat.next.length ? `<div class="bars">${lat.next.map(x => bar(x.topic.ru, x.pred, pct(x.pred), '', 'гипотеза')).join('')}</div>` : ''}</div>
    <div class="block"><h2>Кого вам интересно смотреть</h2><p class="sub">Какие люди в кадре удерживают внимание (по занятию, не по внешности)</p>
      ${who.length ? `<div class="bars">${who.map(s => bar(L(s.key), s.interest, pct(s.interest), '', '×' + s.n)).join('')}</div>` : none('Пока мало материалов с людьми.')}</div>
    <div class="block"><h2>Цвет и стиль</h2><p class="sub">Радует — интерес и улыбка выше вашего обычного. Теряем — взгляд уходит.</p>
      ${pal.joy.length ? `<div class="tags">${pal.joy.map(s => `<span class="tag gold">${swatch(s.key)}${esc(FACET[s.key.split(':')[0]])}: ${esc(L(s.key))} · ${signed(s.lift)}</span>`).join('')}</div>` : none(pal.known ? 'Явных любимых цветов пока нет.' : 'Нужно несколько материалов каждого цвета.')}
      ${pal.lose.length ? `<div class="tags">${pal.lose.map(s => `<span class="tag bad">${swatch(s.key)}${esc(FACET[s.key.split(':')[0]])}: ${esc(L(s.key))} · ${signed(s.lift)}</span>`).join('')}</div>` : ''}</div>
    <div class="block"><h2>Где вас теряем</h2><p class="sub">Зоны потери: взгляд уходит, пролистывание, напряжение. Справа — насколько интерес ниже вашего обычного.</p>
      ${lz.length ? `<div class="bars">${lz.map(s => bar(`${FACET[s.key.split(':')[0]]}: ${L(s.key)}`, s.loss * 1.6, signed(s.lift), 'bad', s.away != null ? 'взгляд уходит в ' + pct(s.away) + '% случаев' : '', true)).join('')}</div>` : none('Пока не на чем.')}</div>
    <div class="block"><h2>Привычки просмотра</h2><p class="sub">Копятся между сессиями</p>
      <dl class="kv">
        <dt>Сессий · показов · минут</dt><dd>${h.sessions} · ${h.views} · ${Math.round(h.minutes)}</dd>
        <dt>Обычное время на материал</dt><dd>${sec(h.medianDwell)}</dd>
        <dt>Внимание держится без отрыва</dt><dd>${sec(h.span)}</dd>
        <dt>Решение «не моё» принимается за</dt><dd>${sec(h.decision)}</dd>
        <dt>Темп</dt><dd>${h.pace ? h.pace.toFixed(1).replace('.', ',') + ' в минуту' : '—'} ${h.tempo ? '· ' + { fast: 'быстрый сканер', deep: 'смотрит подолгу', even: 'ровный' }[h.tempo] : ''}</dd>
        <dt>Моргания</dt><dd>${h.blinkPerMin ? Math.round(h.blinkPerMin) + ' в минуту' : '—'}</dd>
        <dt>Лучший формат</dt><dd>${h.formats[0] ? esc(FORMAT[h.formats[0].format]) + ' · ' + pct(h.formats[0].interest) : '—'}</dd>
        <dt>Интерес к концу сессии</dt><dd>${h.fatigue == null ? '—' : h.fatigue < -0.06 ? 'падает (' + signed(h.fatigue) + ')' : h.fatigue > 0.06 ? 'растёт (' + signed(h.fatigue) + ')' : 'держится'}</dd>
      </dl></div>
    <div class="block"><h2>Маркетинговый профиль</h2><p class="sub">Что из этого следует для показа и продажи</p>
      ${p.total < 6 ? none('Соберётся после нескольких просмотров.') : `<dl class="kv">
        <dt>Сегмент</dt><dd>${br.segment.map(s => esc(s.ru)).join(' + ')}</dd>
        <dt>Показывать</dt><dd>${br.show.slice(0, 3).map(s => esc(L(s.key))).join(', ') || '—'}</dd>
        <dt>Формат</dt><dd>${br.creative.format ? esc(FORMAT[br.creative.format]) : '—'}</dd>
        <dt>Цвета креатива</dt><dd>${br.creative.colours.map(s => esc(L(s.key))).join(', ') || '—'}</dd>
        <dt>Люди в кадре</dt><dd>${br.who.length ? esc(L(br.who[0].key)) : '—'}</dd>
        <dt>Настроение</dt><dd>${br.mood.length ? esc(L(br.mood[0].key)) : '—'}</dd>
        <dt>Главное успеть за</dt><dd>${sec(br.creative.hook)}</dd>
        <dt>Не показывать</dt><dd>${br.avoid.slice(0, 3).map(s => esc(L(s.key))).join(', ') || '—'}</dd>
      </dl>${br.offers.length ? `<div class="tags">${br.offers.map(o => `<span class="tag gold">${esc(o.offer)}</span>`).join('')}</div><p class="sub">Предложения — примеры из каталога теста.</p>` : ''}`}</div>
    <div class="block wide"><h2>Ключи и статистика по каждому</h2><p class="sub">Каждый материал несёт набор ключей; по каждому ключу считается своя статистика.</p>
      <div class="filters">${Object.keys(FACET).map(f => `<button class="mini${f === facet ? ' sel' : ''}" data-facet="${f}" type="button">${esc(FACET[f])} · ${p.list(f).length}</button>`).join('')}</div>
      ${rows.length ? `<div class="scroll"><table><thead><tr><th>Ключ</th><th class="r">Показов</th><th class="r">Интерес</th><th class="r">К вашему среднему</th><th class="r">Внимание</th><th class="r">Улыбка</th><th class="r">Уход взгляда</th><th class="r">Пролистал</th><th>Как найдено</th></tr></thead><tbody>
      ${rows.map(s => `<tr><td>${swatch(s.key)}${esc(L(s.key))} <small style="color:var(--mute)">${esc(s.key)}</small></td><td class="r">${s.n}</td><td class="r">${pct(s.interest)}</td><td class="r">${signed(s.lift)}</td><td class="r">${pct(s.attn)}</td><td class="r">${pct(s.smile)}</td><td class="r">${pct(s.away)}</td><td class="r">${pct(s.skip)}</td><td>${esc(HOW[s.how] || '—')}</td></tr>`).join('')}
      </tbody></table></div>` : none('По этой группе ключей пока нет показов.')}</div>
  </div></div>`;
  for (const b of el.querySelectorAll('[data-facet]')) b.addEventListener('click', () => { facet = b.dataset.facet; renderProfile(el, ctx); });
}

/* ───────── Моя страница ───────── */
export function renderPage(el, ctx) {
  const { catalog: cat, profile: p, best } = ctx, plan = ctx.page.plan || B.pagePlan(p, ctx.habits, cat), L = k => cat.label(k);
  if (!plan.ready) { el.innerHTML = `<div class="wrap"><h1>Страница под вас</h1><p class="lead">Сборщик начнёт, когда появятся первые просмотры: посмотрите несколько материалов в ленте.</p></div>`; return; }
  const items = id => best[id] || [];
  const card = (it, tag) => { const u = safeUrl(it.url), img = safeUrl(it.img); return `<${u ? `a href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : 'div'} class="m-card">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<canvas></canvas>'}<div><em>${esc(tag)}</em><b>${esc(it.title)}</b><p>${esc(it.text || '')}</p></div></${u ? 'a' : 'div'}>`; };
  const heroKey = plan.hero.key.split(':')[1], heroIt = items(heroKey)[0];
  const sure = [...items(heroKey).slice(1).map(it => [it, L(plan.hero.key)]), ...plan.sections.flatMap(s => items(s.key.split(':')[1]).slice(0, 2).map(it => [it, L(s.key)]))];
  const fresh = [...plan.found.map(s => [s.key.split(':')[1], 'открытие']), ...plan.next.map(x => [x.topic.id, 'гипотеза'])].map(([id, tag]) => { const it = ctx.page.extra[id]; return it && it !== 'loading' ? [it, cat.topic(id).ru + ' · ' + tag] : null; }).filter(Boolean);
  const offers = [plan.hero, ...plan.sections].map(s => cat.topic(s.key.split(':')[1])).filter(Boolean).flatMap(t => t.offers.slice(0, 1));
  const hue = plan.hue && plan.hue !== 'neutral' ? HUE_DEG[plan.hue] : 174, heroImg = heroIt && safeUrl(heroIt.img);
  el.innerHTML = `<div class="wrap">
  <h1>Страница, собранная под вас</h1>
  <p class="lead">Сборщик пересобирает её, пока идёт лента: темы, порядок, цвета и плотность берутся из профиля. Основано на ${p.total} показах.</p>
  <div class="mine ${plan.tone === 'light' ? 'light' : 'dark'} lay-${plan.layout}" style="--p-h:${hue}">
    <div class="m-meta">Обновлена ${new Date(ctx.page.builtAt || Date.now()).toLocaleTimeString('ru-RU')} · цвета: ${esc([plan.tone && L('tone:' + plan.tone), plan.hue && L('hue:' + plan.hue)].filter(Boolean).join(', ') || 'по умолчанию — данных о цвете мало')} · раскладка: ${{ grid: 'плотная сетка', longread: 'крупные блоки', mixed: 'смешанная' }[plan.layout]}</div>
    <div class="m-hero">${heroImg ? `<img src="${esc(heroImg)}" alt="" referrerpolicy="no-referrer">` : ''}<div><h2>Ваше главное · ${esc(L(plan.hero.key))}</h2><h3>${esc(heroIt ? heroIt.title : L(plan.hero.key))}</h3><p>${esc(heroIt ? heroIt.text : '')}</p></div></div>
    ${sure.length ? `<h2>Вам точно зайдёт</h2><div class="m-grid">${sure.slice(0, 8).map(([it, tag]) => card(it, tag)).join('')}</div>` : ''}
    ${plan.found.length || plan.next.length ? `<h2>Вы ещё не знаете, но посмотрите</h2>${fresh.length ? `<div class="m-grid">${fresh.map(([it, tag]) => card(it, tag)).join('')}</div>` : `<p class="m-meta">Подбираю материалы: ${esc([...plan.found.map(s => L(s.key)), ...plan.next.map(x => x.topic.ru)].join(', '))}…</p>`}` : ''}
    ${offers.length ? `<h2>Подобрано под вас</h2><div class="m-offers">${offers.map(o => `<span class="m-offer">${esc(o)}</span>`).join('')}</div><p class="m-meta">Демо-предложения: так выглядела бы товарная полка для этого зрителя.</p>` : ''}
    <h2>Почему страница такая</h2><ul class="m-why">${plan.why.map(w => `<li>${esc(w)}</li>`).join('')}${plan.avoid.length ? `<li>Убрано со страницы: ${esc(plan.avoid.map(s => L(s.key)).join(', '))} — здесь вас теряем.</li>` : ''}</ul>
  </div></div>`;
}

/* ───────── Расчёт ───────── */
const calc = { visitors: 10000, baseCR: 2, aov: 1500, adClicks: 5000, preset: 'base', ...Object.fromEntries(Object.entries(B.UPLIFT_PRESETS.base).filter(([k]) => k !== 'ru').map(([k, v]) => [k, v * 100])) };
const FIELDS = [['visitors', 'Посетителей в месяц'], ['baseCR', 'Конверсия в покупку сейчас, %'], ['aov', 'Средний чек'], ['adClicks', 'Переходов с рекламы в месяц'],
  ['optIn', 'Разрешат камеру, % посетителей'], ['liftCam', 'Рост конверсии у тех, кто с камерой, %'], ['liftBehav', 'Рост конверсии у остальных (поведение без камеры), %'],
  ['engCam', 'Рост вовлечения с камерой, %'], ['engBehav', 'Рост вовлечения без камеры, %'], ['ctrLift', 'Рост отклика на рекламу, %']];
export function renderCalc(el, ctx) {
  const j = ctx.journal, m = a => (a.length ? a.reduce((x, y) => x + y.interest, 0) / a.length : null);
  const mine = j.filter(x => x.how !== 'explore'), rnd = j.filter(x => x.how === 'explore'), a = m(mine), b = m(rnd);
  el.innerHTML = `<div class="wrap">
  <h1>Сколько может добавить Argus</h1>
  <p class="lead">Это модель, а не обещание. Argus работает в два слоя: поведение (время, пролистывание, выбор) читается у всех; камера добавляет точность только у тех, кто её разрешил. Итог почти целиком зависит от двух чисел — сколько людей разрешат камеру и насколько точнее с ней подбор. Оба числа узнаются только тестом на живых посетителях.</p>
  <div class="block"><h2>Допущения</h2>
    <div class="filters">${Object.entries(B.UPLIFT_PRESETS).map(([k, v]) => `<button class="mini${calc.preset === k ? ' sel' : ''}" data-preset="${k}" type="button">${v.ru}</button>`).join('')}</div>
    <div class="form">${FIELDS.map(([k, n]) => `<label for="calc-${k}">${n}<input id="calc-${k}" data-k="${k}" type="number" min="0" step="any" inputmode="decimal" value="${calc[k]}"></label>`).join('')}</div></div>
  <div class="block"><h2>Результат</h2><div class="out" id="calc-out"></div><p class="note" id="calc-note"></p></div>
  <div class="block"><h2>Замер на вас</h2>
    ${a != null && b != null && mine.length >= 5 && rnd.length >= 5 ? `<div class="out"><div><span>Подобрано Аргусом</span><div class="big-num">${pct(a)}<small>интерес · ${mine.length} показов</small></div></div><div><span>Случайная разведка</span><div class="big-num">${pct(b)}<small>интерес · ${rnd.length} показов</small></div></div><div><span>Разница</span><div class="big-num">${signed(a / b - 1)}</div></div></div><p class="note">Это прирост интереса у одного человека в этом тесте — не прирост продаж. Он показывает, работает ли подбор по лицу и взгляду вообще.</p>` : `<p class="empty">Появится, когда в ленте наберётся хотя бы по 5 показов «подобрано Аргусом» и «случайная разведка» (сейчас ${mine.length} и ${rnd.length}).</p>`}</div>
  <div class="block"><h2>Откуда числа в пресетах</h2>
    <p class="note warn">Проценты в пресетах — допущения. Диапазон роста конверсии взят из общеотраслевого ориентира по персонализации (McKinsey, 2021: чаще всего 10–15% роста выручки, по компаниям от 5 до 25%), а не из замеров Argus. Доля людей, которые разрешат камеру сайту, публично надёжно не измерена — в пресетах стоят осторожные 3, 10 и 25%.</p>
    <p class="note">Охват сам по себе Argus не увеличивает: число людей, увидевших рекламу, задаёт бюджет. Меняется отклик — доля тех, кто перешёл и досмотрел, — поэтому вместо охвата здесь считаются переходы при том же бюджете.</p>
    <p class="note">В ЕС распознавание эмоций по лицу подпадает под AI Act (обязательное информирование, запрет манипулятивных приёмов), а данные лица — под GDPR: посетителям нужен явный экран согласия. Без него этот слой включать нельзя.</p></div>
  </div>`;
  const out = () => {
    const f = k => Math.max(0, Number(calc[k]) || 0), r = B.uplift({ visitors: f('visitors'), baseCR: f('baseCR') / 100, aov: f('aov'), adClicks: f('adClicks'), optIn: Math.min(1, f('optIn') / 100), liftCam: f('liftCam') / 100, liftBehav: f('liftBehav') / 100, engCam: f('engCam') / 100, engBehav: f('engBehav') / 100, ctrLift: f('ctrLift') / 100 });
    el.querySelector('#calc-out').innerHTML = `<div><span>Продажи</span><div class="big-num">${signed(r.salesLift)}</div><span>заказов ${num(r.orders0)} → ${num(r.orders1)} (+${num(r.extraOrders)})</span></div>
      <div><span>Доп. выручка в месяц</span><div class="big-num">+${num(r.extraRevenue)}</div><span>в единицах среднего чека</span></div>
      <div><span>Вовлечение</span><div class="big-num">${signed(r.engagementLift)}</div><span>глубина и время просмотра</span></div>
      <div><span>Переходы с рекламы</span><div class="big-num">${signed(r.clicksLift)}</div><span>+${num(r.extraClicks)} при том же бюджете</span></div>`;
    const beh = (1 - Math.min(1, f('optIn') / 100)) * f('liftBehav') / 100, cam = Math.min(1, f('optIn') / 100) * f('liftCam') / 100;
    el.querySelector('#calc-note').textContent = `Из ${signed(r.salesLift)} продаж: ${signed(beh)} дают посетители без камеры (их ${Math.round(100 - Math.min(100, f('optIn')))}%), ${signed(cam)} — посетители с камерой. Сама камера поверх поведения добавляет ${signed(r.camPart)}.` + (r.optInForOnePct != null ? ` Чтобы камера добавила ещё 1% продаж, её должны разрешить ${Math.round(r.optInForOnePct * 100)}% посетителей.` : '');
    for (const bt of el.querySelectorAll('[data-preset]')) bt.classList.toggle('sel', bt.dataset.preset === calc.preset);
  };
  for (const i of el.querySelectorAll('input[data-k]')) i.addEventListener('input', () => { calc[i.dataset.k] = i.value; calc.preset = null; out(); });
  for (const bt of el.querySelectorAll('[data-preset]')) bt.addEventListener('click', () => { calc.preset = bt.dataset.preset; for (const [k, v] of Object.entries(B.UPLIFT_PRESETS[calc.preset])) if (k !== 'ru') { calc[k] = +(v * 100).toFixed(2); const inp = el.querySelector(`#calc-${k}`); if (inp) inp.value = calc[k]; } out(); });
  out();
}

/* ───────── Данные ───────── */
export function exportData(ctx) {
  const { profile: p, habits, catalog: cat, scorer } = ctx;
  return { tool: 'Argus GMM', exportedAt: new Date().toISOString(), views: p.total, averageInterest: +p.overall().toFixed(3), segments: B.segments(p, cat).list.map(s => ({ id: s.id, name: s.ru, share: +s.share.toFixed(3) })),
    keys: Object.keys(p.keys).map(k => { const s = p.stat(k), r = v => (v == null ? null : +v.toFixed(3)); return { key: k, name: cat.label(k), views: s.n, interest: r(s.interest), lift: r(s.lift), attention: r(s.attn), smile: r(s.smile), lookAway: r(s.away), skipped: r(s.skip), foundBy: s.how }; }),
    habits: habits.summary(), reading: { weights: scorer.w, corrections: scorer.labels, accuracy: scorer.accuracy() }, journal: ctx.journal, triggers: ctx.triggers };
}
export function renderData(el, ctx) {
  const { profile: p, habits, journal: j, triggers: tr, settings: st, catalog: cat } = ctx, h = habits.summary(), held = tr.filter(t => t.held === true).length, judged = tr.filter(t => t.held != null).length;
  const time = t => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  el.innerHTML = `<div class="wrap">
  <h1>Данные</h1>
  <p class="lead">Всё, что Аргус знает о вас, лежит в памяти браузера на этом устройстве: числа по ключам, привычки, журнал показов. Видео и снимки лица не сохраняются вообще. Никуда не отправляется.</p>
  <div class="grid">
    <div class="block"><h2>Накоплено</h2><dl class="kv"><dt>Показов засчитано</dt><dd>${p.total}</dd><dt>Ключей со статистикой</dt><dd>${Object.keys(p.keys).length}</dd><dt>Сессий</dt><dd>${h.sessions}</dd><dt>Минут просмотра</dt><dd>${Math.round(h.minutes)}</dd><dt>Триггеров сработало</dt><dd>${tr.length}</dd><dt>Удержали внимание после показа</dt><dd>${judged ? held + ' из ' + judged : '—'}</dd><dt>Тем в каталоге · областей</dt><dd>${cat.topics.length} · ${cat.domains.length}</dd></dl></div>
    <div class="block"><h2>Настройки</h2>
      ${[['auto', 'Листать самому, когда интерес упал'], ['showCam', 'Показывать окно камеры'], ['showGaze', 'Показывать точку взгляда']].map(([k, n]) => `<label style="display:flex;gap:9px;align-items:center"><input type="checkbox" id="set-${k}" data-set="${k}" ${st[k] ? 'checked' : ''}> ${n}</label>`).join('')}</div>
    <div class="block"><h2>Выгрузка и удаление</h2><div class="row"><button class="primary" id="data-export" type="button">Скачать всё (JSON)</button><button class="ghost" id="data-copy" type="button">Скопировать</button><button class="ghost" id="data-erase" type="button">Стереть всё</button></div><p class="sub" id="data-msg"></p></div>
    <div class="block wide"><h2>Триггеры</h2>${tr.length ? `<div class="scroll"><table><thead><tr><th>Время</th><th>Повод</th><th>Тема</th><th>Что показано</th><th>Внимание после</th></tr></thead><tbody>${tr.slice(0, 30).map(t => `<tr><td>${time(t.t)}</td><td>${t.kind === 'gaze' ? 'взгляд задержался' : 'интерес выше порога'}</td><td>${esc(cat.label('topic:' + t.topic))}</td><td>${esc(t.offer)}</td><td>${t.held == null ? '—' : t.held ? 'удержано' : 'ушло'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Триггеров пока не было.</p>'}</div>
    <div class="block wide"><h2>Журнал показов</h2>${j.length ? `<div class="scroll"><table><thead><tr><th>Время</th><th>Материал</th><th>Формат</th><th>Почему показан</th><th class="r">Интерес</th><th class="r">Внимание</th><th class="r">Улыбка</th><th class="r">Секунд</th><th>Чем кончилось</th><th class="r">Ключей</th></tr></thead><tbody>${j.slice(0, 80).map(x => `<tr><td>${time(x.t)}</td><td class="t">${esc(x.title)}</td><td>${esc(FORMAT[x.format])}</td><td>${esc(HOW[x.how] || x.how)}</td><td class="r">${pct(x.interest)}</td><td class="r">${pct(x.attn)}</td><td class="r">${pct(x.smile)}</td><td class="r">${String(x.dur).replace('.', ',')}</td><td>${esc(END[x.end] || x.end)}</td><td class="r">${x.keys.length}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Журнал пуст.</p>'}</div>
  </div></div>`;
  const msg = t => (el.querySelector('#data-msg').textContent = t), json = () => JSON.stringify(exportData(ctx), null, 1);
  for (const c of el.querySelectorAll('[data-set]')) c.addEventListener('change', () => { st[c.dataset.set] = c.checked; ctx.save(); });
  el.querySelector('#data-export').addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' })); a.download = 'argus-gmm-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); msg('Файл сохранён.'); });
  el.querySelector('#data-copy').addEventListener('click', () => navigator.clipboard.writeText(json()).then(() => msg('Скопировано.'), () => msg('Браузер не дал скопировать — скачайте файл.')));
  const er = el.querySelector('#data-erase'); er.addEventListener('click', () => { if (er.dataset.sure) return ctx.erase(); er.dataset.sure = 1; er.textContent = 'Точно стереть? Нажмите ещё раз'; msg('Профиль, привычки и журнал будут удалены без возврата.'); });
}
