/* Argus GMM — the logic. No DOM, no network: every function here also runs in node (argus/test/brain.test.mjs).

   sample (from sense.js, ~15 per second) → Exposure (one shown material) → features → interest 0..1
   → Profile (statistics per key) → what to show next, who the viewer is, what the personal page looks like. */

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const sigmoid = z => 1 / (1 + Math.exp(-z));
export const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/* ───────── random with a seed (tests repeat exactly) ───────── */
export function rng(seed = Date.now()) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.normal = () => { let u = 0, v = 0; while (u === 0) u = f(); while (v === 0) v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  f.gamma = k => { // Marsaglia–Tsang
    if (k < 1) return f.gamma(k + 1) * Math.pow(f() || 1e-9, 1 / k);
    const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) { let x, v; do { x = f.normal(); v = 1 + c * x; } while (v <= 0); v = v * v * v; const u = f(); if (u < 1 - 0.0331 * x * x * x * x || Math.log(u || 1e-12) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; }
  };
  f.beta = (a, b) => { const x = f.gamma(a), y = f.gamma(b); return x / (x + y || 1e-9); };
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  return f;
}

/* ───────── the viewer's own neutral face: every expression is measured against it ───────── */
const EXPR = ['smile', 'browUp', 'browDown', 'eyeWide', 'frown', 'sneer', 'scale', 'yaw', 'pitch'], POSE = new Set(['scale', 'yaw', 'pitch']);
export class Baseline {
  constructor(saved) { this.n = 0; this.m = {}; this.blinkPerMin = 0; this._bt = 0; this._bn = 0; this._closed = false; for (const k of EXPR) this.m[k] = 0; if (saved) Object.assign(this, saved); }
  /* the first seconds (calibration) set the neutral level. Afterwards posture (head angle, distance) is followed over minutes;
     an expression level goes down quickly and up very slowly — a long smile must not become the new «neutral» */
  add(s, dt) {
    if (!s || !s.present) return;
    this.n += dt;
    for (const k of EXPR) if (typeof s[k] === 'number') { const a = this.n < 4 ? dt / this.n : POSE.has(k) ? dt / 180 : s[k] < this.m[k] ? dt / 20 : dt / 600; this.m[k] += (s[k] - this.m[k]) * Math.min(1, a); }
    const closed = s.eyesClosed > 0.55; if (closed && !this._closed) this._bn++; this._closed = closed; this._bt += dt;
    if (this._bt >= 20) { const r = this._bn / this._bt * 60; this.blinkPerMin = this.blinkPerMin ? this.blinkPerMin * 0.7 + r * 0.3 : r; this._bt = 0; this._bn = 0; }
  }
  ready() { return this.n >= 1.5; }
  /* how far above the neutral level, 0..1 */
  rel(s, k, gain = 0.55, dead = 0.04) { return clamp((s[k] - this.m[k] - dead) / gain); }
  /* 1 = the face is turned to the screen as during calibration, 0 = turned away */
  facing(s) {
    const dy = Math.abs(s.yaw - this.m.yaw), dp = Math.abs(s.pitch - this.m.pitch);
    return Math.min(1 - clamp((dy - 16) / 22), 1 - clamp((dp - 13) / 17));
  }
  toJSON() { return { n: Math.min(this.n, 4), m: this.m, blinkPerMin: this.blinkPerMin }; }
}

/* is the viewer looking at the material right now: the face is there, turned to the screen, the gaze is not elsewhere */
export const attending = (s, base, onCard = null) => !!(s && s.present && base.facing(s) >= 0.5 && onCard !== false && !s.lookAway);

/* ───────── one shown material ───────── */
export class Exposure {
  /* camera: samples will come; ref: the viewer's usual time per material, seconds */
  constructor({ camera = true, ref = 5 } = {}) {
    Object.assign(this, { camera, ref, dur: 0, presentT: 0, attT: 0, smile: 0, surprise: 0, neg: 0, lean: 0, peakSmile: 0, awayCount: 0, firstAwayAt: null, _awayRun: 0, _wasAtt: false, _counted: false, blinks: 0, _closed: false, closedRun: 0, expanded: false, skipped: false, hoverT: 0, endedBy: null });
  }
  /* s: sample or null (no camera); onCard: true / false / null — where the gaze is, when it is known; hover: the pointer is on the material */
  add(s, dt, base, { onCard = null, hover = false } = {}) {
    this.dur += dt; if (hover) this.hoverT += dt;
    if (!this.camera) return false;
    let att = false;
    if (s && s.present) {
      this.presentT += dt;
      const closed = s.eyesClosed > 0.55; if (closed && !this._closed) this.blinks++; this._closed = closed; this.closedRun = closed ? this.closedRun + dt : 0;
      att = attending(s, base, onCard) && this.closedRun < 0.8;
      if (att) {
        this.attT += dt;
        const sm = base.rel(s, 'smile'), su = Math.max(base.rel(s, 'browUp', 0.5), base.rel(s, 'eyeWide', 0.45)), ng = Math.max(base.rel(s, 'browDown', 0.5), base.rel(s, 'frown', 0.45), base.rel(s, 'sneer', 0.45));
        this.smile += sm * dt; this.surprise += su * dt; this.neg += ng * dt; this.peakSmile = Math.max(this.peakSmile, sm);
        if (base.m.scale > 0) this.lean += (s.scale / base.m.scale - 1) * dt;
      }
    }
    if (att) { this._awayRun = 0; this._wasAtt = true; this._counted = false; }
    else {
      this._awayRun += dt;
      if (this._awayRun >= 0.35 && !this._counted && this._wasAtt) { this._counted = true; this.awayCount++; if (this.firstAwayAt == null) this.firstAwayAt = Math.max(0, this.dur - this._awayRun); }
    }
    return att;
  }
  awayRun() { return this._awayRun; }
  /* the numbers the interest is computed from; null = this signal does not exist in this mode */
  features(base) {
    const d = Math.max(this.dur, 1e-3), a = Math.max(this.attT, 1e-3), cam = this.camera;
    const action = this.expanded ? 1 : this.skipped ? (this.dur < this.ref * 0.5 ? -1 : -0.4) : (!cam && this.hoverT / d > 0.5 ? 0.5 : 0);
    const rate = this.blinks / d * 60;
    return {
      attn: cam ? clamp(this.attT / d) : null,
      dwell: Math.tanh((this.dur - this.ref) / this.ref),
      smile: cam ? clamp(this.smile / a) : null,
      surprise: cam ? clamp(this.surprise / a) : null,
      neg: cam ? clamp(this.neg / a) : null,
      lean: cam ? clamp(this.lean / a * 6, -1, 1) : null,
      away: cam ? clamp(this.awayCount / (d / 8)) : null,
      action,
      blink: cam && base && base.blinkPerMin > 0 && this.dur >= 6 ? clamp((base.blinkPerMin - rate) / base.blinkPerMin, -1, 1) : null,
      /* how much this observation is worth: a glance of one second or a face half out of the frame counts less */
      conf: (cam ? clamp(this.presentT / d) : 0.35) * Math.min(1, this.dur / 3),
    };
  }
}

/* ───────── interest: one number 0..1 from the features ───────── */
export const FEATS = ['attn', 'dwell', 'smile', 'surprise', 'neg', 'lean', 'away', 'action', 'blink'];
export const PRIOR_W = { bias: -2.2, attn: 2.4, dwell: 1.1, smile: 1.7, surprise: 0.8, neg: -1.5, lean: 0.8, away: -1.2, action: 1.4, blink: 0.3 };
/* without a camera only the time and the actions exist — they carry the whole answer */
export const NOCAM_W = { bias: -0.3, dwell: 2.2, action: 1.7 };

export class Scorer {
  constructor(saved) { this.w = { ...PRIOR_W }; this.labels = 0; this.hits = 0; if (saved) { Object.assign(this.w, saved.w || {}); this.labels = saved.labels || 0; this.hits = saved.hits || 0; } }
  z(f) { if (f.attn == null) return NOCAM_W.bias + NOCAM_W.dwell * f.dwell + NOCAM_W.action * f.action; let z = this.w.bias; for (const k of FEATS) if (f[k] != null) z += this.w[k] * f[k]; return z; }
  interest(f) { return sigmoid(this.z(f)); }
  /* the viewer corrected Argus («верно» / «мимо»): one step of logistic regression, pulled back to the starting weights */
  learn(f, liked, lr = 0.25) {
    if (f.attn == null) return;
    const p = this.interest(f); this.labels++; if ((p >= 0.5) === !!liked) this.hits++;
    const g = (liked ? 1 : 0) - p;
    this.w.bias += lr * (g - 0.02 * (this.w.bias - PRIOR_W.bias));
    for (const k of FEATS) if (f[k] != null) this.w[k] += lr * (g * f[k] - 0.02 * (this.w[k] - PRIOR_W[k]));
  }
  accuracy() { return this.labels ? this.hits / this.labels : null; }
  toJSON() { return { w: this.w, labels: this.labels, hits: this.hits }; }
}

/* ───────── statistics per key ─────────
   key = "<facet>:<value>": topic:coffee, domain:food, format:video, who:masters, mood:calm, hue:blue, tone:dark, sat:vivid, temp:warm, style:neon */
const blank = () => ({ n: 0, w: 0, s: 0, attn: 0, smile: 0, neg: 0, away: 0, skip: 0, cold: 0, coldS: 0, how: null, last: 0 });
export class Profile {
  constructor(saved) { this.keys = {}; this.total = 0; this.wsum = 0; this.ssum = 0; if (saved) { this.keys = saved.keys || {}; this.total = saved.total || 0; this.wsum = saved.wsum || 0; this.ssum = saved.ssum || 0; } }
  k(key) { return this.keys[key] || (this.keys[key] = blank()); }
  get(key) { return this.keys[key] || null; }
  /* how: 'exploit' (Argus expected interest) | 'explore' (random look around) | 'probe' (a hypothesis being tested) | 'gaze' (the viewer's glance chose it) */
  record(keys, f, interest, { how = 'exploit', at = Date.now() } = {}) {
    const c = f.conf; this.total++; this.wsum += c; this.ssum += c * interest;
    for (const key of keys) {
      const k = this.k(key);
      if (!k.n) k.how = how;
      k.n++; k.w += c; k.s += c * interest; k.last = at;
      if (f.attn != null) { k.attn += c * f.attn; k.smile += c * f.smile; k.neg += c * f.neg; k.away += c * f.away; }
      if (f.action < 0) k.skip += 1;
    }
  }
  /* a glance that was not a full view (cold start tile, a teaser): a light pseudo-observation */
  hint(keys, interest, weight = 0.6) { for (const key of keys) { const k = this.k(key); k.cold += weight; k.coldS += weight * interest; } }
  overall() { return this.wsum > 0 ? this.ssum / this.wsum : 0.5; }
  /* sum of interest and weight behind a key; a hint fades as real viewings arrive (after three of them it weighs a quarter) */
  sw(key) { const k = this.keys[key]; if (!k) return [0, 0]; const fade = 1 / (1 + k.w); return [k.s + k.coldS * fade, k.w + k.cold * fade]; }
  mean(key) { const [s, w] = this.sw(key); return w > 0 ? s / w : null; }
  /* Beta posterior of the interest in this key (flat prior) */
  ab(key) { const [s, w] = this.sw(key); return [1 + s, 1 + (w - s)]; }
  stat(key) {
    const k = this.keys[key]; if (!k) return null; const w = k.w || 1e-9;
    return { key, n: k.n, interest: this.mean(key), attn: k.w ? k.attn / w : null, smile: k.w ? k.smile / w : null, neg: k.w ? k.neg / w : null, away: k.w ? k.away / w : null, skip: k.n ? k.skip / k.n : 0, how: k.how, lift: this.mean(key) - this.overall() };
  }
  list(prefix, minN = 1) { return Object.keys(this.keys).filter(k => k.startsWith(prefix + ':') && this.keys[k].n >= minN).map(k => this.stat(k)); }
  toJSON() { return { keys: this.keys, total: this.total, wsum: this.wsum, ssum: this.ssum }; }
}

/* ───────── what to show next ───────── */
/* interest expected from a topic that was never shown: its field, mood and kind of people already tell something */
export function predictTopic(t, p) {
  const parts = [[`domain:${t.domain}`, 3], [`mood:${t.mood}`, 1], t.who ? [`who:${t.who}`, 1.5] : null].filter(Boolean);
  let num = 0, den = 0, support = 0;
  for (const [key, wt] of parts) { const w = p.sw(key)[1]; if (w <= 0) continue; const conf = w / (w + 1.5); num += wt * conf * p.mean(key); den += wt * conf; support += w; }
  const o = p.overall();
  return { pred: den > 0 ? (num + 0.6 * o) / (den + 0.6) : o, support };
}

/* topics: the catalogue; recent: ids of the last shown topics (newest last) */
export function chooseTopic(topics, p, { recent = [], rand = rng(), exploreRate, probeRate = 0.16 } = {}) {
  const lastT = new Set(recent.slice(-5)), byId = Object.fromEntries(topics.map(t => [t.id, t]));
  const lastD = recent.slice(-2).map(id => byId[id] && byId[id].domain);
  const fresh = topics.filter(t => !lastT.has(t.id) && !(lastD.length === 2 && lastD[0] === t.domain && lastD[1] === t.domain)), pool = fresh.length ? fresh : topics;
  const seen = t => (p.get(`topic:${t.id}`) || {}).n || 0;
  /* early in the acquaintance Argus mostly looks around; later it mostly shows what works */
  const eRate = exploreRate != null ? exploreRate : p.total < 8 ? 0.6 : p.total < 20 ? 0.3 : 0.18;
  const r = rand();
  if (r < eRate) {
    /* look around: the fields seen least, then the topics seen least */
    const dn = {}; for (const t of topics) dn[t.domain] = (dn[t.domain] || 0) + seen(t);
    const minD = Math.min(...pool.map(t => dn[t.domain])); const inD = pool.filter(t => dn[t.domain] === minD);
    const minN = Math.min(...inD.map(seen)); return { topic: rand.pick(inD.filter(t => seen(t) === minN)), how: 'explore' };
  }
  if (r < eRate + probeRate && p.total >= 4) {
    /* test a hypothesis: the never-shown topic with the highest expected interest */
    const unseen = pool.filter(t => !seen(t)).map(t => ({ t, ...predictTopic(t, p) })).filter(x => x.support > 0).sort((a, b) => b.pred - a.pred);
    if (unseen.length) return { topic: rand.pick(unseen.slice(0, 3)).t, how: 'probe', pred: unseen[0].pred };
  }
  /* Thompson sampling: draw a plausible interest for every topic from what is known, take the best draw */
  let best = null, bs = -1;
  for (const t of pool) {
    const [a, b] = p.ab(`topic:${t.id}`), [c, d] = p.ab(`domain:${t.domain}`), [e, g] = p.ab(`mood:${t.mood}`);
    const s = 0.55 * rand.beta(a, b) + 0.33 * rand.beta(c, d) + 0.12 * rand.beta(e, g);
    if (s > bs) { bs = s; best = t; }
  }
  return { topic: best || rand.pick(topics), how: 'exploit' };
}

/* which form the next material takes; every ~6th one is a pure style card (colour and style without a subject) */
export function chooseFormat(p, { rand = rng(), available = ['article', 'photo', 'video'], sinceStyle = 0 } = {}) {
  if (sinceStyle >= 5 && rand() < 0.5 || sinceStyle >= 8) return 'style';
  let best = available[0], bs = -1;
  for (const f of available) { const [a, b] = p.ab(`format:${f}`); const s = rand.beta(a, b) + (f === 'article' ? 0.03 : 0); if (s > bs) { bs = s; best = f; } }
  return best;
}

/* ───────── reading the profile ───────── */
const label = (cat, key) => cat.label(key);

/* who the viewer is: shares of the audience archetypes */
export function segments(p, cat) {
  const o = p.overall(), v = {};
  for (const d of cat.domains) { const m = p.mean(`domain:${d.id}`); v[d.id] = m == null ? 0 : m - o; }
  /* an archetype is made by what a person is drawn to; what leaves them cold counts against it only lightly */
  const sc = cat.archetypes.map(a => { let num = 0, den = 0; for (const [d, w] of Object.entries(a.domains)) { const x = v[d] || 0; num += w * (x > 0 ? x : 0.3 * x); den += w; } return { id: a.id, ru: a.ru, about: a.about, score: num / den }; });
  const T = 0.07, mx = Math.max(...sc.map(s => s.score)), ex = sc.map(s => Math.exp((s.score - mx) / T)), sum = ex.reduce((a, b) => a + b, 0);
  sc.forEach((s, i) => { s.share = ex[i] / sum; });
  const seenD = cat.domains.filter(d => (p.get(`domain:${d.id}`) || {}).n).length;
  return { list: sc.sort((a, b) => b.share - a.share), confidence: clamp(Math.min(p.total / 40, seenD / cat.domains.length)), seenDomains: seenD };
}

export const topKeys = (p, prefix, n = 5, minN = 1) => p.list(prefix, minN).sort((a, b) => b.interest - a.interest).slice(0, n);

/* «хочет, но ещё не знает»: found = Argus brought it itself and the reaction was above the viewer's usual; next = not shown yet, expected high */
export function latent(p, cat, n = 5) {
  const o = p.overall();
  const found = p.list('topic').filter(s => (s.how === 'explore' || s.how === 'probe') && s.interest >= Math.max(0.55, o + 0.1)).sort((a, b) => b.interest - a.interest).slice(0, n);
  const next = cat.topics.filter(t => !(p.get(`topic:${t.id}`) || {}).n).map(t => ({ topic: t, ...predictTopic(t, p) })).filter(x => x.support >= 1 && x.pred >= o + 0.04).sort((a, b) => b.pred - a.pred).slice(0, n);
  return { found, next };
}

/* colour and style: what makes the viewer smile and stay, and where the viewer is lost */
export function palette(p) {
  const all = ['hue', 'tone', 'sat', 'temp', 'style'].flatMap(f => p.list(f, 2));
  const joy = s => 0.55 * s.interest + 0.45 * Math.min(1, (s.smile || 0) * 2.5), loss = s => 0.6 * (s.away || 0) + 0.25 * s.skip + 0.15 * Math.min(1, (s.neg || 0) * 2.5) + 0.3 * Math.max(0, -s.lift);
  const o = p.overall();
  return {
    joy: all.filter(s => s.lift > 0.02).map(s => ({ ...s, joy: joy(s) })).sort((a, b) => b.joy - a.joy).slice(0, 5),
    lose: all.filter(s => s.lift < -0.02 || (s.away || 0) > 0.45).map(s => ({ ...s, loss: loss(s) })).sort((a, b) => b.loss - a.loss).slice(0, 5),
    overall: o, known: all.length,
  };
}

/* where the viewer is lost: any key, not only colours */
export function lossZones(p, n = 6) {
  return Object.keys(p.keys).filter(k => p.keys[k].n >= 2).map(k => p.stat(k)).map(s => ({ ...s, loss: 0.5 * (s.away || 0) + 0.3 * s.skip + 0.2 * Math.min(1, (s.neg || 0) * 2.5) + 0.5 * Math.max(0, -s.lift) }))
    .filter(s => s.lift < -0.03).sort((a, b) => b.loss - a.loss).slice(0, n);
}

/* ───────── habits: how this person watches ───────── */
export const DEF_REF = { article: 9, photo: 5, style: 4, video: 10 };
export class Habits {
  constructor(saved) { Object.assign(this, { durs: [], spans: [], decisions: [], blinks: [], sessions: 0, seconds: 0, views: 0, formats: {}, fd: {}, curve: [] }, saved || {}); }
  startSession() { this.sessions++; this.curve = []; }
  record(exp, interest, format) {
    const push = (a, v, cap = 300) => { a.push(Math.round(v * 100) / 100); if (a.length > cap) a.shift(); };
    push(this.durs, exp.dur); this.seconds += exp.dur; this.views++; push(this.fd[format] || (this.fd[format] = []), exp.dur, 80);
    if (exp.firstAwayAt != null) push(this.spans, exp.firstAwayAt);
    if (exp.skipped) push(this.decisions, exp.dur);
    if (exp.camera && exp.dur >= 6) push(this.blinks, exp.blinks / exp.dur * 60);
    const f = this.formats[format] || (this.formats[format] = { n: 0, s: 0, t: 0 }); f.n++; f.s += interest; f.t += exp.dur;
    push(this.curve, interest, 400);
  }
  /* the usual time per material of this form: the yardstick for «долго» and «быстро» for this person (an article takes longer than a photo) */
  ref(format) { const a = this.fd[format] || []; return a.length >= 4 ? clamp(median(a), 2.5, 20) : DEF_REF[format] || 5; }
  summary() {
    const c = this.curve, third = Math.floor(c.length / 3);
    const fatigue = c.length >= 12 ? mean(c.slice(-third)) - mean(c.slice(0, third)) : null;
    const fm = Object.entries(this.formats).filter(([, v]) => v.n >= 2).map(([k, v]) => ({ format: k, n: v.n, interest: v.s / v.n, avg: v.t / v.n })).sort((a, b) => b.interest - a.interest);
    return {
      views: this.views, sessions: this.sessions, minutes: this.seconds / 60,
      medianDwell: this.durs.length ? median(this.durs) : null,
      span: this.spans.length >= 3 ? median(this.spans) : null,
      decision: this.decisions.length >= 3 ? median(this.decisions) : null,
      blinkPerMin: this.blinks.length >= 2 ? median(this.blinks) : null,
      pace: this.seconds > 20 ? this.views / (this.seconds / 60) : null,
      formats: fm, fatigue,
      /* quick scanner or deep reader */
      tempo: this.durs.length < 6 ? null : median(this.durs) < 4.5 ? 'fast' : median(this.durs) > 9 ? 'deep' : 'even',
    };
  }
  toJSON() { const { durs, spans, decisions, blinks, sessions, seconds, views, formats, fd } = this; return { durs, spans, decisions, blinks, sessions, seconds, views, formats, fd }; }
}

/* ───────── gaze: features of the eyes → a point on the screen (ridge regression fitted on the calibration dots) ───────── */
function solve(A, b) { // Gaussian elimination with pivoting; A is n×n, b is n
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) continue; [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => (Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]));
}
function ridge(rows, lambda) { // rows: [{z:[standardised features], x, y}]
  const d = rows[0].z.length, A = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0)), bx = new Array(d + 1).fill(0), by = new Array(d + 1).fill(0);
  for (const r of rows) { const v = [...r.z, 1]; for (let i = 0; i <= d; i++) { bx[i] += v[i] * r.x; by[i] += v[i] * r.y; for (let j = 0; j <= d; j++) A[i][j] += v[i] * v[j]; } }
  for (let i = 0; i < d; i++) A[i][i] += lambda * rows.length;
  return { wx: solve(A, bx), wy: solve(A.map(r => [...r]), by) };
}
/* samples: [{f:[numbers], x, y, g}] — f: eye features, x/y: where the dot was (0..1 of the screen), g: number of the dot */
export function fitGaze(samples, lambda = 0.05) {
  if (samples.length < 10) return null;
  const d = samples[0].f.length, mu = new Array(d).fill(0), sd = new Array(d).fill(0);
  for (const s of samples) s.f.forEach((v, i) => { mu[i] += v / samples.length; });
  for (const s of samples) s.f.forEach((v, i) => { sd[i] += (v - mu[i]) ** 2 / samples.length; });
  for (let i = 0; i < d; i++) sd[i] = Math.sqrt(sd[i]) > 1e-6 ? Math.sqrt(sd[i]) : Infinity; // a feature that never moved says nothing
  const std = s => ({ z: s.f.map((v, i) => (v - mu[i]) / sd[i]), x: s.x, y: s.y, g: s.g });
  const rows = samples.map(std), model = { mu, sd, ...ridge(rows, lambda) };
  /* honest error: fit without one dot, look how far the prediction for that dot lands */
  const groups = [...new Set(rows.map(r => r.g))]; let e = 0, n = 0;
  if (groups.length >= 3) for (const g of groups) {
    const m = { mu, sd, ...ridge(rows.filter(r => r.g !== g), lambda) };
    const test = rows.filter(r => r.g === g), px = mean(test.map(r => dot(m.wx, r.z))), py = mean(test.map(r => dot(m.wy, r.z)));
    e += Math.hypot(px - test[0].x, py - test[0].y); n++;
  }
  model.err = n ? e / n : 1;
  return model;
}
const dot = (w, z) => { let s = w[w.length - 1]; for (let i = 0; i < z.length; i++) s += w[i] * z[i]; return s; };
export function predictGaze(model, f) { const z = f.map((v, i) => (v - model.mu[i]) / model.sd[i]); return { x: dot(model.wx, z), y: dot(model.wy, z) }; }
/* the point jumps from frame to frame: smooth it, but let a real move of the eyes through quickly */
export function smoother(alpha = 0.35) { let p = null; return q => { if (!q) return p; if (!p) p = { ...q }; else { const far = Math.hypot(q.x - p.x, q.y - p.y) > 0.25 ? 0.7 : alpha; p = { x: p.x + (q.x - p.x) * far, y: p.y + (q.y - p.y) * far }; } return p; }; }

/* ───────── the first 5 seconds ─────────
   tiles: [{topic, share}] — share of the glance (or of the pointer) each tile got. The fields that drew the eye get a head start. */
export function coldStart(p, tiles, cat) {
  const mx = Math.max(...tiles.map(t => t.share), 1e-9), any = tiles.some(t => t.share > 0);
  if (!any) return { top: [], signal: false };
  for (const t of tiles) { const v = 0.15 + 0.75 * (t.share / mx); p.hint([`topic:${t.topic.id}`, `domain:${t.topic.domain}`, `mood:${t.topic.mood}`], v, 0.5 + t.share); }
  const top = [...tiles].sort((a, b) => b.share - a.share).filter(t => t.share >= 0.18).slice(0, 2).map(t => ({ topic: t.topic, share: t.share, domain: cat.domain(t.topic.domain) }));
  return { top, signal: true };
}

/* ───────── the personal page and the marketing brief ───────── */
export function pagePlan(p, habits, cat) {
  const h = habits.summary(), topics = topKeys(p, 'topic', 6).filter(s => s.interest >= p.overall() - 0.02), lat = latent(p, cat, 3), pal = palette(p);
  const pick = f => { const l = p.list(f, 2).sort((a, b) => b.interest - a.interest)[0]; return l && l.lift > 0 ? l.key.split(':')[1] : null; };
  const hue = pick('hue'), tone = pick('tone'), temp = pick('temp'), style = pick('style');
  const layout = h.tempo === 'fast' ? 'grid' : h.tempo === 'deep' ? 'longread' : 'mixed';
  const fmt = (h.formats[0] || {}).format || null;
  const why = [];
  if (topics[0]) why.push(`Главный блок — «${label(cat, topics[0].key)}»: интерес ${Math.round(topics[0].interest * 100)} из 100 по ${topics[0].n} показам.`);
  if (hue || tone) why.push(`Цвета страницы — ${[tone && label(cat, 'tone:' + tone), hue && label(cat, 'hue:' + hue)].filter(Boolean).join(', ')}: на них реакция выше вашей обычной.`);
  why.push(layout === 'grid' ? 'Плотная сетка коротких карточек: вы решаете быстро.' : layout === 'longread' ? 'Крупные блоки с текстом: вы смотрите подолгу.' : 'Смешанная раскладка: темп просмотра ровный.');
  if (fmt) why.push(`Больше всего формата «${label(cat, 'format:' + fmt)}» — он держит вас лучше остальных.`);
  if (lat.found.length) why.push(`Блок открытий: ${lat.found.map(s => '«' + label(cat, s.key) + '»').join(', ')} — вы это не выбирали, но смотрели живее обычного.`);
  return { ready: topics.length >= 1 && p.total >= 3, hero: topics[0] || null, sections: topics.slice(1, 4), found: lat.found, next: lat.next, hue, tone, temp, style, layout, format: fmt, why, avoid: pal.lose.slice(0, 3) };
}

export function brief(p, habits, cat) {
  const seg = segments(p, cat), h = habits.summary(), top = topKeys(p, 'topic', 5), pal = palette(p), lz = lossZones(p, 4), who = topKeys(p, 'who', 3, 2), mood = topKeys(p, 'mood', 2, 2);
  const offers = top.slice(0, 3).flatMap(s => { const t = cat.topic(s.key.split(':')[1]); return t ? t.offers.slice(0, 1).map(o => ({ offer: o, topic: t })) : []; });
  return {
    segment: seg.list.slice(0, 2), confidence: seg.confidence, show: top, who, mood,
    creative: { format: (h.formats[0] || {}).format || null, colours: pal.joy.slice(0, 3), hook: h.decision != null ? h.decision : h.medianDwell },
    avoid: lz, offers,
  };
}

/* ───────── how much Argus can add: a model, not a promise ─────────
   Two layers. Behaviour (time, scrolling, taps) works for everyone. The camera adds precision only for those who allowed it.
   All rates are fractions (0.1 = 10 %). */
export function uplift({ visitors, baseCR, aov, optIn, liftCam, liftBehav, engCam, engBehav, ctrLift, adClicks = 0 }) {
  const mix = (cam, beh) => optIn * cam + (1 - optIn) * beh;
  const sales = mix(liftCam, liftBehav), eng = mix(engCam, engBehav);
  const orders0 = visitors * baseCR, orders1 = orders0 * (1 + sales);
  return {
    salesLift: sales, camPart: optIn * (liftCam - liftBehav), behavPart: liftBehav,
    orders0, orders1, extraOrders: orders1 - orders0, extraRevenue: (orders1 - orders0) * aov,
    engagementLift: eng,
    /* the same ad budget and the same number of impressions: creatives chosen by the profile are clicked more often */
    clicksLift: ctrLift, extraClicks: adClicks * ctrLift,
    /* how many people have to allow the camera for it to add one percent of sales */
    optInForOnePct: liftCam > liftBehav ? 0.01 / (liftCam - liftBehav) : null,
  };
}
export const UPLIFT_PRESETS = {
  low: { ru: 'Осторожный', optIn: 0.03, liftCam: 0.10, liftBehav: 0.03, engCam: 0.10, engBehav: 0.04, ctrLift: 0.05 },
  base: { ru: 'Базовый', optIn: 0.10, liftCam: 0.15, liftBehav: 0.06, engCam: 0.20, engBehav: 0.08, ctrLift: 0.10 },
  high: { ru: 'Смелый', optIn: 0.25, liftCam: 0.25, liftBehav: 0.10, engCam: 0.35, engBehav: 0.12, ctrLift: 0.20 },
};
