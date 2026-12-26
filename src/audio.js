// CinematicAudioController: the whole soundtrack is synthesised into one buffer against the same
// timeline as the picture, so pause/seek/replay stay sample-accurate and deterministic.
import { rng } from './math.js';

export async function renderSoundtrack(tl, cfg) {
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil((tl.duration + 0.1) * sr), sr);
  const R = rng(2026);

  const master = ctx.createGain(); master.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
  const duck = ctx.createGain();                      // the breath of near-silence before the sprint
  duck.connect(comp); comp.connect(master); master.connect(ctx.destination);
  duck.gain.setValueAtTime(1, 0);
  duck.gain.setValueAtTime(1, tl.sprintStart - 0.24);
  duck.gain.linearRampToValueAtTime(0.03, tl.sprintStart - 0.17);
  duck.gain.setValueAtTime(0.03, tl.sprintStart - 0.02);
  duck.gain.linearRampToValueAtTime(1, tl.sprintStart);
  master.gain.setValueAtTime(0.8, tl.titleHoldEnd);
  master.gain.linearRampToValueAtTime(0.0001, tl.duration);

  const ir = ctx.createBuffer(2, sr * 2.6, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (R() * 2 - 1) * Math.pow(1 - i / d.length, 3.2) * (i < 600 ? i / 600 : 1);
  }
  const reverb = ctx.createConvolver(); reverb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.55; reverb.connect(wet); wet.connect(duck);

  const bus = {};
  for (const [name, level] of Object.entries(cfg.audio.levels)) {
    const g = ctx.createGain(); g.gain.value = level; g.connect(duck);
    const send = ctx.createGain(); send.gain.value = name === 'impacts' || name === 'sting' ? 0.55 : 0.28; g.connect(send); send.connect(reverb);
    bus[name] = g;
  }

  const white = ctx.createBuffer(1, sr * 4, sr), brown = ctx.createBuffer(1, sr * 4, sr);
  { const w = white.getChannelData(0), b = brown.getChannelData(0); let last = 0;
    for (let i = 0; i < w.length; i++) { w[i] = R() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; } }

  /** piecewise envelope: points are [time, value]; exponential segments, silent outside */
  const env = (param, pts) => {
    param.setValueAtTime(Math.max(1e-4, pts[0][1]), Math.max(0, pts[0][0]));
    for (const [t, v] of pts.slice(1)) param.exponentialRampToValueAtTime(Math.max(1e-4, v), Math.max(0.001, t));
  };
  const out = (node, dest, pan) => {
    if (!pan) return node.connect(dest);
    const p = ctx.createStereoPanner(); env2(p.pan, pan); node.connect(p); p.connect(dest);
  };
  const env2 = (param, pts) => { param.setValueAtTime(pts[0][1], Math.max(0, pts[0][0])); for (const [t, v] of pts.slice(1)) param.linearRampToValueAtTime(v, t); };
  const filter = (type, freq, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; env(f.frequency, freq); return f; };

  function tone(dest, { type = 'sine', freq, gain, lp, pan, detune = 0 }) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t0 = Math.max(0, gain[0][0]), t1 = gain.at(-1)[0];
    o.type = type; o.detune.value = detune; env(o.frequency, freq); env(g.gain, gain);
    if (lp) { const f = filter('lowpass', lp); o.connect(f); f.connect(g); } else o.connect(g);
    out(g, dest, pan); o.start(t0); o.stop(t1 + 0.05);
  }
  function noise(dest, { src = white, type = 'bandpass', freq, q = 0.8, gain, pan }) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = filter(type, freq, q), t0 = Math.max(0, gain[0][0]);
    s.buffer = src; s.loop = true; env(g.gain, gain); s.connect(f); f.connect(g); out(g, dest, pan);
    s.start(t0, R() * 3); s.stop(gain.at(-1)[0] + 0.05);
  }
  const hit = (dest, t, { from = 110, to = 34, len = 0.9, level = 0.8, click = 0.25 } = {}) => {
    tone(dest, { freq: [[t, from], [t + len * 0.4, to]], gain: [[t, 0.001], [t + 0.008, level], [t + len, 0.001]] });
    noise(dest, { type: 'lowpass', freq: [[t, 2400], [t + 0.25, 120]], gain: [[t, 0.001], [t + 0.004, click], [t + 0.3, 0.001]] });
  };
  const whoosh = (dest, t, len, level, lo, hi, pan) => noise(dest, {
    q: 1.4, freq: [[t, lo], [t + len * 0.55, hi], [t + len, lo * 1.4]],
    gain: [[t, 0.001], [t + len * 0.55, level], [t + len, 0.001]], pan: pan && [[t, pan[0]], [t + len, pan[1]]],
  });

  const A = tl.characterReveal, S = tl.surpriseStart, M = tl.machineReveal, P = tl.sprintPrep, G = tl.sprintStart, T = tl.titleScene, W = tl.sweepStart, E = tl.sweepEnd;
  const rumbleAt = Math.max(0.02, A - 0.8), toneAt = Math.max(0.05, A - 0.35);

  // 01-02 rumble and atmosphere
  noise(bus.rumble, { src: brown, type: 'lowpass', freq: [[rumbleAt, 70], [S, 130]], gain: [[rumbleAt, 0.001], [A + 0.2, 0.9], [S, 0.45], [M, 0.18], [P, 0.001]] });
  tone(bus.rumble, { freq: [[rumbleAt, 36], [S, 41]], gain: [[rumbleAt, 0.001], [A + 0.4, 0.22], [S, 0.14], [M, 0.001]] });
  [110, 164.81, 220.6].forEach((f, i) => tone(bus.tension, { type: 'sawtooth', detune: (i - 1) * 7,
    freq: [[toneAt, f * 0.97], [S, f]], lp: [[toneAt, 180], [S, 1100]], gain: [[toneAt, 0.001], [S - 0.5, 0.05], [S + 0.1, 0.001]] }));
  hit(bus.impacts, A, { from: 80, to: 45, len: 0.7, level: 0.3, click: 0.08 });

  tone(bus.rumble, { type: 'triangle', freq: [[rumbleAt, 72], [S, 82]], gain: [[rumbleAt, 0.001], [A, 0.09], [S, 0.05], [M, 0.001]] });

  // 03 surprise: rise, accent, anticipation
  tone(bus.tension, { type: 'triangle', freq: [[S + 0.1, 330], [S + 0.45, 587]], gain: [[S + 0.1, 0.001], [S + 0.43, 0.11], [S + 0.47, 0.001]] });
  [587.33, 622.25, 880].forEach(f => tone(bus.tension, { type: 'sawtooth', freq: [[S + 0.45, f], [S + 0.9, f * 0.985]],
    lp: [[S + 0.45, 5200], [S + 0.9, 700]], gain: [[S + 0.45, 0.001], [S + 0.462, 0.11], [S + 1.0, 0.001]] }));
  hit(bus.impacts, S + 0.45, { from: 170, to: 60, len: 0.45, level: 0.45 });
  for (const d of [0.8, 0.98]) hit(bus.impacts, S + d, { from: 70, to: 40, len: 0.22, level: 0.4, click: 0.03 });

  // 04 machine: whoosh, metal, energy
  whoosh(bus.whoosh, M + 0.1, 0.6, 0.5, 300, 3200, [0.6, -0.4]);
  [1, 2.76, 5.40, 8.93].forEach((r, i) => tone(bus.impacts, { freq: [[M + 0.5, 196 * r], [M + 2, 196 * r * 0.998]],
    gain: [[M + 0.5, 0.001], [M + 0.506, 0.2 / (i + 1)], [M + 2.0 - i * 0.28, 0.001]] }));
  hit(bus.impacts, M + 0.5, { from: 95, to: 36, len: 1.0, level: 0.65 });
  noise(bus.tension, { freq: [[M + 1.1, 400], [P, 3800]], q: 2.5, gain: [[M + 1.1, 0.001], [P - 0.05, 0.28], [P + 0.03, 0.001]] });
  tone(bus.tension, { type: 'sawtooth', freq: [[M + 1.1, 98], [P, 392]], lp: [[M + 1.1, 300], [P, 2600]], gain: [[M + 1.1, 0.001], [P - 0.05, 0.09], [P + 0.03, 0.001]] });

  // 05 anticipation
  hit(bus.impacts, P + 0.1, { from: 75, to: 30, len: 0.8, level: 0.7, click: 0.1 });
  noise(bus.tension, { freq: [[P + 0.4, 250], [G - 0.2, 2200]], q: 3, gain: [[P + 0.4, 0.001], [G - 0.22, 0.22], [G - 0.19, 0.001]] });
  tone(bus.tension, { freq: [[P + 0.4, 220], [G - 0.2, 880]], gain: [[P + 0.4, 0.001], [G - 0.22, 0.09], [G - 0.19, 0.001]] });

  // 06 sprint
  tone(bus.whoosh, { type: 'sawtooth', freq: [[G, 55], [G + 0.45, 330], [T - 0.2, 520]], lp: [[G, 250], [G + 0.6, 3200]], gain: [[G, 0.001], [G + 0.06, 0.2], [T - 0.2, 0.12], [T, 0.001]] });
  hit(bus.impacts, G, { from: 130, to: 40, len: 0.5, level: 0.55, click: 0.4 });
  whoosh(bus.whoosh, G + 0.2, 0.75, 0.85, 350, 5200, [-0.9, 0.9]);
  [1, 1.5, 2.01].forEach(r => tone(bus.tension, { type: 'triangle', freq: [[G + 0.6, 300 * r], [T - 0.2, 1400 * r]], gain: [[G + 0.6, 0.001], [T - 0.22, 0.07], [T - 0.19, 0.001]] }));
  hit(bus.impacts, T - 0.2, { from: 90, to: 28, len: 2.0, level: 1.0, click: 0.6 });
  noise(bus.impacts, { type: 'lowpass', freq: [[T - 0.2, 7000], [T + 0.5, 180]], gain: [[T - 0.2, 0.001], [T - 0.188, 0.6], [T + 0.7, 0.001]] });

  // 07 the light: a shimmer that travels with it, left to right
  const mid = W + tl.sweepDuration * 0.45, pan = [[W, -0.9], [E, 0.9]];
  noise(bus.sweep, { freq: [[W, 2200], [mid, 5200], [E, 3400]], q: 3, gain: [[W, 0.001], [mid, 0.2], [E + 0.2, 0.001]], pan });
  [1174.66, 1760, 2349.3, 2637].forEach((f, i) => tone(bus.sweep, { freq: [[W, f], [E, f * 1.006]], pan,
    gain: [[W + i * 0.12, 0.001], [mid + i * 0.15, 0.045], [E + 0.5, 0.001]] }));
  whoosh(bus.sweep, W, tl.sweepDuration, 0.16, 200, 1400, [-0.8, 0.8]);

  // 08 logo sting: swells as the last letters light, peaks, then settles
  const peak = E + 0.2, start = E - 0.45, tail = peak + 1.7;
  [73.42, 110, 146.83, 185, 220, 329.63].forEach((f, i) => { for (const dt of [-6, 6]) tone(bus.sting, {
    type: 'sawtooth', detune: dt, freq: [[start, f], [tail, f]], pan: [[start, dt / 14], [tail, dt / 14]],
    lp: [[start, 220], [peak, 3400 - i * 120], [peak + 0.5, 1800], [tail, 350]],
    gain: [[start, 0.001], [peak, 0.075], [peak + 0.5, 0.06], [tail, 0.004], [tail + 0.9, 0.001]] }); });
  [587.33, 880, 1479.98].forEach((f, i) => tone(bus.sting, { freq: [[peak, f], [tail, f]], gain: [[peak, 0.001], [peak + 0.012, 0.09 / (i + 1)], [tail + 0.5, 0.001]] }));
  hit(bus.sting, peak, { from: 80, to: 36.7, len: 2.2, level: 0.8, click: 0.35 });

  return ctx.startRendering();
}
