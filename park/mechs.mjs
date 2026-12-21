/* 木馬連動盤（沿用 V3 NightSim.linkage）與咖啡杯傳動（ParkProgress.cups）的近景維修 */
import { textTexture } from "./world.mjs";
const THREE = globalThis.THREE;
const Sim = globalThis.NightSim;
const Pg = globalThis.ParkProgress;

const BEAT = 0.55; // 一拍秒數

/* 依畫面比例自動取景：沿固定方向退後，直到所有重點都落在畫面內（底部留給工具列） */
const fitCam = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
function fitPose(target, dir, points, aspect, minD) {
  fitCam.aspect = aspect; fitCam.updateProjectionMatrix();
  const v = new THREE.Vector3();
  let d = minD;
  for (let i = 0; i < 60; i++, d += 0.15) {
    fitCam.position.copy(target).addScaledVector(dir, d); fitCam.lookAt(target); fitCam.updateMatrixWorld();
    const ok = points.every((p) => { v.copy(p).project(fitCam); return v.z < 1 && Math.abs(v.x) < 0.86 && v.y < 0.78 && v.y > -0.55; });
    if (ok) break;
  }
  return { pos: fitCam.position.clone(), target: target.clone() };
}

/* 盤面貼圖：中間名稱、上緣 1～4 刻度 */
function discTexture(name) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#d6a45e"; g.beginPath(); g.arc(128, 128, 126, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#102d31"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = '800 92px "PingFang TC","Microsoft JhengHei",sans-serif'; g.fillText(name, 128, 150);
  g.font = '800 40px sans-serif';
  [1, 2, 3, 4].forEach((n, i) => {
    const a = -Math.PI / 2 + (i - 1.5) * 0.42;
    g.fillText(String(n), 128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function notchAngle(pos) { return -(pos - 2.5) * 0.42; }

/* 弧形箭頭（左＝逆時針、右＝順時針，從上往下看）：形狀線索，不只靠顏色 */
function arcTexture(dir, label, worn) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = worn ? "rgba(70,50,30,0.85)" : "#102d31"; g.fillStyle = g.strokeStyle;
  g.lineWidth = worn ? 14 : 18; g.lineCap = "round";
  if (worn) g.setLineDash([22, 10]);
  const ccw = dir === "L";
  const a0 = -Math.PI * 0.85, a1 = Math.PI * 0.35;
  g.beginPath(); g.arc(128, 128, 84, a0, a1, false); g.stroke();
  g.setLineDash([]);
  const end = ccw ? a0 : a1;
  const ex = 128 + Math.cos(end) * 84, ey = 128 + Math.sin(end) * 84;
  const tang = end + (ccw ? -Math.PI / 2 : Math.PI / 2);
  g.beginPath();
  g.moveTo(ex + Math.cos(tang) * 30, ey + Math.sin(tang) * 30);
  g.lineTo(ex + Math.cos(tang + 2.4) * 26, ey + Math.sin(tang + 2.4) * 26);
  g.lineTo(ex + Math.cos(tang - 2.4) * 26, ey + Math.sin(tang - 2.4) * 26);
  g.closePath(); g.fill();
  if (label) {
    g.fillStyle = "#102d31"; g.font = '800 52px "PingFang TC","Microsoft JhengHei",sans-serif';
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, 128, 132);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ================= 木馬連動盤 ================= */
export class LinkagePuzzle {
  constructor(ctx, dyn) {
    this.ctx = ctx; this.c = dyn.carousel; this.sel = 1; this.crank = null;
    this.c.discs.forEach((d, i) => {
      d.label.material = new THREE.MeshBasicMaterial({ map: discTexture(["星", "月", "花"][i]) });
      d.label.geometry = new THREE.CircleGeometry(0.115, 32);
      d.notch.position.set(0, 0, 0.03); d.notch.geometry = new THREE.BoxGeometry(0.015, 0.06, 0.02);
      d.notch.geometry.translate(0, 0.085, 0);
    });
    this.sync();
  }
  get L() { return this.ctx.save.linkage; }
  sync() {
    this.c.discs.forEach((d, i) => {
      d.notch.rotation.z = notchAngle(this.L.pos[i]);
      d.group.scale.setScalar(i === this.sel && !this.ctx.save.linkageDone ? 1.12 : 1);
    });
    if (!this.crank) this.restHorses();
  }
  restHorses() {
    // 靜止時：三匹馬的高度對應它抬頭的拍子（卡住的花馬停在最高處）
    for (let i = 0; i < 3; i++) {
      const h = this.c.horses[i];
      const beat = this.ctx.save.linkageDone ? [1, 2, 3][i] : this.L.pos[i];
      h.horse.position.y = (beat - 1) * 0.16;
    }
  }
  pose(aspect) {
    const hatch = this.c.hatch.getWorldPosition(new THREE.Vector3());
    const center = this.c.group.position.clone();
    const out = hatch.clone().sub(center).setY(0).normalize();
    const perp = new THREE.Vector3(-out.z, 0, out.x); // 往西南偏，避開 R01 接線箱
    const target = hatch.clone().addScaledVector(out, -1.2).addScaledVector(perp, 0.2).setY(0.8);
    // 直式或矮的橫式手機：盤面與馬分兩個鏡頭，熱區才夠大
    const portrait = aspect < 1 || (globalThis.innerHeight || 800) < 520;
    const pts = [];
    const horsePts = [];
    for (let i = 0; i < 3; i++) {
      const h = this.c.horses[i].holder.getWorldPosition(new THREE.Vector3());
      horsePts.push(h.clone().add(new THREE.Vector3(0, 0.75, 0)), h.clone().add(new THREE.Vector3(0, -0.35, 0)));
    }
    const discPts = this.c.discs.map((d) => d.group.getWorldPosition(new THREE.Vector3()));
    // 直式：平常先看盤面（熱區夠大）；手搖時拉高看三匹馬的升降（看得見輸出）
    if (portrait && this.crank) {
      const ht = this.c.horses[1].holder.getWorldPosition(new THREE.Vector3()).setY(1.1);
      const hd = out.clone().multiplyScalar(1.6).addScaledVector(perp, 0.6).add(new THREE.Vector3(0, 1.4, 0)).normalize();
      return fitPose(ht, hd, horsePts, aspect, 2.0);
    }
    if (portrait) {
      const dt = hatch.clone().setY(0.25);
      const dd = out.clone().multiplyScalar(1.6).addScaledVector(perp, 0.35).add(new THREE.Vector3(0, 1.1, 0)).normalize();
      const plate = this.c.hatch.localToWorld(new THREE.Vector3(0, 0.42, 0.09));
      return fitPose(dt, dd, discPts.concat([plate]), aspect, 0.7);
    }
    const dir = out.clone().multiplyScalar(2.0).addScaledVector(perp, 0.8).add(new THREE.Vector3(0, 0.55, 0)).normalize();
    discPts.concat(horsePts).forEach((p) => pts.push(p));
    return fitPose(target, dir, pts, aspect, 1.8);
  }
  toolsSpec() {
    const done = this.ctx.save.linkageDone;
    const items = [{ type: "name", text: "木馬連動盤" }];
    if (!done) {
      items.push({ id: "left", text: "往左" }, { id: "right", text: "往右" });
      items.push({ id: "crank", text: "手搖一圈" });
      items.push({ id: "undo", text: "復原", disabled: !this.L.history.length });
    }
    items.push({ id: "back", text: "退一步" });
    return items;
  }
  line() {
    if (this.ctx.save.linkageDone) return "三匹順序抬頭。到試車桿試車。";
    return "選中：" + ["星", "月", "花"][this.sel] + "盤。點盤面換選，手搖一圈比對三匹馬升降。";
  }
  tool_(id) {
    if (this.crank) return false;
    if (id === "left" || id === "right") this.turn(id === "left" ? -1 : 1);
    else if (id === "crank") this.startCrank();
    else if (id === "undo") { Sim.linkage.undo(this.L); this.sync(); this.ctx.persist(); this.ctx.audio.click(); }
    else if (id === "back") return true;
    this.ctx.refreshTools();
    return false;
  }
  turn(dir) {
    const r = Sim.linkage.apply(this.L, this.sel, dir);
    if (!r.ok) { this.ctx.toast("轉不動了：刻度只有 1 到 4。", 1600); this.ctx.audio.thud(); return; }
    this.ctx.audio.clank();
    const moved = r.moved.map((j) => ["星", "月", "花"][j]).join("、");
    if (r.moved.length > 1) this.ctx.toast(["星", "月", "花"][this.sel] + "盤帶著" + moved + "一起移動。", 1800);
    this.sync(); this.ctx.persist();
    if (Sim.linkage.solved(this.L.pos)) this.startCrank(true);
  }
  startCrank(final) {
    this.crank = { t: 0, final: !!final };
    this.ctx.audio.crank();
  }
  update(dt) {
    if (!this.crank) return;
    this.crank.t += dt;
    const beatF = this.crank.t / BEAT; // 0～4 拍
    for (let i = 0; i < 3; i++) {
      const p = this.L.pos[i];
      const k = Math.max(0, 1 - Math.abs(beatF - (p - 0.5)) * 1.4);
      this.c.horses[i].horse.position.y = k * 0.45;
    }
    const prevBeat = Math.floor((this.crank.t - dt) / BEAT), beat = Math.floor(beatF);
    if (beat !== prevBeat && beat < 4) this.ctx.audio.tick(beat);
    if (this.crank.t >= BEAT * 4.3) {
      const fin = this.crank.final;
      this.crank = null;
      if (fin) {
        this.ctx.save.linkageDone = true; this.ctx.persist();
        this.ctx.audio.musicBox();
        this.ctx.toast("三匹順序抬頭，第一次聽到音樂盒。園內依然沒有人。", 3600);
      } else {
        const order = [0, 1, 2].map((i) => this.L.pos[i]);
        const same = order[0] === order[1] || order[1] === order[2] || order[0] === order[2];
        this.ctx.toast(same ? "有兩匹馬在同一拍抬頭。" : "三匹抬頭的順序還不對。", 2200);
      }
      this.sync();
      this.ctx.refreshTools();
    }
  }
  down(x, y) {
    if (this.ctx.save.linkageDone || this.crank) return false;
    // 點盤面換選（熱區：螢幕上盤心 46 px 內）
    let best = -1, bd = 46;
    this.c.discs.forEach((d, i) => {
      const s = this.ctx.toScreen(d.group.getWorldPosition(new THREE.Vector3()));
      const dd = Math.hypot(s.x - x, s.y - y);
      if (dd < bd) { bd = dd; best = i; }
    });
    if (best >= 0) { this.sel = best; this.dragX = x; this.sync(); this.ctx.refreshTools(); this.ctx.audio.click(); return true; }
    return false;
  }
  move(x) {
    if (this.dragX == null) return;
    const dx = x - this.dragX;
    if (Math.abs(dx) > 40) { this.turn(dx < 0 ? -1 : 1); this.dragX = x; this.ctx.refreshTools(); }
  }
  up() { this.dragX = null; }
  key(k) {
    if (k === "arrowleft" || k === "a") { this.tool_("left"); return true; }
    if (k === "arrowright" || k === "d") { this.tool_("right"); return true; }
    if (k === "1" || k === "2" || k === "3") { this.sel = +k - 1; this.sync(); this.ctx.refreshTools(); return true; }
    if (k === "c") { this.tool_("crank"); return true; }
    return false;
  }
  cancel() { this.dragX = null; }
}

/* ================= 咖啡杯傳動 ================= */
export class CupsPuzzle {
  constructor(ctx, dyn) {
    this.ctx = ctx; this.k = dyn.cups; this.spin = null;
    this.arrows = this.k.cups.map((cp) => {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      s.rotation.x = -Math.PI / 2; s.position.y = 0.95; cp.spin.add(s);
      return s;
    });
    // 杯底磨痕：地面上的虛線弧形箭頭（目標方向）
    this.k.cups.forEach((cp, i) => {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map: arcTexture(Pg.CUPS_TARGET[i], null, true), transparent: true, depthWrite: false }));
      w.rotation.x = -Math.PI / 2; w.position.set(0, 0.015, 0); cp.holder.add(w);
    });
    this.sync();
  }
  get dirs() { return this.ctx.save.cups.dirs; }
  sync() {
    this.arrows.forEach((a, i) => {
      const d = this.dirs[i];
      if (a.userData.dir !== d) {
        if (a.material.map) a.material.map.dispose();
        a.material.map = arcTexture(d, d === "L" ? "左" : "右", false); a.material.needsUpdate = true; a.userData.dir = d;
      }
    });
  }
  pose(aspect) {
    const hatch = this.k.hatch.getWorldPosition(new THREE.Vector3());
    const target = hatch.clone().add(new THREE.Vector3(-2.4, 0.3, 0));
    const dir = new THREE.Vector3(2.4, 2.4, 0).normalize();
    const pts = [];
    this.k.pulleys.forEach((p) => pts.push(p.group.getWorldPosition(new THREE.Vector3())));
    this.k.cups.forEach((c) => {
      const p = c.holder.getWorldPosition(new THREE.Vector3());
      pts.push(p.clone().add(new THREE.Vector3(0.75, 0.9, 0)), p.clone().add(new THREE.Vector3(-0.75, 0.9, 0)), p.clone().add(new THREE.Vector3(0, 0.9, 0.75)), p.clone().add(new THREE.Vector3(0, 0.9, -0.75)));
    });
    return fitPose(target, dir, pts, aspect, 2.4);
  }
  toolsSpec() {
    const done = this.ctx.save.cupsTest;
    const items = [{ type: "name", text: "咖啡杯傳動" }];
    if (!done) {
      items.push({ id: "left", text: "翻左側" }, { id: "mid", text: "翻中盤" }, { id: "right", text: "翻右側" });
      items.push({ id: "test", text: "試車" });
      items.push({ id: "undo", text: "復原", disabled: !this.ctx.save.cups.history.length });
    }
    items.push({ id: "back", text: "退一步" });
    return items;
  }
  line() {
    if (this.ctx.save.cupsTest) return "試車通過。門房電表動了。";
    return "杯上箭頭是現在的轉向；地上的虛線磨痕是它該轉的方向。";
  }
  tool_(id) {
    if (this.spin) return false;
    if (id === "left" || id === "mid" || id === "right") {
      Pg.cupsFlip(this.ctx.save, id); this.sync(); this.ctx.persist(); this.ctx.audio.clank();
    } else if (id === "undo") { Pg.cupsUndo(this.ctx.save); this.sync(); this.ctx.persist(); }
    else if (id === "test") this.spin = { t: 0 };
    else if (id === "back") return true;
    this.ctx.refreshTools();
    return false;
  }
  update(dt) {
    if (!this.spin) return;
    this.spin.t += dt;
    const sp = Math.min(1, this.spin.t) * Math.min(1, Math.max(0, 3.2 - this.spin.t));
    this.k.cups.forEach((cp, i) => { cp.spin.rotation.y += (this.dirs[i] === "L" ? 1 : -1) * sp * dt * 4; });
    if (this.spin.t > 3.3) {
      this.spin = null;
      const ok = Pg.cupsTry(this.ctx.save);
      this.ctx.persist();
      if (ok) {
        this.ctx.audio.whistle();
        this.ctx.toast("杯子敲出兩短一長的汽笛。門房電表動了。", 3400);
        this.ctx.onCupsPassed && this.ctx.onCupsPassed();
      } else {
        const bad = this.dirs.map((d, i) => (d !== Pg.CUPS_TARGET[i] ? ["左邊", "中間", "右邊"][i] : null)).filter(Boolean);
        this.ctx.audio.buzz();
        this.ctx.toast(bad.join("、") + "的杯子轉向和地上磨痕相反。", 2600);
      }
      this.ctx.refreshTools();
    }
  }
  down() { return false; }
  move() {}
  up() {}
  key(k) {
    if (k === "1") { this.tool_("left"); return true; }
    if (k === "2") { this.tool_("mid"); return true; }
    if (k === "3") { this.tool_("right"); return true; }
    if (k === "t") { this.tool_("test"); return true; }
    return false;
  }
  cancel() {}
}
