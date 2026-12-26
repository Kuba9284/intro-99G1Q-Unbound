// PlaybackController: idle -> playing <-> paused -> ended. The audio clock is master when sound is on.
import { renderSoundtrack } from './audio.js';

export function createPlayback({ getConfig, getTimeline, draw, onState }) {
  let state = 'idle', time = 0, anchor = 0, useAudio = false, raf = 0;
  let ctx = null, gain = null, source = null, buffer = null, version = 0, rendered = -1, pending = null, token = 0;

  const set = (s, info) => { state = s; onState(s, info); };
  const clock = () => useAudio ? ctx.currentTime : performance.now() / 1000;
  const stopAudio = () => { if (source) { source.onended = null; try { source.stop(); } catch {} source.disconnect(); source = null; } };
  const halt = () => { token++; cancelAnimationFrame(raf); stopAudio(); };

  /** (Re)render the soundtrack if the timing or mix changed. */
  function prepare() {
    if (rendered === version) return Promise.resolve(buffer);
    if (pending?.version === version) return pending.promise;
    const v = version;
    const promise = renderSoundtrack(getTimeline(), getConfig())
      .then(b => { if (v === version) { buffer = b; rendered = v; } return b; })
      .catch(err => { console.warn('Audio synthesis failed, playing silently:', err); return null; });
    pending = { version: v, promise };
    return promise;
  }

  async function start(from) {
    halt();
    const mine = token, cfg = getConfig();
    time = from; useAudio = false;
    set('playing');
    if (cfg.audio.enableAudio) {
      try {
        if (!ctx) { ctx = new AudioContext(); gain = ctx.createGain(); gain.connect(ctx.destination); }
        const resumed = ctx.resume();                  // inside the click, to satisfy autoplay rules
        const b = await prepare();
        await Promise.race([resumed, new Promise(r => setTimeout(r, 400))]);
        if (mine !== token) return;
        if (b && ctx.state === 'running') {
          gain.gain.value = cfg.audio.masterVolume;
          source = ctx.createBufferSource(); source.buffer = b; source.connect(gain);
          source.start(0, Math.min(from, b.duration - 0.01));
          useAudio = true;
        }
      } catch (err) { console.warn('Audio unavailable:', err); }
      if (mine !== token) return;
    }
    anchor = clock() - from;
    const tick = () => {
      if (mine !== token) return;
      const latency = useAudio ? (ctx.outputLatency || 0) : 0;
      time = Math.max(from, clock() - anchor - latency);
      const end = getTimeline().duration;
      if (time >= end) return finish(false);
      draw(time);
      raf = requestAnimationFrame(tick);
    };
    tick();
  }
  function finish(skipped) {
    halt(); time = getTimeline().duration; draw(time);
    set('ended', { skipped });
  }

  return {
    get state() { return state; },
    get time() { return time; },
    prepare,
    invalidate() { version++; },
    setVolume(v) { if (gain) gain.gain.value = v; },
    play() { return start(0); },
    replay() { return start(0); },
    pause() { if (state !== 'playing') return; halt(); set('paused'); },
    resume() { if (state === 'paused') return start(time); },
    toggle() { return state === 'playing' ? this.pause() : state === 'paused' ? this.resume() : this.play(); },
    skip() { if (state !== 'ended') finish(true); },
    reset() { halt(); time = 0; draw(0); set('idle'); },
    /** Jump to a moment and hold it there (editor scrubber). */
    seek(t) { halt(); time = Math.min(getTimeline().duration, Math.max(0, t)); draw(time); set('paused', { seek: true }); },
  };
}
