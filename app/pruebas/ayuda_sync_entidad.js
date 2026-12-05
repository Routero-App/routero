/* =====================================================================
   pruebas/ayuda_sync_entidad.js — Ayudas compartidas por las pruebas de sincronización por entidad
   (no se ejecuta solo). El "mundo": contexto aislado que carga los archivos REALES js/02-util.js, js/00-datos-semilla.js,
   js/01-almacen.js y js/04-sync-entidad.js. Nada se guarda en el dispositivo: la copia vive en memoria y se llena del servidor.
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

/* ---------------- Mundo: contexto con la app real ---------------- */
function nuevoMundo(opc) {
  opc = opc || {};
  var srv = opc.srv;
  var sesion =
    opc.sesion === undefined
      ? { rol: "dueno", empresaId: EMP, usuarioId: USR, nombre: "Ana", correo: "ana@x.com", empresa: "Empresa Uno" }
      : opc.sesion;
  var m = { srv: srv, sesion: sesion, intervalos: [] };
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
  m.cargar = cargar;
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
  await m.S.sincronizar();
}
async function reposo() {
  for (var i = 0; i < 20; i++) {
    await pausa(1);
  }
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

/**
 * What routero_filas answers, from what the fake routero_cambios_desde answers: the rows of the given ids of one entity plus the
 * children of the root the real function adds (productos → variantes and their movimientos, variantes → movimientos, rutas → paradas).
 */
function filasDe(de, entidad, ids) {
  var cambios = de.cambios,
    variantes = {};
  cambios.forEach(function (f) {
    if (f.entidad === "variantes" && f.fila) variantes[f.id] = f.fila.producto_id;
  });
  var idsVariantes =
    entidad === "variantes"
      ? ids
      : Object.keys(variantes).filter(function (v) {
          return entidad === "productos" && ids.indexOf(variantes[v]) >= 0;
        });
  return Object.assign({}, de, {
    plan: undefined,
    cambios: cambios.filter(function (f) {
      if (f.entidad === entidad) return ids.indexOf(f.id) >= 0;
      if (f.entidad === "variantes") return entidad === "productos" && ids.indexOf(f.fila && f.fila.producto_id) >= 0;
      if (f.entidad === "movimientos") return !!f.fila && idsVariantes.indexOf(f.fila.variante_id) >= 0;
      if (f.entidad === "paradas") return entidad === "rutas" && !!f.fila && ids.indexOf(f.fila.ruta_id) >= 0;
      return false;
    }),
  });
}

module.exports = {
  filasDe: filasDe,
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
  nuevoMundo: nuevoMundo,
  arrancar: arrancar,
  asentar: asentar,
  reposo: reposo,
  ops: ops,
  ventaDe: ventaDe,
  randomUUID: randomUUID,
};
