#!/usr/bin/env node
/* preparar-web.js — Arma la web de Routero y la copia a app-nativa/www (el webDir de Capacitor).
   Uso (desde app-nativa/):  npm run web
        node scripts/preparar-web.js [--sin-build] [--produccion]

   Pasos (los mismos que el build de Cloudflare Pages, ver herramientas/build-pages.js; sin _headers, que dentro de la app no se usa):
     1) node build.js                       → dist/sitio/        (con ROUTERO_COMERCIAL=1 si --produccion: se detiene si los
                                                                  documentos legales siguen en borrador)
     2) node herramientas/sitio-con-login.js → enciende el inicio de sesión de Routero en dist/sitio
     3) copia dist/sitio → app-nativa/www, SIN sw.js (dentro de la app los archivos ya viajan en el paquete; un service worker
                                                       solo duplicaría la copia y dejaría versiones viejas guardadas)
   Ojo: la semilla pública (solo el cliente genérico) NO la hace este script porque reescribe un archivo fuente:
   en Codemagic se corre antes `node herramientas/semilla-privada.js` (ver codemagic.yaml). Con --produccion se comprueba
   que la semilla no lleve fichas de clientes, productos ni precios de La Popular. */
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
  if (r.status !== 0) { console.error("✗ falló: " + cmd + " " + argv.join(" ")); process.exit(r.status || 1); }
}

if (!args.includes("--sin-build")) {
  // ROUTERO_PUBLICO=1: la app que va a las tiendas no lleva datos-empresas/ (fotos de empresas reales, S-12)
  correr(process.execPath, ["build.js"], Object.assign({ ROUTERO_PUBLICO: "1" }, produccion ? { ROUTERO_COMERCIAL: "1" } : {}));
}
if (!fs.existsSync(path.join(SITIO, "index.html"))) { console.error("✗ Falta dist/sitio/index.html: corra node build.js"); process.exit(1); }
correr(process.execPath, ["herramientas/sitio-con-login.js"]);

if (produccion) {
  const semilla = fs.readFileSync(path.join(SITIO, "js", "00-datos-semilla.js"), "utf8");
  const ids = (semilla.match(/"id": ?"CL-[0-9]+"/g) || []).filter((x) => !/CL-0000/.test(x));
  if (ids.length) { console.error("✗ La semilla lleva " + ids.length + " fichas de clientes: corra antes node herramientas/semilla-privada.js"); process.exit(1); }
  const precios = (semilla.match(/"precio": ?[0-9]+/g) || []).length;
  if (precios || /thepopulardistributor|phillybevtax|La Popular Distribuidora/i.test(semilla)) { console.error("✗ La semilla lleva datos de La Popular (" + precios + " precios): corra antes node herramientas/semilla-privada.js"); process.exit(1); }
}

const { conCSP } = require("./csp-meta.js");

fs.rmSync(WWW, { recursive: true, force: true });
let n = 0;
(function copiar(origen, destino) {
  fs.mkdirSync(destino, { recursive: true });
  for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
    const o = path.join(origen, e.name), d = path.join(destino, e.name);
    if (e.isDirectory()) { if (origen === SITIO && e.name === "datos-empresas") continue; copiar(o, d); }   // S-12: ni aunque dist/sitio venga de un build local
    else if (e.name !== "sw.js" && e.name !== ".nojekyll") {
      if (/\.html$/i.test(e.name)) fs.writeFileSync(d, conCSP(fs.readFileSync(o, "utf8"))); else fs.copyFileSync(o, d);
      n++;
    }
  }
})(SITIO, WWW);
console.log("✓ app-nativa/www listo: " + n + " archivos (sin sw.js)");
