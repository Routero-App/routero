"use strict";
/* A company created without a free trial (the account already used it, or the network reached the limit): the "My plan" notice says so clearly,
   in English and in Spanish, and doesn't fall into the generic "expired" text. */
var assert = require("assert"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
(async function () {
  ["en", "es"].forEach(function (language) {
    ["account", "network"].forEach(function (k) {
      var d = fs.readFileSync(path.join(__dirname, "../public/js/i18n/" + language + ".js"), "utf8");
      assert(d.indexOf('"subs.notrial.' + k + '"') > 0, language + " falta subs.notrial." + k);
    });
  });
  var response,
    notice = { hidden: true, textContent: "" };
  var LP = {
    pantallas: {},
    util: { esc: String },
    datos: {},
    login: {
      sesion: function () {
        return { usuarioId: "u1", empresaId: "e1" };
      },
      cliente: function () {
        return {
          rpc: async function () {
            return { data: response };
          },
        };
      },
    },
  };
  var cache = {},
    local = {
      getItem: function (k) {
        return cache[k] || null;
      },
      setItem: function (k, v) {
        cache[k] = v;
      },
    };
  var ctx = {
    LP: LP,
    window: { LP: LP, addEventListener: function () {} },
    Date: Date,
    document: {
      getElementById: function (id) {
        return id === "plan-aviso" ? notice : null;
      },
    },
    localStorage: local,
  };
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/18-subscriptions.js"), "utf8"), ctx);
  var S = LP.suscripciones;
  response = { solo_lectura: true, estado: "vencida", prueba_negada: "cuenta" };
  await S.actualizar();
  assert(!notice.hidden && /already used its free trial/.test(notice.textContent), "cuenta: " + notice.textContent);
  response = { solo_lectura: true, estado: "vencida", prueba_negada: "ip" };
  await S.actualizar();
  assert(/this network/.test(notice.textContent), "red: " + notice.textContent);
  response = { solo_lectura: true, estado: "vencida", prueba_negada: null };
  await S.actualizar();
  assert(
    /read-only|expired/.test(notice.textContent) && !/free trial/.test(notice.textContent),
    "vencida normal: " + notice.textContent
  );
  response = { solo_lectura: true, estado: "vencida", prueba_negada: "<img src=x onerror=alert(1)>" };
  await S.actualizar();
  assert(!/free trial|network/.test(notice.textContent), "un valor desconocido no se muestra");
  LP.i18n.cambiar("es");
  response = { solo_lectura: true, estado: "vencida", prueba_negada: "cuenta" };
  await S.actualizar();
  assert(/ya usó su prueba gratis/.test(notice.textContent), "es: " + notice.textContent);
  console.log("✓ Sin prueba gratis: el aviso de la empresa explica el motivo (cuenta o red) en inglés y español");
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
