#!/usr/bin/env node
/* =====================================================================
   pruebas/prueba_catalogo.js — Revisa el catálogo semilla (js/00-datos-semilla.js)
   contra la hoja de precios real (datos/productos_fuente.txt).
   Node puro, sin navegador ni dependencias.

   Uso:  node pruebas/prueba_catalogo.js      (código de salida ≠ 0 si algo falla)
   ===================================================================== */
"use strict";
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var RAIZ = path.join(__dirname, "..");
var fallos = 0, pasados = 0;
function ok(cond, texto, detalle) {
  if (cond) { pasados++; console.log("  ✓ " + texto); }
  else { fallos++; console.log("  ✗ " + texto + (detalle ? "\n      → " + detalle : "")); }
}

/* ---------- Cargar la semilla como lo haría el navegador ---------- */
var ventana = {};
var contexto = { window: ventana };
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(path.join(RAIZ, "js", "00-datos-semilla.js"), "utf8"), contexto, { filename: "00-datos-semilla.js" });
var S = ventana.LP && ventana.LP.semilla;
if (!S || !Array.isArray(S.productos)) { console.log("✗ No se encontró LP.semilla.productos"); process.exit(1); }

/* ---------- Leer la hoja de precios ---------- */
var filas = [], cat = "", grupo = "";
fs.readFileSync(path.join(RAIZ, "datos", "productos_fuente.txt"), "utf8").split(/\r?\n/).forEach(function (l) {
  l = l.trim();
  if (!l || l[0] === "#") return;
  if (l[0] === "@") { var p = l.slice(1).split("/"); cat = p[0].trim(); grupo = p.slice(1).join("/").trim(); return; }
  var c = l.split("|");
  var m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(c[1].trim());
  filas.push({ cat: cat, grupo: grupo, nombre: c[0].trim(), precio: parseInt(m[1], 10) * 100 + parseInt(((m[2] || "") + "00").slice(0, 2), 10),
               unidades: c[2] && c[2].trim() ? parseInt(c[2], 10) : null });
});
var excluidas = filas.filter(function (f) { return /Latas 12 oz/.test(f.grupo) && (f.unidades === 35 || f.unidades === 36); });
var preciosHoja = {};
filas.forEach(function (f) { if (excluidas.indexOf(f) < 0) preciosHoja[f.precio] = true; });

/* ---------- Utilidades ---------- */
var variantes = [];
S.productos.forEach(function (p) { p.variantes.forEach(function (v) { variantes.push({ p: p, v: v }); }); });
function producto(cat, nombre) {
  return S.productos.filter(function (p) { return p.categoria === cat && p.nombre === nombre; })[0];
}
function vars(p, tamanoRe, sabor) {
  if (!p) return [];
  return p.variantes.filter(function (v) { return tamanoRe.test(v.tamano) && (sabor === undefined || v.sabor === sabor); });
}

console.log("\nCatálogo semilla");

/* 1. Precios: todo precio > 0 existe en la hoja; sin precio 0 sin marca */
var inventados = variantes.filter(function (x) { return x.v.precio > 0 && !preciosHoja[x.v.precio]; });
ok(inventados.length === 0, "todo precio > 0 de la semilla existe en productos_fuente.txt",
   inventados.slice(0, 5).map(function (x) { return x.v.id + " " + x.v.precio; }).join(", "));
var ceroSinMarca = variantes.filter(function (x) { return x.v.precio === 0 && x.v.sinPrecio !== true; });
ok(ceroSinMarca.length === 0, "ninguna variante con precio 0 sin `sinPrecio`",
   ceroSinMarca.slice(0, 5).map(function (x) { return x.v.id; }).join(", "));
var marcaConPrecio = variantes.filter(function (x) { return x.v.sinPrecio === true && x.v.precio !== 0; });
ok(marcaConPrecio.length === 0, "las variantes `sinPrecio` tienen precio 0");
var sinCampo = variantes.filter(function (x) { return typeof x.v.sinPrecio !== "boolean" || typeof x.v.desde !== "boolean"; });
ok(sinCampo.length === 0, "toda variante trae `sinPrecio` y `desde` booleanos");
var noEnteros = variantes.filter(function (x) { return !Number.isInteger(x.v.precio) || x.v.precio < 0; });
ok(noEnteros.length === 0, "precios en centavos enteros ≥ 0");

/* 2. Todo precio de la hoja (salvo latas 35/36) aparece en alguna variante de su categoría */
var perdidos = filas.filter(function (f) {
  if (excluidas.indexOf(f) >= 0) return false;
  return !variantes.some(function (x) { return x.p.categoria === f.cat && x.v.precio === f.precio; });
});
ok(perdidos.length === 0, "toda fila de la hoja (salvo 35/36) termina en al menos una variante",
   perdidos.map(function (f) { return f.cat + " · " + f.nombre; }).join(", "));

/* 3. Coca-Cola latas 12 oz */
var coca = producto("Sodas", "Coca-Cola");
["Original", "Zero", "Diet", "Cherry"].forEach(function (s) {
  var v = vars(coca, /^Latas 12 oz$/, s);
  ok(v.length === 1 && v[0].precio === 1619 && v[0].unidades === 24 && v[0].oz === 12,
     "Coca-Cola Latas 12 oz " + s + " a 1619 (24 u, 12 oz)", JSON.stringify(v));
});

/* 4. Pepsi 2 L Cherry */
var pepsi2 = vars(producto("Sodas", "Pepsi"), /2 L/, "Cherry");
ok(pepsi2.length === 1 && pepsi2[0].precio === 1799 && pepsi2[0].oz === 67.6, "Pepsi 2 L Cherry a 1799 (67.6 oz)", JSON.stringify(pepsi2));

/* 5. Fanta latas: ≥ 6 sabores con sus precios propios */
var fanta = vars(producto("Sodas", "Fanta"), /^Latas 12 oz$/);
ok(fanta.length >= 6, "Fanta Latas 12 oz con ≥ 6 sabores (hay " + fanta.length + ")");
[["Orange", 1619], ["Grape", 1739], ["Strawberry", 1689]].forEach(function (e) {
  var v = fanta.filter(function (x) { return x.sabor === e[0]; });
  ok(v.length === 1 && v[0].precio === e[1], "Fanta Latas 12 oz " + e[0] + " a " + e[1], JSON.stringify(v));
});

/* 6. Desechables con códigos del catálogo */
["95HT3R", "205HT1R", "CH12DEF", "CH8DEF", "PET16B", "PP993"].forEach(function (cod) {
  var v = variantes.filter(function (x) { return x.p.categoria === "Desechables" && x.v.tamano === cod; });
  ok(v.length === 1 && v[0].v.precio > 0 && v[0].v.desde === true, cod + " presente con precio \"Desde\"", JSON.stringify(v.map(function (x) { return x.v; })));
});

/* 7. Ninguna variante de latas de 35/36 */
var latas3536 = variantes.filter(function (x) { return (x.v.unidades === 35 || x.v.unidades === 36) && /Lata/.test(x.v.tamano); });
ok(latas3536.length === 0, "ninguna variante de latas de 35/36 unidades",
   latas3536.map(function (x) { return x.v.id; }).join(", "));
var preciosExcluidos = excluidas.filter(function (f) {
  return variantes.some(function (x) { return x.p.categoria === f.cat && /Latas 12 oz/.test(x.v.tamano) && x.v.precio === f.precio && /^(Coca-Cola|Dr Pepper|Mountain Dew|Pepsi|Sprite|Brisk)$/.test(x.p.nombre); });
});
ok(preciosExcluidos.length === 0, "los precios de 35/36 latas no se colaron en otra variante");

/* 8. Ids únicos y deterministas */
var vistos = {}, repetidos = [];
S.productos.forEach(function (p) {
  if (vistos[p.id]) repetidos.push(p.id); vistos[p.id] = true;
  p.variantes.forEach(function (v) { if (vistos[v.id]) repetidos.push(v.id); vistos[v.id] = true; });
});
ok(repetidos.length === 0, "ids únicos (productos y variantes)", repetidos.join(", "));
ok(S.productos.every(function (p) { return /^P-[a-z0-9-]+$/.test(p.id) && p.variantes.every(function (v) { return /^V-[a-z0-9-]+$/.test(v.id); }); }),
   "ids derivados del nombre (P-… / V-…), sin aleatorios");

/* 9. Forma de los objetos y reglas del SPEC */
var camposV = ["id", "sabor", "tamano", "unidades", "oz", "sku", "precio", "desde", "sinPrecio", "sugerido", "costo", "existencias", "minimo", "activo"];
var malForma = variantes.filter(function (x) { return camposV.some(function (k) { return !(k in x.v); }) || x.v.existencias !== 0 || x.v.minimo !== 0; });
ok(malForma.length === 0, "variantes con todos los campos del modelo y existencias/mínimo en 0");
ok(S.productos.every(function (p) { return p.variantes.length > 0 && p.nombre && p.categoria; }), "todo producto tiene nombre, categoría y ≥ 1 variante");
var cats = S.config.categorias;
ok(Array.isArray(cats) && cats[0] === "Sodas" && S.productos.every(function (p) { return cats.indexOf(p.categoria) >= 0; }),
   "config.categorias empieza por Sodas y cubre todos los productos");
var ordenOk = true, ultimo = -1;
S.productos.forEach(function (p) { var i = cats.indexOf(p.categoria); if (i < ultimo) ordenOk = false; ultimo = i; });
ok(ordenOk, "productos agrupados en el orden de config.categorias");
var sodaMal = S.productos.filter(function (p) {
  if (p.categoria === "Aguas" || ["Sodas", "Energéticas y deportivas", "Maltas", "Jugos y tés", "Lácteos y café"].indexOf(p.categoria) < 0) return p.aplicaSodaTax !== false;
  if (p.categoria === "Sodas" || p.categoria === "Energéticas y deportivas") return p.aplicaSodaTax !== true;
  return false;
});
ok(sodaMal.length === 0, "aplicaSodaTax según la regla del SPEC (Aguas y no-bebidas = false)", sodaMal.map(function (p) { return p.id; }).join(", "));
var ozMal = variantes.filter(function (x) { return x.v.oz !== null && typeof x.v.oz !== "number"; });
ok(ozMal.length === 0, "oz numérico o null");

/* 10. Fusión con catálogos y marcas compartidas */
ok(producto("Aguas", "Deer Park") && producto("Aguas", "Poland Spring") &&
   vars(producto("Aguas", "Deer Park"), /^1 L$/)[0].precio === vars(producto("Aguas", "Poland Spring"), /^1 L$/)[0].precio,
   "Deer Park y Poland Spring como dos marcas con el mismo precio");
ok(vars(producto("Sodas", "Coca-Cola"), /^Latas 12 oz$/, "Vanilla").length === 1, "Coca-Cola latas también con Vanilla (hoja de 1 pág.)");
ok(vars(producto("Energéticas y deportivas", "Red Bull"), /oz/).length >= 4, "Red Bull agrupado por tamaño (8/12/16/20 oz)");


/* 11. Sabores sugeridos (investigados en la web) */
var sugeridos = variantes.filter(function (x) { return x.v.sugerido === true; });
ok(variantes.every(function (x) { return typeof x.v.sugerido === "boolean"; }), "toda variante trae `sugerido` booleano");
ok(sugeridos.length > 0, "hay sabores sugeridos (" + sugeridos.length + ")");
var sugMal = sugeridos.filter(function (x) { return x.v.sinPrecio ? x.v.precio !== 0 : !preciosHoja[x.v.precio]; });
ok(sugMal.length === 0, "todo `sugerido` tiene un precio de la hoja o `sinPrecio`", sugMal.map(function (x) { return x.v.id; }).join(", "));
var sugSinMarca = sugeridos.filter(function (x) {
  return !x.p.variantes.some(function (o) { return !o.sugerido && o.tamano === x.v.tamano && o.precio === x.v.precio && o.sinPrecio === x.v.sinPrecio; });
});
ok(sugSinMarca.length === 0, "todo `sugerido` copia el precio de su misma marca + tamaño", sugSinMarca.map(function (x) { return x.v.id; }).join(", "));
var claves = {}, dup = [];
variantes.forEach(function (x) {
  var k = x.p.id + "|" + x.v.tamano + "|" + x.v.sabor + "|" + x.v.unidades;
  if (claves[k]) dup.push(k); claves[k] = true;
});
ok(dup.length === 0, "ninguna variante duplicada (producto + tamaño + sabor + unidades)", dup.join(", "));
var cocaCZ = vars(producto("Sodas", "Coca-Cola"), /^Latas 12 oz$/, "Cherry Zero")[0];
ok(cocaCZ && cocaCZ.sugerido === true && cocaCZ.precio === 1619, "Coca-Cola Latas 12 oz Cherry Zero sugerido a 1619");
var fantaZ = vars(producto("Sodas", "Fanta"), /^Latas 12 oz$/, "Zero Sugar Orange")[0];
ok(fantaZ && fantaZ.precio === 1619, "Fanta Zero Sugar Orange copia el precio de Fanta Orange (1619)");
var mango = vars(producto("Energéticas y deportivas", "Monster"), /^16 oz$/, "Mango Loco")[0];
ok(mango && mango.precio === 4459, "Monster Mango Loco con el precio de los sabores Monster (4459)");

/* ---------- Conteos ---------- */
var nSin = variantes.filter(function (x) { return x.v.sinPrecio; }).length;
var nDesde = variantes.filter(function (x) { return x.v.desde; }).length;
var nSug = variantes.filter(function (x) { return x.v.sugerido; }).length;
console.log("\nConteos: " + S.productos.length + " productos · " + variantes.length + " variantes · " + nSin + " sin precio · " +
  nDesde + " \"Desde\" · " + nSug + " sugeridos · " + cats.length + " categorías");
cats.forEach(function (c) {
  var ps = S.productos.filter(function (p) { return p.categoria === c; });
  var n = ps.reduce(function (s, p) { return s + p.variantes.length; }, 0);
  console.log("  " + (c + "                          ").slice(0, 26) + ps.length + " productos · " + n + " variantes");
});
console.log("\n" + (fallos ? "✗ " + fallos + " fallo(s), " : "✓ ") + pasados + " comprobaciones bien");
process.exit(fallos ? 1 : 0);
