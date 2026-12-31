/* v92: the result of a game as an animated GIF, drawn by the worker itself (no canvas there).
   The best player (MVP) gets a big card that turns over, the second and the third — smaller ones, the others — a line each.
   The moving picture at the top, the role cards and the letters are made beforehand (gen-result-gif.mjs → result-gif.gen.js); here they are
   put together as small pictures that appear one after another. About ten milliseconds per game. */
import { W, AH, ART, FONTS, ROLES, TXT, CARDS } from './result-gif.gen.js';

/* ---------- GIF: LZW for one picture ---------- */
export function lzw(px, min = 7) {
  const out = new Uint8Array(px.length + (px.length >> 2) + 64); let o = 1, acc = 0, nb = 0, blk = 0; out[0] = min; const SZ = 1 << 14, keys = new Int32Array(SZ).fill(-1), vals = new Int16Array(SZ);
  const clear = 1 << min, end = clear + 1; let size = min + 1, next = end + 1; let start = o; o++;
  const byte = b => { out[o++] = b; if (++blk === 255) { out[start] = 255; start = o++; blk = 0; } };
  const put = c => { acc |= c << nb; nb += size; while (nb >= 8) { byte(acc & 255); acc >>>= 8; nb -= 8; } };
  put(clear); let cur = px[0];
  for (let i = 1; i < px.length; i++) {
    const c = px[i], k = cur << 8 | c; let h = (k * 40503 >>> 4) & SZ - 1; while (keys[h] !== -1 && keys[h] !== k) h = h + 1 & SZ - 1;
    if (keys[h] === k) { cur = vals[h]; continue; }
    put(cur); if (next < 4096) { keys[h] = k; vals[h] = next++; if (next - 1 === 1 << size && size < 12) size++; } else { put(clear); keys.fill(-1); size = min + 1; next = end + 1; } cur = c;
  }
  put(cur); if (next === 1 << size && size < 12) size++; put(end); if (nb > 0) byte(acc & 255);
  if (blk) { out[start] = blk; out[o++] = 0; } else out[start] = 0; return out.slice(0, o);
}
export function unlzw(d, n) { // back to the pixels: only for the card that turns over
  const out = new Uint8Array(n), min = d[0], clear = 1 << min, end = clear + 1, pre = new Int16Array(4096), suf = new Uint8Array(4096), len = new Int16Array(4096); for (let i = 0; i < clear; i++) { suf[i] = i; len[i] = 1; pre[i] = -1; }
  let p = 1, left = d[p++], acc = 0, nb = 0, size = min + 1, next = end + 1, prev = -1, o = 0;
  for (;;) {
    while (nb < size) { if (!left) { left = d[p++]; if (!left) return out; } acc |= d[p++] << nb; nb += 8; left--; }
    const c = acc & (1 << size) - 1; acc >>>= size; nb -= size; if (c === clear) { size = min + 1; next = end + 1; prev = -1; continue; } if (c === end) return out;
    const known = c < next; let k = known ? c : prev, l = len[k], q = o + l - 1; while (k >= 0) { if (q < n) out[q] = suf[k]; q--; k = pre[k]; } const first = out[o]; if (!known) { if (o + l < n) out[o + l] = first; l++; }
    if (prev >= 0 && next < 4096) { pre[next] = prev; suf[next] = first; len[next] = len[prev] + 1; next++; if (next === 1 << size && size < 12) size++; } o += l; prev = c;
  }
}
const b64 = s => { const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a; };
const u16 = n => [n & 255, n >> 8 & 255];

/* ---------- colours: 0 — transparent, 1…54 — the lines and the letters, 55…126 — the picture ---------- */
export const ART_BASE = 55; const BG = [[17, 14, 22], [26, 22, 33]]; const INK = { cream: [244, 236, 222], gold: [240, 205, 122], red: [236, 104, 100], green: [150, 220, 160], violet: [190, 160, 250], muted: [150, 142, 160] }; const NAMES = Object.keys(INK);
const uiPal = () => { const p = [[0, 0, 0], ...BG]; for (const b of BG) for (const n of NAMES) for (const k of [.36, .7, 1]) p.push(b.map((x, i) => Math.round(x + (INK[n][i] - x) * k))); while (p.length < ART_BASE) p.push([0, 0, 0]); return p; };
const ink = (row, name) => 3 + (row * NAMES.length + NAMES.indexOf(name)) * 3;

const cache = {}; const font = n => cache[n] || (cache[n] = Object.assign({}, FONTS[n], { b: b64(FONTS[n].d) }));
/* letters the fonts have; fancy Unicode names become plain ones, emoji are dropped */
export function clean(s) { const g = FONTS.small.g; return [...String(s == null ? '' : s).normalize('NFKC')].filter(c => c === ' ' || Object.prototype.hasOwnProperty.call(g, c)).join('').replace(/ +/g, ' ').trim(); }
const width = (f, s) => { let w = 0; for (const c of s) w += c === ' ' ? f.sp : (f.g[c] || [0, 0, 0])[2]; return w; };
const fit = (f, s, max) => { if (width(f, s) <= max) return s; while (s && width(f, s + '…') > max) s = s.slice(0, -1); return s.trim() + '…'; };
function text(px, h, f, s, x, y, col, over, sw = W) { for (const c of s) { if (c === ' ') { x += f.sp; continue; } const g = f.g[c]; if (!g) continue; const [at, w, adv] = g; for (let i = 0, n = w * f.h; i < n; i++) { const v = f.b[at + (i >> 2)] >> (i & 3) * 2 & 3; if (!v) continue; const X = x - 2 + i % w, Y = y + (i / w | 0); if (X >= 0 && X < sw && Y >= 0 && Y < h) { const p = Y * sw + X; if (over) { if (v > 1) px[p] = col; } else if (px[p] < col + v - 1) px[p] = col + v - 1; } } x += adv; } return x; }

const card = (id, k) => { const c = (CARDS[id] || CARDS.back)[k]; return { pal: b64(c[0]), data: b64(c[1]) }; };
const L = { x: 160, y: 50, w: 220, h: 276 }, S2 = { x: 8, y: 122, w: 140, h: 180 }, S3 = { x: 392, y: 122, w: 140, h: 180 }, PH = 404;

/* g: { side, lang, classic, host, bot, players: [{ seat, name, roleId, won, points, side }] } → Uint8Array */
export function resultGif(g) {
  const T = TXT[g.lang] || TXT.ru, R = ROLES[g.lang] || ROLES.ru, side = ['mafia', 'city'].includes(g.side) ? g.side : 'neutral', A = ART[side]; const ps = g.players.slice().sort((a, b) => (b.points || 0) - (a.points || 0) || a.seat - b.seat).slice(0, 40), rest = ps.slice(3);
  const TH = 86, RH = 42, FH = 44, PY = AH + TH, RY = PY + PH, H = RY + RH * rest.length + FH; const parts = []; let len = 0; const add = a => { const u = a instanceof Uint8Array ? a : new Uint8Array(a); parts.push(u); len += u.length; };
  const pal = uiPal().concat(A.pal); while (pal.length < 128) pal.push([0, 0, 0]);
  add([71, 73, 70, 56, 57, 97, ...u16(W), ...u16(H), 0xf6, 1, 0]); add(pal.flat()); add([33, 255, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0]);
  /* one picture: where, how long it stays before the next (1/100 s), its own colours if any, tr — colour 0 is transparent */
  const put = (data, x, y, w, h, delay, tr, own) => { add([33, 249, 4, tr ? 5 : 4, ...u16(delay), 0, 0]); add([44, ...u16(x), ...u16(y), ...u16(w), ...u16(h), own ? 0x80 | (own.length === 192 ? 5 : 6) : 0]); if (own) add(own); add(data); };
  const img = (data, y, h, delay, tr) => put(data, 0, y, W, h, delay, tr);
  const F = A.f.map(b64); const big = font('big'), mid = font('mid'), small = font('small');
  const plain = (h, c) => new Uint8Array(W * h).fill(c); let step = 0; const art = d => { step++; const k = step % 8; img(F[k === 0 ? 8 : k], 0, AH, d, true); };
  const label = p => `${p.seat} · ${clean(p.name) || '—'}`, ptsOf = p => `${p.points > 0 ? '+' : ''}${p.points || 0}`, ptsInk = p => (p.points > 0 ? 'green' : p.points < 0 ? 'red' : 'muted'), roleInk = p => (p.side === 'mafia' ? 'red' : p.side === 'city' ? 'gold' : 'violet');
  // the still page first: the picture, the title, the empty room for the cards and the lines
  const top = plain(TH, 1); const title = fit(big, T.win[side], W - 24); text(top, TH, big, title, Math.round((W - width(big, title)) / 2), 2, ink(0, side === 'mafia' ? 'red' : side === 'city' ? 'gold' : 'violet'));
  const sub = `${g.classic ? T.classic : T.role} · ${T.n.replace('{n}', ps.length)}`; text(top, TH, small, sub, Math.round((W - width(small, sub)) / 2), 55, ink(0, 'muted'));
  img(F[0], 0, AH, 3); img(lzw(plain(H - AH, 1)), AH, H - AH, 3); img(lzw(top), AH, TH, 6); art(8);

  const pal64 = c => { const p = new Uint8Array(192); p.set(c.pal); p.set(BG[0], 186); return p; }; // 62 colours of the card, 62 — the background
  const words = (p, r, roleY) => { // the role on the card's plate; the name and the points under the card
    const w = r.w + (r === L ? 0 : 12), x = r === L ? r.x : r === S2 ? 2 : W - 2 - w, h = PH - r.y - roleY; const px = new Uint8Array(w * h), mid0 = (f, s, y, col, max) => { s = fit(f, s, max); text(px, h, f, s, Math.round((w - width(f, s)) / 2), y, col, false, w); };
    const role = clean(R[p.roleId] || ''); if (role) mid0(small, role, 0, ink(0, roleInk(p)), r.w - 14); const y = r.h - roleY; const f = r === L ? mid : small; mid0(f, label(p), y + 8, ink(0, 'cream'), w); mid0(mid, ptsOf(p), y + (r === L ? 38 : 32), ink(0, ptsInk(p)), w); return { d: lzw(px), x, y: PY + r.y + roleY, w, h };
  };
  const medal = (n, r, name) => { const w = 34, px = new Uint8Array(w * w); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if ((x - 17) ** 2 + (y - 17) ** 2 <= 226) px[y * w + x] = ink(0, name) + 1; const s = String(n); text(px, w, mid, s, Math.round(17 - width(mid, s) / 2), 2, 1, true, w); put(lzw(px), r.x + r.w / 2 - 17, PY + r.y - 24, w, w, 4, true); };
  for (const [i, r, name] of [[2, S3, 'red'], [1, S2, 'muted']]) if (ps[i]) { // the third, the second: the back, then the face
    const back = card('back', 'S'), c = card(ps[i].roleId, 'S'); put(back.data, r.x, PY + r.y, r.w, r.h, 16, false, pal64(back)); art(10); put(c.data, r.x, PY + r.y, r.w, r.h, 4, false, pal64(c)); medal(i + 1, r, name); const t = words(ps[i], r, 144); put(t.d, t.x, t.y, t.w, t.h, 30, true); art(6);
  }
  const mvp = ps[0]; let ring = null;
  if (mvp) { // the big card turns over, a light runs across it
    const back = card('back', 'L'), c = card(mvp.roleId, 'L'), n = L.w * L.h, P1 = pal64(back), P2 = pal64(c); const bp = unlzw(back.data, n), cp = unlzw(c.data, n); const at = [L.x, PY + L.y, L.w, L.h];
    const turn = (px, k) => { const o = new Uint8Array(n).fill(62), w = Math.round(L.w * k), x0 = (L.w - w) >> 1; const map = new Int16Array(w); for (let x = 0; x < w; x++) map[x] = Math.min(L.w - 1, x / k | 0); for (let y = 0; y < L.h; y++) { const a = y * L.w; for (let x = 0; x < w; x++) o[a + x0 + x] = px[a + map[x]]; } return lzw(o, 6); };
    put(back.data, ...at, 45, false, P1); art(20); put(turn(bp, .55), ...at, 5, false, P1); put(turn(bp, .12), ...at, 5, false, P1); put(turn(cp, .55), ...at, 5, false, P2); put(c.data, ...at, 5, false, P2);
    const mv = new Uint8Array(W * 46), s = 'MVP'; text(mv, 46, big, s, Math.round((W - width(big, s)) / 2), -4, ink(0, 'gold')); for (const d of [-1, 1]) for (let x = 0; x < 90; x++) for (let y = 0; y < 2; y++) mv[(22 + y) * W + W / 2 + d * (64 + x) | 0] = ink(0, 'gold') + (x < 30 ? 2 : x < 60 ? 1 : 0); put(lzw(mv), 0, PY + 2, W, 46, 5, true);
    const P3 = new Uint8Array(384); P3.set(P2); for (let i = 0; i < 192; i++) P3[192 + i] = P2[i] + (255 - P2[i]) * .42; // the same colours, lit
    for (let k = 0; k < 5; k++) { const o = cp.slice(); const m = -60 + k * 92; for (let y = 0; y < L.h; y++) { const a = m + (L.h - y) * .35; for (let x = Math.max(0, a | 0), e = Math.min(L.w, a + 44); x < e; x++) o[y * L.w + x] += 64; } put(lzw(o), ...at, 6, false, P3); } put(c.data, ...at, 4, false, P2);
    const t = words(mvp, L, 230); put(t.d, t.x, t.y, t.w, t.h, 20, true);
    const rw = L.w + 12, rh = L.h + 12; ring = [0, 1, 2].map(v => { const px = new Uint8Array(rw * rh); for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const d = Math.min(x, y, rw - 1 - x, rh - 1 - y); if (d < 6) px[y * rw + x] = d < 2 ? (v > 1 ? ink(0, 'gold') : 1) : d < 4 ? ink(0, 'gold') + (v > 1 ? 1 : 0) : ink(0, 'gold') + (v ? 2 : 1); } return lzw(px); }); // a golden glow around it that breathes
  }
  let beat = 0; const glow = () => { if (ring) put(ring[[0, 1, 2, 1][beat++ >> 1 & 3]], L.x - 6, PY + L.y - 6, L.w + 12, L.h + 12, 2, true); };
  rest.forEach((p, i) => { // the others: the place, the seat, the name, the role, the points
    const b = i % 2 ? 0 : 1, px = plain(RH, b + 1), s = String(i + 4); text(px, RH, mid, s, Math.round(26 - width(mid, s) / 2), 6, ink(b, 'muted'));
    const name = clean(p.name) || `№${p.seat}`, pts = ptsOf(p), px0 = W - 16 - width(mid, pts); text(px, RH, mid, pts, px0, 6, ink(b, ptsInk(p)));
    text(px, RH, small, `${p.seat}`, 52, 10, ink(b, 'muted')); text(px, RH, mid, fit(mid, name, 226), 82, 6, ink(b, p.won ? 'cream' : 'muted')); const role = clean(R[p.roleId] || ''); if (role) text(px, RH, small, fit(small, role, px0 - 334), 322, 10, ink(b, roleInk(p)));
    img(lzw(px), RY + RH * i, RH, 4); glow(); art(rest.length > 11 ? 4 : 8);
  });
  const foot = plain(FH, 1); const host = g.host ? T.host.replace('{name}', clean(g.host) || '—') : T.noHost; const me = '@' + (g.bot || 'mafiaprof_bot'); text(foot, FH, small, me, W - 16 - width(small, me), 11, ink(0, 'gold')); text(foot, FH, small, fit(small, host, W - 60 - width(small, me)), 16, 11, ink(0, 'muted')); img(lzw(foot), H - FH, FH, 4);
  const hold = 40 + (8 - step % 8) % 8; for (let i = 0; i < hold; i++) { glow(); art(12); } // the finished page stays for about six seconds
  add([59]); const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export const winText = (lang, side) => (TXT[lang] || TXT.ru).win[['mafia', 'city'].includes(side) ? side : 'neutral'];
export const roleText = (lang, id) => (ROLES[lang] || ROLES.ru)[id] || '';
