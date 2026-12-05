/* =====================================================================
   pruebas/prueba_catalogo_borrar.js — Borrado definitivo de productos y presentaciones, y estado "en_camino" de la parada (Node puro)
   Uso: node pruebas/prueba_catalogo_borrar.js
   Carga los archivos reales js/01-almacen.js y js/04-sync-entidad.js (ver ayuda_sync_entidad.js) contra un servidor falso mínimo
   con las RPC que usan estos casos: routero_producto_borrar, routero_variante_borrar, routero_variante_guardar, routero_aplicar,
   routero_venta_confirmar, routero_inventario_registrar y routero_cambios_desde (con lápidas).
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");

var A = require("./ayuda_sync_entidad.js");
var EMP = A.EMP,
  P1 = A.P1,
  V1 = A.V1,
  V2 = A.V2,
  C1 = A.C1,
  CAM = A.CAM,
  CHO = A.CHO;
var arrancar = A.arrancar,
  asentar = A.asentar,
  reposo = A.reposo,
  ops = A.ops,
  ventaDe = A.ventaDe;
var cola = [];
function prueba(nombre, fn) {
  cola.push([nombre, fn]);
}

/* ---------------- Servidor falso mínimo ---------------- */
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
  function poner(tabla, id, fila) {
    s.t[tabla][id] = Object.assign({}, s.t[tabla][id] || {}, fila, { id: id, revision: ++s.rev });
    return s.t[tabla][id];
  }
  s.poner = poner;
  poner("config", EMP, { version: 1, datos: {} });
  function err(m, c) {
    return { error: { message: m, code: c || "" } };
  }
  // idempotencia por op_id, como el servidor real
  function idem(a, fn) {
    if (s.ops[a.p_op]) return { data: s.ops[a.p_op] };
    var r = fn();
    if (!r.error) s.ops[a.p_op] = r.data;
    return r;
  }
  function baja(entidad, id) {
    delete s.t[entidad][id];
    s.bajas.push({ revision: ++s.rev, entidad: entidad, id: id });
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
          baja("variantes", k);
        });
        baja("productos", a.p_producto);
        return {
          data: { estado: "aplicada", producto_id: a.p_producto, borrado: true, variantes: vs.length, revision: s.rev },
        };
      });
    },
    routero_variante_borrar: function (a) {
      if (s.rechazos.variante_borrar) return err(s.rechazos.variante_borrar, "22023");
      return idem(a, function () {
        var hay = !!s.t.variantes[a.p_variante];
        if (hay) {
          Object.keys(s.t.movimientos).forEach(function (mid) {
            if (s.t.movimientos[mid].variante_id === a.p_variante) delete s.t.movimientos[mid];
          });
          baja("variantes", a.p_variante);
        }
        return { data: { estado: "aplicada", variante_id: a.p_variante, borrado: hay, revision: s.rev } };
      });
    },
    routero_variante_guardar: function (a) {
      return idem(a, function () {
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
        return { data: { estado: "aplicada", variante_id: v.id, version: fila.version, revision: s.rev } };
      });
    },
    routero_aplicar: function (a) {
      return idem(a, function () {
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
    routero_inventario_registrar: function (a) {
      return idem(a, function () {
        var m = a.p_mov;
        m.lineas.forEach(function (l) {
          poner("movimientos", l.id, {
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
        poner("ventas", v.id, {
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
          poner("lineas_venta", l.id, {
            version: 1,
            datos: {},
            venta_id: v.id,
            variante_id: l.variante_id,
            cantidad: l.cantidad,
            precio_centavos: l.precio_centavos,
          });
          poner("movimientos", "m-" + l.id, {
            version: 1,
            datos: {},
            variante_id: l.variante_id,
            unidades: -l.cantidad,
            tipo: "venta",
            venta_id: v.id,
            creado_en: "2026-11-18T10:00:00Z",
          });
        });
        var rutaId = null,
          paradaId = null;
        if (v.asignar) {
          var asig = v.asignar;
          poner("rutas", asig.ruta_id, {
            version: 1,
            camion_id: asig.camion_id,
            chofer_id: asig.chofer_id,
            fecha: asig.fecha,
          });
          poner("paradas", asig.parada_id, {
            version: 1,
            ruta_id: asig.ruta_id,
            venta_id: v.id,
            orden: 1,
            estado: "pendiente",
            datos: {},
          });
          rutaId = asig.ruta_id;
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
            total_centavos: sub,
            pagado_centavos: 0,
            saldo_centavos: sub,
            pago: null,
            ruta_id: rutaId,
            parada_id: paradaId,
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
      var todas = [];
      Object.keys(s.t).forEach(function (tabla) {
        Object.keys(s.t[tabla]).forEach(function (id) {
          var f = s.t[tabla][id];
          if (f.revision > a.p_revision)
            todas.push({
              entidad: tabla,
              id: id,
              revision: f.revision,
              baja: false,
              fila: JSON.parse(JSON.stringify(f)),
            });
        });
      });
      s.bajas.forEach(function (b) {
        if (b.revision > a.p_revision)
          todas.push({ entidad: b.entidad, id: b.id, revision: b.revision, baja: true, fila: null });
      });
      todas.sort(function (x, y) {
        return x.revision - y.revision;
      });
      return { data: { estado: "ok", revision: s.rev, hay_mas: false, cambios: todas } };
    },
    // routero_filas: the given ids of one entity with the children of the root (a refused deletion gives everything back)
    routero_filas: function (a, q) {
      return { data: A.filasDe(H.routero_cambios_desde({ p_revision: a.p_revision }, q).data, a.p_entidad, a.p_ids) };
    },
  };
  s.cliente = function (ses) {
    var quien = { rol: (ses && ses.rol) || "dueno" };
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
              };
            return H[nombre](JSON.parse(JSON.stringify(args)), quien);
          },
        };
      },
      channel: function () {
        var ch = {
          on: function (t, f, cb) {
            s.alSenal = cb; // la función que registra el mundo para la señal de Realtime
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
    poner("movimientos", "m-entrada-2", {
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
/** Mundo con el catálogo sembrado, ya sincronizado. */
async function mundoSembrado() {
  var m = await arrancar(nuevoMundo());
  m.srv.sembrar();
  await m.S.sincronizar();
  await reposo(m);
  return m;
}
/** Llamadas a una RPC desde la posición `desde` del registro del servidor (las que fallaron sin red también cuentan). */
function llamadas(m, nombre, desde) {
  return m.srv.llamadas.slice(desde || 0).filter(function (l) {
    return l.nombre === nombre;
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
  "Borrar un producto que ya está en el servidor: se va con sus movimientos y sale una sola operación producto.borrar",
  async function () {
    var m = await mundoSembrado();
    assert.ok(m.D.producto(P1), "el producto llegó del servidor");
    assert.ok(movsDe(m, V1).length > 0 && movsDe(m, V2).length > 0, "tiene movimientos locales");
    m.srv.desconectado = true;
    assert.equal(m.D.borrarProducto(P1), true);
    assert.ok(!m.D.producto(P1), "el producto ya no está");
    assert.equal(movsDe(m, V1).length + movsDe(m, V2).length, 0, "sus movimientos se fueron");
    await asentar(m);
    assert.equal(ops(m).length, 1);
    var op = ops(m)[0];
    assert.equal(op.accion, "producto.borrar");
    assert.equal(op.entidad, "productos");
    assert.equal(op.id, P1);
    assert.equal(op.version_base, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(op.cambios)), {});
    assert.deepEqual(JSON.parse(JSON.stringify(op.depende_de)), [], "no hay nada pendiente del que dependa");
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    var envio = llamadas(m, "routero_producto_borrar", n);
    assert.equal(envio.length, 1);
    assert.deepEqual(envio[0].args, { p_empresa: EMP, p_op: op.op_id, p_producto: P1 });
    assert.ok(m.srv.llamadas.length > n);
    assert.equal(ops(m).length, 0, "la operación aplicada sale de la cola");
    assert.equal(m.srv.t.productos[P1], undefined, "el servidor lo borró");
    // la lápida que vuelve del propio servidor no resucita nada
    await m.S.sincronizar();
    assert.ok(!m.D.producto(P1));
    assert.equal(movsDe(m, V1).length + movsDe(m, V2).length, 0);
  }
);

prueba(
  "Producto creado aquí con el alta aún pendiente: producto.borrar depende de las altas y sale después de ellas",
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
    var altas = ops(m).map(function (o) {
      return o.op_id;
    });
    assert.equal(m.D.borrarProducto(p.id), true);
    await asentar(m);
    var borrar = ops(m).filter(function (o) {
      return o.accion === "producto.borrar";
    });
    assert.equal(borrar.length, 1);
    altas.forEach(function (id) {
      assert.ok(borrar[0].depende_de.indexOf(id) >= 0, "depende de la alta " + id);
    });
    assert.ok(!m.D.producto(p.id));
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await m.S.sincronizar();
    var orden = m.srv.llamadas.slice(n).map(function (l) {
      return l.nombre;
    });
    var iAlta = orden.indexOf("routero_aplicar"),
      iVar = orden.indexOf("routero_variante_guardar"),
      iBorrar = orden.indexOf("routero_producto_borrar");
    assert.ok(iAlta >= 0 && iVar > iAlta && iBorrar > iVar, "orden de envío: " + orden.join(", "));
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.productos[p.id], undefined, "el servidor lo creó y luego lo borró");
    assert.equal(m.srv.t.variantes[vid], undefined);
  }
);

prueba("Producto nunca enviado y sin nada en cola: borrarlo no encola nada", async function () {
  var m = await mundoSembrado();
  m.srv.desconectado = true;
  var p = m.D.guardarProducto({
    nombre: "Efimero",
    categoria: "General",
    variantes: [{ tamano: "1 L", precio: 800, existencias: 0 }],
  });
  // la alta salió antes de que se apagara la red: aquí se simula con la cola vacía y sin versión
  ops(m).length = 0;
  p = m.D.producto(p.id);
  delete p.version;
  assert.equal(m.D.borrarProducto(p.id), true);
  assert.equal(ops(m).length, 0);
});

prueba("Producto con una venta: borrarProducto devuelve false y no encola nada", async function () {
  var m = await mundoSembrado();
  m.srv.desconectado = true;
  ventaDe(m, 1);
  await asentar(m);
  var antes = ops(m).length;
  var nMovs = m.D.movimientos().length;
  assert.equal(m.D.productoConVentas(m.D.producto(P1)), true);
  assert.equal(m.D.varianteConVentas(V1), true);
  assert.equal(m.D.varianteConVentas(V2), false);
  assert.equal(m.D.borrarProducto(P1), false);
  await asentar(m);
  assert.ok(m.D.producto(P1), "el producto sigue");
  assert.equal(ops(m).length, antes, "no se encoló nada");
  assert.ok(
    !accionesCola(m).some(function (a) {
      return a === "producto.borrar";
    })
  );
  assert.equal(m.D.movimientos().length, nMovs, "los movimientos siguen");
});

prueba("Un saldo de apertura cuenta como historial: la presentación no se puede borrar", async function () {
  var m = await mundoSembrado();
  m.D.movimientos().push({
    id: "saldo-1",
    varianteId: V2,
    tipo: "saldo",
    cajas: 5,
    fecha: "2026-01-01T00:00:00.000Z",
    remoto: true,
  });
  assert.equal(m.D.varianteConVentas(V2), true);
  assert.equal(m.D.borrarProducto(P1), false);
});

prueba(
  "El servidor rechaza producto.borrar (22023, tiene ventas): operación rechazada y se vuelve a leer solo el producto (con sus presentaciones y movimientos)",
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
    assert.ok(op, "la operación se conserva para revisarla");
    assert.equal(op.estado, "rechazada");
    assert.equal(op.releer, true);
    // la misma sincronización ya hizo la relectura por id (la marca se consume al leer) y la fila volvió
    assert.ok(!(m.D.cola().releer || {})[EMP + "|" + A.USR], "la marca de releer se consumió en la lectura");
    var filas = llamadas(m, "routero_filas", n);
    assert.equal(filas.length, 1, "una sola lectura dirigida");
    assert.equal(filas[0].args.p_entidad, "productos");
    assert.equal(JSON.stringify(filas[0].args.p_ids), JSON.stringify([P1]));
    assert.ok(
      llamadas(m, "routero_cambios_desde", n).every(function (l) {
        return l.args.p_revision > 0;
      }),
      "ninguna lectura desde 0"
    );
    assert.ok(m.D.producto(P1), "la fila del servidor volvió");
    assert.ok(movsDe(m, V1).length > 0, "y sus movimientos");
  }
);

prueba(
  "Editar un producto guardado y quitar una presentación sin ventas: variante.borrar, y sus movimientos se van",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    var p = m.LP.util.clonar(m.D.producto(P1));
    p.variantes = p.variantes.filter(function (v) {
      return v.id !== V2;
    });
    m.D.guardarProducto(p);
    await asentar(m);
    assert.equal(movsDe(m, V2).length, 0, "los movimientos del pack quitado se fueron");
    assert.ok(movsDe(m, V1).length > 0, "los del otro pack siguen");
    assert.ok(!m.D.variante(V2));
    var borrar = ops(m).filter(function (o) {
      return o.accion === "variante.borrar";
    });
    assert.equal(borrar.length, 1);
    assert.equal(borrar[0].id, V2);
    assert.equal(borrar[0].entidad, "variantes");
    assert.equal(borrar[0].version_base, 1);
    assert.ok(
      !ops(m).some(function (o) {
        return o.accion === "variante.guardar" && o.id === V2;
      }),
      "no se desactivó: se borró"
    );
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    var envio = llamadas(m, "routero_variante_borrar", n);
    assert.equal(envio.length, 1);
    assert.deepEqual(envio[0].args, { p_empresa: EMP, p_op: borrar[0].op_id, p_variante: V2 });
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.variantes[V2], undefined);
    assert.ok(m.srv.t.variantes[V1]);
  }
);

prueba(
  "Quitar una presentación con ventas: se desactiva (variante.guardar activo:false) y no se borra nada",
  async function () {
    var m = await mundoSembrado();
    m.srv.desconectado = true;
    ventaDe(m, 1, { varianteId: V2 });
    await asentar(m);
    var movs = movsDe(m, V2).length;
    assert.ok(movs > 0);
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
    assert.equal(movsDe(m, V2).length, movs, "sus movimientos se conservan");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.equal(llamadas(m, "routero_variante_borrar").length, 0);
    assert.equal(m.srv.t.variantes[V2].activo, false);
  }
);

prueba("Lápidas entrantes de variante y producto: se quitan con sus movimientos", async function () {
  var m = await mundoSembrado();
  // otro dispositivo borra primero V2 y luego el producto entero
  tumba(m.srv, "movimientos", "m-entrada-2");
  tumba(m.srv, "variantes", V2);
  await m.S.sincronizar();
  assert.ok(!m.D.variante(V2), "la presentación se fue");
  assert.equal(movsDe(m, V2).length, 0, "con sus movimientos");
  assert.ok(m.D.variante(V1), "la otra sigue");
  assert.equal(m.D.producto(P1).variantes.length, 1);
  tumba(m.srv, "movimientos", "m-entrada");
  tumba(m.srv, "variantes", V1);
  tumba(m.srv, "productos", P1);
  await m.S.sincronizar();
  assert.ok(!m.D.producto(P1), "el producto se fue");
  assert.equal(movsDe(m, V1).length, 0);
});

/** Cambios locales sin enviar (nombre del producto, precio de una presentación) mientras otro dispositivo borra el producto: al
    volver la red las dos operaciones quedan en conflicto y las lápidas llegan con ellas pendientes. */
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
function opDe(m, entidad, id) {
  return ops(m).filter(function (x) {
    return x.entidad === entidad && x.id === id;
  })[0];
}

prueba("Lápidas entrantes: no se quitan si hay una operación pendiente para ese id", async function () {
  var m = await escenarioConLapidas();
  [
    ["productos", P1],
    ["variantes", V1],
  ].forEach(function (e) {
    var o = opDe(m, e[0], e[1]);
    assert.ok(o, "la operación de " + e[0] + " sigue en la cola");
    assert.equal(o.estado, "conflicto");
    assert.equal(o.servidor && o.servidor.baja, true, "la lápida quedó anotada en la operación");
  });
  assert.ok(m.D.producto(P1), "el producto con operación pendiente se conserva");
  assert.ok(m.D.variante(V1), "la presentación con operación pendiente se conserva");
  assert.equal(m.D.variante(V1).variante.precio, 1111);
  assert.ok(movsDe(m, V1).length > 0, "y sus movimientos");
  // V2 no tiene nada pendiente: su lápida sí se aplica
  assert.ok(!m.D.variante(V2), "la presentación sin operación se quitó");
  assert.equal(movsDe(m, V2).length, 0);
});

prueba("Lápida anotada en la operación: 'usar lo de Routero' quita el producto y sus movimientos", async function () {
  var m = await escenarioConLapidas();
  assert.equal(await m.S.resolver(opDe(m, "productos", P1).op_id, "servidor"), true);
  assert.ok(!m.D.producto(P1), "el producto se fue");
  assert.equal(movsDe(m, V1).length, 0, "y sus movimientos");
  assert.ok(!m.D.variante(V1));
  // la operación de la presentación quedó sin fila: resolverla tampoco deja nada
  var ov = opDe(m, "variantes", V1);
  if (ov) await m.S.resolver(ov.op_id, "servidor");
  await m.S.sincronizar();
  assert.ok(!m.D.producto(P1));
  assert.equal(m.D.movimientos().length, 0);
});

prueba("Lápida anotada en la operación: 'conservar lo mío' deja el producto aquí", async function () {
  var m = await escenarioConLapidas();
  var o = opDe(m, "productos", P1);
  await m.S.resolver(o.op_id, "mio");
  assert.ok(m.D.producto(P1), "el producto sigue");
  assert.equal(m.D.producto(P1).nombre, "Coca-Cola Edit");
  assert.ok(movsDe(m, V1).length > 0, "y sus movimientos");
});

prueba(
  "en_camino: el cambio de estado de la parada sale como aplicar/paradas y el servidor lo guarda",
  async function () {
    var m = await mundoSembrado();
    var r = ventaDe(m, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
    await m.S.sincronizar();
    var pid = m.D.venta(r.venta.id).entrega.paradaId;
    assert.ok(pid, "la venta quedó con parada");
    assert.equal(ops(m).length, 0);
    m.srv.desconectado = true;
    m.D.actualizarEntrega(r.venta.id, { estado: "en_camino" });
    await asentar(m);
    var op = ops(m).filter(function (o) {
      return o.entidad === "paradas";
    });
    assert.equal(op.length, 1, "el estado en_camino ya no se descarta");
    assert.equal(op[0].accion, "aplicar");
    assert.equal(op[0].id, pid);
    assert.equal(op[0].cambios.estado, "en_camino");
    assert.equal(m.D.venta(r.venta.id).entrega.estado, "en_camino");
    m.srv.desconectado = false;
    await m.S.sincronizar();
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.paradas[pid].estado, "en_camino");
    assert.equal(m.D.venta(r.venta.id).entrega.estado, "en_camino");
  }
);

prueba("en_camino: una parada del servidor con ese estado se ve así en el otro dispositivo", async function () {
  var a = await mundoSembrado();
  var r = ventaDe(a, 1, { entrega: { fecha: "2026-11-19", camionId: CAM } });
  await a.S.sincronizar();
  var pid = a.D.venta(r.venta.id).entrega.paradaId;
  var b = await arrancar(A.nuevoMundo({ srv: a.srv, sinCompacto: true }));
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
  "Realtime: un eco de la propia escritura (revisión ya leída, cola vacía) no pide nada al servidor",
  async function () {
    var m = await mundoSembrado();
    assert.equal(typeof m.srv.alSenal, "function", "el mundo registró la función de la señal");
    var cursor = m.D.cola().cursores[EMP + "|" + A.USR];
    assert.ok(cursor > 0);
    var n = m.srv.llamadas.length;
    m.srv.alSenal({ new: { empresa_id: EMP, revision: cursor } });
    await reposo(m);
    assert.equal(llamadas(m, "routero_cambios_desde", n).length, 0);
    m.srv.alSenal({ new: { empresa_id: EMP, revision: cursor - 1 } });
    await reposo(m);
    assert.equal(llamadas(m, "routero_cambios_desde", n).length, 0, "una revisión más vieja tampoco");
  }
);

prueba("Realtime: una revisión nueva sincroniza", async function () {
  var m = await mundoSembrado();
  var cursor = m.D.cola().cursores[EMP + "|" + A.USR];
  m.srv.poner("clientes", C1, { version: 4, datos: { nombre: "Tienda Uno Nueva", direccion: "Calle 1" } });
  var n = m.srv.llamadas.length;
  m.srv.alSenal({ new: { empresa_id: EMP, revision: cursor + 1 } });
  await reposo(m);
  assert.ok(llamadas(m, "routero_cambios_desde", n).length > 0, "pidió los cambios");
  assert.equal(m.D.cliente(C1).nombre, "Tienda Uno Nueva");
});

prueba("Realtime: revisión ya leída pero con una operación pendiente sincroniza", async function () {
  var m = await mundoSembrado();
  var cursor = m.D.cola().cursores[EMP + "|" + A.USR];
  m.srv.desconectado = true;
  var p = m.LP.util.clonar(m.D.producto(P1));
  p.nombre = "Pendiente";
  m.D.guardarProducto(p);
  await asentar(m);
  assert.equal(ops(m).length, 1);
  m.srv.desconectado = false;
  var n = m.srv.llamadas.length;
  m.srv.alSenal({ new: { empresa_id: EMP, revision: cursor } });
  await reposo(m);
  assert.ok(llamadas(m, "routero_cambios_desde", n).length > 0, "sincronizó");
  assert.equal(ops(m).length, 0, "y la operación salió");
  assert.equal(m.srv.t.productos[P1].datos.nombre, "Pendiente");
});

prueba(
  "Presentación creada aquí (alta en cola) y quitada antes de enviar: variante.borrar depende de su alta y sale después",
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
    var quitada = p.variantes[1].id,
      queda = p.variantes[0].id;
    await asentar(m);
    var alta = ops(m).filter(function (o) {
      return o.accion === "variante.guardar" && o.id === quitada;
    })[0];
    assert.ok(alta, "la alta de la presentación está en cola");
    var p2 = m.LP.util.clonar(m.D.producto(p.id));
    p2.variantes = p2.variantes.filter(function (v) {
      return v.id !== quitada;
    });
    m.D.guardarProducto(p2);
    await asentar(m);
    var borrar = ops(m).filter(function (o) {
      return o.accion === "variante.borrar" && o.id === quitada;
    });
    assert.equal(borrar.length, 1);
    assert.ok(borrar[0].depende_de.indexOf(alta.op_id) >= 0, "depende de su alta");
    assert.ok(!m.D.variante(quitada));
    m.srv.desconectado = false;
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await m.S.sincronizar();
    var orden = m.srv.llamadas.slice(n).filter(function (l) {
      return (
        (l.nombre === "routero_variante_guardar" && l.args.p_variante.id === quitada) ||
        l.nombre === "routero_variante_borrar"
      );
    });
    assert.deepEqual(
      orden.map(function (l) {
        return l.nombre;
      }),
      ["routero_variante_guardar", "routero_variante_borrar"],
      "primero la alta y después el borrado"
    );
    assert.equal(ops(m).length, 0);
    assert.equal(m.srv.t.variantes[quitada], undefined, "el servidor no se queda con la presentación");
    assert.ok(m.srv.t.variantes[queda], "la otra sí");
  }
);

prueba(
  "Dos dispositivos borran el mismo producto: el segundo recibe borrado:false y queda consistente",
  async function () {
    var a = await mundoSembrado();
    var b = await arrancar(A.nuevoMundo({ srv: a.srv, sinCompacto: true }));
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
    assert.equal(llamadas(b, "routero_producto_borrar", n).length, 1);
    assert.equal(ops(b).length, 0, "la operación del segundo quedó aplicada");
    assert.ok(!b.D.producto(P1));
    assert.equal(b.D.movimientos().length, a.D.movimientos().length);
    assert.equal(b.srv.ops[Object.keys(b.srv.ops).pop()].borrado, false, "el servidor contestó borrado:false");
  }
);

/** Borrado hecho por otro dispositivo. Como en el servidor real, solo productos y presentaciones dejan lápida. */
function tumba(srv, entidad, id) {
  delete srv.t[entidad][id];
  if (entidad === "movimientos") return;
  srv.bajas.push({ revision: ++srv.rev, entidad: entidad, id: id });
}

(async function () {
  var ok = 0,
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n   ") : e));
      mal++;
    }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
