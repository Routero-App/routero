#!/usr/bin/env node
"use strict";
/* Reproducible legal documents: the fingerprint matches the exact text shown, in both languages.

   The source is TypeScript, in src/legal/: documents.ts reads legal/*.md and legal/config.json and computes the fingerprints; render.tsx
   builds each page and deleteAccount.tsx the account deletion page. This file compiles them with esbuild in memory (it leaves
   nothing on disk) and writes the output:
     public/legal/<type>.html            the four static pages (the app links them and the service worker preloads them)
     public/legal/eliminar-cuenta.html   the account deletion page (src/legal/deleteAccount.tsx)
     public/native/captcha.html          the CAPTCHA page the store apps show in a frame (src/native/captchaPage.tsx)
     public/js/09-legal-documents.js    LP.LEGALES: the exact text and its fingerprint, what the app shows and records on acceptance
     legal/manifest.json                 the fingerprints
   The .html pages are NOT in git (.gitignore): the source is TypeScript and they are generated on every build and before `npm run dev`.

   Usage: node herramientas/generate-legal.js
   render-next.js runs it on every build, sql-activate-legal.js uses what it returns and tests/test_legal_pages.js compares what
   it computes with the files in the repository. */
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module");
const root = path.join(__dirname, "..");
const FONT = path.join(root, "src", "legal", "index.ts");

/* Compiles src/legal and returns what it exports. react, react-dom and the Node modules are not bundled: they load from
   app/node_modules when the result is evaluated. esbuild strips the types but does not check them; `npm run typecheck` and
   `next build` do that. */
function loadSource() {
  let esbuild;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    throw new Error("esbuild is not installed (cd app && npm ci): it is needed to generate the legal documents");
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

/* What gets generated, without writing it: { datos, archivos }. `archivos` maps the path (relative to app/) to the content. */
function compute() {
  const font = loadSource();
  const config = font.readConfig(root);
  if (config.publicado && require("./verify-launch.js").pendientes(config).length)
    throw new Error("Legal decisions are missing for publishing.");
  const docs = font.readDocuments(root, config);
  const data = { config: config, documentos: docs };
  const files = {};
  // served pages (public/legal); the sources stay in legal/
  for (const type of font.TYPES) files["public/legal/" + type + ".html"] = font.legalPage(docs[type], config.publicado);
  files["public/legal/eliminar-cuenta.html"] = font.deleteAccountPage();
  files["public/native/captcha.html"] = font.captchaPage();
  files["public/js/09-legal-documents.js"] = font.legalScript(data);
  files["legal/manifest.json"] = JSON.stringify(font.buildManifest(docs), null, 2) + "\n";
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
  "public/native/captcha.html",
  "public/js/09-legal-documents.js",
  "legal/manifest.json",
];

if (require.main === module) {
  if (process.argv.includes("--si-falta") && OUTPUTS.every((rel) => fs.existsSync(path.join(root, rel)))) {
    process.exit(0);
  }
  generate();
  console.log("✓ Legal documents and fingerprints generated");
}
module.exports = generate;
module.exports.calcular = compute;
module.exports.cargarFuente = loadSource;
