/* 企劃 V3 第 09 節 checklist 中可以自動驗證的項目 */
"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var Sim = require("../nightshift/sim.js");
var Str = require("./strategies.js");

function firstLoads(s) {
  var before = s.runs.length;
  Sim.runUntil(s, 106);
  var runs = s.runs.slice(before);
  var car = runs.filter(function (r) { return r.st === "carousel"; })[0];
  var cups = runs.filter(function (r) { return r.st === "cups"; })[0];
  return { car: car, cups: cups, total: car.boarded + cups.boarded };
}

test("19:40 存檔：分流 0、3、6 人的第一輪載客分別為 11、14、14", function () {
  [[0, 11], [3, 14], [6, 14]].forEach(function (pair) {
    var s = Sim.scenario1940();
    if (pair[0]) assert.equal(Sim.apply(s, { type: "move", from: "carousel", to: "cups", n: pair[0] }).ok, true);
    var r = firstLoads(s);
    assert.equal(Sim.fmtTime(r.car.t), "19:45");
    assert.equal(Sim.fmtTime(r.cups.t), "19:45");
    assert.equal(r.total, pair[1], "move " + pair[0]);
  });
});

test("19:40 存檔：木馬是節電盤（8 人、1 電、12 分）", function () {
  var s = Sim.scenario1940();
  assert.deepEqual(s.st.carousel.stats, { power: 1, seats: 8, dur: 12 });
  assert.equal(s.st.carousel.queue.length, 18);
  assert.equal(s.st.cups.queue.length, 3);
  assert.equal(Sim.movable(s, "carousel", "cups").ids.length, 6);
});

test("分流預覽在副本上跑兩車，不消耗真實狀態", function () {
  var s = Sim.scenario1940();
  var snapshot = JSON.stringify(s);
  var p6 = Sim.previewMove(s, "carousel", "cups", 6);
  assert.equal(JSON.stringify(s), snapshot);
  assert.equal(p6.extraNow, 3);
  assert.equal(p6.nextFree, 0);
  assert.equal(p6.delayed, 3);
  assert.equal(p6.text, "本班多載 3｜下班剩 0 席｜3 位轉乘客可能延後");
  var p3 = Sim.previewMove(s, "carousel", "cups", 3);
  assert.equal(p3.extraNow, 3);
  assert.equal(p3.delayed, 0);
});

test("移動不洗掉等待時間", function () {
  var s = Sim.scenario1940();
  var ids = Sim.movable(s, "carousel", "cups").ids.slice(0, 3);
  var since = ids.map(function (id) { return s.guests[id].queueSince; });
  Sim.apply(s, { type: "move", from: "carousel", to: "cups", n: 3 });
  Sim.runUntil(s, 103);
  ids.forEach(function (id, i) {
    var g = s.guests[id];
    assert.equal(g.where, "queue");
    assert.equal(g.station, "cups");
    assert.equal(g.queueSince, since[i]);
  });
});

test("分流到不合格的站會說明原因", function () {
  var s = Sim.scenario1940();
  // 咖啡杯隊伍都是 0 章自由票，可以去木馬；把木馬前 12 位（接力木馬→杯、已搭過杯的指定木馬）留在原地
  var r = Sim.movable(s, "carousel", "cups");
  assert.equal(r.ids.length, 6);
  // 讓一位已搭過咖啡杯的客人單獨在杯站排隊，再試著把他送回杯站以外的地方
  var s2 = Sim.createNight(5);
  var g = s2.guests[0];
  g.ticket = { type: "free", a: null, b: null };
  g.stamps = ["carousel"];
  g.where = "queue"; g.station = "cups"; g.queueSince = 0;
  s2.st.cups.queue = [g.id];
  var res = Sim.apply(s2, { type: "move", from: "cups", to: "carousel", n: 1 });
  assert.equal(res.ok, false);
  assert.equal(res.error, "這組已搭過木馬");
});

function playAll(seed, strategyName) {
  var s = Str.play(seed, Str.STRATEGIES[strategyName]);
  return s;
}

test("同一設施不重複蓋章，客人不會同時存在兩條隊伍", function () {
  [1, 2, 3].forEach(function (seed) {
    Object.keys(Str.STRATEGIES).forEach(function (name) {
      var s = Sim.createNight(seed);
      var strat = Str.STRATEGIES[name];
      for (var guard = 0; guard < 5000; guard++) {
        if (s.pending) { Sim.apply(s, Str.decide(s, strat.choice)); continue; }
        strat.tick(s).forEach(function (c) { Sim.apply(s, c); });
        // 每分鐘檢查
        var seen = {};
        Sim.STATIONS.forEach(function (id) {
          s.st[id].queue.forEach(function (gid) {
            assert.equal(seen[gid], undefined, "guest " + gid + " in two queues at " + s.t);
            seen[gid] = id;
            assert.equal(s.guests[gid].where, "queue");
            assert.equal(s.guests[gid].station, id);
          });
          s.st[id].riders.forEach(function (gid) {
            assert.equal(seen[gid], undefined, "guest " + gid + " riding and queued at " + s.t);
            seen[gid] = "ride:" + id;
          });
        });
        if (!Sim.advance(s)) { if (s.over) break; }
      }
      s.guests.forEach(function (g) {
        var uniq = {};
        g.stamps.forEach(function (st) {
          assert.equal(uniq[st], undefined, "duplicate stamp " + st + " for guest " + g.id);
          uniq[st] = true;
        });
        assert.ok(g.stamps.length <= 2);
        if (g.where === "done") assert.equal(g.stamps.length, 2);
      });
    });
  });
});

test("票孔規則：指定票、接力票", function () {
  var g = { stamps: [], ticket: { type: "des", a: "ferris" } };
  assert.equal(Sim.canRide(g, "carousel"), true);
  g.stamps = ["carousel"];
  assert.equal(Sim.canRide(g, "cups"), false);
  assert.equal(Sim.canRide(g, "ferris"), true);
  var r = { stamps: [], ticket: { type: "relay", a: "cups", b: "ferris" } };
  assert.equal(Sim.canRide(r, "ferris"), false);
  assert.equal(Sim.canRide(r, "cups"), true);
  r.stamps = ["cups"];
  assert.equal(Sim.canRide(r, "ferris"), true);
  assert.equal(Sim.canRide(r, "carousel"), false);
});

test("待決定事項（維修、選委託）期間時間不前進", function () {
  var s = Sim.createNight(7);
  Sim.runUntil(s, 200);
  assert.equal(s.t, 30);
  assert.equal(s.pending.type, "repairCarousel");
  for (var i = 0; i < 50; i++) assert.equal(Sim.advance(s), false);
  assert.equal(s.t, 30);
  var bad = Sim.apply(s, { type: "repair", station: "carousel", module: "eco", solution: [] });
  assert.equal(bad.ok, false);
  var ok = Sim.apply(s, { type: "repair", station: "carousel", module: "eco", solution: Str.CAR_SOLUTION });
  assert.equal(ok.ok, true);
  assert.equal(Sim.advance(s), true);
  assert.equal(s.t, 31);
});

test("咖啡杯維修在原型中上鎖", function () {
  var s = Sim.createNight(7);
  Sim.runUntil(s, 200);
  var r = Sim.apply(s, { type: "repair", station: "cups", module: "fast", solution: [] });
  assert.equal(r.ok, false);
});

test("相同種子＋相同指令序列可重現結果", function () {
  [1, 2, 3].forEach(function (seed) {
    var s = playAll(seed, "protectLast");
    var again = Sim.replay(seed, s.log);
    assert.equal(again.over, true);
    assert.deepEqual(again.result, s.result);
    assert.equal(JSON.stringify(again.guests), JSON.stringify(s.guests));
  });
});

test("四個策略跑三個種子；每個種子至少一條可通關指令紀錄", function () {
  var table = {};
  [1, 2, 3].forEach(function (seed) {
    var anyPass = false;
    Object.keys(Str.STRATEGIES).forEach(function (name) {
      var s = playAll(seed, name);
      table[name] = table[name] || [];
      table[name].push(s.result.completed + "/" + s.result.lastRunBoarded + (s.result.pass ? "✓" : "✗"));
      if (s.result.pass) {
        anyPass = true;
        assert.equal(Sim.replay(seed, s.log).result.pass, true, "pass log must replay");
      }
    });
    assert.ok(anyPass, "seed " + seed + " has no winning command log");
  });
  // 平衡警訊：同一策略在三個種子全勝而且滿 95 張 → 需要重調票型與供電
  Object.keys(table).forEach(function (name) {
    var allWinHigh = table[name].every(function (x) { return /✓$/.test(x) && parseInt(x, 10) >= 95; });
    assert.equal(allWinHigh, false, name + " wins every seed with 95+ tickets: retune");
  });
  console.log("strategy table (tickets/last-run):", JSON.stringify(table));
});

test("末班 21:45 發車，22:00 抵達仍算進結算", function () {
  var s = playAll(2, "protectLast");
  assert.equal(s.result.lastRun.t, Sim.LAST_RUN_T);
  var lastRun = s.runs.filter(function (r) { return r.last; })[0];
  assert.ok(lastRun);
  assert.ok(s.guests.some(function (g) { return g.doneAt === Sim.END_T; }));
});

test("木馬連動盤：月盤帶動花盤；標準題兩步可解，教學題一步可解", function () {
  var p = Sim.linkage.create("standard");
  assert.deepEqual(p.pos, [1, 3, 3]);
  var r = Sim.linkage.turn(p, 1, -1);
  assert.deepEqual(r.pos, [1, 2, 2]);
  assert.deepEqual(Sim.linkage.turn(p, 2, 1).pos, [1, 3, 4]);
  assert.equal(Sim.linkage.solve("standard").length, 2);
  assert.equal(Sim.linkage.solve("tutorial").length, 1);
  assert.equal(Sim.linkage.check([[1, -1], [2, 1]]), true);
  assert.equal(Sim.linkage.check([[2, -1]]), false);
});

test("摩天輪配重：每個種子都可解、至少要換兩次、鎖住的艙不能動", function () {
  for (var seed = 1; seed <= 30; seed++) {
    var pz = Sim.weights.forSeed(seed);
    assert.equal(Sim.weights.solved(pz.w), false);
    var sol = Sim.weights.solve(pz);
    assert.ok(sol && sol.length >= 2);
    assert.equal(Sim.weights.check(pz, sol), true);
    var copy = { w: pz.w.slice(), locked: pz.locked };
    assert.equal(Sim.weights.swap(copy, pz.locked, (pz.locked + 1) % 6), false);
  }
});

test("電力不足只暫緩發車，運轉中的耗電永遠不超過上限", function () {
  var s = Sim.createNight(3);
  var strat = Str.STRATEGIES.capacity;
  for (var guard = 0; guard < 5000; guard++) {
    if (s.pending) { Sim.apply(s, Str.decide(s, strat.choice)); continue; }
    strat.tick(s).forEach(function (c) { Sim.apply(s, c); });
    assert.ok(Sim.powerUsed(s) <= Sim.powerCap(s), "power over cap at " + s.t);
    if (!Sim.advance(s)) { if (s.over) break; }
  }
  assert.equal(s.over, true);
});
