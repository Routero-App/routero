/* =====================================================================
   99-arranque.js — Arranque de la aplicación
   1) carga los datos  2) revisa si volvemos de Star PassPRNT
   3) dibuja la pantalla  4) registra el service worker (solo en http/https)
   ===================================================================== */
var LP = (window.LP = window.LP || {});
LP.VERSION = "1.4.0-perfiles";

(function () {
  "use strict";
  function arrancar() {
    LP.i18n.aplicarDOM(); // textos estáticos de index.html en el idioma del dispositivo
    LP.sync
      .iniciar()
      .then(LP.syncEntidad.iniciar)
      .then(function () {
        // Modo Routero: los datos locales son de cada empresa y se abren al elegirla (js/15-login.js); antes de eso no hay nada cargado
        return LP.login.activo ? LP.datos.iniciarSinEmpresa() : LP.datos.iniciar();
      })
      .then(function (motor) {
        // Modo Routero (opcional): espera el inicio de sesión; si está apagado, sigue de inmediato
        return LP.login.iniciar().then(function () {
          return LP.login.activo ? LP.datos.motor() : motor;
        });
      })
      .then(function (motor) {
        LP.impresion.revisarRegreso();
        LP.marca.aplicar();
        LP.pers.refrescar();
        LP.ui.iniciar();
        LP.login.alMostrar();
        if (LP.asistente) LP.asistente.iniciar();
        document.body.classList.add("listo");
        if (motor === "memoria") {
          LP.ui.avisar(LP.t("arr.1"), LP.t("arr.2"));
        }
        registrarSW();
        LP.sync.abrir().catch(function (e) {
          LP.ui.avisar(e.message, LP.t("arr.3"));
        });
        LP.syncEntidad.abrir().catch(function (e) {
          LP.ui.avisar(e.message, LP.t("arr.3"));
        });
      })
      .catch(function (e) {
        document.body.classList.add("error-arranque");
        document.getElementById("cargando").innerHTML =
          '<div class="cargando-logo">ROUTERO</div><p>' + LP.t("arr.4") + " " + LP.util.esc(e && e.message) + "</p>";
        if (window.console) console.error(e);
      });
  }

  /** PWA: funciona sin internet una vez abierta. No aplica a file:// ni a dist/index.html. */
  function registrarSW() {
    if (window.LP_SIN_SW) return;
    if (LP.nativo && LP.nativo.activo) return; // app de las tiendas: los archivos ya van dentro del paquete (ver 17-nativo.js)
    if (!("serviceWorker" in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register("sw.js").catch(function () {
      /* sin modo sin conexión: la app sigue funcionando */
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
