/* =====================================================================
   16-perfiles.js — Configuración → Equipo → Perfiles (LP.perfilesUI)
   Lista de perfiles de la empresa, matriz de permisos agrupada, alcance de ventas, pantalla inicial,
   duplicar, renombrar y eliminar (no si está en uso). Todo se guarda en el servidor (routero_perfil_*):
   ahí se valida y de ahí llega a todos los dispositivos de la empresa.
   Quien tiene equipo:gestionar pero no perfiles:editar solo ve la lista.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.perfilesUI = (function () {
  "use strict";
  var U = LP.util,
    esc = U.esc;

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
    var x = LP.permisos.ALCANCES.filter(function (z) {
      return z[0] === a;
    })[0];
    return x ? x[1] : a;
  }

  /** Pinta la lista en `el`. op.alCambiar() se llama después de guardar o eliminar. */
  function paint(el, op) {
    op = op || {};
    var edits = LP.permisos.puede("perfiles:editar");
    el.innerHTML =
      '<div class="fila-entre"><h4 style="margin:0">' +
      LP.t("perf.3") +
      "</h4>" +
      (edits
        ? '<button type="button" class="btn btn-primario btn-chico" id="pf-nuevo">' + LP.t("perf.4") + "</button>"
        : "") +
      "</div>" +
      '<p class="sub">' +
      LP.t("perf.5") +
      "</p>" +
      '<div id="pf-error" class="login-error" role="alert"></div><div class="lista-filas" id="pf-lista"><p class="sub">' +
      LP.t("login.2d") +
      "</p></div>";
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
          list.innerHTML = profiles
            .map(function (p, i) {
              return (
                '<div class="fila-lista" data-pf="' +
                i +
                '"><span class="pf-color" style="display:inline-block;width:14px;height:14px;border-radius:50%;background:' +
                esc(p.color) +
                '"></span>' +
                '<div class="crece"><div class="nombre-fila">' +
                esc(p.nombre) +
                '</div><div class="sub">' +
                U.plural(p.en_uso || 0, LP.t("pl.persona"), LP.t("pl.personas")) +
                " · " +
                esc(scopeText(p.alcance_ventas)) +
                " · " +
                p.permisos.length +
                " " +
                LP.t("perf.n") +
                "</div></div>" +
                (edits
                  ? '<button type="button" class="btn btn-chico" data-a="editar">' +
                    LP.t("perf.6") +
                    '</button><button type="button" class="btn btn-chico" data-a="duplicar">' +
                    LP.t("perf.7") +
                    "</button>" +
                    '<button type="button" class="btn btn-chico btn-peligro-borde" data-a="eliminar"' +
                    (p.en_uso ? ' disabled title="' + esc(LP.t("perf.uso")) + '"' : "") +
                    ">" +
                    LP.t("perf.8") +
                    "</button>"
                  : "") +
                "</div>"
              );
            })
            .join("");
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
      // Los permisos de un módulo apagado (Configuración → Personalizar) no se ofrecen aquí, pero el perfil los conserva tal cual.
      var visible = LP.permisos.catalogoVisible(),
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
      var html =
        '<div class="rejilla r2"><div class="campo"><label for="pf-nombre">' +
        LP.t("perf.9") +
        '</label><input id="pf-nombre" maxlength="40" value="' +
        esc(p.nombre) +
        '" data-autofocus></div>' +
        '<div class="campo"><label for="pf-color">' +
        LP.t("perf.a") +
        '</label><input id="pf-color" type="color" value="' +
        esc(p.color || "#4b5563") +
        '"></div></div>' +
        '<div class="rejilla r2 mt-s"><div class="campo"><label for="pf-alcance">' +
        LP.t("perf.b") +
        '</label><select id="pf-alcance">' +
        LP.permisos.ALCANCES.map(function (a) {
          return (
            '<option value="' +
            a[0] +
            '"' +
            (a[0] === p.alcance_ventas ? " selected" : "") +
            ">" +
            esc(a[1]) +
            "</option>"
          );
        }).join("") +
        "</select></div>" +
        '<div class="campo"><label for="pf-inicio">' +
        LP.t("perf.c") +
        '</label><select id="pf-inicio"></select></div></div>' +
        '<p class="sub mt-s">' +
        LP.t("perf.d") +
        "</p>" +
        '<div id="pf-matriz">' +
        groups
          .map(function (g) {
            return (
              '<fieldset class="mt-s" style="border:1px solid var(--borde,#ddd);border-radius:8px;padding:8px 12px"><legend class="negrita">' +
              esc(g) +
              "</legend>" +
              byGroup[g]
                .map(function (c) {
                  return (
                    '<label class="casilla"><input type="checkbox" data-p="' +
                    esc(c[0]) +
                    '"' +
                    (p.permisos.indexOf(c[0]) >= 0 ? " checked" : "") +
                    "> " +
                    esc(c[1]) +
                    "</label>" +
                    // S-14: perfiles:editar no equivale a ser el dueño; el servidor solo deja dar permisos que quien edita ya tiene
                    (c[0] === "perfiles:editar"
                      ? '<p class="sub" id="pf-nota-editar">' + esc(LP.t("perm.nota")) + "</p>"
                      : "")
                  );
                })
                .join("") +
              "</fieldset>"
            );
          })
          .join("") +
        "</div>" +
        '<div id="pf-error-m" class="login-error" role="alert"></div>';
      LP.ui.modal({
        titulo: isNew ? (base ? LP.t("perf.e") : LP.t("perf.4")) : LP.t("perf.f"),
        tam: "grande",
        html: html,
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
            sel.innerHTML = valid
              .map(function (x) {
                return (
                  '<option value="' + x[0] + '"' + (x[0] === current ? " selected" : "") + ">" + esc(x[1]) + "</option>"
                );
              })
              .join("");
            if (!valid.length) sel.innerHTML = '<option value="inicio">' + LP.t("app.1") + "</option>";
          }
          possibleScreens();
          m.querySelector("#pf-matriz").addEventListener("change", possibleScreens);
        },
      });
    }

    el.onclick = function (ev) {
      // se asigna (no se suma): pintar() puede volver a llamarse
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
