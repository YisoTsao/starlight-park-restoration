/* 試營運第一夜：開門後接上既有 V3 調度（NightSim，profile "first"，1 步 = 1 秒）
 * - 遊客只在有場次時出現；場次以種子＋指令紀錄存檔，讀檔重播續用原隊列。
 * - 首張票入閘才入帳（批次入園＝通過檢票機）。門票收入與完成滿票分開計算。 */
import { makeVisitor, animateVisitor } from "./actors.mjs";
const THREE = globalThis.THREE;
const Sim = globalThis.NightSim;
const L = globalThis.ParkLayout;
const Pg = globalThis.ParkProgress;

export const PRICE = 10;
const OUTSIDE = [0, 24];
const QUEUE = {
  carousel: { x: 1.6, z: 5.4, dx: 0.0, dz: 0.62 },
  cups: { x: -11.4, z: 2.2, dx: 0.45, dz: 0.45 }
};
const STATION_LABEL = { carousel: [0, 6.2, -1], cups: [-16, 4.6, -1] };

export class FirstNight {
  constructor(ctx, dyn) {
    this.ctx = ctx; this.dyn = dyn;
    this.paused = false; this.acc = 0; this.speed = 1;
    this.actors = new Map(); this.movePick = null;
    this.restore();
  }
  get session() { return this.ctx.save.session; }
  restore() {
    const se = this.session;
    // 讀檔：以同一種子與指令紀錄重播到存檔時刻，不會再送一次首組客人
    this.sim = Sim.replay(se.seed, se.log || [], { profile: "first", session: se.id, until: se.t || 0 });
    if (se.over && !this.sim.over) while (Sim.advance(this.sim)) { /* 補跑到結束 */ }
    // 已在園內的客人直接放到該在的位置（不從大門再走一次）
    this.sim.guests.forEach((g) => { if (g.where !== "pending" && g.where !== "left" && g.where !== "done") this.actor(g, true); });
  }
  persist() {
    const se = this.session;
    se.t = this.sim.t; se.log = this.sim.log.slice(); se.over = this.sim.over;
    if (this.sim.over && this.sim.result) {
      se.result = this.sim.result;
      const res = this.sim.result;
      this.ctx.save.firstNight = { pass: res.pass, completed: res.completed, entered: res.entered, left: res.left, revenue: res.entered * PRICE };
    }
    this.ctx.persist();
  }
  revenue() { return Pg.revenue(this.ctx.save, this.sim, PRICE); }

  /* -------- 遊客 -------- */
  actor(g, snap) {
    let a = this.actors.get(g.id);
    if (!a) {
      const obj = makeVisitor(g.id);
      this.ctx.scene.add(obj);
      a = { obj, x: OUTSIDE[0] + (g.id % 3 - 1) * 0.6, z: OUTSIDE[1], path: [], goal: null, speed: 0, gone: false };
      this.actors.set(g.id, a);
      if (snap) { const t = this.targetFor(g); if (t) { a.x = t[0]; a.z = t[1]; } }
      obj.position.set(a.x, 0, a.z);
    }
    return a;
  }
  queueSlot(st, k) { const q = QUEUE[st]; return [q.x + q.dx * k, q.z + q.dz * k]; }
  targetFor(g) {
    if (g.where === "queue") return this.queueSlot(g.station, this.sim.st[g.station].queue.indexOf(g.id));
    if (g.where === "walk") return this.queueSlot(g.walkTo, this.sim.st[g.walkTo].queue.length);
    if (g.where === "plaza") return [-4 + (g.id % 4), 8];
    if (g.where === "done" || g.where === "left") return OUTSIDE;
    return null;
  }
  seatFor(g) {
    const st = this.sim.st[g.station];
    const k = st.riders.indexOf(g.id);
    if (g.station === "carousel") {
      const h = this.dyn.carousel.horses[(k * 3 + 1) % 12];
      const p = h.horse.getWorldPosition(new THREE.Vector3());
      return [p.x, p.y + 0.15, p.z];
    }
    const cp = this.dyn.cups.cups[k % 3];
    const p = cp.spin.getWorldPosition(new THREE.Vector3());
    const ang = Math.floor(k / 3) * Math.PI;
    return [p.x + Math.cos(ang) * 0.35, 0.35, p.z + Math.sin(ang) * 0.35];
  }
  syncActors(dt) {
    const flags = { weeds: this.ctx.save.weeds, shortcut: this.ctx.save.shortcut, gate: true, visitor: true };
    this.sim.guests.forEach((g) => {
      if (g.where === "pending") return;
      const a = this.actor(g, false);
      if (a.gone) return;
      if (g.where === "ride") {
        const s = this.seatFor(g);
        a.x = s[0]; a.z = s[2]; a.obj.position.set(s[0], s[1] - 0.8, s[2]); a.path = []; a.goal = null;
        animateVisitor(a.obj, dt, 0);
        return;
      }
      const t = this.targetFor(g);
      if (!t) return;
      if (!a.goal || Math.hypot(a.goal[0] - t[0], a.goal[1] - t[1]) > 0.3) {
        a.goal = t;
        a.path = L.findPath(a.x, a.z, t[0], t[1], flags, 0.25) || [t];
      }
      let speed = 0;
      if (a.path.length) {
        const [px, pz] = a.path[0];
        const dx = px - a.x, dz = pz - a.z, d = Math.hypot(dx, dz);
        const v = 2.6 * dt;
        if (d <= v) { a.x = px; a.z = pz; a.path.shift(); }
        else { a.x += dx / d * v; a.z += dz / d * v; a.obj.rotation.y = Math.atan2(-dx, -dz); }
        speed = 2.6;
      }
      a.obj.position.set(a.x, 0, a.z);
      animateVisitor(a.obj, dt, speed);
      if ((g.where === "done" || g.where === "left") && !a.path.length && Math.hypot(a.x - OUTSIDE[0], a.z - OUTSIDE[1]) < 0.5) {
        a.gone = true; a.obj.visible = false;
      }
    });
  }
  dispose() { this.actors.forEach((a) => this.ctx.scene.remove(a.obj)); this.actors.clear(); }

  /* -------- 模擬推進（暫停、分頁隱藏、機件謎題時停表） -------- */
  update(dt, running) {
    if (running && !this.paused && !this.sim.over) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= 1 && n < 5) {
        this.acc -= 1; n++;
        const before = this.sim.guests.filter((g) => g.where !== "pending").length;
        Sim.advance(this.sim);
        const after = this.sim.guests.filter((g) => g.where !== "pending").length;
        if (after > before) { this.ctx.audio.stamp(); this.ctx.toast(after === 3 ? "閘門打開，首組 3 位從園外走進來。" : "又有 " + (after - before) + " 位入園。", 1800); }
        if (this.sim.t % 5 === 0 || this.sim.over) this.persist();
        if (this.sim.over) { this.persist(); this.ctx.onNightOver(this.sim.result); break; }
      }
    }
    this.syncActors(dt);
    this.animateRides(dt);
  }
  animateRides(dt) {
    const car = this.sim.st.carousel, cups = this.sim.st.cups;
    const c = this.dyn.carousel;
    if (car.status === "running") {
      c.rotor.rotation.y += dt * 0.9;
      c.horses.forEach((h, i) => { h.horse.position.y = 0.2 + Math.sin(performance.now() / 400 + i * 1.3) * 0.18; });
    }
    if (cups.status === "running") {
      this.dyn.cups.rotor.rotation.y += dt * 0.7;
      this.dyn.cups.cups.forEach((cp, i) => { cp.spin.rotation.y += dt * 3 * (Pg.CUPS_TARGET[i] === "L" ? 1 : -1); });
    }
  }

  /* -------- 介面 -------- */
  info() {
    const s = this.sim, st = Sim.stats(s);
    const left = Math.max(0, Sim.profile(s).endT - s.t);
    const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
    const entered = s.guests.filter((g) => g.where !== "pending").length;
    if (s.over) return "閉園　滿票 " + st.completed + "/" + Sim.profile(s).passTickets + "　收入 " + this.revenue();
    return "試營運 " + mm + ":" + ss + (this.paused ? "（暫停）" : "") +
      "　入園 " + entered + "/" + s.guests.length + "　滿票 " + st.completed + "/" + Sim.profile(s).passTickets + "　收入 " + this.revenue();
  }
  oldestWait(id) {
    let w = 0; this.sim.st[id].queue.forEach((gid) => { w = Math.max(w, this.sim.t - this.sim.guests[gid].queueSince); });
    return w;
  }
  labels() {
    return ["carousel", "cups"].map((id) => {
      const st = this.sim.st[id];
      const w = this.oldestWait(id);
      const warn = w >= Sim.profile(this.sim).amber;
      return {
        id, pos: STATION_LABEL[id], warn,
        html: (id === "carousel" ? "木馬" : "咖啡杯") + "　" + (st.status === "running" ? "運轉中" : "上車中") +
          '<br><span class="q">排隊 ' + st.queue.length + " 人</span>" + (warn ? '　<span class="w">等太久</span>' : ""),
        pick: this.movePick === id
      };
    });
  }
  tapLabel(id) {
    if (!this.movePick) {
      if (!this.sim.st[id].queue.length) { this.ctx.toast("這一站沒有人在排隊。", 1400); return; }
      this.movePick = id; this.ctx.toast("把隊尾的人分流到哪一站？點另一站。", 2000); return;
    }
    if (this.movePick === id) { this.movePick = null; return; }
    const r = Sim.apply(this.sim, { type: "move", from: this.movePick, to: id, n: Sim.MOVE_MAX });
    this.ctx.toast(r.ok ? "分流 " + r.moved + " 人到" + (id === "carousel" ? "木馬" : "咖啡杯") + "。" : r.error, 2000);
    this.movePick = null;
    this.persist();
  }
}
