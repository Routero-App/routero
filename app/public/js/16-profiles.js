/* =====================================================================
   16-profiles.js — Settings → Team → Profiles (LP.profilesUI)
   List of the company's profiles, grouped permission matrix, sales scope, start screen,
   duplicate, rename and delete (not if in use). Everything is saved on the server (routero_perfil_*):
   validated there and from there it reaches all the company's devices.
   Whoever has equipo:gestionar but not perfiles:editar only sees the list.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.profilesUI = (function () {
  "use strict";
  var U = LP.util;

  var SCREENS = LP.i18n.vivo(function () {
    return [
      ["inicio", LP.t("app.1")],
      ["pos", LP.t("app.2")],
      ["ventas", LP.t("perm.h")],
      ["clientes", LP.t("pers.2")],
      ["catalogo", LP.t("perm.e")],
      ["inventario", LP.t("sy.12")],
      ["entregas", LP.t("perm.n")],
      ["entregas/chofer", LP.t("perf.1")],
      ["pagos", LP.t("app.3")],
      ["config", LP.t("perm.s")],
    ];
  });

  function customer() {
    return LP.login.cliente();
  }
  function company() {
    return LP.login.sesion().empresaId;
  }
  function msgError(e) {
    return LP.login.msgError(e);
  }

  function scopeText(a) {
    var x = LP.permisos.SCOPES.filter(function (z) {
      return z[0] === a;
    })[0];
    return x ? x[1] : a;
  }

  /** Paints the list in `el`. op.alCambiar() is called after saving or deleting. */
  function paint(el, op) {
    op = op || {};
    var edits = LP.permisos.puede("perfiles:editar");
    dom.fill(el, [
      dom(
        "div",
        { class: "fila-entre" },
        dom("h4", { style: "margin:0" }, LP.t("perf.3")),
        edits
          ? dom("button", { type: "button", class: "btn btn-primario btn-chico", id: "pf-nuevo" }, LP.t("perf.4"))
          : null
      ),
      dom("p", { class: "sub" }, LP.t("perf.5")),
      dom("div", { id: "pf-error", class: "login-error", role: "alert" }),
      dom("div", { class: "lista-filas", id: "pf-lista" }, dom("p", { class: "sub" }, LP.t("login.2d"))),
    ]);
    function msg(t) {
      var e = el.querySelector("#pf-error");
      if (e) e.textContent = t || "";
    }
    var profiles = [];

    function load() {
      return customer()
        .rpc("routero_perfiles", { p_empresa: company() })
        .then(function (r) {
          if (r.error) throw r.error;
          profiles = r.data || [];
          var list = el.querySelector("#pf-lista");
          dom.fill(
            list,
            profiles.map(function (p, i) {
              return dom(
                "div",
                { class: "fila-lista", "data-pf": i },
                dom("span", {
                  class: "pf-color",
                  style: "display:inline-block;width:14px;height:14px;border-radius:50%;background:" + (p.color || ""),
                }),
                dom(
                  "div",
                  { class: "crece" },
                  dom("div", { class: "nombre-fila" }, p.nombre),
                  dom(
                    "div",
                    { class: "sub" },
                    U.plural(p.en_uso || 0, LP.t("pl.persona"), LP.t("pl.personas")) + " · ",
                    scopeText(p.alcance_ventas),
                    " · ",
                    p.permisos.length,
                    " " + LP.t("perf.n")
                  )
                ),
                edits
                  ? [
                      dom("button", { type: "button", class: "btn btn-chico", "data-a": "editar" }, LP.t("perf.6")),
                      dom("button", { type: "button", class: "btn btn-chico", "data-a": "duplicar" }, LP.t("perf.7")),
                      dom(
                        "button",
                        {
                          type: "button",
                          class: "btn btn-chico btn-peligro-borde",
                          "data-a": "eliminar",
                          disabled: p.en_uso,
                          title: p.en_uso ? LP.t("perf.uso") : null,
                        },
                        LP.t("perf.8")
                      ),
                    ]
                  : null
              );
            })
          );
        })
        .catch(function (e) {
          msg(msgError(e));
        });
    }

    function finished() {
      load();
      if (op.alCambiar) op.alCambiar();
    }

    function editor(base, isNew) {
      var p = base
        ? JSON.parse(JSON.stringify(base))
        : {
            nombre: "",
            color: "#4b5563",
            permisos: ["ver:inicio"],
            alcance_ventas: "propias_dia",
            pantalla_inicial: "inicio",
          };
      var groups = [],
        byGroup = {};
      // Permissions of a module that's off (Settings → Customize) aren't offered here, but the profile keeps them as they are.
      var visible = LP.permisos.visibleCatalog(),
        visibleKeys = visible.map(function (c) {
          return c[0];
        });
      var hidden = p.permisos.filter(function (c) {
        return visibleKeys.indexOf(c) < 0;
      });
      visible.forEach(function (c) {
        if (!byGroup[c[2]]) {
          byGroup[c[2]] = [];
          groups.push(c[2]);
        }
        byGroup[c[2]].push(c);
      });
      var content = [
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-nombre" }, LP.t("perf.9")),
            dom("input", { id: "pf-nombre", maxlength: "40", value: p.nombre, "data-autofocus": "" })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-color" }, LP.t("perf.a")),
            dom("input", { id: "pf-color", type: "color", value: p.color || "#4b5563" })
          )
        ),
        dom(
          "div",
          { class: "rejilla r2 mt-s" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-alcance" }, LP.t("perf.b")),
            dom(
              "select",
              { id: "pf-alcance" },
              LP.permisos.SCOPES.map(function (a) {
                return dom("option", { value: a[0], selected: a[0] === p.alcance_ventas }, a[1]);
              })
            )
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pf-inicio" }, LP.t("perf.c")),
            dom("select", { id: "pf-inicio" })
          )
        ),
        dom("p", { class: "sub mt-s" }, LP.t("perf.d")),
        dom(
          "div",
          { id: "pf-matriz" },
          groups.map(function (g) {
            return dom(
              "fieldset",
              { class: "mt-s", style: "border:1px solid var(--borde,#ddd);border-radius:8px;padding:8px 12px" },
              dom("legend", { class: "negrita" }, g),
              byGroup[g].map(function (c) {
                return [
                  dom(
                    "label",
                    { class: "casilla" },
                    dom("input", { type: "checkbox", "data-p": c[0], checked: p.permisos.indexOf(c[0]) >= 0 }),
                    " ",
                    c[1]
                  ),
                  c[0] === "perfiles:editar"
                    ? dom("p", { class: "sub", id: "pf-nota-editar" }, LP.t("perm.nota"))
                    : null,
                ];
              })
            );
          })
        ),
        dom("div", { id: "pf-error-m", class: "login-error", role: "alert" }),
      ];
      LP.ui.modal({
        titulo: isNew ? (base ? LP.t("perf.e") : LP.t("perf.4")) : LP.t("perf.f"),
        tam: "grande",
        contenido: content,
        botones: [
          { texto: LP.t("app.a") },
          {
            texto: LP.t("login.2j"),
            clase: "btn-primario",
            id: "pf-guardar",
            accion: function (m) {
              var err = m.querySelector("#pf-error-m");
              err.textContent = "";
              var name = m.querySelector("#pf-nombre").value.trim();
              if (!name) {
                err.textContent = LP.t("perf.g");
                return false;
              }
              var permissions = [].map
                .call(m.querySelectorAll("[data-p]:checked"), function (x) {
                  return x.getAttribute("data-p");
                })
                .concat(hidden);
              var home = m.querySelector("#pf-inicio").value;
              var data = {
                nombre: name,
                color: m.querySelector("#pf-color").value,
                permisos: permissions,
                alcance_ventas: m.querySelector("#pf-alcance").value,
                pantalla_inicial: home,
              };
              if (!isNew) {
                data.id = p.id;
                data.version = p.version;
              }
              return customer()
                .rpc("routero_perfil_guardar", { p_empresa: company(), p_perfil: data })
                .then(function (r) {
                  if (r.error) throw r.error;
                  if (r.data && r.data.estado === "conflicto") {
                    err.textContent = LP.t("perf.h");
                    return false;
                  }
                  LP.ui.toast(LP.t("perf.i"));
                  finished();
                  return true;
                })
                .catch(function (e) {
                  err.textContent = msgError(e);
                  return false;
                });
            },
          },
        ],
        alMontar: function (m) {
          function possibleScreens() {
            var marked = [].map
              .call(m.querySelectorAll("[data-p]:checked"), function (x) {
                return x.getAttribute("data-p");
              })
              .concat(hidden);
            var sel = m.querySelector("#pf-inicio"),
              current = sel.value || p.pantalla_inicial;
            var valid = SCREENS.filter(function (x) {
              return marked.indexOf("ver:" + x[0].split("/")[0]) >= 0;
            });
            dom.fill(
              sel,
              valid.map(function (x) {
                return dom("option", { value: x[0], selected: x[0] === current }, x[1]);
              })
            );
            if (!valid.length) dom.fill(sel, dom("option", { value: "inicio" }, LP.t("app.1")));
          }
          possibleScreens();
          m.querySelector("#pf-matriz").addEventListener("change", possibleScreens);
        },
      });
    }

    el.onclick = function (ev) {
      // assigned (not added): pintar() may be called again
      var newOne = ev.target.closest ? ev.target.closest("#pf-nuevo") : null;
      if (newOne) {
        msg("");
        return editor(null, true);
      }
      var b = ev.target.closest ? ev.target.closest("[data-a]") : null;
      if (!b) return;
      var row = b.closest("[data-pf]");
      if (!row) return;
      var p = profiles[+row.getAttribute("data-pf")],
        a = b.getAttribute("data-a");
      msg("");
      if (a === "editar") editor(p, false);
      else if (a === "duplicar")
        editor(Object.assign({}, p, { nombre: (p.nombre + " " + LP.t("fx.copia")).slice(0, 40) }), true);
      else if (a === "eliminar") {
        LP.ui
          .confirmar(LP.t("perf.j") + p.nombre + LP.t("perf.k"), {
            titulo: LP.t("perf.l"),
            textoSi: LP.t("perf.8"),
            peligro: true,
          })
          .then(function (yes) {
            if (!yes) return;
            customer()
              .rpc("routero_perfil_eliminar", { p_empresa: company(), p_perfil: p.id })
              .then(function (r) {
                if (r.error) throw r.error;
                LP.ui.toast(LP.t("perf.m"));
                finished();
              })
              .catch(function (e) {
                msg(msgError(e));
              });
          });
      }
    };
    return load();
  }

  return { pintar: paint };
})();
