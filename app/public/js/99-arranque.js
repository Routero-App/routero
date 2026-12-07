/* =====================================================================
   99-arranque.js — Arranque de la aplicación
   1) prepara el almacén en memoria  2) inicio de sesión de Routero (js/15-login.js trae la empresa del servidor antes de seguir)
   3) revisa si volvemos de Star PassPRNT  4) dibuja la pantalla  5) registra el service worker (solo en http/https)
   ===================================================================== */
var LP = (window.LP = window.LP || {});
LP.VERSION = "1.4.0-perfiles";

(function () {
  "use strict";
  /** The app has one page, "/". The host serves it at any path (app.routerodispatch.com/anything#/ventas opened Sales): such an
      address goes back to "/", keeping the ?query and the #screen, so a mistyped or made-up path does not stay in the address bar
      (tester, Dec 10). Not for a file (file://) or the store apps. */
  function rutaRaiz() {
    if (!/^https?:$/.test(location.protocol) || (LP.nativo && LP.nativo.activo)) return;
    if (location.pathname === "/" || location.pathname === "/index.html") return;
    history.replaceState(history.state, "", "/" + location.search + location.hash);
  }
  rutaRaiz();
  function arrancar() {
    LP.i18n.aplicarDOM(); // textos estáticos de index.html en el idioma del dispositivo
    LP.syncEntidad
      .iniciar()
      .then(function () {
        // Modo Routero: la copia en memoria es de cada empresa y se llena al elegirla (js/15-login.js); antes de eso no hay nada
        return LP.login.activo ? LP.datos.iniciarSinEmpresa() : LP.datos.iniciar();
      })
      .then(function () {
        // Modo Routero: espera el inicio de sesión y la primera lectura del servidor; sin configuración de Supabase sigue de inmediato
        return LP.login.iniciar();
      })
      .then(function () {
        LP.impresion.revisarRegreso();
        LP.marca.aplicar();
        LP.pers.refrescar();
        LP.ui.iniciar();
        LP.login.alMostrar();
        if (LP.asistente) LP.asistente.iniciar();
        document.body.classList.add("listo"); // sin inicio de sesión (modo local) el indicador de estado ya dice que nada se guarda
        registrarSW();
      })
      .catch(function (e) {
        document.body.classList.add("error-arranque");
        var cargando = document.getElementById("cargando");
        if (cargando) {
          cargando.textContent = "";
          var logo = document.createElement("div");
          logo.className = "cargando-logo";
          logo.textContent = "ROUTERO";
          var msg = document.createElement("p");
          msg.textContent = LP.t("arr.4") + " " + String((e && e.message) || "");
          cargando.append(logo, msg);
        }
        if (window.console) console.error(e);
      });
  }

  /** PWA: el service worker guarda los archivos de la app (no los datos) para abrir rápido e instalar en el inicio.
      No aplica a file:// ni a dist/index.html. */
  function registrarSW() {
    if (window.LP_SIN_SW) return;
    if (LP.nativo && LP.nativo.activo) return; // app de las tiendas: los archivos ya van dentro del paquete (ver 17-nativo.js)
    if (!("serviceWorker" in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    var teniaControlador = !!navigator.serviceWorker.controller;
    if (teniaControlador) {
      // A new version took control: the page never reloads by itself (a sale in progress would be lost); the person decides.
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        LP.ui.toast(LP.t("sw.nueva"), {
          tipo: "info",
          grupo: "sw-nueva",
          fijo: true,
          accion: {
            texto: LP.t("sw.recargar"),
            fn: function () {
              location.reload();
            },
          },
        });
      });
    }
    navigator.serviceWorker
      .register("sw.js", { updateViaCache: "none" })
      .then(function (reg) {
        if (reg && reg.update) reg.update().catch(function () {});
      })
      .catch(function () {
        /* sin caché de archivos: la app sigue funcionando */
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
