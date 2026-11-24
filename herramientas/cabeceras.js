#!/usr/bin/env node
"use strict";
/* ÚNICA fuente de verdad de las cabeceras HTTP de la APP publicada (dist/sitio → app.routerodispatch.com en Cloudflare Pages).
   herramientas/escribir-cabeceras.js las escribe en dist/sitio/_headers (formato de Cloudflare Pages, que Netlify también entiende);
   herramientas/verificar-sitio-publicado.js, pruebas/prueba_csp.js y pruebas/e2e_csp.py comprueban que el _headers publicado sea
   EXACTAMENTE este texto. No las copie a otro sitio (netlify.toml ya no lleva [[headers]]).

   Content-Security-Policy, directiva por directiva (S-04, auditoría 23 nov 2026):
    - script-src 'self': SIN 'unsafe-inline' y SIN 'unsafe-eval'. index.html no tiene scripts ni manejadores en línea (la pantalla de
      arranque vive en js/00-splash.js). Si alguien inyectara <script> u onerror=, el navegador no lo ejecuta.
    - style-src 'self' 'unsafe-inline': NO se pudo evitar 'unsafe-inline' SOLO en estilos. La interfaz arma pantallas con ~110 atributos
      style="…" dentro de plantillas de texto, la vista previa del recibo crea un <style> con texto (js/recibo.js vistaPrevia) y las hojas
      que se imprimen (recibo, carta) son documentos escritos en un iframe que heredan la política y llevan su <style> propio. Quitarlo
      exige pasar todo eso a clases CSS y reescribir la impresión: un cambio grande y arriesgado para un riesgo menor, porque un estilo
      inyectado no ejecuta código (el robo de datos por CSS queda limitado por connect-src/img-src). Pendiente de largo plazo.
    - connect-src: SOLO el proyecto de Supabase configurado (host exacto de js/routero-config.js: REST, Auth, Storage por https y Realtime
      por wss; sin comodín *.supabase.co). Nada más: no hay Google, fuentes ni analítica en el cliente.
    - img-src: las fotos propias (data:/blob: tras reducirlas o bajarlas de Storage) y las firmadas de ESE mismo proyecto de Supabase.
    - frame-ancestors 'none' (+ X-Frame-Options): ningún sitio puede incrustar la app. Ninguna página nuestra la incrusta; las pruebas
      pruebas/e2e_iframe.py abren dist/index.html por file:// (sin estas cabeceras).
    - object-src 'none', base-uri 'self', form-action 'self', upgrade-insecure-requests.

   Uso:  node herramientas/cabeceras.js          → imprime el _headers
         node herramientas/cabeceras.js --json   → imprime { "/*": { cabecera: valor } } (lo lee pruebas/e2e_csp.py)
   Como módulo: { CARPETA, CABECERAS, REGLAS, textoHeaders, leerHeaders } */

const fs = require("node:fs"), path = require("node:path");
const CARPETA = "dist/sitio";   // carpeta de salida del proyecto de Pages "routero"

/* Host del proyecto de Supabase al que está configurado este build: sale de js/routero-config.js (la única configuración del
   cliente; ver también js/supabase-config.js, que en lo publicado es neutro). La CSP lo fija EXACTO (nada de https://*.supabase.co:
   un comodín dejaría que un script inyectado hable con el Supabase de cualquiera). Si se cambia de proyecto, cambie js/routero-config.js
   y vuelva a armar: las cabeceras, _headers y la CSP de la app nativa se recalculan solas. */
function hostSupabase(raiz) {
  const f = path.join(raiz || path.join(__dirname, ".."), "js", "routero-config.js");
  const m = /\burl\s*:\s*"https:\/\/([a-z0-9-]+\.supabase\.(?:co|in))\/?"/.exec(fs.readFileSync(f, "utf8"));
  if (!m) throw new Error("js/routero-config.js no trae la URL https://<proyecto>.supabase.co: no se puede fijar la CSP");
  return m[1];
}
const SUPABASE_HOST = hostSupabase();

const CABECERAS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://" + SUPABASE_HOST + "; font-src 'self'; connect-src 'self' https://" + SUPABASE_HOST + " wss://" + SUPABASE_HOST + "; manifest-src 'self'; worker-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains"
};

const REGLAS = { "/*": CABECERAS };

/* Texto del archivo _headers (formato de Cloudflare Pages: la ruta en una línea y debajo "  Nombre: valor"). */
function textoHeaders(reglas) {
  reglas = reglas || REGLAS;
  return "# Generado por herramientas/escribir-cabeceras.js desde herramientas/cabeceras.js. No editar a mano.\n" +
    Object.entries(reglas).map(([ruta, h]) => ruta + "\n" + Object.entries(h).map(([k, v]) => "  " + k + ": " + v + "\n").join("")).join("\n");
}

/* Lee un _headers con las reglas de Cloudflare Pages y devuelve { reglas: { ruta: { cabecera: valor } }, errores: [...] }.
   Errores: líneas que no son ni ruta ni "Nombre: valor" indentado, cabecera sin ruta, más de 100 reglas, cabecera de más de 2000
   caracteres (límites de https://developers.cloudflare.com/pages/platform/limits/). */
function leerHeaders(texto) {
  const reglas = {}, errores = [];
  let actual = null;
  String(texto).split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim() || /^\s*#/.test(linea)) return;
    if (!/^\s/.test(linea)) {
      if (!/^(\/|https:\/\/)\S*$/.test(linea.trim())) { errores.push("línea " + (i + 1) + ": ruta inválida: " + linea); actual = null; return; }
      actual = reglas[linea.trim()] = reglas[linea.trim()] || {};
      return;
    }
    const m = /^\s+(!\s*)?([A-Za-z0-9-]+)(?::\s*(.*))?$/.exec(linea);
    if (!actual) { errores.push("línea " + (i + 1) + ": cabecera sin ruta encima"); return; }
    if (!m || (!m[1] && m[3] === undefined)) { errores.push("línea " + (i + 1) + ": no es «Nombre: valor»: " + linea.trim()); return; }
    if (m[1]) return;   // "! Nombre" quita una cabecera: no lo usamos
    if (linea.trim().length > 2000) errores.push("línea " + (i + 1) + ": cabecera de más de 2000 caracteres (límite de Cloudflare Pages)");
    actual[m[2]] = m[3].trim();
  });
  if (Object.keys(reglas).length > 100) errores.push("más de 100 reglas (límite de Cloudflare Pages)");
  return { reglas, errores };
}

/* Misma política para la app nativa (Capacitor), que no recibe cabeceras: se pone como <meta http-equiv>. Un <meta> no puede fijar
   frame-ancestors (ni report-uri ni sandbox): esa directiva se quita; el resto es igual a la de la web. */
function cspMeta() {
  return CABECERAS["Content-Security-Policy"].split(";").map(x => x.trim()).filter(x => x && !/^(frame-ancestors|report-uri|sandbox)\b/i.test(x)).join("; ");
}

module.exports = { CARPETA, CABECERAS, REGLAS, SUPABASE_HOST, hostSupabase, cspMeta, textoHeaders, leerHeaders };

if (require.main === module) {
  process.stdout.write(process.argv.includes("--json") ? JSON.stringify(REGLAS) + "\n" : textoHeaders());
}
