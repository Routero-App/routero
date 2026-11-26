#!/usr/bin/env node
"use strict";
/* Arma la web de venta de Routero (HTML/CSS estático, sin JavaScript en el navegador).
   Uso: node venta/build.js [--salida carpeta]      (por defecto: venta/dist)
   Reads the legal documents and the icons it shares with the web app from ../app (legal/, iconos/). HTML and CSS are minified
   (minificar.js: whitespace and comments only).
   Variables de entorno opcionales: APP_URL, SITE_URL, BUY_URL (pisan a venta/config.json). */
const fs = require("node:fs");
const path = require("node:path");
const { leerColecciones } = require("./colecciones.js");
const { registrarRutas, crearExperiencia } = require("./experiencia.js");
const { createHash } = require("node:crypto");
const { leerDocumento } = require("./legal.js");
const { crear, IDIOMAS, SLUGS, ARCHIVO_LEGAL, ruta } = require("./paginas.js");
const { minCSS, minHTML } = require("./minificar.js");

const aqui = __dirname;
const raiz = path.join(aqui, "..", "app");   // shared with the web app: legal/ (documents and config.json) and iconos/
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
const salida = path.resolve(arg("--salida") || process.env.SALIDA_VENTA || path.join(aqui, "dist"));

const config = JSON.parse(fs.readFileSync(path.join(aqui, "config.json"), "utf8"));
["APP_URL", "SITE_URL", "BUY_URL"].forEach(k => { if (process.env[k]) config[k] = process.env[k]; });
for (const k of ["APP_URL", "SITE_URL"]) {
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(config[k].replace(/\/$/, ""))) throw new Error(k + " debe ser una dirección https:// sin ruta: " + config[k]);
}
const legalConfig = JSON.parse(fs.readFileSync(path.join(raiz, "legal", "config.json"), "utf8"));
const planes = JSON.parse(fs.readFileSync(path.join(aqui, "datos", "planes.json"), "utf8"));
const dic = {};
IDIOMAS.forEach(l => { dic[l] = JSON.parse(fs.readFileSync(path.join(aqui, "i18n", l + ".json"), "utf8")); });
const faltan = IDIOMAS.map(l => Object.keys(dic.en).filter(k => !(k in dic[l])).concat(Object.keys(dic[l]).filter(k => !(k in dic.en))));
if (faltan.some(x => x.length)) throw new Error("Los diccionarios en/es no tienen las mismas claves: " + faltan.flat().join(", "));

// El nombre depende del contenido: una visita con CSS viejo en caché pide otra URL. (The name hashes the source; the file is minified.)
const css = fs.readFileSync(path.join(aqui, "css", "sitio.css"));
const cssMin = minCSS(css.toString("utf8"));
const cssArchivo = "css/sitio." + createHash("sha256").update(css).digest("hex").slice(0, 16) + ".css";
const contenido = leerColecciones(path.join(aqui, "contenido"));
registrarRutas(SLUGS, contenido);
const sitio = crear({ config, dic, planes, cssHref: "/" + cssArchivo, contenido });
const experiencia = crearExperiencia({ contenido, config, sitio, legalConfig });
const escribir = (rel, contenido) => { const f = path.join(salida, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, /\.html$/.test(rel) ? minHTML(String(contenido)) : contenido); };
fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });

const urls = [];
const publicado = !!legalConfig.publicado;
const paginas = [
  ["home", l => ({ titulo: sitio.tr(l, "meta.home.title"), descripcion: sitio.tr(l, "meta.home.desc"), cuerpo: sitio.home(l) })],
  ["pricing", l => ({ titulo: sitio.tr(l, "meta.pricing.title"), descripcion: sitio.tr(l, "meta.pricing.desc"), cuerpo: sitio.precios(l) })],
  ["faq", l => ({ titulo: sitio.tr(l, "meta.faq.title"), descripcion: sitio.tr(l, "meta.faq.desc"), cuerpo: sitio.faq(l) })],
  ["contact", l => ({ titulo: sitio.tr(l, "meta.contact.title"), descripcion: sitio.tr(l, "meta.contact.desc"), cuerpo: experiencia.contacto(l) })]
];
paginas.push(...experiencia.paginas);
for (const [clave, fn] of paginas) for (const l of IDIOMAS) {
  escribir(ruta(l, clave).slice(1) + "index.html", sitio.armazon(l, clave, fn(l)));
  urls.push([clave, l]);
}
for (const clave of Object.keys(ARCHIVO_LEGAL)) {
  const doc = leerDocumento(raiz, ARCHIVO_LEGAL[clave], legalConfig);
  for (const l of IDIOMAS) {
    const titulo = sitio.tr(l, "legal." + clave + ".title");
    escribir(ruta(l, clave).slice(1) + "index.html", sitio.armazon(l, clave, {
      titulo: titulo + " | Routero", descripcion: sitio.tr(l, "legal.meta.desc", { title: titulo }), cuerpo: sitio.legal(l, clave, doc, publicado), noindex: !publicado
    }));
    if (publicado) urls.push([clave, l]);
  }
}
escribir("404.html", sitio.armazon("en", "home", { titulo: sitio.tr("en", "notfound.title"), descripcion: sitio.tr("en", "notfound.h"), cuerpo: sitio.noEncontrada("en"), noindex: true }));

/* sitemap con alternativas de idioma, robots y cabeceras */
const base = config.SITE_URL.replace(/\/$/, "");
const claves = [...new Set(urls.map(u => u[0]))];
escribir("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
  claves.map(c => IDIOMAS.map(l => "  <url><loc>" + base + ruta(l, c) + "</loc>" + IDIOMAS.map(a => '<xhtml:link rel="alternate" hreflang="' + a + '" href="' + base + ruta(a, c) + '"/>').join("") +
    '<xhtml:link rel="alternate" hreflang="x-default" href="' + base + ruta("en", c) + '"/></url>').join("\n")).join("\n") + "\n</urlset>\n");
escribir("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n");
const csp = "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "base-uri 'none'; form-action mailto:; frame-ancestors 'none'; upgrade-insecure-requests";
escribir("_headers", "/*\n  Content-Security-Policy: " + csp + "\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n" +
  "  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()\n  Cross-Origin-Opener-Policy: same-origin\n  Strict-Transport-Security: max-age=31536000\n\n" +
  "/css/*\n  Cache-Control: public, max-age=3600\n\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/img/*\n  Cache-Control: public, max-age=86400\n");

/* recursos */
const copiar = (de, a) => { fs.mkdirSync(path.dirname(path.join(salida, a)), { recursive: true }); fs.copyFileSync(de, path.join(salida, a)); };
// Mantener la ruta anterior para páginas abiertas antes de esta publicación.
escribir("css/sitio.css", cssMin);
escribir(cssArchivo, cssMin);
for (const f of fs.readdirSync(path.join(aqui, "fonts")).filter(n => n.endsWith(".woff2"))) copiar(path.join(aqui, "fonts", f), "fonts/" + f);
for (const f of fs.readdirSync(path.join(aqui, "fonts")).filter(n => n.endsWith(".txt"))) copiar(path.join(aqui, "fonts", f), "fonts/" + f);
for (const f of fs.readdirSync(path.join(aqui, "img"))) copiar(path.join(aqui, "img", f), "img/" + f);
copiar(path.join(raiz, "iconos", "routero.svg"), "img/routero.svg");
copiar(path.join(raiz, "iconos", "icono-180.png"), "img/apple-touch-icon.png");
copiar(path.join(aqui, "img", "favicon.ico"), "favicon.ico");

console.log("Web de venta lista en " + path.relative(process.cwd(), salida) + " (" + (IDIOMAS.length * (paginas.length + Object.keys(ARCHIVO_LEGAL).length) + 1) + " páginas, APP_URL=" + config.APP_URL + ", SITE_URL=" + config.SITE_URL + (publicado ? "" : "; documentos legales en borrador: noindex") + ")");
