/* Helper for Node tests that load js/*.js in a vm context: puts the language core and the dictionaries first
   (js/03-i18n.js, js/i18n/en.js, js/i18n/es.js) and leaves the language in Spanish, which is what the usual assertions expect.
   Tests that want to see another language pass preparar(ctx, "en") or call LP.i18n.cambiar("en"). Usage:
     vm.createContext(ctx); require("./helper_i18n").preparar(ctx); */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var JS = path.join(__dirname, "..", "public", "js");
exports.ARCHIVOS = ["03-i18n.js", "i18n/en.js", "i18n/es.js"];
exports.preparar = function (ctx, language) {
  if (!ctx.window) ctx.window = ctx;
  /* Many tests build their own ctx.LP = { datos: … } AFTER creating the context: the accessor merges what they assign with the LP the
     language core already carries (instead of replacing it). */
  var saved = ctx.LP || {};
  Object.defineProperty(ctx, "LP", {
    configurable: true,
    enumerable: true,
    get: function () {
      return saved;
    },
    set: function (v) {
      if (v !== saved) Object.assign(saved, v);
    },
  });
  ctx.LP_IDIOMA_INICIAL = language || "es";
  exports.ARCHIVOS.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(JS, f), "utf8"), ctx, { filename: f });
  });
  return ctx;
};
