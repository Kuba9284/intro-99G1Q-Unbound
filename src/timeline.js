// CinematicTimeline: one source of truth. Shots, light moves and audio cues are derived from config.timing.
export function buildTimeline(cfg) {
  const T = cfg.timing, G = 0.2;
  const after = (v, prev, gap = G) => Math.max(prev + gap, v);
  const characterReveal = Math.max(0, T.characterReveal);
  const surpriseStart = after(T.surpriseStart, characterReveal);
  const machineReveal = after(T.machineReveal, surpriseStart);
  const sprintPrep = after(T.sprintPrep, machineReveal);
  const sprintStart = after(T.sprintStart, sprintPrep);
  const lightStart = after(T.firstLight, sprintStart, 0.4);
  const reveal1 = after(T.firstReveal, lightStart, 0.6);
  const exit1 = after(T.firstExit, reveal1, 1.2);
  const hasSecond = cfg.branding.subtitle.trim().length > 0;
  const second = hasSecond ? after(T.secondLight, exit1, 0.3) : null;
  const reveal2 = hasSecond ? after(T.secondReveal, second, 0.5) : null;
  const exit2 = hasSecond ? after(T.secondExit, reveal2, 1.2) : null;
  const outro = (hasSecond ? exit2 : exit1) + 0.45;
  const duration = hasSecond ? Math.max(outro + 0.3, T.introDuration) : outro + 2.1;
  const list = [
    ['Black', 0], ['Character', characterReveal], ['Surprise', surpriseStart], ['Machine', machineReveal],
    ['Sprint anticipation', sprintPrep], ['Extreme sprint', sprintStart], ['First light passes', lightStart], ['First text', reveal1],
    ...(hasSecond ? [['Second light passes', second], ['Second text', reveal2]] : []), ['Ending', outro],
  ];
  const shots = list.map(([name, start], i) => ({ id: i + 1, name, start, end: i + 1 < list.length ? list[i + 1][1] : duration }));
  const shotAt = t => { let s = shots[0]; for (const x of shots) if (t >= x.start - 1e-9) s = x; return s; };
  const span = sprintPrep - machineReveal;
  const slot = { lever: machineReveal + Math.min(0.04, span * 0.05), spin: machineReveal + Math.min(0.14, span * 0.15),
    stops: [0.56, 0.7, 0.84].map(k => machineReveal + span * k) };
  return { slot, characterReveal, surpriseStart, machineReveal, sprintPrep, sprintStart, lightStart, reveal1, exit1,
    hasSecond, second, reveal2, exit2, outro, duration, shots, shotAt };
}
