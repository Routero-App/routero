/* =====================================================================
   15-captcha.js — Cloudflare Turnstile for the Supabase Auth forms (LP.captcha)
   On only when the build set window.ROUTERO.captchaSiteKey (ROUTERO_TURNSTILE_SITEKEY, herramientas/config-entorno.js).
   The sign-in, sign-up, "forgot password" and "send the email again" requests carry the widget's token as captchaToken;
   Supabase Auth checks it with the secret key when CAPTCHA protection is on in the project. One widget per login screen.
   Built with DOM calls only (rule 9). The CSP allows https://challenges.cloudflare.com only when the key is set (cabeceras.js).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.captcha = (function () {
  "use strict";
  var API = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  var clave = (window.ROUTERO && window.ROUTERO.captchaSiteKey) || "";
  var carga = null, // Promise of window.turnstile (the script is added once)
    caja = null, // the widget's container in the current screen
    widget = null, // id that turnstile.render returned
    actual = "", // token not used yet
    esperando = [], // requests waiting for the token: [{ ok, mal }]
    aviso = null; // "tick the box" note under the widget while a request waits for the person (tester, Dec 20)

  function activo() {
    return !!clave;
  }
  function errorCaptcha() {
    var e = new Error("captcha");
    e.code = "captcha_failed";
    return e;
  }
  function cargar() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!carga)
      carga = new Promise(function (ok, mal) {
        var s = document.createElement("script");
        s.src = API;
        s.async = true;
        s.onload = function () {
          ok(window.turnstile);
        };
        s.onerror = function () {
          carga = null; // a later screen may try again
          s.remove();
          mal(errorCaptcha());
        };
        document.head.appendChild(s);
      });
    return carga;
  }
  function quitarAviso() {
    if (aviso && aviso.parentNode) aviso.parentNode.removeChild(aviso);
    aviso = null;
  }
  /** A request is waiting for the widget: say so next to it, or the busy button ("Signing in…") looks stuck. */
  function pedirMarca() {
    if (aviso || !caja || !caja.parentNode) return;
    aviso = document.createElement("p");
    aviso.className = "lg-captcha-aviso";
    aviso.setAttribute("role", "alert");
    aviso.textContent = LP.t("login.captchaMarcar");
    caja.parentNode.insertBefore(aviso, caja.nextSibling);
  }
  function soltar(token, fallo) {
    var lista = esperando;
    esperando = [];
    quitarAviso();
    lista.forEach(function (p) {
      if (fallo) p.mal(fallo);
      else p.ok(token);
    });
  }
  function quitar() {
    if (widget !== null && window.turnstile) window.turnstile.remove(widget);
    if (caja && caja.parentNode) caja.parentNode.removeChild(caja);
    caja = null;
    widget = null;
    actual = "";
    soltar(null, errorCaptcha());
  }
  /** Puts the widget right before `ancla` (a button of the login screen). A screen that already has it keeps it. */
  function montar(ancla) {
    if (!activo() || !ancla) return;
    if (caja && caja.isConnected) return;
    quitar();
    var div = document.createElement("div");
    div.className = "lg-captcha";
    ancla.parentNode.insertBefore(div, ancla);
    caja = div;
    cargar().then(
      function (ts) {
        if (caja !== div || !div.isConnected) return; // the screen changed while the script loaded
        widget = ts.render(div, {
          sitekey: clave,
          language: LP.i18n.idioma(),
          callback: function (t) {
            actual = t;
            soltar(t);
          },
          "expired-callback": function () {
            actual = "";
          },
          "error-callback": function () {
            actual = "";
            soltar(null, errorCaptcha());
          },
        });
      },
      function (e) {
        if (caja === div) soltar(null, e);
      }
    );
  }
  /** Token for one request: the current one, or the next one the widget gives (the person may have to tap it). */
  function token() {
    if (!activo()) return Promise.resolve(null);
    if (!caja || !caja.isConnected) return Promise.reject(errorCaptcha());
    if (actual) return Promise.resolve(actual);
    return new Promise(function (ok, mal) {
      esperando.push({ ok: ok, mal: mal });
      pedirMarca();
    });
  }
  /** A token is single-use: after each request the widget gives a new one. */
  function reiniciar() {
    actual = "";
    if (widget !== null && window.turnstile) window.turnstile.reset(widget);
  }
  /** Runs pedir(extra) with extra = { captchaToken } (or {} when CAPTCHA is off) and gets a fresh token afterwards. */
  function conToken(pedir) {
    return token().then(function (t) {
      return Promise.resolve(pedir(t ? { captchaToken: t } : {})).then(
        function (r) {
          if (t) reiniciar();
          return r;
        },
        function (e) {
          if (t) reiniciar();
          throw e;
        }
      );
    });
  }
  function esError(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || ""),
      c = String((e && (e.code || e.error_code)) || "");
    return c === "captcha_failed" || /captcha/i.test(t);
  }

  return { activo: activo, montar: montar, quitar: quitar, token: token, conToken: conToken, esError: esError };
})();
