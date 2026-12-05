/* =====================================================================
   pruebas/prueba_preferencias_claves.js — every preference key the app saves is one the server accepts.
   routero_guardar_preferencia (supabase/migrations/20261203000700_routero_preferencias.sql) rejects any key that is not
   ^[A-Za-z0-9_-]{1,60}$ with "clave de preferencia invalida". That only shows up with a real sign-in (local mode keeps
   prefs in the tab), so this test reads the keys straight from the source: string literals passed to LP.prefs.guardar /
   LP.prefs.leer, and the CLAVE* constants modules keep them in.
   Uso: node pruebas/prueba_preferencias_claves.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");

var REGLA = /^[A-Za-z0-9_-]{1,60}$/;
var sql = fs.readFileSync(
  path.join(__dirname, "..", "..", "supabase", "migrations", "20261203000700_routero_preferencias.sql"),
  "utf8"
);
assert.ok(sql.indexOf("'^[A-Za-z0-9_-]{1,60}$'") >= 0, "the server rule changed: update REGLA in this test too");

var dir = path.join(__dirname, "..", "public", "js");
var claves = [];
fs.readdirSync(dir)
  .filter(function (f) {
    return /\.js$/.test(f);
  })
  .forEach(function (f) {
    var src = fs.readFileSync(path.join(dir, f), "utf8");
    var re = /prefs\.(?:guardar|leer)\(\s*"([^"]*)"|var\s+(?:CLAVE[A-Z_]*|clave)\s*=\s*"([^"]*)"/g;
    var m;
    while ((m = re.exec(src))) claves.push({ archivo: f, clave: m[1] !== undefined ? m[1] : m[2] });
  });

assert.ok(claves.length >= 6, "expected to find the known preference keys, found " + claves.length);
var malas = claves.filter(function (c) {
  return !REGLA.test(c.clave);
});
assert.deepEqual(
  malas,
  [],
  "preference keys the server would reject: " +
    malas
      .map(function (c) {
        return c.archivo + " → " + JSON.stringify(c.clave);
      })
      .join(", ")
);
console.log("OK prueba_preferencias_claves: " + claves.length + " claves válidas");
