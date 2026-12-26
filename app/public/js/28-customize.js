/* =====================================================================
   28-customize.js — Settings → Customize (LP.personalizarUI)
   Editor for config.personalizacion (see js/05-customization.js) with five sections:
   Vocabulary · Modules · Views · Receipt · Look. Only someone with the config:empresa permission opens it.
   A draft is edited; "Save" writes it into the configuration, reads it again (LP.pers.refrescar) and, with
   Routero sign-in, uploads it to the company so all its devices see it (LP.login.subirPersonalizacion).
   Theme and typography show at once as a preview; leaving without saving brings back what's saved.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.personalizarUI = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = null;

  var SECTIONS = LP.i18n.vivo(function () {
    return [
      ["vocabulario", LP.t("pz.1")],
      ["modulos", LP.t("pz.2")],
      ["vistas", LP.t("pz.3")],
      ["recibo", LP.t("pag.14")],
      ["aspecto", LP.t("pz.4")],
    ];
  });
  var VOCABULARY_HELP = LP.i18n.vivo(function () {
    return {
      cliente: LP.t("pz.5"),
      vehiculo: LP.t("pz.6"),
      unidad: LP.t("pz.7"),
      pedido: LP.t("pz.8"),
      chofer: LP.t("pz.9"),
      vendedor: LP.t("pz.a"),
      producto: LP.t("pz.b"),
      ruta: LP.t("pz.c"),
    };
  });
  var TEXT_ORDER = LP.i18n.vivo(function () {
    return {
      categoria: LP.t("lista.1"),
      az: LP.t("lista.2"),
      za: LP.t("lista.3"),
      precioAsc: LP.t("lista.4"),
      precioDesc: LP.t("lista.5"),
      vendidos: LP.t("lista.6"),
      existencias: LP.t("lista.7"),
      recientes: LP.t("lista.8"),
    };
  });

  function options(list, current) {
    return list.map(function (x) {
      return dom("option", { value: x[0], selected: x[0] === current }, x[1]);
    });
  }

  /** Paints the editor in `el` (the Settings card #sec-personalizar). */
  function paint(el) {
    D = LP.datos;
    var cfg = D.config();
    if (!LP.permisos.puede("config:empresa")) {
      dom.fill(
        el,
        dom(
          "div",
          { class: "tarjeta-cab" },
          dom("div", null, dom("h3", null, LP.t("cfg.2")), dom("p", { class: "sub" }, LP.t("pz.d")))
        )
      );
      return;
    }
    var P = LP.pers,
      b = P.normalizar(cfg.personalizacion),
      m = cfg.marca || {};
    if (!(cfg.personalizacion && cfg.personalizacion.vistas && cfg.personalizacion.vistas.ruta))
      b.vistas.ruta = P.routeView(); // the old one (config.vistas.ruta) is shown and kept on save
    var tapMode = P.modoToque(); // POS: what tapping a product does ("nuevo" | "tradicional"); lives in config.modoToquePos
    var receiptLogo = !!m.logoEnRecibo,
      hasLogo = !!(LP.fotosStorage && LP.fotosStorage.isLogoReference(m.logo)),
      section = "vocabulario";
    // home: full list in order (hidden ones last, in their factory order) + which ones are shown
    var visible = b.vistas.inicio.slice(),
      allCards = visible.concat(
        P.CARDS.map(function (t) {
          return t[0];
        }).filter(function (id) {
          return visible.indexOf(id) < 0;
        })
      );
    var cardName = {};
    P.CARDS.forEach(function (t) {
      cardName[t[0]] = t[1];
    });

    function vocNode() {
      return [
        dom("p", { class: "sub" }, LP.t("pz.e")),
        dom(
          "div",
          { class: "pers-voc sub negrita", "aria-hidden": "true" },
          dom("span", null, LP.t("pz.f")),
          dom("span", null, LP.t("pz.g")),
          dom("span", null, LP.t("pz.h")),
          dom("span", null, LP.t("pz.i"))
        ),
        P.VOCABULARY.map(function (x) {
          var k = x[0],
            e = b.vocabulario[k];
          return dom(
            "div",
            { class: "pers-voc" },
            dom(
              "span",
              { title: VOCABULARY_HELP[k] || "" },
              x[1],
              dom("span", { class: "sub", style: "display:block" }, VOCABULARY_HELP[k] || "")
            ),
            dom(
              "div",
              { class: "campo" },
              dom("input", {
                id: "pz-voc-" + k + "-s",
                "data-voc": k,
                "data-c": "s",
                maxlength: P.MAX_WORD,
                value: e.s,
                "aria-label": (x[1] || "") + " " + LP.t("pz.j"),
              })
            ),
            dom(
              "div",
              { class: "campo" },
              dom("input", {
                id: "pz-voc-" + k + "-p",
                "data-voc": k,
                "data-c": "p",
                maxlength: P.MAX_WORD,
                value: e.p,
                "aria-label": (x[1] || "") + " " + LP.t("pz.k"),
              })
            ),
            dom(
              "div",
              { class: "campo" },
              dom(
                "select",
                { id: "pz-voc-" + k + "-g", "data-voc": k, "data-c": "g", "aria-label": LP.t("pz.gen", { x: x[1] }) },
                dom("option", { value: "m", selected: e.g === "m" }, LP.t("pz.l")),
                dom("option", { value: "f", selected: e.g === "f" }, LP.t("pz.m"))
              )
            )
          );
        }),
        dom("p", { class: "sub pers-previa", id: "pz-voc-previa" }),
      ];
    }
    function modNode() {
      return [
        dom("p", { class: "sub" }, LP.t("pz.n")),
        dom(
          "div",
          { class: "lista-filas" },
          P.MODULES.map(function (x) {
            var k = x[0],
              dep = k === "camiones" && !b.modulos.entregas;
            var extra =
              k === "inventario"
                ? dom(
                    "label",
                    { class: "casilla", style: "margin-left:34px" },
                    dom("input", {
                      type: "checkbox",
                      id: "pz-mod-bloquearSinExistencias",
                      "data-mod": "bloquearSinExistencias",
                      checked: b.modulos.bloquearSinExistencias,
                      disabled: !b.modulos.inventario,
                    }),
                    " " + LP.t("pz.o")
                  )
                : null;
            return dom(
              "div",
              { class: "fila-lista", style: "flex-direction:column;align-items:flex-start" },
              dom(
                "label",
                { class: "casilla" },
                dom("input", {
                  type: "checkbox",
                  id: "pz-mod-" + k,
                  "data-mod": k,
                  checked: b.modulos[k],
                  disabled: dep,
                }),
                " ",
                dom("b", null, x[1])
              ),
              dom("span", { class: "sub", style: "margin-left:34px" }, x[2]),
              extra
            );
          })
        ),
      ];
    }
    function viewsNode() {
      var v = b.vistas.pos;
      return [
        dom("h4", null, LP.t("pz.p")),
        dom(
          "div",
          { class: "rejilla r2 mt-s" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pz-pos-vista" }, LP.t("pz.q")),
            dom("select", { id: "pz-pos-vista" }, options(P.POS_VIEWS, v.vista))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pz-pos-orden" }, LP.t("pz.r")),
            dom(
              "select",
              { id: "pz-pos-orden" },
              options(
                P.POS_ORDERS.map(function (o) {
                  return [o, TEXT_ORDER[o] || o];
                }),
                v.orden
              )
            )
          )
        ),
        dom(
          "fieldset",
          { class: "pers-toque mt" },
          dom("legend", null, LP.t("pz.toque")),
          [
            ["nuevo", LP.t("pz.modonuevo"), LP.t("pz.modonuevod")],
            ["tradicional", LP.t("pz.modotrad"), LP.t("pz.modotradd")],
          ].map(function (x) {
            return dom(
              "label",
              { class: "casilla pers-toque-op" },
              dom("input", {
                type: "radio",
                name: "pz-pos-toque",
                id: "pz-pos-toque-" + x[0],
                "data-toque": x[0],
                checked: tapMode === x[0],
              }),
              dom("span", null, dom("b", null, x[1]), dom("span", { class: "sub" }, x[2]))
            );
          })
        ),
        dom(
          "div",
          { class: "pila mt-s" },
          [
            ["foto", LP.t("pz.s")],
            ["existencias", LP.t("pz.t")],
            ["precio", LP.t("pz.u")],
            ["sku", LP.t("pz.v")],
          ].map(function (x) {
            return dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "pz-pos-" + x[0], "data-pos": x[0], checked: v[x[0]] }),
              " ",
              x[1]
            );
          })
        ),
        routeNode(),
        dom("h4", { class: "mt" }, LP.t("app.1")),
        dom("p", { class: "sub" }, LP.t("pz.w")),
        dom("div", { class: "lista-filas pers-tarjetas", id: "pz-inicio" }, cardsNode()),
      ];
    }
    function routeNode() {
      if (!b.modulos.entregas) return null; // without the Deliveries module there's no driver view
      var r = b.vistas.ruta;
      return [
        dom("h4", { class: "mt" }, LP.t("sy.z") + " " + LP.voc("chofer", { art: "del" })),
        dom("p", { class: "sub" }, LP.t("pz.x")),
        dom(
          "div",
          { class: "rejilla r2 mt-s" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pz-ruta-modo" }, LP.t("pz.y")),
            dom("select", { id: "pz-ruta-modo" }, options(P.ROUTE_MODES, r.modo))
          )
        ),
        dom(
          "div",
          { class: "pila mt-s" },
          P.ROUTE_FIELDS.map(function (x) {
            return dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "pz-ruta-" + x[0], "data-ruta": x[0], checked: r.campos[x[0]] }),
              " ",
              x[1]
            );
          })
        ),
      ];
    }
    function cardsNode() {
      return allCards.map(function (id, i) {
        return dom(
          "div",
          { class: "fila-lista", "data-t": id },
          dom(
            "label",
            { class: "casilla crece" },
            dom("input", { type: "checkbox", "data-tv": id, checked: visible.indexOf(id) >= 0 }),
            " ",
            cardName[id]
          ),
          dom(
            "button",
            {
              type: "button",
              class: "btn-icono",
              "data-sube": i,
              "aria-label": LP.t("pz.sub", { x: cardName[id] }),
              disabled: i === 0,
            },
            ui.IC.arriba
          ),
          dom(
            "button",
            {
              type: "button",
              class: "btn-icono",
              "data-baja": i,
              "aria-label": LP.t("pz.baj", { x: cardName[id] }),
              disabled: i === allCards.length - 1,
            },
            ui.IC.abajo
          )
        );
      });
    }
    function recNode() {
      return [
        dom("p", { class: "sub" }, LP.t("pz.z")),
        dom(
          "div",
          { class: "pila mt-s" },
          P.RECEIPT_FIELDS.map(function (x) {
            return dom(
              "label",
              { class: "casilla" },
              dom("input", { type: "checkbox", id: "pz-rec-" + x[0], "data-rec": x[0], checked: b.recibo[x[0]] }),
              " ",
              x[1]
            );
          }),
          dom(
            "label",
            { class: "casilla" },
            dom("input", {
              type: "checkbox",
              id: "pz-rec-logo",
              "data-logo": "",
              checked: receiptLogo && hasLogo,
              disabled: !hasLogo,
            }),
            " " + LP.t("pz.10")
          )
        ),
        hasLogo
          ? null
          : dom(
              "p",
              { class: "sub mt-s" },
              LP.t("pz.11") + " ",
              dom("a", { href: "#/config/empresa" }, LP.t("cfg.1")),
              "."
            ),
      ];
    }
    function aspNode() {
      return [
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pz-tema" }, LP.t("pz.12")),
            dom("select", { id: "pz-tema" }, options(P.THEMES, b.aspecto.tema))
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pz-fuente" }, LP.t("pz.13")),
            dom("select", { id: "pz-fuente" }, options(P.FONTS, b.aspecto.fuente))
          )
        ),
        dom(
          "p",
          { class: "sub mt-s" },
          LP.t("pz.14") + " ",
          dom("a", { href: "#/config/empresa" }, LP.t("cfg.1")),
          "."
        ),
      ];
    }

    dom.fill(el, [
      dom(
        "div",
        { class: "tarjeta-cab" },
        dom("div", null, dom("h3", null, LP.t("cfg.2")), dom("p", { class: "sub" }, LP.t("pz.15")))
      ),
      dom(
        "div",
        { class: "segmentado pz-apartados mb", role: "tablist", "aria-label": LP.t("pz.16") },
        SECTIONS.map(function (a) {
          return dom(
            "button",
            {
              type: "button",
              role: "tab",
              "data-pz-tab": a[0],
              class: a[0] === section ? "activo" : "",
              "aria-selected": a[0] === section ? "true" : "false",
            },
            a[1]
          );
        })
      ),
      dom("div", { id: "pz-cuerpo" }),
      dom(
        "div",
        { class: "fila mt", style: "justify-content:space-between" },
        dom("button", { type: "button", class: "btn btn-peligro-borde", id: "pz-fabrica" }, LP.t("pz.17")),
        dom("button", { type: "button", class: "btn btn-primario", id: "pz-guardar" }, LP.t("cli.1o"))
      ),
    ]);
    var body = el.querySelector("#pz-cuerpo");

    function vocabularyPreview() {
      var p = el.querySelector("#pz-voc-previa");
      if (!p) return;
      var c = b.vocabulario.cliente,
        u = b.vocabulario.unidad,
        pr = b.vocabulario.producto;
      p.textContent =
        LP.t("pz.18") + " " + c.s.toLowerCase() + "”, “12 " + u.p.toLowerCase() + "”, “" + pr.p + " " + LP.t("pz.19");
    }
    function show() {
      dom.fill(
        body,
        {
          vocabulario: vocNode,
          modulos: modNode,
          vistas: viewsNode,
          recibo: recNode,
          aspecto: aspNode,
        }[section]()
      );
      el.querySelectorAll("[data-pz-tab]").forEach(function (t) {
        var a = t.getAttribute("data-pz-tab") === section;
        t.classList.toggle("activo", a);
        t.setAttribute("aria-selected", a ? "true" : "false");
      });
      if (section === "vocabulario") vocabularyPreview();
    }
    show();

    el.addEventListener("click", function (ev) {
      var t = ev.target.closest ? ev.target.closest("[data-pz-tab]") : null;
      if (t) {
        section = t.getAttribute("data-pz-tab");
        show();
        return;
      }
      var s = ev.target.closest ? ev.target.closest("[data-sube],[data-baja]") : null;
      if (s) {
        var i = +(s.getAttribute("data-sube") || s.getAttribute("data-baja")),
          j = s.hasAttribute("data-sube") ? i - 1 : i + 1;
        if (j < 0 || j >= allCards.length) return;
        var x = allCards[i];
        allCards[i] = allCards[j];
        allCards[j] = x;
        dom.fill(el.querySelector("#pz-inicio"), cardsNode());
      }
    });
    el.addEventListener("change", function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-voc")) {
        var k = t.getAttribute("data-voc"),
          c = t.getAttribute("data-c"),
          e = b.vocabulario[k];
        if (c === "s") {
          var oldPlural =
            e.p === P.pluralize(e.s) || (e.p === P.FACTORY.vocabulario[k].p && e.s === P.FACTORY.vocabulario[k].s);
          e.s = t.value.trim().slice(0, P.MAX_WORD);
          if (oldPlural && e.s) {
            e.p = P.pluralize(e.s);
            el.querySelector("#pz-voc-" + k + "-p").value = e.p;
          } // the plural follows the singular as long as it wasn't typed by hand
          if (e.s) {
            var gp = P.normalizar({
              vocabulario: (function () {
                var o = {};
                o[k] = { s: e.s };
                return o;
              })(),
            }).vocabulario[k].g;
            e.g = gp;
            el.querySelector("#pz-voc-" + k + "-g").value = gp;
          }
        } else if (c === "p") e.p = t.value.trim().slice(0, P.MAX_WORD);
        else e.g = t.value === "f" ? "f" : "m";
        vocabularyPreview();
      } else if (t.hasAttribute("data-mod")) {
        b.modulos[t.getAttribute("data-mod")] = t.checked;
        if (t.getAttribute("data-mod") === "inventario" || t.getAttribute("data-mod") === "entregas") {
          var bl = el.querySelector("#pz-mod-bloquearSinExistencias"),
            ca = el.querySelector("#pz-mod-camiones");
          if (bl) {
            bl.disabled = !b.modulos.inventario;
            if (!b.modulos.inventario) {
              bl.checked = false;
              b.modulos.bloquearSinExistencias = false;
            }
          }
          if (ca) ca.disabled = !b.modulos.entregas;
        }
      } else if (t.id === "pz-pos-vista") b.vistas.pos.vista = t.value;
      else if (t.id === "pz-pos-orden") b.vistas.pos.orden = t.value;
      else if (t.id === "pz-ruta-modo") b.vistas.ruta.modo = t.value === "zona" ? "zona" : "lista";
      else if (t.hasAttribute("data-ruta")) b.vistas.ruta.campos[t.getAttribute("data-ruta")] = t.checked;
      else if (t.hasAttribute("data-toque"))
        tapMode = t.getAttribute("data-toque") === "tradicional" ? "tradicional" : "nuevo";
      else if (t.hasAttribute("data-pos")) b.vistas.pos[t.getAttribute("data-pos")] = t.checked;
      else if (t.hasAttribute("data-tv")) {
        var id = t.getAttribute("data-tv"),
          ix = visible.indexOf(id);
        if (t.checked && ix < 0) visible.push(id);
        else if (!t.checked && ix >= 0) visible.splice(ix, 1);
      } else if (t.hasAttribute("data-rec")) b.recibo[t.getAttribute("data-rec")] = t.checked;
      else if (t.hasAttribute("data-logo")) receiptLogo = t.checked;
      else if (t.id === "pz-tema") {
        b.aspecto.tema = t.value;
        LP.pers.lookPreview(b.aspecto);
      } else if (t.id === "pz-fuente") {
        b.aspecto.fuente = t.value;
        LP.pers.lookPreview(b.aspecto);
      }
    });
    function onGo() {
      window.removeEventListener("hashchange", onGo);
      LP.pers.lookPreview(null);
    } // not saved: what's saved comes back
    window.addEventListener("hashchange", onGo);

    el.querySelector("#pz-fabrica").onclick = function () {
      ui.confirmar(LP.t("pz.1a"), { titulo: LP.t("pz.17"), textoSi: LP.t("pz.17"), peligro: true }).then(
        function (yes) {
          if (!yes) return;
          var savedFields = b.campos;
          b = P.defecto();
          b.campos = savedFields;
          tapMode = "nuevo"; // going back to factory settings doesn't delete custom fields (they have their own section)
          visible = b.vistas.inicio.slice();
          allCards = visible.slice();
          receiptLogo = !!m.logoEnRecibo;
          P.lookPreview(b.aspecto);
          show();
          ui.toast(LP.t("pz.1b"), { tipo: "info" });
        }
      );
    };
    el.querySelector("#pz-guardar").onclick = function () {
      if (!LP.permisos.puede("config:empresa")) {
        ui.toast(LP.t("pz.1c"), { tipo: "aviso" });
        return;
      }
      var empty = P.VOCABULARY.filter(function (x) {
        return !b.vocabulario[x[0]].s;
      });
      if (empty.length) {
        ui.toast(
          LP.t("pz.1d") +
            " " +
            empty
              .map(function (x) {
                return x[1];
              })
              .join(", ") +
            ".",
          { tipo: "aviso" }
        );
        section = "vocabulario";
        show();
        return;
      }
      b.vistas.inicio = allCards.filter(function (id) {
        return visible.indexOf(id) >= 0;
      });
      var c = D.config(),
        newOne = P.normalizar(b);
      c.personalizacion = newOne;
      if (tapMode === "tradicional") c.modoToquePos = "tradicional";
      else delete c.modoToquePos;
      if (hasLogo && (c.marca || {}).logoEnRecibo !== receiptLogo) {
        c.marca = c.marca || {};
        c.marca.logoEnRecibo = receiptLogo;
      }
      D.guardarConfig(c);
      P.refrescar();
      var upload =
        LP.login && LP.login.activo && LP.login.subirPersonalizacion
          ? LP.login.subirPersonalizacion(true)
          : Promise.resolve(true);
      if (LP.login && LP.login.activo && LP.login.subirMarca && hasLogo) LP.login.subirMarca();
      upload.then(function (ok) {
        if (ok !== false) ui.toast(LP.t("pz.1e"));
      });
      window.removeEventListener("hashchange", onGo);
      ui.refrescar();
    };
  }

  return { pintar: paint };
})();
