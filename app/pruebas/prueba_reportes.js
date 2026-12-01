/* =====================================================================
   prueba_reportes.js — Reportes del dueño (js/30-reportes.js), sin navegador.
   Periodos · tramos de antigüedad en los bordes (7/8, 30/31, 60/61 días) · día en la hora LOCAL del dispositivo ·
   anuladas y cotizaciones fuera · totales por día/vendedor/producto/cliente · bajo precio de lista · cobros por forma de pago ·
   permisos (alcance de ventas, costos, saldos, módulo) · CSV sin fórmulas · una sola pasada y 5.000 ventas en < 300 ms.
   ===================================================================== */
"use strict";
process.env.TZ = "America/New_York"; // antes de crear cualquier fecha: los días se cuentan en la hora local
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var ok = 0;
/** Compara por valor (los arreglos creados dentro del contexto vm son de otro "realm"). */
function eq(a, b, msg) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, msg);
}
function prueba(n, f) {
  f();
  ok++;
  console.log("✓ " + n);
}

var modulos = {};
var datos = { ventas: [], pagos: [], variantes: {}, demo: false };
function pagado(id) {
  var s = 0;
  datos.pagos.forEach(function (p) {
    if (!p.anulado)
      p.aplicaciones.forEach(function (a) {
        if (a.ventaId === id) s += a.monto;
      });
  });
  return s;
}
var cachePagado = null;
var ctx = {
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  Intl: Intl,
  document: { body: { classList: { toggle: function () {} } } },
  LP: {
    pantallas: {},
    ui: { IC: {}, al: function () {} },
    pers: {
      modulo: function (k) {
        return modulos[k] !== false;
      },
    },
    voc: function (k, o) {
      return { unidad: "Cajas", vendedor: "vendedor", cliente: "cliente" }[k] || k;
    },
    marca: {
      nombreCorto: function () {
        return "Mi Empresa";
      },
    },
    datos: {
      ventas: function () {
        return datos.ventas;
      },
      pagos: function () {
        return datos.pagos;
      },
      variante: function (id) {
        return datos.variantes[id] ? { producto: {}, variante: datos.variantes[id] } : null;
      },
      saldoVenta: function (v) {
        if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
        if (!cachePagado) {
          cachePagado = {};
          datos.pagos.forEach(function (p) {
            if (!p.anulado)
              p.aplicaciones.forEach(function (a) {
                cachePagado[a.ventaId] = (cachePagado[a.ventaId] || 0) + a.monto;
              });
          });
        }
        return v.total - (cachePagado[v.id] || 0);
      },
      hayDemo: function () {
        return datos.demo;
      },
      config: function () {
        return {};
      },
    },
  },
};
ctx.window = ctx;
vm.createContext(ctx);
require("./ayuda_i18n").preparar(ctx, "en");
["02-util.js", "06-permisos.js", "30-reportes.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js", f), "utf8"), ctx, { filename: f });
});
var LP = ctx.LP,
  R = LP.reportes,
  P = LP.permisos,
  U = LP.util;
function nuevoCaso() {
  datos.ventas = [];
  datos.pagos = [];
  cachePagado = null;
}

var HOY = "2026-11-23"; // lunes
var nv = 0;
/** Venta a mediodía local del día dado (o en la hora ISO exacta). lineas: [[varianteId, cajas, precio, precioLista?]] */
function venta(dia, o) {
  o = o || {};
  var lineas = (o.lineas || [["V1", 1, 1000]]).map(function (l) {
    var x = { varianteId: l[0], descripcion: "Prod " + l[0], cajas: l[1], precio: l[2] };
    if (l[3] !== undefined) x.precioLista = l[3];
    if (l[4]) x.origenPrecio = l[4];
    return x;
  });
  var total =
    o.total !== undefined
      ? o.total
      : lineas.reduce(function (s, l) {
          return s + l.cajas * l.precio;
        }, 0);
  var v = {
    id: "VT-" + ++nv,
    ticket: 1000 + nv,
    tipo: o.tipo || "venta",
    estado: o.estado || "abierta",
    fecha: o.iso || new Date(dia + "T12:00:00").toISOString(),
    clienteId: o.cli || "C1",
    cliente: { nombre: o.cliNombre || "Cliente " + (o.cli || "C1") },
    vendedor: o.vend === undefined ? "Ana" : o.vend,
    creadaPor: o.por || "u-ana",
    lineas: lineas,
    total: total,
  };
  if (o.demo) v.demo = true;
  datos.ventas.push(v);
  cachePagado = null;
  return v;
}
function pago(dia, monto, metodo, apps, o) {
  o = o || {};
  var p = {
    id: "PG-" + ++nv,
    fecha: o.iso || new Date(dia + "T15:00:00").toISOString(),
    monto: monto,
    metodo: metodo,
    aplicaciones: apps || [],
    anulado: !!o.anulado,
  };
  datos.pagos.push(p);
  cachePagado = null;
  return p;
}

prueba(
  "Periodos: hoy, semana desde el lunes, este mes, mes pasado (también en enero), rango invertido y rango inválido",
  function () {
    eq(JSON.parse(JSON.stringify(R.rango("hoy", HOY))), { desde: HOY, hasta: HOY });
    eq(JSON.parse(JSON.stringify(R.rango("semana", "2026-11-26"))), { desde: "2026-11-23", hasta: "2026-11-26" });
    eq(JSON.parse(JSON.stringify(R.rango("semana", "2026-11-29"))), { desde: "2026-11-23", hasta: "2026-11-29" }); // domingo
    eq(JSON.parse(JSON.stringify(R.rango("mes", HOY))), { desde: "2026-11-01", hasta: HOY });
    eq(JSON.parse(JSON.stringify(R.rango("mesPasado", HOY))), { desde: "2026-10-01", hasta: "2026-10-31" });
    eq(JSON.parse(JSON.stringify(R.rango("mesPasado", "2027-01-15"))), { desde: "2026-12-01", hasta: "2026-12-31" });
    eq(JSON.parse(JSON.stringify(R.rango("mesPasado", "2028-03-31"))), { desde: "2028-02-01", hasta: "2028-02-29" });
    eq(JSON.parse(JSON.stringify(R.rango("rango", HOY, "2026-11-20", "2026-11-02"))), {
      desde: "2026-11-02",
      hasta: "2026-11-20",
    });
    assert.strictEqual(R.rango("rango", HOY, "", "2026-11-02"), null);
    assert.strictEqual(R.rango("rango", HOY, "2026-02-30", "2026-03-02"), null);
  }
);

prueba("Tramos de antigüedad en los bordes: 7→0–7, 8→8–30, 30→8–30, 31→31–60, 60→31–60, 61→más de 60", function () {
  [
    [0, 0],
    [7, 0],
    [8, 1],
    [30, 1],
    [31, 2],
    [60, 2],
    [61, 3],
    [400, 3],
  ].forEach(function (c) {
    assert.strictEqual(R.tramo(c[0]), c[1], c[0] + " días");
  });
  nuevoCaso();
  [7, 8, 30, 31, 60, 61].forEach(function (d, i) {
    venta(U.sumarDias(HOY, -d), { cli: "C" + i, total: 100 * (i + 1) });
  });
  // una con el saldo pagado, una anulada y una cotización: fuera de la cartera
  var pagada = venta(U.sumarDias(HOY, -90), { cli: "CP", total: 5000 });
  pago(HOY, 5000, "Efectivo", [{ ventaId: pagada.id, monto: 5000 }]);
  venta(U.sumarDias(HOY, -90), { cli: "CX", total: 7000, estado: "anulada" });
  venta(U.sumarDias(HOY, -90), { cli: "CQ", total: 9000, tipo: "cotizacion" });
  var r = R.calcular({ hoy: HOY, desde: HOY, hasta: HOY, verCartera: true });
  eq(Array.from(r.cartera.tramos), [100, 200 + 300, 400 + 500, 600]);
  assert.strictEqual(r.cartera.total, 2100);
  assert.strictEqual(r.cartera.tickets, 6);
  var c5 = r.cartera.clientes.filter(function (x) {
    return x.clave === "C5";
  })[0];
  eq(Array.from(c5.tramos), [0, 0, 0, 600]);
  assert.strictEqual(c5.dias, 61);
  assert(
    !r.cartera.clientes.some(function (x) {
      return /^C[PXQ]$/.test(x.clave);
    })
  );
  // un abono parcial deja solo el resto en su tramo
  pago(HOY, 50, "Zelle", [{ ventaId: datos.ventas[0].id, monto: 50 }]);
  assert.strictEqual(R.calcular({ hoy: HOY, verCartera: true }).cartera.tramos[0], 50);
});

prueba(
  "Zona horaria local: 03:30 y 04:59 UTC del 10 nov cuentan el 9 nov (Nueva York); 05:00 UTC ya es el 10",
  function () {
    nuevoCaso();
    venta(null, { iso: "2026-11-10T03:30:00.000Z", total: 100 });
    venta(null, { iso: "2026-11-10T04:59:00.000Z", total: 200 });
    venta(null, { iso: "2026-11-10T05:00:00.000Z", total: 400 });
    pago(null, 70, "Efectivo", [], { iso: "2026-11-10T04:00:00.000Z" });
    var d9 = R.calcular({ hoy: HOY, desde: "2026-11-09", hasta: "2026-11-09", verCobros: true }),
      d10 = R.calcular({ hoy: HOY, desde: "2026-11-10", hasta: "2026-11-10", verCobros: true });
    assert.strictEqual(d9.resumen.total, 300);
    assert.strictEqual(d9.resumen.tickets, 2);
    assert.strictEqual(d10.resumen.total, 400);
    assert.strictEqual(d9.cobros.total, 70);
    assert.strictEqual(d10.cobros.total, 0);
    // horario de verano: 1 nov 2026 (cambio de hora) no rompe la diferencia de días
    assert.strictEqual(R.diasEntre("2026-10-31", "2026-11-02"), 2);
    assert.strictEqual(R.diasEntre("2026-03-07", "2026-03-09"), 2);
  }
);

prueba(
  "Totales por día, vendedor, producto (top 10 y resto) y cliente; anuladas y cotizaciones fuera; días sin ventas en la gráfica",
  function () {
    nuevoCaso();
    datos.variantes = {};
    for (var i = 1; i <= 12; i++) datos.variantes["P" + i] = { precio: 1000, costo: i === 12 ? null : 600 };
    venta("2026-11-20", {
      vend: "Ana",
      cli: "C1",
      lineas: [
        ["P1", 10, 1000],
        ["P2", 2, 1000],
      ],
    });
    venta("2026-11-20", { vend: "Beto", cli: "C2", lineas: [["P1", 5, 1000]] });
    venta("2026-11-22", {
      vend: "Ana",
      cli: "C2",
      lineas: [
        ["P3", 1, 1000],
        ["P4", 1, 1000],
        ["P5", 1, 1000],
        ["P6", 1, 1000],
        ["P7", 1, 1000],
        ["P8", 1, 1000],
        ["P9", 1, 1000],
        ["P10", 1, 1000],
        ["P11", 1, 900],
        ["P12", 1, 800],
      ],
    });
    venta("2026-11-21", { vend: "Ana", estado: "anulada", lineas: [["P1", 99, 1000]] });
    venta("2026-11-21", { vend: "Ana", tipo: "cotizacion", lineas: [["P1", 99, 1000]] });
    venta("2026-11-19", { vend: "Ana", lineas: [["P1", 99, 1000]] }); // fuera del periodo
    var r = R.calcular({ hoy: HOY, desde: "2026-11-20", hasta: "2026-11-22", verCostos: true });
    assert.strictEqual(r.resumen.tickets, 3);
    assert.strictEqual(r.resumen.cajas, 27);
    assert.strictEqual(r.resumen.total, 12000 + 5000 + 9700);
    assert.strictEqual(r.resumen.promedio, Math.round(26700 / 3));
    eq(
      r.dias.map(function (d) {
        return [d.clave, d.tickets, d.cajas, d.total];
      }),
      [
        ["2026-11-20", 2, 17, 17000],
        ["2026-11-21", 0, 0, 0],
        ["2026-11-22", 1, 10, 9700],
      ]
    );
    eq(
      r.vendedores.map(function (x) {
        return [x.nombre, x.tickets, x.total];
      }),
      [
        ["Ana", 2, 21700],
        ["Beto", 1, 5000],
      ]
    );
    eq(
      r.clientes.map(function (x) {
        return [x.clave, x.tickets, x.total];
      }),
      [
        ["C2", 2, 14700],
        ["C1", 1, 12000],
      ]
    );
    assert.strictEqual(r.productos.todos.length, 12);
    assert.strictEqual(r.productos.top.length, 10);
    assert.strictEqual(r.productos.top[0].clave, "P1");
    assert.strictEqual(r.productos.top[0].cajas, 15);
    assert.strictEqual(r.productos.top[0].importe, 15000);
    assert.strictEqual(r.productos.resto.n, 2);
    assert.strictEqual(r.productos.resto.importe, 1700);
    assert.strictEqual(r.productos.resto.sinCosto, true);
    // margen: solo con costo conocido (P12 sin costo queda fuera)
    assert.strictEqual(r.resumen.costo, 26 * 600);
    assert.strictEqual(r.resumen.margen, 26700 - 800 - 26 * 600);
    assert.strictEqual(r.resumen.sinCosto, 1);
  }
);

prueba(
  "Bajo precio de lista: precio guardado vs. usado, respaldo del catálogo (marcado), origen y diferencia",
  function () {
    nuevoCaso();
    datos.variantes = { A: { precio: 1000 }, B: { precio: 2000 }, C: { precio: 500, sinPrecio: true } };
    venta(HOY, {
      vend: "Ana",
      cli: "C1",
      lineas: [
        ["A", 3, 900, 1000, "manual"],
        ["A", 1, 1000, 1000],
        ["B", 2, 1900, 2000, "especial"],
      ],
    });
    venta(HOY, {
      vend: "Beto",
      cli: "C2",
      lineas: [
        ["B", 1, 1500],
        ["A", 1, 1200],
        ["C", 1, 100],
      ],
    }); // sin precioLista (aún no sincroniza): catálogo
    venta(HOY, { vend: "Beto", estado: "anulada", lineas: [["A", 5, 1, 1000]] });
    var r = R.calcular({ hoy: HOY, desde: HOY, hasta: HOY });
    var b = r.bajo.filas.map(function (x) {
      return [x.vendedor, x.producto, x.cajas, x.lista, x.precio, x.diferencia, x.origen, x.estimada];
    });
    eq(
      b.sort(),
      [
        ["Ana", "Prod A", 3, 1000, 900, 300, "manual", false],
        ["Ana", "Prod B", 2, 2000, 1900, 200, "especial", false],
        ["Beto", "Prod B", 1, 2000, 1500, 500, "manual", true],
      ].sort()
    );
    assert.strictEqual(r.bajo.total, 1000);
    assert.strictEqual(r.bajo.estimadas, 1);
  }
);

prueba(
  "Bajo precio de lista: una línea 'sin_lista' (precio fijado por quien vende) no se confunde con un cambio manual ni con un especial",
  function () {
    nuevoCaso();
    datos.variantes = { A: { precio: 1000 }, C: { precio: 500, sinPrecio: true } };
    venta(HOY, {
      vend: "Beto",
      cli: "C2",
      lineas: [
        ["C", 2, 100, undefined, "sin_lista"],
        ["A", 1, 900, 1000, "manual"],
      ],
    }); // C: lista solo en el catálogo de este dispositivo
    var r = R.calcular({ hoy: HOY, desde: HOY, hasta: HOY });
    var b = r.bajo.filas.map(function (x) {
      return [x.producto, x.origen];
    });
    eq(
      b.sort(),
      [["Prod A", "manual"]],
      "una presentación sin precio de lista no cuenta como 'bajo lista': no hay con qué comparar"
    );
    datos.variantes.C = { precio: 500 }; // el dueño le puso lista después: ahora sí se compara con el catálogo, y el origen sigue siendo 'sin_lista'
    r = R.calcular({ hoy: HOY, desde: HOY, hasta: HOY });
    eq(
      r.bajo.filas
        .map(function (x) {
          return [x.producto, x.origen, x.estimada];
        })
        .sort(),
      [
        ["Prod A", "manual", false],
        ["Prod C", "sin_lista", true],
      ]
    );
  }
);

prueba("Cobros por forma de pago: periodo, anulados fuera, orden por importe", function () {
  nuevoCaso();
  var v = venta(HOY, { total: 10000 });
  pago(HOY, 3000, "Efectivo", [{ ventaId: v.id, monto: 3000 }]);
  pago(HOY, 5000, "Zelle", [{ ventaId: v.id, monto: 5000 }]);
  pago(HOY, 1000, "Efectivo", []);
  pago(HOY, 999, "Cheque", [], { anulado: true });
  pago("2026-11-01", 777, "Tarjeta", []);
  var r = R.calcular({ hoy: HOY, verCobros: true });
  eq(
    r.cobros.metodos.map(function (m) {
      return [m.metodo, m.n, m.total];
    }),
    [
      ["Zelle", 1, 5000],
      ["Efectivo", 2, 4000],
    ]
  );
  assert.strictEqual(r.cobros.total, 9000);
  assert.strictEqual(r.cobros.n, 3);
  eq(LP.reportes.filasCSV("cobros", r)[1], ["Zelle", 1, "50.00"]);
  LP.i18n.cambiar && LP.i18n.cambiar("es");
  assert.strictEqual(LP.reportes.filasCSV("cobros", r)[2][0], "Efectivo");
  LP.i18n.cambiar && LP.i18n.cambiar("en");
  assert.strictEqual(LP.reportes.filasCSV("cobros", r)[2][0], "Cash");
});

prueba(
  "Permisos: alcance propias / propias_dia (por creadaPor, nunca por nombre), costos, saldos, cobros y módulo reportes",
  function () {
    nuevoCaso();
    datos.variantes = { A: { precio: 1000, costo: 400 } };
    var ahora = new Date(HOY + "T16:00:00").toISOString();
    var mia = venta(HOY, { por: "u-vera", vend: "Vera", lineas: [["A", 2, 1000]] });
    var miaVieja = venta("2026-11-10", { por: "u-vera", vend: "Vera", lineas: [["A", 1, 1000]] });
    var ajena = venta(HOY, { por: "u-otro", vend: "Vera", lineas: [["A", 7, 1000]] }); // mismo nombre de vendedor, otra persona
    pago(HOY, 500, "Efectivo", [{ ventaId: mia.id, monto: 500 }]);
    pago(HOY, 7000, "Zelle", [{ ventaId: ajena.id, monto: 7000 }]);
    pago(HOY, 900, "Cheque", [
      { ventaId: mia.id, monto: 100 },
      { ventaId: ajena.id, monto: 800 },
    ]);
    // sin sesión (modo de siempre): todo
    P.poner(null);
    var todo = R.calcular({ hoy: HOY, ahora: ahora, desde: "2026-11-01", hasta: HOY });
    assert.strictEqual(todo.resumen.tickets, 3);
    assert.strictEqual(todo.verCostos, true);
    assert(todo.cartera && todo.cobros);
    assert.strictEqual(P.puede("ver:reportes"), true);
    // vendedor de la plantilla: propias del día, sin costos ni ver:pagos, con cobro:registrar
    P.poner({ rol: "vendedor", usuarioId: "u-vera", empresaId: "e", empresaCfg: { zona_horaria: "America/New_York" } });
    assert.strictEqual(P.puede("ver:reportes"), true);
    assert.strictEqual(P.puedeRuta({ nombre: "reportes", args: [], query: {} }), true);
    var r = R.calcular({ hoy: HOY, ahora: ahora, desde: "2026-11-01", hasta: HOY });
    assert.strictEqual(r.restringido, true);
    assert.strictEqual(r.alcance, "propias_dia");
    eq(
      r.vendedores.map(function (x) {
        return [x.nombre, x.tickets, x.cajas];
      }),
      [["Vera", 1, 2]]
    );
    assert.strictEqual(r.verCostos, false);
    assert.strictEqual(r.resumen.costo, null);
    assert.strictEqual(r.resumen.margen, null);
    assert.strictEqual(r.cartera, null, "sin ver:pagos no hay cartera");
    eq(
      r.cobros.metodos
        .map(function (m) {
          return [m.metodo, m.total];
        })
        .sort(),
      [
        ["Cheque", 100],
        ["Efectivo", 500],
      ],
      "solo lo aplicado a sus ventas"
    );
    var cab = R.filasCSV("productos", r)[0];
    assert.strictEqual(cab.length, 3);
    assert(cab.indexOf("Cost") < 0 && cab.indexOf("Gross margin") < 0);
    // propias (todas las fechas): también la vieja; con costos:ver y ver:pagos aparecen costos y cartera (de lo suyo)
    P.poner({
      usuarioId: "u-vera",
      empresaId: "e",
      perfil: { permisos: ["ver:ventas", "costos:ver", "ver:pagos"], alcance_ventas: "propias" },
    });
    r = R.calcular({ hoy: HOY, ahora: ahora, desde: "2026-11-01", hasta: HOY });
    assert.strictEqual(r.resumen.tickets, 2);
    assert.strictEqual(r.resumen.cajas, 3);
    assert.strictEqual(r.resumen.costo, 1200);
    assert.strictEqual(r.cartera.total, 2000 - 600 + 1000);
    assert(r.clientes.length === 1 && r.vendedores.length === 1);
    assert(R.filasCSV("productos", r)[0].indexOf("Cost") > 0);
    // sin ver:ventas no hay reportes; con el módulo apagado tampoco (aunque sea dueño)
    P.poner({ usuarioId: "u", empresaId: "e", perfil: { permisos: ["ver:pos"], alcance_ventas: "todas" } });
    assert.strictEqual(P.puede("ver:reportes"), false);
    assert.strictEqual(P.puedeRuta({ nombre: "reportes", args: [], query: {} }), false);
    P.poner({ rol: "dueno", usuarioId: "u", empresaId: "e" });
    assert.strictEqual(P.puede("ver:reportes"), true);
    modulos.reportes = false;
    assert.strictEqual(P.puede("ver:reportes"), false);
    delete modulos.reportes;
    modulos.cobros = false;
    var pm = R.permisos();
    assert.strictEqual(pm.cartera, false);
    assert.strictEqual(pm.cobros, false);
    delete modulos.cobros;
    // dueño: todas, incluida la ajena; el material de prueba cuenta mientras esté cargado (vive en las mismas colecciones)
    venta(HOY, { demo: true, por: "u-x", lineas: [["A", 4, 1000]] });
    r = R.calcular({ hoy: HOY, ahora: ahora, desde: HOY, hasta: HOY });
    assert.strictEqual(r.resumen.tickets, 3);
    assert.strictEqual(r.resumen.cajas, 13);
    P.poner(null);
  }
);

prueba(
  "CSV: encabezados traducidos, centavos a texto y celdas con fórmulas neutralizadas (LP.util.escribirCSV)",
  function () {
    nuevoCaso();
    datos.variantes = {};
    venta(HOY, { cli: "X", cliNombre: '=HYPERLINK("http://x")', vend: "@Ana", lineas: [["Z", 2, 1234]] });
    var r = R.calcular({ hoy: HOY, verCostos: false });
    var csv = U.escribirCSV(R.filasCSV("clientes", r));
    assert(csv.indexOf("'=HYPERLINK") > 0 && csv.indexOf(",=HYPERLINK") < 0, csv);
    assert(U.escribirCSV(R.filasCSV("vendedores", r)).indexOf("'@Ana") > 0);
    eq(R.filasCSV("dias", r)[0], ["Day", "Tickets", "Cajas", "Total"]);
    eq(R.filasCSV("dias", r)[1], [HOY, 1, 2, "24.68"]);
    assert.strictEqual(R.nombreCSV("dias", r), "mi-empresa-report-dias-" + HOY + "_" + HOY + ".csv");
    eq(R.filasCSV("cartera", Object.assign({}, r, { cartera: null })), []);
  }
);

prueba("Rendimiento: 5.000 ventas (3 líneas) y 2.000 cobros en una sola pasada, < 300 ms", function () {
  nuevoCaso();
  datos.variantes = {};
  for (var k = 0; k < 40; k++) datos.variantes["S" + k] = { precio: 1500 + k * 10, costo: 900 };
  var vendedores = ["Ana", "Beto", "Caro", "Dani", "Eli"],
    metodos = ["Efectivo", "Zelle", "Cheque", "Tarjeta"];
  var base = U.deClave("2026-08-01").getTime();
  for (var i = 0; i < 5000; i++) {
    var dia = U.fechaClave(new Date(base + (i % 115) * 86400000));
    var v = venta(dia, {
      vend: vendedores[i % 5],
      cli: "C" + (i % 300),
      lineas: [
        ["S" + (i % 40), 1 + (i % 7), 1500 + (i % 40) * 10 - (i % 13 === 0 ? 100 : 0), 1500 + (i % 40) * 10],
        ["S" + ((i + 7) % 40), 2, 1600],
        ["S" + ((i + 13) % 40), 1, 1700],
      ],
      estado: i % 50 === 0 ? "anulada" : "abierta",
    });
    if (i % 5 < 2)
      pago(dia, Math.round(v.total / 2), metodos[i % 4], [{ ventaId: v.id, monto: Math.round(v.total / 2) }]);
  }
  P.poner({ rol: "dueno", usuarioId: "u", empresaId: "e" });
  var t0 = process.hrtime.bigint();
  var r = R.calcular({ hoy: HOY, desde: "2026-08-01", hasta: HOY });
  var ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.strictEqual(r.resumen.tickets, 4900);
  assert(r.cartera.total > 0 && r.cobros.n === 2000 && r.bajo.filas.length > 0);
  assert(ms < 300, "calcular tardó " + ms.toFixed(1) + " ms");
  // una sola pasada: cada venta se lee una vez
  var lecturas = 0,
    prox = new Proxy(datos.ventas, {
      get: function (t, k) {
        if (typeof k === "string" && /^\d+$/.test(k)) lecturas++;
        return t[k];
      },
    });
  R.calcular({ hoy: HOY, desde: "2026-11-01", hasta: HOY, ventas: prox });
  assert.strictEqual(lecturas, 5000);
  // con alcance restringido también (la venta se filtra dentro de la misma pasada)
  P.poner({
    usuarioId: "u-ana",
    empresaId: "e",
    perfil: { permisos: ["ver:ventas", "ver:pagos"], alcance_ventas: "propias" },
  });
  t0 = process.hrtime.bigint();
  R.calcular({ hoy: HOY, desde: "2026-08-01", hasta: HOY });
  var ms2 = Number(process.hrtime.bigint() - t0) / 1e6;
  assert(ms2 < 300, "restringido tardó " + ms2.toFixed(1) + " ms");
  P.poner(null);
  console.log("   (5.000 ventas: " + ms.toFixed(1) + " ms; con alcance propio: " + ms2.toFixed(1) + " ms)");
});

console.log("\n" + ok + " ✓   0 ✗");
