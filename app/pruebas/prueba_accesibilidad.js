/* =====================================================================
   pruebas/prueba_accesibilidad.js — Ajustes de accesibilidad por persona (Node puro)
   Leer / guardar / normalizar / aplicar (atributos data-a11y-* en <html>), reiniciar, avisos a oyentes,
   movimiento reducido, tiempo de los avisos y textos (inglés por defecto, español, LP.t, registro LP.i18n).
   Sin sesión los ajustes viven en el sessionStorage de la pestaña (clave routero:anon:a11y); con sesión son la preferencia
   "a11y" de la persona en el servidor (js/02-preferencias.js), aquí un servidor falso.
   Uso: node pruebas/prueba_accesibilidad.js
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

/** Una "raíz" falsa con setAttribute/removeAttribute y un registro de lo puesto. */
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
  require("./ayuda_i18n").preparar(ctx, "en");
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/js/02-preferencias.js"), "utf8"), ctx, {
    filename: "public/js/02-preferencias.js",
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/js/18-accesibilidad.js"), "utf8"), ctx, {
    filename: "public/js/18-accesibilidad.js",
  });
  ctx.LP.a11y.prefs = ctx.LP.prefs; // para que las pruebas entren y salgan de sesión como lo hace la app
  return ctx.LP.a11y;
}
var ANON = "routero:anon:a11y";
/** Servidor falso de preferencias: un jsonb por persona, como routero_mis_preferencias / routero_guardar_preferencia. */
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
/** Entra con esa cuenta: LP.prefs trae sus preferencias del servidor y se las pasa a LP.a11y (como al elegir empresa). */
async function enter(A, srv, uid) {
  srv.uid = uid;
  await A.prefs.cargar(srv, uid);
}
function exit(A) {
  A.prefs.descargar();
}
/** Deja que el guardado en el servidor (asíncrono) termine. */
function tic() {
  return new Promise(function (ok) {
    setTimeout(ok, 1);
  });
}

prueba("De fábrica todo está apagado y el texto en 100 %", function () {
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

prueba("normalizar: descarta lo desconocido, lo dañado y los tipos equivocados", function () {
  var A = context({ almacen: {} });
  igual(A.normalizar(null), A.fabrica());
  igual(A.normalizar("hola"), A.fabrica());
  igual(A.normalizar([1, 2]), A.fabrica());
  igual(
    A.normalizar({ texto: 120, contraste: "si", toques: 1, otro: true }),
    A.fabrica(),
    "120 no es un paso; 'si' y 1 no son true"
  );
  igual(A.normalizar({ texto: "130", contraste: true, estados: true }).texto, 130, "el texto puede venir como cadena");
  var n = A.normalizar({ texto: 150, contraste: true, estados: true, inventado: 1 });
  igual([n.texto, n.contraste, n.estados, n.inventado], [150, true, true, undefined]);
});

prueba("guardar y leer sin sesión: se escribe en sessionStorage (routero:anon:a11y) y vuelve igual", function () {
  var onEvent = {},
    A = context({ almacen: onEvent });
  var g = A.guardar({ texto: 115, negrita: true, fuente: true });
  igual(g.texto, 115);
  cierto(onEvent[ANON], "usa la clave de la pestaña sin sesión");
  igual(JSON.parse(onEvent[ANON]), g);
  igual(A.leer(), g);
});

prueba("al arrancar aplica lo guardado (antes de pintar) y tolera JSON dañado", function () {
  var A = context({ almacen: { "routero:anon:a11y": "{no es json" } });
  igual(A.leer(), A.fabrica());
  var A2 = context({ almacen: { "routero:anon:a11y": JSON.stringify({ texto: 150, contraste: true }) } });
  igual([A2.actual().texto, A2.actual().contraste], [150, true]);
});

prueba("sin sessionStorage (o sin espacio) no falla y se aplica igual", function () {
  var A = context({});
  igual(A.actual().texto, 100);
  igual(A.poner({ texto: 130 }).texto, 130, "sin almacén");
  var B = context({ almacen: {}, fallaEscritura: true });
  igual(B.poner({ contraste: true }).contraste, true, "con el almacén lleno");
});

prueba("aplicar: pone y quita los atributos data-a11y-* (el texto 100 % no pone nada)", function () {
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
  igual(r.attrs, {}, "al apagar todo se quitan");
  A.aplicar({ texto: 999, contraste: "x" }, r);
  igual(r.attrs, {}, "valores inválidos no se aplican");
});

prueba("poner combina con lo anterior, guarda y avisa a los oyentes; reiniciar vuelve a fábrica", function () {
  var onEvent = {},
    A = context({ almacen: onEvent }),
    seen = [];
  A.alCambiar(function (v) {
    seen.push(v.texto + "/" + v.contraste);
  });
  A.poner({ texto: 150 });
  A.poner({ contraste: true });
  igual(A.actual().texto, 150, "el segundo cambio no pisa el primero");
  igual(seen, ["150/false", "150/true"]);
  igual(JSON.parse(onEvent[ANON]).contraste, true);
  A.reiniciar();
  igual(A.actual(), A.fabrica());
  igual(seen[2], "100/false");
  A.alCambiar(function () {
    throw new Error("oyente roto");
  });
  A.poner({ negrita: true }); // un oyente que falla no impide guardar
  igual(A.leer().negrita, true);
});

prueba("movimientoReducido: la preferencia del dispositivo o el interruptor", function () {
  igual(context({ almacen: {}, reducido: false }).movimientoReducido(), false);
  igual(context({ almacen: {}, reducido: true }).movimientoReducido(), true, "el dispositivo lo pide");
  var A = context({ almacen: {}, reducido: false });
  A.poner({ movimiento: true });
  igual(A.movimientoReducido(), true, "forzado por la persona");
  igual(context({ almacen: {} }).movimientoReducido(), false, "sin matchMedia");
});

prueba("tiempoAviso: el doble de tiempo si hay alguna ayuda encendida", function () {
  var A = context({ almacen: {} });
  igual(A.tiempoAviso(3000), 3000);
  A.poner({ texto: 115 });
  igual(A.tiempoAviso(3000), 6000);
  A.reiniciar();
  A.poner({ fuente: true });
  igual(A.tiempoAviso(6000), 12000);
});

prueba("por cuenta: lo que cambia una cuenta va al servidor y no lo hereda otra", async function () {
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
  exit(A); // cierra sesión
  igual(A.actual(), A.fabrica(), "la pantalla de login no queda con los ajustes de Ana");
  await enter(A, srv, "u-beto");
  igual(A.actual(), A.fabrica(), "Beto entra con los suyos (de fábrica), no con los de Ana");
  A.poner({ negrita: true });
  await tic();
  exit(A);
  await enter(A, srv, "u-ana");
  igual([A.actual().texto, A.actual().contraste, A.actual().negrita], [150, true, false], "Ana recupera los suyos");
  cierto(srv.filas["u-ana"] && srv.filas["u-beto"], "una fila por persona en el servidor");
  igual(onEvent[ANON], undefined, "nada de las cuentas se escribe en la pestaña");
});

prueba(
  "por cuenta: la primera vez parte de los ajustes de la pantalla de login y los guarda como suyos",
  async function () {
    var onEvent = {},
      srv = servidorPrefs(),
      A = context({ almacen: onEvent });
    A.poner({ texto: 130 }); // los puso para poder iniciar sesión
    await enter(A, srv, "u-carla");
    igual(A.actual().texto, 130, "no los pierde al entrar");
    await tic();
    igual(srv.filas["u-carla"].a11y.texto, 130, "quedan guardados en el servidor como suyos");
    A.poner({ texto: 100 });
    await tic();
    exit(A);
    igual(A.actual().texto, 130, "al salir vuelve lo de la pantalla de login, intacto");
    await enter(A, srv, "u-carla");
    igual(A.actual().texto, 100, "con ajustes propios ya no copia los de la pantalla de login");
  }
);

prueba(
  "por cuenta: otra pestaña u otro dispositivo recibe los ajustes del servidor; al salir se olvidan",
  async function () {
    var srv = servidorPrefs(),
      A = context({ almacen: {} });
    await enter(A, srv, "u-ana");
    A.poner({ fuente: true });
    await tic();
    var B = context({ almacen: {} });
    igual(B.actual().fuente, false, "antes de entrar, nada");
    await enter(B, srv, "u-ana");
    igual(B.actual().fuente, true, "al entrar en otro dispositivo llegan los de Ana");
    exit(B);
    igual(B.actual().fuente, false, "tras cerrar sesión: ajustes de la pantalla de login");
    igual(B.usuarioActual(), null);
  }
);

function diccionarios() {
  var vm2 = require("vm"),
    c = {};
  vm2.createContext(c);
  require("./ayuda_i18n").preparar(c, "en");
  return c;
}
prueba(
  "textos: inglés por defecto, español si el idioma lo pide, y las mismas claves a11y.* en los dos diccionarios",
  function () {
    var A = context({ almacen: {} });
    igual(A.t("a11y.title"), "Accessibility");
    igual(A.t("a11y.no-existe"), "a11y.no-existe", "una clave desconocida se devuelve tal cual");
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
    igual(en, es, "cada texto está en inglés y en español");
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
