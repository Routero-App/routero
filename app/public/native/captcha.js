/* The page inside the frame of the store apps' sign-in (src/native/captchaPage.tsx, js/15-captcha.js). It only runs Cloudflare
   Turnstile and hands its token to the app that framed it. */
(function () {
  "use strict";
  var ORIGINS = { android: "https://localhost", ios: "capacitor://localhost" };
  var q = new URLSearchParams(location.search),
    cfg = window.ROUTERO,
    // each platform has one fixed address: a token is never posted to whatever page opened the frame
    app = Object.prototype.hasOwnProperty.call(ORIGINS, q.get("app")) ? ORIGINS[q.get("app")] : null;
  if (!app || window.parent === window || !cfg || !cfg.captchaSiteKey) return;

  function say(type, token) {
    window.parent.postMessage({ routero: "captcha", tipo: type, token: token }, app);
  }
  var id = null;
  window.addEventListener("message", function (ev) {
    if (ev.source !== window.parent || ev.origin !== app) return;
    if (ev.data && ev.data.routero === "captcha" && ev.data.tipo === "otro" && id !== null) window.turnstile.reset(id);
  });
  say("listo");
  var s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  s.onerror = function () {
    say("error");
  };
  s.onload = function () {
    id = window.turnstile.render(document.getElementById("captcha"), {
      sitekey: cfg.captchaSiteKey,
      language: q.get("lang") === "es" ? "es" : "en",
      callback: function (t) {
        say("token", t);
      },
      "expired-callback": function () {
        say("vencido");
      },
      "error-callback": function () {
        say("error");
      },
    });
  };
  document.head.appendChild(s);
})();
