/* Corre todas las pruebas de Node (pruebas/prueba_*.js) y resume.
   Uso: node pruebas/correr.js */
"use strict";
var fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
var archivos = fs
  .readdirSync(__dirname)
  .filter(function (f) {
    return /^prueba_.*\.js$/.test(f);
  })
  .sort();
var fallos = 0;
archivos.forEach(function (f) {
  var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8" });
  var salida = (r.stdout || "") + (r.stderr || "");
  var bien = (salida.match(/^✓/gm) || []).length,
    malas = (salida.match(/^✗/gm) || []).length;
  var resumen =
    salida
      .trim()
      .split("\n")
      .filter(function (l) {
        return /✓|✗/.test(l);
      })
      .pop() || "";
  console.log(
    (r.status === 0 ? "OK   " : "FALLA") +
      "  " +
      f +
      "  →  " +
      resumen.trim() +
      (bien + malas ? "  (" + bien + " pruebas ✓, " + malas + " ✗)" : "")
  );
  if (r.status !== 0) {
    fallos++;
    console.log(
      salida
        .split("\n")
        .filter(function (l) {
          return /✗|→|Error/.test(l);
        })
        .join("\n")
    );
  }
});
console.log(fallos ? "\n" + fallos + " archivo(s) con fallas" : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
