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
var RAIZ = path.join(__dirname, "..");
var PUB = path.join(RAIZ, "public");
var leerIndex = require("./ayuda_pagina").leerIndex; // la página que renderiza Next: app/out/index.html

var ok = 0,
  mal = 0;
function prueba(nombre, f) {
  try {
    f();
    ok++;
    console.log("✓ " + nombre);
  } catch (e) {
    mal++;
    console.log("✗ " + nombre + " → " + e.message);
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
  var fuente = fs.readFileSync(path.join(RAIZ, "src", "shell", "scripts.ts"), "utf8");
  var esbuild = null;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    /* sin esbuild */
  }
  if (esbuild) {
    var modulo = { exports: {} };
    vm.runInNewContext(esbuild.transformSync(fuente, { loader: "ts", format: "cjs" }).code, {
      module: modulo,
      exports: modulo.exports,
    });
    return modulo.exports;
  }
  var uno = function (nombre) {
    return (new RegExp("export const " + nombre + '[^=]*=\\s*"([^"]+)"').exec(fuente) || [])[1];
  };
  var bloque = /export const SCRIPTS[^=]*=\s*\[([\s\S]*?)\]/.exec(fuente);
  return {
    SCRIPT_PREFERENCIAS: uno("SCRIPT_PREFERENCIAS"),
    SCRIPT_ACCESIBILIDAD: uno("SCRIPT_ACCESIBILIDAD"),
    SCRIPT_SPLASH: uno("SCRIPT_SPLASH"),
    SCRIPTS: bloque
      ? (bloque[1].match(/"[^"]+"/g) || []).map(function (s) {
          return s.slice(1, -1);
        })
      : [],
  };
}

var lista = leerLista();
var todos = [lista.SCRIPT_PREFERENCIAS, lista.SCRIPT_ACCESIBILIDAD, lista.SCRIPT_SPLASH].concat(lista.SCRIPTS);
var pagina = leerIndex();

prueba("la lista del esqueleto tiene los 54 scripts esperados, en el orden esperado", function () {
  igual(lista.SCRIPT_PREFERENCIAS, EN_CABECERA_PREFS, "primer script de la cabecera:");
  igual(lista.SCRIPT_ACCESIBILIDAD, EN_CABECERA, "script de la cabecera:");
  igual(lista.SCRIPT_SPLASH, TRAS_SPLASH, "script del splash:");
  igual(Array.from(lista.SCRIPTS), ORDEN, "orden de carga:");
  igual(todos.length, 54);
});

prueba("ningún script se repite", function () {
  igual(
    todos.filter(function (s, i) {
      return todos.indexOf(s) !== i;
    }),
    []
  );
});

prueba("todos los scripts existen en public/", function () {
  igual(
    todos.filter(function (s) {
      return !fs.existsSync(path.join(PUB, s));
    }),
    []
  );
});

prueba("la página exportada carga exactamente esa lista, en ese orden", function () {
  var enPagina = [];
  pagina.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g, function (_, src) {
    enPagina.push(src);
    return _;
  });
  igual(enPagina, todos);
  var cabecera = pagina.slice(0, pagina.indexOf("</head>"));
  cierto(
    cabecera.indexOf('<script src="' + EN_CABECERA + '">') >= 0,
    EN_CABECERA + " debe ir en <head> (aplica los ajustes antes de pintar)"
  );
  cierto(
    cabecera.indexOf('<script src="' + EN_CABECERA_PREFS + '">') >= 0 &&
      cabecera.indexOf('<script src="' + EN_CABECERA_PREFS + '">') <
        cabecera.indexOf('<script src="' + EN_CABECERA + '">'),
    EN_CABECERA_PREFS + " debe ir en <head> antes de la accesibilidad (lee los ajustes de la pestaña)"
  );
  igual((cabecera.match(/<script\b/g) || []).length, 2, "scripts en <head>:");
  cierto(
    pagina.indexOf('<script src="' + TRAS_SPLASH + '">') > pagina.indexOf('id="splash"'),
    TRAS_SPLASH + " debe ir después del marcado del splash"
  );
});

prueba("la página exportada no lleva scripts ni manejadores en línea (CSP: script-src 'self')", function () {
  igual((pagina.match(/<script\b(?![^>]*\bsrc=)/gi) || []).length, 0, "<script> sin src:");
  igual(
    (pagina.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*>(?!<\/script>)/gi) || []).length,
    0,
    "<script src> con contenido:"
  );
  igual(
    /<script\b[^>]*\b(type|async|defer)\b/i.test(pagina),
    false,
    "type/async/defer cambiarían el orden de ejecución:"
  );
  igual(
    /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(pagina.replace(/<style\b[\s\S]*?<\/style>/gi, "")),
    false,
    "manejadores on…=:"
  );
  igual(/<script\b[^>]*\bsrc="(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(pagina), false, "scripts de otro servidor:");
  igual(/_next\//.test(pagina), false, "la página no debe pedir nada de Next:");
});

prueba('una ruta desconocida (p. ej. /login) abre la misma app que "/", sin la página 404 de Next', function () {
  var index = leerIndex(); // también arma out/ si hace falta
  var p404 = fs.readFileSync(path.join(RAIZ, "out", "404.html"), "utf8");
  cierto(!/could not be found|prefers-color-scheme/i.test(p404), "out/404.html lleva la página 404 de Next");
  cierto(p404 === index, "out/404.html debe ser idéntica a out/index.html (src/pages/404.tsx)");
});

prueba("npm run dev no dibuja la insignia N de Next.js sobre la app (devIndicators: false)", function () {
  var conf = fs.readFileSync(path.join(RAIZ, "next.config.mjs"), "utf8").replace(/\/\/.*$/gm, "");
  cierto(/\bdevIndicators:\s*false\b/.test(conf), "next.config.mjs debe tener devIndicators: false");
});

prueba("el service worker precarga todos los scripts y hojas de estilo de la página", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  var bloque = /var ARCHIVOS = (\[[\s\S]*?\]);/.exec(sw);
  cierto(bloque, "sw.js: no se encontró ARCHIVOS");
  var precarga = vm.runInNewContext("(" + bloque[1] + ")");
  var hojas = [];
  pagina.replace(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g, function (_, href) {
    hojas.push(href);
    return _;
  });
  igual(hojas.length, 5, "hojas de estilo en la página:");
  igual(
    todos.concat(hojas).filter(function (f) {
      return precarga.indexOf(f) < 0;
    }),
    [],
    "faltan en ARCHIVOS de sw.js:"
  );
  igual(
    precarga.filter(function (f) {
      return f !== "./" && f !== "index.html" && !fs.existsSync(path.join(PUB, f));
    }),
    [],
    "sw.js precarga archivos que no existen:"
  );
  igual(
    precarga.filter(function (f, i) {
      return precarga.indexOf(f) !== i;
    }),
    [],
    "repetidos en ARCHIVOS:"
  );
});

prueba("el service worker no conserva la ruta de fotos de antes de Routero (una sola vía de cache)", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  cierto(!/fotos-referencia|datos-empresas|CACHE_FOTOS|RUTA_FOTO/.test(sw), "sw.js aún tiene la ruta de fotos antigua");
});

console.log("\n" + ok + " ✓, " + mal + " ✗");
process.exit(mal ? 1 : 0);
