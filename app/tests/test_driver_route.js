/* Real render of Deliveries; isolated configuration and data, no browser or network. */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  DOM = require("./helper_fake_dom");
function mundo() {
  var m = {
    config: { zonas: ["Sur", "Norte"], camiones: [{ id: "cam1", nombre: "Camión 1" }] },
    entregas: [],
    lecturas: [],
  };
  function sale(id, zone, orden) {
    return {
      id: id,
      ticket: orden,
      clienteId: id,
      cliente: { nombre: "Cliente " + id, zona: zone, direccion: "Calle secreta " + id, telefono: "215555" + id },
      entrega: { estado: "entregado", fecha: "2026-11-20", camionId: "cam1", orden: orden, nota: "Nota " + id },
      lineas: [{ descripcion: "Producto <especial>", cajas: 2, precio: 98765 }],
    };
  }
  m.entregas = [sale("a", "Norte", 1), sale("b", "Sur", 2), sale("c", "Norte", 3), sale("d", "", 4)];
  var ui = {
    IC: {},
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
    opens: function () {
      return true;
    },
  };
  var ctx = {
    console: console,
    Date: Date,
    setTimeout: setTimeout,
    document: DOM.documento(DOM.elemento("body")),
    LP: {
      ui: ui,
      pantallas: {},
      comun: {
        // the help row and the empty-state card are DOM nodes built by 11-common.js; this test only reads the rest
        filaAyudas: function () {
          return {};
        },
        vacio: function (op) {
          return op.titulo; // the card is a DOM node in the app; here it is its title
        },
        urlMapa: function () {
          return "https://mapa.invalid";
        },
      },
      permisos: {
        puedeCobrar: function () {
          return m.cobrar !== false;
        },
        puede: function () {
          return true;
        },
      },
      datos: {
        config: function () {
          return m.config;
        },
        paradas: function (f, c) {
          m.lecturas.push([f, c]);
          return m.entregas;
        },
        cliente: function () {
          return { avisoChofer: "Cuidado", horaRecibir: "8 AM" };
        },
        saldoVenta: function () {
          return 12345;
        },
        cajasVenta: function () {
          return 2;
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  ["02-util.js", "05-customization.js", "26-deliveries.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js", f), "utf8"), ctx);
  });
  m.render = function (date) {
    var nodes = {},
      el = DOM.elemento();
    Object.assign(el, {
      addEventListener: function () {},
      prepend: function () {},
      querySelector: function (s) {
        return (
          nodes[s] ||
          (nodes[s] = {
            addEventListener: function () {},
            append: function (t) {
              el.append(t);
            },
          })
        );
      },
    });
    ctx.LP.pantallas.entregas.render(el, ["chofer"], date ? { fecha: date } : {});
    return el.innerHTML;
  };
  return m;
}
function order(h) {
  return Array.from(h.matchAll(/data-v="([^"]+)"/g), function (m) {
    return m[1];
  });
}
var m = mundo(),
  before = JSON.stringify(m.entregas),
  h = m.render("2026-11-20");
assert.deepEqual(order(h), ["a", "b", "c", "d"]);
assert(h.includes("Calle secreta a") && h.includes("215555a") && h.includes("$123.45") && h.includes("Cuidado"));
assert.equal(h.split("data-ruta-productos").length - 1, 4, "every stop lists its products");
assert(h.includes('data-ruta-vista="lista"'));
assert.deepEqual(m.lecturas[0], ["2026-11-20", "cam1"]);
console.log("✓ Default route keeps order, data and daily/truck filter");

m.config.vistas = { ruta: { modo: "zona" } };
h = m.render("2026-11-20");
assert.deepEqual(order(h), ["b", "a", "c", "d"]);
assert(h.indexOf(">Sur</h3>") < h.indexOf(">Norte</h3>"));
assert(h.includes("Sin zona</h3>"));
assert.equal(JSON.stringify(m.entregas), before);
console.log("✓ Groups by the company's zones and keeps the order within each zone without changing the route");

m.config.vistas.ruta = {
  modo: "lista",
  campos: { direccion: false, telefono: false, saldo: false, notas: false },
};
h = m.render("2026-11-20");
["Calle secreta", "215555", "$123.45", "A cobrar:", "Cuidado", "8 AM", "Nota a", ">Mapa</a>"].forEach(function (s) {
  assert(!h.includes(s), s);
});
assert(h.includes("Producto &lt;especial&gt;"));
assert(h.includes("2 cajas"));
assert(!h.includes("98765"));
assert(!h.includes("Producto <especial>"));
assert(h.includes('data-a="cobrar"')); // balance visibility neither grants nor revokes the collection permission
m.cobrar = false;
assert(!m.render().includes('data-a="cobrar"'));
console.log(
  "✓ Optional fields are hidden, products escape HTML and do not reveal prices; collection respects permissions"
);

m.config.vistas.ruta = { modo: "mapa", campos: { direccion: "false" } };
h = m.render();
assert(h.includes('data-ruta-vista="lista"'));
assert(h.includes("Calle secreta"));
m.config.vistas.ruta = null;
assert(m.render().includes('data-ruta-vista="lista"'));
m.entregas = [];
assert(m.render().includes("No hay paradas en esta ruta"));
m.config.camiones = [];
assert(m.render().includes("Aún no hay camiones"));
console.log("✓ Partial or invalid configuration uses defaults; without stops or trucks keeps the empty state");

m = mundo();
m.cobrar = true;
// Same view from the company's customization (config.personalizacion.vistas.ruta); it wins over config.vistas.ruta
m.config.vistas = { ruta: { modo: "zona", campos: { telefono: false } } };
m.config.personalizacion = {
  vistas: { ruta: { modo: "lista", campos: { telefono: false, direccion: false } } },
};
h = m.render("2026-11-20");
assert(h.includes('data-ruta-vista="lista"'));
assert.deepEqual(order(h), ["a", "b", "c", "d"]);
assert(!h.includes("215555") && !h.includes("Calle secreta"));
assert(h.includes("$123.45") && h.includes("Cuidado"));
assert(h.includes("Producto &lt;especial&gt;"));
m.config.personalizacion = { vistas: { ruta: { modo: "zona" } } };
h = m.render("2026-11-20");
assert.deepEqual(order(h), ["b", "a", "c", "d"]);
assert(h.includes("215555a"));
m.config.personalizacion = { vistas: { ruta: { modo: "mapa", campos: { saldo: "no" } } } };
h = m.render("2026-11-20");
assert(h.includes('data-ruta-vista="lista"') && h.includes("$123.45"));
console.log(
  "✓ The route comes from the company's customization (by zone, hidden fields, invalid values to defaults) and overrides config.vistas.ruta"
);

m = mundo();
m.entregas[0].firma = "firma-de-venta";
assert(!m.render().includes('data-a="ver-firma"'), "a sale signature is not presented as a delivery");
m.entregas[0].entrega.firma =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
assert(m.render().includes('data-a="ver-firma"'), "the received delivery signature can be opened");
