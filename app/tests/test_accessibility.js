/* =====================================================================
   tests/test_accessibility.js — Per-person accessibility settings (pure Node)
   Read / save / normalize / apply (data-a11y-* attributes on <html>), reset, listener notices,
   reduced motion, notice timing and texts (English by default, Spanish, LP.t, LP.i18n registration).
   Without a session the settings live in the tab's sessionStorage (key routero:anon:a11y); with a session they're the person's
   "a11y" preference on the server (js/02-preferences.js), here a fake server.
   Usage: node tests/test_accessibility.js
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

/** A fake "root" with setAttribute/removeAttribute and a log of what was set. */
function raizFalsa() {
  var attrs = {};
  return {
    attrs: attrs,
    setAttribute: function (k, v) {
      attrs[k] = String(v);
    },
    removeAttribute: function (k) {
      delete attrs[k];
    },
    getAttribute: function (k) {
      return k in attrs ? attrs[k] : null;
    },
  };
}
function context(op) {
  op = op || {};
  var ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    JSON: JSON,
    Math: Math,
    Date: Date,
  };
  if (op.almacen)
    ctx.sessionStorage = {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(op.almacen, k) ? op.almacen[k] : null;
      },
      setItem: function (k, v) {
        if (op.fallaEscritura) throw new Error("QuotaExceeded");
        op.almacen[k] = String(v);
      },
      removeItem: function (k) {
        delete op.almacen[k];
      },
    };
  if (op.reducido !== undefined)
    ctx.matchMedia = function (q) {
      return { matches: /reduced-motion/.test(q) && op.reducido };
    };
  if (op.LP)
    Object.keys(op.LP).forEach(function (k) {
      (ctx.LP = ctx.LP || {})[k] = op.LP[k];
    });
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/js/02-preferences.js"), "utf8"), ctx, {
    filename: "public/js/02-preferences.js",
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/js/18-accessibility.js"), "utf8"), ctx, {
    filename: "public/js/18-accessibility.js",
  });
  ctx.LP.a11y.prefs = ctx.LP.prefs; // so the tests sign in and out the way the app does
  return ctx.LP.a11y;
}
var ANON = "routero:anon:a11y";
/** Fake preferences server: one jsonb per person, like routero_mis_preferencias / routero_guardar_preferencia. */
function servidorPrefs() {
  var rows = {};
  return {
    filas: rows,
    rpc: async function (name, args) {
      if (name === "routero_mis_preferencias") return { data: rows[this.uid] || {} };
      if (name === "routero_guardar_preferencia") {
        var d = Object.assign({}, rows[this.uid] || {});
        if (args.p_valor === null) delete d[args.p_clave];
        else d[args.p_clave] = args.p_valor;
        rows[this.uid] = d;
        return { data: d };
      }
      return { error: { message: "rpc desconocida " + name } };
    },
  };
}
/** Signs in with that account: LP.prefs fetches its preferences from the server and hands them to LP.a11y (as when choosing a company). */
async function enter(A, srv, uid) {
  srv.uid = uid;
  await A.prefs.cargar(srv, uid);
}
function exit(A) {
  A.prefs.descargar();
}
/** Lets the (asynchronous) server save finish. */
function tic() {
  return new Promise(function (ok) {
    setTimeout(ok, 1);
  });
}

prueba("By default everything is off and the text at 100 %", function () {
  var A = context({ almacen: {} });
  igual(A.actual(), {
    v: 1,
    texto: 100,
    contraste: false,
    movimiento: false,
    toques: false,
    negrita: false,
    espaciado: false,
    fuente: false,
    estados: false,
  });
});

prueba("normalize: discards what is unknown, damaged and of the wrong type", function () {
  var A = context({ almacen: {} });
  igual(A.normalizar(null), A.fabrica());
  igual(A.normalizar("hola"), A.fabrica());
  igual(A.normalizar([1, 2]), A.fabrica());
  igual(
    A.normalizar({ texto: 120, contraste: "si", toques: 1, otro: true }),
    A.fabrica(),
    "120 is not a step; 'si' and 1 are not true"
  );
  igual(A.normalizar({ texto: "130", contraste: true, estados: true }).texto, 130, "el texto puede venir como cadena");
  var n = A.normalizar({ texto: 150, contraste: true, estados: true, inventado: 1 });
  igual([n.texto, n.contraste, n.estados, n.inventado], [150, true, true, undefined]);
});

prueba(
  "save and read without a session: it is written to sessionStorage (routero:anon:a11y) and comes back the same",
  function () {
    var onEvent = {},
      A = context({ almacen: onEvent });
    var g = A.guardar({ texto: 115, negrita: true, fuente: true });
    igual(g.texto, 115);
    cierto(onEvent[ANON], "uses the tab's key without a session");
    igual(JSON.parse(onEvent[ANON]), g);
    igual(A.leer(), g);
  }
);

prueba("on start it applies what was saved (before painting) and tolerates damaged JSON", function () {
  var A = context({ almacen: { "routero:anon:a11y": "{no es json" } });
  igual(A.leer(), A.fabrica());
  var A2 = context({ almacen: { "routero:anon:a11y": JSON.stringify({ texto: 150, contraste: true }) } });
  igual([A2.actual().texto, A2.actual().contraste], [150, true]);
});

prueba("without sessionStorage (or without space) it doesn't fail and applies anyway", function () {
  var A = context({});
  igual(A.actual().texto, 100);
  igual(A.poner({ texto: 130 }).texto, 130, "no storage");
  var B = context({ almacen: {}, fallaEscritura: true });
  igual(B.poner({ contraste: true }).contraste, true, "with the storage full");
});

prueba("apply: sets and removes the data-a11y-* attributes (text at 100 % sets nothing)", function () {
  var A = context({ almacen: {} }),
    r = raizFalsa();
  A.aplicar(A.fabrica(), r);
  igual(r.attrs, {});
  A.aplicar(
    {
      texto: 130,
      contraste: true,
      movimiento: true,
      toques: true,
      negrita: true,
      espaciado: true,
      fuente: true,
      estados: true,
    },
    r
  );
  igual(r.attrs, {
    "data-a11y-texto": "130",
    "data-a11y-contraste": "1",
    "data-a11y-movimiento": "1",
    "data-a11y-toques": "1",
    "data-a11y-negrita": "1",
    "data-a11y-espaciado": "1",
    "data-a11y-fuente": "1",
    "data-a11y-estados": "1",
  });
  A.aplicar({ texto: 100, contraste: false }, r);
  igual(r.attrs, {}, "turning everything off removes them");
  A.aplicar({ texto: 999, contraste: "x" }, r);
  igual(r.attrs, {}, "invalid values are not applied");
});

prueba(
  "set merges with the previous values, saves and notifies the listeners; reset goes back to factory",
  function () {
    var onEvent = {},
      A = context({ almacen: onEvent }),
      seen = [];
    A.alCambiar(function (v) {
      seen.push(v.texto + "/" + v.contraste);
    });
    A.poner({ texto: 150 });
    A.poner({ contraste: true });
    igual(A.actual().texto, 150, "the second change doesn't overwrite the first");
    igual(seen, ["150/false", "150/true"]);
    igual(JSON.parse(onEvent[ANON]).contraste, true);
    A.reiniciar();
    igual(A.actual(), A.fabrica());
    igual(seen[2], "100/false");
    A.alCambiar(function () {
      throw new Error("oyente roto");
    });
    A.poner({ negrita: true }); // a failing listener doesn't prevent saving
    igual(A.leer().negrita, true);
  }
);

prueba("movimientoReducido: the device preference or the switch", function () {
  igual(context({ almacen: {}, reducido: false }).movimientoReducido(), false);
  igual(context({ almacen: {}, reducido: true }).movimientoReducido(), true, "the device asks for it");
  var A = context({ almacen: {}, reducido: false });
  A.poner({ movimiento: true });
  igual(A.movimientoReducido(), true, "forced by the person");
  igual(context({ almacen: {} }).movimientoReducido(), false, "sin matchMedia");
});

prueba("tiempoAviso: twice the time if any aid is on", function () {
  var A = context({ almacen: {} });
  igual(A.tiempoAviso(3000), 3000);
  A.poner({ texto: 115 });
  igual(A.tiempoAviso(3000), 6000);
  A.reiniciar();
  A.poner({ fuente: true });
  igual(A.tiempoAviso(6000), 12000);
});

prueba("per account: what one account changes goes to the server and another doesn't inherit it", async function () {
  var onEvent = {},
    srv = servidorPrefs(),
    A = context({ almacen: onEvent });
  await enter(A, srv, "u-ana");
  A.poner({ texto: 150, contraste: true });
  await tic();
  igual(
    [srv.filas["u-ana"].a11y.texto, srv.filas["u-ana"].a11y.contraste],
    [150, true],
    "guardado como preferencia de Ana"
  );
  exit(A); // signs out
  igual(A.actual(), A.fabrica(), "the login screen isn't left with Ana's settings");
  await enter(A, srv, "u-beto");
  igual(A.actual(), A.fabrica(), "Beto signs in with his own (factory), not Ana's");
  A.poner({ negrita: true });
  await tic();
  exit(A);
  await enter(A, srv, "u-ana");
  igual([A.actual().texto, A.actual().contraste, A.actual().negrita], [150, true, false], "Ana recupera los suyos");
  cierto(srv.filas["u-ana"] && srv.filas["u-beto"], "one row per person on the server");
  igual(onEvent[ANON], undefined, "nothing from the accounts is written to the tab");
});

prueba(
  "per account: the first time it starts from the login screen's settings and saves them as its own",
  async function () {
    var onEvent = {},
      srv = servidorPrefs(),
      A = context({ almacen: onEvent });
    A.poner({ texto: 130 }); // they set them to be able to sign in
    await enter(A, srv, "u-carla");
    igual(A.actual().texto, 130, "it doesn't lose them on signing in");
    await tic();
    igual(srv.filas["u-carla"].a11y.texto, 130, "they stay saved on the server as theirs");
    A.poner({ texto: 100 });
    await tic();
    exit(A);
    igual(A.actual().texto, 130, "on signing out the login screen's settings come back, untouched");
    await enter(A, srv, "u-carla");
    igual(A.actual().texto, 100, "with its own settings it no longer copies the login screen's");
  }
);

prueba(
  "per account: another tab or device receives the settings from the server; on signing out they are forgotten",
  async function () {
    var srv = servidorPrefs(),
      A = context({ almacen: {} });
    await enter(A, srv, "u-ana");
    A.poner({ fuente: true });
    await tic();
    var B = context({ almacen: {} });
    igual(B.actual().fuente, false, "before signing in, nothing");
    await enter(B, srv, "u-ana");
    igual(B.actual().fuente, true, "signing in on another device brings Ana's");
    exit(B);
    igual(B.actual().fuente, false, "after signing out: the login screen's settings");
    igual(B.currentUser(), null);
  }
);

function diccionarios() {
  var vm2 = require("vm"),
    c = {};
  vm2.createContext(c);
  require("./helper_i18n").preparar(c, "en");
  return c;
}
prueba(
  "texts: English by default, Spanish if the language asks for it, and the same a11y.* keys in both dictionaries",
  function () {
    var A = context({ almacen: {} });
    igual(A.t("a11y.title"), "Accessibility");
    igual(A.t("a11y.no-existe"), "a11y.no-existe", "an unknown key is returned as is");
    var c = diccionarios(),
      I = c.LP.i18n;
    var en = Object.keys(I.diccionario("en"))
      .filter(function (k) {
        return k.indexOf("a11y.") === 0;
      })
      .sort();
    var es = Object.keys(I.diccionario("es"))
      .filter(function (k) {
        return k.indexOf("a11y.") === 0;
      })
      .sort();
    cierto(en.length > 20);
    igual(en, es, "each text is in English and in Spanish");
    I.cambiar("es");
    igual(c.LP.t("a11y.title"), "Accesibilidad");
  }
);

(function run(i) {
  if (i >= queue.length) {
    console.log("\n" + ok + " ✓, " + bad + " ✗");
    process.exit(bad ? 1 : 0);
  }
  var p = queue[i],
    r;
  try {
    r = p[1]();
  } catch (e) {
    bad++;
    console.log("✗ " + p[0] + "\n    → " + e.message);
    return run(i + 1);
  }
  Promise.resolve(r)
    .then(
      function () {
        ok++;
        console.log("✓ " + p[0]);
      },
      function (e) {
        bad++;
        console.log("✗ " + p[0] + "\n    → " + e.message);
      }
    )
    .then(function () {
      run(i + 1);
    });
})(0);
