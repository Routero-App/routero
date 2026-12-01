/* Runs the sales website's Node tests (venta/pruebas/prueba_*.js) and summarizes.
   Usage: node venta/pruebas/correr.js        (browser test: python3 venta/pruebas/e2e_sitio_venta.py) */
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
  var resumen =
    salida
      .trim()
      .split("\n")
      .filter(function (l) {
        return /✓|✗/.test(l);
      })
      .pop() || "";
  console.log((r.status === 0 ? "OK   " : "FALLA") + "  " + f + "  →  " + resumen.trim());
  if (r.status !== 0) {
    fallos++;
    console.log(salida);
  }
});
console.log(fallos ? "\n" + fallos + " archivo(s) con fallas" : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
