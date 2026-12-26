// Turns "time t" into a finished frame. No state is carried between frames, which is what makes replay exact.
import * as THREE from 'three';
import { applyCharacter } from './animation.js';
import { cameraState, applyCamera } from './camera.js';
import { createIntroScene } from './scene.js';
import { createEffects } from './effects.js';
import { createPost } from './post.js';
import { clamp, ramp, pulse } from './math.js';

export function createDirector(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const intro = createIntroScene(renderer);
  const effects = createEffects(intro.stage);
  intro.refreshEnv();
  const post = createPost(renderer);
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 200);
  const flare = new THREE.Vector4(), v = new THREE.Vector3();

  function setup(t, tl, cfg) {
    const sweep = intro.update(t, tl, cfg);
    effects.update(t, tl, cfg);
    const man = applyCharacter(intro.man, t, tl, cfg);
    const cam = cameraState(t, tl, cfg, camera.aspect, intro.title.camFit());
    applyCamera(camera, cam); camera.updateMatrixWorld();
    return { sweep, man, cam };
  }
  const project = p => { v.copy(p).project(camera); return [v.x * 0.5 + 0.5, v.y * 0.5 + 0.5]; };

  function renderAt(t, tl, cfg) {
    const shot = tl.shotAt(t), fx = cfg.effects, L = cfg.lighting;
    const blur = fx.motionBlur && shot.id === 6 ? Math.max(1, Math.min(24, Math.round(fx.blurSamples))) : 1;
    let frame;
    const draw = i => {
      const st = Math.max(shot.start, t - (i / blur) * (1 / 60));
      setup(st, tl, cfg);
      if (i === blur - 1) renderer.shadowMap.needsUpdate = true;
      return camera;
    };
    // look parameters depend on the state at exactly t
    frame = setup(t, tl, cfg);
    const { cam, sweep, man } = frame;

    let strength = 0, tail = 0, fxy = [0.5, 0.5], flash = 0;
    if (shot.id === 6) {
      const tau = t - tl.sprintStart, leave = ramp(tl.titleScene - 0.4, tl.titleScene - 0.2, t);
      const [x, y] = project(v.set(man.x, cfg.character.position[1] + 1.3 * cfg.character.scale, cfg.character.position[2]));
      fxy = [clamp(x, -0.1, 0.92) * (1 - leave) + 0.5 * leave, clamp(y, 0, 1) * (1 - leave) + 0.5 * leave];
      strength = (0.25 * ramp(0.05, 0.3, tau) + 0.35 * ramp(0.45, 0.6, tau) + 0.8 * ramp(0.75, 0.95, tau)) * (1 - ramp(tl.titleScene - 0.12, tl.titleScene - 0.01, t));
      tail = 0.3 * ramp(0.1, 0.6, tau);
      flash = 0.3 * pulse(t, tl.titleScene - 0.2, 0.025, 0.04) * (1 - ramp(tl.titleScene - 0.08, tl.titleScene - 0.01, t));
    } else if (cam.title && sweep.sweeping) {
      fxy = project(sweep.headWorld);
      strength = 0.4 * ramp(0, 0.04, sweep.u) * (1 - ramp(0.86, 1, sweep.u));
      tail = 0.35;
    } else if (cam.title && t >= tl.sweepEnd) {
      // the sting: one restrained glint under the title
      fxy = project(v.copy(intro.title.root.position).setY(intro.title.root.position.y - intro.title.metrics.height / 2 - 0.25));
      strength = 0.16 * pulse(t, tl.sweepEnd + 0.2, 0.12, 0.8);
      tail = 0.02;
    }
    flare.set(fxy[0], fxy[1], strength * L.lensFlare, tail);

    // the impact collapses to black just before the title scene
    const fadeOut = (1 - ramp(tl.titleHoldEnd, tl.duration - 0.15, t))
      * (shot.id === 6 ? 1 - ramp(tl.titleScene - 0.1, tl.titleScene - 0.01, t) : 1);
    const fadeIn = t < tl.characterReveal ? 0 : 1;
    post.render(intro.scene, blur, draw, {
      focus: cam.focusDist, aperture: fx.depthOfField ? cam.aperture : 0,
      bloom: L.bloomIntensity * (cam.title ? 0.22 : 0.55), threshold: cam.title ? 1.35 : 0.85, exposure: L.exposure,
      fade: fadeIn * fadeOut, flash: flash * L.lensFlare,
      flare, flareColor: L.sweepColor, vignette: 0.55 * fx.vignette, grain: fx.grain, time: t,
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
    /** compile every shader variant up front so nothing stalls mid-shot */
    warmup(tl, cfg) {
      for (const t of [tl.characterReveal + 0.5, tl.machineReveal + 0.2, tl.sprintStart + 0.6, tl.sweepStart + tl.sweepDuration * 0.4, tl.sweepEnd + 0.3]) renderAt(t, tl, cfg);
    },
  };
}
