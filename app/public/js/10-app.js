/* =====================================================================
   10-app.js — Armazón de la interfaz (LP.ui)
   - Navegación por hash: #/pantalla/arg1/arg2?clave=valor
   - Modales propios (nada de alert/confirm/prompt nativos)
   - Avisos tipo "toast" con botón Deshacer
   - Barra lateral / barra inferior y encabezado de cada pantalla
   Cada pantalla se registra en LP.pantallas.nombre = { menu, render(contenedor, args, query) }
   ===================================================================== */
var LP = (window.LP = window.LP || {});
LP.pantallas = LP.pantallas || {};

LP.ui = (function () {
  "use strict";
  var U = LP.util;

  /* ---------------- Íconos SVG simples (trazo) ---------------- */
  function svg(path, tam) {
    return (
      '<svg class="ic" width="' +
      (tam || 20) +
      '" height="' +
      (tam || 20) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      path +
      "</svg>"
    );
  }
  var IC = {
    inicio: svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
    pos: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/>'),
    ventas: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
    clientes: svg(
      '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c1.8.8 3 2.6 3.5 5.2"/>'
    ),
    catalogo: svg(
      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'
    ),
    inventario: svg('<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>'),
    entregas: svg(
      '<path d="M1 6h13v10H1zM14 10h4l3 3v3h-7"/><circle cx="5" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>'
    ),
    pagos: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>'),
    config: svg(
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'
    ),
    mas: svg('<path d="M12 5v14M5 12h14"/>'),
    menos: svg('<path d="M5 12h14"/>'),
    basura: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
    lapiz: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    imprimir: svg('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>'),
    telefono: svg('<path d="M5 3h4l2 5-2.5 1.5a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z"/>'),
    mapa: svg(
      '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0112 2.5a7 7 0 017 7C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'
    ),
    mensaje: svg('<path d="M4 4h16v12H8l-4 4z"/>'),
    buscar: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    cerrar: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    check: svg('<path d="M4 12l5 5L20 6"/>'),
    alerta: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
    arriba: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    abajo: svg('<path d="M12 5v14M5 12l7 7 7-7"/>'),
    firma: svg('<path d="M3 17c3-6 5-9 7-9s-1 9 2 9 3-5 5-5 1 4 4 4"/><path d="M3 21h18"/>'),
    menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    atras: svg('<path d="M15 5l-7 7 7 7"/>'),
    camion: svg(
      '<path d="M1 6h13v10H1zM14 10h4l3 3v3h-7"/><circle cx="5" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>'
    ),
    descargar: svg('<path d="M12 3v12M6 11l6 6 6-6M4 21h16"/>'),
    subir: svg('<path d="M12 21V9M6 13l6-6 6 6M4 3h16"/>'),
    persona: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  };

  /* ---------------- Menú ---------------- */
  var MENU = LP.i18n.vivo(function () {
    return [
      ["inicio", LP.t("app.1"), "inicio"],
      ["pos", LP.t("app.2"), "pos"],
      ["ventas", LP.t("perm.h"), "ventas"],
      ["clientes", LP.t("pers.2"), "clientes", "cliente"],
      ["catalogo", LP.t("perm.e"), "catalogo"],
      ["inventario", LP.t("sy.12"), "inventario"],
      ["entregas", LP.t("perm.n"), "entregas"],
      ["pagos", LP.t("app.3"), "pagos"],
      ["config", LP.t("perm.s"), "config"],
    ];
  });
  var INFERIOR = LP.i18n.vivo(function () {
    return [
      ["inicio", LP.t("app.1")],
      ["pos", LP.t("app.4")],
      ["ventas", LP.t("perm.h")],
      ["clientes", LP.t("pers.2"), "cliente"],
    ];
  });
  // 4.º dato del menú (3.º en el inferior): concepto del vocabulario; si lo trae se usa el nombre que la empresa eligió.

  function pintarMenu(actual) {
    var nav = document.getElementById("nav-lateral"),
      P = LP.permisos;
    nav.innerHTML = MENU.filter(function (m) {
      return P.puede("ver:" + m[0]);
    })
      .map(function (m) {
        return (
          '<a href="#/' +
          m[0] +
          '" class="nav-item' +
          (m[0] === actual ? " activo" : "") +
          '"' +
          (m[0] === actual ? ' aria-current="page"' : "") +
          ">" +
          IC[m[2]] +
          "<span>" +
          esc(m[3] ? LP.voc(m[3], { plural: true, mayus: true }) : m[1]) +
          "</span></a>"
        );
      })
      .join("");
    var inf = document.getElementById("barra-inferior");
    var enInferior = INFERIOR.some(function (x) {
      return x[0] === actual;
    });
    inf.innerHTML =
      INFERIOR.filter(function (m) {
        return P.puede("ver:" + m[0]);
      })
        .map(function (m) {
          return (
            '<a href="#/' +
            m[0] +
            '" class="inf-item' +
            (m[0] === actual ? " activo" : "") +
            '">' +
            IC[m[0]] +
            "<span>" +
            esc(m[2] ? LP.voc(m[2], { plural: true, mayus: true }) : m[1]) +
            "</span></a>"
          );
        })
        .join("") +
      '<button type="button" class="inf-item' +
      (enInferior ? "" : " activo") +
      '" id="btn-mas-menu">' +
      IC.menu +
      "<span>" +
      LP.t("app.5") +
      "</span></button>";
    document.getElementById("btn-mas-menu").onclick = function (ev) {
      abrirCajon(ev.currentTarget);
    };
    sincronizarCajon();
    var cfg = LP.datos.config();
    var ses = P.actual();
    var vendBtn = document.getElementById("vendedor-actual");
    if (vendBtn) {
      var nombreV = ses ? ses.nombre : cfg.vendedorActual || LP.t("app.7") + " " + LP.voc("vendedor");
      var subV = ses ? ses.empresa + " · " + P.perfil().nombre : LP.voc("vendedor", { mayus: true });
      // The accessible name starts with the visible text (name, then subtitle) so it satisfies WCAG 2.5.3 (label in name).
      var etiquetaV = nombreV + " " + subV + " " + LP.t(ses ? "app.6" : "app.8");
      vendBtn.textContent = "";
      vendBtn.setAttribute("title", etiquetaV);
      vendBtn.setAttribute("aria-label", etiquetaV);
      var av = document.createElement("span");
      av.className = "vend-avatar";
      av.setAttribute("aria-hidden", "true");
      // Decorative initial drawn by CSS (attr()) so it is not part of the button's text: the visible label stays inside the accessible name.
      av.setAttribute("data-inicial", (nombreV || "R").trim().charAt(0).toUpperCase());
      var info = document.createElement("span");
      info.className = "vend-info";
      var spN = document.createElement("span");
      spN.className = "vend-nombre";
      spN.textContent = nombreV + " "; // trailing space (collapsed on screen) keeps "name subtitle" separated in the button text, so the accessible name can contain it
      var spS = document.createElement("span");
      spS.className = "vend-sub";
      spS.textContent = subV;
      info.appendChild(spN);
      info.appendChild(spS);
      vendBtn.appendChild(av);
      vendBtn.appendChild(info);
    }
    if (LP.a11y && LP.a11y.sincronizarAccesoBarra) LP.a11y.sincronizarAccesoBarra();
  }

  /* Drawer (narrow screens, and the point of sale on wide screens): focus moves into it when it opens and back to the opener when it closes. */
  var origenCajon = null;
  function cajonAbierto() {
    return document.body.classList.contains("cajon-abierto");
  }
  function abrirCajon(origen) {
    if (cajonAbierto()) return;
    origenCajon = origen && origen.focus ? origen : document.activeElement;
    document.body.classList.add("cajon-abierto");
    sincronizarCajon();
    var primero = document.querySelector("#nav-lateral .nav-item.activo, #nav-lateral .nav-item");
    if (primero) primero.focus();
  }
  /** opciones.sinFoco: the caller moves the focus itself (navigation, or a dialog opens next). */
  function cerrarCajon(opciones) {
    var estaba = cajonAbierto(),
      o = origenCajon;
    document.body.classList.remove("cajon-abierto");
    origenCajon = null;
    sincronizarCajon();
    if (estaba && o && !(opciones && opciones.sinFoco) && document.body.contains(o)) {
      try {
        o.focus();
      } catch (e) {
        /* nada */
      }
    }
  }
  /* Desktop sidebar visibility (applies to ALL routes, never forced by POS) + mobile/narrow drawer. Saved as the person's
     preference "barraOculta" (LP.prefs). */
  var CLAVE_BARRA = "barraOculta";
  function leerBarraOculta() {
    return !!(LP.prefs && LP.prefs.leer(CLAVE_BARRA) === true);
  }
  function guardarBarraOculta(ocultar) {
    if (!LP.prefs) return false;
    LP.prefs.guardar(CLAVE_BARRA, ocultar ? true : undefined).catch(function () {});
    return true;
  }
  function esEscritorio() {
    return typeof window !== "undefined" ? window.innerWidth >= 1024 : true;
  }
  function barraOculta() {
    return document.body.classList.contains("barra-oculta");
  }
  function aplicarBarraOculta(ocultar) {
    document.body.classList.toggle("barra-oculta", !!ocultar);
    sincronizarCajon();
  }
  /* Applied while the script loads, before the first paint: applying it in iniciar() (after the async boot) made the sidebar
     show first and slide away on every reload, because .barra and .principal animate when the class changes. */
  document.body.classList.toggle("barra-oculta", leerBarraOculta());
  function alternarBarra(ocultar, moverFoco) {
    var prox = ocultar === undefined ? !barraOculta() : !!ocultar;
    if (prox) cerrarCajon({ sinFoco: true });
    guardarBarraOculta(prox);
    aplicarBarraOculta(prox);
    if (moverFoco !== false && esEscritorio()) {
      var dest = document.getElementById(prox ? "btn-mostrar-barra" : "btn-ocultar-barra");
      if (dest && dest.focus) {
        try {
          dest.focus();
        } catch (e) {
          /* nada */
        }
      }
    }
    return prox;
  }

  /** Keeps aria-expanded and inert in step with drawer and persistent sidebar state. */
  function sincronizarCajon() {
    var abierto = cajonAbierto();
    var oculta = barraOculta();
    var ancho = esEscritorio();
    var btnMostrar = document.getElementById("btn-mostrar-barra");
    if (btnMostrar)
      btnMostrar.setAttribute("aria-expanded", ancho ? (oculta ? "false" : "true") : abierto ? "true" : "false");
    var btnOcultar = document.getElementById("btn-ocultar-barra");
    if (btnOcultar)
      btnOcultar.setAttribute("aria-expanded", ancho ? (oculta ? "false" : "true") : abierto ? "true" : "false");
    var btnMas = document.getElementById("btn-mas-menu");
    if (btnMas) btnMas.setAttribute("aria-expanded", abierto ? "true" : "false");
    ["principal", "barra-inferior"].forEach(function (id) {
      var e = document.getElementById(id);
      if (e) e.inert = abierto;
    });
  }
  function enlazarCajon() {
    var bo = document.getElementById("btn-ocultar-barra");
    if (bo) {
      bo.onclick = function () {
        if (esEscritorio()) alternarBarra(true);
        else cerrarCajon();
      };
    }
    var bm = document.getElementById("btn-mostrar-barra");
    if (bm) {
      bm.onclick = function () {
        if (esEscritorio()) alternarBarra(false);
        else abrirCajon(bm);
      };
    }
    if (typeof MutationObserver !== "undefined")
      new MutationObserver(sincronizarCajon).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    // Tab stays inside the open drawer
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Tab" || !cajonAbierto() || pilaModales.length) return;
      var cajon = document.getElementById("barra");
      var f = Array.prototype.filter.call(cajon.querySelectorAll("a[href], button:not([disabled])"), function (e) {
        return e.offsetParent !== null;
      });
      if (!f.length) return;
      var primero = f[0],
        ultimo = f[f.length - 1];
      if (!cajon.contains(document.activeElement)) {
        ev.preventDefault();
        primero.focus();
      } else if (ev.shiftKey && document.activeElement === primero) {
        ev.preventDefault();
        ultimo.focus();
      } else if (!ev.shiftKey && document.activeElement === ultimo) {
        ev.preventDefault();
        primero.focus();
      }
    });
  }

  /** Elegir vendedor actual (se toca abajo en la barra lateral). */
  function elegirVendedor() {
    cerrarCajon({ sinFoco: true });
    var cfg = LP.datos.config();
    var m = modal({
      titulo: LP.t("app.9"),
      html:
        '<div class="lista-opciones">' +
        cfg.vendedores
          .map(function (v) {
            return (
              '<button type="button" class="opcion-grande' +
              (v === cfg.vendedorActual ? " activo" : "") +
              '" data-v="' +
              esc(v) +
              '">' +
              IC.persona +
              "<span>" +
              esc(v) +
              "</span></button>"
            );
          })
          .join("") +
        "</div>",
      botones: (LP.a11y
        ? [
            {
              texto: LP.a11y.t("a11y.title"),
              accion: function () {
                setTimeout(function () {
                  LP.a11y.abrir();
                }, 0);
              },
            },
          ]
        : []
      ).concat([{ texto: LP.t("app.a") }]),
    });
    al(m.el, "click", "[data-v]", function (b) {
      cfg.vendedorActual = b.getAttribute("data-v");
      LP.datos.guardarConfig(cfg);
      m.cerrar();
      pintarMenu(rutaActual.nombre);
      toast(LP.voc("vendedor", { mayus: true }) + ": " + cfg.vendedorActual, { tipo: "info" });
    });
  }

  /* ---------------- Encabezado + chip de estado ---------------- */
  /** alClic(boton, accion): opcional, recibe los toques en botones [data-a] del encabezado. */
  function encabezado(titulo, subtitulo, accionesHtml, alClic) {
    document.getElementById("titulo").textContent = titulo;
    document.getElementById("subtitulo").textContent = subtitulo || "";
    var acc = document.getElementById("acciones-encabezado");
    acc.innerHTML = accionesHtml || "";
    if (LP.guia && LP.guia.montarAyudaEncabezado) LP.guia.montarAyudaEncabezado();
    acc.onclick = alClic
      ? function (ev) {
          var b = ev.target.closest ? ev.target.closest("[data-a]") : null;
          if (b) alClic(b, b.getAttribute("data-a"));
        }
      : null;
    document.title = LP.marca ? LP.marca.titulo(LP.datos.config()) : LP.t("app.b");
    medirEncabezado();
  }
  /** Guarda el alto del encabezado en --alto-enc (lo usa la columna fija del Punto de Venta). */
  function medirEncabezado() {
    var e = document.querySelector(".encabezado");
    if (e) document.documentElement.style.setProperty("--alto-enc", e.offsetHeight + "px");
  }
  window.addEventListener("resize", function () {
    medirEncabezado();
  });
  if (typeof ResizeObserver !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      var e = document.querySelector(".encabezado");
      if (e) new ResizeObserver(medirEncabezado).observe(e);
    });
  }

  /* Online-only: nothing is kept on the device. The chip says whether changes reach Routero (online), are impossible right now
     (offline) or only live in this tab (local mode without a Routero session: tests and local development). */
  function pintarChip() {
    var chip = document.getElementById("chip-estado");
    if (!chip) return;
    var textoSync = "";
    var enLinea = navigator.onLine !== false;
    var routero = !!(LP.syncEntidad && LP.syncEntidad.activo());
    var texto, clase;
    if (!enLinea) {
      texto = LP.t("app.c");
      clase = "peligro";
    } else if (!routero) {
      texto = LP.t("app.d");
      clase = "info";
    } else {
      texto = LP.t("app.e");
      clase = "ok";
    }
    chip.className = "chip-estado " + clase;
    chip.innerHTML = '<span class="punto"></span><span>' + esc(texto) + "</span>";
    chip.setAttribute("data-estado", clase);
    if (routero) {
      // Modo Routero: cola por entidad (pendientes, conflictos, rechazos)
      var b2 = document.createElement("button");
      b2.type = "button";
      b2.className = "btn";
      b2.textContent = LP.syncEntidad.texto();
      b2.id = "sync-chip";
      b2.onclick = LP.syncEntidad.panel;
      chip.appendChild(b2);
      textoSync = b2.textContent;
    }
    if (LP.a11y) LP.a11y.estado({ clase: clase, enLinea: enLinea, sync: textoSync, texto: chip.textContent }); // aviso para lectores de pantalla solo cuando algo importante cambia
  }

  /* ---------------- Delegación de eventos ---------------- */
  /** al(raiz, "click", "[data-a]", fn(elemento, evento)) */
  function al(raiz, tipo, selector, fn) {
    raiz.addEventListener(tipo, function (ev) {
      var t = ev.target.closest ? ev.target.closest(selector) : null;
      if (t && raiz.contains(t)) fn(t, ev);
    });
  }

  /* ---------------- Modales ---------------- */
  var pilaModales = [],
    nModal = 0;
  /**
   * modal({ titulo, contenido (DOM Node, preferred) | html, botones:[{texto, clase, accion(el) → false para no cerrar}], tam:"normal"|"grande"|"completo",
   *         alMontar(el), alCerrar() })
   */
  function modal(op) {
    var capa = document.createElement("div"),
      idTit = "modal-titulo-" + ++nModal,
      dialogo = document.createElement("div"),
      cuerpo = document.createElement("div"),
      equis = null;
    capa.className = "modal-capa";
    dialogo.className = "modal modal-" + (op.tam || "normal") + (op.compacto ? " modal-compacto" : "");
    dialogo.setAttribute("role", "dialog");
    dialogo.setAttribute("aria-modal", "true");
    dialogo.setAttribute("aria-labelledby", idTit);
    var titulo = document.createElement("h2");
    titulo.id = idTit;
    titulo.textContent = op.titulo || "";
    cuerpo.className = "modal-cuerpo";
    if (op.contenido) cuerpo.appendChild(op.contenido);
    else cuerpo.innerHTML = op.html || ""; // legacy callers still hand over markup (rule-9 debt, see html-pendiente.json)
    if (op.compacto) {
      // compact variant: no header bar; the icon (danger only) and the title live inside the body, before the text
      cuerpo.insertBefore(titulo, cuerpo.firstChild);
      if (op.peligro) {
        var icono = document.createElement("div");
        icono.className = "icono-peligro";
        icono.setAttribute("aria-hidden", "true");
        icono.appendChild(iconoSvg(FORMAS_TOAST.aviso, 20));
        cuerpo.insertBefore(icono, titulo);
      }
      dialogo.appendChild(cuerpo);
    } else {
      var cab = document.createElement("div");
      cab.className = "modal-cab";
      equis = document.createElement("button");
      equis.type = "button";
      equis.className = "btn-icono modal-x";
      equis.setAttribute("aria-label", LP.t("sync.12"));
      equis.innerHTML = IC.cerrar;
      cab.append(titulo, equis);
      dialogo.append(cab, cuerpo);
    }
    if (op.botones && op.botones.length) {
      var pie = document.createElement("div");
      pie.className = "modal-pie";
      op.botones.forEach(function (b, i) {
        var bt = document.createElement("button");
        bt.type = "button";
        bt.className = "btn " + (b.clase || "btn-secundario");
        bt.setAttribute("data-boton", String(i));
        if (b.id) bt.id = b.id;
        bt.textContent = b.texto;
        pie.appendChild(bt);
      });
      dialogo.appendChild(pie);
    }
    capa.appendChild(dialogo);
    if (LP.guia) LP.guia.cerrar(); // a dialog on top of a tour: the tour steps aside (it can be replayed from the header)
    var capas = document.getElementById("capa-modales");
    // a dialog still fading out leaves right away: a new one on top never coexists with a ghost of the last one
    Array.prototype.slice.call(capas.querySelectorAll(".modal-capa.cerrando")).forEach(function (vieja) {
      vieja.parentNode.removeChild(vieja);
    });
    capas.appendChild(capa);
    document.body.classList.add("con-modal");
    var api = {
      el: dialogo,
      cerrar: function () {
        if (!capa.parentNode || capa.classList.contains("cerrando")) return;
        pilaModales = pilaModales.filter(function (x) {
          return x !== api;
        });
        if (!pilaModales.length) document.body.classList.remove("con-modal");
        // exit transition, then the element leaves the DOM (immediately with reduced motion)
        var quitar = function () {
          if (capa.parentNode) capa.parentNode.removeChild(capa);
        };
        if (LP.a11y && LP.a11y.movimientoReducido()) quitar();
        else {
          capa.classList.add("cerrando");
          capa.inert = true; // it is leaving: no second tap or Enter reaches its buttons
          capa.setAttribute("aria-hidden", "true"); // ...and assistive technology ignores it
          // ...and a dialog opened right away may reuse its ids: getElementById must find the new one
          capa.querySelectorAll("[id]").forEach(function (e) {
            e.removeAttribute("id");
          });
          dialogo.addEventListener("transitionend", function (ev) {
            if (ev.target === dialogo) quitar();
          });
          setTimeout(quitar, 230); // --dur-2 (180ms) + 50ms safety
        }
        if (op.alCerrar) op.alCerrar();
        // a screen refresh that waited for the dialogs (sync brought the final ticket number while the receipt was open) runs now
        if (!pilaModales.length) document.dispatchEvent(new CustomEvent("lp:sin-modales"));
      },
    };
    pilaModales.push(api);
    if (equis) equis.onclick = api.cerrar;
    capa.addEventListener("click", function (ev) {
      if (ev.target === capa && !op.fijo) api.cerrar();
    });
    al(capa, "click", "[data-boton]", function (b) {
      if (b.disabled) return;
      var bt = op.botones[+b.getAttribute("data-boton")];
      var r = bt.accion ? bt.accion(api.el, api) : undefined;
      if (r && typeof r.then === "function") {
        // while the action runs, the button says so (aria-busy: an indeterminate bar along its edge, see .btn[aria-busy]) and
        // is disabled, so a second tap (double click, slow network) never saves twice
        b.setAttribute("aria-busy", "true");
        b.disabled = true;
        var listo = function (x) {
          b.removeAttribute("aria-busy");
          b.disabled = false;
          // the dialog stays open: disabling the button dropped the focus to the page, give it back
          if (x === false && b.isConnected && (!document.activeElement || document.activeElement === document.body))
            b.focus();
        };
        r.then(listo, function () {
          listo(false);
        });
        r.then(function (x) {
          if (x !== false) api.cerrar();
        });
      } else if (r !== false) api.cerrar();
    });
    if (op.alMontar) op.alMontar(api.el, api);
    // focus now, not on a timer: a late focus() would pull the cursor back to this field while the person (or a slow
    // device catching up) is already typing in another one
    var primero = api.el.querySelector("[data-autofocus]");
    if (primero) primero.focus();
    return api;
  }
  function cerrarModales() {
    pilaModales.slice().forEach(function (m) {
      m.cerrar();
    });
  }
  /* Escape cierra el diálogo de arriba. Se registra al cargar (no en iniciar) para que también sirva antes de iniciar sesión (ventana de Accesibilidad). */
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    if (pilaModales.length) pilaModales[pilaModales.length - 1].cerrar();
    else if (cajonAbierto()) cerrarCajon();
  });

  /** Confirmación propia. Devuelve Promise<boolean>. */
  function confirmar(texto, op) {
    op = op || {};
    return new Promise(function (ok) {
      var respondido = false;
      modal({
        titulo: op.titulo || LP.t("app.g"),
        compacto: true,
        peligro: !!op.peligro,
        html: '<p class="texto-confirmar">' + esc(texto) + "</p>" + (op.extraHtml || ""),
        botones: [
          {
            texto: op.textoNo || LP.t("app.a"),
            accion: function () {
              respondido = true;
              ok(false);
            },
          },
          {
            texto: op.textoSi || LP.t("app.h"),
            clase: op.peligro ? "btn-peligro" : "btn-primario",
            accion: function (el) {
              if (op.validar && !op.validar(el)) return false;
              respondido = true;
              ok(true);
            },
          },
        ],
        alCerrar: function () {
          if (!respondido) ok(false);
        },
      });
    });
  }
  /** Aviso informativo con un solo botón. */
  function avisar(texto, titulo) {
    return new Promise(function (ok) {
      modal({
        titulo: titulo || LP.t("app.i"),
        compacto: true,
        html: '<p class="texto-confirmar">' + esc(texto) + "</p>",
        botones: [{ texto: LP.t("app.j"), clase: "btn-primario" }],
        alCerrar: ok,
      });
    });
  }

  /* ---------------- Toasts ---------------- */
  /** Default visible time per type (ms). `op.ms` overrides; accessibility aids double it (LP.a11y.tiempoAviso). */
  var DURACION_TOAST = { ok: 2500, info: 3500, aviso: 4500, peligro: 6000 };
  var DURACION_TOAST_DESHACER = 6000;
  /** Toast icons as SVG shapes, built with DOM calls (no markup strings): [tag, attributes]. */
  var FORMAS_TOAST = {
    ok: [["path", { d: "M4 12l5 5L20 6" }]],
    info: [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["path", { d: "M12 11v5M12 7.5v.5" }],
    ],
    aviso: [
      ["path", { d: "M12 3l10 18H2z" }],
      ["path", { d: "M12 10v4M12 17.5v.5" }],
    ],
    peligro: [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["path", { d: "M12 7.5v5M12 16v.5" }],
    ],
  };
  var FORMAS_CERRAR = [["path", { d: "M6 6l12 12M18 6L6 18" }]];
  function iconoSvg(formas, tam) {
    var NS = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "ic");
    s.setAttribute("width", tam);
    s.setAttribute("height", tam);
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", 2);
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    formas.forEach(function (f) {
      var e = document.createElementNS(NS, f[0]);
      Object.keys(f[1]).forEach(function (k) {
        e.setAttribute(k, f[1][k]);
      });
      s.appendChild(e);
    });
    return s;
  }
  function sinMovimiento() {
    return !!(
      (LP.a11y && LP.a11y.movimientoReducido && LP.a11y.movimientoReducido()) ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)
    );
  }
  function boton(clase, texto) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = clase;
    b.textContent = texto;
    return b;
  }

  /**
   * The ONE toast. Types: ok (default), info, aviso, peligro. Options: grupo (a new toast replaces the previous one of
   * its group), deshacer (Undo callback, adds a draining progress bar), titulo (bold first line), accion {texto, fn}
   * (a second button, e.g. "View"), ms (visible time), fijo (no timer: stays until its action or X is used). Tap on the card closes it; hover/touch/focus pauses the timer.
   */
  function toast(texto, op) {
    op = op || {};
    var cont = document.getElementById("toasts");
    var tipo = FORMAS_TOAST[op.tipo] ? op.tipo : "ok";
    var viva = function (x) {
      return !x.classList.contains("saliendo");
    };
    if (op.grupo)
      Array.prototype.slice.call(cont.children).forEach(function (x) {
        if (x.getAttribute("data-grupo") === op.grupo) cont.removeChild(x);
      }); // a new one replaces the last of its group
    var base = op.ms || (op.deshacer ? DURACION_TOAST_DESHACER : DURACION_TOAST[tipo]);
    var dura = LP.a11y ? LP.a11y.tiempoAviso(base) : base; // with accessibility aids on it lasts twice as long
    var quieto = sinMovimiento();

    var t = document.createElement("div");
    if (op.grupo) t.setAttribute("data-grupo", op.grupo);
    t.className = "toast " + tipo;
    t.setAttribute("role", tipo === "peligro" || tipo === "aviso" ? "alert" : "status");
    var ic = document.createElement("span");
    ic.className = "toast-ic";
    ic.appendChild(iconoSvg(FORMAS_TOAST[tipo], 20));
    var cuerpo = document.createElement("span");
    cuerpo.className = "toast-cuerpo";
    if (op.titulo) {
      var tit = document.createElement("strong");
      tit.className = "toast-titulo";
      tit.textContent = op.titulo;
      cuerpo.appendChild(tit);
    }
    var tx = document.createElement("span");
    tx.className = "toast-texto";
    tx.textContent = texto;
    cuerpo.appendChild(tx);
    t.appendChild(ic);
    t.appendChild(cuerpo);

    var tempo = { id: 0, desde: 0, resta: dura };
    var quitar = function () {
      if (!t.parentNode || !viva(t)) return;
      clearTimeout(tempo.id);
      if (quieto) {
        t.parentNode.removeChild(t);
        return;
      }
      t.classList.add("saliendo");
      setTimeout(function () {
        if (t.parentNode) t.parentNode.removeChild(t);
      }, 150);
    };
    var arrancar = function () {
      tempo.desde = Date.now();
      tempo.id = setTimeout(quitar, tempo.resta);
      t.classList.remove("en-pausa");
    };
    var pausar = function () {
      if (op.fijo || !tempo.id || !viva(t)) return;
      clearTimeout(tempo.id);
      tempo.id = 0;
      tempo.resta = Math.max(400, tempo.resta - (Date.now() - tempo.desde));
      t.classList.add("en-pausa");
    };
    var reanudar = function () {
      if (!op.fijo && !tempo.id && viva(t) && t.parentNode) arrancar();
    };

    if (op.accion && op.accion.fn) {
      var a = boton("toast-accion", op.accion.texto);
      a.onclick = function () {
        quitar();
        op.accion.fn();
      };
      t.appendChild(a);
    }
    if (op.deshacer) {
      var d = boton("toast-deshacer", LP.t("app.k"));
      d.onclick = function () {
        quitar();
        op.deshacer();
      };
      t.appendChild(d);
    }
    if (op.fijo || tipo === "aviso" || tipo === "peligro" || base >= 5000) {
      var x = boton("toast-cerrar", "");
      x.setAttribute("aria-label", LP.t("toast.cerrar"));
      x.appendChild(iconoSvg(FORMAS_CERRAR, 18));
      t.appendChild(x);
    }
    if (op.deshacer && !quieto) {
      var barra = document.createElement("span");
      barra.className = "toast-barra";
      barra.style.animationDuration = dura + "ms";
      t.appendChild(barra);
    }
    t.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest(".toast-deshacer, .toast-accion")) return;
      if (op.fijo && !(e.target.closest && e.target.closest(".toast-cerrar"))) return; // a persistent toast only goes with its X
      quitar();
    });
    ["pointerenter", "focusin"].forEach(function (n) {
      t.addEventListener(n, pausar);
    });
    ["pointerleave", "focusout"].forEach(function (n) {
      t.addEventListener(n, reanudar);
    });

    // While a modal is open its buttons sit at the bottom (or are a bottom sheet): the stack goes to the top instead.
    cont.classList.toggle("sobre-modal", document.body.classList.contains("con-modal"));
    cont.appendChild(t);
    var vivas = Array.prototype.filter.call(cont.children, viva);
    while (vivas.length > 3) {
      // at most 3 at a time: the oldest leaves
      var viejo = vivas.shift();
      viejo.classList.add("saliendo");
      if (quieto) cont.removeChild(viejo);
      else
        (function (v) {
          setTimeout(function () {
            if (v.parentNode) v.parentNode.removeChild(v);
          }, 150);
        })(viejo);
    }
    if (!op.fijo) arrancar();
  }

  /**
   * The ONE place that tells the person Routero's server refused or failed a write (sync queue, brand, customization...).
   * A read-only/expired subscription gets its own message; anything else says "Could not save" plus the server's text.
   * One toast group: a burst of failures shows a single toast.
   */
  function avisoServidor(err) {
    if (typeof document === "undefined" || !document.getElementById("toasts")) return;
    var mensaje = String((err && (err.message || err.msg)) || err || "").trim();
    var soloLectura = /subscription is read-only/i.test(mensaje),
      tieneVentas = /^tiene ventas$/i.test(mensaje); // a delete refused because sales this device does not hold reference the pack
    toast(
      soloLectura
        ? LP.t("srv.soloLectura")
        : tieneVentas
          ? LP.t("srv.tieneVentas")
          : LP.t("srv.noGuardado", { mensaje: mensaje || LP.t("sy.c") }),
      {
        tipo: "peligro",
        grupo: "servidor",
      }
    );
  }

  /* ---------------- Router ---------------- */
  var rutaActual = { nombre: "", args: [], query: {} };
  function leerHash() {
    var h = (location.hash || "").replace(/^#\/?/, "");
    var partes = h.split("?");
    var segs = partes[0].split("/").filter(Boolean).map(U.decodeURISeguro);
    var q = Object.create(null);
    (partes[1] || "").split("&").forEach(function (kv) {
      if (!kv) return;
      var eq = kv.indexOf("=");
      var rawK = eq >= 0 ? kv.slice(0, eq) : kv;
      var rawV = eq >= 0 ? kv.slice(eq + 1) : "";
      var k = U.decodeURISeguro(rawK);
      if (U.claveSegura(k)) q[k] = U.decodeURISeguro(rawV);
    });
    return { nombre: segs[0] || "inicio", args: segs.slice(1), query: q };
  }
  function ir(ruta) {
    var h = "#/" + ruta.replace(/^#?\/?/, "");
    if (location.hash === h) mostrar();
    else location.hash = h;
  }
  function mostrar() {
    cerrarModales();
    cerrarCajon({ sinFoco: true });
    var r = leerHash();
    var p = LP.pantallas[r.nombre];
    if (!p) {
      r = { nombre: "inicio", args: [], query: {} };
      p = LP.pantallas.inicio;
    }
    if (!LP.permisos.puedeRuta(r)) {
      // ruta prohibida para este rol: aviso y de vuelta a su pantalla
      var destino = LP.permisos.puede("ver:" + r.nombre) ? r.nombre : LP.permisos.inicio();
      toast(LP.t("app.l"), { tipo: "aviso" });
      if (location.hash === "#/" + destino) {
        r = { nombre: destino.split("/")[0], args: destino.split("/").slice(1), query: {} };
        p = LP.pantallas[r.nombre];
      } else {
        location.replace("#/" + destino);
        return;
      }
    }
    rutaActual = r;
    pintarMenu(p.menu || r.nombre);
    var cont = document.getElementById("contenido");
    var nuevo = cont.cloneNode(false); // contenedor limpio: sin oyentes viejos
    var animar = !(LP.a11y && LP.a11y.movimientoReducido());
    if (animar) nuevo.classList.add("entrando");
    cont.parentNode.replaceChild(nuevo, cont);
    document.body.setAttribute("data-pantalla", r.nombre);
    try {
      p.render(nuevo, r.args, r.query);
    } catch (e) {
      nuevo.textContent = "";
      var errBox = document.createElement("div");
      errBox.className = "tarjeta vacio";
      errBox.setAttribute("role", "alert");
      var errTit = document.createElement("h3");
      errTit.textContent = LP.t("app.m");
      var errMsg = document.createElement("p");
      errMsg.className = "sub";
      errMsg.textContent = e && e.message ? String(e.message) : String(e || "");
      errBox.append(errTit, errMsg);
      nuevo.appendChild(errBox);
      if (window.console) console.error(e);
    }
    mejorarPestanas(nuevo);
    document.getElementById("principal").scrollTop = 0;
    window.scrollTo(0, 0);
    if (animar)
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          nuevo.classList.remove("entrando");
        });
      });
    LP.guia.alMostrar(r.nombre);
  }
  /** Vuelve a dibujar la pantalla actual (después de guardar algo). */
  function refrescar() {
    var y = document.getElementById("principal").scrollTop;
    mostrar();
    document.getElementById("principal").scrollTop = y;
  }

  /* ---------------- Ayudas de plantillas ---------------- */
  /** Insignia de estado: SIEMPRE con texto (nunca solo color). */
  function insignia(texto, tipo) {
    return '<span class="insignia ' + (tipo || "neutro") + '">' + esc(texto) + "</span>";
  }
  /** Marca "provisional" para un ticket o recibo cuyo número definitivo todavía no llegó del servidor (vacío si ya es definitivo). */
  function provisional(esProvisional) {
    return esProvisional
      ? ' <span class="insignia aviso" title="' + esc(LP.t("app.n")) + '">' + LP.t("app.s") + "</span>"
      : "";
  }
  function insigniaPago(estado) {
    if (estado === "Pagado") return insignia(LP.t.val("Pagado"), "ok");
    if (estado === "Parcial") return insignia(LP.t.val("Parcial"), "aviso");
    if (estado === "Pendiente") return insignia(LP.t.val("Pendiente"), "peligro");
    return "";
  }
  var ESTADOS_ENTREGA = LP.i18n.vivo(function () {
    return {
      pendiente: [LP.t.val("Pendiente"), "neutro"],
      en_camino: [LP.t("app.o"), "info"],
      entregado: [LP.t("app.p"), "ok"],
      no_entregado: [LP.t("app.q"), "peligro"],
    };
  });
  function insigniaEntrega(e) {
    var x = ESTADOS_ENTREGA[e] || ["—", "neutro"];
    return insignia(x[0], x[1]);
  }

  function vacio(titulo, texto, botonHtml) {
    return (
      '<div class="vacio"><h3>' +
      esc(titulo) +
      '</h3><p class="sub">' +
      esc(texto) +
      "</p>" +
      (botonHtml || "") +
      "</div>"
    );
  }
  /** <option>s a partir de una lista */
  function opciones(lista, actual, vacioTexto) {
    return (
      (vacioTexto !== undefined ? '<option value="">' + esc(vacioTexto) + "</option>" : "") +
      lista
        .map(function (o) {
          var v = typeof o === "object" ? o.v : o,
            t = typeof o === "object" ? o.t : o;
          return (
            '<option value="' +
            esc(v) +
            '"' +
            (String(v) === String(actual) ? " selected" : "") +
            ">" +
            esc(t) +
            "</option>"
          );
        })
        .join("")
    );
  }
  function nombreCamion(id) {
    var c = (LP.datos.config().camiones || []).find(function (x) {
      return x.id === id;
    });
    return c ? c.nombre : LP.t("app.r");
  }
  /** Lee un formulario: { name: valor } */
  function mejorarPestanas(raiz) {
    if (!raiz || !raiz.querySelectorAll) return;
    raiz.querySelectorAll(".pestanas").forEach(function (barra) {
      if (barra._scrollCueBound) return;
      barra._scrollCueBound = true;
      function actualizar() {
        var max = Math.max(0, barra.scrollWidth - barra.clientWidth);
        barra.classList.toggle("hay-izq", barra.scrollLeft > 4);
        barra.classList.toggle("hay-der", max - barra.scrollLeft > 4);
      }
      barra.addEventListener("scroll", actualizar, { passive: true });
      if (typeof window.addEventListener === "function") window.addEventListener("resize", actualizar);
      requestAnimationFrame(function () {
        var activa = barra.querySelector("button.activo");
        if (activa && typeof activa.scrollIntoView === "function" && barra.scrollWidth > barra.clientWidth + 4) {
          try {
            activa.scrollIntoView({ block: "nearest", inline: "center", behavior: "auto" });
          } catch (e) {
            /* navegadores antiguos */
          }
        }
        actualizar();
      });
    });
  }

  function leerForm(el) {
    var o = Object.create(null);
    el.querySelectorAll("[name]").forEach(function (i) {
      if (!U.claveSegura(i.name)) return;
      if (i.type === "checkbox") {
        if (i.hasAttribute("data-lista")) {
          o[i.name] = o[i.name] || [];
          if (i.checked) o[i.name].push(i.value);
        } else o[i.name] = i.checked;
      } else if (i.type === "radio") {
        if (i.checked) o[i.name] = i.value;
      } else o[i.name] = i.value;
    });
    return o;
  }

  /* ---------------- Pill glide: segmented controls (.segmentado) ----------------
     When the active option changes, a pill travels from the old option to the new one: the leading edge
     moves first and the trailing edge catches up, so it stretches a little on the way. It is drawn on top of what each screen
     already renders (activo class), so no screen changes: one capture-phase click listener remembers where the active option
     was before the screen's own handler runs, and on the next frame (after that handler re-rendered, if it did) the pill
     glides to the option that is active now. Only the pill's clip-path animates and nothing in the layout moves: the pill is an
     absolutely positioned decoration that leaves the DOM when it arrives, and a new click mid-way starts from where it is.
     Off with reduced motion (device or Accessibility setting) and with high contrast (white text on the active option). */
  var SEL_GRUPO_PILDORA = ".segmentado"; // tabs (.pestanas) change screen (Inventory) or the whole card (sign-in): no glide there
  var DUR_PILDORA = 280;
  /** The group's own buttons (direct children), and its pill while one travels. */
  function botonesDe(g) {
    return Array.prototype.filter.call(g.children, function (c) {
      return c.tagName === "BUTTON";
    });
  }
  function activoDe(g) {
    return (
      botonesDe(g).filter(function (c) {
        return c.classList.contains("activo");
      })[0] || null
    );
  }
  function pildoraDe(g) {
    return (
      Array.prototype.filter.call(g.children, function (c) {
        return c.classList.contains("pildora");
      })[0] || null
    );
  }
  /** Where the pill is drawn now (viewport x of its left and right edges): mid-glide, its current clipped edges. */
  function bordesVisibles(g, activo) {
    var p = pildoraDe(g);
    if (p) {
      var m = /inset\(\s*[\d.]+px\s+([\d.]+)px\s+[\d.]+px\s+([\d.]+)px/.exec(getComputedStyle(p).clipPath || "");
      var r = p.getBoundingClientRect();
      if (m)
        return {
          left: r.left + parseFloat(m[2]),
          right: r.right - parseFloat(m[1]),
          top: activo.getBoundingClientRect().top,
          height: activo.offsetHeight,
        };
    }
    var a = activo.getBoundingClientRect();
    return { left: a.left, right: a.right, top: a.top, height: a.height };
  }
  function detenerPildora(g) {
    if (g._pildora) {
      g._pildora.cancel(); // its oncancel removes the pill and the class
      g._pildora = null;
    }
  }
  /** Ease-out (cubic): fast start, soft landing; the same feel as --curva. */
  function suave(x) {
    x = Math.min(1, Math.max(0, x));
    return 1 - Math.pow(1 - x, 3);
  }
  function deslizarPildora(g, desde, nuevo) {
    var hasta = nuevo.getBoundingClientRect();
    // a wrapped group (option on another line) or a layout that moved: no glide, the option simply lights up
    if (Math.abs(hasta.top - desde.top) > 2 || Math.abs(hasta.height - desde.height) > 2) return;
    if (Math.abs(hasta.left - desde.left) < 1 && Math.abs(hasta.right - desde.right) < 1) return;
    detenerPildora(g);
    // the option's resting look: with its own transition off, so a background that is still fading in reads as its end value
    nuevo.style.transition = "none";
    var cs = getComputedStyle(nuevo);
    var color = cs.backgroundColor,
      sombra = cs.boxShadow,
      radio = parseFloat(cs.borderTopLeftRadius) || 0;
    nuevo.style.transition = "";
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)") return;
    g.classList.remove("pildora-llega");
    g.classList.add("pildora-viaja"); // from now on the option's own background is off and not animated
    var gr = g.getBoundingClientRect();
    var izq = Math.min(desde.left, hasta.left),
      der = Math.max(desde.right, hasta.right),
      ancho = der - izq;
    var p = document.createElement("span");
    p.className = "pildora";
    p.setAttribute("aria-hidden", "true");
    var alto = hasta.height;
    p.style.left = izq - gr.left - g.clientLeft + g.scrollLeft + "px";
    p.style.top = hasta.bottom - alto - gr.top - g.clientTop + g.scrollTop + "px";
    p.style.width = ancho + "px";
    p.style.height = alto + "px";
    p.style.background = color;
    p.style.boxShadow = sombra;
    var aDerecha = hasta.left > desde.left;
    var cuadros = [];
    for (var i = 0; i <= 12; i++) {
      var t = i / 12;
      var lider = suave(t / 0.8), // the leading edge arrives first...
        cola = suave((t - 0.16) / 0.84); // ...the trailing edge starts a beat later and catches up
      var l = aDerecha ? desde.left + (hasta.left - desde.left) * cola : desde.left + (hasta.left - desde.left) * lider;
      var r = aDerecha
        ? desde.right + (hasta.right - desde.right) * lider
        : desde.right + (hasta.right - desde.right) * cola;
      cuadros.push({
        clipPath: "inset(0px " + (der - r).toFixed(2) + "px 0px " + (l - izq).toFixed(2) + "px round " + radio + "px)",
      });
    }
    g.appendChild(p);
    var anim = p.animate(cuadros, { duration: DUR_PILDORA, easing: "linear" });
    var fin = function () {
      if (g._pildora === anim || !g._pildora) {
        // hand over: the option paints its own background at once (pildora-llega keeps its background transition off),
        // and the pill leaves on the next frame, when that background is already on screen
        g.classList.add("pildora-llega");
        g.classList.remove("pildora-viaja");
        g._pildora = null;
      }
      // two frames: onfinish runs before this frame's style update, so one frame would undo the hand-over before it is painted
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (p.parentNode) p.parentNode.removeChild(p);
          if (!g._pildora) g.classList.remove("pildora-llega");
        });
      });
    };
    anim.onfinish = fin;
    anim.oncancel = fin;
    g._pildora = anim;
  }
  document.addEventListener(
    "click",
    function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
      var g = b && b.parentElement;
      if (!g || !g.matches(SEL_GRUPO_PILDORA) || b.classList.contains("activo")) return;
      if (sinMovimiento() || document.documentElement.hasAttribute("data-a11y-contraste")) return;
      var viejo = activoDe(g);
      if (!viejo) return;
      var desde = bordesVisibles(g, viejo);
      var indice = Array.prototype.indexOf.call(document.querySelectorAll(SEL_GRUPO_PILDORA), g);
      var cuantos = botonesDe(g).length;
      requestAnimationFrame(function () {
        // the screen's handler has run: same group, or the one that replaced it in the same place when it re-rendered
        var g2 = g.isConnected ? g : document.querySelectorAll(SEL_GRUPO_PILDORA)[indice];
        if (!g2 || botonesDe(g2).length !== cuantos) return;
        var nuevo = activoDe(g2);
        if (nuevo) deslizarPildora(g2, desde, nuevo);
      });
    },
    true
  );

  /* ---------------- Arranque ---------------- */
  function iniciar() {
    document.getElementById("vendedor-actual").onclick = elegirVendedor;
    document.getElementById("cajon-fondo").onclick = function () {
      cerrarCajon();
    };
    enlazarCajon();
    window.addEventListener("hashchange", mostrar);
    window.addEventListener("resize", sincronizarCajon);
    window.addEventListener("online", pintarChip);
    window.addEventListener("offline", pintarChip);
    LP.datos.alCambiar(function (tipo) {
      if (tipo === "datos") {
        if (LP.marca) LP.marca.aplicar();
        if (LP.pers) LP.pers.refrescar();
      }
    });
    if (LP.prefs)
      LP.prefs.alCambiar(function (clave) {
        if (clave === null) aplicarBarraOculta(leerBarraOculta()); // the person's preferences just arrived from the server
      });
    pintarChip();
    mostrar();
  }

  /**
   * Botón "?" redondo que explica un dato: qué es y con qué está conectado. Todo con DOM (regla 9).
   * Los textos viven en i18n como ayuda.<clave> (qué es) y ayuda.<clave>.c (con qué se conecta).
   */
  function ayuda(clave, campo) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn-ayuda";
    b.textContent = "?";
    b.setAttribute("aria-label", LP.t("ayuda.abrir", { campo: campo }));
    b.addEventListener("click", function () {
      modal({
        titulo: campo,
        botones: [{ texto: LP.t("ayuda.entendido"), clase: "btn-primario" }],
        alMontar: function (m) {
          var cuerpo = m.querySelector(".modal-cuerpo"),
            que = document.createElement("p"),
            con = document.createElement("p"),
            tit = document.createElement("strong");
          que.textContent = LP.t("ayuda." + clave);
          tit.textContent = LP.t("ayuda.conecta") + ": ";
          con.append(tit, LP.t("ayuda." + clave + ".c"));
          cuerpo.append(que, con);
        },
      });
    });
    return b;
  }
  /** Pone el "?" junto a una etiqueta ya pintada (la envuelve en una fila). Devuelve el botón. */
  function ayudaEn(etiqueta, clave) {
    var campo = etiqueta.textContent.trim(),
      b = ayuda(clave, campo),
      fila = etiqueta.parentNode;
    if (!fila.classList.contains("etiqueta-ayuda")) {
      fila = document.createElement("div");
      fila.className = "etiqueta-ayuda";
      etiqueta.parentNode.insertBefore(fila, etiqueta);
      fila.append(etiqueta);
    }
    fila.append(b);
    return b;
  }

  return {
    IC: IC,
    iconoSvg: iconoSvg,
    FORMAS_TOAST: FORMAS_TOAST,
    al: al,
    modal: modal,
    ayuda: ayuda,
    ayudaEn: ayudaEn,
    cerrarModales: cerrarModales,
    confirmar: confirmar,
    avisar: avisar,
    toast: toast,
    avisoServidor: avisoServidor,
    ir: ir,
    mostrar: mostrar,
    refrescar: refrescar,
    refrescarMenu: function () {
      if (rutaActual) mostrar();
    },
    ruta: function () {
      return rutaActual;
    },
    encabezado: encabezado,
    pintarChip: pintarChip,
    barraOculta: barraOculta,
    alternarBarra: alternarBarra,
    leerBarraOculta: leerBarraOculta,
    guardarBarraOculta: guardarBarraOculta,
    insignia: insignia,
    provisional: provisional,
    insigniaPago: insigniaPago,
    insigniaEntrega: insigniaEntrega,
    ESTADOS_ENTREGA: ESTADOS_ENTREGA,
    vacio: vacio,
    opciones: opciones,
    nombreCamion: nombreCamion,
    leerForm: leerForm,
    elegirVendedor: elegirVendedor,
    iniciar: iniciar,
  };
})();
