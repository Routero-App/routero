"use strict";
var assert = require("node:assert/strict"),
  fs = require("fs"),
  vm = require("vm"),
  path = require("path");
var ctx = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise };
ctx.window = ctx;
ctx.LP_SIN_ASISTENTE = true;
vm.createContext(ctx);
require("./ayuda_i18n").preparar(ctx);
["public/js/02-util.js", "../privado/la-popular/00-datos-semilla.js", "public/js/01-almacen.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ctx);
});
(async function () {
  var LP = ctx.LP,
    D = LP.datos;
  await D.iniciar();
  LP.permisos = {
    puede: function () {
      return false;
    },
  };
  LP.pers = {
    modulo: function () {
      return false;
    },
  };
  var p = D.productos().find(function (p) {
      return p.variantes.some(function (v) {
        return v.precio > 0;
      });
    }),
    v = p.variantes.find(function (v) {
      return v.precio > 0;
    });
  var c = D.cliente("CL-0000");
  c.preciosEspeciales[v.id] = 123;
  D.guardarCliente(c);
  assert.equal(D.precioPara(c.id, v.id).precio, 123);
  assert.equal(D.precioPara(c.id, v.id).especial, true);
  delete c.preciosEspeciales[v.id];
  assert.equal(D.precioPara(c.id, v.id).precio, v.precio);
  [null, -1, "123", NaN, 1.5].forEach(function (n) {
    c.preciosEspeciales[v.id] = n;
    assert.equal(D.precioPara(c.id, v.id).especial, false);
  });
  console.log("✓ Especial se aplica sin permiso y con módulo oculto; datos inválidos no sustituyen la lista");
  // La cola real transporta acuerdos solo con catalogo:editar; otro perfil no los sobrescribe.
  var A = require("./ayuda_sync_entidad"),
    m = A.nuevoMundo({
      srv: {
        cliente: function () {
          return {};
        },
      },
    });
  await m.D.iniciar();
  m.LP.permisos = {
    puede: function (k) {
      return k === "catalogo:editar";
    },
  };
  var cli = m.D.guardarCliente({ nombre: "Acuerdo", direccion: "Uno", preciosEspeciales: { [A.V1]: 600 } });
  assert.equal(m.D.cola().ops[0].cambios.precios_especiales[A.V1], 600);
  m.D.cola().ops = [];
  cli.version = 1;
  m.LP.permisos.puede = function () {
    return false;
  };
  cli.telefono = "123";
  m.D.guardarCliente(cli);
  assert.equal(m.D.cola().ops.length, 1);
  assert.equal(m.D.cola().ops[0].cambios.precios_especiales, undefined);
  console.log("✓ Sync de acuerdos autorizado; edición de teléfono por otro perfil conserva los acuerdos");
})().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
