/* =====================================================================
   pruebas/prueba_genericos.js — Guarda: nada de lo genérico depende de una empresa
   Routero se vende a 50+ empresas. El código genérico (public/js/, public/css/, public/sw.js y la página renderizada out/index.html, que sale de src/) no puede nombrar a La Popular ni traer
   palabras del negocio de una empresa concreta. Lo de cada empresa vive en privado/<empresa>/ (datos reales) y en la semilla.
   Falla si aparece alguna de las cadenas de PROHIBIDAS en un archivo genérico (los comentarios no cuentan).

   LISTA PERMITIDA (lo único que se salta, y por qué):
     - public/js/00-datos-semilla.js ........ datos de arranque de la empresa piloto (la semilla del código es neutra; la real la genera privado/la-popular/herramientas/generar-semilla.js)
     - public/js/vendor/ .................... librerías de terceros
     - public/js/routero-config.js, js/supabase-config.js ... configuración del despliegue
     - los identificadores de almacenamiento "lapopular:" / "lapopular-" / indexedDB "lapopular": nombres técnicos heredados
       (cambiarlos haría perder los datos ya guardados en los dispositivos). La regla ya no los ve porque busca la palabra
       suelta "popular" (con límites de palabra), y "lapopular" es una sola palabra.
     - public/js/01-almacen.js, bloque cargarDemo(): el surtido de ejemplo del modo demostración busca productos por nombre de
       marca; si no los encuentra no carga la demo. DEUDA CONOCIDA: pasarlo a un dato de la empresa. Se permite solo ahí.
   Uso: node pruebas/prueba_genericos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path");
var RAIZ = path.join(__dirname, "..");
var rutaIndex = require("./ayuda_pagina").rutaIndex;
var PROHIBIDAS = [
  [/\bla\s+popular\b/i, "nombre de la empresa piloto"],
  [/\bpopular\b/i, "nombre de la empresa piloto"],
  [
    /\bcoca[- ]?cola\b|\bpepsi\b|\bjarritos\b|\bdeer park\b|\bred bull\b|\bpoland spring\b|\bsmart ?water\b|\bdomino\b/i,
    "marca de producto de una empresa",
  ],
  [/\bphiladelphia\b|\bfiladelfia\b/i, "ciudad de una empresa"],
];
var PERMITIDOS_POR_ARCHIVO = { "public/js/01-almacen.js": [/buscar\("/] }; // solo las líneas del surtido de la demo
var SALTAR = [
  /^public\/js\/00-datos-semilla\.js$/,
  /^public\/js\/vendor\//,
  /^public\/js\/routero-config\.js$/,
  /^public\/js\/supabase-config\.js$/,
];

function archivos() {
  var r = [path.relative(RAIZ, rutaIndex()), "public/sw.js"]; // the page comes from Next (app/out/index.html)
  ["public/js", "public/css"].forEach(function (d) {
    (function rec(rel) {
      fs.readdirSync(path.join(RAIZ, rel)).forEach(function (n) {
        var p = rel + "/" + n;
        if (fs.statSync(path.join(RAIZ, p)).isDirectory()) rec(p);
        else if (/\.(js|css|html)$/.test(n)) r.push(p);
      });
    })(d);
  });
  return r.filter(function (f) {
    return !SALTAR.some(function (s) {
      return s.test(f);
    });
  });
}
function sinComentarios(t) {
  return t
    .replace(/\/\*[\s\S]*?\*\//g, function (m) {
      return m.replace(/[^\n]/g, " ");
    })
    .replace(/(^|[\s;{}])\/\/.*$/gm, "$1")
    .replace(/<!--[\s\S]*?-->/g, function (m) {
      return m.replace(/[^\n]/g, " ");
    });
}

var hallazgos = [],
  n = 0;
archivos().forEach(function (f) {
  n++;
  var lineas = sinComentarios(fs.readFileSync(path.join(RAIZ, f), "utf8")).split("\n");
  lineas.forEach(function (l, i) {
    PROHIBIDAS.forEach(function (p) {
      var m = l.match(p[0]);
      if (!m) return;
      if (
        (PERMITIDOS_POR_ARCHIVO[f] || []).some(function (a) {
          return a.test(l);
        })
      )
        return;
      hallazgos.push(f + ":" + (i + 1) + "  «" + m[0] + "» (" + p[1] + ")");
    });
  });
});
// la propia regla tiene que funcionar: una cadena prohibida se detecta y una palabra legítima no
var vivo =
  PROHIBIDAS.some(function (p) {
    return p[0].test("Bienvenido a La Popular");
  }) &&
  !PROHIBIDAS.some(function (p) {
    return p[0].test("lapopular:pers-cache");
  });
if (hallazgos.length || !vivo) {
  console.log("✗ Código genérico con datos de una empresa (" + hallazgos.length + ")");
  hallazgos.forEach(function (h) {
    console.log("   → " + h);
  });
  if (!vivo) console.log("   → la regla no detecta lo que debe");
  process.exit(1);
}
console.log(
  "✓ Ningún archivo genérico (" + n + " revisados) nombra a La Popular ni trae marcas o datos de una empresa"
);
console.log("\n1 ✓, 0 ✗");
