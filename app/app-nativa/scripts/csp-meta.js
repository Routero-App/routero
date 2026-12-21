/* csp-meta.js — S-16 (auditoría 23 nov 2026): la app nativa no recibe cabeceras HTTP, así que la misma Content-Security-Policy de la web
   (herramientas/cabeceras.js, con el host EXACTO de Supabase de js/routero-config.js) va como <meta http-equiv> en cada página HTML de www/.
   Un <meta> no puede fijar frame-ancestors (ni report-uri ni sandbox): cspMeta() los omite. La usa preparar-web.js y la prueba pruebas/prueba_nativo.js. */
"use strict";
const path = require("node:path");
const CSP = () => require(path.join(__dirname, "..", "..", "herramientas", "cabeceras.js")).cspMeta();

/* Devuelve el HTML con la <meta> de CSP lo primero tras <meta charset> (antes de cualquier script o recurso); idempotente. */
function withCSP(html, csp) {
  const meta = '<meta http-equiv="Content-Security-Policy" content="' + (csp || CSP()) + '">';
  html = String(html).replace(/<meta\s+http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/gi, "");
  if (/<meta\s+charset[^>]*>/i.test(html)) return html.replace(/<meta\s+charset[^>]*>/i, (m) => m + meta);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + meta);
  throw new Error("página sin <meta charset> ni <head>: no se puede poner la CSP");
}
module.exports = { conCSP: withCSP, cspMeta: CSP };
