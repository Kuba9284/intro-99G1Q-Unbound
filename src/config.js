// IntroConfiguration: every tunable value lives here. The editor UI writes into this object.
export const DEFAULT_CONFIG = {
  branding: {
    studioName: '', gameTitle: '99G1Q', subtitle: 'UNBOUND',
    font: 'bodoni', subtitleFont: 'montserrat', fontSize: 1.0, letterSpacing: 0.05,
    textColor: '#D4AF37', subtitleColor: '#A8925E', metalness: 0.72, roughness: 0.34,
  },
  timing: {
    introDuration: 15.0, characterReveal: 1.0, surpriseStart: 3.2, machineReveal: 4.3,
    sprintPrep: 6.0, sprintStart: 7.0, titleScene: 8.2, lightSweepStart: 8.4,
    lightSweepDuration: 2.4, titleHoldEnd: 13.5,
  },
  lighting: {
    sweepColor: '#FFF4D6', sweepIntensity: 100, sweepWidth: 1.5, sweepSpeed: 1.0,
    holdIntensity: 1.0, bloomIntensity: 1.0, lensFlare: 1.0, exposure: 1.0,
    stageIntensity: 1.0, rimColor: '#FFAE4D',
  },
  camera: { shake: 1.0, zoom: 1.0, pushIn: 1.0 },
  character: {
    position: [-2.9, 0, 0.4], scale: 1.0, color: '#8F877B', accentColor: '#D4AF37',
    sprintSpeed: 30, surpriseIntensity: 1.0,
  },
  slotMachine: { position: [4.5, 0, -3.0], scale: [1, 1, 1], color: '#1A0F0A', trimColor: '#D4AF37' },
  effects: { motionBlur: true, blurSamples: 12, depthOfField: true, grain: 1.0, vignette: 1.0, pixelRatio: 1.5 },
  audio: {
    enableAudio: true, masterVolume: 1.0,
    levels: { rumble: 1, tension: 1, whoosh: 1, impacts: 1, sweep: 1, sting: 1 },
  },
  ending: { mode: 'black', allowSkip: true },
};

const KEY = 'intro-config-v1';
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

/** Deep-merge user values over defaults, keeping only known keys with matching types. */
export function sanitize(user, base = DEFAULT_CONFIG) {
  const out = structuredClone(base);
  if (!isObj(user)) return out;
  for (const k of Object.keys(out)) {
    const d = out[k], u = user[k];
    if (u === undefined) continue;
    if (isObj(d)) out[k] = sanitize(u, d);
    else if (Array.isArray(d)) {
      if (Array.isArray(u) && u.length === d.length && u.every(Number.isFinite)) out[k] = [...u];
    } else if (typeof u === typeof d && (typeof u !== 'number' || Number.isFinite(u))) out[k] = u;
  }
  return out;
}
export function loadConfig() {
  try { return sanitize(JSON.parse(localStorage.getItem(KEY))); } catch { return sanitize(); }
}
export function saveConfig(cfg) { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} }
export function clearConfig() { try { localStorage.removeItem(KEY); } catch {} }
