/* Argus GMM — the logic. No DOM, no network: every function here also runs in node (argus/test/brain.test.mjs).

   sample (from sense.js, ~15 per second) → Exposure (one shown material) → features → interest 0..1
   → Profile (statistics per key) → what to show next, who the viewer is, what the personal page looks like.

   One rule runs through the whole file: no conclusion without a signal. If the viewer reacts to everything alike, or a key was seen
   twice, Argus says «не различаю» instead of naming a favourite. */

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const sigmoid = z => 1 / (1 + Math.exp(-z));
export const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
/* 1 показ, 2 показа, 5 показов */
export const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`; };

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
/* movements of the face read by sense.js, each 0..1: brows (and the forehead they move), lids, cheeks, nose, lips, chin, jaw.
   The ears are not here: they take no part in expressions and the camera gives no number for them — the head's own moves stand in */
export const MOVES = ['smile', 'browUp', 'browInner', 'browOuter', 'browDown', 'browAsym', 'eyeWide', 'eyeSquint', 'eyesClosed', 'cheekRaise', 'cheekPuff', 'sneer', 'frown', 'smileAsym', 'lipPress', 'lipPucker', 'lipFunnel', 'lipStretch', 'upperLipUp', 'lowerLipDown', 'lipRoll', 'dimple', 'mouthSide', 'chinRaise', 'jawOpen', 'jawSide', 'jawForward'];
/* besides the movements: the lid over the iris and three lengths around the nose, measured on the picture itself (sense.js), and the posture */
const NOSE = ['noseWing', 'noseBrow', 'noseTip'], EXPR = [...MOVES, 'lidLow', ...NOSE, 'scale', 'yaw', 'pitch', 'roll'], POSE = new Set(['scale', 'yaw', 'pitch', 'roll']);
/* How the calm level is kept. The level is the face this person wears MOST OF THE TIME — not the last face that looked calm.
   Any number of the face can go below its calm value as well as above it (the model's «brows drawn» sits near a third at rest and
   «lids narrowed» near a half, and both fall when the brows rise a little or the eyes open), so «nothing on the face is lifted» cannot
   be told from the numbers of one moment. What can be told is where the face keeps coming back to:
   — the faces seen are gathered into states: a state is a face whose every number stays within TOL of the state's own (a blink and a
     head turned away are left out — they distort the numbers), and each state keeps the time spent in it, fading over TAU;
   — the level is one of the states, whole: all its numbers together, so that lids, brows and nose cannot be taken from different faces.
     While the face is in that state the state follows it (light, tiredness), over half a minute; in any other state the level stands still;
   — in the first seconds (calibration) the level is simply the state seen longest — a blink or a second of a grin changes nothing;
   — afterwards another state takes the level over only when it has gathered enough time, and how much depends on what is known about
     calm faces. A state where a smile, raised brows, wide or half-shut eyes, an open mouth, a raised lip, rounded or stretched lips,
     a wrinkled nose (ACT, NOSE) are clearly LESS than in the level is the calmer of the two — the calibration caught a grin: it needs
     CALMER seconds and as much time as the level has. A state where they are clearly MORE is an expression and never takes the level
     over, however long it lasts — a smile held for a minute and a half, or worn at one favourite clip after another for twenty
     minutes by a viewer who is never calm in between, stays a smile. (The price: someone whose resting face really changed that way
     after the calibration — the mouth now kept open — reads with that movement until the camera is switched on again; the level
     is taken anew each time.) A state that differs otherwise — brows a little up, lids a little wider or narrower, brows drawn,
     lips pressed — cannot be told from a calm face by itself, so time decides: ALIKE seconds and twice the level's time. So a mild
     movement held for under half a minute never moves the level, and one held longer does only if the face was calm for less than
     half as long before it; then the calm face reads a little off until it has been back for twice as long again.
   Posture (head angles, distance) is simply followed over minutes. */
const CALIB = 4, TOL = 0.08, TAU = 300, FOLLOW = 30, CALMER = 20, ALIKE = 30, STATES = 8, MIMIC = EXPR.filter(k => !POSE.has(k)),
  ACT = ['smile', 'browUp', 'browOuter', 'browInner', 'eyeWide', 'eyesClosed', 'jawOpen', 'upperLipUp', 'frown', 'lipPucker', 'lipFunnel', 'lipStretch', 'lowerLipDown', 'mouthSide', 'jawSide', 'jawForward'];
/* does face a show clearly more of an expression than face b */
const more = (a, b) => ACT.some(k => a[k] - b[k] >= 0.15) || Math.min(...NOSE.map(k => a[k] - b[k])) >= 0.19;
/* how far apart two faces are: the largest difference among their numbers, in TOLs (stops as soon as it reaches «stop») */
const apart = (a, b, stop = Infinity) => { let d = 0; for (const k of MIMIC) if (typeof a[k] === 'number' && typeof b[k] === 'number') { const e = Math.abs(a[k] - b[k]) / TOL; if (e > d && (d = e) >= stop) break; } return d; };
export class Baseline {
  constructor(saved) { this.reset(); if (saved) Object.assign(this, saved); }
  /* a new acquaintance with the face (the camera was switched on again) */
  reset() { this.n = 0; this.m = {}; this.blinkPerMin = 0; this._bt = 0; this._bn = 0; this._closed = false; this._c = {}; this._s = []; this._at = null; for (const k of EXPR) this.m[k] = 0; }
  add(s, dt) {
    if (!s || !s.present) return;
    this.n += dt; const calib = this.n <= CALIB + 1e-9, m = this.m;
    /* the face is counted while the head keeps its usual pose and the eyes are open */
    const usual = calib || (Math.abs((s.yaw || 0) - m.yaw) < 12 && Math.abs((s.pitch || 0) - m.pitch) < 10 && Math.abs((s.roll || 0) - m.roll) < 10);
    for (const k of POSE) { const v = s[k]; if (typeof v !== 'number') continue; if (calib) { const a = this._c[k] || (this._c[k] = []); a.push(v); m[k] = median(a); } else m[k] += (v - m[k]) * Math.min(1, dt / 180); }
    if (!calib && this._c) this._c = null;
    const fade = Math.exp(-dt / TAU); for (const c of this._s) c.w *= fade;
    /* a level that was saved and read back has no states: its own face is the first of them */
    if (!this._s.length && !calib) this._s.push(this._at = { p: Object.fromEntries(MIMIC.map(k => [k, m[k]])), w: CALIB, t: CALIB, seen: this.n });
    if (usual && !(s.eyesClosed > 0.55)) {
      let c = null, near = 1; for (const x of this._s) { const d = apart(s, x.p, near); if (d < near) { near = d; c = x; } }
      if (!c) { this._s.push(c = { p: {}, w: 0, t: 0, seen: 0 }); if (this._s.length > STATES) { const old = this._s.filter(x => x !== c && x !== this._at).sort((x, y) => x.w - y.w)[0]; this._s.splice(this._s.indexOf(old), 1); } }
      c.t += dt; c.w += dt; c.seen = this.n; const a = Math.min(1, dt / Math.min(c.t, FOLLOW));
      for (const k of MIMIC) if (typeof s[k] === 'number') c.p[k] = typeof c.p[k] === 'number' ? c.p[k] + (s[k] - c.p[k]) * a : s[k];
      /* two states that have drifted into one another are one */
      const twin = this._s.find(x => x !== c && apart(c.p, x.p, 0.5) < 0.5);
      if (twin) { const w = c.w + twin.w || 1; for (const k of MIMIC) if (typeof twin.p[k] === 'number') c.p[k] = typeof c.p[k] === 'number' ? (c.p[k] * c.w + twin.p[k] * twin.w) / w : twin.p[k]; c.w += twin.w; c.t += twin.t; if (this._at === twin) this._at = c; this._s.splice(this._s.indexOf(twin), 1); }
    }
    const R = this._at; let at = R;
    if (calib || !R) { for (const c of this._s) if (!at || c.w > at.w) at = c; }
    else for (const c of this._s) {
      if (c === R) continue;
      const up = more(c.p, R.p), down = more(R.p, c.p), need = down && !up ? Math.max(CALMER, R.w) : up && !down ? Infinity : Math.max(ALIKE, 2 * R.w);
      if (c.w >= need && (at === R || c.w > at.w)) at = c;
    }
    if (at) { this._at = at; for (const k of MIMIC) if (typeof at.p[k] === 'number') m[k] = at.p[k]; }
    const closed = s.eyesClosed > 0.55; if (closed && !this._closed) this._bn++; this._closed = closed; this._bt += dt;
    if (this._bt >= 20) { const r = this._bn / this._bt * 60; this.blinkPerMin = this.blinkPerMin ? this.blinkPerMin * 0.7 + r * 0.3 : r; this._bt = 0; this._bn = 0; }
  }
  ready() { return this.n >= 1.5; }
  /* how far above the neutral level, 0..1 */
  rel(s, k, gain = 0.55, dead = 0.04) { return typeof s[k] === 'number' ? clamp((s[k] - (this.m[k] || 0) - dead) / gain) : 0; }
  /* 1 = the face is turned to the screen as during calibration, 0 = turned away */
  facing(s) {
    const dy = Math.abs(s.yaw - this.m.yaw), dp = Math.abs(s.pitch - this.m.pitch);
    return Math.min(1 - clamp((dy - 16) / 22), 1 - clamp((dp - 13) / 17));
  }
  toJSON() { return { n: Math.min(this.n, CALIB + 1), m: this.m, blinkPerMin: this.blinkPerMin }; }
}

/* ───────── the face: movements → expressions ─────────
   An expression is a pattern of movements (after the Facial Action Coding System), each 0..1 above the person's own neutral face.
   It is a sign of a reaction, not a reading of thoughts: how much each sign means for THIS person is learned (Scorer.tune).
   What is deliberately not here: «character by the shape of the face» — that does not work and is not attempted. */
export const FACE_RU = { smile: 'радость', surprise: 'удивление', focus: 'сосредоточенность', skeptic: 'скепсис', disgust: 'отвращение', bored: 'скука', awe: 'рот приоткрыт', sad: 'огорчение', tension: 'напряжение', cheek: 'улыбка до глаз',
  nod: 'кивок', shake: 'покачивание головой', tilt: 'наклон головы', yawn: 'зевок', lean: 'ближе к экрану', blink: 'редкое моргание' };
/* The head against its usual position: tilt to the shoulder, turn aside, chin down (+) or up (−), closer to the screen or further from it.
   Each starts past a dead zone — a head is never quite still (3° of tilt, 4° of turn), and the distance, told by the width of the face
   between the eyes, moves by a few percent with a squint (4%). */
export function pose(s, base) {
  const m = base.m, k = m.scale > 0 ? s.scale / m.scale - 1 : 0, off = (a, b, dead, full) => clamp((Math.abs((a || 0) - (b || 0)) - dead) / (full - dead));
  return { tilt: off(s.roll, m.roll, 3, 18), turn: off(s.yaw, m.yaw, 4, 30), drop: off(s.pitch, m.pitch, 4, 25) * Math.sign((s.pitch || 0) - (m.pitch || 0)), near: clamp((k - 0.04) * 7), far: clamp((-k - 0.04) * 7) };
}
/* Heavy lids, 0..1. Two readings have to agree: the model says the eyes are more shut than this person's usual (but not shut — that is
   a blink), AND on the picture the upper lid has really come down over the iris (lidLow). Eyes that merely look down — at the caption,
   say — take the lid with them: the first reading rises, the second does not, and that is not counted. */
function heavy(s, base) {
  if (s.eyesClosed > 0.55 || typeof s.lidLow !== 'number') return 0;
  const b = base.m.lidLow || 0, shut = clamp(((s.eyesClosed || 0) - (base.m.eyesClosed || 0) - 0.08) / 0.3), over = b < 1 ? clamp(((s.lidLow - b) / (1 - b) - 0.2) / 0.4) : 0;
  return Math.min(shut, over);
}
/* Brows drawn together, 0..1. The model's number for it also rises with things that are no frown: by 0.3 with a broad smile, by 0.1
   with an open mouth, pressed lips, a slight smile (measured on the page with the real model, the calm level being 0.33). So what a
   smile explains is taken off first, and the rest has to clear 0.09 — a frown shows from 0.17 above the calm level, a mild one is missed. */
const drawn = (s, base) => clamp(((s.browDown || 0) - (base.m.browDown || 0) - 0.3 * Math.max(0, (s.smile || 0) - (base.m.smile || 0)) - 0.09) / 0.5);
/* Lids narrowed — a squint. Lowered lids raise the model's «squint» as well, so what heavy lids explain is taken off:
   lids that hang are not a face that concentrates. */
const narrowed = (s, base) => Math.max(0, base.rel(s, 'eyeSquint', 0.5) - heavy(s, base));
/* Weak signs and the pose of the head. Some of the model's numbers rise when the head merely turns or tips, the face itself still.
   Measured with the real model (one face squeezed to look turned or tipped, and photographs of a man turning his head): «lips
   rounded» +0.05 at 6° aside, +0.17 at 12°, +0.40 at 15°; «lips pressed» +0.02 at 5° down or up, +0.05…0.20 at 9–10°, +0.15…0.18 at
   14–15°, and «chin pushed up» +0.19 there; «one brow higher» and «mouth aside» nothing at 27° aside, +0.36…0.85 and +0.32…0.52 at
   42–51°. A sign shows from 0.12 above the calm level, so each of these is trusted only where the pose alone stays under that:
   lipsSeen — lips pressed, sucked in or rounded and the chin pushed up: in full within 8° aside and 5° up or down, not at all beyond
   14° and 9°; sidesSeen — one brow, one corner of the mouth, mouth or jaw aside: in full within 20° aside, not at all beyond 30°. */
const off = (s, base, k, a, b) => 1 - clamp((Math.abs((s[k] || 0) - base.m[k]) - a) / (b - a));
export const lipsSeen = (s, base) => Math.min(off(s, base, 'yaw', 8, 14), off(s, base, 'pitch', 5, 9)), sidesSeen = (s, base) => off(s, base, 'yaw', 20, 30);
/* The inner ends of the brows raised while the outer ends stay («домиком»), 0..1 — the brows of sorrow; raised whole they are surprise.
   Measured: a sad face +0.41 inner, −0.01 outer; fear and surprise of the same person +0.57 and +0.47 inner with +0.47 and +0.33 outer. */
const house = (s, base) => clamp(((s.browInner || 0) - (base.m.browInner || 0) - 1.5 * Math.max(0, (s.browOuter || 0) - (base.m.browOuter || 0)) - 0.1) / 0.4);
/* Cheeks raised, 0..1 — read through the eyes, the model's own numbers for the cheeks being dead (BLIND below). A smile that reaches
   the eyes lifts the cheeks, and they push the lower lids up: the eyes narrow. So it is a smile on the lips AND lids narrower than
   this person's calm ones — the model's «squint» or its «eyes shut» above the level (a blink is left to the squint alone).
   Measured on photographs of the same people calm and smiling (README, «Щёки»): five smiles and laughs that reach the eyes give
   0.24–0.69 here, a laugh of the lips alone 0.04, a posed smile 0.08, six smiles drawn on a calm face 0; three more sit at the
   threshold (0.13–0.16) and fall either way; a crying face narrows the eyes too (0.37). A smile with the lids lowered or the eyes
   cast down reads the same — it cannot be told apart. */
export const raised = (s, base) => (base.rel(s, 'smile', 0.55) >= 0.15 ? Math.max(base.rel(s, 'eyeSquint', 0.5), s.eyesClosed > 0.55 ? 0 : base.rel(s, 'eyesClosed', 0.5)) : 0);
/* The nose wrinkled, 0..1 — read from the points of the face, the model's own number for it being dead (BLIND below). A wrinkled nose
   bunches the middle of the face up towards the bridge: the wings of the nose rise, the inner ends of the brows come down, the tip
   rises — all three at once. So the LEAST of the three counts, each against this person's calm level (sense.js gives them growing;
   0.08 is a hundredth of the width of the face between the outer corners of the eyes). One of them alone is another movement: a smile
   or a raised upper lip lifts the wings (by up to 0.7), a frown lowers the brows (0.26), a blink does a little of each.
   Measured with the real model on photographs of the same person calm and with the nose wrinkled (test/fixtures/blendshapes.json →
   pairs): the least of the three rises there by 0.34–0.64, while smiles, brows, lids, an open mouth, a tilt to the shoulder and the
   distance keep it under 0.14 (a crying face: 0.16), and on a still face it trembles by 0.04. It counts from 0.19 and shows on the
   panel from 0.24; a slightly wrinkled nose, and one wrinkled in a broad laugh or a scream (the open mouth pulls the tip down), are missed.
   The head must keep its usual pose. On the test film (one photograph squeezed to look like a head tipped back by ten degrees, and
   nodding) the least of the three is 0.21–0.23 by itself, and on photographs of a head turned by fifty degrees up to 0.25. So the
   nose is read in full within 5° up or down and 15° aside, and not at all beyond 10° and 25° (noseSeen is 0 — the row on the panel says so).
   A level taken on a smiling face has the wings raised already — by 0.5–0.7 per unit of the smile (0.17 at a smile of 0.25, 0.33 at
   0.57, 0.67 at 0.99) — so a face that smiles less than the level gets half of the difference back on the wings: otherwise a nose
   wrinkled after a half-smile is missed (the wings rose by 0.22 there against 0.39 from a face without the smile). */
export const noseSeen = (s, base) => (NOSE.every(k => typeof s[k] === 'number') ? Math.min(1 - clamp((Math.abs((s.yaw || 0) - base.m.yaw) - 15) / 10), 1 - clamp((Math.abs((s.pitch || 0) - base.m.pitch) - 5) / 5)) : 0);
export const wrinkled = (s, base) => { const g = noseSeen(s, base); return g ? g * clamp((Math.min(s.noseWing - base.m.noseWing + 0.5 * Math.max(0, (base.m.smile || 0) - (s.smile || 0)), s.noseBrow - base.m.noseBrow, s.noseTip - base.m.noseTip) - 0.19) / 0.34) : 0; };
/* A mouth stretched like a smile on a face whose nose is bunched up is no smile, 0..1: it is the grimace of crying or of pain. Measured
   on the old plates of one man (README, «Чего мимика не различает»): crying — «smile» 0.65, the nose by the points 0.31; whimpering —
   0.79 and 0.20–0.23 (under the line where the nose is named: read as joy and sorrow mixed); his laugh and nine other real smiles and laughs of four people — the nose at 0.11 or less. */
const grimace = (s, base) => Math.min(1, Math.max(2.5 * base.rel(s, 'sneer', 0.45), wrinkled(s, base) / 0.15)); // in full as soon as the row of the nose says «сморщен» (it does from 0.15)
export function expressions(s, base) {
  const r = (k, gain = 0.5) => base.rel(s, k, gain), p = pose(s, base), gl = lipsSeen(s, base), ga = sidesSeen(s, base), shut = s.eyesClosed > 0.55;
  const cry = grimace(s, base), lips = r('smile', 0.55), cheek = Math.max(r('cheekRaise'), raised(s, base)), sorrow = house(s, base), browUp = Math.max(r('browOuter'), Math.max(r('browUp'), r('browInner')) * (1 - sorrow)), browDown = drawn(s, base), wide = r('eyeWide', 0.45),
    squint = shut ? 0 : narrowed(s, base), jaw = r('jawOpen'), part = Math.min(1, jaw * 3), // eyes shut are neither a squint nor concentration; part: the mouth is really open
    nose = Math.max(r('sneer', 0.45), wrinkled(s, base)), upLip = r('upperLipUp'), frown = r('frown', 0.45), press = gl * r('lipPress'), roll = gl * r('lipRoll'), chin = gl * r('chinRaise'), round = gl * Math.max(r('lipFunnel'), r('lipPucker')),
    asym = ga * Math.max(r('smileAsym', 0.35), r('browAsym', 0.35), r('mouthSide', 0.35));
  const lid = heavy(s, base) * (1 - wide);
  const e = {
    smile: clamp(lips * (1 - cry) * (0.65 + 0.35 * Math.min(1, cheek * 2))), // a smile that reaches the cheeks and the eyes counts in full, a smile of the lips alone — two thirds; a mouth stretched in a grimace is none
    surprise: clamp(0.55 * browUp + 0.3 * wide + 0.15 * jaw),              // brows up whole, eyes wide, jaw drops
    focus: shut ? 0 : clamp((0.7 * squint + 0.3 * browDown) * (1 - Math.max(nose, frown, lips, jaw))), // lids tighten, brows draw slightly — and nothing else: eyes narrowed over a mouth wide open are a yawn or a shout
    awe: clamp((0.6 * jaw + 0.4 * round * part) * (1 - squint)),           // lips part or round («о-о») — the mouth open, the eyes too. Lips rounded over a shut mouth are no «рот приоткрыт»
    skeptic: clamp((0.6 * asym + 0.25 * chin + 0.15 * press) * (1 + 0.3 * p.tilt)), // one brow, one corner of the mouth or the mouth pulled aside; the chin pushed up, lips pressed; a head tilted aside adds to it
    disgust: clamp((0.7 * Math.max(nose, upLip) + 0.3 * Math.min(nose, upLip)) * (1 - lips)), // the nose wrinkles or the upper lip rises — either is enough, both are more (a raised lip in a broad smile is laughter).
                                                                           // The nose speaks through the points of the face (wrinkled), the model's own number for it is dead
    sad: clamp(Math.max(0.65 * frown + 0.35 * Math.min(r('browInner'), frown * 2), 0.7 * sorrow, 0.6 * lips * cry)), // corners of the mouth down; or the brows of sorrow; or the grimace of crying
    tension: clamp((0.5 * press + 0.3 * roll + 0.2 * browDown + 0.4 * round * (1 - part)) * (1 - lips)), // lips pressed, sucked in or pursed over a shut mouth, brows drawn (lips pressed in a broad smile are the smile)
  };
  /* Boredom has no movement of its own — it is a face that has gone slack: no other expression on it, and the lids hang heavy.
     Drawing back from the screen adds to it but is not boredom by itself: people sit back for many reasons.
     (What else belongs to it is counted over the whole showing: Exposure.features) */
  e.bored = clamp((1 - Math.max(lips, e.surprise, e.focus, e.awe, e.skeptic, e.disgust, e.sad, e.tension)) * lid * (1 + 0.3 * p.far));
  e.tilt = p.tilt;
  return e;
}
/* What the present model of the face cannot tell. On real photographs of wrinkled noses its numbers for the nose are exactly zero, and
   so are its numbers for the cheeks on every real face tried (test/fixtures/blendshapes.json → photos; README, «Границы честности»).
   The nose is read from the points of the face instead (wrinkled above). The cheeks are not: the points under the eyes follow the
   mouth — they rise as far with a smile of the lips alone as with one that reaches the eyes, and with a raised upper lip, pressed
   lips or a nod — and cheeks blown out did not widen the face on the pictures tried (the numbers are in the README). What is read is
   their lift in a smile, through the eyes (raised above); the rest of the time the row of the cheeks says «видны только в улыбке»,
   not «спокойны»; the page still reads the model's numbers — another model may give them.
   UNSEEN: what the row of the nose says while the head is turned or lowered too far for its points to be trusted. */
export const BLIND = { cheek: 'видны только в улыбке' }, UNSEEN = 'не читается';
/* The zones of the face for the screen: what each of them is doing right now — its strongest movements, the bar shows the strongest.
   gesture: 'nod' | 'shake' while the head has just made one */
export function zones(s, base, gesture = null) {
  const r = (k, gain = 0.5) => base.rel(s, k, gain), p = pose(s, base), gl = lipsSeen(s, base), ga = sidesSeen(s, base), shut = s.eyesClosed > 0.55, cry = grimace(s, base), lips = r('smile', 0.55);
  /* text: the strongest movement, and the second one when the two make a short line (the panel is narrow); on: all of them */
  const z = (id, ru, list, idle) => { const on = list.filter(x => x[1] >= 0.15).sort((a, b) => b[1] - a[1]).map(x => x[0]), two = on.slice(0, 2).join(', '); return { id, ru, v: Math.max(0, ...list.map(x => x[1])), text: !on.length ? idle : two.length <= 22 ? two : on[0], on }; };
  const up = r('browUp'), outer = r('browOuter'), inner = r('browInner'), down = drawn(s, base), house = inner >= 0.15 && inner > 2 * outer + 0.1; // only the inner ends rise («домиком»), the outer ones stay
  return [
    /* the forehead has no number of its own: the brows lift it (creases across) and draw it together (a fold over the nose) */
    z('forehead', 'Лоб', [['поднят бровями', Math.max(up, inner)], ['нахмурен бровями', down]], 'спокоен'),
    z('brow', 'Брови', [['подняты', house ? outer : Math.max(up, outer)], ['внутренние края вверх', house ? inner : 0], ['сведены', down], ['одна выше другой', ga * r('browAsym', 0.35)]], 'спокойны'),
    z('eyes', 'Глаза и веки', [['раскрыты', r('eyeWide', 0.45)], ['прищур', shut ? 0 : narrowed(s, base)], ['веки опущены', heavy(s, base)], ['закрыты', shut ? 1 : 0]], 'спокойны'),
    /* the cheeks: the model's own numbers (dead on real faces) and what the eyes tell of them in a smile (raised) */
    z('cheek', 'Щёки', [['подняты', r('cheekRaise')], ['подняты (улыбка до глаз)', raised(s, base)], ['надуты', r('cheekPuff')]], BLIND.cheek),
    z('nose', 'Нос', [['сморщен', Math.max(r('sneer', 0.45), wrinkled(s, base))]], noseSeen(s, base) ? 'спокоен' : UNSEEN),
    z('lips', 'Губы', [['улыбка', lips * (1 - cry)], ['гримаса', lips * cry], ['уголки вниз', r('frown', 0.45)], ['сжаты', gl * Math.max(r('lipPress'), r('lipRoll'))], ['трубочкой', gl * Math.max(r('lipPucker'), r('lipFunnel'))], ['усмешка', ga * r('smileAsym', 0.35)], ['в сторону', ga * r('mouthSide', 0.35)],
      ['верхняя поднята', r('upperLipUp')], ['нижняя опущена', r('lowerLipDown')], ['растянуты', r('lipStretch')], ['уголки поджаты', r('dimple')]], 'спокойны'),
    z('jaw', 'Челюсть', [['приоткрыта', r('jawOpen')], ['в сторону', ga * r('jawSide')], ['выдвинута', r('jawForward')], ['подбородок поджат', gl * r('chinRaise')]], 'сомкнута'),
    z('head', 'Голова', [[gesture === 'nod' ? 'кивок' : 'покачивание', gesture ? 1 : 0], ['наклон к плечу', p.tilt], ['повёрнута в сторону', p.turn], [p.drop > 0 ? 'опущена' : 'поднята', Math.abs(p.drop)], ['ближе к экрану', p.near], ['дальше от экрана', p.far]], 'прямо'),
  ];
}
/* A nod or a shake of the head: the angle swings back and forth at least three times within two seconds, by four degrees or more
   (five for a shake). The angle is smoothed first: the reading of a still head trembles by a degree or so, and that must not nod. */
export class Gestures {
  constructor() { this.a = { nod: this._axis(), shake: this._axis() }; this.quiet = 0; }
  _axis() { return { v: null, ext: null, dir: 0, turns: [] }; }
  _feed(ax, raw, t, thr) {
    const v = ax.v = ax.v == null ? raw : ax.v + (raw - ax.v) * 0.6;
    if (ax.ext == null) { ax.ext = v; return 0; }
    const d = v - ax.ext;
    if (ax.dir === 0) { if (Math.abs(d) >= thr) { ax.dir = Math.sign(d); ax.ext = v; } return 0; }
    if (Math.sign(d) === ax.dir) { ax.ext = v; return 0; }          // still going the same way: a new extreme
    if (Math.abs(d) >= thr) { ax.dir = -ax.dir; ax.ext = v; ax.turns.push(t); } // turned back far enough: a swing
    ax.turns = ax.turns.filter(x => t - x <= 2);
    return ax.turns.length;
  }
  /* t in seconds; returns 'nod' | 'shake' | null */
  add(yaw, pitch, t) {
    const n = this._feed(this.a.nod, pitch, t, 4), k = this._feed(this.a.shake, yaw, t, 5);
    if (t < this.quiet) return null;
    const g = n >= 3 && n >= k ? 'nod' : k >= 3 ? 'shake' : null;
    if (g) { this.quiet = t + 1.5; this.a.nod.turns = []; this.a.shake.turns = []; }
    return g;
  }
}

/* is the viewer looking at the material right now: the face is there, turned to the screen, the eyes are open, the gaze is not elsewhere */
export const attending = (s, base, onCard = null) => !!(s && s.present && base.facing(s) >= 0.5 && onCard !== false && !s.lookAway && !(s.eyesClosed > 0.55 && s.closedFor >= 0.8));

/* ───────── one shown material ───────── */
export class Exposure {
  /* camera: samples will come; cap: the longest this material stays on the screen, seconds */
  constructor({ camera = true, cap = 10 } = {}) {
    Object.assign(this, { camera, cap, dur: 0, presentT: 0, attT: 0, x: { smile: 0, surprise: 0, focus: 0, awe: 0, skeptic: 0, disgust: 0, sad: 0, tension: 0, bored: 0, tilt: 0, cheek: 0 }, lean: 0, peakSmile: 0, nods: 0, shakes: 0, yawns: 0, slow: 0, gesture: null, gestureAt: -9,
      _yawn: 0, _yawned: false, _lids: false, _held: 0, _slow: false, _g: new Gestures(),
      awayCount: 0, firstAwayAt: null, _awayRun: 0, _wasAtt: false, _counted: false, blinks: 0, _closed: false, closedRun: 0, expanded: false, skipped: false, hoverT: 0, idleT: 0, endedBy: null });
  }
  /* s: sample or null (no camera); onCard: true / false / null — where the gaze is, when it is known; hover: the pointer is on the material;
     gesture: 'nod' | 'shake' | null when the caller watches the head itself (the page does, so that a nod begun on one clip and finished
     on the next is not lost); left out — the showing watches the head on its own */
  add(s, dt, base, { onCard = null, hover = false, gesture } = {}) {
    this.dur += dt; if (hover) this.hoverT += dt;
    if (!this.camera) return false;
    let att = false;
    if (s && s.present) {
      this.presentT += dt;
      const closed = s.eyesClosed > 0.55; if (closed && !this._closed) this.blinks++; this._closed = closed; this.closedRun = closed ? this.closedRun + dt : 0;
      /* a slow blink: the lids stay shut for close to half a second — a usual blink takes a fifth of one */
      if (closed && this.closedRun >= 0.4 && !this._slow) { this._slow = true; this.slow++; } if (!closed) this._slow = false;
      att = attending(s, base, onCard) && this.closedRun < 0.8;
      /* A yawn: the jaw wide open for more than a second (a word or a gasp is shorter) AND the lids coming down while it is open — in a
         yawn the eyes narrow or shut. A mouth held wide open with the eyes as open as ever (amazement, singing along) is «рот приоткрыт».
         The one real plate of a mouth open that wide (README) has «eyes shut» 0.16 above the calm level; the level itself trembles by
         under 0.08 — so 0.12. Counted whether or not the eyes stay on the screen */
      this._yawn = base.rel(s, 'jawOpen', 0.5) > 0.6 ? this._yawn + dt : 0; if (this._yawn > 0 && (closed || (s.eyesClosed || 0) - (base.m.eyesClosed || 0) >= 0.12)) this._lids = true;
      if (this._yawn >= 1.2 && this._lids && !this._yawned) { this._yawned = true; this.yawns++; }
      if (this._yawn === 0) { if (!this._yawned) this.x.awe += this._held; this._held = 0; this._yawned = false; this._lids = false; }
      const g = gesture !== undefined ? gesture : this._g.add(s.yaw, s.pitch, this.presentT); if (g === 'nod') this.nods++; else if (g === 'shake') this.shakes++; if (g) { this.gesture = g; this.gestureAt = this.presentT; }
      if (att) {
        this.attT += dt;
        const e = expressions(s, base); e.cheek = raised(s, base); this.peakSmile = Math.max(this.peakSmile, e.smile);
        if (this._yawn > 0) { this._held += e.awe * dt; e.awe = 0; } // a mouth wide open may yet prove a yawn: its «рот приоткрыт» waits until the jaw shuts, and a yawn's is dropped
        for (const k of Object.keys(this.x)) this.x[k] += e[k] * dt;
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
  /* the nod or shake the head has just made (for a second and a half after it), for the screen */
  gestureNow() { return this.gesture && this.presentT - this.gestureAt < 1.5 ? this.gesture : null; }
  /* The showing ended while the viewer was not looking: the last unattended seconds are not part of it.
     How it ended is told by how much of the material was watched, not by a penalty for the exit itself. */
  trim() {
    if (!this.camera || this._awayRun <= 0) return;
    const cut = Math.min(this._awayRun, this.dur); this.dur -= cut; this.presentT = Math.max(this.attT, this.presentT - cut);
    if (this._counted) { this.awayCount = Math.max(0, this.awayCount - 1); this._counted = false; } this._awayRun = 0;
  }
  /* the numbers the interest is computed from; null = this signal does not exist in this mode */
  features(base) {
    const d = Math.max(this.dur, 1e-3), a = Math.max(this.attT, 1e-3), cam = this.camera, part = clamp(this.dur / this.cap);
    const rate = this.blinks / d * 60, m = k => (cam ? clamp(this.x[k] / a) : null), per10 = n => (cam ? clamp(n / Math.max(1, d / 10)) : null);
    const f = {
      attn: cam ? clamp(this.attT / d) : null,
      /* how much of the material was watched: −1 = left at once, +0.3 = to the end. Time alone never makes a material «loved» */
      dwell: part * 1.3 - 1,
      smile: m('smile'), surprise: m('surprise'), focus: m('focus'), awe: cam ? clamp((this.x.awe + (this._yawned ? 0 : this._held)) / a) : null, skeptic: m('skeptic'), disgust: m('disgust'), sad: m('sad'), tension: m('tension'), cheek: m('cheek'),
      /* boredom over the showing: how much of it the face was slack with heavy lids, plus slow blinks — a quarter for one in ten seconds, up to a half */
      bored: cam ? clamp(this.x.bored / a + Math.min(0.5, 0.25 * this.slow / Math.max(1, d / 10))) : null,
      lean: cam ? clamp(this.lean / a * 6, -1, 1) : null,
      nod: per10(this.nods), shake: per10(this.shakes), tilt: m('tilt'), yawn: cam ? clamp(this.yawns) : null,
      /* looked away and came back: distraction during the viewing (the final exit is not counted here) */
      away: cam ? clamp((this.awayCount - (this._counted && this._awayRun > 0 ? 1 : 0)) / (d / 8)) : null,
      /* buttons count only without a camera — with it the score is made of face and gaze alone */
      /* (without a camera every material ends with «Дальше» — the press itself says nothing, only an early one does) */
      action: cam ? null : this.expanded ? 1 : this.skipped && part < 0.25 ? -1 : 0,
      blink: cam && base && base.blinkPerMin > 0 && this.dur >= 6 ? clamp((base.blinkPerMin - rate) / base.blinkPerMin, -1, 1) : null,
      /* how much this observation is worth: a glance of one second or a face half out of the frame counts less */
      conf: (cam ? clamp(this.presentT / d) : 0.35) * Math.min(1, this.dur / 3),
      part,
    };
    /* one number for «the face did not like it» — for the tables; the model itself weighs each sign separately */
    f.neg = cam ? Math.max(f.disgust, f.sad, 0.7 * f.tension, 0.7 * f.skeptic, 0.7 * f.bored) : null;
    return f;
  }
}

/* ───────── interest: one number 0..1 from the features ───────── */
export const FEATS = ['attn', 'dwell', 'smile', 'surprise', 'focus', 'awe', 'skeptic', 'disgust', 'sad', 'tension', 'bored', 'cheek', 'lean', 'nod', 'shake', 'tilt', 'yawn', 'away', 'blink'];
/* the signs of the face and head: their weights are the ones learned for each person */
export const FACE = ['smile', 'surprise', 'focus', 'awe', 'skeptic', 'disgust', 'sad', 'tension', 'bored', 'cheek', 'lean', 'nod', 'shake', 'tilt', 'yawn', 'blink'];
/* A still face that watched to the end gives about 60; leaving in the first fifth about 15; a real smile to the end about 80.
   Posture starts weak: leaning to the screen or away from it moves the score by some seven points at most (people sit back for many
   reasons), and a head tilted to the shoulder starts at zero. Either gets more weight only if, for this person, it goes with staying
   or with leaving. «Улыбка до глаз» (cheek) starts at zero as well: it already counts inside «радость», which it makes a third stronger. */
export const PRIOR_W = { bias: -2.6, attn: 2.4, dwell: 2.0, smile: 1.7, surprise: 0.8, focus: 0.5, awe: 0.5, skeptic: -0.6, disgust: -1.5, sad: -0.9, tension: -0.5, bored: -1.0, cheek: 0, lean: 0.3, nod: 0.6, shake: -0.7, tilt: 0, yawn: -1.2, away: -1.2, blink: 0.3 };
/* without a camera only the time and the actions exist — they carry the whole answer */
export const NOCAM_W = { bias: 0, dwell: 2.2, action: 1.7 };
const DONE = 0.3; // the value of «dwell» for a material watched to the end

export class Scorer {
  constructor(saved) { this.w = { ...PRIOR_W }; this.labels = 0; this.hits = 0; this.lessons = 0; this._stay = this._left = null; if (saved) { for (const k of Object.keys(PRIOR_W)) if (typeof (saved.w || {})[k] === 'number') this.w[k] = saved.w[k]; this.labels = saved.labels || 0; this.hits = saved.hits || 0; this.lessons = saved.lessons || 0; } }
  z(f) { if (f.attn == null) return NOCAM_W.bias + NOCAM_W.dwell * f.dwell + NOCAM_W.action * (f.action || 0); let z = this.w.bias; for (const k of FEATS) if (f[k] != null) z += this.w[k] * f[k]; return z; }
  interest(f) { return sigmoid(this.z(f)); }
  /* while a material is still on the screen: what the interest will be if the viewer goes on like this to the end.
     So the number on the screen moves with the face and the gaze, not with the clock */
  live(f) { return this.interest({ ...f, dwell: DONE }); }
  /* the viewer corrected Argus («верно» / «мимо»): one step of logistic regression, pulled back to the starting weights */
  learn(f, liked, lr = 0.25) {
    if (f.attn == null) return;
    const p = this.live(f); this.labels++; if ((p >= 0.5) === !!liked) this.hits++;
    this._step({ ...f, dwell: DONE }, liked ? 1 : 0, lr, FEATS, true);
  }
  /* Learning the person's own habits without buttons: what the face did before the viewer stayed to the end or left early.
     Only the weights of the facial signs move — which of them, for this person, go with staying.
     A lesson needs both sides: someone who watches everything to the end (or leaves everything) shows no difference to learn from,
     and one-sided lessons would only push every sign the same way. So a «stayed» waits for a «left», and the two are taken together. */
  tune(f, stayed, lr = 0.06) {
    if (f.attn == null) return;
    const x = { ...f, dwell: 0, attn: 1, away: 0 }, mine = stayed ? '_stay' : '_left', theirs = stayed ? '_left' : '_stay', other = this[theirs];
    if (!other) { this[mine] = x; return; }
    this[theirs] = null; this.lessons += 2; this._step(other, stayed ? 0 : 1, lr, FACE, false); this._step(x, stayed ? 1 : 0, lr, FACE, false);
  }
  _step(f, y, lr, keys, bias) {
    const g = y - sigmoid(this.z(f));
    if (bias) this.w.bias += lr * (g - 0.02 * (this.w.bias - PRIOR_W.bias));
    for (const k of keys) if (f[k] != null) this.w[k] = clamp(this.w[k] + lr * (g * f[k] - 0.02 * (this.w[k] - PRIOR_W[k])), PRIOR_W[k] - 1.2, PRIOR_W[k] + 1.2);
  }
  accuracy() { return this.labels ? this.hits / this.labels : null; }
  toJSON() { return { w: this.w, labels: this.labels, hits: this.hits, lessons: this.lessons }; }
}

/* ───────── statistics per key ─────────
   key = "<facet>:<value>": topic:coffee, domain:food, format:video, who:masters, mood:calm, hue:blue, tone:dark, sat:vivid, temp:warm, style:neon */
const blank = () => ({ n: 0, w: 0, s: 0, q: 0, cw: 0, attn: 0, smile: 0, neg: 0, away: 0, x: {}, cut: 0, cold: 0, coldS: 0, how: null, last: 0 });
/* the other signs of the face kept per key (smile and «neg» have their own columns) */
export const XF = ['surprise', 'focus', 'skeptic', 'disgust', 'bored', 'awe', 'sad', 'tension', 'cheek', 'nod', 'shake', 'tilt', 'yawn', 'lean'];
const OWN = new Set(['hue', 'tone', 'sat', 'temp', 'style']);
export class Profile {
  constructor(saved) { this.keys = {}; this.total = 0; this.wsum = 0; this.ssum = 0; this.qsum = 0; if (saved) { this.keys = saved.keys || {}; for (const k of Object.values(this.keys)) for (const [f, v] of Object.entries(blank())) if (k[f] === undefined) k[f] = v; this.total = saved.total || 0; this.wsum = saved.wsum || 0; this.ssum = saved.ssum || 0; this.qsum = saved.qsum || 0; } }
  k(key) { return this.keys[key] || (this.keys[key] = blank()); }
  get(key) { return this.keys[key] || null; }
  /* how: 'exploit' (Argus expected interest) | 'explore' (looking around) | 'probe' (a hypothesis being tested) | 'random' (control: pure chance)
     | 'gaze' (the viewer's glance chose it). value: the interest to book under these keys (for colours — with the topic's effect taken out);
     count: false = more keys of a showing that is already counted */
  record(keys, f, interest, { how = 'exploit', at = Date.now(), count = true } = {}) {
    const c = f.conf; if (count) { this.total++; this.wsum += c; this.ssum += c * interest; this.qsum += c * interest * interest; }
    for (const key of keys) {
      const k = this.k(key);
      if (!k.n) k.how = how;
      k.n++; k.w += c; k.s += c * interest; k.q += c * interest * interest; k.last = at;
      if (f.attn != null) { k.cw += c; k.attn += c * f.attn; k.smile += c * f.smile; k.neg += c * f.neg; k.away += c * f.away; for (const e of XF) if (f[e] != null) k.x[e] = (k.x[e] || 0) + c * f[e]; } // what the camera saw — only for showings with a camera
      if (f.part < 0.4) k.cut += 1;
    }
  }
  /* a glance that was not a full view (a tile of the first seconds, a teaser): a light pseudo-observation */
  hint(keys, interest, weight = 0.6) { for (const key of keys) { const k = this.k(key); k.cold += weight; k.coldS += weight * interest; } }
  overall() { return this.wsum > 0 ? this.ssum / this.wsum : 0.5; }
  /* how different the viewer's reactions are: standard deviation of interest over all showings */
  spread() { if (this.wsum <= 0) return 0; const m = this.overall(); return Math.sqrt(Math.max(0, this.qsum / this.wsum - m * m)); }
  /* sum of interest and weight behind a key; a hint fades as real viewings arrive (after three of them it weighs a quarter) */
  sw(key) { const k = this.keys[key]; if (!k) return [0, 0]; const fade = 1 / (1 + k.w); return [k.s + k.coldS * fade, k.w + k.cold * fade]; }
  mean(key) { const [s, w] = this.sw(key); return w > 0 ? s / w : null; }
  /* Beta posterior of the interest in this key (flat prior) */
  ab(key) { const [s, w] = this.sw(key); return [1 + s, 1 + (w - s)]; }
  /* Colours and styles are compared among themselves, not with everything shown: a colour's value has the subject's effect
     taken out, and a style exists only on style cards — so the yardstick for «синий» is the average over all colours. */
  ref(key) { const f = key.slice(0, key.indexOf(':')); if (!OWN.has(f)) return this.overall(); let s = 0, w = 0; for (const [n, k] of Object.entries(this.keys)) if (n.startsWith(f + ':')) { s += k.s; w += k.w; } return w > 0 ? s / w : this.overall(); }
  stat(key) {
    const k = this.keys[key]; if (!k) return null; const w = k.w || 1e-9, m = this.mean(key), lift = m - this.ref(key);
    /* is the difference from the viewer's usual level real: at least three showings and clearly above the noise.
       The noise is taken no smaller than the viewer's overall spread over √n — three lucky showings in a row prove little,
       and with dozens of keys compared at once the bar has to be high, or chance alone will crown a «favourite» */
    const sd = k.w > 0 ? Math.sqrt(Math.max(0, k.q / w - (k.s / w) ** 2)) : 0, se = Math.max(sd, this.spread()) / Math.sqrt(Math.max(1, k.n));
    const cw = k.cw > 0 ? k.cw : null;
    return { key, n: k.n, interest: m, attn: cw && k.attn / cw, smile: cw && k.smile / cw, neg: cw && k.neg / cw, away: cw && k.away / cw, face: cw ? Object.fromEntries(XF.map(e => [e, ((k.x || {})[e] || 0) / cw])) : null, cut: k.n ? k.cut / k.n : 0, how: k.how, lift, se, sig: k.n >= 3 && Math.abs(lift) > Math.max(0.06, 2.2 * se) };
  }
  /* keys of a facet that were really shown (a hint alone is not a showing) */
  list(prefix, minN = 1) { return Object.keys(this.keys).filter(k => k.startsWith(prefix + ':') && this.keys[k].n >= Math.max(1, minN)).map(k => this.stat(k)); }
  shown() { return Object.keys(this.keys).filter(k => this.keys[k].n > 0); }
  toJSON() { return { keys: this.keys, total: this.total, wsum: this.wsum, ssum: this.ssum, qsum: this.qsum }; }
}

/* Is there anything to conclude from? */
export function signal(p) {
  if (p.total < 6) return { ok: false, why: 'few', text: `Пока ${plural(p.total, 'засчитанный показ', 'засчитанных показа', 'засчитанных показов')}: выводы появятся после шести.` };
  const sd = p.spread();
  if (sd < 0.07) return { ok: false, why: 'flat', sd, text: `Вы реагируете на всё почти одинаково (разброс ${Math.round(sd * 100)} из 100, средний интерес ${Math.round(p.overall() * 100)}). По такой реакции нельзя честно сказать, что вам нравится больше.` };
  return { ok: true, why: null, sd };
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
export function chooseTopic(topics, p, { recent = [], rand = rng(), exploreRate, probeRate = 0.16, controlRate = 0.06 } = {}) {
  const lastT = new Set(recent.slice(-5)), byId = Object.fromEntries(topics.map(t => [t.id, t]));
  const lastD = recent.slice(-2).map(id => byId[id] && byId[id].domain);
  const fresh = topics.filter(t => !lastT.has(t.id) && !(lastD.length === 2 && lastD[0] === t.domain && lastD[1] === t.domain)), pool = fresh.length ? fresh : topics;
  const seen = t => (p.get(`topic:${t.id}`) || {}).n || 0;
  /* early in the acquaintance Argus mostly looks around; the better it knows the viewer, the more it shows what works */
  const eRate = exploreRate != null ? exploreRate : p.total < 8 ? 0.6 : p.total < 20 ? 0.3 : p.total < 60 ? 0.18 : p.total < 150 ? 0.12 : 0.08;
  const r = rand();
  /* control group: now and then a topic by pure chance — the yardstick the «подобрано» showings are compared with */
  if (p.total >= 10 && r > 1 - controlRate) return { topic: rand.pick(pool), how: 'random' };
  if (r < eRate) {
    /* look around: the fields seen least, then the topics seen least */
    const dn = {}; for (const t of topics) dn[t.domain] = (dn[t.domain] || 0) + seen(t);
    const minD = Math.min(...pool.map(t => dn[t.domain])); const inD = pool.filter(t => dn[t.domain] === minD);
    const minN = Math.min(...inD.map(seen)); return { topic: rand.pick(inD.filter(t => seen(t) === minN)), how: 'explore' };
  }
  if (r < eRate + probeRate && p.total >= 4) {
    /* test a hypothesis: a never-shown topic expected to be above the viewer's usual level. No such topic — no probe: showing
       something Argus itself expects to fall flat is not a hypothesis */
    const o = p.overall(), unseen = pool.filter(t => !seen(t)).map(t => ({ t, ...predictTopic(t, p) })).filter(x => x.support > 0 && x.pred >= o + 0.05).sort((a, b) => b.pred - a.pred);
    if (unseen.length) return { topic: rand.pick(unseen.slice(0, 3)).t, how: 'probe', pred: unseen[0].pred };
  }
  /* Thompson sampling: draw a plausible interest for every topic from what is known, take the best draw.
     A topic never shown starts not from «anything is possible» but from what its field, mood and kind of people predict
     (worth three showings): otherwise, among two hundred unknown topics one lucky draw always beats the known favourites,
     and «по профилю» turns into one more round of looking around — that is the job of the branches above. */
  let best = null, bs = -1; const K = 3;
  for (const t of pool) {
    const [a, b] = p.ab(`topic:${t.id}`), [c, d] = p.ab(`domain:${t.domain}`), [e, g] = p.ab(`mood:${t.mood}`), pr = predictTopic(t, p).pred;
    const s = 0.55 * rand.beta(a - 0.7 + K * pr, b - 0.7 + K * (1 - pr)) + 0.33 * rand.beta(c, d) + 0.12 * rand.beta(e, g);
    if (s > bs) { bs = s; best = t; }
  }
  return { topic: best || rand.pick(topics), how: 'exploit' };
}

/* which form the next material takes; about every sixteenth one is a pure style card (colour and style without a subject) */
export function chooseFormat(p, { rand = rng(), available = ['article', 'photo', 'video'], sinceStyle = 0, mostly = 'video' } = {}) {
  /* the feed is a feed of clips: close to nine in ten; the rest — a photo, an article, a style card — keep the other formats measured */
  if (sinceStyle >= 14 && rand() < 0.5 || sinceStyle >= 18) return 'style';
  if (mostly && available.includes(mostly) && rand() < 0.92) return mostly;
  let best = available[0], bs = -1;
  for (const f of available) { const [a, b] = p.ab(`format:${f}`); const s = rand.beta(a, b) + (f === 'article' ? 0.03 : 0); if (s > bs) { bs = s; best = f; } }
  return best;
}

/* how well the colours of a prepared material suit the viewer: the mean of what is reliably known about its colour keys */
export function colourFit(p, keys) {
  const st = keys.filter(k => /^(hue|tone|sat|temp|style):/.test(k)).map(k => p.stat(k)).filter(s => s && s.sig);
  return st.length ? mean(st.map(s => s.lift)) : 0;
}
/* the interest to book under the colour keys of a showing: the part explained by its subject (or by «it was a style card») is taken out,
   so that «тёмное» does not get blamed for a topic the viewer simply does not like */
export function colourValue(p, contextKey, interest) {
  const k = p.get(contextKey); return k && k.n >= 3 ? clamp(interest - (p.mean(contextKey) - p.overall())) : interest;
}

/* ───────── reading the profile ───────── */
const label = (cat, key) => cat.label(key);

/* who the viewer is: shares of the audience archetypes. flat = the viewer shows no preference between the fields */
export function segments(p, cat) {
  const v = {}, sg = signal(p);
  /* a field is measured against the middle of all fields, not against the average showing: the feed shows mostly what the viewer
     likes, so the average showing is already «a favourite» and would make every field look worse than it is */
  const ms = cat.domains.map(d => p.mean(`domain:${d.id}`)).filter(m => m != null), o = ms.length ? median(ms) : p.overall();
  for (const d of cat.domains) { const m = p.mean(`domain:${d.id}`); v[d.id] = m == null ? 0 : m - o; }
  /* an archetype is made by what a person is drawn to; what leaves them cold counts against it only lightly */
  const sc = cat.archetypes.map(a => { let num = 0, den = 0; for (const [d, w] of Object.entries(a.domains)) { const x = v[d] || 0; num += w * (x > 0 ? x : 0.3 * x); den += w; } return { id: a.id, ru: a.ru, about: a.about, score: num / den }; });
  const T = 0.07, mx = Math.max(...sc.map(s => s.score)), ex = sc.map(s => Math.exp((s.score - mx) / T)), sum = ex.reduce((a, b) => a + b, 0);
  sc.forEach((s, i) => { s.share = ex[i] / sum; });
  const seenD = cat.domains.filter(d => (p.get(`domain:${d.id}`) || {}).n).length, liked = p.list('domain', 3).filter(s => s.sig && s.lift > 0 && s.interest >= 0.45).sort((a, b) => b.lift - a.lift);
  const flat = !sg.ok || !liked.length;
  return { list: sc.sort((a, b) => b.share - a.share), flat, why: !sg.ok ? sg.text : !liked.length ? 'Ни одна область пока не выделяется из остальных.' : null, confidence: flat ? 0 : clamp(Math.min(p.total / 40, seenD / cat.domains.length) * clamp(liked[0].lift / 0.15)), seenDomains: seenD, liked };
}

/* the best of a facet; nothing if there is no signal */
export const topKeys = (p, prefix, n = 5, minN = 1) => p.list(prefix, minN).sort((a, b) => b.interest - a.interest).slice(0, n);
/* the same, but only what really stands above the viewer's usual level. One showing proves nothing about a topic:
   a topic counts when it was liked at least twice, or when its whole field is reliably liked; any other key must be reliable itself */
export function liked(p, prefix, n = 5) {
  if (!signal(p).ok) return [];
  const ok = s => s.lift > 0.05 && s.interest >= 0.45 && (prefix === 'topic' ? s.n >= 2 || fieldLiked(p, s.key) : s.sig);
  return topKeys(p, prefix, 999).filter(ok).slice(0, n);
}
let fieldOf = () => null; export const setFieldOf = fn => { fieldOf = fn; }; // topic key → key of its field (given by the catalogue)
const fieldLiked = (p, topicKey) => { const d = fieldOf(topicKey), s = d && p.stat(d); return !!(s && s.sig && s.lift > 0); };

/* «хочет, но ещё не знает».
   found: Argus brought the topic itself (the viewer did not pick it with a glance), the reaction was clearly above the viewer's usual,
   and the topic lies OUTSIDE the fields the viewer already reliably favours — so it is news, not one more proof of a known taste.
   next: never shown, expected high from what is known about its field, mood and kind of people; at most two per field. */
export function latent(p, cat, n = 5, exclude = []) {
  if (!signal(p).ok) return { found: [], next: [] };
  const o = p.overall(), ex = new Set(exclude), dom = id => (cat.topic(id) || {}).domain;
  const fav = p.list('domain', 3).filter(s => s.sig && s.lift > 0).sort((a, b) => b.interest - a.interest), top2 = new Set(fav.map(s => s.key.split(':')[1])); // every field the viewer reliably favours
  /* «живее обычного»: clearly above the usual level — or, when the feed already shows mostly favourites and the usual level is high,
     as good as the favourites themselves */
  const bar = Math.max(0.6, Math.min(o + 0.12, fav.length ? mean(fav.slice(0, 2).map(s => s.interest)) - 0.05 : 1));
  const found = p.list('topic').filter(s => !ex.has(s.key) && s.how !== 'gaze' && s.interest >= bar && !top2.has(dom(s.key.split(':')[1]))).sort((a, b) => b.interest - a.interest).slice(0, n);
  const per = {}, next = [];
  for (const x of cat.topics.filter(t => !(p.get(`topic:${t.id}`) || {}).n && !ex.has(`topic:${t.id}`)).map(t => ({ topic: t, ...predictTopic(t, p) })).filter(x => x.support >= 1 && x.pred >= Math.max(0.5, o + 0.06)).sort((a, b) => b.pred - a.pred)) {
    if ((per[x.topic.domain] = (per[x.topic.domain] || 0) + 1) > 2) continue; next.push(x); if (next.length >= n) break;
  }
  return { found, next };
}

/* colour and style: what the viewer reliably stays with and smiles at, and where the viewer is reliably lost */
export function palette(p) {
  const all = ['hue', 'tone', 'sat', 'temp', 'style'].flatMap(f => p.list(f, 3)), sure = signal(p).ok ? all.filter(s => s.sig) : [];
  const joy = s => 0.55 * s.interest + 0.45 * Math.min(1, (s.smile || 0) * 2.5), loss = s => 0.6 * (s.away || 0) + 0.25 * s.cut + 0.15 * Math.min(1, (s.neg || 0) * 2.5) + 0.3 * Math.max(0, -s.lift);
  return {
    joy: sure.filter(s => s.lift > 0).map(s => ({ ...s, joy: joy(s) })).sort((a, b) => b.joy - a.joy).slice(0, 5),
    lose: sure.filter(s => s.lift < 0).map(s => ({ ...s, loss: loss(s) })).sort((a, b) => b.loss - a.loss).slice(0, 5),
    overall: p.overall(), known: all.length, tested: all.filter(s => s.n >= 3).length,
  };
}

/* where the viewer is lost: any key that is reliably below the viewer's usual level */
export function lossZones(p, n = 6) {
  if (!signal(p).ok) return [];
  return p.shown().map(k => p.stat(k)).filter(s => s.sig && s.lift < 0).map(s => ({ ...s, loss: 0.5 * (s.away || 0) + 0.3 * s.cut + 0.2 * Math.min(1, (s.neg || 0) * 2.5) + 0.5 * -s.lift }))
    .sort((a, b) => b.loss - a.loss).slice(0, n);
}

/* ───────── habits: how this person watches ───────── */
export const CAP = { article: 18, photo: 10, style: 8, video: 30 };
/* without a camera the viewer turns the pages: «to the end» is a shorter time than the feed would give by itself */
export const CAP_MANUAL = { article: 12, photo: 8, style: 6, video: 20 };
export class Habits {
  constructor(saved) { Object.assign(this, { durs: [], spans: [], decisions: [], blinks: [], sessions: 0, seconds: 0, views: 0, formats: {}, curve: [] }, saved || {}); }
  startSession() { this.sessions++; this.curve = []; }
  record(exp, interest, format) {
    const push = (a, v, cap = 300) => { a.push(Math.round(v * 100) / 100); if (a.length > cap) a.shift(); };
    push(this.durs, exp.dur); this.seconds += exp.dur; this.views++;
    if (exp.firstAwayAt != null) push(this.spans, exp.firstAwayAt);
    /* «не моё»: the viewer left before half of the material — by a swipe, a button or simply by looking away */
    if (['skip', 'away', 'bored', 'teaser'].includes(exp.endedBy) && exp.dur < exp.cap * 0.5) push(this.decisions, exp.dur);
    if (exp.camera && exp.dur >= 6) push(this.blinks, exp.blinks / exp.dur * 60);
    const f = this.formats[format] || (this.formats[format] = { n: 0, s: 0, t: 0, done: 0 }); f.n++; f.s += interest; f.t += exp.dur; if (exp.dur >= exp.cap * 0.9) f.done = (f.done || 0) + 1;
    push(this.curve, interest, 400);
  }
  summary() {
    const c = this.curve, third = Math.floor(c.length / 3);
    const fatigue = c.length >= 12 ? mean(c.slice(-third)) - mean(c.slice(0, third)) : null;
    const fm = Object.entries(this.formats).filter(([, v]) => v.n >= 3).map(([k, v]) => ({ format: k, n: v.n, interest: v.s / v.n, avg: v.t / v.n, done: (v.done || 0) / v.n })).sort((a, b) => b.interest - a.interest);
    return {
      views: this.views, sessions: this.sessions, minutes: this.seconds / 60,
      medianDwell: this.durs.length ? median(this.durs) : null,
      span: this.spans.length >= 3 ? median(this.spans) : null,
      decision: this.decisions.length >= 3 ? median(this.decisions) : null,
      blinkPerMin: this.blinks.length >= 2 ? median(this.blinks) : null,
      pace: this.seconds > 20 ? this.views / (this.seconds / 60) : null,
      formats: fm, bestFormat: fm.length >= 2 && fm[0].interest - fm[fm.length - 1].interest > 0.08 ? fm[0] : null, fatigue,
      /* quick scanner or deep reader */
      tempo: this.durs.length < 6 ? null : median(this.durs) < 4.5 ? 'fast' : median(this.durs) > 9 ? 'deep' : 'even',
    };
  }
  toJSON() { const { durs, spans, decisions, blinks, sessions, seconds, views, formats } = this; return { durs, spans, decisions, blinks, sessions, seconds, views, formats }; }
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
   tiles: [{topic, share}] — share of the glance (weighted by the face's reaction) or of the pointer each tile got.
   The fields that drew the eye get a head start. */
export function coldStart(p, tiles, cat) {
  const mx = Math.max(...tiles.map(t => t.share), 1e-9), any = tiles.some(t => t.share > 0);
  if (!any) return { top: [], signal: false };
  for (const t of tiles) { const v = 0.15 + 0.75 * (t.share / mx); p.hint([`topic:${t.topic.id}`, `domain:${t.topic.domain}`, `mood:${t.topic.mood}`], v, 0.5 + t.share); }
  const top = [...tiles].sort((a, b) => b.share - a.share).filter(t => t.share >= 0.18).slice(0, 2).map(t => ({ topic: t.topic, share: t.share, domain: cat.domain(t.topic.domain) }));
  return { top, signal: true };
}

/* ───────── the personal page and the marketing brief ───────── */
export function pagePlan(p, habits, cat) {
  const sg = signal(p), h = habits.summary(), topics = liked(p, 'topic', 6), pal = palette(p);
  if (!topics.length) return { ready: false, why: !sg.ok ? sg.text : `Ни один материал пока не удержал вас заметно дольше остальных (средний интерес ${Math.round(p.overall() * 100)} из 100). Собирать страницу не из чего.` };
  const lat = latent(p, cat, 3, topics.map(s => s.key));
  const pick = f => { const l = pal.joy.find(s => s.key.startsWith(f + ':')); return l ? l.key.split(':')[1] : null; };
  const hue = pick('hue'), tone = pick('tone'), temp = pick('temp'), style = pick('style');
  const layout = h.tempo === 'fast' ? 'grid' : h.tempo === 'deep' ? 'longread' : 'mixed';
  const fmt = h.bestFormat ? h.bestFormat.format : null;
  const why = [];
  why.push(`Главный блок — «${label(cat, topics[0].key)}»: интерес ${Math.round(topics[0].interest * 100)} из 100 при вашем обычном ${Math.round(p.overall() * 100)} (${plural(topics[0].n, 'показ', 'показа', 'показов')}).`);
  why.push(hue || tone ? `Цвета страницы — ${[tone && label(cat, 'tone:' + tone), hue && label(cat, 'hue:' + hue)].filter(Boolean).join(', ')}: на них ваша реакция надёжно выше обычной.` : 'Цвета страницы — по умолчанию: надёжной разницы в вашей реакции на цвета пока нет.');
  why.push(layout === 'grid' ? 'Плотная сетка коротких карточек: вы решаете быстро.' : layout === 'longread' ? 'Крупные блоки с текстом: вы смотрите подолгу.' : 'Смешанная раскладка: темп просмотра ровный.');
  if (fmt) why.push(`Больше всего формата «${label(cat, 'format:' + fmt)}» — он держит вас лучше остальных.`);
  if (lat.found.length) why.push(`Блок открытий: ${lat.found.map(s => '«' + label(cat, s.key) + '»').join(', ')} — это вне ваших любимых областей, а смотрели вы живее обычного.`);
  return { ready: true, hero: topics[0], sections: topics.slice(1, 4), found: lat.found, next: lat.next, hue, tone, temp, style, layout, format: fmt, why, avoid: pal.lose.slice(0, 3) };
}

export function brief(p, habits, cat) {
  const sg = signal(p), seg = segments(p, cat), h = habits.summary(), top = liked(p, 'topic', 5), pal = palette(p), lz = lossZones(p, 4), who = liked(p, 'who', 3, 3), mood = liked(p, 'mood', 2, 3);
  const offers = top.slice(0, 3).flatMap(s => { const t = cat.topic(s.key.split(':')[1]); return t ? t.offers.slice(0, 1).map(o => ({ offer: o, topic: t })) : []; });
  return {
    ok: sg.ok && top.length > 0, why: !sg.ok ? sg.text : !top.length ? 'Ни одна тема не держит зрителя заметно лучше остальных — рекомендовать нечего.' : null,
    segment: seg.flat ? [] : seg.list.slice(0, 2), confidence: seg.confidence, show: top, who, mood,
    creative: { format: h.bestFormat ? h.bestFormat.format : null, colours: pal.joy.filter(s => !s.key.startsWith('style:')).slice(0, 3), hook: h.decision },
    avoid: lz, offers,
  };
}

/* How this person's face answers: what it does on the showings watched to the end, and on the ones left early.
   The split is by behaviour (stayed / left), not by the interest number — that number is itself made of the face.
   journal: [{part, attn, face: {smile, surprise, …}}]. Returns the signs (all: over every showing with a camera) ordered by how much
   they differ between the two; ready: false while either group is smaller than five — then there is nothing to compare. */
export function facePortrait(journal) {
  const cam = journal.filter(j => j.attn != null && j.face), stay = cam.filter(j => j.part >= 0.9), left = cam.filter(j => j.part < 0.4), keys = ['smile', ...XF];
  const avg = (a, k) => (a.length ? a.reduce((x, j) => x + (j.face[k] || 0), 0) / a.length : 0);
  const rows = keys.map(k => ({ key: k, ru: FACE_RU[k] || k, all: avg(cam, k), stay: avg(stay, k), left: avg(left, k) })).map(r => ({ ...r, diff: r.stay - r.left })).filter(r => Math.max(Math.abs(r.all), Math.abs(r.stay), Math.abs(r.left)) >= 0.03).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || Math.abs(b.all) - Math.abs(a.all));
  return { ready: stay.length >= 5 && left.length >= 5, seen: cam.length, stayed: stay.length, left: left.length, rows };
}
/* Which signs came to weigh more or less for this person than they do to begin with (Scorer.tune, Scorer.learn). */
export function tuned(scorer) {
  return FACE.map(k => ({ key: k, ru: FACE_RU[k] || k, prior: PRIOR_W[k], w: scorer.w[k], diff: scorer.w[k] - PRIOR_W[k] })).filter(r => Math.abs(r.diff) >= 0.05).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}

/* buying interest: not «it is interesting», but what the viewer did when a product was put in front of them.
   triggers: [{topic, kind, held, looked, tapped}] */
export function buying(triggers, cat) {
  const by = {};
  for (const t of triggers) { const tp = cat.topic(t.topic); if (!tp) continue; const d = by[tp.domain] || (by[tp.domain] = { domain: tp.domain, shown: 0, held: 0, looked: 0, tapped: 0 }); d.shown++; if (t.held) d.held++; if (t.looked) d.looked++; if (t.tapped) d.tapped++; }
  return Object.values(by).map(d => ({ ...d, score: (d.tapped * 1 + d.looked * 0.6 + d.held * 0.25) / d.shown })).sort((a, b) => b.score - a.score || b.shown - a.shown);
}

/* did the choosing work on this viewer: showings Argus chose against showings by pure chance (the control group).
   Style cards are left out of both — they are not chosen by topic. journal: [{how, interest, format}] */
export function selfTest(journal) {
  const j = journal.filter(x => x.format !== 'style'), m = a => (a.length ? a.reduce((x, y) => x + y.interest, 0) / a.length : null);
  const chosen = j.filter(x => ['exploit', 'probe', 'gaze', 'tap'].includes(x.how)), chance = j.filter(x => x.how === 'random'), around = j.filter(x => x.how === 'explore');
  const a = m(chosen), b = m(chance);
  return { chosen: { n: chosen.length, mean: a }, chance: { n: chance.length, mean: b }, around: { n: around.length, mean: m(around) }, ready: chosen.length >= 8 && chance.length >= 5, lift: a != null && b ? a / b - 1 : null };
}

/* ───────── how much Argus can add: a model, not a promise ─────────
   Two layers. Behaviour (time, scrolling, taps) works for everyone. The camera adds precision only for those who allowed it.
   All rates are fractions (0.1 = 10 %). */
export function uplift({ visitors, baseCR, aov, optIn, liftCam, liftBehav, engCam, engBehav, ctrLift, adImpr = 0, baseCTR = 0, reachEl = 0.5, potShare = 0.3, potEng = 0.5, coldEng = 0.1 }) {
  const mix = (cam, beh) => optIn * cam + (1 - optIn) * beh;
  const sales = mix(liftCam, liftBehav), eng = mix(engCam, engBehav);
  const orders0 = visitors * baseCR, orders1 = orders0 * (1 + sales);
  /* Reach. Ad auctions give cheaper impressions to ads people react to: with the same budget a better-clicked ad is shown to more people.
     How strongly is not known in advance — reachEl is that strength (0 = not at all, 1 = one to one), an assumption like the rest. */
  const reach = reachEl * ctrLift, clicks = (1 + reach) * (1 + ctrLift) - 1;
  /* Engagement by kind of visitor: «потенциальные» came with an interest, «непотенциальные» came by chance. */
  const pot = visitors * potShare, cold = visitors - pot, grow = (n, rate) => Math.min(n, n * rate * (1 + eng));
  return {
    salesLift: sales, camPart: optIn * (liftCam - liftBehav), behavPart: (1 - optIn) * liftBehav, camShare: optIn * liftCam,
    orders0, orders1, extraOrders: orders1 - orders0, extraRevenue: (orders1 - orders0) * aov,
    engagementLift: eng,
    reachLift: reach, impr0: adImpr, impr1: adImpr * (1 + reach), clicksLift: clicks, clicks0: adImpr * baseCTR, clicks1: adImpr * baseCTR * (1 + clicks),
    pot0: pot * potEng, pot1: grow(pot, potEng), cold0: cold * coldEng, cold1: grow(cold, coldEng),
    /* how many of each hundred visitors have to allow the camera for it to add one percent of sales on top of behaviour */
    optInPerPct: liftCam > liftBehav ? 0.01 / (liftCam - liftBehav) : null,
  };
}
export const UPLIFT_PRESETS = {
  low: { ru: 'Осторожный', optIn: 0.03, liftCam: 0.10, liftBehav: 0.03, engCam: 0.10, engBehav: 0.04, ctrLift: 0.05, reachEl: 0.3 },
  base: { ru: 'Базовый', optIn: 0.10, liftCam: 0.15, liftBehav: 0.06, engCam: 0.20, engBehav: 0.08, ctrLift: 0.10, reachEl: 0.5 },
  high: { ru: 'Смелый', optIn: 0.25, liftCam: 0.25, liftBehav: 0.10, engCam: 0.35, engBehav: 0.12, ctrLift: 0.20, reachEl: 0.7 },
};
