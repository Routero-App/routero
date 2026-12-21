/* =====================================================================
   pruebas/prueba_fotos.js — Fotos de referencia de productos (Node puro)
   · LP.fotos.validar: solo rutas del paquete de datos, referencias de Storage y data: de imagen pequeña (nunca https)
   · foto efectiva: presentación → producto; archivo único sin rutas
   · el paquete de fotos de la empresa es coherente (archivos, pesos, ids, origen del emparejamiento)
   Uso: node pruebas/prueba_fotos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var ok = 0,
  bad = 0,
  queue = [];
function prueba(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}

function context(op) {
  op = op || {};
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
    URL: URL,
  };
  if (op.sinFotos) ctx.LP_SIN_FOTOS = true;
  ctx.window = ctx;
  ctx.LP_SIN_ASISTENTE = true;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  var files = ["public/js/02-util.js", "pruebas/datos-prueba/00-datos-semilla.js"];
  if (op.semilla) files.splice(1, 1);
  files.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  if (op.semilla) op.semilla(ctx);
  ["public/js/01-almacen.js", "public/js/07-fotos.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  return ctx.LP;
}
var PNG1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

prueba("validar(): acepta rutas del paquete de datos y data: de imagen pequeña", function () {
  var F = context().fotos;
  igual(
    F.validar("datos-empresas/la-popular/fotos/V-soda-7-up.webp"),
    "datos-empresas/la-popular/fotos/V-soda-7-up.webp"
  );
  igual(F.validar("datos-empresas/otra-empresa/fotos/x.jpg"), "datos-empresas/otra-empresa/fotos/x.jpg");
  igual(F.validar(PNG1), PNG1);
  igual(F.validar("data:image/webp;base64,UklGRg=="), "data:image/webp;base64,UklGRg==");
});
prueba("validar(): rechaza javascript:, data: arbitrarios, rutas raras y cualquier enlace a otro sitio", function () {
  var F = context().fotos;
  [
    // a link to another site is never shown: the CSP (img-src) blocks it, so the app does not even try (tester, Dec 18)
    "https://ejemplo.com/a.png",
    "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9Gc",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    'data:image/png;base64,AAA"onerror="x',
    "data:image/png,hola",
    "http://ejemplo.com/a.png",
    "https://usuario:clave@ejemplo.com/a.png",
    "//ejemplo.com/a.png",
    "/etc/passwd",
    "fotos/x.webp",
    "datos-empresas/../js/x.webp",
    "datos-empresas/la-popular/fotos/../x.webp",
    "datos-empresas/la-popular/fotos/a/b.webp",
    "datos-empresas/La Popular/fotos/x.webp",
    "datos-empresas/la-popular/fotos/x.svg",
    "datos-empresas/la-popular/fotos/x.webp?x=1",
    'datos-empresas/la-popular/fotos/x.webp"onerror="y',
    "file:///etc/passwd",
    "blob:https://a/b",
    "",
    "   ",
    null,
    undefined,
    42,
    {},
    [],
  ].forEach(function (v) {
    igual(F.validar(v), "", "debía rechazar " + JSON.stringify(v));
  });
  var large = "data:image/png;base64," + new Array(100000).join("A");
  igual(F.validar(large), "", "data: demasiado grande");
  var almostLarge = "data:image/webp;base64," + new Array(85000).join("A"); // ~63 KB decodificados: pasa el tope de 60 KB
  igual(F.validar(almostLarge), "", "data: sobre el tope de 60 KB");
});
prueba("fuente(): presentación → producto; un enlace viejo (fotoUrl) no cuenta; sin foto = vacío", function () {
  var F = context().fotos,
    R1 = "datos-empresas/x/fotos/p.webp",
    R2 = "datos-empresas/x/fotos/v.webp";
  igual(F.fuente({ foto: R1 }, { foto: R2 }), R2, "la presentación usa la suya");
  igual(F.fuente({ foto: R1 }, {}), R1, "si no tiene, la del producto");
  igual(F.fuente({ foto: R1 }, { foto: "javascript:x" }), R1, "una foto inválida no cuenta");
  igual(F.fuente({ fotoUrl: "https://a.com/p.png" }, {}), "", "no photo links: only the company's own photos");
  igual(F.fuente({ nombre: "x" }, {}), "");
  igual(F.fuente(null, null), "");
});
prueba("archivo único: las rutas del paquete no se piden (LP_SIN_FOTOS), pero las fotos propias sí", function () {
  var F = context({ sinFotos: true }).fotos;
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, {}), "");
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, { foto: PNG1 }), PNG1);
  igual(F.fuente({ foto: PNG1 }, {}), PNG1);
  cierto(
    /sin-foto/.test(F.miniaturaHtml({ nombre: "A", foto: "datos-empresas/x/fotos/p.webp" }, {}, 48)),
    "marcador neutro"
  );
});
prueba("miniaturaHtml(): lazy, async, tamaño fijo y escapa el nombre", function () {
  var F = context().fotos;
  var h = F.miniaturaHtml({ nombre: 'A"<b>', foto: "datos-empresas/x/fotos/p.webp" }, {}, 48);
  cierto(
    /loading="lazy"/.test(h) && /decoding="async"/.test(h) && /width="48"/.test(h) && /height="48"/.test(h),
    "atributos"
  );
  cierto(h.indexOf('A"<b>') < 0 && h.indexOf("&lt;b&gt;") > 0, "escapado");
  cierto(/class="foto-mini sin-foto"/.test(F.miniaturaHtml({ nombre: "B" }, {}, 48)), "marcador sin foto");
});

/* ---------- fusión de la semilla ---------- */
/* ---------- paquete de fotos de la empresa ---------- */
// The test fixture's photo package: pruebas/datos-prueba/datos-empresas/ (the app paths datos-empresas/la-popular/… that the
// seed and the manifest use map onto that folder).
var FIXTURE = path.join(ROOT, "pruebas", "datos-prueba");
function enFixture(route) {
  return path.join(FIXTURE, "datos-empresas", route.replace(/^datos-empresas\/la-popular\//, ""));
}
prueba("paquete de fotos: manifiesto, archivos, pesos y semilla coinciden", function () {
  var base = path.join(FIXTURE, "datos-empresas");
  var mf = JSON.parse(fs.readFileSync(path.join(base, "fotos.json"), "utf8"));
  var LP = context(),
    F = LP.fotos,
    week = LP.semilla;
  var ids = {};
  week.productos.forEach(function (p) {
    ids[p.id] = p;
    p.variantes.forEach(function (v) {
      ids[v.id] = v;
    });
  });
  var total = 0,
    n = 0,
    used = {};
  Object.keys(mf.variantes)
    .concat(Object.keys(mf.productos))
    .forEach(function (id) {
      cierto(ids[id], "id inexistente en el catálogo: " + id);
      var route = id.charAt(0) === "P" ? mf.productos[id] : mf.variantes[id];
      cierto(F.validar(route) === route, "ruta no válida: " + route);
      cierto(ids[id].foto === route, "la semilla no trae la foto de " + id);
      if (!used[route]) {
        used[route] = 1;
        var st = fs.statSync(enFixture(route));
        n++;
        total += st.size;
        cierto(st.size > 0 && st.size <= 8 * 1024, route + " pesa " + st.size + " B (objetivo < 8 KB)");
        var header = fs.readFileSync(enFixture(route)).slice(0, 12);
        cierto(
          header.slice(0, 4).toString() === "RIFF" && header.slice(8, 12).toString() === "WEBP",
          route + " no es WebP"
        );
      }
    });
  var inSeed = 0;
  Object.keys(ids).forEach(function (id) {
    if (ids[id].foto) inSeed++;
  });
  igual(inSeed, Object.keys(mf.variantes).length + Object.keys(mf.productos).length, "la semilla no trae fotos de más");
  var onDisk = fs.readdirSync(path.join(base, "fotos")).filter(function (f) {
    return /\.webp$/.test(f);
  });
  igual(onDisk.length, n, "archivos sin usar o faltantes en fotos/");
  cierto(total < 1024 * 1024, "el paquete pesa " + total + " B");
  console.log("  (" + n + " archivos, " + (total / 1024).toFixed(0) + " KB)");
});
var p = Promise.resolve();
queue.forEach(function (c) {
  p = p
    .then(function () {
      return c[1]();
    })
    .then(
      function () {
        ok++;
        console.log("✓ " + c[0]);
      },
      function (e) {
        bad++;
        console.log("✗ " + c[0] + "\n    → " + e.message);
      }
    );
});
p.then(function () {
  console.log("\n" + ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
});
