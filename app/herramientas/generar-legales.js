#!/usr/bin/env node
"use strict";
/* Documentos legales reproducibles: la huella corresponde al texto exacto presentado, en ambos idiomas.

   La fuente está en TypeScript, en src/legal/: documentos.ts lee legal/*.md y legal/config.json y calcula las huellas; render.tsx
   arma cada página y eliminarCuenta.tsx la página de borrado de cuenta. Este archivo los compila con esbuild en memoria (no deja
   nada en disco) y escribe lo generado:
     public/legal/<tipo>.html            las cuatro páginas estáticas (la app las enlaza y el service worker las precarga)
     public/legal/eliminar-cuenta.html   la página de borrado de cuenta (src/legal/eliminarCuenta.tsx)
     public/js/09-legal-documentos.js    LP.LEGALES: el texto exacto y su huella, lo que la app muestra y registra al aceptar
     legal/manifest.json                 las huellas
   Las páginas .html NO están en git (.gitignore): la fuente es TypeScript y se generan en cada build y antes de `npm run dev`.

   Uso: node herramientas/generar-legales.js
   render-next.js lo corre en cada build, sql-activar-legales.js usa lo que devuelve y pruebas/prueba_legal_paginas.js compara lo
   que calcula con los archivos del repositorio. */
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module");
const root = path.join(__dirname, "..");
const FONT = path.join(root, "src", "legal", "index.ts");

/* Compila src/legal y devuelve lo que exporta. react, react-dom y los módulos de Node no se empaquetan: se cargan de
   app/node_modules al evaluar el resultado. esbuild quita los tipos pero no los comprueba; eso lo hacen `npm run typecheck` y
   `next build`. */
function cargarFuente() {
  let esbuild;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    throw new Error("esbuild no está instalado (cd app && npm ci): hace falta para generar los documentos legales");
  }
  const r = esbuild.buildSync({
    entryPoints: [FONT],
    bundle: true,
    packages: "external",
    platform: "node",
    format: "cjs",
    target: "node22",
    jsx: "automatic",
    write: false,
    logLevel: "silent",
  });
  const module = { exports: {} };
  const wrapper = vm.runInThisContext(
    "(function (exports, require, module, __filename, __dirname) {" + r.outputFiles[0].text + "\n})",
    { filename: FONT }
  );
  wrapper(module.exports, createRequire(FONT), module, FONT, path.dirname(FONT));
  return module.exports;
}

/* Lo que se genera, sin escribirlo: { datos, archivos }. `archivos` va de la ruta (relativa a app/) al contenido. */
function compute() {
  const font = cargarFuente();
  const config = font.leerConfig(root);
  if (config.publicado && require("./verificar-lanzamiento.js").pendientes(config).length)
    throw new Error("Faltan decisiones legales para publicar.");
  const docs = font.leerDocumentos(root, config);
  const data = { config: config, documentos: docs };
  const files = {};
  // served pages (public/legal); the sources stay in legal/
  for (const type of font.TIPOS)
    files["public/legal/" + type + ".html"] = font.paginaLegal(docs[type], config.publicado);
  files["public/legal/eliminar-cuenta.html"] = font.paginaEliminarCuenta();
  files["public/js/09-legal-documentos.js"] = font.scriptLegales(data);
  files["legal/manifest.json"] = JSON.stringify(font.manifiesto(docs), null, 2) + "\n";
  return { datos: data, archivos: files };
}

function generate() {
  const r = compute();
  for (const rel of Object.keys(r.archivos)) fs.writeFileSync(path.join(root, rel), r.archivos[rel]);
  return r.datos;
}

const OUTPUTS = [
  "public/legal/terminos.html",
  "public/legal/privacidad.html",
  "public/legal/cookies.html",
  "public/legal/reembolsos.html",
  "public/legal/eliminar-cuenta.html",
  "public/js/09-legal-documentos.js",
  "legal/manifest.json",
];

if (require.main === module) {
  if (process.argv.includes("--si-falta") && OUTPUTS.every((rel) => fs.existsSync(path.join(root, rel)))) {
    process.exit(0);
  }
  generate();
  console.log("✓ Documentos legales y huellas generados");
}
module.exports = generate;
module.exports.calcular = compute;
module.exports.cargarFuente = cargarFuente;
