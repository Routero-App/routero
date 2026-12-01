/* =====================================================================
   pruebas/prueba_empresa_vacia.js — Empresa nueva vacía, datos locales por empresa y material de prueba (Node puro)
   Uso: node pruebas/prueba_empresa_vacia.js
   Carga los archivos REALES (js/02-util, 00-datos-semilla, 00-datos-ejemplo, 01-almacen, 04-sync-entidad) en un contexto aislado con
   un IndexedDB falso que guarda UNA BASE POR NOMBRE (como el navegador) en un "disco" que se comparte entre aperturas.
   Casos: aislamiento por empresa · empresa nueva vacía y neutra · material de prueba solo local (sin operaciones, sin números del servidor)
          · borrado limpio · el piloto (sin empresa) queda igual.
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var randomUUID = require("node:crypto").randomUUID;
var RAIZ = path.join(__dirname, "..");
var EA = "e0000000-0000-4000-8000-00000000000a",
  EB = "e0000000-0000-4000-8000-00000000000b",
  USR = "a0000000-0000-4000-8000-000000000001";

var ok = 0,
  mal = 0,
  cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}
function json(x) {
  return JSON.parse(JSON.stringify(x));
}

/** "Disco" del navegador: nombre de base → Map. */
function crearDisco() {
  return { bases: new Map() };
}
function idbFalso(disco) {
  return {
    open: function (nombre) {
      var req = {};
      setTimeout(function () {
        if (!disco.bases.has(nombre)) disco.bases.set(nombre, new Map());
        var kv = disco.bases.get(nombre);
        req.result = {
          close: function () {},
          objectStoreNames: {
            contains: function () {
              return true;
            },
          },
          createObjectStore: function () {},
          transaction: function (n, modo) {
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
                },
              };
            };
            setTimeout(function () {
              if (modo !== "readwrite") return;
              puestas.forEach(function (p) {
                kv.set(p[0], p[1]);
              });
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
}

/** Un "navegador" con la app real. sesion = { empresaId } o null. */
function mundo(disco, sesion) {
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
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: function () {
      return 1;
    },
    indexedDB: idbFalso(disco),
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
    addEventListener: function () {},
  };
  ctx.window = ctx;
  ctx.LP_SIN_ASISTENTE = !sesion; // el piloto con semilla completa, como la app de siempre
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  function cargar(f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  }
  cargar("public/js/02-util.js");
  cargar("../privado/la-popular/00-datos-semilla.js");
  cargar("public/js/00-datos-ejemplo.js");
  cargar("public/js/01-almacen.js");
  var s = sesion
    ? {
        rol: "dueno",
        empresaId: sesion.empresaId,
        usuarioId: USR,
        nombre: "Ana",
        correo: "ana@x.com",
        empresa: sesion.nombre || "X",
      }
    : null;
  ctx.LP.login = {
    activo: !!sesion,
    sesion: function () {
      return s;
    },
    cliente: function () {
      return null;
    },
  };
  cargar("public/js/04-sync-entidad.js");
  return { LP: ctx.LP, D: ctx.LP.datos, S: ctx.LP.syncEntidad };
}
async function abrirEmpresa(disco, id, nombre) {
  var m = mundo(disco, { empresaId: id, nombre: nombre });
  await m.D.iniciarSinEmpresa();
  await m.D.iniciar({ empresaId: id, nombre: nombre });
  return m;
}
function clientesReales(D) {
  return D.clientes().filter(function (c) {
    return c.id !== "CL-0000";
  });
}
function productoReal(D, nombre, precio) {
  return D.guardarProducto({
    nombre: nombre,
    categoria: "General",
    variantes: [{ tamano: "Unidad", sabor: "", unidades: 1, precio: precio || 1000, existencias: 0 }],
  });
}

prueba("Aislamiento: la empresa B nunca ve los datos de la A en el mismo dispositivo", async function () {
  var disco = crearDisco();
  var a = await abrirEmpresa(disco, EA, "Distribuidora Alfa");
  var cli = a.D.guardarCliente({ nombre: "Cliente de Alfa", direccion: "Calle 1", telefono: "555-1" });
  var p = productoReal(a.D, "Producto de Alfa");
  a.D.recibirMercancia([{ varianteId: p.variantes[0].id, cajas: 7 }], "entrada");
  await a.D.guardarAhora();
  assert.equal(a.D.cola().empresaId, EA);
  // Otra pestaña/cuenta del mismo dispositivo entra a la empresa B
  var b = await abrirEmpresa(disco, EB, "Comercial Beta");
  assert.equal(b.D.productos().length, 0);
  assert.equal(clientesReales(b.D).length, 0);
  assert.equal(b.D.ventas().length, 0);
  assert.equal(b.D.movimientos().length, 0);
  assert.equal(b.D.config().empresa.nombre, "Comercial Beta");
  assert.equal(b.D.config().marca.nombre, "Comercial Beta");
  assert.equal(b.D.cola().ops.length, 0, "la cola de A no llega a B");
  assert.equal(b.D.cola().empresaId, null, "B tiene su propia cola, sin atar a A");
  b.D.guardarCliente({ nombre: "Cliente de Beta", direccion: "Calle 2", telefono: "555-2" });
  await b.D.guardarAhora();
  assert.ok(b.S.activo(), "la sincronización de B está activa (no 'datos de otra empresa')");
  // A sigue con lo suyo
  var a2 = await abrirEmpresa(disco, EA, "Distribuidora Alfa");
  assert.deepEqual(
    json(
      clientesReales(a2.D).map(function (c) {
        return c.nombre;
      })
    ),
    ["Cliente de Alfa"]
  );
  assert.equal(a2.D.productos().length, 1);
  assert.equal(a2.D.productos()[0].variantes[0].existencias, 7);
  assert.ok(a2.D.cola().ops.length >= 2);
  assert.ok(disco.bases.has("routero-emp-" + EA) && disco.bases.has("routero-emp-" + EB));
});

prueba("Cambiar de empresa en la misma página guarda la anterior y no mezcla nada", async function () {
  var disco = crearDisco();
  var m = mundo(disco, { empresaId: EA, nombre: "Alfa" });
  await m.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  m.D.guardarCliente({ nombre: "Solo de Alfa", direccion: "x", telefono: "555" });
  await m.D.iniciar({ empresaId: EB, nombre: "Beta" });
  assert.equal(clientesReales(m.D).length, 0);
  assert.equal(m.D.config().empresa.nombre, "Beta");
  await m.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  assert.deepEqual(
    json(
      clientesReales(m.D).map(function (c) {
        return c.nombre;
      })
    ),
    ["Solo de Alfa"]
  );
});

prueba(
  'Los datos del piloto (base "lapopular") no aparecen en ninguna empresa y quedan intactos en disco',
  async function () {
    var disco = crearDisco();
    var piloto = mundo(disco, null);
    await piloto.D.iniciar();
    await piloto.D.guardarAhora();
    assert.ok(piloto.D.productos().length > 100, "el piloto trae el catálogo de La Popular");
    piloto.D.config().empresa.telefono = "267 304 3650";
    piloto.D.guardarConfig(piloto.D.config());
    await piloto.D.guardarAhora();
    var antes = JSON.stringify([...disco.bases.get("lapopular").entries()]);
    var e = await abrirEmpresa(disco, EA, "Alfa");
    assert.equal(e.D.productos().length, 0);
    assert.equal(clientesReales(e.D).length, 0);
    assert.equal(e.D.config().empresa.telefono, "");
    assert.equal(e.D.config().empresa.avisoLegal, "");
    assert.equal(e.D.config().marca.telefono, "");
    assert.equal(e.D.config().marca.ciudad, "");
    assert.equal(e.D.config().marca.logo, "");
    await e.D.guardarAhora();
    assert.equal(JSON.stringify([...disco.bases.get("lapopular").entries()]), antes, "la base del piloto no se tocó");
  }
);

prueba(
  "Empresa nueva: nombre propio, sin productos, sin clientes (solo Público en general), sin ventas ni inventario, configuración neutra",
  async function () {
    var m = await abrirEmpresa(crearDisco(), EA, "Distribuidora Sol");
    var D = m.D,
      c = D.config();
    assert.equal(c.marca.nombre, "Distribuidora Sol");
    assert.equal(c.marca.nombreCorto, "Distribuidora Sol");
    assert.equal(c.empresa.nombre, "Distribuidora Sol");
    assert.equal(D.productos().length, 0);
    assert.deepEqual(
      json(
        D.clientes().map(function (x) {
          return x.id;
        })
      ),
      ["CL-0000"]
    );
    assert.equal(D.clientes()[0].ciudad, "");
    assert.equal(D.ventas().length, 0);
    assert.equal(D.pagos().length, 0);
    assert.equal(D.movimientos().length, 0);
    assert.deepEqual(json(c.camiones), []);
    assert.deepEqual(json(c.zonas), []);
    assert.deepEqual(json(c.vendedores), []);
    assert.deepEqual(json(c.diasPorZona), {});
    assert.equal(c.pedidoMinimoCajas, 0);
    assert.equal(c.margenPorCaja, 0);
    assert.equal(c.impuestos.ivaActivo, false);
    assert.equal(c.impuestos.sodaActivo, false);
    assert.equal(c.impuestos.ivaPct, 0);
    assert.equal(c.empresa.avisoLegal, "");
    assert.equal(c.empresa.lineaSoda, "");
    assert.equal(c.empresa.pie1, "");
    assert.deepEqual(json(c.categorias), ["General"]);
    assert.equal(c.numeracion.proximoTicket, 1001);
    assert.equal(D.meta("firmaSemilla"), undefined, "no se sembró nada de La Popular");
    assert.equal(D.asistentePendiente(), false);
    assert.equal(D.cargarCatalogoEjemplo(), 0, "el catálogo de La Popular no se ofrece");
    assert.equal(D.hayDemo(), false);
  }
);

prueba("Empresa existente reabierta: la semilla de La Popular no se fusiona (aunque cambie)", async function () {
  var disco = crearDisco();
  var m = await abrirEmpresa(disco, EA, "Alfa");
  await m.D.guardarAhora();
  var m2 = mundo(disco, { empresaId: EA, nombre: "Alfa" });
  m2.LP.semilla.productos.push({
    id: "P-nuevo",
    nombre: "Nuevo de semilla",
    categoria: "Sodas",
    variantes: [{ id: "V-nuevo", precio: 100 }],
  });
  await m2.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  assert.equal(m2.D.productos().length, 0);
});

prueba("Antes de elegir empresa no hay nada cargado ni se escribe nada en disco", async function () {
  var disco = crearDisco();
  var m = mundo(disco, { empresaId: EA, nombre: "Alfa" });
  await m.D.iniciarSinEmpresa();
  assert.equal(m.D.productos().length, 0);
  assert.equal(m.D.config().marca.nombre, "Mi empresa");
  assert.equal(m.D.config().pedidoMinimoCajas, 0);
  await m.D.guardarAhora();
  assert.equal(disco.bases.size, 0);
});

prueba("Material de prueba: genérico, local, marcado demo, sin operaciones ni números del servidor", async function () {
  var m = await abrirEmpresa(crearDisco(), EA, "Alfa"),
    D = m.D;
  assert.equal(D.cargarDemo(), true);
  assert.equal(D.hayDemo(), true);
  assert.equal(D.cargarDemo(), false, "no se carga dos veces");
  var nProd = D.productos().length;
  assert.ok(nProd >= 6 && nProd <= 8, "6 a 8 productos al azar: " + nProd);
  assert.ok(
    D.productos().every(function (p) {
      return (
        p.demo &&
        p.variantes.every(function (v) {
          return v.demo;
        })
      );
    })
  );
  var ctes = clientesReales(D);
  assert.ok(ctes.length >= 5 && ctes.length <= 7, "5 a 7 negocios inventados: " + ctes.length);
  assert.ok(
    ctes.every(function (c) {
      return c.demo;
    })
  );
  assert.equal(D.ventas().length, 6);
  assert.ok(
    D.ventas().every(function (v) {
      return v.demo && v.ticket >= 90001 && /^INV-DEMO-/.test(v.invoice) && !v.ticketProvisional;
    })
  );
  assert.ok(
    D.pagos().length >= 3 &&
      D.pagos().every(function (p) {
        return p.demo && /^REC-DEMO/.test(p.recibo);
      })
  );
  assert.ok(
    D.movimientos().length > 6 &&
      D.movimientos().every(function (x) {
        return x.demo;
      })
  );
  assert.ok(
    D.ventas().some(function (v) {
      return v.entrega && v.entrega.estado === "entregado";
    }) &&
      D.ventas().some(function (v) {
        return v.entrega && v.entrega.estado === "pendiente";
      }),
    "entregas de ejemplo"
  );
  assert.equal(D.cola().ops.length, 0, "ninguna operación para el servidor");
  assert.deepEqual(json(D.cola().soloLocal), {});
  assert.equal(m.S.texto(), "Sincronizado");
  assert.equal(D.config().numeracion.proximoTicket, 1001, "no consume la numeración real");
  assert.equal(D.config().numeracion.proximoRecibo, 1001);
  var nombres = D.productos()
    .map(function (p) {
      return p.nombre;
    })
    .concat(
      ctes.map(function (c) {
        return c.nombre;
      })
    )
    .join("|");
  assert.ok(
    !/coca|pepsi|popular|takis|lay's|goya|sun wholesale/i.test(nombres),
    "nada de marcas ni nombres de La Popular"
  );
  // lo que se hace con material de prueba también es de prueba y local
  var v1 = D.productos()[0].variantes[0],
    existAntes = v1.existencias;
  var r = D.registrarVenta(
    {
      clienteId: "CL-0000",
      lineas: [{ productoId: D.productos()[0].id, varianteId: v1.id, descripcion: "x", cajas: 2, precio: v1.precio }],
      entrega: { fecha: "2030-01-01", camionId: "" },
    },
    { metodo: "Efectivo", recibido: 5000 }
  );
  assert.equal(r.venta.demo, true);
  assert.equal(r.venta.ticket, 90007);
  assert.equal(r.pago.demo, true);
  assert.ok(/^REC-DEMO\d+$/.test(r.pago.recibo));
  assert.equal(v1.existencias, existAntes - 2);
  assert.ok(
    D.movimientos().every(function (x) {
      return x.demo;
    })
  );
  D.guardarProducto(D.productos()[0]);
  D.guardarCliente(clientesReales(D)[0]);
  D.recibirMercancia([{ varianteId: v1.id, cajas: 3, costo: 100 }], "entrada de prueba");
  D.ajustarExistencia(v1.id, 50, "conteo");
  D.registrarPago({ clienteId: clientesReales(D)[1].id, monto: 100, metodo: "Efectivo", aFavor: true });
  assert.equal(D.pagos()[D.pagos().length - 1].demo, true);
  D.anularVenta(r.venta.id, "prueba");
  D.actualizarEntrega(D.ventas()[0].id, { estado: "entregado" });
  assert.equal(
    D.cola().ops.length,
    0,
    "ni editando, cobrando, anulando ni moviendo inventario de prueba se encola algo"
  );
  assert.deepEqual(json(D.cola().soloLocal), {});
  var real = D.guardarCliente({ nombre: "Real", direccion: "x", telefono: "555" }),
    opsN = D.cola().ops.length;
  assert.throws(
    function () {
      D.registrarVenta(
        {
          clienteId: real.id,
          lineas: [{ productoId: D.productos()[0].id, varianteId: v1.id, descripcion: "x", cajas: 1, precio: 1 }],
        },
        null
      );
    },
    /prueba/i,
    "un producto de prueba no se vende a un cliente real"
  );
  assert.equal(D.ventas().length, 7, "la venta rechazada no dejó nada");
});

prueba(
  "Material de prueba ALEATORIO: cambia en cada carga, precios inventados, la semilla lo repite y se inclina al tipo de negocio",
  async function () {
    var m = await abrirEmpresa(crearDisco(), EA, "Alfa"),
      E = m.LP.ejemplo;
    var vistos = {},
      nombres = {};
    for (var i = 0; i < 12; i++) {
      var g = E.generar();
      vistos[
        g.productos
          .map(function (p) {
            return p.id;
          })
          .join(",") +
          "|" +
          g.clientes
            .map(function (c) {
              return c.nombre;
            })
            .join(",")
      ] = 1;
      g.productos.forEach(function (p) {
        p.variantes.forEach(function (v) {
          assert.ok(v.precio > 0 && v.precio % 25 === 24, "precio inventado terminado en 9: " + v.precio);
          assert.ok(v.costo > 0 && v.costo < v.precio);
        });
      });
      g.clientes.forEach(function (c) {
        nombres[c.nombre] = 1;
        assert.ok(/^555-01\d\d$/.test(c.telefono), "teléfono de ficción");
      });
      assert.equal(
        new Set(
          g.clientes.map(function (c) {
            return c.nombre;
          })
        ).size,
        g.clientes.length,
        "sin negocios repetidos"
      );
    }
    assert.ok(Object.keys(vistos).length >= 10, "cada carga sale distinta");
    assert.ok(Object.keys(nombres).length >= 12, "hay variedad de negocios");
    assert.deepEqual(
      json(E.generar({ semilla: 42 })),
      json(E.generar({ semilla: 42 })),
      "la misma semilla da lo mismo"
    );
    var pan = E.generar({ tipo: "panaderia", semilla: 5 }).productos.map(function (p) {
      return p.id.replace("P-demo-", "");
    });
    var afines = E.SURTIDO.filter(function (p) {
      return p.tipos.indexOf("panaderia") >= 0;
    }).map(function (p) {
      return p.k;
    });
    assert.ok(
      pan.every(function (k) {
        return afines.indexOf(k) >= 0;
      }),
      "una panadería ve productos de panadería: " + pan
    );
    var todo = JSON.stringify(json(E.generar({ semilla: 1 })));
    assert.ok(
      !/coca|pepsi|popular|takis|lay's|goya|deer park|sprite/i.test(todo),
      "nada de marcas ni datos de La Popular"
    );
  }
);

prueba(
  'Material de prueba: lo real creado antes y después no se afecta, y "Borrar" lo deja todo limpio (inventario incluido)',
  async function () {
    var m = await abrirEmpresa(crearDisco(), EA, "Alfa"),
      D = m.D;
    var cli = D.guardarCliente({ nombre: "Cliente Real", direccion: "Calle Real 1", telefono: "555-9" });
    var p = productoReal(D, "Producto Real", 2000),
      vid = p.variantes[0].id;
    D.recibirMercancia([{ varianteId: vid, cajas: 10 }], "entrada real");
    var real = D.registrarVenta(
      {
        clienteId: cli.id,
        lineas: [{ productoId: p.id, varianteId: vid, descripcion: "Producto Real", cajas: 3, precio: 2000 }],
        entrega: { fecha: "2030-01-01", camionId: "" },
      },
      { metodo: "Efectivo", recibido: 6000 }
    );
    assert.equal(real.venta.ticket, 1001);
    assert.equal(real.venta.ticketProvisional, true);
    assert.ok(!real.venta.demo);
    var opsAntes = D.cola().ops.length;
    assert.ok(opsAntes >= 4);
    var antes = json({
      p: D.productos(),
      c: D.clientes(),
      v: D.ventas(),
      pg: D.pagos(),
      mv: D.movimientos(),
      cat: D.config().categorias,
      num: D.config().numeracion,
    });
    D.cargarDemo();
    assert.ok(D.productos().length >= 7 && D.productos().length <= 9);
    assert.equal(D.cola().ops.length, opsAntes, "cargar el material no encola nada");
    // venta real con producto real a cliente real, con el material de prueba presente
    var real2 = D.registrarVenta(
      {
        clienteId: cli.id,
        lineas: [{ productoId: p.id, varianteId: vid, descripcion: "Producto Real", cajas: 1, precio: 2000 }],
        entrega: { fecha: "2030-01-01", camionId: "" },
      },
      null
    );
    assert.equal(real2.venta.ticket, 1002, "el material de prueba no consume números reales");
    assert.ok(!real2.venta.demo);
    // una venta de prueba a un cliente de prueba con producto REAL no toca el inventario real
    var demoCli = clientesReales(D).filter(function (c) {
        return c.demo;
      })[0],
      exist = D.variante(vid).variante.existencias;
    var dv = D.registrarVenta(
      {
        clienteId: demoCli.id,
        lineas: [{ productoId: p.id, varianteId: vid, descripcion: "Producto Real", cajas: 2, precio: 2000 }],
        entrega: { fecha: "2030-01-01", camionId: "" },
      },
      null
    );
    assert.equal(dv.venta.demo, true);
    assert.equal(D.variante(vid).variante.existencias, exist, "el inventario real no cambia por una venta de prueba");
    var opsMedio = D.cola().ops.length;
    D.borrarDemo();
    assert.equal(D.hayDemo(), false);
    assert.equal(D.productos().length, 1);
    assert.deepEqual(
      json(
        clientesReales(D).map(function (c) {
          return c.id;
        })
      ),
      [cli.id]
    );
    assert.equal(D.ventas().length, 2);
    assert.ok(
      D.ventas().every(function (v) {
        return !v.demo;
      })
    );
    assert.ok(
      D.movimientos().every(function (x) {
        return !x.demo;
      })
    );
    assert.ok(
      D.pagos().every(function (x) {
        return !x.demo;
      })
    );
    assert.equal(D.variante(vid).variante.existencias, 10 - 3 - 1);
    assert.deepEqual(json(D.config().categorias), ["General"], "las categorías del material de prueba se van");
    assert.equal(D.cola().ops.length, opsMedio, "borrar tampoco encola nada");
    assert.equal(D.config().numeracion.proximoTicket, 1003);
    // sin la venta de prueba extra, todo igual a como estaba antes de cargar (salvo lo real hecho en medio)
    assert.equal(JSON.stringify(json(D.productos()[0].variantes[0].precio)), "2000");
    assert.equal(
      JSON.stringify(
        json(
          antes.p.map(function (x) {
            return x.id;
          })
        )
      ),
      JSON.stringify(
        json(
          D.productos().map(function (x) {
            return x.id;
          })
        )
      )
    );
    // se puede volver a cargar y a borrar, y todo persiste en disco
    assert.equal(D.cargarDemo(), true);
    D.borrarDemo();
    await D.guardarAhora();
    assert.equal(D.productos().length, 1);
  }
);

prueba(
  "Material de prueba y borrado se guardan en el disco de ESA empresa y se recuperan al reabrir",
  async function () {
    var disco = crearDisco();
    var a = await abrirEmpresa(disco, EA, "Alfa");
    a.D.cargarDemo();
    var nA = a.D.productos().length;
    await a.D.guardarAhora();
    var a2 = await abrirEmpresa(disco, EA, "Alfa");
    assert.equal(a2.D.productos().length, nA);
    assert.equal(a2.D.hayDemo(), true);
    var b = await abrirEmpresa(disco, EB, "Beta");
    assert.equal(b.D.productos().length, 0);
    assert.equal(b.D.hayDemo(), false);
    a2.D.borrarDemo();
    await a2.D.guardarAhora();
    var a3 = await abrirEmpresa(disco, EA, "Alfa");
    assert.equal(a3.D.productos().length, 0);
    assert.equal(a3.D.ventas().length, 0);
  }
);

prueba(
  "Piloto (sin empresa): igual que antes — semilla de La Popular, fusión y demostración con su catálogo",
  async function () {
    var disco = crearDisco();
    var m = mundo(disco, null),
      D = m.D;
    await D.iniciar();
    assert.equal(D.nombreBase(), "lapopular");
    assert.equal(D.empresaEspacio(), null);
    assert.ok(D.productos().length > 200);
    assert.ok(clientesReales(D).length > 0);
    assert.equal(D.config().empresa.nombre, "La Popular Distribuidora");
    assert.equal(D.config().numeracion.proximoTicket, 25370);
    assert.ok(D.config().camiones.length >= 2);
    assert.equal(D.config().pedidoMinimoCajas, 30);
    assert.ok(D.meta("firmaSemilla"), "la fusión de semilla sigue activa");
    var antes = JSON.stringify(D.productos());
    assert.equal(D.cargarDemo(), true);
    assert.equal(D.ventas().length, 6);
    assert.equal(D.pagos().length, 3);
    assert.equal(D.productos().length, JSON.parse(antes).length, "no agrega productos");
    assert.ok(
      D.movimientos().some(function (x) {
        return /Proveedor/.test(x.nota);
      })
    );
    D.borrarDemo();
    assert.equal(D.ventas().length, 0);
    assert.equal(JSON.stringify(D.productos()), antes);
    assert.equal(D.config().numeracion.proximoTicket, 25370);
  }
);

prueba(
  'El indicador de sincronización no dice "Sincronizado" si hay cambios que solo viven en el dispositivo',
  async function () {
    var m = await abrirEmpresa(crearDisco(), EA, "Alfa");
    assert.equal(m.S.texto(), "Sincronizado");
    m.S.soloLocal("producto");
    assert.match(m.S.texto(), /solo en este dispositivo: 1/);
  }
);

prueba("Recibos: la venta y el cobro de prueba llevan el rótulo PRUEBA", function () {
  var R = require("../public/js/recibo.js");
  function texto(ls) {
    return ls
      .map(function (l) {
        return JSON.stringify(l);
      })
      .join("\n");
  }
  var venta = {
    tipo: "venta",
    ticket: 90001,
    invoice: "INV-DEMO-90001",
    fecha: new Date().toISOString(),
    cliente: { nombre: "C" },
    lineas: [],
    demo: true,
  };
  assert.match(texto(R.lineasVenta(venta, { config: {} })), /PRUEBA/);
  assert.doesNotMatch(texto(R.lineasVenta(Object.assign({}, venta, { demo: false }), { config: {} })), /PRUEBA/);
  assert.match(
    texto(
      R.lineasPago(
        { recibo: "REC-DEMO1", monto: 100, aplicaciones: [], cliente: { nombre: "C" }, demo: true },
        { config: {} }
      )
    ),
    /PRUEBA/
  );
});

(function siguiente(i) {
  if (i >= cola.length) {
    console.log("\n" + ok + " ✓   " + mal + " ✗");
    process.exit(mal ? 1 : 0);
  }
  var nombre = cola[i][0];
  Promise.resolve()
    .then(cola[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + nombre);
      },
      function (e) {
        mal++;
        console.log("✗ " + nombre + "\n    → " + ((e && e.stack) || e));
      }
    )
    .then(function () {
      siguiente(i + 1);
    });
})(0);
