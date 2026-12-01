"use strict";
var assert = require("assert"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
(async function () {
  var actor = { usuarioId: "u1", empresaId: "e1" },
    respuesta,
    fallo = false,
    tardia = null,
    ventas = 0;
  var LP = {
    pantallas: {},
    util: { esc: String },
    datos: {
      registrarVenta: function () {
        ventas++;
        return 42;
      },
    },
    login: {
      sesion: function () {
        return actor;
      },
      cliente: function () {
        return {
          rpc: async function () {
            if (tardia) return tardia;
            return fallo ? { error: { message: "offline" } } : { data: respuesta };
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
      getElementById: function () {
        return null;
      },
    },
    localStorage: local,
  };
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/18-suscripciones.js"), "utf8"), ctx);
  var S = LP.suscripciones;
  respuesta = { solo_lectura: true, estado: "suspendida" };
  await S.actualizar();
  assert(S.soloLectura());
  assert.throws(function () {
    LP.datos.registrarVenta();
  }, /read-only/);
  assert.equal(ventas, 0);
  var freshLP = { pantallas: {}, util: LP.util, datos: {}, login: LP.login };
  var ctx2 = {
    LP: freshLP,
    window: { LP: freshLP, addEventListener: function () {} },
    Date: Date,
    localStorage: local,
  };
  vm.createContext(ctx2);
  require("./ayuda_i18n").preparar(ctx2, "en");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/18-suscripciones.js"), "utf8"), ctx2);
  assert(freshLP.suscripciones.soloLectura(), "offline reload preserves the last restriction for this user/company");
  fallo = true;
  await S.actualizar();
  assert(S.soloLectura());
  actor = { usuarioId: "u2", empresaId: "e1" };
  assert.equal(S.actual(), null);
  assert(!S.soloLectura());
  fallo = false;
  var resolver;
  tardia = new Promise(function (r) {
    resolver = r;
  });
  var p = S.actualizar();
  actor = { usuarioId: "u3", empresaId: "e2" };
  resolver({ data: respuesta });
  await p;
  assert.equal(S.actual(), null);
  tardia = null;
  respuesta = { solo_lectura: false, estado: "activa", gracia_hasta: new Date(Date.now() - 1000).toISOString() };
  await S.actualizar();
  assert(S.soloLectura());
  respuesta = { solo_lectura: false, estado: "activa", gracia_hasta: null };
  await S.actualizar();
  assert(!S.soloLectura());
  assert.equal(LP.datos.registrarVenta(), 42);
  assert.equal(S.decimal("1200"), 1200);
  assert.equal(S.decimal("", true), null);
  assert.throws(function () {
    S.decimal("1.2");
  });
  assert.throws(function () {
    S.decimal("-10");
  });
  actor = null;
  await S.actualizar();
  assert.equal(S.actual(), null);
  console.log(
    "✓ Subscriptions: read-only local writes, offline restriction, account isolation, stale response, expiry and cent validation"
  );
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
