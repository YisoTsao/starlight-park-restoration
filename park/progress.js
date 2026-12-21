/* 星光樂園修復社 V5 — 本園進度、開門驗收、舊存檔相容（純函式，可在 Node 測試）
 *
 * 規則（V5 第 01、08 節）：
 * - 沒開門就沒有遊客、沒有門票收入。只修木馬、兩站未試車、路線斷開、門未開，人數與收入都是 0。
 * - 開門建立唯一場次編號；重複按、重讀存檔都沿用同一場次（夜班以種子＋指令重播），不會多生人。
 * - 舊存檔：修過的設施保留（只補試車與入場條件）；有通關紀錄的區域視為曾開門；新區永遠單獨初始化。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ParkProgress = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SAVE_KEY = "starlight-park-v5";
  var OLD_KEYS = { v2: "starlight-park-save-v2", v1: "starlight-park-save-v1", night: "starlightNightV1" };
  var CUPS_START = ["R", "R", "R"];
  var CUPS_TARGET = ["L", "R", "L"];
  var TICKET_STEPS = ["清出票槽", "放入票芯", "壓印測試票"];

  function defaults() {
    return {
      v: 5,
      zones: { main: { opened: false, legacyOpened: false } },
      r01: { mode: "off", edges: ["11", "23"], history: [], solved: false },
      r01Door: false, r01Hint: 0, r01Tests: 0,
      linkage: { pos: [1, 3, 3], history: [] }, linkageDone: false,
      carouselTest: false,
      cups: { dirs: CUPS_START.slice(), history: [] }, cupsTest: false,
      ticket: 0,
      weeds: false, shortcut: false,
      session: null,            // { id, seed, log, t, over, result }
      firstNight: null,         // { pass, completed, entered, revenue }
      starIntro: false,
      player: null,             // { x, z, yaw } 最後站位
      settings: { mute: false, leftHand: false, lowMotion: false },
      legacy: null
    };
  }

  /* 讀檔後修正：重新整理時若正按著測試桿，回到編輯狀態（已通過的保持） */
  function normalize(s) {
    var d = defaults();
    if (!s || s.v !== 5) return d;
    Object.keys(d).forEach(function (k) { if (s[k] === undefined) s[k] = d[k]; });
    if (!s.r01 || !Array.isArray(s.r01.edges)) s.r01 = d.r01;
    if (!s.r01.solved) s.r01.mode = "off";
    if (!Array.isArray(s.r01.history)) s.r01.history = [];
    if (!s.zones || !s.zones.main) s.zones = d.zones;
    if (!s.settings) s.settings = d.settings;
    return s;
  }

  /* ---------------- 驗收清單 ---------------- */
  function checks(s, route) {
    route = route || { carouselToCups: s.weeds, cupsToEntrance: s.shortcut, entranceToCarousel: true };
    return [
      { id: "carousel", ok: !!s.carouselTest, text: "木馬尚未通過試車" },
      { id: "cups", ok: !!s.cupsTest, text: "咖啡杯尚未通過試車" },
      { id: "ticket", ok: s.ticket >= TICKET_STEPS.length, text: "入口檢票機還沒壓出測試票" },
      { id: "pathA", ok: !!route.entranceToCarousel, text: "大門到木馬的路不通" },
      { id: "pathB", ok: !!route.carouselToCups, text: "木馬到咖啡杯的走廊被雜草擋住" },
      { id: "pathC", ok: !!route.cupsToEntrance, text: "咖啡杯回大門的捷徑柵門還關著" }
    ];
  }
  function canOpen(s, route) { return checks(s, route).every(function (c) { return c.ok; }); }
  function stage(s, route) {
    if (s.session) return s.session.over ? "afterHours" : "trial";
    if (s.zones.main.legacyOpened) return "reopened";
    if (canOpen(s, route)) return "canOpen";
    if (s.carouselTest || s.cupsTest) return "acceptance";
    if (s.r01.solved) return "power";
    return "abandoned";
  }

  /* 開門：只在驗收全過時建立場次；已有場次就原樣回傳（連點、重讀都不會多生人） */
  function openGate(s, seed, route) {
    if (s.session) return { ok: true, session: s.session, again: true };
    var fails = checks(s, route).filter(function (c) { return !c.ok; });
    if (fails.length) return { ok: false, missing: fails };
    seed = (seed >>> 0) || 1;
    s.session = { id: "N1-" + seed.toString(36), seed: seed, log: [], t: 0, over: false, result: null };
    s.zones.main.opened = true;
    return { ok: true, session: s.session, again: false };
  }

  /* 遊客與收入只由場次決定。沒有場次 = 0 */
  function visitorsAllowed(s) { return !!s.session; }
  function revenue(s, sim, price) {
    if (!s.session || !sim) return 0;
    var n = 0;
    sim.guests.forEach(function (g) { if (g.where !== "pending") n++; });
    return n * (price || 10);
  }

  /* ---------------- 咖啡杯傳動：翻中盤三杯一起反轉，翻兩側只影響自己 ---------------- */
  function flip(d) { return d === "L" ? "R" : "L"; }
  function cupsFlip(s, which) {
    if (s.cupsTest) return false;
    var dirs = s.cups.dirs.slice();
    if (which === "mid") dirs = dirs.map(flip);
    else if (which === "left") dirs[0] = flip(dirs[0]);
    else if (which === "right") dirs[2] = flip(dirs[2]);
    else return false;
    s.cups.history.push(s.cups.dirs.slice());
    if (s.cups.history.length > 32) s.cups.history.shift();
    s.cups.dirs = dirs;
    return true;
  }
  function cupsUndo(s) { if (!s.cupsTest && s.cups.history.length) { s.cups.dirs = s.cups.history.pop(); return true; } return false; }
  function cupsSolved(s) { return s.cups.dirs.join("") === CUPS_TARGET.join(""); }
  function cupsTry(s) { if (cupsSolved(s)) { s.cupsTest = true; return true; } return false; }

  /* ---------------- 票機三步 ---------------- */
  function ticketNext(s) {
    if (!s.cupsTest) return { ok: false, reason: "票機沒有電。門房電表還沒動" };
    if (s.ticket >= TICKET_STEPS.length) return { ok: false, reason: "測試票已經壓好了" };
    s.ticket++;
    return { ok: true, step: TICKET_STEPS[s.ticket - 1], done: s.ticket >= TICKET_STEPS.length };
  }

  /* ---------------- 舊存檔相容 ----------------
   * old：V2 存檔物件（starlight-park-save-v2 或 v1）；nightPass：V3 夜班存檔重播後是否通關。
   * 舊遊戲的 opened[0]＝木馬修好開幕、opened[1]＝咖啡杯修好開幕。
   * 在 V5 裡，修好代表機件題已完成，但兩站都要補試車，票機、路線與開門也要補。 */
  function migrate(old, nightPass) {
    var s = defaults();
    if (!old && !nightPass) return s;
    var opened = (old && Array.isArray(old.opened)) ? old.opened : [];
    s.legacy = {
      from: old ? "v2" : "night",
      opened: opened.slice(0, 6),
      festivalDone: !!(old && old.festivalDone),
      nightPass: !!nightPass,
      coins: old && typeof old.coins === "number" ? old.coins : 0,
      stars: old && Array.isArray(old.stars) ? old.stars.slice(0, 6) : []
    };
    if (opened[0]) {
      s.r01 = { mode: "test", edges: ["11", "22", "33"], history: [], solved: true };
      s.r01Door = true;
      s.linkage = { pos: [1, 2, 3], history: [] };
      s.linkageDone = true;
    }
    if (opened[1]) s.cups = { dirs: CUPS_TARGET.slice(), history: [] };
    // 通關紀錄：V3 夜班過關或舊版星光祭典 → 本園視為曾開門
    if (nightPass || (old && old.festivalDone)) {
      s.zones.main.legacyOpened = true;
      s.zones.main.opened = true;
      s.r01 = { mode: "test", edges: ["11", "22", "33"], history: [], solved: true };
      s.r01Door = true;
      s.linkage = { pos: [1, 2, 3], history: [] }; s.linkageDone = true;
      s.cups = { dirs: CUPS_TARGET.slice(), history: [] };
      s.carouselTest = true; s.cupsTest = true; s.ticket = TICKET_STEPS.length;
      s.weeds = true; s.shortcut = true;
    }
    return s;
  }

  return {
    SAVE_KEY: SAVE_KEY, OLD_KEYS: OLD_KEYS, CUPS_START: CUPS_START, CUPS_TARGET: CUPS_TARGET, TICKET_STEPS: TICKET_STEPS,
    defaults: defaults, normalize: normalize, checks: checks, canOpen: canOpen, stage: stage,
    openGate: openGate, visitorsAllowed: visitorsAllowed, revenue: revenue,
    cupsFlip: cupsFlip, cupsUndo: cupsUndo, cupsSolved: cupsSolved, cupsTry: cupsTry,
    ticketNext: ticketNext, migrate: migrate
  };
});
