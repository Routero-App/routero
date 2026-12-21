/* Runs the sales website's Node tests (venta/tests/test_*.js) and summarizes.
   Usage: node venta/tests/run.js        (browser test: node venta/tests/e2e_sales_site.mts) */
"use strict";
var fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
var files = fs
  .readdirSync(__dirname)
  .filter(function (f) {
    return /^test_.*\.js$/.test(f);
  })
  .sort();
var failures = 0;
files.forEach(function (f) {
  var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
  var output = (r.stdout || "") + (r.stderr || "");
  var summary =
    output
      .trim()
      .split("\n")
      .filter(function (l) {
        return /✓|✗/.test(l);
      })
      .pop() || "";
  console.log((r.status === 0 ? "OK   " : "FALLA") + "  " + f + "  →  " + summary.trim());
  if (r.status !== 0) {
    failures++;
    console.log(output);
  }
});
console.log(failures ? "\n" + failures + " archivo(s) con fallas" : "\nTodo en verde");
process.exit(failures ? 1 : 0);
