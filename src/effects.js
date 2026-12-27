// Sprint light trail, sparks, dust and light shafts. All positions are computed from t: no simulation state.
import * as THREE from 'three';
import { rng, ramp, pulse, clamp } from './math.js';
import { characterState, sprintX } from './animation.js';

const RIBBON_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const RIBBON_FS = `uniform vec3 color; uniform float gain; varying vec2 vUv;
void main(){
  vec2 uv = clamp(vUv, 0.0, 1.0);
  float across = max(0.0, 1.0 - abs(uv.y * 2.0 - 1.0));
  float along = pow(uv.x, 1.8) * (1.0 - smoothstep(0.82, 1.0, uv.x));
  float core = pow(across, 7.0) * 2.2 + pow(across, 2.0) * 0.35;
  gl_FragColor = vec4(color * core * along * gain, 1.0);
}`;
const additive = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide };

export function createEffects(stage) {
  const R = rng(99);
  // ribbons: height, width, tail length, brightness
  const ribbons = [[1.68, 0.09, 5, 0.8], [1.38, 0.34, 8, 1.5], [1.16, 0.16, 6.5, 1.0], [0.96, 0.07, 9, 1.1], [0.56, 0.10, 5.5, 0.7], [0.16, 0.14, 7.5, 0.9], [1.52, 0.035, 11, 1.4]]
    .map(([y, w, len, g], i) => {
      const mat = new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color() }, gain: { value: 0 } }, vertexShader: RIBBON_VS, fragmentShader: RIBBON_FS, ...additive });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.frustumCulled = false; stage.add(m);
      return { m, y, w, len, g, z: (R() - 0.5) * 0.3 };
    });
  const lamp = new THREE.PointLight(0xffe3ad, 0, 9, 1.6); stage.add(lamp);

  const points = (count, size) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ size, vertexColors: true, sizeAttenuation: true, ...additive }));
    p.frustumCulled = false; stage.add(p); return p;
  };
  const SP = 420, sparks = points(SP, 0.03);
  const spark = Array.from({ length: SP }, () => ({ e: R(), vx: -1 - R() * 5, vy: (R() - 0.35) * 2.6, vz: (R() - 0.5) * 2, y: R() * 1.6 + 0.1, life: 0.15 + R() * 0.45 }));
  const DU = 260, dust = points(DU, 0.018);
  const mote = Array.from({ length: DU }, () => ({ x: (R() - 0.5) * 13, y: R() * 4, z: (R() - 0.5) * 8 - 1, s: R() * 6.28 }));

  // volumetric-looking shafts: soft additive cones hanging from the overhead lamps
  const shaftMat = () => new THREE.ShaderMaterial({
    uniforms: { gain: { value: 0 } }, ...additive,
    vertexShader: `varying float h; varying vec3 n; varying vec3 v;
      void main(){ h = uv.y; n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); v = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float gain; varying float h; varying vec3 n; varying vec3 v;
      void main(){ float edge = pow(abs(dot(normalize(n), normalize(v))), 3.0);
        gl_FragColor = vec4(vec3(1.0,0.75,0.42) * edge * clamp(h * h, 0.0, 1.0) * smoothstep(0.0,0.3,h) * gain, 1.0); }`,
  });
  const shaft = (r, height) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, r, height, 48, 1, true), shaftMat());
    stage.add(m); return m;
  };
  const shaftSlot = shaft(1.55, 6), shaftMan = shaft(1.0, 6);

  const P = sparks.geometry.attributes.position, C = sparks.geometry.attributes.color;
  const DP = dust.geometry.attributes.position, DC = dust.geometry.attributes.color;
  const col = new THREE.Color();

  return {
    update(t, tl, cfg) {
      const on = ramp(tl.characterReveal, tl.characterReveal + 0.5, t) * cfg.lighting.stageIntensity;
      const s = cfg.slotMachine.position, m = cfg.character.position, scale = cfg.character.scale;
      shaftSlot.position.set(s[0], 3, s[2]); shaftMan.position.set(m[0], 3.1, m[2]);
      shaftSlot.material.uniforms.gain.value = 0.11 * on * ramp(tl.surpriseStart, tl.machineReveal + 0.3, t);
      shaftMan.material.uniforms.gain.value = 0.045 * on * (1 - ramp(tl.sprintStart, tl.sprintStart + 0.2, t));

      col.set(cfg.lighting.sweepColor);
      const tau = t - tl.sprintStart, running = tau > 0 && t < tl.lightStart;
      const state = running ? characterState(t, tl, cfg) : null;
      const boost = running ? 1 + 0.5 * ramp(0.3, 0.45, tau) + 1.1 * ramp(0.55, 0.76, tau) : 0;
      const x0 = m[0], headX = running ? x0 + state.runX : x0;
      for (const r of ribbons) {
        r.m.visible = running;
        if (!running) continue;
        const front = headX - 0.05, back = Math.max(x0, front - r.len * scale), len = Math.max(0.001, front - back);
        r.m.position.set((front + back) / 2, m[1] + r.y * scale, m[2] + r.z);
        r.m.scale.set(len, r.w * scale * (1 + 0.5 * ramp(0.6, 0.95, tau)), 1);
        r.m.material.uniforms.gain.value = r.g * boost * ramp(0.02, 0.18, tau) * ramp(0.4, 3.5, len);
        r.m.material.uniforms.color.value.setRGB(1.0, 0.66, 0.3).lerp(col, clamp(boost / 4));
      }
      lamp.position.set(headX - 0.6, m[1] + 1.3, m[2] + 0.5);
      lamp.intensity = running ? 14 * boost * ramp(0.02, 0.2, tau) : 0;

      for (let i = 0; i < SP; i++) {
        const q = spark[i];
        const born = q.e * (tl.lightStart - tl.sprintStart), age = tau - born;
        const alive = running && age > 0 && age < q.life;
        if (!alive) { C.setXYZ(i, 0, 0, 0); P.setXYZ(i, 0, -5, 0); continue; }
        const bx = x0 + sprintX(born, tl, cfg);
        P.setXYZ(i, bx + q.vx * age, m[1] + Math.max(0.02, q.y * scale + q.vy * age - 2 * age * age), m[2] + q.vz * age * 0.6);
        const k = (1 - age / q.life) * 3;
        C.setXYZ(i, k, k * 0.68, k * 0.28);
      }
      P.needsUpdate = C.needsUpdate = true;

      for (let i = 0; i < DU; i++) {
        const q = mote[i];
        DP.setXYZ(i, q.x + Math.sin(t * 0.21 + q.s) * 0.3, (q.y + t * 0.035) % 4, q.z + Math.cos(t * 0.17 + q.s) * 0.3);
        const k = on * (0.05 + 0.07 * Math.max(0, Math.sin(t * 1.3 + q.s * 3)));
        DC.setXYZ(i, k, k * 0.8, k * 0.55);
      }
      DP.needsUpdate = DC.needsUpdate = true;
    },
  };
}
