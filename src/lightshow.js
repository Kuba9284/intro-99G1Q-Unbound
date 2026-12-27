// LightSweepController: where the travelling light is at time t, in screen terms (u = 0 left edge, 1 right).
// The shape follows the reference intro frame by frame: fast passes behind the lettering, a beat of
// black, the light races in, slows towards the end of the word, creeps, then shoots off and takes the light with it.
import { clamp, lerp, ramp, easeIn, monotone, pulse } from './math.js';
import { TEXT_U } from './layout.js';


// pass windows in seconds, relative to the first pass, and where the reveal falls in the same units
const PASSES = [
  { list: [[0, 0.34], [0.44, 0.74], [0.77, 1.04], [1.0, 1.32]], reveal: 1.58 },
  { list: [[0, 0.30], [0.26, 0.52]], reveal: 0.9 },
];

/** absolute start/end of every silhouette pass before reveal `which` (shared with the soundtrack) */
export function passWindows(tl, which) {
  const start = which ? tl.second : tl.lightStart, reveal = which ? tl.reveal2 : tl.reveal1;
  const { list, reveal: unit } = PASSES[which], k = (reveal - start) / unit;
  return list.map(([a, b]) => [start + a * k, start + b * k]);
}

/** brightness of a silhouette pass: the first two after the run are only a faint hint */
export const passPower = (which, i) => which === 0 && i < 2 ? 0.18 : 1;

const OFF = { phase: 'dark', which: 0, u: -0.2, streak: 0, haze: 0, red: 0, floor: 0, wash: 0, front: -1, erase: -1, head: 0, glint: 0 };

/** widths: text widths as a fraction of the frame width, for [first, second] */
export function lightShow(t, tl, cfg, widths) {
  if (t < tl.lightStart) return OFF;
  const which = tl.hasSecond && t >= tl.second ? 1 : 0;
  const reveal = which ? tl.reveal2 : tl.reveal1, exit = which ? tl.exit2 : tl.exit1;
  const w = widths[which], left = TEXT_U - w / 2, right = TEXT_U + w / 2;
  const s = { ...OFF, which };

  if (t < reveal) {                                   // silhouette passes: light behind, lettering unlit
    for (const [i, [a, b]] of passWindows(tl, which).entries()) {
      if (t < a || t >= b) continue;
      const q = (t - a) / (b - a), env = ramp(0, 0.3, q) * (1 - ramp(0.68, 1, q)), p = passPower(which, i);
      if (env * p <= s.haze) continue;
      Object.assign(s, { phase: 'pass', u: lerp(-0.04, 1.02, q), streak: (0.15 + env) * p, haze: env * p, floor: env * p, red: i % 2 ? 0.2 : 0.55 });
    }
    return s;
  }

  const speed = Math.max(0.1, cfg.lighting.sweepSpeed);
  const fast = 0.3 / speed, leave = 0.24 / speed, end = right + 0.045, mid = left + w * 0.58;
  if (t < exit) {                                     // reveal, slow down, creep
    const q = t - reveal, span = exit - reveal;
    s.phase = 'hold';
    s.u = monotone([[0, -0.03], [fast * 0.6, left], [fast + 0.12, mid], [fast + 0.12 + (span - fast) * 0.3, lerp(mid, end, 0.22)],
      [fast + 0.12 + (span - fast) * 0.65, lerp(mid, end, 0.62)], [span, end]], q);
    s.front = lerp(left - 0.06, right + 0.12, clamp(q / (fast + 0.05)));   // how far the flash has got
    s.streak = ramp(0, 0.1, q) * (1 - 0.3 * clamp(q / span));
    s.haze = 0.38 * ramp(0, 0.15, q) * (1 - 0.5 * clamp(q / span));
    s.red = clamp(q / span);
    s.floor = 0.25 + 0.2 * s.red;
    s.head = 1 - ramp(fast, fast + 0.5, q);
    s.glint = ramp(0.15, 0.6, q);
    return s;
  }

  const q = (t - exit) / leave;                       // speed up and take the light away
  if (q < 1) {
    s.phase = 'exit';
    s.u = end + (1.25 - end) * easeIn(q);
    s.front = right + 0.2;
    s.erase = lerp(left - 0.12, right + 0.3, clamp((q - 0.05) / 0.8));
    s.streak = 0.7 + 0.5 * q * (1 - q) * 4;
    s.haze = 0.3 * (1 - q); s.red = 1; s.floor = 0.5 * (1 - q);
    s.wash = Math.sin(Math.PI * clamp(q)) ** 2;
    s.glint = 1 - ramp(0, 0.3, q);
    return s;
  }
  // a thin red line hangs in the dark for a moment
  const rest = pulse(t, exit + leave, 0.001, 0.07) * (1 - ramp(exit + leave + 0.15, exit + leave + 0.24, t));
  if (rest > 0.002) Object.assign(s, { phase: 'ember', u: 1.4, streak: 0.5 * rest, red: 1 });
  return s;
}
