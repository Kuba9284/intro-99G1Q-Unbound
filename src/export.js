// MP4 export. Frames are rendered one by one at exact timeline times, so the video is smooth however
// slow the computer is; the soundtrack is the same buffer the page plays.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeAudio, getFirstEncodableVideoCodec } from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import { renderSoundtrack } from './audio.js';

const RATE = 48000, AAC = { numberOfChannels: 2, sampleRate: RATE, bitrate: 192e3 };
const CODEC_NAMES = { avc: 'H.264', vp9: 'VP9', av1: 'AV1' };
let ownAac = false;

/** let the page repaint and take clicks; unlike setTimeout this is not throttled in background tabs */
const breathe = () => new Promise(resolve => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); resolve(); }; c.port2.postMessage(0); });

async function soundtrack(tl, cfg) {
  const rendered = await renderSoundtrack(tl, cfg);
  const ctx = new OfflineAudioContext(2, Math.round(tl.duration * RATE), RATE);
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = rendered; gain.gain.value = cfg.audio.masterVolume;
  src.connect(gain); gain.connect(ctx.destination); src.start();
  return ctx.startRendering();
}
function slice(buffer, from, length) {
  const part = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE });
  for (let c = 0; c < 2; c++) part.copyToChannel(buffer.getChannelData(c).subarray(from, from + length), c);
  return part;
}

export async function exportMp4({ canvas, renderFrame, tl, cfg, width, height, fps, signal, onProgress }) {
  if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot encode video. Use a recent Chrome, Chromium, Edge or Firefox.');
  const bitrate = Math.round(width * height * fps * 0.19);             // about 12 Mbit/s at 1080p30
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate });
  if (!codec) throw new Error(`This browser cannot encode ${width}×${height} video.`);
  // Chromium and Firefox on Linux have no AAC encoder of their own, so one is bundled
  if (cfg.audio.enableAudio && !ownAac && !(await canEncodeAudio('aac', AAC))) { registerAacEncoder(); ownAac = true; }

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  try {
    const video = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: fps });
    let audio = null, track = null;
    if (cfg.audio.enableAudio) {
      onProgress({ stage: 'sound', done: 0 });
      track = await soundtrack(tl, cfg);
      audio = new AudioBufferSource({ codec: 'aac', bitrate: AAC.bitrate });
      output.addAudioTrack(audio);
    }
    await output.start();

    const frames = Math.round(tl.duration * fps);
    let sent = 0;                                                       // audio samples written, one second ahead
    const feedAudio = async until => {
      while (track && sent < Math.min(track.length, until)) {
        const length = Math.min(RATE, track.length - sent);
        await audio.add(slice(track, sent, length)); sent += length;
      }
    };
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      await feedAudio((i / fps + 1) * RATE);
      renderFrame(i / fps);
      await video.add(i / fps, 1 / fps);                                // the canvas is captured synchronously
      onProgress({ stage: 'video', done: (i + 1) / frames, frame: i + 1, frames, codec: CODEC_NAMES[codec] });
      await breathe();
    }
    await feedAudio(Infinity);
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => {});
    throw err;
  }
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), codec: CODEC_NAMES[codec] };
}
