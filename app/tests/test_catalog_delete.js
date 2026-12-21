/* =====================================================================
   tests/test_catalog_delete.js — Permanent deletion of products and presentations, and the stop's "en_camino" status (pure Node)
   Usage: node tests/test_catalog_delete.js
   Loads the real files js/01-store.js and js/04-entity-sync.js (see helper_entity_sync.js) against a minimal fake server
   with the RPCs these cases use: routero_producto_borrar, routero_variante_borrar, routero_variante_guardar, routero_aplicar,
   routero_venta_confirmar, routero_inventario_registrar and routero_cambios_desde (with tombstones).
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");

var A = require("./helper_entity_sync.js");
var COMPANY = A.EMP,
  P1 = A.P1,
  V1 = A.V1,
  V2 = A.V2,
  C1 = A.C1,
  CAM = A.CAM,
  CHO = A.CHO;
var start = A.arrancar,
  asentar = A.asentar,
  reposo = A.reposo,
  ops = A.ops,
  ventaDe = A.ventaDe;
var queue = [];
function prueba(name, fn) {
  queue.push([name, fn]);
}

/* ---------------- Minimal fake server ---------------- */
function crearServidor() {
  var s = { rev: 0, t: {}, bajas: [], ops: {}, ticket: 0, llamadas: [], rechazos: {} };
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
    s.t[table][id] = Object.assign({}, s.t[table][id] || {}, row, { id: id, revision: ++s.rev });
    return s.t[table][id];
  }
  s.poner = put;
  put("config", COMPANY, { version: 1, datos: {} });
  function err(m, c) {
    return { error: { message: m, code: c || "" } };
  }
  // idempotency by op_id, like the real server
  function idem(a, fn) {
    if (s.ops[a.p_op]) return { data: s.ops[a.p_op] };
    var r = fn();
    if (!r.error) s.ops[a.p_op] = r.data;
    return r;
  }
  function deactivated(entity, id) {
    delete s.t[entity][id];
    s.bajas.push({ revision: ++s.rev, entidad: entity, id: id });
  }
  var H = {
    routero_producto_borrar: function (a) {
      if (s.rechazos.producto_borrar) return err(s.rechazos.producto_borrar, "22023");
      return idem(a, function () {
        // already gone (another device deleted it first): applied, nothing deleted (as the real function)
        if (!s.t.productos[a.p_producto])
          return {
            data: { estado: "aplicada", producto_id: a.p_producto, borrado: false, variantes: 0, revision: s.rev },
          };
        var vs = Object.keys(s.t.variantes).filter(function (k) {
          return s.t.variantes[k].producto_id === a.p_producto;
        });
        vs.forEach(function (k) {
          Object.keys(s.t.movimientos).forEach(function (mid) {
            if (s.t.movimientos[mid].variante_id === k) delete s.t.movimientos[mid];
          });
          deactivated("variantes", k);
        });
        deactivated("productos", a.p_producto);
        return {
          data: { estado: "aplicada", producto_id: a.p_producto, borrado: true, variantes: vs.length, revision: s.rev },
        };
      });
    },
    routero_variante_borrar: function (a) {
      if (s.rechazos.variante_borrar) return err(s.rechazos.variante_borrar, "22023");
      return idem(a, function () {
        var has = !!s.t.variantes[a.p_variante];
        if (has) {
          Object.keys(s.t.movimientos).forEach(function (mid) {
            if (s.t.movimientos[mid].variante_id === a.p_variante) delete s.t.movimientos[mid];
          });
          deactivated("variantes", a.p_variante);
        }
        return { data: { estado: "aplicada", variante_id: a.p_variante, borrado: has, revision: s.rev } };
      });
    },
    routero_variante_guardar: function (a) {
      return idem(a, function () {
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
        return { data: { estado: "aplicada", variante_id: v.id, version: row.version, revision: s.rev } };
      });
    },
    routero_aplicar: function (a) {
      return idem(a, function () {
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
    routero_inventario_registrar: function (a) {
      return idem(a, function () {
        var m = a.p_mov;
        m.lineas.forEach(function (l) {
          put("movimientos", l.id, {
            version: 1,
            datos: {},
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
    routero_venta_confirmar: function (a) {
      return idem(a, function () {
        var v = a.p_venta,
          sub = 0,
          ticket = ++s.ticket;
        v.lineas.forEach(function (l) {
          sub += l.cantidad * l.precio_centavos;
        });
        put("ventas", v.id, {
          version: 1,
          datos: v.datos || {},
          cliente_id: v.cliente_id,
          ticket: ticket,
          estado: "activa",
          subtotal_centavos: sub,
          descuento_centavos: 0,
          cargos_centavos: 0,
          total_centavos: sub,
          pagado_centavos: 0,
          creada_en: "2026-11-18T10:00:00Z",
        });
        v.lineas.forEach(function (l) {
          put("lineas_venta", l.id, {
            version: 1,
            datos: {},
            venta_id: v.id,
            variante_id: l.variante_id,
            cantidad: l.cantidad,
            precio_centavos: l.precio_centavos,
          });
          put("movimientos", "m-" + l.id, {
            version: 1,
            datos: {},
            variante_id: l.variante_id,
            unidades: -l.cantidad,
            tipo: "venta",
            venta_id: v.id,
            creado_en: "2026-11-18T10:00:00Z",
          });
        });
        var routeId = null,
          stopId = null;
        if (v.asignar) {
          var assign = v.asignar;
          put("rutas", assign.ruta_id, {
            version: 1,
            camion_id: assign.camion_id,
            chofer_id: assign.chofer_id,
            fecha: assign.fecha,
          });
          put("paradas", assign.parada_id, {
            version: 1,
            ruta_id: assign.ruta_id,
            venta_id: v.id,
            orden: 1,
            estado: "pendiente",
            datos: {},
          });
          routeId = assign.ruta_id;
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
            total_centavos: sub,
            pagado_centavos: 0,
            saldo_centavos: sub,
            pago: null,
            ruta_id: routeId,
            parada_id: stopId,
            bajo_lista: false,
            precio_sin_lista: false,
            precios_lineas: v.lineas.map(function (l) {
              return { id: l.id, origen: "lista", lista: l.precio_centavos };
            }),
          },
        };
      });
    },
    routero_choferes: function () {
      return { data: [{ usuario_id: CHO, correo: "chofer@x.com" }] };
    },
    routero_cambios_desde: function (a) {
      var all = [];
      Object.keys(s.t).forEach(function (table) {
        Object.keys(s.t[table]).forEach(function (id) {
          var f = s.t[table][id];
          if (f.revision > a.p_revision)
            all.push({
              entidad: table,
              id: id,
              revision: f.revision,
              baja: false,
              fila: JSON.parse(JSON.stringify(f)),
            });
        });
      });
      s.bajas.forEach(function (b) {
        if (b.revision > a.p_revision)
          all.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
      });
      all.sort(function (x, y) {
        return x.revision - y.revision;
      });
      return { data: { estado: "ok", revision: s.rev, hay_mas: false, cambios: all } };
    },
    // routero_filas: the given ids of one entity with the children of the root (a refused deletion gives everything back)
    routero_filas: function (a, q) {
      return { data: A.filasDe(H.routero_cambios_desde({ p_revision: a.p_revision }, q).data, a.p_entidad, a.p_ids) };
    },
  };
  s.cliente = function (session) {
    var who = { rol: (session && session.rol) || "dueno" };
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
              };
            return H[name](JSON.parse(JSON.stringify(args)), who);
          },
        };
      },
      channel: function () {
        var ch = {
          on: function (t, f, cb) {
            s.alSenal = cb; // the function the world registers for the Realtime signal
            return ch;
          },
          subscribe: function () {
            return ch;
          },
          unsubscribe: function () {},
        };
        return ch;
      },
    };
  };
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
    put("movimientos", "m-entrada-2", {
      version: 1,
      datos: {},
      variante_id: V2,
      unidades: 50,
      tipo: "entrada",
      creado_en: "2026-11-17T10:00:00Z",
    });
  };
  return s;
}
function nuevoMundo() {
  return A.nuevoMundo({ srv: crearServidor(), sinCompacto: true });
}
/** World with the seeded catalog, already synced. */
async function mundoSembrado() {
  var m = await start(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  return m;
}
/** Calls to an RPC from position `desde` of the server's log (those that failed offline count too). */
function calls(m, name, since) {
  return m.srv.llamadas.slice(since || 0).filter(function (l) {
    return l.nombre === name;
  });
}
function movsDe(m, vid) {
  return m.D.movimientos().filter(function (x) {
    return x.varianteId === vid;
  });
}
function accionesCola(m) {
  return ops(m).map(function (o) {
    return o.accion;
  });
}

/* ---------------- Pruebas ---------------- */
prueba(
  "Deleting a product that is already on the server: it goes with its movements and a single producto.borrar operation goes out",
  async function () {
    var m = await mundoSembrado();
    assert.ok(m.D.producto(P1), "the product came from the server");
    assert.ok(movsDe(m, V1).length > 0 && movsDe(m, V2).length > 0, "tiene movimientos locales");
    m.srv.desconectado = true;
    assert.equal(m.D.borrarProducto(P1), true);
    assert.ok(!m.D.producto(P1), "the product is no longer there");
    assert.equal(movsDe(m, V1).length + movsDe(m, V2).length, 0, "its movements went away");
    await asentar(m);
    assert.equal(ops(m).length, 1);
    var op = ops(m)[0];
    assert.equal(op.accion, "producto.borrar");
    assert.equal(op.entidad, "productos");
    assert.equal(op.id, P1);
    assert.equal(op.version_base, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(op.cambios)), {});
    assert.deepEqual(JSON.parse(JSON.stringify(op.depende_de)), [], "there is nothing pending that it depends on");
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    var sending = calls(m, "routero_producto_borrar", n);
    assert.equal(sending.length, 1);
    assert.deepEqual(sending[0].args, { p_empresa: COMPANY, p_op: op.op_id, p_producto: P1 });
    assert.ok(m.srv.llamadas.length > n);
    assert.equal(ops(m).length, 0, "the applied operation leaves the queue");
    assert.equal(m.srv.t.productos[P1], undefined, "the server deleted it");
    // the tombstone coming back from our own server doesn't resurrect anything
    await m.S.sincronizar();
    assert.ok(!m.D.producto(P1));
    assert.equal(movsDe(m, V1).length + movsDe(m, V2).length, 0);
  }
);

prueba(
  "A product created here with its creation still pending: producto.borrar depends on the creations and goes out after them",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    var p = m.D.guardarProducto({
      nombre: "Agua",
      categoria: "General",
      variantes: [{ tamano: "16 oz", sabor: "", precio: 500, unidades: 24, minimo: 3, existencias: 0 }],
    });
    var vid = p.variantes[0].id;
    await asentar(m);
    assert.deepEqual(JSON.parse(JSON.stringify(accionesCola(m))), ["aplicar", "variante.guardar"]);
    var highs = ops(m).map(function (o) {
      return o.op_id;
    });
    assert.equal(m.D.borrarProducto(p.id), true);
    await asentar(m);
    var remove = ops(m).filter(function (o) {
      return o.accion === "producto.borrar";
    });
    assert.equal(remove.length, 1);
    highs.forEach(function (id) {
      assert.ok(remove[0].depende_de.indexOf(id) >= 0, "depende de la alta " + id);
    });
    assert.ok(!m.D.producto(p.id));
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await m.S.sincronizar();
    var order = m.srv.llamadas.slice(n).map(function (l) {
      return l.nombre;
    });
    var iHigh = order.indexOf("routero_aplicar"),
      iVar = order.indexOf("routero_variante_guardar"),
      iDelete = order.indexOf("routero_producto_borrar");
    assert.ok(iHigh >= 0 && iVar > iHigh && iDelete > iVar, "orden de envío: " + order.join(", "));
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.productos[p.id], undefined, "the server created it and then deleted it");
    assert.equal(m.srv.t.variantes[vid], undefined);
  }
);

prueba("A product never sent and with nothing queued: deleting it queues nothing", async function () {
  var m = await mundoSembrado();
  m.srv.desconectado = true;
  var p = m.D.guardarProducto({
    nombre: "Efimero",
    categoria: "General",
    variantes: [{ tamano: "1 L", precio: 800, existencias: 0 }],
  });
  // the create went out before the network went down: simulated here with an empty queue and no version
  ops(m).length = 0;
  p = m.D.producto(p.id);
  delete p.version;
  assert.equal(m.D.borrarProducto(p.id), true);
  assert.equal(ops(m).length, 0);
});

prueba("A product with a sale: borrarProducto returns false and queues nothing", async function () {
  var m = await mundoSembrado();
  m.srv.desconectado = true;
  ventaDe(m, 1);
  await asentar(m);
  var before = ops(m).length;
  var nMoves = m.D.movimientos().length;
  assert.equal(m.D.productWithSales(m.D.producto(P1)), true);
  assert.equal(m.D.variantWithSales(V1), true);
  assert.equal(m.D.variantWithSales(V2), false);
  assert.equal(m.D.borrarProducto(P1), false);
  await asentar(m);
  assert.ok(m.D.producto(P1), "el producto sigue");
  assert.equal(ops(m).length, before, "nothing was queued");
  assert.ok(
    !accionesCola(m).some(function (a) {
      return a === "producto.borrar";
    })
  );
  assert.equal(m.D.movimientos().length, nMoves, "los movimientos siguen");
});

prueba("An opening balance counts as history: the presentation can't be deleted", async function () {
  var m = await mundoSembrado();
  m.D.movimientos().push({
    id: "saldo-1",
    varianteId: V2,
    tipo: "saldo",
    cajas: 5,
    fecha: "2026-01-01T00:00:00.000Z",
    remoto: true,
  });
  assert.equal(m.D.variantWithSales(V2), true);
  assert.equal(m.D.borrarProducto(P1), false);
});

prueba(
  "The server refuses producto.borrar (22023, it has sales): the operation is refused and only the product is read again (with its presentations and movements)",
  async function () {
    var m = await mundoSembrado();
    m.srv.rechazos.producto_borrar = "el producto tiene ventas";
    assert.equal(m.D.borrarProducto(P1), true);
    assert.ok(!m.D.producto(P1));
    var n = m.srv.llamadas.length;
    await asentar(m);
    await m.S.sincronizar();
    var op = ops(m).filter(function (o) {
      return o.accion === "producto.borrar";
    })[0];
    assert.ok(op, "the operation is kept for review");
    assert.equal(op.estado, "rechazada");
    assert.equal(op.releer, true);
    // the same sync already did the re-read by id (the mark is consumed on reading) and the row came back
    assert.ok(!(m.D.cola().releer || {})[COMPANY + "|" + A.USR], "the re-read mark was consumed by the read");
    var rows = calls(m, "routero_filas", n);
    assert.equal(rows.length, 1, "una sola lectura dirigida");
    assert.equal(rows[0].args.p_entidad, "productos");
    assert.equal(JSON.stringify(rows[0].args.p_ids), JSON.stringify([P1]));
    assert.ok(
      calls(m, "routero_cambios_desde", n).every(function (l) {
        return l.args.p_revision > 0;
      }),
      "no read from 0"
    );
    assert.ok(m.D.producto(P1), "the server's row came back");
    assert.ok(movsDe(m, V1).length > 0, "and its movements");
  }
);

prueba(
  "Edit a saved product and remove a presentation without sales: variante.borrar, and its movements go away",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    var p = m.LP.util.clonar(m.D.producto(P1));
    p.variantes = p.variantes.filter(function (v) {
      return v.id !== V2;
    });
    m.D.guardarProducto(p);
    await asentar(m);
    assert.equal(movsDe(m, V2).length, 0, "the removed pack's movements went away");
    assert.ok(movsDe(m, V1).length > 0, "the other pack's remain");
    assert.ok(!m.D.variante(V2));
    var remove = ops(m).filter(function (o) {
      return o.accion === "variante.borrar";
    });
    assert.equal(remove.length, 1);
    assert.equal(remove[0].id, V2);
    assert.equal(remove[0].entidad, "variantes");
    assert.equal(remove[0].version_base, 1);
    assert.ok(
      !ops(m).some(function (o) {
        return o.accion === "variante.guardar" && o.id === V2;
      }),
      "it wasn't deactivated: it was deleted"
    );
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    var sending = calls(m, "routero_variante_borrar", n);
    assert.equal(sending.length, 1);
    assert.deepEqual(sending[0].args, { p_empresa: COMPANY, p_op: remove[0].op_id, p_variante: V2 });
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.variantes[V2], undefined);
    assert.ok(m.srv.t.variantes[V1]);
  }
);

prueba(
  "Removing a presentation with sales: it is deactivated (variante.guardar activo:false) and nothing is deleted",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    ventaDe(m, 1, { varianteId: V2 });
    await asentar(m);
    var moves = movsDe(m, V2).length;
    assert.ok(moves > 0);
    var p = m.LP.util.clonar(m.D.producto(P1));
    p.variantes = p.variantes.filter(function (v) {
      return v.id !== V2;
    });
    m.D.guardarProducto(p);
    await asentar(m);
    assert.ok(
      !ops(m).some(function (o) {
        return o.accion === "variante.borrar";
      })
    );
    var des = ops(m).filter(function (o) {
      return o.accion === "variante.guardar" && o.id === V2;
    });
    assert.equal(des.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(des[0].cambios)), { id: V2, activo: false });
    assert.equal(movsDe(m, V2).length, moves, "its movements are kept");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.equal(calls(m, "routero_variante_borrar").length, 0);
    assert.equal(m.srv.t.variantes[V2].activo, false);
  }
);

prueba("Incoming variant and product tombstones: they are removed with their movements", async function () {
  var m = await mundoSembrado();
  // another device deletes V2 first and then the whole product
  tumba(m.srv, "movimientos", "m-entrada-2");
  tumba(m.srv, "variantes", V2);
  await m.S.sincronizar();
  assert.ok(!m.D.variante(V2), "the presentation went away");
  assert.equal(movsDe(m, V2).length, 0, "with its movements");
  assert.ok(m.D.variante(V1), "la otra sigue");
  assert.equal(m.D.producto(P1).variantes.length, 1);
  tumba(m.srv, "movimientos", "m-entrada");
  tumba(m.srv, "variantes", V1);
  tumba(m.srv, "productos", P1);
  await m.S.sincronizar();
  assert.ok(!m.D.producto(P1), "the product went away");
  assert.equal(movsDe(m, V1).length, 0);
});

/** Unsent local changes (product name, a presentation's price) while another device deletes the product: when the
    network returns both operations end in conflict and the tombstones arrive with them pending. */
async function escenarioConLapidas() {
  var m = await mundoSembrado();
  m.srv.desconectado = true;
  var p = m.LP.util.clonar(m.D.producto(P1));
  p.nombre = "Coca-Cola Edit";
  p.variantes.forEach(function (v) {
    if (v.id === V1) v.precio = 1111;
  });
  m.D.guardarProducto(p);
  await asentar(m);
  tumba(m.srv, "movimientos", "m-entrada");
  tumba(m.srv, "movimientos", "m-entrada-2");
  tumba(m.srv, "variantes", V1);
  tumba(m.srv, "variantes", V2);
  tumba(m.srv, "productos", P1);
  m.srv.desconectado = false;
  await m.S.sincronizar();
  return m;
}
function opDe(m, entity, id) {
  return ops(m).filter(function (x) {
    return x.entidad === entity && x.id === id;
  })[0];
}

prueba("Incoming tombstones: they are not removed if there is a pending operation for that id", async function () {
  var m = await escenarioConLapidas();
  [
    ["productos", P1],
    ["variantes", V1],
  ].forEach(function (e) {
    var o = opDe(m, e[0], e[1]);
    assert.ok(o, "la operación de " + e[0] + " sigue en la cola");
    assert.equal(o.estado, "conflicto");
    assert.equal(o.servidor && o.servidor.baja, true, "the tombstone was noted on the operation");
  });
  assert.ok(m.D.producto(P1), "the product with a pending operation is kept");
  assert.ok(m.D.variante(V1), "the presentation with a pending operation is kept");
  assert.equal(m.D.variante(V1).variante.precio, 1111);
  assert.ok(movsDe(m, V1).length > 0, "and its movements");
  // V2 has nothing pending: its tombstone is applied
  assert.ok(!m.D.variante(V2), "the presentation without an operation was removed");
  assert.equal(movsDe(m, V2).length, 0);
});

prueba("Tombstone noted on the operation: 'use Routero's' removes the product and its movements", async function () {
  var m = await escenarioConLapidas();
  assert.equal(await m.S.resolver(opDe(m, "productos", P1).op_id, "servidor"), true);
  assert.ok(!m.D.producto(P1), "the product went away");
  assert.equal(movsDe(m, V1).length, 0, "and its movements");
  assert.ok(!m.D.variante(V1));
  // the presentation's operation was left without a row: resolving it leaves nothing either
  var ov = opDe(m, "variantes", V1);
  if (ov) await m.S.resolver(ov.op_id, "servidor");
  await m.S.sincronizar();
  assert.ok(!m.D.producto(P1));
  assert.equal(m.D.movimientos().length, 0);
});

prueba("Tombstone noted on the operation: 'keep mine' leaves the product here", async function () {
  var m = await escenarioConLapidas();
  var o = opDe(m, "productos", P1);
  await m.S.resolver(o.op_id, "mio");
  assert.ok(m.D.producto(P1), "el producto sigue");
  assert.equal(m.D.producto(P1).nombre, "Coca-Cola Edit");
  assert.ok(movsDe(m, V1).length > 0, "and its movements");
});

prueba("en_camino: the stop's status change goes out as aplicar/paradas and the server saves it", async function () {
  var m = await mundoSembrado();
  var r = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await m.S.sincronizar();
  var pid = m.D.venta(r.venta.id).entrega.paradaId;
  assert.ok(pid, "the sale ended up with a stop");
  assert.equal(ops(m).length, 0);
  m.srv.desconectado = true;
  m.D.actualizarEntrega(r.venta.id, { estado: "en_camino" });
  await asentar(m);
  var op = ops(m).filter(function (o) {
    return o.entidad === "paradas";
  });
  assert.equal(op.length, 1, "the en_camino status is no longer discarded");
  assert.equal(op[0].accion, "aplicar");
  assert.equal(op[0].id, pid);
  assert.equal(op[0].cambios.estado, "en_camino");
  assert.equal(m.D.venta(r.venta.id).entrega.estado, "en_camino");
  m.srv.desconectado = false;
  await m.S.sincronizar();
  assert.equal(ops(m).length, 0);
  assert.equal(m.srv.t.paradas[pid].estado, "en_camino");
  assert.equal(m.D.venta(r.venta.id).entrega.estado, "en_camino");
});

prueba("en_camino: a server stop with that status shows that way on the other device", async function () {
  var a = await mundoSembrado();
  var r = ventaDe(a, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await a.S.sincronizar();
  var pid = a.D.venta(r.venta.id).entrega.paradaId;
  var b = await start(A.nuevoMundo({ srv: a.srv, sinCompacto: true }));
  await b.S.sincronizar();
  assert.equal(b.D.venta(r.venta.id).entrega.estado, "pendiente");
  a.srv.poner("paradas", pid, { version: 2, estado: "en_camino" });
  await b.S.sincronizar();
  assert.equal(b.D.venta(r.venta.id).entrega.estado, "en_camino");
  assert.equal(b.D.venta(r.venta.id).entrega.paradaId, pid);
  // y vuelve a entregado
  a.srv.poner("paradas", pid, { version: 3, estado: "entregada" });
  await b.S.sincronizar();
  assert.equal(b.D.venta(r.venta.id).entrega.estado, "entregado");
});

prueba(
  "Realtime: an echo of one's own write (revision already read, empty queue) asks nothing of the server",
  async function () {
    var m = await mundoSembrado();
    assert.equal(typeof m.srv.alSenal, "function", "the world registered the signal's function");
    var cursor = m.D.cola().cursores[COMPANY + "|" + A.USR];
    assert.ok(cursor > 0);
    var n = m.srv.llamadas.length;
    m.srv.alSenal({ new: { empresa_id: COMPANY, revision: cursor } });
    await reposo(m);
    assert.equal(calls(m, "routero_cambios_desde", n).length, 0);
    m.srv.alSenal({ new: { empresa_id: COMPANY, revision: cursor - 1 } });
    await reposo(m);
    assert.equal(calls(m, "routero_cambios_desde", n).length, 0, "an older revision doesn't either");
  }
);

prueba("Realtime: a new revision syncs", async function () {
  var m = await mundoSembrado();
  var cursor = m.D.cola().cursores[COMPANY + "|" + A.USR];
  m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Tienda Uno Nueva", direccion: "Calle 1" } });
  var n = m.srv.llamadas.length;
  m.srv.alSenal({ new: { empresa_id: COMPANY, revision: cursor + 1 } });
  await reposo(m);
  assert.ok(calls(m, "routero_cambios_desde", n).length > 0, "it asked for the changes");
  assert.equal(m.D.cliente(C1).nombre, "Tienda Uno Nueva");
});

prueba("Realtime: a revision already read but with a pending operation syncs", async function () {
  var m = await mundoSembrado();
  var cursor = m.D.cola().cursores[COMPANY + "|" + A.USR];
  m.srv.desconectado = true;
  var p = m.LP.util.clonar(m.D.producto(P1));
  p.nombre = "Pendiente";
  m.D.guardarProducto(p);
  await asentar(m);
  assert.equal(ops(m).length, 1);
  m.srv.desconectado = false;
  var n = m.srv.llamadas.length;
  m.srv.alSenal({ new: { empresa_id: COMPANY, revision: cursor } });
  await reposo(m);
  assert.ok(calls(m, "routero_cambios_desde", n).length > 0, "it synced");
  assert.equal(ops(m).length, 0, "and the operation went out");
  assert.equal(m.srv.t.productos[P1].datos.nombre, "Pendiente");
});

prueba(
  "A presentation created here (creation queued) and removed before sending: variante.borrar depends on its creation and goes out after it",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    var p = m.D.guardarProducto({
      nombre: "Jugo",
      categoria: "General",
      variantes: [
        { tamano: "1 L", sabor: "Naranja", precio: 800, unidades: 12, existencias: 0 },
        { tamano: "1 L", sabor: "Manzana", precio: 800, unidades: 12, existencias: 0 },
      ],
    });
    var removed = p.variantes[1].id,
      remains = p.variantes[0].id;
    await asentar(m);
    var high = ops(m).filter(function (o) {
      return o.accion === "variante.guardar" && o.id === removed;
    })[0];
    assert.ok(high, "the presentation's creation is queued");
    var p2 = m.LP.util.clonar(m.D.producto(p.id));
    p2.variantes = p2.variantes.filter(function (v) {
      return v.id !== removed;
    });
    m.D.guardarProducto(p2);
    await asentar(m);
    var remove = ops(m).filter(function (o) {
      return o.accion === "variante.borrar" && o.id === removed;
    });
    assert.equal(remove.length, 1);
    assert.ok(remove[0].depende_de.indexOf(high.op_id) >= 0, "it depends on its creation");
    assert.ok(!m.D.variante(removed));
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await m.S.sincronizar();
    var order = m.srv.llamadas.slice(n).filter(function (l) {
      return (
        (l.nombre === "routero_variante_guardar" && l.args.p_variante.id === removed) ||
        l.nombre === "routero_variante_borrar"
      );
    });
    assert.deepEqual(
      order.map(function (l) {
        return l.nombre;
      }),
      ["routero_variante_guardar", "routero_variante_borrar"],
      "first the creation and then the deletion"
    );
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.variantes[removed], undefined, "the server doesn't keep the presentation");
    assert.ok(m.srv.t.variantes[remains], "it keeps the other one");
  }
);

prueba(
  "Two devices delete the same product: the second receives borrado:false and stays consistent",
  async function () {
    var a = await mundoSembrado();
    var b = await start(A.nuevoMundo({ srv: a.srv, sinCompacto: true }));
    await b.S.sincronizar();
    assert.ok(b.D.producto(P1));
    a.srv.desconectado = true;
    b.srv.desconectado = true;
    assert.equal(a.D.borrarProducto(P1), true);
    assert.equal(b.D.borrarProducto(P1), true);
    await asentar(a);
    await asentar(b);
    a.srv.desconectado = false;
    await a.S.sincronizar();
    assert.equal(a.srv.t.productos[P1], undefined);
    assert.equal(ops(a).length, 0);
    var n = b.srv.llamadas.length;
    await b.S.sincronizar();
    assert.equal(calls(b, "routero_producto_borrar", n).length, 1);
    assert.equal(ops(b).length, 0, "the second one's operation ended up applied");
    assert.ok(!b.D.producto(P1));
    assert.equal(b.D.movimientos().length, a.D.movimientos().length);
    assert.equal(b.srv.ops[Object.keys(b.srv.ops).pop()].borrado, false, "the server answered borrado:false");
  }
);

/** Deletion done by another device. As on the real server, only products and presentations leave a tombstone. */
function tumba(srv, entity, id) {
  delete srv.t[entity][id];
  if (entity === "movimientos") return;
  srv.bajas.push({ revision: ++srv.rev, entidad: entity, id: id });
}

(async function () {
  var ok = 0,
    bad = 0;
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      console.log("✓ " + queue[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + queue[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n   ") : e));
      bad++;
    }
  }
  console.log(ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
