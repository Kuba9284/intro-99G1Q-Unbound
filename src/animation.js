// SurpriseAnimation + SprintAnimation. Everything is a pure function of time, so replay is exact.
import { clamp, lerp, ramp, easeInOut, easeOut, outBack } from './math.js';

const POSE_KEYS = ['yaw', 'spine', 'chest', 'spineY', 'chestY', 'headY', 'headX', 'neckY',
  'shLx', 'shLz', 'shRx', 'shRz', 'elL', 'elR', 'hipLx', 'hipRx', 'knL', 'knR', 'footL', 'footR', 'hipsY', 'hipsTwist', 'dx'];
const pose = (o = {}) => Object.fromEntries(POSE_KEYS.map(k => [k, o[k] ?? 0]));
const mix = (a, b, t) => Object.fromEntries(POSE_KEYS.map(k => [k, lerp(a[k], b[k], t)]));

// x-rotation: negative swings a limb forward, positive knee bends it, negative elbow flexes it.
const IDLE = pose({ yaw: -0.3, shLz: -0.2, shRz: 0.2, shLx: 0.02, shRx: -0.02, elL: -0.22, elR: -0.18, hipLx: -0.02, knL: 0.05, knR: 0.02, chestY: -0.04, headY: -0.12, headX: 0.12 });
const CROUCH = pose({ yaw: Math.PI / 2, spine: 0.34, chest: 0.22, headX: -0.42, shLx: 0.85, shRx: -0.95, shLz: -0.1, shRz: 0.1, elL: -1.35, elR: -1.55, hipLx: -1.25, hipRx: 0.25, knL: 1.75, knR: 1.2, footL: -0.45, footR: 0.3 });

export function runDistance(tau, V, acc = 0.35) {
  if (tau <= 0) return 0;
  return tau < acc ? V * tau ** 3 / (3 * acc * acc) : V * acc / 3 + V * (tau - acc);
}
export function characterState(t, tl, cfg) {
  const k = cfg.character.surpriseIntensity;
  const s = tl.surpriseStart;
  const p = { ...IDLE };
  // idle breathing and weight shift
  p.chest += Math.sin(t * 2.3) * 0.015; p.shLz -= Math.sin(t * 2.3) * 0.01; p.shRz += Math.sin(t * 2.3) * 0.01;

  if (t >= s && t < tl.sprintPrep) {
    const u = t - s;
    const head = outBack(u / 0.24, 2.2);                 // fast head snap
    const torso = easeOut((u - 0.1) / 0.3);              // torso follows
    const jolt = outBack((u - 0.24) / 0.26, 2.6) * k;    // recoil
    const settle = easeInOut((u - 0.65) / 0.45);         // anticipation pause
    p.headY = lerp(IDLE.headY, 1.08, head); p.neckY = 0.22 * head; p.headX = lerp(IDLE.headX, -0.06, head) - 0.12 * jolt;
    p.yaw = IDLE.yaw + 0.3 * torso; p.chestY = lerp(IDLE.chestY, 0.28, torso); p.spineY = 0.12 * torso;
    const j = jolt * (1 - 0.3 * settle);
    p.spine = -0.11 * j; p.chest = -0.12 * j;
    p.shLx = IDLE.shLx - 0.15 * j; p.shRx = IDLE.shRx - 0.95 * j;
    p.shLz = IDLE.shLz + 0.85 * j; p.shRz = IDLE.shRz - 0.2 * j;
    p.elL = IDLE.elL - 0.85 * j; p.elR = IDLE.elR - 1.95 * j;
    p.hipLx = -0.16 * j; p.hipRx = 0.14 * j; p.knL = 0.05 + 0.3 * j; p.knR = 0.02 + 0.12 * j;
    p.dx = -0.14 * jolt;
  }
  if (t >= tl.sprintPrep) {
    const u = t - tl.sprintPrep, span = tl.sprintStart - tl.sprintPrep;
    const start = pose({ ...IDLE, yaw: Math.PI / 2, headY: 0, headX: 0, chestY: 0 });
    const a = easeInOut(u / (span * 0.62));
    Object.assign(p, mix(start, CROUCH, a));
    const coil = ramp(span * 0.55, span * 0.82, u);      // weight shift, then dead still
    p.dx = -0.09 * coil; p.spine += 0.07 * coil; p.shRx -= 0.15 * coil; p.shLx += 0.12 * coil; p.knL += 0.1 * coil;
  }
  let runX = 0, speed = 0;
  if (t >= tl.sprintStart) {
    const tau = t - tl.sprintStart, V = cfg.character.sprintSpeed, acc = 0.35;
    runX = runDistance(tau, V, acc);
    speed = V * clamp(tau / acc) ** 2;
    const w = 2 * Math.PI * 4.6, ph = tau * w * 0.85 + 0.6;
    const leg = a => ({ hip: -0.35 - 1.05 * Math.sin(a), knee: 0.35 + 1.75 * Math.pow(Math.max(0, Math.cos(a)), 1.4) + 0.2, foot: 0.45 * Math.sin(a + 2.2) });
    const L = leg(ph), R = leg(ph + Math.PI);
    const run = pose({
      yaw: Math.PI / 2, spine: 0.40, chest: 0.22, headX: -0.5, chestY: -0.22 * Math.sin(ph), hipsTwist: 0.16 * Math.sin(ph),
      shLx: 1.35 * Math.sin(ph), shRx: -1.35 * Math.sin(ph), shLz: -0.08, shRz: 0.08, elL: -1.65, elR: -1.65,
      hipLx: L.hip, knL: L.knee, footL: L.foot, hipRx: R.hip, knR: R.knee, footR: R.foot,
    });
    Object.assign(p, mix({ ...p }, run, easeOut(tau / 0.14)));
    p.hipsY = 0.07 * Math.abs(Math.sin(ph)) * clamp(tau / 0.2);
  }
  return { pose: p, runX, speed };
}

export function applyCharacter(man, t, tl, cfg) {
  const { pose: p, runX, speed } = characterState(t, tl, cfg);
  man.reset();
  const b = man.bones;
  b.hips.rotation.y = p.hipsTwist;
  b.spine.rotation.set(p.spine, p.spineY, 0); b.chest.rotation.set(p.chest, p.chestY, 0);
  b.neck.rotation.y = p.neckY; b.head.rotation.set(p.headX, p.headY, 0);
  // the 'ZXY' order lets the arm swing forward first, then abduct
  for (const s of ['L', 'R']) {
    b['shoulder' + s].rotation.set(p['sh' + s + 'x'], 0, p['sh' + s + 'z'], 'ZXY');
    b['elbow' + s].rotation.x = p['el' + s];
    b['hip' + s].rotation.x = p['hip' + s + 'x'];
    b['knee' + s].rotation.x = p['kn' + s];
    b['ankle' + s].rotation.x = p['foot' + s] - 0;
  }
  // feet flat while standing
  if (t < tl.sprintStart) for (const s of ['L', 'R']) b['ankle' + s].rotation.x = -(p['hip' + s + 'x'] + p['kn' + s]) * (t < tl.sprintPrep ? 1 : 0.8) + p['foot' + s] * 0.3;
  const [x, y, z] = cfg.character.position;
  man.root.position.set(x + p.dx + runX, y, z);
  man.root.rotation.y = p.yaw;
  man.body.position.y = -man.soleHeight() + p.hipsY;
  man.root.updateMatrixWorld(true);
  return { runX, speed, x: x + p.dx + runX };
}
