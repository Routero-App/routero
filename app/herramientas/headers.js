#!/usr/bin/env node
"use strict";
/* The ONLY source of truth for the HTTP headers of the published APP (dist/sitio → app.routerodispatch.com on Cloudflare Pages).
   herramientas/write-headers.js writes them to dist/sitio/_headers (Cloudflare Pages format);
   herramientas/verify-published-site.js, tests/test_csp.js and tests/e2e_csp.mts check that the published _headers is
   EXACTLY this text. Do not copy them anywhere else.

   Content-Security-Policy, directive by directive (S-04, audit of Nov 23 2026):
    - script-src 'self': WITHOUT 'unsafe-inline' and WITHOUT 'unsafe-eval'. index.html has no inline scripts or handlers (the startup
      screen lives in js/00-splash.js). If someone injected <script> or onerror=, the browser would not run it.
    - style-src 'self' 'unsafe-inline': 'unsafe-inline' could NOT be avoided, ONLY for styles. The interface builds screens with ~110
      style="…" attributes inside text templates, the receipt preview creates a <style> with text (js/receipt.js vistaPrevia) and the
      printed sheets (receipt, letter) are documents written into an iframe that inherit the policy and carry their own <style>. Removing it
      means moving all of that to CSS classes and rewriting printing: a big, risky change for a minor risk, because an injected
      style runs no code (data theft through CSS is limited by connect-src/img-src). Long-term to-do.
    - connect-src: ONLY the configured Supabase project (exact host of ROUTERO_SUPABASE_URL: REST, Auth, Storage over https and Realtime
      over wss; no *.supabase.co wildcard). Nothing else: no Google, fonts or analytics on the client.
    - img-src: our own photos (data:/blob: after shrinking them or downloading them from Storage) and the signed ones from THAT same Supabase project.
    - frame-ancestors 'none' (+ X-Frame-Options): no site can embed the app. None of our pages embeds it; the
      tests/e2e_iframe.mts tests open dist/index.html over file:// (without these headers).
    - object-src 'none', base-uri 'self', form-action 'self', upgrade-insecure-requests.

   Usage:  node herramientas/headers.js          → prints the _headers
           node herramientas/headers.js --json   → prints { "/*": { header: value } } (read by tests/e2e_csp.mts)
   As a module: { CARPETA, CABECERAS, REGLAS, textoHeaders, leerHeaders } */

const fs = require("node:fs"),
  path = require("node:path");
const FOLDER = "dist/sitio"; // output folder of the Pages project "routero"

/* Host of the Supabase project this build is configured for: it comes from ROUTERO_SUPABASE_URL (environment variable or app/.env; see
   herramientas/env-config.js), the same one the build writes into the client configuration. The CSP pins it EXACTLY (no
   https://*.supabase.co: a wildcard would let an injected script talk to anyone's Supabase). Without the variable (local build,
   sign-in off) the app talks to no Supabase and the CSP stays at 'self' only. If the project changes, change the variable
   and rebuild: the headers, _headers and the native app's CSP are recomputed on their own. */
function hostSupabase(root) {
  return require("./env-config.js").hostSupabase(root);
}
const SUPABASE_HOST = hostSupabase();
const SB = SUPABASE_HOST ? " https://" + SUPABASE_HOST : "",
  SBWS = SUPABASE_HOST ? " wss://" + SUPABASE_HOST : "";
/* CAPTCHA (audit of Dec 9 2026): with ROUTERO_TURNSTILE_SITEKEY the sign-in screen loads the Cloudflare Turnstile widget,
   which needs exactly https://challenges.cloudflare.com in script-src and frame-src
   (https://developers.cloudflare.com/turnstile/reference/content-security-policy/). It is the only third-party origin allowed, and only
   when the build uses it; without the variable the CSP stays at 'self' only. */
const TURNSTILE = "https://challenges.cloudflare.com";
const CAPTCHA = require("./env-config.js").captchaActivo();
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

/* Cache: build.js names the compiled resources with a hash of their content (js/app.<hash>.js, js/cabecera.<hash>.js,
   js/splash.<hash>.js, js/eliminar-cuenta.<hash>.js, css/app.<hash>.css): a change produces another URL, so they can be kept for a year without asking again.
   Only those names; index.html and sw.js are always revalidated (no-cache) so devices see the new version right away.
   Cloudflare Pages merges the headers of every matching rule: Cache-Control only appears in these rules, never in "/*". */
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

/* Text of the _headers file (Cloudflare Pages format: the path on one line and below it "  Name: value"). */
function headersText(rules) {
  rules = rules || RULES;
  return (
    "# Generado por herramientas/write-headers.js desde herramientas/headers.js. No editar a mano.\n" +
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

/* Reads a _headers file with Cloudflare Pages rules and returns { reglas: { path: { header: value } }, errores: [...] }.
   Errors: lines that are neither a path nor an indented "Name: value", a header without a path, more than 100 rules, a header longer than 2000
   characters (limits from https://developers.cloudflare.com/pages/platform/limits/). */
function readHeaders(text) {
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
      if (m[1]) return; // "! Name" removes a header: we do not use it
      if (line.trim().length > 2000)
        errors.push("línea " + (i + 1) + ": cabecera de más de 2000 caracteres (límite de Cloudflare Pages)");
      current[m[2]] = m[3].trim();
    });
  if (Object.keys(rules).length > 100) errors.push("más de 100 reglas (límite de Cloudflare Pages)");
  return { reglas: rules, errores: errors };
}

/* Same policy for the native app (Capacitor), which receives no headers: it goes in as <meta http-equiv>. A <meta> cannot set
   frame-ancestors (nor report-uri nor sandbox): that directive is removed; the rest is the same as the web's. */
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
  textoHeaders: headersText,
  leerHeaders: readHeaders,
};

if (require.main === module) {
  process.stdout.write(process.argv.includes("--json") ? JSON.stringify(RULES) + "\n" : headersText());
}
