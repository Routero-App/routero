/* =====================================================================
   pruebas/prueba_traer_piloto.js — Traer los datos del piloto a una empresa de Routero (js/29-traer-piloto.js)
   Node puro: carga los archivos REALES (02-util, 01-almacen, 04-sync-entidad, 29-traer-piloto) con un IndexedDB falso.
   Casos: ids deterministas · limpieza/conteo · operaciones generadas (producto, presentación, cliente, inventario) y sus dependencias ·
   precios especiales reescritos a los ids nuevos · idempotencia · lotes con progreso · cancelar y reanudar · permisos y errores claros ·
   respaldo .json · historial descargable · el origen no se modifica.
   Uso: node pruebas/prueba_traer_piloto.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."),
  EMP = A.EMP;
var cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}

/** Servidor que solo registra y acepta todo. */
function servidorFalso() {
  var s = { llamadas: [] };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        var corre = async function () {
          s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
          return { data: { estado: "aplicada", version: 1, revision: 1 } };
        };
        return {
          abortSignal: corre,
          then: function (ok, mal) {
            return corre().then(ok, mal);
          },
        }; // como el cliente real: se puede esperar directamente
      },
      channel: function () {
        var c = {
          on: function () {
            return c;
          },
          subscribe: function () {
            return c;
          },
        };
        return c;
      },
    };
  };
  return s;
}
async function mundo(opc) {
  var m = A.nuevoMundo(Object.assign({ srv: servidorFalso() }, opc || {}));
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/29-traer-piloto.js"), "utf8"), m.ctx, {
    filename: "public/js/29-traer-piloto.js",
  });
  m.T = m.LP.traerPiloto;
  await m.S.iniciar();
  await m.D.iniciar({ empresaId: EMP, nombre: "Empresa Uno" });
  await m.S.abrir();
  return m;
}
function variante(i, j, extra) {
  return Object.assign(
    {
      id: "V-" + i + "-" + j,
      sabor: "S" + j,
      tamano: "Lata",
      unidades: 24,
      oz: 12,
      sku: "",
      precio: 1000 + j,
      desde: false,
      sinPrecio: false,
      sugerido: false,
      costo: 800,
      existencias: j === 0 ? 10 + i : 0,
      minimo: 2,
      activo: true,
    },
    extra || {}
  );
}
function piloto(n, extra) {
  var productos = [];
  for (var i = 0; i < n; i++)
    productos.push({
      id: "P-" + i,
      nombre: "Producto " + i,
      categoria: i % 2 ? "Sodas" : "Aguas",
      aplicaSodaTax: i % 2 === 1,
      notas: "",
      activo: true,
      variantes: [variante(i, 0), variante(i, 1)],
    });
  var d = {
    origen: "dispositivo",
    config: {
      marca: { nombre: "Mi Marca", colorPrincipal: "#112233", telefono: "555" },
      empresa: { nombre: "Mi Marca", email: "a@b.com" },
    },
    productos: productos,
    clientes: [
      { id: "CL-0000", nombre: "Público en general", especial: true, preciosEspeciales: {} },
      {
        id: "CL-1000",
        nombre: "Tienda A",
        direccion: "Calle 1",
        telefono: "555",
        ciudad: "X",
        estadoCliente: "Activo",
        preciosEspeciales: { "V-0-0": 900, "V-1-1": 950, "V-NOEXISTE": 5, "V-0-1": 0 },
      },
      { id: "CL-1001", nombre: "Tienda B", direccion: "Calle 2", estadoCliente: "Inactivo", preciosEspeciales: {} },
      { id: "CL-1002", nombre: "Tienda C", direccion: "Calle 3", estadoCliente: "Activo", preciosEspeciales: {} },
      { id: "CL-1003", nombre: "Demo", demo: true },
    ],
    ventas: [
      {
        id: "VT-1",
        tipo: "venta",
        ticket: 1001,
        fecha: "2026-10-01T10:00:00Z",
        cliente: { nombre: "Tienda A" },
        vendedor: "Ana",
        lineas: [{ cajas: 2 }],
        subtotal: 2000,
        total: 2000,
        estado: "abierta",
      },
    ],
    pagos: [
      {
        id: "PG-1",
        recibo: 1001,
        fecha: "2026-10-01T11:00:00Z",
        cliente: { nombre: "Tienda A" },
        monto: 1000,
        metodo: "Efectivo",
        aplicaciones: [{ ventaId: "VT-1", ticket: 1001, monto: 1000 }],
      },
    ],
    movimientos: [],
  };
  return Object.assign(d, extra || {});
}
var ops = A.ops,
  eq = A.eq;
function porAccion(m, a) {
  return ops(m).filter(function (o) {
    return o.accion === a;
  });
}
var TODO = { catalogo: true, clientes: true, existencias: true, marca: false };

prueba("Ids deterministas: SHA-1 correcto, UUID válido, estable y distinto por empresa y tipo", async function () {
  var m = await mundo(),
    T = m.T;
  assert.equal(T.sha1hex("abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
  assert.equal(T.sha1hex(""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
  assert.equal(T.sha1hex("á".repeat(100)).length, 40);
  var u = T.uuidDe(EMP, "productos", "P-1");
  assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(u, T.uuidDe(EMP, "productos", "P-1"));
  assert.notEqual(u, T.uuidDe(EMP, "variantes", "P-1"));
  assert.notEqual(u, T.uuidDe("otra", "productos", "P-1"));
  assert.notEqual(u, T.uuidDe(EMP, "productos", "P-2"));
});

prueba(
  "Preparar: cuenta, descarta el mostrador, el material de prueba, inactivos y precios inválidos",
  async function () {
    var m = await mundo(),
      p = m.T.preparar(piloto(3));
    eq(
      {
        a: p.conteos.productos,
        b: p.conteos.presentaciones,
        c: p.conteos.clientes,
        d: p.conteos.preciosEspeciales,
        e: p.conteos.existencias,
        f: p.conteos.categorias,
        g: p.conteos.ventas,
        h: p.conteos.pagos,
      },
      { a: 3, b: 6, c: 2, d: 2, e: 3, f: 2, g: 1, h: 1 }
    );
    assert.equal(p.avisos.preciosSinPresentacion, 1);
    assert.equal(p.avisos.preciosInvalidos, 1);
    assert.equal(p.inactivosOmitidos, 1);
    assert.equal(p.avisos.demo, 1);
    assert.equal(m.T.preparar(piloto(3), { inactivos: true }).conteos.clientes, 3);
    assert.equal(p.conteos.unidades, 10 + 11 + 12);
    assert.ok(p.marca && p.marca.marca.nombre === "Mi Marca" && p.marca.empresa.email === "a@b.com");
    // datos raros no rompen: sin nombre, ids repetidos, existencias enormes
    var raro = piloto(2);
    raro.productos.push(
      { id: "P-0", nombre: "Repetido", variantes: [] },
      { id: "P-x", nombre: "", variantes: [] },
      null
    );
    raro.productos[0].variantes.push(variante(0, 0), variante(0, 9, { existencias: 5e6, precio: "x" }));
    var q = m.T.preparar(raro);
    assert.equal(q.conteos.productos, 2);
    assert.equal(q.avisos.repetidos, 2);
    assert.equal(q.avisos.sinNombre, 1);
    assert.equal(q.avisos.existenciasFueraDeRango, 1);
    assert.equal(
      q.catalogo[0].variantes.filter(function (v) {
        return v.id === "V-0-9";
      })[0].sinPrecio,
      true
    );
  }
);

prueba(
  "Importar: operaciones de producto, presentación, cliente e inventario por la cola normal, con sus dependencias",
  async function () {
    var m = await mundo(),
      D = m.D,
      datos = piloto(3);
    var res = await m.T.importar(datos, TODO, {});
    assert.equal(res.productos.nuevos, 3);
    assert.equal(res.presentaciones.nuevas, 6);
    assert.equal(res.clientes.nuevos, 2);
    assert.equal(res.existencias.nuevas, 3);
    assert.equal(D.productos().length, 3);
    var p0 = D.producto(m.T.uuidDe(EMP, "productos", "P-0"));
    assert.ok(p0 && p0.categoria === "Aguas" && p0.idPiloto === "P-0" && p0.variantes.length === 2);
    assert.ok(D.config().categorias.indexOf("Sodas") >= 0 && D.config().categorias.indexOf("Aguas") >= 0);
    var altas = ops(m).filter(function (o) {
      return o.accion === "aplicar" && o.entidad === "productos";
    });
    assert.equal(altas.length, 3);
    assert.equal(altas[0].version_base, 0);
    eq(Object.keys(altas[0].cambios).sort(), ["activo", "categoria", "foto", "foto_url", "nombre"]);
    assert.equal(altas[0].cambios.categoria, "Aguas");
    var vs = porAccion(m, "variante.guardar");
    assert.equal(vs.length, 6);
    var v00 = vs.filter(function (o) {
      return o.id === m.T.uuidDe(EMP, "variantes", "V-0-0");
    })[0];
    assert.equal(v00.cambios.precio_centavos, 1000);
    assert.equal(v00.cambios.costo_centavos, 800);
    assert.equal(v00.cambios.producto_id, p0.id);
    assert.ok(v00.depende_de.indexOf(altas[0].op_id) >= 0, "la presentación espera al producto");
    var cl = D.cliente(m.T.uuidDe(EMP, "clientes", "CL-1000"));
    var vA = m.T.uuidDe(EMP, "variantes", "V-0-0"),
      vB = m.T.uuidDe(EMP, "variantes", "V-1-1");
    eq(
      cl.preciosEspeciales,
      (function () {
        var o = {};
        o[vA] = 900;
        o[vB] = 950;
        return o;
      })()
    );
    var opc = ops(m).filter(function (o) {
      return o.entidad === "clientes" && o.id === cl.id;
    })[0];
    assert.equal(opc.version_base, 0);
    eq(opc.cambios.precios_especiales, cl.preciosEspeciales);
    assert.equal(opc.cambios.nombre, "Tienda A");
    assert.ok(opc.depende_de.indexOf(v00.op_id) >= 0, "el cliente espera a las presentaciones de sus precios");
    assert.equal(res.preciosEspeciales.nuevos, 2);
    var inv = porAccion(m, "inventario.registrar");
    assert.equal(inv.length, 1);
    assert.equal(inv[0].cambios.tipo, "ajuste");
    assert.equal(inv[0].cambios.lineas.length, 3);
    var l0 = inv[0].cambios.lineas.filter(function (l) {
      return l.variante_id === vA;
    })[0];
    assert.equal(l0.unidades, 10);
    assert.equal(l0.conteo, 10);
    assert.equal(D.variante(vA).variante.existencias, 10);
    assert.ok(inv[0].depende_de.indexOf(v00.op_id) >= 0);
    assert.equal(
      D.clientes().filter(function (c) {
        return c.especial;
      }).length,
      1,
      "solo el Público en general de la empresa"
    );
    assert.equal(D.cliente(m.T.uuidDe(EMP, "clientes", "CL-1003")), null);
    // ids de las operaciones: todo UUID (el servidor los exige)
    ops(m).forEach(function (o) {
      assert.match(o.id, /^[0-9a-f-]{36}$/);
    });
    assert.equal(res.operaciones, ops(m).length);
  }
);

prueba("Las operaciones llegan al servidor en orden y la cola se vacía", async function () {
  var m = await mundo();
  await m.T.importar(piloto(3), TODO, {});
  await m.S.sincronizar();
  await A.reposo(m);
  assert.equal(
    ops(m).length,
    0,
    JSON.stringify(
      ops(m).map(function (o) {
        return [o.accion, o.estado, o.error];
      })
    )
  );
  var orden = m.srv.llamadas
    .filter(function (l) {
      return l.nombre !== "routero_cambios_desde";
    })
    .map(function (l) {
      return l.nombre;
    });
  assert.ok(orden.indexOf("routero_variante_guardar") > orden.indexOf("routero_aplicar"));
  assert.equal(
    orden.filter(function (n) {
      return n === "routero_inventario_registrar";
    }).length,
    1
  );
  assert.equal(m.D.variante(m.T.uuidDe(EMP, "variantes", "V-0-0")).variante.version, 1);
});

prueba(
  "Idempotente: repetir no duplica productos, presentaciones, clientes, existencias ni operaciones",
  async function () {
    var m = await mundo(),
      datos = piloto(5);
    await m.T.importar(datos, TODO, {});
    await m.S.sincronizar();
    await A.reposo(m);
    var nops = ops(m).length,
      enviadas = m.srv.llamadas.filter(function (l) {
        return l.nombre !== "routero_cambios_desde";
      }).length,
      existencia = m.D.variante(m.T.uuidDe(EMP, "variantes", "V-0-0")).variante.existencias;
    var r2 = await m.T.importar(datos, TODO, {});
    assert.equal(r2.productos.nuevos, 0);
    assert.equal(r2.productos.omitidos, 5);
    assert.equal(r2.presentaciones.nuevas, 0);
    assert.equal(r2.clientes.nuevos, 0);
    assert.equal(r2.existencias.nuevas, 0);
    assert.equal(r2.existencias.omitidas, 5);
    assert.equal(r2.operaciones, 0);
    await m.S.sincronizar();
    await A.reposo(m);
    assert.equal(ops(m).length, nops);
    assert.equal(
      m.srv.llamadas.filter(function (l) {
        return l.nombre !== "routero_cambios_desde";
      }).length,
      enviadas,
      "nada nuevo salió al servidor"
    );
    assert.equal(m.D.productos().length, 5);
    assert.equal(m.D.movimientos().length, 5);
    assert.equal(m.D.variante(m.T.uuidDe(EMP, "variantes", "V-0-0")).variante.existencias, existencia);
    var st = m.T.estado();
    assert.equal(st.traidos.productos, 5);
    assert.equal(st.traidos.clientes, 2);
    assert.equal(st.pendiente, null);
    assert.equal(st.corridas.length, 2);
    // una persona que borró un producto importado no lo ve volver al repetir
    m.D.productos().splice(0, 1);
    m.D.invalidar();
    var r3 = await m.T.importar(datos, TODO, {});
    assert.equal(r3.productos.nuevos, 0);
    assert.equal(m.D.productos().length, 4);
  }
);

prueba(
  "Un producto ya traído recibe las presentaciones nuevas de un respaldo más reciente (y nada más)",
  async function () {
    var m = await mundo(),
      d = piloto(2);
    await m.T.importar(d, { catalogo: true }, {});
    d.productos[0].variantes.push(variante(0, 7, { precio: 555 }));
    d.productos[0].nombre = "Nombre cambiado en el piloto";
    var r = await m.T.importar(d, { catalogo: true }, {});
    assert.equal(r.presentaciones.nuevas, 1);
    assert.equal(r.productos.nuevos, 0);
    var p = m.D.producto(m.T.uuidDe(EMP, "productos", "P-0"));
    assert.equal(p.variantes.length, 3);
    assert.equal(p.nombre, "Producto 0", "no pisa lo que ya estaba");
    var alta = porAccion(m, "variante.guardar").filter(function (o) {
      return o.id === m.T.uuidDe(EMP, "variantes", "V-0-7");
    });
    assert.equal(alta.length, 1);
    assert.equal(alta[0].version_base, 0);
    assert.equal(alta[0].cambios.precio_centavos, 555);
  }
);

prueba(
  "Precios especiales: si el catálogo se trajo antes, se reescriben; si se trae después, se completan sin pisar lo editado",
  async function () {
    var m = await mundo(),
      d = piloto(2);
    await m.T.importar(d, { clientes: true }, {}); // sin catálogo: los precios no se pueden reescribir
    var c = m.D.cliente(m.T.uuidDe(EMP, "clientes", "CL-1000"));
    eq(c.preciosEspeciales, {});
    await m.T.importar(d, { catalogo: true }, {});
    var vA = m.T.uuidDe(EMP, "variantes", "V-0-0"),
      vB = m.T.uuidDe(EMP, "variantes", "V-1-1");
    c.preciosEspeciales[vB] = 7777; // la persona editó uno
    var r = await m.T.importar(d, { clientes: true }, {});
    assert.equal(r.clientes.nuevos, 0);
    assert.equal(r.preciosEspeciales.nuevos, 1);
    assert.equal(c.preciosEspeciales[vA], 900);
    assert.equal(c.preciosEspeciales[vB], 7777);
    var ult = ops(m)
      .filter(function (o) {
        return o.entidad === "clientes" && o.id === c.id;
      })
      .pop();
    assert.equal(ult.cambios.precios_especiales[vA], 900);
  }
);

prueba(
  "300 productos: por lotes, con progreso creciente, una transacción por lote y cediendo el control",
  async function () {
    var m = await mundo(),
      d = piloto(300),
      progreso = [],
      antes = m.idb.transacciones.length,
      cedio = 0;
    var t0 = Date.now(),
      vivo = setInterval(function () {
        cedio++;
      }, 0);
    var res = await m.T.importar(d, TODO, {}, function (p) {
      progreso.push(p);
    });
    clearInterval(vivo);
    assert.equal(res.productos.nuevos, 300);
    assert.equal(res.presentaciones.nuevas, 600);
    assert.equal(m.D.productos().length, 300);
    var lotesCat = Math.ceil(300 / m.T.LOTES.productos);
    var cat = progreso.filter(function (p) {
      return p.fase === "catalogo";
    });
    assert.equal(cat.length, lotesCat);
    assert.equal(cat[cat.length - 1].hecho, 300);
    for (var i = 1; i < progreso.length; i++)
      assert.ok(progreso[i].hechos >= progreso[i - 1].hechos, "el avance no retrocede");
    assert.ok(progreso[progreso.length - 1].hechos === progreso[progreso.length - 1].totalGeneral);
    assert.ok(m.idb.transacciones.length - antes >= res.lotes, "cada lote se guarda en su propia transacción");
    assert.ok(cedio >= lotesCat, "cedió el control al navegador entre lotes (" + cedio + ")");
    var ultimo = m.idb.transacciones.filter(function (t) {
      return t.indexOf("productos") >= 0 && t.indexOf("cola") >= 0;
    });
    assert.ok(ultimo.length >= lotesCat, "productos y operaciones viajan juntos");
    assert.equal(
      porAccion(m, "inventario.registrar").length,
      3,
      "300 existencias en lotes de " + m.T.LOTES.existencias
    );
    porAccion(m, "inventario.registrar").forEach(function (o) {
      assert.ok(o.cambios.lineas.length <= 200);
    });
    assert.ok(Date.now() - t0 < 20000);
  }
);

prueba("Cancelar y reanudar: lo traído queda, el pendiente se ve y al continuar no se duplica", async function () {
  var m = await mundo(),
    d = piloto(100),
    lotes = 0;
  var r1 = await m.T.importar(
    d,
    TODO,
    {},
    function (p) {
      if (p.fase === "catalogo") lotes++;
    },
    function () {
      return lotes >= 2;
    }
  );
  assert.equal(r1.cancelada, true);
  assert.equal(m.D.productos().length, 2 * m.T.LOTES.productos);
  var st = m.T.estado();
  assert.ok(
    st.pendiente && st.pendiente.hechos === 2 * m.T.LOTES.productos && st.pendiente.total > 100,
    JSON.stringify(st.pendiente)
  );
  assert.equal(st.corridas.length, 0);
  // se guardó: otro dispositivo "reiniciado" sobre el mismo almacén ve el pendiente y los productos
  await m.D.guardarAhora();
  var m2 = A.nuevoMundo({ idb: m.idb, srv: servidorFalso(), cerrojo: { tomado: false } });
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/29-traer-piloto.js"), "utf8"), m2.ctx);
  await m2.S.iniciar();
  await m2.D.iniciar({ empresaId: EMP, nombre: "E" });
  await m2.S.abrir();
  assert.equal(m2.D.productos().length, 30);
  assert.equal(m2.LP.traerPiloto.estado().pendiente.hechos, 30);
  var r2 = await m2.LP.traerPiloto.importar(d, TODO, {});
  assert.equal(r2.cancelada, false);
  assert.equal(m2.D.productos().length, 100);
  assert.equal(r2.productos.nuevos, 70);
  assert.equal(r2.productos.omitidos, 30);
  assert.equal(m2.LP.traerPiloto.estado().pendiente, null);
  var uuids = {};
  m2.D.productos().forEach(function (p) {
    assert.ok(!uuids[p.id], "repetido");
    uuids[p.id] = 1;
  });
  assert.equal(m2.D.movimientos().length, 100);
});

prueba("Errores claros: sin sesión, sin permiso, sin almacenamiento y archivo inválido", async function () {
  var m = await mundo(),
    T = m.T;
  m.LP.permisos = {
    puede: function (a) {
      return a !== "catalogo:editar";
    },
  };
  await assert.rejects(T.importar(piloto(1), TODO, {}), /no puede editar el catálogo/);
  m.LP.permisos = {
    puede: function (a) {
      return a !== "config:empresa";
    },
  };
  await assert.rejects(T.importar(piloto(1), TODO, {}), /Solo quien configura la empresa/);
  m.LP.permisos = {
    puede: function (a) {
      return a !== "clientes:editar" || false;
    },
  };
  await assert.rejects(T.importar(piloto(1), { clientes: true }, {}), /editar clientes/);
  m.LP.permisos = {
    puede: function () {
      return true;
    },
  };
  assert.equal(m.D.productos().length, 0, "un rechazo no deja nada a medias");
  var sinSesion = A.nuevoMundo({ srv: servidorFalso(), loginInactivo: true });
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/29-traer-piloto.js"), "utf8"), sinSesion.ctx);
  await sinSesion.D.iniciar();
  await assert.rejects(sinSesion.LP.traerPiloto.importar(piloto(1), TODO, {}), /Entre con su cuenta/);
  assert.throws(function () {
    T.leerRespaldo("no es json");
  }, /JSON/);
  assert.throws(function () {
    T.leerRespaldo("{}");
  }, /no es un respaldo/);
  assert.throws(function () {
    T.leerRespaldo(JSON.stringify({ datos: { config: {} } }));
  }, /faltan partes/);
  var ok = T.leerRespaldo(
    JSON.stringify({
      app: "Routero",
      exportado: "2026-11-01T00:00:00Z",
      datos: { config: {}, clientes: [], productos: [piloto(1).productos[0]], ventas: [] },
    })
  );
  assert.equal(ok.origen, "archivo");
  assert.equal(ok.productos.length, 1);
  assert.equal(ok.pagos.length, 0);
  // dos importaciones a la vez: la segunda se rechaza
  var p1 = T.importar(piloto(40), TODO, {});
  await assert.rejects(T.importar(piloto(1), TODO, {}), /en curso/);
  await p1;
});

prueba(
  "Marca, logo y contacto: se aplican localmente y se suben a la empresa; si falla el servidor se avisa",
  async function () {
    var m = await mundo(),
      logo = "data:image/png;base64,iVBORw0KGgo=";
    var d = piloto(1);
    d.config.marca.logo = logo;
    d.config.marca.colorAcento = "#abcdef";
    d.config.marca.colorPrincipal = "rojo";
    var r = await m.T.importar(d, { marca: true }, {});
    assert.equal(r.marca, "aplicada");
    var c = m.D.config();
    assert.equal(c.marca.logo, logo);
    assert.equal(c.marca.colorAcento, "#abcdef");
    assert.notEqual(c.marca.colorPrincipal, "rojo");
    assert.equal(c.empresa.nombre, "Mi Marca");
    assert.equal(c.empresa.email, "a@b.com");
    var rpc = m.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_guardar_marca";
    });
    assert.equal(rpc.length, 1);
    assert.equal(rpc[0].args.p_marca.logo, logo);
    assert.equal(rpc[0].args.p_empresa, EMP);
    var m2 = await mundo();
    var cl = m2.LP.login.cliente();
    var viejo = cl.rpc;
    cl.rpc = function (n, a) {
      if (n === "routero_guardar_marca") return Promise.resolve({ error: { message: "sin red" } });
      return viejo.call(cl, n, a);
    };
    var r2 = await m2.T.importar(d, { marca: true }, {});
    assert.equal(r2.marca, "solo-local");
    assert.ok(
      r2.avisos.some(function (a) {
        return /no se pudo guardar para toda la empresa/.test(a);
      })
    );
    var feo = piloto(1);
    feo.config.marca = { logo: "javascript:alert(1)", nombre: "X" };
    assert.equal(m.T.preparar(feo).avisos.logoInvalido, true);
    assert.equal(m.T.preparar(feo).marca.marca.logo, undefined);
  }
);

prueba("Historial: JSON y CSV de ventas y cobros; el origen no se modifica", async function () {
  var m = await mundo(),
    d = piloto(2),
    copia = JSON.stringify(d);
  var json = JSON.parse(m.T.historial(d, "json"));
  assert.equal(json.ventas.length, 1);
  assert.equal(json.pagos.length, 1);
  assert.equal(json.tipo, "historial-piloto");
  var v = m.T.historial(d, "ventas").split("\r\n");
  assert.equal(v.length, 2);
  assert.match(v[0], /^\uFEFF?Tipo,Ticket/);
  assert.match(v[1], /1001/);
  assert.match(v[1], /10\.00/);
  var p = m.T.historial(d, "pagos").split("\r\n");
  assert.equal(p.length, 2);
  assert.match(p[1], /Efectivo/);
  assert.match(p[1], /1001:10\.00/);
  assert.throws(function () {
    m.T.historial(d, "otro");
  }, /desconocido/);
  await m.T.importar(d, TODO, {});
  assert.equal(JSON.stringify(d), copia, "los datos del piloto no se tocan");
  assert.equal(m.D.ventas().length, 0, "no se crean ventas en el servidor");
  assert.equal(porAccion(m, "venta.confirmar").length, 0);
});

(async function () {
  var bien = 0,
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      bien++;
      console.log("✓ " + cola[i][0]);
    } catch (e) {
      mal++;
      console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n     ") : e));
    }
  }
  console.log("\n" + bien + " ✓, " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
