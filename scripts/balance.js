/* 平衡檢查：四種策略 × 多個種子。用法：node scripts/balance.js [種子數] [tune JSON]
 * 例：node scripts/balance.js 10 '{"turn":3}' */
"use strict";
var Sim = require("../nightshift/sim.js");
var Str = require("../test/strategies.js");
var n = +process.argv[2] || 10;
var tune = process.argv[3] ? JSON.parse(process.argv[3]) : {};
console.log("tune", JSON.stringify(Object.assign({}, Sim.DEFAULT_TUNE, tune)));
console.log("strategy".padEnd(12), "pass", "avgTickets", "avgLastRun", "avgLeft");
Object.keys(Str.STRATEGIES).forEach(function (name) {
  var pass = 0, tk = 0, lr = 0, left = 0;
  for (var seed = 1; seed <= n; seed++) {
    var r = Str.play(seed, Str.STRATEGIES[name], { tune: tune }).result;
    if (r.pass) pass++;
    tk += r.completed; lr += r.lastRunBoarded; left += r.left;
  }
  console.log(name.padEnd(12), (pass + "/" + n).padEnd(5), (tk / n).toFixed(1).padEnd(10), (lr / n).toFixed(1).padEnd(10), (left / n).toFixed(1));
});
