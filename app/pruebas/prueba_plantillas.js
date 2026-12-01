"use strict";
var assert = require("node:assert/strict"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var root = path.join(__dirname, ".."),
  ctx = { console: console };
ctx.window = ctx;
vm.createContext(ctx);
require("./ayuda_i18n").preparar(ctx);
["05-personalizar.js", "00-plantillas-datos.js", "05-plantillas.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, "public", "js", f), "utf8"), ctx);
});
var LP = ctx.LP,
  lista = LP.plantillas.lista();
assert.equal(lista.length, 5);
lista.forEach(function (p) {
  assert.deepEqual(
    JSON.parse(JSON.stringify(p)),
    JSON.parse(fs.readFileSync(path.join(root, "datos/plantillas", p.id + ".json"), "utf8"))
  );
  var pref = LP.plantillas.preferencias(p.id);
  assert.equal(pref.plantilla, p.id);
  assert.equal(LP.pers.normalizar(pref).plantilla, p.id);
  assert.equal(LP.pers.fusionar(pref, { aspecto: { fuente: "grande" } }).plantilla, p.id);
  Object.keys(p.personalizacion.modulos).forEach(function (k) {
    assert.equal(pref.modulos[k], p.personalizacion.modulos[k]);
  });
  Object.keys(p.personalizacion.vocabulario).forEach(function (k) {
    assert.equal(pref.vocabulario[k].s, p.personalizacion.vocabulario[k].s);
  });
  assert(p.categorias.length && p.perfilesSugeridos.length);
  assert(!/la popular|philadelphia|coca.cola/i.test(JSON.stringify(p)));
});
lista[0].personalizacion.modulos.inventario = false;
assert.equal(LP.plantillas.preferencias("bebidas").modulos.inventario, true);
assert.equal(LP.plantillas.preferencias("invalida"), null);
assert.equal(LP.pers.normalizar({ plantilla: "invalida" }).plantilla, undefined);
var c = {},
  guardar = 0,
  subir = 0;
LP.datos = {
  config: function () {
    return c;
  },
  productos: function () {
    return [];
  },
  guardarConfig: function () {
    guardar++;
  },
};
LP.login = {
  activo: true,
  sesion: function () {
    return { empresaId: "e1", usuarioId: "u1" };
  },
  subirPersonalizacion: async function () {
    subir++;
    return true;
  },
};
LP.permisos = {
  puede: function () {
    return true;
  },
};
(async function () {
  await LP.plantillas.aplicar("panaderia", { cobros: false });
  assert.equal(c.personalizacion.vocabulario.unidad.s, "Pieza");
  assert.equal(c.personalizacion.modulos.cobros, false);
  assert.equal(c.personalizacionMeta.pendiente, true);
  assert.equal(subir, 1);
  assert(guardar);
  LP.permisos.puede = function () {
    return false;
  };
  assert.throws(function () {
    LP.plantillas.aplicar("bebidas");
  }, /permiso/);
  console.log(
    "✓ Cinco plantillas JSON, normalización, persistencia del identificador, copia aislada, módulos y permisos"
  );
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
