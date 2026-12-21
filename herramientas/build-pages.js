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
const ROOT = path.join(__dirname, "..");
const APP = path.join(ROOT, "app"),
  SALE = path.join(ROOT, "venta");

function run(cmd, args, cwd) {
  console.log("→ (" + path.relative(ROOT, cwd) + ") " + [path.basename(cmd)].concat(args).join(" "));
  const r = cp.spawnSync(cmd, args, { cwd, stdio: "inherit", env: process.env });
  return r.status === 0;
}
function node(args, cwd) {
  if (!run(process.execPath, args, cwd)) {
    console.error("✗ Failed: node " + args.join(" "));
    process.exit(1);
  }
}
function copy(origin, target) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(origin, target, { recursive: true });
}

const which = process.argv[2];
if (which === "app") {
  // app/ is a Next.js project (Nov 27 2026): next/react render the page; esbuild compiles the legal generator (app/src/legal)
  // and minifies what is published. Without either of them there is no build.
  const missingOnes = () => ["next", "esbuild"].filter((d) => !fs.existsSync(path.join(APP, "node_modules", d)));
  if (missingOnes().length) {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    if (!run(npm, ["ci", "--prefix", APP, "--no-audit", "--no-fund"], ROOT)) {
      if (missingOnes().length) {
        console.error(
          "✗ npm ci --prefix app failed and " + missingOnes().join(" and ") + " is not installed: cannot build the app"
        );
        process.exit(1);
      }
      console.warn("⚠ npm ci --prefix app failed: building with the dependencies that were already installed");
    }
  }
  node(["herramientas/build-pages.js"], APP);
  copy(path.join(APP, "dist", "sitio"), path.join(ROOT, "dist", "sitio"));
  console.log("✓ app/dist/sitio copied to dist/sitio (legacy Cloudflare output directory)");
} else if (which === "venta") {
  node(["herramientas/generar-planes.js", "--verificar"], SALE);
  node(["build.js", "--salida", "dist"], SALE);
  copy(path.join(SALE, "dist"), path.join(ROOT, "sitio-venta", "dist"));
  console.log("✓ venta/dist copied to sitio-venta/dist (legacy Cloudflare output directory)");
} else {
  console.error("Usage: node herramientas/build-pages.js app|venta");
  process.exit(2);
}
