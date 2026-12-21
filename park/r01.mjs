/* R01 接線箱：載入 R01_Panel.glb，接上 panel.mjs 判定（V5 第 04、07 節）
 * - 門：Door_Hinge 關門歸零、開門回到模型內的 -158°（以四元數插值）。
 * - Cable_1＝11、Cable_2＝23，隱藏父節點即移除整組；新增線以端點與下垂控制點生成。
 * - Lamp_1～3 載入時複製材質，各自控制；遊戲初始依 off 狀態熄燈。
 * - 拖線時工具尖端偏離指尖 24 px；支援先點一端再點另一端；點空白取消；手勢中斷不提交。 */
import { initial, step, lamps } from "./panel.mjs";
const THREE = globalThis.THREE;

const ROWS = [0.65, 0.462, 0.274];
const COLX = { A: -0.18, B: 0.18 };
const CABLE_COLORS = [0x45cdb6, 0xc74632, 0x4662ab, 0xdda553, 0xf9e5bb, 0x8a6ad8];
const TIP = 24; // 工具尖端偏離指尖（px）

export async function loadPanel(url, mount) {
  const loader = new THREE.GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  mount.add(root);
  const nodes = {};
  root.traverse((o) => { nodes[o.name] = o; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const door = nodes.Door_Hinge;
  const openQ = door.quaternion.clone();
  const lampMats = [1, 2, 3].map((i) => {
    const l = nodes["Lamp_" + i];
    l.material = l.material.clone();
    return l.material;
  });
  const plugProto = nodes.Plug, ferruleProto = nodes.Ferrule;
  return { root, nodes, door, openQ, closedQ: new THREE.Quaternion(), lampMats, plugProto, ferruleProto, extra: {} };
}

/* 依線材兩端生成曲線（座標為 GLB 局部座標，three.js y 向上、面板朝 +z） */
function cablePoints(a, b) {
  const y1 = ROWS[a - 1], y2 = ROWS[b - 1], mid = (y1 + y2) / 2;
  return [
    new THREE.Vector3(-0.18, y1, 0.23), new THREE.Vector3(-0.145, y1 - 0.026, 0.31),
    new THREE.Vector3(-0.015, mid - 0.062, 0.332), new THREE.Vector3(0.14, y2 - 0.029, 0.285),
    new THREE.Vector3(0.18, y2, 0.23)
  ];
}

export function setLamps(panel, on) {
  panel.lampMats.forEach((m, i) => {
    if (on[i]) { m.color.setHex(0xc8fff0); m.emissive.setHex(0x45cdb6); m.emissiveIntensity = 2.4; }
    else { m.color.setHex(0x16262b); m.emissive.setHex(0x000000); m.emissiveIntensity = 0; }
  });
}
export function setDoor(panel, t) { panel.door.quaternion.slerpQuaternions(panel.closedQ, panel.openQ, t); }

function makeCable(panel, id, color) {
  const a = +id[0], b = +id[1];
  const g = new THREE.Group(); g.name = "Cable_" + id;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42 });
  const curve = new THREE.CatmullRomCurve3(cablePoints(a, b));
  const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.011, 8, false), mat);
  wire.castShadow = true; g.add(wire);
  [[COLX.A, ROWS[a - 1]], [COLX.B, ROWS[b - 1]]].forEach(([x, y]) => {
    const p = panel.plugProto.clone(); p.material = mat; p.position.set(x, y, 0.219); g.add(p);
    const f = panel.ferruleProto.clone(); f.position.set(x, y, 0.239); g.add(f);
  });
  g.userData.curve = curve; g.userData.mat = mat;
  return g;
}

/* 依連線狀態顯示線材 */
export function renderEdges(panel, edges) {
  const want = new Set(edges);
  panel.nodes.Cable_1.visible = want.has("11");
  panel.nodes.Cable_2.visible = want.has("23");
  Object.keys(panel.extra).forEach((id) => { if (!want.has(id)) { panel.root.getObjectByName("R01_Panel").remove(panel.extra[id]); delete panel.extra[id]; } });
  let ci = 0;
  edges.forEach((id) => {
    if (id === "11" || id === "23" || panel.extra[id]) return;
    const color = CABLE_COLORS[(parseInt(id, 10) + ci++) % CABLE_COLORS.length];
    const c = makeCable(panel, id, color);
    panel.root.getObjectByName("R01_Panel").add(c);
    panel.extra[id] = c;
  });
}
function cableObject(panel, id) {
  if (id === "11") return panel.nodes.Cable_1;
  if (id === "23") return panel.nodes.Cable_2;
  return panel.extra[id];
}
function cableSamples(panel, id) {
  let pts;
  if (id === "11" || id === "23") pts = new THREE.CatmullRomCurve3(cablePoints(+id[0], +id[1])).getPoints(20);
  else pts = panel.extra[id] ? panel.extra[id].userData.curve.getPoints(20) : [];
  const inner = panel.root.getObjectByName("R01_Panel");
  return pts.map((p) => inner.localToWorld(p.clone()));
}

export class R01Puzzle {
  constructor(ctx, panel) {
    this.ctx = ctx; this.p = panel;
    this.tool = "cut"; this.zoom = 1; this.orbit = { x: 0, y: 0 }; this.view = "panel";
    this.drag = null; this.pick = null; this.holding = false; this.doorT = ctx.save.r01Door ? 1 : 0; this.doorAnim = 0;
    this.rope = null; this.ringMat = new THREE.MeshBasicMaterial({ color: 0xf7e8c9, transparent: true, opacity: 0.95, depthTest: false });
    this.leverT = 0;
    this.syncAll();
  }
  get state() { return this.ctx.save.r01; }
  set state(v) { this.ctx.save.r01 = v; }
  inner() { return this.p.root.getObjectByName("R01_Panel"); }
  syncAll() {
    renderEdges(this.p, this.state.edges);
    setLamps(this.p, this.state.solved ? [true, true, true] : lamps(this.state));
    setDoor(this.p, this.doorT);
  }

  /* -------- 鏡頭：物件佔可視短邊 75～88% -------- */
  pose(aspect) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(25));
    const inner = this.inner();
    const portrait = aspect < 1;
    let cx, cy = 0.46, cz = 0.2, w, h;
    if (this.view === "diagram") { cx = -0.68; w = 0.78; h = 0.95; }
    else if (portrait) { cx = 0; w = 0.76; h = 0.95; }
    else { cx = -0.33; w = 1.42; h = 0.96; }
    const frac = 0.82;
    let d = Math.max(h / (2 * tanV * frac), w / (2 * tanV * aspect * frac));
    d /= this.zoom;
    const target = inner.localToWorld(new THREE.Vector3(cx, cy, cz));
    const yaw = THREE.MathUtils.degToRad(this.orbit.x * 15), pit = THREE.MathUtils.degToRad(this.orbit.y * 10 + 4);
    const offLocal = new THREE.Vector3(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)).multiplyScalar(d);
    const pos = inner.localToWorld(new THREE.Vector3(cx, cy, cz).add(offLocal));
    return { pos, target };
  }

  /* -------- 工具列 -------- */
  toolsSpec() {
    const s = this.state, portrait = this.ctx.aspect() < 1;
    const items = [{ type: "name", text: "R01 接線箱" }];
    items.push({ id: "tool", text: this.tool === "cut" ? "工具：剪鉗" : "工具：接線" });
    items.push({ id: "undo", text: "復原", disabled: !s.history.length || s.mode !== "off" || s.solved });
    if (portrait && this.doorT > 0.9) items.push({ id: "view", text: this.view === "diagram" ? "回面板" : "看圖紙" });
    items.push({ id: "hint", text: "提示" });
    items.push({ id: "back", text: "退一步" });
    return items;
  }
  line() {
    const s = this.state;
    if (s.solved) return "三燈同步亮起。電源謎題解除。";
    if (this.doorT < 0.95) return "箱門開著一條縫。";
    if (s.mode === "test") return "測試中：放開測試桿才能改線。";
    if (this.pick) return "已選 " + this.pick + "：再點另一個插孔，或點空白取消。";
    if (this.tool === "cut") return "按住線身預覽兩端，放開剪斷。按住測試桿試燈。";
    return "從插孔拖到另一個插孔，或先點一端再點另一端。";
  }
  tool_(id) {
    const s = this.state;
    if (id === "tool") { this.tool = this.tool === "cut" ? "join" : "cut"; this.pick = null; this.ctx.audio.click(); }
    else if (id === "undo") { const n = step(s, "undo"); if (n !== s) { this.state = n; this.syncAll(); this.ctx.persist(); this.ctx.audio.click(); } }
    else if (id === "view") { this.view = this.view === "diagram" ? "panel" : "diagram"; this.ctx.retarget(); }
    else if (id === "hint") this.hint();
    else if (id === "back") return this.back();
    this.ctx.refreshTools();
    return false;
  }
  hint() {
    const H = ["先測一次。", "哪個插孔被別組佔了？", "沿著 A2 找另一端。", "示範：剪掉 A2 到 B3 的線，再接 A2 到 B2、A3 到 B3。"];
    const lv = Math.min(this.ctx.save.r01Hint, H.length - 1);
    this.ctx.toast(H[lv], 4200);
    if (lv === H.length - 1) this.flash("23");
    this.ctx.save.r01Hint = Math.min(H.length - 1, this.ctx.save.r01Hint + 1);
    this.ctx.persist();
  }
  back() {
    if (this.zoom > 1.01 || Math.abs(this.orbit.x) > 0.05 || this.view === "diagram") {
      this.zoom = 1; this.orbit = { x: 0, y: 0 }; this.view = "panel"; this.ctx.retarget(); this.ctx.refreshTools();
      return false;
    }
    this.cancel();
    return true; // 由主程式退出
  }
  cancel() {
    this.drag = null; this.pick = null; this.clearRope(); this.clearMarks();
    if (this.holding) this.release();
  }

  /* -------- 每幀 -------- */
  update(dt) {
    if (this.doorAnim) {
      this.doorT = Math.min(1, this.doorT + dt / 0.6);
      setDoor(this.p, 1 - Math.pow(1 - this.doorT, 3));
      if (this.doorT >= 1) { this.doorAnim = 0; this.ctx.refreshTools(); }
    }
    const lever = this.p.nodes.Test_Lever;
    const target = this.holding ? 1 : 0;
    this.leverT += (target - this.leverT) * Math.min(1, dt * 14);
    lever.rotation.x = -0.75 * this.leverT;
    if (this.flashT > 0) {
      this.flashT -= dt;
      const c = cableObject(this.p, this.flashId);
      if (c) c.traverse((o) => { if (o.isMesh && o.material.emissive) o.material.emissiveIntensity = this.flashT > 0 ? 0.6 + 0.6 * Math.sin(this.flashT * 12) : 0; });
    }
  }
  openDoor() {
    if (this.ctx.save.r01Door) return;
    this.ctx.save.r01Door = true; this.doorT = 0; this.doorAnim = 1; this.ctx.persist();
    this.ctx.audio.creak();
  }
  flash(id) {
    const c = cableObject(this.p, id);
    if (!c) return;
    c.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xffe2a0); } });
    this.flashId = id; this.flashT = 2.4;
  }

  /* -------- 螢幕座標工具 -------- */
  toScreen(v) { return this.ctx.toScreen(v); }
  jackWorld(key) { return this.p.nodes["Jack_" + key].getWorldPosition(new THREE.Vector3()); }
  nearestSocket(x, y, maxPx) {
    let best = null, bd = maxPx;
    ["A1", "A2", "A3", "B1", "B2", "B3"].forEach((k) => {
      const s = this.toScreen(this.jackWorld(k));
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  }
  nearestWire(x, y, maxPx) {
    let best = null, bd = maxPx;
    this.state.edges.forEach((id) => {
      cableSamples(this.p, id).forEach((w) => {
        const s = this.toScreen(w);
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < bd) { bd = d; best = id; }
      });
    });
    return best;
  }
  nearLever(x, y) {
    const g = this.p.nodes.Grip.getWorldPosition(new THREE.Vector3());
    const a = this.p.nodes.Axle.getWorldPosition(new THREE.Vector3());
    const sg = this.toScreen(g), sa = this.toScreen(a);
    return Math.hypot(sg.x - x, sg.y - y) < 40 || Math.hypot(sa.x - x, sa.y - y) < 36 || this.nearTestLabel(x, y);
  }
  nearTestLabel(x, y) {
    const t = this.p.nodes.Test.getWorldPosition(new THREE.Vector3());
    const s = this.toScreen(t);
    return Math.hypot(s.x - x, s.y - y) < 36;
  }
  nearHandle(x, y) {
    const h = this.p.nodes.Handle.getWorldPosition(new THREE.Vector3());
    const b = this.p.nodes.OuterBadge.getWorldPosition(new THREE.Vector3());
    const s1 = this.toScreen(h), s2 = this.toScreen(b);
    return Math.hypot(s1.x - x, s1.y - y) < 60 || Math.hypot(s2.x - x, s2.y - y) < 80;
  }
  /* 指標投影到面板前方平面（局部 z = 0.26） */
  planePoint(x, y) {
    const ray = this.ctx.rayFrom(x, y);
    const inner = this.inner();
    const n = new THREE.Vector3(0, 0, 1).transformDirection(inner.matrixWorld);
    const p0 = inner.localToWorld(new THREE.Vector3(0, 0.46, 0.26));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p0);
    const hit = new THREE.Vector3();
    return ray.intersectPlane(plane, hit) ? hit : null;
  }

  /* -------- 標記 -------- */
  clearMarks() { (this.marks || []).forEach((m) => m.parent && m.parent.remove(m)); this.marks = []; }
  markSocket(key) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.052, 24), this.ringMat);
    const j = this.p.nodes["Jack_" + key];
    r.position.set(j.position.x, j.position.y, 0.26); r.renderOrder = 10;
    this.inner().add(r); this.marks.push(r);
  }
  clearRope() { if (this.rope) { this.rope.parent.remove(this.rope); this.rope.geometry.dispose(); this.rope = null; } }
  drawRope(fromKey, worldEnd) {
    this.clearRope();
    const inner = this.inner();
    const j = this.p.nodes["Jack_" + fromKey];
    const a = new THREE.Vector3(j.position.x, j.position.y, 0.23);
    const b = inner.worldToLocal(worldEnd.clone());
    const mid = a.clone().lerp(b, 0.5); mid.z = Math.max(a.z, b.z) + 0.08; mid.y -= 0.05 + a.distanceTo(b) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    this.rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.01, 6, false), new THREE.MeshStandardMaterial({ color: 0xdda553, roughness: 0.4 }));
    inner.add(this.rope);
  }

  /* -------- 指標事件（由主程式轉來，座標為 CSS px） -------- */
  down(x, y, touch) {
    const s = this.state;
    this.downAt = { x, y, t: performance.now(), touch };
    if (this.doorT < 0.95 && !this.doorAnim) { this.openDoor(); this.ctx.refreshTools(); return true; }
    if (s.solved) return false;
    if (this.nearLever(x, y)) { this.press(); return true; }
    if (s.mode !== "off") return true;
    // 按下時以指尖位置選取（直接點在線身或插孔上）；拖曳中才用偏離指尖的工具尖端
    if (this.tool === "cut") {
      const w = this.nearestWire(x, y, touch ? 30 : 22);
      if (w) { this.drag = { kind: "cut", id: w }; this.clearMarks(); this.markSocket("A" + w[0]); this.markSocket("B" + w[1]); this.flash(w); this.ctx.audio.click(); return true; }
      return false;
    }
    const k = this.nearestSocket(x, y, touch ? 34 : 28);
    if (k) { this.drag = { kind: "join", from: k, moved: false }; this.clearMarks(); this.markSocket(k); return true; }
    if (this.pick) { this.pick = null; this.clearMarks(); this.ctx.refreshTools(); return true; }
    return false;
  }
  nearWire(x, y, px) { return this.nearestWire(x, y, px); }
  move(x, y, touch) {
    if (!this.drag) return;
    const tx = x, ty = touch ? y - TIP : y;
    if (this.drag.kind === "join") {
      if (Math.hypot(x - this.downAt.x, y - this.downAt.y) > 8) this.drag.moved = true;
      if (this.drag.moved) { const p = this.planePoint(tx, ty); if (p) this.drawRope(this.drag.from, p); }
    } else if (this.drag.kind === "cut") {
      // 預覽中拖離線身就取消
      const still = this.nearestWire(x, y, touch ? 44 : 34) === this.drag.id;
      this.drag.away = !still;
    }
  }
  up(x, y, touch) {
    if (this.holding) { this.release(); return; }
    const d = this.drag; this.drag = null;
    if (!d) return;
    const tx = x, ty = d.moved && touch ? y - TIP : y;
    if (d.kind === "cut") {
      this.flashT = 0.01; this.clearMarks();
      if (d.away) { this.ctx.toast("已取消剪線。", 1400); return; }
      const n = step(this.state, "cut", d.id);
      if (n !== this.state) {
        this.state = n; this.syncAll(); this.ctx.persist(); this.ctx.audio.snip();
        this.ctx.toast("剪掉 A" + d.id[0] + " 到 B" + d.id[1] + " 的線。插頭和線一起收回。", 2200);
      }
      this.ctx.refreshTools();
      return;
    }
    // 接線
    this.clearRope();
    let target = null;
    if (d.moved) target = this.nearestSocket(tx, ty, touch ? 40 : 30);
    else {
      // 點擊模式：第一下選起點，第二下選終點
      if (!this.pick) { this.pick = d.from; this.ctx.refreshTools(); this.ctx.audio.click(); return; }
      if (this.pick === d.from) { this.pick = null; this.clearMarks(); this.ctx.refreshTools(); return; }
      target = d.from; d.from = this.pick;
    }
    this.pick = null; this.clearMarks();
    if (!target || target === d.from) { this.ctx.audio.thud(); this.ctx.refreshTools(); return; } // 無效落點回彈
    this.tryJoin(d.from, target);
    this.ctx.refreshTools();
  }
  tryJoin(a, b) {
    if (a[0] === b[0]) { this.ctx.toast("插頭要從 A 排接到 B 排。", 1800); this.ctx.audio.thud(); return; }
    const A = a[0] === "A" ? a : b, B = a[0] === "A" ? b : a;
    const id = A[1] + B[1];
    const n = step(this.state, "join", id);
    if (n === this.state) {
      const busy = this.state.edges.filter((e) => e[0] === A[1] || e[1] === B[1]).map((e) => "A" + e[0] + " 到 B" + e[1]);
      this.ctx.toast(busy.length ? "插孔已被佔用：" + busy.join("、") + "。每端最多一條線。" : "這條線接不上。", 2400);
      this.ctx.audio.thud();
      return;
    }
    this.state = n; this.syncAll(); this.ctx.persist(); this.ctx.audio.plug();
    this.ctx.toast("接上 " + A + " 到 " + B + "。", 1400);
  }
  press() {
    if (this.state.mode !== "off") return;
    this.holding = true;
    this.state = step(this.state, "test");
    this.ctx.save.r01Tests++;
    setLamps(this.p, lamps(this.state));
    this.ctx.audio.lever();
    const on = lamps(this.state);
    if (this.state.solved) {
      this.ctx.persist();
      this.ctx.audio.chime();
      this.ctx.toast("三燈同步亮起。", 2000);
      setTimeout(() => this.ctx.onSolved(), 1100);
      return;
    }
    const n = on.filter(Boolean).length;
    const which = on.map((v, i) => (v ? "第" + "一二三"[i] + "燈" : null)).filter(Boolean);
    this.ctx.toast(n ? "只有" + which.join("、") + "亮。" : "三盞燈都沒亮。", 2400);
    if (n < 3) this.ctx.audio.buzz();
    this.ctx.refreshTools();
  }
  release() {
    this.holding = false;
    if (!this.state.solved) {
      this.state = step(this.state, "off");
      setLamps(this.p, lamps(this.state));
      this.ctx.persist();
    }
    this.ctx.refreshTools();
  }
  wheel(dy) { this.zoom = THREE.MathUtils.clamp(this.zoom * (dy > 0 ? 0.92 : 1.08), 1, 1.8); this.ctx.retarget(true); }
  pan(dx, dy) {
    this.orbit.x = THREE.MathUtils.clamp(this.orbit.x - dx / 300, -1, 1);
    this.orbit.y = THREE.MathUtils.clamp(this.orbit.y + dy / 300, -1, 1);
    this.ctx.retarget(true);
  }
  pinch(scale) { this.zoom = THREE.MathUtils.clamp(this.zoom * scale, 1, 1.8); this.ctx.retarget(true); }
  key(k) {
    if (k === "t" || k === " ") { if (!this.holding) this.press(); return true; }
    if (k === "q") { this.tool_("tool"); return true; }
    if (k === "z") { this.tool_("undo"); return true; }
    return false;
  }
  keyUp(k) { if ((k === "t" || k === " ") && this.holding) this.release(); }
}
