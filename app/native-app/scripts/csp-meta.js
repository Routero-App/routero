/* csp-meta.js — S-16 (audit Nov 23 2026): the native app gets no HTTP headers, so the same Content-Security-Policy as the web
   (herramientas/headers.js, with the EXACT Supabase host from js/routero-config.js) goes as a <meta http-equiv> in every HTML page of www/.
   A <meta> can't set frame-ancestors (nor report-uri nor sandbox): cspMeta() leaves them out. Used by prepare-web.js and tested by tests/test_native.js. */
"use strict";
const path = require("node:path");
const CSP = () => require(path.join(__dirname, "..", "..", "herramientas", "headers.js")).cspMeta();

/* Returns the HTML with the CSP <meta> first after <meta charset> (before any script or resource); idempotent. */
function withCSP(html, csp) {
  const meta = '<meta http-equiv="Content-Security-Policy" content="' + (csp || CSP()) + '">';
  html = String(html).replace(/<meta\s+http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/gi, "");
  if (/<meta\s+charset[^>]*>/i.test(html)) return html.replace(/<meta\s+charset[^>]*>/i, (m) => m + meta);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + meta);
  throw new Error("page without <meta charset> or <head>: the CSP cannot be added");
}
module.exports = { conCSP: withCSP, cspMeta: CSP };
