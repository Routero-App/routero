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
   (herramientas/generate-legal.js, run by render-next.js) needs esbuild. sw.js gets its precache list (ARCHIVOS) from the files
   actually emitted and a VERSION suffix with the build hash, so devices update without bumping it by hand. No source maps.

   Client configuration: js/routero-config.js in the repository carries no URL or key. The build replaces
   it with the configuration generated from ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (herramientas/env-config.js); with
   ROUTERO_PUBLICO=1 (publishing build) both variables are required. Nothing outside app/ is read, and nothing
   from tests/ (the tests' invented company) enters a build. A real company's data never goes in this repository.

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
var configEntorno = require("./herramientas/env-config.js");

var ROOT = __dirname;
var FONT = path.join(ROOT, "out"); // the site rendered by Next.js (index.html + copy of public/): what gets compiled
var DIST = path.join(ROOT, "dist");
var PUBLIC = process.env.ROUTERO_PUBLICO === "1"; // publishing build (Cloudflare Pages, native app)
var CONFIG = null; // Routero login config from the environment (null = login off)
var LIMITE = 2 * 1024 * 1024; // dist/index.html must stay under 2 MB. It was 1.5 MB when the pilot opened as a single file; the site and the native app load dist/sitio (separate, cached files), so this single file is only the copy for opening without a server.

var notices = [];
function notify(m) {
  notices.push(m);
  console.warn("⚠ " + m);
}

function readText(rel) {
  return fs.readFileSync(path.join(FONT, rel), "utf8");
}
function existe(rel) {
  try {
    return fs.statSync(path.join(FONT, rel)).isFile();
  } catch (e) {
    return false;
  }
}

// Is it a path to a local project file? (not http, not data:, not //cdn…)
function esLocal(url) {
  return !!url && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);
}
// Strips ?v=123 and #something from a local path and normalizes it
function cleanPath(url) {
  return decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\.\//, "");
}

// Reads an attribute of an HTML tag (double quotes, single quotes or no quotes)
function attribute(label, name) {
  var m = new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(label);
  return m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : null;
}

var TYPES = {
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
  var type = TYPES[path.extname(rel).toLowerCase()] || "application/octet-stream";
  return "data:" + type + ";base64," + fs.readFileSync(path.join(FONT, rel)).toString("base64");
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
var esbuildNotice = false;
function withoutEsbuild() {
  if (!esbuildNotice)
    notify("esbuild no está instalado (cd app && npm ci): los archivos se juntan sin minificar (solo sin comentarios)");
  esbuildNotice = true;
}
function minJS(code, name) {
  if (!ESBUILD) {
    withoutEsbuild();
    return /^js\/vendor\//.test(name || "") ? code : withoutComments(code);
  }
  return ESBUILD.transformSync(code, {
    loader: "js",
    minify: true,
    target: OBJETIVO,
    legalComments: "inline",
    sourcefile: name,
  }).code;
}
function minCSS(code, name) {
  if (!ESBUILD) {
    withoutEsbuild();
    return code;
  }
  return ESBUILD.transformSync(code, { loader: "css", minify: true, target: OBJETIVO_CSS, sourcefile: name }).code;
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
function hash(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 10);
}

/* Source of a script: the configuration file is replaced by the generated configuration. */
function fuenteJS(route) {
  if (route === "js/routero-config.js") return configEntorno.textoConfigRoutero(CONFIG, ROOT);
  return readText(route);
}

// "</script" or "<!--" inside a script would close/confuse the tag: they are escaped.
function seguroJS(js) {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}
function seguroCSS(css) {
  return css.replace(/<\/(style)/gi, "<\\/$1");
}

// Local url(...) inside the CSS → data URI (paths relative to the .css file)
function inlineCss(rel) {
  var dir = path.dirname(rel);
  return readText(rel).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (all, q, url) {
    if (!esLocal(url)) return all;
    var file = path.join(dir, cleanPath(url)).replace(/\\/g, "/");
    if (!existe(file)) {
      notify("CSS " + rel + " apunta a " + url + " que no existe");
      return all;
    }
    return 'url("' + dataURI(file) + '")';
  });
}

/* ---------------------------------------------------------------------
   1) dist/index.html (a single file)
   --------------------------------------------------------------------- */
function buildSingleFile(original) {
  var html = original;
  var css = 0,
    js = 0,
    icons = 0;

  // <link ...>: stylesheets inlined, icons as data URI, manifest left out
  html = html.replace(/<link\b[^>]*>/gi, function (label) {
    var rel = (attribute(label, "rel") || "").toLowerCase();
    var href = attribute(label, "href");
    if (rel === "manifest") return ""; // no aplica a un archivo suelto
    if (!esLocal(href)) return label;
    var route = cleanPath(href);
    if (!existe(route)) throw new Error("index.html enlaza " + href + " but the file does not exist");
    if (/\bstylesheet\b/.test(rel)) {
      css++;
      var half = attribute(label, "media");
      return (
        "<style" +
        (half ? ' media="' + half + '"' : "") +
        ">/* " +
        route +
        " */\n" +
        seguroCSS(minCSS(inlineCss(route), route)) +
        "\n</style>"
      );
    }
    icons++;
    return label.replace(href, dataURI(route)); // icon, apple-touch-icon, etc.
  });

  // Local <img src> (if any) → data URI
  html = html.replace(/<img\b[^>]*>/gi, function (label) {
    var src = attribute(label, "src");
    if (!esLocal(src)) return label;
    var route = cleanPath(src);
    if (!existe(route)) {
      notify("<img> apunta a " + src + " que no existe");
      return label;
    }
    return label.replace(src, dataURI(route));
  });

  // Local <script src="..."></script> inlined, in the same order.
  // Before the first one, window.LP_SIN_SW = true is set: 99-boot.js does not register
  // the service worker (it does not apply to a loose file). Also LP_SIN_FOTOS = true: the reference
  // photos of datos-empresas/*/fotos/ do not travel in the single file (the neutral placeholder shows).
  var first = true;
  html = html.replace(/<script\b([^>]*)>\s*<\/script>/gi, function (label, attrs) {
    var src = attribute(label, "src");
    if (!src) return label;
    if (!esLocal(src))
      throw new Error("index.html loads an external script (" + src + "): the app must work without internet");
    var route = cleanPath(src);
    if (!existe(route)) throw new Error("index.html carga " + src + " but the file does not exist");
    js++;
    var pre = first ? "<script>window.LP_SIN_SW = true; window.LP_SIN_FOTOS = true;</script>\n  " : "";
    first = false;
    var font = minJS(fuenteJS(route), route);
    return pre + "<script>/* " + route + " */\n" + seguroJS(font) + "\n</script>";
  });

  // Header with version and date (after the DOCTYPE so it does not trigger "quirks mode")
  var version = (/LP\.VERSION\s*=\s*["']([^"']+)["']/.exec(readBundledScripts(original)) || [])[1] || "?";
  var date = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  var header =
    "<!-- La Popular · Ventas — versión " +
    version +
    " — build " +
    date +
    " — archivo autónomo generado con `node build.js` desde index.html. NO editar aquí: editar los archivos fuente. -->\n";
  if (/^\s*<!DOCTYPE[^>]*>\s*/i.test(html)) html = html.replace(/^\s*(<!DOCTYPE[^>]*>)\s*/i, "$1\n" + header);
  else html = "<!DOCTYPE html>\n" + header + html;

  // Checks: nothing local or remote may be left as a resource
  var leftovers = [];
  // (only the markup is checked: the content of the already inlined <script> and <style> does not count)
  var marked = html
    .replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>")
    .replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, "$1</style>");
  marked.replace(/<(?:script|link|img|iframe|source|audio|video)\b[^>]*>/gi, function (label) {
    ["src", "href"].forEach(function (a) {
      var v = attribute(label, a);
      if (v && !/^data:/i.test(v)) leftovers.push(label.slice(0, 120));
    });
    return label;
  });
  if (leftovers.length)
    throw new Error("References to files remained in dist/index.html:\n  " + leftovers.join("\n  "));

  return { html: html, css: css, js: js, iconos: icons, version: version };
}

// Quita los comentarios que ocupan líneas enteras (// y /* */). Fallback when esbuild is not installed (and kept for dist/index.html size).
// Walks the real code (strings, templates and regular expressions are left untouched). Comments at the end of a code line are kept.
function withoutComments(js) {
  var out = "",
    i = 0,
    n = js.length,
    last = "",
    start = 0; // start: start of the current line in out
  function emptyLineStart() {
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
      var k0 = emptyLineStart();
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
      var k1 = emptyLineStart(),
        rest = /^[ \t]*(\r?\n|$)/.exec(js.slice(f2));
      if (k1 >= 0 && rest) {
        out = out.slice(0, k1);
        i = f2 + rest[0].length;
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
      last = "s";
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
      last = "s";
      continue;
    }
    if (
      c === "/" &&
      (/[(,=:\[!&|?{};+\-*%<>~^]$/.test(last) ||
        last === "" ||
        /(^|[^\w$])(return|typeof|case|in|of|void|delete)$/.test(last))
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
      last = "r";
      continue;
    }
    out += c;
    i++;
    if (/[\w$]/.test(c)) {
      var m = /[\w$]+$/.exec(out.slice(-12));
      last = m ? m[0] : c;
    } else if (!/\s/.test(c)) last = c;
  }
  return out.replace(/\n{3,}/g, "\n\n");
}

function readBundledScripts(html) {
  var t = "";
  html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi, function (_, src) {
    if (esLocal(src) && existe(cleanPath(src))) t += readText(cleanPath(src)) + "\n";
  });
  return t;
}

/* ---------------------------------------------------------------------
   2) dist/sitio/ (multi-file for hosting, compiled)
   --------------------------------------------------------------------- */
function remove(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

var PREFIJO_NUM = /^\d+-/;
// Name of a bundle: a group of one file keeps its own name without the order prefix (18-accessibility.js → accesibilidad);
// a group of several in <head> is "cabecera" (index.html: preferencias + accesibilidad); any other group of several takes the
// page's group name (index.html → app).
function groupName(routes, pageName, ext, inHeader) {
  if (routes.length === 1) return path.posix.basename(routes[0], ext).replace(PREFIJO_NUM, "");
  return inHeader ? "cabecera" : pageName;
}

/* Rewrites one page: each run of consecutive <script src> becomes one minified, hashed file in js/; each run of consecutive
   stylesheets one in css/. Returns { html, archivos: { sitePath: contenido }, grupos: [{ archivo, fuentes }] }. */
function compilarPagina(pageRel, html, pageName) {
  var pageDir = path.posix.dirname(pageRel);
  var files = {},
    groups = [];
  function resolve(url) {
    return path.posix.normalize(path.posix.join(pageDir, cleanPath(url)));
  }
  function reference(sitePath) {
    return path.posix.relative(pageDir === "." ? "" : pageDir, sitePath);
  }

  var headerEnd = html.search(/<\/head>/i);
  html = html.replace(
    /(?:<script\b[^>]*\bsrc\s*=\s*["'][^"']+["'][^>]*>\s*<\/script>[ \t]*(?:\r?\n[ \t]*)?)+/gi,
    function (block, position) {
      var routes = [],
        inHeader = headerEnd >= 0 && position < headerEnd;
      block.replace(/<script\b[^>]*>/gi, function (label) {
        var src = attribute(label, "src");
        if (!esLocal(src)) throw new Error(pageRel + " loads an external script (" + src + ")");
        if (attribute(label, "type") || /\s(async|defer)\b/i.test(label))
          throw new Error(
            pageRel + ": " + label + " has type/async/defer: it cannot be bundled without changing the order"
          );
        var route = resolve(src);
        if (!existe(route)) throw new Error(pageRel + " carga " + src + " but the file does not exist");
        routes.push(route);
        return label;
      });
      var parts = routes.map(function (route) {
        var font = fuenteJS(route);
        // A "use strict" directive at the top of a file would make every later file of the bundle strict: refuse to join it.
        // (A comment is matched without backtracking: with [\s\S]*? this test never ended on a file with many comments.)
        if (routes.length > 1 && /^(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*\n)*(["'])use strict\1/.test(font))
          throw new Error(
            route +
              ' starts with "use strict" outside a function: it cannot be bundled with other scripts without changing its behavior'
          );
        return minJS(font, route).replace(/\s+$/, "");
      });
      var code = parts.join("\n;\n") + "\n"; // ";" between files: a file without a final semicolon cannot glue onto the next one
      var target = "js/" + groupName(routes, pageName, ".js", inHeader) + "." + hash(code) + ".js";
      files[target] = code;
      groups.push({ archivo: target, fuentes: routes });
      var end = /\r?\n[ \t]*$/.test(block) ? "\n" : "";
      return '<script src="' + reference(target) + '"></script>' + end;
    }
  );

  html = html.replace(/(?:<link\b[^>]*>[ \t]*(?:\r?\n[ \t]*)?)+/gi, function (block) {
    // Split a run of <link> tags into runs of stylesheets (other <link> tags stay as they are, in place).
    var output = "",
      group = [];
    function close() {
      if (!group.length) return;
      var routes = group;
      group = [];
      var code =
        routes
          .map(function (route) {
            if (path.posix.dirname(route) !== "css")
              throw new Error(
                pageRel + ": the stylesheet " + route + " is not in css/ (its relative url() would change)"
              );
            return minCSS(readText(route), route).replace(/\s+$/, "");
          })
          .join("\n") + "\n";
      var target = "css/" + groupName(routes, pageName, ".css") + "." + hash(code) + ".css";
      files[target] = code;
      groups.push({ archivo: target, fuentes: routes });
      output += '<link rel="stylesheet" href="' + reference(target) + '">\n';
    }
    block.replace(/<link\b[^>]*>/gi, function (label) {
      var rel = (attribute(label, "rel") || "").toLowerCase(),
        href = attribute(label, "href");
      if (/\bstylesheet\b/.test(rel) && esLocal(href)) {
        if (attribute(label, "media")) throw new Error(pageRel + ": " + label + " has media=: it cannot be bundled");
        var route = resolve(href);
        if (!existe(route)) throw new Error(pageRel + " enlaza " + href + " but the file does not exist");
        group.push(route);
      } else {
        close();
        output += label + "\n";
      }
      return label;
    });
    close();
    return output;
  });
  return { html: html, archivos: files, grupos: groups };
}

function listarCarpeta(root, rel, output) {
  fs.readdirSync(path.join(root, rel), { withFileTypes: true }).forEach(function (e) {
    var r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) listarCarpeta(root, r, output);
    else output.push(r);
  });
  return output;
}

// Local references (src/href) of an HTML page, as site paths.
function referenciasHTML(pageRel, html) {
  var dir = path.posix.dirname(pageRel),
    r = [];
  html.replace(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi, function (_, u) {
    if (esLocal(u)) r.push(path.posix.normalize(path.posix.join(dir, cleanPath(u))));
    return _;
  });
  return r;
}

// Local url(...) references of a compiled stylesheet (fonts, images), as site paths (relative to the .css file's folder).
function referenciasCSS(sheetRel, css) {
  var dir = path.posix.dirname(sheetRel),
    r = [];
  css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (all, q, u) {
    if (esLocal(u)) r.push(path.posix.normalize(path.posix.join(dir, cleanPath(u))));
    return all;
  });
  return r;
}

function construirSitio(original) {
  var SITE = path.join(DIST, "sitio");
  remove(SITE);
  fs.mkdirSync(SITE, { recursive: true });
  var output = {}; // site path → content (string or Buffer)
  var groups = [];
  function put(rel, content) {
    if (output[rel] !== undefined && String(output[rel]) !== String(content))
      throw new Error("two different contents for " + rel);
    output[rel] = content;
  }
  function page(rel, html, name) {
    var r = compilarPagina(rel, html, name);
    Object.keys(r.archivos).forEach(function (k) {
      put(k, r.archivos[k]);
    });
    groups = groups.concat(r.grupos);
    put(
      rel,
      minHTML(
        r.html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, function (_, a, css, b) {
          return a + minCSS(css, rel).replace(/\s+$/, "") + b;
        })
      )
    );
  }

  page("index.html", original, "app");
  ["terminos", "privacidad", "cookies", "reembolsos"].forEach(function (k) {
    page("legal/" + k + ".html", readText("legal/" + k + ".html"), k);
  });
  page("legal/eliminar-cuenta.html", readText("legal/eliminar-cuenta.html"), "eliminar-cuenta");
  page("native/captcha.html", readText("native/captcha.html"), "captcha");
  put("manifest.webmanifest", readText("manifest.webmanifest"));
  put("robots.txt", readText("robots.txt")); // the app is not indexed: only the sales site is
  listarCarpeta(FONT, "iconos", []).forEach(function (f) {
    if (!/^\./.test(path.basename(f))) put(f, fs.readFileSync(path.join(FONT, f)));
  });
  if (fs.existsSync(path.join(FONT, "fonts"))) {
    listarCarpeta(FONT, "fonts", []).forEach(function (f) {
      if (!/^\./.test(path.basename(f))) put(f, fs.readFileSync(path.join(FONT, f)));
    });
  }
  // The vendored supabase-js now travels inside the bundle; its license text still ships next to it.
  if (existe("js/vendor/SUPABASE-LICENSE.txt"))
    put("js/vendor/SUPABASE-LICENSE.txt", readText("js/vendor/SUPABASE-LICENSE.txt"));
  put(".nojekyll", ""); // GitHub Pages: servir tal cual

  // Everything a page or the manifest asks for must exist in the site
  var pages = Object.keys(output).filter(function (f) {
    return /\.html$/.test(f);
  });
  var orders = {};
  pages.forEach(function (p) {
    referenciasHTML(p, String(output[p])).forEach(function (r) {
      orders[r] = true;
    });
  });
  try {
    var man = JSON.parse(readText("manifest.webmanifest"));
    (man.icons || []).forEach(function (i) {
      if (esLocal(i.src)) orders[cleanPath(i.src)] = true;
    });
  } catch (e) {
    notify("manifest.webmanifest no se pudo leer: " + e.message);
  }
  // ...and so must what the compiled stylesheets ask for with url() (the self-hosted fonts)
  var fromSheets = [];
  Object.keys(output)
    .filter(function (f) {
      return /^css\/.*\.css$/.test(f);
    })
    .forEach(function (f) {
      referenciasCSS(f, String(output[f])).forEach(function (r) {
        orders[r] = true;
        fromSheets.push(r);
      });
    });
  Object.keys(orders).forEach(function (p) {
    if (output[p] === undefined)
      throw new Error("dist/sitio would not have " + p + " (a page or the manifest asks for it)");
  });

  // Only hashed, compiled files in js/ and css/ (plus the vendor license): no individual source file is left behind
  var C = require("./herramientas/headers.js");
  Object.keys(output).forEach(function (f) {
    if (!/^(js|css)\//.test(f) || f === "js/vendor/SUPABASE-LICENSE.txt") return;
    if (!/^(js|css)\/[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$/.test(f))
      throw new Error("uncompiled file in dist/sitio: " + f);
    if (
      !C.PREFIJOS_HASH.some(function (p) {
        return ("/" + f).indexOf(p) === 0;
      })
    )
      throw new Error(f + " has no cache rule in herramientas/headers.js (PREFIJOS_HASH)");
  });

  // Service worker: precache = start URL + pages + everything they and the manifest ask for; VERSION + build hash
  var fingerprint = crypto.createHash("sha256");
  Object.keys(output)
    .sort()
    .forEach(function (f) {
      fingerprint.update(f + "\0");
      fingerprint.update(output[f]);
      fingerprint.update("\0");
    });
  var hashBuild = fingerprint.digest("hex").slice(0, 12);
  // (the legal/eliminar-cuenta.html page is precached but not its own bundle: it duplicates supabase-js and the page needs the
  //  network anyway to sign in, so precaching it would only add ~230 KB to every first visit)
  var fromIndex = referenciasHTML("index.html", String(output["index.html"]));
  try {
    (JSON.parse(readText("manifest.webmanifest")).icons || []).forEach(function (i) {
      if (esLocal(i.src)) fromIndex.push(cleanPath(i.src));
    });
  } catch (e) {
    /* avisado arriba */
  }
  // native/ is only shown inside the store apps, which have no service worker
  var webPages = pages.filter(function (p) {
    return !/^native\//.test(p);
  });
  var preload = ["./", "index.html"].concat(
    fromIndex
      .concat(fromSheets, webPages, ["manifest.webmanifest"])
      .filter(function (f, i, a) {
        return f !== "index.html" && a.indexOf(f) === i;
      })
      .sort()
  );
  var sw = readText("sw.js");
  if (!/var ARCHIVOS = \[[\s\S]*?\];/.test(sw) || !/\nself\.addEventListener\(/.test(sw))
    throw new Error("sw.js: ARCHIVOS or the first addEventListener was not found");
  sw = sw
    .replace(/var ARCHIVOS = \[[\s\S]*?\];/, function () {
      return "var ARCHIVOS = " + JSON.stringify(preload) + ";";
    })
    .replace(/\nself\.addEventListener\(/, function (m) {
      return (
        '\nVERSION += "-build-' + hashBuild + '";   // generated by build.js from the emitted files\n' + m.slice(1)
      );
    });
  put("sw.js", minJS(sw, "sw.js"));

  Object.keys(output).forEach(function (f) {
    var dest = path.join(SITE, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, output[f]);
  });
  // Composition of the bundles, for tools and tests (outside the published folder)
  fs.writeFileSync(
    path.join(DIST, "sitio-grupos.json"),
    JSON.stringify({ build: hashBuild, grupos: groups, precarga: preload }, null, 2) + "\n"
  );
  return { n: Object.keys(output).length, grupos: groups, hashBuild: hashBuild };
}

/* Publishing: the seed that goes into the app must be the neutral one (no catalog, no prices, no customers, no company data). */
function verificarSemillaNeutra() {
  var vm = require("vm"),
    ctx = { window: {} };
  vm.runInNewContext(readText("js/00-seed-data.js"), ctx);
  var s = ctx.window.LP && ctx.window.LP.semilla,
    bad = [];
  if (!s) bad.push("no define LP.semilla");
  else {
    if ((s.productos || []).length) bad.push((s.productos || []).length + " productos");
    var customers = (s.clientes || []).filter(function (c) {
      return c.id !== "CL-0000";
    });
    if (customers.length) bad.push(customers.length + " clientes");
    var e = (s.config || {}).empresa || {};
    if (e.telefono || e.email || e.avisoLegal) bad.push("datos de la empresa");
  }
  if (
    /La Popular Distribuidora|Distribuidora La Popular|thepopulardistributor|267 ?304|phillybevtax|Unregistered Wholesale/i.test(
      readText("js/00-seed-data.js")
    )
  )
    bad.push("textos de La Popular");
  if (bad.length)
    throw new Error(
      "js/00-seed-data.js is not the neutral seed (" +
        bad.join(", ") +
        "): a company's real data does not go in the repository and is not published"
    );
}

/* --------------------------------------------------------------------- */
function main() {
  require("./herramientas/render-next.js").render(); // public/ generated sources + `next build` → out/
  console.log("  Next.js: out/index.html rendered");
  if (process.env.ROUTERO_COMERCIAL === "1") require("./herramientas/verify-launch.js").verificar();
  CONFIG = configEntorno.configRoutero({ publicar: PUBLIC });
  if (PUBLIC) verificarSemillaNeutra();
  console.log(
    CONFIG
      ? "  Routero login: " + CONFIG.url
      : "  Routero login off (ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY not set)"
  );
  var original = readText("index.html"); // out/index.html, rendered by Next.js
  fs.mkdirSync(DIST, { recursive: true });

  var r = buildSingleFile(original);
  var target = path.join(DIST, "index.html");
  fs.writeFileSync(target, r.html);
  var bytes = fs.statSync(target).size;
  console.log(
    "dist/index.html ready: " +
      (bytes / 1024).toFixed(0) +
      " KB (" +
      r.js +
      " scripts, " +
      r.css +
      " stylesheets, " +
      r.iconos +
      " inline icons; version " +
      r.version +
      ")"
  );
  if (bytes >= LIMITE) notify("dist/index.html pesa " + (bytes / 1048576).toFixed(2) + " MB: pasa del límite de 2 MB");

  var s = construirSitio(original);
  console.log(
    "dist/sitio/ ready: " +
      s.n +
      " files, build " +
      s.hashBuild +
      (ESBUILD ? " (minified with esbuild)" : " (NOT minified: esbuild is missing)") +
      ": " +
      s.grupos
        .map(function (g) {
          return g.archivo + " ← " + g.fuentes.length;
        })
        .join(", ")
  );

  if (notices.length) console.log("\n" + notices.length + " aviso(s): revise arriba.");
  if (bytes >= LIMITE) process.exit(2);
}

try {
  main();
} catch (e) {
  console.error("✗ build failed: " + e.message);
  process.exit(1);
}
