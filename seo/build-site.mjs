#!/usr/bin/env node
/* ============================================================
   Mafia Pro — the public website for search engines (v38).
   The app itself (index.html at the site root) is a script-rendered Telegram Mini App: a search engine sees an empty page.
   This script writes plain, fast, crawlable HTML pages next to it, in the five languages of the app, from the app's own data:
     <lang>/                 landing: what Mafia Pro is, features, formats, roles, FAQ
     <lang>/roles/           all 58 role cards by team
     <lang>/roles/<id>/      one page per role: rules, tip, story, card image
     <lang>/rules/           the full rules guide (the app's own guide, v95), <lang>/rules/host/ — how to host, <lang>/rules/classic/ — the classic 10
     <lang>/scenarios/       roles by number of players (7–24), the classic 10 and the scenarios
   plus sitemap.xml (with hreflang), robots.txt, og/<lang>.html (rendered to og/<lang>.png by seo/render-images.js).
   Every page: title, description, canonical, hreflang (+ x-default → en), Open Graph, Twitter card, JSON-LD.
   Run: node seo/build-site.mjs <out dir = _site>   env: SITE_URL (default the Pages address), BOT_USERNAME, GSC_VERIFY
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from '../discord/setup.mjs';
import { T } from '../discord/texts.mjs';
import { S } from './texts.mjs';
import { PRIVACY, UPDATED } from './privacy.mjs';
import { LANDINGS, landingPage } from '../ads/landing.mjs';
import { loadGuide, chapters as guideChapters, chapterHTML, toc as guideToc, txt as gtxt, GUIDE_CSS } from './guide-site.mjs';
/* The «Взгляд» button on the Hypnotist's card is the owner's door to Argus GMM. Argus is not part of the game and must never stop
   its build: if argus/gate.js is missing or broken, the site is built without the button. */
let GATE = null, GATE_KEY = null, GATE_SALT = null;
try { ({ GATE, GATE_KEY, GATE_SALT } = await import('../argus/gate.js')); } catch (e) { console.warn('seo: argus/gate.js is not usable — the «Взгляд» button is left out (' + String(e && e.message).slice(0, 80) + ')'); }
if (!GATE) console.warn('seo: argus/gate.js gives no fingerprint — the «Взгляд» button is left out');
const GAZE_ROLE = GATE ? 'hypnotist' : null;
export const GAZE = { role: GAZE_ROLE, gate: GATE };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LANGS = ['ru', 'uk', 'en', 'pl', 'hy'];
export const DEFAULT_SITE = 'https://shakaboom55566.github.io/mafia-pro/';
const STARS = { role: 100, scenario: 500, pack: 1750 };
const TEAM_ORDER = [['black'], ['red'], ['neutral', 'ww']];
const TEAM_KEY = { black: 'mafia', red: 'city', neutral: 'neutral', ww: 'neutral' };

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = s => String(s || '').replace(/\*\*|__|\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim();
/* the Discord markdown of the shared texts → HTML: **bold**, *italic*, [link](url), new lines */
const md = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" rel="nofollow noopener">$1</a>').replace(/\n/g, '<br>');
const noEmoji = s => String(s || '').replace(/^[^\p{L}\p{N}«“„"]+/u, '').trim();
const cut = (s, n) => { s = String(s || ''); if (s.length <= n) return s; const c = s.slice(0, n - 1); const i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[,.;:—–-]+$/, '') + '…'; };

export function build(outDir, env = process.env) {
  const fileSite = (() => { try { return fs.readFileSync(path.join(ROOT, 'seo/site-url.txt'), 'utf8').trim(); } catch (e) { return ''; } })(); // an own domain later: one line in seo/site-url.txt
  const SITE = String(env.SITE_URL || fileSite || DEFAULT_SITE).replace(/\/?$/, '/');
  const BASE = new URL(SITE).pathname; // '/mafia-pro/' on GitHub Pages, '/' on an own domain
  const BOT = String(env.BOT_USERNAME || 'mafiaprof_bot').replace(/^@/, '');
  const verify = String(env.GSC_VERIFY || '').trim();
  const apps = {}; LANGS.forEach(l => { apps[l] = loadApp(l); });
  const GUIDE = loadGuide(); // the in-app guide «Правила и инструкция» → <lang>/rules/, rules/host/, rules/classic/ (seo/guide-site.mjs)
  const OVR = (() => { try { const j = JSON.parse(fs.readFileSync(env.SEO_OVERRIDES || path.join(ROOT, 'seo/overrides.json'), 'utf8')); delete j._; return j; } catch (e) { return {}; } })();
  const pages = []; // { path, lang, alt: {lang: path} } for the sitemap
  const write = (rel, html) => { const f = path.join(outDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); };
  const abs = p => SITE + p.replace(/^\//, '');
  const href = p => BASE + p;
  const tg = l => `https://t.me/${BOT}?start=site_${l}`;
  const card = (l, id) => `${BASE}cards/${l}/${id}.png`;
  const thumb = (l, id) => `${BASE}cards/${l}/t/${id}.jpg`;
  const cardw = (l, id) => `${BASE}cards/${l}/w/${id}.webp`; // light WebP of the card for the role page (seo/render-images.js); the PNG stays the share/JSON-LD image and the fallback

  /* ---------- page shell ---------- */
  function page({ l, p, title, desc, h1, lead, body, ld = [], crumbs = [], image, hero, alt, ogType = 'website' }) {
    // fonts never block the first paint (FCP/LCP on a phone); the Armenian face is loaded only on the Armenian pages
    const fonts = `https://fonts.googleapis.com/css2?family=Unbounded:wght@600;800&family=Manrope:wght@400;600;700${l === 'hy' ? '&family=Noto+Sans+Armenian:wght@400;700' : ''}&display=swap`;
    const s = S[l]; const altMap = alt || Object.fromEntries(LANGS.map(x => [x, p.replace(/^[a-z]{2}\//, x + '/')]));
    /* per-page edits of the SEO agent (seo/overrides.json): a better title / description / h1, an extra paragraph, FAQ for the queries the page ranks for */
    const o = OVR[p] || {};
    if (o.title) title = o.title; if (o.desc) desc = o.desc; if (o.h1) h1 = o.h1;
    if (o.intro) body = `<p>${esc(o.intro)}</p>` + body;
    if (o.faq && o.faq.length) {
      const old = ld.find(x => x['@type'] === 'FAQPage');
      const qa = o.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }));
      if (old) old.mainEntity = old.mainEntity.concat(qa); else ld = ld.concat([{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa }]);
      body += `<section><h2>${esc(s.home.faqH)}</h2>${o.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>`;
    }
    pages.push({ path: p, lang: l, alt: altMap });
    const ogImg = image || abs(`og/${l}.png`);
    const nav = [['home', `${l}/`], ['roles', `${l}/roles/`], ['rules', `${l}/rules/`], ['scenarios', `${l}/scenarios/`]];
    const bc = crumbs.length ? [[s.nav.home, `${l}/`]].concat(crumbs) : [];
    if (bc.length) ld = ld.concat([{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: bc.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: abs(u) })) }]);
    return `<!doctype html>
<html lang="${s.html}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${abs(p)}">
${LANGS.map(x => `<link rel="alternate" hreflang="${S[x].html}" href="${abs(altMap[x])}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${abs(altMap.en)}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="Mafia Pro">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${abs(p)}">
<meta property="og:image" content="${esc(ogImg)}">
<meta property="og:locale" content="${s.og}">
${LANGS.filter(x => x !== l).map(x => `<meta property="og:locale:alternate" content="${S[x].og}">`).join('\n')}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b0a0e">
${verify && p === `${l}/` ? `<meta name="google-site-verification" content="${esc(verify)}">\n` : ''}${hero ? `<link rel="preload" as="image" href="${esc(hero)}" type="image/webp" fetchpriority="high">\n` : ''}<link rel="icon" href="${BASE}favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="${fonts}" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="${fonts}"></noscript>
<style>${CSS}${GUIDE_CSS}</style>
${ld.map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body>
<header class="top"><div class="wrap row">
  <a class="brand" href="${href(`${l}/`)}"><img src="${BASE}skins/brand-emblem.webp" alt="" width="34" height="33">Mafia&nbsp;<b>Pro</b></a>
  <nav class="nav">${nav.slice(1).map(([k, u]) => `<a href="${href(u)}"${u === p ? ' aria-current="page"' : ''}>${esc(s.nav[k])}</a>`).join('')}</nav>
  <a class="btn sm" href="${tg(l)}">${esc(s.nav.play)}</a>
</div></header>
<main class="wrap">
${bc.length ? `<nav class="crumbs" aria-label="breadcrumbs">${bc.map(([n, u], i) => i < bc.length - 1 ? `<a href="${href(u)}">${esc(n)}</a>` : `<span>${esc(n)}</span>`).join(' / ')}</nav>` : ''}
<h1>${esc(h1)}</h1>
${lead ? `<p class="lead">${esc(lead)}</p>` : ''}
${body}
<section class="cta"><a class="btn" href="${tg(l)}">${esc(s.ctaTg)}</a><a class="btn ghost" href="${href('')}">${esc(s.ctaWeb)}</a></section>
</main>
<footer class="foot"><div class="wrap">
  <nav class="langs">${LANGS.map(x => x === l ? `<span>${esc(S[x].native)}</span>` : `<a href="${href(altMap[x])}" hreflang="${S[x].html}" lang="${S[x].html}">${esc(S[x].native)}</a>`).join('')}</nav>
  <p>${esc(s.footer)} · <a href="https://t.me/${BOT}">@${esc(BOT)}</a> · <a href="https://t.me/mafiaprof">t.me/mafiaprof</a> · <a href="${href(`${l}/privacy/`)}">${esc(PRIVACY[l].label)}</a></p>
</div></footer>
</body>
</html>
`;
  }

  /* ---------- pieces ---------- */
  const teamName = (L, team) => (L.teams && L.teams[team]) || team;
  const access = (l, app, r) => { const s = S[l].role; const pk = app.PACKS.diplomacy; return pk.roles.includes(r.id) ? s.pack((app.L.ui && app.L.ui.packTitle) || 'Diplomacy') : r.premium ? s.premium : s.free; };
  const roleTile = (l, app, r) => { const tr = app.L.roles[r.id] || {}; return `<a class="tile t-${r.team}" href="${href(`${l}/roles/${r.id}/`)}"><img src="${thumb(l, r.id)}" alt="${esc(tr.name)}" width="64" height="64" loading="lazy" decoding="async" onerror="this.remove()"><span><b>${esc(tr.name || r.id)}</b><small>${esc(tr.kind || '')}</small><em>${esc(tr.short || '')}</em></span></a>`; };
  const rolesByTeam = (l, app, limit) => TEAM_ORDER.map(teams => {
    const t = T[l].intro[TEAM_KEY[teams[0]]]; const rs = app.ROLES.filter(r => teams.includes(r.team)).sort((a, b) => (a.premium ? 1 : 0) - (b.premium ? 1 : 0));
    return `<section><h2>${esc(noEmoji(t[0]))}</h2><p>${esc(t[1])}</p><div class="tiles">${(limit ? rs.slice(0, limit) : rs).map(r => roleTile(l, app, r)).join('')}</div></section>`;
  }).join('\n');
  const comp = (app, ids) => { const c = {}; ids.forEach(id => { c[id] = (c[id] || 0) + 1; }); return Object.entries(c).map(([id, n]) => esc((app.L.roles[id] || {}).name || id) + (n > 1 ? ` ×${n}` : '')).join(', '); };
  const compLinks = (l, app, ids) => { const c = {}; ids.forEach(id => { c[id] = (c[id] || 0) + 1; }); return Object.entries(c).map(([id, n]) => `<a href="${href(`${l}/roles/${id}/`)}">${esc((app.L.roles[id] || {}).name || id)}</a>${n > 1 ? ` ×${n}` : ''}`).join(', '); };

  for (const l of LANGS) {
    const app = apps[l]; const s = S[l]; const t = T[l]; const L = app.L; const ui = L.ui || {};
    const ch = () => 'Discord';
    const stars = { role: STARS.role, scenario: STARS.scenario, pack: STARS.pack, packName: ui.packTitle || 'Diplomacy' };
    const gd = GUIDE[l] || GUIDE.ru; const gs = s.guide; const gimg = id => `${BASE}guide/${l}/${id}.jpg`; const gopt = { g: gd, ui, img: gimg };

    /* landing */
    const app_ld = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Mafia Pro', alternateName: s.home.h1, applicationCategory: 'GameApplication', applicationSubCategory: 'Party game', operatingSystem: 'Telegram, Web', url: abs(`${l}/`), installUrl: `https://t.me/${BOT}`, description: s.home.desc, inLanguage: LANGS.map(x => S[x].html), image: abs(`og/${l}.png`), offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@type': 'Organization', name: 'Mafia Pro', url: SITE, sameAs: [`https://t.me/${BOT}`, 'https://t.me/mafiaprof'] } };
    const site_ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Mafia Pro', url: abs(`${l}/`), inLanguage: s.html };
    const faq_ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: s.home.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
    const howtoFields = t.howto.fields(ch).filter((x, i) => i !== 3).map(([n, v]) => [noEmoji(n), typeof v === 'function' ? v(stars) : v]);
    write(`${l}/index.html`, page({ l, p: `${l}/`, title: s.home.title, desc: s.home.desc, h1: s.home.h1, lead: s.home.lead, ld: [site_ld, app_ld, faq_ld], body: `
<section class="cta top-cta"><a class="btn" href="${tg(l)}">${esc(s.ctaTg)}</a><a class="btn ghost" href="${href('')}">${esc(s.ctaWeb)}</a></section>
<section><h2>${esc(s.home.featuresH)}</h2><div class="grid">${s.home.features.map(([h, x]) => `<div class="box"><h3>${esc(h)}</h3><p>${esc(x)}</p></div>`).join('')}</div></section>
<section><h2>${esc(noEmoji(t.howGame[0]))}</h2>${t.howGame[1].map(x => `<p>${md(x)}</p>`).join('')}<p><a class="more" href="${href(`${l}/rules/`)}">${esc(s.home.rulesLink)} →</a> · <a class="more" href="${href(`${l}/rules/host/`)}">${esc(gs.linkHost)} →</a> · <a class="more" href="${href(`${l}/rules/classic/`)}">${esc(gs.linkClassic)} →</a></p></section>
<section><h2>${esc(s.home.formatsH)}</h2><div class="grid">${howtoFields.map(([h, x]) => `<div class="box"><h3>${esc(h)}</h3><p>${md(x)}</p></div>`).join('')}</div></section>
<section><h2>${esc(s.home.rolesH)}</h2><p>${esc(s.home.rolesLead)}</p><div class="tiles">${['don', 'sheriff', 'doctor', 'maniac', 'werewolf', 'mayor', 'kamikaze', 'jester'].map(id => app.ROLES.find(r => r.id === id)).filter(Boolean).map(r => roleTile(l, app, r)).join('')}</div><p><a class="more" href="${href(`${l}/roles/`)}">${esc(s.home.allRoles)} (${app.ROLES.length}) →</a> · <a class="more" href="${href(`${l}/scenarios/`)}">${esc(s.home.scenLink)} →</a></p></section>
<section><h2>${esc(s.home.faqH)}</h2>${s.home.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` }));

    /* all roles */
    const list_ld = { '@context': 'https://schema.org', '@type': 'ItemList', name: s.roles.h1, numberOfItems: app.ROLES.length, itemListElement: app.ROLES.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`${l}/roles/${r.id}/`), name: (L.roles[r.id] || {}).name || r.id })) };
    const howRoles = (gd.player || [])[1]; // «Карты и роли»: how many cards, the sides, the colours, how to read a card — the app's own words (v95)
    const rolesHow = howRoles ? `<section id="how" class="gch"><h2>${esc(gs.rolesHow)}</h2>${(howRoles.p || []).map(x => `<p>${gtxt(x, ui)}</p>`).join('')}${howRoles.r && howRoles.r.length ? `<div class="gtips"><p class="gsub">${esc(gd.tips)}</p><ul>${howRoles.r.map(x => `<li>${gtxt(x, ui)}</li>`).join('')}</ul></div>` : ''}<p><a class="more" href="${href(`${l}/rules/`)}">${esc(gs.guideLink)} →</a> · <a class="more" href="${href(`${l}/rules/host/`)}">${esc(gs.linkHost)} →</a></p></section>` : '';
    write(`${l}/roles/index.html`, page({ l, p: `${l}/roles/`, title: s.roles.title, desc: s.roles.desc, h1: s.roles.h1, lead: s.roles.lead, ld: [list_ld], crumbs: [[s.nav.roles, `${l}/roles/`]], body: rolesByTeam(l, app) + rolesHow }));

    /* one page per role */
    /* The Hypnotist's card carries the «Взгляд» button: the owner's door to Argus GMM (argus/gate.js). It asks for a four-digit code,
       checks its fingerprint in the browser and opens /argus/ — a latch against a chance visitor, not protection. */
    const gaze = g => `<style>.cardcol{display:grid;gap:14px;justify-items:center}.gaze{display:grid;gap:10px;justify-items:center;width:100%}.gaze .btn{min-height:44px}.gaze-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center}.gaze-f[hidden]{display:none}
.gaze-f label{flex-basis:100%;text-align:center;color:var(--mut);font-size:14px}.gaze-f input{font:inherit;font-size:20px;letter-spacing:.35em;text-indent:.35em;text-align:center;width:6.2em;min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--bg2);color:var(--fg);-webkit-text-security:disc}
#gaze-e{flex-basis:100%;text-align:center;color:var(--red);font-size:14px;min-height:1.3em}</style><div class="gaze"><button type="button" class="btn ghost" id="gaze-b" aria-expanded="false" aria-controls="gaze-f">${esc(g.gaze)}</button>
<form id="gaze-f" class="gaze-f" autocomplete="off" novalidate hidden><label for="gaze-c">${esc(g.gazeCode)}</label><input id="gaze-c" type="text" inputmode="numeric" maxlength="8" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="gaze-e"><button class="btn" type="submit">${esc(g.gazeGo)}</button><span id="gaze-e" role="alert"></span></form></div>
<script>(function(){var G=${JSON.stringify(GATE)},K=${JSON.stringify(GATE_KEY)},S=${JSON.stringify(GATE_SALT)},U=${JSON.stringify(href('argus/'))},B=${JSON.stringify(g.gazeBad).replace(/</g, '\\u003c')},b=document.getElementById('gaze-b'),f=document.getElementById('gaze-f'),c=document.getElementById('gaze-c'),e=document.getElementById('gaze-e');
function no(){e.textContent=B;c.value='';c.focus()}
b.addEventListener('click',function(){f.hidden=!f.hidden;b.setAttribute('aria-expanded',String(!f.hidden));if(!f.hidden)c.focus()});
f.addEventListener('submit',function(v){v.preventDefault();e.textContent='';if(!(window.crypto&&crypto.subtle))return no();
crypto.subtle.digest('SHA-256',new TextEncoder().encode(S+c.value)).then(function(d){var h=Array.prototype.map.call(new Uint8Array(d),function(x){return('0'+x.toString(16)).slice(-2)}).join('');
if(h===G){try{localStorage.setItem(K,G)}catch(x){}location.href=U+'#'+encodeURIComponent(c.value)}else no()},no)})})();</script>`;
    for (const r of app.ROLES) {
      const tr = L.roles[r.id] || {}; const name = tr.name || r.id; const rs = s.role;
      const mates = app.ROLES.filter(x => x.id !== r.id && TEAM_KEY[x.team] === TEAM_KEY[r.team]).slice(0, 12);
      const desc = cut(rs.desc(name, tr.short || ''), 160);
      const art_ld = { '@context': 'https://schema.org', '@type': 'Article', headline: rs.h1(name), description: desc, inLanguage: s.html, image: abs(`cards/${l}/${r.id}.png`), mainEntityOfPage: abs(`${l}/roles/${r.id}/`), author: { '@type': 'Organization', name: 'Mafia Pro' }, publisher: { '@type': 'Organization', name: 'Mafia Pro' }, about: { '@type': 'Thing', name } };
      write(`${l}/roles/${r.id}/index.html`, page({ l, p: `${l}/roles/${r.id}/`, title: rs.title(name), desc, h1: rs.h1(name), lead: tr.short, image: abs(`cards/${l}/${r.id}.png`), hero: cardw(l, r.id), ogType: 'article', ld: [art_ld], crumbs: [[s.nav.roles, `${l}/roles/`], [name, `${l}/roles/${r.id}/`]], body: `
<div class="role t-${r.team}">
  ${r.id === GAZE_ROLE ? '<div class="cardcol">' : ''}<img class="cardimg" src="${cardw(l, r.id)}" alt="${esc(name)}" width="340" height="510" fetchpriority="high" onerror="if(this.dataset.f)this.remove();else{this.dataset.f=1;this.src='${card(l, r.id)}'}">${r.id === GAZE_ROLE ? gaze(rs) + '</div>' : ''}
  <div>
    <dl class="facts"><dt>${esc(rs.team)}</dt><dd>${esc(teamName(L, r.team))}</dd>${r.color && L.colors && L.colors[r.color] ? `<dt>${esc(rs.checks)}</dt><dd>${esc(L.colors[r.color])}</dd>` : ''}${tr.kind ? `<dt>${esc(rs.kind)}</dt><dd>${esc(tr.kind)}</dd>` : ''}<dt>${esc(rs.access)}</dt><dd>${esc(access(l, app, r))}</dd></dl>
    ${(tr.rules || []).length ? `<h2>${esc(rs.how)}</h2><ul>${tr.rules.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${tr.tip ? `<h2>${esc(rs.tip)}</h2><p>${esc(tr.tip)}</p>` : ''}
    ${tr.lore ? `<h2>${esc(rs.story)}</h2><p class="lore">${esc(tr.lore)}</p>` : ''}
  </div>
</div>
<section><h2>${esc(rs.related)}</h2><p class="chips">${mates.map(x => `<a href="${href(`${l}/roles/${x.id}/`)}">${esc((L.roles[x.id] || {}).name || x.id)}</a>`).join('')}</p><p><a class="more" href="${href(`${l}/roles/`)}">← ${esc(rs.back)}</a> · <a class="more" href="${href(`${l}/rules/`)}">${esc(gs.linkRules)} →</a></p></section>` }));
    }

    /* rules (v95): the in-app guide — the role game for every player (rules/), how to host (rules/host/), the classic game (rules/classic/) */
    const R = Object.fromEntries(app.ROLES.map(r => [r.id, r]));
    const countRows = [7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24].filter(n => n >= app.MIN_PLAYERS && n <= app.MAX_PLAYERS).map(n => { const c = app.presetFor(n); const m = c.filter(id => R[id] && R[id].team === 'black').length; const x = c.filter(id => R[id] && (R[id].team === 'neutral' || R[id].team === 'ww')).length; return [n, m, x, n - m - x]; });
    const countSec = `<section id="count" class="gch"><h2>${esc(gs.countH)}</h2><p>${esc(gs.countLead)}</p><table class="comp"><thead><tr><th>${esc(gs.thN)}</th><th>${esc(gs.thM)}</th><th>${esc(gs.thX)}</th><th>${esc(gs.thC)}</th></tr></thead><tbody>${countRows.map(([n, m, x, c]) => `<tr><th><a href="${href(`${l}/scenarios/`)}#n${n}">${n}</a></th><td>${m}</td><td>${x}</td><td>${c}</td></tr>`).join('')}</tbody></table></section>`;
    const glinks = (...ks) => `<section><h2>${esc(gs.more)}</h2><div class="glinks">${ks.map(k => ({ rules: [`${l}/rules/`, gs.linkRules], host: [`${l}/rules/host/`, gs.linkHost], classic: [`${l}/rules/classic/`, gs.linkClassic], roles: [`${l}/roles/`, `${s.home.allRoles} (${app.ROLES.length})`], scen: [`${l}/scenarios/`, s.home.scenLink] })[k]).map(([u, t]) => `<a href="${href(u)}">${esc(t)} →</a>`).join('')}</div></section>`;
    const article = (p, h1, desc) => ({ '@context': 'https://schema.org', '@type': 'Article', headline: h1, description: desc, inLanguage: s.html, mainEntityOfPage: abs(p), image: abs(`og/${l}.png`), author: { '@type': 'Organization', name: 'Mafia Pro' }, publisher: { '@type': 'Organization', name: 'Mafia Pro' } });
    const pCh = guideChapters(gd, 'role', 'player'); const hCh = guideChapters(gd, 'role', 'host');
    const rulesBody = `
<section id="short" class="gch"><h2>${esc(gs.quick)}</h2>${t.howGame[1].map(x => `<p>${md(x)}</p>`).join('')}</section>
${guideToc(gs.toc, [['short', gs.quick]].concat(pCh.map((c, i) => [`p${i + 1}`, c.t]), [['count', gs.countH], ['open', noEmoji(t.openClosed)]]))}
${pCh.map((c, i) => chapterHTML(c, `p${i + 1}`, gopt)).join('\n')}
${countSec}
<section id="open" class="gch"><h2>${esc(noEmoji(t.openClosed))}</h2><p><strong>${esc(ui.openGame || '')}.</strong> ${esc(ui.openGameHint || '')}</p><p><strong>${esc(ui.closedGame || '')}.</strong> ${esc(ui.closedGameHint || '')}</p></section>
${glinks('host', 'classic', 'roles', 'scen')}`;
    write(`${l}/rules/index.html`, page({ l, p: `${l}/rules/`, title: gs.rulesTitle, desc: gs.rulesDesc, h1: gs.rulesH1, lead: gs.rulesLead, ogType: 'article', crumbs: [[s.nav.rules, `${l}/rules/`]], ld: [article(`${l}/rules/`, gs.rulesH1, gs.rulesDesc)], body: rulesBody }));
    const hostBody = `<p>${esc(gd.leadHost || '')}</p>
${guideToc(gs.toc, hCh.map((c, i) => [`h${i + 1}`, c.t]))}
${hCh.map((c, i) => chapterHTML(c, `h${i + 1}`, gopt)).join('\n')}
${glinks('rules', 'classic', 'roles', 'scen')}`;
    write(`${l}/rules/host/index.html`, page({ l, p: `${l}/rules/host/`, title: gs.hostTitle, desc: gs.hostDesc, h1: gs.hostH1, lead: '', ogType: 'article', crumbs: [[s.nav.rules, `${l}/rules/`], [gs.forHost, `${l}/rules/host/`]], ld: [article(`${l}/rules/host/`, gs.hostH1, gs.hostDesc)], body: hostBody }));
    const cp = guideChapters(gd, 'classic', 'player'); const chh = guideChapters(gd, 'classic', 'host'); const cg = gd.classic || {};
    const classicBody = `
<section id="short" class="gch"><h2>${esc(gs.quick)}</h2><p>${esc(app.CLASSIC.lore)}</p><ul>${(ui.classicRules || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul><p>${esc(s.scen.special)}: ${compLinks(l, app, app.CLASSIC.comp)}</p></section>
${guideToc(gs.toc, [['short', gs.quick], ['cp', gs.forPlayer]].concat(cp.map((c, i) => [`c${i + 1}`, c.t]), [['ch', gs.forHost]], chh.map((c, i) => [`ch${i + 1}`, c.t])))}
<section id="cp" class="gpart"><h2>${esc(gs.forPlayer)}</h2><p>${esc(cg.leadPlayer || '')}</p></section>
${cp.map((c, i) => chapterHTML(c, `c${i + 1}`, Object.assign({ h: 'h3' }, gopt))).join('\n')}
<section id="ch" class="gpart"><h2>${esc(gs.forHost)}</h2><p>${esc(cg.leadHost || '')}</p></section>
${chh.map((c, i) => chapterHTML(c, `ch${i + 1}`, Object.assign({ h: 'h3' }, gopt))).join('\n')}
${glinks('rules', 'host', 'roles', 'scen')}`;
    write(`${l}/rules/classic/index.html`, page({ l, p: `${l}/rules/classic/`, title: gs.classicTitle, desc: gs.classicDesc, h1: gs.classicH1, lead: '', ogType: 'article', crumbs: [[s.nav.rules, `${l}/rules/`], [gs.linkClassic, `${l}/rules/classic/`]], ld: [article(`${l}/rules/classic/`, gs.classicH1, gs.classicDesc)], body: classicBody }));

    /* setups by number of players and scenarios */
    const counts = []; for (let n = app.MIN_PLAYERS; n <= app.MAX_PLAYERS; n++) counts.push(n);
    const scenBody = `
<section><h2>${esc(s.scen.byN)}</h2><p>${esc(t.roleGameD)}</p>
<table class="comp"><tbody>${counts.map(n => `<tr id="n${n}"><th>${esc(s.scen.players(n))}</th><td>${compLinks(l, app, app.presetFor(n))}</td></tr>`).join('')}</tbody></table></section>
<section><h2>${esc(s.scen.classicH)}: ${esc(app.CLASSIC.name)}</h2><p>${esc(app.CLASSIC.lore)}</p><p>${compLinks(l, app, app.CLASSIC.comp)}</p></section>
<section><h2>${esc(s.scen.scenH)}</h2>${app.SCENARIOS.map(sc => `<div class="box scen" id="${esc(sc.id)}"><h3>${esc(sc.name)}</h3><p>${esc(sc.lore)}</p><p><small>${esc(s.scen.special)}: ${compLinks(l, app, sc.roles)} · ${esc(s.scen.count)}: ${sc.min}–${sc.max}</small></p></div>`).join('')}</section>`;
    write(`${l}/scenarios/index.html`, page({ l, p: `${l}/scenarios/`, title: s.scen.title, desc: s.scen.desc, h1: s.scen.h1, lead: s.scen.lead, crumbs: [[s.nav.scenarios, `${l}/scenarios/`]], body: scenBody }));

    /* privacy policy (v44): seo/privacy.mjs — must stay true to backend/src (privacy.js, security.js) */
    const pv = PRIVACY[l];
    const pvBody = `<p class="lead"><small>${esc(pv.updatedLabel)} ${esc(UPDATED[l])}</small></p>` + pv.sections.map(sec => `<section><h2>${esc(sec.h)}</h2>${(sec.p || []).map(x => `<p>${md(x)}</p>`).join('')}${sec.ul ? `<ul>${sec.ul.map(x => `<li>${md(x)}</li>`).join('')}</ul>` : ''}${(sec.after || []).map(x => `<p>${md(x)}</p>`).join('')}</section>`).join('\n');
    write(`${l}/privacy/index.html`, page({ l, p: `${l}/privacy/`, title: pv.title, desc: pv.desc, h1: pv.h1, lead: pv.lead, crumbs: [[pv.label, `${l}/privacy/`]], ld: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: pv.title, description: pv.desc, inLanguage: s.html, url: abs(`${l}/privacy/`), dateModified: '2026-10-15', publisher: { '@type': 'Organization', name: 'Mafia Pro' } }], body: pvBody }));

    /* the picture for link previews (rendered to og/<lang>.png by seo/render-images.js) */
    write(`og/${l}.html`, `<!doctype html><html lang="${s.html}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@800&family=Manrope:wght@600&family=Noto+Sans+Armenian:wght@700&display=swap"><style>
html,body{margin:0;width:1200px;height:630px;background:#0b0a0e;color:#f1e9da;font-family:Manrope,'Noto Sans Armenian',sans-serif;overflow:hidden}
.bg{position:absolute;inset:0;background:radial-gradient(70% 90% at 15% 0%,rgba(216,169,76,.28),transparent 60%),radial-gradient(60% 80% at 100% 100%,rgba(199,66,58,.25),transparent 60%)}
.t{position:absolute;left:72px;top:54px;width:540px;z-index:3}.e{display:flex;align-items:center;gap:20px;color:#d8a94c;font:800 26px Unbounded,'Noto Sans Armenian';letter-spacing:.06em;text-transform:uppercase}
h1{font:800 70px/1.05 Unbounded,'Noto Sans Armenian',sans-serif;margin:22px 0 26px}p{font-size:28px;line-height:1.35;color:#cfc5b4;margin:0}
.c{position:absolute;right:44px;top:110px;display:flex;gap:0}.c img{width:190px;height:285px;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.6)}
.c img:nth-child(1){transform:rotate(-8deg) translate(40px,40px)}.c img:nth-child(2){transform:translateY(-6px);z-index:2}.c img:nth-child(3){transform:rotate(8deg) translate(-40px,40px)}
</style></head><body><div class="bg"></div><div class="t"><div class="e"><img src="../skins/brand-emblem.webp" alt="" style="width:112px;height:auto">Mafia Pro</div><h1>${esc(s.home.h1)}</h1><p>${esc(app.L.ui.heroTag || '')}</p></div>
<div class="c"><img src="../cards/${l}/don.png" alt=""><img src="../cards/${l}/sheriff.png" alt=""><img src="../cards/${l}/doctor.png" alt=""></div></body></html>`);
  }

  /* landing pages of the paid ads (ads/landing.mjs): not in the sitemap, noindex */
  const API = String(env.API_URL || (() => { try { return fs.readFileSync(path.join(ROOT, '.mafia-api-url'), 'utf8').trim(); } catch (e) { return ''; } })() || 'https://api.mafiapro.app').replace(/\/$/, '');
  for (const L of LANDINGS) write(L.path + 'index.html', landingPage(L, { base: BASE, api: API, bot: BOT }));

  /* sitemap with hreflang alternates, robots */
  const today = new Date().toISOString().slice(0, 10);
  const prio = p => (/^[a-z]{2}\/$/.test(p) ? '1.0' : /roles\/$|rules\/$|scenarios\/$/.test(p) ? '0.8' : /privacy\/$/.test(p) ? '0.3' : '0.6');
  const sm = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
<url><loc>${SITE}</loc><lastmod>${today}</lastmod><priority>0.9</priority></url>
${pages.map(pg => `<url><loc>${abs(pg.path)}</loc><lastmod>${today}</lastmod><priority>${prio(pg.path)}</priority>${LANGS.map(x => `<xhtml:link rel="alternate" hreflang="${S[x].html}" href="${abs(pg.alt[x])}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${abs(pg.alt.en)}"/></url>`).join('\n')}
</urlset>
`;
  write('sitemap.xml', sm);
  const icon = path.join(ROOT, 'bot/media/avatar-512.png'); if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(outDir, 'favicon.png'));
  const ink = path.join(ROOT, 'seo/indexnow-key.txt'); if (fs.existsSync(ink)) { const k = fs.readFileSync(ink, 'utf8').trim(); write(k + '.txt', k); } // IndexNow key file (seo/indexnow.mjs)
  write('robots.txt', `User-agent: *\nAllow: /\nDisallow: ${BASE}og/\n\nSitemap: ${SITE}sitemap.xml\n`);
  return { pages: pages.length, site: SITE };
}

const CSS = `
:root{--bg:#0b0a0e;--bg2:#15121a;--bg3:#1e1a26;--line:#2b2634;--fg:#f1e9da;--fg2:#cfc5b4;--mut:#958b80;--gold:#d8a94c;--gold2:#f0cd7a;--red:#c7423a;--steel:#a7afc2;--violet:#9d6ce0;color-scheme:dark}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 Manrope,'Noto Sans Armenian',system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(120% 60% at 50% -10%,rgba(216,169,76,.10),transparent 60%),radial-gradient(80% 50% at 50% 110%,rgba(199,66,58,.08),transparent 60%)}
a{color:var(--gold2)}a:hover{color:var(--gold)}
.wrap{max-width:960px;margin:0 auto;padding:0 16px;position:relative}
.top{position:sticky;top:0;z-index:5;background:rgba(11,10,14,.88);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.row{display:flex;align-items:center;gap:12px;min-height:56px}
.brand{font:800 17px Unbounded,'Noto Sans Armenian',sans-serif;color:var(--fg);text-decoration:none;white-space:nowrap;display:inline-flex;align-items:center}.brand img{width:34px;height:auto;margin-right:9px}.brand b{color:var(--gold)}
.nav{display:flex;gap:14px;flex:1;overflow-x:auto;scrollbar-width:none}.nav::-webkit-scrollbar{display:none}
.nav a{color:var(--fg2);text-decoration:none;font-weight:600;font-size:15px;white-space:nowrap}.nav a[aria-current]{color:var(--gold2)}
h1,h2,h3{font-family:Unbounded,'Noto Sans Armenian',sans-serif;line-height:1.2;text-wrap:balance}
h1{font-size:clamp(28px,6vw,44px);margin:28px 0 12px}h2{font-size:clamp(20px,4vw,26px);margin:40px 0 12px}h3{font-size:16px;margin:0 0 6px}
.lead{font-size:18px;color:var(--fg2);max-width:720px}
p,li{color:var(--fg2)}ul{padding-left:20px}li{margin:6px 0}strong{color:var(--fg)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border-radius:14px;background:linear-gradient(180deg,var(--gold2),var(--gold));color:#1a1408;font-weight:800;text-decoration:none;white-space:nowrap}
.btn:hover{color:#1a1408;filter:brightness(1.06)}.btn.ghost{background:transparent;color:var(--fg);border:1px solid var(--line)}.btn.sm{min-height:36px;padding:0 14px;border-radius:10px;font-size:14px}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin:36px 0}.top-cta{margin:20px 0 8px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.box{background:var(--bg2);border:1px solid var(--line);border-radius:16px;padding:16px}.box p{margin:0}.scen{margin:12px 0}.scen p+p{margin-top:8px}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px}
.tile{display:flex;gap:12px;align-items:flex-start;background:var(--bg2);border:1px solid var(--line);border-left:3px solid var(--mut);border-radius:14px;padding:10px;text-decoration:none;color:var(--fg)}
.tile:hover{border-color:var(--gold);color:var(--fg)}.tile img{width:64px;height:64px;border-radius:12px;object-fit:cover;flex:none;background:var(--bg3)}
.tile span{display:flex;flex-direction:column;gap:2px;min-width:0}.tile small{color:var(--mut);font-size:13px}.tile em{font-style:normal;color:var(--fg2);font-size:14px;line-height:1.4}
.t-black{border-left-color:var(--red)}.t-red{border-left-color:var(--gold)}.t-neutral{border-left-color:var(--steel)}.t-ww{border-left-color:var(--violet)}
.role{display:grid;grid-template-columns:minmax(0,320px) 1fr;gap:28px;align-items:start;margin-top:12px}
.cardimg{width:100%;height:auto;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.5)}
.facts{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0 0 8px;background:var(--bg2);border:1px solid var(--line);border-radius:14px;padding:14px}
.facts dt{color:var(--mut)}.facts dd{margin:0;color:var(--fg);font-weight:600}.role h2{margin-top:24px}.lore{font-style:italic}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips a{padding:6px 12px;border:1px solid var(--line);border-radius:999px;text-decoration:none;background:var(--bg2)}
.crumbs{margin-top:18px;font-size:14px;color:var(--mut)}.crumbs a{color:var(--fg2)}
.more{font-weight:700}
.comp{width:100%;border-collapse:collapse}.comp th{text-align:left;white-space:nowrap;padding:10px 14px 10px 0;color:var(--fg);vertical-align:top}.comp td{padding:10px 0;color:var(--fg2)}.comp tr{border-bottom:1px solid var(--line)}
details{background:var(--bg2);border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin:8px 0}summary{cursor:pointer;font-weight:700;color:var(--fg)}details p{margin:8px 0 0}
.foot{border-top:1px solid var(--line);margin-top:24px;padding:20px 0 36px;font-size:14px}.foot p{color:var(--mut)}
.langs{display:flex;flex-wrap:wrap;gap:14px}.langs span{color:var(--fg);font-weight:700}
@media (max-width:640px){.role{grid-template-columns:1fr}.cardimg{max-width:300px;display:block;margin:0 auto}.nav{gap:12px}.nav a{font-size:14px}.brand{font-size:15px}.comp th{white-space:normal;width:34%}}
`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
  const r = build(out);
  console.log(`seo: ${r.pages} pages + sitemap.xml + robots.txt → ${out} (${r.site})`);
}
