"use strict";
/* Generates the content of every page of the sales website. Used by BOTH:
     - src/pages/ (Next.js getStaticPaths/getStaticProps: each page's complete HTML comes from here), and
     - build.js (post-processing: sitemap, robots, _headers, CSS), so both always agree.
   It is the old build.js generation logic, moved here unchanged (templates stay in paginas.js / experiencia.js / legal.js / colecciones.js).
   Reads the legal documents from ../app/legal (shared with the web app). The site folder is VENTA_RAIZ (set by build.js) or the current directory.
   Optional environment variables: APP_URL, SITE_URL, BUY_URL (override venta/config.json). */
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { leerColecciones } = require("./colecciones.js");
const { registrarRutas, crearExperiencia } = require("./experiencia.js");
const { leerDocumento } = require("./legal.js");
const { crear, IDIOMAS, SLUGS, ARCHIVO_LEGAL, ruta } = require("./paginas.js");
const { minCSS } = require("./minificar.js");

let memo = null;
function cargar() {
  if (memo) return memo;
  const aqui = process.env.VENTA_RAIZ || process.cwd();
  const raiz = path.join(aqui, "..", "app"); // shared with the web app: legal/ (documents and config.json)
  const config = JSON.parse(fs.readFileSync(path.join(aqui, "config.json"), "utf8"));
  ["APP_URL", "SITE_URL", "BUY_URL"].forEach((k) => {
    if (process.env[k]) config[k] = process.env[k];
  });
  for (const k of ["APP_URL", "SITE_URL"]) {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(config[k].replace(/\/$/, "")))
      throw new Error(k + " debe ser una dirección https:// sin ruta: " + config[k]);
  }
  const legalConfig = JSON.parse(fs.readFileSync(path.join(raiz, "legal", "config.json"), "utf8"));
  const planes = JSON.parse(fs.readFileSync(path.join(aqui, "datos", "planes.json"), "utf8"));
  const dic = {};
  IDIOMAS.forEach((l) => {
    dic[l] = JSON.parse(fs.readFileSync(path.join(aqui, "i18n", l + ".json"), "utf8"));
  });
  const faltan = IDIOMAS.map((l) =>
    Object.keys(dic.en)
      .filter((k) => !(k in dic[l]))
      .concat(Object.keys(dic[l]).filter((k) => !(k in dic.en)))
  );
  if (faltan.some((x) => x.length))
    throw new Error("Los diccionarios en/es no tienen las mismas claves: " + faltan.flat().join(", "));

  // El nombre depende del contenido: una visita con CSS viejo en caché pide otra URL. (The name hashes the source; the file is minified.)
  const css = fs.readFileSync(path.join(aqui, "public", "css", "sitio.css"));
  const cssMin = minCSS(css.toString("utf8"));
  const cssArchivo = "css/sitio." + createHash("sha256").update(css).digest("hex").slice(0, 16) + ".css";
  const contenido = leerColecciones(path.join(aqui, "contenido"));
  registrarRutas(SLUGS, contenido);
  // `next dev` has no hashed CSS file: it serves public/css/sitio.css directly.
  const cssHref = process.env.VENTA_DEV ? "/css/sitio.css" : "/" + cssArchivo;
  const sitio = crear({ config, dic, planes, cssHref, contenido });
  const experiencia = crearExperiencia({ contenido, config, sitio, legalConfig });

  const urls = []; // [clave, idioma] listed in the sitemap
  const publicado = !!legalConfig.publicado;
  const paginas = [
    // url path ("/", "/es/pricing/") -> full HTML of the page
    [
      "home",
      (l) => ({
        titulo: sitio.tr(l, "meta.home.title"),
        descripcion: sitio.tr(l, "meta.home.desc"),
        cuerpo: sitio.home(l),
      }),
    ],
    [
      "pricing",
      (l) => ({
        titulo: sitio.tr(l, "meta.pricing.title"),
        descripcion: sitio.tr(l, "meta.pricing.desc"),
        cuerpo: sitio.precios(l),
      }),
    ],
    [
      "faq",
      (l) => ({
        titulo: sitio.tr(l, "meta.faq.title"),
        descripcion: sitio.tr(l, "meta.faq.desc"),
        cuerpo: sitio.faq(l),
      }),
    ],
    [
      "contact",
      (l) => ({
        titulo: sitio.tr(l, "meta.contact.title"),
        descripcion: sitio.tr(l, "meta.contact.desc"),
        cuerpo: experiencia.contacto(l),
      }),
    ],
  ];
  paginas.push(...experiencia.paginas);
  const html = new Map();
  for (const [clave, fn] of paginas)
    for (const l of IDIOMAS) {
      html.set(ruta(l, clave), sitio.armazon(l, clave, fn(l)));
      urls.push([clave, l]);
    }
  for (const clave of Object.keys(ARCHIVO_LEGAL)) {
    const doc = leerDocumento(raiz, ARCHIVO_LEGAL[clave], legalConfig);
    for (const l of IDIOMAS) {
      const titulo = sitio.tr(l, "legal." + clave + ".title");
      html.set(
        ruta(l, clave),
        sitio.armazon(l, clave, {
          titulo: titulo + " | Routero",
          descripcion: sitio.tr(l, "legal.meta.desc", { title: titulo }),
          cuerpo: sitio.legal(l, clave, doc, publicado),
          noindex: !publicado,
        })
      );
      if (publicado) urls.push([clave, l]);
    }
  }
  const noEncontrada = sitio.armazon("en", "home", {
    titulo: sitio.tr("en", "notfound.title"),
    descripcion: sitio.tr("en", "notfound.h"),
    cuerpo: sitio.noEncontrada("en"),
    noindex: true,
  });
  return (memo = {
    config,
    legalConfig,
    sitio,
    css,
    cssMin,
    cssArchivo,
    urls,
    publicado,
    html,
    noEncontrada,
    total: html.size + 1,
  });
}

/* Splits a full page (as armazon() writes it) into the pieces that src/pages/_document.tsx renders. */
function partir(pagina) {
  const m =
    /^<!doctype html>\n<html lang="([^"]*)">\n<head>\n([\s\S]*)<\/head>\n<body class="([^"]*)">\n([\s\S]*)<\/body>\n<\/html>\n$/.exec(
      pagina
    );
  if (!m) throw new Error("La página no tiene la estructura esperada (doctype/html/head/body)");
  return { lang: m[1], head: m[2], bodyClass: m[3], body: m[4] };
}

module.exports = { cargar, partir, IDIOMAS, SLUGS, ARCHIVO_LEGAL, ruta };
