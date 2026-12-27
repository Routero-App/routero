/* =====================================================================
   15-captcha.js — Cloudflare Turnstile for the Supabase Auth forms (LP.captcha)
   On only when the build set window.ROUTERO.captchaSiteKey (ROUTERO_TURNSTILE_SITEKEY, herramientas/env-config.js).
   The sign-in, sign-up, "forgot password" and "send the email again" requests carry the widget's token as captchaToken;
   Supabase Auth checks it with the secret key when CAPTCHA protection is on in the project. One widget per login screen.
   Built with DOM calls only (rule 9). The CSP allows https://challenges.cloudflare.com only when the key is set (headers.js).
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
    down = false, // the check could not load: requests fail at once until the person taps "Try again"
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
  function errorDown() {
    var e = errorCaptcha();
    e.sinCargar = true;
    return e;
  }
  /* Turnstile does not run in a page whose address is not http(s), and the iOS app lives at capacitor://localhost. The store apps
     (both, so there is one way) show it through our own page in a frame; this object has the same render/reset/remove as
     window.turnstile. The page answers with messages: { routero: "captcha", tipo: "listo" | "token" | "vencido" | "error" | "caido",
     token } */
  var FRAME_SITE = "https://app.routerodispatch.com",
    FRAME_PAGE = FRAME_SITE + "/native/captcha";
  var framed = {
    render: function (el, op) {
      var f = document.createElement("iframe"),
        ready = false,
        limit = null;
      function giveUp(ms) {
        clearTimeout(limit);
        limit = setTimeout(function () {
          if (!ready && f.isConnected) op.caido();
        }, ms);
      }
      function listen(ev) {
        if (ev.source !== f.contentWindow || ev.origin !== FRAME_SITE) return;
        var d = ev.data || {};
        if (d.routero !== "captcha") return;
        ready = true;
        f.classList.add("lista");
        if (d.tipo === "token") op.callback(String(d.token || ""));
        else if (d.tipo === "vencido") op["expired-callback"]();
        else if (d.tipo === "error") op["error-callback"]();
        else if (d.tipo === "caido") op.caido();
      }
      window.addEventListener("message", listen);
      f.className = "lg-captcha-marco";
      f.title = LP.t("login.captchaMarco");
      // a page that could not load fires "load" too (the browser's own error page), but never says "listo"
      f.addEventListener("load", function () {
        giveUp(2000);
      });
      giveUp(20000); // a phone with a bad signal may never fire "load"
      f.src =
        FRAME_PAGE + "?app=" + encodeURIComponent(LP.nativo.plataforma) + "&lang=" + encodeURIComponent(op.language);
      el.appendChild(f);
      return { frame: f, listen: listen };
    },
    reset: function (w) {
      if (w.frame.contentWindow) w.frame.contentWindow.postMessage({ routero: "captcha", tipo: "otro" }, FRAME_SITE);
    },
    remove: function (w) {
      window.removeEventListener("message", w.listen);
      w.frame.remove();
    },
  };
  function widgets() {
    return LP.nativo && LP.nativo.activo ? framed : window.turnstile;
  }
  function loadIt() {
    if (widgets()) return Promise.resolve(widgets());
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
          bad(errorDown());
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
    if (widget !== null && widgets()) widgets().remove(widget);
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    widget = null;
    current = "";
    down = false;
    release(null, errorCaptcha());
  }
  /** The check didn't load: a clear message and a way to retry, instead of the browser's error page. */
  function showDown(div, anchor) {
    if (box !== div) return;
    if (widget !== null) widgets().remove(widget);
    widget = null;
    current = "";
    down = true;
    var p = document.createElement("p"),
      b = document.createElement("button");
    p.className = "lg-captcha-caido";
    p.setAttribute("role", "alert");
    p.textContent = LP.t("login.captchaCaido");
    b.type = "button";
    b.className = "btn";
    b.id = "lg-captcha-reintentar";
    b.textContent = LP.t("imp.p");
    b.onclick = function () {
      remove();
      mount(anchor);
    };
    div.replaceChildren(p, b);
    release(null, errorDown());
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
    loadIt().then(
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
          caido: function () {
            showDown(div, anchor);
          },
        });
      },
      function () {
        showDown(div, anchor);
      }
    );
  }
  /** Token for one request: the current one, or the next one the widget gives (the person may have to tap it). */
  function token() {
    if (!active()) return Promise.resolve(null);
    if (!box || !box.isConnected) return Promise.reject(errorCaptcha());
    if (down) return Promise.reject(errorDown());
    if (current) return Promise.resolve(current);
    return new Promise(function (ok, bad) {
      waiting.push({ ok: ok, mal: bad });
      requestBrand();
    });
  }
  /** A token is single-use: after each request the widget gives a new one. */
  function restart() {
    current = "";
    if (widget !== null && widgets()) widgets().reset(widget);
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

  return { activo: active, mount: mount, quitar: remove, token: token, withToken: withToken, esError: esError };
})();
