"use strict";
/* Una empresa creada sin prueba gratis (la cuenta ya la usó, o la red llegó al límite): el aviso de "My plan" lo dice con claridad,
   en inglés y en español, y no cae en el texto genérico de "vencida". */
var assert = require("assert"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
(async function () {
  ["en", "es"].forEach(function (idioma) {
    ["account", "network"].forEach(function (k) {
      var d = fs.readFileSync(path.join(__dirname, "../public/js/i18n/" + idioma + ".js"), "utf8");
      assert(d.indexOf('"subs.notrial.' + k + '"') > 0, idioma + " falta subs.notrial." + k);
    });
  });
  var respuesta,
    aviso = { hidden: true, textContent: "" };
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
            return { data: respuesta };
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
        return id === "plan-aviso" ? aviso : null;
      },
    },
    localStorage: local,
  };
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/18-suscripciones.js"), "utf8"), ctx);
  var S = LP.suscripciones;
  respuesta = { solo_lectura: true, estado: "vencida", prueba_negada: "cuenta" };
  await S.actualizar();
  assert(!aviso.hidden && /already used its free trial/.test(aviso.textContent), "cuenta: " + aviso.textContent);
  respuesta = { solo_lectura: true, estado: "vencida", prueba_negada: "ip" };
  await S.actualizar();
  assert(/this network/.test(aviso.textContent), "red: " + aviso.textContent);
  respuesta = { solo_lectura: true, estado: "vencida", prueba_negada: null };
  await S.actualizar();
  assert(
    /read-only|expired/.test(aviso.textContent) && !/free trial/.test(aviso.textContent),
    "vencida normal: " + aviso.textContent
  );
  respuesta = { solo_lectura: true, estado: "vencida", prueba_negada: "<img src=x onerror=alert(1)>" };
  await S.actualizar();
  assert(!/free trial|network/.test(aviso.textContent), "un valor desconocido no se muestra");
  LP.i18n.cambiar("es");
  respuesta = { solo_lectura: true, estado: "vencida", prueba_negada: "cuenta" };
  await S.actualizar();
  assert(/ya usó su prueba gratis/.test(aviso.textContent), "es: " + aviso.textContent);
  console.log("✓ Sin prueba gratis: el aviso de la empresa explica el motivo (cuenta o red) en inglés y español");
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
