/* =====================================================================
   tests/helper_entity_sync.js — Shared helpers for the per-entity sync tests
   (doesn't run by itself). The "world": an isolated context that loads the REAL files js/02-util.js, js/00-seed-data.js,
   js/01-store.js and js/04-entity-sync.js. Nothing is stored on the device: the copy lives in memory and is filled from the server.
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict"),
  DOM = require("./helper_fake_dom");
var randomUUID = require("node:crypto").randomUUID;
var ROOT = path.join(__dirname, "..");

var COMPANY = "e0000000-0000-4000-8000-000000000001",
  USR = "a0000000-0000-4000-8000-000000000001";
var P1 = "b0000000-0000-4000-8000-000000000001",
  V1 = "d0000000-0000-4000-8000-000000000001",
  V2 = "d0000000-0000-4000-8000-000000000002";
var C1 = "c0000000-0000-4000-8000-000000000001",
  CAM = "f0000000-0000-4000-8000-000000000001",
  CHO = "a0000000-0000-4000-8000-0000000000c5";
// objects in the isolated context have other prototypes: they're compared as JSON
function eq(a, b, m) {
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
}
function pause(ms) {
  return new Promise(function (ok) {
    setTimeout(ok, ms || 0);
  });
}

/* ---------------- World: context with the real app ---------------- */
function newWorld(opts) {
  opts = opts || {};
  var srv = opts.srv;
  var session =
    opts.sesion === undefined
      ? { rol: "dueno", empresaId: COMPANY, usuarioId: USR, nombre: "Ana", correo: "ana@x.com", empresa: "Empresa Uno" }
      : opts.sesion;
  var m = { srv: srv, sesion: session, intervalos: [] };
  var ctx = {
    console: console,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Error: Error,
    Set: Set,
    Map: Map,
    AbortSignal: AbortSignal,
    URL: URL,
    structuredClone: structuredClone,
    parseInt: parseInt,
    atob: atob,
    setTimeout: function (f, ms) {
      var t = setTimeout(f, ms);
      if (ms >= 1000 && t.unref) t.unref();
      return t;
    },
    clearTimeout: clearTimeout,
    setInterval: function (f) {
      m.intervalos.push(f);
      return m.intervalos.length;
    },
    crypto: { randomUUID: randomUUID },
    navigator: { onLine: true },
    document: {
      createElement: DOM.elemento,
      createTextNode: DOM.texto,
      getElementById: function () {
        return null;
      },
      addEventListener: function () {},
      querySelector: function () {
        return null;
      },
    },
    addEventListener: function (ev, f) {
      (m.eventos = m.eventos || {})[ev] = f;
    },
  };
  ctx.window = ctx;
  ctx.LP_SIN_ASISTENTE = false;
  if (opts.pagina) ctx.ROUTERO_PAGINA = opts.pagina; // small pages to test paging
  if (opts.paginaCompacta) ctx.ROUTERO_PAGINA_COMPACTA = opts.paginaCompacta; // compact first sync: small pages
  if (opts.sinCompacto) ctx.ROUTERO_SIN_COMPACTO = true; // full read from revision 0, as before the compact first sync
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  function load(f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  }
  load("public/js/02-util.js");
  load("tests/test-data/00-seed-data.js");
  load("public/js/01-store.js");
  var sb = srv.cliente(m.sesion);
  ctx.LP.login = {
    activo: opts.loginInactivo ? false : true,
    sesion: function () {
      return m.sesion;
    },
    cliente: function () {
      return sb;
    },
  };
  load("public/js/04-entity-sync.js");
  m.ctx = ctx;
  m.cargar = load;
  m.LP = ctx.LP;
  m.D = ctx.LP.datos;
  m.S = ctx.LP.syncEntidad;
  return m;
}
async function start(m) {
  await m.S.iniciar();
  await m.D.iniciar();
  await m.S.abrir();
  return m;
}
// lets the background send that every write triggers finish (with the network as it is at that moment)
async function asentar(m) {
  await m.S.sincronizar();
}
async function reposo() {
  for (var i = 0; i < 20; i++) {
    await pause(1);
  }
}
function ops(m) {
  return m.D.cola().ops;
}
function saleOf(m, boxes, options) {
  options = options || {};
  var x = m.D.variante(options.varianteId || V1),
    p = x.producto,
    v = x.variante;
  return m.D.registrarVenta(
    {
      clienteId: options.clienteId || C1,
      lineas: [
        { productoId: p.id, varianteId: v.id, descripcion: m.D.descripcion(p, v), cajas: boxes, precio: v.precio },
      ],
      entrega: options.entrega || { fecha: "2026-11-19", camionId: "" },
    },
    options.pago === undefined ? null : options.pago
  );
}

/**
 * What routero_filas answers, from what the fake routero_cambios_desde answers: the rows of the given ids of one entity plus the
 * children of the root the real function adds (productos → variantes and their movimientos, variantes → movimientos, rutas → paradas).
 */
function filasDe(de, entity, ids) {
  var changes = de.cambios,
    variants = {};
  changes.forEach(function (f) {
    if (f.entidad === "variantes" && f.fila) variants[f.id] = f.fila.producto_id;
  });
  var variantIds =
    entity === "variantes"
      ? ids
      : Object.keys(variants).filter(function (v) {
          return entity === "productos" && ids.indexOf(variants[v]) >= 0;
        });
  return Object.assign({}, de, {
    plan: undefined,
    cambios: changes.filter(function (f) {
      if (f.entidad === entity) return ids.indexOf(f.id) >= 0;
      if (f.entidad === "variantes") return entity === "productos" && ids.indexOf(f.fila && f.fila.producto_id) >= 0;
      if (f.entidad === "movimientos") return !!f.fila && variantIds.indexOf(f.fila.variante_id) >= 0;
      if (f.entidad === "paradas") return entity === "rutas" && !!f.fila && ids.indexOf(f.fila.ruta_id) >= 0;
      return false;
    }),
  });
}

module.exports = {
  filasDe: filasDe,
  EMP: COMPANY,
  USR: USR,
  P1: P1,
  V1: V1,
  V2: V2,
  C1: C1,
  CAM: CAM,
  CHO: CHO,
  eq: eq,
  pausa: pause,
  nuevoMundo: newWorld,
  arrancar: start,
  asentar: asentar,
  reposo: reposo,
  ops: ops,
  ventaDe: saleOf,
  randomUUID: randomUUID,
};
