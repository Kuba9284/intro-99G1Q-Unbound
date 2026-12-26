// TitleRevealController + LightSweepController.
// The title is ordinary lit geometry: no emissive, no environment map, no opacity.
// With no light on it, it renders as exactly black. Only lights ever change.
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
import { clamp, ramp, monotone } from './math.js';

export const FONT_FILES = { bodoni, cinzel, 'playfair': playfair, 'bebas': bebas, montserrat };
export const TITLE_ORIGIN = new THREE.Vector3(0, 9, -60);
const loader = new TTFLoader();
const cache = new Map();
const toBuffer = u8 => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

export function registerFont(name, arrayBuffer) {
  cache.set(name, new Font(loader.parse(arrayBuffer)));
}
function getFont(name) {
  if (!cache.has(name)) registerFont(FONT_FILES[name] ? name : 'bodoni', toBuffer(FONT_FILES[name] || bodoni));
  return cache.get(name) || cache.get('bodoni');
}

/** One line of extruded, letter-spaced text, centred on x = 0 with its baseline at y = 0. */
function lineGeometry(text, font, size, spacing, depth, bevel) {
  const { glyphs, resolution } = font.data, scale = size / resolution;
  const parts = []; let x = 0;
  for (const ch of [...text]) {
    const glyph = glyphs[ch] || glyphs['?'];
    if (!glyph) continue;
    if (ch.trim()) {
      const g = new TextGeometry(ch, { font, size, depth, curveSegments: 10, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 4 });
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

export function createTitle() {
  const root = new THREE.Group(); root.position.copy(TITLE_ORIGIN);
  const mainMat = new THREE.MeshPhysicalMaterial({ clearcoat: 0.35, clearcoatRoughness: 0.2 });
  const subMat = new THREE.MeshPhysicalMaterial({ roughness: 0.4, metalness: 0.55 });
  const text = new THREE.Group(), rig = new THREE.Group();
  root.add(text, rig);

  const point = () => { const l = new THREE.PointLight(0xffffff, 0, 4, 1.4); rig.add(l); return l; };
  const head = point(), under = point();
  const trail = Array.from({ length: 9 }, point);
  const metrics = { width: 10, height: 3, centerY: 0 };

  function build(cfg) {
    const b = cfg.branding;
    text.children.forEach(m => m.geometry.dispose()); text.clear();
    const lines = [];
    const add = (str, fontName, mat, targetW, maxH, spacing, depth, bevel) => {
      if (!str.trim()) return null;
      const font = getFont(fontName);
      const probe = lineGeometry(str, font, 1, spacing, 0.1, 0);
      if (!probe) return null;
      const s = probe.boundingBox.getSize(new THREE.Vector3()); probe.dispose();
      const size = Math.min(targetW / s.x, maxH / s.y);
      const mesh = new THREE.Mesh(lineGeometry(str, font, size, spacing, depth, bevel), mat);
      text.add(mesh); lines.push(mesh); return mesh;
    };
    const f = b.fontSize;
    const studio = add(b.studioName.toUpperCase(), b.subtitleFont, subMat, 5 * f, 0.34 * f, 0.35, 0.06, 0.008);
    const title = add(b.gameTitle, b.font, mainMat, 10 * f, 2.9 * f, b.letterSpacing, 0.42 * f, 0.045 * f);
    const sub = add(b.subtitle.toUpperCase(), b.subtitleFont, subMat, 6.4 * f, 0.58 * f, 0.5, 0.1, 0.014);
    // stack the lines and centre the block on y = 0
    let y = 0;
    const place = (mesh, gap) => {
      if (!mesh) return;
      const bb = mesh.geometry.boundingBox;
      y -= gap; mesh.position.y = y - bb.max.y; y -= bb.max.y - bb.min.y;
    };
    place(studio, 0); place(title, studio ? 0.45 * f : 0); place(sub, 0.55 * f);
    for (const m of lines) m.position.y -= y / 2;
    metrics.height = Math.max(0.5, -y);
    metrics.width = Math.max(1, ...lines.map(m => m.geometry.boundingBox.max.x - m.geometry.boundingBox.min.x));
  }

  function applyConfig(cfg) {
    const b = cfg.branding;
    mainMat.color.set(b.textColor); mainMat.metalness = b.metalness; mainMat.roughness = b.roughness;
    subMat.color.set(b.subtitleColor);
    for (const l of [head, under, ...trail]) l.color.set(cfg.lighting.sweepColor);
  }

  /** Sweep head position (title-local x) and the light levels for time t. */
  function update(t, tl, cfg) {
    const L = cfg.lighting, W = metrics.width, H = metrics.height;
    const R = 2.4 * Math.max(0.3, L.sweepWidth);            // range of the travelling light
    const Z = Math.min(1.6, R * 0.45);
    const reach = Math.sqrt(Math.max(0.1, R * R - Z * Z));  // how far along the letters it gets
    const u = clamp((t - tl.sweepStart) / tl.sweepDuration);
    const x0 = -W / 2 - reach - 0.2, x1 = W / 2 + reach + 0.6;
    const x = monotone([[0, x0], [0.125, -W / 2 - reach * 0.35], [1 / 3, -0.5], [0.583, W * 0.14], [0.833, W / 2 - 0.2], [1, x1]], u);
    const sweeping = t >= tl.sweepStart && t < tl.sweepEnd;
    const fade = sweeping ? ramp(0, 0.05, u) * (1 - ramp(0.9, 1, u)) : 0;
    const gain = L.sweepIntensity / 100;
    head.distance = R; under.distance = R; head.decay = under.decay = 2.5;
    head.position.set(x, H * 0.12, Z); under.position.set(x - 0.35, -H * 0.32, Z * 0.85);
    head.intensity = 52 * gain * fade; under.intensity = 24 * gain * fade;

    // The wake: fixed lamps along the light's path. Each one switches on only after the head has
    // passed, and never reaches further ahead than the head itself, so nothing is lit early.
    const RT = 4.2, ZT = 2.3, top = H / 2 + 0.55, bottom = -H / 2 - 0.45;
    const passed = t >= tl.sweepEnd ? 1 : 0;
    trail.forEach((l, i) => {
      const upper = i < 5, n = upper ? 5 : 4, j = upper ? i : i - 5;
      const lx = -W / 2 + W * (j + 0.5) / n, ly = upper ? top : bottom;
      const reachT = Math.sqrt(Math.max(0.1, RT * RT - ZT * ZT - (Math.abs(ly) - H / 2) ** 2));
      const onAt = lx + Math.max(0, reachT - reach);
      const w = passed || (t >= tl.sweepStart ? ramp(onAt - 0.2, onAt + 1.4, x) : 0);
      l.distance = RT; l.position.set(lx + (upper ? -0.5 : 0.5), ly, ZT);
      l.intensity = (upper ? 13 : 11) * L.holdIntensity * w * (t >= tl.titleScene ? 1 : 0);
    });
    return {
      u, sweeping, fade,
      headWorld: new THREE.Vector3(x, H * 0.04, 0.05).add(TITLE_ORIGIN),
    };
  }

  return {
    root, text, rig, metrics, build, applyConfig, update,
    camFit: () => ({ width: 10, frac: 0.76, height: metrics.height, y: TITLE_ORIGIN.y, z: TITLE_ORIGIN.z }),
  };
}
