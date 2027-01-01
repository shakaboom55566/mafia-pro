/* ============================================================
   The in-app guide «Правила и инструкция» (src/02x-i18n-guide.js, window.GUIDE_TEXTS) as website pages (v95):
     <lang>/rules/          the role game, part one — for every player (replaces the short rules page)
     <lang>/rules/host/     the role game, part two — how to host
     <lang>/rules/classic/  the classic tournament game (10 players) — for players and for the host
   Same texts, same screenshots (mafiapro.app/guide/<lang>/<id>.jpg, made by test/guide-shots.js in the Pages workflow),
   so the site says exactly what the app does. Markup: {key} → «the app's own label» (I18N.<lang>.ui[key]) in bold, **x** → bold.
   ============================================================ */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function loadGuide() {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/02x-i18n-guide.js'), 'utf8'), ctx);
  return ctx.window.GUIDE_TEXTS || {};
}

/* the app's own label of a button / screen, as the app's guide shows it (src/13-guide.js guideLabel) */
function label(ui, key) { let v = ui && ui[key]; if (typeof v !== 'string') return null; return v.replace(/<[^>]+>/g, '').replace(/\{\w+\}/g, '…').replace(/\s*·\s*…$/, '').trim(); }
export function txt(s, ui) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\{(\w+)\}/g, (m, k) => { const v = label(ui, k); return v === null ? '' : `<strong>«${esc(v)}»</strong>`; }).replace(/\s{2,}/g, ' ');
}
/* plain text for descriptions / JSON-LD */
export const plain = (s, ui) => txt(s, ui).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/* chapters of one part: game 'role' | 'classic', part 'player' | 'host'; a classic chapter may reuse a role chapter ({ use: 'player.3' }) */
export function chapters(g, game, part) {
  const list = game === 'classic' ? ((g.classic || {})[part] || []) : (g[part] || []);
  return list.map(c => { if (!c || !c.use) return c; const [p, i] = String(c.use).split('.'); const src = (g[p] || [])[Number(i)]; return src ? (c.t ? Object.assign({}, src, { t: c.t }) : src) : null; }).filter(Boolean);
}

/* one chapter as a section: h2 (or h3 under a part heading), paragraphs, numbered steps, screenshots, recommendations */
export function chapterHTML(c, id, { g, ui, img, h = 'h2' }) {
  const paras = (c.p || []).map(x => `<p>${txt(x, ui)}</p>`).join('');
  const steps = c.s && c.s.length ? `<p class="gsub">${esc(g.steps)}</p><ol class="gsteps">${c.s.map(x => `<li>${txt(x, ui)}</li>`).join('')}</ol>` : '';
  const figs = c.i && c.i.length ? `<div class="gfigs">${c.i.map(([fid, cap]) => `<figure class="gfig"><img src="${esc(img(fid))}" alt="${esc(cap)}" width="390" height="844" loading="lazy" decoding="async" onerror="this.closest('figure').remove()"><figcaption>${esc(cap)}</figcaption></figure>`).join('')}</div>` : '';
  const tips = c.r && c.r.length ? `<div class="gtips"><p class="gsub">${esc(g.tips)}</p><ul>${c.r.map(x => `<li>${txt(x, ui)}</li>`).join('')}</ul></div>` : '';
  return `<section id="${id}" class="gch"><${h}>${esc(c.t)}</${h}>${paras}${steps}${figs}${tips}</section>`;
}
export const toc = (title, items) => `<nav class="toc" aria-label="${esc(title)}"><p class="gsub">${esc(title)}</p><ol>${items.map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join('')}</ol></nav>`;

export const GUIDE_CSS = `
.toc{background:var(--bg2);border:1px solid var(--line);border-radius:16px;padding:14px 18px;margin:20px 0}.toc ol{margin:6px 0 0;padding-left:22px;columns:2 260px;column-gap:28px}.toc li{margin:4px 0;break-inside:avoid}.toc a{text-decoration:none}
.gsub{font-weight:700;color:var(--fg);margin:14px 0 6px}.gsteps{padding-left:22px}.gsteps li{margin:6px 0}
.gfigs{display:flex;flex-wrap:wrap;gap:14px;margin:14px 0}.gfig{margin:0;width:min(100%,240px)}.gfig img{display:block;width:100%;height:auto;aspect-ratio:390/844;border-radius:16px;border:1px solid var(--line);background:var(--bg3)}.gfig figcaption{font-size:13px;color:var(--mut);margin-top:6px}
.gtips{background:var(--bg2);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:14px;padding:4px 16px 8px;margin:14px 0}
.gch{scroll-margin-top:72px}.gpart{margin-top:44px;padding-top:8px;border-top:1px solid var(--line)}
.glinks{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;margin:18px 0}.glinks a{display:block;background:var(--bg2);border:1px solid var(--line);border-radius:14px;padding:14px 16px;text-decoration:none;font-weight:700}
`;
