/* =====================================================================
   tests/test_empty_company.js — New empty company, local data per company and sample material (pure Node)
   Usage: node tests/test_empty_company.js
   Loads the REAL files (js/02-util, 00-seed-data, 00-sample-data, 01-store, 04-entity-sync) in an isolated context.
   Nothing is stored on the device: each company starts empty in memory and the server fills it.
   Cases: isolation per company · new, empty and neutral company · sample material only in memory (no operations, no server
          numbers) · clean deletion · local mode (without a session) with the seed.
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict");
var randomUUID = require("node:crypto").randomUUID;
var ROOT = path.join(__dirname, "..");
var EA = "e0000000-0000-4000-8000-00000000000a",
  EB = "e0000000-0000-4000-8000-00000000000b",
  USR = "a0000000-0000-4000-8000-000000000001";

var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}
function json(x) {
  return JSON.parse(JSON.stringify(x));
}

function mundo(session) {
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
  ctx.LP_SIN_ASISTENTE = !session; // the pilot with the full seed, like the usual app
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  function load(f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  }
  load("public/js/02-util.js");
  load("tests/test-data/00-seed-data.js");
  load("public/js/00-sample-data.js");
  load("public/js/01-store.js");
  var s = session
    ? {
        rol: "dueno",
        empresaId: session.empresaId,
        usuarioId: USR,
        nombre: "Ana",
        correo: "ana@x.com",
        empresa: session.nombre || "X",
      }
    : null;
  ctx.LP.login = {
    activo: !!session,
    sesion: function () {
      return s;
    },
    cliente: function () {
      return null;
    },
  };
  load("public/js/04-entity-sync.js");
  return { LP: ctx.LP, D: ctx.LP.datos, S: ctx.LP.syncEntidad };
}
async function openCompany(id, name) {
  var m = mundo({ empresaId: id, nombre: name });
  await m.D.iniciarSinEmpresa();
  await m.D.iniciar({ empresaId: id, nombre: name });
  return m;
}
function realCustomers(D) {
  return D.clientes().filter(function (c) {
    return c.id !== "CL-0000";
  });
}
function realProduct(D, name, price) {
  return D.guardarProducto({
    nombre: name,
    categoria: "General",
    variantes: [{ tamano: "Unidad", sabor: "", unidades: 1, precio: price || 1000, existencias: 0 }],
  });
}

check(
  "Isolation: company B never sees A's data, and A keeps nothing on return (nothing on the device)",
  async function () {
    var a = await openCompany(EA, "Distribuidora Alfa");
    a.D.guardarCliente({ nombre: "Cliente de Alfa", direccion: "Calle 1", telefono: "555-1" });
    var p = realProduct(a.D, "Producto de Alfa");
    a.D.recibirMercancia([{ varianteId: p.variantes[0].id, cajas: 7 }], "entrada");
    assert.equal(a.D.cola().empresaId, EA);
    assert.ok(a.D.cola().ops.length >= 2, "the writes stay in the in-memory queue");
    // Another tab/account on the same device enters company B
    var b = await openCompany(EB, "Comercial Beta");
    assert.equal(b.D.productos().length, 0);
    assert.equal(realCustomers(b.D).length, 0);
    assert.equal(b.D.ventas().length, 0);
    assert.equal(b.D.movimientos().length, 0);
    assert.equal(b.D.config().empresa.nombre, "Comercial Beta");
    assert.equal(b.D.config().marca.nombre, "Comercial Beta");
    assert.equal(b.D.cola().ops.length, 0, "A's queue doesn't reach B");
    assert.equal(b.D.cola().empresaId, null, "B has its own queue, not tied to A");
    b.D.guardarCliente({ nombre: "Cliente de Beta", direccion: "Calle 2", telefono: "555-2" });
    assert.ok(b.S.activo(), "B's sync is active (not 'another company's data')");
    // A again: starts empty (the server is the only copy)
    var a2 = await openCompany(EA, "Distribuidora Alfa");
    assert.equal(realCustomers(a2.D).length, 0);
    assert.equal(a2.D.productos().length, 0);
    assert.equal(a2.D.cola().ops.length, 0);
  }
);

check("Changing companies on the same page mixes nothing and keeps nothing from before", async function () {
  var m = mundo({ empresaId: EA, nombre: "Alfa" });
  await m.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  m.D.guardarCliente({ nombre: "Solo de Alfa", direccion: "x", telefono: "555" });
  await m.D.iniciar({ empresaId: EB, nombre: "Beta" });
  assert.equal(realCustomers(m.D).length, 0);
  assert.equal(m.D.config().empresa.nombre, "Beta");
  await m.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  assert.deepEqual(json(realCustomers(m.D)), [], "on returning to Alfa the in-memory copy starts empty");
});

check("The local mode's data (La Popular's seed) doesn't appear in any company", async function () {
  var pilot = mundo(null);
  await pilot.D.iniciar();
  assert.ok(pilot.D.productos().length > 100, "local mode carries La Popular's catalog");
  var e = await openCompany(EA, "Alfa");
  assert.equal(e.D.productos().length, 0);
  assert.equal(realCustomers(e.D).length, 0);
  assert.equal(e.D.config().empresa.telefono, "");
  assert.equal(e.D.config().empresa.avisoLegal, "");
  assert.equal(e.D.config().marca.telefono, "");
  assert.equal(e.D.config().marca.ciudad, "");
  assert.equal(e.D.config().marca.logo, "");
});

check(
  "New company: its own name, no products, no customers (only the general public), no sales or inventory, neutral settings",
  async function () {
    var m = await openCompany(EA, "Distribuidora Sol");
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
    assert.equal(D.meta("firmaSemilla"), undefined, "nothing from La Popular was seeded");
    assert.equal(D.asistentePendiente(), false);
    assert.equal(D.cargarCatalogoEjemplo(), 0, "La Popular's catalog is not offered");
    assert.equal(D.hayDemo(), false);
  }
);

check("Reopened company: La Popular's seed doesn't get in (even if it changes)", async function () {
  var m2 = mundo({ empresaId: EA, nombre: "Alfa" });
  m2.LP.semilla.productos.push({
    id: "P-nuevo",
    nombre: "Nuevo de semilla",
    categoria: "Sodas",
    variantes: [{ id: "V-nuevo", precio: 100 }],
  });
  await m2.D.iniciar({ empresaId: EA, nombre: "Alfa" });
  assert.equal(m2.D.productos().length, 0);
});

check("Before choosing a company nothing is loaded", async function () {
  var m = mundo({ empresaId: EA, nombre: "Alfa" });
  await m.D.iniciarSinEmpresa();
  assert.equal(m.D.productos().length, 0);
  assert.equal(m.D.config().marca.nombre, "Mi empresa");
  assert.equal(m.D.config().pedidoMinimoCajas, 0);
  assert.equal(m.D.companySpace(), null);
});

check("Test material: generic, local, marked demo, with no server operations or numbers", async function () {
  var m = await openCompany(EA, "Alfa"),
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
  var customers = realCustomers(D);
  assert.ok(customers.length >= 5 && customers.length <= 7, "5 a 7 negocios inventados: " + customers.length);
  assert.ok(
    customers.every(function (c) {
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
  assert.equal(D.cola().ops.length, 0, "no operation for the server");
  assert.deepEqual(json(D.cola().soloLocal), {});
  assert.equal(m.S.texto(), "Al día");
  assert.equal(D.config().numeracion.proximoTicket, 1001, "it doesn't use the real numbering");
  assert.equal(D.config().numeracion.proximoRecibo, 1001);
  var names = D.productos()
    .map(function (p) {
      return p.nombre;
    })
    .concat(
      customers.map(function (c) {
        return c.nombre;
      })
    )
    .join("|");
  assert.ok(!/coca|pepsi|popular|takis|lay's|goya|sun wholesale/i.test(names), "no La Popular brands or names");
  // what's done with sample material is sample and local too
  var v1 = D.productos()[0].variantes[0],
    stockBefore = v1.existencias;
  var r = D.registrarVenta(
    {
      clienteId: "CL-0000",
      lineas: [{ productoId: D.productos()[0].id, varianteId: v1.id, descripcion: "x", cajas: 2, precio: v1.precio }],
      entrega: { fecha: "2030-01-01", camionId: "" },
    },
    { metodo: "Efectivo", recibido: 100 }
  );
  assert.equal(r.venta.demo, true);
  assert.equal(r.venta.ticket, 90007);
  assert.equal(r.pago.demo, true);
  assert.ok(/^REC-DEMO\d+$/.test(r.pago.recibo));
  assert.equal(v1.existencias, stockBefore - 2);
  assert.ok(
    D.movimientos().every(function (x) {
      return x.demo;
    })
  );
  D.guardarProducto(D.productos()[0]);
  D.guardarCliente(realCustomers(D)[0]);
  D.recibirMercancia([{ varianteId: v1.id, cajas: 3, costo: 100 }], "entrada de prueba");
  D.ajustarExistencia(v1.id, 50, "conteo");
  D.registrarPago({
    clienteId: r.venta.clienteId,
    monto: 100,
    metodo: "Efectivo",
    aplicaciones: [{ ventaId: r.venta.id, ticket: r.venta.ticket, monto: 100 }],
  });
  assert.equal(D.pagos()[D.pagos().length - 1].demo, true);
  D.anularVenta(r.venta.id, "prueba");
  D.actualizarEntrega(D.ventas()[0].id, { estado: "entregado" });
  assert.equal(
    D.cola().ops.length,
    0,
    "neither editing, collecting, voiding nor moving test inventory queues anything"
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
    "a test product is not sold to a real customer"
  );
  assert.equal(D.ventas().length, 7, "the refused sale left nothing");
});

check(
  "RANDOM test material: it changes on each load, made-up prices, the seed repeats it and it leans to the business type",
  async function () {
    var m = await openCompany(EA, "Alfa"),
      E = m.LP.ejemplo;
    var seen = {},
      names = {};
    for (var i = 0; i < 12; i++) {
      var g = E.generar();
      seen[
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
        names[c.nombre] = 1;
        assert.ok(/^555-01\d\d$/.test(c.telefono), "a fictional phone number");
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
    assert.ok(Object.keys(seen).length >= 10, "cada carga sale distinta");
    assert.ok(Object.keys(names).length >= 12, "there is a variety of businesses");
    assert.deepEqual(
      json(E.generar({ semilla: 42 })),
      json(E.generar({ semilla: 42 })),
      "the same seed gives the same result"
    );
    var bakery = E.generar({ tipo: "panaderia", semilla: 5 }).productos.map(function (p) {
      return p.id.replace("P-demo-", "");
    });
    var related = E.ASSORTMENT.filter(function (p) {
      return p.tipos.indexOf("panaderia") >= 0;
    }).map(function (p) {
      return p.k;
    });
    assert.ok(
      bakery.every(function (k) {
        return related.indexOf(k) >= 0;
      }),
      "una panadería ve productos de panadería: " + bakery
    );
    var all = JSON.stringify(json(E.generar({ semilla: 1 })));
    assert.ok(!/coca|pepsi|popular|takis|lay's|goya|deer park|sprite/i.test(all), "no La Popular brands or data");
  }
);

check(
  'Test material: the real things created before and after are not affected, and "Delete" leaves everything clean (inventory included)',
  async function () {
    var m = await openCompany(EA, "Alfa"),
      D = m.D;
    var cli = D.guardarCliente({ nombre: "Cliente Real", direccion: "Calle Real 1", telefono: "555-9" });
    var p = realProduct(D, "Producto Real", 2000),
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
    var opsBefore = D.cola().ops.length;
    assert.ok(opsBefore >= 4);
    var before = json({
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
    assert.equal(D.cola().ops.length, opsBefore, "cargar el material no encola nada");
    // real sale with a real product to a real customer, with the sample material present
    var real2 = D.registrarVenta(
      {
        clienteId: cli.id,
        lineas: [{ productoId: p.id, varianteId: vid, descripcion: "Producto Real", cajas: 1, precio: 2000 }],
        entrega: { fecha: "2030-01-01", camionId: "" },
      },
      null
    );
    assert.equal(real2.venta.ticket, 1002, "the test material doesn't use real numbers");
    assert.ok(!real2.venta.demo);
    // a sample sale to a sample customer with a REAL product doesn't touch the real inventory
    var demoCli = realCustomers(D).filter(function (c) {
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
    assert.equal(
      D.variante(vid).variante.existencias,
      exist,
      "the real inventory doesn't change because of a test sale"
    );
    var middleOps = D.cola().ops.length;
    D.deleteDemo();
    assert.equal(D.hayDemo(), false);
    assert.equal(D.productos().length, 1);
    assert.deepEqual(
      json(
        realCustomers(D).map(function (c) {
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
    assert.deepEqual(json(D.config().categorias), ["General"], "the test material's categories go away");
    assert.equal(D.cola().ops.length, middleOps, "borrar tampoco encola nada");
    assert.equal(D.config().numeracion.proximoTicket, 1003);
    // without the extra sample sale, everything the same as before loading (except the real work done in between)
    assert.equal(JSON.stringify(json(D.productos()[0].variantes[0].precio)), "2000");
    assert.equal(
      JSON.stringify(
        json(
          before.p.map(function (x) {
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
    // se puede volver a cargar y a borrar
    assert.equal(D.cargarDemo(), true);
    D.deleteDemo();
    assert.equal(D.productos().length, 1);
  }
);

check("Local mode (no session): La Popular's seed in memory and a demo with its catalog", async function () {
  var m = mundo(null),
    D = m.D;
  await D.iniciar();
  assert.equal(D.companySpace(), null);
  assert.ok(D.productos().length > 200);
  assert.ok(realCustomers(D).length > 0);
  assert.equal(D.config().empresa.nombre, "Ejemplo Distribuidora");
  assert.equal(D.config().numeracion.proximoTicket, 25370);
  assert.ok(D.config().camiones.length >= 2);
  assert.equal(D.config().pedidoMinimoCajas, 30);
  var before = JSON.stringify(D.productos());
  assert.equal(D.cargarDemo(), true);
  assert.equal(D.ventas().length, 6);
  assert.equal(D.pagos().length, 3);
  assert.equal(D.productos().length, JSON.parse(before).length, "no agrega productos");
  assert.ok(
    D.movimientos().some(function (x) {
      return /Proveedor/.test(x.nota);
    })
  );
  D.deleteDemo();
  assert.equal(D.ventas().length, 0);
  assert.equal(JSON.stringify(D.productos()), before);
  assert.equal(D.config().numeracion.proximoTicket, 25370);
});

check(
  'The sync indicator doesn\'t say "Up to date" if there are changes that only live on the device',
  async function () {
    var m = await openCompany(EA, "Alfa");
    assert.equal(m.S.texto(), "Al día");
    m.S.soloLocal("producto");
    assert.match(m.S.texto(), /solo en este dispositivo: 1/);
  }
);

check("Receipts: the test sale and payment carry the PRUEBA label", function () {
  var R = require("../public/js/receipt.js");
  function text(ls) {
    return ls
      .map(function (l) {
        return JSON.stringify(l);
      })
      .join("\n");
  }
  var sale = {
    tipo: "venta",
    ticket: 90001,
    invoice: "INV-DEMO-90001",
    fecha: new Date().toISOString(),
    cliente: { nombre: "C" },
    lineas: [],
    demo: true,
  };
  assert.match(text(R.lineasVenta(sale, { config: {} })), /PRUEBA/);
  assert.doesNotMatch(text(R.lineasVenta(Object.assign({}, sale, { demo: false }), { config: {} })), /PRUEBA/);
  assert.match(
    text(
      R.lineasPago(
        { recibo: "REC-DEMO1", monto: 100, aplicaciones: [], cliente: { nombre: "C" }, demo: true },
        { config: {} }
      )
    ),
    /PRUEBA/
  );
});

(function next(i) {
  if (i >= queue.length) {
    console.log("\n" + ok + " ✓   " + bad + " ✗");
    process.exit(bad ? 1 : 0);
  }
  var name = queue[i][0];
  Promise.resolve()
    .then(queue[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + name);
      },
      function (e) {
        bad++;
        console.log("✗ " + name + "\n    → " + ((e && e.stack) || e));
      }
    )
    .then(function () {
      next(i + 1);
    });
})(0);
