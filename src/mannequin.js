// CharacterController: a single seamless skinned mesh (SDF union -> surface nets -> distance-based skin weights).
import * as THREE from 'three';

// name, parent, bind position (world, metres). Character faces +Z, its left is +X.
const A = 22 * Math.PI / 180;
const arm = (side, len) => [side * (0.205 + Math.sin(A) * len), 1.43 - Math.cos(A) * len, 0];
const BONES = [
  ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 1.07, 0]], ['chest', 'spine', [0, 1.24, 0]],
  ['neck', 'chest', [0, 1.49, 0]], ['head', 'neck', [0, 1.58, 0]],
  ...[['L', 1], ['R', -1]].flatMap(([s, k]) => [
    ['shoulder' + s, 'chest', arm(k, 0)], ['elbow' + s, 'shoulder' + s, arm(k, 0.30)], ['wrist' + s, 'elbow' + s, arm(k, 0.57)],
    ['hip' + s, 'hips', [k * 0.103, 0.93, 0]], ['knee' + s, 'hip' + s, [k * 0.103, 0.51, 0]], ['ankle' + s, 'knee' + s, [k * 0.103, 0.085, 0]],
  ]),
];
const POS = Object.fromEntries(BONES.map(b => [b[0], b[2]]));
const cap = (bone, a, b, ra, rb) => ({ bone, a, b, ra, rb });
const ell = (bone, c, r) => ({ bone, c, r });
const PRIMS = [
  ell('hips', [0, 0.955, 0], [0.145, 0.105, 0.098]),
  cap('spine', [0, 1.02, 0], [0, 1.18, 0], 0.102, 0.112),
  ell('chest', [0, 1.30, 0.004], [0.168, 0.165, 0.112]),
  cap('chest', [-0.165, 1.415, -0.005], [0.165, 1.415, -0.005], 0.058, 0.058),
  cap('neck', [0, 1.45, -0.004], [0, 1.58, 0.004], 0.050, 0.046),
  ell('head', [0, 1.685, 0.008], [0.092, 0.122, 0.104]),
  ...['L', 'R'].flatMap(s => {
    const k = s === 'L' ? 1 : -1, x = k * 0.103;
    return [
      cap('shoulder' + s, POS['shoulder' + s], POS['elbow' + s], 0.057, 0.038),
      cap('elbow' + s, POS['elbow' + s], POS['wrist' + s], 0.043, 0.027),
      cap('wrist' + s, POS['wrist' + s], arm(k, 0.70), 0.033, 0.020),
      cap('hip' + s, [x, 0.91, 0], POS['knee' + s], 0.083, 0.050),
      cap('knee' + s, POS['knee' + s], POS['ankle' + s], 0.056, 0.034),
      cap('ankle' + s, [x, 0.048, -0.02], [x, 0.036, 0.15], 0.047, 0.035),
    ];
  }),
];

function sdPrim(p, x, y, z) {
  if (p.c) {
    const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
    const k0 = Math.hypot(dx / p.r[0], dy / p.r[1], dz / p.r[2]);
    const k1 = Math.hypot(dx / p.r[0] ** 2, dy / p.r[1] ** 2, dz / p.r[2] ** 2);
    return k1 < 1e-9 ? -Math.min(...p.r) : k0 * (k0 - 1) / k1;
  }
  const { a, b } = p, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (p.ra + (p.rb - p.ra) * h);
}
const K = 0.026; // smooth-union radius
function sdf(x, y, z) {
  let d = 1e9;
  for (const p of PRIMS) {
    const e = sdPrim(p, x, y, z);
    const h = Math.max(K - Math.abs(d - e), 0) / K;
    d = Math.min(d, e) - h * h * K * 0.25;
  }
  return d;
}

function surfaceNets(cell) {
  const min = [-0.56, -0.03, -0.17], max = [0.56, 1.84, 0.22];
  const n = min.map((m, i) => Math.ceil((max[i] - m) / cell) + 1);
  const [nx, ny, nz] = n;
  const val = new Float32Array(nx * ny * nz);
  for (let k = 0, i = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let x = 0; x < nx; x++, i++)
    val[i] = sdf(min[0] + x * cell, min[1] + j * cell, min[2] + k * cell);
  const at = (x, y, z) => x + nx * (y + ny * z);
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const verts = [], index = [];
  const corners = [...Array(8)].map((_, c) => [c & 1, c >> 1 & 1, c >> 2 & 1]);
  const edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const v = corners.map(c => val[at(x + c[0], y + c[1], z + c[2])]);
    let cnt = 0, sx = 0, sy = 0, sz = 0;
    for (const [a, b] of edges) if ((v[a] < 0) !== (v[b] < 0)) {
      const t = v[a] / (v[a] - v[b]);
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
      sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
      sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t; cnt++;
    }
    if (!cnt) continue;
    vid[at(x, y, z)] = verts.length / 3;
    verts.push(min[0] + (x + sx / cnt) * cell, min[1] + (y + sy / cnt) * cell, min[2] + (z + sz / cnt) * cell);
  }
  // one quad per grid edge that crosses the surface
  const step = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const a = val[at(x, y, z)] < 0;
    for (let d = 0; d < 3; d++) {
      const s = step[d];
      if (a === (val[at(x + s[0], y + s[1], z + s[2])] < 0)) continue;
      const u = step[(d + 1) % 3], w = step[(d + 2) % 3];
      const q = [[1, 1], [0, 1], [0, 0], [1, 0]].map(([i, j]) =>
        vid[at(x - u[0] * i - w[0] * j, y - u[1] * i - w[1] * j, z - u[2] * i - w[2] * j)]);
      if (q.includes(-1)) continue;
      if (a) index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      else index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  return { verts, index };
}

export function createMannequin(cfg) {
  const root = new THREE.Group();   // placement + heading
  const body = new THREE.Group();   // vertical grounding offset
  root.add(body);
  const bones = {}, list = [];
  for (const [name, parent, pos] of BONES) {
    const b = new THREE.Bone(); b.name = name; bones[name] = b; list.push(b);
    const pp = parent ? POS[parent] : [0, 0, 0];
    b.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
    b.userData.bind = b.position.clone();
    if (parent) bones[parent].add(b);
  }
  const { verts, index } = surfaceNets(0.0115);
  const nV = verts.length / 3;
  const normals = new Float32Array(nV * 3), si = new Uint16Array(nV * 4), sw = new Float32Array(nV * 4);
  const boneIndex = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
  const e = 0.003, acc = new Float64Array(BONES.length);
  for (let v = 0; v < nV; v++) {
    const x = verts[v * 3], y = verts[v * 3 + 1], z = verts[v * 3 + 2];
    const gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const gl = Math.hypot(gx, gy, gz) || 1;
    normals.set([gx / gl, gy / gl, gz / gl], v * 3);
    const d = PRIMS.map(p => sdPrim(p, x, y, z)), dmin = Math.min(...d);
    acc.fill(0);
    PRIMS.forEach((p, i) => { const b = boneIndex[p.bone]; acc[b] = Math.max(acc[b], Math.exp(-(d[i] - dmin) / 0.016)); });
    const top = [...acc.keys()].sort((a, b) => acc[b] - acc[a]).slice(0, 4);
    const sum = top.reduce((s, i) => s + acc[i], 0);
    top.forEach((b, i) => { si[v * 4 + i] = b; sw[v * 4 + i] = acc[b] / sum; });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(index);

  const skin = new THREE.MeshPhysicalMaterial({ roughness: 0.38, metalness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 1.0 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x140c04, roughness: 0.15, metalness: 0.6, emissive: 0xffa53d, emissiveIntensity: 1.4 });
  const mesh = new THREE.SkinnedMesh(geo, skin);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones.hips);
  body.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));

  // jewellery: joint rings make the pose readable; the visor shows where the head is looking
  const ring = (bone, child, radius, f = 0) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0065, 10, 48), gold);
    const dir = child.clone().normalize();
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    m.position.copy(child).multiplyScalar(f);
    bones[bone].add(m);
  };
  for (const s of ['L', 'R']) {
    ring('elbow' + s, bones['wrist' + s].userData.bind, 0.0325, 0.90);
    ring('knee' + s, bones['ankle' + s].userData.bind, 0.043, 0.88);
  }
  ring('neck', bones.head.userData.bind, 0.0535, 0.15);
  const vis = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.026, 40, 1, true, -1.05, 2.1), visor);
  vis.scale.set(0.0915, 1, 0.1045);
  vis.position.set(0, 1.70 - 1.58, 0.0095);
  bones.head.add(vis);

  const tmp = new THREE.Vector3();
  return {
    root, body, bones,
    applyConfig(c) {
      skin.color.set(c.character.color); gold.color.set(c.character.accentColor);
      root.scale.setScalar(c.character.scale);
    },
    reset() {
      for (const b of list) { b.rotation.set(0, 0, 0); b.position.copy(b.userData.bind); }
      body.position.set(0, 0, 0);
    },
    /** Lowest sole height in the character's own space, used to keep feet on the floor. */
    soleHeight() {
      root.updateMatrixWorld(true);
      let low = 1e9;
      for (const s of ['L', 'R']) for (const z of [-0.02, 0.15]) {
        tmp.set(0, -0.045, z); bones['ankle' + s].localToWorld(tmp); body.worldToLocal(tmp);
        low = Math.min(low, tmp.y - 0.04);
      }
      return low;
    },
  };
}
