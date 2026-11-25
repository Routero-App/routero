#!/usr/bin/env node
"use strict";
/* Comando de build de Cloudflare Pages (ver DESPLIEGUE.md). Se corre desde la raíz del repositorio.
     node herramientas/build-pages.js app     → proyecto "routero" (la app), salida dist/sitio
     node herramientas/build-pages.js venta   → proyecto "routero-venta" (web de venta), salida sitio-venta/dist
   app:   semilla neutra (sin datos de La Popular) → node build.js → inicio de sesión de Routero (sin la clave del piloto) →
          dist/sitio/_headers desde herramientas/cabeceras.js → verificación de lo publicado (si algo sensible se cuela, el build falla
          y Cloudflare no publica).
   venta: planes coherentes con las migraciones → node sitio-venta/build.js --salida sitio-venta/dist (escribe su propio _headers).
   Todos los pasos de "app" corren con ROUTERO_PUBLICO=1: build.js NO copia datos-empresas/ (fotos de empresas reales, S-12).
   OJO: el paso "app" reescribe js/00-datos-semilla.js en el árbol de trabajo (como en todo build publicado). En local, restaure con
   git checkout js/00-datos-semilla.js. */
const cp = require("node:child_process"), path = require("node:path");
const RAIZ = path.join(__dirname, "..");
const PASOS = {
  app: [
    ["herramientas/semilla-privada.js"],
    ["build.js"],
    ["herramientas/sitio-con-login.js"],
    ["herramientas/escribir-cabeceras.js"],
    ["herramientas/verificar-sitio-publicado.js"]
  ],
  venta: [
    ["sitio-venta/herramientas/generar-planes.js", "--verificar"],
    ["sitio-venta/build.js", "--salida", "sitio-venta/dist"]
  ]
};
module.exports = { PASOS };

if (require.main === module) {
  const cual = process.argv[2] || "app";
  if (!PASOS[cual]) { console.error("Uso: node herramientas/build-pages.js app|venta"); process.exit(2); }
  for (const [script, ...args] of PASOS[cual]) {
    console.log("→ node " + [script].concat(args).join(" "));
    const r = cp.spawnSync(process.execPath, [script].concat(args), { cwd: RAIZ, stdio: "inherit", env: Object.assign({}, process.env, cual === "app" ? { ROUTERO_PUBLICO: "1" } : {}) });
    if (r.status !== 0) { console.error("✗ Falló: node " + script + " (código " + r.status + ")"); process.exit(r.status || 1); }
  }
  console.log("✓ Build de Pages (" + cual + ") listo en " + (cual === "app" ? "dist/sitio" : "sitio-venta/dist"));
}
