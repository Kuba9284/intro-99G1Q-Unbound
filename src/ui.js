// CustomizationUI + start / pause / ending overlays.
import { DEFAULT_CONFIG } from './config.js';

const range = (path, label, min, max, step = 0.05) => ({ path, label, type: 'range', min, max, step });
const num = (path, label, min, max, step = 0.1) => ({ path, label, type: 'number', min, max, step });
const text = (path, label) => ({ path, label, type: 'text' });
const color = (path, label) => ({ path, label, type: 'color' });
const check = (path, label) => ({ path, label, type: 'check' });
const select = (path, label, options) => ({ path, label, type: 'select', options });
const vec = (path, label, min, max) => ['X', 'Y', 'Z'].map((a, i) => num(`${path}.${i}`, `${label} ${a}`, min, max));
const FONTS = [['bebas', 'Bebas Neue'], ['montserrat', 'Montserrat'], ['bodoni', 'Bodoni Moda'], ['cinzel', 'Cinzel'], ['playfair', 'Intro Serif']];

const SECTIONS = [
  ['Text', [text('branding.gameTitle', 'First text'), text('branding.subtitle', 'Second text'),
    select('branding.font', 'First font', FONTS), select('branding.subtitleFont', 'Second font', FONTS),
    { type: 'file', id: 'font', label: 'Own font for first (.ttf/.otf)', accept: '.ttf,.otf' },
    range('branding.fontSize', 'Text scale', 0.5, 1.3), range('branding.letterSpacing', 'Letter spacing', 0, 0.4, 0.01),
    color('branding.textColor', 'First colour'), color('branding.subtitleColor', 'Second colour'),
    range('branding.metalness', 'Metalness', 0, 1, 0.01), range('branding.roughness', 'Roughness', 0.08, 0.9, 0.01)]],
  ['Timeline (seconds)', [num('timing.introDuration', 'Intro duration', 8, 40), num('timing.characterReveal', 'Cut to character', 0, 30),
    num('timing.surpriseStart', 'He notices', 0, 30), num('timing.machineReveal', 'Cut to machine', 0, 30), num('timing.sprintPrep', 'Sprint anticipation', 0, 30),
    num('timing.sprintStart', 'Sprint start', 0, 30), num('timing.firstLight', 'First passes', 0, 35), num('timing.firstReveal', 'First reveal', 0, 35),
    num('timing.firstExit', 'First speeds off', 0, 38), num('timing.secondLight', 'Second passes', 0, 38), num('timing.secondReveal', 'Second reveal', 0, 38),
    num('timing.secondExit', 'Second speeds off', 0, 39)]],
  ['Lighting', [color('lighting.sweepColor', 'Light colour'), color('lighting.streakColor', 'Streak colour'), color('lighting.streakColor2', 'Streak edge'),
    range('lighting.sweepIntensity', 'Flash intensity', 10, 300, 5),
    range('lighting.sweepSpeed', 'Flash speed', 0.4, 2.5), range('lighting.sweepWidth', 'Flash width', 0.7, 3),
    range('lighting.holdIntensity', 'Hold light', 0.2, 2.5), range('lighting.haze', 'Smoke', 0, 2), range('lighting.reflection', 'Floor reflection', 0, 2),
    range('lighting.bloomIntensity', 'Bloom', 0, 2.5), range('lighting.lensFlare', 'Streak and flare', 0, 2), range('lighting.exposure', 'Exposure', 0.4, 2),
    range('lighting.stageIntensity', 'Stage lights', 0.2, 2), color('lighting.rimColor', 'Rim colour')]],
  ['Character', [range('character.scale', 'Scale', 0.6, 1.6), ...vec('character.position', 'Position', -15, 15), range('character.surpriseIntensity', 'Surprise intensity', 0, 1.8),
    color('character.color', 'Body colour'), color('character.accentColor', 'Accent colour')]],
  ['Slot machine', [...vec('slotMachine.position', 'Position', -15, 15), ...vec('slotMachine.scale', 'Scale', 0.2, 4),
    color('slotMachine.color', 'Body colour'), color('slotMachine.trimColor', 'Trim colour'),
    { type: 'file', id: 'model', label: 'Own model (.glb)', accept: '.glb' }]],
  ['Camera and effects', [range('camera.zoom', 'Lens zoom', 0.7, 1.4), range('camera.pushIn', 'Camera travel', 0, 1.5), range('camera.shake', 'Camera shake', 0, 2),
    check('effects.motionBlur', 'Motion blur'), range('effects.blurSamples', 'Blur samples', 2, 24, 1), check('effects.depthOfField', 'Depth of field'),
    range('effects.grain', 'Film grain', 0, 2), range('effects.vignette', 'Vignette', 0, 1.6), range('effects.pixelRatio', 'Max pixel ratio', 0.5, 2, 0.25)]],
  ['Audio', [check('audio.enableAudio', 'Audio enabled'), range('audio.masterVolume', 'Master volume', 0, 1.5),
    ...['rumble', 'tension', 'whoosh', 'impacts', 'machine', 'sweep', 'sting'].map(k => range(`audio.levels.${k}`, k[0].toUpperCase() + k.slice(1), 0, 2))]],
  ['Ending', [select('ending.mode', 'After the intro', [['black', 'Stay black'], ['menu', 'Casino menu placeholder'], ['loop', 'Loop']]), check('ending.allowSkip', 'Allow skipping')]],
];

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean));
  return n;
};
const get = (o, path) => path.split('.').reduce((a, k) => a[k], o);

export function createUI(root, api) {
  const PANEL = 340;
  let editor = false, idleTimer = 0;
  const button = (label, fn, cls = '') => el('button', { type: 'button', textContent: label, className: cls, onclick: e => { e.currentTarget.blur(); fn(); } });

  // ----- MP4 export -----
  const sizeSelect = el('select', {}, el('option', { value: '1920x1080', textContent: '1080p' }), el('option', { value: '1280x720', textContent: '720p' }));
  const rateSelect = el('select', {}, el('option', { value: '30', textContent: '30 fps' }), el('option', { value: '60', textContent: '60 fps' }));
  const exportTitle = el('strong'), exportNote = el('p'), bar = el('progress', { max: 1 });
  const saveLink = el('a', { textContent: 'Save the video again' });
  const cancelExport = button('Cancel', () => api.cancelExport());
  const closeExport = button('Close', () => { exporter.hidden = true; URL.revokeObjectURL(saveLink.href); saveLink.removeAttribute('href'); refresh(); });
  const exporter = el('div', { className: 'overlay export', hidden: true },
    el('div', { className: 'card' }, exportTitle, bar, exportNote, saveLink, cancelExport, closeExport));

  async function runExport() {
    const [width, height] = sizeSelect.value.split('x').map(Number), fps = Number(rateSelect.value), began = performance.now();
    const show = (title, note, done = false) => {
      exportTitle.textContent = title; exportNote.textContent = note;
      cancelExport.hidden = done; closeExport.hidden = !done;
    };
    exporter.hidden = false; saveLink.hidden = true; bar.hidden = false; bar.value = 0;
    show('Exporting MP4', 'Preparing…');
    try {
      const { blob, codec } = await api.exportVideo({ width, height, fps }, p => {
        if (p.stage === 'sound') return show('Exporting MP4', 'Building the soundtrack…');
        bar.value = p.done;
        const left = (performance.now() - began) / 1000 * (1 - p.done) / p.done;
        show('Exporting MP4', `Frame ${p.frame} of ${p.frames}${p.frame > 10 ? `, about ${Math.ceil(left)} s left` : ''}. Keep this tab open.`);
      });
      const name = (api.config().branding.gameTitle.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'casino') + '-intro.mp4';
      saveLink.href = URL.createObjectURL(blob); saveLink.download = name; saveLink.hidden = false; bar.hidden = true;
      show('Video ready', `${name}: ${width}×${height}, ${fps} fps, ${codec}, ${(blob.size / 1e6).toFixed(1)} MB`, true);
      saveLink.click();
    } catch (err) {
      bar.hidden = true;
      if (err.name === 'AbortError') show('Export cancelled', 'Nothing was saved.', true);
      else { console.error(err); show('Export failed', err.message, true); }
    }
  }

  const start = el('div', { className: 'overlay start' },
    button('Play intro', () => api.playback.play(), 'primary'), button('Customize', () => toggleEditor(true)), button('Export MP4', runExport),
    el('p', { textContent: 'Space pause  ·  Esc skip  ·  R replay  ·  E editor  ·  F frame rate' }));
  const after = el('div', { className: 'overlay after' }, button('Replay', () => api.playback.replay()));
  const lobbyName = el('h1'), lobbySub = el('h2');
  const lobby = el('div', { className: 'overlay lobby' }, lobbyName, lobbySub,
    el('div', { className: 'tiles' }, ...['Slots', 'Roulette', 'Blackjack'].map(n => el('div', { textContent: n }))),
    el('p', { textContent: 'Menu placeholder: hook your own menu to the casinointro:complete event.' }), button('Replay intro', () => api.playback.replay()));
  const skip = button('Skip', () => api.playback.skip(), 'skip');
  const fps = el('div', { className: 'fps' });
  const status = el('div', { className: 'status' });

  // ----- editor panel -----
  const clockLabel = el('span', { className: 'clock' });
  const scrub = el('input', { type: 'range', min: 0, step: 0.01, className: 'scrub', oninput: e => api.playback.seek(+e.target.value) });
  const transport = el('div', { className: 'transport' },
    button('Play', () => api.playback.play()), button('Pause', () => api.playback.pause()), button('Resume', () => api.playback.resume()),
    button('Replay', () => api.playback.replay()), button('Skip', () => api.playback.skip()), button('Reset', () => api.playback.reset()));
  const fields = el('div', { className: 'fields' });
  const panel = el('aside', { className: 'panel' },
    el('header', {}, el('strong', { textContent: 'Intro editor' }), button('Close', () => toggleEditor(false))),
    transport, scrub, clockLabel, fields,
    el('div', { className: 'transport' }, sizeSelect, rateSelect, button('Export MP4', runExport)),
    el('div', { className: 'transport' },
      button('Export JSON', () => {
        const a = el('a', { download: 'intro-config.json', href: URL.createObjectURL(new Blob([JSON.stringify(api.config(), null, 2)], { type: 'application/json' })) });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }),
      button('Import JSON', () => importer.click()), button('Restore defaults', () => { api.replaceConfig(DEFAULT_CONFIG); buildFields(); })),
    status);
  const importer = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
    try { api.replaceConfig(JSON.parse(await importer.files[0].text())); buildFields(); say('Configuration imported.'); }
    catch (e) { say('Could not read that file: ' + e.message); }
    importer.value = '';
  } });

  function say(msg) { status.textContent = msg; }

  function field(f) {
    if (f.type === 'file') {
      const input = el('input', { type: 'file', accept: f.accept, onchange: async () => {
        const file = input.files[0]; if (!file) return;
        try { await api.loadFile(f.id, file); say(`${file.name} loaded (this session only).`); }
        catch (e) { say(`Could not load ${file.name}: ${e.message}`); }
      } });
      return el('label', {}, el('span', { textContent: f.label }), input);
    }
    const value = get(api.config(), f.path);
    let input, out = null;
    if (f.type === 'select') input = el('select', {}, ...f.options.map(([v, t]) => el('option', { value: v, textContent: t })));
    else input = el('input', { type: f.type === 'check' ? 'checkbox' : f.type });
    for (const k of ['min', 'max', 'step']) if (f[k] !== undefined) input[k] = f[k];
    if (f.type === 'check') input.checked = value; else input.value = value;
    if (f.type === 'range') out = el('output', { textContent: value });
    input[f.type === 'number' ? 'onchange' : 'oninput'] = () => {
      let v = f.type === 'check' ? input.checked : input.value;
      if (f.type === 'range' || f.type === 'number') {
        v = Number(v);
        if (!Number.isFinite(v) || input.value === '') return;
        v = Math.min(f.max, Math.max(f.min, v)); if (f.type === 'number') input.value = v;
      }
      if (out) out.textContent = v;
      api.set(f.path, v);
    };
    return el('label', {}, el('span', { textContent: f.label }), input, out);
  }
  function buildFields() {
    const open = new Set([...fields.querySelectorAll('details[open] summary')].map(s => s.textContent));
    const first = !fields.children.length;
    fields.replaceChildren(...SECTIONS.map(([name, list], i) =>
      el('details', { open: open.has(name) || (first && i === 0) }, el('summary', { textContent: name }), ...list.map(field))));
  }

  function toggleEditor(on = !editor) {
    editor = on;
    document.body.classList.toggle('editing', on);
    if (on && api.playback.state === 'playing') api.playback.pause();
    if (on && api.playback.state === 'idle') api.playback.seek(api.timeline().reveal1 + 1.5);
    if (!on && api.playback.state === 'paused') api.playback.reset();
    api.layout(on && innerWidth > 700 ? innerWidth - PANEL : innerWidth, innerHeight);
    refresh();
  }

  function refresh(info) {
    const state = api.playback.state, cfg = api.config();
    start.hidden = editor || state !== 'idle';
    after.hidden = editor || state !== 'ended' || cfg.ending.mode !== 'black';
    lobby.hidden = editor || state !== 'ended' || cfg.ending.mode !== 'menu';
    lobbyName.textContent = cfg.branding.gameTitle; lobbySub.textContent = cfg.branding.subtitle;
    skip.hidden = editor || !cfg.ending.allowSkip || (state !== 'playing' && state !== 'paused');
    document.body.classList.toggle('playing', state === 'playing');
  }
  function tick(t) {
    if (!editor) return;
    const tl = api.timeline();
    scrub.max = tl.duration; scrub.value = t;
    const shot = tl.shotAt(t);
    clockLabel.textContent = `${t.toFixed(2)} / ${tl.duration.toFixed(1)} s   shot ${shot.id}: ${shot.name}`;
  }

  addEventListener('keydown', e => {
    if (!exporter.hidden) { if (e.key === 'Escape') (api.exporting ? cancelExport : closeExport).click(); return; }
    if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    const p = api.playback, k = e.key.toLowerCase();
    if (k === ' ') { if (e.target.matches('button, summary')) return; e.preventDefault(); p.toggle(); }
    else if (k === 'escape') { if (editor) toggleEditor(false); else if (api.config().ending.allowSkip && (p.state === 'playing' || p.state === 'paused')) p.skip(); }
    else if (k === 'r') p.replay();
    else if (k === 'e') toggleEditor();
    else if (k === 'f') fps.classList.toggle('on');
  });
  // cursor and Skip appear only while the mouse is moving
  addEventListener('pointermove', () => {
    document.body.classList.add('awake'); clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.remove('awake'), 1800);
  });

  root.append(start, after, lobby, skip, panel, fps, importer, exporter);
  buildFields();
  return { refresh, tick, say, toggleEditor, fps, get editing() { return editor; } };
}
