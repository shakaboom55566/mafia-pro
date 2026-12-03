/* Argus GMM — the eye. Camera → face landmarks → samples, about 15 per second.
   The picture from the camera is processed in this tab (MediaPipe Face Landmarker, WebAssembly) and is never stored or sent anywhere:
   what leaves this module is numbers — the movements of the face (brows, lids, cheeks, nose, lips, chin, jaw), each 0..1, three lengths
   around the nose, the angles of the head, the position of the eyes. The names of the model's own numbers are checked against a real run of it (test/fixtures/blendshapes.json). */

import { MOVES } from './brain.js';

const avg = (b, a, c) => ((b[a] || 0) + (b[c] || 0)) / 2;
const deg = r => r * 180 / Math.PI;

/* The nose, from the points of the face: the model's own number for a wrinkled nose stays at zero on real faces (brain.js, BLIND), its
   478 points do move. Three lengths along the face's own vertical, in widths of the face between the outer corners of the eyes: from
   the inner corners of the eyes down to the wings of the nose, from the inner ends of the brows down to those corners, from the bridge
   of the nose down to its tip. Depth is used, so a head tilted to the shoulder changes nothing. Each is given as 8 × (0.6 − length):
   it grows as the length shrinks, and 0.08 is a hundredth of that width — the step the calm level is kept by (brain.js, Baseline).
   null: the points are not a face */
export function noseFrom(lm, aspect = 4 / 3) {
  const P = i => [lm[i].x * aspect, lm[i].y, (lm[i].z || 0) * aspect], sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  const R = sub(P(263), P(33)), S = Math.hypot(...R), U = sub(P(168), P(2)), k = dot(U, R) / (S * S || 1e-9), u = U.map((x, i) => x - k * R[i]), L = Math.hypot(...u);
  if (S < 1e-6 || L < 1e-6) return null;
  const v = (a, c) => dot(sub(P(a), P(c)), u) / L / S, up = len => 8 * (0.6 - len);
  return { noseWing: up((v(133, 48) + v(362, 278)) / 2), noseBrow: up((v(107, 133) + v(336, 362)) / 2), noseTip: up(v(168, 4)) };
}

/* one MediaPipe result → one sample. aspect = width / height of the camera picture.
   read: a Set that collects the names of the model's numbers this function asks for (see namesCheck) */
export function sampleFrom(res, t, aspect = 4 / 3, read = null) {
  const lm = res && res.faceLandmarks && res.faceLandmarks[0];
  if (!lm || lm.length < 478) return { t, present: false };
  let b = {}; for (const c of ((res.faceBlendshapes || [])[0] || { categories: [] }).categories) b[c.categoryName] = c.score;
  if (read) b = new Proxy(b, { get: (o, k) => { read.add(k); return o[k]; } });
  const m = ((res.facialTransformationMatrixes || [])[0] || {}).data;
  /* head turn from the rotation part of the 4×4 matrix (stored by columns) */
  const yaw = m ? deg(Math.atan2(m[8], m[10])) : 0, pitch = m ? -deg(Math.asin(Math.max(-1, Math.min(1, m[9])))) : 0, roll = m ? deg(Math.atan2(m[1], m[5])) : 0;
  /* where the iris sits between the corners of the eye: u along the eye, v across it */
  const eye = (a, c, i) => { const A = lm[a], C = lm[c], I = lm[i], dx = (C.x - A.x) * aspect, dy = C.y - A.y, L = dx * dx + dy * dy || 1e-9, px = (I.x - A.x) * aspect, py = I.y - A.y; return [(px * dx + py * dy) / L, (py * dx - px * dy) / L]; };
  const [u1, v1] = eye(33, 133, 468), [u2, v2] = eye(362, 263, 473);
  /* from the middle of the upper lid to the centre of the iris, across the eye, in lengths of the eye */
  const lid = (a, c, up, i) => { const A = lm[a], C = lm[c], U = lm[up], I = lm[i], dx = (C.x - A.x) * aspect, dy = C.y - A.y, L = dx * dx + dy * dy || 1e-9; return Math.abs((I.y - U.y) * dx - (I.x - U.x) * aspect * dy) / L; };
  const lookH = ((b.eyeLookOutLeft || 0) - (b.eyeLookInLeft || 0) + (b.eyeLookInRight || 0) - (b.eyeLookOutRight || 0)) / 2;
  const lookV = ((b.eyeLookUpLeft || 0) + (b.eyeLookUpRight || 0) - (b.eyeLookDownLeft || 0) - (b.eyeLookDownRight || 0)) / 2;
  const dif = (a, c) => Math.abs((b[a] || 0) - (b[c] || 0));
  return {
    t, present: true, yaw, pitch, roll,
    feat: [(u1 + u2) / 2 - 0.5, (v1 + v2) / 2, lookH, lookV, yaw / 30, pitch / 30],
    lookMax: Math.max(b.eyeLookOutLeft || 0, b.eyeLookOutRight || 0, b.eyeLookUpLeft || 0, b.eyeLookDownLeft || 0),
    /* brows — and with them the forehead: the model has no number for the forehead itself, the brows lift and crease it */
    browInner: b.browInnerUp || 0, browOuter: avg(b, 'browOuterUpLeft', 'browOuterUpRight'),
    browUp: Math.max(b.browInnerUp || 0, avg(b, 'browOuterUpLeft', 'browOuterUpRight')),
    browDown: avg(b, 'browDownLeft', 'browDownRight'),
    browAsym: Math.max(dif('browOuterUpLeft', 'browOuterUpRight'), dif('browDownLeft', 'browDownRight')),
    /* lids. lidLow: how low the upper lid sits over the iris (0 = far above its centre, 1 = on it), measured on the picture itself:
       when the eyes look down the lid goes down with the iris and this stays as it was; when the lid droops, it grows */
    eyeWide: avg(b, 'eyeWideLeft', 'eyeWideRight'), eyeSquint: avg(b, 'eyeSquintLeft', 'eyeSquintRight'),
    eyesClosed: avg(b, 'eyeBlinkLeft', 'eyeBlinkRight'), lidLow: Math.max(0, Math.min(1, 1 - (lid(33, 133, 159, 468) + lid(362, 263, 386, 473)) / 2 / 0.3)),
    /* cheeks and nose: the model's own numbers (zero on every real face tried) and, for the nose, the points themselves */
    cheekRaise: avg(b, 'cheekSquintLeft', 'cheekSquintRight'), cheekPuff: b.cheekPuff || 0,
    sneer: avg(b, 'noseSneerLeft', 'noseSneerRight'), ...noseFrom(lm, aspect),
    /* lips */
    smile: avg(b, 'mouthSmileLeft', 'mouthSmileRight'), smileAsym: dif('mouthSmileLeft', 'mouthSmileRight'),
    frown: avg(b, 'mouthFrownLeft', 'mouthFrownRight'),
    lipPress: avg(b, 'mouthPressLeft', 'mouthPressRight'), lipPucker: b.mouthPucker || 0, lipFunnel: b.mouthFunnel || 0,
    lipStretch: avg(b, 'mouthStretchLeft', 'mouthStretchRight'), upperLipUp: avg(b, 'mouthUpperUpLeft', 'mouthUpperUpRight'), lowerLipDown: avg(b, 'mouthLowerDownLeft', 'mouthLowerDownRight'),
    lipRoll: avg(b, 'mouthRollLower', 'mouthRollUpper'), dimple: avg(b, 'mouthDimpleLeft', 'mouthDimpleRight'), mouthSide: dif('mouthLeft', 'mouthRight'),
    /* chin and jaw (the model gives no number for the tongue, and none for the ears: they are not read) */
    chinRaise: avg(b, 'mouthShrugLower', 'mouthShrugUpper'),
    jawOpen: b.jawOpen || 0, jawSide: dif('jawLeft', 'jawRight'), jawForward: b.jawForward || 0,
    scale: Math.hypot((lm[263].x - lm[33].x) * aspect, lm[263].y - lm[33].y),
    cx: lm[1].x, cy: lm[1].y,
    box: [Math.min(lm[234].x, lm[454].x), lm[10].y, Math.max(lm[234].x, lm[454].x), lm[152].y], // left, top, right, bottom of the face in the picture, 0..1
  };
}

/* Does the model really give every number this page reads? A name the model does not know would silently read as zero for ever —
   so the first result with a face is checked: given — how many numbers the model returned, read — how many of them are asked for,
   unknown — the names asked for that the model did not return (must be empty). */
export function namesCheck(res, aspect = 4 / 3) {
  const cats = ((res && res.faceBlendshapes || [])[0] || { categories: [] }).categories, given = cats.map(c => c.categoryName), read = new Set();
  if (!sampleFrom(res, 0, aspect, read).present || !given.length) return null;
  return { given: given.length, read: read.size, unknown: [...read].filter(n => !given.includes(n)) };
}

const MODEL = new URL('./vendor/face_landmarker.task', import.meta.url).href;
export class Sense {
  constructor(video) { this.video = video; this.on = null; this.running = false; this.idle = false; this.frames = 0; this.fps = 0; this.delegate = null; this.check = null; this._last = 0; this._fpsT = 0; this._fpsN = 0; }
  /* throws {code: 'denied' | 'nocamera' | 'insecure' | 'model'} */
  async start(progress = () => {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { code: 'insecure' };
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } }); }
    catch (e) { throw { code: e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'nocamera', error: e }; }
    this.video.srcObject = this.stream; this.video.muted = true; this.video.playsInline = true;
    try { await this.video.play(); } catch (e) { /* the picture still arrives once the page is tapped */ }
    progress('model');
    try {
      const v = await import('./vendor/vision_bundle.mjs');
      const files = await v.FilesetResolver.forVisionTasks(new URL('./vendor/wasm', import.meta.url).href);
      this._v = v; this._files = files;
      const opt = delegate => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
      try { this.lm = await v.FaceLandmarker.createFromOptions(files, opt('GPU')); this.delegate = 'GPU'; }
      catch (e) { this.lm = await v.FaceLandmarker.createFromOptions(files, opt('CPU')); this.delegate = 'CPU'; }
    } catch (e) { this.stop(); throw { code: 'model', error: e }; }
    this.running = true; this._loop();
  }
  _loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this._loop());
    const now = performance.now(), v = this.video;
    if (this.idle || now - this._last < 62 || v.readyState < 2 || !v.videoWidth) return; // idle: the viewer paused — frames are not looked at
    this._last = now;
    let res; try { res = this.lm.detectForVideo(v, now); } catch (e) { return; }
    this.frames++; this._fpsN++; if (now - this._fpsT >= 1000) { this.fps = this._fpsN * 1000 / (now - this._fpsT); this._fpsT = now; this._fpsN = 0; }
    if (!this.check) this.check = namesCheck(res, v.videoWidth / v.videoHeight);
    if (this.on) this.on(sampleFrom(res, now, v.videoWidth / v.videoHeight));
  }
  /* The same model, a second copy for still pictures: how many faces a picture of the feed shows (close enough to be read as a face).
     Resolves to a function picture → number, or null if it could not be set up. */
  async counter() {
    if (this._count !== undefined) return this._count; this._count = null;
    try { const lm = await this._v.FaceLandmarker.createFromOptions(this._files, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 4 }); this._lmImg = lm; this._count = img => { try { return this.running ? lm.detect(img).faceLandmarks.length : null; } catch (e) { return null; } }; } catch (e) {}
    return this._count;
  }
  stop() { this.running = false; if (this.stream) for (const t of this.stream.getTracks()) t.stop(); this.stream = null; if (this.video) this.video.srcObject = null; for (const m of [this.lm, this._lmImg]) try { m && m.close(); } catch (e) {} this.lm = this._lmImg = null; }
}

/* What the real model gives for a calm face (test/fixtures/blendshapes.json): not zeros. Drawn brows and narrowed lids sit at a third
   to a half at rest and FALL when the brows rise or the eyes open wide; pressed lips, a pushed-up chin, lids are a little above zero.
   The scripted viewer and the tests of the logic start from this face — with zeros they would never see a level slide down. */
export const CALM = { browDown: 0.33, eyeSquint: 0.48, eyesClosed: 0.06, lidLow: 0.5, lipPress: 0.1, lipRoll: 0.05, chinRaise: 0.05, browAsym: 0.05, smile: 0.02, noseWing: 1.53, noseBrow: 3.04, noseTip: 1.45 };
export const calmFace = () => ({ ...Object.fromEntries(MOVES.map(k => [k, 0.01])), ...CALM });

/* A scripted signal instead of a camera — for the automatic tests (argus/test/e2e.mjs open the page with ?sim=1 and move window.__argusSim).
   gaze: {x, y} in parts of the window; it replaces the calibrated gaze. */
export class SimSense {
  constructor() { this.on = null; this.running = false; this.idle = false; this.fps = 15; this.frames = 0; this.delegate = 'SIM'; }
  async start() {
    const st = (window.__argusSim = window.__argusSim || {}); Object.assign(st, { present: true, yaw: 0, pitch: 0, roll: 0, ...calmFace(), scale: 0.2, gaze: { x: 0.4, y: 0.4 }, ...st });
    this.running = true;
    this.timer = setInterval(() => { if (!this.running || this.idle) return; this.frames++; const s = window.__argusSim, t = performance.now(); if (this.on) this.on(s.present ? { t, present: true, lookMax: 0, cx: 0.5, cy: 0.5, box: [0.3, 0.2, 0.7, 0.8], feat: [0, 0, 0, 0, s.yaw / 30, s.pitch / 30], ...s, gazeDirect: s.gaze ? { ...s.gaze } : null } : { t, present: false }); }, 66);
  }
  stop() { this.running = false; clearInterval(this.timer); }
}
