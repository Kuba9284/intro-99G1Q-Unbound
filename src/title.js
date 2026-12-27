// TitleRevealController: two lines of real 3D lettering, shown one after the other.
// The letters are ordinary lit geometry: no emissive, no environment map, no opacity.
// With no light on them they render exactly black. The smoke behind them is what draws their silhouette.
import * as THREE from 'three';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import cinzel from '../assets/fonts/cinzel.ttf';
import playfair from '../assets/fonts/playfair-display.ttf';
import bebas from '../assets/fonts/bebas-neue.ttf';
import montserrat from '../assets/fonts/montserrat.ttf';
import bodoni from '../assets/fonts/bodoni-moda.ttf';
import { clamp, ramp } from './math.js';
import { TEXT_U } from './layout.js';

export const FONT_FILES = { bebas, montserrat, bodoni, cinzel, playfair };
export const TITLE_ORIGIN = new THREE.Vector3(0, 9, -60);
export const VIEW_H = 8, VIEW_W = VIEW_H * 16 / 9;    // size of the frame at the lettering, at 16:9
const loader = new TTFLoader();
const cache = new Map();
const toBuffer = u8 => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

export function registerFont(name, arrayBuffer) {
  cache.set(name, new Font(loader.parse(arrayBuffer)));
}
export function getFont(name) {
  if (!cache.has(name) && FONT_FILES[name]) registerFont(name, toBuffer(FONT_FILES[name]));
  return cache.get(name) || getFont('bebas');
}

/** One line of extruded, letter-spaced text, centred on x = 0 with its baseline at y = 0. */
function lineGeometry(text, font, size, spacing, depth, bevel) {
  const { glyphs, resolution } = font.data, scale = size / resolution;
  const parts = []; let x = 0;
  for (const ch of [...text]) {
    const glyph = glyphs[ch] || glyphs['?'];
    if (!glyph) continue;
    if (ch.trim()) {
      const g = new TextGeometry(ch, { font, size, depth, curveSegments: 10, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 3 });
      g.translate(x, 0, 0); parts.push(g);
    }
    x += glyph.ha * scale + spacing * size;
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  merged.computeBoundingBox();
  const b = merged.boundingBox;
  merged.translate(-(b.min.x + b.max.x) / 2, 0, -depth);
  merged.computeBoundingBox();
  return merged;
}

const HAZE_FS = `uniform float gain, time, headX, capH; uniform vec3 color; varying vec2 p;
float hash(vec2 v){ return fract(sin(dot(v, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 v){ vec2 i = floor(v), f = fract(v); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 v){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * noise(v); v = v * 2.03 + 7.1; a *= 0.5; } return s; }
void main(){
  float smoke = fbm(p * vec2(0.55, 0.9) + vec2(time * 0.12, 0.0));
  smoke = smoothstep(0.22, 0.85, smoke);
  float dy = p.y - capH * 0.55;
  float band = exp(-pow(dy / (dy > 0.0 ? capH * 0.8 + smoke * 0.5 : capH * 0.6), 2.0));
  float near = 0.22 + 0.78 * exp(-pow((p.x - headX) / 3.6, 2.0));
  float side = 1.0 - smoothstep(6.0, 9.5, abs(p.x));
  gl_FragColor = vec4(color * gain * band * near * side * (0.25 + 1.1 * smoke), 1.0);
}`;

export function createTitle() {
  const root = new THREE.Group(); root.position.copy(TITLE_ORIGIN);
  const mats = [new THREE.MeshPhysicalMaterial(), new THREE.MeshPhysicalMaterial()];
  const lines = [new THREE.Group(), new THREE.Group()], rig = new THREE.Group();
  root.add(...lines, rig);

  const haze = new THREE.Mesh(new THREE.PlaneGeometry(20, 9), new THREE.ShaderMaterial({
    uniforms: { gain: { value: 0 }, time: { value: 0 }, headX: { value: 0 }, capH: { value: 1.4 }, color: { value: new THREE.Color(0.11, 0.092, 0.072) } },
    vertexShader: `varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: HAZE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  haze.position.z = -1.6;
  rig.add(haze);

  const point = () => { const l = new THREE.PointLight(0xffffff, 0, 4, 1.4); rig.add(l); return l; };
  const head = point(), under = point();
  const lamps = Array.from({ length: 9 }, point);
  const info = [{ width: 4, cap: 1.4, frac: 0.3 }, { width: 4, cap: 1.4, frac: 0.3 }];

  function build(cfg) {
    const b = cfg.branding;
    [[b.gameTitle, b.font], [b.subtitle, b.subtitleFont]].forEach(([str, fontName], i) => {
      lines[i].children.forEach(m => m.geometry.dispose()); lines[i].clear();
      if (!str.trim()) return;
      const font = getFont(fontName);
      const size1 = g => { g.computeBoundingBox(); const s = g.boundingBox.getSize(new THREE.Vector3()); g.dispose(); return s; };
      const probe = lineGeometry(str, font, 1, b.letterSpacing, 0.1, 0), capGeo = lineGeometry('H', font, 1, 0, 0.1, 0);
      if (!probe || !capGeo) return;
      const natural = size1(probe).x, capRatio = size1(capGeo).y;
      // like the original: up to half the frame wide, with a modest cap height
      const size = Math.min(VIEW_W * 0.48 / natural, VIEW_H * 0.125 / capRatio) * b.fontSize;
      const mesh = new THREE.Mesh(lineGeometry(str, font, size, b.letterSpacing, 0.22, 0.02), mats[i]);
      lines[i].add(mesh);
      const width = mesh.geometry.boundingBox.max.x - mesh.geometry.boundingBox.min.x;
      Object.assign(info[i], { width, cap: capRatio * size, frac: width / VIEW_W });
    });
  }

  function applyConfig(cfg) {
    const b = cfg.branding;
    [b.textColor, b.subtitleColor].forEach((c, i) => { mats[i].color.set(c); mats[i].metalness = b.metalness; mats[i].roughness = b.roughness; });
    for (const l of [head, under, ...lamps]) l.color.set(cfg.lighting.sweepColor);
  }

  const localX = u => (u - TEXT_U) * VIEW_W;

  /** Place the lights for the light-show state s. */
  function update(t, cfg, s) {
    const L = cfg.lighting, { width: W, cap: H } = info[s.which];
    lines[0].visible = s.which === 0; lines[1].visible = s.which === 1;
    const x = localX(s.u), front = localX(s.front), erase = localX(s.erase);

    // During the passes the smoke drifts in front of the letters, so they leave no outline and the word
    // cannot be read until the flash lights it. From the reveal on it sits behind them.
    haze.position.z = s.phase === 'pass' ? 1.6 : -1.6;
    haze.material.uniforms.gain.value = s.haze * L.haze;
    haze.material.uniforms.time.value = t;
    haze.material.uniforms.headX.value = clamp(x, -9, 9);
    haze.material.uniforms.capH.value = s.phase === 'pass' ? VIEW_H * 0.12 : H;   // nothing about the word shows early

    // the flash itself: a lamp riding the leading edge
    const R = 2.4 * Math.max(0.3, L.sweepWidth), gain = L.sweepIntensity / 100;
    const lead = Math.min(x, front - 0.4);
    head.distance = under.distance = R; head.decay = under.decay = 2.2;
    head.position.set(lead, H * 0.75, 1.3); under.position.set(lead - 0.35, -H * 0.2, 1.1);
    head.intensity = 9 * gain * s.head; under.intensity = 4 * gain * s.head;

    // its wake: lamps that come on as the flash passes and go out as it leaves
    lamps.forEach((l, i) => {
      const upper = i < 5, n = upper ? 5 : 4, j = upper ? i : i - 5;
      const lx = -W / 2 + W * (j + 0.5) / n;
      const on = s.front < 0 ? 0 : ramp(lx - 0.1, lx + 0.7, front);
      const off = s.erase < 0 ? 0 : ramp(lx - 0.7, lx + 0.7, erase);
      l.distance = 2.6; l.decay = 1.4;
      l.position.set(lx + (upper ? -0.15 : 0.15), upper ? H + 0.35 : -0.35, 1.15);
      l.intensity = (upper ? 1.75 : 1.45) * L.holdIntensity * gain * on * (1 - off);
    });
  }

  return { root, rig, haze, lines, info, build, applyConfig, update, localX,
    widths: () => [info[0].frac, info[1].frac] };
}
