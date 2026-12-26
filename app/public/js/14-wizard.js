/* =====================================================================
   14-wizard.js — First-time wizard (LP.asistente)
   Only appears in a new, empty installation (see seedNew in
   01-store.js). Four steps: business type, brand, modules and products.
   Can be opened again from Settings → Company and receipt.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.asistente = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    IC = LP.ui.IC,
    D = null;
  var open = null,
    linked = false;

  function data() {
    return D || (D = LP.datos);
  }

  /** Can this person load the sample material? (without a Routero session: yes; with a session: config:demo permission) */
  function canSample() {
    return !(LP.login && LP.login.activo) || LP.permisos.puede("config:demo");
  }

  function lines(t) {
    return String(t || "")
      .split(/\n/)
      .map(function (x) {
        return x.trim();
      })
      .filter(function (x, i, a) {
        return x && a.indexOf(x) === i;
      });
  }

  function openIt(step) {
    if (open || (LP.login && LP.login.activo && !LP.permisos.puede("config:empresa"))) return;
    var cfg = data().config(),
      m = cfg.marca || {},
      draft = data().meta("asistentePlantilla") || {};
    var type = draft.tipo || (cfg.personalizacion || {}).plantilla || "generica";
    if (!LP.plantillas.buscar(type)) type = "generica";
    var state = {
      tipo: type,
      modulos:
        draft.modulos ||
        ((cfg.personalizacion || {}).plantilla
          ? LP.pers.normalizar(cfg.personalizacion).modulos
          : LP.plantillas.preferencias(type).modulos),
      paso: Math.max(1, Math.min(4, step || 1)),
      nombre: cfg.empresa.nombre === "Mi empresa" ? "" : cfg.empresa.nombre,
      logo: m.logo || "",
      c1: m.colorPrincipal || "#12263F",
      c2: m.colorAcento || "#F0761E",
      tel: cfg.empresa.telefono || "",
      ciudad: m.ciudad || "",
      estado: m.estado || "",
      catalogo: "vacio",
      vendedores: (cfg.vendedores && cfg.vendedores.length ? cfg.vendedores : [LP.t("asis.1")]).join("\n"),
      zonas: (cfg.zonas && cfg.zonas.length ? cfg.zonas : [LP.t("asis.2"), LP.t("asis.3")]).join("\n"),
      camiones: (cfg.camiones && cfg.camiones.length
        ? cfg.camiones.map(function (c) {
            return c.nombre;
          })
        : [LP.t("asis.4")]
      ).join("\n"),
    };
    var finishing = false;
    var m_ = ui.modal({
      titulo: LP.t("asis.5"),
      tam: "completo",
      fijo: true,
      contenido: dom("div", { id: "as-cuerpo", class: "asistente" }),
      alCerrar: function () {
        open = null;
        if (!finishing) LP.marca.vistaPrevia(null);
      },
    });
    open = m_;
    var body = m_.el.querySelector("#as-cuerpo");

    function points() {
      return dom(
        "div",
        { class: "as-pasos", "aria-label": LP.t("asis.paso", { n: state.paso }) },
        [1, 2, 3, 4].map(function (n) {
          return dom("span", { class: "as-paso" + (n === state.paso ? " activo" : n < state.paso ? " hecho" : "") }, n);
        }),
        dom("span", { class: "sub" }, LP.t("asis.7") + " ", state.paso, " " + LP.t("asis.8"))
      );
    }
    function footer(nextText, extra) {
      return dom(
        "div",
        { class: "as-pie" },
        dom(
          "button",
          { type: "button", class: "btn btn-secundario", id: "as-omitir" },
          LP.t(canSample() && !data().productos().length && !data().hayDemo() ? "asis.saltar" : "asis.9")
        ),
        dom("span", { class: "crece" }),
        state.paso > 1 ? dom("button", { type: "button", class: "btn", id: "as-atras" }, LP.t("asis.a")) : null,
        extra || "",
        dom("button", { type: "button", class: "btn btn-primario btn-grande", id: "as-sig" }, nextText)
      );
    }

    function paso2() {
      dom.fill(body, [
        points(),
        dom("h3", null, LP.t("asis.b")),
        dom("p", { class: "sub mb" }, LP.t("asis.c")),
        dom(
          "div",
          { class: "rejilla r2" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-nombre", class: "obligatorio" }, LP.t("asis.d")),
            dom("input", {
              id: "as-nombre",
              value: state.nombre,
              placeholder: LP.t("asis.ej"),
              autocomplete: "off",
              "data-autofocus": "",
            })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-tel" }, LP.t("pers.1k")),
            dom("input", { id: "as-tel", inputmode: "tel", value: state.tel })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-ciudad" }, LP.t("asis.e")),
            dom("input", { id: "as-ciudad", value: state.ciudad })
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-estado" }, LP.t("asis.f")),
            dom("input", { id: "as-estado", value: state.estado, maxlength: "30" })
          )
        ),
        dom(
          "div",
          { class: "rejilla r2 mt" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-c1" }, LP.t("asis.g")),
            dom(
              "div",
              { class: "fila", style: "flex-wrap:nowrap" },
              dom("input", {
                type: "color",
                id: "as-c1p",
                value: state.c1.toLowerCase(),
                style: "width:56px;min-height:44px;padding:2px",
                "aria-label": LP.t("asis.pick1"),
              }),
              dom("input", { id: "as-c1", value: state.c1, maxlength: "7" })
            )
          ),
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "as-c2" }, LP.t("asis.h")),
            dom(
              "div",
              { class: "fila", style: "flex-wrap:nowrap" },
              dom("input", {
                type: "color",
                id: "as-c2p",
                value: state.c2.toLowerCase(),
                style: "width:56px;min-height:44px;padding:2px",
                "aria-label": LP.t("asis.pick2"),
              }),
              dom("input", { id: "as-c2", value: state.c2, maxlength: "7" })
            )
          )
        ),
        dom("div", { id: "as-avisos" }),
        dom(
          "div",
          { class: "campo mt" },
          dom("span", { class: "etiqueta" }, LP.t("asis.i")),
          dom(
            "div",
            { class: "fila" },
            dom("div", { id: "as-logo-vista" }),
            dom("label", { class: "btn", for: "as-logo", style: "cursor:pointer" }, LP.t("asis.j")),
            dom("input", {
              type: "file",
              id: "as-logo",
              accept: "image/png,image/jpeg",
              class: "oculto",
              "aria-label": LP.t("asis.k"),
            }),
            dom("button", { type: "button", class: "btn btn-secundario", id: "as-sin-logo" }, LP.t("asis.l"))
          )
        ),
        dom("p", { class: "sub mt" }, LP.t("asis.m")),
        footer(LP.t("com.r")),
      ]);
      function read() {
        state.nombre = body.querySelector("#as-nombre").value.trim();
        state.tel = body.querySelector("#as-tel").value.trim();
        state.ciudad = body.querySelector("#as-ciudad").value.trim();
        state.estado = body.querySelector("#as-estado").value.trim();
        state.c1 = body.querySelector("#as-c1").value.trim();
        state.c2 = body.querySelector("#as-c2").value.trim();
      }
      function view() {
        read();
        var av = LP.marca.avisos(state.c1, state.c2);
        dom.fill(
          body.querySelector("#as-avisos"),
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
        var logoBox = body.querySelector("#as-logo-vista");
        if (logoBox.getAttribute("data-ref") !== state.logo) {
          logoBox.setAttribute("data-ref", state.logo);
          LP.marca.pintarLogo(logoBox, state.logo, LP.t("asis.p"), LP.t("asis.o"));
        }
        if (LP.marca.validHex(state.c1) && LP.marca.validHex(state.c2)) {
          LP.marca.vistaPrevia({
            nombre: state.nombre || "Mi empresa",
            nombreCorto: state.nombre || "Mi empresa",
            eslogan: "",
            colorPrincipal: state.c1,
            colorAcento: state.c2,
            logo: state.logo,
          });
        }
      }
      [
        ["#as-c1", "#as-c1p"],
        ["#as-c2", "#as-c2p"],
      ].forEach(function (par) {
        var t = body.querySelector(par[0]),
          p = body.querySelector(par[1]);
        t.addEventListener("input", function () {
          if (LP.marca.validHex(t.value)) p.value = t.value.toLowerCase();
          view();
        });
        p.addEventListener("input", function () {
          t.value = p.value.toUpperCase();
          view();
        });
      });
      body.querySelector("#as-nombre").addEventListener("input", view);
      body.querySelector("#as-logo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        LP.marca.uploadChosenLogo(f).then(
          function (ref) {
            state.logo = ref;
            view();
          },
          function (er) {
            ui.toast(er.message, { tipo: "peligro", titulo: LP.t("asis.p") });
          }
        );
        ev.target.value = "";
      });
      body.querySelector("#as-sin-logo").onclick = function () {
        state.logo = "";
        view();
      };
      ui.al(body, "click", "[data-sug]", function (b) {
        var which = b.getAttribute("data-sug") === "principal" ? "#as-c1" : "#as-c2";
        body.querySelector(which).value = b.getAttribute("data-c");
        body.querySelector(which + "p").value = b.getAttribute("data-c").toLowerCase();
        view();
      });
      body.querySelector("#as-sig").onclick = function () {
        read();
        LP.comun.limpiarErrores(body);
        if (!state.nombre) {
          LP.comun.marcarError(body.querySelector("#as-nombre"), LP.t("asis.q"));
          return;
        }
        if (!LP.marca.validHex(state.c1) || !LP.marca.validHex(state.c2)) {
          LP.comun.marcarError(body.querySelector(LP.marca.validHex(state.c1) ? "#as-c2" : "#as-c1"), LP.t("asis.r"));
          return;
        }
        var c = data().config();
        c.empresa.nombre = state.nombre;
        c.empresa.telefono = state.tel;
        c.marca = Object.assign(c.marca || {}, {
          nombre: state.nombre,
          nombreCorto: state.nombre,
          telefono: state.tel,
          ciudad: state.ciudad,
          estado: state.estado,
          colorPrincipal: state.c1.toUpperCase(),
          colorAcento: state.c2.toUpperCase(),
          logo: state.logo,
          logoEnRecibo: !!state.logo,
        });
        data().guardarConfig(c);
        LP.marca.vistaPrevia(null);
        if (LP.login && LP.login.activo) LP.login.subirMarca();
        state.paso = 3;
        goToStep();
      };
      view();
    }

    function paso1() {
      dom.fill(body, [
        points(),
        dom("h3", null, LP.t("asis.s")),
        dom("p", { class: "sub mb" }, LP.t("asis.t")),
        canSample() && !data().productos().length && !data().hayDemo()
          ? dom("p", { class: "sub mb", id: "as-nota-saltar" }, LP.t("asis.saltarNota"))
          : null,
        dom(
          "div",
          { class: "opciones-variante as-opciones" },
          LP.plantillas.lista().map(function (p) {
            return dom(
              "button",
              {
                type: "button",
                class: "opcion-var" + (state.tipo === p.id ? " activo" : ""),
                "data-tipo": p.id,
                id: "as-tipo-" + (p.id || ""),
                "aria-pressed": state.tipo === p.id,
              },
              dom("span", { class: "ov-nombre" }, p.nombre),
              dom("span", { class: "ov-det" }, p.categorias.join(" · "))
            );
          })
        ),
        footer(LP.t("com.r")),
      ]);
      ui.al(body, "click", "[data-tipo]", function (b) {
        var id = b.getAttribute("data-tipo");
        if (id !== state.tipo) {
          state.tipo = id;
          state.modulos = LP.plantillas.preferencias(id).modulos;
        }
        goToStep();
      });
      body.querySelector("#as-sig").onclick = function () {
        state.paso = 2;
        goToStep();
      };
    }
    function paso3() {
      var template = LP.plantillas.buscar(state.tipo);
      dom.fill(body, [
        points(),
        dom("h3", null, LP.t("asis.u")),
        dom("p", { class: "sub mb" }, LP.t("asis.v")),
        LP.pers.MODULES.map(function (m) {
          return dom(
            "label",
            { class: "casilla" },
            dom("input", { type: "checkbox", "data-modulo": m[0], checked: state.modulos[m[0]] }),
            " ",
            dom("span", null, m[1])
          );
        }),
        dom("p", { class: "sub mt" }, LP.t("asis.w") + " " + template.perfilesSugeridos.join(", ") + LP.t("asis.x")),
        footer(LP.t("com.r")),
      ]);
      body.querySelector("#as-sig").onclick = function () {
        body.querySelectorAll("[data-modulo]").forEach(function (i) {
          state.modulos[i.getAttribute("data-modulo")] = i.checked;
        });
        if (!state.modulos.entregas) state.modulos.camiones = false;
        if (!state.modulos.inventario) state.modulos.bloquearSinExistencias = false;
        state.paso = 4;
        goToStep();
      };
    }
    function paso4() {
      var ops = [
        ["vacio", LP.t("asis.y"), LP.t("asis.z")],
        ["csv", LP.t("asis.10"), LP.t("asis.11")],
        ["ejemplo", LP.t("com.1s"), LP.t("asis.12")],
      ];
      dom.fill(body, [
        points(),
        dom("h3", null, LP.t("asis.13")),
        dom("p", { class: "sub mb" }, LP.t("asis.14")),
        dom(
          "div",
          { class: "opciones-variante as-opciones" },
          ops.map(function (o) {
            return dom(
              "button",
              {
                type: "button",
                class: "opcion-var" + (state.catalogo === o[0] ? " activo" : ""),
                "data-op": o[0],
                id: "as-op-" + o[0],
              },
              dom("span", { class: "ov-nombre" }, o[1]),
              dom("span", { class: "ov-det" }, o[2])
            );
          })
        ),
        footer(LP.t("asis.15")),
      ]);
      ui.al(body, "click", "[data-op]", function (b) {
        state.catalogo = b.getAttribute("data-op");
        body.querySelectorAll("[data-op]").forEach(function (x) {
          x.classList.toggle("activo", x === b);
        });
      });
      body.querySelector("#as-sig").onclick = async function () {
        var button = body.querySelector("#as-sig"),
          actor = LP.login && LP.login.activo && LP.login.sesion();
        button.disabled = true;
        try {
          if (state.catalogo === "csv") {
            // Only the module is enabled; the profile's real permission is still required.
            if (LP.login && LP.login.activo && !LP.permisos.perfil().permisos.includes("config:importar"))
              throw new Error(LP.t("asis.16"));
            state.modulos.importar = true;
          }
          if (state.catalogo === "ejemplo" && LP.login && LP.login.activo && !LP.permisos.puede("config:demo"))
            throw new Error(LP.t("asis.17"));
          await LP.plantillas.aplicar(state.tipo, state.modulos);
          var current = LP.login && LP.login.activo && LP.login.sesion();
          if (actor && (!current || current.usuarioId !== actor.usuarioId || current.empresaId !== actor.empresaId))
            throw new Error(LP.t("asis.18"));
          if (state.catalogo === "ejemplo" && !data().hayDemo()) data().cargarDemo();
          data().guardarMeta("asistentePlantilla", null);
          data().finishWizard();
          finishing = true;
          m_.cerrar();
          LP.marca.aplicar();
          ui.toast(LP.t("asis.1a"));
          ui.ir(state.catalogo === "csv" ? "config/importar-productos" : "inicio");
        } catch (e) {
          ui.toast(e.message, { tipo: "aviso" });
          button.disabled = false;
        }
      };
    }

    function goToStep() {
      data().guardarMeta("asistentePaso", state.paso);
      data().guardarMeta("asistentePlantilla", { tipo: state.tipo, modulos: state.modulos });
      [null, paso1, paso2, paso3, paso4][state.paso]();
      var at = body.querySelector("#as-atras");
      if (at)
        at.onclick = function () {
          state.paso--;
          goToStep();
        };
      body.querySelector("#as-omitir").onclick = async function () {
        // Skip in a company that is still empty: it's filled with RANDOM sample material (invented businesses and prices,
        // marked "Sample", only on this device) so the app can be explored. Deleted in Settings → Sample material.
        var b = body.querySelector("#as-omitir"),
          actor = LP.login && LP.login.activo && LP.login.sesion();
        if (b) b.disabled = true;
        var withSample = canSample() && !data().productos().length && !data().hayDemo();
        if (actor) {
          // Nothing stays on the device: so the wizard doesn't come back on the next opening, the server must know the
          // company is already set up → the generic template is saved with the chosen modules (the same as "no changes").
          try {
            await LP.plantillas.aplicar(state.tipo, state.modulos);
          } catch (e) {
            if (b) b.disabled = false;
            ui.toast(e.message, { tipo: "aviso" });
            return;
          }
          var current = LP.login.sesion();
          if (!current || current.usuarioId !== actor.usuarioId || current.empresaId !== actor.empresaId) return;
        }
        finishing = true;
        data().finishWizard();
        withSample = !!(withSample && data().cargarDemo());
        m_.cerrar();
        LP.marca.vistaPrevia(null);
        if (withSample) {
          ui.toast(LP.t("asis.saltoEj"), { tipo: "info" });
          ui.ir("inicio");
          if (LP.ui.refrescar) LP.ui.refrescar();
        } else ui.toast(LP.t("asis.1b"), { tipo: "info" });
      };
    }
    goToStep();
  }

  /** At startup: opens the wizard if the installation is new and it was left pending. */
  function start() {
    var s = LP.login && LP.login.activo && LP.login.sesion(),
      c = data().config();
    // A new Routero space starts empty without the old local wizard flag.
    if (
      !window.LP_SIN_ASISTENTE &&
      s &&
      LP.permisos.puede("config:empresa") &&
      !(c.personalizacion || {}).plantilla &&
      !((c.personalizacionMeta || {}).version > 0) &&
      !data().meta("plantillasIniciado") &&
      !data().productos().length &&
      !data().ventas().length
    ) {
      data().guardarMeta("plantillasIniciado", true);
      data().guardarMeta("asistentePendiente", true);
    }
    if (!linked) {
      linked = true;
      window.addEventListener("hashchange", function () {
        if (data().asistentePendiente() && !open && /^#\/?(inicio)?$/.test(location.hash))
          openIt(data().meta("asistentePaso") || 1);
      });
    }
    if (data().asistentePendiente()) openIt(data().meta("asistentePaso") || 1);
  }

  return { iniciar: start, abrir: openIt };
})();
