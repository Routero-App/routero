// @ts-check
"use strict";
/* Páginas de la web de venta. Cada función devuelve el HTML del <main>; el armazón (cabecera, pie, <head>) está en armazon().
   Sin JavaScript en el navegador: la CSP prohíbe scripts y todo funciona con enlaces y <details>. */
const { esc } = require("./legal.js");

/**
 * @typedef {"en" | "es"} Idioma
 * @typedef {Record<string, string>} Diccionario Textos de la web: clave → texto (i18n/en.json, i18n/es.json).
 * @typedef {Record<string, string | number>} Variables Valores que reemplazan a los {marcadores} de un texto.
 * @typedef {Record<Idioma, string>} Bilingue Un texto en los dos idiomas.
 *
 * @typedef {object} ConfigVenta config.json (APP_URL, SITE_URL y BUY_URL se pueden pisar con variables de entorno al armar).
 * @property {string} APP_URL
 * @property {string} SITE_URL
 * @property {string} CREAR_CUENTA_PARAM
 * @property {string} BUY_URL
 * @property {string} SOPORTE
 * @property {boolean} pagosHabilitados
 *
 * @typedef {"esencial" | "distribucion" | "business"} IdPlan
 *
 * @typedef {object} Plan Un plan de datos/planes.json (generado del esquema de supabase/migrations).
 * @property {IdPlan} id
 * @property {string} nombre
 * @property {number} mensual_centavos
 * @property {number} anual_centavos
 * @property {number} usuarios
 * @property {string[]} modulos
 * @property {number} gracia_dias
 * @property {number} persona_extra_centavos
 * @property {number} asistencia_centavos
 * @property {boolean} soporte_prioritario
 *
 * @typedef {object} Planes datos/planes.json
 * @property {boolean} definitivo true = precios aprobados (sin aviso de propuesta)
 * @property {{ dias: number, plan: IdPlan, tarjeta: boolean }} prueba La prueba gratis
 * @property {Plan[]} planes
 *
 * @typedef {object} Registro Un registro publicado de contenido/ (validado en colecciones.js).
 * @property {string} slug
 * @property {Bilingue} title
 * @property {Bilingue} summary
 *
 * @typedef {Registro & { alt: Bilingue, image: Bilingue, width: number, height: number }} Demo Un registro de contenido/demos/.
 *
 * @typedef {object} Contenido Las colecciones que usan estas páginas (leerColecciones() de colecciones.js devuelve más).
 * @property {Registro[]} features
 * @property {Registro[]} questions
 * @property {Demo[]} demos
 *
 * @typedef {object} Contexto Lo que recibe crear() de generador.js.
 * @property {ConfigVenta} config
 * @property {Record<Idioma, Diccionario>} dic
 * @property {Planes} planes
 * @property {string} [cssHref]
 * @property {Contenido} contenido
 *
 * @typedef {object} Pagina Lo que armazon() envuelve con la cabecera, el pie y el <head>.
 * @property {string} titulo
 * @property {string} descripcion
 * @property {string} cuerpo HTML del <main>
 * @property {boolean} [noindex]
 *
 * @typedef {object} DocumentoLegal Lo que devuelve leerDocumento() de legal.js.
 * @property {Bilingue} titulo
 * @property {Bilingue} secciones HTML de cada idioma
 * @property {string} version
 * @property {string} vigencia
 * @property {boolean} sinFinalizar
 */

/** @type {Idioma[]} */
const IDIOMAS = ["en", "es"];
/**
 * Clave de página → ruta. experiencia.js añade aquí las rutas de las colecciones (registrarRutas).
 * @type {Record<string, string>}
 */
const SLUGS = {
  home: "",
  pricing: "pricing/",
  faq: "faq/",
  contact: "contact/",
  terms: "legal/terms/",
  privacy: "legal/privacy/",
  refunds: "legal/refunds/",
  cookies: "legal/cookies/",
};
const ARCHIVO_LEGAL = {
  terms: "terminos.md",
  privacy: "privacidad.md",
  refunds: "reembolsos.md",
  cookies: "cookies.md",
};
const ORDEN_MODULOS = [
  "inventario",
  "bloquearSinExistencias",
  "entregas",
  "cobros",
  "impuestos",
  "pedidoMinimo",
  "preciosCliente",
  "cotizaciones",
  "impresion",
  "fotos",
  "zonas",
  "camiones",
  "reportes",
  "importar",
];

/**
 * @param {Idioma} lang
 * @param {string} clave Clave de SLUGS
 * @returns {string} Ruta de la página, con barra final
 */
function ruta(lang, clave) {
  return (lang === "es" ? "/es/" : "/") + SLUGS[clave];
}

/** @param {Contexto} ctx */
function crear(ctx) {
  const { config, dic, planes, cssHref = "/css/sitio.css", contenido } = ctx;
  /**
   * Texto de la web en un idioma; falla si falta la clave.
   * @param {Idioma} lang
   * @param {string} k
   * @param {Variables} [vars]
   * @returns {string}
   */
  const tr = (lang, k, vars) => {
    let v = dic[lang][k];
    if (v === undefined) throw new Error("Falta la clave " + k + " en " + lang);
    Object.keys(vars || {}).forEach((n) => {
      v = v.split("{" + n + "}").join(/** @type {string} */ (/** @type {Variables} */ (vars)[n]));
    });
    return v;
  };
  /** @param {string} [extra] Parámetros de la dirección, sin "?" */
  const urlApp = (extra) => config.APP_URL.replace(/\/$/, "") + "/" + (extra ? "?" + extra : "");
  const urlAlta = () => urlApp(config.CREAR_CUENTA_PARAM);
  const urlCompra = () => (config.pagosHabilitados && config.BUY_URL ? config.BUY_URL : urlAlta());
  const urlBorrar = () => config.APP_URL.replace(/\/$/, "") + "/legal/eliminar-cuenta.html";
  const correo = () => '<a href="mailto:' + esc(config.SOPORTE) + '">' + esc(config.SOPORTE) + "</a>";
  /** @param {number} c Centavos */
  const dinero = (c) => "$" + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));

  /* ---------- armazón ---------- */
  /**
   * @param {Idioma} lang
   * @param {string} clave
   * @param {Pagina} p
   * @returns {string} La página completa
   */
  function armazon(lang, clave, p) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => tr(lang, k, v);
    const otro = lang === "en" ? "es" : "en";
    const canon = config.SITE_URL.replace(/\/$/, "") + ruta(lang, clave);
    /** @param {Idioma} l */
    const alt = (l) => config.SITE_URL.replace(/\/$/, "") + ruta(l, clave);
    const noindex = p.noindex ? '<meta name="robots" content="noindex">' : "";
    /** @param {string} k @param {string} texto */
    const nav = (k, texto) =>
      '<li><a href="' +
      ruta(lang, k) +
      '"' +
      (k === clave ? ' aria-current="page"' : "") +
      ">" +
      esc(texto) +
      "</a></li>";
    const og = config.SITE_URL.replace(/\/$/, "") + "/img/og.png";
    return (
      '<!doctype html>\n<html lang="' +
      lang +
      '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      "<title>" +
      esc(p.titulo) +
      "</title>\n" +
      '<meta name="description" content="' +
      esc(p.descripcion) +
      '">\n' +
      noindex +
      "\n" +
      '<link rel="canonical" href="' +
      canon +
      '">\n' +
      IDIOMAS.map((l) => '<link rel="alternate" hreflang="' + l + '" href="' + alt(l) + '">').join("\n") +
      '\n<link rel="alternate" hreflang="x-default" href="' +
      alt("en") +
      '">\n' +
      '<meta property="og:type" content="website">\n<meta property="og:site_name" content="Routero">\n' +
      '<meta property="og:title" content="' +
      esc(p.titulo) +
      '">\n<meta property="og:description" content="' +
      esc(p.descripcion) +
      '">\n' +
      '<meta property="og:url" content="' +
      canon +
      '">\n<meta property="og:locale" content="' +
      (lang === "es" ? "es_US" : "en_US") +
      '">\n<meta property="og:locale:alternate" content="' +
      (lang === "es" ? "en_US" : "es_US") +
      '">\n' +
      '<meta property="og:image" content="' +
      og +
      '">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' +
      '<meta property="og:image:alt" content="' +
      esc(t("site.tagline")) +
      '">\n<meta name="twitter:card" content="summary_large_image">\n' +
      '<meta name="theme-color" content="#174cdb">\n<meta name="referrer" content="no-referrer">\n' +
      '<link rel="icon" href="/img/routero.svg" type="image/svg+xml">\n<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">\n' +
      '<link rel="preload" href="/fonts/bricolage-grotesque-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>\n' +
      '<link rel="stylesheet" href="' +
      esc(cssHref) +
      '">\n</head>\n' +
      '<body class="pagina-' +
      clave +
      '">\n<!--email_off-->\n<a class="saltar" href="#contenido">' +
      esc(t("skip")) +
      "</a>\n" +
      '<header class="cabecera"><div class="cabecera__in">' +
      '<a class="marca" href="' +
      ruta(lang, "home") +
      '" aria-label="' +
      esc(t("nav.home")) +
      '"><img src="/img/routero.svg" alt="" width="36" height="36"><span class="marca__texto">Routero</span></a>' +
      '<nav class="menu" aria-label="' +
      esc(t("nav.label")) +
      '"><ul>' +
      nav("product", t("nav.product")) +
      nav("start", t("nav.start")) +
      nav("pricing", t("nav.pricing")) +
      nav("resources", t("nav.resources")) +
      "</ul></nav>" +
      '<div class="cabecera__acc"><a class="idioma" href="' +
      ruta(otro, clave) +
      '" hreflang="' +
      otro +
      '" lang="' +
      otro +
      '" aria-label="' +
      esc(t("lang.otherLabel")) +
      '">' +
      esc(t("lang.other")) +
      "</a>" +
      '<a class="enlace-entrar" href="' +
      urlApp() +
      '" data-cta="signin">' +
      esc(t("nav.signin")) +
      "</a>" +
      '<a class="boton boton--chico" href="' +
      urlAlta() +
      '" data-cta="trial">' +
      esc(t("nav.trial")) +
      "</a></div></div></header>\n" +
      '<main id="contenido">\n' +
      p.cuerpo +
      "\n</main>\n" +
      '<footer class="pie"><div class="pie__in">' +
      '<div class="pie__marca"><a class="marca marca--pie" href="' +
      ruta(lang, "home") +
      '"><img src="/img/routero.svg" alt="" width="32" height="32"><span class="marca__texto">Routero</span></a><p>' +
      esc(t("site.tagline")) +
      "</p></div>" +
      '<nav class="pie__col" aria-labelledby="pie-prod"><h2 id="pie-prod">' +
      esc(t("foot.product")) +
      '</h2><ul><li><a href="' +
      ruta(lang, "home") +
      '#funciones">' +
      esc(t("nav.features")) +
      '</a></li><li><a href="' +
      ruta(lang, "pricing") +
      '">' +
      esc(t("nav.pricing")) +
      '</a></li><li><a href="' +
      ruta(lang, "faq") +
      '">' +
      esc(t("nav.faq")) +
      '</a></li><li><a href="' +
      urlApp() +
      '" data-cta="signin">' +
      esc(t("nav.signin")) +
      "</a></li></ul></nav>" +
      '<nav class="pie__col" aria-labelledby="pie-emp"><h2 id="pie-emp">' +
      esc(t("foot.company")) +
      '</h2><ul><li><a href="' +
      ruta(lang, "solutions") +
      '">' +
      esc(t("nav.solutions")) +
      '</a></li><li><a href="' +
      ruta(lang, "resources") +
      '">' +
      esc(t("nav.resources")) +
      '</a></li><li><a href="' +
      ruta(lang, "demo") +
      '">' +
      esc(t("nav.demo")) +
      '</a></li><li><a href="' +
      ruta(lang, "contact") +
      '">' +
      esc(t("nav.contact")) +
      "</a></li><li>" +
      correo() +
      "</li></ul></nav>" +
      '<nav class="pie__col" aria-labelledby="pie-leg"><h2 id="pie-leg">' +
      esc(t("foot.legal")) +
      '</h2><ul><li><a href="' +
      ruta(lang, "terms") +
      '">' +
      esc(t("foot.terms")) +
      '</a></li><li><a href="' +
      ruta(lang, "privacy") +
      '">' +
      esc(t("foot.privacy")) +
      '</a></li><li><a href="' +
      ruta(lang, "refunds") +
      '">' +
      esc(t("foot.refunds")) +
      '</a></li><li><a href="' +
      ruta(lang, "cookies") +
      '">' +
      esc(t("foot.cookies")) +
      '</a></li><li><a href="' +
      urlBorrar() +
      '">' +
      esc(t("foot.delete")) +
      "</a></li></ul></nav>" +
      '<p class="pie__nota">' +
      esc(t("foot.operator")) +
      " " +
      esc(t("foot.nocookies")) +
      "</p></div></footer>\n<!--/email_off-->\n</body>\n</html>\n"
    );
  }

  /* ---------- piezas ---------- */
  /** @param {Idioma} lang */
  function recibo(lang) {
    /** @param {string} k */
    const t = (k) => esc(tr(lang, k));
    return (
      '<figure class="recibo-bloque"><div class="ranura" aria-hidden="true"></div>' +
      '<div class="recibo" role="img" aria-label="' +
      t("receipt.label") +
      '"><div class="recibo__papel" aria-hidden="true">' +
      '<p class="recibo__tienda">' +
      t("receipt.store") +
      '</p><p class="recibo__centro">' +
      t("receipt.title") +
      "<br>" +
      t("receipt.when") +
      "</p>" +
      '<hr class="recibo__linea"><p>' +
      t("receipt.customer") +
      "<br>" +
      t("receipt.address") +
      '</p><hr class="recibo__linea">' +
      '<p class="recibo__fila"><span>' +
      t("receipt.l1") +
      "</span><span>$110.88</span></p>" +
      '<p class="recibo__fila"><span>' +
      t("receipt.l2") +
      "</span><span>$205.92</span></p>" +
      '<p class="recibo__fila"><span>' +
      t("receipt.l3") +
      "</span><span>$65.94</span></p>" +
      '<hr class="recibo__linea"><p class="recibo__fila recibo__fila--total"><span>' +
      t("receipt.total") +
      "</span><span>$382.74</span></p>" +
      '<p class="recibo__fila"><span>' +
      t("receipt.paid") +
      "</span><span>$200.00</span></p>" +
      '<p class="recibo__fila"><span>' +
      t("receipt.due") +
      "</span><span>$182.74</span></p>" +
      '<hr class="recibo__linea"><svg class="recibo__firma" viewBox="0 0 220 56" width="220" height="56" focusable="false"><path d="M6 40c14-30 22-34 24-24s-14 30-2 28 18-24 26-26c6-1-4 22 6 22s14-16 22-18c6-1 0 14 8 14s20-16 30-16c8 0 0 12 10 12 12 0 24-8 36-10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<p class="recibo__centro">' +
      t("receipt.signed") +
      "<br>" +
      t("receipt.thanks") +
      "</p></div></div>" +
      '<figcaption class="recibo__pie">' +
      t("receipt.caption") +
      "</figcaption></figure>"
    );
  }

  /**
   * @param {Idioma} lang
   * @param {string} archivo "app-" + slug de un registro de contenido/demos/
   * @param {number} w
   * @param {number} h
   * @param {string} clave
   * @param {string} [clase]
   */
  function figura(lang, archivo, w, h, clave, clase) {
    const r = contenido.demos.find((d) => d.slug === archivo.replace(/^app-/, ""));
    if (!r) return "";
    return (
      '<figure class="captura ' +
      clase +
      '"><img src="' +
      esc(r.image[lang]) +
      '" width="' +
      r.width +
      '" height="' +
      r.height +
      '" loading="lazy" decoding="async" alt="' +
      esc(r.alt[lang]) +
      '"><figcaption>' +
      esc(r.title[lang]) +
      "</figcaption></figure>"
    );
  }

  /** @param {Idioma} lang */
  function bandaCTA(lang) {
    return (
      '<section class="banda" aria-labelledby="banda-h"><div class="envoltura banda__in"><div><h2 id="banda-h">' +
      esc(tr(lang, "cta.h")) +
      "</h2><p>" +
      esc(tr(lang, "cta.p")) +
      '</p></div><div class="acciones"><a class="boton" href="' +
      urlAlta() +
      '" data-cta="trial">' +
      esc(tr(lang, "hero.cta")) +
      '</a><a class="boton boton--claro" href="' +
      ruta(lang, "pricing") +
      '">' +
      esc(tr(lang, "cta.more")) +
      "</a></div></div></section>"
    );
  }

  /* ---------- páginas ---------- */
  /** @param {Idioma} lang */
  function oferta(lang) {
    /** @param {string} k */
    const t = (k) => esc(tr(lang, k));
    return (
      '<section class="seccion seccion--menta" aria-labelledby="oferta-h"><div class="envoltura"><div class="oferta">' +
      '<div class="oferta__precio"><p class="oferta__marca">' +
      t("offer.badge") +
      '</p><p class="oferta__monto">US$69</p><p class="oferta__periodo">' +
      t("offer.period") +
      '</p><p class="oferta__antes"><span class="visualmente-oculto">' +
      t("offer.wasSr") +
      " </span><s>US$198</s></p></div>" +
      '<div class="oferta__texto"><h2 id="oferta-h" class="titulo-seccion">' +
      t("offer.h") +
      '</h2><p class="oferta__lead">' +
      t("offer.p") +
      '</p><p class="oferta__cond">' +
      t("offer.terms") +
      '</p><p class="oferta__nota">' +
      t("offer.manual") +
      "</p>" +
      '<div class="acciones"><a class="boton" href="' +
      urlAlta() +
      '" data-cta="trial">' +
      t("offer.cta") +
      '</a><a class="oferta__enlace" href="' +
      ruta(lang, "refunds") +
      '">' +
      t("offer.link") +
      "</a></div></div></div></div></section>"
    );
  }

  /** @param {Idioma} lang */
  function home(lang) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => esc(tr(lang, k, v));
    const feats = contenido.features.filter((r) => ["pos", "del", "pay", "off"].includes(r.slug));
    const portada = contenido.demos.find((r) => r.slug === "pos");
    return (
      '<section class="heroe"><div class="envoltura heroe__in"><div class="heroe__texto"><h1><span class="heroe__l">' +
      t("hero.h1a") +
      '</span> <span class="heroe__l">' +
      t("hero.h1b") +
      "</span></h1>" +
      '<p class="heroe__sub">' +
      t("hero.sub") +
      '</p><div class="acciones"><a class="boton boton--grande" href="' +
      urlAlta() +
      '" data-cta="trial">' +
      t("hero.cta") +
      '</a><a class="boton boton--grande boton--fantasma" href="' +
      ruta(lang, "demo") +
      '">' +
      t("hero.how") +
      '</a></div><p class="heroe__nota">' +
      t("hero.note") +
      "</p></div>" +
      '<div class="heroe__visual">' +
      (portada
        ? '<div class="producto"><div class="producto__barra"><span class="producto__puntos" aria-hidden="true"><i></i><i></i><i></i></span><span>Routero / ' +
          t("nav.features") +
          '</span><span class="producto__estado">' +
          t("hero.offline") +
          '</span></div><img class="producto__pantalla" src="' +
          esc(portada.image[lang]) +
          '" width="' +
          portada.width +
          '" height="' +
          portada.height +
          '" fetchpriority="high" alt="' +
          esc(portada.alt[lang]) +
          '"></div>'
        : "") +
      '<div class="heroe__recibo">' +
      recibo(lang) +
      "</div></div></div></section>\n" +
      oferta(lang) +
      '<div class="capacidades"><ul class="envoltura capacidades__in">' +
      ["pos", "del", "pay", "off"]
        .map(
          (k) =>
            '<li><span class="capacidad__icono" aria-hidden="true">' +
            { pos: "&#9638;", del: "&#10003;", pay: "$", off: "&#8644;" }[k] +
            "</span>" +
            t("feat." + k + ".h") +
            "</li>"
        )
        .join("") +
      "</ul></div>\n" +
      '<section class="seccion seccion--tras-recibo" id="como" aria-labelledby="como-h"><div class="envoltura"><h2 id="como-h" class="titulo-seccion">' +
      t("how.h") +
      '</h2><ol class="pasos">' +
      [1, 2, 3]
        .map(
          (n) =>
            '<li class="paso"><span class="paso__n" aria-hidden="true">' +
            n +
            "</span><h3>" +
            t("how.s" + n + ".h") +
            "</h3><p>" +
            t("how.s" + n + ".p") +
            "</p></li>"
        )
        .join("") +
      "</ol></div></section>\n" +
      '<section class="seccion seccion--menta" id="funciones" aria-labelledby="fun-h"><div class="envoltura funciones"><div class="funciones__intro"><h2 id="fun-h" class="titulo-seccion">' +
      t("feat.h") +
      "</h2><p>" +
      t("feat.p") +
      '</p></div><dl class="lista-func">' +
      feats.map((r) => "<div><dt>" + esc(r.title[lang]) + "</dt><dd>" + esc(r.summary[lang]) + "</dd></div>").join("") +
      '</dl><p class="funciones__mas"><a href="' +
      ruta(lang, "product") +
      '">' +
      t("nav.allFeatures") +
      "</a></p></div></section>\n" +
      '<section class="seccion" aria-labelledby="cap-h"><div class="envoltura"><h2 id="cap-h" class="titulo-seccion">' +
      t("shots.h") +
      '</h2><p class="intro">' +
      t("shots.p") +
      '</p><div class="galeria">' +
      figura(lang, "app-pos", 1920, 1200, "pos", "captura--pos") +
      figura(lang, "app-driver", 780, 1560, "driver", "captura--movil") +
      figura(lang, "app-deliveries", 1920, 1200, "del", "captura--med") +
      figura(lang, "app-payments", 1920, 1200, "pay", "captura--med") +
      "</div></div></section>\n" +
      bandaCTA(lang)
    );
  }

  /** @param {Idioma} lang */
  function precios(lang) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => esc(tr(lang, k, v));
    const P = planes.planes;
    /** @type {Record<IdPlan, string>} */
    const nombreLargo = { esencial: "essential", distribucion: "distribution", business: "business" };
    const tarjetas = P.map((p) => {
      const destacado = p.id === "distribucion";
      const items = ["<li>" + t("price.upto", { n: p.usuarios }) + "</li>"];
      if (p.anual_centavos) items.push("<li>" + t("price.yearly", { amount: dinero(p.anual_centavos) }) + "</li>");
      if (p.persona_extra_centavos)
        items.push("<li>" + t("price.extra", { amount: dinero(p.persona_extra_centavos) }) + "</li>");
      if (p.asistencia_centavos)
        items.push("<li>" + t("price.setup", { amount: dinero(p.asistencia_centavos) }) + "</li>");
      items.push("<li>" + t("price.grace", { n: p.gracia_dias }) + "</li>");
      if (p.soporte_prioritario) items.push("<li>" + t("price.priority") + "</li>");
      return (
        '<li class="plan' +
        (destacado ? " plan--destacado" : "") +
        '"><h3 class="plan__nombre" id="plan-' +
        p.id +
        '">' +
        esc(p.nombre) +
        "</h3>" +
        (destacado ? '<p class="plan__marca">' + t("price.same") + "</p>" : "") +
        '<p class="plan__desc">' +
        t("price." + nombreLargo[p.id] + ".p") +
        '</p><p class="plan__precio"><span class="plan__monto">' +
        dinero(p.mensual_centavos) +
        '</span> <span class="plan__unidad">USD ' +
        t("price.month") +
        "</span></p>" +
        '<ul class="plan__lista">' +
        items.join("") +
        '</ul><a class="boton ' +
        (destacado ? "" : "boton--claro ") +
        'plan__cta" href="' +
        urlAlta() +
        '" data-cta="trial" aria-describedby="plan-' +
        p.id +
        '">' +
        t("price.cta") +
        "</a>" +
        (destacado
          ? '<div class="plan__oferta"><p><strong>' +
            t("offer.h") +
            "</strong><br>" +
            t("offer.badge") +
            '</p><a class="boton boton--claro" href="#oferta-h">' +
            t("offer.see") +
            "</a></div>"
          : "") +
        "</li>"
      );
    }).join("");
    const visible = '<span class="visualmente-oculto">';
    const si =
      '<svg class="marca-si" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      visible +
      t("price.cmp.yes") +
      "</span>";
    const no = '<span aria-hidden="true" class="marca-no">&ndash;</span>' + visible + t("price.cmp.no") + "</span>";
    const filas = ORDEN_MODULOS.filter((m) => P.some((p) => p.modulos.includes(m)))
      .map(
        (m) =>
          '<tr><th scope="row">' +
          t("mod." + m) +
          "</th>" +
          P.map((p) => "<td>" + (p.modulos.includes(m) ? si : no) + "</td>").join("") +
          "</tr>"
      )
      .join("");
    return (
      '<section class="seccion seccion--cabecera"><div class="envoltura"><h1 class="titulo-pagina">' +
      t("price.h") +
      '</h1><p class="intro">' +
      t("price.p") +
      "</p>" +
      (planes.definitivo
        ? ""
        : '<div class="aviso" role="note"><strong>' +
          t("price.notice.h") +
          ".</strong> " +
          t("price.notice.p") +
          "</div>") +
      '<ul class="planes">' +
      tarjetas +
      "</ul>" +
      '<p class="nota">' +
      t("price.tax") +
      "</p></div></section>\n" +
      oferta(lang) +
      '<section class="seccion seccion--menta" aria-labelledby="cmp-h"><div class="envoltura"><h2 id="cmp-h" class="titulo-seccion">' +
      t("price.cmp.h") +
      '</h2><div class="tabla-caja" tabindex="0" role="region" aria-labelledby="cmp-h"><table class="tabla"><caption class="visualmente-oculto">' +
      t("price.cmp.cap") +
      "</caption>" +
      '<thead><tr><th scope="col">' +
      t("price.cmp.feature") +
      "</th>" +
      P.map((p) => '<th scope="col">' + esc(p.nombre) + "</th>").join("") +
      "</tr></thead><tbody>" +
      '<tr><th scope="row">' +
      t("price.cmp.people") +
      "</th>" +
      P.map((p) => "<td>" + p.usuarios + "</td>").join("") +
      "</tr>" +
      filas +
      "</tbody></table></div></div></section>\n" +
      '<section class="seccion" aria-labelledby="buy-h"><div class="envoltura dos-col"><div><h2 id="buy-h" class="titulo-seccion">' +
      t("price.buy.h") +
      "</h2><p>" +
      t(config.pagosHabilitados ? "price.buy.p.online" : "price.buy.p") +
      '</p><p><a class="boton" href="' +
      urlCompra() +
      '" data-cta="buy">' +
      t("price.buy.cta") +
      '</a></p></div><div><h2 class="titulo-seccion">' +
      t("price.read.h") +
      "</h2><p>" +
      t("price.read.p") +
      "</p></div></div></section>\n" +
      bandaCTA(lang)
    );
  }

  /** @param {Idioma} lang */
  function faq(lang) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => esc(tr(lang, k, v));
    /** @param {string} clave @param {string} texto */
    const enlace = (clave, texto) => '<a href="' + ruta(lang, clave) + '">' + esc(texto) + "</a>";
    /** @param {string} k Slug de un registro de contenido/questions/ */
    const respuesta = (k) => {
      // Con el cobro en línea encendido, la respuesta de pago sale del diccionario (faq.pay.online); apagado, del registro de contenido.
      let a = esc(
        k === "pay" && config.pagosHabilitados
          ? tr(lang, "faq.pay.online")
          : /** @type {Registro} */ (contenido.questions.find((r) => r.slug === k)).summary[lang]
      );
      a = a
        .replace(
          "{privacy}",
          enlace("privacy", tr(lang, lang === "en" ? "legal.privacy.title" : "legal.privacy.title"))
        )
        .replace("{cookies}", enlace("cookies", tr(lang, "legal.cookies.title")))
        .replace("{refunds}", enlace("refunds", tr(lang, "legal.refunds.title")));
      return a;
    };
    const claves = contenido.questions.map((r) => r.slug);
    return (
      '<section class="seccion seccion--cabecera"><div class="envoltura envoltura--estrecha"><h1 class="titulo-pagina">' +
      t("faq.h") +
      '</h1><p class="intro">' +
      esc(tr(lang, "faq.p", { support: "\u0000" })).replace("\u0000", correo()) +
      '</p><div class="preguntas">' +
      claves
        .map(
          (k) =>
            '<details class="pregunta"><summary>' +
            esc(/** @type {Registro} */ (contenido.questions.find((r) => r.slug === k)).title[lang]) +
            "</summary><p>" +
            respuesta(k) +
            "</p></details>"
        )
        .join("") +
      "</div></div></section>\n" +
      bandaCTA(lang)
    );
  }

  /** @param {Idioma} lang */
  function contacto(lang) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => esc(tr(lang, k, v));
    const asunto = encodeURIComponent(tr(lang, "contact.subject"));
    const enl = '<a href="mailto:' + esc(config.SOPORTE) + "?subject=" + asunto + '">' + esc(config.SOPORTE) + "</a>";
    return (
      '<section class="seccion seccion--cabecera"><div class="envoltura envoltura--estrecha"><h1 class="titulo-pagina">' +
      t("contact.h") +
      '</h1><p class="intro">' +
      t("contact.p") +
      "</p>" +
      '<p class="correo-grande">' +
      enl +
      '</p><h2 class="subtitulo">' +
      t("contact.help.h") +
      "</h2><p>" +
      t("contact.help.p") +
      '</p><h2 class="subtitulo">' +
      t("contact.who.h") +
      "</h2><p>" +
      t("contact.who.p") +
      "</p>" +
      '<h2 class="subtitulo">' +
      t("contact.delete.h") +
      "</h2><p>" +
      esc(tr(lang, "contact.delete.p", { link: "\u0000" })).replace(
        "\u0000",
        '<a href="' + urlBorrar() + '">' + t("contact.delete.link") + "</a>"
      ) +
      "</p></div></section>\n"
    );
  }

  /**
   * @param {Idioma} lang
   * @param {string} clave
   * @param {DocumentoLegal} doc
   * @param {boolean} publicado
   */
  function legal(lang, clave, doc, publicado) {
    /** @param {string} k @param {Variables} [v] */
    const t = (k, v) => esc(tr(lang, k, v));
    const otro = lang === "en" ? "es" : "en";
    const pend = tr(lang, "legal.pending");
    const cuerpo = doc.secciones[lang].replace(/\[PENDIENTE: [^\]]*\]/g, esc(pend));
    return (
      '<article class="seccion seccion--cabecera"><div class="envoltura envoltura--legal"><h1 class="titulo-pagina">' +
      esc(doc.titulo[lang]) +
      "</h1>" +
      '<p class="meta-legal">' +
      t("legal.version") +
      ": " +
      esc(doc.version) +
      ". " +
      t("legal.effective") +
      ": " +
      (doc.vigencia ? esc(doc.vigencia) : t("legal.pending")) +
      ".</p>" +
      (publicado
        ? ""
        : '<div class="aviso" role="note"><strong>' +
          t("legal.draft.h") +
          ".</strong> " +
          t("legal.draft.p") +
          "</div>") +
      '<p><a href="' +
      ruta(otro, clave) +
      '" lang="' +
      otro +
      '" hreflang="' +
      otro +
      '">' +
      t("legal.other") +
      '</a></p><div class="legal">' +
      cuerpo +
      "</div></div></article>\n"
    );
  }

  /** @param {Idioma} lang */
  function noEncontrada(lang) {
    /** @param {string} k */
    const t = (k) => esc(tr(lang, k));
    return (
      '<section class="seccion seccion--cabecera"><div class="envoltura envoltura--estrecha"><h1 class="titulo-pagina">' +
      t("notfound.h") +
      "</h1><p>" +
      t("notfound.p") +
      '</p><p><a class="boton" href="' +
      ruta(lang, "home") +
      '">' +
      t("notfound.home") +
      '</a> <a class="boton boton--claro" href="' +
      ruta(lang, "pricing") +
      '">' +
      t("nav.pricing") +
      "</a></p></div></section>\n"
    );
  }

  return {
    armazon,
    home,
    precios,
    faq,
    contacto,
    legal,
    noEncontrada,
    ruta: /** @param {Idioma} l @param {string} c */ (l, c) => ruta(l, c),
    tr,
  };
}

module.exports = { crear, IDIOMAS, SLUGS, ARCHIVO_LEGAL, ruta };
