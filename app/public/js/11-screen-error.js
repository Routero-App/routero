/* =====================================================================
   11-screen-error.js — An error in Routero's own code is told to the person, who can write to support with it (LP.errorPantalla)
   Nothing is sent or stored by itself: the privacy policy promises no trackers and no device data. The email opens in the person's
   own mail app, where they read it before sending it.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.errorPantalla = (function () {
  "use strict";
  /** Places already told since the page opened: an error that repeats with every tap would cover the screen. */
  var told = {};

  /** Where in our own code it happened, without the server's address: "app.1a2b.js:1:2345". Empty for a browser extension's error. */
  function places(e) {
    var own = location.origin + "/";
    return String((e && e.stack) || "")
      .split("\n")
      .filter(function (line) {
        return line.indexOf(own) >= 0;
      })
      .slice(0, 3)
      .map(function (line) {
        var m = /([^/?#\s()]+)(?:[?#][^\s():]*)?(:\d+:\d+)\)?\s*$/.exec(line);
        return m ? m[1] + m[2] : "";
      })
      .filter(Boolean);
  }

  /** The screen's name only: the rest of the address can carry a customer's or a sale's id. */
  function screenName() {
    return (/^#\/([\w-]+)/.exec(location.hash) || ["", "inicio"])[1];
  }

  function mailUrl(e) {
    var body = [
      LP.t("err.que"),
      "",
      "",
      "---",
      LP.t("err.datos"),
      "Screen: " + screenName(),
      "Error: " + String((e && e.name) || "Error") + ": " + String((e && e.message) || e || "").slice(0, 200),
      "Where: " + (places(e).join(" < ") || "?"),
      "Browser: " + navigator.userAgent,
    ].join("\r\n");
    return (
      "mailto:" +
      LP.LEGALES.config.correoPrivacidad +
      "?subject=" +
      encodeURIComponent(LP.t("err.asunto")) +
      "&body=" +
      encodeURIComponent(body)
    );
  }

  /** The link for a screen that could not be drawn. */
  function link(e) {
    var a = document.createElement("a");
    a.className = "btn";
    a.href = mailUrl(e);
    a.textContent = LP.t("err.escribir");
    return a;
  }

  function tell(e) {
    var where = places(e)[0];
    if (!where || told[where]) return;
    told[where] = true;
    LP.ui.toast(LP.t("err.aviso"), {
      tipo: "peligro",
      grupo: "error-pantalla",
      fijo: true,
      accion: {
        texto: LP.t("err.avisar"),
        fn: function () {
          location.href = mailUrl(e);
        },
      },
    });
  }

  window.addEventListener("error", function (ev) {
    if (ev.error instanceof Error) tell(ev.error);
  });
  // A rejected promise is often just the connection, and the sync already tells that: only a mistake in the code counts here.
  window.addEventListener("unhandledrejection", function (ev) {
    var e = ev.reason;
    if (!(e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError)) return;
    if (/fetch|network|load failed/i.test(e.message)) return;
    tell(e);
  });

  return { enlace: link, correo: mailUrl };
})();
