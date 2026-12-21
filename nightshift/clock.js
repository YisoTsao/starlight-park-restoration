/* 夜班時鐘：把真實時間換成園內分鐘（固定時間步）。
 * 1 倍速每 2 秒 1 園內分鐘；暫停、分頁隱藏、待決定事項時不累積。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NightClock = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MS_PER_MINUTE = 2000;
  var MAX_STEPS_PER_FEED = 4;
  function create() { return { acc: 0, speed: 1, paused: false }; }
  function feed(c, ms, env) {
    env = env || {};
    if (c.paused || env.hidden || env.blocked) { c.acc = 0; return 0; }
    c.acc += Math.max(0, ms) * c.speed;
    var n = Math.floor(c.acc / MS_PER_MINUTE);
    if (n > MAX_STEPS_PER_FEED) { n = MAX_STEPS_PER_FEED; c.acc = 0; }
    else c.acc -= n * MS_PER_MINUTE;
    return n;
  }
  function fraction(c) { return c.acc / MS_PER_MINUTE; }
  return { create: create, feed: feed, fraction: fraction, MS_PER_MINUTE: MS_PER_MINUTE, MAX_STEPS_PER_FEED: MAX_STEPS_PER_FEED };
});
