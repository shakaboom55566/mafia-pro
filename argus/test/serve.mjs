/* A local copy of how mafiapro.app serves the site: the files of argus/ under /argus/ with the headers of site/_headers applied by
   Cloudflare's rules (every matching rule in file order; "! Name" removes a header set by an earlier rule). The page is therefore tested
   under the real Content-Security-Policy and Permissions-Policy, and the test also sees that the rest of the site keeps its camera ban.
   node argus/test/serve.mjs [port] */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'video/webm' };

export function parseHeaders(text) {
  const rules = []; let cur = null;
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) { cur = { pattern: raw.trim(), set: {}, unset: [] }; rules.push(cur); continue; }
    const line = raw.trim(); if (!cur) continue;
    if (line.startsWith('! ')) { cur.unset.push(line.slice(2).trim().toLowerCase()); continue; }
    const i = line.indexOf(':'); if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim(); cur.set[k] = cur.set[k] ? cur.set[k] + ', ' + v : v; }
  }
  return rules;
}
const toRe = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+') + '$');
export function headersFor(rules, pathname) {
  const h = {}, mine = new Set();
  for (const r of rules) {
    if (!toRe(r.pattern).test(pathname)) continue;
    for (const k of r.unset) delete h[k];
    for (const [k, v] of Object.entries(r.set)) { if (mine.has(k) && h[k]) h[k] += ', ' + v; else { h[k] = v; mine.add(k); } }
  }
  return h;
}

/* site: a folder with the built website (node seo/build-site.mjs <folder>) — its pages are then served too, under the same headers */
export function serve(port = 0, { site = null } = {}) {
  const rules = parseHeaders(fs.readFileSync(path.join(ROOT, 'site/_headers'), 'utf8'));
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
    const head = headersFor(rules, p);
    if (p === '/') { res.writeHead(200, { ...head, 'content-type': MIME['.html'] }); return res.end('<!doctype html><title>game</title><p>the game page stands here'); }
    if (p === '/argus') { res.writeHead(307, { location: '/argus/' }); return res.end(); }
    if (!p.startsWith('/argus/')) {
      const f = site && path.join(site, path.normalize(p.endsWith('/') ? p + 'index.html' : p));
      if (!f || !f.startsWith(path.resolve(site) + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, head); return res.end('not found'); }
      res.writeHead(200, { ...head, 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(res);
    }
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, 'argus', path.normalize(p.slice(7)));
    if (!f.startsWith(path.join(ROOT, 'argus') + path.sep) || /[\\/]test[\\/]/.test(f) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, head); return res.end('not found'); }
    res.writeHead(200, { ...head, 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(ok => srv.listen(port, '127.0.0.1', () => ok({ srv, port: srv.address().port, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise(r => srv.close(r)) })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) serve(Number(process.argv[2]) || 8787).then(s => console.log(`Argus GMM: ${s.url}/argus/`));
