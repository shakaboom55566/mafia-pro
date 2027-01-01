#!/usr/bin/env node
/* Checks ops/deploy-watch.mjs without network: judging runs (cancelled ignored), the 24 h grace, one alert a day with the failing
   step, the "works again" message. Run: node ops/test-deploy-watch.mjs */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; process.stdout.write('✗ ' + m + '\n'); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-dw-'));
Object.assign(process.env, { GITHUB_TOKEN: 'gh', GITHUB_REPOSITORY: 'o/r', BOT_TOKEN: 'bt', DEPLOY_STATE_FILE: path.join(tmp, 'd.json'), GH_API: 'http://gh', TG_API: 'http://tg' });
const W = await import('./deploy-watch.mjs');
const t = (d, h) => new Date(Date.UTC(2026, 11, d, h)).toISOString();
const R = (id, d, h, c) => ({ id, status: 'completed', conclusion: c, created_at: t(d, h), html_url: 'https://github.com/o/r/actions/runs/' + id });
// judge
let j = W.judge([R(5, 17, 9, 'cancelled'), R(4, 17, 8, 'failure'), R(3, 16, 20, 'failure'), R(2, 15, 10, 'success'), R(1, 14, 10, 'failure')]);
ok(j.state === 'failing' && j.count === 2 && j.since === t(16, 20) && j.last.id === 4 && j.lastSuccess === t(15, 10), 'judge: 2 failures since the last success, cancelled ignored');
ok(W.judge([R(3, 17, 9, 'cancelled'), R(2, 17, 8, 'success'), R(1, 16, 8, 'failure')]).state === 'ok', 'judge: a success after failures = ok');
// run
let runs = { 'pages.yml': [], 'backend.yml': [R(9, 16, 1, 'success')] }; const sent = [];
globalThis.fetch = async (url, o) => {
  if (url.startsWith('http://tg')) { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ ok: true }) }; }
  const m = /workflows\/([\w.]+)\/runs/.exec(url); if (m) return { ok: true, json: async () => ({ workflow_runs: runs[m[1]] }) };
  if (/runs\/\d+\/jobs/.test(url)) return { ok: true, json: async () => ({ jobs: [{ steps: [{ name: 'Checkout', conclusion: 'success' }, { name: 'Smoke test (engine + every screen in 5 languages)', conclusion: 'failure' }] }] }) };
  return { ok: false, status: 404 };
};
const log = console.log; console.log = () => {};
runs['pages.yml'] = [R(4, 16, 20, 'failure'), R(2, 16, 10, 'success')];
await W.run(Date.parse(t(17, 8))); ok(!sent.length, 'under 24 h: nothing yet');
runs['pages.yml'] = [R(5, 17, 21, 'failure'), R(4, 16, 20, 'failure'), R(2, 16, 10, 'success')];
await W.run(Date.parse(t(17, 22))); ok(sent.length === 1 && /Деплой сайта и приложения/.test(sent[0].text) && /2 неудачных запусков/.test(sent[0].text) && /«Smoke test/.test(sent[0].text) && /runs\/5/.test(sent[0].text) && sent[0].chat_id === '6462266188', 'over 24 h: alert with the step and the run');
await W.run(Date.parse(t(17, 23))); ok(sent.length === 1, 'not again the same day');
await W.run(Date.parse(t(18, 9))); ok(sent.length === 2, 'reminder the next day while broken');
runs['pages.yml'] = [R(6, 18, 12, 'success'), R(5, 17, 21, 'failure')];
await W.run(Date.parse(t(18, 13))); ok(sent.length === 3 && /снова проходит/.test(sent[2].text), 'works again');
await W.run(Date.parse(t(18, 14))); ok(sent.length === 3, 'and then quiet');
console.log = log; fs.rmSync(tmp, { recursive: true, force: true });
console.log(`deploy watch: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
