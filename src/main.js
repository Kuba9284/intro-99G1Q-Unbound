import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadConfig, saveConfig, clearConfig, sanitize, DEFAULT_CONFIG } from './config.js';
import { buildTimeline } from './timeline.js';
import { createDirector } from './director.js';
import { createPlayback } from './playback.js';
import { registerFont } from './title.js';
import { createUI } from './ui.js';
import { renderSoundtrack } from './audio.js';
import { exportMp4 } from './export.js';

const uiRoot = document.getElementById('ui');
let director;
try { director = createDirector(document.getElementById('stage')); }
catch (err) { uiRoot.textContent = 'This intro needs WebGL 2. ' + err.message; throw err; }

let cfg = loadConfig(), tl = buildTimeline(cfg);
let ui, view = [innerWidth, innerHeight], rebuildTimer = 0, audioTimer = 0, exporting = null;

let frames = 0, since = performance.now();
const draw = t => {
  if (exporting) return;                              // the canvas belongs to the video being written
  director.renderAt(t, tl, cfg);
  ui?.tick(t);
  frames++;
  const now = performance.now();
  if (now - since > 500) { if (ui) ui.fps.textContent = `${Math.round(frames * 1000 / (now - since))} fps`; frames = 0; since = now; }
};

const playback = createPlayback({
  getConfig: () => cfg, getTimeline: () => tl, draw,
  onState(state, info) {
    ui?.refresh(info);
    if (state !== 'ended') return;
    const detail = { skipped: !!info?.skipped };
    dispatchEvent(new CustomEvent('casinointro:complete', { detail }));
    if (window.parent !== window) window.parent.postMessage({ type: 'casinointro:complete', ...detail }, '*');
    if (cfg.ending.mode === 'loop' && !detail.skipped && !ui.editing) setTimeout(() => playback.state === 'ended' && playback.replay(), 600);
  },
});

function applyAll() {
  director.applyConfig(cfg);
  director.resize(cfg, ...view);
  draw(playback.time);
}
function changed(path) {
  tl = buildTimeline(cfg);
  saveConfig(cfg);
  if (/^(timing|audio\.levels)|sweepSpeed|subtitle$/.test(path)) {
    playback.invalidate();
    clearTimeout(audioTimer); audioTimer = setTimeout(() => playback.prepare(), 500);
  }
  if (path === 'audio.masterVolume') playback.setVolume(cfg.audio.masterVolume);
  if (playback.state === 'playing') playback.pause();
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(applyAll, 120);
}

const api = {
  playback,
  config: () => cfg,
  timeline: () => tl,
  layout(w, h) { view = [w, h]; director.resize(cfg, w, h); draw(playback.time); },
  set(path, value) {
    const keys = path.split('.'), last = keys.pop();
    keys.reduce((o, k) => o[k], cfg)[last] = value;
    // jump to the lit lettering being edited, so the change is visible
    if (path.startsWith('branding.')) {
      const at = buildTimeline(cfg), second = /subtitle/.test(path) && at.hasSecond;
      playback.seek((second ? at.reveal2 : at.reveal1) + 1.5);
    }
    changed(path);
  },
  replaceConfig(next) {
    cfg = sanitize(next);
    if (next === DEFAULT_CONFIG) { clearConfig(); director.intro.machine.setModel(null); } else saveConfig(cfg);
    tl = buildTimeline(cfg);
    playback.invalidate(); playback.prepare();
    playback.seek(Math.min(playback.time, tl.duration));
    applyAll();
  },
  get exporting() { return !!exporting; },
  cancelExport() { exporting?.abort(); },
  async exportVideo({ width, height, fps }, onProgress = () => {}) {
    if (exporting) throw new Error('An export is already running.');
    const resume = playback.time;
    playback.seek(resume);                             // stops sound and the animation loop
    clearTimeout(rebuildTimer); applyAll();            // settle any edit still waiting to be drawn
    const controller = new AbortController(), snapshot = structuredClone(cfg), times = buildTimeline(snapshot);
    exporting = controller;
    const canvas = director.renderer.domElement;
    canvas.style.width = `${view[0]}px`; canvas.style.height = `${view[1]}px`; canvas.style.objectFit = 'contain';
    try {
      director.resizeExact(width, height);
      return await exportMp4({ canvas, renderFrame: t => director.renderAt(t, times, snapshot), tl: times, cfg: snapshot,
        width, height, fps, signal: controller.signal, onProgress });
    } finally {
      exporting = null;
      canvas.style.objectFit = '';
      director.resize(cfg, ...view);
      if (ui.editing) draw(resume); else playback.reset();
    }
  },
  async loadFile(kind, file) {
    const data = await file.arrayBuffer();
    if (kind === 'font') {
      const name = 'own-' + file.name;
      registerFont(name, data);
      cfg.branding.font = name;
      playback.seek(tl.reveal1 + 1.5);
    } else {
      const gltf = await new GLTFLoader().parseAsync(data, '');
      director.intro.machine.setModel(gltf.scene);
      director.intro.refreshEnv();
      playback.seek(tl.machineReveal + (tl.sprintPrep - tl.machineReveal) * 0.7);
    }
    applyAll();
  },
};

director.applyConfig(cfg);
director.resize(cfg);
director.warmup(tl, cfg);
ui = createUI(uiRoot, api);
draw(0);
ui.refresh();
playback.prepare();

addEventListener('resize', () => {
  if (exporting) { view = [innerWidth, innerHeight]; return; }
  if (ui.editing) ui.toggleEditor(true); else api.layout(innerWidth, innerHeight);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) playback.pause(); });

// public hooks for embedding the intro in a game
const unlessExporting = fn => (...args) => exporting ? undefined : fn(...args);
window.CasinoIntro = {
  play: unlessExporting(() => playback.play()), pause: unlessExporting(() => playback.pause()), resume: unlessExporting(() => playback.resume()),
  replay: unlessExporting(() => playback.replay()), skip: unlessExporting(() => playback.skip()), reset: unlessExporting(() => playback.reset()),
  seek: unlessExporting(t => playback.seek(t)),
  get state() { return playback.state; }, get time() { return playback.time; }, get config() { return structuredClone(cfg); },
};
window.__intro = { exportVideo: api.exportVideo, renderAt: t => draw(t), renderAudio: () => renderSoundtrack(tl, cfg), director, intro: director.intro, renderer: director.renderer, camera: director.camera,
  get tl() { return tl; }, get cfg() { return cfg; } };
