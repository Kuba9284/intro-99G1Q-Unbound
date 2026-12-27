// Screen marks for the wide run and the lettering: runner on the left, slot machine far off at the
// right (run only), lettering in the middle. u/v are fractions of a 16:9 frame (v measured from the top).
export const FOV = 30, TEXT_U = 0.5, CUBE_U = 0.9, RUNNER_U = 0.14, RUN_END_U = 0.56, FLOOR_V = 0.6625;
const T = Math.tan(FOV * Math.PI / 360), K = 2 * T * 16 / 9;

/** level camera that puts the configured character and machine on those marks */
export function wideShot(cfg) {
  const m = cfg.character.position, s = cfg.slotMachine.position;
  const sx = Math.max(s[0], m[0] + 4);
  const z = ((sx - m[0]) / K + (CUBE_U - 0.5) * s[2] - (RUNNER_U - 0.5) * m[2]) / (CUBE_U - RUNNER_U);
  const cubeDepth = z - s[2];
  const x = sx - (CUBE_U - 0.5) * K * cubeDepth;
  return { x, y: s[1] + (FLOOR_V - 0.5) * 2 * T * cubeDepth, z, cubeDepth,
    runLength: x + (RUN_END_U - 0.5) * K * (z - m[2]) - m[0],   // he turns to light well short of the machine
    frameHeight: 2 * T * cubeDepth };
}
