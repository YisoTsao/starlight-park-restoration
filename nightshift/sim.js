/* 星光樂園修復社 V3 夜班原型 — 純模擬（無 DOM、無 three.js）
 *
 * 設計原則（企劃 V3 第 09 節）：
 * - 模擬是純資料 + 純函式，固定時間步（1 步 = 1 園內分鐘），渲染完全分離。
 * - 狀態包含：夜班種子、分鐘、票孔、排隊起點、預約、路線、車次、電力、零件（改裝模組）、事件游標。
 * - 相同種子 + 相同指令序列必定得到相同結果（亂數狀態存在 state 內）。
 * - 預覽一律在 cloneState() 的副本上跑，不會消耗真實資源。
 *
 * 時間軸：t = 0 代表 18:00，t = 240 代表 22:00。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NightSim = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var STATIONS = ["carousel", "cups", "ferris"];
  var NAMES = { carousel: "木馬", cups: "咖啡杯", ferris: "摩天輪", entrance: "入口" };
  var NAMES_EN = { carousel: "Carousel", cups: "Teacups", ferris: "Ferris Wheel", entrance: "Entrance" };
  var END_T = 240;            // 22:00
  var LAST_RUN_T = 225;       // 21:45 末班登車
  var TOTAL_POWER = 5;        // 第一版原型：5 格電
  var LEAVE_AFTER = 40;       // 排隊滿 40 園內分鐘未登車就離場
  var AMBER_AFTER = 25;       // 排隊滿 25 分變琥珀
  var MOVE_COST = 2;          // 分流移動耗 2 園內分鐘
  var MOVE_MAX = 6;           // 每次最多 6 人
  var WALK = 1;               // 搭完後走到下一站 1 分鐘
  var GATHER = 5;             // 空站有人來時，5 分鐘上車後發車
  var TURN = 5;               // 回站後下車＋上車 5 分鐘才發下一班（V3 表格未列，平衡需要；見 docs/night-shift-prototype.md）
  var BATTERY_MINUTES = 15;
  /* 可調的平衡數值（企劃中的待測設計值），存進 state.tune 讓重播一致 */
  var DEFAULT_TUNE = { leave: LEAVE_AFTER, walk: WALK, gather: GATHER, turn: TURN };

  var BASE = {
    carousel: { power: 2, seats: 8, dur: 10 },
    cups: { power: 1, seats: 6, dur: 10 },
    ferris: { power: 3, seats: 12, dur: 15 }
  };
  var MODULES = {
    carousel: {
      seats: { id: "seats", name: "加座盤", nameEn: "Extra-seat plate", power: 3, seats: 12, dur: 10 },
      eco: { id: "eco", name: "節電盤", nameEn: "Power-saver plate", power: 1, seats: 8, dur: 12 }
    },
    cups: { // 第一版原型上鎖（標「下一版」）
      fast: { id: "fast", name: "快轉", nameEn: "Fast spin", power: 2, seats: 6, dur: 7, locked: true },
      hold: { id: "hold", name: "保留 3 席", nameEn: "Hold 3 seats", power: 1, seats: 6, dur: 10, locked: true }
    },
    ferris: {
      eco: { id: "eco", name: "節電型", nameEn: "Power-saver", power: 2, seats: 8, dur: 15 },
      pano: { id: "pano", name: "全景型", nameEn: "Panorama", power: 3, seats: 12, dur: 15 }
    }
  };

  /* 入園批次（第 03 節），各批票型（第 04 節：50 自由 / 30 指定 / 20 接力，每批一半自由票） */
  var BATCHES = [
    { t: 0, n: 20, free: 10, des: 6, relay: 4, early: true },
    { t: 30, n: 20, free: 10, des: 6, relay: 4, early: true },
    { t: 75, n: 20, free: 10, des: 6, relay: 4, early: true },
    { t: 120, n: 24, free: 12, des: 7, relay: 5, early: false },
    { t: 165, n: 16, free: 8, des: 5, relay: 3, early: false }
  ];

  /* 需要玩家決定才會繼續的時刻（期間全園停表） */
  var EVENTS = [
    { t: 30, type: "repairCarousel" },  // 18:30 選哪座設施進維修（原型只開放木馬）
    { t: 75, type: "commission" },      // 19:15 兩張團體委託選一張
    { t: 120, type: "repairFerris" },   // 20:00 修摩天輪並選末班配置
    { t: 200, type: "reserve" }         // 21:20 開放末班預約
  ];
  /* 只給畫面用的提示時刻（自動暫停，模擬不需要指令） */
  var SOFT_EVENTS = [
    { t: 0, type: "intro" },
    { t: 100, type: "preview" },   // 19:40 預告下一波
    { t: 220, type: "lastCheck" }  // 21:40 末班檢查
  ];

  /* 夜班設定檔。standard = V3 四小時夜班（1 步 = 1 園內分鐘）。
   * first = V5 第 03 節第一夜教學：3 分鐘營業段，1 步 = 1 秒，只開木馬與咖啡杯，
   * 0、35、80、120 秒入園 3、5、8、8 人；每站約 15 秒一班（行駛 12＋上下車 3），站間 4 秒，
   * 等候 35 秒提醒、50 秒離開；24 人滿 18 張過關。數值是 V5 的設計起點，之後依試玩調整。 */
  var PROFILES = {
    standard: {
      id: "standard", unit: "min", endT: END_T, batches: BATCHES, events: EVENTS, softEvents: SOFT_EVENTS,
      base: BASE, open: { carousel: true, cups: true, ferris: false }, tune: DEFAULT_TUNE,
      amber: AMBER_AFTER, moveCost: MOVE_COST, passTickets: 80, needLastRun: true
    },
    first: {
      id: "first", unit: "s", endT: 180,
      batches: [
        { t: 0, n: 3, free: 2, des: 1, relay: 0, early: true },
        { t: 35, n: 5, free: 3, des: 1, relay: 1, early: true },
        { t: 80, n: 8, free: 4, des: 2, relay: 2, early: true },
        { t: 120, n: 8, free: 4, des: 2, relay: 2, early: true }
      ],
      events: [], softEvents: [],
      base: {
        carousel: { power: 0, seats: 8, dur: 12 },
        cups: { power: 0, seats: 6, dur: 12 },
        ferris: { power: 0, seats: 12, dur: 15 }
      },
      open: { carousel: true, cups: true, ferris: false },
      tune: { leave: 50, walk: 4, gather: 3, turn: 3 },
      amber: 35, moveCost: 4, passTickets: 18, needLastRun: false
    }
  };
  function P(s) { return PROFILES[(s && s.profile) || "standard"] || PROFILES.standard; }

  var COMMISSIONS = {
    grad: { id: "grad", name: "畢業旅行團", nameEn: "School trip", target: "carousel",
      desc: "20:00 的 7 位指定票全指定木馬；完成 6 張以上加 5 枚金色票根。" },
    photo: { id: "photo", name: "星光攝影團", nameEn: "Photo club", target: "ferris",
      desc: "20:00 的 7 位指定票全指定摩天輪；完成 6 張以上加 5 枚金色票根。" }
  };

  /* ---------------- 亂數（狀態存在 state.rng，可複製可重現） ---------------- */
  function rngNext(s) {
    var a = s.rng | 0;
    a = (a + 0x6D2B79F5) | 0;
    s.rng = a;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rngInt(s, n) { return Math.floor(rngNext(s) * n); }
  function shuffle(s, arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = rngInt(s, i + 1);
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  function fmtTime(t) {
    var m = 18 * 60 + t;
    var h = Math.floor(m / 60), mm = m % 60;
    return h + ":" + (mm < 10 ? "0" : "") + mm;
  }

  /* ---------------- 票孔規則 ---------------- */
  function canRide(g, st) {
    if (g.stamps.length >= 2) return false;
    if (g.stamps.indexOf(st) >= 0) return false;
    var tk = g.ticket;
    if (tk.type === "free") return true;
    if (tk.type === "des") {
      if (g.stamps.length === 0) return true;
      return g.stamps[0] === tk.a ? true : st === tk.a;
    }
    if (tk.type === "relay") return g.stamps.length === 0 ? st === tk.a : st === tk.b;
    return false;
  }
  function rideRefusal(g, st) {
    if (g.stamps.indexOf(st) >= 0) return "這組已搭過" + NAMES[st];
    if (g.stamps.length >= 2) return "這組的票已蓋滿";
    return "這組的票不能接著搭" + NAMES[st];
  }

  /* ---------------- 建立夜班 ---------------- */
  function makeStation(id, open, base) {
    base = base || BASE;
    return {
      id: id, open: open, module: null,
      stats: { power: base[id].power, seats: base[id].seats, dur: base[id].dur },
      queue: [], status: "idle", riders: [], runEnds: -1, runPower: 0, runStart: -1,
      nextDepart: null, stopAfter: false, stopped: false, powerWait: false, departures: 0
    };
  }

  function genTickets(s) {
    var guests = [];
    P(s).batches.forEach(function (b, bi) {
      var types = [];
      var i;
      for (i = 0; i < b.free; i++) types.push("free");
      for (i = 0; i < b.des; i++) types.push("des");
      for (i = 0; i < b.relay; i++) types.push("relay");
      shuffle(s, types);
      var pool = b.early ? ["carousel", "cups"] : ["carousel", "cups", "ferris"];
      types.forEach(function (type) {
        var tk = { type: type, a: null, b: null };
        if (type === "des") tk.a = pool[rngInt(s, pool.length)];
        if (type === "relay") {
          var a = pool[rngInt(s, pool.length)];
          var rest = pool.filter(function (x) { return x !== a; });
          tk.a = a; tk.b = rest[rngInt(s, rest.length)];
        }
        guests.push({
          id: guests.length, batch: bi, ticket: tk, stamps: [], where: "pending", station: null,
          queueSince: -1, walkTo: null, walkArrive: -1, reserved: false, doneAt: -1, leftAt: -1,
          commission: false, firstRideAt: -1
        });
      });
    });
    return guests;
  }

  function createNight(seed, opts) {
    opts = opts || {};
    var s = {
      version: 1, seed: seed >>> 0, rng: (seed >>> 0) || 1, t: 0,
      guests: [], st: {},
      entranceSign: "carousel",
      signs: { carousel: null, cups: null, ferris: null },
      powerTotal: TOTAL_POWER, battery: { held: 0, until: -1 }, streak: 0,
      cursor: 0, pending: null, over: false,
      reservation: { n: 0, active: false, done: false },
      commission: null, gold: 0, commissionBonus: 0,
      repairs: { carousel: null, ferris: null },
      runs: [], lastRun: null, notes: [], log: [], result: null,
      scenario: opts.scenario || "standard",
      profile: PROFILES[opts.profile] ? opts.profile : "standard",
      session: opts.session || null
    };
    var prof = P(s);
    s.tune = Object.assign({}, prof.tune, opts.tune || {});
    STATIONS.forEach(function (id) { s.st[id] = makeStation(id, !!prof.open[id], prof.base); });
    s.guests = genTickets(s);
    return s;
  }

  function cloneState(s) { return JSON.parse(JSON.stringify(s)); }

  /* ---------------- 預測與路線選擇 ---------------- */
  function incomingCount(s, stId) {
    var n = 0;
    for (var i = 0; i < s.guests.length; i++) {
      var g = s.guests[i];
      if (g.where === "walk" && g.walkTo === stId) n++;
    }
    return n;
  }
  function predictBoard(s, stId) {
    var st = s.st[stId];
    var base;
    if (st.status === "running") base = st.runEnds - s.t;
    else if (st.nextDepart != null) base = Math.max(0, st.nextDepart - s.t);
    else base = s.tune.gather;
    var ahead = st.queue.length + incomingCount(s, stId);
    var p = base + Math.floor(ahead / st.stats.seats) * (st.stats.dur + s.tune.turn);
    if (st.stopped || st.stopAfter) p += 1000;
    return p;
  }
  function chooseStation(s, g, signTo) {
    var cands = STATIONS.filter(function (id) { return s.st[id].open && canRide(g, id); });
    if (!cands.length) return null;
    if (signTo && cands.indexOf(signTo) >= 0) return signTo;
    var best = null, bestP = Infinity;
    cands.forEach(function (id) {
      var p = predictBoard(s, id);
      if (p < bestP) { bestP = p; best = id; }
    });
    return best;
  }
  function enqueue(s, g, stId, keepSince) {
    var st = s.st[stId];
    var keep = keepSince || g.movedKeep;
    g.movedKeep = false;
    g.where = "queue"; g.station = stId; g.walkTo = null; g.walkArrive = -1;
    if (!keep) g.queueSince = s.t;
    st.queue.push(g.id);
    if (st.status === "idle" && !st.stopped && st.nextDepart == null) st.nextDepart = s.t + s.tune.gather;
  }
  function sendOnward(s, g, signTo) {
    if (s.reservation.active && s.t < LAST_RUN_T && canRide(g, "ferris") && reservedCount(s) < s.reservation.n) {
      g.reserved = true;
      g.where = "walk"; g.walkTo = "ferris"; g.walkArrive = s.t + s.tune.walk; g.station = null;
      return;
    }
    var dest = chooseStation(s, g, signTo);
    if (!dest) { g.where = "plaza"; g.station = null; g.queueSince = s.t; return; }
    g.where = "walk"; g.walkTo = dest; g.walkArrive = s.t + s.tune.walk; g.station = null;
  }

  function removeFromQueue(st, gid) {
    var k = st.queue.indexOf(gid);
    if (k >= 0) st.queue.splice(k, 1);
  }

  /* ---------------- 電力 ---------------- */
  function powerCap(s) { return s.powerTotal + (s.battery.until > s.t ? 1 : 0); }
  function powerUsed(s) {
    var u = 0;
    STATIONS.forEach(function (id) { if (s.st[id].status === "running") u += s.st[id].runPower; });
    return u;
  }

  /* ---------------- 預約（末班） ----------------
   * 21:20 指定保留 N 席。被保留的客人必須還能把摩天輪蓋進票孔；
   * 他們會到摩天輪排隊、不會等到離場，只搭 21:45 的末班。
   * 保留對象：先取摩天輪隊伍裡的合格客人，再從其他隊伍調來「已蓋一章、第二章可以是摩天輪」的客人；
   * 之後搭完第一站、可以去摩天輪的人，也會依序補進保留名額。 */
  function reservedCount(s) {
    var n = 0;
    s.guests.forEach(function (g) { if (g.reserved && (g.where === "queue" || g.where === "walk")) n++; });
    return n;
  }
  function reserveGuest(s, g) {
    g.reserved = true;
    if (g.where === "queue" && g.station === "ferris") return;
    if (g.where === "queue") { removeFromQueue(s.st[g.station], g.id); }
    g.where = "walk"; g.walkTo = "ferris"; g.walkArrive = s.t + MOVE_COST; g.station = null; g.movedKeep = true;
  }
  function refreshReserved(s) {
    if (!s.reservation.active || s.t >= LAST_RUN_T) return;
    var have = reservedCount(s);
    var f = s.st.ferris;
    var i, g;
    for (i = 0; i < f.queue.length && have < s.reservation.n; i++) {
      g = s.guests[f.queue[i]];
      if (!g.reserved && canRide(g, "ferris")) { reserveGuest(s, g); have++; }
    }
    ["carousel", "cups"].forEach(function (id) {
      var q = s.st[id].queue.slice();
      for (var k = q.length - 1; k >= 0 && have < s.reservation.n; k--) {
        var gg = s.guests[q[k]];
        if (!gg.reserved && gg.stamps.length === 1 && canRide(gg, "ferris")) { reserveGuest(s, gg); have++; }
      }
    });
  }

  /* ---------------- 一步（1 園內分鐘） ---------------- */
  function completeRun(s, st) {
    var t = s.t;
    var doneHere = 0;
    st.riders.forEach(function (gid) {
      var g = s.guests[gid];
      g.stamps.push(st.id);
      g.reserved = false;
      if (g.stamps.length >= 2) {
        g.where = "done"; g.doneAt = t; g.station = null;
        s.gold += 1; doneHere++;
      } else {
        sendOnward(s, g, s.signs[st.id]);
      }
    });
    var run = s.runs[st.currentRun];
    if (run) run.completedTickets = doneHere;
    if (st.riders.length > 0) {
      if (doneHere >= 4) {
        s.streak++;
        if (s.streak >= 3) {
          s.streak = 0;
          if (s.battery.held < 1) { s.battery.held = 1; s.notes.push({ t: t, type: "battery" }); }
        }
      } else s.streak = 0;
    }
    st.riders = []; st.status = "idle"; st.runPower = 0; st.runEnds = -1;
    if (st.pendingStats) { st.stats = st.pendingStats; st.pendingStats = null; }
    if (st.stopAfter) { st.stopAfter = false; st.stopped = true; st.nextDepart = null; }
    else st.nextDepart = st.queue.length ? t + s.tune.turn : null;
  }

  function eligibleElsewhere(s, stId) {
    var best = { from: null, count: 0 };
    STATIONS.forEach(function (o) {
      if (o === stId) return;
      var c = 0;
      s.st[o].queue.forEach(function (gid) {
        var g = s.guests[gid];
        if (!g.reserved && canRide(g, stId)) c++;
      });
      if (c > best.count) best = { from: o, count: c };
    });
    return best;
  }

  function tryDepart(s, st) {
    var t = s.t;
    st.powerWait = false;
    if (!st.open || st.stopped || st.status !== "idle") return;
    if (!st.queue.length) { st.nextDepart = null; return; }
    if (st.nextDepart == null) st.nextDepart = t + s.tune.gather;
    var isLast = st.id === "ferris" && s.reservation.active && t === LAST_RUN_T;
    if (!isLast && t < st.nextDepart) return;
    if (t + st.stats.dur > P(s).endT) return; // 閉園前趕不回來的班次不發
    if (st.id === "ferris" && s.reservation.active && !isLast && t + st.stats.dur > LAST_RUN_T) return;
    if (powerUsed(s) + st.stats.power > powerCap(s)) { st.powerWait = true; return; }
    var boarded = [];
    var seats = st.stats.seats;
    var i, g;
    if (isLast) {
      for (i = 0; i < st.queue.length && boarded.length < seats; i++) {
        g = s.guests[st.queue[i]];
        if (g.reserved) boarded.push(g.id);
      }
    }
    for (i = 0; i < st.queue.length && boarded.length < seats; i++) {
      g = s.guests[st.queue[i]];
      if (boarded.indexOf(g.id) >= 0) continue;
      if (g.reserved && !isLast) continue; // 預約客留給末班
      boarded.push(g.id);
    }
    if (!boarded.length) return;
    boarded.forEach(function (gid) {
      removeFromQueue(st, gid);
      var gg = s.guests[gid];
      gg.where = "ride"; gg.station = st.id;
      if (gg.firstRideAt < 0) gg.firstRideAt = t;
    });
    st.riders = boarded; st.status = "running"; st.runStart = t;
    st.runEnds = t + st.stats.dur; st.runPower = st.stats.power; st.nextDepart = null;
    st.departures++;
    var el = eligibleElsewhere(s, st.id);
    var run = { st: st.id, t: t, boarded: boarded.length, seats: seats, free: seats - boarded.length,
      elseFrom: el.from, elseCount: el.count, completedTickets: 0, last: isLast };
    s.runs.push(run);
    st.currentRun = s.runs.length - 1;
    if (st.id === "ferris") s.lastRun = { t: t, boarded: boarded.length, scheduled: isLast };
    if (isLast) { s.reservation.active = false; s.reservation.done = true; }
  }

  function advance(s) {
    if (s.over || s.pending) return false;
    var ev = P(s).events[s.cursor];
    if (ev && ev.t <= s.t) { s.pending = { type: ev.type, t: s.t }; return false; }
    var t = s.t;
    // 1. 回站的班次：蓋章、送往下一站
    STATIONS.forEach(function (id) {
      var st = s.st[id];
      if (st.status === "running" && st.runEnds <= t) completeRun(s, st);
    });
    // 2. 走到下一站的人排進隊伍
    s.guests.forEach(function (g) {
      if (g.where === "walk" && g.walkArrive <= t) enqueue(s, g, g.walkTo, false);
    });
    // 3. 入園批次
    P(s).batches.forEach(function (b, bi) {
      if (b.t !== t) return;
      s.guests.forEach(function (g) {
        if (g.batch !== bi || g.where !== "pending") return;
        var sign = s.entranceSign === "auto" ? null : s.entranceSign;
        var dest = chooseStation(s, g, sign);
        if (!dest) { g.where = "plaza"; g.queueSince = t; return; }
        enqueue(s, g, dest, false);
      });
    });
    // 3b. 廣場上沒地方去的人重新找站
    s.guests.forEach(function (g) {
      if (g.where !== "plaza") return;
      var dest = chooseStation(s, g, null);
      if (dest) enqueue(s, g, dest, true);
    });
    refreshReserved(s);
    // 4. 等太久的人離場
    s.guests.forEach(function (g) {
      if ((g.where === "queue" || g.where === "plaza") && !g.reserved && t - g.queueSince >= s.tune.leave) {
        if (g.where === "queue") { removeFromQueue(s.st[g.station], g.id); g.lastStation = g.station; }
        g.where = "left"; g.leftAt = t; g.station = null;
      }
    });
    if (t >= P(s).endT) { finalize(s); return false; }
    // 5. 發車（末班時刻先讓摩天輪拿電）
    var order = (t === LAST_RUN_T && s.reservation.active) ? ["ferris", "carousel", "cups"] : STATIONS;
    order.forEach(function (id) { tryDepart(s, s.st[id]); });
    s.t = t + 1;
    return true;
  }

  /* ---------------- 指令 ---------------- */
  function fail(msg) { return { ok: false, error: msg }; }

  function apply(s, cmd) {
    var r = applyInner(s, cmd);
    if (r.ok) {
      var rec = {};
      Object.keys(cmd).forEach(function (k) { rec[k] = cmd[k]; });
      rec.t = s.t;
      s.log.push(rec);
    }
    return r;
  }

  function applyInner(s, cmd) {
    if (s.over) return fail("夜班已結束");
    var st, i;
    switch (cmd.type) {
      case "repair": {
        var want = cmd.station === "carousel" ? "repairCarousel" : cmd.station === "ferris" ? "repairFerris" : null;
        if (cmd.station === "cups") return fail("咖啡杯維修在下一版開放");
        if (!s.pending || s.pending.type !== want) return fail("現在不是這座設施的維修時間");
        var mods = MODULES[cmd.station];
        var mod = mods && mods[cmd.module];
        if (!mod || mod.locked) return fail("沒有這個改裝模組");
        if (cmd.station === "carousel") {
          if (!linkageCheck(cmd.solution)) return fail("連動盤還沒校正好");
        } else {
          if (!weightsCheck(weightsFor(s.seed), cmd.solution)) return fail("配重還沒平衡");
        }
        st = s.st[cmd.station];
        var stats = { power: mod.power, seats: mod.seats, dur: mod.dur };
        if (st.status === "running") st.pendingStats = stats; else st.stats = stats;
        st.module = mod.id;
        st.open = true;
        s.repairs[cmd.station] = mod.id;
        s.pending = null; s.cursor++;
        return { ok: true };
      }
      case "commission": {
        if (!s.pending || s.pending.type !== "commission") return fail("現在不是選委託的時間");
        var c = COMMISSIONS[cmd.pick];
        if (!c) return fail("沒有這張委託");
        s.commission = c.id;
        s.guests.forEach(function (g) {
          if (g.batch === 3 && g.ticket.type === "des") { g.ticket.a = c.target; g.commission = true; }
        });
        s.pending = null; s.cursor++;
        return { ok: true };
      }
      case "reserve": {
        if (!s.pending || s.pending.type !== "reserve") return fail("現在不是末班預約時間");
        var n = cmd.n | 0;
        var max = s.st.ferris.open ? s.st.ferris.stats.seats : 0;
        if (n !== 0 && (n < 6 || n > max)) return fail("末班預約要 6～" + max + " 席");
        if (s.st.ferris.pendingStats && n > s.st.ferris.pendingStats.seats) return fail("末班預約超過座位");
        s.reservation = { n: n, active: n > 0, done: false };
        s.pending = null; s.cursor++;
        refreshReserved(s);
        return { ok: true };
      }
      case "sign": {
        if (cmd.to && STATIONS.indexOf(cmd.to) < 0) return fail("沒有這個目的地");
        if (cmd.from === "entrance") {
          if (cmd.to && !s.st[cmd.to].open) return fail(NAMES[cmd.to] + "還沒開放");
          s.entranceSign = cmd.to || "auto";
          return { ok: true };
        }
        if (STATIONS.indexOf(cmd.from) < 0) return fail("沒有這個出發站");
        if (cmd.to === cmd.from) return fail("指示牌不能指回同一站");
        s.signs[cmd.from] = cmd.to || null;
        return { ok: true };
      }
      case "move": {
        if (s.pending) return fail("先完成目前的決定");
        var from = s.st[cmd.from], to = s.st[cmd.to];
        if (!from || !to || cmd.from === cmd.to) return fail("分流要選兩座不同的設施");
        if (!to.open) return fail(NAMES[cmd.to] + "還沒開放");
        var n2 = Math.min(cmd.n | 0, MOVE_MAX);
        if (n2 <= 0) return fail("至少移動 1 人");
        var picks = movable(s, cmd.from, cmd.to);
        if (!picks.ids.length) return fail(picks.reason || "沒有可以轉乘的客人");
        var chosen = picks.ids.slice(0, n2); // 從隊尾往前取
        chosen.reverse(); // 保持原本先後順序
        chosen.forEach(function (gid) {
          var g = s.guests[gid];
          removeFromQueue(from, gid);
          g.where = "walk"; g.walkTo = cmd.to; g.walkArrive = s.t + P(s).moveCost; g.station = null;
          g.movedKeep = true;
        });
        // 「移動不洗掉等待時間」：抵達時保留 queueSince
        return { ok: true, moved: chosen.length };
      }
      case "stopAfter": {
        st = s.st[cmd.station];
        if (!st) return fail("沒有這座設施");
        if (cmd.on) {
          if (st.status === "running") st.stopAfter = true;
          else { st.stopped = true; st.nextDepart = null; }
        } else {
          st.stopAfter = false;
          if (st.stopped) { st.stopped = false; st.nextDepart = st.queue.length ? s.t : null; }
        }
        return { ok: true };
      }
      case "battery": {
        if (s.battery.held < 1) return fail("沒有臨時電池");
        s.battery.held = 0; s.battery.until = s.t + BATTERY_MINUTES;
        return { ok: true };
      }
      default:
        return fail("未知指令");
    }
  }

  /* 可轉乘名單：從隊尾往前，符合票孔、非預約 */
  function movable(s, fromId, toId) {
    var from = s.st[fromId];
    var ids = [], reason = null;
    for (var i = from.queue.length - 1; i >= 0; i--) {
      var g = s.guests[from.queue[i]];
      if (g.reserved) continue;
      if (canRide(g, toId)) ids.push(g.id);
      else if (!reason) reason = rideRefusal(g, toId);
    }
    return { ids: ids, reason: reason };
  }

  /* ---------------- 結算 ---------------- */
  function finalize(s) {
    s.over = true;
    var completed = 0, left = 0;
    s.guests.forEach(function (g) {
      if (g.where === "done" && g.doneAt <= P(s).endT) completed++;
      if (g.where === "left") left++;
    });
    if (s.commission) {
      var cg = s.guests.filter(function (g) { return g.commission; });
      var cd = cg.filter(function (g) { return g.where === "done"; }).length;
      s.commissionBonus = cd >= 6 ? 5 : 0;
    }
    var lastBoarded = s.lastRun ? s.lastRun.boarded : 0;
    var res = {
      completed: completed, total: s.guests.length, left: left,
      lastRun: s.lastRun, lastRunBoarded: lastBoarded,
      gold: s.gold + s.commissionBonus,
      commission: s.commission, commissionBonus: s.commissionBonus,
      medals: { lastRun: lastBoarded >= 6, eighty: completed >= 80, ninetyFive: completed >= 95 && left === 0 },
      pass: completed >= P(s).passTickets && (!P(s).needLastRun || lastBoarded >= 6),
      passTickets: P(s).passTickets, entered: s.guests.filter(function (g) { return g.where !== "pending"; }).length,
      counterfactual: counterfactual(s)
    };
    s.result = res;
  }

  /* 失敗結算的反事實：只用紀錄重算，不捏造 */
  function counterfactual(s) {
    var best = null, bestScore = 0;
    s.runs.forEach(function (r) {
      var score = Math.min(r.free, r.elseCount);
      if (score > bestScore) { bestScore = score; best = r; }
    });
    if (best) {
      return { kind: "emptySeats", t: best.t, st: best.st, free: best.free, from: best.elseFrom, count: best.elseCount,
        text: fmtTime(best.t) + " " + NAMES[best.st] + "站空了 " + best.free + " 席，當時" +
          NAMES[best.elseFrom] + "有 " + best.elseCount + " 位可轉乘" };
    }
    var leftBy = {};
    s.guests.forEach(function (g) {
      if (g.where === "left") {
        var k = g.lastStation || "entrance";
        leftBy[k] = (leftBy[k] || 0) + 1;
      }
    });
    var worst = null, worstN = 0;
    Object.keys(leftBy).forEach(function (k) { if (leftBy[k] > worstN) { worstN = leftBy[k]; worst = k; } });
    if (worst) return { kind: "left", st: worst, count: worstN, text: NAMES[worst] + "有 " + worstN + " 位等到離場" };
    return { kind: "none", text: "今晚沒有明顯浪費的班次" };
  }

  /* ---------------- 重播 ---------------- */
  var DECISIONS = { repair: true, commission: true, reserve: true };
  function replay(seed, commands, opts) {
    opts = opts || {};
    var s = opts.state ? cloneState(opts.state) : createNight(seed, opts);
    var until = opts.until != null ? opts.until : Infinity;
    for (var i = 0; i < commands.length; i++) {
      var cmd = commands[i];
      if (cmd.t > until) break;
      var stuck = false;
      while (s.t < cmd.t || (DECISIONS[cmd.type] && !s.pending)) {
        if (!advance(s) && (s.over || !s.pending || !DECISIONS[cmd.type])) { stuck = true; break; }
      }
      if (stuck) break;
      apply(s, cmd);
    }
    while (s.t < until && advance(s)) { /* 跑到結束或下一個待決定事項 */ }
    return s;
  }

  /* 執行到某個時刻（遇到待決定事項或結束就停） */
  function runUntil(s, t) {
    while (s.t < t) { if (!advance(s)) break; }
    return s;
  }

  /* ---------------- 預覽：在副本上跑兩車 ---------------- */
  function departuresAfter(s, stId, fromT) {
    return s.runs.filter(function (r) { return r.st === stId && r.t >= fromT; });
  }
  function boardedIds(s, stId, fromT, count) {
    // 由 guests 的紀錄重建「在 stId 的前 count 班上車的人」
    var runs = departuresAfter(s, stId, fromT).slice(0, count);
    return runs;
  }
  function simForPreview(s, cmd) {
    var c = cloneState(s);
    c.log = [];
    c.trace = {};
    var startT = c.t;
    if (cmd) {
      var r = applyInner(c, cmd);
      if (!r.ok) return { error: r.error };
    }
    var watch = cmd ? [cmd.from, cmd.to] : null;
    return { state: c, startT: startT, watch: watch };
  }
  /* 預覽用：遇到待決定事項時略過（副本不做決定），讓預測可以繼續跑 */
  function advancePreview(c) {
    if (advance(c)) return true;
    if (c.over) return false;
    if (c.pending) { c.pending = null; c.cursor++; return advance(c) || !c.over; }
    return false;
  }
  function runTraced(c, stations, nRuns, horizon) {
    var startT = c.t;
    var seen = {};
    stations.forEach(function (id) { seen[id] = []; });
    var guard = 0;
    while (guard++ < horizon) {
      var before = c.runs.length;
      if (!advancePreview(c)) break;
      for (var k = before; k < c.runs.length; k++) {
        var r = c.runs[k];
        if (seen[r.st] && seen[r.st].length < nRuns) {
          seen[r.st].push({ t: r.t, boarded: r.boarded, seats: r.seats, free: r.free,
            riders: c.st[r.st].riders.slice() });
        }
      }
      var done = stations.every(function (id) { return seen[id].length >= nRuns; });
      if (done) break;
    }
    return { seen: seen, startT: startT };
  }

  /* 分流預覽：「本班多載 3｜下班剩 0 席｜3 位轉乘客可能延後」 */
  function previewMove(s, fromId, toId, n) {
    var cmd = { type: "move", from: fromId, to: toId, n: n };
    var stations = [fromId, toId];
    var base = cloneState(s); base.log = [];
    var alt = cloneState(s); alt.log = [];
    var movedIds = [];
    if (n > 0) {
      var picks = movable(alt, fromId, toId);
      movedIds = picks.ids.slice(0, Math.min(n, MOVE_MAX));
      var r = applyInner(alt, cmd);
      if (!r.ok) return { ok: false, error: r.error };
    }
    var A = runTraced(base, stations, 2, 60);
    var B = runTraced(alt, stations, 2, 60);
    function firstLoad(tr) {
      return stations.reduce(function (sum, id) { return sum + (tr.seen[id][0] ? tr.seen[id][0].boarded : 0); }, 0);
    }
    var extra = firstLoad(B) - firstLoad(A);
    var second = B.seen[toId][1];
    var nextFree = second ? second.free : null;
    // 原本會在目的站前兩班上車、移動後被擠掉的轉乘客
    var baseRiders = [], altRiders = [];
    A.seen[toId].forEach(function (x) { baseRiders = baseRiders.concat(x.riders); });
    B.seen[toId].forEach(function (x) { altRiders = altRiders.concat(x.riders); });
    var delayed = baseRiders.filter(function (gid) {
      return altRiders.indexOf(gid) < 0 && movedIds.indexOf(gid) < 0;
    }).length;
    return {
      ok: true, n: movedIds.length, extraNow: extra, nextFree: nextFree, delayed: delayed,
      text: "本班多載 " + extra + "｜下班剩 " + (nextFree == null ? "—" : nextFree) + " 席｜" +
        (delayed > 0 ? delayed + " 位轉乘客可能延後" : "沒有人被延後"),
      baseFirst: firstLoad(A), altFirst: firstLoad(B)
    };
  }

  /* 單站的下一班預測（給點站展開用） */
  function previewStation(s, stId) {
    var c = cloneState(s); c.log = [];
    var tr = runTraced(c, [stId], 2, 60);
    return tr.seen[stId].map(function (x) { return { t: x.t, boarded: x.boarded, seats: x.seats, free: x.free }; });
  }

  /* 改裝模組預覽：比較選 A/B 之後下一班（給維修後選模組用） */
  function previewModule(s, stId, modId) {
    var c = cloneState(s); c.log = [];
    var mod = MODULES[stId][modId];
    var st = c.st[stId];
    st.stats = { power: mod.power, seats: mod.seats, dur: mod.dur };
    st.open = true;
    if (c.pending) { c.pending = null; c.cursor++; }
    var tr = runTraced(c, [stId], 2, 60);
    return tr.seen[stId].map(function (x) { return { t: x.t, boarded: x.boarded, seats: x.seats }; });
  }

  /* 21:40 末班檢查：列出可修正的原因 */
  function lastRunCheck(s) {
    var issues = [];
    var f = s.st.ferris;
    if (!f.open) { issues.push("摩天輪還沒修好"); return { ok: false, issues: issues }; }
    var c = cloneState(s); c.log = [];
    for (var guard = 0; guard < 400 && c.t <= LAST_RUN_T; guard++) { if (!advancePreview(c)) break; }
    var lr = c.lastRun;
    var boarded = lr && lr.t >= LAST_RUN_T - f.stats.dur ? lr.boarded : 0;
    if (s.reservation.active) {
      if (!lr || lr.t !== LAST_RUN_T) {
        if (f.status === "running" && f.runEnds > LAST_RUN_T) issues.push("摩天輪 21:45 還在運轉，趕不上末班");
        else issues.push("21:45 電力不足，末班無法發車：可預排木馬或咖啡杯「本班結束後停車」");
      }
      var resv = 0;
      s.guests.forEach(function (g) { if (g.reserved) resv++; });
      if (resv < 6) issues.push("目前只有 " + resv + " 位持合格票孔的客人保留末班座位，需要至少 6 位");
    } else if (!s.reservation.done) {
      issues.push("沒有開末班預約，最後一班摩天輪可能載不到 6 人");
    }
    return { ok: issues.length === 0, issues: issues, projected: boarded };
  }

  function upcomingBatch(s) {
    var bs = P(s).batches;
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.t > s.t && b.t - s.t <= 20) {
        var mix = { free: 0, des: {}, relay: {} };
        s.guests.forEach(function (g) {
          if (g.batch !== i) return;
          if (g.ticket.type === "free") mix.free++;
          else if (g.ticket.type === "des") mix.des[g.ticket.a] = (mix.des[g.ticket.a] || 0) + 1;
          else { var k = g.ticket.a + ">" + g.ticket.b; mix.relay[k] = (mix.relay[k] || 0) + 1; }
        });
        return { t: b.t, n: b.n, mix: mix };
      }
    }
    return null;
  }

  function stats(s) {
    var completed = 0, oneStamp = 0, left = 0, inPark = 0;
    s.guests.forEach(function (g) {
      if (g.where === "done") completed++;
      else if (g.where === "left") left++;
      else if (g.where !== "pending") { inPark++; if (g.stamps.length === 1) oneStamp++; }
    });
    return { completed: completed, oneStamp: oneStamp, left: left, inPark: inPark,
      powerUsed: powerUsed(s), powerCap: powerCap(s) };
  }

  /* ================= 木馬連動盤（第 06 節） =================
   * 三組升降盤：星、月、花，各有 1～4 格定位線，目標為 1、2、3。
   * 轉月盤會連同花盤移動，轉星盤、花盤只動自己。 */
  var LINKAGE = {
    names: ["星", "月", "花"],
    target: [1, 2, 3],
    links: [[0], [1, 2], [2]],
    starts: { tutorial: [1, 3, 4], standard: [1, 3, 3] }
  };
  function linkageCreate(variant) {
    return { pos: (LINKAGE.starts[variant || "standard"] || LINKAGE.starts.standard).slice(), history: [] };
  }
  function linkageTurn(p, plate, dir) {
    var next = p.pos.slice();
    var ok = true;
    LINKAGE.links[plate].forEach(function (j) {
      next[j] += dir;
      if (next[j] < 1 || next[j] > 4) ok = false;
    });
    if (!ok) return { ok: false, pos: p.pos.slice(), moved: LINKAGE.links[plate].slice() };
    return { ok: true, pos: next, moved: LINKAGE.links[plate].slice() };
  }
  function linkageApply(p, plate, dir) {
    var r = linkageTurn(p, plate, dir);
    if (r.ok) { p.history.push(p.pos.slice()); p.pos = r.pos; }
    return r;
  }
  function linkageUndo(p) { if (p.history.length) p.pos = p.history.pop(); }
  function linkageSolved(pos) {
    return pos[0] === LINKAGE.target[0] && pos[1] === LINKAGE.target[1] && pos[2] === LINKAGE.target[2];
  }
  function linkageCheck(solution, variant) {
    if (!Array.isArray(solution)) return false;
    var p = linkageCreate(variant);
    for (var i = 0; i < solution.length; i++) {
      var m = solution[i];
      var r = linkageApply(p, m[0], m[1]);
      if (!r.ok) return false;
    }
    return linkageSolved(p.pos);
  }
  function linkageSolve(variant) {
    var start = linkageCreate(variant).pos;
    var key = function (pos) { return pos.join(","); };
    var q = [{ pos: start, path: [] }], seen = {};
    seen[key(start)] = true;
    while (q.length) {
      var cur = q.shift();
      if (linkageSolved(cur.pos)) return cur.path;
      for (var plate = 0; plate < 3; plate++) {
        for (var d = -1; d <= 1; d += 2) {
          var r = linkageTurn({ pos: cur.pos }, plate, d);
          if (!r.ok || seen[key(r.pos)]) continue;
          seen[key(r.pos)] = true;
          q.push({ pos: r.pos, path: cur.path.concat([[plate, d]]) });
        }
      }
    }
    return null;
  }

  /* ================= 摩天輪配重（第 06 節） =================
   * 六枚 1、1、2、2、3、3 配重放在六艙，三組相對位置（0-3、1-4、2-5）須同重。
   * 原型：初始排列由種子決定、一艙固定（鎖住），點兩艙互換。 */
  function weightsSolved(w) { return w[0] === w[3] && w[1] === w[4] && w[2] === w[5]; }
  function weightsMinSwaps(w, locked) {
    var key = function (a) { return a.join(""); };
    var q = [{ w: w.slice(), d: 0 }], seen = {};
    seen[key(w)] = true;
    while (q.length) {
      var cur = q.shift();
      if (weightsSolved(cur.w)) return cur.d;
      for (var i = 0; i < 6; i++) for (var j = i + 1; j < 6; j++) {
        if (i === locked || j === locked || cur.w[i] === cur.w[j]) continue;
        var n = cur.w.slice(); var tmp = n[i]; n[i] = n[j]; n[j] = tmp;
        if (seen[key(n)]) continue;
        seen[key(n)] = true;
        q.push({ w: n, d: cur.d + 1 });
      }
    }
    return -1;
  }
  function weightsFor(seed) {
    var tmp = { rng: ((seed >>> 0) ^ 0x9e3779b9) | 0 };
    for (var tries = 0; tries < 200; tries++) {
      var w = shuffle(tmp, [1, 1, 2, 2, 3, 3]);
      var locked = rngInt(tmp, 6);
      var d = weightsMinSwaps(w, locked);
      if (d >= 2) return { w: w, locked: locked, minSwaps: d };
    }
    return { w: [1, 2, 3, 2, 3, 1], locked: 0, minSwaps: 2 };
  }
  function weightsSwap(p, i, j) {
    if (i === j || i === p.locked || j === p.locked) return false;
    var tmp = p.w[i]; p.w[i] = p.w[j]; p.w[j] = tmp;
    return true;
  }
  function weightsCheck(puzzle, solution) {
    if (!Array.isArray(solution)) return false;
    var p = { w: puzzle.w.slice(), locked: puzzle.locked };
    for (var i = 0; i < solution.length; i++) {
      if (!weightsSwap(p, solution[i][0], solution[i][1])) return false;
    }
    return weightsSolved(p.w);
  }
  function weightsSolve(puzzle) {
    var key = function (a) { return a.join(""); };
    var q = [{ w: puzzle.w.slice(), path: [] }], seen = {};
    seen[key(puzzle.w)] = true;
    while (q.length) {
      var cur = q.shift();
      if (weightsSolved(cur.w)) return cur.path;
      for (var i = 0; i < 6; i++) for (var j = i + 1; j < 6; j++) {
        if (i === puzzle.locked || j === puzzle.locked || cur.w[i] === cur.w[j]) continue;
        var n = cur.w.slice(); var tmp = n[i]; n[i] = n[j]; n[j] = tmp;
        if (seen[key(n)]) continue;
        seen[key(n)] = true;
        q.push({ w: n, path: cur.path.concat([[i, j]]) });
      }
    }
    return null;
  }

  /* ================= 19:40 測試存檔（使用者決定 4） =================
   * 木馬已修好並選節電盤（每車 8 人、1 電、每輪 12 分），其餘照第 04 節例子：
   * 木馬隊伍 18 人、咖啡杯 3 人，兩邊下一班 19:45 發車；木馬隊尾 6 位自由票可去咖啡杯；
   * 另有 6 位剛搭完木馬、指定咖啡杯的客人 19:46 轉入杯站。 */
  function scenario1940(seed) {
    seed = seed == null ? 1940 : seed;
    var s = createNight(seed, { scenario: "1940" });
    var T0 = 100;
    s.t = T0;
    s.cursor = 2; // 18:30 維修與 19:15 委託都已處理
    s.repairs.carousel = "eco";
    s.commission = null;
    var car = s.st.carousel, cups = s.st.cups;
    car.module = "eco";
    car.stats = { power: 1, seats: 8, dur: 12 };
    // 重新安排前 60 位（批次 0～2）的狀態，讓場面完全等於企劃的例子
    var early = s.guests.filter(function (g) { return g.batch <= 2; });
    function setTicket(g, type, a, b) { g.ticket = { type: type, a: a || null, b: b || null }; }
    var k = 0;
    function take() { return early[k++]; }
    var i, g;
    // 木馬隊伍 18 人：前 12 人（0 章、指定木馬或接力木馬→杯；不能先去杯），隊尾 6 位自由票
    for (i = 0; i < 12; i++) {
      g = take();
      if (i % 2 === 0) setTicket(g, "relay", "carousel", "cups"); else setTicket(g, "des", "carousel");
      g.stamps = i % 2 === 0 ? [] : ["cups"]; // 指定木馬者已搭過杯
      g.where = "queue"; g.station = "carousel"; g.queueSince = 88 + (i % 6); car.queue.push(g.id);
    }
    for (i = 0; i < 6; i++) {
      g = take(); setTicket(g, "free");
      g.where = "queue"; g.station = "carousel"; g.queueSince = 96 + (i % 3); car.queue.push(g.id);
    }
    // 咖啡杯隊伍 3 人
    for (i = 0; i < 3; i++) {
      g = take(); setTicket(g, "free");
      g.where = "queue"; g.station = "cups"; g.queueSince = 97; cups.queue.push(g.id);
    }
    // 兩站都在上車中，19:45 發車
    car.status = "idle"; car.nextDepart = T0 + 5;
    cups.status = "idle"; cups.nextDepart = T0 + 5;
    // 剛搭完木馬的 6 位指定咖啡杯客人，19:46 轉入杯站
    for (i = 0; i < 6; i++) {
      g = take(); setTicket(g, "des", "cups"); g.stamps = ["carousel"]; g.firstRideAt = 88;
      g.where = "walk"; g.walkTo = "cups"; g.walkArrive = T0 + 6; g.station = null;
    }
    // 其餘早場客人已完成
    while (k < early.length) {
      g = take(); setTicket(g, "free"); g.stamps = ["carousel", "cups"];
      g.where = "done"; g.doneAt = 60 + k; s.gold++;
    }
    s.entranceSign = "carousel";
    s.signs = { carousel: "cups", cups: "carousel", ferris: null };
    return s;
  }

  return {
    STATIONS: STATIONS, NAMES: NAMES, NAMES_EN: NAMES_EN, BASE: BASE, MODULES: MODULES,
    PROFILES: PROFILES, profile: P,
    BATCHES: BATCHES, EVENTS: EVENTS, SOFT_EVENTS: SOFT_EVENTS, COMMISSIONS: COMMISSIONS,
    END_T: END_T, LAST_RUN_T: LAST_RUN_T, TOTAL_POWER: TOTAL_POWER, LEAVE_AFTER: LEAVE_AFTER,
    AMBER_AFTER: AMBER_AFTER, DEFAULT_TUNE: DEFAULT_TUNE, MOVE_MAX: MOVE_MAX, MOVE_COST: MOVE_COST,
    createNight: createNight, scenario1940: scenario1940, cloneState: cloneState,
    advance: advance, apply: apply, replay: replay, runUntil: runUntil,
    canRide: canRide, movable: movable, chooseStation: chooseStation, predictBoard: predictBoard,
    previewMove: previewMove, previewStation: previewStation, previewModule: previewModule,
    lastRunCheck: lastRunCheck, upcomingBatch: upcomingBatch, stats: stats,
    powerUsed: powerUsed, powerCap: powerCap, fmtTime: fmtTime, finalize: finalize,
    linkage: { DEF: LINKAGE, create: linkageCreate, turn: linkageTurn, apply: linkageApply, undo: linkageUndo,
      solved: linkageSolved, check: linkageCheck, solve: linkageSolve },
    weights: { forSeed: weightsFor, swap: weightsSwap, solved: weightsSolved, check: weightsCheck,
      solve: weightsSolve, minSwaps: weightsMinSwaps }
  };
});
