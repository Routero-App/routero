/* =====================================================================
   pruebas/prueba_sync_entidad.js — Sincronización por entidad del modo Routero (Node puro)
   Uso: node pruebas/prueba_sync_entidad.js
   Carga js/02-util.js, js/00-datos-semilla.js, js/01-almacen.js y js/04-sync-entidad.js (los reales) en un
   contexto aislado (solo memoria: nada se guarda en el dispositivo) con un servidor Supabase falso que imita las
   RPC del esquema v2 (idempotencia por op_id, versiones, tickets por empresa, cambios_desde con revisiones).
   La prueba contra PostgreSQL real está en pruebas/prueba_sync_entidad_pg.js.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");

var A = require("./ayuda_sync_entidad.js");
var randomUUID = A.randomUUID,
  EMP = A.EMP,
  USR = A.USR,
  P1 = A.P1,
  V1 = A.V1,
  V2 = A.V2,
  C1 = A.C1,
  CAM = A.CAM,
  CHO = A.CHO;
var eq = A.eq,
  pausa = A.pausa,
  arrancar = A.arrancar,
  asentar = A.asentar,
  reposo = A.reposo,
  ops = A.ops,
  ventaDe = A.ventaDe;
var cola = [];
function prueba(nombre, fn) {
  cola.push([nombre, fn]);
}
function nuevoMundo(opc) {
  opc = opc || {};
  opc.srv = opc.srv || crearServidor();
  if (opc.sinCompacto === undefined) opc.sinCompacto = true; // this fake server has no routero_sync_compacto: the full read from revision 0
  return A.nuevoMundo(opc);
}

/* ---------------- Servidor falso (misma semántica que el esquema v2) ---------------- */
function crearServidor() {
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
  function poner(tabla, id, fila) {
    var viejo = s.t[tabla][id] || {};
    s.t[tabla][id] = Object.assign({}, viejo, fila, { id: id, revision: ++s.rev });
    return s.t[tabla][id];
  }
  s.poner = poner;
  // every company has its config row from the moment it is created (crear_empresa, migration 20261203000900)
  poner("config", EMP, { version: 1, datos: {} });
  function err(m, c) {
    return { error: { message: m, code: c || "" } };
  }
  function idem(a, solicitud, fn) {
    var sol = JSON.stringify(solicitud),
      prev = s.ops[a.p_op];
    if (prev) return prev.sol !== sol ? err("id de operacion reutilizado", "22023") : { data: prev.resp };
    var r = fn();
    if (r.error) return r;
    s.ops[a.p_op] = { sol: sol, resp: r.data };
    return r;
  }
  function borrarVariante(id) {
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
        var tabla = s.t[a.p_entidad],
          fila = tabla && tabla[a.p_id];
        if (!tabla) return err("sin permiso", "42501");
        if (a.p_version === 0) {
          if (fila) return { data: { estado: "conflicto_o_inaccesible" } };
          fila = poner(a.p_entidad, a.p_id, { version: 1, datos: a.p_cambios });
        } else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto_o_inaccesible" } };
          if (a.p_entidad === "paradas") {
            var evidencia = Object.assign({}, a.p_cambios);
            delete evidencia.estado;
            fila = poner("paradas", a.p_id, {
              version: fila.version + 1,
              estado: a.p_cambios.estado,
              datos: Object.assign({}, fila.datos, evidencia),
            });
          } else
            fila = poner(a.p_entidad, a.p_id, {
              version: fila.version + 1,
              datos: Object.assign({}, fila.datos, a.p_cambios),
            });
        }
        return { data: { estado: "aplicada", version: fila.version, revision: s.rev } };
      });
    },
    routero_venta_confirmar: function (a, q) {
      if (s.rechazos.venta) return err(s.rechazos.venta, "22023");
      return idem(a, ["venta", a.p_venta], function () {
        var v = a.p_venta;
        if (!s.t.clientes[v.cliente_id]) return err("cliente invalido", "22023");
        var sub = 0,
          origenes = {},
          listas = {};
        for (var l of v.lineas) {
          if (!s.t.variantes[l.variante_id]) return err("variante invalida", "22023");
          sub += l.cantidad * l.precio_centavos;
          // the price rule of 20261126000200 (s.servidorViejo = the server before that migration: no exception for "no list price")
          var vr = s.t.variantes[l.variante_id],
            lista =
              vr.precio_centavos === undefined
                ? vr.datos.precio === undefined
                  ? null
                  : vr.datos.precio
                : vr.precio_centavos;
          var esp = ((s.t.clientes[v.cliente_id].datos || {}).precios_especiales || {})[l.variante_id],
            cambia = !q || q.rol === "dueno",
            precio = l.precio_centavos;
          var sinLista = lista === null && esp === undefined;
          if (
            (lista === null || precio !== lista) &&
            precio !== esp &&
            !cambia &&
            !(sinLista && precio > 0 && !s.servidorViejo)
          )
            return err("sin permiso para cambiar precio", "42501");
          origenes[l.id] =
            precio === esp ? "especial" : precio === lista ? "lista" : sinLista && !cambia ? "sin_lista" : "manual";
          listas[l.id] = lista;
        }
        var total = sub - (v.descuento_centavos || 0) + (v.cargos_centavos || 0),
          monto = v.pago ? v.pago.monto_centavos : 0;
        if (monto > total) return err("abono excede el saldo", "22023");
        var ticket = ++s.ticket,
          recibo = monto ? ++s.recibo : null;
        var conAlerta = Object.keys(origenes).some(function (k) {
          return origenes[k] === "sin_lista";
        });
        poner("ventas", v.id, {
          version: 1,
          datos: Object.assign({}, v.datos || {}, s.servidorViejo ? {} : { precio_sin_lista: conAlerta }),
          cliente_id: v.cliente_id,
          ticket: ticket,
          estado: "activa",
          subtotal_centavos: sub,
          descuento_centavos: v.descuento_centavos || 0,
          cargos_centavos: v.cargos_centavos || 0,
          total_centavos: total,
          pagado_centavos: monto,
          creada_en: "2026-11-18T10:00:00Z",
        });
        v.lineas.forEach(function (l) {
          poner("lineas_venta", l.id, {
            version: 1,
            datos: Object.assign({}, l.datos || {}, s.servidorViejo ? {} : { origen_precio: origenes[l.id] }),
            precio_lista_centavos: listas[l.id],
            venta_id: v.id,
            variante_id: l.variante_id,
            cantidad: l.cantidad,
            precio_centavos: l.precio_centavos,
          });
          poner("movimientos", "m-" + l.id, {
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
          poner("pagos", v.pago.id, {
            version: 1,
            datos: v.pago.datos || {},
            venta_id: v.id,
            monto_centavos: monto,
            recibo: recibo,
            estado: "vigente",
            creado_en: "2026-11-18T10:00:00Z",
          });
        // la parada va dentro de la venta (como el servidor real): la ruta de ese camión y día, o una nueva, y la parada al final
        var rutaId = null,
          paradaId = null;
        if (v.asignar) {
          var asig = v.asignar,
            rt = Object.keys(s.t.rutas)
              .map(function (k) {
                return s.t.rutas[k];
              })
              .filter(function (x) {
                return x.camion_id === asig.camion_id && x.fecha === asig.fecha;
              })[0];
          if (!rt)
            rt = poner("rutas", asig.ruta_id, {
              version: 1,
              camion_id: asig.camion_id,
              chofer_id: asig.chofer_id,
              fecha: asig.fecha,
            });
          var orden =
            Object.keys(s.t.paradas).filter(function (k) {
              return s.t.paradas[k].ruta_id === rt.id;
            }).length + 1;
          poner("paradas", asig.parada_id, {
            version: 1,
            ruta_id: rt.id,
            venta_id: v.id,
            orden: orden,
            estado: "pendiente",
            datos: {},
          });
          rutaId = rt.id;
          paradaId = asig.parada_id;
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
            pagado_centavos: monto,
            saldo_centavos: total - monto,
            pago: v.pago
              ? { id: v.pago.id, recibo: recibo, recibo_texto: "REC-" + String(recibo).padStart(5, "0") }
              : null,
            ruta_id: rutaId,
            parada_id: paradaId,
            bajo_lista: false,
            precio_sin_lista: conAlerta,
            precios_lineas: v.lineas.map(function (l) {
              return { id: l.id, origen: origenes[l.id], lista: listas[l.id] };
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
        var recibo = ++s.recibo;
        poner("pagos", b.id, {
          version: 1,
          datos: b.datos || {},
          venta_id: b.venta_id,
          monto_centavos: b.monto_centavos,
          recibo: recibo,
          estado: "vigente",
          creado_en: "2026-11-18T11:00:00Z",
        });
        var nv = poner("ventas", b.venta_id, {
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
            recibo: recibo,
            recibo_texto: "REC-" + String(recibo).padStart(5, "0"),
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
            poner("pagos", id, { estado: "anulado", anulado_en: "2026-11-18T12:00:00Z" });
        });
        Object.keys(s.t.movimientos).forEach(function (id) {
          var m = s.t.movimientos[id];
          if (m.venta_id === v.id && m.tipo === "venta")
            poner("movimientos", "r-" + id, {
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
        var nv = poner("ventas", v.id, {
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
          fila = s.t.rutas[r.id];
        if (a.p_version === 0 ? !!fila : !fila || fila.version !== a.p_version)
          return { data: { estado: "conflicto" } };
        var ids = r.paradas.map(function (p) {
          return p.id;
        });
        var viejoChofer = fila ? fila.chofer_id : r.chofer_id;
        Object.keys(s.t.paradas).forEach(function (pid) {
          var p = s.t.paradas[pid];
          if (p.ruta_id === r.id && ids.indexOf(pid) < 0) {
            delete s.t.paradas[pid];
            s.bajas.push({ revision: ++s.rev, entidad: "paradas", id: pid, chofer_id: viejoChofer });
            s.quitadas = (s.quitadas || []).concat([p.venta_id]);
          }
        });
        var nv = poner("rutas", r.id, {
          version: fila ? fila.version + 1 : 1,
          camion_id: r.camion_id,
          chofer_id: r.chofer_id,
          fecha: r.fecha,
        });
        // la venta de una parada quitada deja de ser visible para ese chofer si ninguna otra parada suya la usa: lápidas solo para él
        (s.quitadas || []).splice(0).forEach(function (vid) {
          var sigue = Object.keys(s.t.paradas).some(function (pid) {
            var p = s.t.paradas[pid],
              rt = s.t.rutas[p.ruta_id];
            return p.venta_id === vid && rt && rt.chofer_id === viejoChofer;
          });
          if (sigue) return;
          var v = s.t.ventas[vid];
          if (!v) return;
          Object.keys(s.t.pagos).forEach(function (k) {
            if (s.t.pagos[k].venta_id === vid)
              s.bajas.push({ revision: ++s.rev, entidad: "pagos", id: k, chofer_id: viejoChofer, solo_chofer: true });
          });
          Object.keys(s.t.lineas_venta).forEach(function (k) {
            if (s.t.lineas_venta[k].venta_id === vid)
              s.bajas.push({
                revision: ++s.rev,
                entidad: "lineas_venta",
                id: k,
                chofer_id: viejoChofer,
                solo_chofer: true,
              });
          });
          s.bajas.push({ revision: ++s.rev, entidad: "ventas", id: vid, chofer_id: viejoChofer, solo_chofer: true });
          var otra = Object.keys(s.t.paradas).some(function (pid) {
            var p = s.t.paradas[pid],
              rt = s.t.rutas[p.ruta_id],
              vv = s.t.ventas[p.venta_id];
            return rt && rt.chofer_id === viejoChofer && vv && vv.cliente_id === v.cliente_id;
          });
          if (!otra)
            s.bajas.push({
              revision: ++s.rev,
              entidad: "clientes",
              id: v.cliente_id,
              chofer_id: viejoChofer,
              solo_chofer: true,
            });
        });
        r.paradas.forEach(function (p, i) {
          var ex = s.t.paradas[p.id];
          poner("paradas", p.id, {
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
          fila = s.t.variantes[v.id];
        if (a.p_version === 0) {
          if (fila) return { data: { estado: "conflicto" } };
          if (!s.t.productos[v.producto_id]) return err("producto invalido", "22023");
          fila = poner("variantes", v.id, {
            version: 1,
            producto_id: v.producto_id,
            datos: v.datos || {},
            precio_centavos: "precio_centavos" in v ? v.precio_centavos : null,
            activo: "activo" in v ? v.activo : true,
          });
        } else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto" } };
          var nuevo = { version: fila.version + 1, datos: Object.assign({}, fila.datos, v.datos || {}) };
          if ("precio_centavos" in v) nuevo.precio_centavos = v.precio_centavos;
          if ("activo" in v) nuevo.activo = v.activo;
          fila = poner("variantes", v.id, nuevo);
        }
        if ("costo_centavos" in v) s.costos[v.id] = v.costo_centavos;
        return { data: { estado: "aplicada", variante_id: v.id, version: fila.version, revision: s.rev } };
      });
    },
    // permanent delete (20261204): the row(s) and their movements go, each leaves a tombstone for the other devices
    routero_variante_borrar: function (a, q) {
      if (q.rol !== "dueno") return err("sin permiso", "42501");
      return idem(a, ["variante_borrar", a.p_variante], function () {
        // already gone (another device deleted it first): applied, nothing deleted (as the real function)
        var hay = !!s.t.variantes[a.p_variante];
        if (hay) borrarVariante(a.p_variante);
        return { data: { estado: "aplicada", variante_id: a.p_variante, borrado: hay, revision: s.rev } };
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
        vs.forEach(borrarVariante);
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
          poner("movimientos", l.id, {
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
          fila = s.t.camiones[c.id],
          nuevos = Object.assign({}, c);
        delete nuevos.id;
        if (a.p_version === 0) {
          if (fila) return { data: { estado: "conflicto" } };
          fila = poner("camiones", c.id, { version: 1, datos: Object.assign({ activo: true }, nuevos) });
        } else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto" } };
          fila = poner("camiones", c.id, { version: fila.version + 1, datos: Object.assign({}, fila.datos, nuevos) });
        }
        return { data: { estado: "aplicada", camion_id: c.id, version: fila.version, revision: s.rev } };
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
        todas = [],
        chofer = q.rol === "chofer";
      var costo = function (tabla, id, f) {
        var fila = JSON.parse(JSON.stringify(f));
        if (tabla === "variantes" && q.rol === "dueno" && id in s.costos) fila.costo_centavos = s.costos[id];
        return fila;
      };
      if (!chofer) {
        Object.keys(s.t).forEach(function (tabla) {
          Object.keys(s.t[tabla]).forEach(function (id) {
            var f = s.t[tabla][id];
            if (f.revision > a.p_revision)
              todas.push({ entidad: tabla, id: id, revision: f.revision, baja: false, fila: costo(tabla, id, f) });
          });
        });
        s.bajas.forEach(function (b) {
          if (b.revision > a.p_revision && !b.solo_chofer)
            todas.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
        });
      } else {
        // un chofer: sus rutas y paradas, y las ventas (líneas, cobros) y clientes de esas paradas; nada más. Revisión efectiva = la mayor
        // entre la fila y la parada o ruta que la hizo visible (igual que cambios_desde de 20261118000200)
        var yo = q.usuarioId,
          T = s.t,
          ef = {};
        var emp = function (entidad, id, rev, fila) {
          if (rev > a.p_revision)
            todas.push({
              entidad: entidad,
              id: id,
              revision: rev,
              baja: false,
              fila: JSON.parse(JSON.stringify(fila)),
            });
        };
        Object.keys(T.rutas).forEach(function (rid) {
          var r = T.rutas[rid];
          if (r.chofer_id !== yo) return;
          emp("rutas", rid, r.revision, r);
          Object.keys(T.paradas).forEach(function (pid) {
            var p = T.paradas[pid];
            if (p.ruta_id !== rid) return;
            var rev = Math.max(p.revision, r.revision);
            emp("paradas", pid, rev, p);
            ef[p.venta_id] = Math.max(ef[p.venta_id] || 0, rev);
          });
        });
        var efCli = {};
        Object.keys(ef).forEach(function (vid) {
          var v = T.ventas[vid];
          if (!v) return;
          emp("ventas", vid, Math.max(v.revision, ef[vid]), v);
          efCli[v.cliente_id] = Math.max(efCli[v.cliente_id] || 0, ef[vid]);
          Object.keys(T.lineas_venta).forEach(function (k) {
            var l = T.lineas_venta[k];
            if (l.venta_id === vid) emp("lineas_venta", k, Math.max(l.revision, ef[vid]), l);
          });
          Object.keys(T.pagos).forEach(function (k) {
            var g = T.pagos[k];
            if (g.venta_id === vid) emp("pagos", k, Math.max(g.revision, ef[vid]), g);
          });
        });
        Object.keys(efCli).forEach(function (cid) {
          var c = T.clientes[cid];
          if (c) emp("clientes", cid, Math.max(c.revision, efCli[cid]), c);
        });
        s.bajas.forEach(function (b) {
          if (b.revision > a.p_revision && b.chofer_id === yo)
            todas.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
        });
      }
      todas.sort(function (x, y) {
        return x.revision - y.revision;
      });
      // la página nunca parte un mismo valor de revisión
      var corte = todas.length > lim ? todas[lim - 1].revision : null,
        pag =
          corte === null
            ? todas
            : todas.filter(function (x) {
                return x.revision <= corte;
              });
      return {
        data: {
          estado: "ok",
          revision: corte === null ? s.rev : corte,
          hay_mas: corte !== null && pag.length < todas.length,
          cambios: pag,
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
  s.cliente = function (ses) {
    var quien = { rol: (ses && ses.rol) || "dueno", usuarioId: (ses && ses.usuarioId) || USR };
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (!H[nombre])
              return {
                error: { message: "Could not find the function public." + nombre, code: "PGRST202" },
                status: 404,
              }; // como PostgREST
            var r = H[nombre](JSON.parse(JSON.stringify(args)), quien);
            if (s.perderRespuesta > 0 && nombre !== "routero_cambios_desde") {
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
  /** Catálogo y cliente que existen en el servidor (los crea el administrador). */
  s.sembrar = function () {
    poner("productos", P1, { version: 1, datos: { nombre: "Coca-Cola", activo: true } });
    poner("variantes", V1, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "12 oz", sabor: "Original", unidades: 24, precio: 1000, sku: "CC12" },
    });
    poner("variantes", V2, {
      version: 1,
      producto_id: P1,
      datos: { tamano: "12 oz", sabor: "Cherry", unidades: 24, precio: 1200, sku: "CC12C" },
    });
    poner("clientes", C1, {
      version: 3,
      datos: { nombre: "Tienda Uno", direccion: "Calle 1", telefono: "2155550100" },
    });
    poner("camiones", CAM, { version: 1, datos: { nombre: "Camión 1", capacidad: 400, chofer_id: CHO } });
    poner("movimientos", "m-entrada", {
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
prueba("La operación queda en la cola en memoria junto con la mutación y sin red no sale nada", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.desconectado = true;
  var n = m.srv.llamadas.length;
  var r = ventaDe(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
  await reposo(m);
  var enCola = ops(m);
  assert.equal(enCola.length, 1);
  assert.equal(enCola[0].id, r.venta.id);
  assert.equal(enCola[0].accion, "venta.confirmar");
  assert.equal(enCola[0].estado, "pendiente");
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
    "se intentó una vez y falló por red"
  );
  assert.match(m.S.texto(), /Sin enviar/);
  assert.equal(m.S.cuentas().pendientes, 1);
});

prueba("Cerrar o recargar con una venta sin enviar avisa; al día no avisa", async function () {
  // nothing is kept on the device: the browser's "leave this page?" warning is what stands between an unsent sale and its loss
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  assert.equal(typeof (m.eventos || {}).beforeunload, "function", "listens to beforeunload");
  function cerrar() {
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
  assert.equal(cerrar().frenado, false, "nothing pending: closes without asking");
  m.srv.desconectado = true;
  ventaDe(m, 2, { pago: { metodo: "Efectivo", recibido: 1000 } });
  await reposo(m);
  var ev = cerrar();
  assert.ok(ev.frenado && ev.returnValue === "", "a pending sale asks before closing");
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  assert.equal(cerrar().frenado, false, "once sent it closes without asking");
});

prueba(
  "Sin conexión se encola y al volver se envía en orden; ticket y recibo del servidor reemplazan a los provisionales",
  async function () {
    var m = await arrancar(nuevoMundo());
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
    var r = ventaDe(m, 2, { clienteId: cli.id, pago: { metodo: "Efectivo", recibido: 1000 } });
    assert.match(r.venta.id, /^[0-9a-f-]{36}$/);
    assert.ok(r.venta.ticketProvisional && r.pago.reciboProvisional);
    var prov = r.venta.ticket;
    var abono = m.D.registrarPago({ clienteId: cli.id, monto: 500, metodo: "Efectivo" });
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "venta.confirmar", "abono.registrar"]
    );
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id, "la venta espera al alta del cliente");
    assert.equal(ops(m)[2].depende_de[0], ops(m)[1].op_id, "el abono espera a su venta");
    assert.match(m.S.texto(), /pendientes: 3/);
    var n = m.srv.llamadas.length;
    await m.S.sincronizar(); // sigue sin red: no pasa nada, no se pierde nada
    assert.equal(ops(m).length, 3);
    assert.match(m.S.texto(), /Sin enviar/);
    m.srv.desconectado = false;
    m.srv.llamadas.length = 0;
    await m.S.sincronizar();
    var nombres = m.srv.llamadas
      .map(function (l) {
        return l.nombre;
      })
      .filter(function (x) {
        return x !== "routero_cambios_desde";
      });
    eq(nombres, ["routero_aplicar", "routero_venta_confirmar", "routero_abono_registrar"]);
    assert.equal(ops(m).length, 0);
    assert.equal(m.S.texto(), "Al día");
    var v = m.D.venta(r.venta.id);
    assert.equal(v.ticket, 1);
    assert.notEqual(prov, 1);
    assert.equal(v.invoice, "INV-" + new Date(v.fecha).getFullYear() + "-1");
    assert.ok(!v.ticketProvisional && v.version >= 1);
    assert.equal(m.D.pago(r.pago.id).recibo, "REC-00001");
    assert.ok(!m.D.pago(r.pago.id).reciboProvisional);
    assert.equal(m.D.pago(abono.id).recibo, "REC-00002");
    assert.equal(m.D.pago(r.pago.id).nota, "Pago con ticket #1");
    assert.equal(m.D.cliente(cli.id).version, 1);
    assert.equal(m.srv.t.pagos[r.pago.id].monto_centavos, 1000 > r.venta.total ? r.venta.total : 1000);
    void n;
  }
);

prueba("Reintento tras un tiempo agotado reutiliza el op_id y no duplica", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.perderRespuesta = 1;
  m.srv.llamadas.length = 0;
  var r = ventaDe(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await asentar(m); // el servidor aplicó, pero el cliente no vio la respuesta: se reintenta
  var ahora = Date.now,
    adelanto = 0; // un tiempo agotado frena los ciclos (retroceso): se deja pasar la espera
  Date.now = function () {
    return ahora() + adelanto;
  };
  adelanto = 400000;
  try {
    await m.S.sincronizar();
  } finally {
    Date.now = ahora;
  }
  var enviadas = m.srv.llamadas.filter(function (l) {
    return l.nombre === "routero_venta_confirmar";
  });
  assert.equal(enviadas.length, 2);
  assert.equal(enviadas[0].args.p_op, enviadas[1].args.p_op);
  eq(enviadas[0].args.p_venta, enviadas[1].args.p_venta, "la misma solicitud");
  assert.equal(Object.keys(m.srv.t.ventas).length, 1);
  assert.equal(Object.keys(m.srv.t.pagos).length, 1);
  assert.equal(m.srv.ticket, 1);
  assert.equal(ops(m).length, 0);
  assert.equal(m.D.venta(r.venta.id).ticket, 1);
});

prueba(
  "Dependencias: el abono espera a su venta; lo independiente sigue; un rechazo queda a la vista",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.rechazos.venta = "variante invalida";
    m.srv.desconectado = true;
    var r = ventaDe(m, 2);
    var abono = m.D.registrarPago({ clienteId: C1, monto: 300, metodo: "Efectivo" });
    var c = m.D.cliente(C1);
    c.telefono = "215-555-0999";
    m.D.guardarCliente(c); // edición independiente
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
    var nombres = m.srv.llamadas
      .map(function (l) {
        return l.nombre;
      })
      .filter(function (x) {
        return x !== "routero_cambios_desde";
      });
    eq(
      nombres,
      ["routero_venta_confirmar", "routero_aplicar"],
      "el abono no sale mientras su venta no se aplique; la edición del cliente sí"
    );
    assert.equal(ops(m).length, 2);
    var venta = ops(m)[0];
    assert.equal(venta.estado, "rechazada");
    assert.match(venta.error, /variante/);
    assert.equal(ops(m)[1].estado, "pendiente");
    assert.match(m.S.texto(), /1 rechazo por revisar/);
    assert.equal(m.D.venta(r.venta.id).ticketProvisional, true, "la venta local no se toca");
    // descartar la venta descarta también su abono
    assert.equal(m.S.descartar(venta.op_id), 2);
    assert.equal(ops(m).length, 0);
    void abono;
  }
);

prueba("Conflicto: se conserva para conciliar, no pisa lo local y lo independiente continúa", async function () {
  var m = await arrancar(nuevoMundo());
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
  }); // otra persona editó antes
  m.srv.desconectado = false;
  await m.S.sincronizar();
  var op = ops(m).filter(function (o) {
    return o.entidad === "clientes";
  })[0];
  assert.equal(op.estado, "conflicto");
  assert.equal(m.D.cliente(C1).telefono, "215-555-7777", "lo local no se sobrescribe");
  assert.equal(m.D.cliente(C1).direccion, "Calle 1", "lo del servidor tampoco entra solo");
  assert.equal(op.servidor.version, 4);
  assert.equal(op.servidor.fila.datos.direccion, "Otra calle");
  assert.match(m.S.texto(), /1 conflicto por revisar/);
  assert.equal(
    m.srv.t.productos[P1].datos.nombre,
    "Coca-Cola Original",
    "la edición independiente del producto sí se aplicó"
  );
  assert.equal(ops(m).length, 1);
  // "enviar el mío otra vez": op_id nuevo sobre la versión vigente
  var viejo = op.op_id;
  await m.S.resolver(viejo, "mio");
  await reposo(m);
  assert.equal(ops(m).length, 0);
  assert.equal(m.srv.t.clientes[C1].version, 5);
  assert.equal(m.srv.t.clientes[C1].datos.telefono, "215-555-7777");
  var envios = m.srv.llamadas.filter(function (l) {
    return l.nombre === "routero_aplicar" && l.args.p_entidad === "clientes";
  });
  assert.notEqual(envios[envios.length - 1].args.p_op, viejo, "op_id nuevo tras conciliar");
  assert.equal(envios[envios.length - 1].args.p_version, 4);
});

prueba("Conflicto: 'usar lo de Routero' descarta lo local y aplica la fila del servidor", async function () {
  var m = await arrancar(nuevoMundo());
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

prueba("Lectura: paginación con cursor persistido, cambios de otros, lápidas y cursor inválido", async function () {
  var srv = crearServidor();
  srv.tope = 2;
  srv.sembrar();
  var m = await arrancar(nuevoMundo({ srv: srv }));
  await reposo(m);
  var cursor = function () {
    return m.D.cola().cursores[EMP + "|" + USR];
  };
  assert.equal(cursor(), srv.rev, "el cursor quedó en la última revisión");
  assert.ok(
    srv.llamadas.filter(function (l) {
      return l.nombre === "routero_cambios_desde";
    }).length >= 3,
    "se pidió por páginas"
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
  // cambios de otro dispositivo: una venta con cobro de otra persona
  var otra = "e1000000-0000-4000-8000-000000000009",
    lin = "1a000000-0000-4000-8000-000000000009",
    pag = "a2000000-0000-4000-8000-000000000009";
  srv
    .cliente()
    .rpc("routero_venta_confirmar", {
      p_empresa: EMP,
      p_op: randomUUID(),
      p_venta: {
        id: otra,
        cliente_id: C1,
        lineas: [
          { id: lin, variante_id: V1, cantidad: 4, precio_centavos: 1000, datos: { descripcion: "Coca 12 oz" } },
        ],
        datos: { vendedor: "Otro", cliente: { nombre: "Tienda Uno" } },
        pago: { id: pag, monto_centavos: 1500, datos: { metodo: "Zelle" } },
      },
    })
    .abortSignal();
  await m.S.sincronizar();
  var v = m.D.venta(otra);
  assert.ok(
    v &&
      v.origen === "servidor" &&
      v.ticket === 1 &&
      v.total === 4000 &&
      v.lineas.length === 1 &&
      v.lineas[0].cajas === 4,
    JSON.stringify(v)
  );
  assert.equal(m.D.pago(pag).recibo, "REC-00001");
  assert.equal(m.D.pago(pag).metodo, "Zelle");
  assert.equal(m.D.pagadoVenta(otra), 1500);
  assert.equal(m.D.variante(V1).variante.existencias, 96, "el inventario de la venta de otro se descuenta una vez");
  await m.S.sincronizar();
  await m.S.sincronizar();
  assert.equal(m.D.variante(V1).variante.existencias, 96, "leer de nuevo no la cuenta otra vez");
  assert.equal(m.D.ventas().length, 1);
  assert.equal(m.D.pagos().length, 1);
  // lápidas: una ruta con parada que luego se quita
  var cola0 = m.D.cola();
  await srv
    .cliente()
    .rpc("routero_ruta_guardar", {
      p_empresa: EMP,
      p_op: randomUUID(),
      p_version: 0,
      p_ruta: {
        id: "10000000-0000-4000-8000-000000000001",
        camion_id: CAM,
        chofer_id: CHO,
        fecha: "2026-11-19",
        paradas: [{ id: "20000000-0000-4000-8000-000000000001", venta_id: otra }],
      },
    })
    .abortSignal();
  await m.S.sincronizar();
  assert.equal(m.D.venta(otra).entrega.paradaId, "20000000-0000-4000-8000-000000000001");
  assert.equal(m.D.venta(otra).entrega.camionId, CAM);
  assert.equal(m.D.venta(otra).entrega.fecha, "2026-11-19");
  await srv
    .cliente()
    .rpc("routero_ruta_guardar", {
      p_empresa: EMP,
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
  assert.ok(!m.D.venta(otra).entrega.paradaId, "la baja de la parada se aplicó");
  assert.ok(!cola0.paradas["20000000-0000-4000-8000-000000000001"]);
  // cursor por delante del servidor: se baja de nuevo conservando la cola
  cola0.cursores[EMP + "|" + USR] = srv.rev + 50;
  var n = srv.llamadas.length;
  srv.desconectado = true;
  ventaDe(m, 1);
  await reposo(m);
  srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(cursor(), srv.rev);
  assert.ok(
    srv.llamadas.slice(n).some(function (l) {
      return l.nombre === "routero_cambios_desde" && l.args.p_revision === 0;
    }),
    "reinició desde 0"
  );
  assert.equal(m.D.ventas().length, 2, "la cola y lo local se conservaron");
  assert.equal(m.D.variante(V1).variante.existencias, 95);
});

prueba(
  "Un dispositivo nuevo recibe ventas cuya cabecera se actualizó después (cobros posteriores): líneas y cobros no se pierden",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(a);
    var r = ventaDe(a, 2, { pago: { metodo: "Efectivo", recibido: 500 } });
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
      "la cabecera quedó con la revisión más nueva"
    );
    var b = await arrancar(nuevoMundo({ srv: srv, pagina: 3 }));
    await reposo(b);
    var v = b.D.venta(r.venta.id);
    assert.equal(v.lineas.length, 1);
    assert.equal(b.D.pagadoVenta(r.venta.id), 800);
    assert.equal(b.D.pagos().length, 2);
    assert.equal(b.D.pago(p2.id).recibo, "REC-00002");
    eq(b.D.cola().huerfanas.lineas || {}, {});
    eq(b.D.cola().huerfanas.pagos || {}, {});
    assert.equal(b.D.variante(V1).variante.existencias, a.D.variante(V1).variante.existencias);
  }
);

prueba(
  "Cliente de antes (CL-0000): recibe su UUID una vez, su alta va primero y la venta depende de ella",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    m.srv.desconectado = true;
    var r1 = ventaDe(m, 1, { clienteId: "CL-0000" }),
      r2 = ventaDe(m, 1, { clienteId: "CL-0000" });
    await asentar(m);
    eq(
      ops(m).map(function (o) {
        return o.accion;
      }),
      ["aplicar", "venta.confirmar", "venta.confirmar"],
      "un solo alta del cliente"
    );
    var rid = ops(m)[0].id;
    assert.match(rid, /^[0-9a-f-]{36}$/);
    assert.equal(ops(m)[0].version_base, 0);
    assert.equal(ops(m)[1].cambios.cliente_id, rid);
    assert.equal(ops(m)[2].cambios.cliente_id, rid);
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id);
    assert.equal(m.D.venta(r1.venta.id).clienteId, "CL-0000", "lo local conserva su identificador");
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
      "la lectura no crea un duplicado del cliente de antes"
    );
  }
);

prueba(
  "Producto y presentación nuevos: alta de producto, de variante (precio, costo, atributos) y la venta que la usa viajan en orden",
  async function () {
    var m = await arrancar(nuevoMundo());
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
    assert.match(vid, /^[0-9a-f-]{36}$/, "la presentación nueva nace con UUID");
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
    assert.equal(ops(m)[1].depende_de[0], ops(m)[0].op_id, "la presentación espera a su producto");
    assert.ok(ops(m)[2].depende_de.indexOf(ops(m)[1].op_id) >= 0, "la venta espera a la presentación");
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
    assert.ok(x.remota && x.version === 1, "la presentación quedó marcada como existente en Routero");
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

prueba(
  "Producto de antes (sin UUID): queda solo local, a la vista, y su venta también; sin operación ni pérdida",
  async function () {
    var m = await arrancar(nuevoMundo());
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

prueba(
  "Editar precio y atributos de una presentación: solo viaja lo que cambió, el otro dispositivo lo recibe y un choque queda para conciliar",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(a);
    var b = await arrancar(nuevoMundo({ srv: srv }));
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
    assert.equal(b.D.precioPara(C1, V1).precio, 1500, "el POS del otro dispositivo ya vende al precio nuevo");
    // sin cambios no hay operación
    a.D.guardarProducto(a.LP.util.clonar(a.D.producto(P1)));
    await asentar(a);
    assert.equal(
      srv.llamadas.filter(function (l) {
        return l.nombre === "routero_variante_guardar";
      }).length,
      1
    );
    // choque: b edita sin haber leído lo que a cambió después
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
    assert.equal(b.D.variante(V1).variante.precio, 1700, "lo local se conserva");
    assert.equal(srv.t.variantes[V1].precio_centavos, 1600);
    assert.equal(op.servidor.version, 3, "la fila vigente quedó a un lado");
    await b.S.resolver(op.op_id, "mio");
    await b.S.sincronizar();
    assert.equal(ops(b).length, 0);
    assert.equal(srv.t.variantes[V1].precio_centavos, 1700);
    // desactivar una presentación (activo=false) se propaga; quitarla del producto la borra en el servidor (y en el otro dispositivo)
    var pc = b.LP.util.clonar(b.D.producto(P1));
    pc.variantes = pc.variantes.filter(function (x) {
      return x.id !== V2;
    });
    b.D.guardarProducto(pc);
    await asentar(b);
    assert.equal(srv.t.variantes[V2], undefined, "la presentación se borró en el servidor");
    assert.equal(ops(b).length, 0);
    await a.S.sincronizar();
    assert.ok(!a.D.variante(V2), "el otro dispositivo la quitó por la lápida");
  }
);

prueba(
  "Quien no es dueño no edita presentaciones en Routero (queda solo local, a la vista); despacho sí mueve inventario y el vendedor no",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    var d = await arrancar(
      nuevoMundo({
        srv: srv,
        sesion: {
          rol: "despacho",
          empresaId: EMP,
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
    var v = await arrancar(
      nuevoMundo({
        srv: srv,
        sesion: {
          rol: "vendedor",
          empresaId: EMP,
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

prueba(
  "Inventario: entrada y conteo físico viajan como movimientos con el mismo id; las existencias no se cuentan dos veces y el otro dispositivo coincide",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(a);
    var b = await arrancar(nuevoMundo({ srv: srv }));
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
    assert.equal(a.D.variante(V1).variante.existencias, 112, "el eco del servidor no suma otra vez");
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
      "un solo movimiento local, no uno local y otro del servidor"
    );
    await b.S.sincronizar();
    assert.equal(b.D.variante(V1).variante.existencias, 112);
    assert.equal(b.D.variante(V2).variante.existencias, 3);
    // conteo físico: el conteo fija la existencia por diferencia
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
    assert.equal(b.D.variante(V1).variante.existencias, 90, "el ajuste llegó al otro dispositivo");
    // un conteo sin diferencia no manda nada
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
    // devolución
    a.D.devolucion(V1, 2, "Devolvieron 2");
    await asentar(a);
    await b.S.sincronizar();
    assert.equal(b.D.variante(V1).variante.existencias, 92);
    // si el servidor lo rechaza queda a la vista en el panel (rechazada) y el dispositivo vuelve a lo del servidor (bug #31)
    a.D.recibirMercancia([{ varianteId: V1, cajas: 4 }], "x");
    delete srv.t.variantes[V1]; // la presentación desapareció del servidor
    await asentar(a);
    var rech = ops(a).filter(function (o) {
      return o.accion === "inventario.registrar";
    })[0];
    assert.equal(rech.estado, "rechazada");
    assert.match(rech.error, /variante invalida/);
    assert.match(a.S.texto(), /rechazo/);
    assert.equal(
      a.D.variante(V1).variante.existencias,
      92,
      "la entrada rechazada se deshizo: las existencias son las del servidor"
    );
  }
);

prueba(
  "Entrada sobre una presentación nueva espera a su alta; con costo nuevo también sale el cambio de variante",
  async function () {
    var m = await arrancar(nuevoMundo());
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
    assert.ok(ops(m)[2].depende_de.indexOf(ops(m)[1].op_id) >= 0, "el inventario espera al alta de la presentación");
    assert.equal(ops(m)[3].cambios.costo_centavos, 500);
    assert.equal(ops(m)[3].version_base, null, "la edición espera la versión que devuelva el alta");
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

prueba(
  "Camiones: alta con UUID, chofer elegido de la lista del equipo, ruta futura pasa al chofer nuevo y la baja se propaga",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    srv.choferes.push({ usuario_id: "a0000000-0000-4000-8000-0000000000c6", correo: "chofer2@x.com" });
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(a);
    var b = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(b);
    var lista = await a.S.choferes();
    eq(
      lista.map(function (x) {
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
    srv.desconectado = false; // sin red: la última lista
    // una ruta futura del camión con su chofer actual
    var fecha = a.LP.util.sumarDias(a.LP.util.hoy(), 3);
    var r = ventaDe(a, 1, { entrega: { fecha: fecha, camionId: CAM } });
    await asentar(a);
    var rutaId = Object.keys(srv.t.rutas)[0];
    assert.equal(srv.t.rutas[rutaId].chofer_id, CHO);
    // asignar el otro chofer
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
      srv.t.rutas[rutaId].chofer_id,
      "a0000000-0000-4000-8000-0000000000c6",
      "la ruta de la fecha futura pasó al chofer nuevo"
    );
    await b.S.sincronizar();
    assert.equal(
      b.D.config().camiones.filter(function (x) {
        return x.id === CAM;
      })[0].choferId,
      "a0000000-0000-4000-8000-0000000000c6"
    );
    // quitar el chofer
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
    // camión nuevo (UUID) y camión de antes ("CAM-1"): este último se activa con un id nuevo y arrastra sus entregas
    var cfgViejo = a.D.config();
    cfgViejo.camiones.push({ id: "CAM-1", nombre: "Camión 1", capacidad: 450 });
    a.D.guardarConfig(cfgViejo);
    await asentar(a); // un camión de antes de Routero
    var uno = a.D.config().camiones.filter(function (x) {
      return x.id === "CAM-1";
    })[0];
    assert.ok(uno, "el camión de antes sigue en la lista local");
    assert.equal(
      ops(a).filter(function (o) {
        return o.entidad === "camiones";
      }).length,
      0,
      "no se sube mientras no se active"
    );
    var v2 = ventaDe(a, 1, { entrega: { fecha: fecha, camionId: "CAM-1" } });
    await asentar(a);
    var nuevoId = a.D.nuevoId("CAM-");
    assert.ok(a.D.renombrarCamion("CAM-1", nuevoId));
    await asentar(a);
    assert.equal(a.D.venta(v2.venta.id).entrega.camionId, nuevoId);
    assert.equal(srv.t.camiones[nuevoId].datos.nombre, "Camión 1");
    assert.equal(srv.t.camiones[nuevoId].datos.capacidad, 450);
    var cfg2 = a.D.config();
    cfg2.camiones.push({ id: a.D.nuevoId("CAM-"), nombre: "Camión 9", capacidad: 300 });
    var nuevo9 = cfg2.camiones[cfg2.camiones.length - 1].id;
    a.D.guardarConfig(cfg2);
    await asentar(a);
    assert.equal(srv.t.camiones[nuevo9].datos.nombre, "Camión 9");
    assert.equal(srv.t.camiones[nuevo9].version, 1);
    // baja: se desactiva en el servidor y el otro dispositivo lo quita de su lista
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
      "el camión dado de baja sale de la lista del otro dispositivo"
    );
    // despacho puede asignar chofer; el vendedor no genera operaciones de camiones
    var vend = await arrancar(
      nuevoMundo({
        srv: srv,
        sesion: {
          rol: "vendedor",
          empresaId: EMP,
          usuarioId: "a0000000-0000-4000-8000-0000000000e3",
          nombre: "Ven",
          correo: "v@x.com",
          empresa: "E",
        },
      })
    );
    await reposo(vend);
    var cv = vend.D.config();
    cv.camiones[0].nombre = "Cambiado";
    vend.D.guardarConfig(cv);
    await asentar(vend);
    assert.equal(
      ops(vend).filter(function (o) {
        return o.entidad === "camiones";
      }).length,
      0
    );
  }
);

prueba(
  "Chofer: recibe las ventas (con líneas y cobros) y los clientes de las paradas de SU ruta, nada más, y las lápidas al quitarle una parada",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    var CHO2 = "a0000000-0000-4000-8000-0000000000c6",
      C2 = "c0000000-0000-4000-8000-000000000002";
    srv.poner("clientes", C2, {
      version: 1,
      datos: { nombre: "Tienda Dos", direccion: "Calle 2", telefono: "2155550102" },
    });
    var d = await arrancar(nuevoMundo({ srv: srv }));
    await reposo(d);
    var fecha = d.LP.util.sumarDias(d.LP.util.hoy(), 2);
    var v1 = ventaDe(d, 2, {
      clienteId: C1,
      pago: { metodo: "Efectivo", recibido: 700 },
      entrega: { fecha: fecha, camionId: CAM },
    });
    var v2 = ventaDe(d, 1, { clienteId: C2, entrega: { fecha: fecha, camionId: CAM } });
    var v3 = ventaDe(d, 1, { clienteId: C2, entrega: { fecha: fecha, camionId: "" } }); // sin ruta: el chofer no la ve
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
    var c = await arrancar(
      nuevoMundo({
        srv: srv,
        sesion: {
          rol: "chofer",
          empresaId: EMP,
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
    assert.equal(c.D.pagadoVenta(v1.venta.id), 700);
    assert.equal(c.D.venta(v1.venta.id).ticket, d.D.venta(v1.venta.id).ticket);
    assert.equal(c.D.venta(v1.venta.id).entrega.camionId, CAM);
    assert.equal(c.D.venta(v1.venta.id).entrega.estado, "pendiente");
    assert.ok(c.D.cliente(C1) && c.D.cliente(C2), "los clientes de sus paradas");
    assert.equal(c.D.cliente(C1).nombre, "Tienda Uno");
    assert.equal(c.D.movimientos().length, 0, "nada de inventario");
    assert.ok(!c.D.venta(v3.venta.id), "ni las ventas de otras rutas");
    assert.ok(
      !c.D.producto(P1) ||
        !c.D.producto(P1).variantes.some(function (x) {
          return x.remota;
        }),
      "ni el catálogo de Routero"
    );
    assert.ok(c.D.paradas(fecha, CAM).length === 2, "la ruta de hoy se arma completa");
    // the driver can't move a stop: the route is saved only with ruta:editar, so the move would stay on the device and come back
    // after a reload (tester, Dec 20). Nothing changes and nothing is queued.
    var colaAntes = ops(c).length;
    // this harness has no 06-permisos.js: the driver template (no ruta:editar) is given here, as LP.permisos does in the app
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
    assert.equal(c.D.venta(v1.venta.id).entrega.fecha, fecha);
    assert.equal(ops(c).length, colaAntes);
    delete c.LP.permisos;
    // el chofer marca una entrega y cobra el saldo: viaja y vuelve sin duplicar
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
    var entregaPendiente = ops(c).find(function (o) {
      return o.entidad === "paradas";
    });
    assert.equal(entregaPendiente.cambios.firma, png);
    assert.equal(entregaPendiente.cambios.recibido_por, "Luis");
    assert.equal(c.D.venta(v1.venta.id).entrega.firma, png);
    assert.ok(!c.D.venta(v1.venta.id).firma, "la firma de venta no se sustituye");
    var opId = entregaPendiente.op_id;
    await c.S.sincronizar(); // sigue sin red: la operación espera en memoria con el mismo op_id
    var enEspera = c.D.venta(v1.venta.id).entrega;
    assert.equal(enEspera.estado, "entregado");
    assert.equal(enEspera.firma, png);
    assert.equal(enEspera.recibidoPor, "Luis");
    assert.equal(enEspera.firmaNombre, "Luis");
    var operacionEnEspera = ops(c).find(function (o) {
      return o.entidad === "paradas";
    });
    assert.equal(operacionEnEspera.op_id, opId);
    assert.equal(operacionEnEspera.cambios.firma, png);
    assert.equal(operacionEnEspera.cambios.recibido_por, "Luis");
    srv.desconectado = false;
    await c.S.sincronizar();
    var saldo = c.D.saldoVenta(c.D.venta(v1.venta.id));
    c.D.registrarPago({ clienteId: C1, monto: saldo, metodo: "Efectivo" });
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
    assert.equal(c.D.pagadoVenta(v1.venta.id), c.D.venta(v1.venta.id).total);
    assert.equal(c.D.pagos().length, 2);
    await d.S.sincronizar();
    assert.equal(d.D.pagadoVenta(v1.venta.id), d.D.venta(v1.venta.id).total);
    assert.equal(d.D.venta(v1.venta.id).entrega.firma, png);
    assert.equal(d.D.venta(v1.venta.id).entrega.recibidoPor, "Luis");
    assert.equal(d.D.venta(v1.venta.id).entrega.firmaNombre, "Luis");
    assert.ok(!d.D.venta(v1.venta.id).firma);
    c.D.actualizarEntrega(v1.venta.id, { estado: "entregado", recibidoPor: "Luis" });
    await asentar(c);
    await d.S.sincronizar();
    assert.equal(d.D.venta(v1.venta.id).entrega.firma, png, "confirmar sin firma nueva conserva la anterior");
    // el despacho le quita la parada de la venta 2: el chofer recibe la lápida (venta, líneas y el cliente 2 que ya nadie de su ruta usa)
    d.D.actualizarEntrega(v2.venta.id, { camionId: "" });
    await asentar(d);
    await d.S.sincronizar();
    await c.S.sincronizar();
    assert.ok(!c.D.venta(v2.venta.id), "la venta quitada de su ruta desapareció de su teléfono");
    assert.ok(c.D.venta(v1.venta.id), "la otra sigue");
    assert.ok(!c.D.cliente(C2), "su cliente también");
    assert.ok(c.D.cliente(C1), "el cliente que sigue en su ruta se queda");
    assert.equal(Object.keys(c.D.cola().paradas).length, 1);
    // se la devuelven: vuelve completa aunque sus filas sean viejas
    d.D.actualizarEntrega(v2.venta.id, { camionId: CAM });
    await asentar(d);
    await d.S.sincronizar();
    await c.S.sincronizar();
    assert.ok(
      c.D.venta(v2.venta.id) && c.D.venta(v2.venta.id).lineas.length === 1 && c.D.cliente(C2),
      "la venta vuelve con sus líneas y su cliente"
    );
    void CHO2;
    void v3;
  }
);

prueba("Un cobro repartido entre dos tickets genera un abono por ticket y recibos del servidor", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  var a = ventaDe(m, 1),
    b = ventaDe(m, 2); // 1000 y 2000
  await m.S.sincronizar();
  m.srv.desconectado = true; // para ver la cola antes de que salga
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
});

prueba(
  "Signed in, a payment larger than the tickets' balance is refused: the server keeps no customer credit",
  async function () {
    // tester, Dec 18: $100 against a $50 ticket with "leave $50 as credit" showed $100 until the sync; after a reload the
    // receipt said $50 and the credit was gone, because only the amounts applied to tickets reach the server
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    ventaDe(m, 1);
    await m.S.sincronizar();
    var saldo = m.D.saldoCliente(C1);
    assert.ok(saldo > 0);
    var antes = m.D.pagos().length;
    assert.throws(function () {
      m.D.registrarPago({ clienteId: C1, monto: saldo + 5000, metodo: "Efectivo", aFavor: true });
    }, /saldo a favor|customer credit/);
    assert.equal(m.D.pagos().length, antes, "nothing was saved");
    assert.equal(
      ops(m).filter(function (o) {
        return o.accion === "abono.registrar";
      }).length,
      0
    );
    m.D.registrarPago({ clienteId: C1, monto: saldo, metodo: "Efectivo" });
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0, "the exact balance still goes through");
  }
);

prueba(
  "Anular: pide motivo, espera a la venta, el servidor revierte y el inventario no se cuenta dos veces",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var r = ventaDe(m, 3, { pago: { metodo: "Efectivo", recibido: 1000 } });
    assert.equal(m.D.variante(V1).variante.existencias, 97);
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(m.D.variante(V1).variante.existencias, 97, "su propia venta no se descuenta otra vez");
    assert.throws(function () {
      m.D.anularVenta(r.venta.id, "  ");
    }, /motivo/);
    assert.equal(m.D.venta(r.venta.id).estado, "abierta", "el rechazo del motivo no deja la venta a medias");
    assert.equal(ops(m).length, 0);
    m.srv.desconectado = true;
    m.D.anularVenta(r.venta.id, "El cliente canceló");
    await asentar(m);
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].accion, "venta.anular");
    assert.equal(m.D.variante(V1).variante.existencias, 100);
    assert.throws(function () {
      m.D.anularPago(r.pago.id);
    }, /anulando la venta/);
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.ventas[r.venta.id].estado, "anulada");
    assert.equal(m.srv.t.ventas[r.venta.id].motivo_anulacion, "El cliente canceló");
    assert.equal(m.D.variante(V1).variante.existencias, 100, "la reversión del servidor no se suma otra vez");
    assert.equal(m.D.pago(r.pago.id).anulado, true, "el cobro queda anulado como en el servidor");
    assert.equal(m.D.saldoVenta(m.D.venta(r.venta.id)), 0);
  }
);

prueba("Rutas: una ruta por camión y día, espera a las ventas y las ediciones sin enviar se juntan", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.desconectado = true;
  var a = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } }),
    b = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await asentar(m);
  var opVenta = function (v) {
    return ops(m).filter(function (o) {
      return o.accion === "venta.confirmar" && o.id === v.venta.id;
    })[0].op_id;
  };
  // la parada viaja DENTRO de cada venta (asignar): no hay operación de ruta aparte, y el vendedor sin ruta:editar también asigna su camión
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "ruta.guardar";
    }).length,
    0,
    "ninguna operación de ruta: la parada va dentro de la venta"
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
  assert.equal(asa.ruta_id, asb.ruta_id, "una ruta por camión y día");
  assert.notEqual(asa.parada_id, asb.parada_id);
  m.D.moverParada(b.venta.id, -1);
  m.srv.desconectado = true;
  await asentar(m);
  assert.equal(
    ops(m).filter(function (o) {
      return o.accion === "ruta.guardar";
    }).length,
    1,
    "reordenar sí es una edición de ruta"
  );
  assert.ok(
    ops(m)
      .filter(function (o) {
        return o.accion === "ruta.guardar";
      })[0]
      .depende_de.indexOf(opVenta(a)) >= 0,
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
  // estado de la parada: entregada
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
  // conflicto de ruta: otra persona la cambió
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
  assert.equal(rc.estado, "conflicto", "la ruta cambió en el servidor: queda para conciliar");
  assert.equal(rc.servidor.version, 5);
});

prueba("Modo local intacto: sin sesión de Routero no hay cola, ni UUID, ni llamadas", async function () {
  var m = await arrancar(nuevoMundo({ loginInactivo: true, sesion: null }));
  assert.equal(m.S.activo(), false);
  m.srv.sembrar();
  var cli = m.D.guardarCliente({ nombre: "Local", direccion: "x", telefono: "", preciosEspeciales: {} });
  assert.match(cli.id, /^CL-\d+$/, "el modo local conserva sus identificadores");
  // un producto local con variante (no hay catálogo de Routero)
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
  assert.equal(m.D.venta(r.venta.id).estado, "anulada", "la copia en memoria sigue siendo la de siempre");
  assert.equal(m.D.guardarCliente({ id: cli.id, nombre: "Local 2" }).nombre, "Local 2");
});

prueba("Otra empresa o cuenta en el mismo dispositivo: no se mezclan ni se reenvían operaciones", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  m.srv.desconectado = true;
  ventaDe(m, 1);
  await asentar(m);
  m.srv.desconectado = false;
  assert.equal(ops(m)[0].empresa_id, EMP);
  // misma empresa, otra cuenta: la operación no sale con otra identidad
  m.sesion = {
    rol: "vendedor",
    empresaId: EMP,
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
  // otra empresa: el dispositivo ya pertenece a la primera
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
  var antes = ops(m).length;
  m.D.guardarCliente({ nombre: "No debe encolarse", direccion: "x" });
  assert.equal(ops(m).length, antes);
});

prueba("Disparadores: Realtime y reconexión llaman a sincronizar; no hay intervalo (sin sondeo)", async function () {
  var m = await arrancar(nuevoMundo());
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
    "la señal de Realtime dispara la lectura"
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
  assert.equal(m.intervalos.length, 0, "ningún setInterval: las actualizaciones llegan por eventos");
});

prueba("Sesión ausente: no envía ni rechaza la cola; al entrar conserva el op_id", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.desconectado = true;
  m.D.guardarCliente({ nombre: "Pendiente", direccion: "Av 1" });
  await asentar(m);
  var id = ops(m)[0].op_id,
    pedidas = 0,
    auth = null;
  m.LP.login.cliente().auth = {
    getSession: async function () {
      return { data: { session: auth } };
    },
  };
  m.LP.login.reautenticar = function () {
    pedidas++;
  };
  m.srv.desconectado = false;
  m.srv.llamadas.length = 0;
  await m.S.sincronizar();
  assert(pedidas > 0);
  assert.equal(m.srv.llamadas.length, 0);
  assert.equal(ops(m)[0].estado, "pendiente");
  assert.equal(ops(m)[0].op_id, id);
  auth = { user: { id: USR } };
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
});

prueba("42501 sin sesión y 401 revocado no convierten el cambio en rechazo definitivo", async function () {
  for (var estado of [403, 401]) {
    var m = await arrancar(nuevoMundo()),
      sb = m.LP.login.cliente(),
      rpcOriginal = sb.rpc,
      perdida = false,
      pedidas = 0;
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Sin perder", direccion: "Av 2" });
    await asentar(m);
    m.srv.desconectado = false;
    sb.auth = {
      getSession: async function () {
        return { data: { session: perdida ? null : { user: { id: USR } } } };
      },
    };
    m.LP.login.reautenticar = function () {
      pedidas++;
    };
    sb.rpc = function (fn, args) {
      if (fn === "routero_aplicar")
        return {
          abortSignal: async function () {
            perdida = estado === 403;
            return { error: { code: "42501", message: "permission denied" }, status: estado };
          },
        };
      return rpcOriginal(fn, args);
    };
    await m.S.sincronizar();
    assert(pedidas > 0);
    assert.equal(ops(m)[0].estado, "pendiente");
  }
});

prueba("Foto rechazada no bloquea un cambio independiente y 42501 con sesión sí es rechazo", async function () {
  var m = await arrancar(nuevoMundo());
  m.srv.desconectado = true;
  m.D.guardarCliente({ nombre: "Foto mala", direccion: "Av 3" });
  m.D.guardarCliente({ nombre: "Independiente", direccion: "Av 4" });
  await asentar(m);
  var mala = ops(m)[0].op_id;
  m.LP.fotosStorage = {
    prepararOperacion: async function (c, op) {
      if (op.op_id === mala) {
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

prueba("A rejected offline custom field retains its queued payload without automatic retry", async function () {
  var m = await arrancar(nuevoMundo()),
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
function conValidacionCampos(m, defs) {
  var sb = m.LP.login.cliente(),
    original = sb.rpc,
    estado = { aplicar: 0, orden: [] };
  sb.rpc = function (name, args) {
    if (name === "routero_aplicar" && args.p_cambios && args.p_cambios.campos && !m.srv.desconectado) {
      estado.aplicar++;
      var mal = Object.keys(args.p_cambios.campos).filter(function (k) {
        return !defs[k];
      });
      if (mal.length) {
        estado.orden.push("rechazo");
        return {
          abortSignal: async function () {
            return { error: { code: "22023", message: "undefined custom-field id for " + args.p_entidad } };
          },
        };
      }
      estado.orden.push("valor");
    }
    return original.apply(this, arguments);
  };
  return estado;
}
function loginConPersonalizacion(m, defs, estado, pend) {
  var L = m.LP.login;
  L.pendiente = pend;
  L.subidas = 0;
  L.sinRed = false;
  L.personalizacionLista = async function () {
    if (!L.pendiente) return true;
    if (L.sinRed) return false;
    L.subidas++;
    estado.orden.push("personalizacion");
    defs.fnew1 = true;
    L.pendiente = false;
    await m.S.definicionesCambiaron(); // lo que hace subirPersonalizacion al terminar bien
    return true;
  };
}
prueba(
  "Offline owner defines a field and saves a value: personalization goes up before the value and the op is applied",
  async function () {
    var m = await arrancar(nuevoMundo()),
      defs = {},
      estado = conValidacionCampos(m, defs);
    loginConPersonalizacion(m, defs, estado, true);
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Offline owner", direccion: "Av 1", campos: { fnew1: "kept" } });
    m.D.guardarCliente({ nombre: "No fields", direccion: "Av 2" });
    await asentar(m);
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.deepEqual(estado.orden, ["personalizacion", "valor"], JSON.stringify(estado.orden));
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
prueba(
  "A failed personalization upload leaves value ops pending (not sent); ops without campos are not delayed; retried next sync",
  async function () {
    var m = await arrancar(nuevoMundo()),
      defs = {},
      estado = conValidacionCampos(m, defs);
    loginConPersonalizacion(m, defs, estado, true);
    m.LP.login.sinRed = true;
    m.D.guardarCliente({ nombre: "Waits", direccion: "Av 1", campos: { fnew1: "v" } });
    m.D.guardarCliente({ nombre: "Free", direccion: "Av 2" });
    await asentar(m);
    await m.S.sincronizar();
    assert.equal(estado.aplicar, 0, "the value op was not sent");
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
prueba(
  "An op rejected for custom fields is retried (new op id) after the definitions arrive and then applies",
  async function () {
    var m = await arrancar(nuevoMundo()),
      defs = {},
      estado = conValidacionCampos(m, defs);
    m.D.guardarCliente({ nombre: "Rejected first", direccion: "Av 1", campos: { fnew1: "x" } });
    await asentar(m);
    var id0 = ops(m)[0] && ops(m)[0].op_id;
    await m.S.sincronizar();
    assert.equal(ops(m)[0].estado, "rechazada");
    assert.equal(ops(m)[0].op_id, id0);
    await m.S.sincronizar();
    assert.equal(estado.aplicar, 1, "no automatic retry while definitions are unchanged");
    defs.fnew1 = true; // the definitions reach this device (fetch or upload)
    assert.equal(await m.S.definicionesCambiaron(), 1);
    await reposo(m);
    assert.equal(ops(m).length, 0, "applied and removed from the queue");
    assert.deepEqual(
      Object.values(m.srv.t.clientes).find(function (x) {
        return x.datos.nombre === "Rejected first";
      }).datos.campos,
      { fnew1: "x" }
    );
    assert.equal(estado.aplicar, 2);
  }
);
prueba("Custom-field retries are capped at 3 per op and ignore other rejections", async function () {
  var m = await arrancar(nuevoMundo()),
    defs = {},
    estado = conValidacionCampos(m, defs);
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
  var nunca = function () {
    return ops(m).find(function (o) {
      return o.cambios.nombre === "Never defined";
    });
  };
  var ids = [nunca().op_id];
  for (var i = 0; i < 5; i++) {
    await m.S.definicionesCambiaron();
    await reposo(m);
    if (nunca().op_id !== ids[ids.length - 1]) ids.push(nunca().op_id);
  }
  assert.equal(estado.aplicar, 4, "1 original + 3 retries");
  assert.equal(ids.length, 4);
  assert.equal(new Set(ids).size, 4, "each retry has a new op id");
  assert.equal(nunca().estado, "rechazada");
  assert.equal(nunca().reintentosCampos, 3);
  assert.equal(await m.S.definicionesCambiaron(), 0);
  var otra = ops(m).find(function (o) {
    return o.cambios.nombre === "Other rejection";
  });
  assert.equal(otra.estado, "rechazada");
  assert(!otra.reintentosCampos, "a non custom-field rejection is never retried");
});
prueba(
  "Subscription restriction preserves operation ID and pending data, continues reads and retries after reactivation",
  async function () {
    var m = await arrancar(nuevoMundo()),
      sb = m.LP.login.cliente(),
      original = sb.rpc,
      limitado = true,
      descargas = 0;
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Keep subscription pending", direccion: "Av pending" });
    await asentar(m);
    var id = ops(m)[0].op_id;
    m.srv.desconectado = false;
    sb.rpc = function (fn, args) {
      if (fn === "routero_cambios_desde") descargas++;
      if (fn === "routero_aplicar" && limitado)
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
    assert(descargas > 0, "reads continue while writes are restricted");
    limitado = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
  }
);

prueba(
  "Write errors are announced once through LP.ui.avisoServidor (read-only subscription retried every cycle)",
  async function () {
    var m = await arrancar(nuevoMundo()),
      sb = m.LP.login.cliente(),
      original = sb.rpc,
      limitado = true,
      avisos = [];
    m.LP.ui = {
      avisoServidor: function (e) {
        avisos.push({ code: e.code, message: e.message });
      },
    };
    m.srv.desconectado = true;
    m.D.guardarCliente({ nombre: "Read only customer", direccion: "Av 1" });
    await asentar(m);
    m.srv.desconectado = false;
    assert.equal(avisos.length, 0, "an offline device is not a server rejection: nothing is announced");
    sb.rpc = function (fn, args) {
      if (fn === "routero_aplicar" && limitado)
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
    assert.equal(avisos.length, 1, "the same failure of the same operation is announced once, not every cycle");
    assert.equal(avisos[0].code, "P0402");
    assert.match(avisos[0].message, /Subscription is read-only/);
    limitado = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(avisos.length, 1, "nothing more once the writes go through");
  }
);
prueba("A definitive server rejection of a write is announced with the server's message", async function () {
  var m = await arrancar(nuevoMundo()),
    avisos = [];
  m.srv.sembrar();
  await m.S.sincronizar();
  m.LP.ui = {
    avisoServidor: function (e) {
      avisos.push(e.message);
    },
  };
  m.srv.rechazos.aplicar = "customer is locked";
  var c = m.D.cliente(C1);
  c.telefono = "215-555-0001";
  m.D.guardarCliente(c);
  await asentar(m);
  assert.deepEqual(avisos, ["customer is locked"]);
});

prueba(
  "Campos personalizados: los valores (por id del campo) viajan con el cliente y el producto solo cuando existen, y el otro dispositivo los recibe",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    // sin valores: ni el alta ni una edición mandan "campos" (la empresa que no los usa sincroniza lo de siempre)
    var c = m.D.cliente(C1);
    c.telefono = "215-555-0001";
    m.D.guardarCliente(c);
    await asentar(m);
    assert.ok(!("campos" in m.srv.t.clientes[C1].datos), "sin valores no hay clave campos");
    // con valores: viajan completos y solo cuando cambian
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
    assert.ok(!("campos" in ops(m)[0].cambios), "una edición de otro campo no reenvía los valores");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    // borrar todos los valores también se sincroniza ({} porque ya había)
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
    // lectura: otro dispositivo editó los valores del cliente y del producto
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

/* ---------------- Alerta de precio: presentación sin precio de lista y sin precio especial (20261126000200) ---------------- */
var V3 = "d0000000-0000-4000-8000-000000000003",
  DESP = "a0000000-0000-4000-8000-0000000000d2";
/** Servidor con una presentación SIN precio de lista (V3) y un dispositivo de despacho (sin venta:cambiar_precio) con el POS real cargado. */
async function mundoSinLista(opc) {
  opc = opc || {};
  var srv = crearServidor();
  srv.sembrar();
  srv.servidorViejo = !!opc.servidorViejo;
  srv.poner("variantes", V3, {
    version: 1,
    producto_id: P1,
    precio_centavos: null,
    datos: { tamano: "12 oz", sabor: "Sin precio", unidades: 24, sku: "CC12S" },
  });
  var m = await arrancar(
    nuevoMundo({
      srv: srv,
      sesion: { rol: "despacho", empresaId: EMP, usuarioId: DESP, nombre: "Desp", correo: "d@x.com", empresa: "E" },
    })
  );
  await m.S.sincronizar();
  await reposo(m);
  var puede = { "venta:cambiar_precio": !!opc.conPermiso };
  m.LP.permisos = {
    puede: function (k) {
      return !!puede[k];
    },
  };
  m.puede = puede;
  m.LP.ui = { IC: {} };
  m.LP.pantallas = {};
  require("vm").runInContext(
    require("fs").readFileSync(require("path").join(__dirname, "..", "public/js/21-pos.js"), "utf8"),
    m.ctx,
    { filename: "public/js/21-pos.js" }
  );
  return m;
}
function lineaPos(m, vid, precio, cajas) {
  var x = m.D.variante(vid);
  return {
    productoId: x.producto.id,
    varianteId: vid,
    descripcion: m.D.descripcion(x.producto, x.variante),
    cajas: cajas || 1,
    precio: precio,
    manual: true,
  };
}
/** Lo que hace el POS al confirmar: sella el origen de las líneas que fija quien vende y registra la venta. */
function confirmarComoPos(m, lineas, clienteId) {
  var b = {
    clienteId: clienteId || C1,
    tipo: "venta",
    lineas: JSON.parse(JSON.stringify(lineas)),
    entrega: { fecha: "2026-11-19", camionId: "" },
  };
  b.lineas.forEach(function (l) {
    if (m.LP.pos.precioPropio(b.clienteId, l.varianteId)) l.origenPrecio = "sin_lista";
    else delete l.origenPrecio;
  });
  return m.D.registrarVenta(b, null);
}

prueba(
  "POS: sin venta:cambiar_precio solo se escribe el precio de una presentación sin lista y sin especial; falta o 0 bloquea; el aviso nombra la línea",
  async function () {
    var m = await mundoSinLista(),
      POS = m.LP.pos;
    assert.equal(m.D.sinPrecioDeLista(C1, V3), true);
    assert.equal(m.D.sinPrecioDeLista(C1, V1), false);
    assert.equal(POS.precioPropio(C1, V3), true, "sin lista, sin especial, sin permiso: la escribe quien vende");
    assert.equal(POS.precioPropio(C1, V1), false, "con precio de lista no se escribe");
    m.puede["venta:cambiar_precio"] = true;
    assert.equal(
      POS.precioPropio(C1, V3),
      false,
      "con el permiso no es 'precio propio': ya podía cambiar cualquier precio"
    );
    m.puede["venta:cambiar_precio"] = false;
    var cl = m.D.cliente(C1);
    cl.preciosEspeciales = {};
    cl.preciosEspeciales[V3] = 500;
    m.D.guardarCliente(cl);
    assert.equal(m.D.sinPrecioDeLista(C1, V3), false);
    assert.equal(POS.precioPropio(C1, V3), false, "con precio especial de este cliente manda el especial");
    delete cl.preciosEspeciales[V3];
    m.D.guardarCliente(cl);
    // revisión del borrador: precio vacío o 0 bloquea (faltan), la línea es de precio propio, el aviso la nombra
    var vacio = lineaPos(m, V3, 0),
      con = lineaPos(m, V3, 777),
      lista = lineaPos(m, V1, 1000);
    var r = POS.revisarPrecios({ clienteId: C1, lineas: [vacio, lista] });
    assert.equal(r.faltan.length, 1);
    assert.equal(r.faltan[0], vacio);
    assert.equal(r.propias.length, 1);
    r = POS.revisarPrecios({ clienteId: C1, lineas: [con, lista] });
    assert.equal(r.faltan.length, 0);
    assert.equal(r.propias.length, 1);
    assert.equal(r.propias[0], con);
    var aviso = POS.avisoPrecioPropio(r.propias);
    assert.match(aviso, /sin precio de lista/);
    assert.match(aviso, /el dueño podrá verlo/);
    assert.ok(aviso.indexOf(con.descripcion) >= 0, aviso);
    m.LP.i18n.cambiar("en");
    aviso = POS.avisoPrecioPropio(r.propias);
    assert.match(aviso, /no list price/);
    assert.match(aviso, /the owner will be able to see it/);
    assert.ok(aviso.indexOf(con.descripcion) >= 0, aviso);
    m.LP.i18n.cambiar("es");
    assert.equal(
      POS.avisoPrecioPropio(POS.revisarPrecios({ clienteId: C1, lineas: [lista] }).propias),
      "",
      "sin líneas de precio propio no hay aviso"
    );
  }
);

prueba(
  "Origen del precio: la alerta ya está en la venta antes de que el servidor responda (sin conexión) y coincide con lo que el servidor registró",
  async function () {
    var m = await mundoSinLista();
    m.srv.desconectado = true;
    var r = confirmarComoPos(m, [lineaPos(m, V3, 777, 2), lineaPos(m, V1, 1000, 1)]);
    var v = r.venta;
    assert.equal(v.total, 2554);
    assert.equal(v.precioSinLista, true, "alerta local");
    assert.equal(v.lineas[0].origenPrecio, "sin_lista");
    assert.equal(v.lineas[1].origenPrecio, undefined, "la línea a precio de lista no se marca");
    await asentar(m);
    assert.equal(ops(m).length, 1, "encolada, sin perder nada");
    assert.equal(ops(m)[0].estado, "pendiente");
    assert.equal(m.D.venta(v.id).precioSinLista, true);
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var enServidor = Object.keys(m.srv.t.lineas_venta).map(function (k) {
      return m.srv.t.lineas_venta[k];
    });
    assert.equal(
      enServidor.filter(function (l) {
        return l.datos.origen_precio === "sin_lista" && l.precio_centavos === 777;
      }).length,
      1
    );
    assert.equal(
      enServidor.filter(function (l) {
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
    // la petición nunca lleva el origen: lo decide el servidor
    var enviada = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_venta_confirmar";
    })[0].args.p_venta;
    assert.ok(
      enviada.lineas.every(function (l) {
        return !("origen_precio" in l) && !("origen_precio" in (l.datos || {}));
      })
    );
  }
);

prueba(
  "Origen del precio: si el servidor registró otra cosa (la presentación ya tiene lista), manda el servidor",
  async function () {
    var m = await mundoSinLista();
    m.srv.desconectado = true;
    var v = confirmarComoPos(m, [lineaPos(m, V3, 777)]).venta;
    assert.equal(v.precioSinLista, true);
    m.srv.poner("variantes", V3, { precio_centavos: 777 }); // el dueño le puso precio de lista (el mismo) mientras no había conexión
    m.srv.desconectado = false;
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var vl = m.D.venta(v.id);
    assert.equal(vl.precioSinLista, false, "el servidor ya no la marca");
    assert.equal(vl.lineas[0].origenPrecio, "lista");
  }
);

prueba(
  "Otro dispositivo (el dueño) recibe la venta marcada y la línea con su origen por la lectura normal",
  async function () {
    var m = await mundoSinLista();
    confirmarComoPos(m, [lineaPos(m, V3, 777)]);
    await asentar(m);
    await reposo(m);
    assert.equal(ops(m).length, 0);
    var d = await arrancar(nuevoMundo({ srv: m.srv }));
    await d.S.sincronizar();
    await reposo(d); // dueño
    var vd = d.D.ventas().filter(function (x) {
      return x.tipo === "venta";
    })[0];
    assert.ok(vd, "el dueño recibe la venta");
    assert.equal(vd.precioSinLista, true);
    assert.equal(vd.lineas.length, 1);
    assert.equal(vd.lineas[0].origenPrecio, "sin_lista");
    assert.equal(vd.lineas[0].especial, false);
  }
);

prueba(
  "Servidor ANTERIOR a la migración: rechaza esa venta con 42501; sale por la vía de rechazadas con el mensaje de siempre y no se pierde nada",
  async function () {
    var m = await mundoSinLista({ servidorViejo: true });
    var antes = m.D.ventas().length;
    var r = confirmarComoPos(m, [lineaPos(m, V3, 777, 2)]);
    m.LP.login.cliente().auth = {
      getSession: async function () {
        return { data: { session: { user: { id: DESP } } } };
      },
    }; // sesión vigente: el 42501 es un rechazo real
    await asentar(m);
    await reposo(m);
    assert.equal(ops(m).length, 1, "la operación sigue en la cola");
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
    assert.equal(Object.keys(m.srv.t.ventas).length, 0, "el servidor viejo no guardó nada");
    var vl = m.D.venta(r.venta.id);
    assert.ok(vl, "la venta local sigue");
    assert.equal(m.D.ventas().length, antes + 1);
    assert.equal(vl.total, 1554);
    assert.equal(vl.lineas.length, 1);
    assert.equal(vl.lineas[0].precio, 777);
    assert.equal(vl.ticketProvisional, true);
    assert.equal(vl.precioSinLista, true, "la alerta local se queda: nada se confirmó");
    eq(
      ops(m)[0].cambios.lineas.map(function (l) {
        return l.precio_centavos;
      }),
      [777],
      "el contenido sigue completo para revisarlo o rehacerlo"
    );
  }
);

prueba(
  "La misma venta de quien SÍ tiene el permiso (el dueño en este simulador): origen 'manual', sin alerta",
  async function () {
    var srv = crearServidor();
    srv.sembrar();
    srv.poner("variantes", V3, {
      version: 1,
      producto_id: P1,
      precio_centavos: null,
      datos: { tamano: "12 oz", sabor: "Sin precio", unidades: 24, sku: "CC12S" },
    });
    var d = await arrancar(nuevoMundo({ srv: srv }));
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

prueba(
  "Movimientos de inventario antes que su presentación (esta se editó después): esperan, se aplican una vez y los de una presentación que nunca llega siguen retenidos",
  async function () {
    var srv = crearServidor();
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
    }); // editada DESPUÉS de sus movimientos
    srv.poner("movimientos", "mx-a", {
      version: 1,
      datos: {},
      variante_id: VX,
      unidades: 7,
      tipo: "entrada",
      creado_en: "2026-11-17T12:00:00Z",
    }); // su presentación nunca llega
    for (var pagina of [1, 2, 100]) {
      var m = await arrancar(nuevoMundo({ srv: srv, pagina: pagina, sinCompacto: true }));
      await reposo(m);
      assert.equal(m.D.variante(V9).variante.existencias, 42, "pagina " + pagina + ": 50 - 8, nada se pierde");
      assert.equal(m.D.variante(V1).variante.existencias, 100);
      assert.equal(
        m.D.movimientos().filter(function (x) {
          return x.varianteId === V9;
        }).length,
        2
      );
      var h = m.D.cola().huerfanas.movimientos || {};
      assert.ok(!h[V9], "lo retenido de V9 se soltó");
      assert.equal(h[VX].length, 1, "la presentación que no llega deja su movimiento retenido");
      assert.equal(m.D.cola().huerfanas.movimientos[VX].length, 1, "la retención se guarda en disco con el cursor");
      await m.S.sincronizar();
      await m.S.sincronizar();
      assert.equal(m.D.variante(V9).variante.existencias, 42, "leer de nuevo no los cuenta otra vez");
      assert.equal(
        m.D.movimientos().filter(function (x) {
          return x.varianteId === V9;
        }).length,
        2
      );
    }
    // la presentación llega más tarde: el movimiento retenido se aplica una sola vez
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

prueba(
  "Bug #31: el servidor rechaza definitivamente quitar un cliente o editar un producto: el dispositivo vuelve a lo del servidor (no si solo falla la red)",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    // sin red: la edición sigue aplicada y en cola (no se revierte nada)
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
    assert.equal(m.D.producto(P1).nombre, "Coca-Cola", "el producto vuelve al nombre del servidor");
    // quitar un cliente
    m.D.borrarCliente(C1);
    await asentar(m);
    var rech = ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.cambios.activo === false;
    })[0];
    assert.ok(rech, "la baja se encoló");
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(rech.estado, "rechazada");
    var c = m.D.cliente(C1);
    assert.ok(
      c && c.estadoCliente !== "Inactivo" && c.nombre === "Tienda Uno",
      "el cliente sigue, como en el servidor: " + JSON.stringify(c)
    );
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[EMP + "|" + USR], "la marca de relectura se consumió");
    // lo del servidor ya manda: un cambio posterior de otro dispositivo llega sin quedar "aparte"
    m.srv.rechazos.aplicar = null;
    m.srv.poner("productos", P1, { version: 2, datos: { nombre: "Coca-Cola Zero", activo: true } });
    await m.S.sincronizar();
    assert.equal(m.D.producto(P1).nombre, "Coca-Cola Zero");
    assert.equal(
      m.D.movimientos().filter(function (x) {
        return x.varianteId === V1;
      }).length,
      1,
      "releer las filas no cuenta dos veces las existencias"
    );
    assert.equal(m.D.variante(V1).variante.existencias, 100);
  }
);

prueba(
  "Audit B: a refused operation on one customer re-reads only that customer (one routero_filas call with its id, no read from revision 0)",
  async function () {
    var m = await arrancar(nuevoMundo()),
      clave = EMP + "|" + USR,
      C2 = "c0000000-0000-4000-8000-000000000002";
    m.srv.sembrar();
    m.srv.poner("clientes", C2, { version: 1, datos: { nombre: "Tienda Dos" } });
    await m.S.sincronizar();
    await reposo(m);
    var cursor = m.D.cola().cursores[clave];
    assert.ok(cursor > 0);
    var marca = m.srv.llamadas.length;
    m.srv.rechazos.aplicar = "permission denied";
    var c = m.LP.util.clonar(m.D.cliente(C1));
    c.nombre = "Cambio rechazado";
    m.D.guardarCliente(c);
    await asentar(m);
    await m.S.sincronizar();
    await reposo(m);
    var desde = m.srv.llamadas.slice(marca);
    var filas = desde.filter(function (l) {
      return l.nombre === "routero_filas";
    });
    assert.equal(filas.length, 1, "one targeted read");
    eq(
      { e: filas[0].args.p_entidad, ids: filas[0].args.p_ids, rev: filas[0].args.p_revision },
      { e: "clientes", ids: [C1], rev: 0 }
    );
    assert.ok(
      desde.every(function (l) {
        return l.nombre !== "routero_cambios_desde" || l.args.p_revision > 0;
      }),
      "no read of the whole company from revision 0"
    );
    assert.equal(m.D.cliente(C1).nombre, "Tienda Uno", "the customer is back to the server's row");
    assert.equal(m.D.cola().cursores[clave] >= cursor, true, "the cursor was not reset");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[clave], "the entry was consumed by the read");
    // a failed targeted read keeps the entry for the next cycle
    var orig = m.srv.cliente,
      falla = true;
    m.LP.login.cliente = function () {
      var cl = orig(m.sesion),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n === "routero_filas" && falla)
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
    assert.ok(m.D.cola().releer && m.D.cola().releer[clave].length === 1, "kept until the read works");
    falla = false;
    await m.S.sincronizar();
    assert.equal(m.D.cliente(C2).nombre, "Tienda Dos");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[clave]);
  }
);

prueba(
  "Audit B: a refused product deletion brings back the product and its variants by id (no full read)",
  async function () {
    var m = await arrancar(nuevoMundo()),
      clave = EMP + "|" + USR;
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var marca = m.srv.llamadas.length;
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
    var desde = m.srv.llamadas.slice(marca);
    var filas = desde.filter(function (l) {
      return l.nombre === "routero_filas";
    });
    assert.equal(filas.length, 1);
    eq({ e: filas[0].args.p_entidad, ids: filas[0].args.p_ids }, { e: "productos", ids: [P1] });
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
      desde.every(function (l) {
        return l.nombre !== "routero_cambios_desde" || l.args.p_revision > 0;
      })
    );
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[clave]);
  }
);

prueba(
  "Audit A2: the plan travels in the read: opening the company asks routero_acceso_plan once, a cycle never does; a refused write (P0402) asks it",
  async function () {
    var m = nuevoMundo(),
      crudo = m.LP.login.cliente;
    // 18-suscripciones awaits c.rpc(...) directly (the real client's builder is thenable): the fake builder gets a then
    m.LP.login.cliente = function () {
      var cl = crudo(),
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
    m.cargar("public/js/18-suscripciones.js");
    await arrancar(m);
    var llamadas = function () {
      return m.srv.llamadas.filter(function (l) {
        return l.nombre === "routero_acceso_plan";
      }).length;
    };
    assert.equal(llamadas(), 1, "opening the company");
    m.srv.sembrar();
    await m.S.sincronizar();
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(llamadas(), 1, "three cycles: no routero_acceso_plan call");
    assert.equal(m.LP.suscripciones.soloLectura(), false);
    m.srv.plan = { solo_lectura: true, estado: "vencida" };
    m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Tienda Uno" } });
    await m.S.sincronizar();
    assert.equal(m.LP.suscripciones.soloLectura(), true, "applied from the read");
    assert.equal(m.LP.suscripciones.actual().estado, "vencida");
    assert.equal(llamadas(), 1, "still no call");
    m.srv.plan = { solo_lectura: false, estado: "activa" };
    m.srv.poner("clientes", C1, { version: 5, datos: { nombre: "Tienda Uno" } });
    await m.S.sincronizar();
    assert.equal(m.LP.suscripciones.soloLectura(), false, "lifted by the next read");
    assert.equal(llamadas(), 1);
    // a refused write with P0402 does ask (the cycle did not read the plan for it)
    m.srv.rechazos.aplicar = "Subscription is read-only";
    m.srv.rechazos.codigoAplicar = "P0402";
    m.D.guardarCliente({ nombre: "Pendiente P0402", direccion: "Av 1" });
    await asentar(m);
    var intentos = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_aplicar";
    }).length;
    assert.ok(intentos >= 1);
    assert.equal(llamadas(), 1 + intentos, "P0402: one routero_acceso_plan call per refused attempt, none per cycle");
  }
);

prueba(
  "Audit E: every read hands the sync client's personalizacion_version to the login (the decision to refetch lives there); the sync client never fetches it itself",
  async function () {
    var m = nuevoMundo(),
      vistas = [];
    m.LP.login.personalizacionLeida = function (v) {
      vistas.push(v);
      return Promise.resolve();
    };
    await arrancar(m);
    m.srv.personalizacionVersion = 5;
    m.srv.sembrar();
    await m.S.sincronizar();
    assert.equal(vistas[vistas.length - 1], 5);
    assert.ok(
      m.srv.llamadas.every(function (l) {
        return l.nombre !== "routero_personalizacion";
      })
    );
  }
);

prueba(
  "Review: a targeted re-read that hits the page cap with more rows still to read keeps its entry for the next cycle",
  async function () {
    var m = await arrancar(nuevoMundo()),
      clave = EMP + "|" + USR;
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    var orig = m.srv.cliente,
      sinFin = true,
      llamadasFilas = 0;
    m.LP.login.cliente = function () {
      var cl = orig(m.sesion),
        rpc = cl.rpc;
      cl.rpc = function (n, a) {
        if (n === "routero_filas" && sinFin) {
          llamadasFilas++;
          return {
            abortSignal: async function () {
              // always one more page: the revision keeps growing and hay_mas stays true
              return { data: { estado: "ok", revision: llamadasFilas, hay_mas: true, cambios: [] } };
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
    assert.ok(llamadasFilas >= 200, "the read ran up to the page cap: " + llamadasFilas);
    assert.ok(
      m.D.cola().releer && m.D.cola().releer[clave] && m.D.cola().releer[clave].length === 1,
      "the entry stays: the read did not finish"
    );
    // the server answers normally again: the next cycle finishes the read and consumes the entry
    sinFin = false;
    m.srv.rechazos.aplicar = null;
    await m.S.sincronizar();
    assert.equal(m.D.cliente(C1).nombre, "Tienda Uno", "the rows are back as the server has them");
    assert.ok(!m.D.cola().releer || !m.D.cola().releer[clave], "consumed once the read completed");
  }
);

prueba(
  "Review: the plan a read brings belongs to the company that read was made for; a read in flight when the session switches is ignored",
  async function () {
    var m = nuevoMundo(),
      crudo = m.LP.login.cliente;
    m.LP.login.cliente = function () {
      var cl = crudo(),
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
    m.cargar("public/js/18-suscripciones.js");
    await arrancar(m);
    m.srv.sembrar();
    var vencido = { solo_lectura: true, estado: "vencida" };
    // direct: a plan for another company / person is not this session's
    m.LP.suscripciones.recibir(vencido, "e0000000-0000-4000-8000-000000000002", USR);
    assert.equal(m.LP.suscripciones.soloLectura(), false, "another company's plan is ignored");
    m.LP.suscripciones.recibir(vencido, EMP, "a0000000-0000-4000-8000-0000000000ff");
    assert.equal(m.LP.suscripciones.soloLectura(), false, "another person's plan is ignored");
    m.LP.suscripciones.recibir(vencido, EMP, USR);
    assert.equal(m.LP.suscripciones.soloLectura(), true, "the session's own plan is applied");
    m.LP.suscripciones.recibir({ solo_lectura: false, estado: "activa" }, EMP, USR);
    assert.equal(m.LP.suscripciones.soloLectura(), false);
    // through the real read: the answer arrives after the session moved to company B
    var abre,
      orig = m.LP.login.cliente;
    var gate = new Promise(function (ok) {
      abre = ok;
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
    m.srv.plan = vencido;
    m.srv.poner("clientes", C1, { version: 9, datos: { nombre: "Tienda Uno" } });
    var lectura = m.S.sincronizar();
    await reposo(m);
    m.sesion = {
      rol: "dueno",
      empresaId: "e0000000-0000-4000-8000-000000000002",
      usuarioId: USR,
      nombre: "Ana",
      empresa: "Empresa Dos",
    };
    abre();
    await lectura.catch(function () {});
    await reposo(m);
    assert.equal(m.LP.suscripciones.actual(), null, "company A's plan was not stored under company B");
    assert.equal(m.LP.suscripciones.soloLectura(), false);
  }
);

prueba(
  "Review: Realtime (re)connection notifies the screens that listen to the signal and reads; unsubscribing stops it (the real fan-out)",
  async function () {
    var m = await arrancar(nuevoMundo());
    m.srv.sembrar();
    await m.S.sincronizar();
    await reposo(m);
    assert.equal(typeof m.srv.suscrito, "function", "the client subscribed to the company's channel");
    var a = [],
      b = [];
    var quitarA = m.S.alSenal(function (p) {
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
    var carga = { new: { empresa_id: EMP, revision: 999999 } };
    m.srv.alSenal(carga);
    assert.equal(a[a.length - 1], carga);
    assert.equal(c3[c3.length - 1], carga);
    // after the way out, the listener is not called again by either path
    quitarA();
    var n = a.length;
    m.srv.alSenal(carga);
    m.srv.suscrito("SUBSCRIBED");
    assert.equal(a.length, n, "unsubscribed");
    assert.ok(c3.length >= 3, "the others keep listening");
  }
);

prueba(
  "Bug #31: una entrada de inventario rechazada se deshace en el dispositivo (movimiento y existencias)",
  async function () {
    var m = await arrancar(nuevoMundo());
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
    assert.equal(m.D.variante(V1).variante.existencias, 100, "las 5 cajas se devolvieron");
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
      "y se guardó en disco"
    );
  }
);

/* ---------------- Sync contract (docs/SYNC_CAMPOS_2026-12-03.md): exact key sets and round trips ---------------- */
var CLAVES_CLIENTE = [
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
var CLIENTE_COMPLETO = {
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

prueba(
  "Contract: a full customer sends exactly the contract keys and reads back equal on another device",
  async function () {
    var srv = crearServidor();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await a.S.sincronizar();
    await reposo(a);
    var cli = a.D.guardarCliente(Object.assign({}, CLIENTE_COMPLETO, { nombre: "  Bodega Completa  " }));
    await asentar(a);
    var datos = srv.t.clientes[cli.id].datos;
    eq(Object.keys(datos).sort(), CLAVES_CLIENTE);
    assert.equal(datos.nombre, "Bodega Completa", "strings are trimmed");
    assert.equal(datos.telefono_2, "(215) 555-0222");
    assert.equal(datos.estado_cliente, "En Pausa");
    assert.equal(datos.activo, true, "activo stays derived: En Pausa is not Inactivo");
    eq(datos.dias_fijos, [1, 3]);
    // another device reads the same record back, field by field
    var b = await arrancar(nuevoMundo({ srv: srv }));
    await b.S.sincronizar();
    await reposo(b);
    var lee = b.D.cliente(cli.id);
    Object.keys(CLIENTE_COMPLETO).forEach(function (k) {
      eq(lee[k], k === "nombre" ? "Bodega Completa" : CLIENTE_COMPLETO[k], k);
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

prueba("Contract: a product sends notas and aplica_soda_tax and reads them back", async function () {
  var srv = crearServidor();
  var a = await arrancar(nuevoMundo({ srv: srv }));
  srv.sembrar();
  await a.S.sincronizar();
  await reposo(a);
  var p = a.D.producto(P1);
  p.notas = "  Retornable  ";
  p.aplicaSodaTax = true;
  a.D.guardarProducto(p);
  await asentar(a);
  var datos = srv.t.productos[P1].datos;
  assert.equal(datos.notas, "Retornable");
  assert.strictEqual(datos.aplica_soda_tax, true);
  eq(Object.keys(datos).sort(), ["activo", "aplica_soda_tax", "nombre", "notas"], "an edit sends only what changed");
  // a new product sends the whole set
  var nuevo = a.D.guardarProducto({
    nombre: "Agua",
    categoria: "General",
    notas: "Fría",
    aplicaSodaTax: false,
    variantes: [],
  });
  await asentar(a);
  eq(Object.keys(srv.t.productos[nuevo.id].datos).sort(), [
    "activo",
    "aplica_soda_tax",
    "categoria",
    "foto",
    "nombre",
    "notas",
  ]);
  assert.strictEqual(srv.t.productos[nuevo.id].datos.aplica_soda_tax, false);
  var b = await arrancar(nuevoMundo({ srv: srv }));
  await b.S.sincronizar();
  await reposo(b);
  assert.equal(b.D.producto(P1).notas, "Retornable");
  assert.strictEqual(b.D.producto(P1).aplicaSodaTax, true);
  assert.equal(ops(b).length, 0);
});

prueba(
  "Contract: config sends the new top-level keys whole, never numeracion/modoToquePos/vendedorActual, and reads back equal",
  async function () {
    var srv = crearServidor();
    srv.poner("config", EMP, {
      version: 1,
      datos: { zonas: ["Servidor"], impuestos: { iva_pct: 7, iva_activo: true } },
    });
    var a = nuevoMundo({ srv: srv });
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
    var datos = srv.t.config[EMP].datos;
    CLAVES_CONFIG_NUEVAS.forEach(function (k) {
      assert.ok(k in datos, "missing " + k);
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
      assert.ok(!(k in datos), "must not be sent: " + k);
    });
    eq(datos.empresa, {
      aviso_legal: "Aviso",
      linea_soda: "Soda tax",
      pie_1: "Gracias",
      pie_2: "Vuelva",
      telefono: "2155550000",
      email: "e@x.com",
    });
    eq(datos.recibo, {
      copias: 2,
      corte: "full",
      mostrar_firma: false,
      columnas: { 3: 40, 4: 58 },
      puntos: { 3: 560, 4: 800 },
    });
    assert.ok(
      !("impresion" in datos) && !("papel" in datos.recibo) && !("metodo" in datos.recibo),
      "printing method and paper are per person"
    );
    eq(datos.impuestos, {
      iva_pct: 6.625,
      iva_activo: true,
      soda_centavos_oz: 1.5,
      soda_activo: true,
      soda_nombre: "Soda",
    });
    assert.strictEqual(datos.controlar_inventario, false);
    assert.strictEqual(datos.margen_por_caja_centavos, 250);
    assert.strictEqual(datos.pedido_minimo_cajas, 3);
    eq(datos.dias_por_zona, { Norte: [1, 3], Sur: [2] });
    eq(datos.dias_reparto, [1, 2, 3, 4, 5]);
    // one nested field changes: the whole group travels, nothing else
    cfg = a.D.config();
    cfg.impuestos.ivaPct = 7;
    a.D.guardarConfig(cfg);
    srv.desconectado = true;
    await asentar(a);
    var pend = ops(a).filter(function (o) {
      return o.entidad === "config";
    });
    assert.equal(pend.length, 1);
    eq(Object.keys(pend[0].cambios), ["impuestos"]);
    eq(pend[0].cambios.impuestos.iva_pct, 7);
    assert.equal(Object.keys(pend[0].cambios.impuestos).length, 5, "the group travels whole");
    srv.desconectado = false;
    await a.S.sincronizar();
    await reposo(a);
    // another device: same values, and keys the server did not send stay untouched
    var b = await arrancar(nuevoMundo({ srv: srv }));
    var cb = b.D.config();
    cb.vendedorActual = "Local";
    cb.modoToquePos = "tradicional";
    b.D.guardarConfig(cb);
    await b.S.sincronizar();
    await reposo(b);
    var lee = b.D.config();
    eq(lee.impuestos, { ivaPct: 7, ivaActivo: true, sodaCentavosOz: 1.5, sodaActivo: true, sodaNombre: "Soda" });
    assert.equal(lee.impuestos.ivaPct, 7);
    var esperadoImpresion = Object.assign({}, configCompleta().impresion);
    delete esperadoImpresion.papel;
    delete esperadoImpresion.metodo;
    eq(
      Object.assign({}, lee.impresion, { papel: undefined, metodo: undefined }),
      Object.assign(esperadoImpresion, { papel: undefined, metodo: undefined })
    );
    eq(lee.empresa.avisoLegal, "Aviso");
    eq(lee.empresa.pie2, "Vuelva");
    var esperado = configCompleta();
    ["vendedores", "zonas", "diasPorZona", "diasReparto", "tiposCliente", "categorias"].forEach(function (k) {
      eq(lee[k], esperado[k], k);
    });
    assert.strictEqual(lee.controlarInventario, false);
    assert.strictEqual(lee.margenPorCaja, 250);
    assert.strictEqual(lee.pedidoMinimoCajas, 3);
    assert.equal(lee.vendedorActual, "Local", "device values are not overwritten");
    assert.equal(lee.numeracion.proximoTicket > 0, true);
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

prueba(
  "Contract: signed-in numbering goes through routero_contadores_iniciar and the local counters follow the server",
  async function () {
    var srv = crearServidor();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    await a.S.sincronizar();
    await reposo(a);
    var r = await a.LP.syncEntidad.contadoresIniciar(5000, 7000);
    var llamada = srv.llamadas.filter(function (l) {
      return l.nombre === "routero_contadores_iniciar";
    });
    assert.equal(llamada.length, 1);
    eq(llamada[0].args, { p_empresa: EMP, p_proximo_ticket: 5000, p_proximo_recibo: 7000 });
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
    await assert.rejects(a.LP.syncEntidad.contadoresIniciar(10, 7000), /no puede bajar/);
    assert.equal(a.D.config().numeracion.proximoTicket, 5000);
  }
);

prueba(
  "General public (CL-0000) is one customer in Routero for the whole company, from every device",
  async function () {
    var srv = crearServidor();
    var a = await arrancar(nuevoMundo({ srv: srv }));
    srv.sembrar();
    await a.S.sincronizar();
    await reposo(a);
    ventaDe(a, 1, { clienteId: "CL-0000" });
    await asentar(a);
    assert.equal(ops(a).length, 0);
    var publicos = Object.keys(srv.t.clientes).filter(function (id) {
      return srv.t.clientes[id].datos && srv.t.clientes[id].datos.nombre === a.D.cliente("CL-0000").nombre;
    });
    assert.equal(publicos.length, 1, "the first sale creates it once");

    // a second device that already read it: no new customer
    var b = await arrancar(nuevoMundo({ srv: srv }));
    await b.S.sincronizar();
    await reposo(b);
    assert.ok(b.D.cliente("CL-0000").version >= 1, "the row from Routero is the device's General public");
    assert.ok(
      !b.D.clientes().some(function (c) {
        return c.id === publicos[0];
      }),
      "it is not listed a second time"
    );
    ventaDe(b, 1, { clienteId: "CL-0000" });
    await asentar(b);
    assert.equal(ops(b).length, 0);

    // a third device that sells before its first read: the create is a no-op, with no conflict and no warning
    var c = await arrancar(nuevoMundo({ srv: srv }));
    srv.desconectado = true;
    ventaDe(c, 1, { clienteId: "CL-0000" });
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
        return srv.t.ventas[id].cliente_id === publicos[0];
      }).length,
      3,
      "the three sales point to the same customer"
    );
  }
);

(async function () {
  var ok = 0,
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log(
        "✗ " +
          cola[i][0] +
          "\n   → " +
          (e && e.stack
            ? [e.message.split("\n").slice(0, 6).join(" ")]
                .concat(
                  e.stack
                    .split("\n")
                    .filter(function (l) {
                      return /prueba_sync_entidad\.js|js\/0/.test(l);
                    })
                    .slice(0, 2)
                )
                .join("\n   ")
            : e)
      );
      mal++;
    }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
