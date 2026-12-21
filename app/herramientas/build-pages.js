#!/usr/bin/env node
"use strict";
/* Publishing build of the app (Cloudflare Pages, project "routero"; see docs/DESPLIEGUE.md and the root README.md).
   Run from app/:   npm ci && node herramientas/build-pages.js        → output dist/sitio (relative to app/)
   Steps, all with ROUTERO_PUBLICO=1:
     1) node build.js                              compiled site; REQUIRES ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (fails clearly
                                                    without them, refuses secret/service_role keys) and the neutral seed
     2) node herramientas/escribir-cabeceras.js     dist/sitio/_headers from herramientas/cabeceras.js (strict CSP + cache rules)
     3) node herramientas/verificar-sitio-publicado.js   checks what will be published; if anything sensitive slipped in, the build
                                                    fails and Cloudflare does not publish.
   (Until the Cloudflare settings are switched, the repository root keeps the old command `node herramientas/build-pages.js app`,
   a shim that runs this script and copies the result to the old output folder.) */
const cp = require("node:child_process"),
  path = require("node:path");
const ROOT = path.join(__dirname, "..");
const STEPS = {
  app: [["build.js"], ["herramientas/escribir-cabeceras.js"], ["herramientas/verificar-sitio-publicado.js"]],
};
module.exports = { PASOS: STEPS };

if (require.main === module) {
  const which = process.argv[2] || "app";
  if (!STEPS[which]) {
    console.error("Uso: node herramientas/build-pages.js [app]   (la web de venta se arma en venta/)");
    process.exit(2);
  }
  for (const [script, ...args] of STEPS[which]) {
    console.log("→ node " + [script].concat(args).join(" "));
    const r = cp.spawnSync(process.execPath, [script].concat(args), {
      cwd: ROOT,
      stdio: "inherit",
      env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "1" }),
    });
    if (r.status !== 0) {
      console.error("✗ Falló: node " + script + " (código " + r.status + ")");
      process.exit(r.status || 1);
    }
  }
  console.log("✓ Build de Pages (app) listo en dist/sitio");
}
