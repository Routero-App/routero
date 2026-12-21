/* =====================================================================
   pruebas/prueba_medianoche.js — "Hoy" cerca de medianoche, en Tokio (UTC+9) y en Los Ángeles (UTC−8) (Node puro)
   Uso: node pruebas/prueba_medianoche.js
   "Hoy" es el día calendario (Matías, 20 dic 2026): de 00:00 a 23:59. Una venta a las 23:59 es de ese día y una a las 00:01
   es del siguiente, tanto en el día del teléfono (LP.util.fechaClave / hoy: reportes, inicio, rutas) como en el día de la
   empresa (LP.permisos.diaEn con su zona_horaria: alcance "propias_dia"). La zona del proceso se fija antes de crear fechas,
   así que cada zona corre en un proceso hijo propio.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

/* Cada caso: la zona, dos instantes UTC a 23:59 y 00:01 locales, y los días calendario que deben salir. */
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
  Object.keys(CASOS).forEach(function (zona) {
    var r = cp.spawnSync(process.execPath, [__filename], {
      env: Object.assign({}, process.env, { TZ: zona, LP_ZONA_PRUEBA: zona }),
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
require("./ayuda_i18n").preparar(ctx);
["public/js/02-util.js", "public/js/06-permisos.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
});
var U = ctx.LP.util,
  P = ctx.LP.permisos;

try {
  assert.equal(new Date(c.antes).getHours(), 23, "the process runs in " + zone);
  // device day (reports, home, routes)
  assert.equal(U.fechaClave(c.antes), c.dia, "23:59 is still that day on the phone");
  assert.equal(U.fechaClave(c.despues), c.sig, "00:01 is the next day on the phone");
  assert.equal(U.fechaClave(U.deClave(c.dia)), c.dia, "a day key round-trips");
  // company day (sales scope "propias_dia"), company in the same zone
  assert.equal(P.diaEn(c.antes, zone), c.dia, "23:59 is still that day for the company");
  assert.equal(P.diaEn(c.despues, zone), c.sig, "00:01 is the next day for the company");
  // phone and company agree when they are in the same zone, on both sides of midnight
  assert.equal(P.diaEn(c.antes, zone), U.fechaClave(c.antes));
  assert.equal(P.diaEn(c.despues, zone), U.fechaClave(c.despues));
  console.log("✓ " + zone + ": 23:59 is " + c.dia + " and 00:01 is " + c.sig + " for the phone and for the company");
} catch (e) {
  console.log("✗ " + zone + ": " + e.message);
  process.exit(1);
}
