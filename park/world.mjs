/* 星光樂園修復社 V5 — 本園空園場景（程序化 P0 佔位模型，公尺單位）
 * 美術與碰撞分離：碰撞資料在 layout.js，這裡只負責看得見的東西。
 * userData.occluder：會遮住鏡頭的屋頂／建物（鏡頭縮臂）；userData.foliage：樹葉（短暫淡出）。
 * userData.interact：點擊後走到該互動點的工作位。 */
const THREE = globalThis.THREE;
const L = globalThis.ParkLayout;

export const COLORS = {
  enamel: 0x102d31, ticket: 0xf7e8c9, vermilion: 0x982f23, brass: 0xd6a45e,
  cream: 0xf3e6c8, berry: 0xb86a7f, berryFaded: 0xc98f9c, mint: 0x7fb7a0,
  grass: 0x6f8a5a, grassDark: 0x58704a, brick: 0xb98a6e, brickDark: 0x9b6f58,
  hedge: 0x3f6447, wood: 0x8a6a4a, stone: 0xb8b0a0, dark: 0x1b2a2e
};

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!opts.unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.55, metalness: 0 }, opts));
  delete m.unique;
  if (!opts.unique) matCache.set(key, m);
  return m;
}
function brassMat() { return mat(COLORS.brass, { roughness: 0.32, metalness: 0.75 }); }

function mesh(geo, material, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function box(w, h, d, material, x, y, z, parent) { return mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent); }
function cyl(rt, rb, h, material, x, y, z, parent, seg = 16) { return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z, parent); }

/* 文字貼圖（純文字標牌，無圖示） */
export function textTexture(lines, opts = {}) {
  const w = opts.w || 512, h = opts.h || 256;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = opts.bg || "#f7e8c9"; g.fillRect(0, 0, w, h);
  if (opts.border !== false) { g.strokeStyle = opts.fg || "#102d31"; g.lineWidth = Math.max(6, w * 0.02); g.strokeRect(10, 10, w - 20, h - 20); }
  g.fillStyle = opts.fg || "#102d31";
  g.textAlign = "center"; g.textBaseline = "middle";
  const n = lines.length;
  lines.forEach((ln, i) => {
    const size = (i === 0 ? opts.size || 72 : (opts.size2 || 44));
    g.font = `700 ${size}px "PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif`;
    g.fillText(ln, w / 2, h * (i + 1) / (n + 1));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function sign(lines, w, h, x, y, z, rotY, parent, opts = {}) {
  const tex = textTexture(lines, Object.assign({ w: 512, h: Math.round(512 * h / w) }, opts));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
  m.position.set(x, y, z); m.rotation.y = rotY || 0;
  parent.add(m);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(COLORS.enamel));
  back.rotation.y = Math.PI; back.position.z = -0.005; m.add(back);
  return m;
}

/* 地面與鋪面 */
function buildGround(root) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), mat(COLORS.grass, { roughness: 0.95 }));
  g.rotation.x = -Math.PI / 2; g.receiveShadow = true; g.userData.ground = true;
  root.add(g);
  const brick = mat(COLORS.brick, { roughness: 0.85 });
  const paths = new THREE.Group(); root.add(paths);
  function strip(x0, z0, x1, z1, w) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, len), brick);
    p.rotation.order = "YXZ";
    p.rotation.set(-Math.PI / 2, Math.atan2(-dx, -dz), 0);
    p.position.set((x0 + x1) / 2, 0.012, (z0 + z1) / 2);
    p.receiveShadow = true; p.userData.ground = true;
    paths.add(p);
  }
  function disc(x, z, r) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(r, 48), brick);
    p.rotation.x = -Math.PI / 2; p.position.set(x, 0.011, z); p.receiveShadow = true; p.userData.ground = true;
    paths.add(p);
  }
  strip(0, 23, 0, 6, 3.2);           // 大門主路（園外延伸一段）
  disc(0, -1, 7.5);                  // 木馬廣場
  disc(0, 16.4, 3.6);                // 入口廣場
  strip(14.5, 15.3, 1.2, 15.3, 2.2); // 維修側門小路
  strip(-7, -1, -11, -1, 3.2);       // 走廊
  disc(-16, -1, 5.5);                // 咖啡杯廣場
  strip(-12.5, 3.5, -12.5, 13.4, 2.4); // 回程小路
  strip(-12.5, 13.4, -1.6, 13.4, 2.4);
  // 磚縫：細線網格，只在近處看得出來
  return paths;
}

/* 柵欄與樹籬 */
function buildFences(root, dyn) {
  const fenceMat = mat(COLORS.enamel, { roughness: 0.45, metalness: 0.3 });
  const hedgeMat = mat(COLORS.hedge, { roughness: 0.9 });
  L.SEGMENTS.forEach((s) => {
    const [x0, z0, x1, z1, id] = s;
    if (id) return;
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    const isHedge = Math.abs(x0 - x1) < 0.01 && Math.abs(x0 + 9) < 0.01 || (z0 === -9 && z1 === -9);
    const grp = new THREE.Group();
    grp.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); grp.rotation.y = ang;
    root.add(grp);
    if (isHedge) {
      box(0.7, 1.25, len, hedgeMat, 0, 0.62, 0, grp);
    } else {
      box(0.06, 0.06, len, fenceMat, 0, 1.05, 0, grp);
      box(0.06, 0.06, len, fenceMat, 0, 0.45, 0, grp);
      const n = Math.max(2, Math.round(len / 0.5));
      const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 1.1, 0.035), fenceMat, n);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { m4.makeTranslation(0, 0.6, -len / 2 + (i + 0.5) * len / n); bars.setMatrixAt(i, m4); }
      bars.castShadow = true; grp.add(bars);
    }
  });
  // 北側封閉分區的上鎖鐵門與告示
  [[-12, "封閉分區", "火車與鬼屋"], [6, "封閉分區", "飛椅與摩天輪"]].forEach(([x, a, b]) => {
    box(2.4, 1.9, 0.08, fenceMat, x, 0.95, -9, root);
    sign([a, b], 1.4, 0.7, x, 1.6, -8.9, 0, root, { size: 64, size2: 48 });
  });
  // 回程捷徑柵門
  const gate = new THREE.Group(); gate.position.set(-9, 0, 12.4); root.add(gate);
  const leaf = new THREE.Group(); gate.add(leaf);
  box(0.08, 1.15, 2.0, mat(COLORS.wood), 0, 0.62, 1.0, leaf);
  box(0.1, 0.12, 2.0, mat(COLORS.wood), 0, 1.1, 1.0, leaf);
  box(0.14, 0.1, 0.25, brassMat(), -0.12, 0.85, 1.85, leaf); // 門閂在西側
  leaf.userData.interact = "shortcut";
  leaf.traverse((o) => { o.userData.interact = "shortcut"; });
  dyn.shortcutLeaf = leaf;
}

/* 大門、拱門、售票亭、檢票機、開園桿 */
function buildEntrance(root, dyn) {
  const enamel = mat(COLORS.enamel, { roughness: 0.42, metalness: 0.2 });
  // 拱門：淨高 3.8
  [-2.25, 2.25].forEach((x) => { cyl(0.3, 0.34, 4.4, enamel, x, 2.2, 20, root); cyl(0.36, 0.36, 0.2, brassMat(), x, 4.45, 20, root); });
  const arch = box(5.0, 0.5, 0.5, enamel, 0, 4.05, 20, root); arch.userData.occluder = true;
  const top = sign(["星光樂園"], 3.4, 0.7, 0, 4.75, 20.26, 0, root, { size: 120, bg: "#102d31", fg: "#d6a45e" });
  top.rotation.y = Math.PI; top.position.z = 19.74;
  const top2 = sign(["星光樂園"], 3.4, 0.7, 0, 4.75, 20.26, 0, root, { size: 120, bg: "#102d31", fg: "#d6a45e" });
  top2.userData.occluder = true;
  // 兩扇門
  const leaves = [];
  [-1, 1].forEach((side) => {
    const pivot = new THREE.Group(); pivot.position.set(side * 1.8, 0, 20); root.add(pivot);
    const lf = new THREE.Group(); pivot.add(lf);
    box(1.78, 0.08, 0.06, enamel, -side * 0.89, 2.1, 0, lf);
    box(1.78, 0.08, 0.06, enamel, -side * 0.89, 0.25, 0, lf);
    for (let i = 0; i < 9; i++) box(0.04, 1.95, 0.04, enamel, -side * (0.1 + i * 0.2), 1.15, 0, lf);
    leaves.push(pivot);
  });
  dyn.gateLeaves = leaves;
  // 「試營運」翻牌（可開門時翻出來）
  const trial = sign(["試營運"], 1.3, 0.5, 0, 2.6, 19.85, Math.PI, root, { size: 110, bg: "#982f23", fg: "#f7e8c9" });
  trial.visible = false; dyn.trialSign = trial;
  const closed = sign(["暫停營業"], 1.3, 0.5, 0, 2.6, 19.85, Math.PI, root, { size: 96 });
  dyn.closedSign = closed;

  // 售票亭
  const booth = new THREE.Group(); root.add(booth);
  const b = L.SPOTS.booth, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const bw = b.x1 - b.x0, bd = b.z1 - b.z0;
  box(bw, 2.6, bd, mat(COLORS.cream), cx, 1.3, cz, booth);
  box(bw + 0.1, 0.25, bd + 0.1, mat(COLORS.vermilion), cx, 2.72, cz, booth);
  const roof = mesh(new THREE.ConeGeometry(Math.max(bw, bd) * 0.82, 1.3, 4), mat(COLORS.enamel, { roughness: 0.5 }), cx, 3.5, cz, booth);
  roof.rotation.y = Math.PI / 4; roof.userData.occluder = true;
  booth.children.forEach((c) => { c.userData.occluder = true; });
  // 落閘的售票窗（面東）
  box(0.05, 0.9, 1.4, mat(COLORS.brass, { roughness: 0.4, metalness: 0.6 }), b.x1 + 0.02, 1.45, cz, booth);
  for (let i = 0; i < 6; i++) box(0.06, 0.04, 1.38, enamel, b.x1 + 0.05, 1.05 + i * 0.15, cz, booth);
  const tag = sign(["售票", "暫停"], 0.5, 0.36, b.x1 + 0.08, 2.15, cz, Math.PI / 2, booth, { size: 90, size2: 70 });
  dyn.boothTag = tag;

  // 檢票機
  const tm = new THREE.Group(); tm.position.set(2.6, 0, 17.2); root.add(tm);
  box(0.55, 1.05, 0.55, mat(COLORS.vermilion, { roughness: 0.45 }), 0, 0.52, 0, tm);
  box(0.6, 0.18, 0.6, brassMat(), 0, 1.12, 0, tm);
  box(0.04, 0.05, 0.3, mat(COLORS.dark), -0.29, 0.95, 0, tm);        // 票槽
  const jam = box(0.1, 0.08, 0.26, mat(0x8f8576, { roughness: 1 }), -0.3, 0.95, 0, tm); // 卡住的舊票
  const coreSlot = box(0.03, 0.16, 0.16, mat(COLORS.dark), -0.28, 0.65, 0, tm);
  const core = cyl(0.07, 0.07, 0.14, mat(COLORS.ticket), -0.34, 0.65, 0, tm); core.rotation.z = Math.PI / 2; core.visible = false;
  const ticket = box(0.012, 0.18, 0.09, mat(COLORS.ticket), -0.33, 1.0, 0, tm); ticket.visible = false;
  const meter = cyl(0.1, 0.1, 0.03, mat(COLORS.ticket), -0.28, 0.35, 0, tm); meter.rotation.z = Math.PI / 2;
  const needle = box(0.012, 0.08, 0.012, mat(COLORS.vermilion), -0.3, 0.37, 0, tm);
  tm.traverse((o) => { o.userData.interact = "ticket"; });
  dyn.ticketParts = { jam, core, ticket, needle };
  coreSlot.castShadow = false;

  // 開園桿
  const lv = new THREE.Group(); lv.position.set(-2.6, 0, 16.6); root.add(lv);
  cyl(0.12, 0.16, 1.0, enamel, 0, 0.5, 0, lv);
  box(0.3, 0.3, 0.3, brassMat(), 0, 1.05, 0, lv);
  const arm = new THREE.Group(); arm.position.set(0.16, 1.05, 0); lv.add(arm);
  box(0.05, 0.6, 0.05, brassMat(), 0, 0.3, 0, arm);
  const knob = mesh(new THREE.SphereGeometry(0.07, 12, 8), mat(COLORS.vermilion), 0, 0.62, 0, arm);
  arm.rotation.z = 0.5;
  lv.traverse((o) => { o.userData.interact = "lever"; });
  dyn.leverArm = arm;
  sign(["開園桿"], 0.5, 0.2, 0.17, 0.75, 0, Math.PI / 2, lv, { size: 90 });
  knob.castShadow = true;

  // 維修側門（東側，進來後關上）
  const sd = new THREE.Group(); sd.position.set(14, 0, 15.3); root.add(sd);
  box(0.12, 2.2, 1.6, mat(COLORS.wood), 0.02, 1.1, 0, sd);
  sign(["維修側門"], 0.8, 0.3, -0.06, 2.4, 0, -Math.PI / 2, sd, { size: 90 });
}

/* 旋轉木馬：底座直徑 8 m。rotor 繞垂直軸，升降桿只在局部 y 移動 */
function buildHorse(color, saddle) {
  const h = new THREE.Group();
  const body = mat(color, { roughness: 0.38 });
  const b = mesh(new THREE.SphereGeometry(0.32, 16, 12), body, 0, 0, 0, h); b.scale.set(0.75, 0.8, 1.6);
  const neck = mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.5, 10), body, 0, 0.3, -0.38, h); neck.rotation.x = -0.6;
  const head = mesh(new THREE.BoxGeometry(0.16, 0.18, 0.36), body, 0, 0.52, -0.6, h); head.rotation.x = 0.35;
  const mane = mat(0x5a3b2e, { roughness: 0.8 });
  for (let i = 0; i < 5; i++) { const m = mesh(new THREE.BoxGeometry(0.05, 0.16, 0.12), mane, 0, 0.44 - i * 0.07, -0.42 + i * 0.09, h); m.rotation.x = -0.6; }
  const legMat = body;
  [[-0.12, -0.32], [0.12, -0.32], [-0.12, 0.34], [0.12, 0.34]].forEach(([x, z], i) => {
    const l = mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.45, 8), legMat, x, -0.38, z, h);
    l.rotation.x = i < 2 ? -0.5 : 0.6;
  });
  const s = mesh(new THREE.BoxGeometry(0.36, 0.06, 0.42), mat(saddle, { roughness: 0.5 }), 0, 0.25, 0.02, h);
  s.castShadow = true;
  return h;
}
function buildCarousel(root, dyn) {
  const c = L.SPOTS.carousel;
  const grp = new THREE.Group(); grp.position.set(c.x, 0, c.z); root.add(grp);
  const enamel = mat(COLORS.enamel, { roughness: 0.42 });
  cyl(4.1, 4.15, 0.32, mat(COLORS.stone, { roughness: 0.9 }), 0, 0.16, 0, grp, 48);
  const rotor = new THREE.Group(); rotor.position.y = 0.32; grp.add(rotor);
  cyl(3.95, 3.95, 0.14, mat(COLORS.wood, { roughness: 0.7 }), 0, 0.07, 0, rotor, 48);
  cyl(0.55, 0.65, 3.9, mat(COLORS.cream), 0, 2.0, 0, rotor, 20);
  // 頂篷：12 片扇形，奶油白與退色莓粉交替，輕微下垂
  const canopy = new THREE.Group(); canopy.position.y = 4.05; rotor.add(canopy);
  for (let i = 0; i < 12; i++) {
    const g = new THREE.ConeGeometry(4.35, 1.6, 2, 1, true, i * Math.PI / 6, Math.PI / 6);
    const m = mesh(g, mat(i % 2 ? COLORS.berryFaded : COLORS.cream, { roughness: 0.7, side: THREE.DoubleSide }), 0, 0.8, 0, canopy);
    m.userData.occluder = true;
  }
  const topper = cyl(0.12, 0.2, 0.6, brassMat(), 0, 1.85, 0, canopy); topper.userData.occluder = true;
  // 簷板與燈泡
  const eave = cyl(4.36, 4.36, 0.34, mat(COLORS.vermilion, { roughness: 0.5 }), 0, -0.05, 0, canopy, 48);
  eave.material = mat(COLORS.vermilion, { roughness: 0.5, side: THREE.DoubleSide });
  eave.geometry = new THREE.CylinderGeometry(4.36, 4.36, 0.34, 48, 1, true);
  eave.userData.occluder = true;
  const bulbs = [];
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    const bm = new THREE.MeshStandardMaterial({ color: 0x8a8070, emissive: 0xffd58a, emissiveIntensity: 0, roughness: 0.4 });
    const b = mesh(new THREE.SphereGeometry(0.06, 8, 6), bm, Math.cos(a) * 4.4, -0.15, Math.sin(a) * 4.4, canopy);
    b.castShadow = false; bulbs.push(b);
  }
  // 12 根銅桿與馬；0、1、2 是靠近連動盤的「星、月、花」三匹
  const horses = [];
  const hatchAng = Math.atan2(1.75 - c.z, 2.75 - c.x); // 連動盤方向
  const colors = [[COLORS.cream, COLORS.vermilion], [COLORS.berryFaded, COLORS.mint], [COLORS.ticket, COLORS.brass]];
  for (let i = 0; i < 12; i++) {
    const a = i < 3 ? hatchAng + (i - 1) * Math.PI / 6 : hatchAng + (i - 1) * Math.PI / 6;
    const x = Math.cos(a) * 3.0, z = Math.sin(a) * 3.0;
    cyl(0.035, 0.035, 3.8, brassMat(), x, 2.0, z, rotor, 8);
    const [col, sad] = colors[i % 3];
    const horse = buildHorse(col, sad);
    const holder = new THREE.Group(); holder.position.set(x, 1.25, z); holder.rotation.y = -a; rotor.add(holder);
    holder.add(horse);
    horses.push({ holder, horse, angle: a, baseY: 1.25 });
  }
  // 連動盤檢修口（底座邊緣，固定不轉）
  const hatch = new THREE.Group();
  hatch.position.set(Math.cos(hatchAng) * 4.02, 0, Math.sin(hatchAng) * 4.02);
  hatch.rotation.y = -hatchAng + Math.PI / 2;
  grp.add(hatch);
  box(1.1, 0.3, 0.12, enamel, 0, 0.17, 0.02, hatch);
  const discs = [];
  ["星", "月", "花"].forEach((nm, i) => {
    const d = new THREE.Group(); d.position.set((i - 1) * 0.34, 0.2, 0.1); hatch.add(d);
    const face = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 24), brassMat(), 0, 0, 0, d); face.rotation.x = Math.PI / 2;
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), new THREE.MeshBasicMaterial({ map: textTexture([nm], { w: 128, h: 128, size: 92, border: false, bg: "#d6a45e", fg: "#102d31" }) }));
    lbl.position.z = 0.025; d.add(lbl);
    const notch = box(0.02, 0.05, 0.02, mat(COLORS.vermilion), 0, 0.1, 0.03, d);
    notch.castShadow = false;
    d.traverse((o) => { o.userData.interact = "linkage"; o.userData.disc = i; });
    discs.push({ group: d, notch, label: lbl });
  });
  const plate = sign(["三匹馬依序抬頭"], 0.9, 0.16, 0, 0.42, 0.09, 0, hatch, { size: 64 });
  plate.traverse((o) => { o.userData.interact = "linkage"; });
  hatch.traverse((o) => { if (!o.userData.interact) o.userData.interact = "linkage"; });
  // 試車桿
  const tl = new THREE.Group(); tl.position.set(3.55, 0, 1.2); root.add(tl);
  cyl(0.06, 0.08, 0.9, enamel, 0, 0.45, 0, tl);
  const tlArm = new THREE.Group(); tlArm.position.y = 0.9; tl.add(tlArm);
  box(0.04, 0.32, 0.04, brassMat(), 0, 0.16, 0, tlArm);
  mesh(new THREE.SphereGeometry(0.05, 10, 8), mat(COLORS.vermilion), 0, 0.33, 0, tlArm);
  tlArm.rotation.x = -0.4;
  tl.traverse((o) => { o.userData.interact = "carouselTest"; });
  // 鏡頭碰撞體：不讓肩後鏡頭鑽進木馬的桿子與馬群之間（不顯示）
  const camBlock = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 4.3, 24), new THREE.MeshBasicMaterial());
  camBlock.position.y = 2.15; camBlock.visible = false; camBlock.userData.occluder = true; grp.add(camBlock);
  dyn.carousel = { group: grp, rotor, horses, bulbs, discs, hatch, testArm: tlArm };
}

/* 咖啡杯：三杯在轉盤上；中盤與兩側皮帶輪 */
function buildCups(root, dyn) {
  const c = L.SPOTS.cups;
  const grp = new THREE.Group(); grp.position.set(c.x, 0, c.z); root.add(grp);
  cyl(3.7, 3.75, 0.24, mat(COLORS.stone, { roughness: 0.9 }), 0, 0.12, 0, grp, 48);
  const rotor = new THREE.Group(); rotor.position.y = 0.24; grp.add(rotor);
  cyl(3.5, 3.5, 0.1, mat(COLORS.mint, { roughness: 0.6 }), 0, 0.05, 0, rotor, 48);
  // 茶壺中柱
  const pot = mesh(new THREE.SphereGeometry(0.75, 20, 14), mat(COLORS.cream, { roughness: 0.4 }), 0, 0.9, 0, rotor); pot.scale.y = 0.85;
  cyl(0.3, 0.42, 0.3, mat(COLORS.berryFaded), 0, 1.65, 0, rotor);
  const cups = [];
  // 從檢修口（東側）看過去：左＝西南、中＝東（最靠近檢修口）、右＝西北，三杯都不被茶壺擋住
  const angs = [Math.PI * 2 / 3, 0, -Math.PI * 2 / 3];
  const cupCols = [COLORS.berryFaded, COLORS.ticket, COLORS.mint];
  angs.forEach((a, i) => {
    const holder = new THREE.Group(); holder.position.set(Math.cos(a) * 2.2, 0.1, Math.sin(a) * 2.2); rotor.add(holder);
    const spin = new THREE.Group(); holder.add(spin);
    const cup = mesh(new THREE.CylinderGeometry(0.75, 0.5, 0.75, 20, 1, true), mat(cupCols[i], { roughness: 0.4, side: THREE.DoubleSide }), 0, 0.5, 0, spin);
    cyl(0.5, 0.5, 0.05, mat(cupCols[i]), 0, 0.15, 0, spin);
    const rim = mesh(new THREE.TorusGeometry(0.75, 0.035, 8, 28), brassMat(), 0, 0.88, 0, spin); rim.rotation.x = Math.PI / 2;
    const handle = mesh(new THREE.TorusGeometry(0.18, 0.04, 8, 14, Math.PI), mat(cupCols[i]), 0.82, 0.55, 0, spin); handle.rotation.z = -Math.PI / 2;
    cup.castShadow = true;
    cups.push({ holder, spin, angle: a });
  });
  // 杯底磨痕（目標轉向的線索）：固定在地面，不隨轉盤
  dyn.cupWear = [];
  // 檢修口：中盤與兩側皮帶輪
  const hatch = new THREE.Group(); hatch.position.set(3.62, 0, 0); hatch.rotation.y = Math.PI / 2; grp.add(hatch);
  box(1.4, 0.3, 0.12, mat(COLORS.enamel), 0, 0.17, 0, hatch);
  const pulleys = [];
  [["left", "左側", -0.48], ["mid", "中盤", 0], ["right", "右側", 0.48]].forEach(([id, nm, x]) => {
    const p = new THREE.Group(); p.position.set(x, 0.22, 0.09); hatch.add(p);
    const disc = mesh(new THREE.CylinderGeometry(id === "mid" ? 0.15 : 0.11, id === "mid" ? 0.15 : 0.11, 0.05, 24), brassMat(), 0, 0, 0, p);
    disc.rotation.x = Math.PI / 2;
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), new THREE.MeshBasicMaterial({ map: textTexture([nm], { w: 256, h: 128, size: 80, border: false, bg: "#d6a45e" }) }));
    lbl.position.set(0, -0.0, 0.03); p.add(lbl);
    p.traverse((o) => { o.userData.interact = "cupsMech"; o.userData.pulley = id; });
    pulleys.push({ id, group: p });
  });
  hatch.traverse((o) => { if (!o.userData.interact) o.userData.interact = "cupsMech"; });
  dyn.cups = { group: grp, rotor, cups, pulleys, hatch };
}

/* 雜草（封住走廊）與倒下的告示 */
function buildWeeds(root, dyn) {
  const grp = new THREE.Group(); grp.position.set(-9, 0, -1); root.add(grp);
  const blade = mat(0x5d7a3e, { roughness: 1 }), dry = mat(0x9a8a55, { roughness: 1 });
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 60; i++) {
    const h = 0.5 + rnd() * 0.9;
    const m = mesh(new THREE.ConeGeometry(0.12 + rnd() * 0.12, h, 5), rnd() > 0.7 ? dry : blade, (rnd() - 0.5) * 1.5, h / 2, (rnd() - 0.5) * 3.4, grp);
    m.rotation.z = (rnd() - 0.5) * 0.4;
  }
  const s = box(1.2, 0.05, 0.6, mat(COLORS.wood), 0.4, 0.5, 0.4, grp); s.rotation.set(0.3, 0.6, 0.9);
  grp.traverse((o) => { o.userData.interact = "weeds"; });
  dyn.weeds = grp;
}

/* 路燈：不用一顆燈一個光源，只用發光材質 */
function buildLamps(root, dyn) {
  dyn.lamps = [];
  L.LAMPS.forEach(([x, z, group]) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); root.add(g);
    cyl(0.05, 0.08, 3.0, mat(COLORS.enamel, { roughness: 0.4, metalness: 0.4 }), 0, 1.5, 0, g, 10);
    const glass = new THREE.MeshStandardMaterial({ color: 0x7c776c, emissive: 0xffcf7a, emissiveIntensity: 0, roughness: 0.3, transparent: true, opacity: 0.92 });
    const head = mesh(new THREE.SphereGeometry(0.16, 12, 10), glass, 0, 3.1, 0, g);
    head.castShadow = false;
    cyl(0.18, 0.1, 0.1, brassMat(), 0, 3.28, 0, g);
    // 路緣小燈（引導線）
    const curb = new THREE.MeshStandardMaterial({ color: 0x55524a, emissive: 0xffc66b, emissiveIntensity: 0 });
    const cb = mesh(new THREE.BoxGeometry(0.12, 0.08, 0.12), curb, 0.35, 0.04, 0, g);
    cb.castShadow = false;
    dyn.lamps.push({ group, head: glass, curb, x, z });
  });
}

function buildTrees(root, dyn) {
  dyn.foliage = [];
  L.TREES.forEach(([x, z, r]) => {
    cyl(r * 0.45, r * 0.6, 2.4, mat(0x6a4a33, { roughness: 0.9 }), x, 1.2, z, root, 8);
    const fm = new THREE.MeshStandardMaterial({ color: 0x4f7a4a, roughness: 0.9, transparent: true, opacity: 1 });
    const crown = mesh(new THREE.IcosahedronGeometry(1.7, 0), fm, x, 3.4, z, root);
    crown.userData.foliage = true;
    dyn.foliage.push(crown);
  });
  // 長椅
  L.BOXES.filter((b) => !b[4]).forEach((b) => {
    const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, w = b[2] - b[0];
    box(w, 0.06, 0.45, mat(COLORS.wood), cx, 0.45, cz, root);
    box(w, 0.4, 0.06, mat(COLORS.wood), cx, 0.7, cz + 0.2, root);
    box(0.06, 0.45, 0.4, mat(COLORS.enamel), cx - w / 2 + 0.1, 0.22, cz, root);
    box(0.06, 0.45, 0.4, mat(COLORS.enamel), cx + w / 2 - 0.1, 0.22, cz, root);
  });
}

/* 遠景剪影：封閉分區的摩天輪與鬼屋（低成本） */
function buildBackdrop(root) {
  const sil = new THREE.MeshStandardMaterial({ color: 0x5b6670, roughness: 1 });
  const wheel = mesh(new THREE.TorusGeometry(7, 0.18, 6, 40), sil, 8, 9, -24, root);
  for (let i = 0; i < 8; i++) { const s = box(0.12, 14, 0.12, sil, 8, 9, -24, root); s.rotation.z = i * Math.PI / 8; }
  box(0.4, 9, 0.4, sil, 6.5, 4.5, -24, root).rotation.z = 0.2;
  box(0.4, 9, 0.4, sil, 9.5, 4.5, -24, root).rotation.z = -0.2;
  box(7, 5, 5, sil, -12, 2.5, -20, root);
  mesh(new THREE.ConeGeometry(4.8, 3, 4), sil, -12, 6.5, -20, root).rotation.y = Math.PI / 4;
  // 遠山
  for (let i = 0; i < 7; i++) {
    const m = mesh(new THREE.ConeGeometry(14 + (i % 3) * 4, 10 + (i % 2) * 6, 6), new THREE.MeshStandardMaterial({ color: 0x7d8f8a, roughness: 1 }), -60 + i * 22, 4, -60 - (i % 2) * 8, root);
    m.castShadow = false; m.receiveShadow = false;
  }
}

export function buildWorld(scene) {
  const root = new THREE.Group(); scene.add(root);
  const dyn = {};
  buildGround(root);
  buildFences(root, dyn);
  buildEntrance(root, dyn);
  buildCarousel(root, dyn);
  buildCups(root, dyn);
  buildWeeds(root, dyn);
  buildLamps(root, dyn);
  buildTrees(root, dyn);
  buildBackdrop(root);
  // R01 底座：GLB 載入後掛在 dyn.panelMount
  const mount = new THREE.Group(); mount.position.set(L.SPOTS.panel.x, 0.48, L.SPOTS.panel.z); root.add(mount);
  box(0.16, 0.5, 0.12, mat(COLORS.enamel), 0, -0.25, -0.06, mount);
  box(0.5, 0.05, 0.3, mat(COLORS.stone), 0, -0.455, -0.02, mount);
  dyn.panelMount = mount;
  const occluders = [], interactives = [];
  root.traverse((o) => {
    if (o.isMesh && o.userData.occluder) occluders.push(o);
    if (o.isMesh && o.userData.interact) interactives.push(o);
  });
  dyn.occluders = occluders;
  dyn.interactives = interactives;
  dyn.root = root;
  return dyn;
}
