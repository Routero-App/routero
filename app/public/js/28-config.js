/* =====================================================================
   28-config.js — Settings
   Route: #/config/<section>  (empresa, impresora, numeracion, impuestos,
   vendedores, zonas, camiones, precio, respaldo, demo, borrar, acerca)
   Each card saves separately with its own "Save" button.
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
    SUPPORT_EMAIL = "routero.support@gmail.com"; // Routero product website and support (public)
  var SECTIONS_LIST = LP.i18n.vivo(function () {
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
      ["respaldo", LP.t("cfg.6")],
      ["demo", LP.t("com.1v")],
      ["idioma", LP.t("idioma.rot")],
      ["web", LP.t("cfg.web.menu")],
      ["acerca", LP.t("cfg.7")],
    ];
  });
  /** Section name in the Settings menu: sellers and trucks use the company's vocabulary. */
  function sectionName(s) {
    if (s[0] === "vendedores") return LP.voc("vendedor", { plural: true, mayus: true });
    if (s[0] === "camiones") return LP.voc("vehiculo", { plural: true, mayus: true });
    if (s[0] === "bases") return LP.bases.t("bases.titulo");
    if (s[0] === "accesibilidad" && LP.a11y) return LP.a11y.t("a11y.title");
    return s[1];
  }
  /** Sections this person can see ("Team" only exists with sign-in). */
  function visibleSections() {
    return SECTIONS_LIST.filter(function (s) {
      return (
        s[0] === "idioma" ||
        s[0] === "web" ||
        ((s[0] !== "equipo" || (LP.login && LP.login.activo && LP.permisos.actual())) &&
          LP.permisos.puede("config:" + s[0]))
      );
    }); // language belongs to this device and the Routero website is public information: anyone can see them
  }

  /* Settings groups (Nov 2026): it used to be a cloud of 22 buttons above 22 stacked cards. Sections are now grouped by
     topic, with a sticky side menu (iPad/desktop) or a swipeable strip (phone). Every section is still on the same page
     (#sec-<id>) and #/config/<id> still leads to each one. */
  var GROUPS = LP.i18n.vivo(function () {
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
        secciones: ["respaldo", "demo"],
      },
      { id: "ayuda", titulo: LP.t("cfg.gr.ayuda"), sub: LP.t("cfg.gr.ayuda.s"), secciones: ["web", "acerca"] },
    ];
  });
  /* Icon of each section (same stroke style as LP.ui.IC) */
  function ico(shapes) {
    return ui.iconSvg(shapes, 18);
  }
  var ICONS = {
    plan: [["path", { d: "M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8z" }]],
    cuenta: [
      ["circle", { cx: "12", cy: "8", r: "4" }],
      ["path", { d: "M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" }],
    ],
    equipo: [
      ["circle", { cx: "9", cy: "8", r: "3.5" }],
      ["path", { d: "M2 20c1-3.5 3.5-5.5 7-5.5s6 2 7 5.5" }],
      ["path", { d: "M16 4a3.5 3.5 0 010 7M18 14.5c2 .8 3.4 2.6 4 5.5" }],
    ],
    empresa: [
      ["path", { d: "M3 21h18M5 21V7l7-4 7 4v14" }],
      ["path", { d: "M9 21v-5h6v5M9 10h.01M15 10h.01" }],
    ],
    personalizar: [
      ["path", { d: "M12 3a9 9 0 100 18c1.1 0 1.5-.9 1.2-1.8-.3-1 .3-2.2 1.5-2.2H17a4 4 0 004-4c0-5.5-4-10-9-10z" }],
      ["circle", { cx: "7.5", cy: "11", r: "1" }],
      ["circle", { cx: "10.5", cy: "7", r: "1" }],
      ["circle", { cx: "15", cy: "7.5", r: "1" }],
    ],
    campos: [
      ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
      ["path", { d: "M7 9h10M7 13h6M7 17h8" }],
    ],
    impresora: [
      ["path", { d: "M6 9V3h12v6" }],
      ["rect", { x: "3", y: "9", width: "18", height: "8", rx: "2" }],
      ["path", { d: "M7 14h10v7H7z" }],
    ],
    numeracion: [["path", { d: "M5 9h15M4 15h15M10 3L8 21M16 3l-2 18" }]],
    impuestos: [
      ["path", { d: "M19 5L5 19" }],
      ["circle", { cx: "6.5", cy: "6.5", r: "2.5" }],
      ["circle", { cx: "17.5", cy: "17.5", r: "2.5" }],
    ],
    precio: [
      ["path", { d: "M3 12V4h8l10 10-8 8z" }],
      ["circle", { cx: "7.5", cy: "8.5", r: "1.5" }],
    ],
    inventario: [
      ["path", { d: "M3 7l9-4 9 4-9 4z" }],
      ["path", { d: "M3 7v10l9 4 9-4V7" }],
      ["path", { d: "M12 11v10" }],
    ],
    vendedores: [
      ["circle", { cx: "12", cy: "7", r: "4" }],
      ["path", { d: "M5 21v-1a7 7 0 0114 0v1" }],
      ["path", { d: "M12 14l-1.5 3 1.5 4 1.5-4z" }],
    ],
    zonas: [
      ["path", { d: "M12 21s-7-6.2-7-11.5A7 7 0 0112 2a7 7 0 017 7.5C19 14.8 12 21 12 21z" }],
      ["circle", { cx: "12", cy: "9.5", r: "2.5" }],
    ],
    camiones: [
      ["path", { d: "M1 6h13v10H1zM14 10h4l3 3v3h-7" }],
      ["circle", { cx: "5.5", cy: "17.5", r: "1.8" }],
      ["circle", { cx: "17.5", cy: "17.5", r: "1.8" }],
    ],
    bases: [
      ["path", { d: "M4 21V4" }],
      ["path", { d: "M4 4h12l-2 4 2 4H4" }],
    ],
    idioma: [
      ["circle", { cx: "12", cy: "12", r: "9" }],
      ["path", { d: "M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" }],
    ],
    accesibilidad: [
      ["circle", { cx: "12", cy: "4.5", r: "1.8" }],
      ["path", { d: "M4 8l8 2 8-2M12 10v5l-3 6M12 15l3 6" }],
    ],
    respaldo: [["path", { d: "M12 3v12M6 11l6 6 6-6M4 21h16" }]],
    demo: [
      ["path", { d: "M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 006 21h12a1.7 1.7 0 001.5-2.5L14 9V3" }],
      ["path", { d: "M7 15h10" }],
    ],
    acerca: [
      ["circle", { cx: "12", cy: "12", r: "9" }],
      ["path", { d: "M12 11v6M12 7.5h.01" }],
    ],
    web: [
      ["path", { d: "M14 4h6v6M20 4l-9 9" }],
      ["path", { d: "M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" }],
    ],
    faq: [
      ["circle", { cx: "12", cy: "12", r: "9" }],
      ["path", { d: "M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01" }],
    ],
    contacto: [
      ["path", { d: "M4 6h16v12H4z" }],
      ["path", { d: "M4 7l8 6 8-6" }],
    ],
    legal: [
      ["path", { d: "M7 3h7l5 5v13H7z" }],
      ["path", { d: "M14 3v5h5M10 13h6M10 17h6" }],
    ],
  };
  var GROUP_ICON = {
    cuenta: "cuenta",
    negocio: "empresa",
    ventas: "impresora",
    operacion: "camiones",
    dispositivo: "accesibilidad",
    datos: "respaldo",
    ayuda: "acerca",
  };

  /** Visible sections split into their groups (a section that is in no group goes last, under "Other"). */
  function visibleGroups(SEC) {
    var byId = {},
      used = {};
    SEC.forEach(function (s) {
      byId[s[0]] = s;
    });
    var list = GROUPS.map(function (g) {
      var secs = g.secciones
        .filter(function (id) {
          return byId[id];
        })
        .map(function (id) {
          used[id] = 1;
          return byId[id];
        });
      return { id: g.id, titulo: g.titulo, sub: g.sub, secs: secs };
    }).filter(function (g) {
      return g.secs.length;
    });
    var rest = SEC.filter(function (s) {
      return !used[s[0]];
    });
    if (rest.length) list.push({ id: "otros", titulo: LP.t("cfg.gr.otros"), sub: "", secs: rest });
    return list;
  }

  function resolveSection(groups, requested) {
    var i, j;
    if (requested) {
      for (i = 0; i < groups.length; i++) {
        for (j = 0; j < groups[i].secs.length; j++) {
          if (groups[i].secs[j][0] === requested) return requested;
        }
      }
    }
    return groups[0] && groups[0].secs[0] ? groups[0].secs[0][0] : null;
  }

  function searchGroup(groups, id) {
    var i, j;
    for (i = 0; i < groups.length; i++) {
      for (j = 0; j < groups[i].secs.length; j++) {
        if (groups[i].secs[j][0] === id) return groups[i];
      }
    }
    return groups[0] || null;
  }

  function markActive(el, id) {
    Array.prototype.forEach.call(el.querySelectorAll(".cfg-nav-item"), function (a) {
      var yes = a.getAttribute("data-sec") === id;
      a.classList.toggle("activo", yes);
      if (yes) {
        a.setAttribute("aria-current", "page");
        var strip = a.closest(".cfg-nav");
        if (strip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = Math.max(0, a.offsetLeft - 16);
      } else a.removeAttribute("aria-current");
    });
  }

  LP.pantallas.config = {
    resolverSeccion: resolveSection,
    buscarGrupo: searchGroup,
    render: function (el, args) {
      var SEC = visibleSections();
      if (args[0] === "importar-clientes") return LP.importar.clientes(el);
      if (args[0] === "importar-productos") return LP.importar.productos(el);
      ui.encabezado(LP.t("perm.s"), LP.t("cfg.8"));
      var G = visibleGroups(SEC);
      dom.fill(
        el,
        dom(
          "div",
          { class: "cfg" },
          dom(
            "nav",
            { class: "cfg-nav", "aria-label": LP.t("cfg.gr.nav") },
            G.map(function (g) {
              return dom(
                "div",
                { class: "cfg-nav-grupo" },
                dom("p", { class: "cfg-nav-tit" }, g.titulo),
                g.secs.map(function (s) {
                  return dom(
                    "a",
                    { class: "cfg-nav-item", href: "#/config/" + s[0], "data-sec": s[0] },
                    ico(ICONS[s[0]] || ICONS.acerca),
                    dom("span", null, sectionName(s))
                  );
                })
              );
            })
          ),
          dom("div", { class: "cfg-cuerpo", id: "cfg-panel-host" })
        )
      );

      var host = el.querySelector("#cfg-panel-host");
      var active = null;

      function showSection(id, opts) {
        opts = opts || {};
        var target = resolveSection(G, id);
        if (!target || !host) return;
        if (active === "empresa" && target !== "empresa" && LP.marca && LP.marca.vistaPrevia) {
          LP.marca.vistaPrevia(null);
        }
        active = target;
        var group = searchGroup(G, target);
        host.textContent = "";
        var wrap = document.createElement("div");
        wrap.className = "cfg-grupo";
        if (group) wrap.id = "grp-" + group.id;

        if (group) {
          var crumb = document.createElement("p");
          crumb.className = "cfg-miga";
          var groupCrumb = document.createElement("span");
          groupCrumb.className = "cfg-miga-grupo";
          groupCrumb.textContent = group.titulo;
          crumb.appendChild(groupCrumb);
          if (group.sub) {
            var subCrumb = document.createElement("span");
            subCrumb.className = "cfg-miga-sub";
            subCrumb.textContent = " · " + group.sub;
            crumb.appendChild(subCrumb);
          }
          wrap.appendChild(crumb);
        }

        var sec = document.createElement("section");
        sec.className = "tarjeta cfg-panel";
        sec.id = "sec-" + target;
        wrap.appendChild(sec);
        host.appendChild(wrap);

        paintSection(el, target);
        markActive(el, target);

        if (opts.actualizarUrl) {
          try {
            history.replaceState(null, "", "#/config/" + target);
          } catch (e) {
            /* no history API */
          }
        }
        if (opts.subir) {
          try {
            window.scrollTo({ top: 0, behavior: "auto" });
          } catch (e1) {
            window.scrollTo(0, 0);
          }
        }
        if (opts.enfocar) {
          sec.setAttribute("tabindex", "-1");
          try {
            sec.focus({ preventScroll: true });
          } catch (e2) {
            /* navegador antiguo */
          }
        }
      }

      var cap = function () {
        var enc = document.querySelector(".encabezado"),
          fixed = enc && getComputedStyle(enc).position === "sticky";
        el.style.setProperty("--cfg-tope", (fixed ? enc.offsetHeight : 0) + "px");
      };
      cap();
      window.addEventListener("resize", cap);

      Array.prototype.forEach.call(el.querySelectorAll(".cfg-nav-item"), function (a) {
        a.addEventListener("click", function (ev) {
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
          ev.preventDefault();
          var id = a.getAttribute("data-sec");
          showSection(id, { actualizarUrl: true, subir: true, enfocar: true });
        });
      });

      showSection(args[0], { actualizarUrl: false, subir: false, enfocar: false });

      var onLeave = function () {
        window.removeEventListener("resize", cap);
        window.removeEventListener("hashchange", onLeave);
      };
      window.addEventListener("hashchange", onLeave);
    },
  };

  function header(title, sub) {
    return dom(
      "div",
      { class: "tarjeta-cab" },
      dom("div", null, dom("h3", null, title), sub ? dom("p", { class: "sub" }, sub) : null)
    );
  }
  function inp(id, label, val, extra) {
    extra = extra || {};
    return dom(
      "div",
      { class: "campo" },
      dom("label", { for: id }, label),
      extra.area
        ? dom("textarea", { id: id, rows: extra.area || 3 }, val)
        : dom("input", {
            id: id,
            value: val,
            inputmode: extra.modo ? extra.modo : null,
            type: extra.tipo ? extra.tipo : null,
          }),
      extra.ayuda ? dom("span", { class: "ayuda" }, extra.ayuda) : null
    );
  }
  function saveCfg(cfg, msg) {
    D.guardarConfig(cfg);
    ui.toast(msg || LP.t("cfg.9"));
  }

  function paintSection(root, id) {
    var el = root.querySelector("#sec-" + id);
    if (!el) return;
    var cfg = D.config();
    var f = SECTION_FNS[id];
    if (f) f(el, cfg);
  }

  var SECTION_FNS = {
    plan: function (el) {
      el.textContent = "";
      var planHeader = document.createElement("div");
      planHeader.className = "tarjeta-cab";
      var txt = document.createElement("div");
      var h3 = document.createElement("h3");
      h3.textContent = LP.t("plan.titulo");
      var sub = document.createElement("p");
      sub.className = "sub";
      sub.textContent = LP.t("cfg.gr.cuenta.s");
      txt.append(h3, sub);
      planHeader.appendChild(txt);
      var footer = document.createElement("div");
      footer.className = "grupo-botones";
      var link = document.createElement("a");
      link.className = "btn btn-primario";
      link.href = "#/plan";
      link.textContent = LP.t("plan.ver");
      footer.appendChild(link);
      el.append(planHeader, footer);
    },
    cuenta: function (el) {
      LP.cuenta.pintar(el);
    },
    /* ---------------- Customize: vocabulary, modules, views, receipt and look (js/28-customize.js) ---------------- */
    personalizar: function (el) {
      LP.personalizarUI.pintar(el);
    },
    /* ---------------- Custom fields for customers and products (js/28-fields.js) ---------------- */
    campos: function (el) {
      LP.campos.pintar(el);
    },

    /* ---------------- Accessibility: each person's, not the company's (js/18-accessibility.js) ---------------- */
    accesibilidad: function (el) {
      LP.a11y.pintar(el);
    },

    /* ---------------- Team (only with sign-in) ---------------- */
    equipo: function (el) {
      LP.login.paintTeam(el);
    },

    /* ---------------- Empresa ---------------- */
    empresa: function (el, cfg) {
      var e = cfg.empresa,
        m = cfg.marca || {},
        logo = m.logo || "";
      dom.fill(el, [
        header(LP.t("cfg.1"), LP.t("cfg.a")),
        dom(
          "div",
          { class: "rejilla r3" },
          inp("ce-nombre", LP.t("cli.g"), e.nombre),
          inp("ce-tel", LP.t("pers.1k"), e.telefono, { modo: "tel" }),
          inp("ce-email", LP.t("login.s"), e.email, { tipo: "email" })
        ),
        dom("h4", { class: "mt" }, LP.t("cfg.b")),
        dom(
          "div",
          { class: "rejilla r3 mt-s" },
          inp("ce-corto", LP.t("cfg.c"), m.nombreCorto || ""),
          inp("ce-eslogan", LP.t("cfg.d"), m.eslogan || ""),
          inp("ce-web", LP.t("cfg.e"), m.sitioWeb || "")
        ),
        dom(
          "div",
          { class: "rejilla r3 mt-s" },
          inp("ce-ciudad", LP.t("cfg.f"), m.ciudad || ""),
          inp("ce-estado", LP.t("asis.f"), m.estado || "")
        ),
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "ce-c1" }, LP.t("asis.g")),
            dom(
              "div",
              { class: "fila", style: "flex-wrap:nowrap" },
              dom("input", {
                type: "color",
                id: "ce-c1p",
                value: m.colorPrincipal || "#12263F",
                style: "width:56px;height:var(--toque);min-height:var(--toque);padding:2px",
                "aria-label": LP.t("asis.pick1"),
              }),
              dom("input", { id: "ce-c1", value: m.colorPrincipal || "#12263F", maxlength: "7", autocomplete: "off" })
            )
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "ce-c2" }, LP.t("asis.h")),
            dom(
              "div",
              { class: "fila", style: "flex-wrap:nowrap" },
              dom("input", {
                type: "color",
                id: "ce-c2p",
                value: m.colorAcento || "#F0761E",
                style: "width:56px;height:var(--toque);min-height:var(--toque);padding:2px",
                "aria-label": LP.t("asis.pick2"),
              }),
              dom("input", { id: "ce-c2", value: m.colorAcento || "#F0761E", maxlength: "7", autocomplete: "off" })
            )
          )
        ),
        dom("div", { id: "ce-avisos" }),
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cfg.g")),
            dom(
              "div",
              { class: "fila" },
              dom("div", { id: "ce-logo-vista" }),
              dom("label", { class: "btn", for: "ce-logo", style: "cursor:pointer" }, LP.t("asis.j")),
              dom("input", {
                type: "file",
                id: "ce-logo",
                accept: "image/png,image/jpeg",
                class: "oculto",
                "aria-label": LP.t("asis.k"),
              }),
              dom("button", { type: "button", class: "btn btn-secundario", "data-a": "quitar-logo" }, LP.t("cfg.h"))
            ),
            dom("span", { class: "ayuda" }, LP.t("cfg.i"))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("pag.14")),
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "ce-logo-recibo", checked: m.logoEnRecibo }),
              " " + LP.t("cfg.j")
            )
          )
        ),
        dom("h4", { class: "mt" }, LP.t("cfg.k")),
        dom(
          "div",
          { class: "pila mt-s" },
          inp("ce-aviso", LP.t("cfg.l"), e.avisoLegal, { area: 3 }),
          dom(
            "div",
            { class: "rejilla r3" },
            inp("ce-soda", LP.t("cfg.m"), e.lineaSoda),
            inp("ce-pie1", LP.t("cfg.n"), e.pie1),
            inp("ce-pie2", LP.t("cfg.o"), e.pie2)
          )
        ),
        dom(
          "div",
          { class: "grupo-botones mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn", "data-a": "asistente" }, LP.t("cfg.p")),
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cli.1o"))
        ),
      ]);
      var first = el.querySelector("#ce-c1"),
        second = el.querySelector("#ce-c2");
      function view() {
        var av = LP.marca.avisos(first.value, second.value),
          box = el.querySelector("#ce-avisos");
        dom.fill(
          box,
          av.map(function (a) {
            return dom(
              "div",
              { class: "aviso-caja aviso mt-s" },
              IC.alerta,
              dom("span", { style: "flex:1" }, a.mensaje),
              a.sugerido
                ? dom(
                    "button",
                    { type: "button", class: "btn btn-chico", "data-sug": a.campo, "data-c": a.sugerido },
                    LP.t("asis.n") + " ",
                    a.sugerido
                  )
                : null
            );
          })
        );
        if (LP.marca.validHex(first.value) && LP.marca.validHex(second.value))
          LP.marca.vistaPrevia({
            colorPrincipal: first.value,
            colorAcento: second.value,
            nombreCorto: el.querySelector("#ce-corto").value.trim() || undefined,
            eslogan: el.querySelector("#ce-eslogan").value.trim(),
            logo: logo,
          });
      }
      function logoView() {
        LP.marca.pintarLogo(el.querySelector("#ce-logo-vista"), logo, LP.t("asis.p"), LP.t("asis.o"));
      }
      logoView();
      [
        ["#ce-c1", "#ce-c1p"],
        ["#ce-c2", "#ce-c2p"],
      ].forEach(function (par) {
        var t = el.querySelector(par[0]),
          p = el.querySelector(par[1]);
        t.addEventListener("input", function () {
          if (LP.marca.validHex(t.value)) p.value = t.value.toLowerCase();
          view();
        });
        p.addEventListener("input", function () {
          t.value = p.value.toUpperCase();
          view();
        });
      });
      ["#ce-corto", "#ce-eslogan"].forEach(function (id) {
        el.querySelector(id).addEventListener("input", view);
      });
      function onGo() {
        window.removeEventListener("hashchange", onGo);
        LP.marca.vistaPrevia(null);
      }
      window.addEventListener("hashchange", onGo);
      el.querySelector("#ce-logo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        LP.marca.uploadChosenLogo(f).then(
          function (ref) {
            logo = ref;
            logoView();
            view();
            ui.toast(LP.t("cfg.q"), { tipo: "info" });
          },
          function (er) {
            ui.toast(er.message, { tipo: "peligro", titulo: LP.t("asis.p") });
          }
        );
        ev.target.value = "";
      });
      ui.al(el, "click", "[data-sug]", function (b) {
        (b.getAttribute("data-sug") === "principal" ? first : second).value = b.getAttribute("data-c");
        (b.getAttribute("data-sug") === "principal" ? el.querySelector("#ce-c1p") : el.querySelector("#ce-c2p")).value =
          b.getAttribute("data-c").toLowerCase();
        view();
      });
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "quitar-logo") {
          logo = "";
          logoView();
          view();
        } else if (a === "asistente" && LP.asistente) LP.asistente.abrir(1);
      });
      el.querySelector("[data-g]").onclick = function () {
        if (!LP.marca.validHex(first.value) || !LP.marca.validHex(second.value)) {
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
          colorPrincipal: first.value.toUpperCase(),
          colorAcento: second.value.toUpperCase(),
          logo: logo,
          logoEnRecibo: !!logo && el.querySelector("#ce-logo-recibo").checked,
        });
        saveCfg(c);
        LP.marca.vistaPrevia(null);
        if (LP.login && LP.login.activo) LP.login.subirMarca();
      };
    },

    /* ---------------- Impresora ---------------- */
    impresora: function (el, cfg) {
      var im = cfg.impresion;
      var pref = LP.systemPrinting.preferencias(cfg);
      var direct = LP.directPrinting.disponible();
      dom.fill(el, [
        header(LP.t("imp.f"), LP.t("cfg.r")),
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("cfg.s")),
            dom(
              "label",
              { class: "casilla" },
              dom("input", {
                type: "radio",
                name: "ci-metodo",
                value: "passprnt",
                checked: pref.metodo === "passprnt",
              }),
              " " + LP.t("cfg.t")
            ),
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "radio", name: "ci-metodo", value: "sistema", checked: pref.metodo === "sistema" }),
              " " + LP.t("imps.opcion")
            ),
            direct &&
              dom(
                "label",
                { class: "casilla" },
                dom("input", {
                  type: "radio",
                  name: "ci-metodo",
                  value: "directa",
                  checked: pref.metodo === "directa",
                }),
                " " + LP.t("dir.opcion")
              ),
            LP.systemPrinting.directaEnOtro() && dom("span", { class: "sub" }, LP.t("dir.enOtro")),
            dom("span", { class: "sub" }, LP.t("imps.soloEste"))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("imp.i")),
            dom(
              "div",
              { class: "segmentado", id: "ci-papel" },
              dom(
                "button",
                { type: "button", "data-p": "3", class: pref.rollo !== "4" ? "activo" : "" },
                LP.t("cfg.v")
              ),
              dom("button", { type: "button", "data-p": "4", class: pref.rollo === "4" ? "activo" : "" }, LP.t("cfg.w"))
            )
          )
        ),
        direct &&
          dom(
            "div",
            { class: "campo mt" + (pref.metodo === "directa" ? "" : " oculto"), id: "ci-directa" },
            dom("label", { for: "ci-directa-cual" }, LP.t("dir.cual")),
            dom("select", { id: "ci-directa-cual" }),
            dom("span", { class: "sub", id: "ci-directa-aviso", role: "status" }, LP.t("dir.ayuda")),
            dom(
              "div",
              { class: "grupo-botones mt-s" },
              dom("button", { type: "button", class: "btn", "data-a": "bt-ajustes" }, LP.t("dir.ajustes")),
              dom("button", { type: "button", class: "btn", "data-a": "bt-lista" }, LP.t("dir.actualizar"))
            )
          ),
        dom(
          "div",
          { class: "campo mt" },
          dom("span", { class: "etiqueta" }, LP.t("imps.papelEtiqueta")),
          dom(
            "div",
            { class: "segmentado", id: "ci-papel-sis", role: "group", "aria-label": LP.t("imps.papelEtiqueta") },
            [
              ["58", LP.t("imps.papel.58")],
              ["80", LP.t("imps.papel.80")],
              ["carta", LP.t("imps.papel.carta")],
            ].map(function (x) {
              return dom(
                "button",
                { type: "button", "data-ps": x[0], class: pref.papel === x[0] ? "activo" : "" },
                x[1]
              );
            })
          ),
          dom("span", { class: "sub" }, LP.t("imps.papelAyuda"))
        ),
        dom(
          "div",
          { class: "rejilla r3 mt" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "ci-copias" }, LP.t("cfg.x")),
            dom("select", { id: "ci-copias" }, ui.opciones([1, 2, 3, 4, 5], im.copias))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "ci-corte" }, LP.t("cfg.y")),
            dom(
              "select",
              { id: "ci-corte" },
              ui.opciones(
                [
                  { v: "partial", t: "Parcial" },
                  { v: "full", t: LP.t("cfg.z") },
                  { v: "tearbar", t: LP.t("cfg.10") },
                  { v: "nocut", t: LP.t("cfg.11") },
                ],
                im.corte
              )
            )
          ),
          dom(
            "div",
            { class: "campo" },
            dom("span", { class: "etiqueta" }, LP.t("ven.13")),
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "ci-firma", checked: im.mostrarFirma !== false }),
              " " + LP.t("cfg.12")
            )
          )
        ),
        dom(
          "details",
          { class: "mt" },
          dom(
            "summary",
            { class: "negrita", style: "min-height:44px;display:flex;align-items:center;cursor:pointer" },
            LP.t("cfg.13")
          ),
          dom(
            "div",
            { class: "rejilla r4 mt-s" },
            inp("ci-c3", LP.t("cfg.14"), im.columnas["3"], { modo: "numeric" }),
            inp("ci-c4", LP.t("cfg.15"), im.columnas["4"], { modo: "numeric" }),
            inp("ci-p3", LP.t("cfg.16"), im.puntos["3"], { modo: "numeric", ayuda: "120–832" }),
            inp("ci-p4", LP.t("cfg.17"), im.puntos["4"], { modo: "numeric", ayuda: "120–832" })
          ),
          dom(
            "div",
            { class: "campo mt" },
            dom("label", { for: "ci-lenguaje" }, LP.t("imp.lenguaje")),
            dom(
              "select",
              { id: "ci-lenguaje" },
              ui.opciones(
                ["auto", "starprnt", "escpos"].map(function (x) {
                  return { v: x, t: LP.t("imp.lenguaje." + x) };
                }),
                pref.lenguaje
              )
            ),
            dom("span", { class: "sub" }, LP.t("imp.lenguajeAyuda"))
          )
        ),
        dom(
          "div",
          { class: "grupo-botones mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn", "data-a": "guia" }, LP.t("cfg.18")),
          dom("button", { type: "button", class: "btn", "data-a": "prueba" }, IC.imprimir, LP.t("cfg.19")),
          dom("button", { type: "button", class: "btn btn-primario", "data-a": "guardar" }, LP.t("cli.1o"))
        ),
      ]);
      var paper = pref.rollo;
      ui.al(el, "click", "[data-p]", function (b) {
        paper = b.getAttribute("data-p");
        el.querySelectorAll("[data-p]").forEach(function (x) {
          x.classList.toggle("activo", x === b);
        });
      });
      var sysPaper = pref.papel;
      ui.al(el, "click", "[data-ps]", function (b) {
        sysPaper = b.getAttribute("data-ps");
        el.querySelectorAll("[data-ps]").forEach(function (x) {
          x.classList.toggle("activo", x === b);
        });
      });
      /** Fills the list of paired printers; the saved one stays in it even when the phone doesn't answer. */
      function listPrinters() {
        var select = el.querySelector("#ci-directa-cual"),
          notice = el.querySelector("#ci-directa-aviso");
        var saved = LP.systemPrinting.impresoraDirecta(),
          current = select.value || saved.direccion;
        function show(list) {
          var options = list.map(function (p) {
            return { v: p.address, t: p.name };
          });
          if (
            saved.direccion &&
            !list.some(function (p) {
              return p.address === saved.direccion;
            })
          )
            options.unshift({ v: saved.direccion, t: saved.nombre });
          dom.fill(select, ui.opciones([{ v: "", t: LP.t("dir.elija") }].concat(options), current));
        }
        show([]);
        LP.directPrinting.impresoras().then(
          function (list) {
            show(list);
            notice.textContent = LP.t(list.length ? "dir.ayuda" : "dir.ninguna");
          },
          function (e) {
            notice.textContent = e.message;
          }
        );
      }
      if (direct) {
        el.querySelectorAll("[name=ci-metodo]").forEach(function (r) {
          r.addEventListener("change", function () {
            el.querySelector("#ci-directa").classList.toggle("oculto", r.value !== "directa");
            if (r.value === "directa") listPrinters();
          });
        });
        if (pref.metodo === "directa") listPrinters();
      }
      function read() {
        var c = D.config(),
          i = c.impresion;
        i.copias = +el.querySelector("#ci-copias").value;
        i.corte = el.querySelector("#ci-corte").value;
        i.mostrarFirma = el.querySelector("#ci-firma").checked;
        var c3 = U.toInteger(el.querySelector("#ci-c3").value),
          c4 = U.toInteger(el.querySelector("#ci-c4").value);
        var p3 = U.toInteger(el.querySelector("#ci-p3").value),
          p4 = U.toInteger(el.querySelector("#ci-p4").value);
        if (!c3 || c3 < 20 || c3 > 80 || !c4 || c4 < 20 || c4 > 100) {
          ui.toast(LP.t("cfg.1a"), { tipo: "aviso" });
          return null;
        }
        if (!p3 || p3 < 120 || p3 > 832 || !p4 || p4 < 120 || p4 > 832) {
          ui.toast(LP.t("cfg.1b"), { tipo: "aviso" });
          return null;
        }
        var method = el.querySelector('input[name="ci-metodo"]:checked').value,
          printer = el.querySelector("#ci-directa-cual");
        if (method === "directa" && !printer.value) {
          ui.toast(LP.t("dir.elegir"), { tipo: "aviso" });
          return null;
        }
        i.columnas = { 3: c3, 4: c4 };
        i.puntos = { 3: p3, 4: p4 };
        LP.systemPrinting.guardar({
          // saving here must not undo the direct printing chosen on the person's Android phone
          metodo: LP.systemPrinting.directaEnOtro() && method === "passprnt" ? undefined : method,
          directa:
            method === "directa"
              ? { direccion: printer.value, nombre: printer.options[printer.selectedIndex].text }
              : undefined,
          papel: sysPaper,
          rollo: paper,
          lenguaje: el.querySelector("#ci-lenguaje").value,
        });
        return c;
      }
      ui.al(el, "click", "[data-a]", function (b) {
        var a = b.getAttribute("data-a");
        if (a === "guardar") {
          var c = read();
          if (c) saveCfg(c, LP.t("cfg.1c"));
        } else if (a === "prueba") {
          var c2 = read();
          if (c2) {
            D.guardarConfig(c2);
            LP.impresion.vistaPrevia({ tipo: "prueba" }, { titulo: LP.t("imp.8") });
          }
        } else if (a === "guia") passPRNTGuide();
        else if (a === "bt-ajustes") LP.directPrinting.abrirAjustes();
        else if (a === "bt-lista") listPrinters();
      });
    },

    /* ---------------- Numbering ---------------- */
    numeracion: function (el, cfg) {
      var n = cfg.numeracion,
        ut = D.lastTicket(),
        ur = D.lastReceipt();
      dom.fill(el, [
        header(LP.t("cfg.3"), LP.t("cfg.1d")),
        dom(
          "div",
          { class: "rejilla r2" },
          inp("cn-ticket", LP.t("cfg.1e"), Math.max(n.proximoTicket, ut + 1), {
            modo: "numeric",
            ayuda: ut ? LP.t("cfg.1f") + ut : LP.t("cfg.1g"),
          }),
          inp("cn-recibo", LP.t("cfg.1h"), Math.max(n.proximoRecibo, ur + 1), {
            modo: "numeric",
            ayuda: ur ? LP.t("cfg.1i") + U.zeros(ur, 5) : LP.t("cfg.1g"),
          })
        ),
        dom(
          "p",
          { class: "sub mt-s" },
          LP.t("cfg.1j"),
          n.proximoCliente,
          " " + LP.t("cfg.1k"),
          U.zeros(n.proximaCotizacion, 4)
        ),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cli.1o"))
        ),
      ]);
      el.querySelector("[data-g]").onclick = function () {
        LP.comun.limpiarErrores(el);
        var fieldT = el.querySelector("#cn-ticket"),
          fieldR = el.querySelector("#cn-recibo"),
          t = U.toInteger(fieldT.value),
          r = U.toInteger(fieldR.value);
        if (!t || t < 1 || t > 9999999) {
          LP.comun.marcarError(fieldT, LP.t("cfg.1l"));
          return;
        }
        if (t <= ut) {
          LP.comun.marcarError(
            fieldT,
            LP.t("cfg.1m") + " " + t + LP.t("cfg.1n") + ut + LP.t("cfg.1o") + " " + (ut + 1) + " " + LP.t("cfg.1p")
          );
          return;
        }
        if (!r || r < 1 || r > 99999) {
          LP.comun.marcarError(fieldR, LP.t("cfg.1q"));
          return;
        }
        if (r <= ur) {
          LP.comun.marcarError(fieldR, LP.t("cfg.1r") + " " + r + LP.t("cfg.1s") + " " + ur + ".");
          return;
        }
        if (LP.syncEntidad && LP.syncEntidad.activo()) {
          LP.syncEntidad.startCounters(t, r).then(
            function () {
              ui.toast(LP.t("cfg.1t"));
              SECTION_FNS.numeracion(el, D.config());
            },
            function (e) {
              ui.avisoServidor(e);
            }
          );
          return;
        }
        var c = D.config();
        c.numeracion.proximoTicket = t;
        c.numeracion.proximoRecibo = r;
        saveCfg(c, LP.t("cfg.1t"));
      };
    },

    /* ---------------- Impuestos ---------------- */
    impuestos: function (el, cfg) {
      var t = cfg.impuestos;
      dom.fill(el, [
        header(LP.t("pers.k"), LP.t("cfg.1u")),
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "pila" },
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "cx-iva", checked: t.ivaActivo }),
              " " + LP.t("cfg.1v")
            ),
            inp("cx-ivap", LP.t("cfg.1w"), t.ivaPct, { modo: "decimal" })
          ),
          dom(
            "div",
            { class: "pila" },
            dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "cx-soda", checked: t.sodaActivo }),
              " " + LP.t("cfg.1x")
            ),
            inp("cx-sodan", LP.t("cfg.1y"), t.sodaNombre || "", { ayuda: LP.t("cfg.1z") }),
            inp("cx-sodac", LP.t("cfg.20"), t.sodaCentavosOz, { modo: "decimal", ayuda: LP.t("cfg.21") })
          )
        ),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cli.1o"))
        ),
      ]);
      el.querySelector("[data-g]").onclick = function () {
        var pct = el.querySelector("#cx-ivap"),
          perOz = el.querySelector("#cx-sodac"),
          p = U.toNumber(pct.value.replace("%", "")),
          s = U.toNumber(perOz.value);
        LP.comun.limpiarErrores(el);
        if (p === null || p < 0 || p > 30) {
          LP.comun.marcarError(pct, LP.t("cfg.22"));
          return;
        }
        if (s === null || s < 0 || s > 10) {
          LP.comun.marcarError(perOz, LP.t("cfg.23"));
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
        saveCfg(c, LP.t("cfg.24"));
      };
    },

    /* ---------------- Inventario ---------------- */
    inventario: function (el, cfg) {
      var on = cfg.controlarInventario !== false;
      dom.fill(el, [
        header(LP.t("sy.12"), LP.t("cfg.25")),
        dom(
          "label",
          { class: "casilla" },
          dom("input", { type: "checkbox", id: "cinv-on", checked: on }),
          " " + LP.t("cfg.26")
        ),
        dom("p", { class: "sub mt-s" }, LP.t("cfg.27")),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cli.1o"))
        ),
      ]);
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config();
        c.controlarInventario = el.querySelector("#cinv-on").checked;
        saveCfg(c, c.controlarInventario ? LP.t("cfg.28") : LP.t("cfg.29"));
      };
    },

    /* ---------------- Vendedores ---------------- */
    vendedores: function (el, cfg) {
      dom.fill(el, [
        header(LP.t("pers.b"), LP.t("cfg.2a")),
        dom(
          "div",
          { class: "lista-filas" },
          cfg.vendedores.map(function (v, i) {
            return dom(
              "div",
              { class: "fila-lista" },
              dom(
                "span",
                { class: "crece negrita" },
                v,
                v === cfg.vendedorActual ? [" ", ui.insignia(LP.t("inv.24"), "naranja")] : null
              ),
              v !== cfg.vendedorActual
                ? dom("button", { type: "button", class: "btn btn-chico", "data-actual": i }, LP.t("cfg.2b"))
                : null,
              dom(
                "button",
                {
                  type: "button",
                  class: "btn-icono peligro",
                  "data-quitar": i,
                  "aria-label": LP.t("com.quitar", { x: v }),
                },
                IC.cerrar
              )
            );
          })
        ),
        dom(
          "div",
          { class: "fila mt", style: "flex-wrap:nowrap" },
          dom("input", { class: "entrada", id: "cv-nuevo", placeholder: LP.t("cfg.2c") }),
          dom("button", { type: "button", class: "btn btn-primario", "data-agregar": "" }, LP.t("com.1r"))
        ),
      ]);
      var root = el.closest(".contenido") || document;
      el.querySelector("[data-agregar]").onclick = function () {
        var n = el.querySelector("#cv-nuevo").value.trim(),
          c = D.config();
        if (!n) return;
        if (c.vendedores.indexOf(n) >= 0) {
          ui.toast(LP.t("cfg.2d"), { tipo: "aviso" });
          return;
        }
        c.vendedores.push(n);
        saveCfg(c, LP.t("cfg.2e"));
        paintSection(root, "vendedores");
      };
      ui.al(el, "click", "[data-actual]", function (b) {
        var c = D.config();
        c.vendedorActual = c.vendedores[+b.getAttribute("data-actual")];
        saveCfg(c, LP.t("cfg.2f") + " " + c.vendedorActual);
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
        }).then(function (yes) {
          if (!yes) return;
          c.vendedores.splice(i, 1);
          if (c.vendedorActual === n) c.vendedorActual = c.vendedores[0];
          saveCfg(c, LP.t("cfg.2k"));
          ui.refrescar();
        });
      });
    },

    /* ---------------- Zones and days ----------------
       Fully set by the company (Nov 2026): its delivery days (Monday to Sunday by default; tap to turn on/off) and its own
       zones (empty at first; the field suggests examples in light grey). Each zone picks which of the company's days it goes
       out. (Replaces two mixed-up versions: the one on screen had Monday to Friday hard-coded.) */
    zonas: function (el, cfg) {
      var ALL = [1, 2, 3, 4, 5, 6, 7],
        general = U.normalizeDeliveryDays(cfg.diasReparto),
        zones = cfg.zonas || [];
      function hidden(d) {
        return general.indexOf(d) < 0;
      }
      dom.fill(el, [
        header(LP.t("cfg.2l"), LP.t("cfg.2m")),
        dom("h4", null, LP.t("cfg.2n")),
        dom("p", { class: "sub mt-s" }, LP.t("cfg.2o")),
        dom(
          "div",
          { class: "dias-semana mt-s", id: "cz-general", role: "group", "aria-label": LP.t("cfg.2n") },
          ALL.map(function (d) {
            return dom(
              "label",
              { class: "dia-chip" },
              dom("input", { type: "checkbox", "data-g-dia": d, checked: general.indexOf(d) >= 0 }),
              dom(
                "span",
                { class: "dia-chip-txt" },
                IC.check,
                dom("span", { class: "dia-largo" }, U.dayName(d)),
                dom("span", { class: "dia-corto", "aria-hidden": "true" }, U.shortDayName(d))
              )
            );
          })
        ),
        dom("h4", { class: "mt" }, LP.t("cfg.zz.zonas")),
        dom("p", { class: "sub mt-s" }, LP.t("cfg.2u")),
        zones.length
          ? dom(
              "div",
              { class: "tabla-env mt-s" },
              dom(
                "table",
                { class: "tabla tabla-zonas" },
                dom(
                  "thead",
                  null,
                  dom(
                    "tr",
                    null,
                    dom("th", null, LP.t("imp.y")),
                    ALL.map(function (d) {
                      return dom(
                        "th",
                        { class: "centro", "data-col": d, hidden: hidden(d), style: hidden(d) ? "display:none" : null },
                        U.shortDayName(d)
                      );
                    }),
                    dom("th")
                  )
                ),
                dom(
                  "tbody",
                  null,
                  zones.map(function (z, i) {
                    var days = cfg.diasPorZona[z] || [];
                    return dom(
                      "tr",
                      null,
                      dom("td", { class: "negrita" }, z),
                      ALL.map(function (d) {
                        return dom(
                          "td",
                          {
                            class: "centro",
                            "data-col": d,
                            hidden: hidden(d),
                            style: hidden(d) ? "display:none" : null,
                          },
                          dom(
                            "label",
                            { class: "casilla-celda" },
                            dom("input", {
                              type: "checkbox",
                              "data-z": i,
                              "data-d": d,
                              checked: days.indexOf(d) >= 0,
                              "aria-label": (z || "") + " " + (U.dayName(d) || ""),
                            })
                          )
                        );
                      }),
                      dom(
                        "td",
                        null,
                        dom(
                          "button",
                          {
                            type: "button",
                            class: "btn-icono peligro",
                            "data-quitar": i,
                            "aria-label": LP.t("cfg.qz", { x: z }),
                          },
                          IC.cerrar
                        )
                      )
                    );
                  })
                )
              )
            )
          : dom("p", { class: "cz-vacio mt-s" }, LP.t("cfg.zz.vacio")),
        dom(
          "div",
          { class: "fila mt-s", style: "flex-wrap:nowrap" },
          dom("input", {
            class: "entrada",
            id: "cz-nueva",
            autocomplete: "off",
            placeholder: LP.t("cfg.2p"),
            "aria-label": LP.t("cfg.zz.nueva"),
          }),
          dom("button", { type: "button", class: "btn", "data-agregar": "" }, IC.mas, " " + LP.t("cfg.2q"))
        ),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cfg.2r"))
        ),
      ]);
      var root = el.closest(".contenido") || document;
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
      function readDays() {
        var dg = [];
        el.querySelectorAll("[data-g-dia]").forEach(function (x) {
          if (x.checked) dg.push(+x.getAttribute("data-g-dia"));
        });
        return dg;
      }
      el.querySelector("[data-g]").onclick = function () {
        var c = D.config(),
          newOne = {},
          dg = readDays();
        if (!dg.length) {
          ui.toast(LP.t("cfg.2s"), { tipo: "aviso" });
          return;
        }
        c.diasReparto = dg;
        (c.zonas || []).forEach(function (z, i) {
          newOne[z] = [];
          el.querySelectorAll('[data-z="' + i + '"]').forEach(function (x) {
            var d = +x.getAttribute("data-d");
            if (x.checked && dg.indexOf(d) >= 0) newOne[z].push(d);
          });
        });
        c.diasPorZona = newOne;
        saveCfg(c, LP.t("cfg.2t"));
        paintSection(root, "zonas");
      };
      function add() {
        var n = el.querySelector("#cz-nueva").value.trim(),
          c = D.config(),
          dg = readDays();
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
        c.diasPorZona[n] = U.normalizeDeliveryDays(c.diasReparto); // a new zone goes out on every company delivery day
        saveCfg(c, LP.t("cfg.2v"));
        paintSection(root, "zonas");
        var field = el.querySelector("#cz-nueva");
        if (field) field.focus();
      }
      el.querySelector("[data-agregar]").onclick = add;
      el.querySelector("#cz-nueva").addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          add();
        }
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(),
          z = c.zonas[+b.getAttribute("data-quitar")];
        var use = D.clientes().filter(function (x) {
          return x.zona === z;
        }).length;
        ui.confirmar(
          LP.t("cfg.2w") +
            " " +
            z +
            "." +
            (use ? " " + U.plural(use, LP.t("cfg.2x"), LP.t("cfg.2y")) + " " + LP.t("cfg.2z") : ""),
          { titulo: LP.t("cfg.30"), textoSi: LP.t("asis.l"), peligro: true }
        ).then(function (yes) {
          if (yes) {
            c.zonas = c.zonas.filter(function (x) {
              return x !== z;
            });
            delete c.diasPorZona[z];
            saveCfg(c, LP.t("cfg.31"));
            paintSection(root, "zonas");
          }
        });
      });
    },

    /* ---------------- Camiones ---------------- */
    camiones: function (el, cfg) {
      var rt = !!(LP.syncEntidad && LP.syncEntidad.activo()); // Routero mode: the truck has a driver and is saved on the server
      var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      function driverOptions(list, current) {
        var has = list.some(function (x) {
          return x.usuario_id === current;
        });
        return [
          dom("option", { value: "" }, LP.t("cfg.32")),
          list.map(function (x) {
            return dom("option", { value: x.usuario_id, selected: x.usuario_id === current }, x.correo || x.usuario_id);
          }),
          current && !has ? dom("option", { value: current, selected: true }, LP.t("cfg.5o")) : null,
        ];
      }
      var assignmentOption =
        rt && LP.permisos.puede("config:camiones")
          ? dom(
              "div",
              { class: "campo mb" },
              dom("label", { for: "cc-asig" }, LP.t("cfg.33")),
              dom(
                "select",
                { id: "cc-asig" },
                [
                  ["ruta_diaria", LP.t("cfg.34")],
                  ["fijo_por_cliente", LP.t("cfg.35")],
                ].map(function (o) {
                  return dom(
                    "option",
                    { value: o[0], selected: (cfg.asignacionChofer || "ruta_diaria") === o[0] },
                    o[1]
                  );
                })
              )
            )
          : null;
      dom.fill(el, [
        header(LP.t("pers.3"), rt ? LP.t("cfg.36") : LP.t("cfg.37")),
        assignmentOption,
        dom(
          "div",
          { class: "pila", id: "cc-lista" },
          (cfg.camiones || []).map(function (c, i) {
            var driver = null;
            if (rt)
              driver = UUID.test(c.id)
                ? dom(
                    "select",
                    {
                      class: "entrada",
                      "data-ch": i,
                      "aria-label": LP.t("cfg.chof", { x: c.nombre }),
                      style: "min-width:180px",
                    },
                    driverOptions([], c.choferId || "")
                  )
                : dom(
                    "button",
                    { type: "button", class: "btn btn-chico", "data-activar": i, title: LP.t("cfg.ant") },
                    LP.t("cfg.38")
                  );
            return dom(
              "div",
              { class: "fila", style: "flex-wrap:wrap" },
              dom("input", { class: "entrada", "data-n": i, value: c.nombre, "aria-label": LP.t("cfg.ncam") }),
              dom("input", {
                class: "entrada",
                "data-c": i,
                value: c.capacidad,
                inputmode: "numeric",
                style: "width:120px",
                "aria-label": LP.t("cfg.cap"),
              }),
              dom("span", { class: "sub" }, LP.t("pl.cajas")),
              driver,
              LP.bases.truckSelectors(cfg, c, i),
              dom(
                "button",
                { type: "button", class: "btn-icono peligro", "data-quitar": i, "aria-label": LP.t("cfg.qcam") },
                IC.cerrar
              )
            );
          })
        ),
        dom(
          "div",
          { class: "grupo-botones mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn", "data-agregar": "" }, IC.mas, LP.t("cfg.39")),
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cfg.3a"))
        ),
      ]);
      var root = el.closest(".contenido") || document;
      // the driver list comes from Routero (owner and dispatch); offline the last known one is used
      if (rt)
        LP.syncEntidad.choferes().then(function (list) {
          (cfg.camiones || []).forEach(function (c, i) {
            var sel = el.querySelector('[data-ch="' + i + '"]');
            if (sel) dom.fill(sel, driverOptions(list, sel.value || c.choferId || ""));
          });
          if (!list.length) {
            var cl = el.querySelector("#cc-lista");
            if (cl && cfg.camiones && cfg.camiones.length) cl.after(dom("p", { class: "sub mt" }, LP.t("cfg.3b")));
          }
        });
      function read() {
        var c = D.config();
        var ok = true;
        c.camiones.forEach(function (cam, i) {
          var n = el.querySelector('[data-n="' + i + '"]').value.trim(),
            cap = U.toInteger(el.querySelector('[data-c="' + i + '"]').value);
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
        var assign = el.querySelector("#cc-asig");
        if (assign) c.asignacionChofer = assign.value;
        return c;
      }
      el.querySelector("[data-g]").onclick = function () {
        var c = read();
        if (c) saveCfg(c, LP.t("cfg.3d"));
      };
      el.querySelector("[data-agregar]").onclick = function () {
        var c = read() || D.config();
        c.camiones.push({
          id: D.nuevoId("CAM-"),
          nombre: LP.t("sy.o") + " " + (c.camiones.length + 1),
          capacidad: 450,
        });
        saveCfg(c, LP.t("cfg.3e"));
        paintSection(root, "camiones");
      };
      ui.al(el, "click", "[data-activar]", function (b) {
        var c = read();
        if (!c) return;
        var cam = c.camiones[+b.getAttribute("data-activar")];
        D.renameTruck(cam.id, D.nuevoId("CAM-"));
        ui.toast(LP.t("cfg.3f"));
        paintSection(root, "camiones");
      });
      ui.al(el, "click", "[data-quitar]", function (b) {
        var c = D.config(),
          cam = c.camiones[+b.getAttribute("data-quitar")];
        var pending = D.ventas().filter(function (v) {
          return (
            v.entrega && v.entrega.camionId === cam.id && v.estado !== "anulada" && v.entrega.estado !== "entregado"
          );
        }).length;
        ui.confirmar(
          LP.t("cfg.3g") +
            " " +
            cam.nombre +
            "." +
            (pending
              ? " " + LP.t("cli.1x") + " " + U.plural(pending, LP.t("cfg.3h"), LP.t("cfg.3i")) + " " + LP.t("cfg.3j")
              : ""),
          { titulo: LP.t("cfg.3k"), textoSi: LP.t("asis.l"), peligro: true }
        ).then(function (yes) {
          if (!yes) return;
          D.ventas().forEach(function (v) {
            if (v.entrega && v.entrega.camionId === cam.id && v.entrega.estado !== "entregado")
              D.actualizarEntrega(v.id, { camionId: "" });
          });
          c.camiones = c.camiones.filter(function (x) {
            return x.id !== cam.id;
          });
          saveCfg(c, LP.t("cfg.3l"));
          paintSection(root, "camiones");
        });
      });
    },

    /* ---------------- Bases: where the trucks leave from and where they park (js/27-bases.js) ---------------- */
    bases: function (el) {
      LP.bases.pintar(el, function () {
        var r = el.closest(".contenido") || document,
          c = r.querySelector("#sec-camiones");
        if (c) paintSection(r, "camiones");
      });
    },

    /* ---------------- Price and minimum order ---------------- */
    precio: function (el, cfg) {
      dom.fill(el, [
        header(LP.t("cfg.3m"), LP.t("cfg.3n") + " " + voc("unidad") + "."),
        dom(
          "div",
          { class: "rejilla r2" },
          inp("cp-margen", LP.t("cfg.3o") + " " + voc("unidad") + " ($)", U.centsToText(cfg.margenPorCaja), {
            modo: "decimal",
          }),
          LP.pers.modulo("pedidoMinimo")
            ? inp(
                "cp-min",
                voc("pedido", { mayus: true }) + " " + LP.t("cfg.3p") + voc("unidad", { plural: true }) + ")",
                cfg.pedidoMinimoCajas,
                { modo: "numeric", ayuda: LP.t("cfg.3q") }
              )
            : null
        ),
        dom(
          "div",
          { class: "fila mt", style: "justify-content:flex-end" },
          dom("button", { type: "button", class: "btn btn-primario", "data-g": "" }, LP.t("cli.1o"))
        ),
      ]);
      ui.ayudaEn(el.querySelector("#cp-margen").labels[0], "margen"); // "?" button built with DOM calls
      el.querySelector("[data-g]").onclick = function () {
        var m = U.aCentavos(el.querySelector("#cp-margen").value),
          minField = el.querySelector("#cp-min"),
          n = minField ? U.toInteger(minField.value) : cfg.pedidoMinimoCajas;
        LP.comun.limpiarErrores(el);
        if (m === null || m < 0) {
          LP.comun.marcarError(el.querySelector("#cp-margen"), LP.t("cfg.3r"));
          return;
        }
        if (n === null || n < 0) {
          LP.comun.marcarError(minField, LP.t("cfg.3s"));
          return;
        }
        var c = D.config();
        c.margenPorCaja = m;
        c.pedidoMinimoCajas = n;
        saveCfg(c);
      };
    },

    /* ---------------- Respaldo ---------------- */
    respaldo: function (el) {
      dom.fill(el, [
        header(LP.t("cfg.6"), LP.t("cfg.datos.sub")),
        dom("div", { class: "aviso-caja info mb" }, LP.t("cfg.datos.aviso")),
        LP.syncEntidad && LP.syncEntidad.historyNotice ? LP.syncEntidad.historyNotice() : null,
        dom(
          "div",
          { class: "grupo-botones" },
          dom(
            "button",
            { type: "button", class: "btn btn-primario", "data-a": "exportar" },
            IC.descargar,
            LP.t("cfg.3x")
          ),
          dom(
            "label",
            { class: "btn", style: "position:relative" },
            IC.subir,
            LP.t("cfg.3y"),
            dom("input", {
              type: "file",
              id: "cr-archivo",
              accept: ".json,application/json",
              style: "position:absolute;inset:0;opacity:0;cursor:pointer",
            })
          )
        ),
        LP.pers.modulo("reportes")
          ? [
              dom("p", { class: "seccion-titulo mt" }, LP.t("cfg.3z")),
              dom(
                "div",
                { class: "grupo-botones" },
                LP.permisos.puede("ver:reportes")
                  ? dom("a", { class: "btn btn-primario", href: "#/reportes", id: "cfg-reportes" }, LP.t("rep.abrir"))
                  : null,
                ["clientes", "productos", "ventas", "pagos"].map(function (k) {
                  return dom(
                    "button",
                    { type: "button", class: "btn", "data-csv": k },
                    IC.descargar,
                    LP.t("fx.csv." + k)
                  );
                })
              ),
            ]
          : null,
        LP.pers.modulo("importar")
          ? [
              dom("p", { class: "seccion-titulo mt" }, LP.t("cfg.40")),
              dom(
                "div",
                { class: "grupo-botones" },
                dom(
                  "a",
                  { class: "btn", href: "#/config/importar-clientes" },
                  IC.subir,
                  LP.t("cfg.41") + " ",
                  voc("cliente", { plural: true })
                ),
                dom(
                  "a",
                  { class: "btn", href: "#/config/importar-productos" },
                  IC.subir,
                  LP.t("cfg.41") + " ",
                  voc("producto", { plural: true })
                )
              ),
            ]
          : null,
      ]);
      function download() {
        var name = U.slug(LP.marca.nombreCorto(D.config())) + "-respaldo-" + U.hoy() + ".json";
        if (U.descargar(name, JSON.stringify(D.exportAll(), null, 1), "application/json")) {
          ui.toast(LP.t("cfg.42") + " " + name);
        } else ui.toast(LP.t("cfg.43"), { tipo: "peligro", titulo: LP.t("cfg.6") });
      }
      ui.al(el, "click", "[data-a]", function (b) {
        if (!LP.syncEntidad || !LP.syncEntidad.movementsPending()) return download();
        // the backup carries the stock movements, and opening the company leaves them for when they are needed
        b.disabled = true;
        LP.syncEntidad
          .loadMovements()
          .then(download, function (e) {
            ui.toast(LP.t("inv.movError") + " " + e.message, { tipo: "peligro", titulo: LP.t("cfg.6") });
          })
          .then(function () {
            b.disabled = false;
          });
      });
      ui.al(el, "click", "[data-csv]", function (b) {
        exportCSV(b.getAttribute("data-csv"));
      });
      el.querySelector("#cr-archivo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        if (f.size > U.MAX_BACKUP_JSON_BYTES) {
          ui.toast(LP.t("cfg.respaldoMax", { mb: Math.round(U.MAX_BACKUP_JSON_BYTES / (1024 * 1024)) }), {
            tipo: "peligro",
            titulo: LP.t("cfg.45"),
          });
          return;
        }
        U.readFile(f).then(function (txt) {
          var o;
          try {
            o = U.leerJsonSeguro(txt);
          } catch (e) {
            ui.toast(LP.t("cfg.44"), { tipo: "peligro", titulo: LP.t("cfg.45") });
            return;
          }
          var err = D.validateBackup(o);
          if (err) {
            ui.toast(err, { tipo: "peligro", titulo: LP.t("cfg.45") });
            return;
          }
          var d = o.datos;
          ui.modal({
            titulo: LP.t("cfg.46"),
            contenido: [
              dom(
                "p",
                null,
                LP.t("cfg.47") + " ",
                dom("b", null, U.dateTime(o.exportado)),
                ": " +
                  LP.t("cfg.resum", {
                    c: d.clientes.length,
                    p: d.productos.length,
                    v: d.ventas.length,
                    g: (d.pagos || []).length,
                  })
              ),
              dom(
                "div",
                { class: "lista-opciones mt" },
                dom(
                  "label",
                  { class: "opcion-grande" },
                  dom("input", {
                    type: "radio",
                    name: "modo-imp",
                    value: "combinar",
                    checked: true,
                    style: "width:22px;height:22px",
                  }),
                  " ",
                  dom("span", null, LP.t("cfg.48"))
                ),
                dom(
                  "label",
                  { class: "opcion-grande" },
                  dom("input", {
                    type: "radio",
                    name: "modo-imp",
                    value: "reemplazar",
                    style: "width:22px;height:22px",
                  }),
                  " ",
                  dom("span", null, LP.t("cfg.49"))
                )
              ),
            ],
            botones: [
              { texto: LP.t("app.a") },
              {
                texto: LP.t("cfg.45"),
                clase: "btn-primario",
                accion: function (m) {
                  var mode = m.querySelector('input[name="modo-imp"]:checked').value;
                  ui.confirmar(mode === "reemplazar" ? LP.t("cfg.4a") : LP.t("cfg.4b"), {
                    titulo: LP.t("cfg.4c"),
                    textoSi: mode === "reemplazar" ? LP.t("cfg.4d") : LP.t("cfg.4e"),
                    peligro: mode === "reemplazar",
                  }).then(function (yes) {
                    if (!yes) return;
                    try {
                      var r = D.importarTodo(o, mode);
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
                      ui.toast(e.message, { tipo: "peligro", titulo: LP.t("cfg.45") });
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

    /* ---------------- Demo ---------------- */
    demo: function (el) {
      var has = D.hayDemo(),
        routero = !!(D.companySpace && D.companySpace());
      dom.fill(el, [
        header(LP.t("com.1v"), routero ? LP.t("cfg.4g") : LP.t("cfg.4h")),
        dom(
          "div",
          { class: "grupo-botones" },
          dom("button", { type: "button", class: "btn", "data-a": "cargar", disabled: has }, LP.t("com.1s")),
          dom(
            "button",
            { type: "button", class: "btn btn-peligro-borde", "data-a": "borrar", disabled: !has },
            LP.t("com.1o")
          )
        ),
      ]);
      ui.al(el, "click", "[data-a]", function (b) {
        LP.comun.testAction(b.getAttribute("data-a"));
      });
    },

    /* ---------------- Language (each person's; not stored in the company) ---------------- */
    idioma: function (el) {
      var cur = LP.i18n.idioma();
      dom.fill(el, [
        header(LP.t("idioma.rot"), LP.t("idioma.ayuda")),
        dom(
          "div",
          { class: "campo", style: "max-width:320px" },
          dom("label", { for: "ci-idioma" }, LP.t("idioma.rot")),
          dom(
            "select",
            { id: "ci-idioma", class: "entrada" },
            LP.i18n.disponibles().map(function (d) {
              return dom("option", { value: d.code, selected: d.code === cur }, d.nombre);
            })
          )
        ),
        dom("p", { class: "sub mt-s" }, LP.t("idioma.nota")),
      ]);
      el.querySelector("#ci-idioma").onchange = function () {
        LP.i18n.cambiar(this.value);
      };
    },

    /* ---------------- Routero website (Nov 2026): plans, FAQ, contact and legal documents on routerodispatch.com ----------------
       Public product information (not the company's). Links open in a new tab, in the app's language. */
    web: function (el) {
      var base = WEB_ROUTERO + (LP.i18n.idioma() === "es" ? "/es/" : "/");
      function link(route, icon, title, sub) {
        return dom(
          "a",
          { class: "web-enlace", href: base + route, target: "_blank", rel: "noopener" },
          dom("span", { class: "web-enlace-ico" }, ico(ICONS[icon])),
          dom(
            "span",
            { class: "web-enlace-txt" },
            dom("b", null, title),
            sub ? dom("span", { class: "sub" }, sub) : null,
            dom("span", { class: "a11y-solo-lector" }, " (" + LP.t("cfg.web.nueva") + ")")
          ),
          ico(ICONS.web)
        );
      }
      dom.fill(el, [
        header(LP.t("cfg.web.tit"), LP.t("cfg.web.sub")),
        dom(
          "div",
          { class: "web-rejilla" },
          link("pricing/", "plan", LP.t("cfg.web.planes"), LP.t("cfg.web.planes.s")),
          link("faq/", "faq", LP.t("cfg.web.faq"), LP.t("cfg.web.faq.s")),
          link("contact/", "contacto", LP.t("cfg.web.contacto"), LP.t("cfg.web.contacto.s"))
        ),
        dom("h4", { class: "mt" }, LP.t("cfg.web.legal")),
        dom(
          "div",
          { class: "web-rejilla web-legal mt-s" },
          link("legal/terms/", "legal", LP.t("cfg.web.terminos")),
          link("legal/privacy/", "legal", LP.t("cfg.web.privacidad")),
          link("legal/refunds/", "legal", LP.t("cfg.web.reembolsos")),
          link("legal/cookies/", "legal", LP.t("cfg.web.cookies"))
        ),
        dom(
          "div",
          { class: "grupo-botones mt", style: "justify-content:space-between;align-items:center" },
          dom(
            "span",
            { class: "sub web-correo" },
            LP.t("cfg.web.correo") + " ",
            dom("a", { href: "mailto:" + SUPPORT_EMAIL }, SUPPORT_EMAIL)
          ),
          dom(
            "a",
            { class: "btn btn-primario", href: base, target: "_blank", rel: "noopener" },
            ico(ICONS.web),
            " " + LP.t("cfg.web.abrir")
          )
        ),
      ]);
    },

    /* ---------------- About ---------------- */
    acerca: function (el, cfg2) {
      dom.fill(el, [
        header(LP.t("cfg.7"), LP.t("cfg.gr.ayuda.s")),
        dom(
          "dl",
          { class: "ficha-datos" },
          dom("dt", null, LP.t("cfg.4u")),
          dom("dd", null, "Routero"),
          dom("dt", null, LP.t("leg.w")),
          dom("dd", null, LP.VERSION),
          dom("dt", null, LP.t("cfg.4v")),
          dom("dd", null, LP.t("cfg.4t")),
          dom("dt", null, LP.t("cfg.4x")),
          dom(
            "dd",
            null,
            U.plural(D.clientes().length, LP.t("pl.cliente"), LP.t("pl.clientes")) +
              " · " +
              U.plural(D.productos().length, LP.t("pl.producto"), LP.t("pl.productos")) +
              " · " +
              U.plural(D.ventas().length, LP.t("fx.venta"), LP.t("fx.ventas")) +
              " · " +
              U.plural(D.pagos().length, LP.t("fx.pago"), LP.t("fx.pagos")) +
              " · " +
              U.plural(D.movementCount(), LP.t("fx.movimiento"), LP.t("fx.movimientos"))
          ),
          dom("dt", null, LP.t("login.29")),
          dom("dd", null, cfg2.empresa.nombre)
        ),
      ]);
      if (LP.legal) el.append.apply(el, LP.legal.enlaces(true));
      el.append(LP.guia.configBlock());
    },
  };
  // "?" next to the title of the sections that need an explanation (the sections that redraw themselves go through here too)
  [
    ["numeracion", "cfgNumeracion"],
    ["impuestos", "cfgImpuestos"],
    ["respaldo", "cfgDatos"],
  ].forEach(function (par) {
    var draw = SECTION_FNS[par[0]];
    SECTION_FNS[par[0]] = function (el, cfg) {
      draw(el, cfg);
      var title = el.querySelector(".tarjeta-cab h3");
      if (title) ui.ayudaEn(title, par[1]);
    };
  });

  /* ---------------- Exportar CSV ---------------- */
  function exportCSV(type) {
    var rows;
    if (type === "clientes") {
      var owes = D.receivables();
      rows = [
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
            (c.diasFijos || []).map(U.dayName).join(" "),
            c.frecuencia,
            c.horaLlamar,
            c.formaContacto,
            c.formaPago,
            c.horaRecibir,
            c.avisoChofer,
            c.notas,
            U.centsToText(owes(c.id).saldo),
          ].concat(LP.campos.celdas("clientes", c.campos));
        })
      );
    } else if (type === "productos") {
      rows = [
        [
          LP.t("com.l"),
          LP.t("pers.c"),
          LP.t("lista.l"),
          LP.t("cat.14"),
          LP.t("cfg.51"),
          LP.t("cfg.52"),
          "SKU",
          LP.t("ven.9"),
          LP.t("lista.9"),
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
          rows.push(
            [
              p.categoria,
              p.nombre,
              v.tamano,
              v.sabor,
              v.unidades || "",
              v.oz || "",
              v.sku,
              v.sinPrecio ? "" : U.centsToText(v.precio),
              v.sinPrecio ? LP.t("cfg.55") : "",
              v.costo !== null && v.costo !== undefined ? U.centsToText(v.costo) : "",
              v.existencias || 0,
              v.minimo || 0,
              v.activo !== false && p.activo !== false ? LP.t("cfg.55") : LP.t("cfg.56"),
              p.aplicaSodaTax ? LP.t("cfg.55") : LP.t("cfg.56"),
              v.id,
            ].concat(LP.campos.celdas("productos", p.campos))
          );
        });
      });
    } else if (type === "ventas") {
      rows = [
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
            U.dateTime(v.fecha),
            v.cliente.nombre,
            v.cliente.direccion,
            v.cliente.zona,
            v.vendedor,
            D.cajasVenta(v),
            U.centsToText(v.subtotal),
            U.centsToText(v.otrosCargos),
            U.centsToText(v.descuento),
            U.centsToText(v.iva),
            U.centsToText(v.sodaTax),
            U.centsToText(v.total),
            U.centsToText(D.salePaid(v.id)),
            U.centsToText(D.saldoVenta(v)),
            v.estado,
            v.entrega ? U.shortDate(v.entrega.fecha) : "",
            v.entrega ? ui.truckName(v.entrega.camionId) : "",
            v.entrega ? v.entrega.estado : "",
          ];
        })
      );
    } else {
      rows = [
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
            U.dateTime(p.fecha),
            p.cliente.nombre,
            U.centsToText(p.monto),
            LP.t.val(p.metodo),
            p.referencia,
            p.aplicaciones
              .map(function (a) {
                return a.ticket + ":" + U.centsToText(a.monto);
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
      U.slug(LP.marca.nombreCorto(D.config())) + "-" + type + "-" + U.hoy() + ".csv",
      U.escribirCSV(rows),
      "text/csv;charset=utf-8"
    );
    ui.toast(LP.t("cfg.5a") + " " + type + " " + LP.t("fx.filas", { n: rows.length - 1 }));
  }

  /* ---------------- Guía Star PassPRNT ---------------- */
  function passPRNTGuide() {
    var steps = [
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
      contenido: dom(
        "ol",
        { style: "padding-left:20px;margin:0" },
        steps.map(function (p) {
          return dom(
            "li",
            { style: "margin-bottom:14px" },
            dom("b", null, p[0]),
            dom("div", { class: "sub", style: "font-size:0.9375rem" }, p[1])
          );
        })
      ),
      botones: [{ texto: LP.t("app.j"), clase: "btn-primario" }],
    });
  }
})();
