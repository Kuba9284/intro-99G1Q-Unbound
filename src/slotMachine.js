// SlotMachineActor: placeholder cube. setModel() swaps in a real mesh, auto-fitted to the same footprint.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export function createSlotMachine() {
  const root = new THREE.Group(), placeholder = new THREE.Group(), custom = new THREE.Group();
  root.add(placeholder, custom);
  const S = 1.5;
  const bodyMat = new THREE.MeshPhysicalMaterial({ roughness: 0.2, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.12 });
  const trim = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 1 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffa53d });
  const cube = new THREE.Mesh(new RoundedBoxGeometry(S, S, S, 5, 0.07), bodyMat);
  cube.position.y = S / 2 + 0.12; cube.castShadow = cube.receiveShadow = true;
  placeholder.add(cube);
  // gold rails along all twelve edges
  const h = S / 2 - 0.02;
  for (let axis = 0; axis < 3; axis++) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, S - 0.16, 12), trim);
    const p = [0, 0, 0]; p[(axis + 1) % 3] = a * h; p[(axis + 2) % 3] = b * h;
    rail.position.set(p[0], p[1] + cube.position.y, p[2]);
    if (axis === 0) rail.rotation.z = Math.PI / 2; if (axis === 2) rail.rotation.x = Math.PI / 2;
    placeholder.add(rail);
  }
  // inlaid ring on each visible face hints at the future reels
  for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const g = new THREE.Group(); g.rotation.y = ry; g.position.y = cube.position.y;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.014, 10, 72), trim);
    ring.position.z = S / 2 + 0.004; g.add(ring); placeholder.add(g);
  }
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.12, 72), bodyMat);
  plinth.position.y = 0.06; plinth.receiveShadow = true;
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.19, 0.012, 8, 120), glow);
  halo.rotation.x = Math.PI / 2; halo.position.y = 0.12;
  root.add(plinth, halo);

  return {
    root, materials: [bodyMat, trim],
    /** brightness of the unlit base ring */
    setGlow(level) { glow.color.setHex(0xffa53d).multiplyScalar(level); },
    applyConfig(c) {
      root.position.fromArray(c.slotMachine.position); root.scale.fromArray(c.slotMachine.scale);
      bodyMat.color.set(c.slotMachine.color); trim.color.set(c.slotMachine.trimColor);
    },
    setModel(obj) {
      custom.clear();
      placeholder.visible = !obj;
      if (!obj) return;
      const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const f = 2.0 / Math.max(size.x, size.y, size.z, 1e-6);
      const wrap = new THREE.Group();
      wrap.scale.setScalar(f); wrap.position.set(-mid.x * f, -box.min.y * f + 0.12, -mid.z * f);
      obj.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } if (o.isLight) o.visible = false; });
      wrap.add(obj); custom.add(wrap);
    },
  };
}
