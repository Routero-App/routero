#!/usr/bin/env node
"use strict";
/* Revisa lo que se PUBLICA (dist/sitio armado con node herramientas/build-pages.js app, el comando de Cloudflare Pages) y sus cabeceras
   (S-04 y S-12 de la auditoría del 23 nov 2026). Falla (código 1) si:
     - las cabeceras de herramientas/cabeceras.js (la única fuente) no cumplen lo exigido (ver revisarCabeceras);
     - falta dist/sitio/_headers, no es válido para Cloudflare Pages o no coincide EXACTAMENTE con herramientas/cabeceras.js;
     - dist/sitio lleva archivos fuera de la lista permitida (auditoria/, routero-v1/, supabase/, pruebas/, herramientas/, .md, .sql,
       .py, .env, source maps…) o cualquier ruta de datos-empresas/ o con "la-popular" (datos de empresas reales: no se publican);
     - algún texto lleva la ruta de las fotos de una empresa, "Distribuidora La Popular" o clientes de La Popular (S-12);
     - index.html/páginas llevan <script> o manejadores (onclick=…) en línea, o scripts externos;
     - aparece cualquier clave o URL que no sea la publicable de Routero (la del piloto, service_role, sb_secret_, JWT, llaves
       privadas, tokens de Google/GitHub…), o aparece LP_SUPABASE (la sincronización del piloto ya no existe);
     - (compiled build) js/ or css/ hold anything but the hashed compiled files, a configuration/startup source file is published on
       its own, the client configuration is not inside the compiled bundle with exactly one publishable key and the configured host,
       a customer record other than the generic one appears, or hashed files and index.html/sw.js lack their cache rules.
   Uso: node herramientas/verificar-sitio-publicado.js [carpeta=dist/sitio]   (corre en app/)
   Como módulo: { directivas, revisarCabeceras, leerCabecerasPublicadas, revisarSitio, SECRETOS } (SECRETOS también lo usa
   verificar-sin-secretos.js sobre todo el repositorio). */
const fs = require("node:fs"),
  path = require("node:path");
const C = require("./cabeceras.js");
const ROOT = path.join(__dirname, "..");

/* <carpeta>/_headers tal como lo servirá Cloudflare Pages: { existe, texto, reglas, errores, cabeceras (las de "/*") }. */
function leerCabecerasPublicadas(folder) {
  const f = path.join(folder || path.join(ROOT, C.CARPETA), "_headers");
  if (!fs.existsSync(f)) return { existe: false, texto: "", reglas: {}, errores: [], cabeceras: {} };
  const text = fs.readFileSync(f, "utf8"),
    r = C.leerHeaders(text);
  return { existe: true, texto: text, reglas: r.reglas, errores: r.errores, cabeceras: r.reglas["/*"] || {} };
}

function directivas(csp) {
  const d = {};
  String(csp || "")
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean)
    .forEach((x) => {
      const [n, ...v] = x.split(/\s+/);
      d[n.toLowerCase()] = v;
    });
  return d;
}

/* h = { cabecera: valor } (la regla "/*"); host = host de Supabase que debe fijar la CSP (por omisión el de ROUTERO_SUPABASE_URL).
   Devuelve la lista de problemas (vacía = bien). */
function revisarCabeceras(h, host) {
  const bad = [],
    d = directivas(h["Content-Security-Policy"]);
  if (!h["Content-Security-Policy"]) return bad.concat("falta Content-Security-Policy");
  const has = (dir, v) => (d[dir] || []).includes(v);
  const exact = (dir, expected) => JSON.stringify(d[dir]) === JSON.stringify(expected);
  if (!exact("default-src", ["'self'"])) bad.push("default-src debe ser 'self'");
  // Con CAPTCHA (ROUTERO_TURNSTILE_SITEKEY) se admite UN origen más, exacto, en script-src y frame-src: el de Cloudflare Turnstile
  const captcha = d["frame-src"] !== undefined || (d["script-src"] || []).includes(C.TURNSTILE);
  if (!exact("script-src", captcha ? ["'self'", C.TURNSTILE] : ["'self'"]))
    bad.push(
      "script-src debe ser exactamente 'self' (más " +
        C.TURNSTILE +
        " solo con CAPTCHA, y entonces frame-src igual): sin 'unsafe-inline', 'unsafe-eval', hashes ni otros orígenes"
    );
  if (captcha && !exact("frame-src", [C.TURNSTILE]))
    bad.push(
      "frame-src debe ser exactamente " + C.TURNSTILE + " (el widget de CAPTCHA) y script-src debe nombrarlo también"
    );
  if (Object.values(d).some((v) => v.includes("'unsafe-eval'")))
    bad.push("ninguna directiva puede llevar 'unsafe-eval'");
  if (Object.entries(d).some(([k, v]) => v.includes("'unsafe-inline'") && !/^style-src(-attr|-elem)?$/.test(k)))
    bad.push("'unsafe-inline' solo se tolera en style-src (ver el comentario de herramientas/cabeceras.js)");
  if (
    Object.entries(d).some(
      ([k, v]) =>
        v.includes("*") || v.includes("https:") || v.includes("http:") || (v.includes("data:") && k !== "img-src")
    )
  )
    bad.push("comodines o esquemas completos (*, https:, http:) y data: fuera de img-src no están permitidos");
  // S-18: Supabase fijado al host EXACTO del proyecto configurado (ROUTERO_SUPABASE_URL); ni comodín *.supabase.co ni otro proyecto
  host = host || C.SUPABASE_HOST;
  if (!host)
    return bad.concat("no hay proyecto de Supabase configurado (ROUTERO_SUPABASE_URL): la CSP no puede fijar su host");
  ["connect-src", "img-src"].forEach((k) =>
    (d[k] || []).forEach((v) => {
      if (/^(https?|wss?):\/\//.test(v) && !new RegExp("^(https|wss)://" + host.replace(/\./g, "\\.") + "$").test(v))
        bad.push(k + " permite un origen que no es el Supabase configurado (" + host + "): " + v);
    })
  );
  if (!(d["connect-src"] || []).includes("https://" + host) || !(d["connect-src"] || []).includes("wss://" + host))
    bad.push("connect-src debe permitir exactamente https://" + host + " y wss://" + host);
  if (!(d["img-src"] || []).includes("https://" + host)) bad.push("img-src debe permitir exactamente https://" + host);
  if (!exact("object-src", ["'none'"])) bad.push("object-src debe ser 'none'");
  if (!exact("base-uri", ["'self'"])) bad.push("base-uri debe ser 'self'");
  if (!exact("form-action", ["'self'"])) bad.push("form-action debe ser 'self'");
  if (!exact("frame-ancestors", ["'none'"])) bad.push("frame-ancestors debe ser 'none'");
  if (!has("img-src", "blob:") || !has("img-src", "data:"))
    bad.push("img-src debe permitir data: y blob: (fotos propias)");
  if (h["X-Content-Type-Options"] !== "nosniff") bad.push("falta X-Content-Type-Options: nosniff");
  if (h["Referrer-Policy"] !== "strict-origin-when-cross-origin")
    bad.push("Referrer-Policy debe ser strict-origin-when-cross-origin");
  if (!/^max-age=\d{7,}/.test(h["Strict-Transport-Security"] || ""))
    bad.push("falta Strict-Transport-Security con max-age de al menos un año");
  if (
    !/camera=\(self\)/.test(h["Permissions-Policy"] || "") ||
    !/microphone=\(\)/.test(h["Permissions-Policy"] || "") ||
    !/geolocation=\(\)/.test(h["Permissions-Policy"] || "")
  )
    bad.push("Permissions-Policy debe permitir solo la cámara propia y cerrar micrófono y geolocalización");
  if (!/^(DENY|SAMEORIGIN)$/.test(h["X-Frame-Options"] || "")) bad.push("falta X-Frame-Options");
  return bad;
}

// _headers y _redirects: archivos de configuración de Cloudflare Pages (no se sirven como páginas)
const CAP = [
  "css",
  "fonts",
  "iconos",
  "js",
  "legal",
  "index.html",
  "sw.js",
  "manifest.webmanifest",
  "robots.txt",
  ".nojekyll",
  "_headers",
  "_redirects",
];
const FORBIDDEN =
  /(^|\/)(auditoria|routero-v1|supabase|pruebas|herramientas|integraciones|app-nativa|datos|node_modules|\.git|\.github)(\/|$)|\.(map|sql|md|py|env|pem|key|p12|jks|keystore|log|bak|orig|zip|tgz|sh)$|(^|\/)\.env|codemagic|package(-lock)?\.json$/i;
const EXT_OK = {
  css: /\.css$/,
  fonts: /\.(woff2|txt)$/,
  iconos: /\.(png|svg|ico)$/,
  js: /\.(js|txt)$/,
  legal: /\.html$/,
};
// Identificadores de La Popular (datos confidenciales del dueño): ni su carpeta ni su razón social ni sus clientes de ejemplo. Los comentarios de
// código que mencionan "La Popular" o el prefijo técnico "lapopular:" del almacén local no son datos y no se buscan.
const REAL_COMPANY =
  /datos-empresas\/la-popular|Distribuidora La Popular|La Popular Distribuidora|thepopulardistributor|phillybevtax|Pizzaria (?:Rising Sun|Olney)|Rising Sun Pizzeria|Pizzeria Olney/i;
const SECRETS = [
  [/sb_secret_[A-Za-z0-9_-]{8,}/, "clave sb_secret_"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "llave privada"],
  [/service_role['"]?\s*[:=]\s*['"][^'"\s]{20,}/, "service_role con valor"],
  [/eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, "JWT (anon/service_role)"],
  [/AIza[0-9A-Za-z_-]{30,}/, "clave de API de Google"],
  [/GOCSPX-[0-9A-Za-z_-]{10,}|ya29\.[0-9A-Za-z_-]{20,}/, "secreto o token OAuth de Google"],
  [/gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/, "token de GitHub"],
  [/xox[bpas]-[A-Za-z0-9-]{10,}/, "token de Slack"],
  [
    /sb_publishable_rzHzMgkmntjtmC_H4a7RXg__Ynl4zgG|dmvcnhnuklhkujtlykjv/,
    "URL o clave del proyecto del PILOTO (La Popular)",
  ],
];

function walk(dir, base, output) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const rel = path.posix.join(base, e.name);
    if (e.isDirectory()) walk(path.join(dir, e.name), rel, output);
    else output.push(rel);
  });
  return output;
}

// Compiled files (build.js): js/<name>.<hash>.js and css/<name>.<hash>.css. Nothing else lives in js/ or css/ except the vendor license.
const COMPILED = /^(js|css)\/[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$/;
const LICENSES = ["js/vendor/SUPABASE-LICENSE.txt"];
// Self-hosted fonts (SIL OFL): only fonts/NAME.woff2 plus the license text of each family, which must ship with the font
const WOFF2_FONTS = /^fonts\/[a-z0-9-]+\.woff2$/;
const FONT_LICENSES = ["fonts/LICENSE-bricolage-grotesque.txt", "fonts/LICENSE-ibm-plex-mono.txt"];
// Source files that must never be published on their own (they only exist inside the compiled bundle)
const HIDDEN_FONTS = /^js\/(routero-config|99-arranque|00-datos-semilla)\.js$/;
// A customer record other than the generic "Público en general" (CL-0000): no real customer may be published
const CUSTOMER_CARD = /["']?id["']?\s*:\s*["']CL-(?!0000["'])\d+["']/;

function revisarSitio(folder) {
  const bad = [];
  if (!fs.existsSync(folder)) return ["no existe " + folder + " (corra node herramientas/build-pages.js)"];
  const files = walk(folder, "", []).map((f) => f.replace(/^\//, ""));
  files.forEach((f) => {
    const top = f.split("/")[0];
    // S-12: los datos de empresas reales (La Popular y cualquier otra carpeta de datos-empresas/) son confidenciales y no se publican
    if (/(^|\/)datos-empresas(\/|$)|la-popular/i.test(f))
      bad.push(
        "datos de una empresa real en lo publicado (datos-empresas/ no se publica; las fotos de referencia de las pruebas viven en pruebas/datos-prueba/): " +
          f
      );
    else if (!CAP.includes(top)) bad.push("archivo no permitido en lo publicado: " + f);
    else if (FORBIDDEN.test(f)) bad.push("archivo interno o sensible en lo publicado: " + f);
    else if (HIDDEN_FONTS.test(f))
      bad.push("archivo fuente publicado por separado (debe ir solo dentro del archivo compilado): " + f);
    else if (EXT_OK[top] && !EXT_OK[top].test(f)) bad.push("tipo de archivo inesperado en " + top + "/: " + f);
    else if ((top === "js" || top === "css") && !COMPILED.test(f) && !LICENSES.includes(f))
      bad.push(
        "archivo sin compilar en lo publicado (build.js publica solo archivos compilados con hash en js/ y css/): " + f
      );
    else if (top === "fonts" && !WOFF2_FONTS.test(f) && !FONT_LICENSES.includes(f))
      bad.push(
        "archivo inesperado en fonts/ (solo archivos .woff2 con nombre simple y las licencias de las familias): " + f
      );
    else if (top === "legal" && f.split("/").length > 2) bad.push("carpeta inesperada en legal/: " + f);
  });
  ["index.html", "sw.js", "manifest.webmanifest", "robots.txt"].forEach((f) => {
    if (!files.includes(f)) bad.push("falta " + f);
  });
  let index = "";
  try {
    index = fs.readFileSync(path.join(folder, "index.html"), "utf8");
  } catch (e) {
    /* ya avisado arriba */
  }
  const appJS = (/<script\b[^>]*\bsrc\s*=\s*"(js\/app\.[0-9a-f]{10}\.js)"/.exec(index) || [])[1];
  if (!appJS) bad.push("index.html no carga el archivo compilado js/app.<hash>.js");
  else if (!files.includes(appJS)) bad.push("falta " + appJS + " (lo pide index.html)");
  // Configuración del cliente: dentro de los archivos compilados, con UNA sola clave publicable y la URL del Supabase configurado
  const texts = {};
  files.forEach((f) => {
    if (/\.(js|css|html|webmanifest|txt|json)$/.test(f)) texts[f] = fs.readFileSync(path.join(folder, f), "utf8");
  });
  const carriers = Object.keys(texts).filter((f) => /sb_publishable_/.test(texts[f]));
  const keys = new Set();
  carriers.forEach((f) => (texts[f].match(/sb_publishable_[A-Za-z0-9_-]+/g) || []).forEach((k) => keys.add(k)));
  carriers.forEach((f) => {
    if (!/^js\//.test(f) || !COMPILED.test(f))
      bad.push(f + ": clave publicable fuera de la configuración compilada (js/<nombre>.<hash>.js)");
  });
  if (keys.size !== 1)
    bad.push("la configuración publicada debe llevar exactamente una clave publicable (lleva " + keys.size + ")");
  if (appJS && texts[appJS] !== undefined && !/sb_publishable_/.test(texts[appJS]))
    bad.push(
      appJS + " no lleva la configuración del inicio de sesión de Routero (ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY)"
    );
  const hosts = new Set();
  carriers.forEach((f) => {
    const m = /\burl\s*:\s*"https:\/\/([a-z0-9-]+\.supabase\.(?:co|in))\/?"/.exec(texts[f]);
    if (m) hosts.add(m[1]);
    else bad.push(f + " lleva la clave pero no la URL https://<proyecto>.supabase.co");
  });
  if (hosts.size > 1) bad.push("la configuración publicada apunta a más de un Supabase: " + [...hosts].join(", "));
  const hostPub = hosts.size === 1 ? [...hosts][0] : null;
  if (carriers.length && !hostPub && hosts.size === 0)
    bad.push("la configuración publicada debe llevar la URL https://<proyecto>.supabase.co");
  // Las cabeceras que de verdad servirá Cloudflare Pages: _headers válido, idéntico a la fuente y que cumple la política
  const pub = leerCabecerasPublicadas(folder);
  if (!pub.existe) bad.push("falta _headers (corra node herramientas/escribir-cabeceras.js)");
  else {
    pub.errores.forEach((e) => bad.push("_headers: " + e));
    if (pub.texto !== C.textoHeaders())
      bad.push(
        "_headers no coincide con herramientas/cabeceras.js (vuelva a correr node herramientas/escribir-cabeceras.js)"
      );
    // La CSP fija el host exacto de Supabase y ese host es el de la configuración que viaja en este mismo sitio (S-18)
    if (hostPub && hostPub !== C.SUPABASE_HOST)
      bad.push(
        "la configuración publicada apunta a " +
          hostPub +
          " pero las cabeceras (herramientas/cabeceras.js, ROUTERO_SUPABASE_URL) fijan " +
          C.SUPABASE_HOST
      );
    revisarCabeceras(pub.cabeceras, hostPub || C.SUPABASE_HOST).forEach((e) => bad.push("_headers: " + e));
    // Caché larga solo para nombres con hash; index.html y sw.js siempre se revalidan
    Object.entries(pub.reglas).forEach(([route, h]) => {
      if (!h["Cache-Control"]) return;
      if (
        /immutable/.test(h["Cache-Control"]) &&
        !(C.PREFIJOS_HASH.includes(route.replace(/\*$/, "")) && /\*$/.test(route))
      )
        bad.push("_headers: caché inmutable para una ruta sin hash: " + route);
      if (route === "/*") bad.push("_headers: Cache-Control en /* se juntaría con el de los archivos con hash");
    });
    ["/index.html", "/sw.js"].forEach((r) => {
      if (!pub.reglas[r] || !/no-cache/.test(pub.reglas[r]["Cache-Control"] || ""))
        bad.push("_headers: " + r + " debe revalidarse siempre (Cache-Control: no-cache)");
    });
  }
  // La sincronización del piloto (LP_SUPABASE) ya no existe: no debe aparecer en nada de lo publicado
  Object.keys(texts)
    .filter((f) => /\.js$/.test(f))
    .forEach((f) => {
      if (/LP_SUPABASE/.test(texts[f])) bad.push(f + ": LP_SUPABASE (la sincronización del piloto ya no existe)");
    });
  // Texto: secretos, URLs de Supabase, source maps, scripts y manejadores en línea, datos del piloto
  Object.keys(texts).forEach((f) => {
    const t = texts[f];
    SECRETS.forEach(([re, what]) => {
      if (re.test(t)) bad.push(f + ": " + what);
    });
    if (REAL_COMPANY.test(t))
      bad.push(f + ": nombre o ruta de datos de una empresa real (La Popular): " + (REAL_COMPANY.exec(t) || [])[0]);
    if (/\.js$/.test(f) && CUSTOMER_CARD.test(t))
      bad.push(
        f +
          ": ficha de cliente en lo publicado (la semilla publicada es la neutra): " +
          (CUSTOMER_CARD.exec(t) || [])[0]
      );
    if (/[#@]\s*sourceMappingURL\s*=/.test(t)) bad.push(f + ": referencia a un source map");
    (t.match(/https?:\/\/[A-Za-z0-9-]+\.supabase\.(co|in)\b/g) || []).forEach((u) => {
      if (!carriers.includes(f)) bad.push(f + ": URL de Supabase fuera de la configuración compilada: " + u);
      else if (hostPub && u.replace(/^https?:\/\//, "") !== hostPub) bad.push(f + ": URL de otro Supabase: " + u);
    });
    if (/\.html$/.test(f)) {
      const withoutScripts = t.replace(/<script\b[^>]*\bsrc\s*=\s*"[^"]+"[^>]*>\s*<\/script>/gi, "");
      if (/<script\b/i.test(withoutScripts)) bad.push(f + ": <script> en línea (la CSP no lo permite)");
      if (/<script\b[^>]*\bsrc\s*=\s*"(?:https?:)?\/\//i.test(t)) bad.push(f + ": script de otro origen");
      if (/<[a-z][^>]*\s(on[a-z]+)\s*=\s*["']/i.test(t.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")))
        bad.push(f + ": manejador en línea (onclick=…) que la CSP bloquea");
      if (
        /<(link|img|iframe|source|video|audio|embed|object)\b[^>]*\s(?:src|href|data)\s*=\s*"(?:https?:)?\/\//i.test(t)
      )
        bad.push(f + ": carga un recurso de otro origen");
    }
  });
  return bad;
}

module.exports = { directivas, revisarCabeceras, leerCabecerasPublicadas, revisarSitio, SECRETOS: SECRETS };

if (require.main === module) {
  const folder = path.resolve(process.argv[2] || path.join(ROOT, C.CARPETA));
  const bad = revisarCabeceras(C.CABECERAS)
    .map((m) => "herramientas/cabeceras.js: " + m)
    .concat(revisarSitio(folder));
  if (bad.length) {
    console.error("✗ Lo publicado no cumple (" + bad.length + "):\n  - " + bad.join("\n  - "));
    process.exit(1);
  }
  console.log(
    "✓ Lo publicado (" +
      path.relative(ROOT, folder) +
      ") y su _headers (idéntico a herramientas/cabeceras.js) cumplen: CSP estricta, sin claves ni URL del piloto, sin archivos internos ni source maps, sin scripts ni manejadores en línea"
  );
}
