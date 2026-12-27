// Turns "time t" into a finished frame. No state is carried between frames, which is what makes replay exact.
import * as THREE from 'three';
import { applyCharacter } from './animation.js';
import { cameraState, applyCamera } from './camera.js';
import { createIntroScene } from './scene.js';
import { createEffects } from './effects.js';
import { createPost } from './post.js';
import { clamp, ramp } from './math.js';

export function createDirector(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const intro = createIntroScene(renderer);
  const effects = createEffects(intro.stage);
  intro.refreshEnv();
  const post = createPost(renderer);
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 200);
  const flare = new THREE.Vector4(), streak = new THREE.Vector4(), glint = new THREE.Vector4(), v = new THREE.Vector3();

  function setup(t, tl, cfg) {
    const show = intro.update(t, tl, cfg);
    effects.update(t, tl, cfg);
    const man = applyCharacter(intro.man, t, tl, cfg);
    const cam = cameraState(t, tl, cfg, camera.aspect);
    applyCamera(camera, cam); camera.updateMatrixWorld();
    return { show, man, cam };
  }
  const project = p => { v.copy(p).project(camera); return [v.x * 0.5 + 0.5, v.y * 0.5 + 0.5]; };

  function renderAt(t, tl, cfg) {
    const shot = tl.shotAt(t), fx = cfg.effects, L = cfg.lighting;
    const blur = fx.motionBlur && shot.id === 6 && t > tl.sprintStart ? Math.max(1, Math.min(24, Math.round(fx.blurSamples))) : 1;
    let frame;
    const draw = i => {
      const st = Math.max(shot.start, t - (i / blur) * (1 / 60));
      setup(st, tl, cfg);
      if (i === blur - 1) renderer.shadowMap.needsUpdate = true;
      return camera;
    };
    // look parameters depend on the state at exactly t
    frame = setup(t, tl, cfg);
    const { cam, show, man } = frame;

    let strength = 0, tail = 0, fxy = [0.5, 0.5], flash = 0;
    const look = { floor: 0, wash: 0, reflect: 0, horizon: 0 };
    streak.set(0, 0, 0, 0); glint.set(0, 0, 0, 0);
    if (shot.id === 6) {
      const tau = t - tl.sprintStart, leave = ramp(tl.lightStart - 0.22, tl.lightStart, t);
      const [x, y] = project(v.set(man.x, cfg.character.position[1] + 1.3 * cfg.character.scale, cfg.character.position[2]));
      fxy = [x, y];
      strength = (0.2 * ramp(0.05, 0.25, tau) + 0.25 * ramp(0.3, 0.45, tau) + 0.45 * ramp(0.55, 0.76, tau)) * (1 - 0.6 * leave);
      tail = 0.3 * ramp(0.1, 0.5, tau);
      flash = 0.18 * ramp(tl.lightStart - 0.1, tl.lightStart, t);
    } else if (cam.title) {
      // the streak runs along the foot of the lettering; positions come from the real camera
      const o = intro.title.root.position, info = intro.title.info[show.which];
      const [, base] = project(v.set(o.x, o.y - 0.14, o.z));
      const [core] = project(v.set(o.x + intro.title.localX(show.u), o.y, o.z));
      streak.set(core, base, show.streak * L.lensFlare, show.red);
      look.floor = show.floor * L.lensFlare; look.wash = show.wash * L.lensFlare;
      look.reflect = 0.3 * L.reflection; look.horizon = base;
      const top = o.y + info.cap;
      const [g1, gy] = project(v.set(o.x - info.width * 0.46, top, o.z)), [g2] = project(v.set(o.x + info.width * 0.27, top, o.z));
      glint.set(g1, g2, gy, show.glint * 0.8 * L.lensFlare);
    }
    flare.set(fxy[0], fxy[1], strength * L.lensFlare, tail);

    post.render(intro.scene, blur, draw, {
      ...look, streak, glint, focus: cam.focusDist, aperture: fx.depthOfField ? cam.aperture : 0,
      bloom: L.bloomIntensity * (cam.title ? 0.16 : shot.id === 4 ? 0.36 : 0.55), threshold: cam.title ? 1.0 : 0.85, exposure: L.exposure,
      fade: t < tl.characterReveal || t >= tl.outro ? 0 : 1, flash: flash * L.lensFlare,
      flare, flareColor: L.sweepColor, color1: L.streakColor, color2: L.streakColor2,
      vignette: (cam.title ? 0.25 : 0.55) * fx.vignette, grain: fx.grain, time: t,
    });
  }

  return {
    renderer, intro, camera, renderAt,
    applyConfig(cfg) { intro.applyConfig(cfg); },
    resize(cfg, w = innerWidth, h = innerHeight) {
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Math.max(0.5, cfg.effects.pixelRatio)));
      renderer.setSize(w, h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      post.setSize();
    },
    /** exact output size for video export; the canvas keeps its size on screen */
    resizeExact(w, h) {
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      post.setSize();
    },
    /** compile every shader variant up front so nothing stalls mid-shot */
    warmup(tl, cfg) {
      for (const t of [tl.characterReveal + 0.5, tl.machineReveal + 0.2, tl.sprintStart + 0.5, tl.reveal1 + 0.2, tl.reveal1 + 2]) renderAt(t, tl, cfg);
    },
  };
}
