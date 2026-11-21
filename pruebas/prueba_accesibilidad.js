/* =====================================================================
   pruebas/prueba_accesibilidad.js — Ajustes de accesibilidad por usuario (Node puro)
   Leer / guardar / normalizar / aplicar (atributos data-a11y-* en <html>), reiniciar, avisos a oyentes,
   movimiento reducido, tiempo de los avisos y textos (inglés por defecto, español, LP.t, registro LP.i18n).
   Uso: node pruebas/prueba_accesibilidad.js
   ===================================================================== */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var ok = 0, mal = 0, cola = [];
function prueba(n, f) { cola.push([n, f]); }
function igual(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a)); }
function cierto(c, m) { if (!c) throw new Error(m || "condición falsa"); }

/** Una "raíz" falsa con setAttribute/removeAttribute y un registro de lo puesto. */
function raizFalsa() {
  var attrs = {};
  return { attrs: attrs, setAttribute: function (k, v) { attrs[k] = String(v); }, removeAttribute: function (k) { delete attrs[k]; }, getAttribute: function (k) { return k in attrs ? attrs[k] : null; } };
}
function contexto(op) {
  op = op || {};
  var ctx = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, JSON: JSON, Math: Math, Date: Date };
  if (op.almacen) ctx.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(op.almacen, k) ? op.almacen[k] : null; },
    setItem: function (k, v) { if (op.fallaEscritura) throw new Error("QuotaExceeded"); op.almacen[k] = String(v); },
    removeItem: function (k) { delete op.almacen[k]; }
  };
  if (op.reducido !== undefined) ctx.matchMedia = function (q) { return { matches: /reduced-motion/.test(q) && op.reducido }; };
  if (op.LP) Object.keys(op.LP).forEach(function (k) { (ctx.LP = ctx.LP || {})[k] = op.LP[k]; });
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, "js/18-accesibilidad.js"), "utf8"), ctx, { filename: "js/18-accesibilidad.js" });
  return ctx.LP.a11y;
}

prueba("De fábrica todo está apagado y el texto en 100 %", function () {
  var A = contexto({ almacen: {} });
  igual(A.actual(), { v: 1, texto: 100, contraste: false, movimiento: false, toques: false, negrita: false, espaciado: false, fuente: false, estados: false });
});

prueba("normalizar: descarta lo desconocido, lo dañado y los tipos equivocados", function () {
  var A = contexto({ almacen: {} });
  igual(A.normalizar(null), A.fabrica());
  igual(A.normalizar("hola"), A.fabrica());
  igual(A.normalizar([1, 2]), A.fabrica());
  igual(A.normalizar({ texto: 120, contraste: "si", toques: 1, otro: true }), A.fabrica(), "120 no es un paso; 'si' y 1 no son true");
  igual(A.normalizar({ texto: "130", contraste: true, estados: true }).texto, 130, "el texto puede venir como cadena");
  var n = A.normalizar({ texto: 150, contraste: true, estados: true, inventado: 1 });
  igual([n.texto, n.contraste, n.estados, n.inventado], [150, true, true, undefined]);
});

prueba("guardar y leer: se escribe en routero:a11y y vuelve igual", function () {
  var al = {}, A = contexto({ almacen: al });
  var g = A.guardar({ texto: 115, negrita: true, fuente: true });
  igual(g.texto, 115);
  cierto(al["routero:a11y"], "usa la clave routero:a11y");
  igual(JSON.parse(al["routero:a11y"]), g);
  igual(A.leer(), g);
});

prueba("al arrancar aplica lo guardado (antes de pintar) y tolera JSON dañado", function () {
  var A = contexto({ almacen: { "routero:a11y": "{no es json" } });
  igual(A.leer(), A.fabrica());
  var A2 = contexto({ almacen: { "routero:a11y": JSON.stringify({ texto: 150, contraste: true }) } });
  igual([A2.actual().texto, A2.actual().contraste], [150, true]);
});

prueba("sin localStorage (o sin espacio) no falla y se aplica igual", function () {
  var A = contexto({});
  igual(A.actual().texto, 100);
  igual(A.poner({ texto: 130 }).texto, 130, "sin almacén");
  var B = contexto({ almacen: {}, fallaEscritura: true });
  igual(B.poner({ contraste: true }).contraste, true, "con el almacén lleno");
});

prueba("aplicar: pone y quita los atributos data-a11y-* (el texto 100 % no pone nada)", function () {
  var A = contexto({ almacen: {} }), r = raizFalsa();
  A.aplicar(A.fabrica(), r);
  igual(r.attrs, {});
  A.aplicar({ texto: 130, contraste: true, movimiento: true, toques: true, negrita: true, espaciado: true, fuente: true, estados: true }, r);
  igual(r.attrs, { "data-a11y-texto": "130", "data-a11y-contraste": "1", "data-a11y-movimiento": "1", "data-a11y-toques": "1", "data-a11y-negrita": "1", "data-a11y-espaciado": "1", "data-a11y-fuente": "1", "data-a11y-estados": "1" });
  A.aplicar({ texto: 100, contraste: false }, r);
  igual(r.attrs, {}, "al apagar todo se quitan");
  A.aplicar({ texto: 999, contraste: "x" }, r);
  igual(r.attrs, {}, "valores inválidos no se aplican");
});

prueba("poner combina con lo anterior, guarda y avisa a los oyentes; reiniciar vuelve a fábrica", function () {
  var al = {}, A = contexto({ almacen: al }), vistos = [];
  A.alCambiar(function (v) { vistos.push(v.texto + "/" + v.contraste); });
  A.poner({ texto: 150 });
  A.poner({ contraste: true });
  igual(A.actual().texto, 150, "el segundo cambio no pisa el primero");
  igual(vistos, ["150/false", "150/true"]);
  igual(JSON.parse(al["routero:a11y"]).contraste, true);
  A.reiniciar();
  igual(A.actual(), A.fabrica());
  igual(vistos[2], "100/false");
  A.alCambiar(function () { throw new Error("oyente roto"); });
  A.poner({ negrita: true });      // un oyente que falla no impide guardar
  igual(A.leer().negrita, true);
});

prueba("movimientoReducido: la preferencia del dispositivo o el interruptor", function () {
  igual(contexto({ almacen: {}, reducido: false }).movimientoReducido(), false);
  igual(contexto({ almacen: {}, reducido: true }).movimientoReducido(), true, "el dispositivo lo pide");
  var A = contexto({ almacen: {}, reducido: false });
  A.poner({ movimiento: true });
  igual(A.movimientoReducido(), true, "forzado por la persona");
  igual(contexto({ almacen: {} }).movimientoReducido(), false, "sin matchMedia");
});

prueba("tiempoAviso: el doble de tiempo si hay alguna ayuda encendida", function () {
  var A = contexto({ almacen: {} });
  igual(A.tiempoAviso(3000), 3000);
  A.poner({ texto: 115 }); igual(A.tiempoAviso(3000), 6000);
  A.reiniciar(); A.poner({ fuente: true }); igual(A.tiempoAviso(6000), 12000);
});

prueba("textos: inglés por defecto, español si el idioma lo pide, y los mismos ids en los dos", function () {
  var A = contexto({ almacen: {} });
  igual(A.t("a11y.title"), "Accessibility");
  igual(Object.keys(A.TXT.en).sort(), Object.keys(A.TXT.es).sort(), "cada texto está en inglés y en español");
  igual(A.t("a11y.no-existe"), "a11y.no-existe", "una clave desconocida se devuelve tal cual");
  var E = contexto({ almacen: {}, LP: { i18n: { idioma: function () { return "es"; } } } });
  igual(E.t("a11y.title"), "Accesibilidad");
  var F = contexto({ almacen: {}, LP: { i18n: { idioma: function () { return "fr"; } } } });
  igual(F.t("a11y.title"), "Accessibility", "idioma sin diccionario → inglés");
});

prueba("si existe LP.t con la clave, manda LP.t; si no la tiene, se usa el diccionario local", function () {
  var tt = function (k) { return "[" + k + "]"; };
  tt.tiene = function (k) { return k === "a11y.title"; };
  var A = contexto({ almacen: {}, LP: { t: tt } });
  igual(A.t("a11y.title"), "[a11y.title]");
  igual(A.t("a11y.done"), "Done");
});

prueba("si existe LP.i18n.agregar, los textos se registran con el prefijo a11y", function () {
  var pedidos = [];
  var A = contexto({ almacen: {}, LP: { i18n: { agregar: function (ns, dic) { pedidos.push([ns, Object.keys(dic)]); } } } });
  igual(pedidos.length, 1);
  igual(pedidos[0], ["a11y", ["en", "es"]]);
  cierto(Object.keys(A.TXT.en).every(function (k) { return k.indexOf("a11y.") === 0; }), "todas las claves empiezan con a11y.");
});

(function correr(i) {
  if (i >= cola.length) { console.log("\n" + ok + " ✓, " + mal + " ✗"); process.exit(mal ? 1 : 0); }
  var p = cola[i], r;
  try { r = p[1](); } catch (e) { mal++; console.log("✗ " + p[0] + "\n    → " + e.message); return correr(i + 1); }
  Promise.resolve(r).then(function () { ok++; console.log("✓ " + p[0]); }, function (e) { mal++; console.log("✗ " + p[0] + "\n    → " + e.message); }).then(function () { correr(i + 1); });
})(0);
