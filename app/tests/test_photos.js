/* =====================================================================
   tests/test_photos.js — Reference photos for products (pure Node)
   · LP.fotos.validar: only data package paths, Storage references and small image data: (never https)
   · effective photo: presentation → product; single file without paths
   · the company's photo package is consistent (files, sizes, ids, origin of the matching)
   Usage: node tests/test_photos.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  DOM = require("./helper_fake_dom");
var ROOT = path.join(__dirname, "..");
var ok = 0,
  bad = 0,
  queue = [];
function check(n, f) {
  queue.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false condition");
}

function thumbnail(F, p, v, size) {
  return DOM.marcado(F.miniaturaNode(p, v, size));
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
  ctx.document = Object.assign(DOM.documento(DOM.elemento("body")), { addEventListener: function () {} });
  ctx.LP_SIN_ASISTENTE = true;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  var files = ["public/js/02-util.js", "tests/test-data/00-seed-data.js"];
  if (op.semilla) files.splice(1, 1);
  files.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  if (op.semilla) op.semilla(ctx);
  ["public/js/01-store.js", "public/js/07-photos.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  });
  return ctx.LP;
}
var PNG1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

check("validar(): accepts data package paths and small image data: URLs", function () {
  var F = context().fotos;
  igual(
    F.validar("datos-empresas/la-popular/fotos/V-soda-7-up.webp"),
    "datos-empresas/la-popular/fotos/V-soda-7-up.webp"
  );
  igual(F.validar("datos-empresas/otra-empresa/fotos/x.jpg"), "datos-empresas/otra-empresa/fotos/x.jpg");
  igual(F.validar(PNG1), PNG1);
  igual(F.validar("data:image/webp;base64,UklGRg=="), "data:image/webp;base64,UklGRg==");
});
check("validar(): rechaza javascript:, data: arbitrarios, rutas raras y cualquier enlace a otro sitio", function () {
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
  var almostLarge = "data:image/webp;base64," + new Array(85000).join("A"); // ~63 KB decoded: goes over the 60 KB cap
  igual(F.validar(almostLarge), "", "data: over the 60 KB cap");
});
check("fuente(): variant → product; an old link (fotoUrl) does not count; no photo = empty", function () {
  var F = context().fotos,
    R1 = "datos-empresas/x/fotos/p.webp",
    R2 = "datos-empresas/x/fotos/v.webp";
  igual(F.fuente({ foto: R1 }, { foto: R2 }), R2, "the variant uses its own");
  igual(F.fuente({ foto: R1 }, {}), R1, "if it has none, the product's");
  igual(F.fuente({ foto: R1 }, { foto: "javascript:x" }), R1, "an invalid photo does not count");
  igual(F.fuente({ fotoUrl: "https://a.com/p.png" }, {}), "", "no photo links: only the company's own photos");
  igual(F.fuente({ nombre: "x" }, {}), "");
  igual(F.fuente(null, null), "");
});
check("single file: package paths are not requested (LP_SIN_FOTOS), but own photos are", function () {
  var F = context({ sinFotos: true }).fotos;
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, {}), "");
  igual(F.fuente({ foto: "datos-empresas/x/fotos/p.webp" }, { foto: PNG1 }), PNG1);
  igual(F.fuente({ foto: PNG1 }, {}), PNG1);
  cierto(
    /sin-foto/.test(thumbnail(F, { nombre: "A", foto: "datos-empresas/x/fotos/p.webp" }, {}, 48)),
    "marcador neutro"
  );
});
check("miniaturaNode(): lazy, async, fixed size and escapes the name", function () {
  var F = context().fotos;
  var h = thumbnail(F, { nombre: 'A"<b>', foto: "datos-empresas/x/fotos/p.webp" }, {}, 48);
  cierto(
    /loading="lazy"/.test(h) && /decoding="async"/.test(h) && /width="48"/.test(h) && /height="48"/.test(h),
    "atributos"
  );
  cierto(h.indexOf('A"<b>') < 0 && h.indexOf("&lt;b&gt;") > 0, "escapado");
  cierto(/class="foto-mini sin-foto"/.test(thumbnail(F, { nombre: "B" }, {}, 48)), "marcador sin foto");
});

/* ---------- seed merging ---------- */
/* ---------- the company's photo package ---------- */
// The test fixture's photo package: tests/test-data/datos-empresas/ (the app paths datos-empresas/la-popular/… that the
// seed and the manifest use map onto that folder).
var FIXTURE = path.join(ROOT, "tests", "test-data");
function enFixture(route) {
  return path.join(FIXTURE, "datos-empresas", route.replace(/^datos-empresas\/la-popular\//, ""));
}
check("photo package: manifest, files, sizes and seed match", function () {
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
  igual(inSeed, Object.keys(mf.variantes).length + Object.keys(mf.productos).length, "the seed brings no extra photos");
  var onDisk = fs.readdirSync(path.join(base, "fotos")).filter(function (f) {
    return /\.webp$/.test(f);
  });
  igual(onDisk.length, n, "unused or missing files in fotos/");
  cierto(total < 1024 * 1024, "el paquete pesa " + total + " B");
  console.log("  (" + n + " files, " + (total / 1024).toFixed(0) + " KB)");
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
