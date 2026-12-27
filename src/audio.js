// CinematicAudioController: the whole soundtrack is synthesised into one buffer against the same
// timeline as the picture, so pause/seek/replay stay sample-accurate and deterministic.
import { rng } from './math.js';
import { passWindows, passPower } from './lightshow.js';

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
  master.gain.setValueAtTime(0.8, tl.duration - 0.5);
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

  const A = tl.characterReveal, S = tl.surpriseStart, M = tl.machineReveal, P = tl.sprintPrep, G = tl.sprintStart, F = tl.lightStart;

  // 01 black: a low swell with a few held notes, as the opening of the original does
  noise(bus.rumble, { src: brown, type: 'lowpass', freq: [[0.05, 90], [A, 260]], gain: [[0.05, 0.001], [A - 0.6, 0.22], [A - 0.1, 0.5], [A + 0.5, 0.3], [M, 0.12], [P, 0.001]] });
  [[174.6, 0.05], [320, 0.02], [158, 0.05], [349.2, 0.024], [302, 0.012]].forEach(([f, v], i) => tone(bus.rumble, { detune: i * 3 - 6,
    freq: [[0.08, f * 0.99], [A, f]], pan: [[0.08, (i - 2) * 0.3], [A, (2 - i) * 0.2]],
    gain: [[0.08, 0.001], [A - 0.5 + i * 0.05, v], [A, v * 1.3], [A + 0.9, 0.001]] }));

  // 02 him: a soft arrival
  hit(bus.impacts, A, { from: 80, to: 45, len: 0.7, level: 0.3, click: 0.08 });
  tone(bus.rumble, { freq: [[A, 41], [S, 38]], gain: [[A, 0.001], [A + 0.15, 0.16], [M, 0.001]] });
  tone(bus.rumble, { type: 'triangle', freq: [[A, 82], [S, 76]], gain: [[A, 0.001], [A + 0.15, 0.06], [M, 0.001]] });

  // 03 he notices: rise, accent, two heartbeats
  tone(bus.tension, { type: 'triangle', freq: [[S + 0.1, 330], [S + 0.45, 587]], gain: [[S + 0.1, 0.001], [S + 0.43, 0.11], [S + 0.47, 0.001]] });
  [587.33, 622.25, 880].forEach(f => tone(bus.tension, { type: 'sawtooth', freq: [[S + 0.45, f], [S + 0.9, f * 0.985]],
    lp: [[S + 0.45, 5200], [S + 0.9, 700]], gain: [[S + 0.45, 0.001], [S + 0.462, 0.1], [S + 1.0, 0.001]] }));
  hit(bus.impacts, S + 0.45, { from: 170, to: 60, len: 0.45, level: 0.42 });
  for (const d of [0.8, 0.98]) hit(bus.impacts, S + d, { from: 70, to: 40, len: 0.22, level: 0.38, click: 0.03 });

  // 04 the cube: whoosh, struck metal, rising energy
  whoosh(bus.whoosh, M - 0.15, 0.45, 0.45, 300, 3200, [0.6, -0.4]);
  [1, 2.76, 5.40, 8.93].forEach((r, i) => tone(bus.impacts, { freq: [[M + 0.12, 196 * r], [M + 1.5, 196 * r * 0.998]],
    gain: [[M + 0.12, 0.001], [M + 0.126, 0.2 / (i + 1)], [M + 1.6 - i * 0.24, 0.001]] }));
  hit(bus.impacts, M + 0.12, { from: 95, to: 36, len: 1.0, level: 0.6 });
  noise(bus.tension, { freq: [[M + 0.5, 400], [P, 3800]], q: 2.5, gain: [[M + 0.5, 0.001], [P - 0.04, 0.24], [P + 0.02, 0.001]] });
  tone(bus.tension, { type: 'sawtooth', freq: [[M + 0.5, 98], [P, 392]], lp: [[M + 0.5, 300], [P, 2600]], gain: [[M + 0.5, 0.001], [P - 0.04, 0.08], [P + 0.02, 0.001]] });

  // 05 he sets himself
  hit(bus.impacts, P + 0.03, { from: 75, to: 30, len: 0.45, level: 0.65, click: 0.1 });
  noise(bus.tension, { freq: [[P + 0.05, 250], [G - 0.2, 2200]], q: 3, gain: [[P + 0.05, 0.001], [G - 0.22, 0.2], [G - 0.19, 0.001]] });
  tone(bus.tension, { freq: [[P + 0.05, 220], [G - 0.2, 880]], gain: [[P + 0.05, 0.001], [G - 0.22, 0.08], [G - 0.19, 0.001]] });

  // 06 the run, building straight into the first pass of light
  tone(bus.whoosh, { type: 'sawtooth', freq: [[G, 55], [G + 0.3, 330], [F, 520]], lp: [[G, 250], [G + 0.4, 3200]], gain: [[G, 0.001], [G + 0.05, 0.18], [F - 0.05, 0.13], [F + 0.08, 0.001]] });
  hit(bus.impacts, G, { from: 130, to: 40, len: 0.4, level: 0.5, click: 0.4 });
  whoosh(bus.whoosh, G + 0.1, F - G, 0.8, 350, 5200, [-0.9, 0.9]);

  // 07 light passing behind the lettering: each one is a heavy, low swish across the speakers
  const passes = (which, base) => passWindows(tl, which).forEach(([a, b], i) => {
    const len = b - a, level = base * (passPower(which, i) < 1 ? 0.22 : 1);       // quiet where the picture is faint
    whoosh(bus.sweep, a, len * 1.15, level * 0.5, 180, 2400 + i * 300, [-0.9, 0.9]);
    noise(bus.sweep, { src: brown, type: 'lowpass', freq: [[a, 180], [a + len * 0.5, 520], [b, 150]], gain: [[a, 0.001], [a + len * 0.45, level], [b + 0.08, 0.001]], pan: [[a, -0.7], [b, 0.7]] });
    tone(bus.impacts, { freq: [[a, 66], [b, 54]], gain: [[a, 0.001], [a + len * 0.4, level * 0.42], [b + 0.05, 0.001]] });
    tone(bus.sweep, { type: 'triangle', freq: [[a, 174], [b, 288]], gain: [[a, 0.001], [a + len * 0.5, level * 0.07], [b, 0.001]], pan: [[a, -0.6], [b, 0.6]] });
  });

  // 08 the reveal and the hold: an airy hit, then a soft chord that carries until the light leaves
  const hold = (t, end, notes) => {
    whoosh(bus.sweep, t - 0.06, 0.45, 0.16, 500, 6500, [-0.8, 0.5]);
    hit(bus.sting, t + 0.03, { from: 90, to: 38, len: 1.1, level: 0.2, click: 0.1 });
    notes.forEach(([f, v], i) => { for (const dt of [-5, 5]) tone(bus.sting, { type: i < 3 ? 'triangle' : 'sine', detune: dt, freq: [[t, f], [end, f * 1.004]],
      pan: [[t, dt / 16], [end, -dt / 16]], gain: [[t, 0.001], [t + 0.18 + i * 0.05, v * 2], [t + 1.6, v * 1.25], [end - 1, v * 1.15], [end - 0.15, v * 2], [end + 0.35, 0.001]] }); });
    [1046.5, 1568].forEach((f, i) => tone(bus.sting, { freq: [[t, f], [t + 1.8, f]], gain: [[t, 0.001], [t + 0.012, 0.022 / (i + 1)], [t + 1.8, 0.001]] }));
    noise(bus.sweep, { freq: [[t, 5200], [end, 3200]], q: 1.2, gain: [[t, 0.001], [t + 0.3, 0.02], [end - 0.6, 0.012], [end, 0.035], [end + 0.2, 0.001]] });
  };

  // 09 the light speeds off and takes the lettering with it
  const leave = 0.24 / Math.max(0.1, cfg.lighting.sweepSpeed);
  const exit = (t, level) => {
    whoosh(bus.whoosh, t - 0.16, leave + 0.36, level, 260, 6200, [-0.3, 0.95]);
    hit(bus.impacts, t + leave * 0.45, { from: 120, to: 40, len: 0.55, level: level * 0.55, click: 0.3 });
  };

  passes(0, 0.75);
  hold(tl.reveal1, tl.exit1, [[146.83, 0.04], [185, 0.028], [349.23, 0.02], [554.37, 0.014], [1108.7, 0.005]]);
  exit(tl.exit1, 0.48);
  let lastExit = tl.exit1;
  if (tl.hasSecond) {
    passes(1, 0.45);
    hold(tl.reveal2, tl.exit2, [[146.83, 0.04], [220, 0.028], [293.66, 0.02], [440, 0.018], [466.16, 0.006]]);
    exit(tl.exit2, 0.48);
    lastExit = tl.exit2;
  }

  // 10 the tail: two quiet D/A chords ringing out in the dark
  [[lastExit + 0.3, [293.66, 440, 146.83, 220], 0.028], [lastExit + 1.35, [329.63, 440, 146.83, 587.33], 0.018]].forEach(([t, notes, v]) =>
    notes.forEach((f, i) => tone(bus.sting, { freq: [[t, f], [t + 1.4, f]], pan: [[t, (i - 1.5) * 0.25], [t + 1, (i - 1.5) * 0.25]],
      gain: [[t, 0.001], [t + 0.04, v / (1 + i * 0.35)], [Math.min(tl.duration, t + 1.5), 0.001]] })));

  return ctx.startRendering();
}
