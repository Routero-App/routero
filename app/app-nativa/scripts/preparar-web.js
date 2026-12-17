#!/usr/bin/env node
/* preparar-web.js — Arma la web de Routero y la copia a app-nativa/www (el webDir de Capacitor).
   Uso (desde app/app-nativa/):  npm run web
        node scripts/preparar-web.js [--sin-build] [--produccion]

   Pasos (los mismos que el build de Cloudflare Pages, ver herramientas/build-pages.js; sin _headers, que dentro de la app no se usa):
     1) node build.js con ROUTERO_PUBLICO=1  → dist/sitio/ compilado, con el inicio de sesión de Routero encendido. Needs
                                              ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (environment or app/.env) and fails
                                              clearly without them; refuses a non-neutral seed. (con ROUTERO_COMERCIAL=1 si
                                              --produccion: se detiene si los documentos legales siguen en borrador)
     2) copia dist/sitio → app-nativa/www, SIN sw.js (dentro de la app los archivos ya viajan en el paquete; un service worker
                                                       solo duplicaría la copia y dejaría versiones viejas guardadas)
   The seed in the app source is always the neutral one (the tests' invented catalog lives in pruebas/datos-prueba/ and is never built).
   Con --produccion se comprueba además que lo copiado no lleve fichas de clientes ni datos de La Popular. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const APP = path.join(__dirname, "..");
const RAIZ = path.join(APP, "..");
const SITIO = path.join(RAIZ, "dist", "sitio");
const WWW = path.join(APP, "www");
const args = process.argv.slice(2);
const produccion = args.includes("--produccion");

function correr(cmd, argv, env) {
  const r = cp.spawnSync(cmd, argv, { cwd: RAIZ, stdio: "inherit", env: Object.assign({}, process.env, env || {}) });
  if (r.status !== 0) {
    console.error("✗ falló: " + cmd + " " + argv.join(" "));
    process.exit(r.status || 1);
  }
}

if (!args.includes("--sin-build")) {
  // ROUTERO_PUBLICO=1: la app que va a las tiendas no lleva datos-empresas/ (fotos de empresas reales, S-12)
  correr(
    process.execPath,
    ["build.js"],
    Object.assign({ ROUTERO_PUBLICO: "1" }, produccion ? { ROUTERO_COMERCIAL: "1" } : {})
  );
}
if (!fs.existsSync(path.join(SITIO, "index.html"))) {
  console.error("✗ Falta dist/sitio/index.html: corra node build.js (con ROUTERO_PUBLICO=1)");
  process.exit(1);
}

if (produccion) {
  // The compiled bundles (the seed travels inside js/app.<hash>.js) must not carry customer records or La Popular data
  for (const f of fs.readdirSync(path.join(SITIO, "js")).filter((n) => /\.js$/.test(n))) {
    const t = fs.readFileSync(path.join(SITIO, "js", f), "utf8");
    const ids = (t.match(/["']?id["']?\s*:\s*["']CL-[0-9]+["']/g) || []).filter((x) => !/CL-0000/.test(x));
    if (ids.length) {
      console.error(
        "✗ js/" + f + " lleva " + ids.length + " fichas de clientes: la semilla publicada debe ser la neutra"
      );
      process.exit(1);
    }
    if (/thepopulardistributor|phillybevtax|La Popular Distribuidora|Distribuidora La Popular/i.test(t)) {
      console.error("✗ js/" + f + " lleva datos de La Popular");
      process.exit(1);
    }
  }
}

const { conCSP } = require("./csp-meta.js");

fs.rmSync(WWW, { recursive: true, force: true });
let n = 0;
(function copiar(origen, destino) {
  fs.mkdirSync(destino, { recursive: true });
  for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
    const o = path.join(origen, e.name),
      d = path.join(destino, e.name);
    if (e.isDirectory()) {
      if (origen === SITIO && e.name === "datos-empresas") continue;
      copiar(o, d);
    } // S-12: ni aunque dist/sitio venga de un build local
    else if (e.name !== "sw.js" && e.name !== ".nojekyll") {
      if (/\.html$/i.test(e.name)) fs.writeFileSync(d, conCSP(fs.readFileSync(o, "utf8")));
      else fs.copyFileSync(o, d);
      n++;
    }
  }
})(SITIO, WWW);
console.log("✓ app-nativa/www listo: " + n + " archivos (sin sw.js)");
