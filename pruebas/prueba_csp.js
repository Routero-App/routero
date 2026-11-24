"use strict";
/* Content-Security-Policy y cabeceras (S-04) + lo que se publica (S-12). Fuente única: herramientas/cabeceras.js, que el build de
   Cloudflare Pages escribe en dist/sitio/_headers. Sin navegador: el recorrido real con las cabeceras puestas es pruebas/e2e_csp.py.
   Aquí: la política exigida, que _headers sea válido para Pages y salga de la fuente, que netlify.toml (obsoleto) no lleve una copia
   que se desincronice, que el código fuente no necesite 'unsafe-inline' para scripts y que el verificador de lo publicado detecte cada
   tipo de problema (se prueba con sitios armados a propósito). */
var assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), cp = require("node:child_process");
var V = require("../herramientas/verificar-sitio-publicado.js");
var C = require("../herramientas/cabeceras.js");
var RAIZ = path.join(__dirname, "..");

// 1) La política real cumple lo exigido
assert.deepEqual(V.revisarCabeceras(C.CABECERAS), []);
var d = V.directivas(C.CABECERAS["Content-Security-Policy"]);
// S-18: connect-src e img-src nombran exactamente el host de js/routero-config.js (sin *.supabase.co)
assert.equal(C.SUPABASE_HOST, (/url:\s*"https:\/\/([a-z0-9-]+\.supabase\.co)"/.exec(fs.readFileSync(path.join(RAIZ, "js", "routero-config.js"), "utf8")) || [])[1]);
assert.deepEqual(d["connect-src"], ["'self'", "https://" + C.SUPABASE_HOST, "wss://" + C.SUPABASE_HOST]);
assert.deepEqual(d["img-src"], ["'self'", "data:", "blob:", "https://" + C.SUPABASE_HOST]);
assert.equal(/\*\.supabase/.test(C.CABECERAS["Content-Security-Policy"]), false, "sin comodín *.supabase.co");
assert.deepEqual(d["script-src"], ["'self'"]);
assert.deepEqual(d["frame-ancestors"], ["'none'"]);
assert.equal(C.CARPETA, "dist/sitio");

// 1b) _headers: el texto generado es válido para Cloudflare Pages y al leerlo devuelve exactamente la fuente
var leido = C.leerHeaders(C.textoHeaders());
assert.deepEqual(leido.errores, []);
assert.deepEqual(leido.reglas, C.REGLAS);
assert(C.textoHeaders().split("\n").every(function (l) { return l.length <= 2000; }));
assert(C.leerHeaders("/*\nX-Sin-Sangria: 1\n").errores.length > 0, "cabecera sin sangría = ruta inválida");
assert(C.leerHeaders("  X-A: 1\n").errores.length > 0, "cabecera sin ruta");
assert(C.leerHeaders("/*\n  X-A: " + "a".repeat(2000) + "\n").errores.length > 0, "cabecera de más de 2000 caracteres");
assert(C.leerHeaders(Array.from({ length: 101 }, function (_, i) { return "/r" + i + "\n  X-A: 1\n"; }).join("")).errores.length > 0, "más de 100 reglas");

// 1c) netlify.toml (obsoleto) no lleva cabeceras propias y, si alguien lo usa, corre el MISMO build que Cloudflare Pages
var toml = fs.readFileSync(path.join(RAIZ, "netlify.toml"), "utf8");
assert.equal(/^\s*\[\[headers\]\]/m.test(toml), false, "netlify.toml no debe llevar [[headers]]: la fuente es herramientas/cabeceras.js");
assert.equal((/^\s*command\s*=\s*"([^"]+)"/m.exec(toml) || [])[1], "node herramientas/build-pages.js app");
assert.equal((/^\s*publish\s*=\s*"([^"]+)"/m.exec(toml) || [])[1], C.CARPETA);
assert.equal(/^\s*\[\[redirects\]\]/m.test(toml), false, "si se agrega un [[redirects]], va en _redirects para Cloudflare Pages");
assert.equal(fs.readFileSync(path.join(RAIZ, ".node-version"), "utf8").trim(), "22");
var B = require("../herramientas/build-pages.js");
// S-12: el build público (Cloudflare Pages y app nativa) corre con ROUTERO_PUBLICO=1 y build.js no copia datos-empresas/
assert(/ROUTERO_PUBLICO/.test(fs.readFileSync(path.join(RAIZ, "herramientas", "build-pages.js"), "utf8")), "build-pages.js app pone ROUTERO_PUBLICO=1");
(function () {
  var dist = path.join(RAIZ, "dist", "sitio"), vieja = fs.existsSync(dist);
  var pub = cp.spawnSync(process.execPath, [path.join(RAIZ, "build.js")], { cwd: RAIZ, env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "1" }), encoding: "utf8" });
  assert.equal(pub.status, 0, pub.stderr);
  assert.equal(fs.existsSync(path.join(dist, "datos-empresas")), false, "build público: dist/sitio sin datos-empresas");
  var loc = cp.spawnSync(process.execPath, [path.join(RAIZ, "build.js")], { cwd: RAIZ, env: Object.assign({}, process.env, { ROUTERO_PUBLICO: "" }), encoding: "utf8" });
  assert.equal(loc.status, 0, loc.stderr);
  assert.equal(fs.existsSync(path.join(dist, "datos-empresas", "la-popular", "fotos")), true, "build local: conserva las fotos para el modo local y las pruebas");
})();
assert.deepEqual(B.PASOS.app.map(function (p) { return p[0]; }).slice(-2), ["herramientas/escribir-cabeceras.js", "herramientas/verificar-sitio-publicado.js"], "el build de la app escribe _headers y verifica lo publicado");
assert.deepEqual(B.PASOS.venta[B.PASOS.venta.length - 1], ["sitio-venta/build.js", "--salida", "sitio-venta/dist"]);

// 1d) El _headers de la web de venta también es válido para Cloudflare Pages
(function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "venta-"));
  try {
    cp.execFileSync(process.execPath, [path.join(RAIZ, "sitio-venta", "build.js"), "--salida", dir], { stdio: "ignore" });
    var v = C.leerHeaders(fs.readFileSync(path.join(dir, "_headers"), "utf8"));
    assert.deepEqual(v.errores, [], "sitio-venta _headers");
    assert(/script-src 'none'/.test(v.reglas["/*"]["Content-Security-Policy"]) && v.reglas["/*"]["X-Frame-Options"] === "DENY");
    assert(fs.existsSync(path.join(dir, "404.html")), "Cloudflare Pages sirve 404.html para lo que no existe");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
})();

// 2) El verificador rechaza políticas flojas (cada cambio debe producir al menos un problema)
function con(cambio) { var h = JSON.parse(JSON.stringify(C.CABECERAS)); cambio(h); return V.revisarCabeceras(h); }
var CSP = C.CABECERAS["Content-Security-Policy"];
[
  function (h) { h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("script-src 'self'", "script-src 'self' https://cdn.example.com"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("connect-src 'self'", "connect-src 'self' https://api.example.com"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("connect-src 'self'", "connect-src 'self' https:"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("; frame-ancestors 'none'", ""); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("object-src 'none'", "object-src 'self'"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("default-src 'self'", "default-src *"); },
  function (h) { delete h["Content-Security-Policy"]; },
  function (h) { delete h["X-Content-Type-Options"]; },
  function (h) { h["Referrer-Policy"] = "no-referrer-when-downgrade"; },
  function (h) { delete h["Strict-Transport-Security"]; },
  function (h) { h["Permissions-Policy"] = "camera=*, microphone=*"; },
  // S-18: Supabase fijado al host exacto del proyecto configurado: ni comodín ni otro proyecto
  function (h) { h["Content-Security-Policy"] = CSP.replace(/https:\/\/[a-z0-9-]+\.supabase\.co/g, "https://*.supabase.co"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace(/connect-src 'self' https:\/\/[a-z0-9-]+\.supabase\.co wss:\/\/[a-z0-9-]+\.supabase\.co/, "connect-src 'self' https://*.supabase.co wss://*.supabase.co"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("connect-src 'self'", "connect-src 'self' https://otro-proyecto.supabase.co"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace("img-src 'self'", "img-src 'self' https://otro-proyecto.supabase.co"); },
  function (h) { h["Content-Security-Policy"] = CSP.replace(" wss://" + C.SUPABASE_HOST, ""); }
].forEach(function (c, i) { assert(con(c).length > 0, "la política floja #" + i + " debe rechazarse"); });

// 3) El código fuente no necesita scripts ni manejadores en línea
var index = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
assert.equal(/<script\b(?![^>]*\bsrc=)/i.test(index), false, "index.html no debe tener <script> en línea (la CSP no los permite)");
assert.equal(/<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(index.replace(/<(style)\b[\s\S]*?<\/\1>/gi, "")), false, "index.html sin manejadores en línea");
fs.readdirSync(path.join(RAIZ, "js")).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
  var t = fs.readFileSync(path.join(RAIZ, "js", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");   // sin comentarios
  assert.equal(/<[a-z][^<>]*\son[a-z]+\s*=\s*["'\\]/i.test(t), false, f + ": manejador en línea (onclick=…) dentro de una plantilla HTML: la CSP lo bloquea");
  assert.equal(/\beval\s*\(|new\s+Function\s*\(/.test(t) && f !== "recibo.js", false, f + ": eval/new Function (la CSP no permite 'unsafe-eval')");
  assert.equal(/\bfetch\(\s*["']data:/.test(t), false, f + ": fetch(data:…) obligaría a abrir connect-src a data:");
});
assert(/js\/00-splash\.js/.test(fs.readFileSync(path.join(RAIZ, "sw.js"), "utf8")), "el service worker debe precargar js/00-splash.js");

// 4) El verificador de lo publicado detecta cada problema en sitios armados a propósito
function sitio(extra) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "sitio-"));
  function w(rel, txt) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), txt); }
  w("index.html", '<!DOCTYPE html><html><body><script src="js/a.js"></script></body></html>');
  w("sw.js", "var x=1;"); w("manifest.webmanifest", "{}"); w("js/a.js", "var a=1;");
  w("js/supabase-config.js", "window.LP_SUPABASE = null;\n");
  w("js/routero-config.js", 'window.ROUTERO = { url: "https://fixeyuiplrixbinauwlg.supabase.co", publishableKey: "sb_publishable_vL4KkOAM7xsUJTQt7Z_JLA_nKoOGi4D" };');
  w("_headers", C.textoHeaders());
  if (extra) extra(w, dir);
  return dir;
}
assert.deepEqual(V.revisarSitio(sitio()), [], "el sitio mínimo correcto debe pasar");
assert.deepEqual(V.revisarSitio(sitio(function (w) { w("_redirects", "/viejo / 301\n"); })), [], "_redirects es un archivo permitido");
[
  ["clave del piloto", function (w) { w("js/supabase-config.js", 'window.LP_SUPABASE = { url: "https://dmvcnhnuklhkujtlykjv.supabase.co", publishableKey: "sb_publishable_rzHzMgkmntjtmC_H4a7RXg__Ynl4zgG" };'); }],
  ["piloto dentro de otro archivo", function (w) { w("js/b.js", "var u='https://dmvcnhnuklhkujtlykjv.supabase.co'"); }],
  ["clave secreta", function (w) { w("js/b.js", "var k='sb_secret_abcdefghijklmnop'"); }],
  ["service_role con valor", function (w) { w("js/b.js", "var o={service_role:'abcdefghijklmnopqrstuvwxyz'}"); }],
  ["JWT", function (w) { w("js/b.js", "var j='eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoi.abcdefghijklmnop'"); }],
  ["llave privada", function (w) { w("js/b.js", "-----BEGIN PRIVATE KEY-----"); }],
  ["otra URL de Supabase", function (w) { w("js/b.js", "var u='https://otro.supabase.co'"); }],
  ["otra clave publicable", function (w) { w("js/b.js", "var k='sb_publishable_zzzzzzzzzzzzzzzzzzzzzzz'"); }],
  ["source map (archivo)", function (w) { w("js/a.js.map", "{}"); }],
  ["source map (referencia)", function (w) { w("js/b.js", "var a;\n//# sourceMappingURL=b.js.map"); }],
  ["auditoria/", function (w) { w("auditoria/SEGURIDAD.md", "x"); }],
  ["routero-v1/", function (w) { w("routero-v1/a.sql", "x"); }],
  ["supabase/", function (w) { w("supabase/migrations/a.sql", "x"); }],
  ["pruebas/", function (w) { w("pruebas/a.js", "x"); }],
  ["herramientas/", function (w) { w("herramientas/a.js", "x"); }],
  ["datos-empresas con algo que no es foto", function (w) { w("datos-empresas/la-popular/notas.md", "x"); }],
  ["fotos de La Popular en lo publicado", function (w) { w("datos-empresas/la-popular/fotos/V-agua-deer-park.webp", "x"); }],
  ["fotos de otra empresa real en lo publicado", function (w) { w("datos-empresas/otra-empresa/fotos/a.webp", "x"); }],
  ["ruta con la-popular fuera de datos-empresas", function (w) { w("js/la-popular/a.js", "var a;"); }],
  ["ruta de las fotos de La Popular dentro de un script", function (w) { w("js/b.js", "var f='datos-empresas/la-popular/fotos/x.webp'"); }],
  ["razón social de La Popular dentro de un texto", function (w) { w("js/b.js", "var n='Distribuidora La Popular'"); }],
  ["cliente de La Popular como ejemplo", function (w) { w("js/i18n/es.js", "var c='Ej.: Pizzaria Rising Sun'"); }],
  ["js/routero-config.js apunta a otro Supabase que las cabeceras", function (w) { w("js/routero-config.js", 'window.ROUTERO = { url: "https://otro-proyecto.supabase.co", publishableKey: "sb_publishable_vL4KkOAM7xsUJTQt7Z_JLA_nKoOGi4D" };'); }],
  ["_headers con comodín de Supabase", function (w) { w("_headers", C.textoHeaders().split("https://" + C.SUPABASE_HOST).join("https://*.supabase.co").split("wss://" + C.SUPABASE_HOST).join("wss://*.supabase.co")); }],
  ["datos-empresas manifiesto", function (w) { w("datos-empresas/la-popular/fotos/manifiesto.json", "{}"); }],
  [".env", function (w) { w(".env", "A=1"); }],
  ["script en línea", function (w) { w("index.html", "<!DOCTYPE html><html><body><script>alert(1)</script></body></html>"); }],
  ["manejador en línea", function (w) { w("legal/a.html", '<!DOCTYPE html><a href="#" onclick="x()">a</a>'); }],
  ["script de otro origen", function (w) { w("index.html", '<!DOCTYPE html><script src="https://cdn.example.com/a.js"></script>'); }],
  ["supabase-config con URL", function (w) { w("js/supabase-config.js", "window.LP_SUPABASE = null; // https://x.example"); }],
  ["sin clave publicable", function (w) { w("js/routero-config.js", "window.ROUTERO = null;"); }],
  ["sin _headers", function (w, dir) { fs.rmSync(path.join(dir, "_headers")); }],
  ["_headers distinto de la fuente", function (w) { w("_headers", C.textoHeaders().replace("X-Frame-Options: DENY", "X-Frame-Options: SAMEORIGIN")); }],
  ["_headers con CSP floja", function (w) { w("_headers", C.textoHeaders().replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")); }],
  ["_headers mal formado", function (w) { w("_headers", C.textoHeaders() + "Cabecera-Sin-Ruta\n"); }],
  ["otro archivo con guion bajo", function (w) { w("_worker.js", "export default {}"); }]
].forEach(function (c) {
  var r = V.revisarSitio(sitio(c[1]));
  assert(r.length > 0, "debe detectarse: " + c[0]);
});

console.log("✓ CSP y cabeceras de herramientas/cabeceras.js → dist/sitio/_headers (válido para Cloudflare Pages; estricta, sin 'unsafe-inline' en scripts), el código no usa scripts ni manejadores en línea, y el verificador detecta claves del piloto, secretos, source maps, archivos internos y scripts en línea");
