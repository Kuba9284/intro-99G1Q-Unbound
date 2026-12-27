// HDR pipeline: sub-frame accumulation (true motion blur) -> depth of field -> bloom -> composite.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const shader = (uniforms, fragmentShader, extra = {}) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, ...extra });

const COPY = `uniform sampler2D tMap; uniform float weight; varying vec2 vUv;
void main(){ gl_FragColor = vec4(texture2D(tMap, vUv).rgb * weight, 1.0); }`;

const DOF = `uniform sampler2D tMap, tDepth; uniform vec2 texel; uniform float near, far, focus, aperture, maxR; varying vec2 vUv;
float dist(vec2 uv){ float d = texture2D(tDepth, uv).x; return near * far / (far - d * (far - near)); }
float coc(float d){ return clamp(abs(d - focus) / d * aperture * maxR, 0.0, maxR); }
void main(){
  float c = coc(dist(vUv));
  vec3 sum = texture2D(tMap, vUv).rgb; float w = 1.0;
  for (int i = 1; i < 32; i++) {
    float r = sqrt(float(i) / 32.0), a = float(i) * 2.39996;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * maxR * texel;
    float d = dist(uv);
    // a neighbour contributes only if its own blur circle reaches this pixel
    float k = smoothstep(r * maxR - 1.0, r * maxR + 1.0, max(coc(d), d < focus ? 0.0 : min(c, coc(d))));
    sum += mix(sum / w, texture2D(tMap, uv).rgb, k); w += 1.0;
  }
  gl_FragColor = vec4(sum / w, 1.0);
}`;

const FINAL = `uniform sampler2D tMap; uniform float exposure, fade, flash, vignette, grain, time, aspect;
uniform vec4 flare; uniform vec3 flareColor; varying vec2 vUv;
uniform vec4 streak, glint; uniform vec3 color1, color2; uniform float floorGlow, wash, reflectK, horizon;
vec3 rrt(vec3 v){ return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 O = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  return clamp(O * rrt(I * (c / 0.6)), 0.0, 1.0);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float sq(float x){ return x * x; }
void main(){
  vec3 c = texture2D(tMap, vUv).rgb * exposure;
  // glossy floor: a soft, vertically smeared mirror of the lettering and smoke below the streak
  if (reflectK > 0.0 && vUv.y < horizon) {
    float d = horizon - vUv.y; vec3 m = vec3(0.0);
    for (int i = 0; i < 19; i++) {
      float j = float(i) * 0.5 - 4.5;
      vec2 uv = vec2(vUv.x + sin(vUv.y * 190.0 + time * 2.0) * 0.0004, horizon + d * 1.05 + j * (0.002 + d * 0.055));
      m += texture2D(tMap, uv).rgb * (1.0 - abs(j) / 5.0);
    }
    c += m / 9.6 * exposure * reflectK * exp(-d / 0.11);
  }
  // the travelling light: white-hot core on a gold line with a red one just under it
  if (streak.z > 0.0 || floorGlow > 0.0) {
    float dx = (vUv.x - streak.x) * aspect, dy = vUv.y - streak.y;
    float reach = 0.12 + 0.88 * exp(-abs(dx) / 0.6);
    vec3 gold = mix(color1, color2, streak.w * smoothstep(0.1, -0.55, dx));
    vec3 s = gold * exp(-abs(dy - 0.0045) / 0.0024) * reach * 1.5 + color2 * exp(-abs(dy + 0.0085) / 0.003) * reach * 1.1;
    s += gold * exp(-abs(dy) / 0.016) * reach * 0.12;
    s += vec3(1.5, 1.25, 0.95) * exp(-sq(dx / 0.075) - sq(dy / 0.009)) * 1.4 + vec3(3.5) * exp(-sq(dx / 0.028) - sq(dy / 0.006));
    s += vec3(0.20, 0.14, 0.10) * exp(-sq(dx / 0.22) - sq(dy / 0.05)) + vec3(0.07, 0.05, 0.035) * exp(-sq(dx / 0.45) - sq(dy / 0.16));
    c += s * streak.z;
    c += color2 * exp(-sq(dx / 0.6) - sq((dy + 0.085) / 0.05)) * floorGlow * 0.16;
  }
  if (glint.w > 0.0) {
    for (int i = 0; i < 2; i++) {
      vec2 d = vec2((vUv.x - (i == 0 ? glint.x : glint.y)) * aspect, vUv.y - glint.z);
      c += vec3(1.0, 0.93, 0.85) * glint.w * (exp(-abs(d.y) * 900.0 - abs(d.x) * 38.0) * 0.8 + 0.000012 / (dot(d, d) + 0.000016));
    }
  }
  if (wash > 0.0) c += mix(color2, color1, 0.55) * wash * (0.025 + 0.2 * exp(-sq((vUv.y - streak.y - 0.02) / 0.09)));
  // anamorphic flare: flare.xy = position (uv), z = strength, w = length of the tail to the left
  if (flare.z > 0.0) {
    vec2 d = vec2((vUv.x - flare.x) * aspect, vUv.y - flare.y);
    float len = d.x < 0.0 ? 0.22 + flare.w : 0.22;
    float streak = exp(-abs(d.y) * 260.0) * exp(-abs(d.x) / len) + 0.22 * exp(-abs(d.y) * 40.0) * exp(-abs(d.x) / (len * 0.6));
    float core = 0.0016 / (dot(d, d) + 0.0016);
    float star = exp(-abs(d.x) * 90.0) * exp(-abs(d.y) * 14.0);
    vec3 ghosts = vec3(0.0);
    vec2 axis = vec2(0.5) - flare.xy;
    for (int i = 0; i < 3; i++) {
      float k = 0.55 + float(i) * 0.55;
      vec2 g = vUv - (flare.xy + axis * k); g.x *= aspect;
      float r = 0.025 + 0.022 * float(i);
      ghosts += (i == 1 ? vec3(0.25,0.4,0.7) : vec3(0.8,0.5,0.2)) * smoothstep(r, r * 0.7, length(g)) * smoothstep(r * 0.2, r, length(g)) * 0.035;
    }
    c += (flareColor * (streak * 1.5 + core * core * 1.4 + core * 0.12 + star * 0.35) + ghosts) * flare.z;
  }
  c += flareColor * flash * (0.35 + 2.5 * exp(-abs(vUv.y - 0.5) * 6.0));
  vec2 q = vUv - 0.5;
  c *= 1.0 - vignette * smoothstep(0.25, 0.85, length(q));
  c = aces(c) * fade;
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // grain scales with brightness, so true black stays true black
  c += (hash(vUv * 913.7 + fract(time * 13.13)) - 0.5) * 0.045 * grain * min(vec3(1.0), c * 4.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export function createPost(renderer) {
  const opts = { type: THREE.HalfFloatType, depthBuffer: false };
  const scene = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(2, 2) });
  const accum = new THREE.WebGLRenderTarget(2, 2, opts), dofRT = new THREE.WebGLRenderTarget(2, 2, opts);
  const copy = new FullScreenQuad(shader({ tMap: { value: null }, weight: { value: 1 } }, COPY, { blending: THREE.AdditiveBlending, transparent: true }));
  const dof = new FullScreenQuad(shader({ tMap: { value: null }, tDepth: { value: scene.depthTexture }, texel: { value: new THREE.Vector2() },
    near: { value: 0.1 }, far: { value: 200 }, focus: { value: 8 }, aperture: { value: 1 }, maxR: { value: 8 } }, DOF));
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.6, 0.45, 0.85);
  const finalMat = shader({ tMap: { value: null }, exposure: { value: 1 }, fade: { value: 1 }, flash: { value: 0 }, vignette: { value: 0.4 },
    grain: { value: 1 }, time: { value: 0 }, aspect: { value: 16 / 9 }, flare: { value: new THREE.Vector4() }, flareColor: { value: new THREE.Color() },
    streak: { value: new THREE.Vector4() }, glint: { value: new THREE.Vector4() }, color1: { value: new THREE.Color() }, color2: { value: new THREE.Color() },
    floorGlow: { value: 0 }, wash: { value: 0 }, reflectK: { value: 0 }, horizon: { value: 0 } }, FINAL);
  const final = new FullScreenQuad(finalMat);
  const size = new THREE.Vector2();

  return {
    setSize() {
      renderer.getDrawingBufferSize(size);
      const w = Math.max(2, size.x), h = Math.max(2, size.y);
      for (const rt of [scene, accum, dofRT]) rt.setSize(w, h);
      bloom.setSize(w, h);
      dof.material.uniforms.texel.value.set(1 / w, 1 / h);
      dof.material.uniforms.maxR.value = h * 0.011;
      finalMat.uniforms.aspect.value = w / h;
    },
    /** draw(i) must set up the world for sub-frame i and return the camera. */
    render(world, samples, draw, look) {
      renderer.setRenderTarget(accum); renderer.setClearColor(0x000000, 1); renderer.clear();
      let camera;
      for (let i = samples - 1; i >= 0; i--) {   // sub-frame 0 (the newest) last, so depth matches it
        camera = draw(i);
        renderer.setRenderTarget(scene); renderer.clear(); renderer.render(world, camera);
        renderer.setRenderTarget(accum);
        copy.material.uniforms.tMap.value = scene.texture; copy.material.uniforms.weight.value = 1 / samples;
        renderer.autoClear = false; copy.render(renderer); renderer.autoClear = true;
      }
      let out = accum;
      if (look.aperture > 0) {
        const u = dof.material.uniforms;
        u.tMap.value = accum.texture; u.focus.value = look.focus; u.aperture.value = look.aperture; u.near.value = camera.near; u.far.value = camera.far;
        renderer.setRenderTarget(dofRT); dof.render(renderer); out = dofRT;
      }
      if (look.bloom > 0) {
        bloom.strength = look.bloom; bloom.threshold = look.threshold; renderer.autoClear = false;
        bloom.render(renderer, null, out, 0, false); renderer.autoClear = true;
      }
      const u = finalMat.uniforms;
      u.tMap.value = out.texture; u.exposure.value = look.exposure; u.fade.value = look.fade; u.flash.value = look.flash;
      u.vignette.value = look.vignette; u.grain.value = look.grain; u.time.value = look.time;
      u.flare.value.copy(look.flare); u.flareColor.value.set(look.flareColor);
      u.streak.value.copy(look.streak); u.glint.value.copy(look.glint); u.color1.value.set(look.color1); u.color2.value.set(look.color2);
      u.floorGlow.value = look.floor; u.wash.value = look.wash; u.reflectK.value = look.reflect; u.horizon.value = look.horizon;
      renderer.setRenderTarget(null); final.render(renderer);
    },
  };
}
