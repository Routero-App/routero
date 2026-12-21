/* =====================================================================
   pruebas/prueba_guia.js — Getting started: which steps apply and which are done (LP.guia.pasos / resumen / mostrarTarjeta).
   Carga el archivo REAL js/10-guia.js. Node puro, sin red.
   Uso: node pruebas/prueba_guia.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var ctx = vm.createContext({});
ctx.window = ctx;
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "10-guia.js"), "utf8"), ctx, {
  filename: "10-guia.js",
});
var G = ctx.LP.guia;
function flat(x) {
  return JSON.parse(JSON.stringify(x)); // the vm context has its own Array/Object
}
var TODO = { producto: true, cliente: true, venta: true, impresora: true, equipo: true };
function base(extra) {
  return Object.assign(
    { productos: [], clientes: [], ventas: [], impresora: false, equipo: false, aplica: TODO },
    extra
  );
}
function ids(l) {
  return l.map(function (p) {
    return p.id;
  });
}
function done(l) {
  return l
    .filter(function (p) {
      return p.hecho;
    })
    .map(function (p) {
      return p.id;
    });
}

var pruebas = [
  [
    "empty company: five steps, none done, routes",
    function () {
      var l = G.pasos(base());
      assert.deepEqual(flat(ids(l)), ["producto", "cliente", "venta", "impresora", "equipo"]);
      assert.deepEqual(flat(done(l)), []);
      assert.deepEqual(
        flat(
          l.map(function (p) {
            return p.ruta;
          })
        ),
        ["catalogo/nuevo", "clientes/nuevo", "pos", "config/impresora", "config/equipo"]
      );
    },
  ],
  [
    "sample (demo) data and the walk-in customer do not count",
    function () {
      var l = G.pasos(
        base({
          productos: [{ demo: true }],
          clientes: [{ id: "CL-0000", especial: true }, { demo: true }],
          ventas: [{ demo: true, tipo: "venta" }],
        })
      );
      assert.deepEqual(flat(done(l)), []);
    },
  ],
  [
    "real data counts; quotes and voided sales do not",
    function () {
      var l = G.pasos(
        base({
          productos: [{}],
          clientes: [{ id: "CL-0001" }],
          ventas: [{ tipo: "cotizacion" }, { tipo: "venta", estado: "anulada" }],
        })
      );
      assert.deepEqual(flat(done(l)), ["producto", "cliente"]);
      l = G.pasos(base({ ventas: [{ tipo: "venta", estado: "pagada" }], impresora: true, equipo: true }));
      assert.deepEqual(flat(done(l)), ["venta", "impresora", "equipo"]);
    },
  ],
  [
    "steps that do not apply (module off or no permission) are left out",
    function () {
      var l = G.pasos(
        base({ aplica: { producto: true, cliente: false, venta: true, impresora: false, equipo: false } })
      );
      assert.deepEqual(flat(ids(l)), ["producto", "venta"]);
      assert.deepEqual(flat(G.pasos(base({ aplica: {} }))), []);
    },
  ],
  [
    "someone invited (a sales rep): setup someone else already did is left out, and only their own sale counts",
    function () {
      var rep = {
        aplica: { producto: false, cliente: true, venta: true, impresora: false, equipo: false },
        yo: "u-rep",
        invitado: true,
      };
      var other = { tipo: "venta", creadaPor: "u-dueno" };
      var l = G.pasos(base(Object.assign({ clientes: [{ id: "c1" }], ventas: [other] }, rep)));
      assert.deepEqual(flat(ids(l)), ["venta"], "the owner's customer is not the rep's step");
      assert.deepEqual(flat(G.resumen(l)), { hechos: 0, total: 1 }, "the owner's sale is not the rep's");
      l = G.pasos(base(Object.assign({ clientes: [], ventas: [other, { tipo: "venta", creadaPor: "u-rep" }] }, rep)));
      assert.deepEqual(flat(ids(l)), ["cliente", "venta"], "a step nobody did yet stays");
      assert.deepEqual(flat(done(l)), ["venta"]);
      // the owner (not invited) keeps the company's progress
      l = G.pasos(base({ clientes: [{ id: "c1" }], ventas: [other], yo: "u-dueno" }));
      assert.deepEqual(flat(done(l)), ["cliente", "venta"]);
    },
  ],
  [
    "summary and when the card shows",
    function () {
      var l = G.pasos(base({ productos: [{}], clientes: [{ id: "x" }] }));
      assert.deepEqual(flat(G.resumen(l)), { hechos: 2, total: 5 });
      assert.equal(G.mostrarTarjeta(l, false), true);
      assert.equal(G.mostrarTarjeta(l, true), false, "dismissed");
      var all = G.pasos(
        base({ productos: [{}], clientes: [{}], ventas: [{ tipo: "venta" }], impresora: true, equipo: true })
      );
      assert.equal(G.mostrarTarjeta(all, false), false, "all done");
      assert.equal(G.mostrarTarjeta([], false), false, "no steps apply");
    },
  ],
];
var failures = 0;
pruebas.forEach(function (p) {
  try {
    p[1]();
    console.log("  ok  " + p[0]);
  } catch (e) {
    failures++;
    console.log("  FALLA " + p[0] + "\n" + e.stack);
  }
});
if (failures) process.exit(1);
console.log("OK prueba_guia: " + pruebas.length + " casos");
