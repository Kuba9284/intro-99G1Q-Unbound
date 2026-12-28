// CinematicAudioController: the whole soundtrack is rendered into one buffer against the same
// timeline as the picture, so pause/seek/replay stay sample-accurate and deterministic.
// Everything is synthesised except the motorcycle pass-bys, which are a real recording (assets/README.md).
import { rng } from './math.js';
import { passWindows, passPower } from './lightshow.js';
import { footfalls } from './animation.js';
import motoMp3 from '../assets/motorcycle-pass.mp3';

// where each of the two bikes goes past the microphone, in seconds into the clip
const BIKE_PASS = [1.45, 3.05];

export async function renderSoundtrack(tl, cfg) {
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil((tl.duration + 0.1) * sr), sr);
  const R = rng(2026);
  const moto = await ctx.decodeAudioData(motoMp3.slice().buffer);     // decode takes ownership, so hand it a copy
  const gainNode = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };

  // ---- master: tone shaping, gentle glue compression, soft clipper
  const master = gainNode(1, ctx.destination);
  const clip = ctx.createWaveShaper();
  clip.curve = Float32Array.from({ length: 2048 }, (_, i) => Math.tanh((i / 1023.5 - 1) * 2));   // unity gain when quiet
  clip.oversample = '2x'; clip.connect(master);
  const drive = gainNode(0.5, clip);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.012; comp.release.value = 0.25;
  comp.connect(drive);
  const eq = (type, freq, db, to) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.gain.value = db; f.connect(to); return f; };
  const air = eq('highshelf', 4500, 3, comp), body = eq('lowshelf', 110, -6, air);
  const low = eq('highpass', 32, 0, body);
  const duck = gainNode(1, low);                      // the breath of near-silence before the sprint
  duck.gain.setValueAtTime(1, 0);
  duck.gain.setValueAtTime(1, tl.sprintStart - 0.24);
  duck.gain.linearRampToValueAtTime(0.02, tl.sprintStart - 0.17);
  duck.gain.setValueAtTime(0.02, tl.sprintStart - 0.02);
  duck.gain.linearRampToValueAtTime(1, tl.sprintStart);
  master.gain.setValueAtTime(1, tl.duration - 0.5);
  master.gain.linearRampToValueAtTime(0.0001, tl.duration);

  // ---- hall: pre-delay, a few early reflections, then a tail that gets darker as it decays
  const ir = ctx.createBuffer(2, Math.round(sr * 3.4), sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c), pre = Math.round(sr * 0.022); let y = 0;
    for (let i = pre; i < d.length; i++) {
      const x = (i - pre) / (d.length - pre);
      y += (0.75 * (1 - x) ** 2 + 0.08) * (R() * 2 - 1 - y);
      d[i] = y * (1 - x) ** 2.6 * Math.min(1, (i - pre) / (sr * 0.03));
    }
    [0.011, 0.019, 0.027, 0.041].forEach((s, i) => { d[Math.round(sr * (s + c * 0.0023))] += (i % 2 ? -0.5 : 0.6) * (1 - i * 0.18); });
  }
  const reverb = ctx.createConvolver(); reverb.buffer = ir;
  reverb.connect(gainNode(0.8, duck));

  const bus = {};
  const SEND = { rumble: 0.18, tension: 0.34, whoosh: 0.3, impacts: 0.42, machine: 0.3, sweep: 0.36, sting: 0.6 };
  for (const [name, level] of Object.entries(cfg.audio.levels)) {
    bus[name] = gainNode(level, duck);
    bus[name].connect(gainNode(SEND[name] ?? 0.3, reverb));
  }

  // the recorded bikes follow the same level sliders but get little hall: they bring their own open air
  const dry = {};
  for (const name of ['whoosh', 'sweep']) {
    dry[name] = gainNode(cfg.audio.levels[name], duck);
    dry[name].connect(gainNode(0.08, reverb));
  }

  const white = ctx.createBuffer(2, sr * 4, sr), brown = ctx.createBuffer(2, sr * 4, sr);
  for (let c = 0; c < 2; c++) {
    const w = white.getChannelData(c), b = brown.getChannelData(c); let last = 0;
    for (let i = 0; i < w.length; i++) { w[i] = R() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; }
  }

  // ---- building blocks. Envelopes are [time, value] points joined by exponential ramps.
  const env = (param, pts) => {
    let prev = Math.max(0, pts[0][0]);
    param.setValueAtTime(Math.max(1e-4, pts[0][1]), prev);
    for (const [t, v] of pts.slice(1)) { prev = Math.max(prev + 0.001, t); param.exponentialRampToValueAtTime(Math.max(1e-4, v), prev); }
  };
  const lin = (param, pts) => { param.setValueAtTime(pts[0][1], Math.max(0, pts[0][0])); for (const [t, v] of pts.slice(1)) param.linearRampToValueAtTime(v, t); };
  const out = (node, dest, pan) => {
    if (pan === undefined) return node.connect(dest);
    const p = ctx.createStereoPanner();
    if (Array.isArray(pan)) lin(p.pan, pan); else p.pan.value = pan;
    node.connect(p); p.connect(dest);
  };
  const filter = (type, freq, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; env(f.frequency, freq); return f; };

  function tone(dest, { type = 'sine', freq, gain, lp, pan, detune = 0 }) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t0 = Math.max(0, gain[0][0]), t1 = gain.at(-1)[0];
    o.type = type; o.detune.value = detune; env(o.frequency, freq); env(g.gain, gain);
    if (lp) { const f = filter('lowpass', lp); o.connect(f); f.connect(g); } else o.connect(g);
    out(g, dest, pan); o.start(t0); o.stop(t1 + 0.05);
  }
  /** filtered noise; the two channels are independent, so unpanned noise is wide */
  function noise(dest, { src = white, type = 'bandpass', freq, q = 0.8, gain, pan }) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = filter(type, freq, q), t0 = Math.max(0, gain[0][0]);
    s.buffer = src; s.loop = true; env(g.gain, gain); s.connect(f); f.connect(g); out(g, dest, pan);
    s.start(t0, R() * 3); s.stop(gain.at(-1)[0] + 0.05);
  }
  /** layered impact: pitched sub, mid thump for small speakers, dust and a click */
  const hit = (dest, t, { from = 110, to = 36, len = 0.9, level = 0.8, click = 0.25 } = {}) => {
    tone(dest, { freq: [[t, from], [t + len * 0.35, to]], gain: [[t, 0.001], [t + 0.006, level], [t + len, 0.001]] });
    tone(dest, { type: 'triangle', freq: [[t, from * 2.6], [t + 0.12, to * 2]], gain: [[t, 0.001], [t + 0.004, level * 0.34], [t + 0.22, 0.001]] });
    noise(dest, { type: 'lowpass', freq: [[t, 3200], [t + 0.35, 110]], gain: [[t, 0.001], [t + 0.004, click], [t + 0.45, 0.001]] });
    noise(dest, { type: 'highpass', freq: [[t, 3000]], gain: [[t, 0.001], [t + 0.001, click * 0.5], [t + 0.025, 0.001]] });
  };
  /** air moving past: a swept body, a bright edge and a falling tone */
  const whoosh = (dest, t, len, level, lo, hi, from = 0, to = 0) => {
    const peak = t + len * 0.62, pan = [[t, from], [t + len, to]];
    noise(dest, { q: 1.1, freq: [[t, lo], [peak, hi], [t + len, lo * 1.3]], gain: [[t, 0.001], [peak, level], [t + len, 0.001]], pan });
    noise(dest, { type: 'highpass', freq: [[t, hi], [peak, hi * 2], [t + len, hi]], gain: [[t, 0.001], [peak, level * 0.22], [t + len * 0.9, 0.001]], pan });
    noise(dest, { src: brown, type: 'lowpass', freq: [[t, lo * 0.5], [peak, lo * 1.8], [t + len, lo * 0.5]], gain: [[t, 0.001], [peak, level * 0.5], [t + len, 0.001]], pan });
  };
  /** struck metal / glass */
  const bell = (dest, t, f, level, len = 1.6, pan = 0) => [[1, 1], [2.0, 0.42], [2.76, 0.28], [5.4, 0.14], [8.93, 0.07]].forEach(([r, a], i) => {
    if (f * r < 14000) tone(dest, { freq: [[t, f * r]], pan, gain: [[t, 0.001], [t + 0.004, level * a], [t + len / (1 + i * 0.6), 0.001]] });
  });
  /** a tiny mechanical click */
  const tick = (dest, t, level, freq = 2400, pan) => noise(dest, { q: 6, freq: [[t, freq]], gain: [[t, 0.001], [t + 0.001, level], [t + 0.022, 0.001]], pan });
  /** breath drawn in before an arrival */
  const swell = (dest, end, len, level) => {
    noise(dest, { type: 'highpass', freq: [[end - len, 600], [end, 5200]], gain: [[end - len, 0.001], [end - 0.012, level], [end, 0.001]] });
    tone(dest, { freq: [[end - len, 110], [end, 440]], gain: [[end - len, 0.001], [end - 0.012, level * 0.3], [end, 0.001]] });
  };

  /**
   * A recorded bike going past at time t. It plays faster than life, and the speed drops as it goes by,
   * which tightens the doppler fall to the pace of the light. lead/tail are seconds heard either side.
   */
  const bike = (dest, t, which, { level, lead, tail, fast, slow }) => {
    const src = ctx.createBufferSource(), g = ctx.createGain(), turn = 0.1;
    const used = fast * (lead - turn) + turn * (fast * 3 + slow) / 4;      // clip seconds consumed before t
    src.buffer = moto;
    lin(src.playbackRate, [[t - lead, fast], [t - turn, fast], [t + turn, slow]]);
    env(g.gain, [[t - lead, 0.001], [t, level], [t + tail * 0.35, level * 0.55], [t + tail, 0.001]]);
    src.connect(g);
    out(g, dest, [[t - lead, -0.75], [t - turn, -0.4], [t + turn, 0.45], [t + tail, 0.9]]);
    src.start(t - lead, BIKE_PASS[which] - used); src.stop(t + tail + 0.05);
  };

  const A = tl.characterReveal, S = tl.surpriseStart, M = tl.machineReveal, P = tl.sprintPrep, G = tl.sprintStart, F = tl.lightStart;

  // 01 black: a deep drone that gathers, then a breath in
  [36.71, 55, 73.42].forEach((f, i) => tone(bus.rumble, { type: i ? 'sine' : 'triangle', detune: i * 4, freq: [[0.05, f]],
    gain: [[0.05, 0.001], [A - 0.3, [0.2, 0.09, 0.07][i]], [A + 0.6, 0.06], [M, 0.001]] }));
  noise(bus.rumble, { src: brown, type: 'lowpass', freq: [[0.05, 70], [A, 240]], gain: [[0.05, 0.001], [A - 0.5, 0.22], [A, 0.4], [A + 0.6, 0.14], [M, 0.05], [P, 0.001]] });
  [146.83, 220, 329.63].forEach((f, i) => [-7, 7].forEach(d => tone(bus.tension, { type: 'sawtooth', detune: d, pan: d / 10,
    freq: [[0.1, f]], lp: [[0.1, 140], [A, 900 - i * 120], [A + 1, 250]], gain: [[0.1, 0.001], [A - 0.15, 0.022 - i * 0.005], [A + 1.1, 0.001]] })));
  swell(bus.tension, A, 0.9, 0.09);

  // 02 the lamp over him switches on
  hit(bus.impacts, A, { from: 82, to: 42, len: 1.1, level: 0.42, click: 0.16 });
  tick(bus.impacts, A, 0.5, 900); tick(bus.impacts, A + 0.035, 0.3, 1600);
  noise(bus.rumble, { type: 'bandpass', freq: [[A, 7800]], q: 0.5, gain: [[A, 0.001], [A + 0.4, 0.006], [M, 0.001]] });   // room air

  // 03 he notices: a rising question, a warm stab and two heartbeats
  tone(bus.tension, { type: 'triangle', freq: [[S + 0.05, 293.66], [S + 0.43, 587.33]], gain: [[S + 0.05, 0.001], [S + 0.4, 0.09], [S + 0.46, 0.001]] });
  hit(bus.impacts, S + 0.45, { from: 150, to: 49, len: 0.8, level: 0.5 });
  [293.66, 440, 587.33, 880].forEach((f, i) => [-6, 6].forEach(d => tone(bus.tension, { type: 'sawtooth', detune: d, pan: d / 9, freq: [[S + 0.45, f]],
    lp: [[S + 0.45, 4200], [S + 1.0, 500]], gain: [[S + 0.45, 0.001], [S + 0.47, 0.045 - i * 0.007], [S + 1.15, 0.001]] })));
  bell(bus.tension, S + 0.45, 1174.66, 0.07, 1.4, 0.3);
  for (const d of [0.82, 1.0]) hit(bus.impacts, S + d, { from: 68, to: 38, len: 0.26, level: 0.42, click: 0.02 });

  // 04 the slot machine: it arrives, the lever goes, the reels spin and land on 7 7 7
  const slot = tl.slot;
  whoosh(bus.whoosh, M - 0.2, 0.42, 0.34, 320, 3400, 0.7, -0.2);
  hit(bus.impacts, M + 0.02, { from: 92, to: 36, len: 1.1, level: 0.55 });
  noise(bus.machine, { q: 3, freq: [[slot.lever, 700], [slot.lever + 0.16, 260]], gain: [[slot.lever, 0.001], [slot.lever + 0.01, 0.55], [slot.lever + 0.2, 0.001]], pan: 0.45 });
  for (let i = 0; i < 5; i++) tick(bus.machine, slot.lever + i * 0.034, 0.3, 1300 - i * 90, 0.45);      // ratchet
  hit(bus.machine, slot.lever + 0.19, { from: 190, to: 80, len: 0.18, level: 0.3, click: 0.2 });
  noise(bus.machine, { type: 'lowpass', freq: [[slot.spin, 900]], gain: [[slot.spin, 0.001], [slot.spin + 0.08, 0.09], [slot.stops[2], 0.001]] });
  for (let t = slot.spin, i = 0; t < slot.stops[2] - 0.03; i++) {                                        // reels clattering round
    tick(bus.machine, t, 0.2 + 0.05 * (i % 3), 2100 + 600 * (i % 2), (i % 3 - 1) * 0.3);
    t += 0.036 + 0.05 * Math.max(0, (t - slot.stops[0]) / Math.max(0.05, slot.stops[2] - slot.stops[0]));
  }
  slot.stops.forEach((t, i) => {
    hit(bus.machine, t, { from: 230, to: 90, len: 0.16, level: 0.42, click: 0.3 });
    bell(bus.machine, t + 0.005, [783.99, 987.77, 1174.66][i], 0.12, 0.7, (i - 1) * 0.35);
  });
  const win = slot.stops[2];
  [1567.98, 1975.53, 2349.32, 3135.96, 2349.32, 3135.96].forEach((f, i) => bell(bus.machine, win + 0.07 + i * 0.055, f, 0.075, 0.6, (i % 2 ? 1 : -1) * 0.4));
  for (let i = 0; i < 9; i++) bell(bus.machine, win + 0.12 + i * 0.043 + R() * 0.02, 2600 + R() * 2400, 0.028, 0.25, R() * 1.4 - 0.7);   // coins

  // 05 he sets himself
  hit(bus.impacts, P + 0.03, { from: 75, to: 32, len: 0.5, level: 0.6, click: 0.08 });
  noise(bus.tension, { freq: [[P + 0.05, 250], [G - 0.2, 2600]], q: 3, gain: [[P + 0.05, 0.001], [G - 0.22, 0.2], [G - 0.19, 0.001]] });
  tone(bus.tension, { freq: [[P + 0.05, 220], [G - 0.2, 880]], gain: [[P + 0.05, 0.001], [G - 0.22, 0.08], [G - 0.19, 0.001]] });

  // 06 the run: launch, footsteps that match the legs, and a climb into the flash
  hit(bus.impacts, G, { from: 140, to: 40, len: 0.55, level: 0.62, click: 0.45 });
  footfalls(tl).forEach((t, i) => {
    const pan = -0.6 + 0.7 * (t - G) / (F - G);
    hit(bus.impacts, t, { from: 130, to: 60, len: 0.11, level: 0.2 + i * 0.035, click: 0.16 });
    tick(bus.impacts, t + 0.008, 0.14, 1800, pan);
  });
  [-9, 9].forEach(d => tone(bus.whoosh, { type: 'sawtooth', detune: d, pan: d / 14, freq: [[G, 55], [G + 0.3, 220], [F, 587]],
    lp: [[G, 220], [G + 0.45, 2400], [F, 5200]], gain: [[G, 0.001], [G + 0.06, 0.07], [F - 0.04, 0.11], [F + 0.06, 0.001]] }));
  whoosh(bus.whoosh, G + 0.05, F - G + 0.12, 0.75, 350, 5600, -0.8, 0.5);
  swell(bus.whoosh, F - 0.01, 0.45, 0.14);
  hit(bus.impacts, F - 0.01, { from: 100, to: 33, len: 1.3, level: 0.6, click: 0.35 });

  // 07 light passing before the reveal: a bike goes by with each one, only just audible for the first two
  const passes = (which, base) => passWindows(tl, which).forEach(([a, b], i) => {
    const len = b - a, level = base * (passPower(which, i) < 1 ? 0.16 : 1);
    bike(dry.sweep, a + len * 0.5, i % 2, { level: level * 1.1, lead: 0.24, tail: 0.42, fast: 2.1, slow: 1.55 });
    whoosh(bus.sweep, a, len * 1.2, level * 0.25, 200, 2200 + i * 350, -0.9, 0.9);
    tone(bus.impacts, { freq: [[a, 68], [b, 50]], gain: [[a, 0.001], [a + len * 0.45, level * 0.5], [b + 0.12, 0.001]] });
  });

  // 08 the reveal and the hold: a breath in, a soft strike, then a wide chord until the light leaves
  const hold = (t, end, chord, chime) => {
    swell(bus.sweep, t, 0.5, 0.1);
    hit(bus.sting, t + 0.02, { from: 96, to: 36.71, len: 1.7, level: 0.42, click: 0.12 });
    whoosh(bus.sweep, t - 0.05, 0.5, 0.17, 700, 6800, -0.8, 0.5);
    chord.forEach(([f, v], i) => [-8, 0, 8].forEach(d => tone(bus.sting, {
      type: i ? 'sawtooth' : 'triangle', detune: d, pan: d / 11 * (i % 2 ? -1 : 1), freq: [[t, f]],
      lp: [[t, 500], [t + 0.35, 2600 - i * 180], [t + 1.8, 900], [end - 0.9, 800], [end - 0.1, 2000], [end + 0.3, 300]],
      gain: [[t, 0.001], [t + 0.22 + i * 0.05, v], [t + 1.8, v * 0.62], [end - 0.9, v * 0.55], [end - 0.12, v], [end + 0.4, 0.001]] })));
    chime.forEach((f, i) => bell(bus.sting, t + 0.05 + i * 0.09, f, 0.05 - i * 0.006, 2.2, (i - 1.5) * 0.3));
    const mid = t + (end - t) * 0.55;                                                                   // one glint mid-hold
    bell(bus.sting, mid, chime.at(-1), 0.016, 2.0, 0.4);
    noise(bus.sweep, { freq: [[t, 6500], [end, 3600]], q: 1.4, gain: [[t, 0.001], [t + 0.3, 0.014], [end - 0.6, 0.007], [end, 0.028], [end + 0.2, 0.001]] });
  };

  // 09 the light speeds off and takes the lettering with it
  const leave = 0.24 / Math.max(0.1, cfg.lighting.sweepSpeed);
  const exit = (t, level, which, tail) => {
    bike(dry.whoosh, t + leave * 0.6, which, { level: level * 1.4, lead: 0.7, tail, fast: 1.7, slow: 1.3 });
    swell(bus.whoosh, t, 0.32, level * 0.16);
    whoosh(bus.whoosh, t - 0.12, leave + 0.42, level * 0.35, 280, 6400, -0.3, 0.95);
    hit(bus.impacts, t + leave * 0.45, { from: 115, to: 36, len: 0.8, level: level * 0.6, click: 0.28 });
  };

  passes(0, 0.72);
  hold(tl.reveal1, tl.exit1, [[73.42, 0.055], [146.83, 0.034], [220, 0.027], [369.99, 0.019], [554.37, 0.011]], [1174.66, 1479.98, 1760, 2217.46]);
  exit(tl.exit1, 0.55, 0, 1.0);
  let lastExit = tl.exit1;
  if (tl.hasSecond) {
    passes(1, 0.45);
    hold(tl.reveal2, tl.exit2, [[98, 0.052], [146.83, 0.032], [246.94, 0.027], [293.66, 0.021], [440, 0.013]], [1174.66, 1567.98, 1975.53, 2349.32]);
    exit(tl.exit2, 0.6, 1, 1.0);
    lastExit = tl.exit2;
  }

  // 10 the tail: home to D, ringing out in the dark
  hit(bus.sting, lastExit + 0.3, { from: 60, to: 36.71, len: 1.4, level: 0.16, click: 0.02 });
  [293.66, 440, 587.33, 739.99].forEach((f, i) => bell(bus.sting, lastExit + 0.3 + i * 0.07, f, 0.032 - i * 0.005, 1.7, (i - 1.5) * 0.35));
  [587.33, 880].forEach((f, i) => bell(bus.sting, lastExit + 1.35 + i * 0.12, f, 0.012, 1.1, i ? 0.4 : -0.4));

  return ctx.startRendering();
}
