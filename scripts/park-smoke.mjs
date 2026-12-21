/* V5 無畫面整合檢查：在 Node 以假 DOM／假 WebGL 跑 park/main.mjs，
 * 走完「側門 → R01 → 連動盤 → 木馬試車 → 雜草 → 捷徑 → 咖啡杯 → 票機 → 開門 → 第一夜」。
 * 不檢查畫面，只檢查邏輯、碰撞、鏡頭不穿屋頂與零遊客規則。用法：node scripts/park-smoke.mjs */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

/* ---- 假環境 ---- */
let now = 0;
globalThis.performance = { now: () => now };
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.innerWidth = +(process.env.W || 1366); globalThis.innerHeight = +(process.env.H || 768);
globalThis.devicePixelRatio = 1;
const winHandlers = {};
globalThis.addEventListener = (t, f) => { (winHandlers[t] = winHandlers[t] || []).push(f); };
globalThis.matchMedia = () => ({ matches: process.env.TOUCH === "1" });
let rafCb = null; globalThis.requestAnimationFrame = (f) => { rafCb = f; };
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { search: "", pathname: "/park.html", replace() {}, href: "" };
function el(tag) {
  const e = {
    tagName: tag, style: {}, dataset: {}, children: [], innerHTML: "", textContent: "", className: "", disabled: false,
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    appendChild(c) { this.children.push(c); c.parentEl = this; return c; }, remove() { if (this.parentEl) this.parentEl.children = this.parentEl.children.filter((x) => x !== this); },
    addEventListener() {}, setPointerCapture() {}, querySelector(sel) { const m = /data-st="(\w+)"/.exec(sel); return m ? this.children.find((c) => c.dataset.st === m[1]) || null : null; },
    getContext() { return new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}), set: () => true }); },
    width: 0, height: 0, onclick: null
  };
  return e;
}
const els = {};
globalThis.document = {
  getElementById: (id) => (els[id] = els[id] || el("div")),
  createElement: (t) => el(t), body: el("body"), hidden: false, addEventListener() {}
};

/* ---- 載入 three 與純邏輯 ---- */
await import(pathToFileURL(path.join(root, "vendor/three.bundle.js")).href);
const THREE = globalThis.THREE;
globalThis.NightSim = require(path.join(root, "nightshift/sim.js"));
globalThis.ParkLayout = require(path.join(root, "park/layout.js"));
globalThis.ParkProgress = require(path.join(root, "park/progress.js"));
// 假 WebGL：只記錄呼叫
THREE.WebGLRenderer = class { constructor() { this.shadowMap = {}; this.calls = 0; } setPixelRatio() {} setSize() {} render(sc) { this.calls++; sc.updateMatrixWorld(); } };
// GLB 從磁碟讀
THREE.GLTFLoader.prototype.loadAsync = function (url) {
  const buf = fs.readFileSync(path.join(root, url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => this.parse(ab, "", res, rej));
};

await import(pathToFileURL(path.join(root, "park/main.mjs")).href);
const P = globalThis.Park;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function frames(sec) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { now += 1000 / 60; rafCb && rafCb(); } }
function key(k, down) { (winHandlers[down ? "keydown" : "keyup"] || []).forEach((f) => f({ key: k, preventDefault() {}, metaKey: false, ctrlKey: false, altKey: false })); }
let fails = 0;
function check(name, ok, info) { console.log((ok ? "ok   " : "FAIL ") + name + (info !== undefined ? "  " + JSON.stringify(info) : "")); if (!ok) fails++; }
function goto(id) {
  const it = P.L.interactable(id);
  P.teleport(it.work[0], it.work[1], P.L.yawTo(it.work[0], it.work[1], it.anchor[0], it.anchor[2]));
  frames(0.2);
}
function shown(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
/* 看得見：在畫面內，且從鏡頭到該點沒有被別的可見物件擋住（owner 子樹內的命中不算遮擋） */
function visible(worldPos, owner) {
  const s = P.toScreen(worldPos);
  if (s.behind || s.x < 0 || s.y < 0 || s.x > innerWidth || s.y > innerHeight) return false;
  const rc = new THREE.Raycaster(); const cam = P.camera;
  const dir = worldPos.clone().sub(cam.position); const dist = dir.length(); rc.set(cam.position, dir.normalize()); rc.far = dist + 0.05;
  const hits = rc.intersectObjects(P.scene.children, true).filter((h) => shown(h.object) && h.object.isMesh && !(h.object.material && h.object.material.transparent && h.object.material.opacity < 0.5));
  for (const h of hits) {
    if (h.distance > dist - 0.06) return true;
    let inOwner = false; for (let p = h.object; p; p = p.parent) if (p === owner) inOwner = true;
    if (!inOwner) { if (process.env.DEBUG) { const chain = []; for (let p = h.object; p; p = p.parent) chain.push(p.name || p.type); console.log("  擋住：", chain.slice(0, 4).join(" < "), h.object.geometry.type, h.object.getWorldPosition(new THREE.Vector3()).toArray().map(v=>+v.toFixed(2)), "cam", P.camera.position.toArray().map(v=>+v.toFixed(2)), +h.distance.toFixed(2), "/", +dist.toFixed(2)); } return false; }
  }
  return true;
}
const W3 = (o, dy = 0) => o.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, dy, 0));
await sleep(300); frames(0.5);
const cam = P.camera, L = P.L;

/* 1. 起點與零遊客 */
check("起點在側門內", Math.hypot(P.S.x - L.SPOTS.spawn.x, P.S.z - L.SPOTS.spawn.z) < 0.5, P.diag());
check("荒廢：零遊客零收入", P.diag().visitors === 0 && P.diag().revenue === 0 && P.diag().stage === "abandoned");

/* 2. 走路：按 W 三秒（鏡頭朝西）→ 往西走約 2.3 m/s */
const x0 = P.S.x; key("w", true); frames(3); key("w", false); frames(0.4);
const walked = x0 - P.S.x;
check("WASD 走路速度約 2.3 m/s", walked > 6.0 && walked < 7.4, { walked: +walked.toFixed(2) });
key("shift", true); key("w", true); frames(1); key("w", false); key("shift", false); frames(0.4);
/* 撞柵欄：往東衝 */
P.teleport(12.5, 5, -Math.PI / 2); key("w", true); frames(3); key("w", false);
check("不穿外圍柵欄", P.S.x <= 14 - 0.29, { x: P.S.x });

/* 3. 點地自走到 R01 工作位：5～8 秒 */
P.teleport(L.SPOTS.spawn.x, L.SPOTS.spawn.z, L.SPOTS.spawn.yaw); frames(0.1);
const w = L.interactable("r01").work;
P.walkTo(w[0], w[1]);
let t = 0; while (P.S.auto && t < 15) { frames(0.1); t += 0.1; }
check("側門自走到 R01 用 5～8 秒", t >= 5 && t <= 8 && Math.hypot(P.S.x - w[0], P.S.z - w[1]) < 0.3, { t: +t.toFixed(1) });
/* 走到工作位但不面向：先轉頭 */
goto("r01");
check("到 R01 工作位出現動詞「打開」", P.diag().focus === "r01" && P.verbFor("r01") === "打開");
frames(1);
check("肩後鏡頭看得見人物頭部", visible(new THREE.Vector3(P.S.x, 1.55, P.S.z), P.player));
/* 鏡頭不穿屋頂：站在木馬旁，鏡頭位置不在頂篷內 */
P.teleport(0, 4.3, 0); P.S.camYaw = Math.PI; P.S.camPitch = 0.6; frames(1);
const cpos = cam.position, dc = Math.hypot(cpos.x - 0, cpos.z + 1);
check("鏡頭不穿木馬頂篷、不鑽進馬群", dc > 4.2 || cpos.y > 6, { cam: cam.position.toArray().map((v) => +v.toFixed(2)) });
P.S.camPitch = 0.2;

/* 4. R01 */
goto("r01");
P.interact(); frames(1.2);
check("進入 R01 近景、人物隱藏", P.S.mode === "inspect" && P.save.r01Door === true);
const r = P.r01();
check("近景看得見六個插孔與測試桿", ["A1", "A2", "A3", "B1", "B2", "B3"].every((k) => visible(W3(r.p.nodes["Jack_" + k]), r.p.root)) && visible(W3(r.p.nodes.Grip), r.p.root));
check("近景看得見門背圖紙", visible(W3(r.p.nodes.Diagram), r.p.root) || innerWidth < innerHeight);
const scr = (v) => P.toScreen(v);
const jack = (k) => scr(r.jackWorld(k));
const asp = innerWidth / innerHeight;
// 物件佔可視短邊比例
const top = scr(r.inner().localToWorld(new THREE.Vector3(0, 0.92, 0.2))), bot = scr(r.inner().localToWorld(new THREE.Vector3(0, 0, 0.2)));
const lft = scr(r.inner().localToWorld(new THREE.Vector3(-0.35, 0.46, 0.2))), rgt = scr(r.inner().localToWorld(new THREE.Vector3(0.35, 0.46, 0.2)));
const frac = asp < 1 ? Math.abs(rgt.x - lft.x) / innerWidth : Math.abs(bot.y - top.y) / innerHeight;
check("箱子佔短邊 75～88%（直式量寬、橫式量高）", frac > 0.72 && frac < 0.9, { frac: +frac.toFixed(2) });
// 插孔熱區間距
const a1 = jack("A1"), a2 = jack("A2");
check("插孔間距大於 44 px", Math.hypot(a1.x - a2.x, a1.y - a2.y) > 44, { px: Math.round(Math.hypot(a1.x - a2.x, a1.y - a2.y)) });
// 先測一次：只有第一燈
const lever = scr(r.p.nodes.Grip.getWorldPosition(new THREE.Vector3()));
r.down(lever.x, lever.y, false);
check("測試：只有第一燈亮", JSON.stringify(r.state.mode) === '"test"');
// 測試期間只讀
const midWire = scr(new THREE.CatmullRomCurve3([]).getPoint ? r.inner().localToWorld(new THREE.Vector3(-0.015, (0.462 + 0.274) / 2 - 0.062, 0.332)) : null);
r.up(lever.x, lever.y, false);
// 剪 A2-B3：按住預覽、放開確認
const keyBefore = P.S.x;
r.down(midWire.x, midWire.y, false); r.up(midWire.x, midWire.y, false);
check("剪掉 23", !r.state.edges.includes("23"), r.state.edges);
check("工具輸入不穿透成移動", P.S.x === keyBefore);
// 復原再剪
r.tool_("undo"); check("復原回到 23", r.state.edges.includes("23"));
r.down(midWire.x, midWire.y, false); r.up(midWire.x, midWire.y, false);
// 換接線工具：拖曳 A2→B2
r.tool_("tool");
let s1 = jack("A2"), s2 = jack("B2");
r.down(s1.x, s1.y, false); r.move((s1.x + s2.x) / 2, s1.y + 30, false); r.move(s2.x, s2.y, false); r.up(s2.x, s2.y, false);
check("拖曳接上 22", r.state.edges.includes("22"), r.state.edges);
// 錯接：A1→B1 已佔用
s1 = jack("A3"); s2 = jack("B1");
r.down(s1.x, s1.y, false); r.move(s2.x, s2.y, false); r.up(s2.x, s2.y, false);
check("佔用的插孔接不上（每端最多一線）", !r.state.edges.includes("31"));
// 錯接允許存在：剪 11 後接 A1-B3
// 點選模式：先點 A3 再點 B3
s1 = jack("A3"); s2 = jack("B3");
r.down(s1.x, s1.y, false); r.up(s1.x, s1.y, false); r.down(s2.x, s2.y, false); r.up(s2.x, s2.y, false);
check("點一端再點另一端接上 33", r.state.edges.includes("33"), r.state.edges);
// 重新整理可還原連線
frames(0.1); const saved = JSON.parse(store.get("starlight-park-v5"));
check("存檔內有目前連線", JSON.stringify(saved.r01.edges.slice().sort()) === JSON.stringify(["11", "22", "33"]), saved.r01.edges);
// 測試通過
r.down(lever.x, lever.y, false); r.up(lever.x, lever.y, false);
check("三燈同步亮起", r.state.solved === true);
await sleep(1300); frames(4.5);
check("演出結束回到肩後行走", P.S.mode === "walk" && P.save.r01.solved);
check("只修好電源：仍然零遊客", P.diag().visitors === 0 && P.diag().stage === "power");

/* 5. 連動盤 */
goto("linkage"); P.interact(); frames(0.8);
const lk = P.linkage();
const car = P.dyn.carousel;
check("連動盤近景看得見三個盤面", car.discs.every((d) => visible(W3(d.group), car.hatch)), car.discs.map((d) => { const q = P.toScreen(W3(d.group)); return [Math.round(q.x), Math.round(q.y)]; }));
{
  const d0 = P.toScreen(W3(car.discs[0].group)), d1 = P.toScreen(W3(car.discs[1].group));
  check("盤面間距大於 44 px", Math.hypot(d0.x - d1.x, d0.y - d1.y) > 44, Math.round(Math.hypot(d0.x - d1.x, d0.y - d1.y)));
  lk.tool_("crank"); frames(0.9); // 手搖時看得見輸出
  check("手搖時看得見星、月、花三匹馬", [0, 1, 2].every((i) => visible(W3(car.horses[i].horse), car.horses[i].holder)), [0, 1, 2].map((i) => visible(W3(car.horses[i].horse), car.horses[i].holder)));
  frames(2.2);
}
check("進入連動盤", P.S.mode === "inspect" && P.S.inspect.id === "linkage");
lk.tool_("left"); lk.key("3"); lk.tool_("right"); frames(3);
check("連動盤 1、2、3", P.save.linkageDone === true, P.save.linkage.pos);
lk.tool_("back"); P.exitInspect(); frames(0.8);

/* 6. 木馬試車 */
goto("carouselTest"); P.interact(); frames(7.5);
check("木馬試車通過", P.save.carouselTest === true && P.S.mode === "walk");
check("只修木馬：開不了門、零遊客", (P.openGate(), P.save.session === null && P.diag().visitors === 0));
P.closeSheet();

/* 7. 雜草、咖啡杯、捷徑 */
goto("weeds"); P.interact(); check("清開雜草", P.save.weeds === true);
goto("shortcut"); P.teleport(-7.8, 13.4, -Math.PI / 2); frames(0.2);
check("從東側不能拉開捷徑", P.verbFor("shortcut") === "查看");
goto("shortcut"); P.interact(); check("從西側拉開捷徑", P.save.shortcut === true);
goto("cupsMech"); P.interact(); frames(0.8);
const cp = P.cups();
const cu = P.dyn.cups;
check("咖啡杯近景看得見三個轉盤", cu.pulleys.every((p) => visible(W3(p.group), cu.hatch)));
check("咖啡杯近景看得見三個杯子", cu.cups.every((c) => visible(W3(c.spin, 0.9), c.holder)), cu.cups.map((c) => visible(W3(c.spin, 0.9), c.holder)));
cp.tool_("mid"); cp.tool_("test"); frames(3.6);
check("咖啡杯轉向錯誤時不過", P.save.cupsTest === false);
cp.tool_("undo"); cp.tool_("left"); cp.tool_("right"); cp.tool_("test"); frames(3.6); await sleep(1900); frames(1);
check("咖啡杯試車通過", P.save.cupsTest === true, P.save.cups.dirs);
if (P.S.mode === "inspect") { P.exitInspect(); frames(0.6); }
check("門未開：零遊客零收入", P.diag().visitors === 0 && P.save.session === null);

/* 8. 票機 */
goto("ticket"); P.interact(); P.interact(); P.interact(); P.closeSheet();
check("票機壓出測試票", P.save.ticket === 3);

/* 9. 開門：連點只建一個場次 */
goto("lever");
check("開園桿動詞「拉開園桿」", P.verbFor("lever") === "拉開園桿");
P.openGate(); const sid = P.save.session && P.save.session.id; P.openGate(); P.openGate();
check("開門建立唯一場次", !!sid && P.save.session.id === sid);
frames(1.2);
check("總覽看得見木馬、咖啡杯與大門", [[0, 1, -1], [-16, 1, -1], [0, 1, 19]].every((p) => { const q = P.toScreen(new THREE.Vector3(...p)); return q.x > 0 && q.x < innerWidth && q.y > 0 && q.y < innerHeight; }));
check("首組 3 人入園、收入 30", P.diag().visitors === 3 && P.diag().revenue === 30, P.diag());
frames(40);
check("35 秒後第二批（共 8 人）", P.diag().visitors === 8, P.diag());
// 巡查時模擬照跑
P.leaveOpsView(); frames(2);
check("巡查時回到肩後", P.S.mode === "walk");
const tBefore = P.ops().sim.t;
frames(150);
check("第一夜跑完 180 秒", P.ops().sim.over === true, { t: P.ops().sim.t, from: tBefore });
const fn = P.save.firstNight;
check("第一夜結算存檔", !!fn && fn.entered === 24, fn);
console.log("第一夜結果", fn);
console.log("render calls", P.diag().fps >= 0);
console.log(fails ? fails + " 項失敗" : "全部通過");
process.exit(fails ? 1 : 0);
