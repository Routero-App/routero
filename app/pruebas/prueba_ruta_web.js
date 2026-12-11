/* =====================================================================
   pruebas/prueba_ruta_web.js — Only "/" is a page of the app (tester, Dec 10: app.routerodispatch.com/<anything>#/ventas opened Sales)
   Runs js/99-arranque.js in a sandbox with a fake address bar; the app itself does not start (the page is still "loading").
   Uso: node pruebas/prueba_ruta_web.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var CODIGO = fs.readFileSync(path.join(__dirname, "../public/js/99-arranque.js"), "utf8");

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

/** Loads the start-up script at `url` and returns the address it leaves in the bar (null = untouched). */
function abrir(url, nativo) {
  var u = new URL(url);
  var cambiada = null;
  var ventana = {
    LP: nativo ? { nativo: { activo: true } } : {},
    location: { protocol: u.protocol, pathname: u.pathname, search: u.search, hash: u.hash },
    history: {
      state: null,
      replaceState: function (estado, titulo, dir) {
        cambiada = dir;
      },
    },
    document: { readyState: "loading", addEventListener: function () {} },
  };
  ventana.window = ventana;
  vm.runInNewContext(CODIGO, ventana);
  return cambiada;
}

prueba("a made-up path goes back to / and keeps the screen", function () {
  assert.strictEqual(abrir("https://app.routerodispatch.com/dfhdlkhjtlhrkuyk#/ventas"), "/#/ventas");
});
prueba("the ?query (sign-in return) and the #screen are kept", function () {
  assert.strictEqual(abrir("https://app.routerodispatch.com/x/y?code=abc#/plan"), "/?code=abc#/plan");
});
prueba("/ and /index.html are left alone", function () {
  assert.strictEqual(abrir("https://app.routerodispatch.com/#/ventas"), null);
  assert.strictEqual(abrir("https://test.routero-wws.pages.dev/index.html#/inicio"), null);
});
prueba("a file (file://) and the store apps are left alone", function () {
  assert.strictEqual(abrir("file:///home/x/dist/index.html#/ventas"), null);
  assert.strictEqual(abrir("https://localhost/otra#/ventas", true), null);
});

console.log("\n" + ok + " ✓, " + mal + " ✗");
if (mal) process.exit(1);
