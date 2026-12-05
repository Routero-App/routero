/* =====================================================================
   pruebas/prueba_impresion_sistema.js — System printing (js/recibo.js paginaSistema/configSistema and
   js/12-impresion-sistema.js preferences). Node only, no browser.   Usage: node pruebas/prueba_impresion_sistema.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var RAIZ = path.join(__dirname, "..");
var leerIndex = require("./ayuda_pagina").leerIndex; // the page comes from Next: app/out/index.html
var ok = 0,
  mal = 0;
function prueba(n, f) {
  try {
    f();
    ok++;
    console.log("✓ " + n);
  } catch (e) {
    mal++;
    console.log("✗ " + n + "\n    → " + (e && e.message ? e.message : e));
  }
}
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false");
}
function leer(f) {
  return fs.readFileSync(path.join(RAIZ, f), "utf8");
}

/* A vm "browser" with the i18n core, js/02-preferencias.js (LP.prefs, no session: the tab's sessionStorage), js/recibo.js and
   js/12-impresion-sistema.js; sessionStorage is a plain object keyed as the app keys it ("routero:anon:<pref>"). */
var CLAVE_PREF = "routero:anon:impresion";
function cargar(guardado) {
  var ls = guardado || {};
  var ctx = {
    console: console,
    JSON: JSON,
    Promise: Promise,
    setTimeout: setTimeout,
    Intl: Intl,
    Math: Math,
    sessionStorage: {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(ls, k) ? ls[k] : null;
      },
      setItem: function (k, v) {
        ls[k] = String(v);
      },
      removeItem: function (k) {
        delete ls[k];
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx, "en");
  ["public/js/02-preferencias.js", "public/js/recibo.js", "public/js/12-impresion-sistema.js"].forEach(function (f) {
    vm.runInContext(leer(f), ctx, { filename: f });
  });
  // The logo lives in private Storage; the receipt reads the session's in-memory copy (08-fotos-storage.js, tested in prueba_logo.js).
  ctx.LP.fotosStorage = {
    logoEnMemoria: function (ref) {
      return ref === LOGO_REF ? LOGO : "";
    },
  };
  return { LP: ctx.LP, ls: ls };
}

var LOGO_REF = "storage:e0000000-0000-4000-8000-000000000001/logo/c0000000-0000-4000-8000-000000000001.png";
var LOGO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
var CONFIG = {
  empresa: {
    nombre: "Sample Distributor",
    telefono: "555 010 0100",
    avisoLegal: "",
    lineaSoda: "",
    pie1: "",
    pie2: "Thank you!",
  },
  marca: { logo: LOGO_REF, logoEnRecibo: true },
  impresion: {
    metodo: "passprnt",
    papel: "3",
    copias: 1,
    corte: "partial",
    puntos: { 3: 576, 4: 832 },
    columnas: { 3: 42, 4: 60 },
    mostrarFirma: true,
  },
  impuestos: { ivaPct: 0, sodaCentavosOz: 0 },
};
function conf(c) {
  var x = JSON.parse(JSON.stringify(CONFIG));
  Object.assign(x.impresion, c || {});
  return x;
}
var VENTA = {
  id: "v1",
  tipo: "venta",
  ticket: 1001,
  fecha: "2026-11-20T10:00:00",
  vendedor: "Ana",
  cliente: { nombre: "Corner Store With A Fairly Long Name", direccion: "100 Market Street, Suite 200", zona: "North" },
  lineas: [
    { sku: "SKU-1", descripcion: "Spring water 16.9 oz bottles", cajas: 3, precio: 1299, unidades: 24 },
    { sku: "SKU-22", descripcion: "Orange juice 10 oz", cajas: 12, precio: 2450, unidades: 24 },
  ],
  estado: "abierta",
  entrega: {},
};

var A = cargar(),
  LP = A.LP,
  R = LP.recibo;

function recibo(papel, cfg) {
  var c = R.configSistema(cfg || conf(), papel);
  var lineas = R.lineasVenta(VENTA, { config: c, pagos: [], pagado: 0, saldo: 3897 + 29400 });
  return { c: c, lineas: lineas, pag: R.paginaSistema(lineas, c, papel, { copias: c.impresion.copias }) };
}

prueba(
  "paper specs: 58 mm = 32 columns / 384 dots, 80 mm = configured 3-inch layout, Letter = configured 4-inch layout",
  function () {
    igual(R.especSistema(conf(), "58"), { papel: "58", mm: 58, carta: false, puntos: 384, cols: 32 });
    igual(R.especSistema(conf(), "80"), { papel: "80", mm: 80, carta: false, puntos: 576, cols: 42 });
    igual(R.especSistema(conf(), "carta"), { papel: "carta", mm: 120, carta: true, puntos: 832, cols: 60 });
    var c = conf();
    c.impresion.columnas["3"] = 48;
    c.impresion.puntos["3"] = 512;
    igual(R.especSistema(c, "80").cols, 48, "80 mm follows the custom 3-inch columns");
    igual(R.especSistema(c, "80").puntos, 512);
    igual(R.especSistema(conf(), "a4").papel, "80", "unknown paper → 80 mm");
  }
);

prueba("configSistema never changes the saved configuration", function () {
  var c = conf(),
    antes = JSON.stringify(c);
  var s = R.configSistema(c, "58");
  igual(JSON.stringify(c), antes);
  igual(s.impresion.papel, "3");
  igual(s.impresion.columnas["3"], 32);
  igual(s.impresion.puntos["3"], 384);
  igual(s.impresion.papelSistema, "58");
});

["58", "80", "carta"].forEach(function (papel) {
  prueba(
    "receipt for " +
      papel +
      ": every row fits the paper's columns, print stylesheet sized to the paper, logo included, no script",
    function () {
      var r = recibo(papel),
        e = r.pag.spec;
      R.aTexto(r.lineas, e.cols).forEach(function (t, i) {
        cierto(Array.from(t).length <= e.cols, "row " + i + " longer than " + e.cols + ": " + t);
      });
      cierto(
        r.pag.html.indexOf('data-cols="' + e.cols + '"') > 0 && r.pag.html.indexOf('data-papel="' + papel + '"') > 0,
        "data attributes"
      );
      cierto(r.pag.html.indexOf('<img alt="" src="' + LOGO + '"') >= 0, "company logo in the printed receipt");
      cierto(
        /Corner Store/.test(r.pag.html) && /Spring water/.test(r.pag.html) && /Thank you!/.test(r.pag.html),
        "receipt content"
      );
      cierto(
        !/<script/i.test(r.pag.html + r.pag.estilo) && !/\son[a-z]+=/i.test(r.pag.html),
        "no script or inline handler"
      );
      cierto(
        r.pag.estilo.indexOf("@media print{") >= 0 &&
          r.pag.estilo.indexOf(
            "body *:not(#lp-impresion-sistema):not(#lp-impresion-sistema *){display:none!important}"
          ) >= 0,
        "print stylesheet hides the app"
      );
      cierto(
        r.pag.estilo.indexOf("@media screen{#lp-impresion-sistema{position:fixed;left:-20000px") >= 0,
        "invisible on screen"
      );
      var zoom = Math.round(((e.mm * 96) / 25.4 / e.puntos) * 10000) / 10000;
      cierto(r.pag.estilo.indexOf("zoom:" + zoom) >= 0, "zoom scales " + e.puntos + " px to " + e.mm + " mm");
      if (papel === "carta") {
        cierto(
          r.pag.estilo.indexOf("@page{size:letter;margin:12.7mm}") >= 0 && r.pag.estilo.indexOf("margin:0 auto") >= 0,
          "Letter page, receipt centred"
        );
      } else {
        cierto(r.pag.estilo.indexOf("@page{size:" + papel + "mm auto;margin:0}") >= 0, "roll width");
        var m = new RegExp("@page\\{size:" + papel + "mm (\\d+)mm;margin:0\\}").exec(r.pag.estilo);
        cierto(m && +m[1] > 50, "one page as tall as the receipt: " + (m && m[1]));
      }
    }
  );
});

prueba("58 mm is narrower than 80 mm (fewer columns, the product table still fits)", function () {
  var t58 = R.aTexto(recibo("58").lineas, 32).join("\n"),
    t80 = R.aTexto(recibo("80").lineas, 42).join("\n");
  cierto(/\$294\.00/.test(t58) && /\$294\.00/.test(t80), "line total on both papers");
  cierto(
    t58.split("\n").every(function (l) {
      return Array.from(l).length <= 32;
    })
  );
});

prueba("copies: N receipts separated by page breaks; logo only when the company option is on", function () {
  var r = recibo("80", conf({ copias: 3 }));
  igual(r.pag.copias, 3);
  igual((r.pag.html.match(/class="salto"/g) || []).length, 2);
  var sin = conf();
  sin.marca.logoEnRecibo = false;
  cierto(recibo("80", sin).pag.html.indexOf("<img") < 0, "no logo when logoEnRecibo is off");
});

prueba("text is escaped in the injected markup", function () {
  var v = JSON.parse(JSON.stringify(VENTA));
  v.cliente.nombre = '<img src=x onerror="alert(1)">';
  var c = R.configSistema(conf(), "80");
  var h = R.paginaSistema(R.lineasVenta(v, { config: c, pagos: [] }), c, "80").html;
  cierto(h.indexOf("<img src=x") < 0 && h.indexOf("&lt;img src=x onerror=&quot;") >= 0, h.slice(0, 200));
});

prueba("method preference: default = current behaviour (company setting), then the person's choice", function () {
  var x = cargar(),
    P = x.LP.impresionSistema;
  igual(P.preferencias(conf()), { metodo: "passprnt", papel: "80", guardado: false }, "default PassPRNT, 80 mm");
  igual(P.metodo(conf({ metodo: "navegador" })), "sistema", "old 'From the browser' setting = system printer");
  P.guardar({ metodo: "sistema", papel: "58" });
  igual(
    JSON.parse(x.ls[CLAVE_PREF]),
    { metodo: "sistema", papel: "58" },
    "stored as the preference (no session: this tab)"
  );
  igual(P.preferencias(conf()), { metodo: "sistema", papel: "58", guardado: true });
  P.guardar({ metodo: "passprnt" });
  igual(P.metodo(conf({ metodo: "navegador" })), "passprnt", "the person's choice wins over the company setting");
  igual(P.papel(conf()), "58", "paper kept when only the method changes");
  P.guardar({ metodo: "bluetooth", papel: "a4" });
  igual(JSON.parse(x.ls[CLAVE_PREF]), { metodo: "passprnt", papel: "80" }, "invalid values ignored / normalised");
});

prueba("method preference is per person: never part of the company config or the synced copy", function () {
  var x = cargar({ "routero:anon:impresion": "{not json" }),
    P = x.LP.impresionSistema;
  igual(P.metodo(conf()), "passprnt", "corrupt value → default");
  var c = conf(),
    antes = JSON.stringify(c);
  P.guardar({ metodo: "sistema", papel: "carta" });
  igual(JSON.stringify(c), antes, "config untouched");
  cierto(
    !/impresionSistema\.guardar|"impresion"/.test(
      leer("public/js/01-almacen.js") + leer("public/js/04-sync-entidad.js")
    ),
    "not synced"
  );
  cierto(
    /LP\.impresionSistema\.guardar\(/.test(leer("public/js/28-config.js")) &&
      !/i\.metodo = el\.querySelector/.test(leer("public/js/28-config.js")),
    "Settings saves the method as the person's preference, not in the config"
  );
});

prueba("outside the native app there is no printer plugin (window.print is used)", function () {
  igual(LP.impresionSistema.pluginNativo(), null);
});

prueba(
  "wiring: index.html and sw.js load js/12-impresion-sistema.js; native app declares @capgo/capacitor-printer",
  function () {
    var idx = leerIndex();
    cierto(
      idx.indexOf('<script src="js/12-impresion-sistema.js"></script>') >
        idx.indexOf('<script src="js/12-impresion.js"></script>'),
      "index.html"
    );
    cierto(leer("public/sw.js").indexOf('"js/12-impresion-sistema.js"') > 0, "sw.js list");
    var pk = JSON.parse(leer("app-nativa/package.json"));
    cierto(
      /^\d+\.\d+\.\d+$/.test(pk.dependencies["@capgo/capacitor-printer"] || ""),
      "exact plugin version in app-nativa/package.json"
    );
    cierto(
      !/\son[a-z]+\s*=\s*["']|createElement\(["']script/.test(leer("public/js/12-impresion-sistema.js")),
      "no inline handlers or scripts"
    );
  }
);

console.log("\n" + ok + " ✓, " + mal + " ✗");
process.exit(mal ? 1 : 0);
