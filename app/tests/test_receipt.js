/* Pruebas del módulo js/receipt.js (Node puro, sin instalar nada).
   Uso:  node tests/test_receipt.js
   Imprime ✓ / ✗ por prueba y sale con código ≠ 0 si algo falla. */
"use strict";
var path = require("path");
var R = require(path.join(__dirname, "..", "public", "js", "receipt.js"));

var ok = 0,
  bad = 0;
function prueba(name, fn) {
  try {
    var r = fn();
    if (r === false) throw new Error("devolvió false");
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + "\n    → " + (e && e.message ? e.message : e));
  }
}
function igual(a, b, msj) {
  if (a !== b) throw new Error((msj || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, msj) {
  if (!c) throw new Error(msj || "condición falsa");
}
function length(s) {
  return Array.from(s).length;
}
function textoDe(lines, cols) {
  return R.aTexto(lines, cols).join("\n");
}
function verificarAncho(lines, cols, name) {
  var t = R.aTexto(lines, cols);
  t.forEach(function (r, i) {
    if (length(r) > cols)
      throw new Error(name + " renglón " + i + " mide " + length(r) + " > " + cols + ": «" + r + "»");
  });
  // doble ancho: cada letra ocupa 2 columnas
  R._interno.renglones(lines, cols).forEach(function (x) {
    if (x.tipo === "texto" && x.dobleAncho && length(x.texto) * 2 > cols)
      throw new Error(name + " doble ancho excede: «" + x.texto + "»");
  });
  return t;
}

/* ---------------- Datos de prueba ---------------- */
var CONFIG = {
  empresa: {
    nombre: "Ejemplo Distribuidora",
    telefono: "555 010 0100",
    email: "ventas@distribuidora.example",
    avisoLegal: "Ejemplo Distribuidora is a test wholesale distributor. Customers are responsible for their own taxes.",
    lineaSoda: ".5cents per Once",
    pie1: "Pay Your Taxes At www.phillybevtax.com",
    pie2: "¡Gracias por su compra!",
  },
  impresion: {
    metodo: "passprnt",
    papel: "3",
    copias: 1,
    corte: "partial",
    puntos: { 3: 576, 4: 832 },
    columnas: { 3: 42, 4: 60 },
    mostrarFirma: true,
  },
  impuestos: { ivaPct: 8, ivaActivo: false, sodaCentavosOz: 1.5, sodaActivo: false },
  camiones: [
    { id: "cam1", nombre: "Camión 1", capacidad: 450 },
    { id: "cam2", nombre: "Camión 2", capacidad: 650 },
  ],
};
function conf(changes) {
  var c = JSON.parse(JSON.stringify(CONFIG));
  if (changes)
    Object.keys(changes).forEach(function (k) {
      c.impresion[k] = changes[k];
    });
  return c;
}
function sale(extra) {
  var lines = [
    { descripcion: "A&W Root Beer Botellas 20 oz", cajas: 1, precio: 2639, unidades: 24 },
    { descripcion: "Canada Dry Latas 12 oz", cajas: 5, precio: 1499, unidades: 24 },
    { descripcion: "Coca-Cola Botellas 64 oz (2 L)", cajas: 2, precio: 1999, unidades: 8 },
  ];
  var v = {
    id: "v1",
    tipo: "venta",
    ticket: 25370,
    invoice: "INV-2026-25370",
    fecha: "2026-11-12T17:35:00",
    clienteId: "CL-1007",
    cliente: {
      nombre: "Cafetería Aurora",
      direccion: "800 River Rd",
      ciudad: "Philadelphia",
      zona: "Noreste",
      telefono: "",
    },
    vendedor: "Luis",
    lineas: lines,
    otrosCargos: 0,
    descuento: 0,
    subtotal: 14132,
    iva: 0,
    sodaTax: 0,
    total: 14132,
    estado: "abierta",
    notas: "",
    firma: null,
    firmaNombre: "",
    entrega: { fecha: "2026-11-13", camionId: "cam1", orden: 1, estado: "pendiente" },
  };
  if (extra)
    Object.keys(extra).forEach(function (k) {
      v[k] = extra[k];
    });
  return v;
}
// Venta "difícil": 40 líneas con nombres de 80 caracteres, montos grandes, descuentos, pagos múltiples, cambio
var NOMBRE80 = "Producto Extraordinariamente Largo Con Nombre Que No Cabe En Ningun Papel Termico";
var PALABRA_LARGA = "Supercalifragilisticoespialidosoextremadamentelarguisimoyquenocabeenningunlado";
function ventaDificil() {
  var lines = [];
  for (var i = 0; i < 40; i++) {
    lines.push({
      descripcion: (i % 3 === 0 ? PALABRA_LARGA : NOMBRE80) + " #" + i,
      cajas: i === 0 ? 1234 : (i % 7) + 1,
      precio: i === 1 ? 12345678 : 1999 + i,
      unidades: 24,
      sku: i % 5 === 0 ? "SKU-" + i : i === 2 ? "SKU-MUY-LARGO-QUE-NO-CABE-123" : "",
    });
  }
  var subtotal = lines.reduce(function (s, l) {
    return s + l.cajas * l.precio;
  }, 0);
  return sale({
    lineas: lines,
    subtotal: subtotal,
    otrosCargos: 12345678,
    descuento: 12345678,
    iva: 98765,
    sodaTax: 4321,
    total: subtotal + 98765 + 4321,
    cliente: {
      nombre: "Supermercado y Distribuidora Los Hermanos Rodríguez de Philadelphia Norte",
      direccion: "12345 North Frankford Avenue Apartment 3B Rear Entrance, Philadelphia, PA 19124",
      zona: "New Jersey",
      telefono: "215-555-0142",
    },
    notas: "Entregar por la puerta de atrás antes de las 10 a.m.; preguntar por el encargado " + PALABRA_LARGA,
  });
}
var PAGOS_DIFICILES = [
  { fecha: "2026-11-12T10:00:00", metodo: "Efectivo", referencia: "", monto: 12345678, recibido: 12350000 },
  {
    fecha: "2026-11-12T11:00:00",
    metodo: "Cheque",
    referencia: "Cheque #0000123456789 Banco Muy Largo de Pennsylvania",
    monto: 50000,
  },
  { fecha: "2026-11-12T12:00:00", metodo: "Zelle", referencia: "ZELLE-CONF-" + PALABRA_LARGA, monto: 123 },
];

var ANCHOS = [32, 42, 48, 60, 69];

/* ---------------- Utilidades básicas ---------------- */
prueba("columnas(): 3″ = 42, 4″ = 60, configurable", function () {
  igual(R.columnas(conf()), 42);
  igual(R.columnas(conf({ papel: "4" })), 60);
  igual(R.columnas(conf({ papel: "4", columnas: { 3: 42, 4: 64 } })), 64);
  igual(R.columnas({}), 42);
  igual(R.columnas(undefined), 42);
});
prueba("dinero(): centavos → $1,234.56", function () {
  igual(R.dinero(12345678), "$123,456.78");
  igual(R.dinero(5), "$0.05");
  igual(R.dinero(-1200), "-$12.00");
  igual(R.dinero(0), "$0.00");
});
prueba("fechaRecibo(): formato del recibo real", function () {
  igual(R.fechaRecibo("2026-11-12T17:35:00"), "nov 12, 2026  5:35 p.m.");
  igual(R.fechaRecibo("2026-08-29T10:38:00"), "ago 29, 2026  10:38 a.m.");
});
prueba("partir(): palabras largas se parten por letras, nada se pierde", function () {
  var p = R._interno.partir("hola " + PALABRA_LARGA + " fin", 20);
  p.forEach(function (r) {
    cierto(length(r) <= 20, "renglón largo: " + r);
  });
  igual(p.join("").replace(/ /g, ""), "hola" + PALABRA_LARGA + "fin");
});

/* ---------------- Ancho de todos los documentos ---------------- */
ANCHOS.forEach(function (cols) {
  prueba(
    "venta difícil (40 líneas, nombres de 80, $123,456.78, pagos, cambio) cabe en " + cols + " columnas",
    function () {
      var v = ventaDificil();
      var t = verificarAncho(
        R.lineasVenta(v, {
          config: CONFIG,
          pagos: PAGOS_DIFICILES,
          pagado: 12395801,
          saldo: v.total - 12395801,
          cols: cols,
        }),
        cols,
        "venta"
      );
      var all = t.join("\n");
      // nada truncado: la descripción completa aparece (uniendo renglones)
      var together = t.join(" ").replace(/\s+/g, " ");
      cierto(together.indexOf(NOMBRE80 + " #1 24 ct") >= 0, "descripción de 80 truncada");
      cierto(
        t
          .join("")
          .replace(/\s/g, "")
          .indexOf(PALABRA_LARGA + "#0") >= 0,
        "palabra larga perdida"
      );
      cierto(all.indexOf("$123,456.78") >= 0, "monto grande");
      cierto(all.indexOf("Cambio:") >= 0 && all.indexOf("$43.22") >= 0, "cambio");
      cierto(all.indexOf("Descuento:") >= 0 && all.indexOf("-$123,456.78") >= 0, "descuento");
      cierto(all.indexOf("Otros cargos:") >= 0, "otros cargos");
      cierto(all.indexOf("Supermercado y Distribuidora") >= 0, "cliente");
    }
  );
  prueba("venta normal, recibo de pago, ruta, carga y prueba caben en " + cols + " columnas", function () {
    verificarAncho(
      R.lineasVenta(sale(), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132, cols: cols }),
      cols,
      "venta"
    );
    verificarAncho(
      R.lineasPago(pagoEjemplo(), { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0, cols: cols }),
      cols,
      "pago"
    );
    verificarAncho(R.lineasRuta(rutaEjemplo(), { config: CONFIG, cols: cols }), cols, "ruta");
    verificarAncho(R.lineasCarga(cargaEjemplo(), { config: CONFIG, cols: cols }), cols, "carga");
    verificarAncho(R.lineasPrueba({ config: CONFIG, cols: cols }), cols, "prueba");
  });
  prueba("columnas alineadas: los montos terminan en la columna " + cols, function () {
    var v = ventaDificil();
    var t = R.aTexto(R.lineasVenta(v, { config: CONFIG, pagos: PAGOS_DIFICILES, cols: cols }), cols);
    var heading = t.filter(function (r) {
      return /^SKU/.test(r) || /^Cant\. x/.test(r);
    })[0];
    cierto(heading, "sin encabezado");
    igual(length(heading), cols, "encabezado inverso de ancho completo:");
    cierto(/Total$/.test(heading), "Total al final del encabezado");
    var withAmount = t.filter(function (r) {
      return /\$[\d,]+\.\d\d$/.test(r);
    });
    cierto(withAmount.length > 40, "pocos renglones con monto");
    withAmount.forEach(function (r) {
      igual(length(r), cols, "renglón con monto «" + r + "»");
    });
    // columna del precio unitario: todos terminan en la misma posición
    var rows = t.filter(function (r) {
      return /^\s*(SKU-\d+)?\s+[\d,]+\s+\$[\d,]+\.\d\d\s+\$[\d,]+\.\d\d$/.test(r);
    });
    if (rows.length) {
      var priceEnd = rows.map(function (r) {
        var m = /\$[\d,]+\.\d\d(?=\s+\$)/.exec(r);
        return m.index + m[0].length;
      });
      priceEnd.forEach(function (f) {
        igual(f, priceEnd[0], "precio desalineado");
      });
      var qtyEnd = rows.map(function (r) {
        var m = /[\d,]+(?=\s+\$)/.exec(
          r.replace(/^\s*SKU-\d+/, function (s) {
            return s.replace(/./g, " ");
          })
        );
        return m.index + m[0].length;
      });
      qtyEnd.forEach(function (f) {
        igual(f, qtyEnd[0], "cantidad desalineada");
      });
    }
  });
});

prueba("tabla 42 y 60: renglón 1 = cant/precio/total en columnas, renglón 2 = descripción", function () {
  [42, 60].forEach(function (cols) {
    var t = R.aTexto(R.lineasVenta(sale(), { config: CONFIG, pagos: [], cols: cols }), cols);
    var i = t.indexOf("A&W Root Beer Botellas 20 oz 24 ct");
    cierto(i > 0, "descripción");
    cierto(/^\s+1\s+\$26\.39\s+\$26\.39$/.test(t[i - 1]), "renglón de montos: «" + t[i - 1] + "»");
    igual(t[i + 1], "", "línea en blanco entre productos");
    var enc = t.filter(function (r) {
      return /^SKU/.test(r);
    })[0];
    cierto(enc.indexOf("Precio Unit.") > 0 && enc.indexOf("Cant.") > 0, "encabezado completo en " + cols);
    // el monto de cada producto queda bajo "Total"
    igual(t[i - 1].length, enc.length);
  });
});

prueba("orden de bloques del recibo (SPEC §5)", function () {
  var t = R.aTexto(R.lineasVenta(sale(), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132 }), 42).join("\n");
  var order = [
    "test wholesale",
    ".5cents per Once",
    "555 010 0100",
    "Invoice #:",
    "Ticket #:",
    "Fecha:",
    "Vendedor:",
    "Zona:",
    "Entrega:",
    "Cliente:",
    "Cafetería Aurora (800 River Rd)",
    "SKU",
    "A&W Root Beer",
    "-----",
    "Subtotal:",
    "IVA (8%):",
    "Soda Tax (1.5c/oz):",
    "Total:",
    "Pagos:",
    "Saldo:",
    "Total de articulos:",
    "_____",
    "Firma del cliente",
    "Pay Your Taxes",
    "¡Gracias por su compra!",
  ];
  var pos = -1;
  order.forEach(function (o) {
    var p = t.indexOf(o, pos + 1);
    cierto(p > pos, "«" + o + "» fuera de orden");
    pos = p;
  });
  cierto(/Total de articulos:\s+8$/m.test(t), "total de artículos = 8");
  cierto(/Total:\s+\$141\.32$/m.test(t), "total");
  cierto(/Entrega:\s+11\/13\/2026  Camión 1$/m.test(t), "entrega con camión");
  cierto(
    /\n\n\n$/.test(t + "\n") ||
      R.aTexto(R.lineasVenta(sale(), { config: CONFIG }), 42)
        .slice(-3)
        .join("") === "",
    "tres renglones en blanco al final"
  );
});
prueba("Total en negrita y doble alto; encabezado de tabla en video inverso", function () {
  var L = R.lineasVenta(sale(), { config: CONFIG, pagos: [] });
  var tot = L.filter(function (l) {
    return l.tipo === "texto" && /Total:/.test(l.texto) && !/articulos/.test(l.texto);
  })[0];
  cierto(tot && tot.negrita && tot.dobleAlto, "Total sin estilo");
  var enc = L.filter(function (l) {
    return l.tipo === "texto" && /^SKU/.test(l.texto);
  })[0];
  cierto(enc && enc.inverso, "encabezado no inverso");
});
prueba("Otros cargos / Descuento solo si ≠ 0", function () {
  var t = textoDe(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42);
  cierto(t.indexOf("Otros cargos") < 0 && t.indexOf("Descuento") < 0);
  t = textoDe(
    R.lineasVenta(sale({ descuento: 500, otrosCargos: 250, total: 13882 }), { config: CONFIG, pagos: [] }),
    42
  );
  cierto(/Otros cargos:\s+\$2\.50$/m.test(t) && /Descuento:\s+-\$5\.00$/m.test(t), t);
});

/* ---------------- Estados especiales ---------------- */
function tieneSello(L) {
  return L.some(function (l) {
    return l.tipo === "texto" && l.texto === "PAGADO" && l.inverso;
  });
}
prueba("sello PAGADO solo con saldo 0 (centrado, video inverso)", function () {
  var v = sale();
  var payments = [{ fecha: "2026-11-12T17:40:00", metodo: "Efectivo", referencia: "", monto: 14132, recibido: 15000 }];
  var L = R.lineasVenta(v, { config: CONFIG, pagos: payments, pagado: 14132, saldo: 0 });
  cierto(tieneSello(L), "falta sello con saldo 0");
  var s = L.filter(function (l) {
    return l.texto === "PAGADO";
  })[0];
  igual(s.alin, "cen");
  cierto(
    !tieneSello(R.lineasVenta(v, { config: CONFIG, pagos: [], pagado: 0, saldo: 14132 })),
    "sello con saldo pendiente"
  );
  cierto(
    !tieneSello(R.lineasVenta(v, { config: CONFIG, pagos: [payments[0]], pagado: 5000, saldo: 9132 })),
    "sello con pago parcial"
  );
  var t = textoDe(L, 42);
  cierto(/Recibido:\s+\$150\.00$/m.test(t) && /Cambio:\s+\$8\.68$/m.test(t), "recibido / cambio");
  cierto(/Saldo:\s+\$0\.00$/m.test(t));
});
prueba("pago parcial: Pagos y Saldo correctos, desglose con referencia", function () {
  var t = textoDe(
    R.lineasVenta(sale(), {
      config: CONFIG,
      pagos: [{ fecha: "2026-11-12", metodo: "Cheque", referencia: "#4521", monto: 10000 }],
      pagado: 10000,
      saldo: 4132,
    }),
    42
  );
  cierto(/^\s+Pagos:\s+\$100\.00$/m.test(t), "pagos");
  cierto(/Saldo:\s+\$41\.32$/m.test(t), "saldo");
  cierto(/^11\/12\/2026 Cheque\s+\$100\.00$/m.test(t), "desglose");
  cierto(/Ref: #4521/.test(t), "referencia");
  cierto(t.indexOf("Cambio:") < 0, "no hay cambio sin efectivo de más");
});
prueba("cotización: encabezado, sin bloque de pagos, sin sello", function () {
  var v = sale({ tipo: "cotizacion", ticket: null, invoice: "COT-0012" });
  var L = R.lineasVenta(v, { config: CONFIG, pagos: [], pagado: 0, saldo: 0 });
  var t = textoDe(L, 42);
  cierto(t.indexOf("COTIZACION - NO ES UNA FACTURA") >= 0, "encabezado");
  cierto(t.indexOf("Pagos:") < 0 && t.indexOf("Saldo:") < 0, "no debe tener pagos");
  cierto(t.indexOf("Ticket #:") < 0, "no debe tener ticket");
  cierto(/Cotizacion #:\s+COT-0012$/m.test(t), "número de cotización");
  cierto(!tieneSello(L), "sin sello PAGADO");
  cierto(/Total:\s+\$141\.32$/m.test(t), "total");
});
prueba("anulada: *** ANULADO *** y sin sello PAGADO", function () {
  var L = R.lineasVenta(sale({ estado: "anulada" }), { config: CONFIG, pagos: [], pagado: 0, saldo: 0 });
  var t = textoDe(L, 42);
  cierto(t.indexOf("*** ANULADO ***") >= 0);
  cierto(!tieneSello(L));
});
prueba("firma: imagen + raya + nombre; sin firma deja espacio; mostrarFirma=false la quita", function () {
  var png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  var L = R.lineasVenta(sale({ firma: png, firmaNombre: "José" }), { config: CONFIG, pagos: [] });
  cierto(
    L.some(function (l) {
      return l.tipo === "imagen" && l.src === png;
    }),
    "falta imagen"
  );
  cierto(textoDe(L, 42).indexOf("Firma del cliente: José") >= 0);
  var c = conf({ mostrarFirma: false });
  cierto(textoDe(R.lineasVenta(sale(), { config: c, pagos: [] }), 42).indexOf("Firma del cliente") < 0);
  cierto(textoDe(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42).indexOf("Firma del cliente") >= 0);
  // una firma que no es imagen no se cuela al HTML
  var h = R.html([{ tipo: "imagen", src: "javascript:alert(1)", altoPx: 50 }], { puntos: 576, cols: 42 });
  cierto(h.indexOf("javascript:") < 0, "src peligroso en HTML");
});

/* ---------------- Otros documentos ---------------- */
function pagoEjemplo() {
  return {
    id: "p1",
    recibo: "REC-01001",
    fecha: "2026-11-12T18:00:00",
    clienteId: "CL-1007",
    cliente: {
      nombre: "Supermercado y Distribuidora Los Hermanos Rodríguez",
      direccion: "12345 North Frankford Avenue Apartment 3B",
    },
    monto: 12345678,
    metodo: "Cheque",
    referencia: "Cheque #0000123456789 " + PALABRA_LARGA,
    nota: "Pago completo",
    vendedor: "Sofía R.",
    aplicaciones: [
      { ventaId: "v1", ticket: 25370, monto: 12000000 },
      { ventaId: "v2", ticket: 25371, monto: 300000 },
    ],
    anulado: false,
  };
}
function rutaEjemplo() {
  return {
    fecha: "2026-11-13",
    camion: { nombre: "Camión 1", capacidad: 450 },
    paradas: [
      {
        orden: 1,
        ticket: 25370,
        cliente: "Cafetería Aurora",
        direccion: "800 River Rd",
        zona: "Noreste",
        telefono: "",
        cajas: 8,
        cobrar: 14132,
        aviso: "",
      },
      {
        orden: 2,
        ticket: 25371,
        cliente: "Supermercado y Distribuidora Los Hermanos Rodríguez de Philadelphia Norte",
        direccion: "12345 North Frankford Avenue Apartment 3B Rear Entrance",
        zona: "Noreste",
        telefono: "215-555-0142",
        cajas: 460,
        cobrar: 12345678,
        aviso: "Llamar antes de llegar; recibe solo de 8 a 10 a.m. " + PALABRA_LARGA,
      },
    ],
  };
}
function cargaEjemplo() {
  return {
    fecha: "2026-11-13",
    camion: { nombre: "Camión 1", capacidad: 450 },
    items: [
      { descripcion: "Coca-Cola Latas 12 oz 24 ct", cajas: 40 },
      { descripcion: NOMBRE80 + " " + PALABRA_LARGA, cajas: 1234 },
      { descripcion: "A&W Root Beer Botellas 20 oz 24 ct", cajas: 3 },
    ],
    totalCajas: 1277,
  };
}
prueba("lineasPago: datos, aplicado a, saldos, firma, doble ancho", function () {
  var L = R.lineasPago(pagoEjemplo(), { config: CONFIG, saldoAnterior: 12500000, saldoActual: 154322 });
  var t = textoDe(L, 42);
  [
    "RECIBO DE PAGO",
    "Recibo #:",
    "REC-01001",
    "Fecha:",
    "Vendedor:",
    "Sofía R.",
    "Cliente:",
    "Monto recibido:",
    "Metodo:",
    "Cheque",
    "Referencia:",
    "Aplicado a",
    "Ticket 25370",
    "Ticket 25371",
    "Saldo anterior:",
    "Saldo actual:",
    "Recibido por",
    "¡Gracias por su compra!",
  ].forEach(function (x) {
    cierto(t.indexOf(x) >= 0, "falta «" + x + "»");
  });
  cierto(/Monto recibido:\s+\$123,456\.78$/m.test(t), "monto");
  cierto(/Saldo actual:\s+\$1,543\.22$/m.test(t), "saldo actual");
  cierto(/A favor del cliente:\s+\$456\.78$/m.test(t), "a favor");
  var title = L.filter(function (l) {
    return l.texto === "RECIBO DE PAGO";
  })[0];
  cierto(title.dobleAncho && title.alin === "cen");
  var amount = L.filter(function (l) {
    return /Monto recibido/.test(l.texto || "");
  })[0];
  cierto(amount.negrita && amount.dobleAlto);
});
prueba("lineasRuta: paradas, totales y exceso de capacidad", function () {
  var t = textoDe(R.lineasRuta(rutaEjemplo(), { config: CONFIG }), 42);
  cierto(t.indexOf("HOJA DE RUTA") >= 0 && /Camion:\s+Camión 1$/m.test(t), "encabezado");
  cierto(/Fecha:\s+viernes 11\/13\/2026$/m.test(t), "fecha");
  cierto(/^#1\s+Ticket 25370$/m.test(t) && /^#2\s+Ticket 25371$/m.test(t), "paradas");
  cierto(/Total de cajas:\s+468$/m.test(t), "total cajas");
  cierto(/Total a cobrar:\s+\$123,598\.10$/m.test(t), "total a cobrar");
  cierto(t.indexOf("EXCEDE LA CAPACIDAD POR 18 CAJAS") >= 0, "exceso");
});
prueba("lineasCarga: items con cajas a la derecha, total y capacidad", function () {
  var t = R.aTexto(R.lineasCarga(cargaEjemplo(), { config: CONFIG }), 42);
  var s = t.join("\n");
  cierto(s.indexOf("LISTA DE CARGA") >= 0);
  cierto(/^\[ \] Coca-Cola Latas 12 oz 24 ct\s+40$/m.test(s), "item");
  cierto(/^\[ \] Producto Extraordinariamente.*\s1,234$/m.test(s), "item largo con cajas en el primer renglón");
  cierto(/Total de cajas:\s+1,277$/m.test(s), "total");
  cierto(s.indexOf("EXCEDE POR 827 CAJAS") >= 0, "exceso");
  // camion también puede venir como texto
  cierto(
    textoDe(R.lineasCarga({ fecha: "2026-11-13", camion: "Camión 2", items: [] }, { config: CONFIG }), 42).indexOf(
      "Camión 2"
    ) >= 0
  );
});
prueba("lineasPrueba: regla de columnas exacta y estilos", function () {
  [42, 60].forEach(function (cols) {
    var L = R.lineasPrueba({ config: CONFIG, cols: cols });
    var t = R.aTexto(L, cols);
    var rule = t.filter(function (r) {
      return /^1234567890/.test(r);
    })[0];
    igual(length(rule), cols, "regla de columnas");
    cierto(
      L.some(function (l) {
        return l.dobleAncho;
      }) &&
        L.some(function (l) {
          return l.dobleAlto;
        }) &&
        L.some(function (l) {
          return l.inverso;
        }) &&
        L.some(function (l) {
          return l.negrita;
        }),
      "estilos"
    );
  });
});

/* ---------------- Franja de los documentos de prueba ---------------- */
// La franja de una venta o un pago de prueba ("*** PRUEBA - SIN VALOR ***") y el título de la página de prueba de la impresora
// ("PAGINA DE PRUEBA") son dos textos distintos. Compartían la clave TEXTOS.prueba y la franja mostraba el título.
function lineaCon(L, text) {
  return L.filter(function (l) {
    return l.tipo === "texto" && l.texto === text;
  })[0];
}
function comprobarFranja(M, strip, title) {
  cierto(M.TEXTOS.prueba === strip, "TEXTOS.prueba es la franja: " + M.TEXTOS.prueba);
  cierto(M.TEXTOS.paginaPrueba === title, "TEXTOS.paginaPrueba es el título: " + M.TEXTOS.paginaPrueba);
  ANCHOS.forEach(function (cols) {
    var Lv = M.lineasVenta(sale({ demo: true }), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132, cols: cols });
    var pg = pagoEjemplo();
    pg.demo = true;
    var Lp = M.lineasPago(pg, { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0, cols: cols });
    [
      ["venta de prueba", Lv],
      ["pago de prueba", Lp],
    ].forEach(function (x) {
      var f = lineaCon(x[1], strip);
      cierto(f, x[0] + " a " + cols + " columnas: falta la franja «" + strip + "»");
      cierto(f.inverso && f.negrita && f.alin === "cen", x[0] + ": la franja va centrada, en negrita y video inverso");
      cierto(!lineaCon(x[1], title), x[0] + ": no lleva el título de la página de prueba");
      verificarAncho(x[1], cols, x[0]);
    });
    var Lt = M.lineasPrueba({ config: CONFIG, cols: cols });
    var t = lineaCon(Lt, title);
    cierto(
      t && t.dobleAncho && t.dobleAlto && t.negrita,
      "página de prueba a " + cols + " columnas: título en doble ancho y doble alto"
    );
    cierto(!lineaCon(Lt, strip), "la página de prueba no lleva la franja");
  });
  // una venta y un pago normales no llevan ninguno de los dos
  var Ln = M.lineasVenta(sale(), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132 });
  cierto(!lineaCon(Ln, strip) && !lineaCon(Ln, title), "una venta normal no lleva franja");
  var Lq = M.lineasPago(pagoEjemplo(), { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0 });
  cierto(!lineaCon(Lq, strip) && !lineaCon(Lq, title), "un pago normal no lleva franja");
}
prueba(
  "venta y pago de prueba: franja «*** PRUEBA - SIN VALOR ***»; la página de prueba conserva «PAGINA DE PRUEBA»",
  function () {
    comprobarFranja(R, "*** PRUEBA - SIN VALOR ***", "PAGINA DE PRUEBA");
  }
);
prueba("en inglés: franja «*** TEST - NO VALUE ***» y página «TEST PAGE»", function () {
  // el mismo módulo, cargado otra vez en un contexto aparte con el idioma en inglés
  var fs = require("fs"),
    vm = require("vm");
  var ctx = { console: console };
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "receipt.js"), "utf8"), ctx, {
    filename: "receipt.js",
  });
  comprobarFranja(ctx.LP.recibo, "*** TEST - NO VALUE ***", "TEST PAGE");
});

/* ---------------- aTexto: doble ancho / alineación ---------------- */
prueba("aTexto: doble ancho usa la mitad de columnas y centra en esa mitad", function () {
  var t = R.aTexto([{ tipo: "texto", texto: "PAGADO", alin: "cen", dobleAncho: true, inverso: true }], 42);
  igual(t[0], "       PAGADO        ", "21 columnas lógicas");
  var r = R._interno.renglones(
    [{ tipo: "texto", texto: "Texto doble ancho que no cabe en la mitad del papel", dobleAncho: true }],
    42
  );
  cierto(
    r.length > 1 &&
      r.every(function (x) {
        return length(x.texto) <= 21;
      })
  );
});
prueba("aTexto: alinear derecha/centro, regla y espacios", function () {
  var t = R.aTexto(
    [
      { tipo: "texto", texto: "abc", alin: "der" },
      { tipo: "texto", texto: "abcd", alin: "cen" },
      { tipo: "regla", caracter: "=" },
      { tipo: "espacio", n: 2 },
    ],
    10
  );
  igual(t[0], "       abc");
  igual(t[1], "   abcd");
  igual(t[2], "==========");
  igual(t[3], "");
  igual(t.length, 5);
});

/* ---------------- HTML ---------------- */
prueba("html(): documento autónomo, ancho exacto, meta y fuente", function () {
  [
    [576, 42],
    [832, 60],
  ].forEach(function (pc) {
    var h = R.html(R.lineasVenta(sale(), { config: CONFIG, pagos: [], cols: pc[1] }), {
      puntos: pc[0],
      cols: pc[1],
      paraImprimir: true,
    });
    cierto(/^<!DOCTYPE html>/.test(h));
    cierto(h.indexOf('<meta name="format-detection" content="telephone=no">') > 0, "format-detection");
    cierto(h.indexOf('<meta name="viewport" content="width=' + pc[0] + '">') > 0, "viewport");
    cierto(h.indexOf("width:" + pc[0] + "px") > 0, "ancho");
    cierto(h.indexOf('"Courier New", Courier, "Roboto Mono", Menlo, monospace') > 0, "fuente");
    cierto(h.indexOf("white-space:pre") > 0, "white-space");
    cierto(h.indexOf("@page{size:" + (pc[0] === 576 ? 80 : 112) + "mm auto;margin:0}") > 0, "@page");
    cierto(h.indexOf("http") < 0 || h.indexOf("www.phillybevtax.com") > 0, "sin recursos remotos");
    cierto(!/<link|src="http/.test(h), "sin recursos externos");
    var m = R._interno.medidas(pc[0], pc[1]);
    cierto(m.fuente * 0.6 * pc[1] <= m.area, "caben las columnas");
    cierto(m.fuente * 0.6 * pc[1] > m.area * 0.97, "letra no demasiado chica");
  });
  var h2 = R.html([{ tipo: "texto", texto: "<b>&\"'" }], { puntos: 576, cols: 42, paraImprimir: false });
  cierto(h2.indexOf("&lt;b&gt;&amp;&quot;&#39;") > 0, "escape");
  cierto(h2.indexOf("@page") < 0, "sin @page en vista previa");
});
prueba("altoPx(): venta de 40 líneas en 3″ estimada y < 8000 px", function () {
  var L = R.lineasVenta(ventaDificil(), { config: CONFIG, pagos: PAGOS_DIFICILES });
  var a = R.altoPx(L, { puntos: 576, cols: 42 });
  cierto(a > 2000 && a < 12000, "alto " + a);
});

/* ---------------- PassPRNT ---------------- */
prueba("urlPassPRNT: esquema, size, cut, popup, back y html codificados", function () {
  var html = R.html(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), { puntos: 576, cols: 42 });
  var back = "https://lapopular.app/index.html?impreso=venta-v1#/ventas/v1";
  var u = R.urlPassPRNT(html, { puntos: 576, back: back, corte: "partial" });
  cierto(u.indexOf("starpassprnt://v1/print/nopreview?") === 0, "esquema");
  var q = u.split("?").slice(1).join("?");
  cierto(
    u.indexOf("#") < 0 && u.indexOf(" ") < 0 && u.indexOf("'") < 0 && u.indexOf("(") < 0,
    "caracteres sin codificar"
  );
  var params = {};
  q.split("&").forEach(function (kv) {
    var i = kv.indexOf("=");
    params[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  igual(params.html, html, "html decodificado");
  igual(params.back, back, "back decodificado");
  igual(params.size, "576");
  igual(params.cut, "partial");
  igual(params.popup, "enable");
  var u4 = R.urlPassPRNT("<p>x</p>", { puntos: 832, back: back, corte: "full" });
  cierto(/&size=832&/.test(u4) && /&cut=full&/.test(u4));
  cierto(
    /&size=576&/.test(R.urlPassPRNT("x", { puntos: 5000, back: back, corte: "raro" })) &&
      /&cut=partial&/.test(R.urlPassPRNT("x", { back: back, corte: "raro" })),
    "valores fuera de rango"
  );
});
prueba("resultadoPassPRNT: códigos 0,3,4,5,6,7,8,9,12 y URL sin resultado", function () {
  var base = "https://lapopular.app/index.html?impreso=venta-v1";
  var r0 = R.resultadoPassPRNT(base + "&passprnt_code=0&passprnt_message=SUCCESS");
  igual(r0.ok, true);
  igual(r0.codigo, 0);
  cierto(/Impreso/.test(r0.mensaje));
  [3, 4, 5, 6, 7, 8, 9, 12].forEach(function (c) {
    var r = R.resultadoPassPRNT(base + "&passprnt_code=" + c + "&passprnt_message=ERROR%20" + c);
    igual(r.ok, false, "código " + c);
    igual(r.codigo, c);
    cierto(
      r.mensaje && !/ERROR/.test(r.mensaje) && /[a-z]/.test(r.mensaje),
      "mensaje en español para " + c + ": " + r.mensaje
    );
    igual(r.mensajeOriginal, "ERROR " + c);
  });
  cierto(/papel/.test(R.resultadoPassPRNT(base + "&passprnt_code=5").mensaje), "5 menciona papel");
  cierto(/conectar/.test(R.resultadoPassPRNT(base + "&passprnt_code=4").mensaje), "4 conexión");
  igual(R.resultadoPassPRNT(base), null, "sin resultado");
  igual(R.resultadoPassPRNT("https://lapopular.app/#/ventas"), null);
  var odd = R.resultadoPassPRNT("https://x/#/ventas/v1?passprnt_code=99&passprnt_message=Unknown+error");
  igual(odd.codigo, 99);
  cierto(/99/.test(odd.mensaje) && /Unknown error/.test(odd.mensaje), "código desconocido");
  igual(R.limpiarUrl(base + "&passprnt_code=0&passprnt_message=SUCCESS"), base);
});
prueba("imprimir() passprnt: navega a la URL, N copias en un solo HTML, aviso > 8000 px", function () {
  var visited = null;
  global.window = { location: {}, top: null };
  Object.defineProperty(global.window.location, "href", {
    set: function (v) {
      visited = v;
    },
    get: function () {
      return "https://lapopular.app/";
    },
    configurable: true,
  });
  global.window.top = global.window;
  try {
    var L = R.lineasVenta(sale(), { config: CONFIG, pagos: [] });
    var r = R.imprimir(L, conf({ copias: 2 }), { back: "https://lapopular.app/?impreso=v1" });
    igual(r.ok, true);
    igual(r.metodo, "passprnt");
    igual(r.copias, 2);
    igual(r.aviso, null);
    cierto(visited && visited.indexOf("starpassprnt://") === 0, "no navegó");
    var html = decodeURIComponent(/html=([^&]*)/.exec(visited)[1]);
    igual(html.split("Firma del cliente").length - 1, 2, "dos copias en el mismo HTML");
    // recibo larguísimo → aviso
    var lengthL = R.lineasVenta(ventaDificil(), { config: CONFIG, pagos: PAGOS_DIFICILES });
    var many = [];
    for (var i = 0; i < 4; i++) many = many.concat(lengthL);
    var r2 = R.imprimir(many, conf(), { back: "https://lapopular.app/" });
    cierto(r2.aviso && /8000/.test(r2.aviso), "falta aviso de alto: " + r2.altoPx);
    var r3 = R.imprimir(lengthL, conf({ copias: 3 }), { back: "https://lapopular.app/" });
    cierto(r3.copias < 3 && /copias/.test(r3.aviso || ""), "copias que no caben");
    // si la navegación falla, sugiere el navegador
    Object.defineProperty(global.window.location, "href", {
      set: function () {
        throw new Error("bloqueado");
      },
      get: function () {
        return "";
      },
      configurable: true,
    });
    var r4 = R.imprimir(L, conf(), { back: "x" });
    igual(r4.ok, false);
    igual(r4.sugerirNavegador, true);
  } finally {
    delete global.window;
  }
});

prueba("Números provisionales: el ticket y el recibo lo dicen; el definitivo no lleva la marca", function () {
  var prov = textoDe(R.lineasVenta(sale({ ticketProvisional: true }), { config: CONFIG, pagos: [] }), 42);
  cierto(/25370 \(provisional\)/.test(prov), "ticket provisional: " + prov);
  cierto(
    !/provisional/.test(textoDe(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42)),
    "el definitivo no dice provisional"
  );
  var p = pagoEjemplo();
  p.reciboProvisional = true;
  var tp = textoDe(
    R.lineasPago(p, { config: CONFIG, saldoAnterior: 0, saldoActual: 0, ticketsProvisionales: { v2: true } }),
    42
  );
  cierto(/REC-01001 \(provisional\)/.test(tp), "recibo provisional: " + tp);
  cierto(
    /25371 \(prov\.\)/.test(tp) && !/25370 \(prov/.test(tp),
    "solo el ticket aplicado provisional lleva marca: " + tp
  );
  cierto(
    !/provisional/.test(textoDe(R.lineasPago(pagoEjemplo(), { config: CONFIG, saldoAnterior: 0, saldoActual: 0 }), 42)),
    "recibo definitivo sin marca"
  );
  verificarAncho(
    R.lineasPago(p, { config: CONFIG, saldoAnterior: 0, saldoActual: 0, ticketsProvisionales: { v1: true, v2: true } }),
    32,
    "pago prov"
  );
  verificarAncho(R.lineasVenta(sale({ ticketProvisional: true }), { config: CONFIG, pagos: [] }), 32, "venta prov");
});

console.log("\n" + ok + " ✓   " + bad + " ✗");
process.exit(bad ? 1 : 0);
