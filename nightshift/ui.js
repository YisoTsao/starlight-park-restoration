/* 星光樂園修復社 V3 夜班原型 — 畫面層
 * 只讀取 NightSim 的狀態並下指令；所有規則都在 nightshift/sim.js。
 * 沿用 index.html 既有的 3D 園區（木馬、咖啡杯、摩天輪模型與相機）。 */
(function () {
  "use strict";
  var api = window.StarlightPark && window.StarlightPark.night;
  if (!api || !window.NightSim || !window.NightClock) return;
  var Sim = window.NightSim, Clock = window.NightClock, THREE = api.THREE;

  var RIDE_IDX = { carousel: 0, cups: 1, ferris: 2 };
  var ICON = { carousel: "🎠", cups: "☕", ferris: "🎡", entrance: "🎟️" };
  var SAVE_KEY = "starlightNightV1";
  var SEEDS = [
    { seed: 1, name: "夜班一" }, { seed: 2, name: "夜班二" }, { seed: 3, name: "夜班三" }
  ];

  var S = null;           // 模擬狀態
  var clock = Clock.create();
  var ui = {};            // DOM 參照
  var softSeen = {};      // 已顯示的提示事件
  var lastLeft = 0, lastNotes = 0, lastDone = 0;
  var sheet = null;       // 目前開著的面板
  var pausedBySheet = false;
  var ended = false;
  var figs = [];          // 3D 小人
  var figOf = {};         // guestId -> fig
  var endT = 0;
  var tune = parseTune();

  /* ---------------- 小工具 ---------------- */
  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function btn(label, cls, onclick) {
    var b = h("button", "nsBtn " + (cls || ""), label);
    b.type = "button";
    b.addEventListener("click", function (ev) { ev.stopPropagation(); api.audioInit(); onclick(ev); });
    return b;
  }
  function name(id) { return Sim.NAMES[id]; }
  function fmt(t) { return Sim.fmtTime(t); }
  function toast(msg) {
    var t = h("div", "nsToast", msg);
    ui.toasts.appendChild(t);
    while (ui.toasts.children.length > 3) ui.toasts.removeChild(ui.toasts.firstChild);
    setTimeout(function () { t.classList.add("out"); }, 2600);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }
  function parseTune() {
    var q = new URLSearchParams(location.search), t = {};
    ["turn", "gather", "leave", "walk"].forEach(function (k) { if (q.has(k) && !isNaN(+q.get(k))) t[k] = +q.get(k); });
    return t;
  }

  /* ---------------- 存檔（種子＋指令紀錄；相同指令可重現） ---------------- */
  function save() {
    if (!S) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ seed: S.seed, scenario: S.scenario, log: S.log, t: S.t, over: S.over, tune: S.tune }));
    } catch (e) { /* 無法存檔時照常遊玩 */ }
  }
  function loadSave() {
    try { var raw = localStorage.getItem(SAVE_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function restore(data) {
    var opts = { until: data.t, tune: data.tune };
    if (data.scenario === "1940") opts.state = Sim.scenario1940(data.seed);
    return Sim.replay(data.seed, data.log || [], opts);
  }

  /* ---------------- DOM ---------------- */
  function buildDom() {
    var root = h("div", "", "");
    root.id = "nightUI";
    ui.root = root;
    ui.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ui.svg.setAttribute("id", "nsLines");
    ui.line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    ui.line.setAttribute("class", "nsDrag");
    ui.svg.appendChild(ui.line);
    root.appendChild(ui.svg);

    var top = h("div", "nsTop");
    ui.clock = h("div", "nsPill nsClock", "18:00");
    ui.power = h("div", "nsPill nsPower");
    ui.tickets = h("div", "nsPill nsTickets", "0/80");
    ui.pauseBtn = btn("❚❚", "nsIcon", function () { togglePause(); });
    ui.pauseBtn.setAttribute("aria-label", "暫停");
    ui.speedBtn = btn("1×", "nsIcon", function () { clock.speed = clock.speed === 1 ? 2 : 1; refreshHud(); });
    ui.speedBtn.setAttribute("aria-label", "速度");
    ui.skipBtn = btn("⏭", "nsIcon", function () { skipAhead(); });
    ui.skipBtn.setAttribute("aria-label", "跳到下一個事件");
    ui.menuBtn = btn("≡", "nsIcon", function () { openMenu(); });
    ui.menuBtn.setAttribute("aria-label", "選單");
    top.appendChild(ui.clock); top.appendChild(ui.power); top.appendChild(ui.tickets);
    var sp = h("div", "nsSpacer"); top.appendChild(sp);
    top.appendChild(ui.pauseBtn); top.appendChild(ui.menuBtn);
    root.appendChild(top);
    var ctl = h("div", "nsCtl");
    ctl.appendChild(ui.speedBtn); ctl.appendChild(ui.skipBtn);
    root.appendChild(ctl);

    ui.chips = {};
    ["entrance"].concat(Sim.STATIONS).forEach(function (id) {
      var c = h("button", "nsChip", "");
      c.type = "button";
      c.dataset.st = id;
      c.innerHTML = '<span class="ico">' + ICON[id] + '</span><span class="n"></span><span class="sub"></span>';
      c.style.visibility = "hidden";
      bindChip(c, id);
      root.appendChild(c);
      ui.chips[id] = c;
    });

    ui.forecast = h("div", "nsForecast");
    root.appendChild(ui.forecast);
    ui.sheet = h("div", "nsSheet");
    root.appendChild(ui.sheet);
    ui.modal = h("div", "nsModal");
    root.appendChild(ui.modal);
    ui.toasts = h("div", "nsToasts");
    root.appendChild(ui.toasts);
    api.stageEl.appendChild(root);

    document.addEventListener("keydown", function (e) {
      if (api.G.mode !== "night") return;
      if (e.key === " " && !isTyping(e)) { e.preventDefault(); if (!ui.modal.classList.contains("on")) togglePause(); }
      if (e.key === "Escape") closeSheet();
    });
    document.addEventListener("visibilitychange", function () { if (document.hidden) save(); });
    window.addEventListener("pagehide", save);
  }
  function isTyping(e) { var t = e.target; return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA"); }

  /* ---------------- 拖曳分流線：拖站到站；或點站開面板再選目的地 ---------------- */
  var drag = null;
  function bindChip(c, id) {
    c.addEventListener("pointerdown", function (e) {
      api.audioInit();
      if (!S || S.pending || ended) return;
      drag = { from: id, x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId };
      try { c.setPointerCapture(e.pointerId); } catch (err) {}
      e.stopPropagation();
    });
    c.addEventListener("pointermove", function (e) {
      if (!drag || drag.pid !== e.pointerId) return;
      var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > 10) drag.moved = true;
      if (drag.moved) {
        var r = api.stageEl.getBoundingClientRect(), cr = c.getBoundingClientRect();
        ui.line.setAttribute("x1", cr.left + cr.width / 2 - r.left);
        ui.line.setAttribute("y1", cr.top + cr.height / 2 - r.top);
        ui.line.setAttribute("x2", e.clientX - r.left);
        ui.line.setAttribute("y2", e.clientY - r.top);
        ui.svg.classList.add("on");
        highlightTarget(e.clientX, e.clientY);
      }
    });
    function end(e) {
      if (!drag || drag.pid !== e.pointerId) return;
      var d = drag; drag = null;
      ui.svg.classList.remove("on");
      clearHighlight();
      if (!d.moved) { openStation(id); return; }
      var target = chipAt(e.clientX, e.clientY);
      if (!target || target === d.from) return;
      if (d.from === "entrance") { if (target !== "entrance") setSign("entrance", target); return; }
      if (target === "entrance") return;
      openSplit(d.from, target);
    }
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", function () { drag = null; ui.svg.classList.remove("on"); clearHighlight(); });
  }
  function chipAt(x, y) {
    var found = null;
    Object.keys(ui.chips).forEach(function (id) {
      var r = ui.chips[id].getBoundingClientRect();
      if (x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12) found = id;
    });
    return found;
  }
  function highlightTarget(x, y) {
    var t = chipAt(x, y);
    Object.keys(ui.chips).forEach(function (id) { ui.chips[id].classList.toggle("target", id === t && id !== drag.from); });
  }
  function clearHighlight() { Object.keys(ui.chips).forEach(function (id) { ui.chips[id].classList.remove("target"); }); }

  /* ---------------- 主流程 ---------------- */
  function enterNight() {
    api.audioInit();
    if (!ui.root) buildDom();
    api.G.mode = "night";
    api.G.nightTarget = 0.45;
    if (api.lite) { ui.root.classList.add("on"); showStartMenu(); return; }
    api.envHub.visible = true;
    api.hubVisitors.forEach(function (v) { v.g.visible = false; });
    api.riders.forEach(function (r) { r.g.visible = false; });
    api.queueVisitors.forEach(function (v) { v.g.visible = false; });
    api.photoVisitor.visible = false;
    api.cat.position.set(1.6, 0.08, 10.6);
    api.RIDES.forEach(function (ride, i) {
      api.applyHubRideState(ride);
      ride.speedTarget = 0;
      if (i > 2) { api.setRusty(ride, 0.3); ride.bulbs.forEach(function (b) { api.setBulb(b, 0); }); }
    });
    api.frameCamera(true);
    ui.root.classList.add("on");
    if (!figs.length) buildFigures();
    showStartMenu();
  }
  function exitNight() {
    save();
    closeSheet(); closeModal();
    ui.root.classList.remove("on");
    figs.forEach(function (f) { f.g.visible = false; });
    S = null;
    api.G.mode = "hub";
    api.enterHub();
    if (api.lite) setTimeout(enterNight, 0);
  }

  function startNight(state, label) {
    S = state;
    S.tune = S.tune || Sim.DEFAULT_TUNE;
    ended = false; softSeen = {}; endT = 0;
    var st0 = Sim.stats(S);
    lastLeft = st0.left; lastDone = st0.completed; lastNotes = S.notes.length;
    SOFT_SKIP_BEFORE(S.t);
    clock = Clock.create();
    figOf = {}; figs.forEach(function (f) { f.gid = null; f.g.visible = false; });
    if (!api.lite) api.RIDES.forEach(function (ride, i) {
      if (i > 2) return;
      api.setRusty(ride, i === 2 && !S.st.ferris.open ? 0.55 : 0);
      ride.dirt.forEach(function (d) { d.health = 0; d.mesh.visible = false; });
    });
    api.setZoom(1);
    closeModal(); closeSheet();
    refreshAll();
    save();
    if (label) toast(label);
    if (S.t === 0) stepOnce(); // 18:00 的開場說明立刻出現
    checkPending();
  }
  function SOFT_SKIP_BEFORE(t) {
    Sim.SOFT_EVENTS.forEach(function (ev) { if (ev.t < t) softSeen[ev.t] = true; });
  }

  function newNight(seed) {
    var s = Sim.createNight(seed, { tune: tune });
    startNight(s, null);
  }

  /* 每一畫格（由 index.html 的主迴圈呼叫） */
  function tick(dt, t) {
    if (!S) return;
    var blocked = !!S.pending || ended || ui.modal.classList.contains("on");
    var n = Clock.feed(clock, dt * 1000, { hidden: document.hidden, blocked: blocked });
    for (var i = 0; i < n; i++) {
      if (!stepOnce()) break;
    }
    if (!api.lite) updateScene(dt, t);
    positionChips();
  }

  function stepOnce() {
    // 先看有沒有提示事件要在這一分鐘停下來
    for (var k = 0; k < Sim.SOFT_EVENTS.length; k++) {
      var ev = Sim.SOFT_EVENTS[k];
      if (ev.t === S.t && !softSeen[ev.t]) { softSeen[ev.t] = true; showSoft(ev); return false; }
    }
    var moved = Sim.advance(S);
    if (!moved) {
      if (S.over) { onEnd(); return false; }
      if (S.pending) { checkPending(); return false; }
      return false;
    }
    afterStep();
    return true;
  }
  function afterStep() {
    var st = Sim.stats(S);
    if (st.left > lastLeft) toast((st.left - lastLeft) + " 位客人等太久離場了");
    if (st.completed > lastDone) api.sfx.coin();
    lastLeft = st.left; lastDone = st.completed;
    while (lastNotes < S.notes.length) {
      var note = S.notes[lastNotes++];
      if (note.type === "battery") { toast("⭐ 連續三班都送出 4 張以上滿票，星星叼來一枚臨時電池"); api.sfx.chime(); }
    }
    api.G.nightTarget = Math.min(1, 0.45 + S.t / 75 * 0.55);
    if (S.t % 10 === 0) save();
    refreshAll();
  }

  function skipAhead() {
    if (!S || S.pending || ended) return;
    closeSheet();
    var stops = [Sim.END_T];
    Sim.EVENTS.concat(Sim.SOFT_EVENTS).forEach(function (e) { if (e.t > S.t) stops.push(e.t); });
    Sim.BATCHES.forEach(function (b) { if (b.t > S.t) stops.push(b.t); });
    var target = Math.min.apply(null, stops);
    var guard = 0;
    while (S.t < target && guard++ < 300) { if (!stepOnce()) break; }
    toast("跳到 " + fmt(S.t));
    // 停在事件時刻時，立刻跳出該事件（不用等下一個畫格）
    if (!S.pending && !ui.modal.classList.contains("on")) stepOnce();
  }

  function togglePause() {
    if (!S) return;
    clock.paused = !clock.paused;
    pausedBySheet = false;
    refreshHud();
  }

  /* ---------------- HUD ---------------- */
  function refreshAll() { refreshHud(); refreshChips(); refreshForecast(); if (sheet && sheet.refresh) sheet.refresh(); }
  function refreshHud() {
    if (!S) return;
    var st = Sim.stats(S);
    ui.clock.textContent = fmt(S.t);
    var cap = Sim.powerCap(S), used = st.powerUsed, cells = "";
    for (var i = 0; i < Math.max(cap, S.powerTotal); i++) cells += '<i class="' + (i < used ? "used" : "") + (i >= S.powerTotal ? " bat" : "") + '"></i>';
    if (S.battery.held) cells += '<b class="batHeld" title="臨時電池">🔋</b>';
    ui.power.innerHTML = '<span class="lbl">電</span>' + cells;
    ui.power.onclick = S.battery.held ? function () { cmd({ type: "battery" }, "臨時電池啟用：15 分鐘內多 1 格電"); } : null;
    ui.power.classList.toggle("tap", !!S.battery.held);
    ui.tickets.innerHTML = '<span class="lbl">滿票</span>' + st.completed + "/80";
    ui.pauseBtn.textContent = clock.paused ? "▶" : "❚❚";
    ui.pauseBtn.setAttribute("aria-label", clock.paused ? "繼續" : "暫停");
    ui.speedBtn.textContent = clock.speed + "×";
    ui.root.classList.toggle("paused", clock.paused);
  }

  function stationState(id) {
    var st = S.st[id];
    if (!st.open) return { cls: "broken", text: "待修" };
    if (st.stopped) return { cls: "stopped", text: "停車中" };
    if (st.status === "running") {
      var left = st.runEnds - S.t;
      return { cls: "running", text: (left > 0 ? "運轉 " + left + " 分" : "回站中") + (st.stopAfter ? "・本班後停" : "") };
    }
    if (id === "ferris" && S.reservation.active) {
      var kept = 0;
      S.guests.forEach(function (g) { if (g.reserved && (g.where === "queue" || g.where === "walk")) kept++; });
      return { cls: "loading", text: "21:45 末班・保留 " + kept + "/" + S.reservation.n };
    }
    if (st.powerWait) return { cls: "power", text: "⚡ 等電" };
    if (st.nextDepart != null && st.queue.length) return { cls: "loading", text: fmt(st.nextDepart) + " 發車" };
    return { cls: "idle", text: "空站" };
  }
  function oldestWait(id) {
    var w = 0;
    S.st[id].queue.forEach(function (gid) { var g = S.guests[gid]; if (!g.reserved) w = Math.max(w, S.t - g.queueSince); });
    return w;
  }
  function refreshChips() {
    if (!S) return;
    Sim.STATIONS.forEach(function (id) {
      var c = ui.chips[id], st = S.st[id], ss = stationState(id);
      var w = oldestWait(id);
      c.querySelector(".n").textContent = st.queue.length;
      c.querySelector(".sub").textContent = ss.text;
      c.className = "nsChip " + ss.cls + (w >= Sim.AMBER_AFTER ? " amber" : "") + (S.signs[id] ? " signed" : "");
      c.setAttribute("aria-label", name(id) + "，排隊 " + st.queue.length + " 人，" + ss.text);
      c.dataset.sign = S.signs[id] ? "→" + name(S.signs[id]) : "";
    });
    var e = ui.chips.entrance;
    var up = Sim.upcomingBatch(S);
    var nextB = Sim.BATCHES.filter(function (b) { return b.t > S.t || (b.t === S.t && S.pending); })[0];
    e.querySelector(".n").textContent = nextB ? "+" + nextB.n : "";
    e.querySelector(".sub").textContent = (S.entranceSign === "auto" ? "自動分配" : "先去" + name(S.entranceSign)) + (nextB ? "・" + fmt(nextB.t) : "");
    e.className = "nsChip entrance" + (up ? " soon" : "");
    e.setAttribute("aria-label", "入口指示牌：" + (S.entranceSign === "auto" ? "自動" : name(S.entranceSign)));
  }
  function refreshForecast() {
    if (!S) return;
    var html = "";
    Sim.STATIONS.forEach(function (id) {
      var st = S.st[id];
      var line;
      if (!st.open) line = "20:00 維修";
      else {
        var pv = Sim.previewStation(S, id);
        line = pv.length ? pv.map(function (p) { return fmt(p.t) + " " + p.boarded + "/" + p.seats; }).join("　") : "暫無發車";
      }
      html += '<div class="fc"><b>' + ICON[id] + " " + name(id) + "</b><span>" + line + "</span></div>";
    });
    ui.forecast.innerHTML = html;
  }

  function positionChips() {
    if (!S || !ui.root.classList.contains("on")) return;
    if (api.lite) {
      Object.keys(ui.chips).forEach(function (id) {
        var p = api.chipPos(id);
        ui.chips[id].style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y) + "px) translate(-50%,-100%)";
        ui.chips[id].style.visibility = "visible";
      });
      return;
    }
    var camFwd = new THREE.Vector3();
    api.camera.getWorldDirection(camFwd);
    Object.keys(ui.chips).forEach(function (id) {
      var wp;
      if (id === "entrance") wp = new THREE.Vector3(0, 4.6, 12.4);
      else {
        var def = api.RIDE_DEFS[RIDE_IDX[id]];
        wp = new THREE.Vector3(def.plot[0], def.labelH * def.scale + 0.6, def.plot[1]);
      }
      var px = api.toPx(wp);
      var inFront = wp.clone().sub(api.camera.position).dot(camFwd) > 0;
      var c = ui.chips[id];
      c.style.transform = "translate(" + Math.round(px.x) + "px," + Math.round(px.y) + "px) translate(-50%,-100%)";
      c.style.visibility = (px.behind || !inFront) ? "hidden" : "visible";
    });
  }

  /* ---------------- 指令 ---------------- */
  function cmd(c, okMsg) {
    var r = Sim.apply(S, c);
    if (!r.ok) { toast(r.error); api.sfx.buzz(); return r; }
    api.sfx.pop();
    if (okMsg) toast(okMsg);
    save();
    refreshAll();
    return r;
  }
  function setSign(from, to) {
    var r = cmd({ type: "sign", from: from, to: to },
      from === "entrance" ? (to ? "入口指示牌：先去" + name(to) : "入口改為自動分配")
        : (to ? name(from) + "搭完 → " + name(to) : name(from) + "搭完改為自動選站"));
    return r;
  }

  /* ---------------- 面板 ---------------- */
  function closeSheet() {
    ui.sheet.className = "nsSheet";
    ui.sheet.innerHTML = "";
    sheet = null;
    if (pausedBySheet) { clock.paused = false; pausedBySheet = false; refreshHud(); }
  }
  function openSheetShell(title, opts) {
    closeSheet();
    opts = opts || {};
    if (opts.pause && !clock.paused) { clock.paused = true; pausedBySheet = true; refreshHud(); }
    var head = h("div", "nsSheetHead");
    head.appendChild(h("div", "nsSheetTitle", title));
    head.appendChild(btn("✕", "nsIcon ghost", closeSheet));
    ui.sheet.appendChild(head);
    var body = h("div", "nsSheetBody");
    ui.sheet.appendChild(body);
    ui.sheet.className = "nsSheet on";
    return body;
  }

  function ticketLabel(g) {
    var tk = g.ticket;
    if (tk.type === "free") return "自由票";
    if (tk.type === "des") return "指定" + name(tk.a);
    return "接力 " + name(tk.a) + "→" + name(tk.b);
  }
  function queueGroups(id) {
    var groups = {};
    S.st[id].queue.forEach(function (gid) {
      var g = S.guests[gid];
      var k = ticketLabel(g) + (g.stamps.length ? "（已蓋" + name(g.stamps[0]) + "）" : "") + (g.reserved ? "・末班保留" : "");
      groups[k] = (groups[k] || 0) + 1;
    });
    return Object.keys(groups).map(function (k) { return { k: k, n: groups[k] }; }).sort(function (a, b) { return b.n - a.n; });
  }

  function openStation(id) {
    if (!S || ended) return;
    if (id === "entrance") return openEntrance();
    api.sfx.pop();
    var body = openSheetShell(ICON[id] + " " + name(id));
    sheet = { id: id, refresh: function () { renderStation(body, id); } };
    renderStation(body, id);
  }
  function renderStation(body, id) {
    var st = S.st[id];
    body.innerHTML = "";
    var ss = stationState(id);
    var stats = st.pendingStats || st.stats;
    var modName = st.module ? Sim.MODULES[id][st.module].name + (st.pendingStats ? "（下一班生效）" : "") : (st.open ? "原廠設定" : "待修");
    body.appendChild(h("div", "nsRow", '<span class="tag ' + ss.cls + '">' + ss.text + "</span>" +
      '<span class="spec">' + modName + "・" + stats.power + " 電／" + stats.seats + " 席／" + stats.dur + " 分</span>"));
    if (!st.open) {
      body.appendChild(h("p", "nsNote", "20:00 第二場維修後開放。"));
      return;
    }
    var pv = Sim.previewStation(S, id);
    body.appendChild(h("div", "nsRow", "<b>下兩班</b> " + (pv.length ? pv.map(function (p) {
      return fmt(p.t) + " 載 " + p.boarded + "/" + p.seats; }).join("，") : "目前沒有可發的班次")));
    var groups = queueGroups(id);
    var q = h("div", "nsQueue");
    q.appendChild(h("div", "qh", "排隊 " + st.queue.length + " 人" + (oldestWait(id) >= Sim.AMBER_AFTER ? '<span class="amberTxt">⌛ 最久已等 ' + oldestWait(id) + " 分</span>" : "")));
    groups.slice(0, 6).forEach(function (gr) { q.appendChild(h("div", "qr", "<span>" + gr.k + "</span><b>" + gr.n + "</b>")); });
    if (!groups.length) q.appendChild(h("div", "qr", "<span>目前沒有人排隊</span>"));
    body.appendChild(q);

    body.appendChild(h("div", "nsLabel", "分流到別站（每次最多 6 人，耗 2 分鐘，保留等待時間）"));
    var row = h("div", "nsBtnRow");
    Sim.STATIONS.forEach(function (to) {
      if (to === id) return;
      var mv = S.st[to].open ? Sim.movable(S, id, to).ids.length : 0;
      var b = btn(ICON[to] + " " + name(to) + (S.st[to].open ? "（可轉 " + mv + "）" : "（未開放）"), "", function () { openSplit(id, to); });
      b.disabled = !S.st[to].open;
      row.appendChild(b);
    });
    body.appendChild(row);

    body.appendChild(h("div", "nsLabel", "指示牌：搭完後優先前往"));
    var row2 = h("div", "nsSeg");
    [null].concat(Sim.STATIONS.filter(function (x) { return x !== id; })).forEach(function (to) {
      var b = btn(to ? name(to) : "自動", S.signs[id] === to ? "on" : "", function () { setSign(id, to); });
      row2.appendChild(b);
    });
    body.appendChild(row2);

    var stopLabel = st.stopped ? "恢復發車" : (st.stopAfter ? "取消「本班後停車」" : (st.status === "running" ? "本班結束後停車" : "暫停發車"));
    var row3 = h("div", "nsBtnRow");
    row3.appendChild(btn(stopLabel, st.stopped || st.stopAfter ? "warn" : "", function () {
      var on = !(st.stopped || st.stopAfter);
      cmd({ type: "stopAfter", station: id, on: on }, on ? name(id) + (st.status === "running" ? "本班結束後停車，釋放 " + st.runPower + " 格電" : "暫停發車") : name(id) + "恢復發車");
    }));
    body.appendChild(row3);
  }

  function openEntrance() {
    api.sfx.pop();
    var body = openSheetShell(ICON.entrance + " 入口指示牌");
    sheet = { id: "entrance", refresh: function () { render(); } };
    function render() {
      body.innerHTML = "";
      var nextB = Sim.BATCHES.filter(function (b) { return b.t > S.t; })[0];
      body.appendChild(h("div", "nsRow", nextB ? "下一批 " + fmt(nextB.t) + " 入園 " + nextB.n + " 人" : "今晚的客人都已入園"));
      var up = Sim.upcomingBatch(S);
      if (up) body.appendChild(h("div", "nsRow", "<b>已公開需求</b> " + mixText(up.mix)));
      body.appendChild(h("div", "nsLabel", "新入園的客人先排"));
      var seg = h("div", "nsSeg");
      [null].concat(Sim.STATIONS).forEach(function (to) {
        var on = to ? S.entranceSign === to : S.entranceSign === "auto";
        var b = btn(to ? name(to) : "自動", on ? "on" : "", function () { setSign("entrance", to); });
        if (to && !S.st[to].open) b.disabled = true;
        seg.appendChild(b);
      });
      body.appendChild(seg);
      body.appendChild(h("p", "nsNote", "票面不接受的站會自動改送預測最早能登車的合法站。"));
    }
    render();
  }
  function mixText(mix) {
    var parts = ["自由票 " + mix.free];
    Object.keys(mix.des).forEach(function (k) { parts.push("指定" + name(k) + " " + mix.des[k]); });
    Object.keys(mix.relay).forEach(function (k) { var ab = k.split(">"); parts.push("接力" + name(ab[0]) + "→" + name(ab[1]) + " " + mix.relay[k]); });
    return parts.join("、");
  }

  /* 分流面板：按住調整 0～6 人，放開前顯示預覽；預覽不替玩家發出決定 */
  function openSplit(from, to) {
    if (!S.st[to].open) { toast(name(to) + "還沒開放"); return; }
    api.sfx.pop();
    var body = openSheetShell(ICON[from] + " " + name(from) + " → " + ICON[to] + " " + name(to), { pause: true });
    var picks = Sim.movable(S, from, to);
    var max = Math.min(Sim.MOVE_MAX, picks.ids.length);
    var n = max === 0 ? 0 : Math.min(max, 3);
    sheet = { id: "split", refresh: null };
    var info = h("div", "nsRow", "");
    body.appendChild(info);
    if (!max) {
      info.innerHTML = "沒有可以轉乘的客人：" + (picks.reason || "隊伍是空的");
    } else {
      info.innerHTML = "隊尾可轉乘 <b>" + picks.ids.length + "</b> 人";
    }
    var ctl = h("div", "nsSplitCtl");
    var minus = btn("−", "nsIcon big", function () { setN(n - 1); });
    var val = h("div", "nsSplitVal", "");
    var plus = btn("＋", "nsIcon big", function () { setN(n + 1); });
    var slider = h("input", "nsSlider");
    slider.type = "range"; slider.min = 0; slider.max = max; slider.step = 1; slider.value = n;
    slider.setAttribute("aria-label", "分流人數");
    slider.addEventListener("input", function () { setN(+slider.value); });
    ctl.appendChild(minus); ctl.appendChild(val); ctl.appendChild(plus);
    body.appendChild(ctl);
    body.appendChild(slider);
    var pv = h("div", "nsPreview", "");
    body.appendChild(pv);
    var row = h("div", "nsBtnRow");
    var go = btn("送出", "primary", function () {
      if (n <= 0) return;
      var r = cmd({ type: "move", from: from, to: to, n: n }, "已分流 " + n + " 人到" + name(to) + "，2 分鐘後抵達");
      if (r.ok) closeSheet();
    });
    row.appendChild(go);
    var isSign = S.signs[from] === to;
    row.appendChild(btn(isSign ? "取消指示牌" : "設為指示牌", "", function () {
      setSign(from, isSign ? null : to); closeSheet();
    }));
    body.appendChild(row);
    function setN(v) {
      n = Math.max(0, Math.min(max, v));
      slider.value = n;
      val.textContent = n + " 人";
      go.textContent = n ? "送出 " + n + " 人" : "送出";
      go.disabled = n === 0;
      var p = Sim.previewMove(S, from, to, n);
      pv.textContent = p.ok ? p.text : p.error;
    }
    setN(n);
  }

  /* ---------------- 待決定事項（全園停表） ---------------- */
  function closeModal() { ui.modal.className = "nsModal"; ui.modal.innerHTML = ""; }
  function modalShell(title, sub) {
    closeSheet();
    ui.modal.innerHTML = "";
    var card = h("div", "nsCard");
    card.appendChild(h("h2", "", title));
    if (sub) card.appendChild(h("p", "nsSub", sub));
    ui.modal.appendChild(card);
    ui.modal.className = "nsModal on";
    return card;
  }
  function checkPending() {
    if (!S || !S.pending) return;
    var p = S.pending.type;
    if (p === "repairCarousel") showRepairPick();
    else if (p === "commission") showCommission();
    else if (p === "repairFerris") showFerrisIntro();
    else if (p === "reserve") showReserve();
  }

  function showRepairPick() {
    var card = modalShell("18:30 工坊送來一組傳動件", "選一座設施進維修，修好後再選改裝模組。維修期間全園停表。");
    var row = h("div", "nsChoice");
    var a = btn('<span class="big">🎠</span><b>木馬</b><small>三組升降盤不同步</small>', "choice", function () { showLinkage(); });
    var b = btn('<span class="big">☕</span><b>咖啡杯</b><small>下一版開放</small>', "choice locked", function () { toast("咖啡杯維修在下一版開放"); });
    b.setAttribute("aria-disabled", "true");
    row.appendChild(a); row.appendChild(b);
    card.appendChild(row);
  }

  /* ---- 木馬連動盤 ---- */
  function showLinkage() {
    var L = Sim.linkage;
    var p = L.create("standard");
    var solution = L.solve("standard");
    var hintLv = 0;
    var card = modalShell("木馬連動盤", "");
    card.classList.add("repair");
    var symptom = h("div", "nsSymptom", "月馬在空拍才抬頭。");
    card.appendChild(symptom);
    var tools = h("div", "nsRepairTools");
    var undoB = btn("↶ 復原", "nsIcon ghost wide", function () { L.undo(p); render(); });
    var hintB = btn("提示", "nsIcon ghost wide", function () { hintLv = Math.min(3, hintLv + 1); render(); });
    tools.appendChild(undoB); tools.appendChild(hintB);
    card.appendChild(tools);
    var board = h("div", "nsLinkage");
    card.appendChild(board);
    var hintBox = h("div", "nsHint", "");
    card.appendChild(hintBox);
    var testB = btn("試車一圈", "primary", function () { testRun(); });
    var footer = h("div", "nsBtnRow"); footer.appendChild(testB);
    card.appendChild(footer);
    var preview = null;
    function render() {
      board.innerHTML = "";
      L.DEF.names.forEach(function (nm, i) {
        var row = h("div", "plate" + (preview && preview.indexOf(i) >= 0 ? " preview" : "") + (hintLv >= 2 && (i === 1 || i === 2) ? " linked" : ""));
        row.appendChild(h("div", "horse", { 0: "⭐", 1: "🌙", 2: "🌸" }[i] + "<span>" + nm + "馬</span>"));
        var left = btn("◀", "nsIcon arrow", function () { turn(i, -1); });
        var right = btn("▶", "nsIcon arrow", function () { turn(i, 1); });
        [left, right].forEach(function (b, k) {
          var dir = k === 0 ? -1 : 1;
          var timer = null;
          b.addEventListener("pointerdown", function () { timer = setTimeout(function () { preview = L.DEF.links[i]; render(); }, 350); });
          ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
            b.addEventListener(ev, function () { clearTimeout(timer); if (preview) { preview = null; setTimeout(render, 0); } });
          });
          if (hintLv >= 3 && solution && solution[stepIndex()] && solution[stepIndex()][0] === i && solution[stepIndex()][1] === dir) b.classList.add("pulse");
        });
        var track = h("div", "track");
        for (var c = 1; c <= 4; c++) {
          var cell = h("div", "cell" + (c === L.DEF.target[i] ? " goal" : "") + (c === p.pos[i] ? " cur" : ""), String(c));
          track.appendChild(cell);
        }
        row.appendChild(left); row.appendChild(track); row.appendChild(right);
        board.appendChild(row);
      });
      var hints = ["", "哪兩匹一起動？", "傳動線把月盤和花盤連在一起：轉月盤，花盤也會跟著動。", "示範一步：照著閃爍的箭頭按。"];
      hintBox.textContent = hints[hintLv];
      undoB.disabled = !p.history.length;
    }
    function stepIndex() {
      // 從目前位置重新求解，示範下一步
      var cur = p.pos.join(",");
      var start = L.create("standard").pos.join(",");
      if (cur === start) return 0;
      solution = bfsFrom(p.pos);
      return 0;
    }
    function bfsFrom(pos) {
      var q = [{ pos: pos, path: [] }], seen = {};
      seen[pos.join(",")] = true;
      while (q.length) {
        var cur = q.shift();
        if (L.solved(cur.pos)) return cur.path;
        for (var i = 0; i < 3; i++) for (var d = -1; d <= 1; d += 2) {
          var r = L.turn({ pos: cur.pos }, i, d);
          if (!r.ok || seen[r.pos.join(",")]) continue;
          seen[r.pos.join(",")] = true;
          q.push({ pos: r.pos, path: cur.path.concat([[i, d]]) });
        }
      }
      return [];
    }
    function turn(i, dir) {
      var r = L.apply(p, i, dir);
      if (!r.ok) { api.sfx.buzz(); toast("再轉就超出刻線了"); return; }
      api.sfx.clank();
      render();
    }
    function testRun() {
      board.classList.add("spin");
      setTimeout(function () {
        board.classList.remove("spin");
        if (L.solved(p.pos)) {
          api.sfx.snap();
          showModulePick("carousel", p.history.length ? movesFromHistory(p) : solution);
        } else {
          var wrong = [];
          p.pos.forEach(function (v, i) { if (v !== L.DEF.target[i]) wrong.push(L.DEF.names[i] + "馬"); });
          api.sfx.buzz();
          symptom.textContent = "試車：" + wrong.join("、") + "還沒對上刻線，重調盤面再試一次。";
        }
      }, 900);
    }
    render();
  }
  /* 由盤面歷史還原玩家的操作（給模擬驗證） */
  function movesFromHistory(p) {
    var L = Sim.linkage, states = p.history.concat([p.pos]), moves = [];
    for (var k = 1; k < states.length; k++) {
      var a = states[k - 1], b = states[k];
      for (var i = 0; i < 3; i++) for (var d = -1; d <= 1; d += 2) {
        var r = L.turn({ pos: a }, i, d);
        if (r.ok && r.pos.join(",") === b.join(",")) { moves.push([i, d]); i = 3; break; }
      }
    }
    return moves;
  }

  function showModulePick(stId, solution) {
    var mods = Sim.MODULES[stId];
    var card = modalShell(stId === "carousel" ? "木馬修好了！選裝一組模組" : "摩天輪修好了！選末班配置",
      stId === "carousel" ? "裝上就能看到隊伍的下一班預測。" : "調電前先看哪幾班會受影響。");
    var row = h("div", "nsChoice");
    Object.keys(mods).forEach(function (k) {
      var m = mods[k];
      var pv = Sim.previewModule(S, stId, k);
      var others = Sim.STATIONS.filter(function (x) { return x !== stId && S.st[x].open; })
        .reduce(function (sum, x) { return sum + S.st[x].stats.power; }, 0);
      var total = others + m.power;
      var desc = m.power + " 電／" + m.seats + " 席／每輪 " + m.dur + " 分" +
        (stId === "ferris" && k === "pano" ? "，末班可預約 12 席" : "") +
        (stId === "carousel" ? "<br>20:00 摩天輪修好後還要 2～3 電" : "") +
        "<br>全開用電 " + total + "/" + S.powerTotal + (total > S.powerTotal ? "（會有班次等電）" : "") +
        "<br>下一班：" + (pv.length ? pv.map(function (x) { return fmt(x.t) + " 載 " + x.boarded + "/" + x.seats; }).join("，") : "—");
      row.appendChild(btn("<b>" + m.name + "</b><small>" + desc + "</small>", "choice", function () {
        var r = Sim.apply(S, { type: "repair", station: stId, module: k, solution: solution });
        if (!r.ok) { toast(r.error); return; }
        api.sfx.chime();
        if (stId === "ferris" && !api.lite) api.setRusty(api.RIDES[2], 0);
        closeModal(); save(); refreshAll();
        toast(name(stId) + "裝上" + m.name);
      }));
    });
    card.appendChild(row);
  }

  /* ---- 19:15 團體委託 ---- */
  function showCommission() {
    var card = modalShell("19:15 兩張團體委託", "選一張。20:00 那一波的指定票會照委託改變。");
    var row = h("div", "nsChoice");
    Object.keys(Sim.COMMISSIONS).forEach(function (k) {
      var c = Sim.COMMISSIONS[k];
      row.appendChild(btn("<b>" + c.name + "</b><small>" + c.desc + "</small>", "choice", function () {
        var r = Sim.apply(S, { type: "commission", pick: k });
        if (!r.ok) { toast(r.error); return; }
        api.sfx.pop(); closeModal(); save(); refreshAll();
      }));
    });
    card.appendChild(row);
  }

  /* ---- 摩天輪配重 ---- */
  function showFerrisIntro() {
    var card = modalShell("20:00 第二場維修：摩天輪", "24 位客人正在入園。修好摩天輪並選末班配置，期間全園停表。");
    var row = h("div", "nsBtnRow");
    row.appendChild(btn("開始維修", "primary", function () { showWeights(); }));
    card.appendChild(row);
  }
  function showWeights() {
    var W = Sim.weights;
    var pz = W.forSeed(S.seed);
    var p = { w: pz.w.slice(), locked: pz.locked };
    var swaps = [], sel = -1, hintLv = 0;
    var card = modalShell("摩天輪配重", "");
    card.classList.add("repair");
    var symptom = h("div", "nsSymptom", "輪圈轉到一半就往一邊沉。");
    card.appendChild(symptom);
    var tools = h("div", "nsRepairTools");
    var undoB = btn("↶ 復原", "nsIcon ghost wide", function () {
      var last = swaps.pop(); if (last) W.swap(p, last[0], last[1]); sel = -1; render();
    });
    var hintB = btn("提示", "nsIcon ghost wide", function () { hintLv = Math.min(3, hintLv + 1); render(); });
    tools.appendChild(undoB); tools.appendChild(hintB);
    card.appendChild(tools);
    var wheel = h("div", "nsWheel");
    card.appendChild(wheel);
    var hintBox = h("div", "nsHint", "");
    card.appendChild(hintBox);
    var footer = h("div", "nsBtnRow");
    footer.appendChild(btn("試車一圈", "primary", function () {
      wheel.classList.add("spin");
      setTimeout(function () {
        wheel.classList.remove("spin");
        if (W.solved(p.w)) { api.sfx.snap(); showModulePick("ferris", swaps.slice()); }
        else { api.sfx.buzz(); symptom.textContent = "試車：還有對側吊艙不一樣重，輪圈會往一邊沉。"; }
      }, 900);
    }));
    card.appendChild(footer);
    function render() {
      wheel.innerHTML = "";
      wheel.appendChild(h("div", "hub", ""));
      var sol = hintLv >= 3 ? W.solve(p) : null;
      for (var i = 0; i < 6; i++) {
        var ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
        var opp = (i + 3) % 6;
        var bad = p.w[i] !== p.w[opp];
        var b = btn("<span class=\"wt\">" + "●".repeat(p.w[i]) + "</span><small>" + p.w[i] + "</small>" + (i === p.locked ? '<em>🔒</em>' : ""),
          "cab" + (i === sel ? " sel" : "") + (i === p.locked ? " locked" : "") + (hintLv >= 2 && bad ? " bad" : "") +
          (sol && sol[0] && (sol[0][0] === i || sol[0][1] === i) ? " pulse" : ""),
          (function (idx) { return function () { tapCab(idx); }; })(i));
        b.style.left = (50 + Math.cos(ang) * 38) + "%";
        b.style.top = (50 + Math.sin(ang) * 38) + "%";
        b.setAttribute("aria-label", "第 " + (i + 1) + " 艙，配重 " + p.w[i] + (i === p.locked ? "，固定" : ""));
        wheel.appendChild(b);
      }
      var hints = ["", "對面的兩艙要一樣重。", "紅框標出重量對不上的對側吊艙。", "照閃爍的兩艙互換一次。"];
      hintBox.textContent = hints[hintLv] || "";
      if (!hintLv) hintBox.textContent = "點兩個吊艙互換配重。";
      undoB.disabled = !swaps.length;
    }
    function tapCab(i) {
      if (i === p.locked) { toast("這一艙的配重鎖住了"); api.sfx.buzz(); return; }
      if (sel < 0) { sel = i; api.sfx.pop(); render(); return; }
      if (sel === i) { sel = -1; render(); return; }
      if (W.swap(p, sel, i)) { swaps.push([Math.min(sel, i), Math.max(sel, i)]); api.sfx.clank(); }
      sel = -1; render();
    }
    render();
  }

  /* ---- 21:20 末班預約 ---- */
  function showReserve() {
    var f = S.st.ferris;
    var max = f.pendingStats ? f.pendingStats.seats : f.stats.seats;
    var card = modalShell("21:20 開放末班預約", "指定保留座位給 21:45 的末班摩天輪。保留的客人必須還能把摩天輪蓋進票孔，不會等到離場。");
    var eligible = 0;
    S.guests.forEach(function (g) {
      if ((g.where === "queue" || g.where === "walk" || g.where === "ride") && Sim.canRide(g, "ferris")) eligible++;
    });
    card.appendChild(h("p", "nsSub", "現在園內還能搭摩天輪的客人：" + eligible + " 位。末班至少要載 6 人才算通關。"));
    var n = Math.min(max, Math.max(6, 6));
    var ctl = h("div", "nsSplitCtl");
    var val = h("div", "nsSplitVal", "");
    ctl.appendChild(btn("−", "nsIcon big", function () { setN(n - 1); }));
    ctl.appendChild(val);
    ctl.appendChild(btn("＋", "nsIcon big", function () { setN(n + 1); }));
    card.appendChild(ctl);
    var row = h("div", "nsBtnRow");
    var go = btn("保留", "primary", function () {
      var r = Sim.apply(S, { type: "reserve", n: n });
      if (!r.ok) { toast(r.error); return; }
      api.sfx.pop(); closeModal(); save(); refreshAll();
      toast("末班保留 " + n + " 席");
    });
    row.appendChild(go);
    row.appendChild(btn("不預約", "", function () {
      Sim.apply(S, { type: "reserve", n: 0 }); closeModal(); save(); refreshAll();
    }));
    card.appendChild(row);
    function setN(v) { n = Math.max(6, Math.min(max, v)); val.textContent = n + " 席"; go.textContent = "保留 " + n + " 席"; }
    setN(n);
  }

  /* ---------------- 提示事件（自動暫停，不需要指令） ---------------- */
  function showSoft(ev) {
    var card;
    if (ev.t === 0) {
      card = modalShell("18:00 夜班開始", "今晚只有一位修復師、" + S.powerTotal + " 格電。");
      card.appendChild(h("div", "nsTips",
        "<p>🎟️ 每位客人拿一張<b>雙孔票</b>，搭過兩座不同、符合票面的設施才算一張滿票。</p>" +
        "<p>🎯 目標：22:00 前完成 <b>80 張滿票</b>，而且<b>最後一班摩天輪至少載 6 人</b>。</p>" +
        "<p>↔️ 入口現在都送去木馬。<b>從一座設施拖到另一座</b>就能分流；也可以點設施再選目的地。</p>" +
        "<p>⏸ 排隊滿 25 分會變琥珀色，滿 40 分還沒上車就會離場。</p>"));
    } else if (ev.t === 100) {
      var up = Sim.upcomingBatch(S);
      card = modalShell("19:40 預告下一波", up ? fmt(up.t) + " 入園 " + up.n + " 人：" + mixText(up.mix) : "");
      card.appendChild(h("p", "nsSub", "檢查誰已蓋一章，決定要不要為他們開第二站。20:00 摩天輪修好後才能搭。"));
    } else if (ev.t === 220) {
      var chk = Sim.lastRunCheck(S);
      card = modalShell("21:40 末班檢查", chk.ok ? "末班可以發車：預計載 " + chk.projected + " 人。" : "末班有狀況：");
      if (!chk.ok) {
        var ul = h("ul", "nsIssues");
        chk.issues.forEach(function (x) { ul.appendChild(h("li", "", x)); });
        card.appendChild(ul);
      }
    } else return;
    var row = h("div", "nsBtnRow");
    row.appendChild(btn("繼續", "primary", function () { closeModal(); }));
    card.appendChild(row);
  }

  /* ---------------- 結算 ---------------- */
  function onEnd() {
    if (ended) return;
    ended = true;
    endT = 0;
    save();
    refreshAll();
    api.setZoom(1.32);
    var r = S.result;
    setTimeout(function () {
      var card = modalShell(r.pass ? "今晚通關！" : "今晚沒能過關", "");
      card.classList.add("result");
      var medals = [
        { on: r.medals.lastRun, t: "開出末班", d: "末班摩天輪載 " + r.lastRunBoarded + " 人" },
        { on: r.medals.eighty, t: "滿 80 張", d: "完成 " + r.completed + " 張滿票" },
        { on: r.medals.ninetyFive, t: "滿 95 張且無人離場", d: r.left + " 位等到離場" }
      ];
      var m = h("div", "nsMedals");
      medals.forEach(function (x) { m.appendChild(h("div", "medal" + (x.on ? " on" : ""), "<span>" + (x.on ? "🏅" : "◯") + "</span><b>" + x.t + "</b><small>" + x.d + "</small>")); });
      card.appendChild(m);
      card.appendChild(h("p", "nsSub", "金色票根 " + r.gold + " 枚" + (r.commission ? "（委託" + (r.commissionBonus ? "達成 +" + r.commissionBonus : "未達成") + "）" : "")));
      card.appendChild(h("div", "nsCf", "<b>失分最多的一處</b><br>" + r.counterfactual.text));
      var row = h("div", "nsBtnRow");
      row.appendChild(btn("同種子重賽", "primary", function () {
        if (S.scenario === "1940") startNight(Sim.scenario1940(S.seed), "重玩 19:40 存檔");
        else newNight(S.seed);
      }));
      row.appendChild(btn("新夜班", "", function () { showStartMenu(); }));
      row.appendChild(btn("回園區", "", function () { exitNight(); }));
      card.appendChild(row);
      if (r.pass) { api.sfx.victory(); api.sfx.firework(); }
    }, 1600);
  }

  /* ---------------- 開始選單 ---------------- */
  function showStartMenu() {
    var card = modalShell("最後一班摩天輪", "今晚只有一位修復師、5 格電。你能讓八十位遊客帶著蓋滿章的票根離開，並在閉園前送最後一班客人上摩天輪嗎？");
    card.classList.add("start");
    var saved = loadSave();
    var col = h("div", "nsBtnCol");
    if (saved && !saved.over && saved.log) {
      col.appendChild(btn("繼續 " + fmt(saved.t) + " 的夜班", "primary", function () {
        var st = restore(saved);
        startNight(st, "已回到 " + fmt(st.t));
      }));
    }
    SEEDS.forEach(function (sd, i) {
      col.appendChild(btn("標準夜・" + sd.name, i === 0 && !(saved && !saved.over) ? "primary" : "", function () { newNight(sd.seed); }));
    });
    col.appendChild(btn("19:40 測試存檔", "", function () { startNight(Sim.scenario1940(), "19:40 存檔：木馬 18 人、咖啡杯 3 人"); }));
    col.appendChild(btn("回園區", "ghost", function () { exitNight(); }));
    card.appendChild(col);
    card.appendChild(h("p", "nsFine", "第一版原型：木馬、咖啡杯、摩天輪三座，5 格電。數值待測。"));
  }
  function openMenu() {
    if (!S) return showStartMenu();
    var wasPaused = clock.paused;
    clock.paused = true; refreshHud();
    var card = modalShell("暫停", fmt(S.t) + "・滿票 " + Sim.stats(S).completed + "/80");
    var col = h("div", "nsBtnCol");
    col.appendChild(btn("繼續", "primary", function () { closeModal(); clock.paused = wasPaused; refreshHud(); }));
    col.appendChild(btn("重開這個夜班", "", function () {
      if (S.scenario === "1940") startNight(Sim.scenario1940(S.seed), "重玩 19:40 存檔"); else newNight(S.seed);
    }));
    col.appendChild(btn("換一個夜班", "", function () { showStartMenu(); }));
    col.appendChild(btn("存檔並回園區", "ghost", function () { exitNight(); }));
    card.appendChild(col);
  }

  /* ---------------- 3D：排隊小人、設施運轉、燈 ---------------- */
  function buildFigures() {
    for (var i = 0; i < 64; i++) {
      var g = api.makeVisitor(i);
      g.scale.setScalar(0.62);
      g.visible = false;
      api.scene.add(g);
      figs.push({ g: g, gid: null, arms: g.userData.arms, ph: Math.random() * 6 });
    }
  }
  var CENTER = api.lite ? null : new THREE.Vector3(0, 0, 1.6);
  function plotPos(id) {
    if (id === "entrance") return new THREE.Vector3(0, 0.1, 12.0);
    var d = api.RIDE_DEFS[RIDE_IDX[id]];
    return new THREE.Vector3(d.plot[0], 0.1, d.plot[1]);
  }
  function queueSpot(id, k) {
    var base = plotPos(id);
    var dir = CENTER.clone().sub(base); dir.y = 0; dir.normalize();
    var perp = new THREE.Vector3(-dir.z, 0, dir.x);
    var row = Math.floor(k / 2), col = k % 2;
    return base.clone().add(dir.clone().multiplyScalar(3.25 + row * 0.62)).add(perp.multiplyScalar((col - 0.5) * 0.6));
  }
  function updateScene(dt, t) {
    // 要顯示的客人：各站隊伍前 14 位、走路中的人
    var want = {};
    Sim.STATIONS.forEach(function (id) {
      S.st[id].queue.slice(0, 14).forEach(function (gid, k) { want[gid] = { pos: queueSpot(id, k), walk: false }; });
    });
    S.guests.forEach(function (g) {
      if (g.where === "walk") {
        var dest = queueSpot(g.walkTo, Math.min(13, S.st[g.walkTo].queue.length));
        want[g.id] = { pos: dest, walk: true };
      }
    });
    figs.forEach(function (f) {
      if (f.gid != null && !want[f.gid]) { delete figOf[f.gid]; f.gid = null; f.g.visible = false; }
    });
    Object.keys(want).forEach(function (gid) {
      gid = +gid;
      var f = figOf[gid];
      if (!f || f.gid !== gid) {
        f = null;
        for (var i = 0; i < figs.length; i++) if (figs[i].gid == null) { f = figs[i]; break; }
        if (!f) return;
        f.gid = gid; figOf[gid] = f;
        var g = S.guests[gid];
        var from = g.stamps.length ? plotPos(g.stamps[g.stamps.length - 1]) : plotPos("entrance");
        f.g.position.copy(from);
        f.g.visible = true;
      }
      var w = want[gid];
      var to = w.pos;
      var d = to.clone().sub(f.g.position); d.y = 0;
      var dist = d.length();
      var spd = w.walk ? 4.5 : 3.2;
      if (dist > 0.02) {
        var stepLen = Math.min(dist, dt * spd);
        f.g.position.add(d.normalize().multiplyScalar(stepLen));
        f.g.rotation.y = Math.atan2(d.x, d.z);
        f.g.position.y = 0.1 + Math.abs(Math.sin(t * 9 + f.ph)) * 0.06;
      } else {
        f.g.rotation.y = Math.atan2(CENTER.x - f.g.position.x, CENTER.z - f.g.position.z) + Math.PI;
        f.g.position.y = 0.1;
      }
      var amber = S.guests[gid].where === "queue" && S.t - S.guests[gid].queueSince >= Sim.AMBER_AFTER;
      if (f.arms) f.arms.forEach(function (a, ai) { a.rotation.x = amber ? Math.sin(t * 6 + ai) * 0.5 : Math.sin(t * 2 + f.ph + ai) * 0.15; });
    });
    // 設施運轉與燈
    var lastRunActive = S.st.ferris.status === "running" && S.st.ferris.runStart === Sim.LAST_RUN_T;
    Sim.STATIONS.forEach(function (id) {
      var ride = api.RIDES[RIDE_IDX[id]], st = S.st[id];
      ride.speedTarget = st.status === "running" ? (clock.paused || S.pending ? 0.15 : 0.6) : 0;
      if (ended) ride.speedTarget = 0.5;
      var bulbs = ride.bulbs;
      if (!st.open && !ended) { bulbs.forEach(function (b) { api.setBulb(b, 0); }); return; }
      if (ended) {
        endT += dt / 3;
        bulbs.forEach(function (b, i) {
          var k = Math.max(0, Math.min(1, endT * 3 - RIDE_IDX[id] * 0.8 - i / bulbs.length));
          api.setBulb(b, k * (0.75 + 0.25 * Math.sin(t * 6 - i * 0.7)), false);
        });
        return;
      }
      if (id === "ferris" && lastRunActive) {
        // 末班輪圈由下往上點亮
        var prog = (S.t - st.runStart + Clock.fraction(clock)) / st.stats.dur;
        var sorted = bulbs.slice().sort(function (a, b) { return a.mesh.getWorldPosition(new THREE.Vector3()).y - b.mesh.getWorldPosition(new THREE.Vector3()).y; });
        sorted.forEach(function (b, i) { api.setBulb(b, i / sorted.length <= prog ? 1 : 0.08, false); });
        return;
      }
      bulbs.forEach(function (b) {
        var lit = st.status === "running" ? 0.75 + 0.25 * Math.sin(t * 6 - b.idx * 0.85 - b.ring * 2.1) : (st.stopped ? 0.05 : 0.3);
        api.setBulb(b, lit, false);
      });
    });
  }

  /* 點 3D 設施 */
  function tap(raycaster) {
    if (!S || ended) return;
    if (api.lite) return;
    var hits = raycaster.intersectObjects(api.hubHits, false);
    if (!hits.length) return;
    var idx = hits[0].object.userData.rideIdx;
    var id = Object.keys(RIDE_IDX).filter(function (k) { return RIDE_IDX[k] === idx; })[0];
    if (id) openStation(id);
  }

  api.hooks.tick = tick;
  api.hooks.tap = tap;
  api.hooks.enter = enterNight;

  // 園區頂端的夜班入口
  var entry = document.getElementById("nightShiftBtn");
  if (entry) entry.addEventListener("click", function () { api.audioInit(); enterNight(); });
  var q = new URLSearchParams(location.search);
  if (q.has("night")) {
    setTimeout(function () {
      enterNight();
      if (q.get("night") === "1940") startNight(Sim.scenario1940(), "19:40 存檔：木馬 18 人、咖啡杯 3 人");
    }, 300);
  }
  window.NightUI = { enter: enterNight, state: function () { return S; }, exit: exitNight,
    start: function (seed) { newNight(seed); }, start1940: function () { startNight(Sim.scenario1940(), null); } };
})();
