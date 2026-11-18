/* =====================================================================
   pruebas/prueba_sync_entidad.js — Sincronización por entidad del modo Routero (Node puro)
   Uso: node pruebas/prueba_sync_entidad.js
   Carga js/02-util.js, js/00-datos-semilla.js, js/01-almacen.js y js/04-sync-entidad.js (los reales) en un
   contexto aislado con un IndexedDB falso (transacciones atómicas, con fallas inyectables) y un servidor
   Supabase falso que imita las RPC del esquema v2 (idempotencia por op_id, versiones, tickets por empresa,
   cambios_desde con revisiones). La prueba contra PostgreSQL real está en pruebas/prueba_sync_entidad_pg.js.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");

var A = require("./ayuda_sync_entidad.js");
var randomUUID = A.randomUUID, EMP = A.EMP, USR = A.USR, P1 = A.P1, V1 = A.V1, V2 = A.V2, C1 = A.C1, CAM = A.CAM, CHO = A.CHO;
var eq = A.eq, pausa = A.pausa, crearIDB = A.crearIDB, arrancar = A.arrancar, asentar = A.asentar, reposo = A.reposo, ops = A.ops, ventaDe = A.ventaDe;
var cola = [];
function prueba(nombre, fn) { cola.push([nombre, fn]); }
function nuevoMundo(opc) { opc = opc || {}; opc.srv = opc.srv || crearServidor(); return A.nuevoMundo(opc); }

/* ---------------- Servidor falso (misma semántica que el esquema v2) ---------------- */
function crearServidor() {
  var s = { rev: 0, t: {}, bajas: [], ops: {}, ticket: 0, recibo: 0, llamadas: [], desconectado: false, perderRespuesta: 0, tope: 500, rechazos: {} };
  ["clientes", "productos", "variantes", "camiones", "ventas", "lineas_venta", "pagos", "movimientos", "rutas", "paradas", "config"].forEach(function (n) { s.t[n] = {}; });
  function poner(tabla, id, fila) { var viejo = s.t[tabla][id] || {}; s.t[tabla][id] = Object.assign({}, viejo, fila, { id: id, revision: ++s.rev }); return s.t[tabla][id]; }
  s.poner = poner;
  function err(m, c) { return { error: { message: m, code: c || "" } }; }
  function idem(a, solicitud, fn) {
    var sol = JSON.stringify(solicitud), prev = s.ops[a.p_op];
    if (prev) return prev.sol !== sol ? err("id de operacion reutilizado", "22023") : { data: prev.resp };
    var r = fn(); if (r.error) return r;
    s.ops[a.p_op] = { sol: sol, resp: r.data }; return r;
  }
  var H = {
    routero_aplicar: function (a) {
      return idem(a, [a.p_entidad, a.p_id, a.p_version, a.p_cambios], function () {
        var tabla = s.t[a.p_entidad], fila = tabla && tabla[a.p_id];
        if (!tabla) return err("sin permiso", "42501");
        if (a.p_version === 0) { if (fila) return { data: { estado: "conflicto_o_inaccesible" } }; fila = poner(a.p_entidad, a.p_id, { version: 1, datos: a.p_cambios }); }
        else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto_o_inaccesible" } };
          if (a.p_entidad === "paradas") fila = poner("paradas", a.p_id, { version: fila.version + 1, estado: a.p_cambios.estado });
          else fila = poner(a.p_entidad, a.p_id, { version: fila.version + 1, datos: Object.assign({}, fila.datos, a.p_cambios) });
        }
        return { data: { estado: "aplicada", version: fila.version, revision: s.rev } };
      });
    },
    routero_venta_confirmar: function (a) {
      if (s.rechazos.venta) return err(s.rechazos.venta, "22023");
      return idem(a, ["venta", a.p_venta], function () {
        var v = a.p_venta;
        if (!s.t.clientes[v.cliente_id]) return err("cliente invalido", "22023");
        var sub = 0; for (var l of v.lineas) { if (!s.t.variantes[l.variante_id]) return err("variante invalida", "22023"); sub += l.cantidad * l.precio_centavos; }
        var total = sub - (v.descuento_centavos || 0) + (v.cargos_centavos || 0), monto = v.pago ? v.pago.monto_centavos : 0;
        if (monto > total) return err("abono excede el saldo", "22023");
        var ticket = ++s.ticket, recibo = monto ? ++s.recibo : null;
        poner("ventas", v.id, { version: 1, datos: v.datos || {}, cliente_id: v.cliente_id, ticket: ticket, estado: "activa", subtotal_centavos: sub,
          descuento_centavos: v.descuento_centavos || 0, cargos_centavos: v.cargos_centavos || 0, total_centavos: total, pagado_centavos: monto, creada_en: "2026-11-18T10:00:00Z" });
        v.lineas.forEach(function (l) {
          poner("lineas_venta", l.id, { version: 1, datos: l.datos || {}, venta_id: v.id, variante_id: l.variante_id, cantidad: l.cantidad, precio_centavos: l.precio_centavos });
          poner("movimientos", "m-" + l.id, { version: 1, datos: { linea_id: l.id, ticket: ticket }, variante_id: l.variante_id, unidades: -l.cantidad, tipo: "venta", venta_id: v.id, creado_en: "2026-11-18T10:00:00Z" });
        });
        if (v.pago) poner("pagos", v.pago.id, { version: 1, datos: v.pago.datos || {}, venta_id: v.id, monto_centavos: monto, recibo: recibo, estado: "vigente", creado_en: "2026-11-18T10:00:00Z" });
        return { data: { estado: "aplicada", venta_id: v.id, version: 1, revision: s.rev, ticket: ticket, subtotal_centavos: sub, total_centavos: total, pagado_centavos: monto, saldo_centavos: total - monto,
          pago: v.pago ? { id: v.pago.id, recibo: recibo, recibo_texto: "REC-" + String(recibo).padStart(5, "0") } : null } };
      });
    },
    routero_abono_registrar: function (a) {
      return idem(a, ["abono", a.p_abono], function () {
        var b = a.p_abono, v = s.t.ventas[b.venta_id];
        if (!v) return err("venta no encontrada", "22023");
        if (b.monto_centavos > v.total_centavos - v.pagado_centavos) return err("abono excede el saldo", "22023");
        var recibo = ++s.recibo;
        poner("pagos", b.id, { version: 1, datos: b.datos || {}, venta_id: b.venta_id, monto_centavos: b.monto_centavos, recibo: recibo, estado: "vigente", creado_en: "2026-11-18T11:00:00Z" });
        var nv = poner("ventas", b.venta_id, { version: v.version + 1, pagado_centavos: v.pagado_centavos + b.monto_centavos });
        return { data: { estado: "aplicada", pago_id: b.id, venta_id: b.venta_id, version: nv.version, revision: s.rev, recibo: recibo, recibo_texto: "REC-" + String(recibo).padStart(5, "0"),
          pagado_centavos: nv.pagado_centavos, saldo_centavos: nv.total_centavos - nv.pagado_centavos } };
      });
    },
    routero_venta_anular: function (a) {
      return idem(a, ["venta_anular", a.p_venta, a.p_motivo], function () {
        var v = s.t.ventas[a.p_venta];
        if (!v) return err("venta no encontrada", "22023");
        if (v.estado === "anulada") return err("venta ya anulada", "22023");
        Object.keys(s.t.pagos).forEach(function (id) { if (s.t.pagos[id].venta_id === v.id && s.t.pagos[id].estado === "vigente") poner("pagos", id, { estado: "anulado", anulado_en: "2026-11-18T12:00:00Z" }); });
        Object.keys(s.t.movimientos).forEach(function (id) { var m = s.t.movimientos[id]; if (m.venta_id === v.id && m.tipo === "venta") poner("movimientos", "r-" + id, { version: 1, datos: { ticket: v.ticket }, variante_id: m.variante_id, unidades: -m.unidades, tipo: "anulacion", venta_id: v.id, revierte_id: id, creado_en: "2026-11-18T12:00:00Z" }); });
        var nv = poner("ventas", v.id, { version: v.version + 1, estado: "anulada", anulada_en: "2026-11-18T12:00:00Z", motivo_anulacion: a.p_motivo, pagado_centavos: 0 });
        return { data: { estado: "aplicada", venta_id: v.id, version: nv.version, revision: s.rev } };
      });
    },
    routero_ruta_guardar: function (a) {
      return idem(a, ["ruta", a.p_version, a.p_ruta], function () {
        var r = a.p_ruta, fila = s.t.rutas[r.id];
        if (a.p_version === 0 ? !!fila : (!fila || fila.version !== a.p_version)) return { data: { estado: "conflicto" } };
        var ids = r.paradas.map(function (p) { return p.id; });
        Object.keys(s.t.paradas).forEach(function (pid) { var p = s.t.paradas[pid]; if (p.ruta_id === r.id && ids.indexOf(pid) < 0) { delete s.t.paradas[pid]; s.bajas.push({ revision: ++s.rev, entidad: "paradas", id: pid }); } });
        var nv = poner("rutas", r.id, { version: fila ? fila.version + 1 : 1, camion_id: r.camion_id, chofer_id: r.chofer_id, fecha: r.fecha });
        r.paradas.forEach(function (p, i) { var ex = s.t.paradas[p.id]; poner("paradas", p.id, { version: ex ? ex.version + 1 : 1, ruta_id: r.id, venta_id: p.venta_id, orden: i + 1, estado: ex ? ex.estado : "pendiente", datos: {} }); });
        return { data: { estado: "aplicada", ruta_id: r.id, version: nv.version, revision: s.rev } };
      });
    },
    routero_cambios_desde: function (a) {
      if (a.p_revision > s.rev) return { data: { estado: "cursor_invalido", revision: s.rev, hay_mas: false, cambios: [] } };
      var lim = Math.min(a.p_limite, s.tope), todas = [];
      Object.keys(s.t).forEach(function (tabla) { Object.keys(s.t[tabla]).forEach(function (id) { var f = s.t[tabla][id]; if (f.revision > a.p_revision) todas.push({ entidad: tabla, id: id, revision: f.revision, baja: false, fila: JSON.parse(JSON.stringify(f)) }); }); });
      s.bajas.forEach(function (b) { if (b.revision > a.p_revision) todas.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null }); });
      todas.sort(function (x, y) { return x.revision - y.revision; });
      var hay = todas.length > lim, pag = todas.slice(0, lim);
      return { data: { estado: "ok", revision: hay ? pag[pag.length - 1].revision : s.rev, hay_mas: hay, cambios: pag } };
    }
  };
  s.cliente = function () {
    return { rpc: function (nombre, args) { return { abortSignal: async function () {
      s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
      if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
      var r = H[nombre](JSON.parse(JSON.stringify(args)));
      if (s.perderRespuesta > 0 && nombre !== "routero_cambios_desde") { s.perderRespuesta--; return { error: { message: "AbortError: The operation was aborted due to timeout", code: "" } }; }
      return r;
    } }; },
    channel: function (n) { var ch = { on: function (t, f, cb) { s.alSenal = cb; return ch; }, subscribe: function (cb) { s.suscrito = cb; return ch; } }; return ch; } };
  };
  /** Catálogo y cliente que existen en el servidor (los crea el administrador). */
  s.sembrar = function () {
    poner("productos", P1, { version: 1, datos: { nombre: "Coca-Cola", activo: true } });
    poner("variantes", V1, { version: 1, producto_id: P1, datos: { tamano: "12 oz", sabor: "Original", unidades: 24, precio: 1000, sku: "CC12" } });
    poner("variantes", V2, { version: 1, producto_id: P1, datos: { tamano: "12 oz", sabor: "Cherry", unidades: 24, precio: 1200, sku: "CC12C" } });
    poner("clientes", C1, { version: 3, datos: { nombre: "Tienda Uno", direccion: "Calle 1", telefono: "2155550100" } });
    poner("camiones", CAM, { version: 1, datos: { nombre: "Camión 1", capacidad: 400, chofer_id: CHO } });
    poner("movimientos", "m-entrada", { version: 1, datos: {}, variante_id: V1, unidades: 100, tipo: "entrada", creado_en: "2026-11-17T10:00:00Z" });
  };
  return s;
}

/* ---------------- Pruebas ---------------- */
prueba("La operación se guarda en la MISMA transacción que la mutación y una falla no deja nada a medias", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.desconectado = true;
  var antes = m.idb.transacciones.length;
  var r = ventaDe(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
  await m.D.guardarAhora();
  var nuevas = m.idb.transacciones.slice(antes);
  assert.ok(nuevas.some(function (t) { return t.indexOf("ventas") >= 0 && t.indexOf("cola") >= 0 && t.indexOf("pagos") >= 0 && t.indexOf("movimientos") >= 0; }), "ventas, pagos, movimientos y cola deben ir en una sola transacción: " + JSON.stringify(nuevas));
  var enDisco = m.idb.kv.get("cola").ops;
  assert.equal(enDisco.length, 1); assert.equal(enDisco[0].id, r.venta.id); assert.equal(enDisco[0].accion, "venta.confirmar");
  assert.ok(m.idb.kv.get("ventas").some(function (v) { return v.id === r.venta.id; }));
  // falla de escritura: ni la venta ni la operación llegan al disco, y no se envía nada
  m.idb.fallar = 1;
  var r2 = ventaDe(m, 1);
  await m.D.guardarAhora();
  assert.equal(m.D.estado(), "error");
  assert.ok(!m.idb.kv.get("ventas").some(function (v) { return v.id === r2.venta.id; }), "la venta no debe estar a medias en el disco");
  assert.ok(!m.idb.kv.get("cola").ops.some(function (o) { return o.id === r2.venta.id; }), "la operación tampoco");
  m.srv.desconectado = false;
  var n = m.srv.llamadas.length;
  m.idb.fallar = 1000;
  await m.S.sincronizar();
  assert.equal(m.srv.llamadas.slice(n).filter(function (l) { return l.nombre === "routero_venta_confirmar"; }).length, 0, "con la cola sin guardar no se envía nada");
  m.idb.fallar = 0;
});

prueba("Sin conexión se encola y al volver se envía en orden; ticket y recibo del servidor reemplazan a los provisionales", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.desconectado = true;
  var cli = m.D.guardarCliente({ nombre: "Bodega Nueva", direccion: "Av 5", telefono: "215-555-0111", ciudad: "", estado: "", cp: "", zona: "" });
  assert.match(cli.id, /^[0-9a-f-]{36}$/, "cliente nuevo con UUID");
  var r = ventaDe(m, 2, { clienteId: cli.id, pago: { metodo: "Efectivo", recibido: 1000 } });
  assert.match(r.venta.id, /^[0-9a-f-]{36}$/);
  assert.ok(r.venta.ticketProvisional && r.pago.reciboProvisional);
  var prov = r.venta.ticket;
  var abono = m.D.registrarPago({ clienteId: cli.id, monto: 500, metodo: "Efectivo" });
  await asentar(m);
  eq(ops(m).map(function (o) { return o.accion; }), ["aplicar", "venta.confirmar", "abono.registrar"]);
  assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id, "la venta espera al alta del cliente");
  assert.equal(ops(m)[2].depende_de[0], ops(m)[1].op_id, "el abono espera a su venta");
  assert.match(m.S.texto(), /pendientes: 3/);
  var n = m.srv.llamadas.length;
  await m.S.sincronizar();                                   // sigue sin red: no pasa nada, no se pierde nada
  assert.equal(ops(m).length, 3); assert.match(m.S.texto(), /Sin sincronizar/);
  m.srv.desconectado = false; m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  var nombres = m.srv.llamadas.map(function (l) { return l.nombre; }).filter(function (x) { return x !== "routero_cambios_desde"; });
  eq(nombres, ["routero_aplicar", "routero_venta_confirmar", "routero_abono_registrar"]);
  assert.equal(ops(m).length, 0); assert.equal(m.S.texto(), "Sincronizado");
  var v = m.D.venta(r.venta.id);
  assert.equal(v.ticket, 1); assert.notEqual(prov, 1); assert.equal(v.invoice, "INV-" + new Date(v.fecha).getFullYear() + "-1");
  assert.ok(!v.ticketProvisional && v.version >= 1);
  assert.equal(m.D.pago(r.pago.id).recibo, "REC-00001"); assert.ok(!m.D.pago(r.pago.id).reciboProvisional);
  assert.equal(m.D.pago(abono.id).recibo, "REC-00002");
  assert.equal(m.D.pago(r.pago.id).nota, "Pago con ticket #1");
  assert.equal(m.D.cliente(cli.id).version, 1);
  assert.equal(m.srv.t.pagos[r.pago.id].monto_centavos, 1000 > r.venta.total ? r.venta.total : 1000);
  void n;
});

prueba("Reintento tras un tiempo agotado reutiliza el op_id y no duplica", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.perderRespuesta = 1; m.srv.llamadas.length = 0;
  var r = ventaDe(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await asentar(m);                                          // el servidor aplicó, pero el cliente no vio la respuesta: se reintenta
  await m.S.sincronizar();
  var enviadas = m.srv.llamadas.filter(function (l) { return l.nombre === "routero_venta_confirmar"; });
  assert.equal(enviadas.length, 2); assert.equal(enviadas[0].args.p_op, enviadas[1].args.p_op);
  eq(enviadas[0].args.p_venta, enviadas[1].args.p_venta, "la misma solicitud");
  assert.equal(Object.keys(m.srv.t.ventas).length, 1); assert.equal(Object.keys(m.srv.t.pagos).length, 1); assert.equal(m.srv.ticket, 1);
  assert.equal(ops(m).length, 0); assert.equal(m.D.venta(r.venta.id).ticket, 1);
});

prueba("Dependencias: el abono espera a su venta; lo independiente sigue; un rechazo queda a la vista", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.rechazos.venta = "variante invalida"; m.srv.desconectado = true;
  var r = ventaDe(m, 2);
  var abono = m.D.registrarPago({ clienteId: C1, monto: 300, metodo: "Efectivo" });
  var c = m.D.cliente(C1); c.telefono = "215-555-0999"; m.D.guardarCliente(c);   // edición independiente
  m.srv.desconectado = true; await asentar(m); m.srv.desconectado = false;
  eq(ops(m).map(function (o) { return o.accion; }), ["venta.confirmar", "abono.registrar", "aplicar"]);
  m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  var nombres = m.srv.llamadas.map(function (l) { return l.nombre; }).filter(function (x) { return x !== "routero_cambios_desde"; });
  eq(nombres, ["routero_venta_confirmar", "routero_aplicar"], "el abono no sale mientras su venta no se aplique; la edición del cliente sí");
  assert.equal(ops(m).length, 2);
  var venta = ops(m)[0]; assert.equal(venta.estado, "rechazada"); assert.match(venta.error, /variante/);
  assert.equal(ops(m)[1].estado, "pendiente");
  assert.match(m.S.texto(), /1 rechazo por revisar/);
  assert.equal(m.D.venta(r.venta.id).ticketProvisional, true, "la venta local no se toca");
  // descartar la venta descarta también su abono
  assert.equal(m.S.descartar(venta.op_id), 2); assert.equal(ops(m).length, 0);
  void abono;
});

prueba("Conflicto: se conserva para conciliar, no pisa lo local y lo independiente continúa", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  var c = m.D.cliente(C1); assert.equal(c.version, 3);
  m.srv.desconectado = true;
  c.telefono = "215-555-7777"; m.D.guardarCliente(c);
  var p = m.D.producto(P1); p.nombre = "Coca-Cola Original"; m.D.guardarProducto(p);
  await asentar(m);
  assert.equal(ops(m)[0].version_base, 3); eq(ops(m)[0].cambios, { telefono: "215-555-7777" });
  m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Tienda Uno", direccion: "Otra calle", telefono: "2155550100" } });   // otra persona editó antes
  m.srv.desconectado = false;
  await m.S.sincronizar();
  var op = ops(m).filter(function (o) { return o.entidad === "clientes"; })[0];
  assert.equal(op.estado, "conflicto");
  assert.equal(m.D.cliente(C1).telefono, "215-555-7777", "lo local no se sobrescribe");
  assert.equal(m.D.cliente(C1).direccion, "Calle 1", "lo del servidor tampoco entra solo");
  assert.equal(op.servidor.version, 4); assert.equal(op.servidor.fila.datos.direccion, "Otra calle");
  assert.match(m.S.texto(), /1 conflicto por revisar/);
  assert.equal(m.srv.t.productos[P1].datos.nombre, "Coca-Cola Original", "la edición independiente del producto sí se aplicó");
  assert.equal(ops(m).length, 1);
  // "enviar el mío otra vez": op_id nuevo sobre la versión vigente
  var viejo = op.op_id;
  await m.S.resolver(viejo, "mio"); await reposo(m);
  assert.equal(ops(m).length, 0);
  assert.equal(m.srv.t.clientes[C1].version, 5); assert.equal(m.srv.t.clientes[C1].datos.telefono, "215-555-7777");
  var envios = m.srv.llamadas.filter(function (l) { return l.nombre === "routero_aplicar" && l.args.p_entidad === "clientes"; });
  assert.notEqual(envios[envios.length - 1].args.p_op, viejo, "op_id nuevo tras conciliar");
  assert.equal(envios[envios.length - 1].args.p_version, 4);
});

prueba("Conflicto: 'usar lo de Routero' descarta lo local y aplica la fila del servidor", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  var c = m.D.cliente(C1); c.nombre = "Nombre local"; m.srv.desconectado = true; m.D.guardarCliente(c); await asentar(m);
  m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Nombre servidor", direccion: "Calle 1", telefono: "2155550100" } });
  m.srv.desconectado = false; await m.S.sincronizar();
  assert.equal(ops(m)[0].estado, "conflicto");
  await m.S.resolver(ops(m)[0].op_id, "servidor");
  assert.equal(ops(m).length, 0); assert.equal(m.D.cliente(C1).nombre, "Nombre servidor"); assert.equal(m.D.cliente(C1).version, 4);
});

prueba("Lectura: paginación con cursor persistido, cambios de otros, lápidas y cursor inválido", async function () {
  var srv = crearServidor(); srv.tope = 2; srv.sembrar();
  var m = await arrancar(nuevoMundo({ srv: srv })); await reposo(m);
  var cursor = function () { return m.idb.kv.get("cola").cursores[EMP + "|" + USR]; };
  assert.equal(cursor(), srv.rev, "el cursor quedó en la última revisión y se guardó");
  assert.ok(srv.llamadas.filter(function (l) { return l.nombre === "routero_cambios_desde"; }).length >= 3, "se pidió por páginas");
  assert.equal(m.D.productos().length, 1); assert.equal(m.D.variante(V2).variante.precio, 1200); assert.equal(m.D.variante(V1).variante.existencias, 100);
  assert.equal(m.D.cliente(C1).nombre, "Tienda Uno");
  assert.equal(m.D.config().camiones.filter(function (x) { return x.id === CAM; })[0].choferId, CHO);
  // cambios de otro dispositivo: una venta con cobro de otra persona
  var otra = "e1000000-0000-4000-8000-000000000009", lin = "1a000000-0000-4000-8000-000000000009", pag = "a2000000-0000-4000-8000-000000000009";
  srv.cliente().rpc("routero_venta_confirmar", { p_empresa: EMP, p_op: randomUUID(), p_venta: { id: otra, cliente_id: C1, lineas: [{ id: lin, variante_id: V1, cantidad: 4, precio_centavos: 1000, datos: { descripcion: "Coca 12 oz" } }],
    datos: { vendedor: "Otro", cliente: { nombre: "Tienda Uno" } }, pago: { id: pag, monto_centavos: 1500, datos: { metodo: "Zelle" } } } }).abortSignal();
  await m.S.sincronizar();
  var v = m.D.venta(otra);
  assert.ok(v && v.origen === "servidor" && v.ticket === 1 && v.total === 4000 && v.lineas.length === 1 && v.lineas[0].cajas === 4, JSON.stringify(v));
  assert.equal(m.D.pago(pag).recibo, "REC-00001"); assert.equal(m.D.pago(pag).metodo, "Zelle"); assert.equal(m.D.pagadoVenta(otra), 1500);
  assert.equal(m.D.variante(V1).variante.existencias, 96, "el inventario de la venta de otro se descuenta una vez");
  await m.S.sincronizar(); await m.S.sincronizar();
  assert.equal(m.D.variante(V1).variante.existencias, 96, "leer de nuevo no la cuenta otra vez"); assert.equal(m.D.ventas().length, 1); assert.equal(m.D.pagos().length, 1);
  // lápidas: una ruta con parada que luego se quita
  var cola0 = m.D.cola();
  await srv.cliente().rpc("routero_ruta_guardar", { p_empresa: EMP, p_op: randomUUID(), p_version: 0, p_ruta: { id: "10000000-0000-4000-8000-000000000001", camion_id: CAM, chofer_id: CHO, fecha: "2026-11-19", paradas: [{ id: "20000000-0000-4000-8000-000000000001", venta_id: otra }] } }).abortSignal();
  await m.S.sincronizar();
  assert.equal(m.D.venta(otra).entrega.paradaId, "20000000-0000-4000-8000-000000000001"); assert.equal(m.D.venta(otra).entrega.camionId, CAM); assert.equal(m.D.venta(otra).entrega.fecha, "2026-11-19");
  await srv.cliente().rpc("routero_ruta_guardar", { p_empresa: EMP, p_op: randomUUID(), p_version: 1, p_ruta: { id: "10000000-0000-4000-8000-000000000001", camion_id: CAM, chofer_id: CHO, fecha: "2026-11-19", paradas: [] } }).abortSignal();
  await m.S.sincronizar();
  assert.ok(!m.D.venta(otra).entrega.paradaId, "la baja de la parada se aplicó"); assert.ok(!cola0.paradas["20000000-0000-4000-8000-000000000001"]);
  // cursor por delante del servidor: se baja de nuevo conservando la cola
  cola0.cursores[EMP + "|" + USR] = srv.rev + 50;
  var n = srv.llamadas.length;
  ventaDe(m, 1);
  srv.desconectado = true; await m.D.guardarAhora(); srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(cursor(), srv.rev); assert.ok(srv.llamadas.slice(n).some(function (l) { return l.nombre === "routero_cambios_desde" && l.args.p_revision === 0; }), "reinició desde 0");
  assert.equal(m.D.ventas().length, 2, "la cola y lo local se conservaron"); assert.equal(m.D.variante(V1).variante.existencias, 95);
});

prueba("Un dispositivo nuevo recibe ventas cuya cabecera se actualizó después (cobros posteriores): líneas y cobros no se pierden", async function () {
  var srv = crearServidor(); srv.sembrar();
  var a = await arrancar(nuevoMundo({ srv: srv })); await reposo(a);
  var r = ventaDe(a, 2, { pago: { metodo: "Efectivo", recibido: 500 } }); await asentar(a);
  var p2 = a.D.registrarPago({ clienteId: C1, monto: 300, metodo: "Zelle" }); await asentar(a);
  assert.ok(srv.t.ventas[r.venta.id].revision > Math.max.apply(null, Object.keys(srv.t.lineas_venta).map(function (k) { return srv.t.lineas_venta[k].revision; })), "la cabecera quedó con la revisión más nueva");
  var b = await arrancar(nuevoMundo({ srv: srv, cerrojo: { tomado: false }, pagina: 3 })); await reposo(b);
  var v = b.D.venta(r.venta.id);
  assert.equal(v.lineas.length, 1); assert.equal(b.D.pagadoVenta(r.venta.id), 800); assert.equal(b.D.pagos().length, 2);
  assert.equal(b.D.pago(p2.id).recibo, "REC-00002");
  eq(b.D.cola().huerfanas.lineas || {}, {}); eq(b.D.cola().huerfanas.pagos || {}, {});
  assert.equal(b.D.variante(V1).variante.existencias, a.D.variante(V1).variante.existencias);
});

prueba("Cliente de antes (CL-0000): recibe su UUID una vez, su alta va primero y la venta depende de ella", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.desconectado = true;
  var r1 = ventaDe(m, 1, { clienteId: "CL-0000" }), r2 = ventaDe(m, 1, { clienteId: "CL-0000" });
  await asentar(m);
  eq(ops(m).map(function (o) { return o.accion; }), ["aplicar", "venta.confirmar", "venta.confirmar"], "un solo alta del cliente");
  var rid = ops(m)[0].id;
  assert.match(rid, /^[0-9a-f-]{36}$/); assert.equal(ops(m)[0].version_base, 0);
  assert.equal(ops(m)[1].cambios.cliente_id, rid); assert.equal(ops(m)[2].cambios.cliente_id, rid);
  assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id);
  assert.equal(m.D.venta(r1.venta.id).clienteId, "CL-0000", "lo local conserva su identificador");
  m.srv.desconectado = false; await m.S.sincronizar();
  assert.equal(ops(m).length, 0); assert.equal(m.srv.t.clientes[rid].version, 1); assert.equal(m.D.cliente("CL-0000").version, 1);
  assert.equal(m.D.cliente("CL-0000").id, "CL-0000"); assert.equal(m.D.venta(r2.venta.id).ticket, 2);
  assert.equal(m.D.clientes().filter(function (c) { return c.id === rid; }).length, 0, "la lectura no crea un duplicado del cliente de antes");
});

prueba("Producto sin identificador de Routero: la venta queda solo local, a la vista, sin operación ni pérdida", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  var p = m.D.guardarProducto({ nombre: "Agua", categoria: "General", variantes: [{ tamano: "16 oz", precio: 500, existencias: 10, unidades: 24 }] });
  assert.match(p.id, /^[0-9a-f-]{36}$/);
  assert.equal(ops(m).filter(function (o) { return o.entidad === "productos"; }).length, 1, "el producto sí se crea en el servidor");
  var r = m.D.registrarVenta({ clienteId: C1, lineas: [{ productoId: p.id, varianteId: p.variantes[0].id, descripcion: "Agua", cajas: 1, precio: 500 }], entrega: { fecha: "2026-11-19", camionId: "" } }, null);
  await asentar(m);
  assert.equal(ops(m).filter(function (o) { return o.entidad === "ventas"; }).length, 0);
  assert.equal(m.D.cola().soloLocal.venta, 1); assert.equal(m.D.venta(r.venta.id).total, 500); assert.ok(!m.D.venta(r.venta.id).enRoutero);
  assert.equal(m.D.variante(p.variantes[0].id).variante.existencias, 9);
  assert.equal(m.srv.t.productos[p.id].datos.nombre, "Agua");
});

prueba("Lectura: el cursor solo avanza si lo recibido se guardó (la falla se recupera al reiniciar)", async function () {
  var srv = crearServidor(); srv.sembrar();
  var m = await arrancar(nuevoMundo({ srv: srv })); await reposo(m);
  var guardado = m.idb.kv.get("cola").cursores[EMP + "|" + USR];
  srv.poner("clientes", "c0000000-0000-4000-8000-000000000002", { version: 1, datos: { nombre: "Otro cliente" } });
  m.idb.fallar = 1;
  await m.S.sincronizar();
  assert.match(m.S.texto(), /Sin sincronizar/);
  assert.equal(m.idb.kv.get("cola").cursores[EMP + "|" + USR], guardado, "en disco el cursor no avanzó");
  assert.ok(!m.idb.kv.get("clientes").some(function (c) { return c.nombre === "Otro cliente"; }));
  // reinicio: la app vuelve a leer lo que estaba en disco y recupera el cambio una sola vez
  var m2 = await arrancar(nuevoMundo({ srv: srv, idb: m.idb, cerrojo: { tomado: false } })); await reposo(m2);
  assert.equal(m2.D.clientes().filter(function (c) { return c.nombre === "Otro cliente"; }).length, 1);
  assert.equal(m2.idb.kv.get("cola").cursores[EMP + "|" + USR], srv.rev);
});

prueba("Un cobro repartido entre dos tickets genera un abono por ticket y recibos del servidor", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  var a = ventaDe(m, 1), b = ventaDe(m, 2);          // 1000 y 2000
  var p = m.D.registrarPago({ clienteId: C1, monto: 2500, metodo: "Zelle" });
  await m.D.guardarAhora();
  assert.equal(ops(m).filter(function (o) { return o.accion === "abono.registrar"; }).length, 2);
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  var pl = m.D.pago(p.id);
  eq(pl.aplicaciones.map(function (x) { return x.recibo; }), ["REC-00001", "REC-00002"]);
  assert.equal(pl.recibo, "REC-00001"); assert.ok(!pl.reciboProvisional);
  assert.equal(m.srv.t.ventas[a.venta.id].pagado_centavos + m.srv.t.ventas[b.venta.id].pagado_centavos, 2500);
});

prueba("Anular: pide motivo, espera a la venta, el servidor revierte y el inventario no se cuenta dos veces", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  var r = ventaDe(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
  assert.equal(m.D.variante(V1).variante.existencias, 97);
  await m.S.sincronizar(); await m.S.sincronizar();
  assert.equal(m.D.variante(V1).variante.existencias, 97, "su propia venta no se descuenta otra vez");
  assert.throws(function () { m.D.anularVenta(r.venta.id, "  "); }, /motivo/);
  assert.equal(m.D.venta(r.venta.id).estado, "abierta", "el rechazo del motivo no deja la venta a medias");
  assert.equal(ops(m).length, 0);
  m.srv.desconectado = true;
  m.D.anularVenta(r.venta.id, "El cliente canceló");
  await asentar(m);
  assert.equal(ops(m).length, 1); assert.equal(ops(m)[0].accion, "venta.anular"); assert.equal(m.D.variante(V1).variante.existencias, 100);
  assert.throws(function () { m.D.anularPago(r.pago.id); }, /anulando la venta/);
  m.srv.desconectado = false;
  await m.S.sincronizar(); await m.S.sincronizar();
  assert.equal(ops(m).length, 0); assert.equal(m.srv.t.ventas[r.venta.id].estado, "anulada"); assert.equal(m.srv.t.ventas[r.venta.id].motivo_anulacion, "El cliente canceló");
  assert.equal(m.D.variante(V1).variante.existencias, 100, "la reversión del servidor no se suma otra vez");
  assert.equal(m.D.pago(r.pago.id).anulado, true, "el cobro queda anulado como en el servidor");
  assert.equal(m.D.saldoVenta(m.D.venta(r.venta.id)), 0);
});

prueba("Rutas: una ruta por camión y día, espera a las ventas y las ediciones sin enviar se juntan", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.desconectado = true;
  var a = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } }), b = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await asentar(m);
  var opVenta = function (v) { return ops(m).filter(function (o) { return o.accion === "venta.confirmar" && o.id === v.venta.id; })[0].op_id; };
  var rutas = ops(m).filter(function (o) { return o.accion === "ruta.guardar"; });
  assert.equal(rutas.length, 1, "las ediciones sin enviar se juntan en una");
  assert.equal(rutas[0].cambios.camion_id, CAM); assert.equal(rutas[0].cambios.chofer_id, CHO);
  eq(rutas[0].cambios.paradas.map(function (p) { return p.venta_id; }), [a.venta.id, b.venta.id]);
  assert.ok(rutas[0].depende_de.indexOf(opVenta(a)) >= 0 && rutas[0].depende_de.indexOf(opVenta(b)) >= 0, "espera a las dos ventas");
  m.D.moverParada(b.venta.id, -1); m.srv.desconectado = true; await asentar(m);
  assert.equal(ops(m).filter(function (o) { return o.accion === "ruta.guardar"; }).length, 1);
  eq(ops(m).filter(function (o) { return o.accion === "ruta.guardar"; })[0].cambios.paradas.map(function (p) { return p.venta_id; }), [b.venta.id, a.venta.id]);
  m.srv.desconectado = false;
  await m.S.sincronizar(); await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  var rid = Object.keys(m.srv.t.rutas)[0];
  assert.equal(Object.keys(m.srv.t.paradas).length, 2); assert.equal(m.D.cola().rutas[rid].version, 1);
  // estado de la parada: entregada
  m.srv.desconectado = true;
  m.D.actualizarEntrega(a.venta.id, { estado: "entregado", recibidoPor: "Luis" });
  await asentar(m); m.srv.desconectado = false;
  var op = ops(m).filter(function (o) { return o.entidad === "paradas"; })[0];
  eq(op.cambios, { estado: "entregada" }); assert.equal(op.version_base, 1);
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0); assert.equal(m.srv.t.paradas[m.D.venta(a.venta.id).entrega.paradaId].estado, "entregada");
  // conflicto de ruta: otra persona la cambió
  m.srv.poner("rutas", rid, { version: 5 });
  m.srv.desconectado = true; m.D.moverParada(a.venta.id, -1); await asentar(m); m.srv.desconectado = false;
  var rc = ops(m).filter(function (o) { return o.accion === "ruta.guardar"; })[0];
  assert.equal(rc.version_base, 1);
  await m.S.sincronizar();
  rc = ops(m).filter(function (o) { return o.accion === "ruta.guardar"; })[0];
  assert.equal(rc.estado, "conflicto", "la ruta cambió en el servidor: queda para conciliar");
  assert.equal(rc.servidor.version, 5);
});

prueba("Modo piloto y modo local intactos: sin sesión de Routero no hay cola, ni UUID, ni llamadas", async function () {
  var m = await arrancar(nuevoMundo({ loginInactivo: true, sesion: null }));
  assert.equal(m.S.activo(), false);
  m.srv.sembrar();
  var cli = m.D.guardarCliente({ nombre: "Local", direccion: "x", telefono: "", preciosEspeciales: {} });
  assert.match(cli.id, /^CL-\d+$/, "el piloto conserva sus identificadores");
  // un producto local con variante (no hay catálogo de Routero)
  var p = m.D.guardarProducto({ nombre: "Agua", categoria: "General", variantes: [{ tamano: "16 oz", precio: 500, existencias: 10, unidades: 24 }] });
  assert.match(p.id, /^P-/); assert.match(p.variantes[0].id, /^V-/);
  var r = m.D.registrarVenta({ clienteId: cli.id, lineas: [{ productoId: p.id, varianteId: p.variantes[0].id, descripcion: "Agua", cajas: 2, precio: 500 }] }, { metodo: "Efectivo", recibido: 1000 });
  assert.match(r.venta.id, /^VT-/); assert.match(r.pago.id, /^PG-/); assert.match(r.pago.recibo, /^REC-/);
  assert.ok(!r.venta.ticketProvisional && !r.venta.enRoutero && r.venta.lineas[0].id === undefined);
  assert.equal(r.venta.ticket, 1001);
  m.D.anularVenta(r.venta.id, "");
  await m.D.guardarAhora();
  assert.equal(m.D.cola().ops.length, 0); assert.equal(m.srv.llamadas.length, 0);
  assert.ok(m.idb.kv.get("ventas"), "se guarda como siempre");
  assert.ok(!m.idb.kv.get("cola") || m.idb.kv.get("cola").ops.length === 0);
  assert.equal(m.D.guardarCliente({ id: cli.id, nombre: "Local 2" }).nombre, "Local 2");
});

prueba("Otra empresa o cuenta en el mismo dispositivo: no se mezclan ni se reenvían operaciones", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.desconectado = true; ventaDe(m, 1); await asentar(m); m.srv.desconectado = false;
  assert.equal(ops(m)[0].empresa_id, EMP);
  // misma empresa, otra cuenta: la operación no sale con otra identidad
  m.sesion = { rol: "vendedor", empresaId: EMP, usuarioId: "a0000000-0000-4000-8000-0000000000ff", nombre: "Otro", empresa: "Empresa Uno" };
  m.srv.llamadas.length = 0; await m.S.sincronizar();
  assert.equal(m.srv.llamadas.filter(function (l) { return l.nombre === "routero_venta_confirmar"; }).length, 0);
  assert.match(m.S.texto(), /de otra cuenta/);
  // otra empresa: el dispositivo ya pertenece a la primera
  m.sesion = { rol: "dueno", empresaId: "e0000000-0000-4000-8000-000000000002", usuarioId: USR, nombre: "Ana", empresa: "Empresa Dos" };
  assert.equal(m.S.activo(), false); assert.match(m.S.texto(), /otra empresa/);
  m.srv.llamadas.length = 0; await m.S.sincronizar(); assert.equal(m.srv.llamadas.length, 0);
  var antes = ops(m).length; m.D.guardarCliente({ nombre: "No debe encolarse", direccion: "x" });
  assert.equal(ops(m).length, antes);
});

prueba("Una sola ventana: la segunda no arranca y sin navigator.locks no se sincroniza", async function () {
  var cerrojo = { tomado: false };
  var m1 = nuevoMundo({ cerrojo: cerrojo }); await m1.S.iniciar();
  var m2 = nuevoMundo({ cerrojo: cerrojo });
  await assert.rejects(m2.S.iniciar(), /otra ventana/);
  var m3 = nuevoMundo({ sinCerrojo: true }); await m3.S.iniciar(); await m3.D.iniciar();
  assert.equal(m3.S.activo(), false); assert.match(m3.S.texto(), /una sola ventana/);
});

prueba("Disparadores: Realtime, reconexión y visibilidad llaman a sincronizar; el intervalo también", async function () {
  var m = await arrancar(nuevoMundo()); m.srv.sembrar(); await m.S.sincronizar(); await reposo(m);
  m.srv.llamadas.length = 0;
  m.srv.poner("clientes", "c0000000-0000-4000-8000-000000000003", { version: 1, datos: { nombre: "Por señal" } });
  m.srv.alSenal(); await reposo(m);
  assert.ok(m.D.clientes().some(function (c) { return c.nombre === "Por señal"; }), "la señal de Realtime dispara la lectura");
  m.srv.poner("clientes", "c0000000-0000-4000-8000-000000000004", { version: 1, datos: { nombre: "Por reconexión" } });
  m.eventos.online(); await reposo(m);
  assert.ok(m.D.clientes().some(function (c) { return c.nombre === "Por reconexión"; }));
  m.srv.poner("clientes", "c0000000-0000-4000-8000-000000000005", { version: 1, datos: { nombre: "Por intervalo" } });
  m.intervalos.forEach(function (f) { f(); }); await reposo(m);
  assert.ok(m.D.clientes().some(function (c) { return c.nombre === "Por intervalo"; }));
});

(async function () {
  var ok = 0, mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try { await cola[i][1](); console.log("✓ " + cola[i][0]); ok++; }
    catch (e) { console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? [e.message.split("\n").slice(0, 6).join(" ")].concat(e.stack.split("\n").filter(function (l) { return /prueba_sync_entidad\.js|js\/0/.test(l); }).slice(0, 2)).join("\n   ") : e)); mal++; }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
