#!/usr/bin/env node
"use strict";
/* Arma la web de venta de Routero: HTML/CSS estático, SIN JavaScript en el navegador. Generado con Next.js (output: "export").
   Uso: node build.js [--salida carpeta]      (por defecto: dist)        node build.js --dev   (vista previa con `next dev`)
   1. `next build` (src/pages/ + src/sitio/: componentes React escritos en TypeScript, sin HTML en cadenas) escribe out/.
   2. Este script convierte out/ en la carpeta publicada: reconstruye cada página (sin nada de Next) y comprueba que sea idéntica a la que escribe react-dom/server,
      minifica HTML y CSS (minificar.js: solo espacios y comentarios), escribe el CSS con hash, sitemap, robots, _headers y copia public/ (fuentes, imágenes).
   Lee de ../app los documentos legales (legal/) y los iconos compartidos con la web app (public/iconos/).
   Variables de entorno opcionales: APP_URL, SITE_URL, BUY_URL (pisan a config.json). Lo de Next (_next/, etc.) NO se publica. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { minCSS, minHTML } = require("./minificar.js");

const here = __dirname;
const root = path.join(here, "..", "app"); // shared with the web app: legal/ (documents and config.json) and public/iconos/
const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : null;
};
const output = path.resolve(arg("--salida") || process.env.SALIDA_VENTA || path.join(here, "dist"));
const next = path.join(here, "node_modules", "next", "dist", "bin", "next");

function correrNext(args, extra) {
  if (!fs.existsSync(next)) {
    // Cloudflare runs `node herramientas/build-pages.js venta`, which does not install venta's dependencies
    console.log("→ npm ci (venta)");
    const r = cp.spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["ci", "--prefix", here, "--no-audit", "--no-fund"],
      {
        cwd: path.dirname(here),
        stdio: "inherit",
      }
    );
    if (r.status !== 0) throw new Error("npm ci falló en venta/");
  }
  return cp.spawnSync(process.execPath, [next, ...args], {
    cwd: here,
    stdio: "inherit",
    env: Object.assign({}, process.env, { NEXT_TELEMETRY_DISABLED: "1", VENTA_RAIZ: here }, extra),
  });
}
const copy = (de, a) => {
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.copyFileSync(de, a);
};

/* ---- vista previa: iconos compartidos (ignorados por git) + next dev ---- */
if (process.argv.includes("--dev")) {
  copy(path.join(root, "public", "iconos", "routero.svg"), path.join(here, "public", "img", "routero.svg"));
  copy(path.join(root, "public", "iconos", "icono-180.png"), path.join(here, "public", "img", "apple-touch-icon.png"));
  copy(path.join(here, "public", "img", "favicon.ico"), path.join(here, "public", "favicon.ico"));
  process.exit(
    correrNext(["dev", ...process.argv.slice(process.argv.indexOf("--dev") + 1)], { VENTA_DEV: "1" }).status || 0
  );
}

/* ---- 1. next build ---- */
const out = path.join(here, "out");
const references = path.join(here, ".next", "referencia"); // src/sitio/render.tsx writes each page's reference here during `next build`
fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(references, { recursive: true, force: true });
// --webpack: also works when node_modules is a symlink (the tests build copies of venta/ that way); Turbopack refuses symlinks outside the project
const r = correrNext(["build", "--webpack"]);
if (r.status !== 0) throw new Error("next build falló");
// The page list, urls and stylesheet come from plain TypeScript that Node loads natively (src/sitio/datos.ts, no JSX); the pages themselves are
// written by Next (the React components in src/sitio/).
process.env.VENTA_RAIZ = here;
const { cargar: load, IDIOMAS: LANGUAGES, ruta: route } = require("./src/sitio/datos.ts");
const { completar: complete } = require("./src/sitio/envoltura.ts");
const g = load();
const cssMin = minCSS(g.css.toString("utf8"));

/* ---- 2. out/ -> carpeta publicada ---- */
const write = (rel, content) => {
  const f = path.join(output, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, /\.html$/.test(rel) ? minHTML(String(content)) : content);
};
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

// Next writes <!DOCTYPE html><html lang><head>…</head><body class>…</body></html> on one line. Take the <html> element, drop what Next
// appends after it (_document.tsx does not render <Main/>: an empty <div id="__next"> and the text "undefined") and add what React cannot
// write (the doctype and the email_off comments: src/sitio/envoltura.ts).
function reconstruir(file) {
  const raw = fs.readFileSync(path.join(out, file), "utf8");
  const m = /^<!DOCTYPE html>(<html [\s\S]*<\/html>)(?:<div id="__next"><\/div>)?(?:undefined)?$/.exec(raw);
  if (!m) throw new Error("Next escribió " + file + " con una estructura inesperada");
  const page = complete(m[1]);
  // no JavaScript, no Next markup, one charset and one viewport (React writes the attribute as charSet; HTML does not care about the case)
  if (/<script|__next|<noscript|_next\//i.test(page)) throw new Error(file + ": contiene scripts o marcas de Next");
  if ((page.match(/<meta charset=/gi) || []).length !== 1 || (page.match(/<meta name="viewport"/g) || []).length !== 1)
    throw new Error(file + ": charset/viewport duplicado");
  return page;
}
// Next's page must be exactly what react-dom/server writes for the same components (the reference left by getStaticProps).
function publish(page, target) {
  const file = page.url.slice(1) + "index.html";
  const reference = path.join(references, file);
  if (!fs.existsSync(reference))
    throw new Error("Falta la referencia de " + page.url + " (¿getStaticProps no corrió?)");
  const html = reconstruir(file);
  if (html !== fs.readFileSync(reference, "utf8"))
    throw new Error("La página de Next no coincide con la de react-dom/server: " + page.url);
  write(target, html);
}
for (const page of g.paginas) publish(page, page.url.slice(1) + "index.html");
publish(g.noEncontrada, "404.html");

/* sitemap con alternativas de idioma, robots y cabeceras */
const base = g.config.SITE_URL.replace(/\/$/, "");
const keys = [...new Set(g.urls.map((u) => u[0]))];
write(
  "sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    keys
      .map((c) =>
        LANGUAGES.map(
          (l) =>
            "  <url><loc>" +
            base +
            route(l, c) +
            "</loc>" +
            LANGUAGES.map(
              (a) => '<xhtml:link rel="alternate" hreflang="' + a + '" href="' + base + route(a, c) + '"/>'
            ).join("") +
            '<xhtml:link rel="alternate" hreflang="x-default" href="' +
            base +
            route("en", c) +
            '"/></url>'
        ).join("\n")
      )
      .join("\n") +
    "\n</urlset>\n"
);
write("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n");
const csp =
  "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "base-uri 'none'; form-action mailto:; frame-ancestors 'none'; upgrade-insecure-requests";
write(
  "_headers",
  "/*\n  Content-Security-Policy: " +
    csp +
    "\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n" +
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()\n  Cross-Origin-Opener-Policy: same-origin\n  Strict-Transport-Security: max-age=31536000\n\n" +
    "/css/sitio.css\n  Cache-Control: public, max-age=3600\n\n/css/sitio.*.css\n  Cache-Control: public, max-age=31536000, immutable\n\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/img/*\n  Cache-Control: public, max-age=86400\n"
);

/* recursos */
// Mantener la ruta anterior para páginas abiertas antes de esta publicación.
write("css/sitio.css", cssMin);
write(g.cssArchivo, cssMin);
for (const folder of ["fonts", "img"])
  for (const f of fs.readdirSync(path.join(here, "public", folder)))
    if (folder === "fonts" ? /\.(woff2|txt)$/.test(f) : f !== "routero.svg" && f !== "apple-touch-icon.png")
      copy(path.join(here, "public", folder, f), path.join(output, folder, f));
copy(path.join(root, "public", "iconos", "routero.svg"), path.join(output, "img", "routero.svg"));
copy(path.join(root, "public", "iconos", "icono-180.png"), path.join(output, "img", "apple-touch-icon.png"));
copy(path.join(here, "public", "img", "favicon.ico"), path.join(output, "favicon.ico"));

console.log(
  "Web de venta lista en " +
    path.relative(process.cwd(), output) +
    " (" +
    g.total +
    " páginas, APP_URL=" +
    g.config.APP_URL +
    ", SITE_URL=" +
    g.config.SITE_URL +
    (g.publicado ? "" : "; documentos legales en borrador: noindex") +
    ")"
);
