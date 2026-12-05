/* pruebas/prueba_splash.js — The start-up screen decides by DOM events and two single deadlines: no interval timer (Node, fake DOM and clock). */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var CODIGO = fs.readFileSync(path.join(__dirname, "..", "public", "js", "00-splash.js"), "utf8");

function mundo() {
  var ahora = 1000,
    timers = [],
    observadores = [];
  var splash = {
    className: "splash",
    parentNode: {
      removeChild: function () {
        splash.parentNode = null;
      },
    },
  };
  var body = { className: "" };
  var login = null;
  var ctx = {
    setInterval: function () {
      throw new Error("setInterval is not allowed in the splash");
    },
    clearInterval: function () {},
    setTimeout: function (f, ms) {
      timers.push({ f: f, en: ahora + ms, vivo: true });
      return timers.length - 1;
    },
    clearTimeout: function (i) {
      if (timers[i]) timers[i].vivo = false;
    },
    Date: {
      now: function () {
        return ahora;
      },
    },
    MutationObserver: function (f) {
      var o = {
        f: f,
        activo: false,
        observe: function () {
          o.activo = true;
        },
        disconnect: function () {
          o.activo = false;
        },
      };
      observadores.push(o);
      return o;
    },
    addEventListener: function () {},
    matchMedia: function () {
      return { matches: false };
    },
    document: {
      documentElement: {
        hasAttribute: function () {
          return false;
        },
      },
      body: body,
      getElementById: function (id) {
        return id === "splash" ? splash : id === "login" ? login : null;
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODIGO, ctx);
  return {
    splash: splash,
    body: body,
    observadores: observadores,
    avanzar: function (ms) {
      var fin = ahora + ms;
      for (;;) {
        var s = timers
          .filter(function (t) {
            return t.vivo && t.en <= fin;
          })
          .sort(function (a, b) {
            return a.en - b.en;
          })[0];
        if (!s) break;
        s.vivo = false;
        ahora = Math.max(ahora, s.en);
        s.f();
      }
      ahora = fin;
    },
    mutar: function () {
      observadores.forEach(function (o) {
        if (o.activo) o.f();
      });
    },
    ponerLogin: function () {
      login = {};
    },
    fuera: function () {
      return /sp-fuera/.test(splash.className);
    },
  };
}

var ok = 0;
function prueba(n, f) {
  f();
  ok++;
  console.log("✓ " + n);
}

prueba(
  "it stays for the minimum time even when the app is ready earlier, then leaves on the next DOM event or deadline",
  function () {
    var m = mundo();
    m.body.className = "listo";
    m.mutar();
    assert.ok(!m.fuera(), "ready before the minimum: it stays");
    m.avanzar(1500);
    assert.ok(m.fuera(), "the minimum deadline ends it");
    assert.ok(!m.observadores[0].activo, "observer disconnected");
  }
);

prueba("a body class change after the minimum ends it at once (no polling delay)", function () {
  var m = mundo();
  m.avanzar(2000);
  assert.ok(!m.fuera());
  m.body.className = "listo";
  m.mutar();
  assert.ok(m.fuera());
});

prueba("the login appearing in the DOM ends it; a start-up error ends it before the minimum", function () {
  var m = mundo();
  m.avanzar(1600);
  m.ponerLogin();
  m.mutar();
  assert.ok(m.fuera());
  var e = mundo();
  e.body.className = "error-arranque";
  e.mutar();
  assert.ok(e.fuera());
});

prueba("it never stays past 6 s", function () {
  var m = mundo();
  m.avanzar(5999);
  assert.ok(!m.fuera());
  m.avanzar(2);
  assert.ok(m.fuera());
});

console.log("\n" + ok + " ✓");
