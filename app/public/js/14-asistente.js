/* =====================================================================
   14-asistente.js — Asistente de primera vez (LP.asistente)
   Solo aparece en una instalación nueva y vacía (ver sembrarNueva en
   01-almacen.js). Cuatro pasos: tipo de negocio, marca, módulos y productos.
   Se puede volver a abrir desde Configuración → Empresa y recibo.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.asistente = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    IC = LP.ui.IC,
    esc = U.esc,
    D = null;
  var open = null,
    linked = false;

  function data() {
    return D || (D = LP.datos);
  }

  /** ¿Puede esta persona cargar el material de prueba? (sin sesión de Routero: sí; con sesión: permiso config:demo) */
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

  function abrir(step) {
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
      html: '<div id="as-cuerpo" class="asistente"></div>',
      alCerrar: function () {
        open = null;
        if (!finishing) LP.marca.vistaPrevia(null);
      },
    });
    open = m_;
    var body = m_.el.querySelector("#as-cuerpo");

    function points() {
      return (
        '<div class="as-pasos" aria-label="' +
        esc(LP.t("asis.paso", { n: state.paso })) +
        '">' +
        [1, 2, 3, 4]
          .map(function (n) {
            return (
              '<span class="as-paso' +
              (n === state.paso ? " activo" : n < state.paso ? " hecho" : "") +
              '">' +
              n +
              "</span>"
            );
          })
          .join("") +
        '<span class="sub">' +
        LP.t("asis.7") +
        " " +
        state.paso +
        " " +
        LP.t("asis.8") +
        "</span></div>"
      );
    }
    function footer(nextText, extra) {
      return (
        '<div class="as-pie">' +
        '<button type="button" class="btn btn-secundario" id="as-omitir">' +
        LP.t(canSample() && !data().productos().length && !data().hayDemo() ? "asis.saltar" : "asis.9") +
        "</button>" +
        '<span class="crece"></span>' +
        (state.paso > 1 ? '<button type="button" class="btn" id="as-atras">' + LP.t("asis.a") + "</button>" : "") +
        (extra || "") +
        '<button type="button" class="btn btn-primario btn-grande" id="as-sig">' +
        esc(nextText) +
        "</button></div>"
      );
    }

    function paso2() {
      body.innerHTML =
        points() +
        "<h3>" +
        LP.t("asis.b") +
        "</h3><p class='sub mb'>" +
        LP.t("asis.c") +
        "</p>" +
        '<div class="rejilla r2">' +
        '<div class="campo"><label for="as-nombre" class="obligatorio">' +
        LP.t("asis.d") +
        '</label><input id="as-nombre" value="' +
        esc(state.nombre) +
        '" placeholder="' +
        esc(LP.t("asis.ej")) +
        '" autocomplete="off" data-autofocus></div>' +
        '<div class="campo"><label for="as-tel">' +
        LP.t("pers.1k") +
        '</label><input id="as-tel" inputmode="tel" value="' +
        esc(state.tel) +
        '"></div>' +
        '<div class="campo"><label for="as-ciudad">' +
        LP.t("asis.e") +
        '</label><input id="as-ciudad" value="' +
        esc(state.ciudad) +
        '"></div>' +
        '<div class="campo"><label for="as-estado">' +
        LP.t("asis.f") +
        '</label><input id="as-estado" value="' +
        esc(state.estado) +
        '" maxlength="30"></div></div>' +
        '<div class="rejilla r2 mt"><div class="campo"><label for="as-c1">' +
        LP.t("asis.g") +
        '</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="as-c1p" value="' +
        esc(state.c1.toLowerCase()) +
        '" style="width:56px;min-height:44px;padding:2px" aria-label="' +
        esc(LP.t("asis.pick1")) +
        '"><input id="as-c1" value="' +
        esc(state.c1) +
        '" maxlength="7"></div></div>' +
        '<div class="campo"><label for="as-c2">' +
        LP.t("asis.h") +
        '</label><div class="fila" style="flex-wrap:nowrap"><input type="color" id="as-c2p" value="' +
        esc(state.c2.toLowerCase()) +
        '" style="width:56px;min-height:44px;padding:2px" aria-label="' +
        esc(LP.t("asis.pick2")) +
        '"><input id="as-c2" value="' +
        esc(state.c2) +
        '" maxlength="7"></div></div></div>' +
        '<div id="as-avisos"></div>' +
        '<div class="campo mt"><span class="etiqueta">' +
        LP.t("asis.i") +
        '</span><div class="fila"><div id="as-logo-vista"></div><label class="btn" for="as-logo" style="cursor:pointer">' +
        LP.t("asis.j") +
        '</label><input type="file" id="as-logo" accept="image/png,image/jpeg" class="oculto" aria-label="' +
        esc(LP.t("asis.k")) +
        '"><button type="button" class="btn btn-secundario" id="as-sin-logo">' +
        LP.t("asis.l") +
        "</button></div></div>" +
        '<p class="sub mt">' +
        LP.t("asis.m") +
        "</p>" +
        footer(LP.t("com.r"));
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
        body.querySelector("#as-avisos").innerHTML = av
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
        var logoBox = body.querySelector("#as-logo-vista");
        if (logoBox.getAttribute("data-ref") !== state.logo) {
          logoBox.setAttribute("data-ref", state.logo);
          LP.marca.pintarLogo(logoBox, state.logo, LP.t("asis.p"), LP.t("asis.o"));
        }
        if (LP.marca.hexValido(state.c1) && LP.marca.hexValido(state.c2)) {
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
          if (LP.marca.hexValido(t.value)) p.value = t.value.toLowerCase();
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
        LP.marca.subirLogoElegido(f).then(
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
        if (!LP.marca.hexValido(state.c1) || !LP.marca.hexValido(state.c2)) {
          LP.comun.marcarError(body.querySelector(LP.marca.hexValido(state.c1) ? "#as-c2" : "#as-c1"), LP.t("asis.r"));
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
      body.innerHTML =
        points() +
        "<h3>" +
        LP.t("asis.s") +
        '</h3><p class="sub mb">' +
        LP.t("asis.t") +
        "</p>" +
        (canSample() && !data().productos().length && !data().hayDemo()
          ? '<p class="sub mb" id="as-nota-saltar">' + LP.t("asis.saltarNota") + "</p>"
          : "") +
        '<div class="opciones-variante as-opciones">' +
        LP.plantillas
          .lista()
          .map(function (p) {
            return (
              '<button type="button" class="opcion-var' +
              (state.tipo === p.id ? " activo" : "") +
              '" data-tipo="' +
              esc(p.id) +
              '" id="as-tipo-' +
              esc(p.id) +
              '" aria-pressed="' +
              (state.tipo === p.id) +
              '"><span class="ov-nombre">' +
              esc(p.nombre) +
              '</span><span class="ov-det">' +
              esc(p.categorias.join(" · ")) +
              "</span></button>"
            );
          })
          .join("") +
        "</div>" +
        footer(LP.t("com.r"));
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
      body.innerHTML =
        points() +
        "<h3>" +
        LP.t("asis.u") +
        '</h3><p class="sub mb">' +
        LP.t("asis.v") +
        "</p>" +
        LP.pers.MODULOS.map(function (m) {
          return (
            '<label class="casilla"><input type="checkbox" data-modulo="' +
            esc(m[0]) +
            '"' +
            (state.modulos[m[0]] ? " checked" : "") +
            "> <span>" +
            esc(m[1]) +
            "</span></label>"
          );
        }).join("") +
        '<p class="sub mt">' +
        LP.t("asis.w") +
        " " +
        esc(template.perfilesSugeridos.join(", ")) +
        LP.t("asis.x") +
        "</p>" +
        footer(LP.t("com.r"));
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
      body.innerHTML =
        points() +
        "<h3>" +
        LP.t("asis.13") +
        '</h3><p class="sub mb">' +
        LP.t("asis.14") +
        '</p><div class="opciones-variante as-opciones">' +
        ops
          .map(function (o) {
            return (
              '<button type="button" class="opcion-var' +
              (state.catalogo === o[0] ? " activo" : "") +
              '" data-op="' +
              o[0] +
              '" id="as-op-' +
              o[0] +
              '"><span class="ov-nombre">' +
              esc(o[1]) +
              '</span><span class="ov-det">' +
              esc(o[2]) +
              "</span></button>"
            );
          })
          .join("") +
        "</div>" +
        footer(LP.t("asis.15"));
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
            // Solo se habilita el módulo; el permiso real del perfil continúa siendo obligatorio.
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
          data().terminarAsistente();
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
        // Omitir en una empresa todavía vacía: se llena con material de prueba ALEATORIO (negocios y precios inventados,
        // marcado "Prueba", solo en este dispositivo) para poder recorrer la app. Se borra en Configuración → Material de prueba.
        var b = body.querySelector("#as-omitir"),
          actor = LP.login && LP.login.activo && LP.login.sesion();
        if (b) b.disabled = true;
        var withSample = canSample() && !data().productos().length && !data().hayDemo();
        if (actor) {
          // Nada queda en el dispositivo: para que el asistente no vuelva en la próxima apertura, el servidor debe saber que la
          // empresa ya quedó configurada → se guarda la plantilla genérica con los módulos elegidos (lo mismo que "sin cambios").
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
        data().terminarAsistente();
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

  /** Al arrancar: abre el asistente si la instalación es nueva y quedó pendiente. */
  function start() {
    var s = LP.login && LP.login.activo && LP.login.sesion(),
      c = data().config();
    // El espacio nuevo de Routero nace vacío sin el indicador del asistente local antiguo.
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
          abrir(data().meta("asistentePaso") || 1);
      });
    }
    if (data().asistentePendiente()) abrir(data().meta("asistentePaso") || 1);
  }

  return { iniciar: start, abrir: abrir };
})();
