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

const aqui = __dirname;
const raiz = path.join(aqui, "..", "app"); // shared with the web app: legal/ (documents and config.json) and public/iconos/
const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : null;
};
const salida = path.resolve(arg("--salida") || process.env.SALIDA_VENTA || path.join(aqui, "dist"));
const next = path.join(aqui, "node_modules", "next", "dist", "bin", "next");

function correrNext(args, extra) {
  if (!fs.existsSync(next)) {
    // Cloudflare runs `node herramientas/build-pages.js venta`, which does not install venta's dependencies
    console.log("→ npm ci (venta)");
    const r = cp.spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["ci", "--prefix", aqui, "--no-audit", "--no-fund"],
      {
        cwd: path.dirname(aqui),
        stdio: "inherit",
      }
    );
    if (r.status !== 0) throw new Error("npm ci falló en venta/");
  }
  return cp.spawnSync(process.execPath, [next, ...args], {
    cwd: aqui,
    stdio: "inherit",
    env: Object.assign({}, process.env, { NEXT_TELEMETRY_DISABLED: "1", VENTA_RAIZ: aqui }, extra),
  });
}
const copiar = (de, a) => {
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.copyFileSync(de, a);
};

/* ---- vista previa: iconos compartidos (ignorados por git) + next dev ---- */
if (process.argv.includes("--dev")) {
  copiar(path.join(raiz, "public", "iconos", "routero.svg"), path.join(aqui, "public", "img", "routero.svg"));
  copiar(
    path.join(raiz, "public", "iconos", "icono-180.png"),
    path.join(aqui, "public", "img", "apple-touch-icon.png")
  );
  copiar(path.join(aqui, "public", "img", "favicon.ico"), path.join(aqui, "public", "favicon.ico"));
  process.exit(
    correrNext(["dev", ...process.argv.slice(process.argv.indexOf("--dev") + 1)], { VENTA_DEV: "1" }).status || 0
  );
}

/* ---- 1. next build ---- */
const out = path.join(aqui, "out");
const referencias = path.join(aqui, ".next", "referencia"); // src/sitio/render.tsx writes each page's reference here during `next build`
fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(referencias, { recursive: true, force: true });
// --webpack: also works when node_modules is a symlink (the tests build copies of venta/ that way); Turbopack refuses symlinks outside the project
const r = correrNext(["build", "--webpack"]);
if (r.status !== 0) throw new Error("next build falló");
// The page list, urls and stylesheet come from plain TypeScript that Node loads natively (src/sitio/datos.ts, no JSX); the pages themselves are
// written by Next (the React components in src/sitio/).
process.env.VENTA_RAIZ = aqui;
const { cargar, IDIOMAS, ruta } = require("./src/sitio/datos.ts");
const { completar } = require("./src/sitio/envoltura.ts");
const g = cargar();
const cssMin = minCSS(g.css.toString("utf8"));

/* ---- 2. out/ -> carpeta publicada ---- */
const escribir = (rel, contenido) => {
  const f = path.join(salida, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, /\.html$/.test(rel) ? minHTML(String(contenido)) : contenido);
};
fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });

// Next writes <!DOCTYPE html><html lang><head>…</head><body class>…</body></html> on one line. Take the <html> element, drop what Next
// appends after it (_document.tsx does not render <Main/>: an empty <div id="__next"> and the text "undefined") and add what React cannot
// write (the doctype and the email_off comments: src/sitio/envoltura.ts).
function reconstruir(archivo) {
  const crudo = fs.readFileSync(path.join(out, archivo), "utf8");
  const m = /^<!DOCTYPE html>(<html [\s\S]*<\/html>)(?:<div id="__next"><\/div>)?(?:undefined)?$/.exec(crudo);
  if (!m) throw new Error("Next escribió " + archivo + " con una estructura inesperada");
  const pagina = completar(m[1]);
  // no JavaScript, no Next markup, one charset and one viewport (React writes the attribute as charSet; HTML does not care about the case)
  if (/<script|__next|<noscript|_next\//i.test(pagina))
    throw new Error(archivo + ": contiene scripts o marcas de Next");
  if (
    (pagina.match(/<meta charset=/gi) || []).length !== 1 ||
    (pagina.match(/<meta name="viewport"/g) || []).length !== 1
  )
    throw new Error(archivo + ": charset/viewport duplicado");
  return pagina;
}
// Next's page must be exactly what react-dom/server writes for the same components (the reference left by getStaticProps).
function publicar(pagina, destino) {
  const archivo = pagina.url.slice(1) + "index.html";
  const referencia = path.join(referencias, archivo);
  if (!fs.existsSync(referencia))
    throw new Error("Falta la referencia de " + pagina.url + " (¿getStaticProps no corrió?)");
  const html = reconstruir(archivo);
  if (html !== fs.readFileSync(referencia, "utf8"))
    throw new Error("La página de Next no coincide con la de react-dom/server: " + pagina.url);
  escribir(destino, html);
}
for (const pagina of g.paginas) publicar(pagina, pagina.url.slice(1) + "index.html");
publicar(g.noEncontrada, "404.html");

/* sitemap con alternativas de idioma, robots y cabeceras */
const base = g.config.SITE_URL.replace(/\/$/, "");
const claves = [...new Set(g.urls.map((u) => u[0]))];
escribir(
  "sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    claves
      .map((c) =>
        IDIOMAS.map(
          (l) =>
            "  <url><loc>" +
            base +
            ruta(l, c) +
            "</loc>" +
            IDIOMAS.map(
              (a) => '<xhtml:link rel="alternate" hreflang="' + a + '" href="' + base + ruta(a, c) + '"/>'
            ).join("") +
            '<xhtml:link rel="alternate" hreflang="x-default" href="' +
            base +
            ruta("en", c) +
            '"/></url>'
        ).join("\n")
      )
      .join("\n") +
    "\n</urlset>\n"
);
escribir("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n");
const csp =
  "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "base-uri 'none'; form-action mailto:; frame-ancestors 'none'; upgrade-insecure-requests";
escribir(
  "_headers",
  "/*\n  Content-Security-Policy: " +
    csp +
    "\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n" +
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()\n  Cross-Origin-Opener-Policy: same-origin\n  Strict-Transport-Security: max-age=31536000\n\n" +
    "/css/sitio.css\n  Cache-Control: public, max-age=3600\n\n/css/sitio.*.css\n  Cache-Control: public, max-age=31536000, immutable\n\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/img/*\n  Cache-Control: public, max-age=86400\n"
);

/* recursos */
// Mantener la ruta anterior para páginas abiertas antes de esta publicación.
escribir("css/sitio.css", cssMin);
escribir(g.cssArchivo, cssMin);
for (const carpeta of ["fonts", "img"])
  for (const f of fs.readdirSync(path.join(aqui, "public", carpeta)))
    if (carpeta === "fonts" ? /\.(woff2|txt)$/.test(f) : f !== "routero.svg" && f !== "apple-touch-icon.png")
      copiar(path.join(aqui, "public", carpeta, f), path.join(salida, carpeta, f));
copiar(path.join(raiz, "public", "iconos", "routero.svg"), path.join(salida, "img", "routero.svg"));
copiar(path.join(raiz, "public", "iconos", "icono-180.png"), path.join(salida, "img", "apple-touch-icon.png"));
copiar(path.join(aqui, "public", "img", "favicon.ico"), path.join(salida, "favicon.ico"));

console.log(
  "Web de venta lista en " +
    path.relative(process.cwd(), salida) +
    " (" +
    g.total +
    " páginas, APP_URL=" +
    g.config.APP_URL +
    ", SITE_URL=" +
    g.config.SITE_URL +
    (g.publicado ? "" : "; documentos legales en borrador: noindex") +
    ")"
);
