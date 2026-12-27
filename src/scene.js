// IntroScene: one THREE.Scene holding the stage AND the (distant, unlit) title from frame zero.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createMannequin } from './mannequin.js';
import { createSlotMachine } from './slotMachine.js';
import { createTitle, VIEW_H, VIEW_W } from './title.js';
import { TEXT_U, CUBE_U, wideShot } from './layout.js';
import { lightShow } from './lightshow.js';
import { ramp, pulse } from './math.js';

export function createIntroScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const stage = new THREE.Group(); scene.add(stage);
  const man = createMannequin(), machine = createSlotMachine();
  const title = createTitle();          // built at load; sits in the dark until light reaches it
  scene.add(title.root);
  stage.add(man.root, machine.root);

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.78, metalness: 0.08 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.z = -6; floor.receiveShadow = true;
  stage.add(floor);
  // let the floor dissolve into black instead of ending in a horizon line
  floorMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - smoothstep(5.0, 17.0, length(vW.xz - vec2(1.0, -1.0)));\n#include <opaque_fragment>');
  };

  // reflections for stage materials only. There is deliberately NO scene.environment:
  // it would light the title and break the "invisible until lit" rule.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  // Every stage light has a finite range so that none of them can reach the title at z = -60.
  const lights = [];
  const spot = (color, intensity, pos, aim, { angle = 0.5, shadow = false, group = 'man' } = {}) => {
    const l = new THREE.SpotLight(color, intensity, 24, angle, 0.65, 1.6);
    l.position.fromArray(pos); l.target.position.fromArray(aim);
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.02; }
    stage.add(l, l.target); lights.push({ l, base: intensity, group, rel: new THREE.Vector3(...pos), relAim: new THREE.Vector3(...aim) });
    return l;
  };
  // positions for 'man' lights are relative to the character, for 'slot' lights relative to the machine
  spot(0xfff1dc, 42, [1.8, 4.2, 3.4], [0, 0.9, 0], { shadow: true });
  const rimA = spot(0xffae4d, 85, [-2.6, 2.8, -3.0], [0, 1.2, 0]);
  spot(0x5a78b0, 28, [3.5, 1.6, 2.0], [0, 1.0, 0]);
  spot(0xffe2b0, 90, [-0.6, 5.2, 1.6], [0, 0.7, 0], { shadow: true, group: 'slot', angle: 0.42 });
  const rimB = spot(0xffae4d, 70, [3.0, 2.6, -2.8], [0, 0.9, 0], { group: 'slot' });
  const rimC = spot(0xffae4d, 45, [-3.2, 1.4, -1.4], [0, 0.9, 0], { group: 'slot' });
  spot(0x46608f, 30, [-1.5, 1.2, 3.6], [0, 0.8, 0], { group: 'slot' });

  const envMats = () => [stage, machine.root].forEach(group => group.traverse(o => {
    for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial && m.envMap !== env) { m.envMap = env; m.needsUpdate = true; }
  }));

  // Behind the lettering shots the machine stays at the far right. Its lamps sit on its far side and
  // are short-ranged, so none of them can reach the letters.
  const cubeX = (CUBE_U - TEXT_U) * VIEW_W, cubeSet = new THREE.Group();
  title.root.add(cubeSet);
  const cubeLamps = [[0xffd9a0, 9, 3.8, 1.6, 2.4, 2.0], [0xffae4d, 12, 3.4, 2.1, 1.8, -1.2], [0xffe2b0, 6, 3.0, 0.3, 3.1, 0.6]]
    .map(([color, base, range, dx, y, z]) => {
      const l = new THREE.PointLight(color, 0, range, 1.4); l.position.set(cubeX + dx, y, z); cubeSet.add(l); return { l, base };
    });

  /** move the one machine between the stage and the lettering set */
  function placeMachine(lettering, cfg, level) {
    const s = cfg.slotMachine;
    (lettering ? title.root : stage).add(machine.root);
    if (lettering) {
      const k = VIEW_H / wideShot(cfg).frameHeight;            // same size on screen as in the wide shot
      machine.root.position.set(cubeX, -0.14, 0);
      machine.root.scale.fromArray(s.scale).multiplyScalar(k);
      machine.root.traverse(o => { if (o.isMesh && o.material.envMap) o.material.envMapIntensity = 0.55 * level * cfg.lighting.stageIntensity; });
    } else {
      machine.root.position.fromArray(s.position); machine.root.scale.fromArray(s.scale);
    }
    machine.setGlow(lettering ? 0.6 * level : 1);
  }
  envMats();

  return {
    scene, stage, man, machine, floor, title,
    refreshEnv: envMats,
    applyConfig(c) {
      man.applyConfig(c); machine.applyConfig(c); title.build(c); title.applyConfig(c);
      for (const r of [rimA, rimB, rimC]) r.color.set(c.lighting.rimColor);
    },
    /** light levels for time t */
    update(t, tl, cfg) {
      const on = ramp(tl.characterReveal, tl.characterReveal + 0.35, t);
      const off = t < tl.lightStart ? 1 : 0;
      const I = cfg.lighting.stageIntensity * off;
      const m = cfg.character.position, s = cfg.slotMachine.position;
      const accent = 1 + 0.5 * pulse(t, tl.surpriseStart + 0.45, 0.04, 0.2) + 0.55 * pulse(t, tl.machineReveal + 0.5, 0.05, 0.35);
      for (const { l, base, group, rel, relAim } of lights) {
        const o = group === 'man' ? m : s;
        l.position.set(rel.x + o[0], rel.y + o[1], rel.z + o[2]);
        l.target.position.set(relAim.x + o[0], relAim.y + o[1], relAim.z + o[2]);
        l.intensity = base * I * on * (group === 'slot' ? accent : 1) * (group === 'slot' && t < tl.machineReveal ? 0.45 : 1);
      }
      for (const mat of [...machine.materials, floorMat]) mat.envMapIntensity = 0.22 * I * on;
      floorMat.envMapIntensity = 0.015 * I * on;
      stage.traverse(o => { if (o.isMesh && o.material.envMap && o.material !== floorMat) o.material.envMapIntensity = 0.3 * I * on; });
      stage.visible = on > 0 && off > 0;
      // lamps outside their shots are switched off entirely (cheaper shaders, same picture)
      title.rig.visible = t >= tl.lightStart;
      const show = lightShow(t, tl, cfg, title.widths());
      title.update(t, cfg, show);
      // the passing light brightens the machine as it gets close
      const near = show.streak > 0 ? Math.exp(-(((show.u - CUBE_U) / 0.2) ** 2)) * Math.min(1, show.streak) : 0;
      const level = 0.55 + 0.6 * near;
      placeMachine(!off, cfg, level);
      cubeSet.visible = !off;
      for (const { l, base } of cubeLamps) l.intensity = base * level * cfg.lighting.stageIntensity;
      return show;
    },
  };
}
