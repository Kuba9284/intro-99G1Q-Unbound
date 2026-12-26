// CinematicTimeline: one source of truth. Shots and audio cues are derived from config.timing.
export function buildTimeline(cfg) {
  const T = cfg.timing, G = 0.2;
  const characterReveal = Math.max(0, T.characterReveal);
  const surpriseStart = Math.max(characterReveal + G, T.surpriseStart);
  const machineReveal = Math.max(surpriseStart + G, T.machineReveal);
  const sprintPrep = Math.max(machineReveal + G, T.sprintPrep);
  const sprintStart = Math.max(sprintPrep + G, T.sprintStart);
  const titleScene = Math.max(sprintStart + 0.8, T.titleScene);
  const sweepStart = Math.max(titleScene, T.lightSweepStart);
  const sweepDuration = Math.max(0.3, T.lightSweepDuration) / Math.max(0.1, cfg.lighting.sweepSpeed);
  const sweepEnd = sweepStart + sweepDuration;
  const titleHoldEnd = Math.max(sweepEnd + G, T.titleHoldEnd);
  const duration = Math.max(titleHoldEnd + 0.3, T.introDuration);
  const m = { characterReveal, surpriseStart, machineReveal, sprintPrep, sprintStart, titleScene, sweepStart, sweepDuration, sweepEnd, titleHoldEnd, duration };
  const starts = [0, characterReveal, surpriseStart, machineReveal, sprintPrep, sprintStart, titleScene, sweepEnd, titleHoldEnd];
  const names = ['Black', 'Character reveal', 'Surprise', 'Machine reveal', 'Sprint anticipation', 'Extreme sprint', 'Light sweep', 'Title hold', 'Ending'];
  const shots = starts.map((start, i) => ({ id: i + 1, name: names[i], start, end: i === 8 ? duration : starts[i + 1] }));
  const shotAt = t => { let s = shots[0]; for (const x of shots) if (t >= x.start - 1e-9) s = x; return s; };
  return { ...m, shots, shotAt };
}
