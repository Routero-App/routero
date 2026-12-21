/* =====================================================================
   tests/test_bases.js — Bases de la empresa (salida y estacionamiento de los camiones). Node puro, sin red.
   Carga los archivos REALES js/27-bases.js, js/26-deliveries.js, js/05-customization.js y js/06-permissions.js.
   Casos: modelo y validación, predeterminadas y base efectiva de un camión, ruta del chofer con tarjetas "Depart from" /
   "Park at" (modo lista y por zona, sin bases no sale nada, HTML seguro, sin GPS), permisos de la sección y textos en/es.
   Uso: node tests/test_bases.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
var ROOT = path.join(__dirname, "..");
var PUB = path.join(ROOT, "public"); // el código servido (js/, css/, sw.js...) vive en app/public/
var queue = [];
function prueba(n, f) {
  queue.push([n, f]);
}
function load(ctx, f) {
  vm.runInContext(fs.readFileSync(path.join(PUB, "js", f), "utf8"), ctx, { filename: f });
}

function mundo(extra) {
  var m = {
    config: {
      zonas: ["Sur", "Norte"],
      bases: [],
      camiones: [
        { id: "cam1", nombre: "Camión 1" },
        { id: "cam2", nombre: "Camión 2" },
      ],
    },
    entregas: [],
  };
  function sale(id, zone, order) {
    return {
      id: id,
      ticket: order,
      clienteId: id,
      cliente: { nombre: "Cliente " + id, zona: zone, direccion: "Calle " + id, telefono: "215555" + id },
      entrega: { estado: "pendiente", fecha: "2026-11-20", camionId: "cam1", orden: order, nota: "" },
      lineas: [],
    };
  }
  m.entregas = [sale("a", "Norte", 1), sale("b", "Sur", 2)];
  var ui = {
    IC: { mapa: "<i></i>" },
    encabezado: function () {},
    opciones: function () {
      return "";
    },
    insigniaEntrega: function () {
      return "";
    },
    provisional: function () {
      return "";
    },
    vacio: function (t) {
      return t;
    },
    al: function () {},
    toast: function (t) {
      m.toasts.push(t);
    },
  };
  m.toasts = [];
  var ctx = {
    console: console,
    Date: Date,
    setTimeout: setTimeout,
    document: { body: { classList: { toggle: function () {} } } },
    LP: {
      ui: ui,
      pantallas: {},
      comun: {
        // the help row and the empty-state card are DOM nodes built by 11-common.js; this test only reads the HTML string
        filaAyudas: function () {
          return {};
        },
        vacio: function (op) {
          return op.titulo; // the card is a DOM node in the app; here it is its title, appended to the HTML the test reads
        },
        urlMapa: function (c) {
          return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(c.direccion);
        },
      },
      permisos: {
        puedeCobrar: function () {
          return true;
        },
        puede: function () {
          return true;
        },
      },
      datos: {
        config: function () {
          return m.config;
        },
        paradas: function () {
          return m.entregas;
        },
        cliente: function () {
          return {};
        },
        saldoVenta: function () {
          return 0;
        },
        cajasVenta: function () {
          return 1;
        },
        nuevoId: function (p) {
          return p + "1";
        },
        guardarConfig: function (c) {
          m.config = c;
          m.guardado = c;
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx, "en");
  ["02-util.js", "05-customization.js", "27-bases.js", "26-deliveries.js"].forEach(function (f) {
    load(ctx, f);
  });
  m.ctx = ctx;
  m.B = ctx.LP.bases;
  m.render = function () {
    var nodes = {},
      el = {
        addEventListener: function () {},
        prepend: function () {},
        querySelector: function (s) {
          return (
            nodes[s] ||
            (nodes[s] = {
              addEventListener: function () {},
              append: function (t) {
                el.innerHTML += t;
              },
            })
          );
        },
      };
    ctx.LP.pantallas.entregas.render(el, ["chofer"], { fecha: "2026-11-20" });
    return el.innerHTML;
  };
  return m;
}
var BASE = function (o) {
  return Object.assign(
    {
      id: "b1",
      nombre: "Warehouse",
      tipos: ["salida"],
      direccion: "100 Main St, Camden NJ",
      notas: "Gate code 1234",
      lat: null,
      lng: null,
      activo: true,
      defectoSalida: false,
      defectoEstacionamiento: false,
    },
    o || {}
  );
};

prueba("Validación: nombre, dirección, notas, tipos y coordenadas (las dos o ninguna, en rango)", function () {
  var B = mundo().B;
  assert.deepEqual(Object.keys(B.validar(BASE())), []);
  assert.deepEqual(Object.keys(B.validar(BASE({ nombre: " " }))), ["nombre"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ nombre: "x".repeat(81) }))), ["nombre"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ direccion: "" }))), ["direccion"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ direccion: "d".repeat(301) }))), ["direccion"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ notas: "n".repeat(501) }))), ["notas"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ tipos: [] }))), ["tipos"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ tipos: ["bodega"] }))), ["tipos"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ tipos: ["salida", "estacionamiento"] }))), []);
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "39.9", lng: "-75.1" }))), []);
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "39,9", lng: "-75,1" }))), [], "coma decimal");
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "39.9" }))), ["coord"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "91", lng: "0" }))), ["coord"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "0", lng: "-181" }))), ["coord"]);
  assert.deepEqual(Object.keys(B.validar(BASE({ lat: "abc", lng: "1" }))), ["coord"]);
});

prueba(
  "Normalizar: recorta, deja tipos válidos sin repetir y no deja predeterminada en una base inactiva o de otro tipo",
  function () {
    var B = mundo().B;
    var n = B.normalizar({
      id: "x",
      nombre: "  Yard ",
      direccion: " 5 Rd ",
      tipos: ["estacionamiento", "estacionamiento", "otro"],
      lat: "40.5",
      lng: "-74.25",
      defectoSalida: true,
      defectoEstacionamiento: true,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(n)), {
      id: "x",
      nombre: "Yard",
      tipos: ["estacionamiento"],
      direccion: "5 Rd",
      notas: "",
      lat: 40.5,
      lng: -74.25,
      activo: true,
      defectoSalida: false,
      defectoEstacionamiento: true,
    });
    assert.equal(B.normalizar({ tipos: ["salida"], activo: false, defectoSalida: true }).defectoSalida, false);
    assert.equal(B.normalizar({ lat: "x", lng: "y" }).lat, null);
  }
);

prueba("Predeterminadas y base efectiva de un camión (elegida válida > predeterminada > ninguna)", function () {
  var m = mundo(),
    B = m.B;
  var a = BASE({ id: "A", nombre: "Warehouse", tipos: ["salida", "estacionamiento"], defectoSalida: true }),
    p = BASE({ id: "P", nombre: "Lot", tipos: ["estacionamiento"], defectoEstacionamiento: true }),
    s = BASE({ id: "S", nombre: "Dock 2", tipos: ["salida"] }),
    x = BASE({ id: "X", nombre: "Closed", tipos: ["salida"], activo: false });
  m.config.bases = [a, p, s, x];
  var cam = m.config.camiones[0];
  assert.equal(B.fromTruck(m.config, cam, "salida").id, "A");
  assert.equal(B.fromTruck(m.config, cam, "estacionamiento").id, "P");
  cam.baseSalidaId = "S";
  assert.equal(B.fromTruck(m.config, cam, "salida").id, "S");
  cam.baseSalidaId = "X";
  assert.equal(B.fromTruck(m.config, cam, "salida").id, "A", "elegida inactiva: vuelve a la predeterminada");
  cam.baseEstacionamientoId = "S";
  assert.equal(B.fromTruck(m.config, cam, "estacionamiento").id, "P", "elegida de otro tipo: no vale");
  cam.baseEstacionamientoId = "ZZ";
  assert.equal(B.fromTruck(m.config, cam, "estacionamiento").id, "P", "elegida inexistente");
  m.config.bases = [];
  assert.equal(B.fromTruck(m.config, cam, "salida"), null);
  var c = B.coherentes([BASE({ id: "1", defectoSalida: true }), BASE({ id: "2", defectoSalida: true })]);
  assert.deepEqual(
    c.map(function (b) {
      return b.defectoSalida;
    }),
    [true, false],
    "una sola predeterminada por tipo"
  );
});

prueba(
  "Ruta del chofer (lista): 'Depart from' arriba, 'Park at' abajo, con dirección, notas y enlace a Maps",
  function () {
    var m = mundo();
    m.config.bases = [
      BASE({ id: "A", nombre: "Warehouse", tipos: ["salida"], defectoSalida: true }),
      BASE({
        id: "P",
        nombre: "Night <Lot>",
        tipos: ["estacionamiento"],
        direccion: "9 Lot Rd",
        notas: "",
        defectoEstacionamiento: true,
      }),
    ];
    var h = m.render();
    var i1 = h.indexOf("Depart from: Warehouse"),
      ip = h.indexOf('data-v="a"'),
      iq = h.indexOf('data-v="b"'),
      i2 = h.indexOf("Park at: Night &lt;Lot&gt;");
    assert(i1 > 0 && i1 < ip && ip < iq && iq < i2, [i1, ip, iq, i2].join());
    assert(h.includes("100 Main St, Camden NJ") && h.includes("Gate code 1234") && h.includes("9 Lot Rd"));
    assert(
      h.includes('href="https://www.google.com/maps/search/?api=1&amp;query=100%20Main%20St%2C%20Camden%20NJ"'),
      "enlace por dirección"
    );
    assert(!h.includes("Night <Lot>"), "HTML escapado");
    assert.equal((h.match(/data-base-ruta=/g) || []).length, 2);
    assert(h.includes('data-ruta-vista="lista"'));
  }
);

prueba(
  "Ruta por zona: las mismas tarjetas, la de salida antes de la primera zona y la de estacionamiento al final",
  function () {
    var m = mundo();
    m.config.vistas = { ruta: { modo: "zona" } };
    m.config.bases = [
      BASE({ id: "A", defectoSalida: true, tipos: ["salida", "estacionamiento"], defectoEstacionamiento: true }),
    ];
    var h = m.render();
    assert(h.includes('data-ruta-vista="zona"'));
    assert(
      h.indexOf("Depart from: Warehouse") < h.indexOf(">Sur</h3>") &&
        h.indexOf(">Norte</h3>") < h.indexOf("Park at: Warehouse"),
      "orden en modo zona"
    );
  }
);

prueba(
  "Con coordenadas escritas por la empresa el enlace usa ese punto; sin ellas, la dirección. Nunca se pide el GPS",
  function () {
    var m = mundo();
    m.config.bases = [BASE({ id: "A", defectoSalida: true, lat: 39.925946, lng: -75.11962 })];
    var h = m.render();
    assert(
      h.includes("query=39.925946%2C-75.11962"),
      h.slice(h.indexOf("href=", h.indexOf("data-base-ruta")), h.indexOf("href=", h.indexOf("data-base-ruta")) + 120)
    );
    ["public/js/27-bases.js"].forEach(function (f) {
      assert(
        !/geolocation|getCurrentPosition|watchPosition/.test(fs.readFileSync(path.join(ROOT, f), "utf8")),
        f + " no usa el GPS"
      );
    });
  }
);

prueba(
  "Camión con base elegida usa la suya; otro camión la predeterminada; sin bases (o sin base para ese tipo) no sale nada extra; sin paradas tampoco",
  function () {
    var m = mundo();
    assert(!m.render().includes("data-base-ruta"), "sin bases: nada extra");
    m.config.bases = [
      BASE({ id: "A", nombre: "Main", defectoSalida: true }),
      BASE({ id: "S", nombre: "Dock 2", direccion: "2 Dock St" }),
    ];
    m.config.camiones[0].baseSalidaId = "S";
    var h = m.render();
    assert(h.includes("Depart from: Dock 2") && !h.includes("Depart from: Main"));
    assert(!h.includes("Park at"), "sin base de estacionamiento no hay tarjeta de estacionamiento");
    m.config.camiones[0].baseSalidaId = "";
    assert(m.render().includes("Depart from: Main"));
    m.entregas = [];
    assert(!m.render().includes("data-base-ruta"), "sin paradas no hay ruta");
  }
);

prueba("Selectores del camión: solo si hay bases; ofrecen solo las activas del tipo y la predeterminada", function () {
  var m = mundo(),
    B = m.B,
    cam = m.config.camiones[0];
  assert.equal(B.truckSelectors(m.config, cam, 0), "");
  m.config.bases = [
    BASE({ id: "A", nombre: "Main", defectoSalida: true }),
    BASE({ id: "X", nombre: "Old", activo: false }),
    BASE({ id: "P", nombre: "Lot", tipos: ["estacionamiento"] }),
  ];
  var h = B.truckSelectors(m.config, cam, 0);
  assert(h.includes('data-bsal="0"') && h.includes('data-bpar="0"'));
  assert(h.includes("Company default: Main") && h.includes(">Lot</option>") && !h.includes("Old"));
  assert(B.truckSummary(m.config, cam).includes("Departs from: Main"));
});

prueba(
  "Permisos: la sección Bases la ve quien tiene config:empresa o camiones:editar (y solo con el módulo de camiones)",
  function () {
    function P(role, mods) {
      var ctx = { console: console, document: { body: { classList: { toggle: function () {} } } } };
      ctx.window = ctx;
      vm.createContext(ctx);
      require("./helper_i18n").preparar(ctx, "en");
      load(ctx, "06-permissions.js");
      if (mods)
        ctx.LP.pers = {
          modulo: function (k) {
            return mods[k] !== false;
          },
        };
      ctx.LP.permisos.poner({ rol: role, empresaId: "e", usuarioId: "u", nombre: "N" });
      return ctx.LP.permisos;
    }
    assert.equal(P("dueno").puede("config:bases"), true);
    assert.equal(P("despacho").puede("config:bases"), true);
    assert.equal(P("vendedor").puede("config:bases"), false);
    assert.equal(P("chofer").puede("config:bases"), false);
    assert.equal(P("dueno").puedeRuta({ nombre: "config", args: ["bases"] }), true);
    assert.equal(P("chofer").puedeRuta({ nombre: "config", args: ["bases"] }), false);
    assert.equal(P("dueno", { camiones: false }).puede("config:bases"), false, "módulo de camiones apagado");
    assert(
      !P("dueno").CATALOGO.some(function (c) {
        return c[0] === "config:bases";
      }),
      "no es un permiso nuevo del servidor"
    );
  }
);

prueba(
  "Textos: inglés por defecto, español completo con las mismas claves, y se usa el vocabulario de la empresa",
  function () {
    var m = mundo(),
      B = m.B,
      I = m.ctx.LP.i18n;
    var en = Object.keys(I.diccionario("en"))
        .filter(function (k) {
          return /^bases\./.test(k);
        })
        .sort(),
      es = Object.keys(I.diccionario("es"))
        .filter(function (k) {
          return /^bases\./.test(k);
        })
        .sort();
    assert(en.length > 30);
    assert.deepEqual(en, es);
    assert.equal(B.t("bases.salidaDe"), "Depart from");
    assert.equal(B.t("bases.estacionaEn"), "Park at");
    assert.equal(B.t("bases.errNombre", { n: 80 }), "Each base needs a name (up to 80 letters).");
    I.cambiar("es");
    assert.equal(B.t("bases.salidaDe"), "Salir de");
    var m2 = mundo();
    m2.ctx.LP.voc = function () {
      return "van";
    };
    m2.config.bases = [];
    assert(/van/.test(m2.B.t("bases.vacio", { vehiculos: "van" })));
  }
);

(async function () {
  var ok = 0,
    bad = 0;
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      console.log("✓ " + queue[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + queue[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n   ") : e));
      bad++;
    }
  }
  console.log(ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
