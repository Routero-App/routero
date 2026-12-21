/* =====================================================================
   pruebas/prueba_shell.js — Integridad del esqueleto de la página (Node puro)
   El esqueleto (src/pages/_document.tsx) carga los scripts clásicos del runtime EN ORDEN (src/shell/scripts.ts). Ese orden es
   parte del contrato: cada archivo usa lo que definieron los anteriores. Esta prueba falla si:
     - un archivo de la lista no existe en public/, o aparece dos veces;
     - el orden deja de ser el esperado (ORDEN, abajo: cambiarlo es una decisión, no un descuido);
     - la página exportada (out/index.html) no carga exactamente esa lista, en ese orden;
     - algún script u hoja de estilo de la página falta en la precarga del service worker (public/sw.js);
     - la página exportada lleva un <script> con código dentro o un manejador en línea (la CSP no los permite);
     - una ruta desconocida (out/404.html: /login en `npm run dev`) no es la misma app que "/" (Next pondría su página 404, con
       su fondo negro en modo oscuro, dentro del esqueleto);
     - `npm run dev` vuelve a dibujar la insignia "N" de Next.js sobre la app (next.config.mjs: devIndicators: false).
   Uso: node pruebas/prueba_shell.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var PUB = path.join(ROOT, "public");
var leerIndex = require("./ayuda_pagina").leerIndex; // la página que renderiza Next: app/out/index.html

var ok = 0,
  bad = 0;
function prueba(name, f) {
  try {
    f();
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + " → " + e.message);
  }
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}

/* El orden esperado. Es una copia A PROPÓSITO de src/shell/scripts.ts: si alguien mueve una línea allí, esta prueba obliga a
   confirmarlo aquí. */
var EN_CABECERA_PREFS = "js/02-preferencias.js";
var EN_CABECERA = "js/18-accesibilidad.js";
var TRAS_SPLASH = "js/00-splash.js";
var ORDEN = [
  "js/03-i18n.js",
  "js/i18n/en.js",
  "js/i18n/es.js",
  "js/02-util.js",
  "js/00-datos-semilla.js",
  "js/00-datos-ejemplo.js",
  "js/01-almacen.js",
  "js/05-marca.js",
  "js/05-personalizar.js",
  "js/00-plantillas-datos.js",
  "js/05-plantillas.js",
  "js/06-permisos.js",
  "js/07-fotos.js",
  "js/08-fotos-storage.js",
  "js/09-legal-documentos.js",
  "js/09-legal.js",
  "js/recibo.js",
  "js/10-app.js",
  "js/11-comunes.js",
  "js/10-guia.js",
  "js/12-impresion.js",
  "js/12-impresion-sistema.js",
  "js/13-lista.js",
  "js/20-inicio.js",
  "js/21-pos.js",
  "js/22-ventas.js",
  "js/23-clientes.js",
  "js/24-catalogo.js",
  "js/25-inventario.js",
  "js/26-entregas.js",
  "js/27-bases.js",
  "js/27-pagos.js",
  "js/28-config.js",
  "js/28-personalizar.js",
  "js/28-campos.js",
  "js/29-importar.js",
  "js/30-reportes.js",
  "js/14-asistente.js",
  "js/vendor/supabase.js",
  "js/routero-config.js",
  "js/17-nativo.js",
  "js/15-clave.js",
  "js/15-captcha.js",
  "js/15-login.js",
  "js/16-perfiles.js",
  "js/17-borrado-local.js",
  "js/17-cuenta.js",
  "js/18-suscripciones.js",
  "js/19-facturacion.js",
  "js/04-sync-entidad.js",
  "js/99-arranque.js",
];

/* La lista del esqueleto. scripts.ts es TypeScript: esbuild (ya instalado para el build) le quita los tipos y lo deja como CommonJS.
   Sin esbuild se leen los literales con una expresión regular; para una lista de cadenas da lo mismo. */
function leerLista() {
  var font = fs.readFileSync(path.join(ROOT, "src", "shell", "scripts.ts"), "utf8");
  var esbuild = null;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    /* sin esbuild */
  }
  if (esbuild) {
    var module = { exports: {} };
    vm.runInNewContext(esbuild.transformSync(font, { loader: "ts", format: "cjs" }).code, {
      module: module,
      exports: module.exports,
    });
    return module.exports;
  }
  var one = function (name) {
    return (new RegExp("export const " + name + '[^=]*=\\s*"([^"]+)"').exec(font) || [])[1];
  };
  var block = /export const SCRIPTS[^=]*=\s*\[([\s\S]*?)\]/.exec(font);
  return {
    SCRIPT_PREFERENCIAS: one("SCRIPT_PREFERENCIAS"),
    SCRIPT_ACCESIBILIDAD: one("SCRIPT_ACCESIBILIDAD"),
    SCRIPT_SPLASH: one("SCRIPT_SPLASH"),
    SCRIPTS: block
      ? (block[1].match(/"[^"]+"/g) || []).map(function (s) {
          return s.slice(1, -1);
        })
      : [],
  };
}

var list = leerLista();
var all = [list.SCRIPT_PREFERENCIAS, list.SCRIPT_ACCESIBILIDAD, list.SCRIPT_SPLASH].concat(list.SCRIPTS);
var page = leerIndex();

prueba("la lista del esqueleto tiene los 54 scripts esperados, en el orden esperado", function () {
  igual(list.SCRIPT_PREFERENCIAS, EN_CABECERA_PREFS, "primer script de la cabecera:");
  igual(list.SCRIPT_ACCESIBILIDAD, EN_CABECERA, "script de la cabecera:");
  igual(list.SCRIPT_SPLASH, TRAS_SPLASH, "script del splash:");
  igual(Array.from(list.SCRIPTS), ORDEN, "orden de carga:");
  igual(all.length, 54);
});

prueba("ningún script se repite", function () {
  igual(
    all.filter(function (s, i) {
      return all.indexOf(s) !== i;
    }),
    []
  );
});

prueba("todos los scripts existen en public/", function () {
  igual(
    all.filter(function (s) {
      return !fs.existsSync(path.join(PUB, s));
    }),
    []
  );
});

prueba("la página exportada carga exactamente esa lista, en ese orden", function () {
  var inPage = [];
  page.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g, function (_, src) {
    inPage.push(src);
    return _;
  });
  igual(inPage, all);
  var header = page.slice(0, page.indexOf("</head>"));
  cierto(
    header.indexOf('<script src="' + EN_CABECERA + '">') >= 0,
    EN_CABECERA + " debe ir en <head> (aplica los ajustes antes de pintar)"
  );
  cierto(
    header.indexOf('<script src="' + EN_CABECERA_PREFS + '">') >= 0 &&
      header.indexOf('<script src="' + EN_CABECERA_PREFS + '">') < header.indexOf('<script src="' + EN_CABECERA + '">'),
    EN_CABECERA_PREFS + " debe ir en <head> antes de la accesibilidad (lee los ajustes de la pestaña)"
  );
  igual((header.match(/<script\b/g) || []).length, 2, "scripts en <head>:");
  cierto(
    page.indexOf('<script src="' + TRAS_SPLASH + '">') > page.indexOf('id="splash"'),
    TRAS_SPLASH + " debe ir después del marcado del splash"
  );
});

prueba("la página exportada no lleva scripts ni manejadores en línea (CSP: script-src 'self')", function () {
  igual((page.match(/<script\b(?![^>]*\bsrc=)/gi) || []).length, 0, "<script> sin src:");
  igual(
    (page.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*>(?!<\/script>)/gi) || []).length,
    0,
    "<script src> con contenido:"
  );
  igual(
    /<script\b[^>]*\b(type|async|defer)\b/i.test(page),
    false,
    "type/async/defer cambiarían el orden de ejecución:"
  );
  igual(
    /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(page.replace(/<style\b[\s\S]*?<\/style>/gi, "")),
    false,
    "manejadores on…=:"
  );
  igual(/<script\b[^>]*\bsrc="(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(page), false, "scripts de otro servidor:");
  igual(/_next\//.test(page), false, "la página no debe pedir nada de Next:");
});

prueba('una ruta desconocida (p. ej. /login) abre la misma app que "/", sin la página 404 de Next', function () {
  var index = leerIndex(); // también arma out/ si hace falta
  var p404 = fs.readFileSync(path.join(ROOT, "out", "404.html"), "utf8");
  cierto(!/could not be found|prefers-color-scheme/i.test(p404), "out/404.html lleva la página 404 de Next");
  cierto(p404 === index, "out/404.html debe ser idéntica a out/index.html (src/pages/404.tsx)");
});

prueba("npm run dev no dibuja la insignia N de Next.js sobre la app (devIndicators: false)", function () {
  var conf = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8").replace(/\/\/.*$/gm, "");
  cierto(/\bdevIndicators:\s*false\b/.test(conf), "next.config.mjs debe tener devIndicators: false");
});

prueba("el service worker precarga todos los scripts y hojas de estilo de la página", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  var block = /var ARCHIVOS = (\[[\s\S]*?\]);/.exec(sw);
  cierto(block, "sw.js: no se encontró ARCHIVOS");
  var preload = vm.runInNewContext("(" + block[1] + ")");
  var sheets = [];
  page.replace(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g, function (_, href) {
    sheets.push(href);
    return _;
  });
  igual(sheets.length, 5, "hojas de estilo en la página:");
  igual(
    all.concat(sheets).filter(function (f) {
      return preload.indexOf(f) < 0;
    }),
    [],
    "faltan en ARCHIVOS de sw.js:"
  );
  igual(
    preload.filter(function (f) {
      return f !== "./" && f !== "index.html" && !fs.existsSync(path.join(PUB, f));
    }),
    [],
    "sw.js precarga archivos que no existen:"
  );
  igual(
    preload.filter(function (f, i) {
      return preload.indexOf(f) !== i;
    }),
    [],
    "repetidos en ARCHIVOS:"
  );
});

prueba("el service worker no conserva la ruta de fotos de antes de Routero (una sola vía de cache)", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  cierto(!/fotos-referencia|datos-empresas|CACHE_FOTOS|RUTA_FOTO/.test(sw), "sw.js aún tiene la ruta de fotos antigua");
});

console.log("\n" + ok + " ✓, " + bad + " ✗");
process.exit(bad ? 1 : 0);
