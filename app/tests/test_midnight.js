/* =====================================================================
   tests/test_midnight.js — "Today" near midnight, in Tokyo (UTC+9) and in Los Angeles (UTC−8) (pure Node)
   Usage: node tests/test_midnight.js
   "Today" is the calendar day (Matías, Dec 20 2026): from 00:00 to 23:59. A sale at 23:59 belongs to that day and one at 00:01
   to the next, both in the phone's day (LP.util.dateKey / hoy: reports, home, routes) and in the
   company's day (LP.permisos.dayIn with its zona_horaria: "propias_dia" scope). The process's time zone is set before creating dates,
   so each zone runs in its own child process.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

/* Each case: the zone, two UTC instants at local 23:59 and 00:01, and the calendar days that must come out. */
var CASOS = {
  "Asia/Tokyo": {
    antes: "2026-12-20T14:59:00Z",
    despues: "2026-12-20T15:01:00Z",
    dia: "2026-12-20",
    sig: "2026-12-21",
  },
  "America/Los_Angeles": {
    antes: "2026-12-21T07:59:00Z",
    despues: "2026-12-21T08:01:00Z",
    dia: "2026-12-20",
    sig: "2026-12-21",
  },
};

if (!process.env.LP_ZONA_PRUEBA) {
  var failures = 0;
  Object.keys(CASOS).forEach(function (zoneName) {
    var r = cp.spawnSync(process.execPath, [__filename], {
      env: Object.assign({}, process.env, { TZ: zoneName, LP_ZONA_PRUEBA: zoneName }),
      encoding: "utf8",
    });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    if (r.status !== 0) failures++;
  });
  var total = Object.keys(CASOS).length;
  console.log(total - failures + " ✓   " + failures + " ✗");
  process.exit(failures ? 1 : 0);
}

var zone = process.env.LP_ZONA_PRUEBA,
  c = CASOS[zone];
var ROOT = path.join(__dirname, "..");
var ctx = {
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  Promise: Promise,
  Date: Date,
  Math: Math,
  JSON: JSON,
  Intl: Intl,
  document: { body: { classList: { toggle: function () {} } } },
};
ctx.window = ctx;
ctx.LP_SIN_ASISTENTE = true;
vm.createContext(ctx);
require("./helper_i18n").preparar(ctx);
["public/js/02-util.js", "public/js/06-permissions.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
});
var U = ctx.LP.util,
  P = ctx.LP.permisos;

try {
  assert.equal(new Date(c.antes).getHours(), 23, "the process runs in " + zone);
  // device day (reports, home, routes)
  assert.equal(U.dateKey(c.antes), c.dia, "23:59 is still that day on the phone");
  assert.equal(U.dateKey(c.despues), c.sig, "00:01 is the next day on the phone");
  assert.equal(U.dateKey(U.fromKey(c.dia)), c.dia, "a day key round-trips");
  // company day (sales scope "propias_dia"), company in the same zone
  assert.equal(P.dayIn(c.antes, zone), c.dia, "23:59 is still that day for the company");
  assert.equal(P.dayIn(c.despues, zone), c.sig, "00:01 is the next day for the company");
  // phone and company agree when they are in the same zone, on both sides of midnight
  assert.equal(P.dayIn(c.antes, zone), U.dateKey(c.antes));
  assert.equal(P.dayIn(c.despues, zone), U.dateKey(c.despues));
  console.log("✓ " + zone + ": 23:59 is " + c.dia + " and 00:01 is " + c.sig + " for the phone and for the company");
} catch (e) {
  console.log("✗ " + zone + ": " + e.message);
  process.exit(1);
}
