/* =====================================================================
   pruebas/prueba_marca.js — Marca de la empresa (Node puro)
   completarConfig/completarMarca, instalación nueva vs. con datos,
   contraste AA y colores derivados, nombre del impuesto.
   Uso: node pruebas/prueba_marca.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var ok = 0,
  mal = 0,
  cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " esperado " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "condición falsa");
}

function contexto(op) {
  op = op || {};
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Date: Date,
    Math: Math,
    JSON: JSON,
  };
  if (op.sinAsistente) ctx.LP_SIN_ASISTENTE = true;
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  [
    "public/js/02-util.js",
    "pruebas/datos-prueba/00-datos-semilla.js",
    "public/js/01-almacen.js",
    "public/js/05-marca.js",
  ].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), "utf8"), ctx, { filename: f });
  });
  return ctx.LP;
}

prueba("La Popular existente: completarConfig deja la marca igual a lo que estaba escrito a mano", function () {
  var LP = contexto({ sinAsistente: true });
  return LP.datos.iniciar().then(function () {
    var m = LP.datos.config().marca;
    igual(
      [m.nombre, m.nombreCorto, m.eslogan, m.colorPrincipal, m.colorAcento],
      ["Ejemplo Distribuidora", "Ejemplo", "Distribuidor mayorista", "#12263F", "#F0761E"]
    );
    igual(
      [m.telefono, m.email, m.ciudad, m.estado, m.logo, m.logoEnRecibo],
      ["555 010 0100", "ventas@distribuidora.example", "Philadelphia", "PA", "", false]
    );
    cierto(LP.datos.productos().length > 100, "catálogo de La Popular intacto");
    cierto(!LP.datos.asistentePendiente(), "sin asistente");
    igual(LP.marca.titulo(LP.datos.config()), "Ejemplo · Ventas");
  });
});
prueba("Instalación nueva y vacía: sin catálogo ni datos de La Popular, con asistente pendiente", function () {
  var LP = contexto();
  return LP.datos.iniciar().then(function () {
    var c = LP.datos.config();
    igual(LP.datos.productos().length, 0);
    igual(
      LP.datos.clientes().map(function (x) {
        return x.id;
      }),
      ["CL-0000"]
    );
    igual(
      [c.marca.nombre, c.empresa.nombre, c.marca.ciudad, c.vendedores.length, c.zonas.length, c.camiones.length],
      ["Mi empresa", "Mi empresa", "", 0, 0, 0]
    );
    cierto(LP.datos.asistentePendiente(), "asistente pendiente");
    cierto(!/Popular|Phila/i.test(JSON.stringify(c)), "ninguna marca de La Popular en la config");
    var n = LP.datos.cargarCatalogoEjemplo();
    cierto(n > 100 && LP.datos.productos().length === n, "catálogo de ejemplo");
    LP.datos.terminarAsistente();
    cierto(!LP.datos.asistentePendiente());
  });
});
prueba("Contraste WCAG", function () {
  var M = contexto({ sinAsistente: true }).marca;
  cierto(Math.abs(M.contraste("#000000", "#FFFFFF") - 21) < 0.01);
  igual(M.contraste("#FFFFFF", "#FFFFFF"), 1);
  cierto(M.contraste("#12263F", "#FFFFFF") > 13, "la barra de La Popular se lee");
  cierto(M.contraste("#F0761E", "#FFFFFF") < 3, "el naranja de fábrica queda por debajo de 3");
});
prueba("Avisos: colores de fábrica no avisan; uno claro sí y la sugerencia cumple AA", function () {
  var M = contexto({ sinAsistente: true }).marca;
  igual(M.avisos("#12263F", "#F0761E"), []);
  var a = M.avisos("#FFEE00", "#F0761E");
  igual(a.length, 1);
  igual(a[0].campo, "principal");
  cierto(M.contraste(a[0].sugerido, "#FFFFFF") >= 4.5, "la sugerencia cumple AA: " + a[0].sugerido);
  var b = M.avisos("#003366", "#FFFF66");
  igual(
    b.map(function (x) {
      return x.campo;
    }),
    ["acento"]
  );
  cierto(M.contraste(b[0].sugerido, "#FFFFFF") >= 3);
  igual(M.avisos("azul", "#F0761E")[0].campo, "formato");
  igual(M.avisos("#003366", "#C2410C"), [], "colores buenos no avisan");
});
prueba("Colores derivados: texto de la barra legible y acento suave claro", function () {
  var M = contexto({ sinAsistente: true }).marca,
    d = M.derivados("#0B3D2E", "#C2410C");
  igual(d["--barra"], "#0B3D2E");
  igual(d["--acento"], "#C2410C");
  cierto(M.contraste(d["--barra-texto"], d["--barra"]) >= 4.5, "texto de barra AA");
  cierto(M.luminancia(d["--acento-suave"]) > 0.8);
  cierto(M.luminancia(d["--acento-osc"]) < M.luminancia(d["--acento"]));
  cierto(/^#[0-9A-F]{6}$/.test(d["--acento-en-barra"]), "accent over the sidebar");
  cierto(
    M.luminancia(d["--acento-en-barra"]) > M.luminancia(d["--barra"]) &&
      M.luminancia(d["--acento-en-barra"]) < M.luminancia(d["--acento"]),
    "between the sidebar and the accent"
  );
  cierto(/^#[0-9A-F]{6}59$/.test(d["--sombra-barra"]), "sidebar shadow: its own colour at 35 %");
  cierto(M.luminancia(d["--sombra-barra"].slice(0, 7)) < M.luminancia(d["--barra"]), "darker than the sidebar");
  // the defaults written in app.css are the ones derivados() gives for the factory colours
  var css = fs.readFileSync(path.join(__dirname, "../public/css/app.css"), "utf8"),
    fabrica = M.derivados(M.DEFECTO.principal, M.DEFECTO.acento);
  ["--acento-en-barra", "--sombra-barra"].forEach(function (k) {
    var m = css.match(new RegExp(k + ":\\s*(#[0-9A-Fa-f]+)"));
    igual(m && m[1].toUpperCase(), fabrica[k], k + " in :root matches the factory colours");
  });
  var oscuro = M.derivados("#FFFFFF", "#F0761E");
  igual(oscuro["--barra-texto"], "#FFFFFF", "si no hay contraste posible, blanco");
});
prueba("Nombre del impuesto: por defecto y editable", function () {
  var LP = contexto({ sinAsistente: true });
  return LP.datos.iniciar().then(function () {
    var c = LP.datos.config();
    igual(LP.marca.nombreImpuesto(c), "Soda Tax (1.5¢/oz)");
    c.impuestos.sodaNombre = "Impuesto a bebidas";
    igual(LP.marca.nombreImpuesto(c), "Impuesto a bebidas");
  });
});
prueba("El logo cabe en el bucket de Storage (60 KB) y ya no hay bytes en dataURL", function () {
  var M = contexto({ sinAsistente: true }).marca;
  igual(M.MAX_LOGO, 60 * 1024);
  igual(typeof M.bytesDataURL, "undefined");
});

(function siguiente(i) {
  if (i >= cola.length) {
    console.log("\n" + ok + " ✓   " + mal + " ✗");
    process.exit(mal ? 1 : 0);
  }
  Promise.resolve()
    .then(cola[i][1])
    .then(
      function () {
        ok++;
        console.log("✓ " + cola[i][0]);
      },
      function (e) {
        mal++;
        console.log("✗ " + cola[i][0] + "\n    → " + (e && e.message));
      }
    )
    .then(function () {
      siguiente(i + 1);
    });
})(0);
