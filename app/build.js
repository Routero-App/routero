#!/usr/bin/env node
/* =====================================================================
   build.js — Empaqueta la app para distribuirla.  Uso:  node build.js
   (Node puro. esbuild, que instala `npm ci`, minifica lo publicado; el generador de los documentos legales, que corre primero,
   también lo necesita: sin esbuild el build se detiene.)

   Genera dos cosas:
   1) dist/index.html  → UN solo archivo con todo en línea (CSS, JavaScript e
      íconos como data URI), sin service worker ni manifest. Sirve para abrirlo
      con doble clic, mandarlo por AirDrop/correo o guardarlo en Archivos.
   2) dist/sitio/      → la versión multiarchivo lista para subir a un hosting
      (Cloudflare Pages). Esta sí funciona sin internet (service worker) y se
      instala en la pantalla de inicio.

   Compiled output (Nov 2026 reorganization): dist/sitio does not ship the ~55 source files. Every run of consecutive
   <script src> tags in a page becomes ONE minified file and every run of stylesheets ONE minified CSS file, named after a hash
   of their content (index.html → js/cabecera.<hash>.js, js/splash.<hash>.js, js/app.<hash>.js, css/app.<hash>.css).
   Each source file is minified on its own with esbuild's transform API (no bundling, no top-level renaming: these are classic
   scripts sharing globals) and then concatenated in the original order. The code below still knows how to go on without esbuild
   (files concatenated with comments removed, and a warning), but a build no longer gets that far without it: the legal generator
   (herramientas/generar-legales.js, run by render-next.js) needs esbuild. sw.js gets its precache list (ARCHIVOS) from the files
   actually emitted and a VERSION suffix with the build hash, so devices update without bumping it by hand. No source maps.

   Client configuration: js/routero-config.js in the repository carries no URL or key. The build replaces
   it with the configuration generated from ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (herramientas/config-entorno.js); with
   ROUTERO_PUBLICO=1 (publishing build) both variables are required. Nothing outside app/ is read, and nothing
   from pruebas/ (the tests' invented company) enters a build. A real company's data never goes in this repository.

   Next.js (Nov 27 2026): the page is no longer a hand-written app/index.html. It is rendered by Next.js (src/pages/_document.tsx,
   script order in src/shell/scripts.ts) into out/ together with a copy of public/ (herramientas/render-next.js, run first here).
   Everything below reads the site from out/ exactly as it used to read it from app/: the compiled output is the same.

   No hay listas fijas de archivos: todo se guía por lo que diga la página (out/index.html).
   Si se agrega o renombra un .js/.css basta con ponerlo en src/shell/scripts.ts o en src/pages/_document.tsx.
   ===================================================================== */
"use strict";
var fs = require("fs");
var path = require("path");

var crypto = require("crypto");
var configEntorno = require("./herramientas/config-entorno.js");

var RAIZ = __dirname;
var FUENTE = path.join(RAIZ, "out"); // the site rendered by Next.js (index.html + copy of public/): what gets compiled
var DIST = path.join(RAIZ, "dist");
var PUBLICO = process.env.ROUTERO_PUBLICO === "1"; // publishing build (Cloudflare Pages, native app)
var CONFIG = null; // Routero login config from the environment (null = login off)
var LIMITE = 2 * 1024 * 1024; // dist/index.html debe pesar menos de 2 MB. Era 1.5 MB cuando el piloto se abría como un solo archivo; el sitio y la app nativa cargan dist/sitio (archivos separados y en caché), así que este archivo único solo es la copia para abrir sin servidor.

var avisos = [];
function avisar(m) {
  avisos.push(m);
  console.warn("⚠ " + m);
}

function leerTexto(rel) {
  return fs.readFileSync(path.join(FUENTE, rel), "utf8");
}
function existe(rel) {
  try {
    return fs.statSync(path.join(FUENTE, rel)).isFile();
  } catch (e) {
    return false;
  }
}

// ¿Es una ruta a un archivo local del proyecto? (no http, no data:, no //cdn…)
function esLocal(url) {
  return !!url && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);
}
// Quita ?v=123 y #algo de una ruta local y la normaliza
function limpiarRuta(url) {
  return decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\.\//, "");
}

// Lee un atributo de una etiqueta HTML (comillas dobles, simples o sin comillas)
function atributo(etiqueta, nombre) {
  var m = new RegExp("\\s" + nombre + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(etiqueta);
  return m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : null;
}

var TIPOS = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
function dataURI(rel) {
  var tipo = TIPOS[path.extname(rel).toLowerCase()] || "application/octet-stream";
  return "data:" + tipo + ";base64," + fs.readFileSync(path.join(FUENTE, rel)).toString("base64");
}

/* Minification: esbuild transform per file (classic scripts: no format, so top-level names stay global), else a plain fallback. */
var ESBUILD = (function () {
  try {
    return require("esbuild");
  } catch (e) {
    return null;
  }
})();
// Syntax level of the output (SPEC: ES2019): newer syntax in the sources (||= in the vendored supabase.js) is
// lowered, so one old browser cannot break the whole bundle (separate files used to fail one at a time). CSS: same browser era.
var OBJETIVO = "es2019",
  OBJETIVO_CSS = ["chrome80", "edge80", "firefox78", "safari13"];
var avisoEsbuild = false;
function sinEsbuild() {
  if (!avisoEsbuild)
    avisar("esbuild no está instalado (cd app && npm ci): los archivos se juntan sin minificar (solo sin comentarios)");
  avisoEsbuild = true;
}
function minJS(codigo, nombre) {
  if (!ESBUILD) {
    sinEsbuild();
    return /^js\/vendor\//.test(nombre || "") ? codigo : sinComentarios(codigo);
  }
  return ESBUILD.transformSync(codigo, {
    loader: "js",
    minify: true,
    target: OBJETIVO,
    legalComments: "inline",
    sourcefile: nombre,
  }).code;
}
function minCSS(codigo, nombre) {
  if (!ESBUILD) {
    sinEsbuild();
    return codigo;
  }
  return ESBUILD.transformSync(codigo, { loader: "css", minify: true, target: OBJETIVO_CSS, sourcefile: nombre }).code;
}
// HTML: only safe changes (comments and indentation; pages with <pre>/<textarea> are left as they are).
function minHTML(html) {
  if (/<(pre|textarea)\b/i.test(html)) return html;
  return html
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, "")
    .replace(/^[ \t]+/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n");
}
function hash(texto) {
  return crypto.createHash("sha256").update(texto).digest("hex").slice(0, 10);
}

/* Source of a script: the configuration file is replaced by the generated configuration. */
function fuenteJS(ruta) {
  if (ruta === "js/routero-config.js") return configEntorno.textoConfigRoutero(CONFIG, RAIZ);
  return leerTexto(ruta);
}

// "</script" o "<!--" dentro de un script cerrarían/confundirían la etiqueta: se escapan.
function seguroJS(js) {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}
function seguroCSS(css) {
  return css.replace(/<\/(style)/gi, "<\\/$1");
}

// url(...) locales dentro del CSS → data URI (rutas relativas al archivo .css)
function cssEnLinea(rel) {
  var dir = path.dirname(rel);
  return leerTexto(rel).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (todo, q, url) {
    if (!esLocal(url)) return todo;
    var archivo = path.join(dir, limpiarRuta(url)).replace(/\\/g, "/");
    if (!existe(archivo)) {
      avisar("CSS " + rel + " apunta a " + url + " que no existe");
      return todo;
    }
    return 'url("' + dataURI(archivo) + '")';
  });
}

/* ---------------------------------------------------------------------
   1) dist/index.html (un solo archivo)
   --------------------------------------------------------------------- */
function construirUnArchivo(original) {
  var html = original;
  var css = 0,
    js = 0,
    iconos = 0;

  // <link ...>: hojas de estilo en línea, íconos como data URI, manifest fuera
  html = html.replace(/<link\b[^>]*>/gi, function (etq) {
    var rel = (atributo(etq, "rel") || "").toLowerCase();
    var href = atributo(etq, "href");
    if (rel === "manifest") return ""; // no aplica a un archivo suelto
    if (!esLocal(href)) return etq;
    var ruta = limpiarRuta(href);
    if (!existe(ruta)) throw new Error("index.html enlaza " + href + " pero el archivo no existe");
    if (/\bstylesheet\b/.test(rel)) {
      css++;
      var media = atributo(etq, "media");
      return (
        "<style" +
        (media ? ' media="' + media + '"' : "") +
        ">/* " +
        ruta +
        " */\n" +
        seguroCSS(minCSS(cssEnLinea(ruta), ruta)) +
        "\n</style>"
      );
    }
    iconos++;
    return etq.replace(href, dataURI(ruta)); // icon, apple-touch-icon, etc.
  });

  // <img src> locales (si hubiera) → data URI
  html = html.replace(/<img\b[^>]*>/gi, function (etq) {
    var src = atributo(etq, "src");
    if (!esLocal(src)) return etq;
    var ruta = limpiarRuta(src);
    if (!existe(ruta)) {
      avisar("<img> apunta a " + src + " que no existe");
      return etq;
    }
    return etq.replace(src, dataURI(ruta));
  });

  // <script src="..."></script> locales en línea, en el mismo orden.
  // Antes del primero se pone window.LP_SIN_SW = true: 99-arranque.js no registra
  // el service worker (en un archivo suelto no aplica). También LP_SIN_FOTOS = true: las fotos de
  // referencia de datos-empresas/*/fotos/ no viajan en el archivo único (se ve el marcador neutro).
  var primero = true;
  html = html.replace(/<script\b([^>]*)>\s*<\/script>/gi, function (etq, attrs) {
    var src = atributo(etq, "src");
    if (!src) return etq;
    if (!esLocal(src))
      throw new Error("index.html carga un script externo (" + src + "): la app debe funcionar sin internet");
    var ruta = limpiarRuta(src);
    if (!existe(ruta)) throw new Error("index.html carga " + src + " pero el archivo no existe");
    js++;
    var pre = primero ? "<script>window.LP_SIN_SW = true; window.LP_SIN_FOTOS = true;</script>\n  " : "";
    primero = false;
    var fuente = minJS(fuenteJS(ruta), ruta);
    return pre + "<script>/* " + ruta + " */\n" + seguroJS(fuente) + "\n</script>";
  });

  // Cabecera con versión y fecha (después del DOCTYPE para no activar el "modo quirks")
  var version = (/LP\.VERSION\s*=\s*["']([^"']+)["']/.exec(leerScriptsJuntos(original)) || [])[1] || "?";
  var fecha = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  var cabecera =
    "<!-- La Popular · Ventas — versión " +
    version +
    " — build " +
    fecha +
    " — archivo autónomo generado con `node build.js` desde index.html. NO editar aquí: editar los archivos fuente. -->\n";
  if (/^\s*<!DOCTYPE[^>]*>\s*/i.test(html)) html = html.replace(/^\s*(<!DOCTYPE[^>]*>)\s*/i, "$1\n" + cabecera);
  else html = "<!DOCTYPE html>\n" + cabecera + html;

  // Verificaciones: nada local ni remoto debe quedar como recurso
  var restos = [];
  // (se mira solo el marcado: el contenido de <script> y <style> ya en línea no cuenta)
  var marcado = html
    .replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>")
    .replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, "$1</style>");
  marcado.replace(/<(?:script|link|img|iframe|source|audio|video)\b[^>]*>/gi, function (etq) {
    ["src", "href"].forEach(function (a) {
      var v = atributo(etq, a);
      if (v && !/^data:/i.test(v)) restos.push(etq.slice(0, 120));
    });
    return etq;
  });
  if (restos.length) throw new Error("Quedaron referencias a archivos en dist/index.html:\n  " + restos.join("\n  "));

  return { html: html, css: css, js: js, iconos: iconos, version: version };
}

// Quita los comentarios que ocupan líneas enteras (// y /* */). Fallback when esbuild is not installed (and kept for dist/index.html size).
// Recorre el código de verdad (cadenas, plantillas y expresiones regulares no se tocan). Los comentarios al final de una línea de código se dejan.
function sinComentarios(js) {
  var out = "",
    i = 0,
    n = js.length,
    ult = "",
    ini = 0; // ini: inicio de la línea actual en out
  function inicioLineaVacio() {
    var k = out.length - 1;
    while (k >= 0 && out[k] !== "\n" && /[ \t]/.test(out[k])) k--;
    return k < 0 || out[k] === "\n" ? k + 1 : -1;
  }
  while (i < n) {
    var c = js[i],
      d = js[i + 1];
    if (c === "/" && d === "/") {
      var f = js.indexOf("\n", i);
      if (f < 0) f = n;
      var k0 = inicioLineaVacio();
      if (k0 >= 0) {
        out = out.slice(0, k0);
        i = f + 1;
        continue;
      }
      out += js.slice(i, f);
      i = f;
      continue;
    }
    if (c === "/" && d === "*" && js[i + 2] !== "!") {
      var f2 = js.indexOf("*/", i + 2);
      if (f2 < 0) {
        out += js.slice(i);
        break;
      }
      f2 += 2;
      var k1 = inicioLineaVacio(),
        resto = /^[ \t]*(\r?\n|$)/.exec(js.slice(f2));
      if (k1 >= 0 && resto) {
        out = out.slice(0, k1);
        i = f2 + resto[0].length;
        continue;
      }
      out += js.slice(i, f2);
      i = f2;
      continue;
    }
    if (c === '"' || c === "'") {
      var j = i + 1;
      while (j < n && js[j] !== c) {
        if (js[j] === "\\") j++;
        j++;
      }
      out += js.slice(i, j + 1);
      i = j + 1;
      ult = "s";
      continue;
    }
    if (c === "`") {
      var j2 = i + 1,
        prof = 0;
      while (j2 < n) {
        if (js[j2] === "\\") {
          j2 += 2;
          continue;
        }
        if (js[j2] === "`" && !prof) break;
        if (js[j2] === "$" && js[j2 + 1] === "{") {
          prof++;
          j2 += 2;
          continue;
        }
        if (js[j2] === "}" && prof) prof--;
        j2++;
      }
      out += js.slice(i, j2 + 1);
      i = j2 + 1;
      ult = "s";
      continue;
    }
    if (
      c === "/" &&
      (/[(,=:\[!&|?{};+\-*%<>~^]$/.test(ult) ||
        ult === "" ||
        /(^|[^\w$])(return|typeof|case|in|of|void|delete)$/.test(ult))
    ) {
      var k = i + 1,
        cl = false;
      while (k < n && (js[k] !== "/" || cl) && js[k] !== "\n") {
        if (js[k] === "\\") k++;
        else if (js[k] === "[") cl = true;
        else if (js[k] === "]") cl = false;
        k++;
      }
      k++;
      while (/[a-z]/.test(js[k] || "")) k++;
      out += js.slice(i, k);
      i = k;
      ult = "r";
      continue;
    }
    out += c;
    i++;
    if (/[\w$]/.test(c)) {
      var m = /[\w$]+$/.exec(out.slice(-12));
      ult = m ? m[0] : c;
    } else if (!/\s/.test(c)) ult = c;
  }
  return out.replace(/\n{3,}/g, "\n\n");
}

function leerScriptsJuntos(html) {
  var t = "";
  html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi, function (_, src) {
    if (esLocal(src) && existe(limpiarRuta(src))) t += leerTexto(limpiarRuta(src)) + "\n";
  });
  return t;
}

/* ---------------------------------------------------------------------
   2) dist/sitio/ (multiarchivo para hosting, compilado)
   --------------------------------------------------------------------- */
function borrar(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

var PREFIJO_NUM = /^\d+-/;
// Name of a bundle: a group of one file keeps its own name without the order prefix (18-accesibilidad.js → accesibilidad);
// a group of several in <head> is "cabecera" (index.html: preferencias + accesibilidad); any other group of several takes the
// page's group name (index.html → app).
function nombreGrupo(rutas, nombrePagina, ext, enCabecera) {
  if (rutas.length === 1) return path.posix.basename(rutas[0], ext).replace(PREFIJO_NUM, "");
  return enCabecera ? "cabecera" : nombrePagina;
}

/* Rewrites one page: each run of consecutive <script src> becomes one minified, hashed file in js/; each run of consecutive
   stylesheets one in css/. Returns { html, archivos: { rutaSitio: contenido }, grupos: [{ archivo, fuentes }] }. */
function compilarPagina(relPagina, html, nombrePagina) {
  var dirPagina = path.posix.dirname(relPagina);
  var archivos = {},
    grupos = [];
  function resolver(url) {
    return path.posix.normalize(path.posix.join(dirPagina, limpiarRuta(url)));
  }
  function referencia(rutaSitio) {
    return path.posix.relative(dirPagina === "." ? "" : dirPagina, rutaSitio);
  }

  var finCabecera = html.search(/<\/head>/i);
  html = html.replace(
    /(?:<script\b[^>]*\bsrc\s*=\s*["'][^"']+["'][^>]*>\s*<\/script>[ \t]*(?:\r?\n[ \t]*)?)+/gi,
    function (bloque, posicion) {
      var rutas = [],
        enCabecera = finCabecera >= 0 && posicion < finCabecera;
      bloque.replace(/<script\b[^>]*>/gi, function (etq) {
        var src = atributo(etq, "src");
        if (!esLocal(src)) throw new Error(relPagina + " carga un script externo (" + src + ")");
        if (atributo(etq, "type") || /\s(async|defer)\b/i.test(etq))
          throw new Error(relPagina + ": " + etq + " tiene type/async/defer: no se sabe juntar sin cambiar el orden");
        var ruta = resolver(src);
        if (!existe(ruta)) throw new Error(relPagina + " carga " + src + " pero el archivo no existe");
        rutas.push(ruta);
        return etq;
      });
      var partes = rutas.map(function (ruta) {
        var fuente = fuenteJS(ruta);
        // A "use strict" directive at the top of a file would make every later file of the bundle strict: refuse to join it.
        // (A comment is matched without backtracking: with [\s\S]*? this test never ended on a file with many comments.)
        if (rutas.length > 1 && /^(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*\n)*(["'])use strict\1/.test(fuente))
          throw new Error(
            ruta +
              ' empieza con "use strict" fuera de una función: no se puede juntar con otros scripts sin cambiar su comportamiento'
          );
        return minJS(fuente, ruta).replace(/\s+$/, "");
      });
      var codigo = partes.join("\n;\n") + "\n"; // ";" between files: a file without a final semicolon cannot glue onto the next one
      var destino = "js/" + nombreGrupo(rutas, nombrePagina, ".js", enCabecera) + "." + hash(codigo) + ".js";
      archivos[destino] = codigo;
      grupos.push({ archivo: destino, fuentes: rutas });
      var fin = /\r?\n[ \t]*$/.test(bloque) ? "\n" : "";
      return '<script src="' + referencia(destino) + '"></script>' + fin;
    }
  );

  html = html.replace(/(?:<link\b[^>]*>[ \t]*(?:\r?\n[ \t]*)?)+/gi, function (bloque) {
    // Split a run of <link> tags into runs of stylesheets (other <link> tags stay as they are, in place).
    var salida = "",
      grupo = [];
    function cerrar() {
      if (!grupo.length) return;
      var rutas = grupo;
      grupo = [];
      var codigo =
        rutas
          .map(function (ruta) {
            if (path.posix.dirname(ruta) !== "css")
              throw new Error(relPagina + ": la hoja " + ruta + " no está en css/ (sus url() relativos cambiarían)");
            return minCSS(leerTexto(ruta), ruta).replace(/\s+$/, "");
          })
          .join("\n") + "\n";
      var destino = "css/" + nombreGrupo(rutas, nombrePagina, ".css") + "." + hash(codigo) + ".css";
      archivos[destino] = codigo;
      grupos.push({ archivo: destino, fuentes: rutas });
      salida += '<link rel="stylesheet" href="' + referencia(destino) + '">\n';
    }
    bloque.replace(/<link\b[^>]*>/gi, function (etq) {
      var rel = (atributo(etq, "rel") || "").toLowerCase(),
        href = atributo(etq, "href");
      if (/\bstylesheet\b/.test(rel) && esLocal(href)) {
        if (atributo(etq, "media")) throw new Error(relPagina + ": " + etq + " tiene media=: no se sabe juntar");
        var ruta = resolver(href);
        if (!existe(ruta)) throw new Error(relPagina + " enlaza " + href + " pero el archivo no existe");
        grupo.push(ruta);
      } else {
        cerrar();
        salida += etq + "\n";
      }
      return etq;
    });
    cerrar();
    return salida;
  });
  return { html: html, archivos: archivos, grupos: grupos };
}

function listarCarpeta(raiz, rel, salida) {
  fs.readdirSync(path.join(raiz, rel), { withFileTypes: true }).forEach(function (e) {
    var r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) listarCarpeta(raiz, r, salida);
    else salida.push(r);
  });
  return salida;
}

// Local references (src/href) of an HTML page, as site paths.
function referenciasHTML(relPagina, html) {
  var dir = path.posix.dirname(relPagina),
    r = [];
  html.replace(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi, function (_, u) {
    if (esLocal(u)) r.push(path.posix.normalize(path.posix.join(dir, limpiarRuta(u))));
    return _;
  });
  return r;
}

// Local url(...) references of a compiled stylesheet (fonts, images), as site paths (relative to the .css file's folder).
function referenciasCSS(relHoja, css) {
  var dir = path.posix.dirname(relHoja),
    r = [];
  css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (todo, q, u) {
    if (esLocal(u)) r.push(path.posix.normalize(path.posix.join(dir, limpiarRuta(u))));
    return todo;
  });
  return r;
}

function construirSitio(original) {
  var SITIO = path.join(DIST, "sitio");
  borrar(SITIO);
  fs.mkdirSync(SITIO, { recursive: true });
  var salida = {}; // site path → content (string or Buffer)
  var grupos = [];
  function poner(rel, contenido) {
    if (salida[rel] !== undefined && String(salida[rel]) !== String(contenido))
      throw new Error("dos contenidos distintos para " + rel);
    salida[rel] = contenido;
  }
  function pagina(rel, html, nombre) {
    var r = compilarPagina(rel, html, nombre);
    Object.keys(r.archivos).forEach(function (k) {
      poner(k, r.archivos[k]);
    });
    grupos = grupos.concat(r.grupos);
    poner(
      rel,
      minHTML(
        r.html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, function (_, a, css, b) {
          return a + minCSS(css, rel).replace(/\s+$/, "") + b;
        })
      )
    );
  }

  pagina("index.html", original, "app");
  ["terminos", "privacidad", "cookies", "reembolsos"].forEach(function (k) {
    pagina("legal/" + k + ".html", leerTexto("legal/" + k + ".html"), k);
  });
  pagina("legal/eliminar-cuenta.html", leerTexto("legal/eliminar-cuenta.html"), "eliminar-cuenta");
  poner("manifest.webmanifest", leerTexto("manifest.webmanifest"));
  poner("robots.txt", leerTexto("robots.txt")); // the app is not indexed: only the sales site is
  listarCarpeta(FUENTE, "iconos", []).forEach(function (f) {
    if (!/^\./.test(path.basename(f))) poner(f, fs.readFileSync(path.join(FUENTE, f)));
  });
  if (fs.existsSync(path.join(FUENTE, "fonts"))) {
    listarCarpeta(FUENTE, "fonts", []).forEach(function (f) {
      if (!/^\./.test(path.basename(f))) poner(f, fs.readFileSync(path.join(FUENTE, f)));
    });
  }
  // The vendored supabase-js now travels inside the bundle; its license text still ships next to it.
  if (existe("js/vendor/SUPABASE-LICENSE.txt"))
    poner("js/vendor/SUPABASE-LICENSE.txt", leerTexto("js/vendor/SUPABASE-LICENSE.txt"));
  poner(".nojekyll", ""); // GitHub Pages: servir tal cual

  // Everything a page or the manifest asks for must exist in the site
  var paginas = Object.keys(salida).filter(function (f) {
    return /\.html$/.test(f);
  });
  var pedidos = {};
  paginas.forEach(function (p) {
    referenciasHTML(p, String(salida[p])).forEach(function (r) {
      pedidos[r] = true;
    });
  });
  try {
    var man = JSON.parse(leerTexto("manifest.webmanifest"));
    (man.icons || []).forEach(function (i) {
      if (esLocal(i.src)) pedidos[limpiarRuta(i.src)] = true;
    });
  } catch (e) {
    avisar("manifest.webmanifest no se pudo leer: " + e.message);
  }
  // ...and so must what the compiled stylesheets ask for with url() (the self-hosted fonts)
  var deHojas = [];
  Object.keys(salida)
    .filter(function (f) {
      return /^css\/.*\.css$/.test(f);
    })
    .forEach(function (f) {
      referenciasCSS(f, String(salida[f])).forEach(function (r) {
        pedidos[r] = true;
        deHojas.push(r);
      });
    });
  Object.keys(pedidos).forEach(function (p) {
    if (salida[p] === undefined) throw new Error("dist/sitio no tendría " + p + " (lo pide una página o el manifest)");
  });

  // Only hashed, compiled files in js/ and css/ (plus the vendor license): no individual source file is left behind
  var C = require("./herramientas/cabeceras.js");
  Object.keys(salida).forEach(function (f) {
    if (!/^(js|css)\//.test(f) || f === "js/vendor/SUPABASE-LICENSE.txt") return;
    if (!/^(js|css)\/[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$/.test(f))
      throw new Error("archivo sin compilar en dist/sitio: " + f);
    if (
      !C.PREFIJOS_HASH.some(function (p) {
        return ("/" + f).indexOf(p) === 0;
      })
    )
      throw new Error(f + " no tiene regla de caché en herramientas/cabeceras.js (PREFIJOS_HASH)");
  });

  // Service worker: precache = start URL + pages + everything they and the manifest ask for; VERSION + build hash
  var huella = crypto.createHash("sha256");
  Object.keys(salida)
    .sort()
    .forEach(function (f) {
      huella.update(f + "\0");
      huella.update(salida[f]);
      huella.update("\0");
    });
  var hashBuild = huella.digest("hex").slice(0, 12);
  // (the legal/eliminar-cuenta.html page is precached but not its own bundle: it duplicates supabase-js and the page needs the
  //  network anyway to sign in, so precaching it would only add ~230 KB to every first visit)
  var deIndex = referenciasHTML("index.html", String(salida["index.html"]));
  try {
    (JSON.parse(leerTexto("manifest.webmanifest")).icons || []).forEach(function (i) {
      if (esLocal(i.src)) deIndex.push(limpiarRuta(i.src));
    });
  } catch (e) {
    /* avisado arriba */
  }
  var precarga = ["./", "index.html"].concat(
    deIndex
      .concat(deHojas, paginas, ["manifest.webmanifest"])
      .filter(function (f, i, a) {
        return f !== "index.html" && a.indexOf(f) === i;
      })
      .sort()
  );
  var sw = leerTexto("sw.js");
  if (!/var ARCHIVOS = \[[\s\S]*?\];/.test(sw) || !/\nself\.addEventListener\(/.test(sw))
    throw new Error("sw.js: no se encontró ARCHIVOS o el primer addEventListener");
  sw = sw
    .replace(/var ARCHIVOS = \[[\s\S]*?\];/, function () {
      return "var ARCHIVOS = " + JSON.stringify(precarga) + ";";
    })
    .replace(/\nself\.addEventListener\(/, function (m) {
      return (
        '\nVERSION += "-build-' + hashBuild + '";   // generated by build.js from the emitted files\n' + m.slice(1)
      );
    });
  poner("sw.js", minJS(sw, "sw.js"));

  Object.keys(salida).forEach(function (f) {
    var dest = path.join(SITIO, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, salida[f]);
  });
  // Composition of the bundles, for tools and tests (outside the published folder)
  fs.writeFileSync(
    path.join(DIST, "sitio-grupos.json"),
    JSON.stringify({ build: hashBuild, grupos: grupos, precarga: precarga }, null, 2) + "\n"
  );
  return { n: Object.keys(salida).length, grupos: grupos, hashBuild: hashBuild };
}

/* Publishing: the seed that goes into the app must be the neutral one (no catalog, no prices, no customers, no company data). */
function verificarSemillaNeutra() {
  var vm = require("vm"),
    ctx = { window: {} };
  vm.runInNewContext(leerTexto("js/00-datos-semilla.js"), ctx);
  var s = ctx.window.LP && ctx.window.LP.semilla,
    mal = [];
  if (!s) mal.push("no define LP.semilla");
  else {
    if ((s.productos || []).length) mal.push((s.productos || []).length + " productos");
    var clientes = (s.clientes || []).filter(function (c) {
      return c.id !== "CL-0000";
    });
    if (clientes.length) mal.push(clientes.length + " clientes");
    var e = (s.config || {}).empresa || {};
    if (e.telefono || e.email || e.avisoLegal) mal.push("datos de la empresa");
  }
  if (
    /La Popular Distribuidora|Distribuidora La Popular|thepopulardistributor|267 ?304|phillybevtax|Unregistered Wholesale/i.test(
      leerTexto("js/00-datos-semilla.js")
    )
  )
    mal.push("textos de La Popular");
  if (mal.length)
    throw new Error(
      "js/00-datos-semilla.js no es la semilla neutra (" +
        mal.join(", ") +
        "): los datos reales de una empresa no van en el repositorio ni se publican"
    );
}

/* --------------------------------------------------------------------- */
function principal() {
  require("./herramientas/render-next.js").render(); // public/ generated sources + `next build` → out/
  console.log("  Next.js: out/index.html rendered");
  if (process.env.ROUTERO_COMERCIAL === "1") require("./herramientas/verificar-lanzamiento.js").verificar();
  CONFIG = configEntorno.configRoutero({ publicar: PUBLICO });
  if (PUBLICO) verificarSemillaNeutra();
  console.log(
    CONFIG
      ? "  Routero login: " + CONFIG.url
      : "  Routero login off (ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY not set)"
  );
  var original = leerTexto("index.html"); // out/index.html, rendered by Next.js
  fs.mkdirSync(DIST, { recursive: true });

  var r = construirUnArchivo(original);
  var destino = path.join(DIST, "index.html");
  fs.writeFileSync(destino, r.html);
  var bytes = fs.statSync(destino).size;
  console.log(
    "dist/index.html listo: " +
      (bytes / 1024).toFixed(0) +
      " KB (" +
      r.js +
      " scripts, " +
      r.css +
      " hojas de estilo, " +
      r.iconos +
      " íconos en línea; versión " +
      r.version +
      ")"
  );
  if (bytes >= LIMITE) avisar("dist/index.html pesa " + (bytes / 1048576).toFixed(2) + " MB: pasa del límite de 2 MB");

  var s = construirSitio(original);
  console.log(
    "dist/sitio/ listo: " +
      s.n +
      " archivos, build " +
      s.hashBuild +
      (ESBUILD ? " (minificado con esbuild)" : " (SIN minificar: falta esbuild)") +
      ": " +
      s.grupos
        .map(function (g) {
          return g.archivo + " ← " + g.fuentes.length;
        })
        .join(", ")
  );

  if (avisos.length) console.log("\n" + avisos.length + " aviso(s): revise arriba.");
  if (bytes >= LIMITE) process.exit(2);
}

try {
  principal();
} catch (e) {
  console.error("✗ build falló: " + e.message);
  process.exit(1);
}
