/* =====================================================================
   10-app.js — Interface shell (LP.ui)
   - Hash navigation: #/screen/arg1/arg2?key=value
   - Our own modals (no native alert/confirm/prompt)
   - "Toast" notices with an Undo button
   - Sidebar / bottom bar and the header of each screen
   Each screen registers itself in LP.pantallas.name = { menu, render(container, args, query) }
   ===================================================================== */
var LP = (window.LP = window.LP || {});
LP.pantallas = LP.pantallas || {};

LP.ui = (function () {
  "use strict";
  var U = LP.util;

  /* ---------------- Simple SVG icons (stroke) ---------------- */
  var ICON_SHAPES = {
    inicio: [
      ["path", { d: "M3 11l9-8 9 8" }],
      ["path", { d: "M5 10v10h14V10" }],
    ],
    pos: [
      ["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }],
      ["path", { d: "M7 20h10M12 16v4" }],
    ],
    ventas: [
      ["path", { d: "M6 3h12v18l-3-2-3 2-3-2-3 2z" }],
      ["path", { d: "M9 8h6M9 12h6" }],
    ],
    clientes: [
      ["circle", { cx: "9", cy: "8", r: "3.5" }],
      ["path", { d: "M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" }],
      ["path", { d: "M16 4.5a3.5 3.5 0 010 7M18 14.8c1.8.8 3 2.6 3.5 5.2" }],
    ],
    catalogo: [
      ["rect", { x: "3", y: "3", width: "7", height: "7", rx: "1" }],
      ["rect", { x: "14", y: "3", width: "7", height: "7", rx: "1" }],
      ["rect", { x: "3", y: "14", width: "7", height: "7", rx: "1" }],
      ["rect", { x: "14", y: "14", width: "7", height: "7", rx: "1" }],
    ],
    inventario: [
      ["path", { d: "M3 7l9-4 9 4-9 4z" }],
      ["path", { d: "M3 7v10l9 4 9-4V7" }],
      ["path", { d: "M12 11v10" }],
    ],
    entregas: [
      ["path", { d: "M1 6h13v10H1zM14 10h4l3 3v3h-7" }],
      ["circle", { cx: "5", cy: "18", r: "2" }],
      ["circle", { cx: "17", cy: "18", r: "2" }],
    ],
    pagos: [
      ["rect", { x: "2", y: "5", width: "20", height: "14", rx: "2" }],
      ["path", { d: "M2 10h20M6 15h4" }],
    ],
    config: [
      ["circle", { cx: "12", cy: "12", r: "3" }],
      [
        "path",
        {
          d: "M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
        },
      ],
    ],
    mas: [["path", { d: "M12 5v14M5 12h14" }]],
    menos: [["path", { d: "M5 12h14" }]],
    basura: [["path", { d: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" }]],
    lapiz: [["path", { d: "M4 20h4L19 9l-4-4L4 16z" }]],
    imprimir: [
      ["path", { d: "M6 9V3h12v6" }],
      ["rect", { x: "3", y: "9", width: "18", height: "8", rx: "2" }],
      ["path", { d: "M6 14h12v7H6z" }],
    ],
    telefono: [["path", { d: "M5 3h4l2 5-2.5 1.5a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" }]],
    mapa: [
      ["path", { d: "M12 21s-7-6.2-7-11.5A7 7 0 0112 2.5a7 7 0 017 7C19 14.8 12 21 12 21z" }],
      ["circle", { cx: "12", cy: "9.5", r: "2.5" }],
    ],
    mensaje: [["path", { d: "M4 4h16v12H8l-4 4z" }]],
    buscar: [
      ["circle", { cx: "11", cy: "11", r: "7" }],
      ["path", { d: "M20 20l-4-4" }],
    ],
    cerrar: [["path", { d: "M6 6l12 12M18 6L6 18" }]],
    check: [["path", { d: "M4 12l5 5L20 6" }]],
    alerta: [
      ["path", { d: "M12 3l10 18H2z" }],
      ["path", { d: "M12 10v4M12 17.5v.5" }],
    ],
    arriba: [["path", { d: "M12 19V5M5 12l7-7 7 7" }]],
    abajo: [["path", { d: "M12 5v14M5 12l7 7 7-7" }]],
    desplegar: [["path", { d: "M6 9l6 6 6-6" }]],
    borrarUltimo: [["path", { d: "M9 5h12v14H9l-7-7zM12 9l6 6M18 9l-6 6" }]],
    firma: [
      ["path", { d: "M3 17c3-6 5-9 7-9s-1 9 2 9 3-5 5-5 1 4 4 4" }],
      ["path", { d: "M3 21h18" }],
    ],
    menu: [["path", { d: "M4 6h16M4 12h16M4 18h16" }]],
    atras: [["path", { d: "M15 5l-7 7 7 7" }]],
    camion: [
      ["path", { d: "M1 6h13v10H1zM14 10h4l3 3v3h-7" }],
      ["circle", { cx: "5", cy: "18", r: "2" }],
      ["circle", { cx: "17", cy: "18", r: "2" }],
    ],
    descargar: [["path", { d: "M12 3v12M6 11l6 6 6-6M4 21h16" }]],
    subir: [["path", { d: "M12 21V9M6 13l6-6 6 6M4 3h16" }]],
    persona: [
      ["circle", { cx: "12", cy: "8", r: "4" }],
      ["path", { d: "M4 21c1-4 4-6 8-6s7 2 8 6" }],
    ],
  };
  /* Every read of IC.name builds a new icon: a DOM node can only be in one place. */
  var IC = {};
  Object.keys(ICON_SHAPES).forEach(function (name) {
    Object.defineProperty(IC, name, {
      enumerable: true,
      get: function () {
        return iconSvg(ICON_SHAPES[name], 20);
      },
    });
  });

  /* ---------------- Menu ---------------- */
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
  var LOWER = LP.i18n.vivo(function () {
    return [
      ["inicio", LP.t("app.1")],
      ["pos", LP.t("app.4")],
      ["ventas", LP.t("perm.h")],
      ["clientes", LP.t("pers.2"), "cliente"],
    ];
  });
  // 4th item of the menu entry (3rd in the bottom bar): vocabulary concept; if present, the name the company chose is used.

  function paintMenu(current) {
    var nav = document.getElementById("nav-lateral"),
      P = LP.permisos;
    dom.fill(
      nav,
      MENU.filter(function (m) {
        return P.puede("ver:" + m[0]);
      }).map(function (m) {
        return dom(
          "a",
          {
            href: "#/" + m[0],
            class: "nav-item" + (m[0] === current ? " activo" : ""),
            "aria-current": m[0] === current ? "page" : null,
          },
          IC[m[2]],
          dom("span", null, m[3] ? LP.voc(m[3], { plural: true, mayus: true }) : m[1])
        );
      })
    );
    var inf = document.getElementById("barra-inferior");
    var inLower = LOWER.some(function (x) {
      return x[0] === current;
    });
    dom.fill(inf, [
      LOWER.filter(function (m) {
        return P.puede("ver:" + m[0]);
      }).map(function (m) {
        return dom(
          "a",
          { href: "#/" + m[0], class: "inf-item" + (m[0] === current ? " activo" : "") },
          IC[m[0]],
          dom("span", null, m[2] ? LP.voc(m[2], { plural: true, mayus: true }) : m[1])
        );
      }),
      dom(
        "button",
        { type: "button", class: "inf-item" + (inLower ? "" : " activo"), id: "btn-mas-menu" },
        IC.menu,
        dom("span", null, LP.t("app.5"))
      ),
    ]);
    document.getElementById("btn-mas-menu").onclick = function (ev) {
      openDrawer(ev.currentTarget);
    };
    syncDrawer();
    var cfg = LP.datos.config();
    var session = P.actual();
    var sellBtn = document.getElementById("vendedor-actual");
    if (sellBtn) {
      var nameV = session ? session.nombre : cfg.vendedorActual || LP.t("app.7") + " " + LP.voc("vendedor");
      var subV = session ? session.empresa + " · " + P.perfil().nombre : LP.voc("vendedor", { mayus: true });
      // The accessible name starts with the visible text (name, then subtitle) so it satisfies WCAG 2.5.3 (label in name).
      var labelV = nameV + " " + subV + " " + LP.t(session ? "app.6" : "app.8");
      sellBtn.textContent = "";
      sellBtn.setAttribute("title", labelV);
      sellBtn.setAttribute("aria-label", labelV);
      var av = document.createElement("span");
      av.className = "vend-avatar";
      av.setAttribute("aria-hidden", "true");
      // Decorative initial drawn by CSS (attr()) so it is not part of the button's text: the visible label stays inside the accessible name.
      av.setAttribute("data-inicial", (nameV || "R").trim().charAt(0).toUpperCase());
      var info = document.createElement("span");
      info.className = "vend-info";
      var spN = document.createElement("span");
      spN.className = "vend-nombre";
      spN.textContent = nameV + " "; // trailing space (collapsed on screen) keeps "name subtitle" separated in the button text, so the accessible name can contain it
      var spS = document.createElement("span");
      spS.className = "vend-sub";
      spS.textContent = subV;
      info.appendChild(spN);
      info.appendChild(spS);
      sellBtn.appendChild(av);
      sellBtn.appendChild(info);
    }
    if (LP.a11y && LP.a11y.syncBarAccess) LP.a11y.syncBarAccess();
  }

  /* Drawer (narrow screens, and the point of sale on wide screens): focus moves into it when it opens and back to the opener when it closes. */
  var drawerOrigin = null;
  function drawerOpen() {
    return document.body.classList.contains("cajon-abierto");
  }
  function openDrawer(origin) {
    if (drawerOpen()) return;
    drawerOrigin = origin && origin.focus ? origin : document.activeElement;
    document.body.classList.add("cajon-abierto");
    syncDrawer();
    var first = document.querySelector("#nav-lateral .nav-item.activo, #nav-lateral .nav-item");
    if (first) first.focus();
  }
  /** opciones.sinFoco: the caller moves the focus itself (navigation, or a dialog opens next). */
  function closeDrawer(opciones) {
    var was = drawerOpen(),
      o = drawerOrigin;
    document.body.classList.remove("cajon-abierto");
    drawerOrigin = null;
    syncDrawer();
    if (was && o && !(opciones && opciones.sinFoco) && document.body.contains(o)) {
      try {
        o.focus();
      } catch (e) {
        /* nada */
      }
    }
  }
  /* Desktop sidebar visibility (applies to ALL routes, never forced by POS) + mobile/narrow drawer. Saved as the person's
     preference "barraOculta" (LP.prefs). */
  var BAR_KEY = "barraOculta";
  function readHiddenBar() {
    return !!(LP.prefs && LP.prefs.leer(BAR_KEY) === true);
  }
  function saveHiddenBar(hide) {
    if (!LP.prefs) return false;
    LP.prefs.guardar(BAR_KEY, hide ? true : undefined).catch(function () {});
    return true;
  }
  function isDesktop() {
    return typeof window !== "undefined" ? window.innerWidth >= 1024 : true;
  }
  function hiddenBar() {
    return document.body.classList.contains("barra-oculta");
  }
  function applyHiddenBar(hide) {
    document.body.classList.toggle("barra-oculta", !!hide);
    syncDrawer();
  }
  /* Applied while the script loads, before the first paint: applying it in iniciar() (after the async boot) made the sidebar
     show first and slide away on every reload, because .barra and .principal animate when the class changes. */
  document.body.classList.toggle("barra-oculta", readHiddenBar());
  function toggleBar(hide, moveFocus) {
    var next = hide === undefined ? !hiddenBar() : !!hide;
    if (next) closeDrawer({ sinFoco: true });
    saveHiddenBar(next);
    applyHiddenBar(next);
    if (moveFocus !== false && isDesktop()) {
      var dest = document.getElementById(next ? "btn-mostrar-barra" : "btn-ocultar-barra");
      if (dest && dest.focus) {
        try {
          dest.focus();
        } catch (e) {
          /* nada */
        }
      }
    }
    return next;
  }

  /** Keeps aria-expanded and inert in step with drawer and persistent sidebar state. */
  function syncDrawer() {
    var open = drawerOpen();
    var hidden = hiddenBar();
    var width = isDesktop();
    var btnShow = document.getElementById("btn-mostrar-barra");
    if (btnShow) btnShow.setAttribute("aria-expanded", width ? (hidden ? "false" : "true") : open ? "true" : "false");
    var btnHide = document.getElementById("btn-ocultar-barra");
    if (btnHide) btnHide.setAttribute("aria-expanded", width ? (hidden ? "false" : "true") : open ? "true" : "false");
    var btnMore = document.getElementById("btn-mas-menu");
    if (btnMore) btnMore.setAttribute("aria-expanded", open ? "true" : "false");
    ["principal", "barra-inferior"].forEach(function (id) {
      var e = document.getElementById(id);
      if (e) e.inert = open;
    });
  }
  function bindDrawer() {
    var bo = document.getElementById("btn-ocultar-barra");
    if (bo) {
      bo.onclick = function () {
        if (isDesktop()) toggleBar(true);
        else closeDrawer();
      };
    }
    var bm = document.getElementById("btn-mostrar-barra");
    if (bm) {
      bm.onclick = function () {
        if (isDesktop()) toggleBar(false);
        else openDrawer(bm);
      };
    }
    if (typeof MutationObserver !== "undefined")
      new MutationObserver(syncDrawer).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    // Tab stays inside the open drawer
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Tab" || !drawerOpen() || modalStack.length) return;
      var drawer = document.getElementById("barra");
      var f = Array.prototype.filter.call(drawer.querySelectorAll("a[href], button:not([disabled])"), function (e) {
        return e.offsetParent !== null;
      });
      if (!f.length) return;
      var first = f[0],
        last = f[f.length - 1];
      if (!drawer.contains(document.activeElement)) {
        ev.preventDefault();
        first.focus();
      } else if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    });
  }

  /** Pick the current seller (tapped at the bottom of the sidebar). */
  function chooseSeller() {
    closeDrawer({ sinFoco: true });
    var cfg = LP.datos.config();
    var m = modal({
      titulo: LP.t("app.9"),
      contenido: dom(
        "div",
        { class: "lista-opciones" },
        cfg.vendedores.map(function (v) {
          return dom(
            "button",
            { type: "button", class: "opcion-grande" + (v === cfg.vendedorActual ? " activo" : ""), "data-v": v },
            IC.persona,
            dom("span", null, v)
          );
        })
      ),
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
    onEvent(m.el, "click", "[data-v]", function (b) {
      cfg.vendedorActual = b.getAttribute("data-v");
      LP.datos.guardarConfig(cfg);
      m.cerrar();
      paintMenu(currentRoute.nombre);
      toast(LP.voc("vendedor", { mayus: true }) + ": " + cfg.vendedorActual, { tipo: "info" });
    });
  }

  /* ---------------- Header + status chip ---------------- */
  /** onClick(button, action): optional, receives taps on the header's [data-a] buttons. */
  function heading(title, subtitle, actionsNode, onClick) {
    document.getElementById("titulo").textContent = title;
    document.getElementById("subtitulo").textContent = subtitle || "";
    var acc = document.getElementById("acciones-encabezado");
    dom.fill(acc, actionsNode || null);
    if (LP.guia && LP.guia.mountHeaderHelp) LP.guia.mountHeaderHelp();
    acc.onclick = onClick
      ? function (ev) {
          var b = ev.target.closest ? ev.target.closest("[data-a]") : null;
          if (b) onClick(b, b.getAttribute("data-a"));
        }
      : null;
    document.title = LP.marca ? LP.marca.titulo(LP.datos.config()) : LP.t("app.b");
    measureHeading();
  }
  /** Stores the header's height in --alto-enc (used by the Point of Sale's fixed column). */
  function measureHeading() {
    var e = document.querySelector(".encabezado");
    if (e) document.documentElement.style.setProperty("--alto-enc", e.offsetHeight + "px");
  }
  window.addEventListener("resize", function () {
    measureHeading();
  });
  if (typeof ResizeObserver !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      var e = document.querySelector(".encabezado");
      if (e) new ResizeObserver(measureHeading).observe(e);
    });
  }

  /* Online-only: nothing is kept on the device. The chip says whether changes reach Routero (online), are impossible right now
     (offline) or only live in this tab (local mode without a Routero session: tests and local development). */
  function paintChip() {
    var chip = document.getElementById("chip-estado");
    if (!chip) return;
    var syncText = "";
    var online = navigator.onLine !== false;
    var routero = !!(LP.syncEntidad && LP.syncEntidad.activo());
    var text, className;
    if (!online) {
      text = LP.t("app.c");
      className = "peligro";
    } else if (!routero) {
      text = LP.t("app.d");
      className = "info";
    } else {
      text = LP.t("app.e");
      className = "ok";
    }
    chip.className = "chip-estado " + className;
    dom.fill(chip, [dom("span", { class: "punto" }), dom("span", null, text)]);
    chip.setAttribute("data-estado", className);
    if (routero) {
      // Routero mode: per-entity queue (pending, conflicts, rejections)
      var b2 = document.createElement("button");
      b2.type = "button";
      b2.className = "btn";
      b2.textContent = LP.syncEntidad.texto();
      b2.id = "sync-chip";
      b2.onclick = LP.syncEntidad.panel;
      chip.appendChild(b2);
      syncText = b2.textContent;
    }
    if (LP.a11y) LP.a11y.estado({ clase: className, enLinea: online, sync: syncText, texto: chip.textContent }); // notice for screen readers only when something important changes
  }

  /* ---------------- Event delegation ---------------- */
  /** al(raiz, "click", "[data-a]", fn(elemento, evento)) */
  function onEvent(root, type, selector, fn) {
    root.addEventListener(type, function (ev) {
      var t = ev.target.closest ? ev.target.closest(selector) : null;
      if (t && root.contains(t)) fn(t, ev);
    });
  }

  /* ---------------- Modales ---------------- */
  var modalStack = [],
    nModal = 0;
  /**
   * modal({ titulo, contenido (what dom() accepts: a node, a text or a list of them), botones:[{texto, clase, accion(el) → false to keep open}], tam:"normal"|"grande"|"completo",
   *         alMontar(el), alCerrar() })
   */
  function modal(op) {
    var layer = document.createElement("div"),
      titleId = "modal-titulo-" + ++nModal,
      dialog = document.createElement("div"),
      body = document.createElement("div"),
      cross = null;
    layer.className = "modal-capa";
    dialog.className = "modal modal-" + (op.tam || "normal") + (op.compacto ? " modal-compacto" : "");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);
    var title = document.createElement("h2");
    title.id = titleId;
    title.textContent = op.titulo || "";
    body.className = "modal-cuerpo";
    dom.fill(body, op.contenido);
    if (op.compacto) {
      // compact variant: no header bar; the icon (danger only) and the title live inside the body, before the text
      body.insertBefore(title, body.firstChild);
      if (op.peligro) {
        var icon = document.createElement("div");
        icon.className = "icono-peligro";
        icon.setAttribute("aria-hidden", "true");
        icon.appendChild(iconSvg(TOAST_SHAPES.aviso, 20));
        body.insertBefore(icon, title);
      }
      dialog.appendChild(body);
    } else {
      var header = document.createElement("div");
      header.className = "modal-cab";
      cross = document.createElement("button");
      cross.type = "button";
      cross.className = "btn-icono modal-x";
      cross.setAttribute("aria-label", LP.t("sync.12"));
      dom.fill(cross, IC.cerrar);
      header.append(title, cross);
      dialog.append(header, body);
    }
    if (op.botones && op.botones.length) {
      var footer = document.createElement("div");
      footer.className = "modal-pie";
      op.botones.forEach(function (b, i) {
        var bt = document.createElement("button");
        bt.type = "button";
        bt.className = "btn " + (b.clase || "btn-secundario");
        bt.setAttribute("data-boton", String(i));
        if (b.id) bt.id = b.id;
        bt.textContent = b.texto;
        footer.appendChild(bt);
      });
      dialog.appendChild(footer);
    }
    layer.appendChild(dialog);
    if (LP.guia) LP.guia.cerrar(); // a dialog on top of a tour: the tour steps aside (it can be replayed from the header)
    var layers = document.getElementById("capa-modales");
    // a dialog still fading out leaves right away: a new one on top never coexists with a ghost of the last one
    Array.prototype.slice.call(layers.querySelectorAll(".modal-capa.cerrando")).forEach(function (old) {
      old.parentNode.removeChild(old);
    });
    layers.appendChild(layer);
    document.body.classList.add("con-modal");
    var api = {
      el: dialog,
      cerrar: function () {
        if (!layer.parentNode || layer.classList.contains("cerrando")) return;
        modalStack = modalStack.filter(function (x) {
          return x !== api;
        });
        if (!modalStack.length) document.body.classList.remove("con-modal");
        // exit transition, then the element leaves the DOM (immediately with reduced motion)
        var remove = function () {
          if (layer.parentNode) layer.parentNode.removeChild(layer);
        };
        if (LP.a11y && LP.a11y.movimientoReducido()) remove();
        else {
          layer.classList.add("cerrando");
          layer.inert = true; // it is leaving: no second tap or Enter reaches its buttons
          layer.setAttribute("aria-hidden", "true"); // ...and assistive technology ignores it
          // ...and a dialog opened right away may reuse its ids: getElementById must find the new one
          layer.querySelectorAll("[id]").forEach(function (e) {
            e.removeAttribute("id");
          });
          dialog.addEventListener("transitionend", function (ev) {
            if (ev.target === dialog) remove();
          });
          setTimeout(remove, 170); // --dur-1 (120ms) + 50ms safety
        }
        if (op.alCerrar) op.alCerrar();
        // a screen refresh that waited for the dialogs (sync brought the final ticket number while the receipt was open) runs now
        if (!modalStack.length) document.dispatchEvent(new CustomEvent("lp:sin-modales"));
      },
    };
    modalStack.push(api);
    if (cross) cross.onclick = api.cerrar;
    layer.addEventListener("click", function (ev) {
      if (ev.target === layer && !op.fijo) api.cerrar();
    });
    onEvent(layer, "click", "[data-boton]", function (b) {
      if (b.disabled) return;
      var bt = op.botones[+b.getAttribute("data-boton")];
      var r = bt.accion ? bt.accion(api.el, api) : undefined;
      if (r && typeof r.then === "function") {
        // while the action runs, the button says so (aria-busy: an indeterminate bar along its edge, see .btn[aria-busy]) and
        // is disabled, so a second tap (double click, slow network) never saves twice
        b.setAttribute("aria-busy", "true");
        b.disabled = true;
        var ready = function (x) {
          b.removeAttribute("aria-busy");
          b.disabled = false;
          // the dialog stays open: disabling the button dropped the focus to the page, give it back
          if (x === false && b.isConnected && (!document.activeElement || document.activeElement === document.body))
            b.focus();
        };
        r.then(ready, function () {
          ready(false);
        });
        r.then(function (x) {
          if (x !== false) api.cerrar();
        });
      } else if (r !== false) api.cerrar();
    });
    if (op.alMontar) op.alMontar(api.el, api);
    // focus now, not on a timer: a late focus() would pull the cursor back to this field while the person (or a slow
    // device catching up) is already typing in another one
    var first = api.el.querySelector("[data-autofocus]");
    if (first) first.focus();
    return api;
  }
  function closeModals() {
    modalStack.slice().forEach(function (m) {
      m.cerrar();
    });
  }
  /* Escape closes the top dialog. Registered on load (not in iniciar) so it also works before signing in (Accessibility window). */
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    if (modalStack.length) modalStack[modalStack.length - 1].cerrar();
    else if (drawerOpen()) closeDrawer();
  });

  /** Our own confirmation. Returns Promise<boolean>. */
  function confirm(text, op) {
    op = op || {};
    return new Promise(function (ok) {
      var answered = false;
      modal({
        titulo: op.titulo || LP.t("app.g"),
        compacto: true,
        peligro: !!op.peligro,
        contenido: [dom("p", { class: "texto-confirmar" }, text), op.extraNode || null],
        botones: [
          {
            texto: op.textoNo || LP.t("app.a"),
            accion: function () {
              answered = true;
              ok(false);
            },
          },
          {
            texto: op.textoSi || LP.t("app.h"),
            clase: op.peligro ? "btn-peligro" : "btn-primario",
            accion: function (el) {
              if (op.validar && !op.validar(el)) return false;
              answered = true;
              ok(true);
            },
          },
        ],
        alCerrar: function () {
          if (!answered) ok(false);
        },
      });
    });
  }
  /** Informational notice with a single button. */
  function notify(text, title) {
    return new Promise(function (ok) {
      modal({
        titulo: title || LP.t("app.i"),
        compacto: true,
        contenido: dom("p", { class: "texto-confirmar" }, text),
        botones: [{ texto: LP.t("app.j"), clase: "btn-primario" }],
        alCerrar: ok,
      });
    });
  }

  /* ---------------- Toasts ---------------- */
  /** Default visible time per type (ms). `op.ms` overrides; accessibility aids double it (LP.a11y.tiempoAviso). */
  var TOAST_DURATION = { ok: 2500, info: 3500, aviso: 4500, peligro: 6000 };
  var UNDO_TOAST_DURATION = 6000;
  /** Toast icons as SVG shapes, built with DOM calls (no markup strings): [tag, attributes]. */
  // pathLength 1: the stroke is drawn from 0 to 1 whatever its real length
  var DONE_SHAPES = [
    ["circle", { cx: 12, cy: 12, r: 10, pathLength: 1 }],
    ["path", { d: "M7.5 12.5l3 3 6-6.5", pathLength: 1 }],
  ];
  var TOAST_SHAPES = {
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
  var CLOSE_SHAPES = [["path", { d: "M6 6l12 12M18 6L6 18" }]];
  function iconSvg(shapes, size) {
    var NS = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(NS, "svg");
    s.setAttribute("class", "ic");
    s.setAttribute("width", size);
    s.setAttribute("height", size);
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", 2);
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    shapes.forEach(function (f) {
      var e = document.createElementNS(NS, f[0]);
      Object.keys(f[1]).forEach(function (k) {
        e.setAttribute(k, f[1][k]);
      });
      s.appendChild(e);
    });
    return s;
  }
  function withoutMotion() {
    return !!(
      (LP.a11y && LP.a11y.movimientoReducido && LP.a11y.movimientoReducido()) ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)
    );
  }
  /* ---------------- Things that move on screen ----------------
     The state is always final before anything moves: these only draw how it got there, and with reduced motion they draw nothing. */
  var MOVE_DURATION = 180, // --dur-2
    LIFT_DURATION = 260, // --dur-3
    MOVE_CURVE = "cubic-bezier(0.65, 0, 0.35, 1)"; // --curva-move
  /**
   * Runs `change` and slides the elements of `selector` that stayed to their new place. They are matched by data-v when the screen
   * is drawn again, or by being the same element. `lifted` (a data-v) is the one the person moved: it rises first and passes over the rest.
   */
  function settle(root, selector, change, lifted) {
    if (withoutMotion()) return change();
    var identity = function (e) {
      return e.getAttribute("data-v") || e;
    };
    var before = new Map();
    root.querySelectorAll(selector).forEach(function (e) {
      before.set(identity(e), e.getBoundingClientRect());
    });
    change();
    root.querySelectorAll(selector).forEach(function (e) {
      var was = before.get(identity(e));
      if (!was) return;
      var now = e.getBoundingClientRect(),
        dy = was.top - now.top;
      // another column or a list that scrolled away: a long trip says nothing
      if (Math.abs(dy) < 1 || Math.abs(was.left - now.left) > 1 || Math.abs(dy) > window.innerHeight) return;
      if (e.getAttribute("data-v") !== lifted || !lifted) {
        e.animate([{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], {
          duration: lifted ? LIFT_DURATION : MOVE_DURATION,
          easing: MOVE_CURVE,
        });
        return;
      }
      e.classList.add("is-lifted");
      e.animate(
        [
          { transform: "translateY(" + dy + "px)" },
          { transform: "translateY(" + dy + "px) scale(1.02)", offset: 0.2 },
          { transform: "translate(6px, " + dy / 2 + "px) scale(1.02)", offset: 0.6 },
          { transform: "none" },
        ],
        { duration: LIFT_DURATION, easing: MOVE_CURVE }
      ).onfinish = function () {
        e.classList.remove("is-lifted");
      };
    });
  }
  /** Runs `change`, which takes `row` out of its list, and leaves a lifeless copy that folds in its place so the list closes the gap. */
  function foldAway(row, change) {
    if (!row || withoutMotion()) return change();
    var list = row.parentNode,
      place = Array.prototype.indexOf.call(list.children, row),
      height = row.offsetHeight,
      kind = row.classList[0],
      copy = row.cloneNode(true);
    change();
    if (!list.isConnected || !list.querySelector("." + kind)) return; // it was the last one: the empty state is already there
    copy.querySelectorAll("button, a").forEach(function (b) {
      b.removeAttribute("data-a");
    });
    copy.removeAttribute("data-i");
    copy.className = kind + "-leaving";
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    list.insertBefore(copy, list.children[place] || null);
    copy.animate(
      [
        { height: height + "px", opacity: 1 },
        { opacity: 0, offset: 0.6 },
        { height: 0, opacity: 0 },
      ],
      { duration: MOVE_DURATION, easing: MOVE_CURVE }
    ).onfinish = function () {
      copy.remove();
    };
  }
  /** Puts an amount in `el`; each digit that changed rolls into its place, upward when the amount grows. The text is the new one at once. */
  function rollTo(el, text) {
    var old = el.textContent;
    if (old === text) return;
    el.textContent = text;
    el.classList.remove("rolling");
    el._rolling = null;
    if (!old || withoutMotion() || !el.offsetParent) return;
    var value = function (s) {
      return +s.replace(/\D/g, "");
    };
    var from = value(text) > value(old) ? 1 : -1,
      last = null;
    var pieces = text.split("").map(function (c, i) {
      var previous = old[old.length - text.length + i];
      if (c === previous || !/\d/.test(c)) return c;
      var digit = document.createElement("span");
      digit.className = "roll-digit";
      digit.setAttribute("data-previous", /\d/.test(previous || "") ? previous : "");
      digit.style.setProperty("--previous-at", -from * 100 + "%");
      digit.textContent = c;
      return digit;
    });
    el.replaceChildren.apply(el, pieces);
    el.querySelectorAll(".roll-digit").forEach(function (d) {
      last = d.animate([{ transform: "translateY(" + from * 100 + "%)" }, { transform: "none" }], {
        duration: MOVE_DURATION,
        easing: MOVE_CURVE,
      });
    });
    if (!last) return;
    el.classList.add("rolling");
    el._rolling = last;
    last.onfinish = function () {
      if (el._rolling !== last) return;
      el.textContent = text;
      el.classList.remove("rolling");
    };
  }
  function button(className, text) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = text;
    return b;
  }

  /**
   * The ONE toast. Types: ok (default), info, aviso, peligro. Options: grupo (a new toast replaces the previous one of
   * its group), deshacer (Undo callback, adds a draining progress bar), titulo (bold first line), accion {texto, fn}
   * (a second button, e.g. "View"), done (a sale, a payment or a delivery was finished: the check draws itself), ms (visible time), fijo (no timer: stays until its action or X is used). Tap on the card closes it; hover/touch/focus pauses the timer.
   */
  function toast(text, op) {
    op = op || {};
    var cont = document.getElementById("toasts");
    var type = TOAST_SHAPES[op.tipo] ? op.tipo : "ok";
    var live = function (x) {
      return !x.classList.contains("saliendo");
    };
    if (op.grupo)
      Array.prototype.slice.call(cont.children).forEach(function (x) {
        if (x.getAttribute("data-grupo") === op.grupo) cont.removeChild(x);
      }); // a new one replaces the last of its group
    var base = op.ms || (op.deshacer ? UNDO_TOAST_DURATION : TOAST_DURATION[type]);
    var lasts = LP.a11y ? LP.a11y.tiempoAviso(base) : base; // with accessibility aids on it lasts twice as long
    var still = withoutMotion();

    var t = document.createElement("div");
    if (op.grupo) t.setAttribute("data-grupo", op.grupo);
    t.className = "toast " + type;
    t.setAttribute("role", type === "peligro" || type === "aviso" ? "alert" : "status");
    var ic = document.createElement("span");
    ic.className = "toast-ic" + (op.done ? " toast-done" : "");
    ic.appendChild(op.done ? iconSvg(DONE_SHAPES, 32) : iconSvg(TOAST_SHAPES[type], 20));
    var body = document.createElement("span");
    body.className = "toast-cuerpo";
    if (op.titulo) {
      var title = document.createElement("strong");
      title.className = "toast-titulo";
      title.textContent = op.titulo;
      body.appendChild(title);
    }
    var tx = document.createElement("span");
    tx.className = "toast-texto";
    tx.textContent = text;
    body.appendChild(tx);
    t.appendChild(ic);
    t.appendChild(body);

    // the others close the gap it leaves
    var leave = function (x) {
      setTimeout(function () {
        if (!x.parentNode) return;
        settle(cont, ".toast", function () {
          cont.removeChild(x);
        });
      }, 150);
    };
    var tempo = { id: 0, desde: 0, resta: lasts };
    var remove = function () {
      if (!t.parentNode || !live(t)) return;
      clearTimeout(tempo.id);
      if (still) {
        t.parentNode.removeChild(t);
        return;
      }
      t.classList.add("saliendo");
      leave(t);
    };
    var arrancar = function () {
      tempo.desde = Date.now();
      tempo.id = setTimeout(remove, tempo.resta);
      t.classList.remove("en-pausa");
    };
    var pause = function () {
      if (op.fijo || !tempo.id || !live(t)) return;
      clearTimeout(tempo.id);
      tempo.id = 0;
      tempo.resta = Math.max(400, tempo.resta - (Date.now() - tempo.desde));
      t.classList.add("en-pausa");
    };
    var resume = function () {
      if (!op.fijo && !tempo.id && live(t) && t.parentNode) arrancar();
    };

    if (op.accion && op.accion.fn) {
      var a = button("toast-accion", op.accion.texto);
      a.onclick = function () {
        remove();
        op.accion.fn();
      };
      t.appendChild(a);
    }
    if (op.deshacer) {
      var d = button("toast-deshacer", LP.t("app.k"));
      d.onclick = function () {
        remove();
        op.deshacer();
      };
      t.appendChild(d);
    }
    if (op.fijo || type === "aviso" || type === "peligro" || base >= 5000) {
      var x = button("toast-cerrar", "");
      x.setAttribute("aria-label", LP.t("toast.cerrar"));
      x.appendChild(iconSvg(CLOSE_SHAPES, 18));
      t.appendChild(x);
    }
    if (op.deshacer && !still) {
      var bar = document.createElement("span");
      bar.className = "toast-barra";
      bar.style.animationDuration = lasts + "ms";
      t.appendChild(bar);
    }
    t.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest(".toast-deshacer, .toast-accion")) return;
      if (op.fijo && !(e.target.closest && e.target.closest(".toast-cerrar"))) return; // a persistent toast only goes with its X
      remove();
    });
    ["pointerenter", "focusin"].forEach(function (n) {
      t.addEventListener(n, pause);
    });
    ["pointerleave", "focusout"].forEach(function (n) {
      t.addEventListener(n, resume);
    });

    // While a modal is open its buttons sit at the bottom (or are a bottom sheet): the stack goes to the top instead.
    cont.classList.toggle("sobre-modal", document.body.classList.contains("con-modal"));
    settle(cont, ".toast", function () {
      cont.appendChild(t);
    });
    var vivas = Array.prototype.filter.call(cont.children, live);
    while (vivas.length > 3) {
      // at most 3 at a time: the oldest leaves
      var old = vivas.shift();
      old.classList.add("saliendo");
      if (still) cont.removeChild(old);
      else leave(old);
    }
    if (!op.fijo) arrancar();
  }

  /**
   * The ONE place that tells the person Routero's server refused or failed a write (sync queue, brand, customization...).
   * A read-only/expired subscription gets its own message; anything else says "Could not save" plus the server's text.
   * One toast group: a burst of failures shows a single toast.
   */
  function serverNotice(err) {
    if (typeof document === "undefined" || !document.getElementById("toasts")) return;
    var message = String((err && (err.message || err.msg)) || err || "").trim();
    var readOnly = /subscription is read-only/i.test(message),
      hasSales = /^tiene ventas$/i.test(message); // a delete refused because sales this device does not hold reference the pack
    toast(
      readOnly
        ? LP.t("srv.soloLectura")
        : hasSales
          ? LP.t("srv.tieneVentas")
          : LP.t("srv.noGuardado", { mensaje: message || LP.t("sy.c") }),
      {
        tipo: "peligro",
        grupo: "servidor",
      }
    );
  }

  /* ---------------- Router ---------------- */
  var currentRoute = { nombre: "", args: [], query: {} };
  function readHash() {
    var h = (location.hash || "").replace(/^#\/?/, "");
    var parts = h.split("?");
    var secs = parts[0].split("/").filter(Boolean).map(U.decodeURISeguro);
    var q = Object.create(null);
    (parts[1] || "").split("&").forEach(function (kv) {
      if (!kv) return;
      var eq = kv.indexOf("=");
      var rawK = eq >= 0 ? kv.slice(0, eq) : kv;
      var rawV = eq >= 0 ? kv.slice(eq + 1) : "";
      var k = U.decodeURISeguro(rawK);
      if (U.claveSegura(k)) q[k] = U.decodeURISeguro(rawV);
    });
    return { nombre: secs[0] || "inicio", args: secs.slice(1), query: q };
  }
  function go(route) {
    var h = "#/" + route.replace(/^#?\/?/, "");
    if (location.hash === h) show();
    else location.hash = h;
  }
  function show() {
    closeModals();
    closeDrawer({ sinFoco: true });
    var r = readHash();
    var p = LP.pantallas[r.nombre];
    if (!p) {
      r = { nombre: "inicio", args: [], query: {} };
      p = LP.pantallas.inicio;
    }
    if (!LP.permisos.puedeRuta(r)) {
      // route forbidden for this role: notice and back to their screen
      var target = LP.permisos.puede("ver:" + r.nombre) ? r.nombre : LP.permisos.inicio();
      toast(LP.t("app.l"), { tipo: "aviso" });
      if (location.hash === "#/" + target) {
        r = { nombre: target.split("/")[0], args: target.split("/").slice(1), query: {} };
        p = LP.pantallas[r.nombre];
      } else {
        location.replace("#/" + target);
        return;
      }
    }
    currentRoute = r;
    paintMenu(p.menu || r.nombre);
    var cont = document.getElementById("contenido");
    var newOne = cont.cloneNode(false); // clean container: no old listeners
    var animate = !(LP.a11y && LP.a11y.movimientoReducido());
    if (animate) newOne.classList.add("entrando");
    cont.parentNode.replaceChild(newOne, cont);
    document.body.setAttribute("data-pantalla", r.nombre);
    try {
      p.render(newOne, r.args, r.query);
    } catch (e) {
      newOne.textContent = "";
      var errBox = document.createElement("div");
      errBox.className = "tarjeta vacio";
      errBox.setAttribute("role", "alert");
      var errTitle = document.createElement("h3");
      errTitle.textContent = LP.t("app.m");
      var errMsg = document.createElement("p");
      errMsg.className = "sub";
      errMsg.textContent = e && e.message ? String(e.message) : String(e || "");
      errBox.append(errTitle, errMsg, LP.errorPantalla.enlace(e));
      newOne.appendChild(errBox);
      if (window.console) console.error(e);
    }
    enhanceTabs(newOne);
    document.getElementById("principal").scrollTop = 0;
    window.scrollTo(0, 0);
    if (animate)
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          newOne.classList.remove("entrando");
        });
      });
    LP.guia.onShow(r.nombre);
  }
  /** Redraws the current screen (after saving something). */
  function refresh() {
    var y = document.getElementById("principal").scrollTop;
    show();
    document.getElementById("principal").scrollTop = y;
  }

  /* ---------------- Template helpers ---------------- */
  /** Status badge: ALWAYS with text (never color alone). */
  function badge(text, type) {
    return dom("span", { class: "insignia " + (type || "neutro") }, text);
  }
  /** "Provisional" mark for a ticket or receipt whose final number hasn't arrived from the server yet (empty if it's already final). */
  function provisional(isProvisional) {
    return isProvisional ? [" ", dom("span", { class: "insignia aviso", title: LP.t("app.n") }, LP.t("app.s"))] : null;
  }
  function paymentBadge(state) {
    if (state === "Pagado") return badge(LP.t.val("Pagado"), "ok");
    if (state === "Parcial") return badge(LP.t.val("Parcial"), "aviso");
    if (state === "Pendiente") return badge(LP.t.val("Pendiente"), "peligro");
    return null;
  }
  var DELIVERY_STATES = LP.i18n.vivo(function () {
    return {
      pendiente: [LP.t.val("Pendiente"), "neutro"],
      en_camino: [LP.t("app.o"), "info"],
      entregado: [LP.t("app.p"), "ok"],
      no_entregado: [LP.t("app.q"), "peligro"],
    };
  });
  function deliveryBadge(e) {
    var x = DELIVERY_STATES[e] || ["—", "neutro"];
    return badge(x[0], x[1]);
  }

  function empty(title, text, buttonNode) {
    return dom("div", { class: "vacio" }, dom("h3", null, title), dom("p", { class: "sub" }, text), buttonNode || null);
  }
  /** <option>s from a list */
  function options(list, current, emptyText) {
    return [
      emptyText !== undefined ? dom("option", { value: "" }, emptyText) : null,
      list.map(function (o) {
        var v = typeof o === "object" ? o.v : o,
          t = typeof o === "object" ? o.t : o;
        return dom("option", { value: v, selected: String(v) === String(current) }, t);
      }),
    ];
  }
  function truckName(id) {
    var c = (LP.datos.config().camiones || []).find(function (x) {
      return x.id === id;
    });
    return c ? c.nombre : LP.t("app.r");
  }
  /** Reads a form: { name: value } */
  function enhanceTabs(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll(".pestanas").forEach(function (bar) {
      if (bar._scrollCueBound) return;
      bar._scrollCueBound = true;
      function update() {
        var max = Math.max(0, bar.scrollWidth - bar.clientWidth);
        bar.classList.toggle("hay-izq", bar.scrollLeft > 4);
        bar.classList.toggle("hay-der", max - bar.scrollLeft > 4);
      }
      bar.addEventListener("scroll", update, { passive: true });
      if (typeof window.addEventListener === "function") window.addEventListener("resize", update);
      requestAnimationFrame(function () {
        var active = bar.querySelector("button.activo");
        if (active && typeof active.scrollIntoView === "function" && bar.scrollWidth > bar.clientWidth + 4) {
          try {
            active.scrollIntoView({ block: "nearest", inline: "center", behavior: "auto" });
          } catch (e) {
            /* navegadores antiguos */
          }
        }
        update();
      });
    });
  }

  /** Rows with the shape of a list that is on its way from the server. Decorative: the text next to it is what gets read aloud. */
  function skeletonRows(n) {
    var rows = [];
    for (var i = 0; i < n; i++)
      rows.push(
        dom(
          "div",
          { class: "esqueleto-tarjeta" },
          dom("span", { class: "esqueleto esqueleto-ancho" }),
          dom("span", { class: "esqueleto esqueleto-corto" })
        )
      );
    return dom("div", { class: "esqueleto-cuerpo", "aria-hidden": "true" }, rows);
  }
  /** Whether this person's role opens the screen of an address ("#/ventas/123"): a link that would answer "no permission" isn't drawn. */
  function opens(href) {
    var parts = href.replace(/^#\//, "").split("?")[0].split("/");
    return LP.permisos.puedeRuta({ nombre: parts[0], args: parts.slice(1), query: {} });
  }
  /** A link to `href`, or the same content without the link when this person's role can't open it. */
  function link(href, props, children) {
    return opens(href) ? dom("a", Object.assign({ href: href }, props), children) : dom("div", props, children);
  }
  function readForm(el) {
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
  var PILL_GROUP_SELECTOR = ".segmentado"; // tabs (.pestanas) change screen (Inventory) or the whole card (sign-in): no glide there
  var PILL_DURATION = 280;
  /** The group's own buttons (direct children), and its pill while one travels. */
  function buttonsOf(g) {
    return Array.prototype.filter.call(g.children, function (c) {
      return c.tagName === "BUTTON";
    });
  }
  function activeOf(g) {
    return (
      buttonsOf(g).filter(function (c) {
        return c.classList.contains("activo");
      })[0] || null
    );
  }
  function pillOf(g) {
    return (
      Array.prototype.filter.call(g.children, function (c) {
        return c.classList.contains("pildora");
      })[0] || null
    );
  }
  /** Where the pill is drawn now (viewport x of its left and right edges): mid-glide, its current clipped edges. */
  function visibleEdges(g, active) {
    var p = pillOf(g);
    if (p) {
      var m = /inset\(\s*[\d.]+px\s+([\d.]+)px\s+[\d.]+px\s+([\d.]+)px/.exec(getComputedStyle(p).clipPath || "");
      var r = p.getBoundingClientRect();
      if (m)
        return {
          left: r.left + parseFloat(m[2]),
          right: r.right - parseFloat(m[1]),
          top: active.getBoundingClientRect().top,
          height: active.offsetHeight,
        };
    }
    var a = active.getBoundingClientRect();
    return { left: a.left, right: a.right, top: a.top, height: a.height };
  }
  function stopPill(g) {
    if (g._pildora) {
      g._pildora.cancel(); // its oncancel removes the pill and the class
      g._pildora = null;
    }
  }
  /** Ease-in-out (sine): it starts and lands softly, like everything that moves from one place on screen to another. */
  function soft(x) {
    x = Math.min(1, Math.max(0, x));
    return 0.5 - Math.cos(Math.PI * x) / 2;
  }
  function slidePill(g, since, newOne) {
    var until = newOne.getBoundingClientRect();
    // a wrapped group (option on another line) or a layout that moved: no glide, the option simply lights up
    if (Math.abs(until.top - since.top) > 2 || Math.abs(until.height - since.height) > 2) return;
    if (Math.abs(until.left - since.left) < 1 && Math.abs(until.right - since.right) < 1) return;
    stopPill(g);
    // the option's resting look: with its own transition off, so a background that is still fading in reads as its end value
    newOne.style.transition = "none";
    var cs = getComputedStyle(newOne);
    var color = cs.backgroundColor,
      shadow = cs.boxShadow,
      radio = parseFloat(cs.borderTopLeftRadius) || 0;
    newOne.style.transition = "";
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)") return;
    g.classList.remove("pildora-llega");
    g.classList.add("pildora-viaja"); // from now on the option's own background is off and not animated
    var gr = g.getBoundingClientRect();
    var left = Math.min(since.left, until.left),
      right = Math.max(since.right, until.right),
      width = right - left;
    var p = document.createElement("span");
    p.className = "pildora";
    p.setAttribute("aria-hidden", "true");
    var height = until.height;
    p.style.left = left - gr.left - g.clientLeft + g.scrollLeft + "px";
    p.style.top = until.bottom - height - gr.top - g.clientTop + g.scrollTop + "px";
    p.style.width = width + "px";
    p.style.height = height + "px";
    p.style.background = color;
    p.style.boxShadow = shadow;
    var toRight = until.left > since.left;
    var boxes = [];
    for (var i = 0; i <= 12; i++) {
      var t = i / 12;
      var leader = soft(t / 0.8), // the leading edge arrives first...
        queue = soft((t - 0.16) / 0.84); // ...the trailing edge starts a beat later and catches up
      var l = toRight
        ? since.left + (until.left - since.left) * queue
        : since.left + (until.left - since.left) * leader;
      var r = toRight
        ? since.right + (until.right - since.right) * leader
        : since.right + (until.right - since.right) * queue;
      boxes.push({
        clipPath:
          "inset(0px " + (right - r).toFixed(2) + "px 0px " + (l - left).toFixed(2) + "px round " + radio + "px)",
      });
    }
    g.appendChild(p);
    var anim = p.animate(boxes, { duration: PILL_DURATION, easing: "linear" });
    var end = function () {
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
    anim.onfinish = end;
    anim.oncancel = end;
    g._pildora = anim;
  }
  document.addEventListener(
    "click",
    function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
      var g = b && b.parentElement;
      if (!g || !g.matches(PILL_GROUP_SELECTOR) || b.classList.contains("activo")) return;
      if (withoutMotion() || document.documentElement.hasAttribute("data-a11y-contraste")) return;
      var old = activeOf(g);
      if (!old) return;
      var since = visibleEdges(g, old);
      var index = Array.prototype.indexOf.call(document.querySelectorAll(PILL_GROUP_SELECTOR), g);
      var howMany = buttonsOf(g).length;
      requestAnimationFrame(function () {
        // the screen's handler has run: same group, or the one that replaced it in the same place when it re-rendered
        var g2 = g.isConnected ? g : document.querySelectorAll(PILL_GROUP_SELECTOR)[index];
        if (!g2 || buttonsOf(g2).length !== howMany) return;
        var newOne = activeOf(g2);
        if (newOne) slidePill(g2, since, newOne);
      });
    },
    true
  );

  /* ---------------- Arranque ---------------- */
  function start() {
    document.getElementById("vendedor-actual").onclick = chooseSeller;
    document.getElementById("cajon-fondo").onclick = function () {
      closeDrawer();
    };
    bindDrawer();
    window.addEventListener("hashchange", show);
    window.addEventListener("resize", syncDrawer);
    window.addEventListener("online", paintChip);
    window.addEventListener("offline", paintChip);
    LP.datos.alCambiar(function (type) {
      if (type === "datos") {
        if (LP.marca) LP.marca.aplicar();
        if (LP.pers) LP.pers.refrescar();
      }
    });
    if (LP.prefs)
      LP.prefs.alCambiar(function (key) {
        if (key === null) applyHiddenBar(readHiddenBar()); // the person's preferences just arrived from the server
      });
    paintChip();
    show();
  }

  /**
   * Round "?" button that explains a field: what it is and what it's connected to. All with DOM (rule 9).
   * The texts live in i18n as ayuda.<key> (what it is) and ayuda.<key>.c (what it connects to).
   */
  function help(key, field) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn-ayuda";
    b.textContent = "?";
    b.setAttribute("aria-label", LP.t("ayuda.abrir", { campo: field }));
    b.addEventListener("click", function () {
      modal({
        titulo: field,
        botones: [{ texto: LP.t("ayuda.entendido"), clase: "btn-primario" }],
        alMontar: function (m) {
          var body = m.querySelector(".modal-cuerpo"),
            what = document.createElement("p"),
            con = document.createElement("p"),
            title = document.createElement("strong");
          what.textContent = LP.t("ayuda." + key);
          title.textContent = LP.t("ayuda.conecta") + ": ";
          con.append(title, LP.t("ayuda." + key + ".c"));
          body.append(what, con);
        },
      });
    });
    return b;
  }
  /** Puts the "?" next to an already painted label (wraps it in a row). Returns the button. */
  function helpIn(label, key) {
    var field = label.textContent.trim(),
      b = help(key, field),
      row = label.parentNode;
    if (!row.classList.contains("etiqueta-ayuda")) {
      row = document.createElement("div");
      row.className = "etiqueta-ayuda";
      label.parentNode.insertBefore(row, label);
      row.append(label);
    }
    row.append(b);
    return b;
  }

  return {
    IC: IC,
    iconSvg: iconSvg,
    TOAST_SHAPES: TOAST_SHAPES,
    al: onEvent,
    modal: modal,
    ayuda: help,
    ayudaEn: helpIn,
    closeModals: closeModals,
    confirmar: confirm,
    avisar: notify,
    toast: toast,
    settle: settle,
    foldAway: foldAway,
    rollTo: rollTo,
    avisoServidor: serverNotice,
    ir: go,
    mostrar: show,
    refrescar: refresh,
    refreshMenu: function () {
      if (currentRoute) show();
    },
    ruta: function () {
      return currentRoute;
    },
    encabezado: heading,
    paintChip: paintChip,
    barraOculta: hiddenBar,
    toggleBar: toggleBar,
    readHiddenBar: readHiddenBar,
    saveHiddenBar: saveHiddenBar,
    insignia: badge,
    provisional: provisional,
    paymentBadge: paymentBadge,
    insigniaEntrega: deliveryBadge,
    DELIVERY_STATES: DELIVERY_STATES,
    vacio: empty,
    opciones: options,
    truckName: truckName,
    readForm: readForm,
    opens: opens,
    link: link,
    esqueletoFilas: skeletonRows,
    chooseSeller: chooseSeller,
    iniciar: start,
  };
})();
