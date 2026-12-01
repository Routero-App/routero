/* =====================================================================
   28-config.js — Configuración
   Ruta: #/config/<seccion>  (empresa, impresora, numeracion, impuestos,
   vendedores, zonas, camiones, precio, respaldo, demo, borrar, acerca)
   Cada tarjeta guarda por separado con su botón "Guardar".
   Sections are grouped by topic (GRUPOS) with a side menu (iPad/desktop) or a swipeable strip (phone).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    voc = LP.voc;
  var WEB_ROUTERO = "https://routerodispatch.com",
    CORREO_SOPORTE = "routero.support@gmail.com"; // Routero product website and support (public)
  var SECCIONES = LP.i18n.vivo(function () {
    return [
      ["plan", LP.t("plan.menu")],
      ["cuenta", LP.t("cuenta.menu")],
      ["empresa", LP.t("cfg.1")],
      ["personalizar", LP.t("cfg.2")],
      ["campos", LP.t("campos.menu")],
      ["accesibilidad", LP.t("a11y.title")],
      ["impresora", LP.t("imp.f")],
      ["numeracion", LP.t("cfg.3")],
      ["impuestos", LP.t("pers.k")],
      ["inventario", LP.t("sy.12")],
      ["vendedores", LP.t("pers.b")],
      ["zonas", LP.t("pers.w")],
      ["camiones", LP.t("pers.3")],
      ["bases", LP.t("bases.titulo")],
      ["precio", LP.t("cfg.4")],
      ["equipo", LP.t("perm.17")],
      ["traer-piloto", LP.t("cfg.5")],
      ["respaldo", LP.t("cfg.6")],
      ["demo", LP.t("com.1v")],
      ["borrar", LP.t("perm.15")],
      ["idioma", LP.t("idioma.rot")],
      ["web", LP.t("cfg.web.menu")],
      ["acerca", LP.t("cfg.7")],
    ];
  });
  /** Nombre de la sección en el menú de Configuración: vendedores y camiones usan el vocabulario de la empresa. */
  function nombreSeccion(s) {
    if (s[0] === "vendedores") return LP.voc("vendedor", { plural: true, mayus: true });
    if (s[0] === "camiones") return LP.voc("vehiculo", { plural: true, mayus: true });
    if (s[0] === "bases") return LP.bases.t("bases.titulo");
    if (s[0] === "accesibilidad" && LP.a11y) return LP.a11y.t("a11y.title");
    return s[1];
  }
  /** Secciones que esta persona puede ver ("Equipo" solo existe con inicio de sesión). */
  function seccionesVisibles() {
    return SECCIONES.filter(function (s) {
      return (
        s[0] === "idioma" ||
        s[0] === "web" ||
        (((s[0] !== "equipo" && s[0] !== "traer-piloto") || (LP.login && LP.login.activo && LP.permisos.actual())) &&
          LP.permisos.puede("config:" + s[0]))
      );
    }); // language belongs to this device and the Routero website is public information: anyone can see them
  }

  /* Settings groups (Nov 2026): it used to be a cloud of 22 buttons above 22 stacked cards. Sections are now grouped by
     topic, with a sticky side menu (iPad/desktop) or a swipeable strip (phone). Every section is still on the same page
     (#sec-<id>) and #/config/<id> still leads to each one. */
  var GRUPOS = LP.i18n.vivo(function () {
    return [
      {
        id: "cuenta",
        titulo: LP.t("cfg.gr.cuenta"),
        sub: LP.t("cfg.gr.cuenta.s"),
        secciones: ["plan", "cuenta", "equipo"],
      },
      {
        id: "negocio",
        titulo: LP.t("cfg.gr.negocio"),
        sub: LP.t("cfg.gr.negocio.s"),
        secciones: ["empresa", "personalizar", "campos"],
      },
      {
        id: "ventas",
        titulo: LP.t("cfg.gr.ventas"),
        sub: LP.t("cfg.gr.ventas.s"),
        secciones: ["impresora", "numeracion", "impuestos", "precio"],
      },
      {
        id: "operacion",
        titulo: LP.t("cfg.gr.operacion"),
        sub: LP.t("cfg.gr.operacion.s"),
        secciones: ["inventario", "vendedores", "zonas", "camiones", "bases"],
      },
      {
        id: "dispositivo",
        titulo: LP.t("cfg.gr.dispositivo"),
        sub: LP.t("cfg.gr.dispositivo.s"),
        secciones: ["idioma", "accesibilidad"],
      },
      {
        id: "datos",
        titulo: LP.t("cfg.gr.datos"),
        sub: LP.t("cfg.gr.datos.s"),
        secciones: ["respaldo", "traer-piloto", "demo"],
      },
      { id: "ayuda", titulo: LP.t("cfg.gr.ayuda"), sub: LP.t("cfg.gr.ayuda.s"), secciones: ["web", "acerca"] },
      {
        id: "peligro",
        titulo: LP.t("cfg.gr.peligro"),
        sub: LP.t("cfg.gr.peligro.s"),
        secciones: ["borrar"],
        peligro: true,
      },
    ];
  });
  /* Icon of each section (same stroke style as LP.ui.IC) */
  function ico(path) {
    return (
      '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      path +
      "</svg>"
    );
  }
  var ICONOS = {
    plan: '<path d="M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8z"/>',
    cuenta: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    equipo:
      '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c1-3.5 3.5-5.5 7-5.5s6 2 7 5.5"/><path d="M16 4a3.5 3.5 0 010 7M18 14.5c2 .8 3.4 2.6 4 5.5"/>',
    empresa: '<path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5M9 10h.01M15 10h.01"/>',
    personalizar:
      '<path d="M12 3a9 9 0 100 18c1.1 0 1.5-.9 1.2-1.8-.3-1 .3-2.2 1.5-2.2H17a4 4 0 004-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
    campos: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6M7 17h8"/>',
    impresora: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    numeracion: '<path d="M5 9h15M4 15h15M10 3L8 21M16 3l-2 18"/>',
    impuestos: '<path d="M19 5L5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    precio: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    inventario: '<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
    vendedores:
      '<circle cx="12" cy="7" r="4"/><path d="M5 21v-1a7 7 0 0114 0v1"/><path d="M12 14l-1.5 3 1.5 4 1.5-4z"/>',
    zonas:
      '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0112 2a7 7 0 017 7.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    camiones:
      '<path d="M1 6h13v10H1zM14 10h4l3 3v3h-7"/><circle cx="5.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    bases: '<path d="M4 21V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
    idioma:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
    accesibilidad: '<circle cx="12" cy="4.5" r="1.8"/><path d="M4 8l8 2 8-2M12 10v5l-3 6M12 15l3 6"/>',
    respaldo: '<path d="M12 3v12M6 11l6 6 6-6M4 21h16"/>',
    "traer-piloto": '<path d="M12 21V9M6 13l6-6 6 6M4 3h16"/>',
    demo: '<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 006 21h12a1.7 1.7 0 001.5-2.5L14 9V3"/><path d="M7 15h10"/>',
    acerca: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    web: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    faq: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01"/>',
    contacto: '<path d="M4 6h16v12H4z"/><path d="M4 7l8 6 8-6"/>',
    legal: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    borrar: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  };
  var ICONO_GRUPO = {
    cuenta: "cuenta",
    negocio: "empresa",
    ventas: "impresora",
    operacion: "camiones",
    dispositivo: "accesibilidad",
    datos: "respaldo",
    ayuda: "acerca",
    peligro: "borrar",
  };

  /** Visible sections split into their groups (a section that is in no group goes last, under "Other"). */
  function gruposVisibles(SEC) {
    var porId = {},
      usadas = {};
    SEC.forEach(function (s) {
      porId[s[0]] = s;
    });
    var lista = GRUPOS.map(function (g) {
      var secs = g.secciones
        .filter(function (id) {
          return porId[id];
        })
        .map(function (id) {
          usadas[id] = 1;
          return porId[id];
        });
      return { id: g.id, titulo: g.titulo, sub: g.sub, peligro: g.peligro, secs: secs };
    }).filter(function (g) {
      return g.secs.length;
    });
    var resto = SEC.filter(function (s) {
      return !usadas[s[0]];
    });
    if (resto.length) lista.push({ id: "otros", titulo: LP.t("cfg.gr.otros"), sub: "", secs: resto });
    return lista;
  }

  function irASeccion(el, id, suave) {
    var objetivo = el.querySelector("#sec-" + id);
    if (!objetivo) return;
    var enc = document.querySelector(".encabezado"),
      tira =
        window.matchMedia && window.matchMedia("(max-width: 1023px)").matches ? el.querySelector(".cfg-nav") : null;
    var fijo = enc && getComputedStyle(enc).position === "sticky";
    var y =
      objetivo.getBoundingClientRect().top +
      window.pageYOffset -
      (fijo ? enc.offsetHeight : 0) -
      (tira ? tira.offsetHeight : 0) -
      12;
    try {
      window.scrollTo({ top: Math.max(0, y), behavior: suave ? "smooth" : "auto" });
    } catch (e) {
      window.scrollTo(0, Math.max(0, y));
    }
  }
  function marcarActiva(el, id) {
    Array.prototype.forEach.call(el.querySelectorAll(".cfg-nav-item"), function (a) {
      var si = a.getAttribute("data-sec") === id;
      a.classList.toggle("activo", si);
      if (si) {
        a.setAttribute("aria-current", "true");
        var tira = a.closest(".cfg-nav");
        if (tira && tira.scrollWidth > tira.clientWidth) tira.scrollLeft = a.offsetLeft - 16;
      } else a.removeAttribute("aria-current");
    });
  }

  LP.pantallas.config = {
    render: function (el, args) {
      var SEC = seccionesVisibles();
      if (args[0] === "traer-piloto" && LP.login && LP.login.activo) return LP.traerPiloto.pantalla(el);
      if (args[0] === "importar-clientes") return LP.importar.clientes(el);
      if (args[0] === "importar-productos") return LP.importar.productos(el);
      ui.encabezado(LP.t("perm.s"), LP.t("cfg.8"));
      var G = gruposVisibles(SEC);
      el.innerHTML =
        '<div class="cfg">' +
        '<nav class="cfg-nav" aria-label="' +
        esc(LP.t("cfg.gr.nav")) +
        '">' +
        G.map(function (g) {
          return (
            '<div class="cfg-nav-grupo' +
            (g.peligro ? " peligro" : "") +
            '"><p class="cfg-nav-tit">' +
            esc(g.titulo) +
            "</p>" +
            g.secs
              .map(function (s) {
                return (
                  '<a class="cfg-nav-item" href="#/config/' +
                  s[0] +
                  '" data-sec="' +
                  s[0] +
                  '">' +
                  ico(ICONOS[s[0]] || ICONOS.acerca) +
                  "<span>" +
                  esc(nombreSeccion(s)) +
                  "</span></a>"
                );
              })
              .join("") +
            "</div>"
          );
        }).join("") +
        "</nav>" +
        '<div class="cfg-cuerpo">' +
        G.map(function (g) {
          return (
            '<div class="cfg-grupo' +
            (g.peligro ? " peligro" : "") +
            '" id="grp-' +
            g.id +
            '">' +
            '<div class="cfg-grupo-cab"><span class="cfg-grupo-ico">' +
            ico(ICONOS[ICONO_GRUPO[g.id]] || ICONOS.acerca) +
            "</span><div><h2>" +
            esc(g.titulo) +
            "</h2>" +
            (g.sub ? '<p class="sub">' + esc(g.sub) + "</p>" : "") +
            "</div></div>" +
            g.secs
              .map(function (s) {
                return '<section class="tarjeta" id="sec-' + s[0] + '"></section>';
              })
              .join("") +
            "</div>"
          );
        }).join("") +
        "</div></div>";
      SEC.forEach(function (s) {
        pintarSeccion(el, s[0]);
      });

      // The section strip (iPad portrait / phone) sticks right under the header when the header is sticky, else at the very top
      var tope = function () {
        var enc = document.querySelector(".encabezado"),
          fijo = enc && getComputedStyle(enc).position === "sticky";
        el.style.setProperty("--cfg-tope", (fijo ? enc.offsetHeight : 0) + "px");
      };
      tope();
      window.addEventListener("resize", tope);

      // Menu: jumps to the section without re-rendering the screen (nothing typed in another card is lost)
      Array.prototype.forEach.call(el.querySelectorAll(".cfg-nav-item"), function (a) {
        a.addEventListener("click", function (ev) {
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
          ev.preventDefault();
          var id = a.getAttribute("data-sec");
          try {
            history.replaceState(null, "", "#/config/" + id);
          } catch (e) {
            /* no history API: just scroll */
          }
          marcarActiva(el, id);
          fijadaHasta = Date.now() + 1200; // while scrolling, the menu stays on the chosen section
          irASeccion(el, id, true);
          var sec = el.querySelector("#sec-" + id);
          if (sec) {
            sec.setAttribute("tabindex", "-1");
            try {
              sec.focus({ preventScroll: true });
            } catch (e2) {
              /* old browser */
            }
          }
        });
      });
      // The section on screen is highlighted in the menu
      var primera = G[0] && G[0].secs[0] ? G[0].secs[0][0] : null,
        fijadaHasta = args[0] ? Date.now() + 1200 : 0;
      marcarActiva(el, args[0] || primera);
      if ("IntersectionObserver" in window) {
        var visibles = {};
        var obs = new IntersectionObserver(
          function (entradas) {
            entradas.forEach(function (e) {
              visibles[e.target.id.slice(4)] = e.isIntersecting;
            });
            if (Date.now() < fijadaHasta) return;
            var orden = SEC.map(function (s) {
              return s[0];
            }).filter(function (id) {
              return visibles[id];
            });
            if (!orden.length) return;
            // At the end of the page the last cards never reach the top: highlight the last visible one
            var alFinal = window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 4;
            marcarActiva(el, alFinal ? orden[orden.length - 1] : orden[0]);
          },
          { rootMargin: "-140px 0px -55% 0px" }
        );
        Array.prototype.forEach.call(el.querySelectorAll("section[id^='sec-']"), function (sec) {
          obs.observe(sec);
        });
        var alIrseObs = function () {
          obs.disconnect();
          window.removeEventListener("hashchange", alIrseObs);
        };
        window.addEventListener("hashchange", alIrseObs);
      }
      var alIrse = function () {
        window.removeEventListener("resize", tope);
        window.removeEventListener("hashchange", alIrse);
      };
      window.addEventListener("hashchange", alIrse);
      if (args[0])
        setTimeout(function () {
          irASeccion(el, args[0], false);
        }, 30);
    },
  };

  function cab(titulo, sub) {
    return (
      '<div class="tarjeta-cab"><div><h3>' +
      esc(titulo) +
      "</h3>" +
      (sub ? '<p class="sub">' + esc(sub) + "</p>" : "") +
      "</div></div>"
    );
  }
  function inp(id, etq, val, extra) {
    extra = extra || {};
    return (
      '<div class="campo"><label for="' +
      id +
      '">' +
      esc(etq) +
      "</label>" +
      (extra.area
        ? '<textarea id="' + id + '" rows="' + (extra.area || 3) + '">' + esc(val) + "</textarea>"
        : '<input id="' +
          id +
          '" value="' +
          esc(val) +
          '"' +
          (extra.modo ? ' inputmode="' + extra.modo + '"' : "") +
          (extra.tipo ? ' type="' + extra.tipo + '"' : "") +
          ">") +
      (extra.ayuda ? '<span class="ayuda">' + esc(extra.ayuda) + "</span>" : "") +
      "</div>"
    );
  }
  function guardarCfg(cfg, msg) {
    D.guardarConfig(cfg);
    ui.toast(msg || LP.t("cfg.9"));
  }

  function pintarSeccion(raiz, id) {
    var el = raiz.querySelector("#sec-" + id),
      cfg = D.config();
    var f = SECCIONES_FN[id];
    if (f) f(el, cfg);
  }

  var SECCIONES_FN = {
    plan: function (el) {
      el.innerHTML =
        "<h3>" +
        LP.util.esc(LP.t("plan.titulo")) +
        '</h3><a class="btn" href="#/plan">' +
        LP.util.esc(LP.t("plan.ver")) +
        "</a>";
    },
    cuenta: function (el) {
      LP.cuenta.pintar(el);
    },
    /* ---------------- Personalizar: vocabulario, módulos, vistas, recibo y aspecto (js/28-personalizar.js) ---------------- */
    personalizar: function (el) {
      LP.personalizarUI.pintar(el);
    },
    /* ---------------- Campos personalizados de clientes y productos (js/28-campos.js) ---------------- */
    campos: function (el) {
      LP.campos.pintar(el);
    },

    /* ---------------- Accesibilidad: de cada persona y dispositivo, no de la empresa (js/18-accesibilidad.js) ---------------- */
    accesibilidad: function (el) {
      LP.a11y.pintar(el);
    },

    /* ---------------- Traer datos del piloto (solo con inicio de sesión; js/29-traer-piloto.js) ---------------- */
    "traer-piloto": function (el) {
      LP.traerPiloto.tarjeta(el);
    },

    /* ---------------- Equipo (solo con inicio de sesión) ---------------- */
    equipo: function (el) {
      LP.login.pintarEquipo(el);
    },

    /* ---------------- Empresa ---------------- */
    empresa: function (el, cfg) {
      var e = cfg.empresa,
        m = cfg.marca || {},
        logo = m.logo || "";
      el.innerHTML =
        cab(LP.t("cfg.1"), LP.t("cfg.a")) +
        '<div class="rejilla r3">' +
        inp("ce-nombre", LP.t("cli.g"), e.nombre) +
        inp("ce-tel", LP.t("pers.1k"), e.telefono, { modo: "tel" }) +
        inp("ce-email", LP.t("login.s"), e.email, { tipo: "email" }) +
        "</div>" +
        '<h4 class="mt">' +
        LP.t("cfg.b") +
        '</h4><div class="rejilla r3 mt-s">' +
        inp("ce-corto", LP.t("cfg.c"), m.nombreCorto || "") +
        inp("ce-eslogan", LP.t("cfg.d"), m.eslogan || "") +
        inp("ce-web", LP.t("cfg.e"), m.sitioWeb || "") +
        "</div>" +
        '<div class="rejilla r3 mt-s">' +
        inp("ce-ciudad", LP.t("cfg.f"), m.ciudad || "") +
        inp("ce-estado", LP.t("asis.f"), m.estado || "") +
        "</div>" +
        '<div class="rejilla r2 mt"><div class="campo"><label for="ce-c1">' +
        LP.t("asis.g") +
        '</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="ce-c1p" value="' +
        esc(m.colorPrincipal || "#12263F") +
        '" style="width:56px;min-height:44px;padding:2px" aria-label="' +
        esc(LP.t("asis.pick1")) +
        '"><input id="ce-c1" value="' +
        esc(m.colorPrincipal || "#12263F") +
        '" maxlength="7" autocomplete="off"></div></div>' +
        '<div class="campo"><label for="ce-c2">' +
        LP.t("asis.h") +
        '</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="ce-c2p" value="' +
        esc(m.colorAcento || "#F0761E") +
        '" style="width:56px;min-height:44px;padding:2px" aria-label="' +
        esc(LP.t("asis.pick2")) +
        '"><input id="ce-c2" value="' +
        esc(m.colorAcento || "#F0761E") +
        '" maxlength="7" autocomplete="off"></div></div></div>' +
        '<div id="ce-avisos"></div>' +
        '<div class="rejilla r2 mt"><div class="campo"><span class="etiqueta">' +
        LP.t("cfg.g") +
        '</span><div class="fila"><div id="ce-logo-vista"></div><label class="btn" for="ce-logo" style="cursor:pointer">' +
        LP.t("asis.j") +
        '</label><input type="file" id="ce-logo" accept="image/png,image/jpeg" class="oculto" aria-label="' +
        esc(LP.t("asis.k")) +
        '"><button type="button" class="btn btn-secundario" data-a="quitar-logo">' +
        LP.t("cfg.h") +
        '</button></div><span class="ayuda">' +
        LP.t("cfg.i") +
        "</span></div>" +
        '<div class="campo"><span class="etiqueta">' +
        LP.t("pag.14") +
        '</span><label class="casilla"><input type="checkbox" id="ce-logo-recibo"' +
        (m.logoEnRecibo ? " checked" : "") +
        "> " +
        LP.t("cfg.j") +
        "</label></div></div>" +
        '<h4 class="mt">' +
        LP.t("cfg.k") +
        '</h4><div class="pila mt-s">' +
        inp("ce-aviso", LP.t("cfg.l"), e.avisoLegal, { area: 3 }) +
        '<div class="rejilla r3">' +
        inp("ce-soda", LP.t("cfg.m"), e.lineaSoda) +
        inp("ce-pie1", LP.t("cfg.n"), e.pie1) +
        inp("ce-pie2", LP.t("cfg.o"), e.pie2) +
        "</div></div>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-a="asistente">' +
        LP.t("cfg.p") +
        '</button><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cli.1o") +
        "</button></div>";
      var primero = el.querySelector("#ce-c1"),
        segundo = el.querySelector("#ce-c2");
      function vista() {
        var av = LP.marca.avisos(primero.value, segundo.value),
          caja = el.querySelector("#ce-avisos");
        caja.innerHTML = av
          .map(function (a) {
            return (
              '<div class="aviso-caja aviso mt-s">' +
              IC.alerta +
              '<span style="flex:1">' +
              esc(a.mensaje) +
              "</span>" +
              (a.sugerido
                ? '<button type="button" class="btn btn-chico" data-sug="' +
                  a.campo +
                  '" data-c="' +
                  a.sugerido +
                  '">' +
                  LP.t("asis.n") +
                  " " +
                  a.sugerido +
                  "</button>"
                : "") +
              "</div>"
            );
          })
          .join("");
        if (LP.marca.hexValido(primero.value) && LP.marca.hexValido(segundo.value))
          LP.marca.vistaPrevia({
            colorPrincipal: primero.value,
            colorAcento: segundo.value,
            nombreCorto: el.querySelector("#ce-corto").value.trim() || undefined,
            eslogan: el.querySelector("#ce-eslogan").value.trim(),
            logo: logo,
          });
      }
      function logoVista() {
        el.querySelector("#ce-logo-vista").innerHTML = logo
          ? '<img src="' +
            esc(logo) +
            '" alt="' +
            esc(LP.t("asis.p")) +
            '" style="max-height:48px;max-width:160px;background:#eee;border-radius:6px">'
          : '<span class="sub">' + LP.t("asis.o") + "</span>";
      }
      logoVista();
      [
        ["#ce-c1", "#ce-c1p"],
        ["#ce-c2", "#ce-c2p"],
      ].forEach(function (par) {
        var t = el.querySelector(par[0]),
          p = el.querySelector(par[1]);
        t.addEventListener("input", function () {
          if (LP.marca.hexValido(t.value)) p.value = t.value.toLowerCase();
          vista();
        });
        p.addEventListener("input", function () {
          t.value = p.value.toUpperCase();
          vista();
        });
      });
      ["#ce-corto", "#ce-eslogan"].forEach(function (id) {
        el.querySelector(id).addEventListener("input", vista);
      });
      function alIr() {
        window.removeEventListener("hashchange", alIr);
        LP.marca.vistaPrevia(null);
      }
      window.addEventListener("hashchange", alIr);
      el.querySelector("#ce-logo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        LP.marca.reducirLogo(f).then(
          function (d) {
            logo = d;
            logoVista();
            vista();
            ui.toast(LP.t("cfg.q"));
          },
          function (er) {
            ui.avisar(er.message, LP.t("asis.p"));
          }
        );
        ev.target.value = "";
      });
      ui.al(el, "click", "[data-sug]", function (b) {
        (b.getAttribute("data-sug") === "principal" ? primero : segundo).value = b.getAttribute("data-c");
        (b.getAttribute("data-sug") === "principal" ? el.querySelector("#ce-c1p") : el.querySelector("#ce-c2p")).value =
          b.getAttribute("data-c").toLowerCase();
        vista();
      });
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "quitar-logo") {
          logo = "";
          logoVista();
          vista();
        } else if (a === "asistente" && LP.asistente) LP.asistente.abrir(1);
      });
      el.querySelector("[data-g]").onclick = function () {
        if (!LP.marca.hexValido(primero.value) || !LP.marca.hexValido(segundo.value)) {
          ui.toast(LP.t("asis.r"), { tipo: "aviso" });
          return;
        }
        var c = D.config();
        c.empresa.nombre = el.querySelector("#ce-nombre").value.trim() || c.empresa.nombre;
        c.empresa.telefono = el.querySelector("#ce-tel").value.trim();
        c.empresa.email = el.querySelector("#ce-email").value.trim();
        c.empresa.avisoLegal = el.querySelector("#ce-aviso").value.trim();
        c.empresa.lineaSoda = el.querySelector("#ce-soda").value.trim();
        c.empresa.pie1 = el.querySelector("#ce-pie1").value.trim();
        c.empresa.pie2 = el.querySelector("#ce-pie2").value.trim();
        c.marca = Object.assign(c.marca || {}, {
          nombre: c.empresa.nombre,
          nombreCorto: el.querySelector("#ce-corto").value.trim() || c.empresa.nombre,
          eslogan: el.querySelector("#ce-eslogan").value.trim(),
          sitioWeb: el.querySelector("#ce-web").value.trim(),
          ciudad: el.querySelector("#ce-ciudad").value.trim(),
          estado: el.querySelector("#ce-estado").value.trim(),
          telefono: c.empresa.telefono,
          email: c.empresa.email,
          colorPrincipal: primero.value.toUpperCase(),
          colorAcento: segundo.value.toUpperCase(),
          logo: logo,
          logoEnRecibo: !!logo && el.querySelector("#ce-logo-recibo").checked,
        });
        guardarCfg(c);
        LP.marca.vistaPrevia(null);
        if (LP.login && LP.login.activo) LP.login.subirMarca();
      };
    },

    /* ---------------- Impresora ---------------- */
    impresora: function (el, cfg) {
      var im = cfg.impresion;
      var pref = LP.impresionSistema.preferencias(cfg); // per-device (localStorage), not synced
      el.innerHTML =
        cab(LP.t("imp.f"), LP.t("cfg.r")) +
        '<div class="rejilla r2"><div class="campo"><span class="etiqueta">' +
        LP.t("cfg.s") +
        "</span>" +
        '<label class="casilla"><input type="radio" name="ci-metodo" value="passprnt"' +
        (pref.metodo !== "sistema" ? " checked" : "") +
        "> " +
        LP.t("cfg.t") +
        "</label>" +
        '<label class="casilla"><input type="radio" name="ci-metodo" value="sistema"' +
        (pref.metodo === "sistema" ? " checked" : "") +
        "> " +
        LP.t("imps.opcion") +
        "</label>" +
        '<span class="sub">' +
        LP.t("imps.soloEste") +
        "</span></div>" +
        '<div class="campo"><span class="etiqueta">' +
        LP.t("imp.i") +
        '</span><div class="segmentado" id="ci-papel"><button type="button" data-p="3" class="' +
        (im.papel !== "4" ? "activo" : "") +
        '">' +
        LP.t("cfg.v") +
        '</button><button type="button" data-p="4" class="' +
        (im.papel === "4" ? "activo" : "") +
        '">' +
        LP.t("cfg.w") +
        "</button></div></div></div>" +
        '<div class="campo mt"><span class="etiqueta">' +
        LP.t("imps.papelEtiqueta") +
        '</span><div class="segmentado" id="ci-papel-sis" role="group" aria-label="' +
        esc(LP.t("imps.papelEtiqueta")) +
        '">' +
        [
          ["58", LP.t("imps.papel.58")],
          ["80", LP.t("imps.papel.80")],
          ["carta", LP.t("imps.papel.carta")],
        ]
          .map(function (x) {
            return (
              '<button type="button" data-ps="' +
              x[0] +
              '" class="' +
              (pref.papel === x[0] ? "activo" : "") +
              '">' +
              esc(x[1]) +
              "</button>"
            );
          })
          .join("") +
        '</div><span class="sub">' +
        LP.t("imps.papelAyuda") +
        "</span></div>" +
        '<div class="rejilla r3 mt"><div class="campo"><label for="ci-copias">' +
        LP.t("cfg.x") +
        '</label><select id="ci-copias">' +
        ui.opciones([1, 2, 3, 4, 5], im.copias) +
        "</select></div>" +
        '<div class="campo"><label for="ci-corte">' +
        LP.t("cfg.y") +
        '</label><select id="ci-corte">' +
        ui.opciones(
          [
            { v: "partial", t: "Parcial" },
            { v: "full", t: LP.t("cfg.z") },
            { v: "tearbar", t: LP.t("cfg.10") },
            { v: "nocut", t: LP.t("cfg.11") },
          ],
          im.corte
        ) +
        "</select></div>" +
        '<div class="campo"><span class="etiqueta">' +
        LP.t("ven.13") +
        '</span><label class="casilla"><input type="checkbox" id="ci-firma"' +
        (im.mostrarFirma !== false ? " checked" : "") +
        "> " +
        LP.t("cfg.12") +
        "</label></div></div>" +
        '<details class="mt"><summary class="negrita" style="min-height:44px;display:flex;align-items:center;cursor:pointer">' +
        LP.t("cfg.13") +
        '</summary><div class="rejilla r4 mt-s">' +
        inp("ci-c3", LP.t("cfg.14"), im.columnas["3"], { modo: "numeric" }) +
        inp("ci-c4", LP.t("cfg.15"), im.columnas["4"], { modo: "numeric" }) +
        inp("ci-p3", LP.t("cfg.16"), im.puntos["3"], { modo: "numeric", ayuda: "120–832" }) +
        inp("ci-p4", LP.t("cfg.17"), im.puntos["4"], { modo: "numeric", ayuda: "120–832" }) +
        "</div></details>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-a="guia">' +
        LP.t("cfg.18") +
        '</button><button type="button" class="btn" data-a="prueba">' +
        IC.imprimir +
        LP.t("cfg.19") +
        '</button><button type="button" class="btn btn-primario" data-a="guardar">' +
        LP.t("cli.1o") +
        "</button></div>";
      var papel = im.papel || "3";
      ui.al(el, "click", "[data-p]", function (b) {
        papel = b.getAttribute("data-p");
        el.querySelectorAll("[data-p]").forEach(function (x) {
          x.classList.toggle("activo", x === b);
        });
      });
      var papelSis = pref.papel;
      ui.al(el, "click", "[data-ps]", function (b) {
        papelSis = b.getAttribute("data-ps");
        el.querySelectorAll("[data-ps]").forEach(function (x) {
          x.classList.toggle("activo", x === b);
        });
      });
      function leer() {
        var c = D.config(),
          i = c.impresion;
        i.papel = papel;
        i.copias = +el.querySelector("#ci-copias").value;
        i.corte = el.querySelector("#ci-corte").value;
        i.mostrarFirma = el.querySelector("#ci-firma").checked;
        var c3 = U.aEntero(el.querySelector("#ci-c3").value),
          c4 = U.aEntero(el.querySelector("#ci-c4").value);
        var p3 = U.aEntero(el.querySelector("#ci-p3").value),
          p4 = U.aEntero(el.querySelector("#ci-p4").value);
        if (!c3 || c3 < 20 || c3 > 80 || !c4 || c4 < 20 || c4 > 100) {
          ui.toast(LP.t("cfg.1a"), { tipo: "aviso" });
          return null;
        }
        if (!p3 || p3 < 120 || p3 > 832 || !p4 || p4 < 120 || p4 > 832) {
          ui.toast(LP.t("cfg.1b"), { tipo: "aviso" });
          return null;
        }
        i.columnas = { 3: c3, 4: c4 };
        i.puntos = { 3: p3, 4: p4 };
        LP.impresionSistema.guardar({
          metodo: el.querySelector('input[name="ci-metodo"]:checked').value,
          papel: papelSis,
        }); // this device only
        return c;
      }
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "guardar") {
          var c = leer();
          if (c) guardarCfg(c, LP.t("cfg.1c"));
        } else if (a === "prueba") {
          var c2 = leer();
          if (c2) {
            D.guardarConfig(c2);
            LP.impresion.vistaPrevia({ tipo: "prueba" }, { titulo: LP.t("imp.8") });
          }
        } else if (a === "guia") guiaPassPRNT();
      });
    },

    /* ---------------- Numeración ---------------- */
    numeracion: function (el, cfg) {
      var n = cfg.numeracion,
        ut = D.ultimoTicket(),
        ur = D.ultimoRecibo();
      el.innerHTML =
        cab(LP.t("cfg.3"), LP.t("cfg.1d")) +
        '<div class="rejilla r2">' +
        inp("cn-ticket", LP.t("cfg.1e"), Math.max(n.proximoTicket, ut + 1), {
          modo: "numeric",
          ayuda: ut ? LP.t("cfg.1f") + ut : LP.t("cfg.1g"),
        }) +
        inp("cn-recibo", LP.t("cfg.1h"), Math.max(n.proximoRecibo, ur + 1), {
          modo: "numeric",
          ayuda: ur ? LP.t("cfg.1i") + U.ceros(ur, 5) : LP.t("cfg.1g"),
        }) +
        "</div>" +
        '<p class="sub mt-s">' +
        LP.t("cfg.1j") +
        n.proximoCliente +
        " " +
        LP.t("cfg.1k") +
        U.ceros(n.proximaCotizacion, 4) +
        "</p>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cli.1o") +
        "</button></div>";
      el.querySelector("[data-g]").onclick = function () {
        ui.limpiarErrores(el);
        var t = U.aEntero(el.querySelector("#cn-ticket").value),
          r = U.aEntero(el.querySelector("#cn-recibo").value);
        if (!t || t < 1 || t > 9999999) {
          ui.toast(LP.t("cfg.1l"), { tipo: "aviso" });
          return;
        }
        if (t <= ut) {
          ui.avisar(
            LP.t("cfg.1m") + " " + t + LP.t("cfg.1n") + ut + LP.t("cfg.1o") + " " + (ut + 1) + " " + LP.t("cfg.1p"),
            LP.t("cfg.3")
          );
          return;
        }
        if (!r || r < 1 || r > 99999) {
          ui.toast(LP.t("cfg.1q"), { tipo: "aviso" });
          return;
        }
        if (r <= ur) {
          ui.avisar(LP.t("cfg.1r") + " " + r + LP.t("cfg.1s") + " " + ur + ".", LP.t("cfg.3"));
          return;
        }
        var c = D.config();
        c.numeracion.proximoTicket = t;
        c.numeracion.proximoRecibo = r;
        guardarCfg(c, LP.t("cfg.1t"));
      };
    },

    /* ---------------- Impuestos ---------------- */
    impuestos: function (el, cfg) {
      var t = cfg.impuestos;
      el.innerHTML =
        cab(LP.t("pers.k"), LP.t("cfg.1u")) +
        '<div class="rejilla r2"><div class="pila"><label class="casilla"><input type="checkbox" id="cx-iva"' +
        (t.ivaActivo ? " checked" : "") +
        "> " +
        LP.t("cfg.1v") +
        "</label>" +
        inp("cx-ivap", LP.t("cfg.1w"), t.ivaPct, { modo: "decimal" }) +
        "</div>" +
        '<div class="pila"><label class="casilla"><input type="checkbox" id="cx-soda"' +
        (t.sodaActivo ? " checked" : "") +
        "> " +
        LP.t("cfg.1x") +
        "</label>" +
        inp("cx-sodan", LP.t("cfg.1y"), t.sodaNombre || "", { ayuda: LP.t("cfg.1z") }) +
        inp("cx-sodac", LP.t("cfg.20"), t.sodaCentavosOz, { modo: "decimal", ayuda: LP.t("cfg.21") }) +
        "</div></div>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cli.1o") +
        "</button></div>";
      el.querySelector("[data-g]").onclick = function () {
        var p = parseFloat(el.querySelector("#cx-ivap").value),
          s = parseFloat(el.querySelector("#cx-sodac").value);
        if (!isFinite(p) || p < 0 || p > 30) {
          ui.toast(LP.t("cfg.22"), { tipo: "aviso" });
          return;
        }
        if (!isFinite(s) || s < 0 || s > 10) {
          ui.toast(LP.t("cfg.23"), { tipo: "aviso" });
          return;
        }
        var c = D.config();
        c.impuestos = {
          ivaPct: p,
          ivaActivo: el.querySelector("#cx-iva").checked,
          sodaCentavosOz: s,
          sodaActivo: el.querySelector("#cx-soda").checked,
          sodaNombre: el.querySelector("#cx-sodan").value.trim(),
        };
        guardarCfg(c, LP.t("cfg.24"));
      };
    },

    /* ---------------- Inventario ---------------- */
    inventario: function (el, cfg) {
      var on = cfg.controlarInventario !== false;
      el.innerHTML =
        cab(LP.t("sy.12"), LP.t("cfg.25")) +
        '<label class="casilla"><input type="checkbox" id="cinv-on"' +
        (on ? " checked" : "") +
        "> " +
        LP.t("cfg.26") +
        "</label>" +
        '<p class="sub mt-s">' +
        LP.t("cfg.27") +
        "</p>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cli.1o") +
        "</button></div>";
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config();
        c.controlarInventario = el.querySelector("#cinv-on").checked;
        guardarCfg(c, c.controlarInventario ? LP.t("cfg.28") : LP.t("cfg.29"));
      };
    },

    /* ---------------- Vendedores ---------------- */
    vendedores: function (el, cfg) {
      el.innerHTML =
        cab(LP.t("pers.b"), LP.t("cfg.2a")) +
        '<div class="lista-filas">' +
        cfg.vendedores
          .map(function (v, i) {
            return (
              '<div class="fila-lista"><span class="crece negrita">' +
              esc(v) +
              (v === cfg.vendedorActual ? " " + ui.insignia(LP.t("inv.24"), "naranja") : "") +
              "</span>" +
              (v !== cfg.vendedorActual
                ? '<button type="button" class="btn btn-chico" data-actual="' + i + '">' + LP.t("cfg.2b") + "</button>"
                : "") +
              '<button type="button" class="btn-icono peligro" data-quitar="' +
              i +
              '" aria-label="' +
              esc(LP.t("com.quitar", { x: v })) +
              '">' +
              IC.cerrar +
              "</button></div>"
            );
          })
          .join("") +
        "</div>" +
        '<div class="fila mt" style="flex-wrap:nowrap"><input class="entrada" id="cv-nuevo" placeholder="' +
        esc(LP.t("cfg.2c")) +
        '"><button type="button" class="btn btn-primario" data-agregar>' +
        LP.t("com.1r") +
        "</button></div>";
      var raiz = el.closest(".contenido") || document;
      el.querySelector("[data-agregar]").onclick = function () {
        var n = el.querySelector("#cv-nuevo").value.trim(),
          c = D.config();
        if (!n) return;
        if (c.vendedores.indexOf(n) >= 0) {
          ui.toast(LP.t("cfg.2d"), { tipo: "aviso" });
          return;
        }
        c.vendedores.push(n);
        guardarCfg(c, LP.t("cfg.2e"));
        pintarSeccion(raiz, "vendedores");
      };
      ui.al(el, "click", "[data-actual]", function (b) {
        var c = D.config();
        c.vendedorActual = c.vendedores[+b.getAttribute("data-actual")];
        guardarCfg(c, LP.t("cfg.2f") + " " + c.vendedorActual);
        ui.refrescar();
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(),
          i = +b.getAttribute("data-quitar"),
          n = c.vendedores[i];
        if (c.vendedores.length === 1) {
          ui.toast(LP.t("cfg.2g"), { tipo: "aviso" });
          return;
        }
        ui.confirmar(LP.t("cfg.2h") + " " + n + " " + LP.t("cfg.2i"), {
          titulo: LP.t("cfg.2j"),
          textoSi: LP.t("asis.l"),
          peligro: true,
        }).then(function (si) {
          if (!si) return;
          c.vendedores.splice(i, 1);
          if (c.vendedorActual === n) c.vendedorActual = c.vendedores[0];
          guardarCfg(c, LP.t("cfg.2k"));
          ui.refrescar();
        });
      });
    },

    /* ---------------- Zones and days ----------------
       Fully set by the company (Nov 2026): its delivery days (Monday to Sunday by default; tap to turn on/off) and its own
       zones (empty at first; the field suggests examples in light grey). Each zone picks which of the company's days it goes
       out. (Replaces two mixed-up versions: the one on screen had Monday to Friday hard-coded.) */
    zonas: function (el, cfg) {
      var TODOS = [1, 2, 3, 4, 5, 6, 7],
        general = U.normalizarDiasReparto(cfg.diasReparto),
        zonas = cfg.zonas || [];
      function oculta(d) {
        return general.indexOf(d) < 0 ? ' hidden style="display:none"' : "";
      }
      el.innerHTML =
        cab(LP.t("cfg.2l"), LP.t("cfg.2m")) +
        "<h4>" +
        esc(LP.t("cfg.2n")) +
        '</h4><p class="sub mt-s">' +
        esc(LP.t("cfg.2o")) +
        "</p>" +
        '<div class="dias-semana mt-s" id="cz-general" role="group" aria-label="' +
        esc(LP.t("cfg.2n")) +
        '">' +
        TODOS.map(function (d) {
          return (
            '<label class="dia-chip"><input type="checkbox" data-g-dia="' +
            d +
            '"' +
            (general.indexOf(d) >= 0 ? " checked" : "") +
            ">" +
            '<span class="dia-chip-txt">' +
            IC.check +
            '<span class="dia-largo">' +
            esc(U.nombreDia(d)) +
            '</span><span class="dia-corto" aria-hidden="true">' +
            esc(U.nombreDiaCorto(d)) +
            "</span></span></label>"
          );
        }).join("") +
        "</div>" +
        '<h4 class="mt">' +
        esc(LP.t("cfg.zz.zonas")) +
        '</h4><p class="sub mt-s">' +
        esc(LP.t("cfg.2u")) +
        "</p>" +
        (zonas.length
          ? '<div class="tabla-env mt-s"><table class="tabla tabla-zonas"><thead><tr><th>' +
            LP.t("imp.y") +
            "</th>" +
            TODOS.map(function (d) {
              return '<th class="centro" data-col="' + d + '"' + oculta(d) + ">" + U.nombreDiaCorto(d) + "</th>";
            }).join("") +
            "<th></th></tr></thead><tbody>" +
            zonas
              .map(function (z, i) {
                var dias = cfg.diasPorZona[z] || [];
                return (
                  '<tr><td class="negrita">' +
                  esc(z) +
                  "</td>" +
                  TODOS.map(function (d) {
                    return (
                      '<td class="centro" data-col="' +
                      d +
                      '"' +
                      oculta(d) +
                      '><label class="casilla-celda"><input type="checkbox" data-z="' +
                      i +
                      '" data-d="' +
                      d +
                      '"' +
                      (dias.indexOf(d) >= 0 ? " checked" : "") +
                      ' aria-label="' +
                      esc(z) +
                      " " +
                      esc(U.nombreDia(d)) +
                      '"></label></td>'
                    );
                  }).join("") +
                  '<td><button type="button" class="btn-icono peligro" data-quitar="' +
                  i +
                  '" aria-label="' +
                  esc(LP.t("cfg.qz", { x: z })) +
                  '">' +
                  IC.cerrar +
                  "</button></td></tr>"
                );
              })
              .join("") +
            "</tbody></table></div>"
          : '<p class="cz-vacio mt-s">' + esc(LP.t("cfg.zz.vacio")) + "</p>") +
        '<div class="fila mt-s" style="flex-wrap:nowrap"><input class="entrada" id="cz-nueva" autocomplete="off" placeholder="' +
        esc(LP.t("cfg.2p")) +
        '" aria-label="' +
        esc(LP.t("cfg.zz.nueva")) +
        '"><button type="button" class="btn" data-agregar>' +
        IC.mas +
        " " +
        LP.t("cfg.2q") +
        "</button></div>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cfg.2r") +
        "</button></div>";
      var raiz = el.closest(".contenido") || document;
      // Turning a company day on or off shows or hides its column in the zones table.
      ui.al(el, "change", "[data-g-dia]", function (x) {
        var d = x.getAttribute("data-g-dia"),
          ver = x.checked;
        el.querySelectorAll('[data-col="' + d + '"]').forEach(function (n) {
          if (ver) {
            n.removeAttribute("hidden");
            n.style.display = "";
          } else {
            n.setAttribute("hidden", "");
            n.style.display = "none";
          }
        });
      });
      function leerDias() {
        var dg = [];
        el.querySelectorAll("[data-g-dia]").forEach(function (x) {
          if (x.checked) dg.push(+x.getAttribute("data-g-dia"));
        });
        return dg;
      }
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config(),
          nuevo = {},
          dg = leerDias();
        if (!dg.length) {
          ui.avisar(LP.t("cfg.2s"));
          return;
        }
        c.diasReparto = dg;
        (c.zonas || []).forEach(function (z, i) {
          nuevo[z] = [];
          el.querySelectorAll('[data-z="' + i + '"]').forEach(function (x) {
            var d = +x.getAttribute("data-d");
            if (x.checked && dg.indexOf(d) >= 0) nuevo[z].push(d);
          });
        });
        c.diasPorZona = nuevo;
        guardarCfg(c, LP.t("cfg.2t"));
        pintarSeccion(raiz, "zonas");
      };
      function agregar() {
        var n = el.querySelector("#cz-nueva").value.trim(),
          c = D.config(),
          dg = leerDias();
        if (!n) {
          el.querySelector("#cz-nueva").focus();
          return;
        }
        if ((c.zonas || []).indexOf(n) >= 0) {
          ui.toast(LP.t("cfg.zz.repetida"), { tipo: "aviso" });
          return;
        }
        c.zonas = (c.zonas || []).concat([n]);
        if (dg.length) c.diasReparto = dg; // the days switched on above are saved too (the card is re-rendered)
        c.diasPorZona[n] = U.normalizarDiasReparto(c.diasReparto); // a new zone goes out on every company delivery day
        guardarCfg(c, LP.t("cfg.2v"));
        pintarSeccion(raiz, "zonas");
        var campo = el.querySelector("#cz-nueva");
        if (campo) campo.focus();
      }
      el.querySelector("[data-agregar]").onclick = agregar;
      el.querySelector("#cz-nueva").addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          agregar();
        }
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(),
          z = c.zonas[+b.getAttribute("data-quitar")];
        var usan = D.clientes().filter(function (x) {
          return x.zona === z;
        }).length;
        ui.confirmar(
          LP.t("cfg.2w") +
            " " +
            z +
            "." +
            (usan ? " " + U.plural(usan, LP.t("cfg.2x"), LP.t("cfg.2y")) + " " + LP.t("cfg.2z") : ""),
          { titulo: LP.t("cfg.30"), textoSi: LP.t("asis.l"), peligro: true }
        ).then(function (si) {
          if (si) {
            c.zonas = c.zonas.filter(function (x) {
              return x !== z;
            });
            delete c.diasPorZona[z];
            guardarCfg(c, LP.t("cfg.31"));
            pintarSeccion(raiz, "zonas");
          }
        });
      });
    },

    /* ---------------- Camiones ---------------- */
    camiones: function (el, cfg) {
      var rt = !!(LP.syncEntidad && LP.syncEntidad.activo()); // modo Routero: el camión tiene chofer y se guarda en el servidor
      var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      function opcionesChofer(lista, actual) {
        var hay = lista.some(function (x) {
          return x.usuario_id === actual;
        });
        return (
          '<option value="">' +
          LP.t("cfg.32") +
          "</option>" +
          lista
            .map(function (x) {
              return (
                '<option value="' +
                esc(x.usuario_id) +
                '"' +
                (x.usuario_id === actual ? " selected" : "") +
                ">" +
                esc(x.correo || x.usuario_id) +
                "</option>"
              );
            })
            .join("") +
          (actual && !hay ? '<option value="' + esc(actual) + '" selected>' + LP.t("cfg.5o") + "</option>" : "")
        );
      }
      var opcionAsignacion =
        rt && LP.permisos.puede("config:camiones")
          ? '<div class="campo mb"><label for="cc-asig">' +
            LP.t("cfg.33") +
            '</label><select id="cc-asig">' +
            [
              ["ruta_diaria", LP.t("cfg.34")],
              ["fijo_por_cliente", LP.t("cfg.35")],
            ]
              .map(function (o) {
                return (
                  '<option value="' +
                  o[0] +
                  '"' +
                  ((cfg.asignacionChofer || "ruta_diaria") === o[0] ? " selected" : "") +
                  ">" +
                  esc(o[1]) +
                  "</option>"
                );
              })
              .join("") +
            "</select></div>"
          : "";
      el.innerHTML =
        cab(LP.t("pers.3"), rt ? LP.t("cfg.36") : LP.t("cfg.37")) +
        opcionAsignacion +
        '<div class="pila" id="cc-lista">' +
        (cfg.camiones || [])
          .map(function (c, i) {
            var chofer = "";
            if (rt)
              chofer = UUID.test(c.id)
                ? '<select class="entrada" data-ch="' +
                  i +
                  '" aria-label="' +
                  esc(LP.t("cfg.chof", { x: c.nombre })) +
                  '" style="min-width:180px">' +
                  opcionesChofer([], c.choferId || "") +
                  "</select>"
                : '<button type="button" class="btn btn-chico" data-activar="' +
                  i +
                  '" title="' +
                  esc(LP.t("cfg.ant")) +
                  '">' +
                  LP.t("cfg.38") +
                  "</button>";
            return (
              '<div class="fila" style="flex-wrap:wrap"><input class="entrada" data-n="' +
              i +
              '" value="' +
              esc(c.nombre) +
              '" aria-label="' +
              esc(LP.t("cfg.ncam")) +
              '"><input class="entrada" data-c="' +
              i +
              '" value="' +
              c.capacidad +
              '" inputmode="numeric" style="width:120px" aria-label="' +
              esc(LP.t("cfg.cap")) +
              '"><span class="sub">' +
              LP.t("pl.cajas") +
              "</span>" +
              chofer +
              LP.bases.selectoresCamion(cfg, c, i) +
              '<button type="button" class="btn-icono peligro" data-quitar="' +
              i +
              '" aria-label="' +
              esc(LP.t("cfg.qcam")) +
              '">' +
              IC.cerrar +
              "</button></div>"
            );
          })
          .join("") +
        "</div>" +
        '<div class="grupo-botones mt" style="justify-content:flex-end"><button type="button" class="btn" data-agregar>' +
        IC.mas +
        LP.t("cfg.39") +
        '</button><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cfg.3a") +
        "</button></div>";
      var raiz = el.closest(".contenido") || document;
      // la lista de choferes viene de Routero (dueño y despacho); sin conexión se usa la última que se conoció
      if (rt)
        LP.syncEntidad.choferes().then(function (lista) {
          (cfg.camiones || []).forEach(function (c, i) {
            var sel = el.querySelector('[data-ch="' + i + '"]');
            if (sel) sel.innerHTML = opcionesChofer(lista, sel.value || c.choferId || "");
          });
          if (!lista.length) {
            var cl = el.querySelector("#cc-lista");
            if (cl && cfg.camiones && cfg.camiones.length)
              cl.insertAdjacentHTML("afterend", '<p class="sub mt">' + LP.t("cfg.3b") + "</p>");
          }
        });
      function leer() {
        var c = D.config();
        var ok = true;
        c.camiones.forEach(function (cam, i) {
          var n = el.querySelector('[data-n="' + i + '"]').value.trim(),
            cap = U.aEntero(el.querySelector('[data-c="' + i + '"]').value);
          if (!n || !cap || cap < 1) ok = false;
          else {
            cam.nombre = n;
            cam.capacidad = cap;
          }
          var sel = el.querySelector('[data-ch="' + i + '"]');
          if (sel) cam.choferId = sel.value;
          var bs = el.querySelector('[data-bsal="' + i + '"]'),
            bp = el.querySelector('[data-bpar="' + i + '"]');
          if (bs) cam.baseSalidaId = bs.value;
          if (bp) cam.baseEstacionamientoId = bp.value;
        });
        if (!ok) {
          ui.toast(LP.t("cfg.3c"), { tipo: "aviso" });
          return null;
        }
        var asig = el.querySelector("#cc-asig");
        if (asig) c.asignacionChofer = asig.value;
        return c;
      }
      el.querySelector("[data-g]").onclick = function () {
        var c = leer();
        if (c) guardarCfg(c, LP.t("cfg.3d"));
      };
      el.querySelector("[data-agregar]").onclick = function () {
        var c = leer() || D.config();
        c.camiones.push({
          id: D.nuevoId("CAM-"),
          nombre: LP.t("sy.o") + " " + (c.camiones.length + 1),
          capacidad: 450,
        });
        guardarCfg(c, LP.t("cfg.3e"));
        pintarSeccion(raiz, "camiones");
      };
      ui.al(el, "click", "[data-activar]", function (b) {
        var c = leer();
        if (!c) return;
        var cam = c.camiones[+b.getAttribute("data-activar")];
        D.renombrarCamion(cam.id, D.nuevoId("CAM-"));
        ui.toast(LP.t("cfg.3f"));
        pintarSeccion(raiz, "camiones");
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(),
          cam = c.camiones[+b.getAttribute("data-quitar")];
        var pend = D.ventas().filter(function (v) {
          return (
            v.entrega && v.entrega.camionId === cam.id && v.estado !== "anulada" && v.entrega.estado !== "entregado"
          );
        }).length;
        ui.confirmar(
          LP.t("cfg.3g") +
            " " +
            cam.nombre +
            "." +
            (pend
              ? " " + LP.t("cli.1x") + " " + U.plural(pend, LP.t("cfg.3h"), LP.t("cfg.3i")) + " " + LP.t("cfg.3j")
              : ""),
          { titulo: LP.t("cfg.3k"), textoSi: LP.t("asis.l"), peligro: true }
        ).then(function (si) {
          if (!si) return;
          D.ventas().forEach(function (v) {
            if (v.entrega && v.entrega.camionId === cam.id && v.entrega.estado !== "entregado")
              D.actualizarEntrega(v.id, { camionId: "" });
          });
          c.camiones = c.camiones.filter(function (x) {
            return x.id !== cam.id;
          });
          guardarCfg(c, LP.t("cfg.3l"));
          pintarSeccion(raiz, "camiones");
        });
      });
    },

    /* ---------------- Bases: de dónde salen y dónde se estacionan los camiones (js/27-bases.js) ---------------- */
    bases: function (el) {
      LP.bases.pintar(el, function () {
        var r = el.closest(".contenido") || document,
          c = r.querySelector("#sec-camiones");
        if (c) pintarSeccion(r, "camiones");
      });
    },

    /* ---------------- Precio y pedido mínimo ---------------- */
    precio: function (el, cfg) {
      el.innerHTML =
        cab(LP.t("cfg.3m"), LP.t("cfg.3n") + " " + voc("unidad") + ".") +
        '<div class="rejilla r2">' +
        inp("cp-margen", LP.t("cfg.3o") + " " + voc("unidad") + " ($)", U.centavosATexto(cfg.margenPorCaja), {
          modo: "decimal",
        }) +
        (LP.pers.modulo("pedidoMinimo")
          ? inp(
              "cp-min",
              voc("pedido", { mayus: true }) + " " + LP.t("cfg.3p") + voc("unidad", { plural: true }) + ")",
              cfg.pedidoMinimoCajas,
              { modo: "numeric", ayuda: LP.t("cfg.3q") }
            )
          : "") +
        "</div>" +
        '<div class="fila mt" style="justify-content:flex-end"><button type="button" class="btn btn-primario" data-g>' +
        LP.t("cli.1o") +
        "</button></div>";
      el.querySelector("[data-g]").onclick = function () {
        var m = U.aCentavos(el.querySelector("#cp-margen").value),
          campoMin = el.querySelector("#cp-min"),
          n = campoMin ? U.aEntero(campoMin.value) : cfg.pedidoMinimoCajas;
        if (m === null || m < 0) {
          ui.toast(LP.t("cfg.3r"), { tipo: "aviso" });
          return;
        }
        if (n === null || n < 0) {
          ui.toast(LP.t("cfg.3s"), { tipo: "aviso" });
          return;
        }
        var c = D.config();
        c.margenPorCaja = m;
        c.pedidoMinimoCajas = n;
        guardarCfg(c);
      };
    },

    /* ---------------- Respaldo ---------------- */
    respaldo: function (el) {
      var ult = D.meta("ultimoRespaldo");
      el.innerHTML =
        cab(LP.t("cfg.6"), LP.t("cfg.3t")) +
        '<div class="aviso-caja ' +
        (ult && U.diasDesde(ult) < 7 ? "ok" : "aviso") +
        ' mb">' +
        (ult
          ? LP.t("cfg.3u") + " " + esc(U.fechaHora(ult)) + " " + LP.t.plural("fx.hace", U.diasDesde(ult))
          : LP.t("cfg.3w")) +
        "</div>" +
        (LP.syncEntidad && LP.syncEntidad.avisoHistorial ? LP.syncEntidad.avisoHistorial() : "") + // a backup or CSV from this device would miss the older history
        '<div class="grupo-botones"><button type="button" class="btn btn-primario" data-a="exportar">' +
        IC.descargar +
        LP.t("cfg.3x") +
        "</button>" +
        '<label class="btn" style="position:relative">' +
        IC.subir +
        LP.t("cfg.3y") +
        '<input type="file" id="cr-archivo" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div>' +
        (LP.pers.modulo("reportes")
          ? '<p class="seccion-titulo mt">' +
            LP.t("cfg.3z") +
            '</p><div class="grupo-botones">' +
            (LP.permisos.puede("ver:reportes")
              ? '<a class="btn btn-primario" href="#/reportes" id="cfg-reportes">' + LP.t("rep.abrir") + "</a>"
              : "") +
            ["clientes", "productos", "ventas", "pagos"]
              .map(function (k) {
                return (
                  '<button type="button" class="btn" data-csv="' +
                  k +
                  '">' +
                  IC.descargar +
                  esc(LP.t("fx.csv." + k)) +
                  "</button>"
                );
              })
              .join("") +
            "</div>"
          : "") +
        (LP.pers.modulo("importar")
          ? '<p class="seccion-titulo mt">' +
            LP.t("cfg.40") +
            '</p><div class="grupo-botones"><a class="btn" href="#/config/importar-clientes">' +
            IC.subir +
            LP.t("cfg.41") +
            " " +
            esc(voc("cliente", { plural: true })) +
            '</a><a class="btn" href="#/config/importar-productos">' +
            IC.subir +
            LP.t("cfg.41") +
            " " +
            esc(voc("producto", { plural: true })) +
            "</a></div>"
          : "");
      ui.al(el, "click", "[data-a]", function () {
        var nombre = U.slug(LP.marca.nombreCorto(D.config())) + "-respaldo-" + U.hoy() + ".json";
        if (U.descargar(nombre, JSON.stringify(D.exportarTodo(), null, 1), "application/json")) {
          D.marcarRespaldo();
          ui.toast(LP.t("cfg.42") + " " + nombre);
          var aviso = el.querySelector(".aviso-caja");
          if (aviso) {
            aviso.className = "aviso-caja ok mb";
            aviso.textContent = LP.t("cfg.3u") + " " + U.fechaHora(new Date().toISOString()) + " " + LP.t("cfg.hoy");
          }
        } else ui.avisar(LP.t("cfg.43"), LP.t("cfg.6"));
      });
      ui.al(el, "click", "[data-csv]", function (b) {
        exportarCSV(b.getAttribute("data-csv"));
      });
      el.querySelector("#cr-archivo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        U.leerArchivo(f).then(function (txt) {
          var o;
          try {
            o = JSON.parse(txt);
          } catch (e) {
            ui.avisar(LP.t("cfg.44"), LP.t("cfg.45"));
            return;
          }
          var err = D.validarRespaldo(o);
          if (err) {
            ui.avisar(err, LP.t("cfg.45"));
            return;
          }
          var d = o.datos;
          ui.modal({
            titulo: LP.t("cfg.46"),
            html:
              "<p>" +
              LP.t("cfg.47") +
              " <b>" +
              esc(U.fechaHora(o.exportado)) +
              "</b>: " +
              LP.t("cfg.resum", {
                c: d.clientes.length,
                p: d.productos.length,
                v: d.ventas.length,
                g: (d.pagos || []).length,
              }) +
              "</p>" +
              '<div class="lista-opciones mt"><label class="opcion-grande"><input type="radio" name="modo-imp" value="combinar" checked style="width:22px;height:22px"> <span>' +
              LP.t("cfg.48") +
              "</span></label>" +
              '<label class="opcion-grande"><input type="radio" name="modo-imp" value="reemplazar" style="width:22px;height:22px"> <span>' +
              LP.t("cfg.49") +
              "</span></label></div>",
            botones: [
              { texto: LP.t("app.a") },
              {
                texto: LP.t("cfg.45"),
                clase: "btn-primario",
                accion: function (m) {
                  var modo = m.querySelector('input[name="modo-imp"]:checked').value;
                  ui.confirmar(modo === "reemplazar" ? LP.t("cfg.4a") : LP.t("cfg.4b"), {
                    titulo: LP.t("cfg.4c"),
                    textoSi: modo === "reemplazar" ? LP.t("cfg.4d") : LP.t("cfg.4e"),
                    peligro: modo === "reemplazar",
                  }).then(function (si) {
                    if (!si) return;
                    try {
                      var r = D.importarTodo(o, modo);
                      ui.toast(
                        LP.t("cfg.4f") +
                          " " +
                          U.plural(r.clientes, LP.t("pl.cliente"), LP.t("pl.clientes")) +
                          ", " +
                          U.plural(r.productos, LP.t("pl.producto"), LP.t("pl.productos")) +
                          ", " +
                          U.plural(r.ventas, LP.t("fx.venta"), LP.t("fx.ventas")) +
                          ", " +
                          U.plural(r.pagos, LP.t("fx.pago"), LP.t("fx.pagos"))
                      );
                      ui.refrescar();
                    } catch (e) {
                      ui.avisar(e.message, LP.t("cfg.45"));
                    }
                  });
                },
              },
            ],
          });
        });
        ev.target.value = "";
      });
    },

    /* ---------------- Demostración ---------------- */
    demo: function (el) {
      var hay = D.hayDemo(),
        routero = !!(D.empresaEspacio && D.empresaEspacio());
      el.innerHTML =
        cab(LP.t("com.1v"), routero ? LP.t("cfg.4g") : LP.t("cfg.4h")) +
        '<div class="grupo-botones"><button type="button" class="btn" data-a="cargar"' +
        (hay ? " disabled" : "") +
        ">" +
        LP.t("com.1s") +
        "</button>" +
        '<button type="button" class="btn btn-peligro-borde" data-a="borrar"' +
        (hay ? "" : " disabled") +
        ">" +
        LP.t("com.1o") +
        "</button></div>";
      ui.al(el, "click", "[data-a]", function (b) {
        LP.comun.accionPrueba(b.getAttribute("data-a"));
      });
    },

    /* ---------------- Borrar todo ---------------- */
    borrar: function (el) {
      el.innerHTML =
        cab(LP.t("perm.15"), LP.t("cfg.4i")) +
        '<button type="button" class="btn btn-peligro" data-a="borrar">' +
        LP.t("cfg.4j") +
        "</button>";
      el.querySelector("[data-a]").onclick = function () {
        ui.confirmar(LP.t("cfg.4k"), { titulo: LP.t("cfg.4l"), textoSi: LP.t("leg.h"), peligro: true }).then(
          function (si) {
            if (!si) return;
            return ui
              .confirmar(LP.t("cfg.4m"), {
                titulo: LP.t("cfg.4n"),
                textoSi: LP.t("perm.15"),
                peligro: true,
                extraHtml:
                  '<div class="campo mt"><input id="bt-confirma" autocomplete="off" autocapitalize="characters" placeholder="' +
                  esc(LP.t("cfg.palb")) +
                  '" aria-label="' +
                  esc(LP.t("cfg.4o")) +
                  '"></div>',
                validar: function (m) {
                  if (m.querySelector("#bt-confirma").value.trim().toUpperCase() !== LP.t("cfg.palb")) {
                    ui.toast(LP.t("cfg.4p"), { tipo: "aviso" });
                    return false;
                  }
                  return true;
                },
              })
              .then(function (ok) {
                if (!ok) return;
                if (D.borrarTodo() === false) {
                  ui.avisar(LP.t("cfg.4q"), LP.t("perm.15"));
                  return;
                }
                ui.toast(LP.t("cfg.4r"));
                ui.ir("inicio");
              });
          }
        );
      };
    },

    /* ---------------- Idioma (de este dispositivo; no se guarda en la empresa) ---------------- */
    idioma: function (el) {
      var cur = LP.i18n.idioma();
      el.innerHTML =
        cab(LP.t("idioma.rot"), LP.t("idioma.ayuda")) +
        '<div class="campo" style="max-width:320px"><label for="ci-idioma">' +
        esc(LP.t("idioma.rot")) +
        '</label><select id="ci-idioma" class="entrada">' +
        LP.i18n
          .disponibles()
          .map(function (d) {
            return (
              '<option value="' +
              esc(d.code) +
              '"' +
              (d.code === cur ? " selected" : "") +
              ">" +
              esc(d.nombre) +
              "</option>"
            );
          })
          .join("") +
        "</select></div>" +
        '<p class="sub mt-s">' +
        esc(LP.t("idioma.nota")) +
        "</p>";
      el.querySelector("#ci-idioma").onchange = function () {
        LP.i18n.cambiar(this.value);
      };
    },

    /* ---------------- Routero website (Nov 2026): plans, FAQ, contact and legal documents on routerodispatch.com ----------------
       Public product information (not the company's). Links open in a new tab, in the app's language. */
    web: function (el) {
      var base = WEB_ROUTERO + (LP.i18n.idioma() === "es" ? "/es/" : "/");
      function enlace(ruta, icono, titulo, sub) {
        return (
          '<a class="web-enlace" href="' +
          esc(base + ruta) +
          '" target="_blank" rel="noopener">' +
          '<span class="web-enlace-ico">' +
          ico(ICONOS[icono]) +
          '</span><span class="web-enlace-txt"><b>' +
          esc(titulo) +
          "</b>" +
          (sub ? '<span class="sub">' + esc(sub) + "</span>" : "") +
          '<span class="a11y-solo-lector"> (' +
          esc(LP.t("cfg.web.nueva")) +
          ")</span></span>" +
          ico(ICONOS.web) +
          "</a>"
        );
      }
      el.innerHTML =
        cab(LP.t("cfg.web.tit"), LP.t("cfg.web.sub")) +
        '<div class="web-rejilla">' +
        enlace("pricing/", "plan", LP.t("cfg.web.planes"), LP.t("cfg.web.planes.s")) +
        enlace("faq/", "faq", LP.t("cfg.web.faq"), LP.t("cfg.web.faq.s")) +
        enlace("contact/", "contacto", LP.t("cfg.web.contacto"), LP.t("cfg.web.contacto.s")) +
        "</div>" +
        '<h4 class="mt">' +
        esc(LP.t("cfg.web.legal")) +
        '</h4><div class="web-rejilla web-legal mt-s">' +
        enlace("legal/terms/", "legal", LP.t("cfg.web.terminos")) +
        enlace("legal/privacy/", "legal", LP.t("cfg.web.privacidad")) +
        enlace("legal/refunds/", "legal", LP.t("cfg.web.reembolsos")) +
        enlace("legal/cookies/", "legal", LP.t("cfg.web.cookies")) +
        "</div>" +
        '<div class="grupo-botones mt" style="justify-content:space-between;align-items:center"><span class="sub web-correo">' +
        esc(LP.t("cfg.web.correo")) +
        ' <a href="mailto:' +
        CORREO_SOPORTE +
        '">' +
        CORREO_SOPORTE +
        "</a></span>" +
        '<a class="btn btn-primario" href="' +
        esc(base) +
        '" target="_blank" rel="noopener">' +
        ico(ICONOS.web) +
        " " +
        esc(LP.t("cfg.web.abrir")) +
        "</a></div>";
    },

    /* ---------------- Acerca de ---------------- */
    acerca: function (el, cfg2) {
      var f = D.meta("ultimaFusion");
      var motor = { indexeddb: LP.t("cfg.4s"), localstorage: "localStorage", memoria: LP.t("cfg.4t") }[D.motor()];
      el.innerHTML =
        cab(LP.t("cfg.7"), "") +
        '<dl class="ficha-datos"><dt>' +
        LP.t("cfg.4u") +
        "</dt><dd>Routero</dd><dt>" +
        LP.t("leg.w") +
        "</dt><dd>" +
        esc(LP.VERSION) +
        "</dd>" +
        "<dt>" +
        LP.t("cfg.4v") +
        "</dt><dd>" +
        esc(motor) +
        " " +
        LP.t("cfg.4w") +
        "</dd>" +
        "<dt>" +
        LP.t("cfg.4x") +
        "</dt><dd>" +
        U.plural(D.clientes().length, LP.t("pl.cliente"), LP.t("pl.clientes")) +
        " · " +
        U.plural(D.productos().length, LP.t("pl.producto"), LP.t("pl.productos")) +
        " · " +
        U.plural(D.ventas().length, LP.t("fx.venta"), LP.t("fx.ventas")) +
        " · " +
        U.plural(D.pagos().length, LP.t("fx.pago"), LP.t("fx.pagos")) +
        " · " +
        U.plural(D.movimientos().length, LP.t("fx.movimiento"), LP.t("fx.movimientos")) +
        "</dd>" +
        (f
          ? "<dt>" +
            LP.t("cfg.4y") +
            "</dt><dd>" +
            esc(U.fechaHora(f.fecha)) +
            ": +" +
            U.plural(f.productos, LP.t("pl.producto"), LP.t("pl.productos")) +
            ", +" +
            U.plural(f.variantes, LP.t("lista.p"), LP.t("pl.presentaciones")) +
            ", +" +
            U.plural(f.clientes, LP.t("pl.cliente"), LP.t("pl.clientes")) +
            "</dd>"
          : "") +
        "<dt>" +
        LP.t("login.29") +
        "</dt><dd>" +
        esc(cfg2.empresa.nombre) +
        "</dd></dl>" +
        (LP.legal ? LP.legal.enlacesHtml() : "");
    },
  };

  /* ---------------- Exportar CSV ---------------- */
  function exportarCSV(tipo) {
    var filas;
    if (tipo === "clientes") {
      filas = [
        [
          "ID",
          LP.t("cli.g"),
          LP.t("cli.e"),
          LP.t("cli.h"),
          LP.t("pers.1k"),
          LP.t("cli.k"),
          LP.t("login.s"),
          LP.t("cli.p"),
          LP.t("asis.e"),
          LP.t("asis.f"),
          "CP",
          LP.t("imp.y"),
          LP.t("ven.7"),
          LP.t("cfg.4z"),
          LP.t("pers.a"),
          LP.t("cli.24"),
          LP.t("cli.23"),
          LP.t("cli.m"),
          LP.t("cli.l"),
          LP.t("cli.v"),
          LP.t("cli.y"),
          LP.t("cfg.50"),
          LP.t("pos.u"),
          LP.t("ini.f"),
        ].concat(LP.campos.columnas("clientes")),
      ].concat(
        D.clientes().map(function (c) {
          return [
            c.id,
            c.nombre,
            c.contacto,
            c.cargoContacto,
            c.telefono,
            c.telefono2,
            c.email,
            c.direccion,
            c.ciudad,
            c.estado,
            c.cp,
            c.zona,
            c.tipo,
            c.estadoCliente,
            c.vendedor,
            (c.diasFijos || []).map(U.nombreDia).join(" "),
            c.frecuencia,
            c.horaLlamar,
            c.formaContacto,
            c.formaPago,
            c.horaRecibir,
            c.avisoChofer,
            c.notas,
            U.centavosATexto(D.saldoCliente(c.id)),
          ].concat(LP.campos.celdas("clientes", c.campos));
        })
      );
    } else if (tipo === "productos") {
      filas = [
        [
          LP.t("com.l"),
          LP.t("pers.c"),
          LP.t("lista.l"),
          LP.t("cat.14"),
          LP.t("cfg.51"),
          LP.t("cfg.52"),
          "SKU",
          LP.t("ven.9"),
          LP.t("com.4"),
          LP.t("lista.9"),
          LP.t("cfg.53"),
          LP.t("inv.l"),
          LP.t("cat.1b"),
          LP.t("ini.p"),
          "Activo",
          LP.t("lista.d"),
          LP.t("cfg.54"),
        ].concat(LP.campos.columnas("productos")),
      ];
      D.productos().forEach(function (p) {
        p.variantes.forEach(function (v) {
          filas.push(
            [
              p.categoria,
              p.nombre,
              v.tamano,
              v.sabor,
              v.unidades || "",
              v.oz || "",
              v.sku,
              v.sinPrecio ? "" : U.centavosATexto(v.precio),
              v.desde ? LP.t("cfg.55") : "",
              v.sinPrecio ? LP.t("cfg.55") : "",
              v.sugerido ? LP.t("cfg.55") : "",
              v.costo !== null && v.costo !== undefined ? U.centavosATexto(v.costo) : "",
              v.existencias || 0,
              v.minimo || 0,
              v.activo !== false && p.activo !== false ? LP.t("cfg.55") : LP.t("cfg.56"),
              p.aplicaSodaTax ? LP.t("cfg.55") : LP.t("cfg.56"),
              v.id,
            ].concat(LP.campos.celdas("productos", p.campos))
          );
        });
      });
    } else if (tipo === "ventas") {
      filas = [
        [
          LP.t("ven.7"),
          LP.t("imp.w"),
          LP.t("cfg.57"),
          LP.t("pos.q"),
          LP.t("pers.1"),
          LP.t("cli.p"),
          LP.t("imp.y"),
          LP.t("pers.a"),
          LP.t("pers.5"),
          LP.t("com.17"),
          LP.t("cfg.58"),
          LP.t("pos.l"),
          "IVA",
          LP.t("lista.d"),
          LP.t("imp.15"),
          "Pagado",
          LP.t("ini.f"),
          LP.t("asis.f"),
          LP.t("pos.p"),
          LP.t("sy.o"),
          LP.t("cfg.59"),
        ],
      ].concat(
        D.ventas().map(function (v) {
          return [
            v.tipo,
            v.ticket || v.cotizacion,
            v.invoice || "",
            U.fechaHora(v.fecha),
            v.cliente.nombre,
            v.cliente.direccion,
            v.cliente.zona,
            v.vendedor,
            D.cajasVenta(v),
            U.centavosATexto(v.subtotal),
            U.centavosATexto(v.otrosCargos),
            U.centavosATexto(v.descuento),
            U.centavosATexto(v.iva),
            U.centavosATexto(v.sodaTax),
            U.centavosATexto(v.total),
            U.centavosATexto(D.pagadoVenta(v.id)),
            U.centavosATexto(D.saldoVenta(v)),
            v.estado,
            v.entrega ? U.fechaCorta(v.entrega.fecha) : "",
            v.entrega ? ui.nombreCamion(v.entrega.camionId) : "",
            v.entrega ? v.entrega.estado : "",
          ];
        })
      );
    } else {
      filas = [
        [
          LP.t("pag.14"),
          LP.t("pos.q"),
          LP.t("pers.1"),
          LP.t("pag.15"),
          LP.t("pag.9"),
          LP.t("pos.t"),
          LP.t("cli.1z"),
          LP.t("inv.15"),
          LP.t("pers.a"),
          LP.t("cli.2f"),
        ],
      ].concat(
        D.pagos().map(function (p) {
          return [
            p.recibo,
            U.fechaHora(p.fecha),
            p.cliente.nombre,
            U.centavosATexto(p.monto),
            LP.t.val(p.metodo),
            p.referencia,
            p.aplicaciones
              .map(function (a) {
                return a.ticket + ":" + U.centavosATexto(a.monto);
              })
              .join(" "),
            p.nota,
            p.vendedor,
            p.anulado ? LP.t("cfg.55") : "",
          ];
        })
      );
    }
    U.descargar(
      U.slug(LP.marca.nombreCorto(D.config())) + "-" + tipo + "-" + U.hoy() + ".csv",
      U.escribirCSV(filas),
      "text/csv;charset=utf-8"
    );
    ui.toast(LP.t("cfg.5a") + " " + tipo + " " + LP.t("fx.filas", { n: filas.length - 1 }));
  }

  /* ---------------- Guía Star PassPRNT ---------------- */
  function guiaPassPRNT() {
    var pasos = [
      [LP.t("cfg.5b"), LP.t("cfg.5c")],
      [LP.t("cfg.5d"), LP.t("cfg.5e")],
      [LP.t("cfg.5f"), LP.t("cfg.5g")],
      [LP.t("cfg.5h"), LP.t("cfg.5i")],
      [LP.t("cfg.5j"), LP.t("cfg.5k")],
      [LP.t("cfg.5l"), LP.t("cfg.5m")],
    ];
    ui.modal({
      titulo: LP.t("cfg.5n"),
      tam: "grande",
      html:
        '<ol style="padding-left:20px;margin:0">' +
        pasos
          .map(function (p) {
            return (
              '<li style="margin-bottom:14px"><b>' +
              esc(p[0]) +
              '</b><div class="sub" style="font-size:0.9375rem">' +
              esc(p[1]) +
              "</div></li>"
            );
          })
          .join("") +
        "</ol>",
      botones: [{ texto: LP.t("app.j"), clase: "btn-primario" }],
    });
  }
})();
