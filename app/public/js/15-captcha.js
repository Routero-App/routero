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
  var key = (window.ROUTERO && window.ROUTERO.captchaSiteKey) || "";
  var load = null, // Promise of window.turnstile (the script is added once)
    box = null, // the widget's container in the current screen
    widget = null, // id that turnstile.render returned
    current = "", // token not used yet
    waiting = [], // requests waiting for the token: [{ ok, mal }]
    notice = null; // "tick the box" note under the widget while a request waits for the person (tester, Dec 20)

  function active() {
    return !!key;
  }
  function errorCaptcha() {
    var e = new Error("captcha");
    e.code = "captcha_failed";
    return e;
  }
  function cargar() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!load)
      load = new Promise(function (ok, bad) {
        var s = document.createElement("script");
        s.src = API;
        s.async = true;
        s.onload = function () {
          ok(window.turnstile);
        };
        s.onerror = function () {
          load = null; // a later screen may try again
          s.remove();
          bad(errorCaptcha());
        };
        document.head.appendChild(s);
      });
    return load;
  }
  function removeNotice() {
    if (notice && notice.parentNode) notice.parentNode.removeChild(notice);
    notice = null;
  }
  /** A request is waiting for the widget: say so next to it, or the busy button ("Signing in…") looks stuck. */
  function requestBrand() {
    if (notice || !box || !box.parentNode) return;
    notice = document.createElement("p");
    notice.className = "lg-captcha-aviso";
    notice.setAttribute("role", "alert");
    notice.textContent = LP.t("login.captchaMarcar");
    box.parentNode.insertBefore(notice, box.nextSibling);
  }
  function release(token, failure) {
    var list = waiting;
    waiting = [];
    removeNotice();
    list.forEach(function (p) {
      if (failure) p.mal(failure);
      else p.ok(token);
    });
  }
  function remove() {
    if (widget !== null && window.turnstile) window.turnstile.remove(widget);
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    widget = null;
    current = "";
    release(null, errorCaptcha());
  }
  /** Puts the widget right before `ancla` (a button of the login screen). A screen that already has it keeps it. */
  function mount(anchor) {
    if (!active() || !anchor) return;
    if (box && box.isConnected) return;
    remove();
    var div = document.createElement("div");
    div.className = "lg-captcha";
    anchor.parentNode.insertBefore(div, anchor);
    box = div;
    cargar().then(
      function (ts) {
        if (box !== div || !div.isConnected) return; // the screen changed while the script loaded
        widget = ts.render(div, {
          sitekey: key,
          language: LP.i18n.idioma(),
          callback: function (t) {
            current = t;
            release(t);
          },
          "expired-callback": function () {
            current = "";
          },
          "error-callback": function () {
            current = "";
            release(null, errorCaptcha());
          },
        });
      },
      function (e) {
        if (box === div) release(null, e);
      }
    );
  }
  /** Token for one request: the current one, or the next one the widget gives (the person may have to tap it). */
  function token() {
    if (!active()) return Promise.resolve(null);
    if (!box || !box.isConnected) return Promise.reject(errorCaptcha());
    if (current) return Promise.resolve(current);
    return new Promise(function (ok, bad) {
      waiting.push({ ok: ok, mal: bad });
      requestBrand();
    });
  }
  /** A token is single-use: after each request the widget gives a new one. */
  function restart() {
    current = "";
    if (widget !== null && window.turnstile) window.turnstile.reset(widget);
  }
  /** Runs pedir(extra) with extra = { captchaToken } (or {} when CAPTCHA is off) and gets a fresh token afterwards. */
  function withToken(request) {
    return token().then(function (t) {
      return Promise.resolve(request(t ? { captchaToken: t } : {})).then(
        function (r) {
          if (t) restart();
          return r;
        },
        function (e) {
          if (t) restart();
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

  return { activo: active, montar: mount, quitar: remove, token: token, conToken: withToken, esError: esError };
})();
