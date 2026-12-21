#!/usr/bin/env node
"use strict";
/* Escribe <carpeta>/_headers (por omisión dist/sitio/_headers) con las cabeceras de herramientas/cabeceras.js.
   Cloudflare Pages lo lee de la carpeta publicada. Va DESPUÉS de node build.js, que borra y rearma dist/sitio.
   Uso: node herramientas/escribir-cabeceras.js [carpeta] */
const fs = require("node:fs"),
  path = require("node:path");
const C = require("./cabeceras.js");
const ROOT = path.join(__dirname, "..");
const folder = path.resolve(ROOT, process.argv[2] || C.CARPETA);
if (!fs.existsSync(folder)) {
  console.error("✗ No existe " + folder + ": corra antes node build.js");
  process.exit(1);
}
const text = C.textoHeaders();
const { errores: errors } = C.leerHeaders(text);
if (errors.length) {
  console.error("✗ _headers inválido:\n  - " + errors.join("\n  - "));
  process.exit(1);
}
fs.writeFileSync(path.join(folder, "_headers"), text);
console.log(
  "✓ " +
    path.relative(ROOT, path.join(folder, "_headers")) +
    " escrito (" +
    Object.keys(C.CABECERAS).length +
    " cabeceras para /*)"
);
