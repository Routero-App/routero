"use strict";
const { esc } = require("./legal.js");
const FIJAS = {
  product: "product/",
  start: "get-started/",
  solutions: "solutions/",
  resources: "resources/",
  demo: "demo/",
};
function registrarRutas(slugs, contenido) {
  Object.assign(slugs, FIJAS);
  for (const [tipo, prefijo] of [
    ["guides", "guide"],
    ["solutions", "solution"],
  ])
    for (const r of contenido[tipo])
      slugs[prefijo + "-" + r.slug] = (tipo === "guides" ? "resources/" : "solutions/") + r.slug + "/";
}
function crearExperiencia({ contenido, config, sitio, legalConfig }) {
  const pair = (l, en, es) => (l === "es" ? es : en);
  const ruta = (l, k) => sitio.ruta(l, k);
  const alta = config.APP_URL.replace(/\/$/, "") + "/?" + config.CREAR_CUENTA_PARAM;
  const texto = (r, k, l) => esc(r[k][l]);
  const boton = (l, cls = "") =>
    '<a class="boton ' +
    cls +
    '" data-cta="trial" href="' +
    esc(alta) +
    '">' +
    pair(l, "Start free trial", "Prueba gratis") +
    "</a>";
  const titulo = (l, h, p) =>
    '<section class="seccion seccion--cabecera"><div class="envoltura"><h1 class="titulo-pagina">' +
    esc(h) +
    '</h1><p class="intro">' +
    esc(p) +
    "</p></div></section>";
  const card = (l, r, key) =>
    '<article class="contenido-card"><h3><a href="' +
    ruta(l, key) +
    '">' +
    texto(r, "title", l) +
    "</a></h3><p>" +
    texto(r, "summary", l) +
    '</p><span class="contenido-card__accion" aria-hidden="true">' +
    pair(l, "Read more", "Leer más") +
    "</span></article>";
  const cierre = (l) =>
    '<section class="banda"><div class="envoltura banda__in"><div><h2>' +
    pair(l, "Try your next route with Routero", "Prueba tu próxima ruta con Routero") +
    "</h2><p>" +
    pair(
      l,
      "7 days free. No card needed. Start with sample data if you prefer.",
      "7 días gratis. Sin tarjeta. Puedes empezar con datos de ejemplo."
    ) +
    '</p></div><div class="acciones">' +
    boton(l) +
    '<a class="boton boton--claro" href="' +
    ruta(l, "start") +
    '">' +
    pair(l, "See the setup steps", "Ver cómo empezar") +
    "</a></div></div></section>";
  function formulario(l, tipo) {
    if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(config.SOPORTE))
      throw new Error("Correo de soporte inválido");
    const labels = {
      contact: pair(l, "Contact the Routero team", "Contacta al equipo de Routero"),
      demo: pair(l, "Request a demo", "Solicita una demo"),
      support: pair(l, "Private support request", "Solicitud privada de soporte"),
    };
    const sujeto = "Routero: " + labels[tipo];
    const input = (name, type, label, extra = "") =>
      '<div class="campo"><label for="' +
      tipo +
      "-" +
      name +
      '">' +
      esc(label) +
      '</label><input id="' +
      tipo +
      "-" +
      name +
      '" name="' +
      name +
      '" type="' +
      type +
      '" ' +
      extra +
      "></div>";
    return (
      '<section class="formulario-caja" id="' +
      tipo +
      '" aria-labelledby="' +
      tipo +
      '-h"><h2 id="' +
      tipo +
      '-h">' +
      labels[tipo] +
      '</h2><p class="formulario-explica" id="' +
      tipo +
      '-explica">' +
      pair(
        l,
        "This opens a draft in your email app addressed to " +
          config.SOPORTE +
          ". Review it and press Send there. Nothing is sent automatically or published on this website.",
        "Se abrirá un borrador en tu aplicación de correo dirigido a " +
          config.SOPORTE +
          ". Revísalo y pulsa Enviar allí. Nada se envía automáticamente ni se publica en este sitio."
      ) +
      "</p>" +
      '<form action="mailto:' +
      esc(config.SOPORTE) +
      "?subject=" +
      encodeURIComponent(sujeto) +
      '" method="post" enctype="text/plain" accept-charset="UTF-8" aria-describedby="' +
      tipo +
      "-explica " +
      tipo +
      '-privado">' +
      input(
        "email",
        "email",
        pair(l, "Your email (required)", "Tu correo (obligatorio)"),
        'required autocomplete="email" maxlength="254"'
      ) +
      input(
        "name",
        "text",
        pair(l, "Name or company (optional)", "Nombre o empresa (opcional)"),
        'autocomplete="organization" maxlength="120"'
      ) +
      '<div class="campo"><label for="' +
      tipo +
      '-message">' +
      pair(
        l,
        tipo === "demo" ? "What would you like to see? (required)" : "How can we help? (required)",
        tipo === "demo" ? "¿Qué te gustaría ver? (obligatorio)" : "¿Cómo podemos ayudarte? (obligatorio)"
      ) +
      '</label><textarea id="' +
      tipo +
      '-message" name="message" rows="5" required minlength="5" maxlength="2000" aria-describedby="' +
      tipo +
      '-privado"></textarea></div>' +
      '<p class="nota-privada" id="' +
      tipo +
      '-privado">' +
      pair(
        l,
        "Please do not include passwords, payment-card details, customer lists or sensitive business records. Only share the information needed to answer your question.",
        "No incluyas contraseñas, tarjetas, listas de clientes ni documentos comerciales sensibles. Comparte solo lo necesario para responder tu pregunta."
      ) +
      "</p>" +
      (!legalConfig.publicado
        ? '<p class="nota">' +
          pair(
            l,
            "The legal documents are currently labeled as drafts. These acknowledgements apply only to this email request; they do not start a subscription or authorize a payment.",
            "Los documentos legales están identificados como borradores. Estas confirmaciones solo corresponden a esta solicitud por correo; no inician una suscripción ni autorizan pagos."
          ) +
          "</p>"
        : "") +
      '<div class="consentimiento"><input id="' +
      tipo +
      '-terms" name="terms_read" type="checkbox" required value="yes"><label for="' +
      tipo +
      '-terms">' +
      pair(l, "I have read the ", "He leído los ") +
      '<a href="' +
      ruta(l, "terms") +
      '">' +
      pair(l, "terms of service", "términos de servicio") +
      "</a>.</label></div>" +
      '<div class="consentimiento"><input id="' +
      tipo +
      '-privacy" name="privacy_permission" type="checkbox" required value="reply-to-this-request"><label for="' +
      tipo +
      '-privacy">' +
      pair(
        l,
        "I agree to Routero using my email and message to reply to this request, as described in the ",
        "Autorizo a Routero a usar mi correo y mensaje para responder esta solicitud, como se explica en la "
      ) +
      '<a href="' +
      ruta(l, "privacy") +
      '">' +
      pair(l, "privacy policy", "política de privacidad") +
      "</a>.</label></div>" +
      '<input type="hidden" name="request_type" value="' +
      tipo +
      '"><input type="hidden" name="language" value="' +
      l +
      '"><input type="hidden" name="document_version" value="' +
      esc(legalConfig.version) +
      '"><input type="hidden" name="document_status" value="' +
      (legalConfig.publicado ? "published" : "draft") +
      '">' +
      '<input type="hidden" name="source" value="' +
      esc(config.SITE_URL.replace(/\/$/, "") + ruta(l, tipo === "demo" ? "demo" : "contact") + "#" + tipo) +
      '">' +
      '<button class="boton" type="submit">' +
      pair(l, "Open email draft", "Abrir borrador de correo") +
      '</button></form><p class="nota">' +
      pair(
        l,
        "No email app configured? Write directly to ",
        "¿No tienes una aplicación de correo configurada? Escribe directamente a "
      ) +
      '<a href="mailto:' +
      esc(config.SOPORTE) +
      "?subject=" +
      encodeURIComponent(sujeto) +
      '">' +
      esc(config.SOPORTE) +
      "</a>.</p></section>"
    );
  }
  function producto(l) {
    const groups = [
      ["sales", pair(l, "Sell with the right information", "Vende con la información correcta")],
      ["delivery", pair(l, "Keep the route moving", "Mantén la ruta en marcha")],
      ["management", pair(l, "Stay in control from the office", "Mantén el control desde la oficina")],
    ];
    return (
      titulo(
        l,
        pair(l, "One workflow. From order to payment.", "Un mismo proceso. Del pedido al cobro."),
        pair(
          l,
          "Your catalog, customers, deliveries and balances stay connected. Choose the modules your team needs.",
          "Conecta catálogo, clientes, entregas y saldos. Elige los módulos que necesita tu equipo."
        )
      ) +
      groups
        .map(
          ([g, h], i) =>
            '<section class="seccion ' +
            (i % 2 ? "seccion--menta" : "") +
            '"><div class="envoltura"><h2 class="titulo-seccion">' +
            h +
            '</h2><dl class="modulos-grid">' +
            contenido.features
              .filter((r) => r.group === g)
              .map(
                (r) =>
                  '<div id="feature-' +
                  r.slug +
                  '"><dt>' +
                  texto(r, "title", l) +
                  "</dt><dd>" +
                  texto(r, "summary", l) +
                  "</dd></div>"
              )
              .join("") +
            "</dl></div></section>"
        )
        .join("") +
      cierre(l)
    );
  }
  function inicioRapido(l) {
    const r = contenido.guides.find((g) => g.slug === "first-sale") || {
      steps: [1, 2, 3].map((n) => ({
        title: { en: sitio.tr("en", "how.s" + n + ".h"), es: sitio.tr("es", "how.s" + n + ".h") },
        body: { en: sitio.tr("en", "how.s" + n + ".p"), es: sitio.tr("es", "how.s" + n + ".p") },
      })),
    };
    return (
      titulo(
        l,
        pair(l, "Start small. Get your first sale right.", "Empieza con lo básico. Prepara tu primera venta."),
        pair(
          l,
          "Use your phone, tablet or computer. You can practice with sample data before bringing in your own customers.",
          "Usa teléfono, tablet o computadora. Puedes practicar con datos de ejemplo antes de cargar tus clientes."
        )
      ) +
      '<section class="seccion seccion--menta"><div class="envoltura preparacion"><div><h2 class="titulo-seccion">' +
      pair(l, "What to have ready", "Qué necesitas tener a mano") +
      '</h2><ul class="checklist"><li>' +
      pair(l, "An email address for your account", "Un correo para crear tu cuenta") +
      "</li><li>" +
      pair(l, "Internet for the first sign-in and sync", "Internet para el primer inicio y la sincronización") +
      "</li><li>" +
      pair(l, "A few products and customers, or the sample data", "Unos productos y clientes, o los datos de ejemplo") +
      "</li><li>" +
      pair(l, "A printer only if you need paper receipts", "Impresora solo si necesitas recibos en papel") +
      '</li></ul></div><div class="preparacion__cta"><p>' +
      pair(
        l,
        "7 days free with Distribution features. No card needed. No automatic charge when the trial ends.",
        "7 días gratis con las funciones de Distribution. Sin tarjeta ni cobro automático al terminar."
      ) +
      "</p>" +
      boton(l) +
      "</div></div></section>" +
      '<section class="seccion"><div class="envoltura"><h2 class="titulo-seccion">' +
      pair(l, "What happens after you sign up", "Qué pasa después de crear tu cuenta") +
      '</h2><ol class="pasos">' +
      r.steps
        .map(
          (s, i) =>
            '<li class="paso"><span class="paso__n" aria-hidden="true">' +
            (i + 1) +
            "</span><h3>" +
            texto(s, "title", l) +
            "</h3><p>" +
            texto(s, "body", l) +
            "</p></li>"
        )
        .join("") +
      '</ol><div class="siguientes-pasos">' +
      contenido.guides
        .filter((g) => g.slug !== "first-sale")
        .map((g) => '<a href="' + ruta(l, "guide-" + g.slug) + '">' + texto(g, "title", l) + "</a>")
        .join("") +
      "</div></div></section>" +
      cierre(l)
    );
  }
  function soluciones(l) {
    return (
      titulo(
        l,
        pair(l, "Built around the way distributors work", "Pensado para el trabajo de una distribuidora"),
        pair(
          l,
          "Start with a workflow that fits your products, customers and team. Your company keeps its own catalog, branding and access.",
          "Parte de un proceso que encaje con tus productos, clientes y equipo. Tu empresa conserva su catálogo, marca y accesos."
        )
      ) +
      '<section class="seccion seccion--menta"><div class="envoltura tarjetas-grid">' +
      contenido.solutions.map((r) => card(l, r, "solution-" + r.slug)).join("") +
      "</div></section>" +
      cierre(l)
    );
  }
  function recursos(l) {
    return (
      titulo(
        l,
        pair(l, "Practical help for your next working day", "Ayuda práctica para tu próximo día de trabajo"),
        pair(
          l,
          "Short guides to set up your company, prepare a route and help the team get started.",
          "Guías breves para configurar la empresa, preparar una ruta y poner al equipo en marcha."
        )
      ) +
      '<section class="seccion seccion--menta"><div class="envoltura"><h2 class="titulo-seccion">' +
      pair(l, "Getting started guides", "Guías para empezar") +
      '</h2><div class="tarjetas-grid tarjetas-grid--dos">' +
      contenido.guides.map((r) => card(l, r, "guide-" + r.slug)).join("") +
      "</div></div></section>" +
      (contenido.announcements.length
        ? '<section class="seccion"><div class="envoltura"><h2 class="titulo-seccion">' +
          pair(l, "Updates", "Novedades") +
          '</h2><div class="tarjetas-grid">' +
          contenido.announcements
            .map(
              (r) =>
                '<article class="contenido-card"><h3>' +
                texto(r, "title", l) +
                "</h3><p>" +
                texto(r, "summary", l) +
                "</p></article>"
            )
            .join("") +
          "</div></div></section>"
        : "") +
      '<section class="seccion"><div class="envoltura ayuda-enlaces"><div><h2>' +
      pair(l, "Looking for a quick answer?", "¿Buscas una respuesta rápida?") +
      '</h2><p><a href="' +
      ruta(l, "faq") +
      '">' +
      pair(l, "Read frequently asked questions", "Consulta las preguntas frecuentes") +
      "</a></p></div><div><h2>" +
      pair(l, "Need help with your account?", "¿Necesitas ayuda con tu cuenta?") +
      '</h2><p><a href="' +
      ruta(l, "contact") +
      '#support">' +
      pair(l, "Write a private support request", "Escribe una solicitud privada de soporte") +
      "</a></p></div></div></section>"
    );
  }
  function demostracion(l) {
    return (
      titulo(
        l,
        pair(l, "See the work, before you sign up", "Mira cómo funciona antes de empezar"),
        pair(
          l,
          "Real screens from Routero with made-up sample data. These are screenshots, not a live company or a video.",
          "Pantallas reales de Routero con datos de ejemplo inventados. Son capturas, no una empresa en vivo ni un video."
        )
      ) +
      '<section class="seccion seccion--menta"><div class="envoltura"><h2 class="titulo-seccion">' +
      pair(l, "From the sale to the delivery", "De la venta a la entrega") +
      '</h2><div class="demo-grid">' +
      contenido.demos
        .map(
          (r) =>
            '<figure class="demo-pantalla demo-pantalla--' +
            r.slug +
            '"><img src="' +
            esc(r.image[l]) +
            '" alt="' +
            texto(r, "alt", l) +
            '" width="' +
            r.width +
            '" height="' +
            r.height +
            '" loading="lazy"><figcaption>' +
            texto(r, "title", l) +
            "</figcaption></figure>"
        )
        .join("") +
      "</div></div></section>" +
      '<section class="seccion"><div class="envoltura envoltura--estrecha">' +
      formulario(l, "demo") +
      "</div></section>" +
      cierre(l)
    );
  }
  function detalle(l, r, tipo) {
    return (
      titulo(l, r.title[l], r.summary[l]) +
      '<article class="seccion articulo-guia"><div class="envoltura envoltura--legal"><p class="volver"><a href="' +
      ruta(l, tipo === "guides" ? "resources" : "solutions") +
      '">' +
      pair(
        l,
        "All " + (tipo === "guides" ? "guides" : "solutions"),
        tipo === "guides" ? "Todas las guías" : "Todas las soluciones"
      ) +
      "</a></p>" +
      r.steps
        .map((s) => "<section><h2>" + texto(s, "title", l) + "</h2><p>" + texto(s, "body", l) + "</p></section>")
        .join("") +
      "</div></article>" +
      cierre(l)
    );
  }
  function contacto(l) {
    return (
      titulo(
        l,
        pair(l, "Let's talk about your next route", "Hablemos de tu próxima ruta"),
        pair(
          l,
          "Questions about the product, a demo or your account? Tell us what you need. We reply by email.",
          "¿Tienes preguntas del producto, una demo o tu cuenta? Cuéntanos qué necesitas. Respondemos por correo."
        )
      ) +
      '<section class="seccion seccion--menta"><div class="envoltura contacto-grid"><div>' +
      formulario(l, "contact") +
      '</div><aside class="contacto-ayuda"><h2>' +
      pair(l, "Want to see Routero first?", "¿Quieres conocer Routero primero?") +
      '</h2><p><a href="' +
      ruta(l, "demo") +
      '">' +
      pair(l, "See the screens and request a demo", "Mira las pantallas y solicita una demo") +
      "</a></p><h2>" +
      pair(l, "Who operates Routero", "Quién opera Routero") +
      "</h2><p>" +
      pair(
        l,
        "Routero is operated by Matias Velasquez in New Jersey, United States.",
        "Routero lo opera Matias Velasquez en Nueva Jersey, Estados Unidos."
      ) +
      '</p><p><a href="' +
      config.APP_URL.replace(/\/$/, "") +
      '/legal/eliminar-cuenta.html">' +
      pair(l, "Delete an account", "Eliminar una cuenta") +
      "</a></p></aside></div></section>" +
      '<section class="seccion"><div class="envoltura envoltura--estrecha">' +
      formulario(l, "support") +
      "</div></section>"
    );
  }
  const paginas = [
    [
      "product",
      producto,
      "Product",
      "Producto",
      "Sales, deliveries, payments and team permissions in one workflow.",
      "Ventas, entregas, cobros y permisos del equipo en un mismo proceso.",
    ],
    [
      "start",
      inicioRapido,
      "Get started",
      "Cómo empezar",
      "What to prepare and what happens after you create your Routero account.",
      "Qué preparar y qué pasa después de crear tu cuenta de Routero.",
    ],
    [
      "solutions",
      soluciones,
      "Solutions for distributors",
      "Soluciones para distribuidoras",
      "Explore Routero workflows for food, beverages, supplies and small distribution teams.",
      "Conoce procesos de Routero para alimentos, bebidas, suministros y equipos de distribución.",
    ],
    [
      "resources",
      recursos,
      "Resources and setup guides",
      "Recursos y guías",
      "Practical guides for your first sale, routes, receipts and team access.",
      "Guías prácticas de primera venta, rutas, recibos y accesos del equipo.",
    ],
    [
      "demo",
      demostracion,
      "Demo and product screens",
      "Demo y pantallas del producto",
      "See real Routero screens with sample data and request a demo by email.",
      "Mira pantallas reales de Routero con datos de ejemplo y solicita una demo por correo.",
    ],
  ].map(([k, fn, en, es, de, ds]) => [
    k,
    (l) => ({ titulo: pair(l, en, es) + " | Routero", descripcion: pair(l, de, ds), cuerpo: fn(l) }),
  ]);
  for (const [tipo, prefijo] of [
    ["guides", "guide"],
    ["solutions", "solution"],
  ])
    for (const r of contenido[tipo])
      paginas.push([
        prefijo + "-" + r.slug,
        (l) => ({ titulo: r.seo[l].title, descripcion: r.seo[l].description, cuerpo: detalle(l, r, tipo) }),
      ]);
  return { paginas, contacto };
}
module.exports = { registrarRutas, crearExperiencia };
