// SlotMachineActor: a procedural three-reel machine with a lever, marquee, button deck and coin tray.
// Reels, lever and lamps are pure functions of time. setModel() swaps in a real mesh instead.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getFont } from './title.js';
import { clamp, ramp, easeInOut } from './math.js';

const SYMBOLS = ['seven', 'cherry', 'bar', 'bell', 'diamond', 'lemon', 'star', 'cherry'];
const N = SYMBOLS.length, CW = 256, CH = 224, R = 0.42, REEL_W = 0.38;

/** draw text with the embedded font, so the canvas never depends on installed fonts */
function canvasText(ctx, str, cx, cy, height) {
  const shapes = getFont('bebas').generateShapes(str, 100);
  const all = shapes.map(s => s.extractPoints(8));
  const pts = all.flatMap(a => a.shape);
  const box = new THREE.Box2().setFromPoints(pts), size = box.getSize(new THREE.Vector2()), mid = box.getCenter(new THREE.Vector2());
  const k = height / size.y;
  ctx.beginPath();
  for (const { shape, holes } of all) for (const ring of [shape, ...holes]) {
    ring.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](cx + (p.x - mid.x) * k, cy - (p.y - mid.y) * k));
    ctx.closePath();
  }
  ctx.fill('evenodd');
}

const poly = (ctx, pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath(); };
const disc = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); };

/** one symbol, drawn around (0,0) in a box of roughly 180 x 170 */
const DRAW = {
  seven(c) {
    c.fillStyle = '#d0101c'; c.strokeStyle = '#c99a1e'; c.lineWidth = 9;
    poly(c, [[-66, -76], [72, -76], [72, -42], [22, 20], [4, 80], [-44, 80], [-24, 16], [30, -38], [-32, -38], [-32, -18], [-66, -18]]);
    c.fill(); c.stroke();
  },
  cherry(c) {
    c.strokeStyle = '#2f6b23'; c.lineWidth = 11; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-38, 30); c.quadraticCurveTo(-20, -40, 38, -72); c.moveTo(40, 36); c.quadraticCurveTo(46, -20, 38, -72); c.stroke();
    c.fillStyle = '#c40f22'; c.strokeStyle = '#6d0611'; c.lineWidth = 7;
    disc(c, -40, 44, 36); disc(c, 40, 50, 36);
  },
  bar(c) {
    c.fillStyle = '#15110f'; c.strokeStyle = '#c99a1e'; c.lineWidth = 8;
    c.beginPath(); c.roundRect(-88, -46, 176, 92, 18); c.fill(); c.stroke();
    c.fillStyle = '#f6ead2'; canvasText(c, 'BAR', 0, 0, 58);
  },
  bell(c) {
    c.fillStyle = '#e0a316'; c.strokeStyle = '#7a5205'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(-78, 46); c.quadraticCurveTo(-50, 26, -48, -20); c.bezierCurveTo(-44, -90, 44, -90, 48, -20);
    c.quadraticCurveTo(50, 26, 78, 46); c.closePath(); c.fill(); c.stroke();
    disc(c, 0, 66, 17);
  },
  diamond(c) {
    c.fillStyle = '#2aa9d8'; c.strokeStyle = '#0c4f74'; c.lineWidth = 7;
    poly(c, [[-48, -64], [48, -64], [86, -22], [0, 76], [-86, -22]]); c.fill(); c.stroke();
    c.lineWidth = 4; c.beginPath(); c.moveTo(-86, -22); c.lineTo(86, -22); c.moveTo(-48, -64); c.lineTo(-30, -22); c.lineTo(0, 76);
    c.lineTo(30, -22); c.lineTo(48, -64); c.stroke();
  },
  lemon(c) {
    c.fillStyle = '#f2cf1d'; c.strokeStyle = '#9a7a05'; c.lineWidth = 7;
    c.beginPath(); c.ellipse(0, 4, 76, 54, -0.3, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#3d7a26'; c.beginPath(); c.ellipse(42, -58, 30, 13, -0.5, 0, Math.PI * 2); c.fill();
  },
  star(c) {
    c.fillStyle = '#e8891b'; c.strokeStyle = '#8a4305'; c.lineWidth = 7;
    poly(c, Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 36 : 84; return [Math.cos(a) * r, Math.sin(a) * r]; }));
    c.fill(); c.stroke();
  },
};

function canvasTexture(w, h, paint) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  paint(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** the drum: symbol k sits at angle 2π(k+0.5)/N, measured from the front going up */
function reelGeometry() {
  const seg = 96, pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2;
    for (const s of [0, 1]) {
      pos.push((s - 0.5) * REEL_W, R * Math.sin(a), R * Math.cos(a));
      nor.push(0, Math.sin(a), Math.cos(a)); uv.push(s, i / seg);
    }
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function createSlotMachine() {
  const root = new THREE.Group(), placeholder = new THREE.Group(), custom = new THREE.Group();
  root.add(placeholder, custom);

  const body = new THREE.MeshPhysicalMaterial({ roughness: 0.26, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.14 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b0807, roughness: 0.55, metalness: 0.4 });
  const trim = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 1 });
  const ballMat = new THREE.MeshPhysicalMaterial({ color: 0xc4101c, roughness: 0.12, metalness: 0.2, clearcoat: 1 });
  const lamps = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0xffb648 }));
  const buttonMats = [0xff3b30, 0xffb020, 0xffb020, 0x37c8ff].map(c => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(0.75) }));

  const add = (geo, mat, x, y, z, parent = placeholder) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = !mat.isMeshBasicMaterial; parent.add(m); return m;
  };
  const box = (w, h, d, mat, x, y, z, r = 0.035, parent) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2)), mat, x, y, z, parent);
  const rod = (r, len, mat, x, y, z, axis = 'y', parent) => {
    const m = add(new THREE.CylinderGeometry(r, r, len, 20), mat, x, y, z, parent);
    if (axis === 'x') m.rotation.z = Math.PI / 2; if (axis === 'z') m.rotation.x = Math.PI / 2;
    return m;
  };

  // plinth and base cabinet
  box(1.66, 0.1, 1.14, dark, 0, 0.05, 0);
  box(1.5, 0.86, 0.95, body, 0, 0.53, 0);
  for (const x of [-0.75, 0.75]) rod(0.025, 0.86, trim, x, 0.53, 0.475);
  rod(0.018, 1.5, trim, 0, 0.11, 0.48, 'x');
  // coin tray with a few coins in it
  box(0.78, 0.2, 0.02, dark, 0, 0.34, 0.482, 0.008);
  box(0.86, 0.045, 0.2, trim, 0, 0.23, 0.55, 0.018);
  box(0.86, 0.08, 0.03, trim, 0, 0.27, 0.65, 0.012);
  [[-0.24, 0.56], [-0.13, 0.6], [-0.02, 0.55], [0.11, 0.59], [0.21, 0.54], [-0.08, 0.52]].forEach(([x, z], i) =>
    rod(0.055, 0.016, trim, x, 0.262 + (i % 3) * 0.011, z));
  const plate = canvasTexture(512, 112, c => {
    c.fillStyle = '#160b0a'; c.fillRect(0, 0, 512, 112);
    c.strokeStyle = '#d4af37'; c.lineWidth = 8; c.strokeRect(8, 8, 496, 96);
    c.fillStyle = '#e8c55a'; canvasText(c, '777', 256, 56, 60);
    for (const x of [118, 394]) { c.save(); c.translate(x, 56); c.scale(0.38, 0.38); DRAW.star(c); c.restore(); }
  });
  add(new THREE.PlaneGeometry(0.92, 0.2), new THREE.MeshBasicMaterial({ map: plate, color: 0xbbbbbb }), 0, 0.72, 0.482);
  // button deck
  box(1.56, 0.13, 0.62, body, 0, 1.0, 0.33, 0.05);
  rod(0.022, 1.56, trim, 0, 1.0, 0.645, 'x');
  [-0.48, -0.22, 0.04].forEach((x, i) => box(0.18, 0.05, 0.13, buttonMats[i + 1], x, 1.08, 0.5, 0.02));
  rod(0.1, 0.06, buttonMats[0], 0.42, 1.085, 0.48); add(new THREE.TorusGeometry(0.108, 0.014, 8, 40), trim, 0.42, 1.07, 0.48).rotation.x = Math.PI / 2;

  // reel housing: built around an opening so the drums are really inside it
  box(1.5, 0.95, 0.12, body, 0, 1.54, -0.44);                         // back
  for (const x of [-0.69, 0.69]) box(0.13, 0.95, 0.94, body, x, 1.54, 0);
  box(1.27, 0.16, 0.16, body, 0, 1.14, 0.39, 0.02); box(1.27, 0.16, 0.16, body, 0, 1.93, 0.39, 0.02);
  box(1.27, 0.06, 0.8, dark, 0, 1.09, -0.02); box(1.27, 0.06, 0.8, dark, 0, 1.98, -0.02);
  for (const x of [-0.208, 0.208]) box(0.03, 0.66, 0.06, trim, x, 1.535, 0.42, 0.008);
  for (const y of [1.225, 1.845]) rod(0.02, 1.27, trim, 0, y, 0.475, 'x');
  for (const x of [-0.625, 0.625]) rod(0.02, 0.62, trim, x, 1.535, 0.475);
  for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.04, 0.09, 12), lamps[0], s * 0.66, 1.535, 0.49).rotation.z = s * Math.PI / 2;

  const strip = canvasTexture(CW, CH * N, c => {
    SYMBOLS.forEach((name, k) => {
      const top = CH * (N - 1 - k);                                    // k = 0 at the bottom of the strip
      c.save();
      c.fillStyle = '#efe6d2'; c.fillRect(0, top, CW, CH);
      c.fillStyle = '#cdbf9f'; c.fillRect(0, top, CW, 3);
      c.translate(CW / 2, top + CH / 2); DRAW[name](c); c.restore();
    });
    const shade = c.createLinearGradient(0, 0, CW, 0);
    shade.addColorStop(0, 'rgba(60,40,10,0.35)'); shade.addColorStop(0.18, 'rgba(0,0,0,0)');
    shade.addColorStop(0.82, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(60,40,10,0.35)');
    c.fillStyle = shade; c.fillRect(0, 0, CW, CH * N);
  });
  const drum = reelGeometry();
  const reelMat = new THREE.MeshStandardMaterial({ map: strip, emissiveMap: strip, emissive: 0xffffff, emissiveIntensity: 0.34, color: 0x9a9388, roughness: 0.5 });
  const reels = [-0.416, 0, 0.416].map(x => add(drum, reelMat, x, 1.535, -0.02));

  // marquee
  const sign = canvasTexture(1024, 288, c => {
    const bg = c.createLinearGradient(0, 0, 0, 288); bg.addColorStop(0, '#4a0710'); bg.addColorStop(0.5, '#8a0f1c'); bg.addColorStop(1, '#3a050c');
    c.fillStyle = bg; c.fillRect(0, 0, 1024, 288);
    c.strokeStyle = '#d4af37'; c.lineWidth = 14; c.strokeRect(20, 20, 984, 248);
    c.fillStyle = '#2a0308'; canvasText(c, 'JACKPOT', 518, 150, 168);
    c.fillStyle = '#ffd76a'; canvasText(c, 'JACKPOT', 512, 144, 168);
  });
  const signMat = new THREE.MeshBasicMaterial({ map: sign });
  box(1.62, 0.54, 0.82, body, 0, 2.29, -0.03, 0.09);
  add(new THREE.PlaneGeometry(1.36, 0.38), signMat, 0, 2.29, 0.385);
  const crown = add(new THREE.CylinderGeometry(0.81, 0.81, 0.62, 48, 1, false, -Math.PI / 2, Math.PI), body, 0, 2.54, -0.05);
  crown.rotation.x = -Math.PI / 2; crown.scale.z = 0.3;
  const arch = add(new THREE.TorusGeometry(0.81, 0.028, 10, 64, Math.PI), trim, 0, 2.54, 0.27); arch.scale.y = 0.3;
  const bulb = new THREE.SphereGeometry(0.03, 10, 8);
  const ring = [];
  for (let i = 0; i <= 12; i++) ring.push([-0.74 + i * 1.48 / 12, 2.52], [0.74 - i * 1.48 / 12, 2.06]);
  for (let i = 1; i <= 3; i++) ring.push([-0.74, 2.06 + i * 0.115], [0.74, 2.52 - i * 0.115]);
  ring.sort((a, b) => Math.atan2(a[1] - 2.29, a[0]) - Math.atan2(b[1] - 2.29, b[0]))
    .forEach(([x, y], i) => add(bulb, lamps[i % 3], x, y, 0.4));
  for (let i = 0; i < 9; i++) { const a = Math.PI * (0.1 + i * 0.1); add(bulb, lamps[i % 3], Math.cos(a) * 0.72, 2.54 + Math.sin(a) * 0.72 * 0.3, 0.29); }

  // lever on the right-hand side
  rod(0.11, 0.14, trim, 0.82, 1.3, 0.1, 'x');
  const lever = new THREE.Group(); lever.position.set(0.9, 1.3, 0.1); placeholder.add(lever);
  rod(0.033, 0.66, trim, 0, 0.33, 0, 'y', lever);
  add(new THREE.SphereGeometry(0.115, 24, 18), ballMat, 0, 0.72, 0, lever);

  const warm = new THREE.Color(0xffb648), hot = new THREE.Color(0xfff0c0);

  return {
    root, materials: [body, dark, trim, ballMat],
    applyConfig(c) {
      root.position.fromArray(c.slotMachine.position); root.scale.fromArray(c.slotMachine.scale);
      root.rotation.y = -0.22;                                         // turned a little toward the player
      body.color.set(c.slotMachine.color); trim.color.set(c.slotMachine.trimColor);
    },
    /** lever pull, reel spin and lamp chase for time t; timings come from the timeline */
    update(t, tl) {
      const s = tl.slot;
      const pull = t < s.lever ? 0 : Math.sin(Math.PI * clamp((t - s.lever) / 0.42));
      lever.rotation.x = 0.12 + 1.15 * easeInOut(pull);
      reels.forEach((reel, i) => {
        const angle = k => Math.PI * 2 * (k + 0.5) / N;
        const idle = angle([2, 4, 6][i]), turns = 3 + i;
        const u = clamp((t - s.spin) / (s.stops[i] - s.spin));
        // fast spin that decelerates into the 7, overshooting a touch before it settles
        const e = u < 0.9 ? 1.012 * (1 - (1 - u / 0.9) ** 1.8) : 1.012 - 0.012 * easeInOut((u - 0.9) / 0.1);
        reel.rotation.x = idle + (angle(0) + Math.PI * 2 * turns - idle) * e;
      });
      const won = ramp(s.stops[2], s.stops[2] + 0.05, t);
      lamps.forEach((m, i) => {
        const chase = Math.floor(t * (won ? 11 : 5)) % 3 === i ? 1 : 0;
        m.color.copy(warm).lerp(hot, chase * won).multiplyScalar(0.28 + 0.72 * chase + 0.35 * won);
      });
      signMat.color.setScalar(0.85 + 0.25 * won * (Math.floor(t * 9) % 2));
    },
    setModel(obj) {
      custom.clear();
      placeholder.visible = !obj;
      root.rotation.y = obj ? 0 : -0.22;
      if (!obj) return;
      const bounds = new THREE.Box3().setFromObject(obj), size = bounds.getSize(new THREE.Vector3()), mid = bounds.getCenter(new THREE.Vector3());
      const f = 2.4 / Math.max(size.x, size.y, size.z, 1e-6);
      const wrap = new THREE.Group();
      wrap.scale.setScalar(f); wrap.position.set(-mid.x * f, -bounds.min.y * f, -mid.z * f);
      obj.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } if (o.isLight) o.visible = false; });
      wrap.add(obj); custom.add(wrap);
    },
  };
}
