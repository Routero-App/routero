#!/usr/bin/env node
"use strict";
/* ÚNICA fuente de verdad de las cabeceras HTTP de la APP publicada (dist/sitio → app.routerodispatch.com en Cloudflare Pages).
   herramientas/escribir-cabeceras.js las escribe en dist/sitio/_headers (formato de Cloudflare Pages);
   herramientas/verificar-sitio-publicado.js, pruebas/prueba_csp.js y pruebas/e2e_csp.mts comprueban que el _headers publicado sea
   EXACTAMENTE este texto. No las copie a otro sitio.

   Content-Security-Policy, directiva por directiva (S-04, auditoría 23 nov 2026):
    - script-src 'self': SIN 'unsafe-inline' y SIN 'unsafe-eval'. index.html no tiene scripts ni manejadores en línea (la pantalla de
      arranque vive en js/00-splash.js). Si alguien inyectara <script> u onerror=, el navegador no lo ejecuta.
    - style-src 'self' 'unsafe-inline': NO se pudo evitar 'unsafe-inline' SOLO en estilos. La interfaz arma pantallas con ~110 atributos
      style="…" dentro de plantillas de texto, la vista previa del recibo crea un <style> con texto (js/recibo.js vistaPrevia) y las hojas
      que se imprimen (recibo, carta) son documentos escritos en un iframe que heredan la política y llevan su <style> propio. Quitarlo
      exige pasar todo eso a clases CSS y reescribir la impresión: un cambio grande y arriesgado para un riesgo menor, porque un estilo
      inyectado no ejecuta código (el robo de datos por CSS queda limitado por connect-src/img-src). Pendiente de largo plazo.
    - connect-src: SOLO el proyecto de Supabase configurado (host exacto de ROUTERO_SUPABASE_URL: REST, Auth, Storage por https y Realtime
      por wss; sin comodín *.supabase.co). Nada más: no hay Google, fuentes ni analítica en el cliente.
    - img-src: las fotos propias (data:/blob: tras reducirlas o bajarlas de Storage) y las firmadas de ESE mismo proyecto de Supabase.
    - frame-ancestors 'none' (+ X-Frame-Options): ningún sitio puede incrustar la app. Ninguna página nuestra la incrusta; las pruebas
      pruebas/e2e_iframe.mts abren dist/index.html por file:// (sin estas cabeceras).
    - object-src 'none', base-uri 'self', form-action 'self', upgrade-insecure-requests.

   Uso:  node herramientas/cabeceras.js          → imprime el _headers
         node herramientas/cabeceras.js --json   → imprime { "/*": { cabecera: valor } } (lo lee pruebas/e2e_csp.mts)
   Como módulo: { CARPETA, CABECERAS, REGLAS, textoHeaders, leerHeaders } */

const fs = require("node:fs"),
  path = require("node:path");
const FOLDER = "dist/sitio"; // carpeta de salida del proyecto de Pages "routero"

/* Host del proyecto de Supabase al que está configurado este build: sale de ROUTERO_SUPABASE_URL (variable de entorno o app/.env; ver
   herramientas/config-entorno.js), la misma que el build escribe en la configuración del cliente. La CSP lo fija EXACTO (nada de
   https://*.supabase.co: un comodín dejaría que un script inyectado hable con el Supabase de cualquiera). Sin la variable (build local,
   inicio de sesión apagado) la app no habla con ningún Supabase y la CSP queda solo con 'self'. Si se cambia de proyecto, cambie la variable
   y vuelva a armar: las cabeceras, _headers y la CSP de la app nativa se recalculan solas. */
function hostSupabase(root) {
  return require("./config-entorno.js").hostSupabase(root);
}
const SUPABASE_HOST = hostSupabase();
const SB = SUPABASE_HOST ? " https://" + SUPABASE_HOST : "",
  SBWS = SUPABASE_HOST ? " wss://" + SUPABASE_HOST : "";
/* CAPTCHA (auditoría 9 dic 2026): con ROUTERO_TURNSTILE_SITEKEY la pantalla de inicio de sesión carga el widget de Cloudflare Turnstile,
   que necesita exactamente https://challenges.cloudflare.com en script-src y frame-src
   (https://developers.cloudflare.com/turnstile/reference/content-security-policy/). Es el único origen de terceros que se admite, y solo
   cuando el build lo usa; sin la variable la CSP sigue siendo solo 'self'. */
const TURNSTILE = "https://challenges.cloudflare.com";
const CAPTCHA = require("./config-entorno.js").captchaActivo();
const TS = CAPTCHA ? " " + TURNSTILE : "";

const HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'" +
    TS +
    "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:" +
    SB +
    "; font-src 'self'; connect-src 'self'" +
    SB +
    SBWS +
    "; manifest-src 'self'; worker-src 'self'; media-src 'self';" +
    (CAPTCHA ? " frame-src " + TURNSTILE + ";" : "") +
    " object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

/* Caché: build.js nombra los recursos compilados con un hash de su contenido (js/app.<hash>.js, js/cabecera.<hash>.js,
   js/splash.<hash>.js, js/eliminar-cuenta.<hash>.js, css/app.<hash>.css): un cambio produce otra URL, así que se pueden guardar un año sin volver a preguntar.
   Solo esos nombres; index.html y sw.js se revalidan siempre (no-cache) para que los dispositivos vean la versión nueva enseguida.
   Cloudflare Pages junta las cabeceras de todas las reglas que coinciden: Cache-Control solo aparece en estas reglas, nunca en "/*". */
const IMMUTABLE = "public, max-age=31536000, immutable",
  REVALIDATE = "no-cache";
const HASH_PREFIXES = ["/js/app.", "/js/cabecera.", "/js/splash.", "/js/eliminar-cuenta.", "/css/app."];
const RULES = { "/*": HEADERS };
HASH_PREFIXES.forEach((p) => {
  RULES[p + "*"] = { "Cache-Control": IMMUTABLE };
});
["/", "/index.html", "/sw.js"].forEach((p) => {
  RULES[p] = { "Cache-Control": REVALIDATE };
});

/* Texto del archivo _headers (formato de Cloudflare Pages: la ruta en una línea y debajo "  Nombre: valor"). */
function textoHeaders(rules) {
  rules = rules || RULES;
  return (
    "# Generado por herramientas/escribir-cabeceras.js desde herramientas/cabeceras.js. No editar a mano.\n" +
    Object.entries(rules)
      .map(
        ([route, h]) =>
          route +
          "\n" +
          Object.entries(h)
            .map(([k, v]) => "  " + k + ": " + v + "\n")
            .join("")
      )
      .join("\n")
  );
}

/* Lee un _headers con las reglas de Cloudflare Pages y devuelve { reglas: { ruta: { cabecera: valor } }, errores: [...] }.
   Errores: líneas que no son ni ruta ni "Nombre: valor" indentado, cabecera sin ruta, más de 100 reglas, cabecera de más de 2000
   caracteres (límites de https://developers.cloudflare.com/pages/platform/limits/). */
function leerHeaders(text) {
  const rules = {},
    errors = [];
  let current = null;
  String(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim() || /^\s*#/.test(line)) return;
      if (!/^\s/.test(line)) {
        if (!/^(\/|https:\/\/)\S*$/.test(line.trim())) {
          errors.push("línea " + (i + 1) + ": ruta inválida: " + line);
          current = null;
          return;
        }
        current = rules[line.trim()] = rules[line.trim()] || {};
        return;
      }
      const m = /^\s+(!\s*)?([A-Za-z0-9-]+)(?::\s*(.*))?$/.exec(line);
      if (!current) {
        errors.push("línea " + (i + 1) + ": cabecera sin ruta encima");
        return;
      }
      if (!m || (!m[1] && m[3] === undefined)) {
        errors.push("línea " + (i + 1) + ": no es «Nombre: valor»: " + line.trim());
        return;
      }
      if (m[1]) return; // "! Nombre" quita una cabecera: no lo usamos
      if (line.trim().length > 2000)
        errors.push("línea " + (i + 1) + ": cabecera de más de 2000 caracteres (límite de Cloudflare Pages)");
      current[m[2]] = m[3].trim();
    });
  if (Object.keys(rules).length > 100) errors.push("más de 100 reglas (límite de Cloudflare Pages)");
  return { reglas: rules, errores: errors };
}

/* Misma política para la app nativa (Capacitor), que no recibe cabeceras: se pone como <meta http-equiv>. Un <meta> no puede fijar
   frame-ancestors (ni report-uri ni sandbox): esa directiva se quita; el resto es igual a la de la web. */
function cspMeta() {
  return HEADERS["Content-Security-Policy"]
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x && !/^(frame-ancestors|report-uri|sandbox)\b/i.test(x))
    .join("; ");
}

module.exports = {
  CARPETA: FOLDER,
  CABECERAS: HEADERS,
  REGLAS: RULES,
  SUPABASE_HOST,
  TURNSTILE,
  CAPTCHA,
  PREFIJOS_HASH: HASH_PREFIXES,
  INMUTABLE: IMMUTABLE,
  REVALIDAR: REVALIDATE,
  hostSupabase,
  cspMeta,
  textoHeaders,
  leerHeaders,
};

if (require.main === module) {
  process.stdout.write(process.argv.includes("--json") ? JSON.stringify(RULES) + "\n" : textoHeaders());
}
