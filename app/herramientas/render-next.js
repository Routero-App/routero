#!/usr/bin/env node
"use strict";
/* render-next.js — Renders the app with Next.js into out/ (run from app/:  node herramientas/render-next.js).
     1) regenerates the generated sources in public/: js/00-plantillas-datos.js (from datos/plantillas/*.json) and the legal
        pages + js/09-legal-documentos.js (from legal/*.md and legal/config.json)
     2) `next build` with output "export" (next.config.mjs) → out/index.html (the shell from src/pages/_document.tsx) plus a copy
        of everything in public/ (js/, css/, iconos/, legal/, sw.js, manifest.webmanifest).
   out/ is the unminified site, the same thing the old app/ root was: tests open it, and build.js compiles it into dist/.
   Next's own files in out/ (_next/, 404.html, *.txt) are not published: build.js takes only what the app needs. */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
const RAIZ = path.join(__dirname, "..");
const OUT = path.join(RAIZ, "out");

function render(op) {
  op = op || {};
  require("./generar-plantillas.js");
  require("./generar-legales.js")();
  let next;
  try {
    next = require.resolve("next/dist/bin/next", { paths: [RAIZ, path.join(RAIZ, "..")] });
  } catch (e) {
    throw new Error("Next.js no está instalado: corra `npm install` en la raíz o en app/");
  }
  const r = cp.spawnSync(process.execPath, [next, "build"], {
    cwd: RAIZ,
    encoding: "utf8",
    env: Object.assign({}, process.env, { NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production" }),
  });
  if (r.status !== 0) {
    process.stderr.write((r.stdout || "") + (r.stderr || ""));
    throw new Error("next build falló (código " + r.status + ")");
  }
  if (op.verboso) process.stdout.write(r.stdout || "");
  const index = path.join(OUT, "index.html");
  if (!fs.existsSync(index)) throw new Error("next build no dejó out/index.html");
  return OUT;
}
module.exports = { render, OUT };

if (require.main === module) {
  try {
    render({ verboso: process.argv.includes("--verboso") });
    console.log("✓ out/ listo (Next.js): " + path.relative(process.cwd(), path.join(OUT, "index.html")));
  } catch (e) {
    console.error("✗ " + e.message);
    process.exit(1);
  }
}
