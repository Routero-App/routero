/* =====================================================================
   pruebas/ayuda_sync_entidad.js — Ayudas compartidas por las pruebas de sincronización por entidad
   (no se ejecuta solo). IndexedDB falso con transacciones atómicas y el "mundo": contexto aislado que carga
   los archivos REALES js/02-util.js, js/00-datos-semilla.js, js/01-almacen.js y js/04-sync-entidad.js.
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var randomUUID = require("node:crypto").randomUUID;
var RAIZ = path.join(__dirname, "..");

var EMP = "e0000000-0000-4000-8000-000000000001",
  USR = "a0000000-0000-4000-8000-000000000001";
var P1 = "b0000000-0000-4000-8000-000000000001",
  V1 = "d0000000-0000-4000-8000-000000000001",
  V2 = "d0000000-0000-4000-8000-000000000002";
var C1 = "c0000000-0000-4000-8000-000000000001",
  CAM = "f0000000-0000-4000-8000-000000000001",
  CHO = "a0000000-0000-4000-8000-0000000000c5";
// los objetos del contexto aislado tienen otros prototipos: se comparan como JSON
function eq(a, b, m) {
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
}
function pausa(ms) {
  return new Promise(function (ok) {
    setTimeout(ok, ms || 0);
  });
}

/* ---------------- IndexedDB falso ---------------- */
function crearIDB() {
  var kv = new Map(),
    idb = { kv: kv, transacciones: [], fallar: 0, lecturas: 0 };
  idb.api = {
    open: function () {
      var req = {};
      setTimeout(function () {
        req.result = {
          objectStoreNames: {
            contains: function () {
              return true;
            },
          },
          createObjectStore: function () {},
          transaction: function (nombre, modo) {
            var tx = { error: null },
              puestas = [];
            tx.objectStore = function () {
              return {
                get: function (k) {
                  var r = {};
                  setTimeout(function () {
                    r.result = kv.has(k) ? structuredClone(kv.get(k)) : undefined;
                    r.onsuccess && r.onsuccess();
                  });
                  return r;
                },
                put: function (v, k) {
                  puestas.push([k, structuredClone(v)]);
                }, // la copia se toma al poner, como IndexedDB
              };
            };
            setTimeout(function () {
              if (modo !== "readwrite") return;
              if (idb.fallar > 0) {
                idb.fallar--;
                tx.error = new Error("cuota excedida");
                tx.onabort && tx.onabort();
                return;
              }
              puestas.forEach(function (p) {
                kv.set(p[0], p[1]);
              }); // todo o nada
              idb.transacciones.push(
                puestas.map(function (p) {
                  return p[0];
                })
              );
              tx.oncomplete && tx.oncomplete();
            });
            return tx;
          },
        };
        req.onupgradeneeded && req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      });
      return req;
    },
  };
  return idb;
}

/* ---------------- Mundo: contexto con la app real ---------------- */
function nuevoMundo(opc) {
  opc = opc || {};
  var idb = opc.idb || crearIDB(),
    srv = opc.srv,
    cerrojo = opc.cerrojo || { tomado: false };
  var sesion =
    opc.sesion === undefined
      ? { rol: "dueno", empresaId: EMP, usuarioId: USR, nombre: "Ana", correo: "ana@x.com", empresa: "Empresa Uno" }
      : opc.sesion;
  var m = { idb: idb, srv: srv, sesion: sesion, intervalos: [], cerrojo: cerrojo };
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
    indexedDB: idb.api,
    crypto: { randomUUID: randomUUID },
    navigator: opc.sinCerrojo
      ? {}
      : {
          onLine: true,
          locks: {
            request: function (n, o, cb) {
              if (cerrojo.tomado) return Promise.resolve(cb(null));
              cerrojo.tomado = true;
              return cb({ name: n });
            },
          },
        },
    document: {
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
  if (opc.pagina) ctx.ROUTERO_PAGINA = opc.pagina; // páginas chicas para probar la paginación
  if (opc.paginaCompacta) ctx.ROUTERO_PAGINA_COMPACTA = opc.paginaCompacta; // compact first sync: small pages
  if (opc.sinCompacto) ctx.ROUTERO_SIN_COMPACTO = true; // full read from revision 0, as before the compact first sync
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  function cargar(f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  }
  cargar("public/js/02-util.js");
  cargar("../privado/la-popular/00-datos-semilla.js");
  cargar("public/js/01-almacen.js");
  var sb = srv.cliente(m.sesion);
  ctx.LP.login = {
    activo: opc.loginInactivo ? false : true,
    sesion: function () {
      return m.sesion;
    },
    cliente: function () {
      return sb;
    },
  };
  cargar("public/js/04-sync-entidad.js");
  m.ctx = ctx;
  m.LP = ctx.LP;
  m.D = ctx.LP.datos;
  m.S = ctx.LP.syncEntidad;
  return m;
}
async function arrancar(m) {
  await m.S.iniciar();
  await m.D.iniciar();
  await m.S.abrir();
  return m;
}
// deja terminar el envío en segundo plano que dispara cada escritura (con la red como esté en ese momento)
async function asentar(m) {
  await m.D.guardarAhora();
  await m.S.sincronizar();
}
async function reposo(m) {
  for (var i = 0; i < 20; i++) {
    await pausa(1);
  }
  await m.D.guardarAhora();
}
function ops(m) {
  return m.D.cola().ops;
}
function ventaDe(m, cajas, opciones) {
  opciones = opciones || {};
  var x = m.D.variante(opciones.varianteId || V1),
    p = x.producto,
    v = x.variante;
  return m.D.registrarVenta(
    {
      clienteId: opciones.clienteId || C1,
      lineas: [
        { productoId: p.id, varianteId: v.id, descripcion: m.D.descripcion(p, v), cajas: cajas, precio: v.precio },
      ],
      entrega: opciones.entrega || { fecha: "2026-11-19", camionId: "" },
    },
    opciones.pago === undefined ? null : opciones.pago
  );
}

module.exports = {
  EMP: EMP,
  USR: USR,
  P1: P1,
  V1: V1,
  V2: V2,
  C1: C1,
  CAM: CAM,
  CHO: CHO,
  eq: eq,
  pausa: pausa,
  crearIDB: crearIDB,
  nuevoMundo: nuevoMundo,
  arrancar: arrancar,
  asentar: asentar,
  reposo: reposo,
  ops: ops,
  ventaDe: ventaDe,
  randomUUID: randomUUID,
};
