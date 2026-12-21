/* V5 本園：配置／碰撞／尋路、進度與開門驗收、第一夜調度、舊存檔相容 */
"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var L = require("../park/layout.js");
var Pg = require("../park/progress.js");
var Sim = require("../nightshift/sim.js");

function allRoutes() { return { entranceToCarousel: true, carouselToCups: true, cupsToEntrance: true }; }
function readySave() {
  var s = Pg.defaults();
  s.carouselTest = true; s.cupsTest = true; s.ticket = 3; s.weeds = true; s.shortcut = true;
  return s;
}

test("側門走到 R01 工作位約 5～8 秒（步行 2.3 m/s）", function () {
  var sp = L.SPOTS.spawn, w = L.interactable("r01").work;
  var path = L.findPath(sp.x, sp.z, w[0], w[1], {});
  assert.ok(path, "找得到路");
  var secs = L.pathLength(sp.x, sp.z, path) / 2.3 + 0.2;
  assert.ok(secs >= 5 && secs <= 8, "實際 " + secs.toFixed(2) + " 秒");
});

test("人物不穿欄杆：往外圍、樹籬、木馬底座直衝都被擋住並沿牆滑行", function () {
  var r = L.PLAYER_R;
  // 往東撞外圍
  var p = [12, 5];
  for (var i = 0; i < 200; i++) p = L.move(p[0], p[1], 0.1, 0.02, r, {});
  assert.ok(p[0] <= 14 - r + 1e-6, "停在圍籬內 x=" + p[0]);
  assert.ok(p[1] > 5.5, "沿圍籬滑行 z=" + p[1]);
  // 往西撞樹籬（雜草未清時穿不過走廊）
  p = [-7, -1];
  for (i = 0; i < 200; i++) p = L.move(p[0], p[1], -0.1, 0, r, {});
  assert.ok(p[0] > -8.2, "雜草擋住 x=" + p[0]);
  // 往木馬中心衝
  p = [0, 6];
  for (i = 0; i < 200; i++) p = L.move(p[0], p[1], 0, -0.1, r, {});
  assert.ok(L.dist(p[0], p[1], 0, -1) >= 4.15 + r - 1e-6);
  // 玩家走不出已打開的大門
  p = [0, 18];
  for (i = 0; i < 200; i++) p = L.move(p[0], p[1], 0, 0.1, r, { gate: true });
  assert.ok(p[1] <= 20 - r + 1e-6);
});

test("高速移動也不會穿透（子步進）", function () {
  var p = L.move(12.5, 5, 3, 0, L.PLAYER_R, {});
  assert.ok(p[0] < 14);
});

test("路線：雜草、捷徑柵門決定是否接通", function () {
  assert.deepEqual(L.routeStatus({}), { entranceToCarousel: true, carouselToCups: false, cupsToEntrance: false, ok: false });
  assert.equal(L.routeStatus({ weeds: true }).cupsToEntrance, false);
  assert.equal(L.routeStatus({ weeds: true, shortcut: true }).ok, true);
});

test("互動點：隔著樹籬看不到柵門的另一側", function () {
  var it = L.interactable("shortcut");
  var ig = {}; ig[it.ignore] = 1;
  assert.equal(L.lineOfSight(-9.8, 13.4, it.anchor[0], it.anchor[2], {}, ig), true);
  assert.equal(L.lineOfSight(-6, 9, -12, 9, {}, {}), false);
});

test("每個工作位都走得到（未清雜草時咖啡杯與捷徑除外）", function () {
  var sp = L.SPOTS.spawn;
  L.INTERACTABLES.forEach(function (it) {
    var p = L.findPath(sp.x, sp.z, it.work[0], it.work[1], { weeds: true, shortcut: true });
    assert.ok(p, it.id);
    assert.ok(L.clearance(it.work[0], it.work[1], { weeds: true }) > L.PLAYER_R, it.id + " 工作位有空間");
  });
  assert.equal(L.findPath(sp.x, sp.z, -11.45, -1, {}), null, "雜草未清到不了咖啡杯");
});

test("R01 箱左淨空 0.85 m、前方 1.8 m 工作區", function () {
  var b = L.BOXES.filter(function (x) { return x[4] === "panel"; })[0];
  for (var z = b[1]; z <= b[3]; z += 0.1) assert.ok(L.clearance(b[0] - 0.85, z, {}, { panel: 1 }) >= 0, "左側 z=" + z);
  for (var x = 4.3; x <= 5.3; x += 0.2) assert.ok(L.clearance(x, b[3] + 1.8, {}, { panel: 1 }) > 0);
});

test("零遊客零收入：只修木馬、兩站未試車、路徑斷開、門未開", function () {
  var cases = [];
  var a = Pg.defaults(); a.carouselTest = true; cases.push(["只修木馬", a]);
  var b = readySave(); b.carouselTest = false; b.cupsTest = false; cases.push(["兩站未試車", b]);
  var c = readySave(); c.weeds = false; cases.push(["路徑斷開", c]);
  var d = readySave(); cases.push(["門未開", d]);
  cases.forEach(function (cs) {
    var s = cs[1];
    var route = L.routeStatus({ weeds: s.weeds, shortcut: s.shortcut });
    assert.equal(Pg.visitorsAllowed(s), false, cs[0]);
    assert.equal(Pg.revenue(s, null), 0, cs[0]);
    if (cs[0] !== "門未開") assert.equal(Pg.openGate(s, 7, route).ok, false, cs[0] + " 開不了門");
    assert.equal(s.session, null, cs[0]);
  });
});

test("開門：建立唯一場次；連點與重讀存檔不多生人", function () {
  var s = readySave();
  var route = L.routeStatus({ weeds: true, shortcut: true });
  var r1 = Pg.openGate(s, 12345, route);
  assert.ok(r1.ok && !r1.again);
  var id = s.session.id;
  var r2 = Pg.openGate(s, 999, route);
  assert.ok(r2.again);
  assert.equal(s.session.id, id);
  // 跑到 40 秒（第二批入園後）存檔
  var sim = Sim.createNight(s.session.seed, { profile: "first", session: id });
  Sim.runUntil(sim, 40);
  var entered = sim.guests.filter(function (g) { return g.where !== "pending"; }).length;
  assert.equal(entered, 8);
  s.session.t = sim.t; s.session.log = sim.log;
  // 重讀存檔：JSON 來回、再開門一次
  var s2 = Pg.normalize(JSON.parse(JSON.stringify(s)));
  assert.equal(Pg.openGate(s2, 1, route).again, true);
  var re = Sim.replay(s2.session.seed, s2.session.log, { profile: "first", until: s2.session.t });
  assert.equal(re.guests.filter(function (g) { return g.where !== "pending"; }).length, entered);
  assert.equal(re.guests.length, 24);
  assert.equal(Pg.revenue(s2, re, 10), 80);
});

test("第一夜：3 分鐘、0/35/80/120 秒入園 3/5/8/8 人、木馬 8 席、杯 6 席", function () {
  var sim = Sim.createNight(5, { profile: "first" });
  assert.equal(Sim.profile(sim).endT, 180);
  assert.deepEqual(Sim.profile(sim).batches.map(function (b) { return [b.t, b.n]; }), [[0, 3], [35, 5], [80, 8], [120, 8]]);
  assert.equal(sim.st.carousel.stats.seats, 8);
  assert.equal(sim.st.cups.stats.seats, 6);
  assert.equal(sim.st.ferris.open, false);
  var seen = [];
  while (Sim.advance(sim)) seen.push(sim.guests.filter(function (g) { return g.where !== "pending"; }).length);
  assert.equal(seen[0], 3);
  assert.equal(sim.result.total, 24);
  assert.equal(sim.result.passTickets, 18);
  // 每位客人兩站都搭過才算滿票
  sim.guests.filter(function (g) { return g.where === "done"; }).forEach(function (g) {
    assert.deepEqual(g.stamps.slice().sort(), ["carousel", "cups"]);
  });
});

test("第一夜：不操作與故意全擠一站的結果（數值記錄）", function () {
  var noop = [], crowd = [];
  for (var seed = 1; seed <= 10; seed++) {
    var a = Sim.replay(seed, [], { profile: "first" });
    noop.push(a.result.completed);
    // 全擠木馬：入口指示牌指木馬，木馬搭完也指回木馬（不可能），咖啡杯指示牌指木馬
    var b = Sim.createNight(seed, { profile: "first" });
    Sim.apply(b, { type: "sign", from: "entrance", to: "carousel" });
    Sim.apply(b, { type: "sign", from: "cups", to: "carousel" });
    while (Sim.advance(b)) { /* */ }
    crowd.push(b.result.completed);
  }
  // 記錄而非斷言平衡：第一夜是教學，預期不操作也能過
  console.log("第一夜滿票（10 種子）不操作:", noop.join(","), "全擠木馬:", crowd.join(","));
  assert.ok(noop.every(function (n) { return n >= 0 && n <= 24; }));
});

test("V3 標準夜班不受設定檔影響", function () {
  var s = Sim.createNight(3);
  assert.equal(s.profile, "standard");
  assert.equal(Sim.profile(s).endT, 240);
  assert.equal(s.guests.length, 100);
});

test("舊存檔：修過的設施保留，只補試車與入場條件", function () {
  var s = Pg.migrate({ opened: [true, true, false, false, false, false], coins: 300 }, false);
  assert.equal(s.r01.solved, true);
  assert.equal(s.linkageDone, true);
  assert.deepEqual(s.cups.dirs, Pg.CUPS_TARGET);
  assert.equal(s.carouselTest, false);
  assert.equal(s.cupsTest, false);
  assert.equal(s.ticket, 0);
  assert.equal(s.zones.main.opened, false);
  assert.equal(s.session, null);
  assert.equal(Pg.stage(s), "power");
});

test("舊存檔：有通關紀錄的區域視為曾開門，但不產生場次", function () {
  var s = Pg.migrate({ opened: [true, true, true, true, true, true], festivalDone: true }, false);
  assert.equal(s.zones.main.legacyOpened, true);
  assert.equal(s.session, null);
  assert.equal(Pg.stage(s), "reopened");
  var n = Pg.migrate(null, true);
  assert.equal(n.zones.main.legacyOpened, true);
  var fresh = Pg.migrate(null, false);
  assert.deepEqual(fresh, Pg.defaults());
});

test("咖啡杯：右右右 → 左右左，翻兩側即可；翻中盤三杯一起反轉", function () {
  var s = Pg.defaults();
  Pg.cupsFlip(s, "mid");
  assert.deepEqual(s.cups.dirs, ["L", "L", "L"]);
  Pg.cupsUndo(s);
  Pg.cupsFlip(s, "left"); Pg.cupsFlip(s, "right");
  assert.equal(Pg.cupsSolved(s), true);
  assert.equal(Pg.cupsTry(s), true);
  assert.equal(Pg.cupsFlip(s, "mid"), false, "試車通過後鎖定");
});

test("票機：咖啡杯試車前沒有電；三步依序", function () {
  var s = Pg.defaults();
  assert.equal(Pg.ticketNext(s).ok, false);
  s.cupsTest = true;
  assert.equal(Pg.ticketNext(s).step, "清出票槽");
  assert.equal(Pg.ticketNext(s).step, "放入票芯");
  var r = Pg.ticketNext(s);
  assert.equal(r.step, "壓印測試票"); assert.equal(r.done, true);
  assert.equal(Pg.ticketNext(s).ok, false);
});

test("木馬連動盤沿用 V3：1、3、3 → 1、2、3（月盤左移、花盤右移）", function () {
  var p = Sim.linkage.create("standard");
  Sim.linkage.apply(p, 1, -1);
  Sim.linkage.apply(p, 2, 1);
  assert.equal(Sim.linkage.solved(p.pos), true);
});

test("讀檔時若停在按住測試，回到編輯狀態", function () {
  var s = Pg.defaults();
  s.r01.mode = "test";
  assert.equal(Pg.normalize(JSON.parse(JSON.stringify(s))).r01.mode, "off");
});
