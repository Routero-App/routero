/* Tests for the js/receipt.js module (pure Node, nothing to install).
   Usage:  node tests/test_receipt.js
   Prints ✓ / ✗ per test and exits with code ≠ 0 if anything fails. */
"use strict";
var path = require("path");
var R = require(path.join(__dirname, "..", "public", "js", "receipt.js"));

var ok = 0,
  bad = 0;
function check(name, fn) {
  try {
    var r = fn();
    if (r === false) throw new Error("returned false");
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + "\n    → " + (e && e.message ? e.message : e));
  }
}
function igual(a, b, msj) {
  if (a !== b) throw new Error((msj || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, msj) {
  if (!c) throw new Error(msj || "false condition");
}
function length(s) {
  return Array.from(s).length;
}
function textOf(lines, cols) {
  return R.aTexto(lines, cols).join("\n");
}
function verificarAncho(lines, cols, name) {
  var t = R.aTexto(lines, cols);
  t.forEach(function (r, i) {
    if (length(r) > cols) throw new Error(name + " line " + i + " mide " + length(r) + " > " + cols + ": «" + r + "»");
  });
  // double width: each letter takes 2 columns
  R._interno.renglones(lines, cols).forEach(function (x) {
    if (x.tipo === "texto" && x.dobleAncho && length(x.texto) * 2 > cols)
      throw new Error(name + " doble ancho excede: «" + x.texto + "»");
  });
  return t;
}

/* ---------------- Test data ---------------- */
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
// "Hard" sale: 40 lines with 80-character names, large amounts, discounts, multiple payments, change
var NOMBRE80 = "Producto Extraordinariamente Largo Con Nombre Que No Cabe En Ningun Papel Termico";
var PALABRA_LARGA = "Supercalifragilisticoespialidosoextremadamentelarguisimoyquenocabeenningunlado";
function hardSale() {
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
var HARD_PAYMENTS = [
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

/* ---------------- Basic utilities ---------------- */
check("columnas(): 3″ = 42, 4″ = 60, configurable", function () {
  igual(R.columnas(conf()), 42);
  igual(R.columnas(conf({ papel: "4" })), 60);
  igual(R.columnas(conf({ papel: "4", columnas: { 3: 42, 4: 64 } })), 64);
  igual(R.columnas({}), 42);
  igual(R.columnas(undefined), 42);
});
check("dinero(): centavos → $1,234.56", function () {
  igual(R.dinero(12345678), "$123,456.78");
  igual(R.dinero(5), "$0.05");
  igual(R.dinero(-1200), "-$12.00");
  igual(R.dinero(0), "$0.00");
});
check("fechaRecibo(): formato del recibo real", function () {
  igual(R.fechaRecibo("2026-11-12T17:35:00"), "nov 12, 2026  5:35 p.m.");
  igual(R.fechaRecibo("2026-08-29T10:38:00"), "ago 29, 2026  10:38 a.m.");
});
check("partir(): long words are split by letters, nothing is lost", function () {
  var p = R._interno.partir("hola " + PALABRA_LARGA + " fin", 20);
  p.forEach(function (r) {
    cierto(length(r) <= 20, "renglón largo: " + r);
  });
  igual(p.join("").replace(/ /g, ""), "hola" + PALABRA_LARGA + "fin");
});

/* ---------------- Width of every document ---------------- */
ANCHOS.forEach(function (cols) {
  check(
    "venta difícil (40 líneas, nombres de 80, $123,456.78, pagos, cambio) cabe en " + cols + " columnas",
    function () {
      var v = hardSale();
      var t = verificarAncho(
        R.lineasVenta(v, {
          config: CONFIG,
          pagos: HARD_PAYMENTS,
          pagado: 12395801,
          saldo: v.total - 12395801,
          cols: cols,
        }),
        cols,
        "venta"
      );
      var all = t.join("\n");
      // nothing truncated: the full description appears (joining rows)
      var together = t.join(" ").replace(/\s+/g, " ");
      cierto(together.indexOf(NOMBRE80 + " #1 24 ct") >= 0, "description of 80 truncated");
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
  check("venta normal, recibo de pago, ruta, carga y prueba caben en " + cols + " columnas", function () {
    verificarAncho(
      R.lineasVenta(sale(), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132, cols: cols }),
      cols,
      "venta"
    );
    verificarAncho(
      R.lineasPago(samplePayment(), { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0, cols: cols }),
      cols,
      "pago"
    );
    verificarAncho(R.lineasRuta(sampleRoute(), { config: CONFIG, cols: cols }), cols, "ruta");
    verificarAncho(R.lineasCarga(cargaEjemplo(), { config: CONFIG, cols: cols }), cols, "carga");
    verificarAncho(R.lineasPrueba({ config: CONFIG, cols: cols }), cols, "prueba");
  });
  check("columnas alineadas: los montos terminan en la columna " + cols, function () {
    var v = hardSale();
    var t = R.aTexto(R.lineasVenta(v, { config: CONFIG, pagos: HARD_PAYMENTS, cols: cols }), cols);
    var heading = t.filter(function (r) {
      return /^SKU/.test(r) || /^Cant\. x/.test(r);
    })[0];
    cierto(heading, "sin encabezado");
    igual(length(heading), cols, "encabezado inverso de ancho completo:");
    cierto(/Total$/.test(heading), "Total at the end of the header");
    var withAmount = t.filter(function (r) {
      return /\$[\d,]+\.\d\d$/.test(r);
    });
    cierto(withAmount.length > 40, "pocos renglones con monto");
    withAmount.forEach(function (r) {
      igual(length(r), cols, "renglón con monto «" + r + "»");
    });
    // unit price column: they all end at the same position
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

check("table 42 and 60: line 1 = qty/price/total in columns, line 2 = description", function () {
  [42, 60].forEach(function (cols) {
    var t = R.aTexto(R.lineasVenta(sale(), { config: CONFIG, pagos: [], cols: cols }), cols);
    var i = t.indexOf("A&W Root Beer Botellas 20 oz 24 ct");
    cierto(i > 0, "description");
    cierto(/^\s+1\s+\$26\.39\s+\$26\.39$/.test(t[i - 1]), "renglón de montos: «" + t[i - 1] + "»");
    igual(t[i + 1], "", "blank line between products");
    var enc = t.filter(function (r) {
      return /^SKU/.test(r);
    })[0];
    cierto(enc.indexOf("Precio Unit.") > 0 && enc.indexOf("Cant.") > 0, "encabezado completo en " + cols);
    // each product's amount sits under "Total"
    igual(t[i - 1].length, enc.length);
  });
});

check("receipt block order (SPEC §5)", function () {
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
  cierto(/Total de articulos:\s+8$/m.test(t), "item count = 8");
  cierto(/Total:\s+\$141\.32$/m.test(t), "total");
  cierto(/Entrega:\s+11\/13\/2026  Camión 1$/m.test(t), "delivery with truck");
  cierto(
    /\n\n\n$/.test(t + "\n") ||
      R.aTexto(R.lineasVenta(sale(), { config: CONFIG }), 42)
        .slice(-3)
        .join("") === "",
    "three blank lines at the end"
  );
});
check("Total in bold and double height; table header in reverse video", function () {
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
check("Otros cargos / Descuento solo si ≠ 0", function () {
  var t = textOf(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42);
  cierto(t.indexOf("Otros cargos") < 0 && t.indexOf("Descuento") < 0);
  t = textOf(
    R.lineasVenta(sale({ descuento: 500, otrosCargos: 250, total: 13882 }), { config: CONFIG, pagos: [] }),
    42
  );
  cierto(/Otros cargos:\s+\$2\.50$/m.test(t) && /Descuento:\s+-\$5\.00$/m.test(t), t);
});

/* ---------------- Estados especiales ---------------- */
function hasStamp(L) {
  return L.some(function (l) {
    return l.tipo === "texto" && l.texto === "PAGADO" && l.inverso;
  });
}
check("sello PAGADO solo con saldo 0 (centrado, video inverso)", function () {
  var v = sale();
  var payments = [{ fecha: "2026-11-12T17:40:00", metodo: "Efectivo", referencia: "", monto: 14132, recibido: 15000 }];
  var L = R.lineasVenta(v, { config: CONFIG, pagos: payments, pagado: 14132, saldo: 0 });
  cierto(hasStamp(L), "falta sello con saldo 0");
  var s = L.filter(function (l) {
    return l.texto === "PAGADO";
  })[0];
  igual(s.alin, "cen");
  cierto(
    !hasStamp(R.lineasVenta(v, { config: CONFIG, pagos: [], pagado: 0, saldo: 14132 })),
    "sello con saldo pendiente"
  );
  cierto(
    !hasStamp(R.lineasVenta(v, { config: CONFIG, pagos: [payments[0]], pagado: 5000, saldo: 9132 })),
    "sello con pago parcial"
  );
  var t = textOf(L, 42);
  cierto(/Recibido:\s+\$150\.00$/m.test(t) && /Cambio:\s+\$8\.68$/m.test(t), "recibido / cambio");
  cierto(/Saldo:\s+\$0\.00$/m.test(t));
});
check("partial payment: correct Payments and Balance, breakdown with reference", function () {
  var t = textOf(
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
  cierto(t.indexOf("Cambio:") < 0, "no change without overpaid cash");
});
check("quote: header, no payments block, no stamp", function () {
  var v = sale({ tipo: "cotizacion", ticket: null, invoice: "COT-0012" });
  var L = R.lineasVenta(v, { config: CONFIG, pagos: [], pagado: 0, saldo: 0 });
  var t = textOf(L, 42);
  cierto(t.indexOf("COTIZACION - NO ES UNA FACTURA") >= 0, "encabezado");
  cierto(t.indexOf("Pagos:") < 0 && t.indexOf("Saldo:") < 0, "no debe tener pagos");
  cierto(t.indexOf("Ticket #:") < 0, "no debe tener ticket");
  cierto(/Cotizacion #:\s+COT-0012$/m.test(t), "quote number");
  cierto(!hasStamp(L), "sin sello PAGADO");
  cierto(/Total:\s+\$141\.32$/m.test(t), "total");
});
check("voided: *** ANULADO *** and no PAGADO stamp", function () {
  var L = R.lineasVenta(sale({ estado: "anulada" }), { config: CONFIG, pagos: [], pagado: 0, saldo: 0 });
  var t = textOf(L, 42);
  cierto(t.indexOf("*** ANULADO ***") >= 0);
  cierto(!hasStamp(L));
});
check(
  "signature: image + line + name; without a signature it leaves space; mostrarFirma=false removes it",
  function () {
    var png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    var L = R.lineasVenta(sale({ firma: png, firmaNombre: "José" }), { config: CONFIG, pagos: [] });
    cierto(
      L.some(function (l) {
        return l.tipo === "imagen" && l.src === png;
      }),
      "falta imagen"
    );
    cierto(textOf(L, 42).indexOf("Firma del cliente: José") >= 0);
    var c = conf({ mostrarFirma: false });
    cierto(textOf(R.lineasVenta(sale(), { config: c, pagos: [] }), 42).indexOf("Firma del cliente") < 0);
    cierto(textOf(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42).indexOf("Firma del cliente") >= 0);
    // a signature that isn't an image doesn't sneak into the HTML
    var h = R.html([{ tipo: "imagen", src: "javascript:alert(1)", altoPx: 50 }], { puntos: 576, cols: 42 });
    cierto(h.indexOf("javascript:") < 0, "src peligroso en HTML");
  }
);
check("delivery signature: takes the blank space, never the sale's own signature nor a line turned off", function () {
  var AT_SALE = "data:image/png;base64,iVBORw0KGgoSALE",
    AT_DELIVERY = "data:image/png;base64,iVBORw0KGgoDELIVERY";
  /**
   * @param {Record<string, unknown>} [entrega]
   * @param {Record<string, unknown>} [extra]
   * @param {ReturnType<typeof conf>} [config]
   */
  function receipt(entrega, extra, config) {
    var delivery = Object.assign(
      { fecha: "2026-11-13", estado: "entregado", recibidoPor: "Leo", firma: AT_DELIVERY, firmaNombre: "Luis" },
      entrega
    );
    var L = R.lineasVenta(sale(Object.assign({ entrega: delivery }, extra)), { config: config || CONFIG, pagos: [] });
    return {
      images: L.filter(function (l) {
        return l.tipo === "imagen" && l.etiqueta !== "[Routero]";
      }).map(function (l) {
        return l.src;
      }),
      text: textOf(L, 42),
    };
  }
  var signed = receipt();
  igual(signed.images.join(), AT_DELIVERY, "the delivery signature is printed");
  cierto(signed.text.indexOf("Firma del cliente: Luis") >= 0);
  cierto(receipt({ firmaNombre: "" }).text.indexOf("Firma del cliente: Leo") >= 0, "without a signer, the receiver");

  var both = receipt({}, { firma: AT_SALE, firmaNombre: "José" });
  igual(both.images.join(), AT_SALE, "the sale's own signature stays");
  cierto(both.text.indexOf("Firma del cliente: José") >= 0);

  var blank = receipt({ firma: undefined, firmaNombre: undefined });
  igual(blank.images.length, 0);
  cierto(/Firma del cliente\s*$/m.test(blank.text), "without a signature the blank line stays, with no name");
  igual(receipt({ firma: "javascript:alert(1)" }).images.length, 0, "only images");
  igual(receipt({ estado: "pendiente" }).images.length, 0, "a delivery that was undone does not print its signature");

  igual(receipt({}, {}, conf({ mostrarFirma: false })).images.length, 0, "signature line turned off");
  var noDeliveries = Object.assign({}, CONFIG, { personalizacion: { modulos: { entregas: false } } });
  igual(receipt({}, {}, noDeliveries).images.length, 0, "deliveries turned off");
  var noSpace = Object.assign({}, CONFIG, { personalizacion: { recibo: { firma: false } } });
  igual(receipt({}, {}, noSpace).images.length, 0, "signature space turned off");
});

check(
  "Routero mark: once, last, on what the customer takes home; never on the route sheet or the test page",
  function () {
    /** @param {Array<any>} L */
    function mark(L) {
      return textOf(L, 42).trimEnd().split("[Routero]");
    }
    var quote = sale({ tipo: "cotizacion" });
    [
      R.lineasVenta(sale(), { config: CONFIG, pagos: [] }),
      R.lineasVenta(quote, { config: CONFIG, pagos: [] }),
      R.lineasPago(samplePayment(), { config: CONFIG }),
    ].forEach(function (L) {
      var around = mark(L);
      igual(around.length, 2, "exactly one mark");
      igual(around[1], "", "nothing after it");
    });
    igual(mark(R.lineasRuta(sampleRoute(), { config: CONFIG })).length, 1);
    igual(mark(R.lineasPrueba({ config: CONFIG })).length, 1);

    // The printer has no greys and does not scale: the picture must be 1 bit deep and as tall as the space it gets.
    var line = R.lineasVenta(sale(), { config: CONFIG, pagos: [] }).filter(function (/** @type {any} */ l) {
      return l.etiqueta === "[Routero]";
    })[0];
    var png = Buffer.from(line.src.split(",")[1], "base64");
    igual(png.readUInt32BE(20), line.altoPx, "height");
    igual(png[24], 1, "bits per dot");
    cierto(png.readUInt32BE(16) <= 384 * 0.9, "fits 58 mm paper");
  }
);

/* ---------------- Otros documentos ---------------- */
function samplePayment() {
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
      { ventaId: "v1", ticket: 25370, monto: 12045678 },
      { ventaId: "v2", ticket: 25371, monto: 300000 },
    ],
    anulado: false,
  };
}
function sampleRoute() {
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
        productos: [
          { descripcion: "Coca-Cola Latas 12 oz 24 ct", cajas: 5 },
          { descripcion: NOMBRE80 + " " + PALABRA_LARGA, cajas: 3 },
        ],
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
check("lineasPago: datos, aplicado a, saldos, firma, doble ancho", function () {
  var L = R.lineasPago(samplePayment(), {
    config: CONFIG,
    saldoAnterior: 12500000,
    saldoActual: 154322,
    saldoTickets: { v1: 900 },
  });
  var t = textOf(L, 42);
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
  cierto(/^Ticket 25370.*\n  Falta por pagar:\s+\$9\.00$/m.test(t), "left on the ticket");
  var title = L.filter(function (l) {
    return l.texto === "RECIBO DE PAGO";
  })[0];
  cierto(title.dobleAncho && title.alin === "cen");
  var amount = L.filter(function (l) {
    return /Monto recibido/.test(l.texto || "");
  })[0];
  cierto(amount.negrita && amount.dobleAlto);
});
check("lineasRuta: stops, totals and capacity overflow", function () {
  var t = textOf(R.lineasRuta(sampleRoute(), { config: CONFIG }), 42);
  cierto(t.indexOf("HOJA DE RUTA") >= 0 && /Camion:\s+Camión 1$/m.test(t), "encabezado");
  cierto(/Fecha:\s+viernes 11\/13\/2026$/m.test(t), "fecha");
  cierto(/^#1\s+Ticket 25370$/m.test(t) && /^#2\s+Ticket 25371$/m.test(t), "paradas");
  cierto(/^ *5 x Coca-Cola Latas 12 oz 24 ct$/m.test(t), "the driver sees which cases go to each stop");
  cierto(/Total de cajas:\s+468$/m.test(t), "total cajas");
  cierto(/Total a cobrar:\s+\$123,598\.10$/m.test(t), "total a cobrar");
  cierto(t.indexOf("EXCEDE LA CAPACIDAD POR 18 CAJAS") >= 0, "exceso");
});
check("lineasCarga: items with cases on the right, total and capacity", function () {
  var t = R.aTexto(R.lineasCarga(cargaEjemplo(), { config: CONFIG }), 42);
  var s = t.join("\n");
  cierto(s.indexOf("LISTA DE CARGA") >= 0);
  cierto(/^\[ \] Coca-Cola Latas 12 oz 24 ct\s+40$/m.test(s), "item");
  cierto(/^\[ \] Producto Extraordinariamente.*\s1,234$/m.test(s), "long item with cases on the first line");
  cierto(/Total de cajas:\s+1,277$/m.test(s), "total");
  cierto(s.indexOf("EXCEDE POR 827 CAJAS") >= 0, "exceso");
  // camion can also come as text
  cierto(
    textOf(R.lineasCarga({ fecha: "2026-11-13", camion: "Camión 2", items: [] }, { config: CONFIG }), 42).indexOf(
      "Camión 2"
    ) >= 0
  );
});
check("lineasPrueba: exact column ruler and styles", function () {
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

/* ---------------- Banner on test documents ---------------- */
// The banner of a sample sale or payment ("*** PRUEBA - SIN VALOR ***") and the title of the printer test page
// ("PAGINA DE PRUEBA") are two different texts. They shared the TEXTOS.prueba key and the banner showed the title.
function lineWith(L, text) {
  return L.filter(function (l) {
    return l.tipo === "texto" && l.texto === text;
  })[0];
}
function comprobarFranja(M, strip, title) {
  cierto(M.TEXTOS.prueba === strip, "TEXTOS.prueba es la franja: " + M.TEXTOS.prueba);
  cierto(M.TEXTOS.paginaPrueba === title, "TEXTOS.paginaPrueba es el título: " + M.TEXTOS.paginaPrueba);
  ANCHOS.forEach(function (cols) {
    var Lv = M.lineasVenta(sale({ demo: true }), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132, cols: cols });
    var pg = samplePayment();
    pg.demo = true;
    var Lp = M.lineasPago(pg, { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0, cols: cols });
    [
      ["venta de prueba", Lv],
      ["pago de prueba", Lp],
    ].forEach(function (x) {
      var f = lineWith(x[1], strip);
      cierto(f, x[0] + " a " + cols + " columnas: falta la franja «" + strip + "»");
      cierto(f.inverso && f.negrita && f.alin === "cen", x[0] + ": la franja va centrada, en negrita y video inverso");
      cierto(!lineWith(x[1], title), x[0] + ": no lleva el título de la página de prueba");
      verificarAncho(x[1], cols, x[0]);
    });
    var Lt = M.lineasPrueba({ config: CONFIG, cols: cols });
    var t = lineWith(Lt, title);
    cierto(
      t && t.dobleAncho && t.dobleAlto && t.negrita,
      "página de prueba a " + cols + " columnas: título en doble ancho y doble alto"
    );
    cierto(!lineWith(Lt, strip), "the test page does not carry the band");
  });
  // a normal sale and payment carry neither of the two
  var Ln = M.lineasVenta(sale(), { config: CONFIG, pagos: [], pagado: 0, saldo: 14132 });
  cierto(!lineWith(Ln, strip) && !lineWith(Ln, title), "una venta normal no lleva franja");
  var Lq = M.lineasPago(samplePayment(), { config: CONFIG, saldoAnterior: 12345678, saldoActual: 0 });
  cierto(!lineWith(Lq, strip) && !lineWith(Lq, title), "un pago normal no lleva franja");
}
check("test sale and payment: band «*** PRUEBA - SIN VALOR ***»; the test page keeps «PAGINA DE PRUEBA»", function () {
  comprobarFranja(R, "*** PRUEBA - SIN VALOR ***", "PAGINA DE PRUEBA");
});
check("in English: band «*** TEST - NO VALUE ***» and page «TEST PAGE»", function () {
  // the same module, loaded again in a separate context with the language in English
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

/* ---------------- aTexto: double width / alignment ---------------- */
check("aTexto: double width uses half the columns and centers in that half", function () {
  var t = R.aTexto([{ tipo: "texto", texto: "PAGADO", alin: "cen", dobleAncho: true, inverso: true }], 42);
  igual(t[0], "       PAGADO        ", "21 logical columns");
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
check("aTexto: alinear derecha/centro, regla y espacios", function () {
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
check("html(): standalone document, exact width, meta and font", function () {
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
  cierto(h2.indexOf("@page") < 0, "no @page in preview");
});
check("altoPx(): 40-line sale on 3″ estimated and < 8000 px", function () {
  var L = R.lineasVenta(hardSale(), { config: CONFIG, pagos: HARD_PAYMENTS });
  var a = R.altoPx(L, { puntos: 576, cols: 42 });
  cierto(a > 2000 && a < 12000, "alto " + a);
});

/* ---------------- PassPRNT ---------------- */
check("urlPassPRNT: esquema, size, cut, popup, back y html codificados", function () {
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
check("resultadoPassPRNT: codes 0,3,4,5,6,7,8,9,12 and URL without result", function () {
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
  cierto(/conectar/.test(R.resultadoPassPRNT(base + "&passprnt_code=4").mensaje), "4 connection");
  igual(R.resultadoPassPRNT(base), null, "sin resultado");
  igual(R.resultadoPassPRNT("https://lapopular.app/#/ventas"), null);
  var odd = R.resultadoPassPRNT("https://x/#/ventas/v1?passprnt_code=99&passprnt_message=Unknown+error");
  igual(odd.codigo, 99);
  cierto(/99/.test(odd.mensaje) && /Unknown error/.test(odd.mensaje), "unknown code");
  igual(R.limpiarUrl(base + "&passprnt_code=0&passprnt_message=SUCCESS"), base);
});
check("printer language: PassPRNT gets settings only when one is chosen, and the test page names it", function () {
  function settings(language) {
    var m = /&settings=([^&]*)/.exec(R.urlPassPRNT("x", { back: "https://x/", lenguaje: language }));
    return m && decodeURIComponent(m[1]);
  }
  igual(settings(undefined), null, "not chosen");
  igual(settings("auto"), null, "automatic");
  igual(settings("raro"), null, "unknown");
  igual(settings("starprnt"), "portable;");
  igual(settings("escpos"), "portable;escpos");
  cierto(R.urlPassPRNT("x", { back: "https://x/", lenguaje: "escpos" }).indexOf(";") < 0, "sin codificar");
  function page(language) {
    return R.aTexto(R.lineasPrueba({ config: conf({ lenguaje: language }), cols: 42 }), 42).join("\n");
  }
  cierto(/ESC\/POS/.test(page("escpos")) && /StarPRNT/.test(page("starprnt")), "the test page says which one it used");
});
check("imprimir() passprnt: navigates to the URL, N copies in a single HTML, notice > 8000 px", function () {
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
    var r = R.imprimir(L, conf({ copias: 2, lenguaje: "starprnt" }), { back: "https://lapopular.app/?impreso=v1" });
    igual(r.ok, true);
    igual(r.metodo, "passprnt");
    igual(r.copias, 2);
    igual(r.aviso, null);
    cierto(visited && visited.indexOf("starpassprnt://") === 0, "did not navigate");
    var html = decodeURIComponent(/html=([^&]*)/.exec(visited)[1]);
    igual(html.split("Firma del cliente").length - 1, 2, "two copies in the same HTML");
    cierto(visited.indexOf("&settings=portable%3B&") > 0, "the chosen printer language reaches PassPRNT");
    // very long receipt → warning
    var lengthL = R.lineasVenta(hardSale(), { config: CONFIG, pagos: HARD_PAYMENTS });
    var many = [];
    for (var i = 0; i < 4; i++) many = many.concat(lengthL);
    var r2 = R.imprimir(many, conf(), { back: "https://lapopular.app/" });
    cierto(r2.aviso && /8000/.test(r2.aviso), "falta aviso de alto: " + r2.altoPx);
    var r3 = R.imprimir(lengthL, conf({ copias: 3 }), { back: "https://lapopular.app/" });
    cierto(r3.copias < 3 && /copias/.test(r3.aviso || ""), "copias que no caben");
    // if navigation fails, it suggests the browser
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

check("Provisional numbers: the ticket and the receipt say so; the final one carries no mark", function () {
  var prov = textOf(R.lineasVenta(sale({ ticketProvisional: true }), { config: CONFIG, pagos: [] }), 42);
  cierto(/25370 \(provisional\)/.test(prov), "ticket provisional: " + prov);
  cierto(
    !/provisional/.test(textOf(R.lineasVenta(sale(), { config: CONFIG, pagos: [] }), 42)),
    "el definitivo no dice provisional"
  );
  var p = samplePayment();
  p.reciboProvisional = true;
  var tp = textOf(
    R.lineasPago(p, { config: CONFIG, saldoAnterior: 0, saldoActual: 0, ticketsProvisionales: { v2: true } }),
    42
  );
  cierto(/REC-01001 \(provisional\)/.test(tp), "recibo provisional: " + tp);
  cierto(
    /25371 \(prov\.\)/.test(tp) && !/25370 \(prov/.test(tp),
    "solo el ticket aplicado provisional lleva marca: " + tp
  );
  cierto(
    !/provisional/.test(
      textOf(R.lineasPago(samplePayment(), { config: CONFIG, saldoAnterior: 0, saldoActual: 0 }), 42)
    ),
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
