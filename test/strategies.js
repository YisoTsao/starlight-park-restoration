/* 四種測試策略（企劃 V3 第 09 節）：無操作、全分流、只衝運力、提前保末班。
 * 策略只透過 apply() 下指令，產生的指令紀錄可以用 replay() 原樣重現。 */
"use strict";
var Sim = require("../nightshift/sim.js");

var CAR_SOLUTION = Sim.linkage.solve("standard");

function decide(s, choice) {
  var p = s.pending;
  if (!p) return null;
  if (p.type === "repairCarousel")
    return { type: "repair", station: "carousel", module: choice.carousel, solution: CAR_SOLUTION };
  if (p.type === "repairFerris")
    return { type: "repair", station: "ferris", module: choice.ferris, solution: Sim.weights.solve(Sim.weights.forSeed(s.seed)) };
  if (p.type === "commission") return { type: "commission", pick: choice.commission };
  if (p.type === "reserve") return { type: "reserve", n: choice.reserve(s) };
  return null;
}

/* 把最長的隊伍往可接的短隊伍分流（每分鐘最多一次） */
function balance(s, threshold) {
  var ids = Sim.STATIONS.filter(function (id) { return s.st[id].open; });
  var best = null;
  ids.forEach(function (a) {
    ids.forEach(function (b) {
      if (a === b) return;
      var A = s.st[a], B = s.st[b];
      if (B.stopped) return;
      var capA = A.queue.length / A.stats.seats, capB = B.queue.length / B.stats.seats;
      var diff = capA - capB;
      if (diff < threshold) return;
      var mv = Sim.movable(s, a, b).ids.length;
      if (!mv) return;
      if (!best || diff > best.diff) best = { from: a, to: b, diff: diff, mv: mv };
    });
  });
  if (!best) return null;
  return { type: "move", from: best.from, to: best.to, n: Math.min(Sim.MOVE_MAX, best.mv) };
}

var STRATEGIES = {
  /* 無操作：只做必要的決定，一律選第一個選項，不分流、不改指示牌 */
  noop: {
    choice: { carousel: "seats", ferris: "eco", commission: "grad", reserve: function () { return 0; } },
    tick: function () { return []; }
  },
  /* 全分流：只要有隊伍比較長就分 6 人過去 */
  allSplit: {
    choice: { carousel: "seats", ferris: "eco", commission: "grad", reserve: function () { return 0; } },
    tick: function (s) {
      var out = [];
      if (s.t === 0) out.push({ type: "sign", from: "entrance", to: null });
      var m = balance(s, 0.01);
      if (m) out.push(m);
      return out;
    }
  },
  /* 只衝運力：選最大座位的模組、入口自動分配，不管末班 */
  capacity: {
    choice: { carousel: "seats", ferris: "pano", commission: "grad", reserve: function () { return 0; } },
    tick: function (s) {
      var out = [];
      if (s.t === 0) out.push({ type: "sign", from: "entrance", to: null });
      var m = balance(s, 1.0);
      if (m) out.push(m);
      return out;
    }
  },
  /* 提前保末班：節電木馬、全景摩天輪；20:30 起入口先送木馬/咖啡杯、兩站指示牌指向摩天輪，
   * 讓晚到的人第二章蓋摩天輪；21:20 預約滿座 */
  protectLast: {
    choice: {
      carousel: "eco", ferris: "pano", commission: "photo",
      reserve: function (s) { return s.st.ferris.stats.seats; }
    },
    tick: function (s) {
      var out = [];
      if (s.t === 0) out.push({ type: "sign", from: "entrance", to: null });
      if (s.t === 150) {
        out.push({ type: "sign", from: "entrance", to: "carousel" });
        out.push({ type: "sign", from: "carousel", to: "ferris" });
        out.push({ type: "sign", from: "cups", to: "ferris" });
      }
      if (s.battery.held && s.t >= 120) out.push({ type: "battery" });
      var m = balance(s, 1.0);
      if (m && !(s.t >= 150 && m.to === "ferris" && m.from !== "ferris")) out.push(m);
      return out;
    }
  }
};

function play(seed, strategy, opts) {
  var s = opts && opts.state ? Sim.cloneState(opts.state) : Sim.createNight(seed, opts);
  for (var guard = 0; guard < 5000; guard++) {
    if (s.pending) {
      var d = decide(s, strategy.choice);
      var r = Sim.apply(s, d);
      if (!r.ok) throw new Error("decision failed: " + r.error + " " + JSON.stringify(d));
      continue;
    }
    strategy.tick(s).forEach(function (cmd) { Sim.apply(s, cmd); });
    if (!Sim.advance(s)) {
      if (s.over) break;
      if (!s.pending) throw new Error("stuck at " + s.t);
    }
  }
  return s;
}

module.exports = { STRATEGIES: STRATEGIES, play: play, decide: decide, CAR_SOLUTION: CAR_SOLUTION };
