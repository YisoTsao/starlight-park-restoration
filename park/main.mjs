/* 星光樂園修復社 V5｜燈亮了，人才回來 — 主程式
 * 模式：walk（肩後行走）、inspect（近景維修）、cut（演出鏡頭）、ops（營業總覽）。
 * 只有 walk 能移動；inspect 時工具輸入不會穿透成移動，退出時恢復先前鏡頭與朝向。 */
import { buildWorld, COLORS } from "./world.mjs";
import { makeRestorer, animateRestorer, makeCat, animateCat, makeVisitor, animateVisitor } from "./actors.mjs";
import { loadPanel, R01Puzzle } from "./r01.mjs";
import { LinkagePuzzle, CupsPuzzle } from "./mechs.mjs";
import { FirstNight, PRICE } from "./ops.mjs";

const THREE = globalThis.THREE;
const L = globalThis.ParkLayout;
const Pg = globalThis.ParkProgress;
const Sim = globalThis.NightSim;
const $ = (id) => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const params = new URLSearchParams(location.search);

/* ======================= 存檔 ======================= */
function readJSON(k) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
function loadSave() {
  const cur = readJSON(Pg.SAVE_KEY);
  if (cur) return { save: Pg.normalize(cur), migrated: false };
  const old = readJSON(Pg.OLD_KEYS.v2) || readJSON(Pg.OLD_KEYS.v1);
  const night = readJSON(Pg.OLD_KEYS.night);
  let nightPass = false;
  if (night && night.seed != null && Array.isArray(night.log)) {
    try {
      const s = Sim.replay(night.seed, night.log, { scenario: night.scenario, tune: night.tune, until: night.t });
      nightPass = !!(s.over && s.result && s.result.pass);
    } catch (e) { nightPass = false; }
  }
  const save = Pg.migrate(old, nightPass);
  return { save, migrated: !!(old || nightPass) };
}
const loaded = loadSave();
const save = loaded.save;
let storageOK = true;
let persistTimer = 0;
function persist(now) {
  if (!now) { persistTimer = 0.4; return; }
  try { localStorage.setItem(Pg.SAVE_KEY, JSON.stringify(save)); storageOK = true; }
  catch (e) { if (storageOK) toast("無法存檔：瀏覽器拒絕寫入。進度只會留到關閉分頁。", 4000); storageOK = false; }
}

/* ======================= 音效（WebAudio 程序音） ======================= */
const audio = (() => {
  let ac = null;
  function ctx() {
    if (save.settings.mute) return null;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  function tone(freq, dur, type = "sine", vol = 0.15, delay = 0, slide = 0) {
    const a = ctx(); if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol = 0.1, hp = 800, delay = 0) {
    const a = ctx(); if (!a) return;
    const t = a.currentTime + delay;
    const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = b; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
    s.connect(f).connect(g).connect(a.destination); s.start(t);
  }
  return {
    unlock: () => ctx(),
    step: () => noise(0.06, 0.05, 1600),
    click: () => tone(1400, 0.05, "square", 0.05),
    snip: () => { noise(0.05, 0.12, 3000); tone(2400, 0.04, "triangle", 0.08, 0.02); },
    plug: () => { tone(320, 0.08, "triangle", 0.15); noise(0.04, 0.08, 2000, 0.02); },
    thud: () => tone(140, 0.12, "sine", 0.18, 0, 0.6),
    buzz: () => tone(110, 0.35, "sawtooth", 0.06),
    lever: () => { tone(260, 0.1, "square", 0.05); noise(0.08, 0.06, 1200); },
    chime: () => [880, 1108, 1318].forEach((f, i) => tone(f, 0.6, "sine", 0.12, i * 0.12)),
    creak: () => tone(220, 0.5, "sawtooth", 0.03, 0, 0.7),
    clank: () => { tone(500, 0.08, "square", 0.05); noise(0.05, 0.08, 2500); },
    crank: () => noise(0.4, 0.04, 600),
    tick: (i) => tone([523, 587, 659, 698][i % 4], 0.18, "triangle", 0.08),
    musicBox: () => [784, 659, 523, 659, 784, 1046, 988, 784].forEach((f, i) => tone(f, 0.5, "sine", 0.1, i * 0.22)),
    whistle: () => { tone(988, 0.16, "sine", 0.12, 0); tone(988, 0.16, "sine", 0.12, 0.26); tone(988, 0.6, "sine", 0.12, 0.52); },
    stamp: () => { tone(160, 0.12, "square", 0.08); noise(0.06, 0.1, 1500); },
    meow: () => tone(700, 0.35, "triangle", 0.06, 0, 1.5),
    gate: () => { tone(180, 0.9, "sawtooth", 0.03, 0, 0.6); noise(0.4, 0.05, 400, 0.3); }
  };
})();

/* ======================= 介面 ======================= */
let toastTimer = 0;
function toast(msg, ms = 2400) {
  const t = $("toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), ms);
}
function sheet(html, onClick) {
  const s = $("sheet");
  if (!html) { s.classList.remove("on"); s.innerHTML = ""; sheetOpen = false; return; }
  s.innerHTML = '<div class="card">' + html + "</div>";
  s.classList.add("on"); sheetOpen = true;
  s.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (b) { e.stopPropagation(); onClick && onClick(b.dataset.act); }
    else if (e.target === s) sheet(null);
  };
}
let sheetOpen = false;

/* ======================= 三維 ======================= */
const canvas = $("gl");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (e) {
  $("loadMsg").textContent = "這台裝置無法啟動 3D 畫面（WebGL）。";
  throw e;
}
const mobile = matchMedia("(pointer: coarse)").matches;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9b9c4);
scene.fog = new THREE.Fog(0xa9b9c4, 38, 110);
const camera = new THREE.PerspectiveCamera(50, 1, 0.08, 220);
// 荒廢場：偏冷環境光＋斜陽
const hemi = new THREE.HemisphereLight(0xb7c9d8, 0x4a5a44, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd2a0, 2.1);
sun.castShadow = true; sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const dyn = buildWorld(scene);
const player = makeRestorer(); scene.add(player);
const cat = makeCat(); scene.add(cat);

/* ======================= 狀態 ======================= */
const sp = L.SPOTS.spawn;
const S = {
  mode: "walk", x: sp.x, z: sp.z, yaw: sp.yaw, vx: 0, vz: 0,
  camYaw: sp.yaw, camPitch: 0.2, arm: 3.26, armCur: 3.26,
  auto: null, autoTarget: null, focus: null, time: 0, stepAcc: 0,
  inspect: null, prevCam: null, camTween: null, cut: null, ops: null, opsView: false,
  cat: { x: 4.3, z: 6.0, yaw: 0 }, keys: new Set(), joy: null, look: null, pointers: new Map(), ignoreUntilUp: false
};
if (save.player && params.get("fresh") == null) { S.x = save.player.x; S.z = save.player.z; S.yaw = S.camYaw = save.player.yaw; }
if (save.starIntro) { S.cat.x = S.x - 1; S.cat.z = S.z + 1; }

function flags() { return { weeds: save.weeds, shortcut: save.shortcut, gate: !!save.session }; }
function route() { return L.routeStatus(flags()); }

/* ======================= 進度外觀 ======================= */
let panel = null, r01 = null, linkage = null, cups = null;
function lampGroupOn(group) {
  if (group === "plaza") return save.r01.solved;
  if (group === "corridor" || group === "cups") return save.carouselTest;
  if (group === "return" || group === "main") return save.cupsTest;
  return false;
}
function applyProgress() {
  dyn.lamps.forEach((l) => {
    const on = lampGroupOn(l.group);
    l.head.emissiveIntensity = on ? 1.6 : 0;
    l.curb.emissiveIntensity = on && (l.group === "corridor" || l.group === "cups") ? 2.2 : on ? 0.8 : 0;
  });
  dyn.carousel.bulbs.forEach((b, i) => { if (!S.cut) b.material.emissiveIntensity = save.r01.solved ? 1.8 : 0; });
  dyn.weeds.visible = !save.weeds;
  dyn.shortcutLeaf.rotation.y = save.shortcut ? -1.6 : 0;
  const tp = dyn.ticketParts;
  tp.jam.visible = save.ticket < 1; tp.core.visible = save.ticket >= 2; tp.ticket.visible = save.ticket >= 3;
  tp.needle.rotation.x = save.cupsTest ? -0.9 : 0;
  const ok = Pg.canOpen(save, route());
  dyn.trialSign.visible = ok || !!save.session || save.zones.main.legacyOpened;
  dyn.closedSign.visible = !dyn.trialSign.visible;
  const open = !!save.session || save.zones.main.legacyOpened;
  dyn.gateLeaves[0].rotation.y = open ? 1.5 : 0; dyn.gateLeaves[1].rotation.y = open ? -1.5 : 0;
  dyn.leverArm.rotation.z = open ? -0.5 : 0.5;
  dyn.carousel.testArm.rotation.x = save.carouselTest ? 0.4 : -0.4;
  if (linkage) linkage.sync();
  if (cups) cups.sync();
}

/* ======================= 鏡頭 ======================= */
function aspect() { return innerWidth / Math.max(1, innerHeight); }
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 直式：人物偏回中央，焦點落在畫面上半部
  if (w < h && (S.mode === "walk")) camera.setViewOffset(w, h, 0, h * 0.1, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  if (S.inspect) retarget(true);
}
addEventListener("resize", resize);
const ray = new THREE.Raycaster();
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
function shoulderTarget() {
  const portrait = aspect() < 1;
  const sh = portrait ? 0 : 0.35;
  const rx = Math.cos(S.camYaw), rz = -Math.sin(S.camYaw);
  return new THREE.Vector3(S.x + rx * sh, 1.5, S.z + rz * sh);
}
function shoulderCam(dt) {
  const T = shoulderTarget();
  const fx = -Math.sin(S.camYaw), fz = -Math.cos(S.camYaw);
  const p = S.camPitch;
  const dir = new THREE.Vector3(-fx * Math.cos(p), Math.sin(p), -fz * Math.cos(p)).normalize();
  // 遮擋：屋頂、建物縮臂；樹葉淡出
  ray.set(T, dir); ray.far = S.arm;
  const hits = ray.intersectObjects(dyn.occluders, false);
  let want = S.arm;
  if (hits.length) want = Math.max(0.6, hits[0].distance - 0.25);
  S.armCur = want < S.armCur ? want : S.armCur + (want - S.armCur) * Math.min(1, dt * 2.5);
  const pos = T.clone().addScaledVector(dir, S.armCur);
  pos.y = Math.max(0.4, pos.y);
  dyn.foliage.forEach((f) => { f.userData.fadeT = 1; });
  ray.far = S.armCur + 0.5;
  ray.intersectObjects(dyn.foliage, false).forEach((h) => { h.object.userData.fadeT = 0.3; });
  dyn.foliage.forEach((f) => { f.material.opacity += (f.userData.fadeT - f.material.opacity) * Math.min(1, dt * 6); f.material.depthWrite = f.material.opacity > 0.95; });
  return { pos, target: T };
}
function setCam(pose) { camera.position.copy(pose.pos); camera.lookAt(pose.target); }
function tweenTo(pose, dur, done) {
  const from = { pos: camera.position.clone(), target: S.camLook ? S.camLook.clone() : pose.target.clone() };
  if (save.settings.lowMotion) dur = 0.001;
  S.camTween = { from, to: pose, t: 0, dur, done };
}
function retarget(instant) {
  if (!S.inspect) return;
  const pose = S.inspect.ctl.pose(aspect());
  if (instant) { S.camTween = null; setCam(pose); S.camLook = pose.target.clone(); }
  else tweenTo(pose, 0.35);
}
function toScreen(v) {
  tmpV.copy(v).project(camera);
  return { x: (tmpV.x + 1) / 2 * innerWidth, y: (1 - tmpV.y) / 2 * innerHeight, behind: tmpV.z > 1 };
}
function rayFrom(x, y) {
  const r = new THREE.Raycaster();
  r.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  return r.ray;
}
function overviewPose() {
  const portrait = aspect() < 1;
  const c = new THREE.Vector3(-6.5, 0, 5);
  return { pos: new THREE.Vector3(c.x + 4, portrait ? 44 : 27, c.z + (portrait ? 26 : 22)), target: c };
}

/* ======================= 互動點 ======================= */
function verbFor(id) {
  const r = route();
  switch (id) {
    case "r01": return !save.r01Door ? "打開" : save.r01.solved ? "查看" : "檢修";
    case "linkage": return !save.r01.solved ? "查看" : save.linkageDone ? "查看" : "校正";
    case "carouselTest": return "試車";
    case "cupsMech": return !save.r01.solved ? "查看" : save.cupsTest ? "查看" : "調整傳動";
    case "weeds": return save.weeds ? null : "清開";
    case "shortcut": return save.shortcut ? null : (S.x < -9 ? "拉開柵門" : "查看");
    case "ticket": return !save.cupsTest ? "查看" : save.ticket < 3 ? Pg.TICKET_STEPS[save.ticket] : "看測試票";
    case "lever": return save.session ? "調度" : Pg.canOpen(save, r) ? "拉開園桿" : "檢查開園";
  }
  return null;
}
function findFocus() {
  let best = null, bd = 1.6;
  const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw);
  L.INTERACTABLES.forEach((it) => {
    if (!verbFor(it.id)) return;
    const ax = it.anchor[0], az = it.anchor[2];
    const d = Math.hypot(ax - S.x, az - S.z);
    if (d > 1.6) return;
    const atWork = Math.hypot(it.work[0] - S.x, it.work[1] - S.z) < 0.35;
    const dot = d > 0.01 ? ((ax - S.x) * fx + (az - S.z) * fz) / d : 1;
    if (!atWork && dot < Math.cos(THREE.MathUtils.degToRad(75))) return; // 面朝物件
    const ig = {}; ig[it.ignore] = 1;
    if (!L.lineOfSight(S.x, S.z, ax, az, flags(), ig)) return; // 被遮擋的互動點不得隔牆觸發
    if (d < bd) { bd = d; best = it; }
  });
  return best;
}
let verbEl = null;
function renderVerb() {
  const box = $("verbs");
  const it = S.mode === "walk" && !sheetOpen ? S.focus : null;
  if (!it) { if (verbEl) { verbEl.remove(); verbEl = null; } return; }
  const text = verbFor(it.id);
  if (!verbEl) { verbEl = document.createElement("button"); verbEl.className = "verb"; box.appendChild(verbEl); verbEl.addEventListener("pointerdown", (e) => { e.stopPropagation(); }); verbEl.addEventListener("click", (e) => { e.stopPropagation(); interact(); }); }
  const label = text + (mobile ? "" : '<span class="key">E</span>');
  if (verbEl.dataset.html !== label) { verbEl.innerHTML = label; verbEl.dataset.html = label; }
  const s = toScreen(new THREE.Vector3(it.anchor[0], it.anchor[1] + 0.35, it.anchor[2]));
  const x = clamp(s.x, 70, innerWidth - 70), y = clamp(s.y, 110, innerHeight - 90);
  verbEl.style.left = x + "px"; verbEl.style.top = y + "px";
}

function interact() {
  const it = S.focus;
  if (!it || S.mode !== "walk") return;
  audio.unlock();
  S.auto = null;
  const id = it.id;
  if (id === "r01") {
    if (!panel) { toast("接線箱還在載入。", 1500); return; }
    if (!save.starIntro) { save.starIntro = true; persist(); }
    enterInspect("r01");
    if (!save.r01Door) { r01.openDoor(); toast("主角蹲下，從工具箱下取出半張票。箱門往左打開，門背貼著圖紙。", 3200); }
  } else if (id === "linkage") {
    if (!save.r01.solved) { toast("連動盤沒有電。先接通 R01 接線箱。", 2200); return; }
    enterInspect("linkage");
  } else if (id === "carouselTest") {
    if (!save.r01.solved) { toast("試車桿沒有電。先接通 R01 接線箱。", 2000); return; }
    if (!save.linkageDone) { toast("三匹馬的升降還沒校正，試車會卡住。先調連動盤。", 2400); return; }
    carouselTestRun();
  } else if (id === "cupsMech") {
    if (!save.r01.solved) { toast("傳動箱沒有電。先回木馬接通 R01。", 2000); return; }
    enterInspect("cups");
  } else if (id === "weeds") {
    save.weeds = true; persist(); applyProgress(); audio.snip(); toast("清開雜草，扶起倒下的告示。走廊通了。", 2400);
  } else if (id === "shortcut") {
    if (S.x >= -9) { toast("門閂在柵門另一側（咖啡杯那邊）。", 2000); return; }
    save.shortcut = true; persist(); applyProgress(); audio.creak(); toast("拉開回程捷徑柵門。從咖啡杯走回大門近多了。", 2400);
  } else if (id === "ticket") {
    if (!save.cupsTest) { toast("票機沒有電。門房電表還沒動。", 2000); return; }
    if (save.ticket >= 3) { showTicket(); return; }
    const r = Pg.ticketNext(save); persist(); applyProgress(); audio.stamp();
    if (r.done) showTicket();
    else toast(r.step + "。", 1600);
  } else if (id === "lever") {
    if (save.session) { enterOps(); return; }
    leverSheet();
  }
}
function showTicket() {
  sheet('<h2>測試票</h2><div class="ticket"><b>閉園後有效</b>星光樂園　雙孔票</div><p>背面用鉛筆寫著：留六個座位。</p><div class="row"><button class="btn" data-act="close">收好</button></div>', () => sheet(null));
}
function leverSheet() {
  const r = route();
  const list = Pg.checks(save, r);
  const ok = list.every((c) => c.ok);
  const items = list.map((c) => '<li class="' + (c.ok ? "ok" : "no") + '"><span class="mk">' + (c.ok ? "通過" : "未通過") + "</span>" +
    (c.ok ? c.text.replace("尚未通過", "已通過").replace("還沒壓出", "已壓出").replace("不通", "已接通").replace("被雜草擋住", "已清開").replace("還關著", "已打開") : c.text) + "</li>").join("");
  const html = "<h2>" + (ok ? "可以開門了" : "開園驗收") + "</h2>" +
    "<p>" + (ok ? "拉下開園桿後，閘門打開，首組 3 人會從園外步行進來。" : "還有項目沒通過。不拉桿就不會有人進來。") + "</p>" +
    "<ul>" + items + "</ul>" +
    '<div class="row">' + (ok ? '<button class="btn primary" data-act="open">拉開園桿</button>' : "") + '<button class="btn" data-act="close">返回</button></div>';
  sheet(html, (act) => {
    if (act === "open") { sheet(null); openGate(); }
    else sheet(null);
  });
}
let opening = false;
function openGate() {
  if (opening) return; // 連點不多生人
  opening = true;
  const res = Pg.openGate(save, (Date.now() ^ (Math.random() * 1e9)) >>> 0, route());
  if (!res.ok) { opening = false; leverSheet(); return; }
  persist(true);
  audio.gate();
  applyProgress();
  enterOps();
  opening = false;
}

/* ======================= 近景維修 ======================= */
const inspectCtx = {
  get save() { return save; }, persist: () => persist(true), audio, toast, aspect, toScreen, rayFrom, retarget,
  refreshTools: () => renderTools(),
  onSolved: () => r01Solved(),
  onCupsPassed: () => { applyProgress(); setTimeout(() => { if (S.inspect && S.inspect.id === "cups") exitInspect(); toast("門房電表動了。回大門的檢票機看看。", 3200); }, 1800); }
};
function enterInspect(id) {
  const ctl = id === "r01" ? r01 : id === "linkage" ? linkage : cups;
  S.prevCam = { yaw: S.camYaw, pitch: S.camPitch, playerYaw: S.yaw };
  S.mode = "inspect"; S.inspect = { id, ctl };
  S.joy = null; $("joy").style.display = "none";
  S.ignoreUntilUp = true;
  player.visible = false;
  if (id !== "r01") player.visible = false;
  resize();
  tweenTo(ctl.pose(aspect()), 0.45);
  document.body.classList.add("tools");
  renderTools();
}
function exitInspect() {
  if (!S.inspect) return;
  S.inspect.ctl.cancel && S.inspect.ctl.cancel();
  S.mode = "walk"; S.inspect = null;
  player.visible = true;
  S.camYaw = S.prevCam.yaw; S.camPitch = S.prevCam.pitch; S.yaw = S.prevCam.playerYaw;
  S.ignoreUntilUp = true;
  document.body.classList.remove("tools");
  resize();
  tweenTo(shoulderCam(0.016), 0.45, () => { S.camTween = null; });
  applyProgress();
  persist(true);
}
function renderTools() {
  const box = $("tools");
  if (!S.inspect) { box.innerHTML = ""; return; }
  const ctl = S.inspect.ctl;
  box.innerHTML = "";
  ctl.toolsSpec().forEach((t) => {
    if (t.type === "name") { const n = document.createElement("div"); n.className = "name"; n.textContent = t.text; box.appendChild(n); return; }
    const b = document.createElement("button"); b.className = "btn small"; b.textContent = t.text; b.disabled = !!t.disabled;
    b.addEventListener("pointerdown", (e) => e.stopPropagation());
    b.addEventListener("click", (e) => { e.stopPropagation(); audio.unlock(); if (ctl.tool_(t.id)) exitInspect(); });
    box.appendChild(b);
  });
  const line = document.createElement("div"); line.className = "line"; line.textContent = ctl.line(); box.appendChild(line);
}

/* R01 通過：切到看得見輸出的簷燈，逐段亮起；成功才拉回肩後 */
function r01Solved() {
  if (!S.inspect || S.inspect.id !== "r01") return;
  exitInspect();
  const c = dyn.carousel;
  const center = c.group.position.clone();
  const pose = { pos: new THREE.Vector3(center.x + 9, 3.2, center.z + 10), target: new THREE.Vector3(center.x, 3.4, center.z) };
  S.mode = "cut"; S.cut = { t: 0, kind: "eaves", back: shoulderCam(0.016) };
  c.bulbs.forEach((b) => { b.material.emissiveIntensity = 0; });
  tweenTo(pose, 0.6);
  toast("簷燈逐段亮起。第三匹馬卻卡在最高處。", 3600);
}
function carouselTestRun() {
  const c = dyn.carousel;
  const center = c.group.position.clone();
  S.mode = "cut"; S.cut = { t: 0, kind: "carousel", back: null };
  tweenTo({ pos: new THREE.Vector3(center.x + 8, 3.0, center.z + 8.5), target: new THREE.Vector3(center.x, 1.6, center.z) }, 0.6);
  audio.musicBox();
  toast("試車：木馬空車運轉。", 2000);
}
function updateCut(dt) {
  const cu = S.cut; cu.t += dt;
  const c = dyn.carousel;
  if (cu.kind === "eaves") {
    const n = Math.floor(clamp((cu.t - 0.6) / 2.0, 0, 1) * 24);
    c.bulbs.forEach((b, i) => { b.material.emissiveIntensity = i < n ? 1.8 : 0; });
    if (cu.t > 3.4) endCut();
  } else if (cu.kind === "carousel") {
    const sp = Math.min(1, cu.t / 1.2) * Math.min(1, Math.max(0, (6.2 - cu.t) / 1.2));
    c.rotor.rotation.y += dt * 1.1 * sp;
    c.horses.forEach((h, i) => { h.horse.position.y = 0.2 + Math.sin(cu.t * 3 + i * 2.094) * 0.2 * sp; });
    if (cu.t > 6.4) {
      if (!save.carouselTest) { save.carouselTest = true; persist(true); }
      toast("試車通過。路緣的燈亮了，一路通往咖啡杯。", 3400);
      endCut();
    }
  }
}
function endCut() {
  S.cut = null; S.mode = "walk";
  if (linkage) linkage.restHorses();
  applyProgress();
  tweenTo(shoulderCam(0.016), 0.6, () => { S.camTween = null; });
}

/* ======================= 營業 ======================= */
function enterOps() {
  if (!S.ops) S.ops = new FirstNight(opsCtx, dyn);
  S.mode = "ops"; S.opsView = true; S.auto = null; S.joy = null; $("joy").style.display = "none";
  document.body.classList.add("ops");
  resize();
  tweenTo(overviewPose(), 0.9);
  renderOpsBar();
}
function leaveOpsView() {
  S.mode = "walk"; S.opsView = false;
  document.body.classList.remove("ops");
  $("labels").innerHTML = "";
  resize();
  tweenTo(shoulderCam(0.016), 0.6, () => { S.camTween = null; });
  renderOpsBar();
}
const opsCtx = {
  get save() { return save; }, scene, audio, toast, persist: () => persist(true),
  onNightOver: (res) => nightOver(res)
};
function renderOpsBar() {
  const bar = $("opsBar");
  bar.innerHTML = "";
  if (!S.ops || !S.opsView) return;
  const add = (text, fn, cls) => {
    const b = document.createElement("button"); b.className = "btn small" + (cls ? " " + cls : ""); b.textContent = text;
    b.addEventListener("pointerdown", (e) => e.stopPropagation());
    b.addEventListener("click", (e) => { e.stopPropagation(); audio.unlock(); fn(); renderOpsBar(); });
    bar.appendChild(b);
  };
  if (!S.ops.sim.over) {
    add(S.ops.paused ? "繼續" : "暫停", () => { S.ops.paused = !S.ops.paused; });
    add(S.ops.speed === 1 ? "加速" : "原速", () => { S.ops.speed = S.ops.speed === 1 ? 2 : 1; });
  }
  add("巡查", () => leaveOpsView());
}
function renderLabels() {
  const box = $("labels");
  if (!S.ops || !S.opsView || S.ops.sim.over) { box.innerHTML = ""; return; }
  const want = S.ops.labels();
  want.forEach((l) => {
    let el = box.querySelector('[data-st="' + l.id + '"]');
    if (!el) {
      el = document.createElement("button"); el.className = "stLabel"; el.dataset.st = l.id; box.appendChild(el);
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => { e.stopPropagation(); S.ops.tapLabel(l.id); });
    }
    if (el.dataset.html !== l.html) { el.innerHTML = l.html; el.dataset.html = l.html; }
    el.classList.toggle("warn", l.warn); el.classList.toggle("pick", l.pick);
    const s = toScreen(new THREE.Vector3(l.pos[0], l.pos[1], l.pos[2]));
    el.style.left = clamp(s.x, 60, innerWidth - 60) + "px"; el.style.top = clamp(s.y, 120, innerHeight - 100) + "px";
  });
}
function nightOver(res) {
  renderOpsBar();
  const pass = res.pass;
  const html = "<h2>" + (pass ? "第一夜：過關" : "第一夜：還差一點") + "</h2>" +
    '<div class="kv"><span>滿票</span><b>' + res.completed + " 張（門檻 " + res.passTickets + "）</b>" +
    "<span>入園</span><b>" + res.entered + " / " + res.total + " 人</b>" +
    "<span>門票收入</span><b>" + res.entered * PRICE + "</b>" +
    "<span>等太久離開</span><b>" + res.left + " 人</b></div>" +
    (pass ? "<p>星星在鐵軌上找到同款票孔印記。下一晚會開放車庫與鬼屋側門（這一版還沒有製作）。</p>"
      : "<p>修好的設施都還在。可以再營業一次，試著在等太久之前分流。</p>") +
    '<div class="row">' + (pass ? "" : '<button class="btn primary" data-act="again">再營業一次</button>') + '<button class="btn" data-act="walk">回到園區</button></div>';
  sheet(html, (act) => {
    sheet(null);
    if (act === "again") {
      S.ops.dispose(); S.ops = null;
      save.session = null; // 夜班失敗不倒退為荒廢：設施與驗收保留，只開新場次
      openGate();
    } else leaveOpsView();
  });
}

/* ======================= 輸入 ======================= */
function leftHalf(x) { return save.settings.leftHand ? x > innerWidth / 2 : x < innerWidth / 2; }
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  const touch = e.pointerType !== "mouse";
  const p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), touch, moved: false, role: null };
  S.pointers.set(e.pointerId, p);
  S.ignoreUntilUp = false;
  if (S.pointers.size === 2) { const [a, b] = [...S.pointers.values()]; S.pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  if (S.mode === "inspect") {
    if (S.camTween) { p.role = "none"; return; }
    p.role = S.inspect.ctl.down(e.clientX, e.clientY, touch) ? "tool" : "pan";
    renderTools();
    return;
  }
  if (S.mode === "walk" && touch && leftHalf(e.clientX) && !S.joy) {
    p.role = "joy"; S.joy = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    const j = $("joy"); j.style.left = e.clientX + "px"; j.style.top = e.clientY + "px"; j.style.display = "block";
    $("joyKnob").style.transform = "";
    S.auto = null;
    return;
  }
  p.role = "look";
});
canvas.addEventListener("pointermove", (e) => {
  const p = S.pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(p.x - p.x0, p.y - p.y0) > 8) p.moved = true;
  if (S.pointers.size === 2 && S.pinch) {
    const [a, b] = [...S.pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (S.mode === "inspect" && S.inspect.ctl.pinch) S.inspect.ctl.pinch(d / S.pinch);
    S.pinch = d; return;
  }
  if (p.role === "joy" && S.joy) {
    let jx = p.x - S.joy.x, jy = p.y - S.joy.y; const m = Math.hypot(jx, jy), max = 56;
    if (m > max) { jx = jx / m * max; jy = jy / m * max; }
    S.joy.dx = jx / max; S.joy.dy = jy / max;
    $("joyKnob").style.transform = "translate(" + jx + "px," + jy + "px)";
  } else if (p.role === "look" && p.moved && (S.mode === "walk")) {
    S.camYaw -= dx * 0.0055; S.camPitch = clamp(S.camPitch + dy * 0.004, -0.35, 0.9);
  } else if (p.role === "tool") {
    S.inspect && S.inspect.ctl.move(e.clientX, e.clientY, p.touch);
  } else if (p.role === "pan" && p.moved && S.inspect && S.inspect.ctl.pan) {
    S.inspect.ctl.pan(dx, dy);
  }
});
function pointerEnd(e, cancelled) {
  const p = S.pointers.get(e.pointerId);
  if (!p) return;
  S.pointers.delete(e.pointerId);
  if (S.pointers.size < 2) S.pinch = 0;
  if (p.role === "joy") { S.joy = null; $("joy").style.display = "none"; return; }
  if (p.role === "tool" && S.inspect) {
    if (cancelled) S.inspect.ctl.cancel && S.inspect.ctl.cancel(); // 手勢中斷不提交
    else S.inspect.ctl.up(e.clientX, e.clientY, p.touch);
    renderTools(); return;
  }
  if (p.role === "look" && !p.moved && !cancelled && performance.now() - p.t < 450 && S.mode === "walk") tapWorld(e.clientX, e.clientY);
  if (p.role === "look" && !p.moved && !cancelled && S.mode === "ops" && S.ops && S.ops.movePick) { S.ops.movePick = null; toast("已取消分流。", 1200); }
}
canvas.addEventListener("pointerup", (e) => pointerEnd(e, false));
canvas.addEventListener("pointercancel", (e) => pointerEnd(e, true));
canvas.addEventListener("wheel", (e) => { if (S.mode === "inspect" && S.inspect.ctl.wheel) { e.preventDefault(); S.inspect.ctl.wheel(e.deltaY); } }, { passive: false });

/* 點地自走；點可見設備則走到工作位，抵達後才顯示動詞（不直接進謎題） */
function tapWorld(x, y) {
  const r = new THREE.Raycaster();
  r.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  const hits = r.intersectObjects(dyn.root.children, true);
  for (const h of hits) {
    let o = h.object, id = null;
    while (o && !id) { id = o.userData.interact; o = o.parent; }
    if (id && verbFor(id)) {
      const it = L.interactable(id);
      if (id === "shortcut" && S.x >= -9) { toast("門閂在柵門另一側。", 1600); return; }
      walkTo(it.work[0], it.work[1], it);
      return;
    }
    if (h.object.userData.ground || h.object.isMesh) {
      const p = h.point;
      if (h.object.userData.ground) { walkTo(p.x, p.z, null); return; }
    }
  }
  // 沒點到地面：用地平面推算
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  if (r.ray.intersectPlane(plane, hit) && hit.distanceTo(new THREE.Vector3(S.x, 0, S.z)) < 40) walkTo(hit.x, hit.z, null);
}
function walkTo(x, z, it) {
  const path = L.findPath(S.x, S.z, x, z, flags());
  if (!path) { toast(it ? "走不過去：路被擋住了。" : "那裡走不過去。", 1600); return; }
  S.auto = { path, it };
  showMarker(x, z);
}
const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 24), new THREE.MeshBasicMaterial({ color: 0xf7e8c9, transparent: true, opacity: 0.85, depthWrite: false }));
marker.rotation.x = -Math.PI / 2; marker.visible = false; scene.add(marker);
function showMarker(x, z) { marker.position.set(x, 0.03, z); marker.visible = true; marker.userData.t = 1.2; }

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  audio.unlock();
  if (sheetOpen) { if (k === "escape") sheet(null); return; }
  if (k === "escape") {
    if (S.mode === "inspect") { if (S.inspect.ctl.tool_("back")) exitInspect(); else renderTools(); }
    else if (S.mode === "ops") leaveOpsView();
    else openMenu();
    return;
  }
  if (S.mode === "inspect") { if (S.inspect.ctl.key(k)) { e.preventDefault(); renderTools(); } return; }
  if (k === "e" || k === "enter") { interact(); return; }
  if (S.mode === "ops" && k === " ") { e.preventDefault(); S.ops.paused = !S.ops.paused; renderOpsBar(); return; }
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) { S.keys.add(k); if (k !== "shift") S.auto = null; e.preventDefault(); }
});
addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  S.keys.delete(k);
  if (S.mode === "inspect" && S.inspect.ctl.keyUp) S.inspect.ctl.keyUp(k);
});
addEventListener("blur", () => { S.keys.clear(); S.joy = null; $("joy").style.display = "none"; if (S.inspect && S.inspect.ctl.cancel) S.inspect.ctl.cancel(); });

/* ======================= 選單 ======================= */
$("dispatchBtn").addEventListener("click", (e) => { e.stopPropagation(); audio.unlock(); if (S.mode === "walk" && S.ops) enterOps(); });
$("menuBtn").addEventListener("click", (e) => { e.stopPropagation(); audio.unlock(); openMenu(); });
function openMenu() {
  const st = save.settings;
  const help = mobile ? "左半邊滑動走路，右半邊拖曳看向，點地面自動走，點設備會走到工作位。" : "WASD 走動，Shift 快走，滑鼠拖曳看向，點地面自動走，E 查看，Esc 返回。";
  sheet("<h2>選單</h2><p>" + help + "</p>" +
    '<div class="row"><button class="btn' + (st.mute ? " on" : "") + '" data-act="mute">' + (st.mute ? "已靜音" : "聲音開") + "</button>" +
    '<button class="btn' + (st.leftHand ? " on" : "") + '" data-act="left">' + (st.leftHand ? "左手模式：開" : "左手模式：關") + "</button></div>" +
    '<div class="row"><button class="btn' + (st.lowMotion ? " on" : "") + '" data-act="motion">' + (st.lowMotion ? "低動態：開" : "低動態：關") + "</button>" +
    '<button class="btn" data-act="old">舊版遊戲</button></div>' +
    '<div class="row"><button class="btn" data-act="reset">重新開始</button><button class="btn primary" data-act="close">返回</button></div>' +
    "<p>V5 第一版：本園的空園、R01 接線箱、木馬與咖啡杯試車、票機與第一夜試營運。</p>", (act) => {
    if (act === "mute") st.mute = !st.mute;
    else if (act === "left") st.leftHand = !st.leftHand;
    else if (act === "motion") st.lowMotion = !st.lowMotion;
    else if (act === "old") { location.href = "index.html?classic"; return; }
    else if (act === "reset") { confirmReset(); return; }
    else { sheet(null); return; }
    persist(true); openMenu();
  });
}
function confirmReset() {
  sheet("<h2>重新開始？</h2><p>會清除 V5 的修復進度（舊版存檔不受影響）。</p>" +
    '<div class="row"><button class="btn primary" data-act="yes">清除並重來</button><button class="btn" data-act="no">取消</button></div>', (act) => {
    if (act === "yes") { try { localStorage.removeItem(Pg.SAVE_KEY); } catch (e) { /* */ } location.replace(location.pathname + "?fresh"); }
    else openMenu();
  });
}

/* ======================= 主迴圈 ======================= */
let lastT = performance.now();
let fpsAcc = 0, fpsN = 0, fps = 0;
function moveInput() {
  let ix = 0, iz = 0, fast = S.keys.has("shift");
  if (S.keys.has("w") || S.keys.has("arrowup")) iz += 1;
  if (S.keys.has("s") || S.keys.has("arrowdown")) iz -= 1;
  if (S.keys.has("a") || S.keys.has("arrowleft")) ix -= 1;
  if (S.keys.has("d") || S.keys.has("arrowright")) ix += 1;
  let mag = Math.hypot(ix, iz);
  if (mag > 1) { ix /= mag; iz /= mag; mag = 1; }
  if (S.joy) {
    ix = S.joy.dx; iz = -S.joy.dy; mag = Math.hypot(ix, iz);
    if (mag < 0.12) { ix = iz = 0; mag = 0; }
    fast = mag > 0.9;
  }
  return { ix, iz, mag, fast };
}
function updateWalk(dt) {
  const inp = moveInput();
  let tx = 0, tz = 0, speed = 0;
  if (inp.mag > 0) {
    S.auto = null;
    const fx = -Math.sin(S.camYaw), fz = -Math.cos(S.camYaw), rx = Math.cos(S.camYaw), rz = -Math.sin(S.camYaw);
    tx = fx * inp.iz + rx * inp.ix; tz = fz * inp.iz + rz * inp.ix;
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    speed = inp.fast ? 3.8 : 2.3 * Math.min(1, inp.mag / 0.85);
  } else if (S.auto) {
    const pt = S.auto.path[0];
    const dx = pt[0] - S.x, dz = pt[1] - S.z, d = Math.hypot(dx, dz);
    if (d < 0.12) {
      S.auto.path.shift();
      if (!S.auto.path.length) {
        const it = S.auto.it; S.auto = null;
        if (it) { S.yaw = it.face !== undefined ? L.yawTo(S.x, S.z, it.anchor[0], it.anchor[2]) : S.yaw; S.vx = S.vz = 0; }
      }
    } else { tx = dx / d; tz = dz / d; speed = S.auto.path.length > 1 || d > 1.5 ? 2.3 : Math.max(0.8, 2.3 * Math.min(1, d / 0.6)); }
  }
  // 加減速約 0.2 秒
  const ax = tx * speed, az = tz * speed, k = Math.min(1, dt / 0.2 * 1.0);
  S.vx += (ax - S.vx) * k; S.vz += (az - S.vz) * k;
  const p = L.move(S.x, S.z, S.vx * dt, S.vz * dt, L.PLAYER_R, flags());
  const realSpeed = Math.hypot(p[0] - S.x, p[1] - S.z) / Math.max(dt, 1e-4);
  S.x = p[0]; S.z = p[1];
  if (speed > 0.1) {
    const want = Math.atan2(-tx, -tz);
    let d = want - S.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    S.yaw += d * Math.min(1, dt * 10);
  }
  // 腳步聲
  S.stepAcc += realSpeed * dt;
  if (S.stepAcc > 0.75) { S.stepAcc = 0; audio.step(); }
  S.focus = findFocus();
  // 頭先望向可疑物件
  let look = null;
  const near = S.focus || nearestInteractable(4);
  if (near) { let d = L.yawTo(S.x, S.z, near.anchor[0], near.anchor[2]) - S.yaw; look = Math.atan2(Math.sin(d), Math.cos(d)); }
  animateRestorer(player, dt, realSpeed, look);
  return realSpeed;
}
function nearestInteractable(r) {
  let best = null, bd = r;
  L.INTERACTABLES.forEach((it) => { if (!verbFor(it.id)) return; const d = Math.hypot(it.anchor[0] - S.x, it.anchor[2] - S.z); if (d < bd) { bd = d; best = it; } });
  return best;
}
function updateCat(dt) {
  let tx, tz;
  if (!save.starIntro) { tx = 4.25; tz = 5.0; } // 第一次先跑到故障箱前停下來
  else { const bx = Math.sin(S.yaw) * 1.1 + Math.cos(S.yaw) * 0.7, bz = Math.cos(S.yaw) * 1.1 - Math.sin(S.yaw) * 0.7; tx = S.x + bx; tz = S.z + bz; }
  const dx = tx - S.cat.x, dz = tz - S.cat.z, d = Math.hypot(dx, dz);
  let sp = 0;
  if (d > 0.4) { sp = Math.min(4.2, d * 1.6); S.cat.x += dx / d * sp * dt; S.cat.z += dz / d * sp * dt; S.cat.yaw = Math.atan2(-dx, -dz); }
  else if (!save.starIntro) S.cat.yaw = 0;
  cat.position.set(S.cat.x, 0, S.cat.z); cat.rotation.y = S.cat.yaw;
  animateCat(cat, dt, sp, S.time);
  cat.visible = S.mode !== "inspect" || S.inspect.id !== "r01";
  if (!save.starIntro && !S.meowed && Math.hypot(S.x - 4.25, S.z - 5) < 4) { S.meowed = true; audio.meow(); toast("星星蹲在一個綠色鐵箱前，用爪子撥著號牌。", 3000); }
}

let lastSave = 0;
function frame() {
  const tNow = performance.now(); const dt = Math.min(0.05, Math.max(0, (tNow - lastT) / 1000)); lastT = tNow;
  S.time += dt;
  if (S.mode === "walk") updateWalk(dt);
  else animateRestorer(player, dt, 0, null);
  player.position.set(S.x, 0, S.z); player.rotation.y = S.yaw;
  updateCat(dt);
  if (S.inspect) S.inspect.ctl.update(dt);
  if (S.cut) updateCut(dt);
  // 營業：模擬只在總覽與巡查時前進；機件謎題一律停表；分頁隱藏不偷時間
  if (S.ops) { S.ops.update(dt, !document.hidden && S.mode !== "inspect" && !sheetOpen); }
  // 鏡頭
  if (S.camTween) {
    const tw = S.camTween; tw.t += dt;
    const k = tw.dur <= 0.001 ? 1 : 1 - Math.pow(1 - Math.min(1, tw.t / tw.dur), 3);
    const to = typeof tw.to === "function" ? tw.to() : tw.to;
    camera.position.lerpVectors(tw.from.pos, to.pos, k);
    S.camLook = tw.from.target.clone().lerp(to.target, k);
    camera.lookAt(S.camLook);
    if (k >= 1) { const done = tw.done; S.camTween = null; done && done(); }
  } else if (S.mode === "walk") {
    const pose = shoulderCam(dt); setCam(pose); S.camLook = pose.target;
  } else if (S.mode === "inspect") {
    const pose = S.inspect.ctl.pose(aspect()); camera.position.lerp(pose.pos, Math.min(1, dt * 8)); S.camLook.lerp(pose.target, Math.min(1, dt * 8)); camera.lookAt(S.camLook);
  } else if (S.mode === "ops") {
    const pose = overviewPose(); setCam(pose); S.camLook = pose.target;
  }
  // 陰影跟著人物
  sun.position.set(S.x - 14, 22, S.z + 9); sun.target.position.set(S.x, 0, S.z);
  if (marker.visible) { marker.userData.t -= dt; marker.material.opacity = Math.max(0, marker.userData.t); if (marker.userData.t <= 0) marker.visible = false; }
  // 介面
  $("station").textContent = S.mode === "ops" ? "" : (S.mode === "inspect" ? "" : L.areaName(S.x, S.z));
  $("opsInfo").textContent = S.ops ? S.ops.info() : "";
  $("dispatchBtn").hidden = !(S.ops && S.mode === "walk" && !S.ops.sim.over);
  renderVerb();
  renderLabels();
  renderer.render(scene, camera);
  // 存檔
  if (persistTimer > 0) { persistTimer -= dt; if (persistTimer <= 0) persist(true); }
  lastSave += dt;
  if (lastSave > 3 && S.mode === "walk") { lastSave = 0; save.player = { x: +S.x.toFixed(2), z: +S.z.toFixed(2), yaw: +S.yaw.toFixed(3) }; persist(true); }
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  requestAnimationFrame(frame);
}
addEventListener("pagehide", () => { save.player = { x: S.x, z: S.z, yaw: S.yaw }; if (S.ops) S.ops.persist(); persist(true); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { S.keys.clear(); if (S.ops) S.ops.persist(); persist(true); } });

/* ======================= 啟動 ======================= */
async function boot() {
  resize();
  setCam(shoulderCam(0.016));
  applyProgress();
  requestAnimationFrame(frame);
  $("loading").classList.add("off"); // 首局 5 秒內可走動：不等模型載完
  if (loaded.migrated) toast("沿用舊存檔：修好的設施保留，還要補試車與開園條件。", 4200);
  else if (!save.player) toast(mobile ? "維修側門在身後關上。左半邊滑動走路，右半邊拖曳看向。" : "維修側門在身後關上。WASD 走動，滑鼠拖曳看向，E 查看。", 4600);
  persist(true);
  try {
    panel = await loadPanel("assets/R01_Panel.glb", dyn.panelMount);
    r01 = new R01Puzzle(inspectCtx, panel);
    panel.root.traverse((o) => { if (o.isMesh) o.userData.interact = "r01"; });
  } catch (e) {
    toast("R01 接線箱模型載入失敗：" + (e && e.message ? e.message : e), 6000);
  }
  linkage = new LinkagePuzzle(inspectCtx, dyn);
  cups = new CupsPuzzle(inspectCtx, dyn);
  applyProgress();
  if (save.session) {
    S.ops = new FirstNight(opsCtx, dyn);
    if (!save.session.over) toast("試營運進行中，沿用原本的隊伍。按開園桿或「調度」回到總覽。", 3600);
  }
  if (save.zones.main.legacyOpened && !save.session) spawnAmbient();
}
/* 曾開門的老區：可見遊客（不計收入，不跑夜班） */
function spawnAmbient() {
  const pts = [[2, 12], [-3, 8], [5, -6], [-5, -5], [1, 9], [-14, 5], [-18, 3], [3, 15]];
  pts.forEach((p, i) => {
    const v = makeVisitor(i + 40); v.position.set(p[0], 0, p[1]); v.rotation.y = i; scene.add(v);
  });
}

/* 測試掛勾（自動化檢查用，不影響遊戲） */
window.Park = {
  save, S, L, flags, route, verbFor, interact, enterInspect, exitInspect,
  teleport: (x, z, yaw) => { S.x = x; S.z = z; if (yaw != null) S.yaw = S.camYaw = yaw; S.auto = null; },
  walkTo: (x, z) => walkTo(x, z, null),
  diag: () => ({ mode: S.mode, x: S.x, z: S.z, yaw: S.yaw, cam: camera.position.toArray(), focus: S.focus && S.focus.id, fps, visitors: S.ops ? S.ops.sim.guests.filter((g) => g.where !== "pending").length : 0, revenue: S.ops ? S.ops.revenue() : 0, stage: Pg.stage(save, route()) }),
  r01: () => r01, linkage: () => linkage, cups: () => cups, ops: () => S.ops,
  openGate: () => openGate(), leaveOpsView: () => leaveOpsView(), sheetOpen: () => sheetOpen, closeSheet: () => sheet(null),
  camera, scene, dyn, toScreen, player
};
boot();
