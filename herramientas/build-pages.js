#!/usr/bin/env node
"use strict";
/* COMPATIBILITY SHIM for the two Cloudflare Pages projects that still build with the old settings (repository root as root directory):
     node herramientas/build-pages.js app     → output dir dist/sitio          (project "routero", the web app)
     node herramientas/build-pages.js venta   → output dir sitio-venta/dist    (project "routero-venta", the sales website)
   It runs the real builds, which now live in app/ and venta/, and copies their output to those old paths.
     app:   installs app/'s dependencies (Next.js, React, esbuild) if missing with `npm ci --prefix app`,
            then `node herramientas/build-pages.js` inside app/ (needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY), then copies
            app/dist/sitio → dist/sitio.
     venta: `node herramientas/generar-planes.js --verificar` and `node build.js --salida dist` inside venta/, then copies
            venta/dist → sitio-venta/dist.
   Once both Cloudflare projects use root directory app/ and venta/ (see README.md, "Cloudflare Pages"), delete this file. */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
const RAIZ = path.join(__dirname, "..");
const APP = path.join(RAIZ, "app"),
  VENTA = path.join(RAIZ, "venta");

function correr(cmd, args, cwd) {
  console.log("→ (" + path.relative(RAIZ, cwd) + ") " + [path.basename(cmd)].concat(args).join(" "));
  const r = cp.spawnSync(cmd, args, { cwd, stdio: "inherit", env: process.env });
  return r.status === 0;
}
function node(args, cwd) {
  if (!correr(process.execPath, args, cwd)) {
    console.error("✗ Falló: node " + args.join(" "));
    process.exit(1);
  }
}
function copiar(origen, destino) {
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.cpSync(origen, destino, { recursive: true });
}

const cual = process.argv[2];
if (cual === "app") {
  // app/ is a Next.js project (Nov 27 2026): next/react render the page; esbuild compiles the legal generator (app/src/legal)
  // and minifies what is published. Without either of them there is no build.
  const faltan = () => ["next", "esbuild"].filter((d) => !fs.existsSync(path.join(APP, "node_modules", d)));
  if (faltan().length) {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    if (!correr(npm, ["ci", "--prefix", APP, "--no-audit", "--no-fund"], RAIZ)) {
      if (faltan().length) {
        console.error(
          "✗ npm ci --prefix app failed and " + faltan().join(" and ") + " is not installed: cannot build the app"
        );
        process.exit(1);
      }
      console.warn("⚠ npm ci --prefix app failed: building with the dependencies that were already installed");
    }
  }
  node(["herramientas/build-pages.js"], APP);
  copiar(path.join(APP, "dist", "sitio"), path.join(RAIZ, "dist", "sitio"));
  console.log("✓ app/dist/sitio copied to dist/sitio (legacy Cloudflare output directory)");
} else if (cual === "venta") {
  node(["herramientas/generar-planes.js", "--verificar"], VENTA);
  node(["build.js", "--salida", "dist"], VENTA);
  copiar(path.join(VENTA, "dist"), path.join(RAIZ, "sitio-venta", "dist"));
  console.log("✓ venta/dist copied to sitio-venta/dist (legacy Cloudflare output directory)");
} else {
  console.error("Uso: node herramientas/build-pages.js app|venta");
  process.exit(2);
}
