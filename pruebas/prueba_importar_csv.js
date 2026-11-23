#!/usr/bin/env node
/* =====================================================================
   pruebas/prueba_importar_csv.js — Importación de clientes y productos desde CSV (Node puro)
   Cubre: lectura de CSV (BOM, ; , tab |, comillas, saltos de línea, CRLF), columnas (inglés/español, ignorar), plantilla descargable,
   validación por fila, duplicados (SKU / nombre+dirección / teléfono), omitir vs actualizar, deshacer, lotes con progreso (5,000 filas).
   Uso: node pruebas/prueba_importar_csv.js
   ===================================================================== */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var RAIZ = path.join(__dirname, "..");

var ok = 0, mal = 0, cola = [];
function prueba(nombre, fn) { cola.push([nombre, fn]); }
function igual(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a)); }
function cierto(c, m) { if (!c) throw new Error(m || "condición falsa"); }

/** Un "navegador" limpio con el motor de importación. almacen = objeto que hace de localStorage. */
function nuevo(idioma, almacen) {
  almacen = almacen || {};
  var ctx = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise, Date: Date, Math: Math, JSON: JSON, Map: Map };
  ctx.localStorage = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(almacen, k) ? almacen[k] : null; }, setItem: function (k, v) { almacen[k] = String(v); }, removeItem: function (k) { delete almacen[k]; } };
  ctx.window = ctx; ctx.LP_SIN_ASISTENTE = true;
  var timeouts = { n: 0 };
  ctx.setTimeout = function (f, ms) { timeouts.n++; return setTimeout(f, ms); };
  vm.createContext(ctx); require("./ayuda_i18n").preparar(ctx, idioma || "en");
  ["js/02-util.js", "js/00-datos-semilla.js", "js/01-almacen.js"].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f }); });
  var LP = ctx.LP;
  LP.ui = { IC: {}, insignia: function (t) { return t; }, encabezado: function () {}, toast: function () {}, avisar: function () {}, confirmar: function () { return Promise.resolve(true); } };
  LP.voc = function (k, o) { return o && o.plural ? "Customers" : "Customer"; };
  LP.clientesUI = { clienteVacio: function () { return { id: "", nombre: "", contacto: "", telefono: "", email: "", direccion: "", ciudad: "", estado: "", cp: "", zona: "", estadoCliente: "Nuevo", diasFijos: [], frecuencia: "Semanal", horaLlamar: "", formaContacto: "Llamada", notas: "", preciosEspeciales: {} }; } };
  ["js/29-importar-nucleo.js", "js/29-importar.js"].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f }); });
  LP.D = LP.datos; LP.N = LP.impCSV; LP.almacen = almacen; LP.timeouts = timeouts; LP.ctx = ctx;
  LP.datos.iniciarSinEmpresa();     // base vacía y neutra (el trabajo es síncrono)
  LP.datos.config().zonas = ["North", "Downtown"];
  return LP;
}
/** csv (texto) → importación completa con un def. Devuelve { lista, res, cab, filas }. */
async function importar(LP, def, texto, modo, op) {
  var todas = LP.util.leerCSV(texto), cab = todas[0].map(function (h) { return h.trim(); }), filas = todas.slice(1);
  var mapa = LP.N.adivinar(cab, def.campos);
  var lista = await LP.N.procesar(def, filas, mapa, op || {});
  var res = await LP.N.aplicar(def, lista, modo || "omitir", op || {});
  return { lista: lista, res: res, cab: cab, filas: filas, mapa: mapa };
}
function acciones(LP, def, lista, modo) { return lista.map(function (r) { return LP.N.accion(def, r, modo || "omitir"); }); }

/* ---------------- 1. CSV ---------------- */
prueba("leerCSV: BOM, CRLF, LF y CR, filas vacías, comillas con comas, saltos de línea y comillas dobles", function () {
  var U = nuevo().util;
  igual(U.leerCSV("﻿a,b\r\n1,2\r\n\r\n3,4\r\n"), [["a", "b"], ["1", "2"], ["3", "4"]]);
  igual(U.leerCSV("a,b\r5,6\r7,8"), [["a", "b"], ["5", "6"], ["7", "8"]]);
  igual(U.leerCSV('n,d\n"Cookies & Co, Inc.","line1\nline2"\n"Say ""hi""",x\n'), [["n", "d"], ["Cookies & Co, Inc.", "line1\nline2"], ['Say "hi"', "x"]]);
  igual(U.leerCSV('a,b\r\n"x\r\ny",z'), [["a", "b"], ["x\r\ny", "z"]]);
  igual(U.leerCSV(""), []);
});
prueba("leerCSV: detecta ; tabulador y | (también con el encabezado entre comillas con comas) y respeta 'sep='", function () {
  var U = nuevo().util;
  igual(U.leerCSV("a;b;c\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
  igual(U.leerCSV("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
  igual(U.leerCSV("a|b|c\n1|2|3"), [["a", "b", "c"], ["1", "2", "3"]]);
  igual(U.leerCSV('"Name, full";Phone\n"Ann, B";555'), [["Name, full", "Phone"], ["Ann, B", "555"]]);
  igual(U.leerCSV("sep=;\nname;phone\nAnn;1,5"), [["name", "phone"], ["Ann", "1,5"]]);
  igual(U.leerCSV("a,b;c\n1,2;3"), [["a", "b;c"], ["1", "2;3"]], "empate o mayoría de comas se queda con la coma");
});
prueba("escribirCSV neutraliza fórmulas (celdaSegura) y se puede volver a leer", function () {
  var U = nuevo().util;
  var t = U.escribirCSV([["a", "b"], ["=HYPERLINK(\"x\")", "+cmd"], ["-5", "@x"], ["ok, \"q\"", "line\nbreak"]]);
  var f = U.leerCSV(t);
  igual(f[1], ["'=HYPERLINK(\"x\")", "'+cmd"]); igual(f[2], ["-5", "'@x"]); igual(f[3], ['ok, "q"', "line\nbreak"]);
});

/* ---------------- 2. columnas ---------------- */
prueba("adivinar: encabezados en inglés y en español (sin tildes ni mayúsculas) y una columna solo para un campo", function () {
  [ "en", "es" ].forEach(function (idioma) {
    var LP = nuevo(idioma), def = LP.importar.defClientes();
    var m = LP.N.adivinar(["Business Name", "Street Address", "Phone Number", "ZIP code", "E-mail", "Comments", "Internal ID"], def.campos);
    igual([m.nombre, m.direccion, m.telefono, m.cp, m.email, m.notas], [0, 1, 2, 3, 4, 5], idioma);
    m = LP.N.adivinar(["NOMBRE", "Dirección", "Teléfono", "Código Postal", "Correo electrónico", "Notas"], def.campos);
    igual([m.nombre, m.direccion, m.telefono, m.cp, m.email, m.notas], [0, 1, 2, 3, 4, 5], idioma + " es");
    igual(LP.N.columnasIgnoradas(["Name", "Foo", "Phone", "Bar"], LP.N.adivinar(["Name", "Foo", "Phone", "Bar"], def.campos)), ["Foo", "Bar"]);
  });
  var LP = nuevo("es"), dp = LP.importar.defProductos();
  var m = LP.N.adivinar(["Category", "Product name", "Size", "Flavor", "Units per case", "Price", "SKU"], dp.campos);
  igual([m.categoria, m.producto, m.tamano, m.sabor, m.unidades, m.precio, m.sku], [0, 1, 2, 3, 4, 5, 6]);
  m = LP.N.adivinar(["Name", "Name"], dp.campos);
  cierto(m.producto === 0 && Object.keys(m).filter(function (k) { return m[k] === 1; }).length === 0, "la misma columna no se usa dos veces");
});
prueba("un campo extra en def.campos (campos personalizados) se mapea y se valida como obligatorio sin tocar el motor", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  def.campos.push({ k: "ruta2", t: "Route code", alias: ["rt"], oblig: true });
  var r = await importar(LP, def, "Name,Address,rt\nA Shop,1 Main St,R7\nB Shop,2 Main St,\n");
  igual(acciones(LP, def, r.lista), ["crear", "error"]);
  cierto(/Route code/.test(r.lista[1].error), r.lista[1].error);
  igual(r.lista[0].raw.ruta2, "R7");
});

/* ---------------- 3. plantilla ---------------- */
prueba("plantilla: encabezados en el idioma actual, 3 filas inventadas (teléfonos 555-01xx), sin datos reales, y se importa sin errores", async function () {
  for (var idioma of ["en", "es"]) {
    var LP = nuevo(idioma);
    for (var def of [LP.importar.defClientes(), LP.importar.defProductos()]) {
      var txt = LP.N.plantillaCSV(def), f = LP.util.leerCSV(txt);
      igual(f[0], def.campos.map(function (c) { return c.t; }), idioma + " " + def.tipo);
      igual(f.length, 4);
      cierto(!/popular/i.test(txt), "sin datos reales de La Popular");
      if (def.tipo === "clientes") { cierto(/Cookies & Co/.test(txt)); cierto(/555-01\d\d/.test(txt)); }
      var r = await importar(LP, def, txt);
      igual(acciones(LP, def, r.lista), ["crear", "crear", "crear"], idioma + " " + def.tipo + " " + JSON.stringify(r.lista.map(function (x) { return x.error; })));
    }
  }
  var LPen = nuevo("en"), LPes = nuevo("es");
  cierto(LPen.N.plantillaCSV(LPen.importar.defClientes()).split("\n")[0] !== LPes.N.plantillaCSV(LPes.importar.defClientes()).split("\n")[0], "los encabezados cambian con el idioma");
});

/* ---------------- 4. validación ---------------- */
prueba("clientes: errores por fila (falta nombre, correo, teléfono, código postal, sin dirección ni teléfono) y se omiten", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  var csv = ["Name,Address,Phone,ZIP,Email",
    "Good Shop,1 Main St,201-555-0111,07030,ok@x.example",
    ",2 Main St,201-555-0112,,",
    "Bad Mail,3 Main St,,,not-an-email",
    "Bad Phone,4 Main St,12ab,,",
    "Bad Zip,5 Main St,,ABCDE,",
    "No Contact,,,,",
    "Short Zip,6 Main St,,7030,"].join("\n");
  var r = await importar(LP, def, csv);
  igual(acciones(LP, def, r.lista), ["crear", "error", "error", "error", "error", "error", "crear"]);
  cierto(/Name/.test(r.lista[1].error), r.lista[1].error);
  cierto(/email/i.test(r.lista[2].error) && /phone/i.test(r.lista[3].error) && /ZIP/.test(r.lista[4].error), "mensajes");
  igual(r.lista.map(function (x) { return x.n; }), [2, 3, 4, 5, 6, 7, 8], "número de fila del archivo");
  igual(r.res.creados, 2); igual(r.res.errores, 5);
  igual(LP.D.clientes().filter(function (c) { return c.nombre === "Short Zip"; })[0].cp, "07030", "Excel pierde el cero inicial");
  igual(LP.D.clientes().length, 2);
});
prueba("productos: precio y unidades inválidos, coma decimal, SKU largo; falta categoría o producto", async function () {
  var LP = nuevo(), def = LP.importar.defProductos();
  var csv = ["Category;Product;Size;Units;Price;SKU",
    "Cookies;Choc;Box;12;18,50;S1",
    "Cookies;Choc2;Box;12;1.234,50;S2",
    "Cookies;Bad price;Box;12;abc;S3",
    "Cookies;Neg;Box;12;-3;S4",
    "Cookies;Bad units;Box;0;5;S5",
    ";No cat;Box;1;5;S6",
    "Cookies;;Box;1;5;S7",
    "Cookies;Free;Box;;;S8",
    "Cookies;Long sku;Box;1;5;" + new Array(130).join("x")].join("\r\n");
  var r = await importar(LP, def, csv);
  igual(acciones(LP, def, r.lista), ["crear", "crear", "error", "error", "error", "error", "error", "crear", "error"]);
  igual(r.lista[0].obj.precio, 1850); igual(r.lista[1].obj.precio, 123450); igual(r.lista[7].obj.precio, 0);
  var v = LP.D.productos().filter(function (p) { return p.nombre === "Free"; })[0].variantes[0];
  cierto(v.sinPrecio === true, "sin precio");
  igual(LP.D.productos().length, 3);
});
prueba("el informe de errores es CSV con la fila, el motivo y las celdas originales, y neutraliza fórmulas", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  var r = await importar(LP, def, "Name,Address,Email\n=cmd|' /C calc'!A0,1 Main St,bad\nOK Shop,2 Main St,\n");
  var inf = LP.util.leerCSV(LP.N.informeErroresCSV(r.cab, r.lista));
  igual(inf.length, 2); igual(inf[0].slice(2), ["Name", "Address", "Email"]); igual(inf[1][0], "2");
  cierto(/email/i.test(inf[1][1]));
  cierto(inf[1][2].charAt(0) === "'", "fórmula neutralizada: " + inf[1][2]);
});

/* ---------------- 5. duplicados ---------------- */
prueba("clientes: duplicado por nombre+dirección (sin mayúsculas ni tildes), por teléfono si no hay dirección, y repetidos en el archivo", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  LP.D.guardarCliente(Object.assign(LP.clientesUI.clienteVacio(), { nombre: "Café Luna", direccion: "9 Elm Street", telefono: "201-555-0150" }));
  LP.D.guardarCliente(Object.assign(LP.clientesUI.clienteVacio(), { nombre: "Phone Only", direccion: "", telefono: "201-555-0160" }));
  var csv = ["Name,Address,Phone",
    "CAFE LUNA,9 elm street,",
    "Cafe Luna,10 Elm Street,201-555-0199",
    "Other Name,,(201) 555-0160",
    "Fresh One,1 Oak Rd,",
    "fresh one,1 OAK rd,201-555-0170",
    "Phone Twin,,201-555-0180",
    "Phone Twin 2,,201 555 0180"].join("\n");
  var r = await importar(LP, def, csv);
  igual(acciones(LP, def, r.lista), ["omitir", "crear", "omitir", "crear", "omitir", "crear", "omitir"]);
  igual([r.lista[0].dup.tipo, r.lista[2].dup.tipo, r.lista[4].dup.tipo, r.lista[6].dup.tipo], ["existente", "existente", "archivo", "archivo"]);
  cierto(/CL-/.test(r.lista[0].dup.etiqueta) && /row 5/.test(r.lista[4].dup.etiqueta), r.lista[4].dup.etiqueta);
  igual(LP.D.clientes().length, 2 + 3);
});
prueba("productos: duplicado por SKU (aunque cambie el nombre); sin SKU por categoría+nombre+tamaño+sabor; SKU distinto = producto distinto", async function () {
  var LP = nuevo(), def = LP.importar.defProductos();
  await importar(LP, def, "Category,Product,Size,Flavor,Price,SKU\nCookies,Choc,Box,Original,10,SKU-1\nCookies,Plain,Box,,8,\n");
  igual(LP.D.productos().length, 2);
  var csv = ["Category,Product,Size,Flavor,Price,SKU",
    "Cookies,Renamed Choc,Box,Original,11,sku-1",      // mismo SKU
    "cookies,PLAIN,box,,9,",                            // sin SKU: mismo nombre/tamaño/sabor
    "Cookies,Choc,Box,Original,12,SKU-2",               // otro SKU: es otra presentación
    "Cookies,Choc,Box,Original,12,SKU-2",               // repetida en el archivo
    "Cookies,Choc,Bag,Original,5,"].join("\n");          // otro tamaño: presentación nueva
  var r = await importar(LP, def, csv);
  igual(acciones(LP, def, r.lista), ["omitir", "omitir", "crear", "omitir", "crear"]);
  igual(r.lista[3].dup.tipo, "archivo");
  var choc = LP.D.productos().filter(function (p) { return p.nombre === "Choc"; })[0];
  igual(choc.variantes.length, 3);
  igual(LP.D.productos().length, 2, "no se crean productos duplicados");
});

/* ---------------- 6. omitir vs actualizar ---------------- */
prueba("clientes: omitir conserva lo guardado; actualizar cambia solo las columnas con valor y no toca lo demás", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  var c = LP.D.guardarCliente(Object.assign(LP.clientesUI.clienteVacio(), { nombre: "Cookies & Co", direccion: "12 Maple Street", telefono: "201-555-0100", email: "old@x.example", contacto: "Dana", zona: "North" }));
  var csv = "Name,Address,Phone,Email,Contact\nCookies & Co,12 Maple Street,201-555-0199,,\n";
  var r = await importar(LP, def, csv, "omitir");
  igual(r.res.actualizados, 0); igual(LP.D.cliente(c.id).telefono, "201-555-0100");
  r = await importar(LP, def, csv, "actualizar");
  igual(r.res.actualizados, 1); igual(r.res.creados, 0);
  var n = LP.D.cliente(c.id);
  igual([n.telefono, n.email, n.contacto, n.zona], ["201-555-0199", "old@x.example", "Dana", "North"]);
  r = await importar(LP, def, csv, "actualizar");
  igual([r.res.actualizados, r.res.sinCambios], [0, 1], "sin cambios la segunda vez");
});
prueba("productos: actualizar cambia precio/unidades/SKU de la presentación existente; una segunda fila igual no la actualiza dos veces", async function () {
  var LP = nuevo(), def = LP.importar.defProductos();
  await importar(LP, def, "Category,Product,Size,Units,Price\nCookies,Choc,Box,12,10.00\n");
  var csv = "Category,Product,Size,Units,Price,SKU\nCookies,Choc,Box,24,12.50,NEW-1\nCookies,Choc,Box,24,13.00,NEW-1\n";
  var r = await importar(LP, def, csv, "actualizar");
  igual([r.res.actualizados, r.res.omitidos], [1, 1]);
  var v = LP.D.productos()[0].variantes[0];
  igual([v.precio, v.unidades, v.sku, v.sinPrecio], [1250, 24, "NEW-1", false]);
  igual(LP.D.productos()[0].variantes.length, 1);
});

/* ---------------- 7. deshacer ---------------- */
prueba("deshacer: quita lo creado, restaura lo actualizado, conserva lo que ya tiene ventas, y la foto queda en el almacenamiento local", async function () {
  var almacen = {}, LP = nuevo("en", almacen), def = LP.importar.defClientes();
  var viejo = LP.D.guardarCliente(Object.assign(LP.clientesUI.clienteVacio(), { nombre: "Old Shop", direccion: "1 Old Rd", telefono: "201-555-0100", notas: "keep me" }));
  var csv = "Name,Address,Phone,Notes\nOld Shop,1 Old Rd,201-555-0155,changed\nNew A,2 New Rd,,\nNew B,3 New Rd,,\n";
  var r = await importar(LP, def, csv, "actualizar");
  igual([r.res.creados, r.res.actualizados], [2, 1]);
  igual(LP.D.clientes().length, 3); igual(LP.D.cliente(viejo.id).notas, "changed");
  cierto(Object.keys(almacen).some(function (k) { return /importar-ultima-clientes/.test(k); }), "foto en localStorage");
  igual(LP.N.leerFoto("clientes").creados.length, 2);
  // New B ya tiene una venta: no se puede quitar
  var nb = LP.D.clientes().filter(function (c) { return c.nombre === "New B"; })[0];
  LP.D.ventas().push({ id: "VT-1", clienteId: nb.id, lineas: [] });
  var u = await LP.N.deshacer(def);
  igual(u, { quitados: 1, restaurados: 1, conservados: 1 });
  igual(LP.D.clientes().map(function (c) { return c.nombre; }).sort(), ["New B", "Old Shop"]);
  var o = LP.D.cliente(viejo.id); igual([o.telefono, o.notas], ["201-555-0100", "keep me"]);
  igual(LP.N.leerFoto("clientes"), null, "la foto se borra al deshacer");
  igual(await LP.N.deshacer(def), { quitados: 0, restaurados: 0, conservados: 0 }, "sin foto no hace nada");
});
prueba("deshacer productos: quita productos y presentaciones creados y restaura precios", async function () {
  var LP = nuevo(), def = LP.importar.defProductos();
  await importar(LP, def, "Category,Product,Size,Price,SKU\nCookies,Choc,Box,10,S1\n");
  var antes = JSON.stringify(LP.D.productos());
  LP.N.borrarFoto("productos");
  var csv = "Category,Product,Size,Price,SKU\nCookies,Choc,Box,15,S1\nCookies,Choc,Bag,5,S2\nSnacks,Pretzels,Bag,7,S3\nSnacks,Pretzels,Box,9,S4\n";
  var r = await importar(LP, def, csv, "actualizar");
  igual([r.res.creados, r.res.actualizados], [3, 1]);
  igual(LP.D.productos().length, 2); igual(LP.D.productos()[0].variantes.length, 2);
  igual(LP.N.leerFoto("productos").creados.length, 2, "una ficha por producto nuevo y una por presentación nueva en producto existente");
  var u = await LP.N.deshacer(def);
  igual(u.conservados, 0); igual(u.quitados, 2); igual(u.restaurados, 1);
  igual(LP.D.productos().map(function (p) { return p.nombre + ":" + p.variantes.length + ":" + p.variantes[0].precio; }), ["Choc:1:1000"]);
  igual(JSON.stringify(LP.D.productos()).replace(/"editado":"[^"]*"/g, ""), antes.replace(/"editado":"[^"]*"/g, ""));
});
prueba("deshacer una presentación usada en una venta la conserva", async function () {
  var LP = nuevo(), def = LP.importar.defProductos();
  await importar(LP, def, "Category,Product,Size,Price,SKU\nCookies,Choc,Box,10,S1\n");
  LP.N.borrarFoto("productos");
  await importar(LP, def, "Category,Product,Size,Price,SKU\nCookies,Choc,Bag,5,S2\nSnacks,Pretzels,Bag,7,S3\n");
  var bag = LP.D.productos()[0].variantes[1], pre = LP.D.productos()[1];
  LP.D.ventas().push({ id: "VT-1", lineas: [{ varianteId: bag.id }] });
  LP.D.ventas().push({ id: "VT-2", lineas: [{ varianteId: pre.variantes[0].id }] });
  var u = await LP.N.deshacer(def);
  igual([u.quitados, u.conservados], [0, 2]);
  igual(LP.D.productos().length, 2);
});

/* ---------------- 8. lotes y progreso ---------------- */
prueba("5,000 filas: se procesan e importan por lotes con progreso creciente, cediendo el control, y se guardan pocas veces", async function () {
  var LP = nuevo(), def = LP.importar.defClientes(), N = 5000;
  var filas = ["Name,Address,Phone,Email"];
  for (var i = 0; i < N; i++) filas.push("Shop " + i + ",\"" + i + " Main St, Unit " + (i % 7) + "\",201-555-" + String(1000 + (i % 9000)).slice(-4) + ",s" + i + "@shop.example");
  filas.push("Shop 3,\"3 Main St, Unit 3\",,");           // duplicado dentro del archivo
  filas.push("Broken,,,bad-email");
  var avisos = 0; LP.D.alCambiar(function (t) { if (t === "datos") avisos++; });
  var prog1 = [], prog2 = [];
  var t0 = Date.now(), esperas0 = LP.timeouts.n;
  var todas = LP.util.leerCSV(filas.join("\r\n")), cab = todas[0], cuerpo = todas.slice(1), mapa = LP.N.adivinar(cab, def.campos);
  igual(cuerpo.length, N + 2);
  var lista = await LP.N.procesar(def, cuerpo, mapa, { alProgreso: function (h, t) { prog1.push([h, t]); } });
  var res = await LP.N.aplicar(def, lista, "omitir", { alProgreso: function (h, t) { prog2.push([h, t]); } });
  var ms = Date.now() - t0, esperas = LP.timeouts.n - esperas0;
  igual([res.creados, res.omitidos, res.errores], [N, 1, 1]);
  igual(LP.D.clientes().length, N);
  cierto(prog1.length >= N / LP.N.LOTE && prog2.length >= N / LP.N.LOTE, "avisos de progreso: " + prog1.length + "/" + prog2.length);
  cierto(prog1.every(function (p, i) { return i === 0 || p[0] > prog1[i - 1][0]; }) && prog2.every(function (p, i) { return i === 0 || p[0] > prog2[i - 1][0]; }), "progreso creciente");
  igual(prog1[prog1.length - 1], [N + 2, N + 2]); igual(prog2[prog2.length - 1], [N, N]);
  cierto(esperas >= prog1.length + prog2.length - 2, "cede el control entre lotes (" + esperas + ")");
  cierto(avisos <= Math.ceil(N / LP.N.LOTE) + 5, "un aviso/guardado por lote, no por fila: " + avisos);
  cierto(ms < 20000, "tiempo razonable: " + ms + " ms");
  // deshacer los 5,000
  var prog3 = [], u = await LP.N.deshacer(def, { alProgreso: function (h, t) { prog3.push(h); } });
  igual(u.quitados, N); igual(LP.D.clientes().length, 0); cierto(prog3.length >= N / LP.N.LOTE);
});
prueba("5,000 productos con 2 presentaciones cada uno: duplicados por SKU en una segunda pasada (todo omitido) y actualizar", async function () {
  var LP = nuevo(), def = LP.importar.defProductos(), N = 5000, filas = ["Category,Product,Size,Flavor,Units,Price,SKU"];
  for (var i = 0; i < N; i++) { filas.push("Cat " + (i % 10) + ",Product " + i + ",Box,A,12," + (5 + (i % 50)) + ".25,SKU-" + i + "-A"); filas.push("Cat " + (i % 10) + ",Product " + i + ",Box,B,12,6.00,SKU-" + i + "-B"); }
  var txt = filas.join("\n");
  var r = await importar(LP, def, txt);
  igual([r.res.creados, r.res.errores], [2 * N, 0]); igual(LP.D.productos().length, N);
  igual(LP.D.productos()[10].variantes.length, 2);
  r = await importar(LP, def, txt, "omitir");
  igual([r.res.creados, r.res.omitidos], [0, 2 * N]); igual(LP.D.productos().length, N);
  r = await importar(LP, def, txt.replace(/,6\.00,/g, ",7.00,"), "actualizar");
  igual([r.res.creados, r.res.actualizados, r.res.sinCambios], [0, N, N]);
  igual(LP.D.productos()[3].variantes[1].precio, 700);
});

/* ---------------- 9. seguridad ---------------- */
prueba("lo que viene del archivo se guarda como texto (el escape se hace al mostrarlo) y el informe no ejecuta fórmulas", async function () {
  var LP = nuevo(), def = LP.importar.defClientes();
  var r = await importar(LP, def, "Name,Address\n\"<img src=x onerror=alert(1)>\",\"1 <b>Main</b> St\"\n");
  igual(r.res.creados, 1);
  igual(LP.D.clientes()[0].nombre, "<img src=x onerror=alert(1)>");
  cierto(LP.util.esc(LP.D.clientes()[0].nombre).indexOf("<") < 0, "esc neutraliza");
});

/* ---------------- correr ---------------- */
(async function () {
  for (var i = 0; i < cola.length; i++) {
    try { await cola[i][1](); ok++; console.log("✓ " + cola[i][0]); }
    catch (e) { mal++; console.log("✗ " + cola[i][0] + "\n    → " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e)); }
  }
  console.log("\n" + ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
