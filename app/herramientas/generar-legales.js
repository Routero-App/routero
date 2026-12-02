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
const raiz = path.join(__dirname, "..");
const FUENTE = path.join(raiz, "src", "legal", "index.ts");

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
    entryPoints: [FUENTE],
    bundle: true,
    packages: "external",
    platform: "node",
    format: "cjs",
    target: "node22",
    jsx: "automatic",
    write: false,
    logLevel: "silent",
  });
  const modulo = { exports: {} };
  const envoltura = vm.runInThisContext(
    "(function (exports, require, module, __filename, __dirname) {" + r.outputFiles[0].text + "\n})",
    { filename: FUENTE }
  );
  envoltura(modulo.exports, createRequire(FUENTE), modulo, FUENTE, path.dirname(FUENTE));
  return modulo.exports;
}

/* Lo que se genera, sin escribirlo: { datos, archivos }. `archivos` va de la ruta (relativa a app/) al contenido. */
function calcular() {
  const fuente = cargarFuente();
  const config = fuente.leerConfig(raiz);
  if (config.publicado && require("./verificar-lanzamiento.js").pendientes(config).length)
    throw new Error("Faltan decisiones legales para publicar.");
  const documentos = fuente.leerDocumentos(raiz, config);
  const datos = { config: config, documentos: documentos };
  const archivos = {};
  // served pages (public/legal); the sources stay in legal/
  for (const tipo of fuente.TIPOS)
    archivos["public/legal/" + tipo + ".html"] = fuente.paginaLegal(documentos[tipo], config.publicado);
  archivos["public/legal/eliminar-cuenta.html"] = fuente.paginaEliminarCuenta();
  archivos["public/js/09-legal-documentos.js"] = fuente.scriptLegales(datos);
  archivos["legal/manifest.json"] = JSON.stringify(fuente.manifiesto(documentos), null, 2) + "\n";
  return { datos: datos, archivos: archivos };
}

function generar() {
  const r = calcular();
  for (const rel of Object.keys(r.archivos)) fs.writeFileSync(path.join(raiz, rel), r.archivos[rel]);
  return r.datos;
}

const SALIDAS = [
  "public/legal/terminos.html",
  "public/legal/privacidad.html",
  "public/legal/cookies.html",
  "public/legal/reembolsos.html",
  "public/legal/eliminar-cuenta.html",
  "public/js/09-legal-documentos.js",
  "legal/manifest.json",
];

if (require.main === module) {
  if (
    process.argv.includes("--si-falta") &&
    SALIDAS.every((rel) => fs.existsSync(path.join(raiz, rel)))
  ) {
    process.exit(0);
  }
  generar();
  console.log("✓ Documentos legales y huellas generados");
}
module.exports = generar;
module.exports.calcular = calcular;
module.exports.cargarFuente = cargarFuente;
