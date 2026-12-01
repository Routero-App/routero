/* Ayuda para las pruebas de Node que cargan js/*.js en un contexto de vm: pone primero el núcleo de idiomas y los diccionarios
   (js/03-i18n.js, js/i18n/en.js, js/i18n/es.js) y deja el idioma en español, que es el que esperan las aserciones de siempre.
   Las pruebas que quieren ver otro idioma pasan preparar(ctx, "en") o llaman LP.i18n.cambiar("en"). Uso:
     vm.createContext(ctx); require("./ayuda_i18n").preparar(ctx); */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var JS = path.join(__dirname, "..", "public", "js");
exports.ARCHIVOS = ["03-i18n.js", "i18n/en.js", "i18n/es.js"];
exports.preparar = function (ctx, idioma) {
  if (!ctx.window) ctx.window = ctx;
  /* Muchas pruebas arman su propio ctx.LP = { datos: … } DESPUÉS de crear el contexto: el accesor mezcla lo que asignen con el LP que ya trae
     el núcleo de idiomas (en vez de reemplazarlo). */
  var guardado = ctx.LP || {};
  Object.defineProperty(ctx, "LP", {
    configurable: true,
    enumerable: true,
    get: function () {
      return guardado;
    },
    set: function (v) {
      if (v !== guardado) Object.assign(guardado, v);
    },
  });
  ctx.LP_IDIOMA_INICIAL = idioma || "es";
  exports.ARCHIVOS.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(JS, f), "utf8"), ctx, { filename: f });
  });
  return ctx;
};
