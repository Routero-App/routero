/* =====================================================================
   tests/test_entity_sync.js — Per-entity sync in Routero mode (pure Node)
   Usage: node tests/test_entity_sync.js
   Loads js/02-util.js, js/00-seed-data.js, js/01-store.js and js/04-entity-sync.js (the real ones) in an
   isolated context (memory only: nothing is stored on the device) with a fake Supabase server that imitates the
   v2 schema's RPCs (idempotency by op_id, versions, per-company tickets, cambios_desde with revisions).
   The test against real PostgreSQL is in tests/test_entity_sync_pg.js.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");

var A = require("./helper_entity_sync.js");
var randomUUID = A.randomUUID,
  COMPANY = A.EMP,
  USR = A.USR,
  P1 = A.P1,
  V1 = A.V1,
  V2 = A.V2,
  C1 = A.C1,
  CAM = A.CAM,
  CHO = A.CHO;
var eq = A.eq,
  pause = A.pausa,
  start = A.arrancar,
  asentar = A.asentar,
  reposo = A.reposo,
  ops = A.ops,
  saleOf = A.ventaDe;
var queue = [];
function check(name, fn) {
  queue.push([name, fn]);
}
function newWorld(opts) {
  opts = opts || {};
  opts.srv = opts.srv || createServer();
  if (opts.sinCompacto === undefined) opts.sinCompacto = true; // this fake server has no routero_sync_compacto: the full read from revision 0
  return A.nuevoMundo(opts);
}

/* ---------------- Fake server (same semantics as the v2 schema) ---------------- */
function createServer() {
  var s = {
    rev: 0,
    t: {},
    bajas: [],
    ops: {},
    ticket: 0,
    recibo: 0,
    llamadas: [],
    desconectado: false,
    perderRespuesta: 0,
    tope: 500,
    rechazos: {},
    costos: {},
    plan: { solo_lectura: false, estado: "activa" },
    personalizacionVersion: 0,
    choferes: [{ usuario_id: CHO, correo: "chofer@x.com" }],
  };
  [
    "clientes",
    "productos",
    "variantes",
    "camiones",
    "ventas",
    "lineas_venta",
    "pagos",
    "movimientos",
    "rutas",
    "paradas",
    "config",
  ].forEach(function (n) {
    s.t[n] = {};
  });
  function put(table, id, row) {
    var old = s.t[table][id] || {};
    s.t[table][id] = Object.assign({}, old, row, { id: id, revision: ++s.rev });
    return s.t[table][id];
  }
  s.poner = put;
  // every company has its config row from the moment it is created (crear_empresa, migration 20261203000900)
  put("config", COMPANY, { version: 1, datos: {} });
  function err(m, c) {
    return { error: { message: m, code: c || "" } };
  }
  function idem(a, request, fn) {
    var requestText = JSON.stringify(request),
      prev = s.ops[a.p_op];
    if (prev) return prev.sol !== requestText ? err("id de operacion reutilizado", "22023") : { data: prev.resp };
    var r = fn();
    if (r.error) return r;
    s.ops[a.p_op] = { sol: requestText, resp: r.data };
    return r;
  }
  function deleteVariant(id) {
    Object.keys(s.t.movimientos).forEach(function (mid) {
      if (s.t.movimientos[mid].variante_id === id) delete s.t.movimientos[mid]; // like the real server: no tombstone for movements
    });
    delete s.t.variantes[id];
    s.bajas.push({ revision: ++s.rev, entidad: "variantes", id: id });
  }
  var H = {
    routero_aplicar: function (a) {
      if (s.rechazos.aplicar) return err(s.rechazos.aplicar, s.rechazos.codigoAplicar || "42501");
      return idem(a, [a.p_entidad, a.p_id, a.p_version, a.p_cambios], function () {
        var table = s.t[a.p_entidad],
          row = table && table[a.p_id];
        if (!table) return err("sin permiso", "42501");
        if (a.p_version === 0) {
          if (row) return { data: { estado: "conflicto_o_inaccesible" } };
          row = put(a.p_entidad, a.p_id, { version: 1, datos: a.p_cambios });
        } else {
          if (!row || row.version !== a.p_version) return { data: { estado: "conflicto_o_inaccesible" } };
          if (a.p_entidad === "paradas") {
            var evidence = Object.assign({}, a.p_cambios);
            delete evidence.estado;
            row = put("paradas", a.p_id, {
              version: row.version + 1,
              estado: a.p_cambios.estado,
              datos: Object.assign({}, row.datos, evidence),
            });
          } else
            row = put(a.p_entidad, a.p_id, {
              version: row.version + 1,
              datos: Object.assign({}, row.datos, a.p_cambios),
            });
        }
        return { data: { estado: "aplicada", version: row.version, revision: s.rev } };
      });
    },
    routero_venta_confirmar: function (a, q) {
      if (s.rechazos.venta) return err(s.rechazos.venta, "22023");
      return idem(a, ["venta", a.p_venta], function () {
        var v = a.p_venta;
        if (!s.t.clientes[v.cliente_id]) return err("cliente invalido", "22023");
        var sub = 0,
          origins = {},
          lists = {};
        for (var l of v.lineas) {
          if (!s.t.variantes[l.variante_id]) return err("variante invalida", "22023");
          sub += l.cantidad * l.precio_centavos;
          // the price rule of 20261126000200 (s.servidorViejo = the server before that migration: no exception for "no list price")
          var vr = s.t.variantes[l.variante_id],
            list =
              vr.precio_centavos === undefined
                ? vr.datos.precio === undefined
                  ? null
                  : vr.datos.precio
                : vr.precio_centavos;
          var spec = ((s.t.clientes[v.cliente_id].datos || {}).precios_especiales || {})[l.variante_id],
            changes = !q || q.rol === "dueno",
            price = l.precio_centavos;
          var withoutList = list === null && spec === undefined;
          if (
            (list === null || price !== list) &&
            price !== spec &&
            !changes &&
            !(withoutList && price > 0 && !s.servidorViejo)
          )
            return err("sin permiso para cambiar precio", "42501");
          origins[l.id] =
            price === spec ? "especial" : price === list ? "lista" : withoutList && !changes ? "sin_lista" : "manual";
          lists[l.id] = list;
        }
        var total = sub - (v.descuento_centavos || 0) + (v.cargos_centavos || 0),
          amount = v.pago ? v.pago.monto_centavos : 0;
        if (amount > total) return err("abono excede el saldo", "22023");
        var ticket = ++s.ticket,
          receipt = amount ? ++s.recibo : null;
        var withAlert = Object.keys(origins).some(function (k) {
          return origins[k] === "sin_lista";
        });
        put("ventas", v.id, {
          version: 1,
          datos: Object.assign({}, v.datos || {}, s.servidorViejo ? {} : { precio_sin_lista: withAlert }),
          cliente_id: v.cliente_id,
          ticket: ticket,
          estado: "activa",
          subtotal_centavos: sub,
          descuento_centavos: v.descuento_centavos || 0,
          cargos_centavos: v.cargos_centavos || 0,
          total_centavos: total,
          pagado_centavos: amount,
          creada_en: "2026-11-18T10:00:00Z",
        });
        v.lineas.forEach(function (l) {
          put("lineas_venta", l.id, {
            version: 1,
            datos: Object.assign({}, l.datos || {}, s.servidorViejo ? {} : { origen_precio: origins[l.id] }),
            precio_lista_centavos: lists[l.id],
            venta_id: v.id,
            variante_id: l.variante_id,
            cantidad: l.cantidad,
            precio_centavos: l.precio_centavos,
          });
          put("movimientos", "m-" + l.id, {
            version: 1,
            datos: { linea_id: l.id, ticket: ticket },
            variante_id: l.variante_id,
            unidades: -l.cantidad,
            tipo: "venta",
            venta_id: v.id,
            creado_en: "2026-11-18T10:00:00Z",
          });
        });
        if (v.pago)
          put("pagos", v.pago.id, {
            version: 1,
            datos: v.pago.datos || {},
            venta_id: v.id,
            monto_centavos: amount,
            recibo: receipt,
            estado: "vigente",
            creado_en: "2026-11-18T10:00:00Z",
          });
        // the stop goes inside the sale (like the real server): the route of that truck and day, or a new one, and the stop at the end
        var routeId = null,
          stopId = null;
        if (v.asignar) {
          var assign = v.asignar,
            rt = Object.keys(s.t.rutas)
              .map(function (k) {
                return s.t.rutas[k];
              })
              .filter(function (x) {
                return x.camion_id === assign.camion_id && x.fecha === assign.fecha;
              })[0];
          if (!rt)
            rt = put("rutas", assign.ruta_id, {
              version: 1,
              camion_id: assign.camion_id,
              chofer_id: assign.chofer_id,
              fecha: assign.fecha,
            });
          var order =
            Object.keys(s.t.paradas).filter(function (k) {
              return s.t.paradas[k].ruta_id === rt.id;
            }).length + 1;
          put("paradas", assign.parada_id, {
            version: 1,
            ruta_id: rt.id,
            venta_id: v.id,
            orden: order,
            estado: "pendiente",
            datos: {},
          });
          routeId = rt.id;
          stopId = assign.parada_id;
        }
        return {
          data: {
            estado: "aplicada",
            venta_id: v.id,
            version: 1,
            revision: s.rev,
            ticket: ticket,
            subtotal_centavos: sub,
            total_centavos: total,
            pagado_centavos: amount,
            saldo_centavos: total - amount,
            pago: v.pago
              ? { id: v.pago.id, recibo: receipt, recibo_texto: "REC-" + String(receipt).padStart(5, "0") }
              : null,
            ruta_id: routeId,
            parada_id: stopId,
            bajo_lista: false,
            precio_sin_lista: withAlert,
            precios_lineas: v.lineas.map(function (l) {
              return { id: l.id, origen: origins[l.id], lista: lists[l.id] };
            }),
          },
        };
      });
    },
    routero_abono_registrar: function (a) {
      return idem(a, ["abono", a.p_abono], function () {
        var b = a.p_abono,
          v = s.t.ventas[b.venta_id];
        if (!v) return err("venta no encontrada", "22023");
        if (b.monto_centavos > v.total_centavos - v.pagado_centavos) return err("abono excede el saldo", "22023");
        var receipt = ++s.recibo;
        put("pagos", b.id, {
          version: 1,
          datos: b.datos || {},
          venta_id: b.venta_id,
          monto_centavos: b.monto_centavos,
          recibo: receipt,
          estado: "vigente",
          creado_en: "2026-11-18T11:00:00Z",
        });
        var nv = put("ventas", b.venta_id, {
          version: v.version + 1,
          pagado_centavos: v.pagado_centavos + b.monto_centavos,
        });
        return {
          data: {
            estado: "aplicada",
            pago_id: b.id,
            venta_id: b.venta_id,
            version: nv.version,
            revision: s.rev,
            recibo: receipt,
            recibo_texto: "REC-" + String(receipt).padStart(5, "0"),
            pagado_centavos: nv.pagado_centavos,
            saldo_centavos: nv.total_centavos - nv.pagado_centavos,
          },
        };
      });
    },
    routero_venta_anular: function (a) {
      return idem(a, ["venta_anular", a.p_venta, a.p_motivo], function () {
        var v = s.t.ventas[a.p_venta];
        if (!v) return err("venta no encontrada", "22023");
        if (v.estado === "anulada") return err("venta ya anulada", "22023");
        Object.keys(s.t.pagos).forEach(function (id) {
          if (s.t.pagos[id].venta_id === v.id && s.t.pagos[id].estado === "vigente")
            put("pagos", id, { estado: "anulado", anulado_en: "2026-11-18T12:00:00Z" });
        });
        Object.keys(s.t.movimientos).forEach(function (id) {
          var m = s.t.movimientos[id];
          if (m.venta_id === v.id && m.tipo === "venta")
            put("movimientos", "r-" + id, {
              version: 1,
              datos: { ticket: v.ticket },
              variante_id: m.variante_id,
              unidades: -m.unidades,
              tipo: "anulacion",
              venta_id: v.id,
              revierte_id: id,
              creado_en: "2026-11-18T12:00:00Z",
            });
        });
        var nv = put("ventas", v.id, {
          version: v.version + 1,
          estado: "anulada",
          anulada_en: "2026-11-18T12:00:00Z",
          motivo_anulacion: a.p_motivo,
          pagado_centavos: 0,
        });
        return { data: { estado: "aplicada", venta_id: v.id, version: nv.version, revision: s.rev } };
      });
    },
    routero_ruta_guardar: function (a) {
      return idem(a, ["ruta", a.p_version, a.p_ruta], function () {
        var r = a.p_ruta,
          row = s.t.rutas[r.id];
        if (a.p_version === 0 ? !!row : !row || row.version !== a.p_version) return { data: { estado: "conflicto" } };
        var ids = r.paradas.map(function (p) {
          return p.id;
        });
        var oldDriver = row ? row.chofer_id : r.chofer_id;
        Object.keys(s.t.paradas).forEach(function (pid) {
          var p = s.t.paradas[pid];
          if (p.ruta_id === r.id && ids.indexOf(pid) < 0) {
            delete s.t.paradas[pid];
            s.bajas.push({ revision: ++s.rev, entidad: "paradas", id: pid, chofer_id: oldDriver });
            s.quitadas = (s.quitadas || []).concat([p.venta_id]);
          }
        });
        var nv = put("rutas", r.id, {
          version: row ? row.version + 1 : 1,
          camion_id: r.camion_id,
          chofer_id: r.chofer_id,
          fecha: r.fecha,
        });
        // a removed stop's sale stops being visible to that driver if no other stop of theirs uses it: tombstones only for them
        (s.quitadas || []).splice(0).forEach(function (vid) {
          var next = Object.keys(s.t.paradas).some(function (pid) {
            var p = s.t.paradas[pid],
              rt = s.t.rutas[p.ruta_id];
            return p.venta_id === vid && rt && rt.chofer_id === oldDriver;
          });
          if (next) return;
          var v = s.t.ventas[vid];
          if (!v) return;
          Object.keys(s.t.pagos).forEach(function (k) {
            if (s.t.pagos[k].venta_id === vid)
              s.bajas.push({ revision: ++s.rev, entidad: "pagos", id: k, chofer_id: oldDriver, solo_chofer: true });
          });
          Object.keys(s.t.lineas_venta).forEach(function (k) {
            if (s.t.lineas_venta[k].venta_id === vid)
              s.bajas.push({
                revision: ++s.rev,
                entidad: "lineas_venta",
                id: k,
                chofer_id: oldDriver,
                solo_chofer: true,
              });
          });
          s.bajas.push({ revision: ++s.rev, entidad: "ventas", id: vid, chofer_id: oldDriver, solo_chofer: true });
          var other = Object.keys(s.t.paradas).some(function (pid) {
            var p = s.t.paradas[pid],
              rt = s.t.rutas[p.ruta_id],
              vv = s.t.ventas[p.venta_id];
            return rt && rt.chofer_id === oldDriver && vv && vv.cliente_id === v.cliente_id;
          });
          if (!other)
            s.bajas.push({
              revision: ++s.rev,
              entidad: "clientes",
              id: v.cliente_id,
              chofer_id: oldDriver,
              solo_chofer: true,
            });
        });
        r.paradas.forEach(function (p, i) {
          var ex = s.t.paradas[p.id];
          put("paradas", p.id, {
            version: ex ? ex.version + 1 : 1,
            ruta_id: r.id,
            venta_id: p.venta_id,
            orden: i + 1,
            estado: ex ? ex.estado : "pendiente",
            datos: {},
          });
        });
        return { data: { estado: "aplicada", ruta_id: r.id, version: nv.version, revision: s.rev } };
      });
    },
    routero_variante_guardar: function (a, q) {
      if (q.rol !== "dueno") return err("sin permiso", "42501");
      return idem(a, ["variante", a.p_version, a.p_variante], function () {
        var v = a.p_variante,
          row = s.t.variantes[v.id];
        if (a.p_version === 0) {
          if (row) return { data: { estado: "conflicto" } };
          if (!s.t.productos[v.producto_id]) return err("producto invalido", "22023");
          row = put("variantes", v.id, {
            version: 1,
            producto_id: v.producto_id,
            datos: v.datos || {},
            precio_centavos: "precio_centavos" in v ? v.precio_centavos : null,
            activo: "activo" in v ? v.activo : true,
          });
        } else {
          if (!row || row.version !== a.p_version) return { data: { estado: "conflicto" } };
          var newOne = { version: row.version + 1, datos: Object.assign({}, row.datos, v.datos || {}) };
          if ("precio_centavos" in v) newOne.precio_centavos = v.precio_centavos;
          if ("activo" in v) newOne.activo = v.activo;
          row = put("variantes", v.id, newOne);
        }
        if ("costo_centavos" in v) s.costos[v.id] = v.costo_centavos;
        return { data: { estado: "aplicada", variante_id: v.id, version: row.version, revision: s.rev } };
      });
    },
    // permanent delete (20261204): the row(s) and their movements go, each leaves a tombstone for the other devices
    routero_variante_borrar: function (a, q) {
      if (q.rol !== "dueno") return err("sin permiso", "42501");
      return idem(a, ["variante_borrar", a.p_variante], function () {
        // already gone (another device deleted it first): applied, nothing deleted (as the real function)
        var has = !!s.t.variantes[a.p_variante];
        if (has) deleteVariant(a.p_variante);
        return { data: { estado: "aplicada", variante_id: a.p_variante, borrado: has, revision: s.rev } };
      });
    },
    routero_producto_borrar: function (a, q) {
      if (q.rol !== "dueno") return err("sin permiso", "42501");
      return idem(a, ["producto_borrar", a.p_producto], function () {
        if (!s.t.productos[a.p_producto])
          return {
            data: { estado: "aplicada", producto_id: a.p_producto, borrado: false, variantes: 0, revision: s.rev },
          };
        var vs = Object.keys(s.t.variantes).filter(function (k) {
          return s.t.variantes[k].producto_id === a.p_producto;
        });
        vs.forEach(deleteVariant);
        delete s.t.productos[a.p_producto];
        s.bajas.push({ revision: ++s.rev, entidad: "productos", id: a.p_producto });
        return {
          data: { estado: "aplicada", producto_id: a.p_producto, borrado: true, variantes: vs.length, revision: s.rev },
        };
      });
    },
    routero_inventario_registrar: function (a, q) {
      if (s.rechazos.inventario) return err(s.rechazos.inventario, "42501");
      if (q.rol !== "dueno" && q.rol !== "despacho") return err("sin permiso", "42501");
      return idem(a, ["inventario", a.p_mov], function () {
        var m = a.p_mov;
        for (var l of m.lineas) {
          if (!s.t.variantes[l.variante_id]) return err("variante invalida", "22023");
          if (s.t.movimientos[l.id]) return err("id de movimiento ya existe", "22023");
          if (m.tipo !== "ajuste" && l.unidades < 1) return err("campo invalido: unidades", "22023");
        }
        m.lineas.forEach(function (l) {
          put("movimientos", l.id, {
            version: 1,
            datos: { nota: m.nota, conteo: l.conteo },
            variante_id: l.variante_id,
            unidades: l.unidades,
            tipo: m.tipo,
            venta_id: null,
            creado_en: "2026-11-18T13:00:00Z",
          });
        });
        return {
          data: { estado: "aplicada", tipo: m.tipo, movimientos: m.lineas.length, revision: s.rev, existencias: [] },
        };
      });
    },
    routero_camion_guardar: function (a, q) {
      if (q.rol !== "dueno" && q.rol !== "despacho") return err("sin permiso", "42501");
      return idem(a, ["camion", a.p_version, a.p_camion], function () {
        var c = a.p_camion,
          row = s.t.camiones[c.id],
          newOnes = Object.assign({}, c);
        delete newOnes.id;
        if (a.p_version === 0) {
          if (row) return { data: { estado: "conflicto" } };
          row = put("camiones", c.id, { version: 1, datos: Object.assign({ activo: true }, newOnes) });
        } else {
          if (!row || row.version !== a.p_version) return { data: { estado: "conflicto" } };
          row = put("camiones", c.id, { version: row.version + 1, datos: Object.assign({}, row.datos, newOnes) });
        }
        return { data: { estado: "aplicada", camion_id: c.id, version: row.version, revision: s.rev } };
      });
    },
    routero_choferes: function (a, q) {
      if (q.rol !== "dueno" && q.rol !== "despacho") return err("sin permiso", "42501");
      return { data: JSON.parse(JSON.stringify(s.choferes)) };
    },
    routero_contadores_iniciar: function (a) {
      if (s.rechazos.contadores) return err(s.rechazos.contadores, "22023");
      return { data: { estado: "aplicada", proximo_ticket: a.p_proximo_ticket, proximo_recibo: a.p_proximo_recibo } };
    },
    routero_cambios_desde: function (a, q) {
      if (a.p_revision > s.rev)
        return { data: { estado: "cursor_invalido", revision: s.rev, hay_mas: false, cambios: [] } };
      var lim = Math.min(a.p_limite, s.tope),
        all = [],
        driver = q.rol === "chofer";
      var cost = function (table, id, f) {
        var row = JSON.parse(JSON.stringify(f));
        if (table === "variantes" && q.rol === "dueno" && id in s.costos) row.costo_centavos = s.costos[id];
        return row;
      };
      if (!driver) {
        Object.keys(s.t).forEach(function (table) {
          Object.keys(s.t[table]).forEach(function (id) {
            var f = s.t[table][id];
            if (f.revision > a.p_revision)
              all.push({ entidad: table, id: id, revision: f.revision, baja: false, fila: cost(table, id, f) });
          });
        });
        s.bajas.forEach(function (b) {
          if (b.revision > a.p_revision && !b.solo_chofer)
            all.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
        });
      } else {
        // a driver: their routes and stops, and the sales (lines, collections) and customers of those stops; nothing else. Effective revision = the highest
        // between the row and the stop or route that made it visible (same as cambios_desde in 20261118000200)
        var me = q.usuarioId,
          T = s.t,
          ef = {};
        var co = function (entity, id, rev, row) {
          if (rev > a.p_revision)
            all.push({
              entidad: entity,
              id: id,
              revision: rev,
              baja: false,
              fila: JSON.parse(JSON.stringify(row)),
            });
        };
        Object.keys(T.rutas).forEach(function (rid) {
          var r = T.rutas[rid];
          if (r.chofer_id !== me) return;
          co("rutas", rid, r.revision, r);
          Object.keys(T.paradas).forEach(function (pid) {
            var p = T.paradas[pid];
            if (p.ruta_id !== rid) return;
            var rev = Math.max(p.revision, r.revision);
            co("paradas", pid, rev, p);
            ef[p.venta_id] = Math.max(ef[p.venta_id] || 0, rev);
          });
        });
        var efCli = {};
        Object.keys(ef).forEach(function (vid) {
          var v = T.ventas[vid];
          if (!v) return;
          co("ventas", vid, Math.max(v.revision, ef[vid]), v);
          efCli[v.cliente_id] = Math.max(efCli[v.cliente_id] || 0, ef[vid]);
          Object.keys(T.lineas_venta).forEach(function (k) {
            var l = T.lineas_venta[k];
            if (l.venta_id === vid) co("lineas_venta", k, Math.max(l.revision, ef[vid]), l);
          });
          Object.keys(T.pagos).forEach(function (k) {
            var g = T.pagos[k];
            if (g.venta_id === vid) co("pagos", k, Math.max(g.revision, ef[vid]), g);
          });
        });
        Object.keys(efCli).forEach(function (cid) {
          var c = T.clientes[cid];
          if (c) co("clientes", cid, Math.max(c.revision, efCli[cid]), c);
        });
        s.bajas.forEach(function (b) {
          if (b.revision > a.p_revision && b.chofer_id === me)
            all.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
        });
      }
      all.sort(function (x, y) {
        return x.revision - y.revision;
      });
      // a page never splits the same revision value
      var cut = all.length > lim ? all[lim - 1].revision : null,
        page =
          cut === null
            ? all
            : all.filter(function (x) {
                return x.revision <= cut;
              });
      return {
        data: {
          estado: "ok",
          revision: cut === null ? s.rev : cut,
          hay_mas: cut !== null && page.length < all.length,
          cambios: page,
          plan: JSON.parse(JSON.stringify(s.plan)),
          empresa: { personalizacion_version: s.personalizacionVersion },
        },
      };
    },
    // the plan JSON the read also carries (routero_acceso_plan returns the same)
    routero_acceso_plan: function () {
      return { data: JSON.parse(JSON.stringify(s.plan)) };
    },
    // routero_filas: the rows of the given ids (same selects as cambios_desde), the children of the root included
    routero_filas: function (a, q) {
      var de = H.routero_cambios_desde({ p_revision: a.p_revision, p_limite: 500 }, q);
      return de.data.estado === "ok" ? { data: A.filasDe(de.data, a.p_entidad, a.p_ids) } : de;
    },
  };
  s.cliente = function (session) {
    var who = { rol: (session && session.rol) || "dueno", usuarioId: (session && session.usuarioId) || USR };
    return {
      rpc: function (name, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: name, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (!H[name])
              return {
                error: { message: "Could not find the function public." + name, code: "PGRST202" },
                status: 404,
              }; // like PostgREST
            var r = H[name](JSON.parse(JSON.stringify(args)), who);
            if (s.perderRespuesta > 0 && name !== "routero_cambios_desde") {
              s.perderRespuesta--;
              return { error: { message: "AbortError: The operation was aborted due to timeout", code: "" } };
            }
            return r;
          },
        };
      },
      channel: function (n) {
        var ch = {
          on: function (t, f, cb) {
            s.alSenal = cb;
            return ch;
          },
          subscribe: function (cb) {
            s.suscrito = cb;
            return ch;
          },
          unsubscribe: function () {},
        };
        return ch;
      },
    };
  };
  /** Catalog and customer that exist on the server (created by the administrator). */
  s.sembrar = function () {
    put("productos", P1, { version: 1, datos: { nombre: "Coca-Cola", activo: true } });
    put("variantes", V1, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "12 oz", sabor: "Original", unidades: 24, precio: 1000, sku: "CC12" },
    });
    put("variantes", V2, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "12 oz", sabor: "Cherry", unidades: 24, precio: 1200, sku: "CC12C" },
    });
    put("clientes", C1, {
      version: 3,
      datos: { nombre: "Tienda Uno", direccion: "Calle 1", telefono: "2155550100" },
    });
    put("camiones", CAM, { version: 1, datos: { nombre: "Camión 1", capacidad: 400, chofer_id: CHO } });
    put("movimientos", "m-entrada", {
      version: 1,
      datos: {},
      variante_id: V1,
      unidades: 100,
      tipo: "entrada",
      creado_en: "2026-11-17T10:00:00Z",
    });
  };
  return s;
}

/* ---------------- Pruebas ---------------- */
check(
  "The operation stays in the in-memory queue together with the mutation and without network nothing goes out",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var n = m.srv.llamadas.length;
    var r = saleOf(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
    await reposo(m);
    var queued = ops(m);
    assert.equal(queued.length, 1);
    assert.equal(queued[0].id, r.venta.id);
    assert.equal(queued[0].accion, "venta.confirmar");
    assert.equal(queued[0].estado, "pendiente");
    assert.ok(
      m.D.ventas().some(function (v) {
        return v.id === r.venta.id;
      })
    );
    assert.equal(
      m.srv.llamadas.slice(n).filter(function (l) {
        return l.nombre === "routero_venta_confirmar";
      }).length,
      1,
      "it was tried once and failed for the network"
    );
    assert.match(m.S.texto(), /Sin enviar/);
    assert.equal(m.S.cuentas().pendientes, 1);
  }
);

check("Closing or reloading with an unsent sale warns; up to date it doesn't", async function () {
  // nothing is kept on the device: the browser's "leave this page?" warning is what stands between an unsent sale and its loss
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  assert.equal(typeof (m.eventos || {}).beforeunload, "function", "listens to beforeunload");
  function close() {
    var ev = {
      frenado: false,
      returnValue: undefined,
      preventDefault: function () {
        this.frenado = true;
      },
    };
    m.eventos.beforeunload(ev);
    return ev;
  }
  assert.equal(close().frenado, false, "nothing pending: closes without asking");
  m.srv.desconectado = true;
  saleOf(m, 2, { pago: { metodo: "Efectivo", recibido: 1000 } });
  await reposo(m);
  var ev = close();
  assert.ok(ev.frenado && ev.returnValue === "", "a pending sale asks before closing");
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  assert.equal(close().frenado, false, "once sent it closes without asking");
});

check(
  "Offline it is queued and sent in order on return; the server's ticket and receipt replace the provisional ones",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var cli = m.D.guardarCliente({
      nombre: "Bodega Nueva",
      direccion: "Av 5",
      telefono: "215-555-0111",
      ciudad: "",
      estado: "",
      cp: "",
      zona: "",
    });
    assert.match(cli.id, /^[0-9a-f-]{36}$/, "cliente nuevo con UUID");
    var r = saleOf(m, 2, { clienteId: cli.id, pago: { metodo: "Efectivo", recibido: 1000 } });
    assert.match(r.venta.id, /^[0-9a-f-]{36}$/);
    assert.ok(r.venta.ticketProvisional && r.pago.reciboProvisional);
    var prov = r.venta.ticket;
    var creditAmount = m.D.registrarPago({ clienteId: cli.id, monto: 500, metodo: "Efectivo" });
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "venta.confirmar", "abono.registrar"]
    );
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id, "the sale waits for the customer's creation");
    assert.equal(ops(m)[2].depende_de[0], ops(m)[1].op_id, "the payment waits for its sale");
    assert.match(m.S.texto(), /pendientes: 3/);
    var n = m.srv.llamadas.length;
    await m.S.sincronizar(); // still offline: nothing happens, nothing is lost
    assert.equal(ops(m).length, 3);
    assert.match(m.S.texto(), /Sin enviar/);
    m.srv.desconectado = false;
    m.srv.llamadas.length = 0;
    await m.S.sincronizar();
    var names = m.srv.llamadas
      .map(function (l) {
        return l.nombre;
      })
      .filter(function (x) {
        return x !== "routero_cambios_desde";
      });
    eq(names, ["routero_aplicar", "routero_venta_confirmar", "routero_abono_registrar"]);
    assert.equal(ops(m).length, 0);
    assert.equal(m.S.texto(), "Al día");
    var v = m.D.venta(r.venta.id);
    assert.equal(v.ticket, 1);
    assert.notEqual(prov, 1);
    assert.equal(v.invoice, "INV-" + new Date(v.fecha).getFullYear() + "-1");
    assert.ok(!v.ticketProvisional && v.version >= 1);
    assert.equal(m.D.pago(r.pago.id).recibo, "REC-00001");
    assert.ok(!m.D.pago(r.pago.id).reciboProvisional);
    assert.equal(m.D.pago(creditAmount.id).recibo, "REC-00002");
    assert.equal(m.D.pago(r.pago.id).nota, "Pago con ticket #1");
    assert.equal(m.D.cliente(cli.id).version, 1);
    assert.equal(m.srv.t.pagos[r.pago.id].monto_centavos, 1000 > r.venta.total ? r.venta.total : 1000);
    void n;
  }
);

check("A retry after a timeout reuses the op_id and doesn't duplicate", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.perderRespuesta = 1;
  m.srv.llamadas.length = 0;
  var r = saleOf(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await asentar(m); // the server applied it, but the client didn't see the answer: retried
  var now = Date.now,
    advance = 0; // a timeout slows the cycles (backoff): the wait is let pass
  Date.now = function () {
    return now() + advance;
  };
  advance = 400000;
  try {
    await m.S.sincronizar();
  } finally {
    Date.now = now;
  }
  var sent = m.srv.llamadas.filter(function (l) {
    return l.nombre === "routero_venta_confirmar";
  });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].args.p_op, sent[1].args.p_op);
  eq(sent[0].args.p_venta, sent[1].args.p_venta, "la misma solicitud");
  assert.equal(Object.keys(m.srv.t.ventas).length, 1);
  assert.equal(Object.keys(m.srv.t.pagos).length, 1);
  assert.equal(m.srv.ticket, 1);
  assert.equal(ops(m).length, 0);
  assert.equal(m.D.venta(r.venta.id).ticket, 1);
});

check(
  "Dependencies: the payment waits for its sale; what is independent goes on; a refusal stays in view",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.rechazos.venta = "variante invalida";
    m.srv.desconectado = true;
    var r = saleOf(m, 2);
    var creditAmount = m.D.registrarPago({ clienteId: C1, monto: 300, metodo: "Efectivo" });
    var c = m.D.cliente(C1);
    c.telefono = "215-555-0999";
    m.D.guardarCliente(c); // independent edit
    m.srv.desconectado = true;
    await asentar(m);
    m.srv.desconectado = false;
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["venta.confirmar", "abono.registrar", "aplicar"]
    );
    m.srv.llamadas.length = 0;
    await m.S.sincronizar();
    var names = m.srv.llamadas
      .map(function (l) {
        return l.nombre;
      })
      .filter(function (x) {
        return x !== "routero_cambios_desde";
      });
    eq(
      names,
      ["routero_venta_confirmar", "routero_aplicar"],
      "the payment doesn't go out until its sale is applied; the customer's edit does"
    );
    assert.equal(ops(m).length, 2);
    var sale = ops(m)[0];
    assert.equal(sale.estado, "rechazada");
    assert.match(sale.error, /variante/);
    assert.equal(ops(m)[1].estado, "pendiente");
    assert.match(m.S.texto(), /1 rechazo por revisar/);
    assert.equal(m.D.venta(r.venta.id).ticketProvisional, true, "the local sale is not touched");
    // discarding the sale also discards its payment
    assert.equal(m.S.descartar(sale.op_id), 2);
    assert.equal(ops(m).length, 0);
    void creditAmount;
  }
);

check(
  "Conflict: it is kept for reconciling, doesn't overwrite what is local and what is independent goes on",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var c = m.D.cliente(C1);
    assert.equal(c.version, 3);
    m.srv.desconectado = true;
    c.telefono = "215-555-7777";
    m.D.guardarCliente(c);
    var p = m.D.producto(P1);
    p.nombre = "Coca-Cola Original";
    m.D.guardarProducto(p);
    await asentar(m);
    assert.equal(ops(m)[0].version_base, 3);
    eq(ops(m)[0].cambios, { telefono: "215-555-7777" });
    m.srv.poner("clientes", C1, {
      version: 4,
      datos: { nombre: "Tienda Uno", direccion: "Otra calle", telefono: "2155550100" },
    }); // another person edited first
    m.srv.desconectado = false;
    await m.S.sincronizar();
    var op = ops(m).filter(function (o) {
      return o.entidad === "clientes";
    })[0];
    assert.equal(op.estado, "conflicto");
    assert.equal(m.D.cliente(C1).telefono, "215-555-7777", "what is local is not overwritten");
    assert.equal(m.D.cliente(C1).direccion, "Calle 1", "the server's doesn't come in on its own either");
    assert.equal(op.servidor.version, 4);
    assert.equal(op.servidor.fila.datos.direccion, "Otra calle");
    assert.match(m.S.texto(), /1 conflicto por revisar/);
    assert.equal(
      m.srv.t.productos[P1].datos.nombre,
      "Coca-Cola Original",
      "the independent edit of the product was applied"
    );
    assert.equal(ops(m).length, 1);
    // "send mine again": new op_id on top of the current version
    var old = op.op_id;
    await m.S.resolver(old, "mio");
    await reposo(m);
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.clientes[C1].version, 5);
    assert.equal(m.srv.t.clientes[C1].datos.telefono, "215-555-7777");
    var sends = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_aplicar" && l.args.p_entidad === "clientes";
    });
    assert.notEqual(sends[sends.length - 1].args.p_op, old, "op_id nuevo tras conciliar");
    assert.equal(sends[sends.length - 1].args.p_version, 4);
  }
);

check("Conflict: 'use Routero's' discards what is local and applies the server's row", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  var c = m.D.cliente(C1);
  c.nombre = "Nombre local";
  m.srv.desconectado = true;
  m.D.guardarCliente(c);
  await asentar(m);
  m.srv.poner("clientes", C1, {
    version: 4,
    datos: { nombre: "Nombre servidor", direccion: "Calle 1", telefono: "2155550100" },
  });
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m)[0].estado, "conflicto");
  await m.S.resolver(ops(m)[0].op_id, "servidor");
  assert.equal(ops(m).length, 0);
  assert.equal(m.D.cliente(C1).nombre, "Nombre servidor");
  assert.equal(m.D.cliente(C1).version, 4);
});

check("Read: pagination with a persisted cursor, others' changes, tombstones and an invalid cursor", async function () {
  var srv = createServer();
  srv.tope = 2;
  srv.sembrar();
  var m = await start(newWorld({ srv: srv }));
  await reposo(m);
  var cursor = function () {
    return m.D.cola().cursores[COMPANY + "|" + USR];
  };
  assert.equal(cursor(), srv.rev, "the cursor ended at the last revision");
  assert.ok(
    srv.llamadas.filter(function (l) {
      return l.nombre === "routero_cambios_desde";
    }).length >= 3,
    "it was requested in pages"
  );
  assert.equal(m.D.productos().length, 1);
  assert.equal(m.D.variante(V2).variante.precio, 1200);
  assert.equal(m.D.variante(V1).variante.existencias, 100);
  assert.equal(m.D.cliente(C1).nombre, "Tienda Uno");
  assert.equal(
    m.D.config().camiones.filter(function (x) {
      return x.id === CAM;
    })[0].choferId,
    CHO
  );
  // changes from another device: a sale with a collection by another person
  var other = "e1000000-0000-4000-8000-000000000009",
    line = "1a000000-0000-4000-8000-000000000009",
    page = "a2000000-0000-4000-8000-000000000009";
  srv
    .cliente()
    .rpc("routero_venta_confirmar", {
      p_empresa: COMPANY,
      p_op: randomUUID(),
      p_venta: {
        id: other,
        cliente_id: C1,
        lineas: [
          { id: line, variante_id: V1, cantidad: 4, precio_centavos: 1000, datos: { descripcion: "Coca 12 oz" } },
        ],
        datos: { vendedor: "Otro", cliente: { nombre: "Tienda Uno" } },
        pago: { id: page, monto_centavos: 1500, datos: { metodo: "Zelle" } },
      },
    })
    .abortSignal();
  await m.S.sincronizar();
  var v = m.D.venta(other);
  assert.ok(
    v &&
      v.origen === "servidor" &&
      v.ticket === 1 &&
      v.total === 4000 &&
      v.lineas.length === 1 &&
      v.lineas[0].cajas === 4,
    JSON.stringify(v)
  );
  assert.equal(m.D.pago(page).recibo, "REC-00001");
  assert.equal(m.D.pago(page).metodo, "Zelle");
  assert.equal(m.D.salePaid(other), 1500);
  assert.equal(m.D.variante(V1).variante.existencias, 96, "the inventory of someone else's sale is deducted once");
  await m.S.sincronizar();
  await m.S.sincronizar();
  assert.equal(m.D.variante(V1).variante.existencias, 96, "reading again doesn't count it again");
  assert.equal(m.D.ventas().length, 1);
  assert.equal(m.D.pagos().length, 1);
  // tombstones: a route with a stop that's later removed
  var cola0 = m.D.cola();
  await srv
    .cliente()
    .rpc("routero_ruta_guardar", {
      p_empresa: COMPANY,
      p_op: randomUUID(),
      p_version: 0,
      p_ruta: {
        id: "10000000-0000-4000-8000-000000000001",
        camion_id: CAM,
        chofer_id: CHO,
        fecha: "2026-11-19",
        paradas: [{ id: "20000000-0000-4000-8000-000000000001", venta_id: other }],
      },
    })
    .abortSignal();
  await m.S.sincronizar();
  assert.equal(m.D.venta(other).entrega.paradaId, "20000000-0000-4000-8000-000000000001");
  assert.equal(m.D.venta(other).entrega.camionId, CAM);
  assert.equal(m.D.venta(other).entrega.fecha, "2026-11-19");
  await srv
    .cliente()
    .rpc("routero_ruta_guardar", {
      p_empresa: COMPANY,
      p_op: randomUUID(),
      p_version: 1,
      p_ruta: {
        id: "10000000-0000-4000-8000-000000000001",
        camion_id: CAM,
        chofer_id: CHO,
        fecha: "2026-11-19",
        paradas: [],
      },
    })
    .abortSignal();
  await m.S.sincronizar();
  assert.ok(!m.D.venta(other).entrega.paradaId, "the stop's removal was applied");
  assert.ok(!cola0.paradas["20000000-0000-4000-8000-000000000001"]);
  // cursor ahead of the server: downloaded again keeping the queue
  cola0.cursores[COMPANY + "|" + USR] = srv.rev + 50;
  var n = srv.llamadas.length;
  srv.desconectado = true;
  saleOf(m, 1);
  await reposo(m);
  srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(cursor(), srv.rev);
  assert.ok(
    srv.llamadas.slice(n).some(function (l) {
      return l.nombre === "routero_cambios_desde" && l.args.p_revision === 0;
    }),
    "it restarted from 0"
  );
  assert.equal(m.D.ventas().length, 2, "the queue and what is local were kept");
  assert.equal(m.D.variante(V1).variante.existencias, 95);
});

check(
  "A new device receives sales whose header was updated later (later payments): lines and payments are not lost",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var a = await start(newWorld({ srv: srv }));
    await reposo(a);
    var r = saleOf(a, 2, { pago: { metodo: "Efectivo", recibido: 500 } });
    await asentar(a);
    var p2 = a.D.registrarPago({ clienteId: C1, monto: 300, metodo: "Zelle" });
    await asentar(a);
    assert.ok(
      srv.t.ventas[r.venta.id].revision >
        Math.max.apply(
          null,
          Object.keys(srv.t.lineas_venta).map(function (k) {
            return srv.t.lineas_venta[k].revision;
          })
        ),
      "the header ended up with the newest revision"
    );
    var b = await start(newWorld({ srv: srv, pagina: 3 }));
    await reposo(b);
    var v = b.D.venta(r.venta.id);
    assert.equal(v.lineas.length, 1);
    assert.equal(b.D.salePaid(r.venta.id), 800);
    assert.equal(b.D.pagos().length, 2);
    assert.equal(b.D.pago(p2.id).recibo, "REC-00002");
    eq(b.D.cola().huerfanas.lineas || {}, {});
    eq(b.D.cola().huerfanas.pagos || {}, {});
    assert.equal(b.D.variante(V1).variante.existencias, a.D.variante(V1).variante.existencias);
  }
);

check(
  "A customer from before (CL-0000): receives its UUID once, its creation goes first and the sale depends on it",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var r1 = saleOf(m, 1, { clienteId: "CL-0000" }),
      r2 = saleOf(m, 1, { clienteId: "CL-0000" });
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "venta.confirmar", "venta.confirmar"],
      "a single creation of the customer"
    );
    var rid = ops(m)[0].id;
    assert.match(rid, /^[0-9a-f-]{36}$/);
    assert.equal(ops(m)[0].version_base, 0);
    assert.equal(ops(m)[1].cambios.cliente_id, rid);
    assert.equal(ops(m)[2].cambios.cliente_id, rid);
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id);
    assert.equal(m.D.venta(r1.venta.id).clienteId, "CL-0000", "what is local keeps its identifier");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.clientes[rid].version, 1);
    assert.equal(m.D.cliente("CL-0000").version, 1);
    assert.equal(m.D.cliente("CL-0000").id, "CL-0000");
    assert.equal(m.D.venta(r2.venta.id).ticket, 2);
    assert.equal(
      m.D.clientes().filter(function (c) {
        return c.id === rid;
      }).length,
      0,
      "the read doesn't create a duplicate of the earlier customer"
    );
  }
);

check(
  "New product and presentation: the product's creation, the variant's (price, cost, attributes) and the sale that uses it travel in order",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var p = m.D.guardarProducto({
      nombre: "Agua",
      categoria: "General",
      variantes: [{ tamano: "16 oz", sabor: "", precio: 500, unidades: 24, minimo: 3, costo: 300, existencias: 0 }],
    });
    assert.match(p.id, /^[0-9a-f-]{36}$/);
    var vid = p.variantes[0].id;
    assert.match(vid, /^[0-9a-f-]{36}$/, "the new presentation is born with a UUID");
    var r = m.D.registrarVenta(
      {
        clienteId: C1,
        lineas: [{ productoId: p.id, varianteId: vid, descripcion: "Agua", cajas: 1, precio: 500 }],
        entrega: { fecha: "2026-11-19", camionId: "" },
      },
      null
    );
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "variante.guardar", "venta.confirmar"]
    );
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id, "the presentation waits for its product");
    assert.ok(ops(m)[2].depende_de.indexOf(ops(m)[1].op_id) >= 0, "the sale waits for the presentation");
    var cv = ops(m)[1].cambios;
    assert.equal(cv.producto_id, p.id);
    assert.equal(cv.precio_centavos, 500);
    assert.equal(cv.costo_centavos, 300);
    assert.equal(cv.activo, true);
    eq(cv.datos, {
      tamano: "16 oz",
      sabor: "",
      unidades: 24,
      oz: null,
      sku: "",
      minimo: 3,
      foto: "",
    });
    assert.equal(ops(m)[1].version_base, 0);
    assert.ok(!m.D.cola().soloLocal.venta, "la venta ya no queda solo local");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.equal(
      ops(m).length,
      0,
      JSON.stringify(
        ops(m).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(m.srv.t.variantes[vid].precio_centavos, 500);
    assert.equal(m.srv.costos[vid], 300);
    assert.equal(m.srv.t.variantes[vid].datos.minimo, 3);
    assert.equal(m.D.venta(r.venta.id).ticket, 1);
    var x = m.D.variante(vid).variante;
    assert.ok(x.remota && x.version === 1, "the presentation ended up marked as existing in Routero");
    assert.equal(
      m.srv.t.movimientos[
        Object.keys(m.srv.t.movimientos).filter(function (k) {
          return m.srv.t.movimientos[k].venta_id === r.venta.id;
        })[0]
      ].unidades,
      -1
    );
  }
);

check(
  "A product from before (without a UUID): stays only local, in view, and so does its sale; no operation and no loss",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var p = m.D.guardarProducto({
      id: "P-viejo",
      nombre: "Viejo",
      categoria: "General",
      variantes: [{ id: "V-viejo", tamano: "16 oz", precio: 500, existencias: 10, unidades: 24 }],
    });
    assert.equal(m.D.cola().soloLocal.producto, 1);
    var r = m.D.registrarVenta(
      {
        clienteId: C1,
        lineas: [{ productoId: p.id, varianteId: "V-viejo", descripcion: "Viejo", cajas: 1, precio: 500 }],
        entrega: { fecha: "2026-11-19", camionId: "" },
      },
      null
    );
    await asentar(m);
    assert.equal(ops(m).length, 0);
    assert.equal(m.D.cola().soloLocal.venta, 1);
    assert.equal(m.D.venta(r.venta.id).total, 500);
    assert.ok(!m.D.venta(r.venta.id).enRoutero);
    assert.equal(m.D.variante("V-viejo").variante.existencias, 9);
    assert.ok(!m.srv.t.productos["P-viejo"]);
  }
);

check(
  "Edit a presentation's price and attributes: only what changed travels, the other device receives it and a clash is left to reconcile",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var a = await start(newWorld({ srv: srv }));
    await reposo(a);
    var b = await start(newWorld({ srv: srv }));
    await reposo(b);
    var p = a.LP.util.clonar(a.D.producto(P1)),
      v = p.variantes.filter(function (x) {
        return x.id === V1;
      })[0];
    v.precio = 1500;
    v.minimo = 7;
    v.sabor = "Clásica";
    a.D.guardarProducto(p);
    await asentar(a);
    assert.equal(ops(a).length, 0);
    var env = srv.llamadas.filter(function (l) {
      return l.nombre === "routero_variante_guardar";
    });
    assert.equal(env.length, 1);
    assert.equal(env[0].args.p_version, 1);
    eq(env[0].args.p_variante, { id: V1, precio_centavos: 1500, datos: { minimo: 7, sabor: "Clásica" } });
    assert.equal(srv.t.variantes[V1].precio_centavos, 1500);
    assert.equal(srv.t.variantes[V1].datos.minimo, 7);
    assert.equal(srv.t.variantes[V1].version, 2);
    assert.equal(a.D.variante(V1).variante.version, 2);
    await b.S.sincronizar();
    var vb = b.D.variante(V1).variante;
    assert.equal(vb.precio, 1500);
    assert.equal(vb.minimo, 7);
    assert.equal(vb.sabor, "Clásica");
    assert.equal(vb.version, 2);
    assert.equal(b.D.precioPara(C1, V1).precio, 1500, "the other device's POS already sells at the new price");
    // no changes, no operation
    a.D.guardarProducto(a.LP.util.clonar(a.D.producto(P1)));
    await asentar(a);
    assert.equal(
      srv.llamadas.filter(function (l) {
        return l.nombre === "routero_variante_guardar";
      }).length,
      1
    );
    // clash: b edits without having read what a changed afterwards
    var pa = a.LP.util.clonar(a.D.producto(P1));
    pa.variantes.filter(function (x) {
      return x.id === V1;
    })[0].precio = 1600;
    a.D.guardarProducto(pa);
    await asentar(a);
    var pb = b.LP.util.clonar(b.D.producto(P1));
    pb.variantes.filter(function (x) {
      return x.id === V1;
    })[0].precio = 1700;
    b.D.guardarProducto(pb);
    await asentar(b);
    var op = ops(b).filter(function (o) {
      return o.accion === "variante.guardar";
    })[0];
    assert.equal(op.estado, "conflicto");
    assert.equal(b.D.variante(V1).variante.precio, 1700, "what is local is kept");
    assert.equal(srv.t.variantes[V1].precio_centavos, 1600);
    assert.equal(op.servidor.version, 3, "the current row was set aside");
    await b.S.resolver(op.op_id, "mio");
    await b.S.sincronizar();
    assert.equal(ops(b).length, 0);
    assert.equal(srv.t.variantes[V1].precio_centavos, 1700);
    // deactivating a presentation (activo=false) propagates; removing it from the product deletes it on the server (and on the other device)
    var pc = b.LP.util.clonar(b.D.producto(P1));
    pc.variantes = pc.variantes.filter(function (x) {
      return x.id !== V2;
    });
    b.D.guardarProducto(pc);
    await asentar(b);
    assert.equal(srv.t.variantes[V2], undefined, "the presentation was deleted on the server");
    assert.equal(ops(b).length, 0);
    await a.S.sincronizar();
    assert.ok(!a.D.variante(V2), "the other device removed it because of the tombstone");
  }
);

check(
  "Whoever isn't the owner doesn't edit presentations in Routero (it stays only local, in view); dispatch does move inventory and the salesperson doesn't",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var d = await start(
      newWorld({
        srv: srv,
        sesion: {
          rol: "despacho",
          empresaId: COMPANY,
          usuarioId: "a0000000-0000-4000-8000-0000000000d2",
          nombre: "Desp",
          correo: "d@x.com",
          empresa: "E",
        },
      })
    );
    await reposo(d);
    var p = d.LP.util.clonar(d.D.producto(P1));
    p.variantes[0].precio = 2000;
    d.D.guardarProducto(p);
    await asentar(d);
    assert.equal(
      ops(d).filter(function (o) {
        return o.entidad === "variantes";
      }).length,
      0
    );
    assert.equal(d.D.cola().soloLocal.variante, 1);
    d.D.recibirMercancia([{ varianteId: V1, cajas: 5 }], "Entrada");
    await asentar(d);
    assert.equal(ops(d).length, 0);
    assert.equal(
      Object.keys(srv.t.movimientos).filter(function (k) {
        return srv.t.movimientos[k].unidades === 5;
      }).length,
      1
    );
    var v = await start(
      newWorld({
        srv: srv,
        sesion: {
          rol: "vendedor",
          empresaId: COMPANY,
          usuarioId: "a0000000-0000-4000-8000-0000000000e3",
          nombre: "Ven",
          correo: "v@x.com",
          empresa: "E",
        },
      })
    );
    await reposo(v);
    v.D.recibirMercancia([{ varianteId: V1, cajas: 9 }], "No debe subir");
    await asentar(v);
    assert.equal(ops(v).length, 0);
    assert.equal(v.D.cola().soloLocal.inventario, 1);
    assert.equal(
      Object.keys(srv.t.movimientos).filter(function (k) {
        return srv.t.movimientos[k].unidades === 9;
      }).length,
      0
    );
  }
);

check(
  "Inventory: receipt and physical count travel as movements with the same id; stock is not counted twice and the other device matches",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var a = await start(newWorld({ srv: srv }));
    await reposo(a);
    var b = await start(newWorld({ srv: srv }));
    await reposo(b);
    assert.equal(a.D.variante(V1).variante.existencias, 100);
    srv.desconectado = true;
    var m1 = a.D.recibirMercancia(
      [
        { varianteId: V1, cajas: 12 },
        { varianteId: V2, cajas: 3 },
      ],
      "Camión de proveedor"
    );
    await asentar(a);
    assert.equal(ops(a).length, 1);
    assert.equal(ops(a)[0].accion, "inventario.registrar");
    eq(
      ops(a)[0].cambios.lineas.map(function (l) {
        return [l.variante_id, l.unidades];
      }),
      [
        [V1, 12],
        [V2, 3],
      ]
    );
    assert.equal(ops(a)[0].cambios.tipo, "entrada");
    assert.equal(ops(a)[0].cambios.nota, "Camión de proveedor");
    assert.match(ops(a)[0].cambios.lineas[0].id, /^[0-9a-f-]{36}$/);
    assert.equal(a.D.variante(V1).variante.existencias, 112, "local primero");
    srv.desconectado = false;
    await a.S.sincronizar();
    assert.equal(ops(a).length, 0);
    assert.equal(a.D.variante(V1).variante.existencias, 112, "the server's echo doesn't add again");
    assert.equal(
      srv.t.movimientos[
        Object.keys(srv.t.movimientos).filter(function (k) {
          return srv.t.movimientos[k].unidades === 12;
        })[0]
      ].tipo,
      "entrada"
    );
    assert.equal(
      a.D.movimientos().filter(function (m) {
        return m.tipo === "entrada" && m.cajas === 12;
      }).length,
      1,
      "a single local movement, not one local and another from the server"
    );
    await b.S.sincronizar();
    assert.equal(b.D.variante(V1).variante.existencias, 112);
    assert.equal(b.D.variante(V2).variante.existencias, 3);
    // physical count: the count sets the stock by difference
    a.D.ajustarExistencia(V1, 90, "Conteo de la tarde");
    await asentar(a);
    assert.equal(ops(a).length, 0);
    var aj = Object.keys(srv.t.movimientos)
      .map(function (k) {
        return srv.t.movimientos[k];
      })
      .filter(function (m) {
        return m.tipo === "ajuste";
      })[0];
    assert.equal(aj.unidades, -22);
    assert.equal(aj.datos.conteo, 90);
    assert.equal(aj.datos.nota, "Conteo de la tarde");
    assert.equal(a.D.variante(V1).variante.existencias, 90);
    await b.S.sincronizar();
    assert.equal(b.D.variante(V1).variante.existencias, 90, "the adjustment reached the other device");
    // a count with no difference sends nothing
    var n = srv.llamadas.filter(function (l) {
      return l.nombre === "routero_inventario_registrar";
    }).length;
    a.D.ajustarExistencia(V1, 90, "");
    await asentar(a);
    assert.equal(
      srv.llamadas.filter(function (l) {
        return l.nombre === "routero_inventario_registrar";
      }).length,
      n
    );
    // return
    a.D.devolucion(V1, 2, "Devolvieron 2");
    await asentar(a);
    await b.S.sincronizar();
    assert.equal(b.D.variante(V1).variante.existencias, 92);
    // if the server rejects it, it stays visible in the panel (rejected) and the device goes back to the server's version (bug #31)
    a.D.recibirMercancia([{ varianteId: V1, cajas: 4 }], "x");
    delete srv.t.variantes[V1]; // the presentation disappeared from the server
    await asentar(a);
    var rejected = ops(a).filter(function (o) {
      return o.accion === "inventario.registrar";
    })[0];
    assert.equal(rejected.estado, "rechazada");
    assert.match(rejected.error, /variante invalida/);
    assert.match(a.S.texto(), /rechazo/);
    assert.equal(
      a.D.variante(V1).variante.existencias,
      92,
      "the refused receipt was undone: the stock is the server's"
    );
  }
);

check(
  "A receipt on a new presentation waits for its creation; with a new cost the variant change goes out too",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var p = m.D.guardarProducto({
      nombre: "Jugo",
      categoria: "General",
      variantes: [{ tamano: "1 L", precio: 800, unidades: 12, existencias: 0 }],
    });
    var vid = p.variantes[0].id;
    m.D.recibirMercancia([{ varianteId: vid, cajas: 20, costo: 500 }], "Existencia inicial");
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "variante.guardar", "inventario.registrar", "variante.guardar"]
    );
    assert.ok(
      ops(m)[2].depende_de.indexOf(ops(m)[1].op_id) >= 0,
      "the inventory waits for the presentation's creation"
    );
    assert.equal(ops(m)[3].cambios.costo_centavos, 500);
    assert.equal(ops(m)[3].version_base, null, "the edit waits for the version the creation returns");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(
      ops(m).length,
      0,
      JSON.stringify(
        ops(m).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(m.srv.costos[vid], 500);
    assert.equal(m.D.variante(vid).variante.existencias, 20);
    assert.equal(
      Object.keys(m.srv.t.movimientos).filter(function (k) {
        return m.srv.t.movimientos[k].variante_id === vid;
      }).length,
      1
    );
  }
);

check(
  "Trucks: creation with a UUID, driver chosen from the team list, a future route goes to the new driver and the removal propagates",
  async function () {
    var srv = createServer();
    srv.sembrar();
    srv.choferes.push({ usuario_id: "a0000000-0000-4000-8000-0000000000c6", correo: "chofer2@x.com" });
    var a = await start(newWorld({ srv: srv }));
    await reposo(a);
    var b = await start(newWorld({ srv: srv }));
    await reposo(b);
    var list = await a.S.choferes();
    eq(
      list.map(function (x) {
        return x.correo;
      }),
      ["chofer@x.com", "chofer2@x.com"]
    );
    srv.desconectado = true;
    eq(
      (await a.S.choferes()).map(function (x) {
        return x.correo;
      }),
      ["chofer@x.com", "chofer2@x.com"]
    );
    srv.desconectado = false; // offline: the last list
    // a future route of the truck with its current driver
    var date = a.LP.util.addDays(a.LP.util.hoy(), 3);
    var r = saleOf(a, 1, { entrega: { fecha: date, camionId: CAM } });
    await asentar(a);
    var routeId = Object.keys(srv.t.rutas)[0];
    assert.equal(srv.t.rutas[routeId].chofer_id, CHO);
    // assign the other driver
    var cfg = a.D.config(),
      cam = cfg.camiones.filter(function (x) {
        return x.id === CAM;
      })[0];
    cam.choferId = "a0000000-0000-4000-8000-0000000000c6";
    a.D.guardarConfig(cfg);
    await asentar(a);
    assert.equal(
      ops(a).length,
      0,
      JSON.stringify(
        ops(a).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(srv.t.camiones[CAM].datos.chofer_id, "a0000000-0000-4000-8000-0000000000c6");
    assert.equal(srv.t.camiones[CAM].version, 2);
    assert.equal(
      srv.t.rutas[routeId].chofer_id,
      "a0000000-0000-4000-8000-0000000000c6",
      "the future date's route went to the new driver"
    );
    await b.S.sincronizar();
    assert.equal(
      b.D.config().camiones.filter(function (x) {
        return x.id === CAM;
      })[0].choferId,
      "a0000000-0000-4000-8000-0000000000c6"
    );
    // remove the driver
    cam.choferId = "";
    a.D.guardarConfig(cfg);
    await asentar(a);
    assert.equal(srv.t.camiones[CAM].datos.chofer_id, null);
    await b.S.sincronizar();
    assert.equal(
      b.D.config().camiones.filter(function (x) {
        return x.id === CAM;
      })[0].choferId,
      ""
    );
    // new truck (UUID) and old truck ("CAM-1"): the latter is activated with a new id and carries its deliveries along
    var oldCfg = a.D.config();
    oldCfg.camiones.push({ id: "CAM-1", nombre: "Camión 1", capacidad: 450 });
    a.D.guardarConfig(oldCfg);
    await asentar(a); // a truck from before Routero
    var one = a.D.config().camiones.filter(function (x) {
      return x.id === "CAM-1";
    })[0];
    assert.ok(one, "the earlier truck stays in the local list");
    assert.equal(
      ops(a).filter(function (o) {
        return o.entidad === "camiones";
      }).length,
      0,
      "it isn't uploaded until it is activated"
    );
    var v2 = saleOf(a, 1, { entrega: { fecha: date, camionId: "CAM-1" } });
    await asentar(a);
    var newId = a.D.nuevoId("CAM-");
    assert.ok(a.D.renameTruck("CAM-1", newId));
    await asentar(a);
    assert.equal(a.D.venta(v2.venta.id).entrega.camionId, newId);
    assert.equal(srv.t.camiones[newId].datos.nombre, "Camión 1");
    assert.equal(srv.t.camiones[newId].datos.capacidad, 450);
    var cfg2 = a.D.config();
    cfg2.camiones.push({ id: a.D.nuevoId("CAM-"), nombre: "Camión 9", capacidad: 300 });
    var nuevo9 = cfg2.camiones[cfg2.camiones.length - 1].id;
    a.D.guardarConfig(cfg2);
    await asentar(a);
    assert.equal(srv.t.camiones[nuevo9].datos.nombre, "Camión 9");
    assert.equal(srv.t.camiones[nuevo9].version, 1);
    // removal: deactivated on the server and the other device removes it from its list
    cfg2.camiones = cfg2.camiones.filter(function (x) {
      return x.id !== nuevo9;
    });
    a.D.guardarConfig(cfg2);
    await asentar(a);
    assert.equal(srv.t.camiones[nuevo9].datos.activo, false);
    await b.S.sincronizar();
    assert.ok(
      !b.D.config().camiones.some(function (x) {
        return x.id === nuevo9;
      }),
      "the removed truck leaves the other device's list"
    );
    // dispatch can assign a driver; the seller generates no truck operations
    var seller = await start(
      newWorld({
        srv: srv,
        sesion: {
          rol: "vendedor",
          empresaId: COMPANY,
          usuarioId: "a0000000-0000-4000-8000-0000000000e3",
          nombre: "Ven",
          correo: "v@x.com",
          empresa: "E",
        },
      })
    );
    await reposo(seller);
    var cv = seller.D.config();
    cv.camiones[0].nombre = "Cambiado";
    seller.D.guardarConfig(cv);
    await asentar(seller);
    assert.equal(
      ops(seller).filter(function (o) {
        return o.entidad === "camiones";
      }).length,
      0
    );
  }
);

check(
  "Driver: receives the sales (with lines and payments) and the customers of the stops on THEIR route, nothing more, and the tombstones when a stop is taken away",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var CHO2 = "a0000000-0000-4000-8000-0000000000c6",
      C2 = "c0000000-0000-4000-8000-000000000002";
    srv.poner("clientes", C2, {
      version: 1,
      datos: { nombre: "Tienda Dos", direccion: "Calle 2", telefono: "2155550102" },
    });
    var d = await start(newWorld({ srv: srv }));
    await reposo(d);
    var date = d.LP.util.addDays(d.LP.util.hoy(), 2);
    var v1 = saleOf(d, 2, {
      clienteId: C1,
      pago: { metodo: "Efectivo", recibido: 700 },
      entrega: { fecha: date, camionId: CAM },
    });
    var v2 = saleOf(d, 1, { clienteId: C2, entrega: { fecha: date, camionId: CAM } });
    var v3 = saleOf(d, 1, { clienteId: C2, entrega: { fecha: date, camionId: "" } }); // no route: the driver doesn't see it
    await asentar(d);
    await d.S.sincronizar();
    assert.equal(
      ops(d).length,
      0,
      JSON.stringify(
        ops(d).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    var c = await start(
      newWorld({
        srv: srv,
        sesion: {
          rol: "chofer",
          empresaId: COMPANY,
          usuarioId: CHO,
          nombre: "Chofer",
          correo: "chofer@x.com",
          empresa: "E",
        },
      })
    );
    await reposo(c);
    assert.equal(Object.keys(c.D.cola().rutas).length, 1);
    assert.equal(Object.keys(c.D.cola().paradas).length, 2);
    var ids = c.D.ventas()
      .map(function (v) {
        return v.id;
      })
      .sort();
    eq(ids, [v1.venta.id, v2.venta.id].sort());
    assert.equal(c.D.venta(v1.venta.id).lineas.length, 1);
    assert.equal(c.D.salePaid(v1.venta.id), 700);
    assert.equal(c.D.venta(v1.venta.id).ticket, d.D.venta(v1.venta.id).ticket);
    assert.equal(c.D.venta(v1.venta.id).entrega.camionId, CAM);
    assert.equal(c.D.venta(v1.venta.id).entrega.estado, "pendiente");
    assert.ok(c.D.cliente(C1) && c.D.cliente(C2), "the customers of their stops");
    assert.equal(c.D.cliente(C1).nombre, "Tienda Uno");
    assert.equal(c.D.movimientos().length, 0, "nada de inventario");
    assert.ok(!c.D.venta(v3.venta.id), "not the sales of other routes");
    assert.ok(
      !c.D.producto(P1) ||
        !c.D.producto(P1).variantes.some(function (x) {
          return x.remota;
        }),
      "nor Routero's catalog"
    );
    assert.ok(c.D.paradas(date, CAM).length === 2, "today's route is built complete");
    // the driver can't move a stop: the route is saved only with ruta:editar, so the move would stay on the device and come back
    // after a reload (tester, Dec 20). Nothing changes and nothing is queued.
    var queueBefore = ops(c).length;
    // this harness has no 06-permissions.js: the driver template (no ruta:editar) is given here, as LP.permisos does in the app
    c.LP.permisos = {
      puede: function (x) {
        return x !== "ruta:editar";
      },
    };
    assert.throws(function () {
      c.D.actualizarEntrega(v1.venta.id, { camionId: "" });
    }, /editar rutas|edit routes/);
    assert.throws(function () {
      c.D.actualizarEntrega(v1.venta.id, { fecha: "2030-01-02" });
    }, /editar rutas|edit routes/);
    assert.throws(function () {
      c.D.moverParada(v1.venta.id, 1);
    }, /editar rutas|edit routes/);
    assert.equal(c.D.venta(v1.venta.id).entrega.camionId, CAM);
    assert.equal(c.D.venta(v1.venta.id).entrega.fecha, date);
    assert.equal(ops(c).length, queueBefore);
    delete c.LP.permisos;
    // the driver marks a delivery and collects the balance: it travels and comes back without duplicating
    var png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
    assert.throws(function () {
      c.D.actualizarEntrega(v1.venta.id, {
        estado: "entregado",
        recibidoPor: "Luis",
        firma: "data:image/png;base64,iVBORw0KGgoAAAAA",
      });
    });
    assert.equal(c.D.venta(v1.venta.id).entrega.estado, "pendiente");
    srv.desconectado = true;
    c.D.actualizarEntrega(v1.venta.id, { estado: "entregado", recibidoPor: "Luis", firma: png, firmaNombre: "Luis" });
    await reposo(c);
    var pendingDelivery = ops(c).find(function (o) {
      return o.entidad === "paradas";
    });
    assert.equal(pendingDelivery.cambios.firma, png);
    assert.equal(pendingDelivery.cambios.recibido_por, "Luis");
    assert.equal(c.D.venta(v1.venta.id).entrega.firma, png);
    assert.ok(!c.D.venta(v1.venta.id).firma, "the sale signature is not replaced");
    var opId = pendingDelivery.op_id;
    await c.S.sincronizar(); // still offline: the operation waits in memory with the same op_id
    var waiting = c.D.venta(v1.venta.id).entrega;
    assert.equal(waiting.estado, "entregado");
    assert.equal(waiting.firma, png);
    assert.equal(waiting.recibidoPor, "Luis");
    assert.equal(waiting.firmaNombre, "Luis");
    var pendingOperation = ops(c).find(function (o) {
      return o.entidad === "paradas";
    });
    assert.equal(pendingOperation.op_id, opId);
    assert.equal(pendingOperation.cambios.firma, png);
    assert.equal(pendingOperation.cambios.recibido_por, "Luis");
    srv.desconectado = false;
    await c.S.sincronizar();
    var balance = c.D.saldoVenta(c.D.venta(v1.venta.id));
    c.D.registrarPago({ clienteId: C1, monto: balance, metodo: "Efectivo" });
    await asentar(c);
    await c.S.sincronizar();
    assert.equal(
      ops(c).length,
      0,
      JSON.stringify(
        ops(c).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(c.D.salePaid(v1.venta.id), c.D.venta(v1.venta.id).total);
    assert.equal(c.D.pagos().length, 2);
    await d.S.sincronizar();
    assert.equal(d.D.salePaid(v1.venta.id), d.D.venta(v1.venta.id).total);
    assert.equal(d.D.venta(v1.venta.id).entrega.firma, png);
    assert.equal(d.D.venta(v1.venta.id).entrega.recibidoPor, "Luis");
    assert.equal(d.D.venta(v1.venta.id).entrega.firmaNombre, "Luis");
    assert.ok(!d.D.venta(v1.venta.id).firma);
    c.D.actualizarEntrega(v1.venta.id, { estado: "entregado", recibidoPor: "Luis" });
    await asentar(c);
    await d.S.sincronizar();
    assert.equal(
      d.D.venta(v1.venta.id).entrega.firma,
      png,
      "confirming without a new signature keeps the previous one"
    );
    // dispatch removes sale 2's stop: the driver gets the tombstone (sale, lines and customer 2, whom nobody on their route uses any more)
    d.D.actualizarEntrega(v2.venta.id, { camionId: "" });
    await asentar(d);
    await d.S.sincronizar();
    await c.S.sincronizar();
    assert.ok(!c.D.venta(v2.venta.id), "the sale removed from their route disappeared from their phone");
    assert.ok(c.D.venta(v1.venta.id), "la otra sigue");
    assert.ok(!c.D.cliente(C2), "its customer too");
    assert.ok(c.D.cliente(C1), "the customer still on their route stays");
    assert.equal(Object.keys(c.D.cola().paradas).length, 1);
    // it's given back: it comes back complete even though its rows are old
    d.D.actualizarEntrega(v2.venta.id, { camionId: CAM });
    await asentar(d);
    await d.S.sincronizar();
    await c.S.sincronizar();
    assert.ok(
      c.D.venta(v2.venta.id) && c.D.venta(v2.venta.id).lineas.length === 1 && c.D.cliente(C2),
      "the sale comes back with its lines and its customer"
    );
    void CHO2;
    void v3;
  }
);

check("A payment split across two tickets generates one payment per ticket and server receipts", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  var a = saleOf(m, 1),
    b = saleOf(m, 2); // 1000 and 2000
  await m.S.sincronizar();
  m.srv.desconectado = true; // to see the queue before it goes out
  var p = m.D.registrarPago({ clienteId: C1, monto: 2500, metodo: "Zelle" });
  await reposo(m);
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "abono.registrar";
    }).length,
    2
  );
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  var pl = m.D.pago(p.id);
  eq(
    pl.aplicaciones.map(function (x) {
      return x.recibo;
    }),
    ["REC-00001", "REC-00002"]
  );
  assert.equal(pl.recibo, "REC-00001");
  assert.ok(!pl.reciboProvisional);
  assert.equal(m.srv.t.ventas[a.venta.id].pagado_centavos + m.srv.t.ventas[b.venta.id].pagado_centavos, 2500);
  // voiding one of the two sales takes only its part away, here and after the server's rows come back
  function state() {
    return [pl.anulado, pl.monto, pl.aplicaciones.length, m.D.pagos().length, m.D.salePayments(a.venta.id).length];
  }
  m.srv.desconectado = true;
  m.D.anularVenta(a.venta.id, "El cliente canceló");
  await asentar(m);
  eq(state(), [false, 1500, 1, 1, 1]);
  m.srv.desconectado = false;
  await m.S.sincronizar();
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  eq(state(), [false, 1500, 1, 1, 1], "the server's voided row neither voids the rest nor adds another payment");
});

check("A payment larger than the tickets' balance is refused: there is no customer credit", async function () {
  // tester, Dec 18: $100 against a $50 ticket with "leave $50 as credit" showed $100 until the sync; after a reload the
  // receipt said $50 and the credit was gone, because only the amounts applied to tickets reach the server
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  saleOf(m, 1);
  await m.S.sincronizar();
  var balance = m.D.saldoCliente(C1);
  assert.ok(balance > 0);
  var before = m.D.pagos().length;
  assert.throws(function () {
    m.D.registrarPago({ clienteId: C1, monto: balance + 5000, metodo: "Efectivo" });
  }, /mayor que lo que debe|greater than what is owed/);
  assert.equal(m.D.pagos().length, before, "nothing was saved");
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "abono.registrar";
    }).length,
    0
  );
  m.D.registrarPago({ clienteId: C1, monto: balance, metodo: "Efectivo" });
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0, "the exact balance still goes through");
});

check(
  "Void: asks for a reason, waits for the sale, the server reverts and the inventory isn't counted twice",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var r = saleOf(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
    assert.equal(m.D.variante(V1).variante.existencias, 97);
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(m.D.variante(V1).variante.existencias, 97, "their own sale isn't deducted again");
    assert.throws(function () {
      m.D.anularPago(r.pago.id);
    }, /anulando la venta/);
    assert.throws(function () {
      m.D.anularVenta(r.venta.id, "  ");
    }, /motivo/);
    assert.equal(m.D.venta(r.venta.id).estado, "abierta", "the reason's refusal doesn't leave the sale half done");
    assert.equal(ops(m).length, 0);
    m.srv.desconectado = true;
    m.D.anularVenta(r.venta.id, "El cliente canceló");
    await asentar(m);
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].accion, "venta.anular");
    assert.equal(m.D.variante(V1).variante.existencias, 100);
    assert.equal(m.D.pago(r.pago.id).anulado, true, "its payment is voided at once, as the server will do");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.ventas[r.venta.id].estado, "anulada");
    assert.equal(m.srv.t.ventas[r.venta.id].motivo_anulacion, "El cliente canceló");
    assert.equal(m.D.variante(V1).variante.existencias, 100, "the server's reversal isn't added again");
    assert.equal(m.D.pago(r.pago.id).anulado, true, "the payment ends up voided as on the server");
    assert.equal(m.D.saldoVenta(m.D.venta(r.venta.id)), 0);
  }
);

check("Routes: one route per truck and day, it waits for the sales and unsent edits are merged", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.desconectado = true;
  var a = saleOf(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } }),
    b = saleOf(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await asentar(m);
  var saleOp = function (v) {
    return ops(m).filter(function (o) {
      return o.accion === "venta.confirmar" && o.id === v.venta.id;
    })[0].op_id;
  };
  // the stop travels INSIDE each sale (assign): there's no separate route operation, and the seller without ruta:editar also assigns their truck
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "ruta.guardar";
    }).length,
    0,
    "no route operation: the stop goes inside the sale"
  );
  var asa = ops(m).filter(function (o) {
      return o.accion === "venta.confirmar" && o.id === a.venta.id;
    })[0].cambios.asignar,
    asb = ops(m).filter(function (o) {
      return o.accion === "venta.confirmar" && o.id === b.venta.id;
    })[0].cambios.asignar;
  assert.equal(asa.camion_id, CAM);
  assert.equal(asa.chofer_id, CHO);
  assert.equal(asa.fecha, "2026-11-19");
  assert.equal(asa.ruta_id, asb.ruta_id, "one route per truck and day");
  assert.notEqual(asa.parada_id, asb.parada_id);
  m.D.moverParada(b.venta.id, -1);
  m.srv.desconectado = true;
  await asentar(m);
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "ruta.guardar";
    }).length,
    1,
    "reordering is a route edit"
  );
  assert.ok(
    ops(m)
      .filter(function (o) {
        return o.accion === "ruta.guardar";
      })[0]
      .depende_de.indexOf(saleOp(a)) >= 0,
    "espera a la venta"
  );
  eq(
    ops(m)
      .filter(function (o) {
        return o.accion === "ruta.guardar";
      })[0]
      .cambios.paradas.map(function (p) {
        return p.venta_id;
      }),
    [b.venta.id, a.venta.id]
  );
  m.srv.desconectado = false;
  await m.S.sincronizar();
  await m.S.sincronizar();
  assert.equal(
    ops(m).length,
    0,
    JSON.stringify(
      ops(m).map(function (o) {
        return [o.accion, o.estado, o.error, o.version_base];
      })
    )
  );
  var rid = Object.keys(m.srv.t.rutas)[0];
  assert.equal(Object.keys(m.srv.t.paradas).length, 2);
  assert.equal(m.D.cola().rutas[rid].version, 2);
  eq(
    Object.keys(m.srv.t.paradas)
      .map(function (k) {
        return [m.srv.t.paradas[k].venta_id, m.srv.t.paradas[k].orden];
      })
      .sort(),
    [
      [a.venta.id, 2],
      [b.venta.id, 1],
    ].sort()
  );
  // stop status: delivered
  m.srv.desconectado = true;
  m.D.actualizarEntrega(a.venta.id, { estado: "entregado", recibidoPor: "Luis" });
  await asentar(m);
  m.srv.desconectado = false;
  var op = ops(m).filter(function (o) {
    return o.entidad === "paradas";
  })[0];
  assert.equal(op.cambios.estado, "entregada");
  assert.equal(op.cambios.recibido_por, "Luis");
  assert.equal(op.cambios.entregado_en, m.D.venta(a.venta.id).entrega.entregadoEn);
  assert.equal(op.version_base, m.srv.t.paradas[m.D.venta(a.venta.id).entrega.paradaId].version);
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  assert.equal(m.srv.t.paradas[m.D.venta(a.venta.id).entrega.paradaId].estado, "entregada");
  // route conflict: another person changed it
  m.srv.poner("rutas", rid, { version: 5 });
  m.srv.desconectado = true;
  m.D.moverParada(a.venta.id, -1);
  await asentar(m);
  m.srv.desconectado = false;
  var rc = ops(m).filter(function (o) {
    return o.accion === "ruta.guardar";
  })[0];
  assert.equal(rc.version_base, 2);
  await m.S.sincronizar();
  rc = ops(m).filter(function (o) {
    return o.accion === "ruta.guardar";
  })[0];
  assert.equal(rc.estado, "conflicto", "the route changed on the server: left to reconcile");
  assert.equal(rc.servidor.version, 5);
});

check("Local mode untouched: without a Routero session there is no queue, no UUIDs and no calls", async function () {
  var m = await start(newWorld({ loginInactivo: true, sesion: null }));
  assert.equal(m.S.activo(), false);
  m.srv.sembrar();
  var cli = m.D.guardarCliente({ nombre: "Local", direccion: "x", telefono: "", preciosEspeciales: {} });
  assert.match(cli.id, /^CL-\d+$/, "local mode keeps its identifiers");
  // a local product with a variant (there's no Routero catalog)
  var p = m.D.guardarProducto({
    nombre: "Agua",
    categoria: "General",
    variantes: [{ tamano: "16 oz", precio: 500, existencias: 10, unidades: 24 }],
  });
  assert.match(p.id, /^P-/);
  assert.match(p.variantes[0].id, /^V-/);
  var r = m.D.registrarVenta(
    {
      clienteId: cli.id,
      lineas: [{ productoId: p.id, varianteId: p.variantes[0].id, descripcion: "Agua", cajas: 2, precio: 500 }],
    },
    { metodo: "Efectivo", recibido: 1000 }
  );
  assert.match(r.venta.id, /^VT-/);
  assert.match(r.pago.id, /^PG-/);
  assert.match(r.pago.recibo, /^REC-/);
  assert.ok(!r.venta.ticketProvisional && !r.venta.enRoutero && r.venta.lineas[0].id === undefined);
  assert.equal(r.venta.ticket, 1001);
  m.D.anularVenta(r.venta.id, "");
  await reposo(m);
  assert.equal(m.D.cola().ops.length, 0);
  assert.equal(m.srv.llamadas.length, 0);
  assert.equal(m.D.venta(r.venta.id).estado, "anulada", "the in-memory copy is still the usual one");
  assert.equal(m.D.guardarCliente({ id: cli.id, nombre: "Local 2" }).nombre, "Local 2");
});

check("Another company or account on the same device: operations are not mixed or resent", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.desconectado = true;
  saleOf(m, 1);
  await asentar(m);
  m.srv.desconectado = false;
  assert.equal(ops(m)[0].empresa_id, COMPANY);
  // same company, another account: the operation doesn't go out with another identity
  m.sesion = {
    rol: "vendedor",
    empresaId: COMPANY,
    usuarioId: "a0000000-0000-4000-8000-0000000000ff",
    nombre: "Otro",
    empresa: "Empresa Uno",
  };
  m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  assert.equal(
    m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_venta_confirmar";
    }).length,
    0
  );
  assert.match(m.S.texto(), /de otra cuenta/);
  // another company: the device already belongs to the first one
  m.sesion = {
    rol: "dueno",
    empresaId: "e0000000-0000-4000-8000-000000000002",
    usuarioId: USR,
    nombre: "Ana",
    empresa: "Empresa Dos",
  };
  assert.equal(m.S.activo(), false);
  assert.match(m.S.texto(), /otra empresa/);
  m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  assert.equal(m.srv.llamadas.length, 0);
  var before = ops(m).length;
  m.D.guardarCliente({ nombre: "No debe encolarse", direccion: "x" });
  assert.equal(ops(m).length, before);
});

check("Triggers: Realtime and reconnection call sync; there is no interval (no polling)", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.llamadas.length = 0;
  m.srv.poner("clientes", "c0000000-0000-4000-8000-000000000003", { version: 1, datos: { nombre: "Por señal" } });
  m.srv.alSenal();
  await reposo(m);
  assert.ok(
    m.D.clientes().some(function (c) {
      return c.nombre === "Por señal";
    }),
    "the Realtime signal triggers the read"
  );
  m.srv.poner("clientes", "c0000000-0000-4000-8000-000000000004", {
    version: 1,
    datos: { nombre: "Por reconexión" },
  });
  m.eventos.online();
  await reposo(m);
  assert.ok(
    m.D.clientes().some(function (c) {
      return c.nombre === "Por reconexión";
    })
  );
  assert.equal(m.intervalos.length, 0, "no setInterval: updates arrive by events");
});

check("Missing session: it neither sends nor refuses the queue; on signing in it keeps the op_id", async function () {
  var m = await start(newWorld());
  m.srv.desconectado = true;
  m.D.guardarCliente({ nombre: "Pendiente", direccion: "Av 1" });
  await asentar(m);
  var id = ops(m)[0].op_id,
    requested = 0,
    auth = null;
  m.LP.login.cliente().auth = {
    getSession: async function () {
      return { data: { session: auth } };
    },
  };
  m.LP.login.reautenticar = function () {
    requested++;
  };
  m.srv.desconectado = false;
  m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  assert(requested > 0);
  assert.equal(m.srv.llamadas.length, 0);
  assert.equal(ops(m)[0].estado, "pendiente");
  assert.equal(ops(m)[0].op_id, id);
  auth = { user: { id: USR } };
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
});

check("42501 without a session and 401 revoked don't turn the change into a final refusal", async function () {
  for (var state of [403, 401]) {
    var m = await start(newWorld()),
      sb = m.LP.login.cliente(),
      rpcOriginal = sb.rpc,
      lost = false,
      requested = 0;
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Sin perder", direccion: "Av 2" });
    await asentar(m);
    m.srv.desconectado = false;
    sb.auth = {
      getSession: async function () {
        return { data: { session: lost ? null : { user: { id: USR } } } };
      },
    };
    m.LP.login.reautenticar = function () {
      requested++;
    };
    sb.rpc = function (fn, args) {
      if (fn === "routero_aplicar")
        return {
          abortSignal: async function () {
            lost = state === 403;
            return { error: { code: "42501", message: "permission denied" }, status: state };
          },
        };
      return rpcOriginal(fn, args);
    };
    await m.S.sincronizar();
    assert(requested > 0);
    assert.equal(ops(m)[0].estado, "pendiente");
  }
});

check("A refused photo doesn't block an independent change and 42501 with a session is a refusal", async function () {
  var m = await start(newWorld());
  m.srv.desconectado = true;
  m.D.guardarCliente({ nombre: "Foto mala", direccion: "Av 3" });
  m.D.guardarCliente({ nombre: "Independiente", direccion: "Av 4" });
  await asentar(m);
  var bad = ops(m)[0].op_id;
  m.LP.fotosStorage = {
    prepararOperacion: async function (c, op) {
      if (op.op_id === bad) {
        var e = new Error("Foto ilegible");
        e.code = "22023";
        throw e;
      }
    },
  };
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m).length, 1);
  assert.equal(ops(m)[0].estado, "rechazada");
  assert(
    Object.values(m.srv.t.clientes).some(function (c) {
      return c.datos.nombre === "Independiente";
    })
  );
  m.LP.fotosStorage.prepararOperacion = async function () {
    var e = new Error("Sin permiso");
    e.code = "42501";
    throw e;
  };
  m.LP.login.cliente().auth = {
    getSession: async function () {
      return { data: { session: { user: { id: USR } } } };
    },
  };
  m.D.guardarCliente({ nombre: "Rechazo real", direccion: "Av 5" });
  await asentar(m);
  assert.equal(
    ops(m).filter(function (o) {
      return o.estado === "rechazada";
    }).length,
    2
  );
});

check("A rejected offline custom field retains its queued payload without automatic retry", async function () {
  var m = await start(newWorld()),
    sb = m.LP.login.cliente(),
    original = sb.rpc;
  m.srv.desconectado = true;
  m.D.guardarCliente({ nombre: "Offline custom field", direccion: "Example", campos: { fnew1: "keep this value" } });
  await asentar(m);
  var operationId = ops(m)[0].op_id;
  var attempts = 0;
  sb.rpc = function (name, args) {
    if (name === "routero_aplicar") {
      attempts++;
      return {
        abortSignal: async function () {
          return { error: { code: "22023", message: "undefined custom-field id" } };
        },
      };
    }
    return original.apply(this, arguments);
  };
  m.srv.desconectado = false;
  await m.S.sincronizar();
  var rejected = ops(m).find(function (op) {
    return op.op_id === operationId;
  });
  assert(rejected);
  assert.equal(rejected.estado, "rechazada");
  assert.equal(rejected.cambios.campos.fnew1, "keep this value");
  assert.equal(
    m.D.cola().ops.find(function (op) {
      return op.op_id === operationId;
    }).cambios.campos.fnew1,
    "keep this value"
  );
  sb.rpc = original;
  await m.S.sincronizar();
  assert.equal(attempts, 1, "definitions unchanged: no automatic retry");
  assert.equal(
    ops(m).find(function (op) {
      return op.op_id === operationId;
    }).estado,
    "rechazada"
  );
  assert.equal(
    ops(m).find(function (op) {
      return op.op_id === operationId;
    }).op_id,
    operationId,
    "same op id, retained"
  );
  assert(
    !Object.values(m.srv.t.clientes).some(function (c) {
      return c.datos.nombre === "Offline custom field";
    })
  );
});

/* Custom-field ordering and recovery (migration 000700 rejects values whose id is not defined for the company). */
function withFieldValidation(m, defs) {
  var sb = m.LP.login.cliente(),
    original = sb.rpc,
    state = { aplicar: 0, orden: [] };
  sb.rpc = function (name, args) {
    if (name === "routero_aplicar" && args.p_cambios && args.p_cambios.campos && !m.srv.desconectado) {
      state.aplicar++;
      var bad = Object.keys(args.p_cambios.campos).filter(function (k) {
        return !defs[k];
      });
      if (bad.length) {
        state.orden.push("rechazo");
        return {
          abortSignal: async function () {
            return { error: { code: "22023", message: "undefined custom-field id for " + args.p_entidad } };
          },
        };
      }
      state.orden.push("valor");
    }
    return original.apply(this, arguments);
  };
  return state;
}
function loginWithCustomization(m, defs, state, pending) {
  var L = m.LP.login;
  L.pendiente = pending;
  L.subidas = 0;
  L.sinRed = false;
  L.personalizacionLista = async function () {
    if (!L.pendiente) return true;
    if (L.sinRed) return false;
    L.subidas++;
    state.orden.push("personalizacion");
    defs.fnew1 = true;
    L.pendiente = false;
    await m.S.definitionsChanged(); // what subirPersonalizacion does when it finishes well
    return true;
  };
}
check(
  "Offline owner defines a field and saves a value: personalization goes up before the value and the op is applied",
  async function () {
    var m = await start(newWorld()),
      defs = {},
      state = withFieldValidation(m, defs);
    loginWithCustomization(m, defs, state, true);
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Offline owner", direccion: "Av 1", campos: { fnew1: "kept" } });
    m.D.guardarCliente({ nombre: "No fields", direccion: "Av 2" });
    await asentar(m);
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.deepEqual(state.orden, ["personalizacion", "valor"], JSON.stringify(state.orden));
    assert.equal(m.LP.login.subidas, 1);
    assert.equal(ops(m).length, 0, "nothing rejected or left in the queue");
    var c = Object.values(m.srv.t.clientes).find(function (x) {
      return x.datos.nombre === "Offline owner";
    });
    assert.deepEqual(c.datos.campos, { fnew1: "kept" });
    assert(
      Object.values(m.srv.t.clientes).some(function (x) {
        return x.datos.nombre === "No fields";
      })
    );
  }
);
check(
  "A failed personalization upload leaves value ops pending (not sent); ops without campos are not delayed; retried next sync",
  async function () {
    var m = await start(newWorld()),
      defs = {},
      state = withFieldValidation(m, defs);
    loginWithCustomization(m, defs, state, true);
    m.LP.login.sinRed = true;
    m.D.guardarCliente({ nombre: "Waits", direccion: "Av 1", campos: { fnew1: "v" } });
    m.D.guardarCliente({ nombre: "Free", direccion: "Av 2" });
    await asentar(m);
    await m.S.sincronizar();
    assert.equal(state.aplicar, 0, "the value op was not sent");
    assert(
      Object.values(m.srv.t.clientes).some(function (x) {
        return x.datos.nombre === "Free";
      }),
      "an op without campos is not delayed"
    );
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].estado, "pendiente");
    m.LP.login.sinRed = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert(
      Object.values(m.srv.t.clientes).some(function (x) {
        return x.datos.nombre === "Waits" && x.datos.campos.fnew1 === "v";
      })
    );
  }
);
check(
  "An op rejected for custom fields is retried (new op id) after the definitions arrive and then applies",
  async function () {
    var m = await start(newWorld()),
      defs = {},
      state = withFieldValidation(m, defs);
    m.D.guardarCliente({ nombre: "Rejected first", direccion: "Av 1", campos: { fnew1: "x" } });
    await asentar(m);
    var id0 = ops(m)[0] && ops(m)[0].op_id;
    await m.S.sincronizar();
    assert.equal(ops(m)[0].estado, "rechazada");
    assert.equal(ops(m)[0].op_id, id0);
    await m.S.sincronizar();
    assert.equal(state.aplicar, 1, "no automatic retry while definitions are unchanged");
    defs.fnew1 = true; // the definitions reach this device (fetch or upload)
    assert.equal(await m.S.definitionsChanged(), 1);
    await reposo(m);
    assert.equal(ops(m).length, 0, "applied and removed from the queue");
    assert.deepEqual(
      Object.values(m.srv.t.clientes).find(function (x) {
        return x.datos.nombre === "Rejected first";
      }).datos.campos,
      { fnew1: "x" }
    );
    assert.equal(state.aplicar, 2);
  }
);
check("Custom-field retries are capped at 3 per op and ignore other rejections", async function () {
  var m = await start(newWorld()),
    defs = {},
    state = withFieldValidation(m, defs);
  m.LP.fotosStorage = {
    prepararOperacion: async function (c, op) {
      if (op.cambios && op.cambios.nombre === "Other rejection") {
        var e = new Error("Foto ilegible");
        e.code = "22023";
        throw e;
      }
    },
  };
  m.D.guardarCliente({ nombre: "Never defined", direccion: "Av 1", campos: { fnew1: "x" } });
  m.D.guardarCliente({ nombre: "Other rejection", direccion: "Av 2" });
  await asentar(m);
  var never = function () {
    return ops(m).find(function (o) {
      return o.cambios.nombre === "Never defined";
    });
  };
  var ids = [never().op_id];
  for (var i = 0; i < 5; i++) {
    await m.S.definitionsChanged();
    await reposo(m);
    if (never().op_id !== ids[ids.length - 1]) ids.push(never().op_id);
  }
  assert.equal(state.aplicar, 4, "1 original + 3 retries");
  assert.equal(ids.length, 4);
  assert.equal(new Set(ids).size, 4, "each retry has a new op id");
  assert.equal(never().estado, "rechazada");
  assert.equal(never().reintentosCampos, 3);
  assert.equal(await m.S.definitionsChanged(), 0);
  var other = ops(m).find(function (o) {
    return o.cambios.nombre === "Other rejection";
  });
  assert.equal(other.estado, "rechazada");
  assert(!other.reintentosCampos, "a non custom-field rejection is never retried");
});
check(
  "Subscription restriction preserves operation ID and pending data, continues reads and retries after reactivation",
  async function () {
    var m = await start(newWorld()),
      sb = m.LP.login.cliente(),
      original = sb.rpc,
      limited = true,
      downloads = 0;
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Keep subscription pending", direccion: "Av pending" });
    await asentar(m);
    var id = ops(m)[0].op_id;
    m.srv.desconectado = false;
    sb.rpc = function (fn, args) {
      if (fn === "routero_cambios_desde") downloads++;
      if (fn === "routero_aplicar" && limited)
        return {
          abortSignal: async function () {
            return { error: { code: "P0402", message: "Subscription is read-only" } };
          },
        };
      return original(fn, args);
    };
    await m.S.sincronizar();
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].op_id, id);
    assert.equal(ops(m)[0].estado, "pendiente");
    assert(
      m.D.clientes().some(function (c) {
        return c.nombre === "Keep subscription pending";
      })
    );
    assert(downloads > 0, "reads continue while writes are restricted");
    limited = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
  }
);

check(
  "Write errors are announced once through LP.ui.avisoServidor (read-only subscription retried every cycle)",
  async function () {
    var m = await start(newWorld()),
      sb = m.LP.login.cliente(),
      original = sb.rpc,
      limited = true,
      notices = [];
    m.LP.ui = {
      avisoServidor: function (e) {
        notices.push({ code: e.code, message: e.message });
      },
    };
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Read only customer", direccion: "Av 1" });
    await asentar(m);
    m.srv.desconectado = false;
    assert.equal(notices.length, 0, "an offline device is not a server rejection: nothing is announced");
    sb.rpc = function (fn, args) {
      if (fn === "routero_aplicar" && limited)
        return {
          abortSignal: async function () {
            return {
              error: {
                code: "P0402",
                message: "Subscription is read-only. View, export and account deletion remain available.",
              },
              status: 500,
            };
          },
        };
      return original(fn, args);
    };
    await m.S.sincronizar();
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(notices.length, 1, "the same failure of the same operation is announced once, not every cycle");
    assert.equal(notices[0].code, "P0402");
    assert.match(notices[0].message, /Subscription is read-only/);
    limited = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(notices.length, 1, "nothing more once the writes go through");
  }
);
check("A definitive server rejection of a write is announced with the server's message", async function () {
  var m = await start(newWorld()),
    notices = [];
  m.srv.sembrar();
  await m.S.sincronizar();
  m.LP.ui = {
    avisoServidor: function (e) {
      notices.push(e.message);
    },
  };
  m.srv.rechazos.aplicar = "customer is locked";
  var c = m.D.cliente(C1);
  c.telefono = "215-555-0001";
  m.D.guardarCliente(c);
  await asentar(m);
  assert.deepEqual(notices, ["customer is locked"]);
});

check(
  "Custom fields: the values (by field id) travel with the customer and the product only when they exist, and the other device receives them",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    // no values: neither the create nor an edit sends "campos" (a company that doesn't use them syncs the same as always)
    var c = m.D.cliente(C1);
    c.telefono = "215-555-0001";
    m.D.guardarCliente(c);
    await asentar(m);
    assert.ok(!("campos" in m.srv.t.clientes[C1].datos), "without values there is no campos key");
    // with values: they travel complete and only when they change
    c = m.D.cliente(C1);
    c.campos = { fabcd1: "May 3", fabcd2: 12.5, fabcd3: true };
    m.D.guardarCliente(c);
    m.srv.desconectado = true;
    await asentar(m);
    eq(ops(m)[0].cambios, { campos: { fabcd1: "May 3", fabcd2: 12.5, fabcd3: true } });
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    eq(m.srv.t.clientes[C1].datos.campos, { fabcd1: "May 3", fabcd2: 12.5, fabcd3: true });
    c = m.D.cliente(C1);
    c.nombre = "Tienda Uno SA";
    m.D.guardarCliente(c);
    m.srv.desconectado = true;
    await asentar(m);
    assert.ok(!("campos" in ops(m)[0].cambios), "an edit of another field doesn't resend the values");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    // deleting every value is synced too ({} because there were some)
    c = m.D.cliente(C1);
    c.campos = {};
    m.D.guardarCliente(c);
    await asentar(m);
    eq(m.srv.t.clientes[C1].datos.campos, {});
    // producto
    var p = m.D.producto(P1);
    p.campos = { fprod1: 30 };
    m.D.guardarProducto(p);
    await asentar(m);
    eq(m.srv.t.productos[P1].datos.campos, { fprod1: 30 });
    // read: another device edited the customer's and the product's values
    var v = m.srv.t.clientes[C1].version,
      vp = m.srv.t.productos[P1].version;
    m.srv.poner("clientes", C1, {
      version: v + 1,
      datos: Object.assign({}, m.srv.t.clientes[C1].datos, { campos: { fabcd1: "Jun 9" } }),
    });
    m.srv.poner("productos", P1, {
      version: vp + 1,
      datos: Object.assign({}, m.srv.t.productos[P1].datos, { campos: { fprod1: 45 } }),
    });
    await m.S.sincronizar();
    await reposo(m);
    eq(m.D.cliente(C1).campos, { fabcd1: "Jun 9" });
    eq(m.D.producto(P1).campos, { fprod1: 45 });
    assert.equal(ops(m).length, 0, "recibir valores no genera operaciones de vuelta");
  }
);

/* ---------------- Price alert: presentation without a list price and without a special price (20261126000200) ---------------- */
var V3 = "d0000000-0000-4000-8000-000000000003",
  DESP = "a0000000-0000-4000-8000-0000000000d2";
/** Server with a presentation WITHOUT a list price (V3) and a dispatch device (without venta:cambiar_precio) with the real POS loaded. */
async function worldWithoutList(opts) {
  opts = opts || {};
  var srv = createServer();
  srv.sembrar();
  srv.servidorViejo = !!opts.servidorViejo;
  srv.poner("variantes", V3, {
    version: 1,
    producto_id: P1,
    precio_centavos: null,
    datos: { tamano: "12 oz", sabor: "Sin precio", unidades: 24, sku: "CC12S" },
  });
  var m = await start(
    newWorld({
      srv: srv,
      sesion: { rol: "despacho", empresaId: COMPANY, usuarioId: DESP, nombre: "Desp", correo: "d@x.com", empresa: "E" },
    })
  );
  await m.S.sincronizar();
  await reposo(m);
  var can = { "venta:cambiar_precio": !!opts.conPermiso };
  m.LP.permisos = {
    puede: function (k) {
      return !!can[k];
    },
  };
  m.puede = can;
  m.LP.ui = { IC: {} };
  m.LP.pantallas = {};
  require("vm").runInContext(
    require("fs").readFileSync(require("path").join(__dirname, "..", "public/js/21-pos.js"), "utf8"),
    m.ctx,
    { filename: "public/js/21-pos.js" }
  );
  return m;
}
function posLine(m, vid, price, boxes) {
  var x = m.D.variante(vid);
  return {
    productoId: x.producto.id,
    varianteId: vid,
    descripcion: m.D.descripcion(x.producto, x.variante),
    cajas: boxes || 1,
    precio: price,
    manual: true,
  };
}
/** What the POS does on confirming: stamps the origin of the lines whose price the seller sets and records the sale. */
function confirmarComoPos(m, lines, customerId) {
  var b = {
    clienteId: customerId || C1,
    tipo: "venta",
    lineas: JSON.parse(JSON.stringify(lines)),
    entrega: { fecha: "2026-11-19", camionId: "" },
  };
  b.lineas.forEach(function (l) {
    if (m.LP.pos.ownPrice(b.clienteId, l.varianteId)) l.origenPrecio = "sin_lista";
    else delete l.origenPrecio;
  });
  return m.D.registrarVenta(b, null);
}

check(
  "POS: without venta:cambiar_precio only the price of a presentation without a list or special price is typed; missing or 0 blocks; the notice names the line",
  async function () {
    var m = await worldWithoutList(),
      POS = m.LP.pos;
    assert.equal(m.D.withoutListPrice(C1, V3), true);
    assert.equal(m.D.withoutListPrice(C1, V1), false);
    assert.equal(POS.ownPrice(C1, V3), true, "no list, no special, no permission: whoever sells types it");
    assert.equal(POS.ownPrice(C1, V1), false, "with a list price it isn't typed");
    m.puede["venta:cambiar_precio"] = true;
    assert.equal(
      POS.ownPrice(C1, V3),
      false,
      "with the permission it isn't an 'own price': they could already change any price"
    );
    m.puede["venta:cambiar_precio"] = false;
    var cl = m.D.cliente(C1);
    cl.preciosEspeciales = {};
    cl.preciosEspeciales[V3] = 500;
    m.D.guardarCliente(cl);
    assert.equal(m.D.withoutListPrice(C1, V3), false);
    assert.equal(POS.ownPrice(C1, V3), false, "with this customer's special price the special one rules");
    delete cl.preciosEspeciales[V3];
    m.D.guardarCliente(cl);
    // draft review: an empty or 0 price blocks (faltan), the line is at the seller's own price, the notice names it
    var empty = posLine(m, V3, 0),
      con = posLine(m, V3, 777),
      list = posLine(m, V1, 1000);
    var r = POS.reviewPrices({ clienteId: C1, lineas: [empty, list] });
    assert.equal(r.faltan.length, 1);
    assert.equal(r.faltan[0], empty);
    assert.equal(r.propias.length, 1);
    r = POS.reviewPrices({ clienteId: C1, lineas: [con, list] });
    assert.equal(r.faltan.length, 0);
    assert.equal(r.propias.length, 1);
    assert.equal(r.propias[0], con);
    var notice = POS.ownPriceNotice(r.propias);
    assert.match(notice, /sin precio de lista/);
    assert.match(notice, /el dueño podrá verlo/);
    assert.ok(notice.indexOf(con.descripcion) >= 0, notice);
    m.LP.i18n.cambiar("en");
    notice = POS.ownPriceNotice(r.propias);
    assert.match(notice, /no list price/);
    assert.match(notice, /the owner will be able to see it/);
    assert.ok(notice.indexOf(con.descripcion) >= 0, notice);
    m.LP.i18n.cambiar("es");
    assert.equal(
      POS.ownPriceNotice(POS.reviewPrices({ clienteId: C1, lineas: [list] }).propias),
      "",
      "without own-price lines there is no notice"
    );
  }
);

check(
  "Price origin: the alert is already on the sale before the server answers (offline) and matches what the server recorded",
  async function () {
    var m = await worldWithoutList();
    m.srv.desconectado = true;
    var r = confirmarComoPos(m, [posLine(m, V3, 777, 2), posLine(m, V1, 1000, 1)]);
    var v = r.venta;
    assert.equal(v.total, 2554);
    assert.equal(v.precioSinLista, true, "alerta local");
    assert.equal(v.lineas[0].origenPrecio, "sin_lista");
    assert.equal(v.lineas[1].origenPrecio, undefined, "the line at list price is not marked");
    await asentar(m);
    assert.equal(ops(m).length, 1, "encolada, sin perder nada");
    assert.equal(ops(m)[0].estado, "pendiente");
    assert.equal(m.D.venta(v.id).precioSinLista, true);
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var onServer = Object.keys(m.srv.t.lineas_venta).map(function (k) {
      return m.srv.t.lineas_venta[k];
    });
    assert.equal(
      onServer.filter(function (l) {
        return l.datos.origen_precio === "sin_lista" && l.precio_centavos === 777;
      }).length,
      1
    );
    assert.equal(
      onServer.filter(function (l) {
        return l.datos.origen_precio === "lista";
      }).length,
      1
    );
    var vl = m.D.venta(v.id);
    assert.equal(vl.precioSinLista, true);
    assert.equal(vl.lineas[0].origenPrecio, "sin_lista");
    assert.equal(vl.lineas[1].origenPrecio, "lista");
    assert.equal(vl.ticketProvisional, undefined);
    assert.equal(vl.ticket, 1);
    // the request never carries the origin: the server decides it
    var sent = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_venta_confirmar";
    })[0].args.p_venta;
    assert.ok(
      sent.lineas.every(function (l) {
        return !("origen_precio" in l) && !("origen_precio" in (l.datos || {}));
      })
    );
  }
);

check(
  "Price origin: if the server recorded something else (the presentation already has a list price), the server rules",
  async function () {
    var m = await worldWithoutList();
    m.srv.desconectado = true;
    var v = confirmarComoPos(m, [posLine(m, V3, 777)]).venta;
    assert.equal(v.precioSinLista, true);
    m.srv.poner("variantes", V3, { precio_centavos: 777 }); // the owner set a list price (the same one) while there was no connection
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var vl = m.D.venta(v.id);
    assert.equal(vl.precioSinLista, false, "the server no longer marks it");
    assert.equal(vl.lineas[0].origenPrecio, "lista");
  }
);

check(
  "Another device (the owner) receives the marked sale and the line with its origin through the normal read",
  async function () {
    var m = await worldWithoutList();
    confirmarComoPos(m, [posLine(m, V3, 777)]);
    await asentar(m);
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var d = await start(newWorld({ srv: m.srv }));
    await d.S.sincronizar();
    await reposo(d); // owner
    var vd = d.D.ventas().filter(function (x) {
      return x.tipo === "venta";
    })[0];
    assert.ok(vd, "the owner receives the sale");
    assert.equal(vd.precioSinLista, true);
    assert.equal(vd.lineas.length, 1);
    assert.equal(vd.lineas[0].origenPrecio, "sin_lista");
    assert.equal(vd.lineas[0].especial, false);
  }
);

check(
  "A server from BEFORE the migration: refuses that sale with 42501; it goes out the refused path with the usual message and nothing is lost",
  async function () {
    var m = await worldWithoutList({ servidorViejo: true });
    var before = m.D.ventas().length;
    var r = confirmarComoPos(m, [posLine(m, V3, 777, 2)]);
    m.LP.login.cliente().auth = {
      getSession: async function () {
        return { data: { session: { user: { id: DESP } } } };
      },
    }; // current session: the 42501 is a real rejection
    await asentar(m);
    await reposo(m);
    assert.equal(ops(m).length, 1, "the operation stays in the queue");
    assert.equal(ops(m)[0].estado, "rechazada");
    assert.equal(ops(m)[0].error, "sin permiso para cambiar precio");
    assert.match(m.S.texto(), /1 rechazo por revisar/);
    assert.equal(
      m.srv.llamadas.filter(function (l) {
        return l.nombre === "routero_venta_confirmar";
      }).length,
      1,
      "no se reintenta solo"
    );
    assert.equal(Object.keys(m.srv.t.ventas).length, 0, "the old server saved nothing");
    var vl = m.D.venta(r.venta.id);
    assert.ok(vl, "la venta local sigue");
    assert.equal(m.D.ventas().length, before + 1);
    assert.equal(vl.total, 1554);
    assert.equal(vl.lineas.length, 1);
    assert.equal(vl.lineas[0].precio, 777);
    assert.equal(vl.ticketProvisional, true);
    assert.equal(vl.precioSinLista, true, "the local alert stays: nothing was confirmed");
    eq(
      ops(m)[0].cambios.lineas.map(function (l) {
        return l.precio_centavos;
      }),
      [777],
      "the content stays complete to review or redo it"
    );
  }
);

check(
  "The same sale by someone who DOES have the permission (the owner in this simulator): origin 'manual', no alert",
  async function () {
    var srv = createServer();
    srv.sembrar();
    srv.poner("variantes", V3, {
      version: 1,
      producto_id: P1,
      precio_centavos: null,
      datos: { tamano: "12 oz", sabor: "Sin precio", unidades: 24, sku: "CC12S" },
    });
    var d = await start(newWorld({ srv: srv }));
    await d.S.sincronizar();
    await reposo(d);
    var x = d.D.variante(V3);
    d.D.registrarVenta(
      {
        clienteId: C1,
        tipo: "venta",
        lineas: [{ productoId: x.producto.id, varianteId: V3, descripcion: "x", cajas: 1, precio: 888, manual: true }],
        entrega: { fecha: "2026-11-19", camionId: "" },
      },
      null
    );
    await asentar(d);
    await reposo(d);
    var vd = d.D.ventas().filter(function (v) {
      return v.tipo === "venta";
    })[0];
    assert.equal(vd.precioSinLista, false);
    assert.equal(vd.lineas[0].origenPrecio, "manual");
  }
);

check(
  "Inventory movements before their presentation (it was edited later): they wait, are applied once, and those of a presentation that never arrives stay held",
  async function () {
    var srv = createServer();
    srv.sembrar();
    var V9 = "d0000000-0000-4000-8000-000000000009",
      VX = "d0000000-0000-4000-8000-0000000000ff";
    srv.poner("variantes", V9, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "20 oz", sabor: "Lima", unidades: 12, precio: 900, sku: "CC20" },
    });
    srv.poner("movimientos", "m9-a", {
      version: 1,
      datos: {},
      variante_id: V9,
      unidades: 50,
      tipo: "entrada",
      creado_en: "2026-11-17T10:00:00Z",
    });
    srv.poner("movimientos", "m9-b", {
      version: 1,
      datos: {},
      variante_id: V9,
      unidades: -8,
      tipo: "ajuste",
      creado_en: "2026-11-17T11:00:00Z",
    });
    srv.poner("variantes", V9, {
      version: 2,
      datos: { tamano: "20 oz", sabor: "Lima", unidades: 12, precio: 950, sku: "CC20" },
    }); // edited AFTER its movements
    srv.poner("movimientos", "mx-a", {
      version: 1,
      datos: {},
      variante_id: VX,
      unidades: 7,
      tipo: "entrada",
      creado_en: "2026-11-17T12:00:00Z",
    }); // its presentation never arrives
    for (var page of [1, 2, 100]) {
      var m = await start(newWorld({ srv: srv, pagina: page, sinCompacto: true }));
      await reposo(m);
      assert.equal(m.D.variante(V9).variante.existencias, 42, "pagina " + page + ": 50 - 8, nada se pierde");
      assert.equal(m.D.variante(V1).variante.existencias, 100);
      assert.equal(
        m.D.movimientos().filter(function (x) {
          return x.varianteId === V9;
        }).length,
        2
      );
      var h = m.D.cola().huerfanas.movimientos || {};
      assert.ok(!h[V9], "what was held for V9 was released");
      assert.equal(h[VX].length, 1, "the presentation that doesn't arrive leaves its movement held");
      assert.equal(m.D.cola().huerfanas.movimientos[VX].length, 1, "the hold is saved to disk with the cursor");
      await m.S.sincronizar();
      await m.S.sincronizar();
      assert.equal(m.D.variante(V9).variante.existencias, 42, "reading again doesn't count them again");
      assert.equal(
        m.D.movimientos().filter(function (x) {
          return x.varianteId === V9;
        }).length,
        2
      );
    }
    // the presentation arrives later: the held movement is applied only once
    srv.poner("variantes", VX, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "8 oz", sabor: "Uva", unidades: 6, precio: 500, sku: "CC8" },
    });
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(m.D.variante(VX).variante.existencias, 7);
    assert.ok(!(m.D.cola().huerfanas.movimientos || {})[VX]);
    assert.equal(
      m.D.movimientos().filter(function (x) {
        return x.varianteId === VX;
      }).length,
      1
    );
  }
);

check(
  "Bug #31: the server definitively refuses removing a customer or editing a product: the device goes back to the server's version (not if only the network fails)",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    // offline: the edit stays applied and queued (nothing is reverted)
    m.srv.desconectado = true;
    var p0 = m.LP.util.clonar(m.D.producto(P1));
    p0.nombre = "Solo local";
    m.D.guardarProducto(p0);
    await asentar(m);
    assert.equal(m.D.producto(P1).nombre, "Solo local");
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].estado, "pendiente");
    m.srv.desconectado = false;
    m.srv.rechazos.aplicar = "permission denied";
    await asentar(m);
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(ops(m)[0].estado, "rechazada");
    assert.equal(m.D.producto(P1).nombre, "Coca-Cola", "the product goes back to the server's name");
    // remove a customer
    m.D.borrarCliente(C1);
    await asentar(m);
    var rejected = ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    })[0];
    assert.ok(rejected, "the removal was queued");
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(rejected.estado, "rechazada");
    var c = m.D.cliente(C1);
    assert.ok(
      c && c.estadoCliente !== "Inactivo" && c.nombre === "Tienda Uno",
      "el cliente sigue, como en el servidor: " + JSON.stringify(c)
    );
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[COMPANY + "|" + USR], "the re-read mark was consumed");
    // the server's version already wins: a later change from another device arrives without being kept "aside"
    m.srv.rechazos.aplicar = null;
    m.srv.poner("productos", P1, { version: 2, datos: { nombre: "Coca-Cola Zero", activo: true } });
    await m.S.sincronizar();
    assert.equal(m.D.producto(P1).nombre, "Coca-Cola Zero");
    assert.equal(
      m.D.movimientos().filter(function (x) {
        return x.varianteId === V1;
      }).length,
      1,
      "re-reading the rows doesn't count the stock twice"
    );
    assert.equal(m.D.variante(V1).variante.existencias, 100);
  }
);

check(
  "Audit B: a refused operation on one customer re-reads only that customer (one routero_filas call with its id, no read from revision 0)",
  async function () {
    var m = await start(newWorld()),
      key = COMPANY + "|" + USR,
      C2 = "c0000000-0000-4000-8000-000000000002";
    m.srv.sembrar();
    m.srv.poner("clientes", C2, { version: 1, datos: { nombre: "Tienda Dos" } });
    await m.S.sincronizar();
    await reposo(m);
    var cursor = m.D.cola().cursores[key];
    assert.ok(cursor > 0);
    var brand = m.srv.llamadas.length;
    m.srv.rechazos.aplicar = "permission denied";
    var c = m.LP.util.clonar(m.D.cliente(C1));
    c.nombre = "Cambio rechazado";
    m.D.guardarCliente(c);
    await asentar(m);
    await m.S.sincronizar();
    await reposo(m);
    var since = m.srv.llamadas.slice(brand);
    var rows = since.filter(function (l) {
      return l.nombre === "routero_filas";
    });
    assert.equal(rows.length, 1, "one targeted read");
    eq(
      { e: rows[0].args.p_entidad, ids: rows[0].args.p_ids, rev: rows[0].args.p_revision },
      { e: "clientes", ids: [C1], rev: 0 }
    );
    assert.ok(
      since.every(function (l) {
        return l.nombre !== "routero_cambios_desde" || l.args.p_revision > 0;
      }),
      "no read of the whole company from revision 0"
    );
    assert.equal(m.D.cliente(C1).nombre, "Tienda Uno", "the customer is back to the server's row");
    assert.equal(m.D.cola().cursores[key] >= cursor, true, "the cursor was not reset");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[key], "the entry was consumed by the read");
    // a failed targeted read keeps the entry for the next cycle
    var orig = m.srv.cliente,
      fails = true;
    m.LP.login.cliente = function () {
      var cl = orig(m.sesion),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n === "routero_filas" && fails)
          return {
            abortSignal: async function () {
              return { error: { message: "TypeError: Failed to fetch", code: "" } };
            },
          };
        return rpc(n, a);
      };
      return cl;
    };
    m.srv.rechazos.aplicar = "permission denied";
    var c2 = m.LP.util.clonar(m.D.cliente(C2));
    c2.nombre = "Otro rechazado";
    m.D.guardarCliente(c2);
    await m.S.sincronizar();
    assert.ok(m.D.cola().releer && m.D.cola().releer[key].length === 1, "kept until the read works");
    fails = false;
    await m.S.sincronizar();
    assert.equal(m.D.cliente(C2).nombre, "Tienda Dos");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[key]);
  }
);

check(
  "Audit B: a refused product deletion brings back the product and its variants by id (no full read)",
  async function () {
    var m = await start(newWorld()),
      key = COMPANY + "|" + USR;
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var brand = m.srv.llamadas.length;
    m.srv.rechazos.borrar = true;
    var H = m.srv;
    var orig = H.cliente;
    m.LP.login.cliente = function () {
      var cl = orig(m.sesion),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n === "routero_producto_borrar")
          return {
            abortSignal: async function () {
              return { error: { message: "has sales", code: "22023" } };
            },
          };
        return rpc(n, a);
      };
      return cl;
    };
    m.D.borrarProducto(P1);
    await asentar(m);
    await m.S.sincronizar();
    await reposo(m);
    var since = m.srv.llamadas.slice(brand);
    var rows = since.filter(function (l) {
      return l.nombre === "routero_filas";
    });
    assert.equal(rows.length, 1);
    eq({ e: rows[0].args.p_entidad, ids: rows[0].args.p_ids }, { e: "productos", ids: [P1] });
    assert.ok(m.D.producto(P1), "the product is back");
    assert.equal(m.D.producto(P1).variantes.length, 2, "with its variants");
    assert.ok(
      m.D.movimientos().some(function (x) {
        return x.varianteId === V1;
      }),
      "and the movements of its variants (the stock)"
    );
    assert.equal(m.D.variante(V1).variante.existencias, 100, "stock as the server has it");
    assert.ok(
      since.every(function (l) {
        return l.nombre !== "routero_cambios_desde" || l.args.p_revision > 0;
      })
    );
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[key]);
  }
);

check(
  "Audit A2: the plan travels in the read: opening the company asks routero_acceso_plan once, a cycle never does; a refused write (P0402) asks it",
  async function () {
    var m = newWorld(),
      raw = m.LP.login.cliente;
    // 18-suscripciones awaits c.rpc(...) directly (the real client's builder is thenable): the fake builder gets a then
    m.LP.login.cliente = function () {
      var cl = raw(),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        var b = rpc(n, a);
        b.then = function (ok, ko) {
          return b.abortSignal().then(ok, ko);
        };
        return b;
      };
      return cl;
    };
    m.LP.pantallas = {};
    m.cargar("public/js/18-subscriptions.js");
    await start(m);
    var calls = function () {
      return m.srv.llamadas.filter(function (l) {
        return l.nombre === "routero_acceso_plan";
      }).length;
    };
    assert.equal(calls(), 1, "opening the company");
    m.srv.sembrar();
    await m.S.sincronizar();
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(calls(), 1, "three cycles: no routero_acceso_plan call");
    assert.equal(m.LP.suscripciones.soloLectura(), false);
    m.srv.plan = { solo_lectura: true, estado: "vencida" };
    m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Tienda Uno" } });
    await m.S.sincronizar();
    assert.equal(m.LP.suscripciones.soloLectura(), true, "applied from the read");
    assert.equal(m.LP.suscripciones.actual().estado, "vencida");
    assert.equal(calls(), 1, "still no call");
    m.srv.plan = { solo_lectura: false, estado: "activa" };
    m.srv.poner("clientes", C1, { version: 5, datos: { nombre: "Tienda Uno" } });
    await m.S.sincronizar();
    assert.equal(m.LP.suscripciones.soloLectura(), false, "lifted by the next read");
    assert.equal(calls(), 1);
    // a refused write with P0402 does ask (the cycle did not read the plan for it)
    m.srv.rechazos.aplicar = "Subscription is read-only";
    m.srv.rechazos.codigoAplicar = "P0402";
    m.D.guardarCliente({ nombre: "Pendiente P0402", direccion: "Av 1" });
    await asentar(m);
    var attempts = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_aplicar";
    }).length;
    assert.ok(attempts >= 1);
    assert.equal(calls(), 1 + attempts, "P0402: one routero_acceso_plan call per refused attempt, none per cycle");
  }
);

check(
  "Audit E: every read hands the sync client's personalizacion_version to the login (the decision to refetch lives there); the sync client never fetches it itself",
  async function () {
    var m = newWorld(),
      views = [];
    m.LP.login.personalizacionLeida = function (v) {
      views.push(v);
      return Promise.resolve();
    };
    await start(m);
    m.srv.personalizacionVersion = 5;
    m.srv.sembrar();
    await m.S.sincronizar();
    assert.equal(views[views.length - 1], 5);
    assert.ok(
      m.srv.llamadas.every(function (l) {
        return l.nombre !== "routero_personalizacion";
      })
    );
  }
);

check(
  "Review: a targeted re-read that hits the page cap with more rows still to read keeps its entry for the next cycle",
  async function () {
    var m = await start(newWorld()),
      key = COMPANY + "|" + USR;
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var orig = m.srv.cliente,
      endless = true,
      rowCalls = 0;
    m.LP.login.cliente = function () {
      var cl = orig(m.sesion),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n === "routero_filas" && endless) {
          rowCalls++;
          return {
            abortSignal: async function () {
              // always one more page: the revision keeps growing and hay_mas stays true
              return { data: { estado: "ok", revision: rowCalls, hay_mas: true, cambios: [] } };
            },
          };
        }
        return rpc(n, a);
      };
      return cl;
    };
    m.srv.rechazos.aplicar = "permission denied";
    var c = m.LP.util.clonar(m.D.cliente(C1));
    c.nombre = "Cambio rechazado";
    m.D.guardarCliente(c);
    await asentar(m);
    await m.S.sincronizar();
    assert.ok(rowCalls >= 200, "the read ran up to the page cap: " + rowCalls);
    assert.ok(
      m.D.cola().releer && m.D.cola().releer[key] && m.D.cola().releer[key].length === 1,
      "the entry stays: the read did not finish"
    );
    // the server answers normally again: the next cycle finishes the read and consumes the entry
    endless = false;
    m.srv.rechazos.aplicar = null;
    await m.S.sincronizar();
    assert.equal(m.D.cliente(C1).nombre, "Tienda Uno", "the rows are back as the server has them");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[key], "consumed once the read completed");
  }
);

check(
  "Review: the plan a read brings belongs to the company that read was made for; a read in flight when the session switches is ignored",
  async function () {
    var m = newWorld(),
      raw = m.LP.login.cliente;
    m.LP.login.cliente = function () {
      var cl = raw(),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        var b = rpc(n, a);
        b.then = function (ok, ko) {
          return b.abortSignal().then(ok, ko);
        };
        return b;
      };
      return cl;
    };
    m.LP.pantallas = {};
    m.cargar("public/js/18-subscriptions.js");
    await start(m);
    m.srv.sembrar();
    var expired = { solo_lectura: true, estado: "vencida" };
    // direct: a plan for another company / person is not this session's
    m.LP.suscripciones.recibir(expired, "e0000000-0000-4000-8000-000000000002", USR);
    assert.equal(m.LP.suscripciones.soloLectura(), false, "another company's plan is ignored");
    m.LP.suscripciones.recibir(expired, COMPANY, "a0000000-0000-4000-8000-0000000000ff");
    assert.equal(m.LP.suscripciones.soloLectura(), false, "another person's plan is ignored");
    m.LP.suscripciones.recibir(expired, COMPANY, USR);
    assert.equal(m.LP.suscripciones.soloLectura(), true, "the session's own plan is applied");
    m.LP.suscripciones.recibir({ solo_lectura: false, estado: "activa" }, COMPANY, USR);
    assert.equal(m.LP.suscripciones.soloLectura(), false);
    // through the real read: the answer arrives after the session moved to company B
    var opens,
      orig = m.LP.login.cliente;
    var gate = new Promise(function (ok) {
      opens = ok;
    });
    m.LP.login.cliente = function () {
      var cl = orig(),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n !== "routero_cambios_desde") return rpc(n, a);
        var b = rpc(n, a);
        return {
          abortSignal: function (sg) {
            return gate.then(function () {
              return b.abortSignal(sg);
            });
          },
          then: function (ok, ko) {
            return gate
              .then(function () {
                return b.abortSignal();
              })
              .then(ok, ko);
          },
        };
      };
      return cl;
    };
    m.srv.plan = expired;
    m.srv.poner("clientes", C1, { version: 9, datos: { nombre: "Tienda Uno" } });
    var read = m.S.sincronizar();
    await reposo(m);
    m.sesion = {
      rol: "dueno",
      empresaId: "e0000000-0000-4000-8000-000000000002",
      usuarioId: USR,
      nombre: "Ana",
      empresa: "Empresa Dos",
    };
    opens();
    await read.catch(function () {});
    await reposo(m);
    assert.equal(m.LP.suscripciones.actual(), null, "company A's plan was not stored under company B");
    assert.equal(m.LP.suscripciones.soloLectura(), false);
  }
);

check(
  "Review: Realtime (re)connection notifies the screens that listen to the signal and reads; unsubscribing stops it (the real fan-out)",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(typeof m.srv.suscrito, "function", "the client subscribed to the company's channel");
    var a = [],
      b = [];
    var removeFrom = m.S.alSenal(function (p) {
      a.push(p);
    });
    m.S.alSenal(function () {
      b.push("b");
      throw new Error("a screen's error must not stop the others");
    });
    var c3 = [];
    m.S.alSenal(function (p) {
      c3.push(p);
    });
    m.srv.llamadas.length = 0;
    m.srv.suscrito("CHANNEL_ERROR");
    assert.equal(a.length + b.length + c3.length, 0, "only SUBSCRIBED notifies");
    m.srv.suscrito("SUBSCRIBED");
    assert.deepEqual(
      [a.length, b.length, c3.length],
      [1, 1, 1],
      "SUBSCRIBED reaches every listener, even after one threw"
    );
    await reposo(m);
    assert.ok(
      m.srv.llamadas.some(function (l) {
        return l.nombre === "routero_cambios_desde";
      }),
      "and the client reads"
    );
    // a signal reaches them with its payload
    var load = { new: { empresa_id: COMPANY, revision: 999999 } };
    m.srv.alSenal(load);
    assert.equal(a[a.length - 1], load);
    assert.equal(c3[c3.length - 1], load);
    // after the way out, the listener is not called again by either path
    removeFrom();
    var n = a.length;
    m.srv.alSenal(load);
    m.srv.suscrito("SUBSCRIBED");
    assert.equal(a.length, n, "unsubscribed");
    assert.ok(c3.length >= 3, "the others keep listening");
  }
);

check(
  "Live channel refused: the indicator says so, own work goes on, and it clears when the channel returns",
  async function () {
    var m = await start(newWorld());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var off = m.LP.t("sy.live"),
      synced = m.LP.t("sync.d");
    assert.equal(m.S.texto(), synced);
    ["CHANNEL_ERROR", "TIMED_OUT"].forEach(function (st) {
      m.srv.suscrito(st);
      assert.equal(m.S.texto(), off, st);
    });
    await m.S.sincronizar();
    assert.equal(m.S.texto(), off, "a read of its own doesn't bring the live channel back");
    m.srv.suscrito("SUBSCRIBED");
    await reposo(m);
    assert.equal(m.S.texto(), synced);

    // Closed by the server: the library doesn't rejoin, so the next cycle has to open another channel.
    var old = m.srv.suscrito;
    old("CLOSED");
    assert.equal(m.S.texto(), off);
    await m.S.sincronizar();
    assert.notEqual(m.srv.suscrito, old, "a new channel was opened");
    m.srv.suscrito("SUBSCRIBED");
    await reposo(m);
    old("CLOSED");
    assert.equal(m.S.texto(), synced, "a channel already left behind changes nothing");
  }
);

check("Bug #31: a refused inventory receipt is undone on the device (movement and stock)", async function () {
  var m = await start(newWorld());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.rechazos.inventario = "permission denied";
  m.D.recibirMercancia([{ varianteId: V1, cajas: 5 }], "Entrada");
  await asentar(m);
  await m.S.sincronizar();
  await reposo(m);
  var o = ops(m).filter(function (x) {
    return x.accion === "inventario.registrar";
  })[0];
  assert.ok(o && o.estado === "rechazada");
  assert.equal(m.D.variante(V1).variante.existencias, 100, "the 5 boxes were returned");
  assert.equal(
    m.D.movimientos().filter(function (x) {
      return x.varianteId === V1;
    }).length,
    1
  );
  assert.ok(
    m.D.movimientos().every(function (x) {
      return x.cajas !== 5;
    }),
    "and it was saved to disk"
  );
});

/* ---------------- Sync contract (docs/SYNC_FIELDS_2026-12-03.md): exact key sets and round trips ---------------- */
var CUSTOMER_KEYS = [
  "activo",
  "aviso_chofer",
  "cargo_contacto",
  "chofer_preferido",
  "ciudad",
  "contacto",
  "cp",
  "dias_fijos",
  "direccion",
  "email",
  "estado",
  "estado_cliente",
  "forma_contacto",
  "forma_pago",
  "frecuencia",
  "hora_llamar",
  "hora_recibir",
  "nombre",
  "notas",
  "precios_especiales",
  "telefono",
  "telefono_2",
  "tipo",
  "vendedor",
  "zona",
];
var FULL_CUSTOMER = {
  nombre: "Bodega Completa",
  direccion: "Av 5 #10",
  telefono: "(215) 555-0111",
  telefono2: "(215) 555-0222",
  email: "bodega@example.com",
  contacto: "Ana Gil",
  cargoContacto: "Gerente",
  formaContacto: "WhatsApp",
  horaLlamar: "9 a 11",
  ciudad: "Camden",
  estado: "NJ",
  cp: "08101",
  zona: "Norte",
  tipo: "Restaurante",
  estadoCliente: "En Pausa",
  vendedor: "Rosa",
  diasFijos: [1, 3],
  frecuencia: "Cada dos semanas",
  formaPago: "Crédito",
  horaRecibir: "7 a 9",
  avisoChofer: "Tocar el timbre",
  notas: "Cliente de prueba",
  preciosEspeciales: {},
};
function configCompleta() {
  return {
    empresa: {
      nombre: "No viaja",
      avisoLegal: "Aviso",
      lineaSoda: "Soda tax",
      pie1: "Gracias",
      pie2: "Vuelva",
      telefono: "2155550000",
      email: "e@x.com",
    },
    impresion: {
      copias: 2,
      corte: "full",
      mostrarFirma: false,
      columnas: { 3: 40, 4: 58 },
      puntos: { 3: 560, 4: 800 },
      papel: "4", // per person (LP.prefs): never travels with the company
      metodo: "passprnt", // per person (LP.prefs): never travels with the company
    },
    impuestos: { ivaPct: 6.625, ivaActivo: true, sodaCentavosOz: 1.5, sodaActivo: true, sodaNombre: "Soda" },
    controlarInventario: false,
    vendedores: ["Rosa", "Luis"],
    zonas: ["Norte", "Sur"],
    diasPorZona: { Norte: [1, 3], Sur: [2] },
    diasReparto: [1, 2, 3, 4, 5],
    margenPorCaja: 250,
    pedidoMinimoCajas: 3,
    tiposCliente: ["Restaurante", "Tienda"],
    categorias: ["General", "Bebidas"],
  };
}
var CLAVES_CONFIG_NUEVAS = [
  "categorias",
  "controlar_inventario",
  "dias_por_zona",
  "dias_reparto",
  "empresa",
  "recibo",
  "impuestos",
  "margen_por_caja_centavos",
  "pedido_minimo_cajas",
  "tipos_cliente",
  "vendedores",
  "zonas",
];

check(
  "Contract: a full customer sends exactly the contract keys and reads back equal on another device",
  async function () {
    var srv = createServer();
    var a = await start(newWorld({ srv: srv }));
    await a.S.sincronizar();
    await reposo(a);
    var cli = a.D.guardarCliente(Object.assign({}, FULL_CUSTOMER, { nombre: "  Bodega Completa  " }));
    await asentar(a);
    var data = srv.t.clientes[cli.id].datos;
    eq(Object.keys(data).sort(), CUSTOMER_KEYS);
    assert.equal(data.nombre, "Bodega Completa", "strings are trimmed");
    assert.equal(data.telefono_2, "(215) 555-0222");
    assert.equal(data.estado_cliente, "En Pausa");
    assert.equal(data.activo, true, "activo stays derived: En Pausa is not Inactivo");
    eq(data.dias_fijos, [1, 3]);
    // another device reads the same record back, field by field
    var b = await start(newWorld({ srv: srv }));
    await b.S.sincronizar();
    await reposo(b);
    var readBack = b.D.cliente(cli.id);
    Object.keys(FULL_CUSTOMER).forEach(function (k) {
      eq(readBack[k], k === "nombre" ? "Bodega Completa" : FULL_CUSTOMER[k], k);
    });
    assert.equal(ops(b).length, 0, "reading back creates no operations");
    // estadoCliente survives exactly (Nuevo and En Pausa are not collapsed into activo)
    var x = a.D.cliente(cli.id);
    x.estadoCliente = "Nuevo";
    a.D.guardarCliente(x);
    await asentar(a);
    assert.equal(srv.t.clientes[cli.id].datos.estado_cliente, "Nuevo");
    x = a.D.cliente(cli.id);
    x.estadoCliente = "En Pausa";
    a.D.guardarCliente(x);
    await asentar(a);
    assert.equal(srv.t.clientes[cli.id].datos.estado_cliente, "En Pausa");
    assert.equal(srv.t.clientes[cli.id].datos.activo, true);
    await b.S.sincronizar();
    await reposo(b);
    assert.equal(b.D.cliente(cli.id).estadoCliente, "En Pausa");
    // Inactivo is sent together with the derived activo=false
    x = a.D.cliente(cli.id);
    x.estadoCliente = "Inactivo";
    a.D.guardarCliente(x);
    srv.desconectado = true;
    await asentar(a);
    eq(ops(a)[0].cambios, { estado_cliente: "Inactivo", activo: false });
  }
);

check("Contract: a product sends notas and aplica_soda_tax and reads them back", async function () {
  var srv = createServer();
  var a = await start(newWorld({ srv: srv }));
  srv.sembrar();
  await a.S.sincronizar();
  await reposo(a);
  var p = a.D.producto(P1);
  p.notas = "  Retornable  ";
  p.aplicaSodaTax = true;
  a.D.guardarProducto(p);
  await asentar(a);
  var data = srv.t.productos[P1].datos;
  assert.equal(data.notas, "Retornable");
  assert.strictEqual(data.aplica_soda_tax, true);
  eq(Object.keys(data).sort(), ["activo", "aplica_soda_tax", "nombre", "notas"], "an edit sends only what changed");
  // a new product sends the whole set
  var newOne = a.D.guardarProducto({
    nombre: "Agua",
    categoria: "General",
    notas: "Fría",
    aplicaSodaTax: false,
    variantes: [],
  });
  await asentar(a);
  eq(Object.keys(srv.t.productos[newOne.id].datos).sort(), [
    "activo",
    "aplica_soda_tax",
    "categoria",
    "foto",
    "nombre",
    "notas",
  ]);
  assert.strictEqual(srv.t.productos[newOne.id].datos.aplica_soda_tax, false);
  var b = await start(newWorld({ srv: srv }));
  await b.S.sincronizar();
  await reposo(b);
  assert.equal(b.D.producto(P1).notas, "Retornable");
  assert.strictEqual(b.D.producto(P1).aplicaSodaTax, true);
  assert.equal(ops(b).length, 0);
});

check(
  "Contract: config sends the new top-level keys whole, never numeracion/modoToquePos/vendedorActual, and reads back equal",
  async function () {
    var srv = createServer();
    srv.poner("config", COMPANY, {
      version: 1,
      datos: { zonas: ["Servidor"], impuestos: { iva_pct: 7, iva_activo: true } },
    });
    var a = newWorld({ srv: srv });
    await a.S.iniciar();
    await a.D.iniciar();
    // before the first read of the company nothing travels: the sign-in path saves the brand locally, and the local defaults must
    // not overwrite what the server has
    a.D.guardarConfig(Object.assign(a.D.config(), { zonas: ["Local"] }));
    assert.equal(
      ops(a).filter(function (o) {
        return o.entidad === "config";
      }).length,
      0,
      "no config operation before the first read"
    );
    await a.S.abrir();
    await reposo(a);
    eq(a.D.config().zonas, ["Servidor"], "the server's settings win on first read");
    assert.equal(a.D.config().impuestos.ivaPct, 7);
    var cfg = Object.assign(a.D.config(), configCompleta());
    cfg.numeracion = { proximoTicket: 5000, proximoRecibo: 6000, proximoCliente: 1000, proximaCotizacion: 1 };
    cfg.modoToquePos = "tradicional";
    cfg.vendedorActual = "Rosa";
    a.D.guardarConfig(cfg);
    await asentar(a);
    var data = srv.t.config[COMPANY].datos;
    CLAVES_CONFIG_NUEVAS.forEach(function (k) {
      assert.ok(k in data, "missing " + k);
    });
    [
      "numeracion",
      "modoToquePos",
      "vendedorActual",
      "personalizacionMeta",
      "esquema",
      "marca",
      "camiones",
      "bases",
    ].forEach(function (k) {
      assert.ok(!(k in data), "must not be sent: " + k);
    });
    eq(data.empresa, {
      aviso_legal: "Aviso",
      linea_soda: "Soda tax",
      pie_1: "Gracias",
      pie_2: "Vuelva",
      telefono: "2155550000",
      email: "e@x.com",
    });
    eq(data.recibo, {
      copias: 2,
      corte: "full",
      mostrar_firma: false,
      columnas: { 3: 40, 4: 58 },
      puntos: { 3: 560, 4: 800 },
    });
    assert.ok(
      !("impresion" in data) && !("papel" in data.recibo) && !("metodo" in data.recibo),
      "printing method and paper are per person"
    );
    eq(data.impuestos, {
      iva_pct: 6.625,
      iva_activo: true,
      soda_centavos_oz: 1.5,
      soda_activo: true,
      soda_nombre: "Soda",
    });
    assert.strictEqual(data.controlar_inventario, false);
    assert.strictEqual(data.margen_por_caja_centavos, 250);
    assert.strictEqual(data.pedido_minimo_cajas, 3);
    eq(data.dias_por_zona, { Norte: [1, 3], Sur: [2] });
    eq(data.dias_reparto, [1, 2, 3, 4, 5]);
    // one nested field changes: the whole group travels, nothing else
    cfg = a.D.config();
    cfg.impuestos.ivaPct = 7;
    a.D.guardarConfig(cfg);
    srv.desconectado = true;
    await asentar(a);
    var pending = ops(a).filter(function (o) {
      return o.entidad === "config";
    });
    assert.equal(pending.length, 1);
    eq(Object.keys(pending[0].cambios), ["impuestos"]);
    eq(pending[0].cambios.impuestos.iva_pct, 7);
    assert.equal(Object.keys(pending[0].cambios.impuestos).length, 5, "the group travels whole");
    srv.desconectado = false;
    await a.S.sincronizar();
    await reposo(a);
    // another device: same values, and keys the server did not send stay untouched
    var b = await start(newWorld({ srv: srv }));
    var cb = b.D.config();
    cb.vendedorActual = "Local";
    cb.modoToquePos = "tradicional";
    b.D.guardarConfig(cb);
    await b.S.sincronizar();
    await reposo(b);
    var readBack = b.D.config();
    eq(readBack.impuestos, { ivaPct: 7, ivaActivo: true, sodaCentavosOz: 1.5, sodaActivo: true, sodaNombre: "Soda" });
    assert.equal(readBack.impuestos.ivaPct, 7);
    var expectedPrint = Object.assign({}, configCompleta().impresion);
    delete expectedPrint.papel;
    delete expectedPrint.metodo;
    eq(
      Object.assign({}, readBack.impresion, { papel: undefined, metodo: undefined }),
      Object.assign(expectedPrint, { papel: undefined, metodo: undefined })
    );
    eq(readBack.empresa.avisoLegal, "Aviso");
    eq(readBack.empresa.pie2, "Vuelva");
    var expected = configCompleta();
    ["vendedores", "zonas", "diasPorZona", "diasReparto", "tiposCliente", "categorias"].forEach(function (k) {
      eq(readBack[k], expected[k], k);
    });
    assert.strictEqual(readBack.controlarInventario, false);
    assert.strictEqual(readBack.margenPorCaja, 250);
    assert.strictEqual(readBack.pedidoMinimoCajas, 3);
    assert.equal(readBack.vendedorActual, "Local", "device values are not overwritten");
    assert.equal(readBack.numeracion.proximoTicket > 0, true);
    assert.equal(ops(b).length, 0, "reading back creates no operations");
    // the 6.625 case from the contract
    cfg = a.D.config();
    cfg.impuestos.ivaPct = 6.625;
    a.D.guardarConfig(cfg);
    await asentar(a);
    await b.S.sincronizar();
    await reposo(b);
    assert.strictEqual(b.D.config().impuestos.ivaPct, 6.625);
  }
);

check(
  "Contract: signed-in numbering goes through routero_contadores_iniciar and the local counters follow the server",
  async function () {
    var srv = createServer();
    var a = await start(newWorld({ srv: srv }));
    await a.S.sincronizar();
    await reposo(a);
    var r = await a.LP.syncEntidad.startCounters(5000, 7000);
    var call = srv.llamadas.filter(function (l) {
      return l.nombre === "routero_contadores_iniciar";
    });
    assert.equal(call.length, 1);
    eq(call[0].args, { p_empresa: COMPANY, p_proximo_ticket: 5000, p_proximo_recibo: 7000 });
    assert.equal(r.estado, "aplicada");
    assert.equal(a.D.config().numeracion.proximoTicket, 5000);
    assert.equal(a.D.config().numeracion.proximoRecibo, 7000);
    assert.ok(
      ops(a).every(function (o) {
        return !o.cambios || !("numeracion" in o.cambios);
      }),
      "numbering never travels as a config operation"
    );
    // the server refuses (counter cannot go down): the error reaches the caller and the local counters do not move
    srv.rechazos.contadores = "el contador de ticket no puede bajar de 5001";
    await assert.rejects(a.LP.syncEntidad.startCounters(10, 7000), /no puede bajar/);
    assert.equal(a.D.config().numeracion.proximoTicket, 5000);
  }
);

check(
  "General public (CL-0000) is one customer in Routero for the whole company, from every device",
  async function () {
    var srv = createServer();
    var a = await start(newWorld({ srv: srv }));
    srv.sembrar();
    await a.S.sincronizar();
    await reposo(a);
    saleOf(a, 1, { clienteId: "CL-0000" });
    await asentar(a);
    assert.equal(ops(a).length, 0);
    var publicOnes = Object.keys(srv.t.clientes).filter(function (id) {
      return srv.t.clientes[id].datos && srv.t.clientes[id].datos.nombre === a.D.cliente("CL-0000").nombre;
    });
    assert.equal(publicOnes.length, 1, "the first sale creates it once");

    // a second device that already read it: no new customer
    var b = await start(newWorld({ srv: srv }));
    await b.S.sincronizar();
    await reposo(b);
    assert.ok(b.D.cliente("CL-0000").version >= 1, "the row from Routero is the device's General public");
    assert.ok(
      !b.D.clientes().some(function (c) {
        return c.id === publicOnes[0];
      }),
      "it is not listed a second time"
    );
    saleOf(b, 1, { clienteId: "CL-0000" });
    await asentar(b);
    assert.equal(ops(b).length, 0);

    // a third device that sells before its first read: the create is a no-op, with no conflict and no warning
    var c = await start(newWorld({ srv: srv }));
    srv.desconectado = true;
    saleOf(c, 1, { clienteId: "CL-0000" });
    await reposo(c);
    srv.desconectado = false;
    await c.S.sincronizar();
    await reposo(c);
    assert.equal(ops(c).length, 0, "nothing stuck in conflict");
    assert.doesNotMatch(c.S.texto(), /onflict/);
    assert.equal(
      Object.keys(srv.t.clientes).filter(function (id) {
        return srv.t.clientes[id].datos && srv.t.clientes[id].datos.nombre === a.D.cliente("CL-0000").nombre;
      }).length,
      1,
      "still one General public"
    );
    assert.equal(
      Object.keys(srv.t.ventas).filter(function (id) {
        return srv.t.ventas[id].cliente_id === publicOnes[0];
      }).length,
      3,
      "the three sales point to the same customer"
    );
  }
);

(async function () {
  var ok = 0,
    bad = 0;
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      console.log("✓ " + queue[i][0]);
      ok++;
    } catch (e) {
      console.log(
        "✗ " +
          queue[i][0] +
          "\n   → " +
          (e && e.stack
            ? [e.message.split("\n").slice(0, 6).join(" ")]
                .concat(
                  e.stack
                    .split("\n")
                    .filter(function (l) {
                      return /test_entity_sync\.js|js\/0/.test(l);
                    })
                    .slice(0, 2)
                )
                .join("\n   ")
            : e)
      );
      bad++;
    }
  }
  console.log(ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
