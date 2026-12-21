/* 星光樂園修復社 V5 — 本園空園的平面配置、碰撞、尋路（純資料＋純函式，可在 Node 測試）
 *
 * 單位：公尺。x 向東、z 向南（北 = -z），地面 y = 0。
 * 朝向 yaw：0 面北（-z），正值往西轉（與 three.js 相機相同：forward = (-sin yaw, 0, -cos yaw)）。
 * 路線開關 flags：{ weeds: 走廊雜草已清, shortcut: 回程捷徑柵門已開, gate: 大門已開 }。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ParkLayout = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PLAYER_R = 0.3;
  var BOUNDS = { x0: -24, x1: 14, z0: -15, z1: 20 };

  /* 主要設施位置 */
  var SPOTS = {
    gate: { x: 0, z: 20 },
    spawn: { x: 12.9, z: 15.3, yaw: Math.PI / 2 },
    carousel: { x: 0, z: -1, r: 4 },
    cups: { x: -16, z: -1, r: 3.6 },
    panel: { x: 4.8, z: 4.0, yaw: 0 },          // R01 接線箱，面南（+z）
    booth: { x0: -6.4, z0: 15.8, x1: -3.4, z1: 19.2 },
    entryPlaza: { x: 0, z: 16 },
    carouselPlaza: { x: 0, z: -1, r: 7.5 },
    cupsPlaza: { x: -16, z: -1, r: 5.5 }
  };

  /* 圍籬／樹籬線段：[x0, z0, x1, z1, id]。id 為 null 表示永久阻擋 */
  var SEGMENTS = [
    // 外圍：南側在大門開口 (-1.8～1.8) 斷開，東側在維修側門 (14.5～16.1) 斷開
    [-24, 20, -1.8, 20, null], [1.8, 20, 14, 20, null],
    [-24, -15, 14, -15, null],
    [-24, -15, -24, 20, null],
    [14, -15, 14, 14.5, null], [14, 16.1, 14, 20, null],
    // 北側封閉分區（火車、鬼屋、飛椅、摩天輪）
    [-24, -9, 14, -9, null],
    // 西側樹籬：走廊開口 (-2.8～0.8)、回程捷徑開口 (12.4～14.4)
    [-9, -9, -9, -2.8, null], [-9, 0.8, -9, 12.4, null], [-9, 14.4, -9, 20, null],
    // 會依進度開關的柵門
    [-9, 12.4, -9, 14.4, "shortcut"],   // 回程捷徑柵門（只能從西側拉開）
    [-1.8, 20, 1.8, 20, "gate"],        // 大門（玩家永遠不出園，遊客在開門後可通過）
    [14, 14.5, 14, 16.1, "sideDoor"]    // 維修側門，進來後關上
  ];

  /* 圓形障礙：[x, z, r, id] */
  var CIRCLES = [
    [0, -1, 4.15, "carousel"],
    [-16, -1, 3.75, "cups"],
    [2.25, 20, 0.35, null], [-2.25, 20, 0.35, null],   // 拱門柱
    [-2.6, 16.6, 0.2, "lever"]
  ];
  /* 方形障礙：[x0, z0, x1, z1, id] */
  var BOXES = [
    [-6.4, 15.8, -3.4, 19.2, "booth"],
    [2.3, 16.9, 2.9, 17.5, "ticketMachine"],
    [4.4, 3.6, 5.2, 4.45, "panel"],
    [-9.8, -2.8, -8.2, 0.8, "weeds"],
    // 長椅
    [5.2, 9.6, 6.8, 10.1, null], [-6.8, 9.6, -5.2, 10.1, null],
    [-19.6, 4.6, -18.0, 5.1, null]
  ];

  /* 路燈：主路、木馬廣場、走廊、杯廣場 */
  var LAMPS = [
    [2.4, 14, "main"], [-2.4, 11, "main"], [2.4, 8, "main"],
    [6.2, 2, "plaza"], [-6.2, 2, "plaza"], [6.2, -5, "plaza"], [-6.4, -4.6, "plaza"],
    [-7.6, 1.4, "corridor"], [-10.6, -3.2, "corridor"],
    [-12.2, 3.8, "cups"], [-19.8, -5.2, "cups"], [-12.4, 9.6, "return"], [-10.4, 13.6, "return"]
  ];
  var TREES = [
    [9.5, 6, 0.4], [10.5, -4, 0.45], [-4.5, 7.2, 0.4], [-21.5, 10, 0.45], [-20.5, -7, 0.4],
    [8.5, 17.5, 0.4], [-14.2, 15.8, 0.4], [11.5, 1.5, 0.35]
  ];
  LAMPS.forEach(function (l) { CIRCLES.push([l[0], l[1], 0.12, null]); });
  TREES.forEach(function (t) { CIRCLES.push([t[0], t[1], t[2], null]); });

  /* 可互動物件：anchor 為 3D 錨點；work 為工作位（人物站位）；face 為站在工作位時的朝向 */
  var INTERACTABLES = [
    { id: "r01", name: "R01 接線箱", anchor: [4.8, 0.95, 4.42], work: [4.8, 5.15], ignore: "panel" },
    { id: "linkage", name: "木馬連動盤", anchor: [2.75, 0.55, 1.75], work: [3.55, 2.55], ignore: "carousel" },
    { id: "carouselTest", name: "木馬試車桿", anchor: [3.55, 1.0, 1.2], work: [4.15, 1.75], ignore: "carousel" },
    { id: "cupsMech", name: "咖啡杯傳動", anchor: [-12.35, 0.55, -1], work: [-11.45, -1], ignore: "cups" },
    { id: "weeds", name: "走廊雜草", anchor: [-8.2, 0.6, -1], work: [-7.4, -1], ignore: "weeds" },
    { id: "shortcut", name: "回程捷徑柵門", anchor: [-9, 1.0, 13.4], work: [-9.8, 13.4], ignore: "shortcut" },
    { id: "ticket", name: "入口檢票機", anchor: [2.6, 1.1, 17.2], work: [1.75, 17.2], ignore: "ticketMachine" },
    { id: "lever", name: "開園桿", anchor: [-2.6, 1.1, 16.6], work: [-1.85, 16.6], ignore: "lever" }
  ];
  /* face：人物在工作位時應面向 anchor 的 yaw（依 forward = (-sin, -cos) 換算） */
  INTERACTABLES.forEach(function (it) {
    it.face = yawTo(it.work[0], it.work[1], it.anchor[0], it.anchor[2]);
  });

  /* 區域名稱（頂部站名） */
  var AREAS = [
    { name: "大門售票口", test: function (x, z) { return z > 12 && x > -9; } },
    { name: "咖啡杯", test: function (x, z) { return x <= -9; } },
    { name: "木馬廣場", test: function (x, z) { return dist(x, z, 0, -1) < 9.5; } },
    { name: "中央步道", test: function () { return true; } }
  ];

  function dist(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); }
  function yawTo(fx, fz, tx, tz) { return Math.atan2(-(tx - fx), -(tz - fz)); }
  function areaName(x, z) {
    for (var i = 0; i < AREAS.length; i++) if (AREAS[i].test(x, z)) return AREAS[i].name;
    return "";
  }

  /* 某障礙在此 flags 下是否存在。forVisitors：遊客可以通過已開的大門 */
  function active(id, flags) {
    flags = flags || {};
    if (id === "weeds") return !flags.weeds;
    if (id === "shortcut") return !flags.shortcut;
    if (id === "gate") return !(flags.visitor && flags.gate);
    return true;
  }

  function segClosest(px, pz, s) {
    var ax = s[0], az = s[1], bx = s[2], bz = s[3];
    var vx = bx - ax, vz = bz - az;
    var L = vx * vx + vz * vz;
    var t = L > 0 ? ((px - ax) * vx + (pz - az) * vz) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return [ax + vx * t, az + vz * t];
  }

  /* 點與所有障礙的最小「淨距離」（負值 = 重疊）。ignore：忽略的 id 集合 */
  function clearance(x, z, flags, ignore) {
    var best = Infinity, i, c, d;
    for (i = 0; i < SEGMENTS.length; i++) {
      var s = SEGMENTS[i];
      if (s[4] && (!active(s[4], flags) || (ignore && ignore[s[4]]))) continue;
      c = segClosest(x, z, s);
      d = dist(x, z, c[0], c[1]);
      if (d < best) best = d;
    }
    for (i = 0; i < CIRCLES.length; i++) {
      c = CIRCLES[i];
      if (c[3] && (!active(c[3], flags) || (ignore && ignore[c[3]]))) continue;
      d = dist(x, z, c[0], c[1]) - c[2];
      if (d < best) best = d;
    }
    for (i = 0; i < BOXES.length; i++) {
      var b = BOXES[i];
      if (b[4] && (!active(b[4], flags) || (ignore && ignore[b[4]]))) continue;
      var cx = Math.max(b[0], Math.min(b[2], x)), cz = Math.max(b[1], Math.min(b[3], z));
      var inside = x > b[0] && x < b[2] && z > b[1] && z < b[3];
      d = inside ? -Math.min(x - b[0], b[2] - x, z - b[1], b[3] - z) : dist(x, z, cx, cz);
      if (d < best) best = d;
    }
    return best;
  }

  /* 推出重疊：回傳修正後位置。碰到柵欄沿切線滑行 */
  function pushOut(x, z, r, flags) {
    for (var iter = 0; iter < 4; iter++) {
      var moved = false, i, c, d, nx, nz;
      for (i = 0; i < SEGMENTS.length; i++) {
        var s = SEGMENTS[i];
        if (s[4] && !active(s[4], flags)) continue;
        c = segClosest(x, z, s);
        d = dist(x, z, c[0], c[1]);
        if (d < r) {
          if (d < 1e-6) { nx = -(s[3] - s[1]); nz = s[2] - s[0]; var l = Math.sqrt(nx * nx + nz * nz) || 1; nx /= l; nz /= l; d = 0; }
          else { nx = (x - c[0]) / d; nz = (z - c[1]) / d; }
          x = c[0] + nx * r; z = c[1] + nz * r; moved = true;
        }
      }
      for (i = 0; i < CIRCLES.length; i++) {
        c = CIRCLES[i];
        if (c[3] && !active(c[3], flags)) continue;
        d = dist(x, z, c[0], c[1]);
        if (d < c[2] + r) {
          if (d < 1e-6) { nx = 1; nz = 0; } else { nx = (x - c[0]) / d; nz = (z - c[1]) / d; }
          x = c[0] + nx * (c[2] + r); z = c[1] + nz * (c[2] + r); moved = true;
        }
      }
      for (i = 0; i < BOXES.length; i++) {
        var b = BOXES[i];
        if (b[4] && !active(b[4], flags)) continue;
        var cx = Math.max(b[0], Math.min(b[2], x)), cz = Math.max(b[1], Math.min(b[3], z));
        var inside = x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3];
        if (inside) {
          var dl = x - b[0], dr = b[2] - x, dt = z - b[1], db = b[3] - z;
          var m = Math.min(dl, dr, dt, db);
          if (m === dl) x = b[0] - r; else if (m === dr) x = b[2] + r; else if (m === dt) z = b[1] - r; else z = b[3] + r;
          moved = true;
        } else {
          d = dist(x, z, cx, cz);
          if (d < r) { x = cx + (x - cx) / d * r; z = cz + (z - cz) / d * r; moved = true; }
        }
      }
      if (!moved) break;
    }
    return [x, z];
  }

  /* 一步移動（含子步進，避免高速穿透） */
  function move(x, z, dx, dz, r, flags) {
    var len = Math.sqrt(dx * dx + dz * dz);
    var n = Math.max(1, Math.ceil(len / (r * 0.5)));
    for (var i = 0; i < n; i++) {
      var p = pushOut(x + dx / n, z + dz / n, r, flags);
      x = p[0]; z = p[1];
    }
    return [x, z];
  }

  /* 2D 視線：兩點間不穿過任何牆、柵欄、建物（忽略 ignore 中的 id） */
  function segsCross(ax, az, bx, bz, cx, cz, dx, dz) {
    var d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
    var d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
    var d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    var d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function lineOfSight(ax, az, bx, bz, flags, ignore) {
    for (var k = 0; k < SEGMENTS.length; k++) {
      var sg = SEGMENTS[k];
      if (sg[4] && (!active(sg[4], flags) || (ignore && ignore[sg[4]]))) continue;
      if (segsCross(ax, az, bx, bz, sg[0], sg[1], sg[2], sg[3])) return false;
    }
    var L = dist(ax, az, bx, bz);
    var steps = Math.max(2, Math.ceil(L / 0.08));
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      if (clearance(ax + (bx - ax) * t, az + (bz - az) * t, flags, ignore) < -0.01) return false;
    }
    return true;
  }

  /* ---------------- 格子尋路 ---------------- */
  var CELL = 0.4;
  var GW = Math.round((BOUNDS.x1 - BOUNDS.x0) / CELL), GH = Math.round((BOUNDS.z1 - BOUNDS.z0) / CELL);
  var gridCache = {};
  function flagKey(flags, r) {
    flags = flags || {};
    return (flags.weeds ? "w" : "") + (flags.shortcut ? "s" : "") + (flags.gate && flags.visitor ? "g" : "") + "|" + r;
  }
  function grid(flags, r) {
    var key = flagKey(flags, r);
    if (gridCache[key]) return gridCache[key];
    var g = new Uint8Array(GW * GH);
    for (var j = 0; j < GH; j++) for (var i = 0; i < GW; i++) {
      var x = BOUNDS.x0 + (i + 0.5) * CELL, z = BOUNDS.z0 + (j + 0.5) * CELL;
      g[j * GW + i] = clearance(x, z, flags) > r ? 1 : 0;
    }
    gridCache[key] = g;
    return g;
  }
  function toCell(x, z) {
    return [Math.max(0, Math.min(GW - 1, Math.floor((x - BOUNDS.x0) / CELL))),
      Math.max(0, Math.min(GH - 1, Math.floor((z - BOUNDS.z0) / CELL)))];
  }
  function cellCenter(i, j) { return [BOUNDS.x0 + (i + 0.5) * CELL, BOUNDS.z0 + (j + 0.5) * CELL]; }
  function nearestFree(g, i, j) {
    if (g[j * GW + i]) return [i, j];
    for (var rad = 1; rad < 8; rad++) {
      for (var dj = -rad; dj <= rad; dj++) for (var di = -rad; di <= rad; di++) {
        var a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
        if (g[b * GW + a]) return [a, b];
      }
    }
    return null;
  }

  /* A*（8 方向）；回傳平滑後的路點陣列 [[x,z],...]（含終點），找不到回傳 null */
  function findPath(ax, az, bx, bz, flags, r) {
    r = r || PLAYER_R + 0.05;
    var g = grid(flags, r);
    var s = toCell(ax, az), t = toCell(bx, bz);
    s = nearestFree(g, s[0], s[1]); t = nearestFree(g, t[0], t[1]);
    if (!s || !t) return null;
    var N = GW * GH;
    var gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    var open = [], si = s[1] * GW + s[0], ti = t[1] * GW + t[0];
    gs[si] = 0;
    open.push([h(s[0], s[1]), si]);
    function h(i, j) { var dx = Math.abs(i - t[0]), dz = Math.abs(j - t[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); }
    var found = false;
    while (open.length) {
      var bi = 0;
      for (var k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      var cur = open[bi][1];
      open[bi] = open[open.length - 1]; open.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === ti) { found = true; break; }
      var ci = cur % GW, cj = (cur - ci) / GW;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        var ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
        var n = nj * GW + ni;
        if (!g[n] || closed[n]) continue;
        if (di && dj && (!g[cj * GW + ni] || !g[nj * GW + ci])) continue;
        var cost = gs[cur] + (di && dj ? 1.414 : 1);
        if (cost < gs[n]) { gs[n] = cost; from[n] = cur; open.push([cost + h(ni, nj), n]); }
      }
    }
    if (!found) return null;
    var cells = [];
    for (var c = ti; c !== -1; c = from[c]) cells.push(c);
    cells.reverse();
    var pts = cells.map(function (c) { var i = c % GW; return cellCenter(i, (c - i) / GW); });
    pts[pts.length - 1] = [bx, bz];
    // 拉直：能直達就跳過中間點
    var out = [], cx = ax, cz = az, idx = 0;
    while (idx < pts.length - 1) {
      var far = idx;
      for (var q = pts.length - 1; q > idx; q--) {
        if (clearPath(cx, cz, pts[q][0], pts[q][1], flags, r)) { far = q; break; }
      }
      if (far === idx) far = idx + 1;
      out.push(pts[far]); cx = pts[far][0]; cz = pts[far][1]; idx = far;
    }
    if (!out.length) out.push([bx, bz]);
    return out;
  }
  function clearPath(ax, az, bx, bz, flags, r) {
    var L = dist(ax, az, bx, bz), steps = Math.max(1, Math.ceil(L / 0.15));
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      if (clearance(ax + (bx - ax) * t, az + (bz - az) * t, flags) < r * 0.9) return false;
    }
    return true;
  }
  function pathLength(ax, az, pts) {
    var L = 0, x = ax, z = az;
    (pts || []).forEach(function (p) { L += dist(x, z, p[0], p[1]); x = p[0]; z = p[1]; });
    return L;
  }

  /* 營業路線是否接通：大門→木馬、木馬→咖啡杯、咖啡杯→大門（走回程捷徑） */
  var ROUTE_POINTS = {
    entrance: [0, 17.5], carousel: [0, 5], cups: [-11.6, 2.5]
  };
  function routeStatus(flags) {
    var f = { weeds: flags.weeds, shortcut: flags.shortcut };
    var P = ROUTE_POINTS;
    var a = !!findPath(P.entrance[0], P.entrance[1], P.carousel[0], P.carousel[1], f);
    // 木馬到咖啡杯必須走亮燈走廊（不算繞捷徑的遠路）
    var b = !!findPath(P.carousel[0], P.carousel[1], P.cups[0], P.cups[1], { weeds: f.weeds, shortcut: false });
    // 回程必須走捷徑：不經過走廊也能從咖啡杯回大門
    var c = !!findPath(P.cups[0], P.cups[1], P.entrance[0], P.entrance[1], { weeds: false, shortcut: f.shortcut });
    return { entranceToCarousel: a, carouselToCups: b, cupsToEntrance: c, ok: a && b && c };
  }

  return {
    PLAYER_R: PLAYER_R, BOUNDS: BOUNDS, SPOTS: SPOTS, SEGMENTS: SEGMENTS, CIRCLES: CIRCLES, BOXES: BOXES,
    LAMPS: LAMPS, TREES: TREES, INTERACTABLES: INTERACTABLES, ROUTE_POINTS: ROUTE_POINTS,
    dist: dist, yawTo: yawTo, areaName: areaName, clearance: clearance, pushOut: pushOut, move: move,
    lineOfSight: lineOfSight, findPath: findPath, pathLength: pathLength, routeStatus: routeStatus,
    interactable: function (id) { for (var i = 0; i < INTERACTABLES.length; i++) if (INTERACTABLES[i].id === id) return INTERACTABLES[i]; return null; }
  };
});
