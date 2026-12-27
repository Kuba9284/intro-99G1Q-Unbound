// CameraDirector: one authored move per shot, pure function of time.
import * as THREE from 'three';
import { clamp, lerp, ramp, easeInOut, easeOut, wobble, pulse } from './math.js';
import { characterState } from './animation.js';
import { TITLE_ORIGIN, VIEW_H, VIEW_W } from './title.js';
import { TEXT_U } from './lightshow.js';

const v = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const add = (a, b) => a.map((x, i) => x + b[i]);

export function cameraState(t, tl, cfg, aspect) {
  const shot = tl.shotAt(t);
  const u = clamp((t - shot.start) / (shot.end - shot.start));
  const M = cfg.character.position, S = cfg.slotMachine.position;
  const push = cfg.camera.pushIn, shake = cfg.camera.shake;
  let pos, tgt, fov = 34, roll = 0, focus = null, aperture = 0, title = false;

  if (shot.id <= 2) {               // medium shot: him, with room to his right
    const e = easeInOut(u) * push;
    pos = add(M, v([1.35, 1.05, 5.5], [1.2, 1.1, 5.0], e)); tgt = add(M, v([0.95, 1.1, 0], [0.85, 1.14, 0], e));
    focus = M; aperture = 1.0;
  } else if (shot.id === 3) {       // push in on the reaction
    const e = easeOut(u) * push;
    pos = add(M, v([1.25, 1.25, 4.1], [0.95, 1.36, 3.25], e)); tgt = add(M, v([0.45, 1.25, 0], [0.3, 1.4, 0], e));
    pos[0] += wobble(t * 0.4, 3) * 0.008 * shake;
    focus = M; aperture = 1.3;
  } else if (shot.id === 4) {       // orbit + dolly: the cube stays still, the camera moves
    const e = easeInOut(u);
    const az = lerp(-0.85, 0.42, e), el = lerp(0.06, 0.34, e), r = lerp(6.4, 4.9, e);
    tgt = add(S, [0, 0.82, 0]);
    pos = add(tgt, [Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r]);
    fov = 32; focus = S; aperture = 1.1;
  } else if (shot.id === 5) {       // low side angle on the crouch
    const e = easeInOut(u) * push;
    pos = add(M, v([1.55, 0.55, 4.3], [1.05, 0.5, 3.55], e)); tgt = add(M, v([0.75, 0.93, 0], [0.55, 0.9, 0], e));
    fov = 36; focus = M; aperture = 1.0;
  } else if (shot.id === 6) {       // tracking whip
    const tau = t - tl.sprintStart;
    const lag = characterState(Math.max(tl.sprintStart, t - 0.11), tl, cfg).runX;
    const lead = Math.min(lag, 11);
    const k = ramp(0, 0.3, tau);
    pos = add(M, [1.05 + lead * 0.72, lerp(0.5, 0.75, k), lerp(3.55, 6.2, k)]);
    tgt = add(M, [0.55 + lead * 0.9, lerp(0.9, 1.0, k), 0]);
    fov = lerp(36, 54, k); roll = -0.07 * k;
    const sh = shake * (0.035 * k + 0.09 * pulse(t, tl.sprintStart, 0.02, 0.12));
    pos[0] += wobble(t * 2.1, 1) * sh; pos[1] += wobble(t * 2.4, 5) * sh;
    tgt[1] += wobble(t * 2.2, 9) * sh * 0.6;
  } else {                          // lettering: locked off, barely pushing in
    title = true;
    const e = clamp((t - shot.start) / (shot.end - shot.start));
    fov = 30;
    const vt = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const d = VIEW_H / (2 * vt) * Math.max(1, (16 / 9) / aspect * 0.8) * (1.015 - 0.03 * e * push);
    const cx = TITLE_ORIGIN.x + (0.5 - TEXT_U) * VIEW_W, cy = TITLE_ORIGIN.y + 0.145 * VIEW_H;
    pos = [cx, cy, TITLE_ORIGIN.z + d]; tgt = [cx, cy, TITLE_ORIGIN.z];
  }
  if (!title) {
    // keep the 16:9 horizontal framing on narrower windows
    const vt = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.max(1, (16 / 9) / aspect);
    fov = THREE.MathUtils.radToDeg(2 * Math.atan(vt / cfg.camera.zoom));
  }
  const focusDist = focus ? Math.hypot(pos[0] - focus[0], pos[1] - focus[1] - 1.0, pos[2] - focus[2]) : 10;
  return { pos, tgt, fov, roll, focusDist, aperture, title, shot };
}

export function applyCamera(camera, c) {
  camera.position.fromArray(c.pos);
  camera.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
  camera.lookAt(c.tgt[0], c.tgt[1], c.tgt[2]);
  camera.fov = c.fov; camera.updateProjectionMatrix();
}
