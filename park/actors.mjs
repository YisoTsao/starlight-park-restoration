/* 修復師、橘貓星星、遊客（程序化佔位模型）。修復師身高 1.68 m、約 5.5 頭身 */
const THREE = globalThis.THREE;

function m(color, opts = {}) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6 }, opts)); }
function part(geo, mat, x, y, z, parent) {
  const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
}
function limb(r, len, mat) {
  // 以頂端為轉軸的肢體
  const g = new THREE.Group();
  const c = new THREE.Mesh(new THREE.CapsuleGeometry(r, len - 2 * r, 4, 8), mat);
  c.position.y = -len / 2; c.castShadow = true; g.add(c);
  return g;
}

export function makeRestorer() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const skin = m(0xe8b998), shirt = m(0xf3e6cf), overall = m(0x1f6f6a, { roughness: 0.7 });
  const cap = m(0xd2a02b, { roughness: 0.55 }), hair = m(0x3b2a22, { roughness: 0.8 }), shoe = m(0x3a2b24);
  const bagMat = m(0x8a4a2f, { roughness: 0.6 }), brass = m(0xd6a45e, { roughness: 0.35, metalness: 0.7 });
  // 腿（吊帶褲）
  const legL = limb(0.075, 0.8, overall), legR = limb(0.075, 0.8, overall);
  legL.position.set(-0.1, 0.84, 0); legR.position.set(0.1, 0.84, 0);
  body.add(legL, legR);
  [legL, legR].forEach((l) => { const s = part(new THREE.BoxGeometry(0.11, 0.07, 0.22), shoe, 0, -0.79, -0.04, l); s.castShadow = true; });
  // 軀幹
  const hips = part(new THREE.CapsuleGeometry(0.17, 0.12, 4, 10), overall, 0, 0.92, 0, body); hips.scale.set(1, 1, 0.7);
  const chest = part(new THREE.CapsuleGeometry(0.17, 0.18, 4, 10), shirt, 0, 1.22, 0, body); chest.scale.set(1.05, 1, 0.68);
  part(new THREE.BoxGeometry(0.26, 0.22, 0.04), overall, 0, 1.15, -0.12, body); // 胸兜
  [-0.09, 0.09].forEach((x) => part(new THREE.BoxGeometry(0.04, 0.3, 0.03), overall, x, 1.3, -0.11, body));
  [-0.09, 0.09].forEach((x) => part(new THREE.SphereGeometry(0.018, 8, 6), brass, x, 1.22, -0.135, body));
  // 手臂（捲袖：上臂米白、前臂膚色）
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.22, 1.36, 0); armR.position.set(0.22, 1.36, 0);
  [armL, armR].forEach((a) => {
    const up = limb(0.055, 0.3, shirt); a.add(up);
    const fore = limb(0.045, 0.28, skin); fore.position.y = -0.28; up.add(fore);
    part(new THREE.SphereGeometry(0.05, 8, 6), skin, 0, -0.29, 0, fore);
    a.userData.fore = fore;
  });
  body.add(armL, armR);
  // 頭（頭高約 0.3）
  const head = new THREE.Group(); head.position.set(0, 1.5, 0); body.add(head);
  part(new THREE.SphereGeometry(0.115, 16, 12), skin, 0, 0.03, 0, head).scale.set(1, 1.1, 1);
  part(new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), cap, 0, 0.07, 0.01, head);
  const brim = part(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16, 1, false, Math.PI * 0.5, Math.PI), cap, 0, 0.075, -0.06, head);
  brim.rotation.y = Math.PI; brim.scale.set(1, 1, 1.2);
  const tail = part(new THREE.CapsuleGeometry(0.035, 0.14, 4, 8), hair, 0, -0.07, 0.11, head); tail.rotation.x = 0.35; // 低馬尾
  part(new THREE.SphereGeometry(0.02, 6, 4), hair, 0, -0.0, 0.12, head);
  [-0.04, 0.04].forEach((x) => part(new THREE.SphereGeometry(0.012, 6, 4), m(0x222222), x, 0.04, -0.105, head));
  // 工具包（紅棕，掛右髖，延遲擺動）
  const bag = new THREE.Group(); bag.position.set(0.21, 0.92, 0.04); body.add(bag);
  part(new THREE.BoxGeometry(0.1, 0.18, 0.2), bagMat, 0, -0.08, 0, bag);
  part(new THREE.BoxGeometry(0.02, 0.06, 0.02), brass, 0.02, 0.02, -0.06, bag);
  root.userData.rig = { body, legL, legR, armL, armR, head, bag, phase: 0, bagSwing: 0, crouch: 0 };
  return root;
}

/* 每幀更新步行動畫：speed 公尺/秒 */
export function animateRestorer(root, dt, speed, lookYaw) {
  const r = root.userData.rig;
  const k = Math.min(1, speed / 2.3);
  r.phase += dt * (speed > 0.05 ? 2.2 + speed * 1.35 : 0) * Math.PI;
  const sw = Math.sin(r.phase) * 0.55 * k;
  r.legL.rotation.x = sw; r.legR.rotation.x = -sw;
  r.armL.rotation.x = -sw * 0.8; r.armR.rotation.x = sw * 0.6;
  r.body.position.y = Math.abs(Math.cos(r.phase)) * 0.035 * k - r.crouch * 0.35;
  r.legL.rotation.x -= r.crouch * 1.2; r.legR.rotation.x -= r.crouch * 1.2;
  // 工具包延遲：彈簧
  const target = -sw * 0.35;
  r.bagSwing += (target - r.bagSwing) * Math.min(1, dt * 6);
  r.bag.rotation.x = r.bagSwing;
  // 頭先望向可疑物件
  const ly = lookYaw == null ? 0 : Math.max(-1.0, Math.min(1.0, lookYaw));
  r.head.rotation.y += (ly - r.head.rotation.y) * Math.min(1, dt * 5);
}

export function makeCat() {
  const root = new THREE.Group();
  const fur = m(0xe0893a, { roughness: 0.8 }), light = m(0xf4d3a4, { roughness: 0.8 });
  const body = part(new THREE.CapsuleGeometry(0.09, 0.22, 4, 8), fur, 0, 0.2, 0, root); body.rotation.x = Math.PI / 2;
  const head = new THREE.Group(); head.position.set(0, 0.29, -0.2); root.add(head);
  part(new THREE.SphereGeometry(0.085, 12, 10), fur, 0, 0, 0, head);
  part(new THREE.SphereGeometry(0.045, 8, 6), light, 0, -0.02, -0.06, head);
  [-0.05, 0.05].forEach((x) => { const e = part(new THREE.ConeGeometry(0.03, 0.06, 4), fur, x, 0.08, 0, head); e.rotation.z = x > 0 ? -0.2 : 0.2; });
  const legs = [];
  [[-0.05, -0.1], [0.05, -0.1], [-0.05, 0.1], [0.05, 0.1]].forEach(([x, z]) => {
    const l = part(new THREE.CylinderGeometry(0.022, 0.02, 0.16, 6), fur, x, 0.08, z, root); legs.push(l);
  });
  const tail = new THREE.Group(); tail.position.set(0, 0.24, 0.17); root.add(tail);
  const t = part(new THREE.CapsuleGeometry(0.02, 0.22, 4, 6), fur, 0, 0.11, 0.03, tail); t.rotation.x = 0.4;
  root.userData.rig = { legs, tail, head, phase: 0 };
  return root;
}
export function animateCat(root, dt, speed, time) {
  const r = root.userData.rig;
  r.phase += dt * speed * 9;
  r.legs.forEach((l, i) => { l.rotation.x = Math.sin(r.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.6 * Math.min(1, speed); });
  r.tail.rotation.z = Math.sin(time * 2.1) * 0.35;
}

/* 遊客：三種輪廓（大人、戴帽大人、小孩），衣服換色 */
const SHIRTS = [0xc9a66b, 0x7d93b5, 0xb57d7d, 0x8fb58a, 0xd8c7a0, 0x9a7fb0];
export function makeVisitor(i) {
  const root = new THREE.Group();
  const kind = i % 3;
  const s = kind === 2 ? 0.7 : 1;
  const cloth = m(SHIRTS[i % SHIRTS.length]), pants = m(0x3f4652), skin = m([0xe8b998, 0xc99572, 0x8d5e3c][i % 3]);
  const g = new THREE.Group(); g.scale.setScalar(s); root.add(g);
  const legL = limb(0.07, 0.78, pants), legR = limb(0.07, 0.78, pants);
  legL.position.set(-0.09, 0.8, 0); legR.position.set(0.09, 0.8, 0); g.add(legL, legR);
  part(new THREE.CapsuleGeometry(0.17, 0.32, 4, 8), cloth, 0, 1.12, 0, g).scale.z = 0.7;
  part(new THREE.SphereGeometry(0.11, 10, 8), skin, 0, 1.52, 0, g);
  if (kind === 1) part(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 12), m(0x5a4636), 0, 1.6, 0, g);
  root.userData.rig = { legL, legR, phase: Math.random() * 6 };
  return root;
}
export function animateVisitor(root, dt, speed) {
  const r = root.userData.rig;
  r.phase += dt * speed * 4.2;
  const sw = Math.sin(r.phase) * 0.5 * Math.min(1, speed / 1.5);
  r.legL.rotation.x = sw; r.legR.rotation.x = -sw;
}
