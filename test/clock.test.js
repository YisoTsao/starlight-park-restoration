/* 暫停、換頁、維修都不偷走營業時間：畫面時鐘只在可以前進時把真實時間換成園內分鐘 */
"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var Clock = require("../nightshift/clock.js");
var Sim = require("../nightshift/sim.js");

test("1 倍速每 2 秒走 1 園內分鐘，2 倍速加倍", function () {
  var c = Clock.create();
  assert.equal(Clock.feed(c, 2000, {}), 1);
  assert.equal(Clock.feed(c, 1000, {}), 0);
  assert.equal(Clock.feed(c, 1000, {}), 1);
  c = Clock.create();
  c.speed = 2;
  assert.equal(Clock.feed(c, 2000, {}), 2);
});

test("暫停、分頁隱藏、待決定事項時不累積時間", function () {
  var c = Clock.create();
  c.paused = true;
  assert.equal(Clock.feed(c, 60000, {}), 0);
  c.paused = false;
  assert.equal(Clock.feed(c, 60000, { hidden: true }), 0);
  assert.equal(Clock.feed(c, 60000, { blocked: true }), 0);
  assert.equal(c.acc, 0);
  assert.equal(Clock.feed(c, 2000, {}), 1);
});

test("單一畫格最多走幾分鐘（避免分頁回來時暴衝）", function () {
  var c = Clock.create();
  assert.ok(Clock.feed(c, 600000, {}) <= Clock.MAX_STEPS_PER_FEED);
});

test("暫停期間模擬分鐘不變", function () {
  var s = Sim.createNight(9);
  var c = Clock.create();
  c.paused = true;
  for (var i = 0; i < 100; i++) {
    var n = Clock.feed(c, 500, {});
    for (var k = 0; k < n; k++) Sim.advance(s);
  }
  assert.equal(s.t, 0);
});
