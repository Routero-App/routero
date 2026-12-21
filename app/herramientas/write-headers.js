#!/usr/bin/env node
"use strict";
/* Writes <folder>/_headers (dist/sitio/_headers by default) with the headers from herramientas/headers.js.
   Cloudflare Pages reads it from the published folder. Runs AFTER node build.js, which deletes and rebuilds dist/sitio.
   Usage: node herramientas/write-headers.js [folder] */
const fs = require("node:fs"),
  path = require("node:path");
const C = require("./headers.js");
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
