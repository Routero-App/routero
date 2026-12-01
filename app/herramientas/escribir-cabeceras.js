#!/usr/bin/env node
"use strict";
/* Escribe <carpeta>/_headers (por omisión dist/sitio/_headers) con las cabeceras de herramientas/cabeceras.js.
   Cloudflare Pages lo lee de la carpeta publicada. Va DESPUÉS de node build.js, que borra y rearma dist/sitio.
   Uso: node herramientas/escribir-cabeceras.js [carpeta] */
const fs = require("node:fs"),
  path = require("node:path");
const C = require("./cabeceras.js");
const RAIZ = path.join(__dirname, "..");
const carpeta = path.resolve(RAIZ, process.argv[2] || C.CARPETA);
if (!fs.existsSync(carpeta)) {
  console.error("✗ No existe " + carpeta + ": corra antes node build.js");
  process.exit(1);
}
const texto = C.textoHeaders();
const { errores } = C.leerHeaders(texto);
if (errores.length) {
  console.error("✗ _headers inválido:\n  - " + errores.join("\n  - "));
  process.exit(1);
}
fs.writeFileSync(path.join(carpeta, "_headers"), texto);
console.log(
  "✓ " +
    path.relative(RAIZ, path.join(carpeta, "_headers")) +
    " escrito (" +
    Object.keys(C.CABECERAS).length +
    " cabeceras para /*)"
);
