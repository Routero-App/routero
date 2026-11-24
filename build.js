#!/usr/bin/env node
/* =====================================================================
   build.js — Empaqueta la app para distribuirla.  Uso:  node build.js
   (Node puro, sin dependencias.)

   Genera dos cosas:
   1) dist/index.html  → UN solo archivo con todo en línea (CSS, JavaScript e
      íconos como data URI), sin service worker ni manifest. Sirve para abrirlo
      con doble clic, mandarlo por AirDrop/correo o guardarlo en Archivos.
   2) dist/sitio/      → la versión multiarchivo (index.html, css/, js/, sw.js,
      manifest.webmanifest, iconos/) lista para subir a un hosting
      (GitHub Pages, Netlify, Cloudflare Pages). Esta sí funciona sin internet
      (service worker) y se instala en la pantalla de inicio.

   No hay listas fijas de archivos: todo se guía por lo que diga index.html
   (y, para dist/sitio, por las carpetas css/, js/, iconos/). Si se agrega o
   renombra un .js/.css basta con ponerlo en index.html.
   ===================================================================== */
"use strict";
require("./herramientas/generar-plantillas.js");
var fs = require("fs");
var path = require("path");

var RAIZ = __dirname;
var DIST = path.join(RAIZ, "dist");
var LIMITE = 2 * 1024 * 1024;   // dist/index.html debe pesar menos de 2 MB. Era 1.5 MB cuando el piloto se abría como un solo archivo; el sitio y la app nativa cargan dist/sitio (archivos separados y en caché), así que este archivo único solo es la copia para abrir sin servidor.

var avisos = [];
function avisar(m) { avisos.push(m); console.warn("⚠ " + m); }

function leerTexto(rel) { return fs.readFileSync(path.join(RAIZ, rel), "utf8"); }
function existe(rel) { try { return fs.statSync(path.join(RAIZ, rel)).isFile(); } catch (e) { return false; } }

// ¿Es una ruta a un archivo local del proyecto? (no http, no data:, no //cdn…)
function esLocal(url) {
  return !!url && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);
}
// Quita ?v=123 y #algo de una ruta local y la normaliza
function limpiarRuta(url) { return decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\.\//, ""); }

// Lee un atributo de una etiqueta HTML (comillas dobles, simples o sin comillas)
function atributo(etiqueta, nombre) {
  var m = new RegExp("\\s" + nombre + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(etiqueta);
  return m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : null;
}

var TIPOS = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".webp": "image/webp", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf" };
function dataURI(rel) {
  var tipo = TIPOS[path.extname(rel).toLowerCase()] || "application/octet-stream";
  return "data:" + tipo + ";base64," + fs.readFileSync(path.join(RAIZ, rel)).toString("base64");
}

// "</script" o "<!--" dentro de un script cerrarían/confundirían la etiqueta: se escapan.
function seguroJS(js) { return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--"); }
function seguroCSS(css) { return css.replace(/<\/(style)/gi, "<\\/$1"); }

// url(...) locales dentro del CSS → data URI (rutas relativas al archivo .css)
function cssEnLinea(rel) {
  var dir = path.dirname(rel);
  return leerTexto(rel).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (todo, q, url) {
    if (!esLocal(url)) return todo;
    var archivo = path.join(dir, limpiarRuta(url)).replace(/\\/g, "/");
    if (!existe(archivo)) { avisar("CSS " + rel + " apunta a " + url + " que no existe"); return todo; }
    return 'url("' + dataURI(archivo) + '")';
  });
}

/* ---------------------------------------------------------------------
   1) dist/index.html (un solo archivo)
   --------------------------------------------------------------------- */
function construirUnArchivo(original) {
  var html = original;
  var css = 0, js = 0, iconos = 0;

  // <link ...>: hojas de estilo en línea, íconos como data URI, manifest fuera
  html = html.replace(/<link\b[^>]*>/gi, function (etq) {
    var rel = (atributo(etq, "rel") || "").toLowerCase();
    var href = atributo(etq, "href");
    if (rel === "manifest") return "";                              // no aplica a un archivo suelto
    if (!esLocal(href)) return etq;
    var ruta = limpiarRuta(href);
    if (!existe(ruta)) throw new Error("index.html enlaza " + href + " pero el archivo no existe");
    if (/\bstylesheet\b/.test(rel)) {
      css++;
      var media = atributo(etq, "media");
      return "<style" + (media ? ' media="' + media + '"' : "") + ">/* " + ruta + " */\n" + seguroCSS(cssEnLinea(ruta)) + "\n</style>";
    }
    iconos++;
    return etq.replace(href, dataURI(ruta));                          // icon, apple-touch-icon, etc.
  });

  // <img src> locales (si hubiera) → data URI
  html = html.replace(/<img\b[^>]*>/gi, function (etq) {
    var src = atributo(etq, "src");
    if (!esLocal(src)) return etq;
    var ruta = limpiarRuta(src);
    if (!existe(ruta)) { avisar("<img> apunta a " + src + " que no existe"); return etq; }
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
    if (!esLocal(src)) throw new Error("index.html carga un script externo (" + src + "): la app debe funcionar sin internet");
    var ruta = limpiarRuta(src);
    if (!existe(ruta)) throw new Error("index.html carga " + src + " pero el archivo no existe");
    js++;
    var pre = primero ? "<script>window.LP_SIN_SW = true; window.LP_SIN_FOTOS = true;</script>\n  " : "";
    primero = false;
    var fuente = leerTexto(ruta);
    if (!/^js\/vendor\//.test(ruta)) fuente = sinComentarios(fuente);
    return pre + "<script>/* " + ruta + " */\n" + seguroJS(fuente) + "\n</script>";
  });

  // Cabecera con versión y fecha (después del DOCTYPE para no activar el "modo quirks")
  var version = (/LP\.VERSION\s*=\s*["']([^"']+)["']/.exec(leerScriptsJuntos(original)) || [])[1] || "?";
  var fecha = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  var cabecera = "<!-- La Popular · Ventas — versión " + version + " — build " + fecha +
    " — archivo autónomo generado con `node build.js` desde index.html. NO editar aquí: editar los archivos fuente. -->\n";
  if (/^\s*<!DOCTYPE[^>]*>\s*/i.test(html)) html = html.replace(/^\s*(<!DOCTYPE[^>]*>)\s*/i, "$1\n" + cabecera);
  else html = "<!DOCTYPE html>\n" + cabecera + html;

  // Verificaciones: nada local ni remoto debe quedar como recurso
  var restos = [];
  // (se mira solo el marcado: el contenido de <script> y <style> ya en línea no cuenta)
  var marcado = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>").replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, "$1</style>");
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


// Quita los comentarios que ocupan líneas enteras (// y /* */) para que dist/index.html entre en el tope de 1.5 MB con los dos idiomas.
// Recorre el código de verdad (cadenas, plantillas y expresiones regulares no se tocan). Los comentarios al final de una línea de código se dejan.
function sinComentarios(js) {
  var out = "", i = 0, n = js.length, ult = "", ini = 0;   // ini: inicio de la línea actual en out
  function inicioLineaVacio() { var k = out.length - 1; while (k >= 0 && out[k] !== "\n" && /[ \t]/.test(out[k])) k--; return k < 0 || out[k] === "\n" ? k + 1 : -1; }
  while (i < n) {
    var c = js[i], d = js[i + 1];
    if (c === "/" && d === "/") {
      var f = js.indexOf("\n", i); if (f < 0) f = n;
      var k0 = inicioLineaVacio();
      if (k0 >= 0) { out = out.slice(0, k0); i = f + 1; continue; }
      out += js.slice(i, f); i = f; continue;
    }
    if (c === "/" && d === "*" && js[i + 2] !== "!") {
      var f2 = js.indexOf("*/", i + 2); if (f2 < 0) { out += js.slice(i); break; } f2 += 2;
      var k1 = inicioLineaVacio(), resto = /^[ \t]*(\r?\n|$)/.exec(js.slice(f2));
      if (k1 >= 0 && resto) { out = out.slice(0, k1); i = f2 + resto[0].length; continue; }
      out += js.slice(i, f2); i = f2; continue;
    }
    if (c === '"' || c === "'") { var j = i + 1; while (j < n && js[j] !== c) { if (js[j] === "\\") j++; j++; } out += js.slice(i, j + 1); i = j + 1; ult = "s"; continue; }
    if (c === "`") { var j2 = i + 1, prof = 0; while (j2 < n) { if (js[j2] === "\\") { j2 += 2; continue; } if (js[j2] === "`" && !prof) break; if (js[j2] === "$" && js[j2 + 1] === "{") { prof++; j2 += 2; continue; } if (js[j2] === "}" && prof) prof--; j2++; } out += js.slice(i, j2 + 1); i = j2 + 1; ult = "s"; continue; }
    if (c === "/" && (/[(,=:\[!&|?{};+\-*%<>~^]$/.test(ult) || ult === "" || /(^|[^\w$])(return|typeof|case|in|of|void|delete)$/.test(ult))) {
      var k = i + 1, cl = false;
      while (k < n && (js[k] !== "/" || cl) && js[k] !== "\n") { if (js[k] === "\\") k++; else if (js[k] === "[") cl = true; else if (js[k] === "]") cl = false; k++; }
      k++; while (/[a-z]/.test(js[k] || "")) k++;
      out += js.slice(i, k); i = k; ult = "r"; continue;
    }
    out += c; i++;
    if (/[\w$]/.test(c)) { var m = /[\w$]+$/.exec(out.slice(-12)); ult = m ? m[0] : c; }
    else if (!/\s/.test(c)) ult = c;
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
   2) dist/sitio/ (multiarchivo para hosting)
   --------------------------------------------------------------------- */
function borrar(dir) { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); }
function copiarArchivo(rel, destinoRaiz) {
  var dest = path.join(destinoRaiz, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, rel), dest);
}
function copiarCarpeta(rel, destinoRaiz) {
  var origen = path.join(RAIZ, rel);
  if (!fs.existsSync(origen)) return 0;
  var n = 0;
  fs.readdirSync(origen, { withFileTypes: true }).forEach(function (e) {
    var r = rel + "/" + e.name;
    if (e.isDirectory()) n += copiarCarpeta(r, destinoRaiz);
    else if (!/^\./.test(e.name)) { copiarArchivo(r, destinoRaiz); n++; }
  });
  return n;
}

function construirSitio(original) {
  var SITIO = path.join(DIST, "sitio");
  borrar(SITIO);
  fs.mkdirSync(SITIO, { recursive: true });
  var n = 0;
  ["index.html", "sw.js", "manifest.webmanifest"].forEach(function (f) { if (existe(f)) { copiarArchivo(f, SITIO); n++; } else avisar("Falta " + f); });
  ["css", "js", "iconos"].forEach(function (d) { n += copiarCarpeta(d, SITIO); });
  ["terminos", "privacidad", "cookies", "reembolsos"].forEach(function(k) { copiarArchivo("legal/" + k + ".html",SITIO); n++; });
  ["legal/eliminar-cuenta.html", "legal/eliminar-cuenta.js"].forEach(function (p) { copiarArchivo(p, SITIO); n++; });
  // Fotos de referencia de cada empresa: datos-empresas/<empresa>/fotos/* (solo las fotos; manifiestos y notas se quedan en el repo)
  // S-12: lo que se PUBLICA (ROUTERO_PUBLICO=1: Cloudflare Pages vía herramientas/build-pages.js app, y la app nativa vía
  // app-nativa/scripts/preparar-web.js) NO lleva datos-empresas/: las fotos del surtido de La Popular (y las de cualquier empresa real)
  // son confidenciales. Siguen en el repositorio y en la compilación local (node build.js sin la variable) para el modo local y las pruebas.
  var fotos = 0;
  var publico = process.env.ROUTERO_PUBLICO === "1";
  if (publico) console.log("  ROUTERO_PUBLICO=1: datos-empresas/ (fotos de empresas reales) no se copia a dist/sitio");
  else if (fs.existsSync(path.join(RAIZ, "datos-empresas"))) {
    fs.readdirSync(path.join(RAIZ, "datos-empresas"), { withFileTypes: true }).forEach(function (e) {
      if (e.isDirectory()) fotos += copiarCarpeta("datos-empresas/" + e.name + "/fotos", SITIO);
    });
  }
  n += fotos;
  if (fotos) console.log("  fotos de referencia copiadas a dist/sitio: " + fotos);
  fs.writeFileSync(path.join(SITIO, ".nojekyll"), "");   // GitHub Pages: servir tal cual

  // Todo lo que pide index.html debe estar en el sitio
  var pedidos = [];
  original.replace(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi, function (_, u) { if (esLocal(u)) pedidos.push(limpiarRuta(u)); });
  // …y lo que pide el manifest
  try {
    var man = JSON.parse(leerTexto("manifest.webmanifest"));
    (man.icons || []).forEach(function (i) { if (esLocal(i.src)) pedidos.push(limpiarRuta(i.src)); });
  } catch (e) { avisar("manifest.webmanifest no se pudo leer: " + e.message); }
  pedidos.forEach(function (p) { if (!fs.existsSync(path.join(SITIO, p))) avisar("dist/sitio no tiene " + p + " (lo pide index.html o el manifest)"); });

  // El service worker debe guardar TODOS los archivos que carga index.html (si no, sin internet falla)
  if (existe("sw.js")) {
    var sw = leerTexto("sw.js");
    var lista = (/ARCHIVOS\s*=\s*\[([\s\S]*?)\]/.exec(sw) || [])[1] || "";
    var enSW = {};
    lista.replace(/["']([^"']+)["']/g, function (_, f) { enSW[f.replace(/^\.\//, "")] = true; });
    pedidos.filter(function (p) { return /\.(js|css)$/.test(p); }).forEach(function (p) {
      if (!enSW[p]) avisar("sw.js no incluye " + p + " en ARCHIVOS: sin internet ese archivo no cargaría");
    });
    Object.keys(enSW).forEach(function (f) {
      if (f && f !== "" && !fs.existsSync(path.join(SITIO, f))) avisar("sw.js lista " + f + " pero no existe: la instalación sin internet fallaría");
    });
  }
  return n;
}

/* --------------------------------------------------------------------- */
function principal() {
  require("./herramientas/generar-legales.js")();
  if (process.env.ROUTERO_COMERCIAL === "1") require("./herramientas/verificar-lanzamiento.js").verificar();
  var original = leerTexto("index.html");
  fs.mkdirSync(DIST, { recursive: true });

  var r = construirUnArchivo(original);
  var destino = path.join(DIST, "index.html");
  fs.writeFileSync(destino, r.html);
  var bytes = fs.statSync(destino).size;
  console.log("dist/index.html listo: " + (bytes / 1024).toFixed(0) + " KB (" + r.js + " scripts, " + r.css + " hojas de estilo, " +
    r.iconos + " íconos en línea; versión " + r.version + ")");
  if (bytes >= LIMITE) avisar("dist/index.html pesa " + (bytes / 1048576).toFixed(2) + " MB: pasa del límite de 2 MB");

  var n = construirSitio(original);
  console.log("dist/sitio/ listo: " + n + " archivos (para subir a GitHub Pages / Netlify / Cloudflare Pages)");

  if (avisos.length) console.log("\n" + avisos.length + " aviso(s): revise arriba.");
  if (bytes >= LIMITE) process.exit(2);
}

try { principal(); } catch (e) { console.error("✗ build falló: " + e.message); process.exit(1); }

