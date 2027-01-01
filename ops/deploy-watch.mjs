#!/usr/bin/env node
/* ============================================================
   Mafia Pro — deploy watch (v95). Runs hourly in the "Cloudflare usage" workflow (usage.yml).
   Looks at the last runs of the deploy workflows (the site: pages.yml, the backend: backend.yml) on main and messages the admins
   in Telegram (BOT_TOKEN, ADMIN_IDS from backend/wrangler.toml):
   - when a deploy has been failing for more than STALE_HOURS (24 h) since its first failure after the last success —
     once a day while it stays broken, with the failing step of the latest run;
   - once when it works again.
   Why: from 16 to 28.12.2026 the site was not rebuilt (a failing smoke test) and nobody was told for 12 days.
   Cancelled runs (superseded by a newer push) do not count. Nothing secret is logged: run states are public anyway.
   Env: GITHUB_TOKEN, GITHUB_REPOSITORY, BOT_TOKEN, DEPLOY_STATE_FILE, GH_API, TG_API, STALE_HOURS
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminIds } from './usage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
export const WATCHED = [['pages.yml', 'сайта и приложения (mafiapro.app)'], ['backend.yml', 'бэкенда и бота']];
const H = 36e5;

async function gh(p) {
  const r = await fetch((env.GH_API || 'https://api.github.com') + p, { headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!r.ok) throw new Error(`GitHub ${r.status} ${p.split('?')[0]}`);
  return r.json();
}

/* the state of one workflow from its recent runs (newest first): ok | failing (since, count, lastRun) */
export function judge(runs) {
  const done = runs.filter(r => r.status === 'completed' && r.conclusion !== 'cancelled' && r.conclusion !== 'skipped');
  const i = done.findIndex(r => r.conclusion === 'success');
  const failed = (i < 0 ? done : done.slice(0, i)).filter(r => r.conclusion === 'failure' || r.conclusion === 'timed_out' || r.conclusion === 'startup_failure');
  if (!failed.length) return { state: 'ok', lastSuccess: i >= 0 ? done[i].created_at : null };
  return { state: 'failing', since: failed[failed.length - 1].created_at, count: failed.length, last: failed[0], lastSuccess: i >= 0 ? done[i].created_at : null };
}

const kyiv = t => new Date(t).toLocaleString('ru-RU', { timeZone: 'Europe/Kiev', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export function failText(name, j, step) {
  return [`🔴 <b>Деплой ${name} не проходит</b>`, '',
    `С ${kyiv(j.since)} — ${j.count} неудачных запусков подряд${j.lastSuccess ? `, последний удачный — ${kyiv(j.lastSuccess)}` : ''}.`,
    step ? `Падает шаг: «${step}».` : '',
    'Пока это не исправлено, изменения не попадают к игрокам и на сайт (в том числе правки SEO-агента).',
    `Запуск: ${j.last.html_url}`].filter(Boolean).join('\n');
}
export const okText = name => `✅ Деплой ${name} снова проходит.`;

export async function tell(text) {
  if (!env.BOT_TOKEN) { console.log('::warning::no BOT_TOKEN — message not sent'); return 0; }
  let n = 0;
  for (const id of adminIds()) {
    const r = await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: id, text, parse_mode: 'HTML', disable_web_page_preview: true }) }).catch(() => null);
    if (r && r.ok) n++;
  }
  return n;
}

export async function run(now = Date.now()) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) { console.log('::warning::no GITHUB_TOKEN / GITHUB_REPOSITORY'); return 'missing'; }
  const stale = Number(env.STALE_HOURS || 24) * H;
  const file = env.DEPLOY_STATE_FILE || path.join(ROOT, 'ops/.deploy-state.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
  const today = new Date(now).toISOString().slice(0, 10); const out = [];
  for (const [wf, name] of WATCHED) {
    let j;
    try { const d = await gh(`/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${wf}/runs?branch=main&per_page=40`); j = judge(d.workflow_runs || []); }
    catch (e) { console.log(`::warning::${wf}: ${e.message}`); continue; }
    const s = st[wf] || {};
    if (j.state === 'failing' && now - Date.parse(j.since) >= stale) {
      if (s.alerted !== today) {
        let step = '';
        try { const jobs = await gh(`/repos/${env.GITHUB_REPOSITORY}/actions/runs/${j.last.id}/jobs`); for (const job of jobs.jobs || []) { const f = (job.steps || []).find(x => x.conclusion === 'failure'); if (f) { step = f.name; break; } } } catch (e) {}
        const n = await tell(failText(name, j, step)); st[wf] = { alerted: today, broken: true }; out.push(`${wf}: failing since ${j.since}, alert sent to ${n}`);
      } else out.push(`${wf}: failing, already told today`);
    } else if (j.state === 'ok' && s.broken) {
      const n = await tell(okText(name)); st[wf] = {}; out.push(`${wf}: works again, sent to ${n}`);
    } else out.push(`${wf}: ${j.state}${j.state === 'failing' ? ' (under ' + (stale / H) + ' h)' : ''}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st));
  console.log('deploy watch — ' + out.join('; '));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch(e => console.log('::warning::deploy watch: ' + e.message));
