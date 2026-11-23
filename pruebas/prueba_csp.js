"use strict";
/* Content-Security-Policy y cabeceras de netlify.toml (S-04) + lo que se publica (S-12). Sin navegador: el recorrido real con las
   cabeceras puestas es pruebas/e2e_csp.py. Aquí: la política exigida, que el código fuente no necesite 'unsafe-inline' para scripts
   y que el verificador de lo publicado detecte cada tipo de problema (se prueba con sitios armados a propósito). */
var assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
var V = require("../herramientas/verificar-sitio-publicado.js");
var RAIZ = path.join(__dirname, "..");
var toml = V.leerToml();

// 1) La política real cumple lo exigido
assert.deepEqual(V.revisarCabeceras(toml), []);
var d = V.directivas(toml.cabeceras["Content-Security-Policy"]);
assert.deepEqual(d["script-src"], ["'self'"]);
assert.deepEqual(d["frame-ancestors"], ["'none'"]);
assert.equal(toml.publish, "dist/sitio");

// 2) El verificador rechaza políticas flojas (cada cambio debe producir al menos un problema)
function con(cambio) { var t = JSON.parse(JSON.stringify(toml)); cambio(t.cabeceras, t); return V.revisarCabeceras(t); }
var CSP = toml.cabeceras["Content-Security-Policy"];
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
  function (h, t) { t.publish = "dist"; }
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
  if (extra) extra(w);
  return dir;
}
assert.deepEqual(V.revisarSitio(sitio()), [], "el sitio mínimo correcto debe pasar");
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
  ["datos-empresas manifiesto", function (w) { w("datos-empresas/la-popular/fotos/manifiesto.json", "{}"); }],
  [".env", function (w) { w(".env", "A=1"); }],
  ["script en línea", function (w) { w("index.html", "<!DOCTYPE html><html><body><script>alert(1)</script></body></html>"); }],
  ["manejador en línea", function (w) { w("legal/a.html", '<!DOCTYPE html><a href="#" onclick="x()">a</a>'); }],
  ["script de otro origen", function (w) { w("index.html", '<!DOCTYPE html><script src="https://cdn.example.com/a.js"></script>'); }],
  ["supabase-config con URL", function (w) { w("js/supabase-config.js", "window.LP_SUPABASE = null; // https://x.example"); }],
  ["sin clave publicable", function (w) { w("js/routero-config.js", "window.ROUTERO = null;"); }]
].forEach(function (c) {
  var r = V.revisarSitio(sitio(c[1]));
  assert(r.length > 0, "debe detectarse: " + c[0]);
});

console.log("✓ CSP y cabeceras de netlify.toml (estricta, sin 'unsafe-inline' en scripts), el código no usa scripts ni manejadores en línea, y el verificador detecta claves del piloto, secretos, source maps, archivos internos y scripts en línea");
