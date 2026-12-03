/* Argus GMM — the documents: profile, the personal page, the calculator, the data. Everything is drawn from the numbers in ctx
   (profile, habits, journal); text that came from outside (titles, descriptions) goes through esc().
   Every block has two faces: what is known, and an honest «не различаю» when the signal is not there. */
import { FACET, HUE_DEG, FORMAT } from './catalog.js';
import * as B from './brain.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = v => (v == null || Number.isNaN(v) ? '—' : String(Math.round(v * 100)));
const sec = v => (v == null ? '—' : v.toFixed(1).replace('.', ',') + ' с');
const num = v => Math.round(v).toLocaleString('ru-RU');
/* a change in percent (calculator) and a difference in points of interest out of 100 (profile) are different things */
const signed = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1).replace('.', ',') + '%';
const pts = v => (v >= 0 ? '+' : '−') + Math.round(Math.abs(v * 100)) + ' п.';
const safeUrl = u => (typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.(wikimedia|wikipedia)\.org\//.test(u) ? u : '');
const bar = (name, v, right, cls = '', sub = '', below = false) => `<div class="bar ${cls}"><span>${esc(name)}${sub ? ` <small${below ? ' class="blk"' : ''}>${esc(sub)}</small>` : ''}</span><div class="track"><i style="width:${Math.round(B.clamp(v) * 100)}%"></i></div><b>${esc(right)}</b></div>`;
const swatch = key => { const [f, v] = key.split(':'); const c = f === 'hue' ? (v === 'neutral' ? '#8a8f96' : `hsl(${HUE_DEG[v]} 72% 52%)`) : f === 'tone' ? { dark: '#1d2228', mid: '#7b828a', light: '#e6e9ec' }[v] : f === 'temp' ? { warm: '#e08a3c', cool: '#3c8de0', neutral: '#8a8f96' }[v] : f === 'sat' ? (v === 'vivid' ? '#17c964' : '#8fa39a') : null; return c ? `<i class="sw" style="background:${c}"></i>` : ''; };
const HOW = { exploit: 'по профилю', explore: 'разведка', probe: 'гипотеза', random: 'случайно (контроль)', gaze: 'взгляд', tap: 'выбор', back: 'возврат свайпом', again: 'повтор при листании' };
const END = { max: 'досмотрел', away: 'отвёл взгляд', bored: 'интерес упал', skip: 'пролистал', teaser: 'переключился', time: 'время вышло', broken: 'не загрузилось' };
const none = t => `<p class="empty">${t}</p>`;
/* the signs of the face and head: names for a column, strength 0..100 (leaning is signed: towards the screen or away from it) */
const SIGNS = ['smile', ...B.XF], cap1 = s => s.charAt(0).toUpperCase() + s.slice(1), sgn = v => (v == null || Number.isNaN(v) ? '—' : (v < -0.005 ? '−' : '') + Math.round(Math.abs(v) * 100));
const wgt = v => (v > 0.005 ? '+' : v < -0.005 ? '−' : '') + Math.abs(v).toFixed(2).replace('.', ',');
const EVENT = new Set(['nod', 'shake', 'yawn']); // these happen or not: their name is enough
/* what the face did on one showing, in a line: the strongest signs */
const faceLine = f => (!f ? '—' : Object.entries(f).filter(([k, v]) => B.FACE_RU[k] && Math.abs(v) >= 0.1).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([k, v]) => (EVENT.has(k) ? B.FACE_RU[k] : k === 'lean' ? (v > 0 ? 'ближе к экрану' : 'дальше от экрана') : `${B.FACE_RU[k]} ${Math.round(v * 100)}`)).join(' · ') || 'спокойное лицо');

/* ───────── Профиль: how the face of this viewer answers ───────── */
function faceBlock(ctx) {
  const fp = B.facePortrait(ctx.journal), tw = B.tuned(ctx.scorer), sc = ctx.scorer;
  const head = `<h2>Как отвечает ваше лицо</h2><p class="sub">Что делали лицо и голова на показах, которые вы досмотрели, и на тех, с которых ушли в начале. Сила признака — от 0 до 100. Это признаки реакции, а не чтение мыслей: что каждый из них значит именно у вас, Аргус узнаёт из вашего же поведения. Уши не читаются (мимики у них нет, вместо них — голова), щёки сами не читаются — только «улыбка до глаз» (при улыбке сужаются глаза), нос читается по точкам лица — слабее губ, только заметно сморщенный; опущенные уголки губ почти не читаются; плач от улыбки и страх от удивления отличаются не всегда; характер по форме лица не определяется.</p>`;
  if (!fp.seen) return head + none('Показов с камерой ещё не было: мимика не читалась.');
  /* in words: what is stronger on the showings watched to the end, and what on the ones left. Leaning is signed: «closer» on one side or «further» on the other */
  const up = [], down = [];
  for (const r of fp.rows.filter(x => Math.abs(x.diff) >= 0.05)) {
    if (r.key !== 'lean') (r.diff > 0 ? up : down).push(r.ru);
    else { if (r.stay >= 0.05) up.push('ближе к экрану'); else if (r.stay <= -0.05) up.push('дальше от экрана'); if (r.left >= 0.05) down.push('ближе к экрану'); else if (r.left <= -0.05) down.push('дальше от экрана'); }
  }
  const cmp = fp.ready
    ? `<p class="say" id="face-say">${up.length || down.length ? [up.length ? `Когда вы досматриваете, заметнее: ${esc(up.join(', '))}.` : '', down.length ? `Когда уходите в начале: ${esc(down.join(', '))}.` : ''].filter(Boolean).join(' ') : 'Заметной разницы между досмотренными и брошенными показами на лице нет.'}</p>
      <p class="sub" id="face-n">Досмотрено показов: ${fp.stayed} · брошено в начале: ${fp.left}. У «ближе к экрану» минус значит «дальше».</p>
      <table class="tight" id="face-table"><thead><tr><th>Признак</th><th class="r">Досмотр</th><th class="r">Уход</th><th class="r">Разница</th></tr></thead><tbody>${fp.rows.map(r => `<tr data-k="${r.key}"><td>${esc(cap1(r.ru))}</td><td class="r">${sgn(r.stay)}</td><td class="r">${sgn(r.left)}</td><td class="r">${pts(r.diff)}</td></tr>`).join('')}</tbody></table>`
    : `${none(`Сравнивать рано: нужно не меньше пяти досмотренных и пяти брошенных в начале показов с камерой (сейчас ${fp.stayed} и ${fp.left}). Пока — что лицо делало в среднем на ${B.plural(fp.seen, 'показе', 'показах', 'показах')}:`)}<div class="tags" id="face-all">${fp.rows.filter(r => Math.abs(r.all) >= 0.03).sort((a, b) => Math.abs(b.all) - Math.abs(a.all)).map(r => `<span class="tag">${esc(r.key === 'lean' && r.all < 0 ? 'дальше от экрана' : r.ru)} · ${Math.round(Math.abs(r.all) * 100)}</span>`).join('') || '<span class="tag">спокойное лицо</span>'}</div>`;
  const learnt = sc.lessons + sc.labels;
  const tune = `<h3 class="form-h">Что Аргус подстроил под вас</h3><p class="sub">Вес признака — насколько он в полную силу сдвигает оценку интереса: плюс — вверх, минус — вниз. У всех веса сначала одинаковые; дальше они сдвигаются по тому, что делало ваше лицо перед досмотром и перед уходом${sc.labels ? ', и по вашим поправкам «верно / мимо»' : ''}.</p>
    ${tw.length ? `<table class="tight" id="face-weights"><thead><tr><th>Признак</th><th class="r">Сначала</th><th class="r">У вас</th><th>Чаще идёт</th></tr></thead><tbody>${tw.map(r => `<tr data-k="${r.key}"><td>${esc(cap1(r.ru))}</td><td class="r">${wgt(r.prior)}</td><td class="r">${wgt(r.w)}</td><td>${r.diff > 0 ? 'с досмотром' : 'с уходом'}</td></tr>`).join('')}</tbody></table>` : none(learnt ? `Заметных сдвигов пока нет (уроков: ${learnt}).` : 'Пока ничего: веса начальные. Аргус учится, когда вы досматриваете ролик до конца или уходите с него в начале.')}`;
  return `${head}<div class="duo"><div>${cmp}</div><div>${tune}</div></div>`;
}

/* ───────── Профиль ───────── */
let facet = 'topic', cols = 'watch';
export function renderProfile(el, ctx) {
  const { profile: p, habits, catalog: cat, scorer } = ctx, L = k => cat.label(k), full = k => `${FACET[k.split(':')[0]]}: ${L(k)}`;
  const sg = B.signal(p), seg = B.segments(p, cat), lat = B.latent(p, cat, 5), pal = B.palette(p), lz = B.lossZones(p, 6), h = habits.summary(), br = B.brief(p, habits, cat), buy = B.buying(ctx.triggers, cat);
  const topT = B.liked(p, 'topic', 7), topD = B.liked(p, 'domain', 5, 2), who = B.liked(p, 'who', 6, 2), best = B.topKeys(p, 'topic', 1)[0];
  const conf = seg.confidence < 0.25 ? 'низкая' : seg.confidence < 0.6 ? 'средняя' : 'высокая';
  const rows = p.list(facet).sort((a, b) => b.n - a.n || b.interest - a.interest);
  const acc = scorer.accuracy(), o = Math.round(p.overall() * 100);
  const quiet = sg.ok ? '' : `<p class="note warn">${esc(sg.text)}</p>`;
  el.innerHTML = `<div class="wrap">
  <h1>Профиль зрителя</h1>
  <p class="lead">Собран по ${B.plural(p.total, 'засчитанному показу', 'засчитанным показам', 'засчитанным показам')} из того, как вы смотрели: ${ctx.journal.some(x => x.attn != null) ? 'внимание, взгляд, мимика и сколько материала досмотрено' + (ctx.journal.some(x => x.attn == null) ? ' (а в показах без камеры — время и нажатия)' : '') : 'сколько материала досмотрено и что вы нажимали (камера была выключена)'}. Лайков и анкет здесь нет. Интерес — число от 0 до 100; ваш обычный уровень сейчас ${o}. «п.» — пункты этой шкалы.${scorer.lessons ? ` Аргус подстроил чтение вашей мимики по ${B.plural(scorer.lessons, 'вашему действию', 'вашим действиям', 'вашим действиям')}: что делало лицо перед тем, как вы досматривали или уходили.` : ''}${acc != null ? ` По вашим поправкам он читает вас верно в ${pct(acc)}% случаев (${B.plural(scorer.labels, 'ответ', 'ответа', 'ответов')}).` : ''}</p>
  ${quiet}
  <div class="grid">
    <div class="block"><h2>Кто вы как аудитория</h2><p class="sub">Сегменты по интересам${seg.flat ? '' : ` · уверенность ${conf}`} · показано областей: ${seg.seenDomains} из ${cat.domains.length}</p>
      ${seg.flat ? none(esc(seg.why || 'Пока не различаю.')) : `<div class="bars">${seg.list.slice(0, 4).map(s => bar(s.ru, s.share / (seg.list[0].share || 1), pct(s.share) + '%', 'gold', s.about, true)).join('')}</div>`}</div>
    <div class="block"><h2>Что вас держит</h2><p class="sub">Темы и области, где интерес заметно выше вашего обычного (${o})</p>
      ${topT.length ? `<div class="bars">${topT.map(s => bar(L(s.key), s.interest, pct(s.interest), '', '×' + s.n)).join('')}</div>${topD.length ? `<div class="tags">${topD.map(s => `<span class="tag">${esc(L(s.key))} · ${pct(s.interest)}</span>`).join('')}</div>` : ''}` : none(p.total ? `Ничего не выделяется${best ? `: самый высокий интерес — ${pct(best.interest)} («${esc(L(best.key))}») при обычном ${o}` : ''}.` : 'Пока пусто.')}</div>
    <div class="block"><h2>Вы ещё не знаете, но хотите</h2><p class="sub">Открытия — тема вне ваших любимых областей, которую Аргус показал сам, а вы смотрели заметно живее обычного. Гипотезы — ещё не показано, ожидаю интерес выше обычного.</p>
      ${lat.found.length ? `<div class="tags">${lat.found.map(s => `<span class="tag gold">${esc(L(s.key))} · ${pct(s.interest)}</span>`).join('')}</div>` : none(sg.ok ? 'Открытий пока нет — они появляются, когда разведка попадает в цель вне уже известных вкусов.' : 'Нет сигнала — нет и открытий.')}
      ${lat.next.length ? `<div class="bars">${lat.next.map(x => bar(x.topic.ru, x.pred, pct(x.pred), '', 'гипотеза · ' + cat.domain(x.topic.domain).ru, true)).join('')}</div>` : ''}</div>
    <div class="block"><h2>Кого вам интересно смотреть</h2><p class="sub">Какие люди удерживают внимание — по занятию, не по внешности${p.get('people:yes') || p.get('people:no') ? '. «Лицо в кадре» определяется по самой картинке.' : ''}</p>
      ${who.length ? `<div class="bars">${who.map(s => bar(L(s.key), s.interest, pct(s.interest), '', '×' + s.n)).join('')}</div>` : none(sg.ok ? 'Ни один тип людей пока не выделяется.' : 'Нет сигнала.')}
      ${['people:yes', 'people:no'].every(k => (p.get(k) || {}).n >= 3) ? `<div class="tags">${['people:yes', 'people:no'].map(k => p.stat(k)).map(s => `<span class="tag${s.sig && s.lift > 0 ? ' gold' : ''}">${esc(L(s.key))}: интерес ${pct(s.interest)} · ×${s.n}</span>`).join('')}</div>` : ''}</div>
    <div class="block"><h2>Цвет и стиль</h2><p class="sub">Только надёжные отличия: не меньше трёх показов и разница заметно больше шума. Влияние темы из оценки цвета вычтено.</p>
      ${pal.joy.length ? `<div class="tags">${pal.joy.map(s => `<span class="tag gold">${swatch(s.key)}${esc(full(s.key))} · ${pts(s.lift)}</span>`).join('')}</div>` : none(pal.tested ? `Надёжной разницы нет: проверено ${B.plural(pal.tested, 'цвет и стиль', 'цвета и стиля', 'цветов и стилей')}, ни на один вы не реагируете заметно лучше.` : 'Нужно хотя бы по три показа каждого цвета.')}
      ${pal.lose.length ? `<div class="tags">${pal.lose.map(s => `<span class="tag bad">${swatch(s.key)}${esc(full(s.key))} · ${pts(s.lift)}</span>`).join('')}</div>` : ''}</div>
    <div class="block"><h2>Где вас теряем</h2><p class="sub">Зоны потери: надёжно ниже вашего обычного. Справа — на сколько пунктов.</p>
      ${lz.length ? `<div class="bars">${lz.map(s => bar(full(s.key), s.loss * 1.6, pts(s.lift), 'bad', s.away != null ? `не досмотрено: ${pct(s.cut)}% показов` : `не досмотрено: ${pct(s.cut)}%`, true)).join('')}</div>` : none(!sg.ok ? (sg.why === 'flat' && p.overall() < 0.3 ? `Теряем везде одинаково: средний интерес ${o} из 100. Отдельной зоны потери нет.` : 'Нет сигнала.') : 'Надёжной зоны потери пока нет.')}</div>
    <div class="block"><h2>Что вы готовы купить</h2><p class="sub">Не «интересно», а что вы сделали, когда вам показали товар: посмотрели на него, остались, нажали «Хочу такое»</p>
      ${buy.length ? `<div class="scroll"><table><thead><tr><th>Область</th><th class="r">Показано</th><th class="r">Взгляд на товар</th><th class="r">Остались</th><th class="r">«Хочу»</th></tr></thead><tbody>${buy.slice(0, 6).map(d => `<tr><td>${esc(cat.domain(d.domain).ru)}</td><td class="r">${d.shown}</td><td class="r">${d.looked}</td><td class="r">${d.held}</td><td class="r">${d.tapped}</td></tr>`).join('')}</tbody></table></div>` : none('Предложений вам ещё не показывали: они появляются по триггеру.')}</div>
    <div class="block"><h2>Привычки просмотра</h2><p class="sub">Копятся между сессиями</p>
      <dl class="kv">
        <dt>Сессий · показов · минут</dt><dd>${h.sessions} · ${h.views} · ${Math.round(h.minutes)}</dd>
        <dt>Обычное время на материал</dt><dd>${sec(h.medianDwell)}</dd>
        <dt>Внимание держится без отрыва</dt><dd>${sec(h.span)}</dd>
        <dt>«Не моё» вы решаете за</dt><dd>${sec(h.decision)}</dd>
        <dt>Темп</dt><dd>${h.pace ? h.pace.toFixed(1).replace('.', ',') + ' в минуту' : '—'} ${h.tempo ? '· ' + { fast: 'быстрый сканер', deep: 'смотрит подолгу', even: 'ровный' }[h.tempo] : ''}</dd>
        <dt>Моргания</dt><dd>${h.blinkPerMin ? Math.round(h.blinkPerMin) + ' в минуту' : '—'}</dd>
        <dt>Формат, который держит лучше</dt><dd>${h.bestFormat ? esc(FORMAT[h.bestFormat.format]) + ' · ' + pct(h.bestFormat.interest) : h.formats.length >= 2 ? 'разницы нет' : '—'}</dd>
        <dt>Интерес к концу сессии</dt><dd>${h.fatigue == null ? '—' : h.fatigue < -0.06 ? 'падает (' + pts(h.fatigue) + ')' : h.fatigue > 0.06 ? 'растёт (' + pts(h.fatigue) + ')' : 'держится'}</dd>
      </dl></div>
    <div class="block"><h2>Маркетинговый профиль</h2><p class="sub">Что из этого следует для показа и продажи</p>
      ${!br.ok ? none(esc(br.why)) : `<dl class="kv stack">
        <dt>Сегмент</dt><dd>${br.segment.map(s => esc(s.ru)).join(' + ') || 'не различаю'}</dd>
        <dt>Показывать</dt><dd>${br.show.slice(0, 3).map(s => esc(L(s.key))).join(', ')}</dd>
        <dt>Формат</dt><dd>${br.creative.format ? esc(FORMAT[br.creative.format]) : 'разницы между форматами нет'}</dd>
        <dt>Цвета креатива</dt><dd>${br.creative.colours.map(s => esc(L(s.key))).join(', ') || 'надёжных предпочтений нет'}</dd>
        <dt>Люди в кадре</dt><dd>${br.who.length ? esc(L(br.who[0].key)) : 'не выделяются'}</dd>
        <dt>Настроение</dt><dd>${br.mood.length ? esc(L(br.mood[0].key)) : 'не выделяется'}</dd>
        <dt>Главное успеть показать за</dt><dd>${br.creative.hook != null ? sec(br.creative.hook) + ' — за столько зритель решает «не моё»' : 'ещё не измерено'}</dd>
        <dt>Не показывать</dt><dd>${br.avoid.slice(0, 3).map(s => esc(L(s.key))).join(', ') || 'надёжных зон потери нет'}</dd>
      </dl>${br.offers.length ? `<div class="tags">${br.offers.map(o => `<span class="tag gold">${esc(o.offer)}</span>`).join('')}</div><p class="sub">Предложения — примеры из каталога теста, не настоящие товары.</p>` : ''}`}</div>
    <div class="block wide" id="face-block">${faceBlock(ctx)}</div>
    <div class="block wide"><h2>Ключи и статистика по каждому</h2><p class="sub">Каждый материал несёт набор ключей; по каждому ключу считается своя статистика. «К обычному» — разница с вашим средним, в пунктах; «надёжно» — отличие больше шума; «недовольство» — самый сильный из отрицательных признаков лица. «Лицо и голова» — средняя сила каждого признака на показах с этим ключом.</p>
      <div class="filters">${Object.keys(FACET).map(f => `<button class="mini${f === facet ? ' sel' : ''}" data-facet="${f}" type="button">${esc(FACET[f])} · ${p.list(f).length}</button>`).join('')}</div>
      <div class="filters"><span class="sub">Столбцы:</span>${[['watch', 'Просмотр'], ['face', 'Лицо и голова']].map(([k, n]) => `<button class="mini${k === cols ? ' sel' : ''}" data-cols="${k}" type="button">${n}</button>`).join('')}</div>
      ${!rows.length ? none('По этой группе ключей пока нет показов.' + (facet === 'people' ? ' «Лицо в кадре» читается с картинок только при включённой камере.' : '')) : cols === 'face' ? `<div class="scroll"><table id="keys-face"><thead><tr><th>Ключ</th><th class="r">Показов</th><th class="r">Интерес</th>${SIGNS.map(k => `<th class="r">${esc(cap1(B.FACE_RU[k]))}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(s => `<tr><td>${swatch(s.key)}${esc(L(s.key))} <small class="code">${esc(s.key)}</small></td><td class="r">${s.n}</td><td class="r">${pct(s.interest)}</td>${SIGNS.map(k => `<td class="r">${sgn(k === 'smile' ? s.smile : s.face && s.face[k])}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>` : `<div class="scroll"><table><thead><tr><th>Ключ</th><th class="r">Показов</th><th class="r">Интерес</th><th class="r">К обычному</th><th>Надёжно</th><th class="r">Внимание</th><th class="r">Радость</th><th class="r">Недовольство</th><th class="r">Отвлёкся</th><th class="r">Не досмотрел</th><th>Как найдено</th></tr></thead><tbody>
      ${rows.map(s => `<tr><td>${swatch(s.key)}${esc(L(s.key))} <small class="code">${esc(s.key)}</small></td><td class="r">${s.n}</td><td class="r">${pct(s.interest)}</td><td class="r">${pts(s.lift)}</td><td>${s.sig ? 'да' : '—'}</td><td class="r">${pct(s.attn)}</td><td class="r">${pct(s.smile)}</td><td class="r">${pct(s.neg)}</td><td class="r">${pct(s.away)}</td><td class="r">${pct(s.cut)}</td><td>${esc(HOW[s.how] || '—')}</td></tr>`).join('')}
      </tbody></table></div>`}</div>
  </div></div>`;
  for (const b of el.querySelectorAll('[data-facet]')) b.addEventListener('click', () => { facet = b.dataset.facet; renderProfile(el, ctx); });
  for (const b of el.querySelectorAll('[data-cols]')) b.addEventListener('click', () => { cols = b.dataset.cols; renderProfile(el, ctx); });
}

/* ───────── Моя страница ───────── */
export function renderPage(el, ctx) {
  const { catalog: cat, profile: p, best } = ctx, plan = ctx.page.plan || B.pagePlan(p, ctx.habits, cat), L = k => cat.label(k);
  if (!plan.ready) { el.innerHTML = `<div class="wrap"><h1>Страница под вас</h1><p class="lead">Сборщик собирает страницу только из того, что вас действительно держит.</p><div class="block">${none(esc(plan.why || 'Посмотрите несколько материалов в ленте.'))}</div></div>`; return; }
  const items = id => best[id] || [];
  /* (a material that has no picture — an article of text — is a card of text: no empty frame in the picture's place, as in the main block) */
  const card = (it, tag) => { const u = safeUrl(it.url), img = safeUrl(it.img); return `<${u ? `a href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : 'div'} class="m-card">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<div><em>${esc(tag)}</em><b>${esc(it.sub || it.title)}</b><p>${esc(it.text || '')}</p></div></${u ? 'a' : 'div'}>`; };
  const heroKey = plan.hero.key.split(':')[1], heroIt = items(heroKey)[0];
  const sure = [...items(heroKey).slice(1).map(it => [it, L(plan.hero.key)]), ...plan.sections.flatMap(s => items(s.key.split(':')[1]).slice(0, 2).map(it => [it, L(s.key)]))];
  const fresh = [...plan.found.map(s => [s.key.split(':')[1], 'открытие']), ...plan.next.map(x => [x.topic.id, 'гипотеза'])].map(([id, tag]) => { const it = ctx.page.extra[id]; return it && it !== 'loading' ? [it, cat.topic(id).ru + ' · ' + tag] : null; }).filter(Boolean);
  const offers = [plan.hero, ...plan.sections].map(s => cat.topic(s.key.split(':')[1])).filter(Boolean).flatMap(t => t.offers.slice(0, 1));
  const hue = plan.hue && plan.hue !== 'neutral' ? HUE_DEG[plan.hue] : 174, heroImg = heroIt && safeUrl(heroIt.img);
  el.innerHTML = `<div class="wrap">
  <h1>Страница, собранная под вас</h1>
  <p class="lead">Сборщик пересобирает её, пока идёт лента: темы, порядок, цвета и плотность берутся из профиля. Основано на ${B.plural(p.total, 'показе', 'показах', 'показах')}.</p>
  <div class="mine ${plan.tone === 'light' ? 'light' : 'dark'} lay-${plan.layout}" style="--p-h:${hue}">
    <div class="m-meta">Обновлена ${new Date(ctx.page.builtAt || Date.now()).toLocaleTimeString('ru-RU')} · цвета: ${esc([plan.tone && L('tone:' + plan.tone), plan.hue && L('hue:' + plan.hue)].filter(Boolean).join(', ') || 'по умолчанию — надёжной разницы в реакции на цвета нет')} · раскладка: ${{ grid: 'плотная сетка', longread: 'крупные блоки', mixed: 'смешанная' }[plan.layout]}</div>
    <div class="m-hero">${heroImg ? `<img src="${esc(heroImg)}" alt="" referrerpolicy="no-referrer">` : ''}<div><h2>Ваше главное · ${esc(L(plan.hero.key))}</h2><h3>${esc(heroIt ? heroIt.sub || heroIt.title : L(plan.hero.key))}</h3><p>${esc(heroIt ? heroIt.text : '')}</p></div></div>
    ${sure.length ? `<h2>Вам точно зайдёт</h2><div class="m-grid">${sure.slice(0, 8).map(([it, tag]) => card(it, tag)).join('')}</div>` : ''}
    ${plan.found.length || plan.next.length ? `<h2>Вы ещё не знаете, но посмотрите</h2>${fresh.length ? `<div class="m-grid">${fresh.map(([it, tag]) => card(it, tag)).join('')}</div>` : `<p class="m-meta">Подбираю материалы: ${esc([...plan.found.map(s => L(s.key)), ...plan.next.map(x => x.topic.ru)].join(', '))}…</p>`}` : ''}
    ${offers.length ? `<h2>Подобрано под вас</h2><div class="m-offers">${offers.map(o => `<span class="m-offer">${esc(o)}</span>`).join('')}</div><p class="m-meta">Демо-предложения: так выглядела бы товарная полка для этого зрителя.</p>` : ''}
    <h2>Почему страница такая</h2><ul class="m-why">${plan.why.map(w => `<li>${esc(w)}</li>`).join('')}${plan.avoid.length ? `<li>Убрано со страницы: ${esc(plan.avoid.map(s => `${FACET[s.key.split(':')[0]].toLowerCase()} «${L(s.key)}»`).join(', '))} — здесь вас надёжно теряем.</li>` : ''}</ul>
  </div></div>`;
}

/* ───────── Расчёт ───────── */
const calc = { visitors: 10000, baseCR: 2, aov: 1500, adImpr: 500000, baseCTR: 1, potShare: 30, potEng: 50, coldEng: 10, preset: 'base', ...Object.fromEntries(Object.entries(B.UPLIFT_PRESETS.base).filter(([k]) => k !== 'ru').map(([k, v]) => [k, +(v * 100).toFixed(2)])) };
const FIELDS = [
  ['Ваш сайт сейчас', [['visitors', 'Посетителей в месяц'], ['baseCR', 'Конверсия в покупку, %'], ['aov', 'Средний чек, в ваших деньгах'], ['potShare', 'Потенциальные посетители (пришли с интересом), %'], ['potEng', 'Из потенциальных вовлекаются, %'], ['coldEng', 'Из непотенциальных (случайных) вовлекаются, %']]],
  ['Ваша реклама сейчас', [['adImpr', 'Показов рекламы в месяц'], ['baseCTR', 'Переходят по рекламе (CTR), %']]],
  ['Допущения об Argus — узнаются только тестом', [['optIn', 'Разрешат камеру, % посетителей'], ['liftCam', 'Рост конверсии у тех, кто с камерой, %'], ['liftBehav', 'Рост конверсии у остальных (поведение без камеры), %'], ['engCam', 'Рост вовлечения с камерой, %'], ['engBehav', 'Рост вовлечения без камеры, %'], ['ctrLift', 'Рост отклика на рекламу (CTR), %'], ['reachEl', 'Насколько рост отклика удешевляет показы, % (0 — никак, 100 — один к одному)']]],
];
export function renderCalc(el, ctx) {
  const t = B.selfTest(ctx.journal);
  el.innerHTML = `<div class="wrap">
  <h1>Сколько может добавить Argus</h1>
  <p class="lead">Это модель, а не обещание. Argus работает в два слоя: поведение (сколько досмотрено, что пролистано, что выбрано) читается у всех; камера добавляет точность только у тех, кто её разрешил. Итог почти целиком зависит от двух чисел — сколько людей разрешат камеру и насколько точнее с ней подбор. Оба узнаются только тестом на живых посетителях.</p>
  <div class="block"><h2>Числа</h2>
    <div class="filters"><span class="sub">Допущения:</span>${Object.entries(B.UPLIFT_PRESETS).map(([k, v]) => `<button class="mini${calc.preset === k ? ' sel' : ''}" data-preset="${k}" type="button">${v.ru}</button>`).join('')}</div>
    ${FIELDS.map(([title, fs]) => `<h3 class="form-h">${title}</h3><div class="form">${fs.map(([k, n]) => `<label for="calc-${k}">${n}<input id="calc-${k}" data-k="${k}" type="number" min="0" step="any" inputmode="decimal" value="${calc[k]}"></label>`).join('')}</div>`).join('')}</div>
  <div class="block"><h2>Результат</h2><div class="out" id="calc-out"></div><p class="note" id="calc-note"></p></div>
  <div class="block"><h2>Замер на вас</h2><p class="sub">Материалы, которые Аргус подобрал (по профилю, по гипотезе, по вашему взгляду), против контрольных — тема выбрана чистой случайностью. Стиль-карты не в счёт.</p>
    ${t.ready ? `<div class="out"><div><span>Подобрано Аргусом</span><div class="big-num">${pct(t.chosen.mean)}<small>интерес · ${B.plural(t.chosen.n, 'показ', 'показа', 'показов')}</small></div></div><div><span>Случайная тема (контроль)</span><div class="big-num">${pct(t.chance.mean)}<small>интерес · ${B.plural(t.chance.n, 'показ', 'показа', 'показов')}</small></div></div><div><span>Разница</span><div class="big-num">${signed(t.lift)}</div><span>${pts(t.chosen.mean - t.chance.mean)} интереса</span></div></div><p class="note">Это прирост интереса у одного человека в этом тесте — не прирост продаж. Он отвечает на один вопрос: работает ли подбор по лицу и взгляду вообще. Контрольных показов мало, поэтому число грубое.</p>` : `<p class="empty">Появится, когда наберётся не меньше 8 подобранных показов и 5 контрольных (сейчас ${t.chosen.n} и ${t.chance.n}). Контрольный показ — примерно каждый шестнадцатый.</p>`}</div>
  <div class="block"><h2>Откуда числа и чего в них нет</h2>
    <p class="note warn">Проценты в пресетах — допущения, а не замеры Argus. Диапазон роста конверсии взят из общеотраслевого ориентира по персонализации (McKinsey, 2021: чаще всего 10–15% роста выручки, по компаниям от 5 до 25%). Доля людей, которые разрешат сайту камеру, публично надёжно не измерена — в пресетах стоят 3, 10 и 25%.</p>
    <p class="note">Охват. Число людей, увидевших рекламу, задаёт бюджет. Argus может изменить его только косвенно: рекламные аукционы дешевле показывают объявления, на которые люди реагируют, поэтому при том же бюджете более кликабельное объявление получает больше показов. Насколько — зависит от площадки; это допущение стоит отдельной строкой, и при нуле охват не меняется вовсе.</p>
    <p class="note">Потенциальные и непотенциальные. Модель применяет один и тот же рост вовлечения к обеим группам: чем различается реакция случайного и заинтересованного посетителя на подбор, покажет только живой тест.</p>
    <p class="note">В ЕС распознавание эмоций по лицу подпадает под AI Act (обязательное информирование, запрет манипулятивных приёмов), а данные лица — под GDPR: посетителям нужен явный экран согласия. Без него слой с камерой включать нельзя.</p></div>
  </div>`;
  const out = () => {
    const f = k => Math.max(0, Number(calc[k]) || 0), share = k => Math.min(1, f(k) / 100);
    const r = B.uplift({ visitors: f('visitors'), baseCR: share('baseCR'), aov: f('aov'), adImpr: f('adImpr'), baseCTR: share('baseCTR'), optIn: share('optIn'), liftCam: f('liftCam') / 100, liftBehav: f('liftBehav') / 100, engCam: f('engCam') / 100, engBehav: f('engBehav') / 100, ctrLift: f('ctrLift') / 100, reachEl: share('reachEl'), potShare: share('potShare'), potEng: share('potEng'), coldEng: share('coldEng') });
    el.querySelector('#calc-out').innerHTML = `<div><span>Продажи</span><div class="big-num">${signed(r.salesLift)}</div><span>заказов ${num(r.orders0)} → ${num(r.orders1)} · выручка +${num(r.extraRevenue)}</span></div>
      <div><span>Охват рекламы при том же бюджете</span><div class="big-num">${signed(r.reachLift)}</div><span>показов ${num(r.impr0)} → ${num(r.impr1)}</span></div>
      <div><span>Переходы с рекламы</span><div class="big-num">${signed(r.clicksLift)}</div><span>${num(r.clicks0)} → ${num(r.clicks1)}</span></div>
      <div><span>Вовлечение</span><div class="big-num">${signed(r.engagementLift)}</div><span>глубина и время просмотра</span></div>
      <div><span>Вовлечено потенциальных</span><div class="big-num">+${num(r.pot1 - r.pot0)}</div><span>${num(r.pot0)} → ${num(r.pot1)} человек</span></div>
      <div><span>Вовлечено непотенциальных</span><div class="big-num">+${num(r.cold1 - r.cold0)}</div><span>${num(r.cold0)} → ${num(r.cold1)} человек</span></div>`;
    el.querySelector('#calc-note').textContent = `Из ${signed(r.salesLift)} продаж: ${signed(r.behavPart)} дают посетители без камеры (их ${Math.round(100 - share('optIn') * 100)}%), ${signed(r.camShare)} — посетители с камерой. Сама камера поверх поведения добавляет ${signed(r.camPart)}.` + (r.optInPerPct != null ? ` Каждые ${Math.round(r.optInPerPct * 100)} из 100 посетителей, разрешивших камеру, дают ещё 1% продаж.` : ' При таких числах камера ничего не добавляет поверх поведения.');
    for (const bt of el.querySelectorAll('[data-preset]')) bt.classList.toggle('sel', bt.dataset.preset === calc.preset);
  };
  for (const i of el.querySelectorAll('input[data-k]')) i.addEventListener('input', () => { calc[i.dataset.k] = i.value; if (i.dataset.k in B.UPLIFT_PRESETS.base) calc.preset = null; out(); });
  for (const bt of el.querySelectorAll('[data-preset]')) bt.addEventListener('click', () => { calc.preset = bt.dataset.preset; for (const [k, v] of Object.entries(B.UPLIFT_PRESETS[calc.preset])) if (k !== 'ru') { calc[k] = +(v * 100).toFixed(2); const inp = el.querySelector(`#calc-${k}`); if (inp) inp.value = calc[k]; } out(); });
  out();
}

/* ───────── Данные ───────── */
export function exportData(ctx) {
  const { profile: p, habits, catalog: cat, scorer } = ctx, seg = B.segments(p, cat);
  return { tool: 'Argus GMM', exportedAt: new Date().toISOString(), views: p.total, averageInterest: +p.overall().toFixed(3), spread: +p.spread().toFixed(3), signal: B.signal(p).ok,
    segments: seg.flat ? [] : seg.list.map(s => ({ id: s.id, name: s.ru, share: +s.share.toFixed(3) })),
    keys: p.shown().map(k => { const s = p.stat(k), r = v => (v == null ? null : +v.toFixed(3)); return { key: k, name: cat.label(k), views: s.n, interest: r(s.interest), lift: r(s.lift), reliable: s.sig, attention: r(s.attn), smile: r(s.smile), displeasure: r(s.neg), face: s.face && Object.fromEntries(Object.entries(s.face).map(([e, v]) => [e, r(v)])), distracted: r(s.away), cutShort: r(s.cut), foundBy: s.how }; }),
    habits: habits.summary(), reading: { weights: scorer.w, startingWeights: B.PRIOR_W, tuned: B.tuned(scorer), corrections: scorer.labels, accuracy: scorer.accuracy(), lessonsFromBehaviour: scorer.lessons },
    /* the face: the names of the signs, and what they did on the showings watched to the end and on the ones left early (per showing — journal[].face, per key — keys[].face) */
    face: { signs: Object.fromEntries(SIGNS.map(k => [k, B.FACE_RU[k]])), portrait: B.facePortrait(ctx.journal) }, buying: B.buying(ctx.triggers, cat), selfTest: B.selfTest(ctx.journal), journal: ctx.journal, triggers: ctx.triggers,
    /* The rest of what the browser keeps, as it is kept (ctx.stored() is the very object that is written to its memory, so a field
       added there cannot be left out here): the numbers of the materials already shown (so that none comes twice), the best materials
       of each topic (the personal page is built of them), the settings — and, under «raw», the stored numbers the figures above are
       computed from: the profile, the habits, the weights of the face. */
    shown: ctx.shown || [], ...(({ journal, triggers, shown, best, settings, ...raw }) => ({ best: best || {}, settings: settings || {}, raw }))(ctx.stored ? ctx.stored() : {}) };
}
export function renderData(el, ctx) {
  const { profile: p, habits, journal: j, triggers: tr, settings: st, catalog: cat } = ctx, h = habits.summary(), held = tr.filter(t => t.held === true).length, judged = tr.filter(t => t.held != null).length;
  const time = t => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  el.innerHTML = `<div class="wrap">
  <h1>Данные</h1>
  <p class="lead">Всё, что Аргус знает о вас, лежит в памяти браузера на этом устройстве: числа по ключам, привычки, веса признаков лица, журнал показов с названиями материалов, сработавшие триггеры, лучшие материалы каждой темы (из них собирается личная страница), номера уже показанных материалов — чтобы не показывать их снова — и настройки этого раздела. Всё это целиком входит в выгрузку и стирается кнопкой «Стереть всё». Видео и снимки лица не сохраняются вообще. Никуда не отправляется — в сеть уходят только запросы материалов по теме следующей карточки (их видят Википедия и Wikimedia Commons).</p>
  <div class="grid">
    <div class="block"><h2>Накоплено</h2><dl class="kv"><dt>Показов засчитано</dt><dd>${p.total}</dd><dt>Ключей со статистикой</dt><dd>${p.shown().length}</dd><dt>Сессий</dt><dd>${h.sessions}</dd><dt>Минут просмотра</dt><dd>${Math.round(h.minutes)}</dd><dt>Триггеров сработало</dt><dd>${tr.length}</dd><dt>Удержали внимание после показа</dt><dd>${judged ? held + ' из ' + judged : '—'}</dd><dt>Показанных материалов в памяти</dt><dd>${(ctx.shown || []).length}</dd><dt>Тем в каталоге · областей</dt><dd>${cat.topics.length} · ${cat.domains.length}</dd></dl></div>
    <div class="block"><h2>Настройки</h2>
      ${[['auto', 'С камерой — самому переходить к следующему материалу, когда вы досмотрели или отвели взгляд'], ['showCam', 'Показывать окно камеры'], ['showGaze', 'Показывать точку взгляда']].map(([k, n]) => `<label class="check"><input type="checkbox" id="set-${k}" data-set="${k}" ${st[k] ? 'checked' : ''}> <span>${n}</span></label>`).join('')}
      <p class="sub">Камеру целиком выключает кнопка «Выключить камеру» наверху ленты.</p></div>
    <div class="block"><h2>Выгрузка и удаление</h2><div class="row"><button class="primary" id="data-export" type="button">Скачать всё (JSON)</button><button class="ghost" id="data-copy" type="button">Скопировать</button><button class="ghost" id="data-erase" type="button">Стереть всё</button></div><p class="sub" id="data-msg"></p></div>
    <div class="block wide"><h2>Триггеры</h2>${tr.length ? `<div class="scroll"><table><thead><tr><th>Время</th><th>Повод</th><th>Тема</th><th>Что показано</th><th>Внимание после</th><th>Взгляд на товар</th><th>«Хочу»</th></tr></thead><tbody>${tr.slice(0, 30).map(t => `<tr><td>${time(t.t)}</td><td>${{ gaze: 'взгляд задержался на метке', tap: 'нажатие на метку' }[t.kind] || 'интерес выше порога'}</td><td>${esc(cat.label('topic:' + t.topic))}</td><td>${esc(t.offer)}</td><td>${t.held == null ? '—' : t.held ? 'удержано' : 'ушло'}</td><td>${t.looked ? 'да' : '—'}</td><td>${t.tapped ? 'да' : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Триггеров пока не было.</p>'}</div>
    <div class="block wide"><h2>Журнал показов</h2>${j.length ? `<div class="scroll"><table><thead><tr><th>Время</th><th>Материал</th><th>Формат</th><th>Почему показан</th><th class="r">Интерес</th><th class="r">Внимание</th><th>Лицо и голова</th><th class="r">Досмотрено</th><th class="r">Секунд</th><th>Чем кончилось</th><th class="r">Ключей</th></tr></thead><tbody>${j.slice(0, 80).map(x => `<tr><td>${time(x.t)}</td><td class="t">${esc(x.title)}</td><td>${esc(FORMAT[x.format])}</td><td>${esc(HOW[x.how] || x.how)}</td><td class="r">${pct(x.interest)}</td><td class="r">${pct(x.attn)}</td><td class="t f">${esc(x.attn == null ? '—' : x.face ? faceLine(x.face) : x.smile >= 0.1 ? `радость ${pct(x.smile)}` : '—')}</td><td class="r">${x.part == null ? '—' : pct(x.part) + '%'}</td><td class="r">${String(x.dur).replace('.', ',')}</td><td>${esc(END[x.end] || x.end)}</td><td class="r">${x.keys.length}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Журнал пуст.</p>'}</div>
  </div></div>`;
  const msg = t => (el.querySelector('#data-msg').textContent = t), json = () => JSON.stringify(exportData(ctx), null, 1);
  for (const c of el.querySelectorAll('[data-set]')) c.addEventListener('change', () => { st[c.dataset.set] = c.checked; ctx.save(); });
  el.querySelector('#data-export').addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' })); a.download = 'argus-gmm-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); msg('Файл сохранён.'); });
  el.querySelector('#data-copy').addEventListener('click', () => navigator.clipboard.writeText(json()).then(() => msg('Скопировано.'), () => msg('Браузер не дал скопировать — скачайте файл.')));
  const er = el.querySelector('#data-erase'); er.addEventListener('click', () => { if (er.dataset.sure) return ctx.erase(); er.dataset.sure = 1; er.textContent = 'Точно стереть? Нажмите ещё раз'; msg('Профиль, привычки и журнал будут удалены без возврата.'); });
}
