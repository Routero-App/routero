"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var eventos = {},
  docEventos = {},
  modulos = {},
  sesion = { empresaId: "e", usuarioId: "u", rol: "dueno" },
  peticiones = [],
  callback,
  auth,
  quitados = 0,
  oyentes = [];
var estado = { textContent: "" },
  cifras = { innerHTML: "" },
  selector = {},
  boton = {};
var el = {
  isConnected: true,
  innerHTML: "",
  querySelector: function (s) {
    return { "#panel-estado": estado, "#panel-cifras": cifras, "#panel-periodo": selector, "#panel-refrescar": boton }[
      s
    ];
  },
};
var cliente = {
  rpc: function (fn, args) {
    return new Promise(function (resolve) {
      peticiones.push({ fn: fn, args: args, resolve: resolve });
    });
  },
  channel: function () {
    throw new Error("the panel must not open its own Realtime channel");
  },
  auth: {
    onAuthStateChange: function (fn) {
      auth = fn;
      return { data: { subscription: { unsubscribe: function () {} } } };
    },
  },
};
var ctx = {
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  location: { hash: "#/panel" },
  addEventListener: function (n, f) {
    eventos[n] = f;
  },
  document: {
    hidden: false,
    addEventListener: function (n, f) {
      docEventos[n] = f;
    },
    body: { classList: { toggle: function () {} } },
  },
  LP: {
    syncEntidad: {
      // the sync client's single subscription fans the company signal out
      alSenal: function (f) {
        oyentes.push(f);
        return function () {
          quitados++;
          oyentes.splice(oyentes.indexOf(f), 1);
        };
      },
    },
    pantallas: {},
    ui: { encabezado: function () {} },
    pers: {
      modulo: function (k) {
        return modulos[k] !== false;
      },
    },
    voc: function (k, o) {
      return k === "unidad" ? "Piezas" : k;
    },
    login: {
      sesion: function () {
        return sesion;
      },
      cliente: function () {
        return cliente;
      },
    },
  },
};
ctx.window = ctx;
vm.createContext(ctx);
require("./ayuda_i18n").preparar(ctx);
["02-util.js", "06-permisos.js", "20-panel.js"].forEach(function (p) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js", p), "utf8"), ctx, { filename: p });
});
var P = ctx.LP.permisos;
var d = {
  desde: "2026-11-21",
  hasta: "2026-11-21",
  zona: "America/New_York",
  modulos: { cobros: true, entregas: true },
  resumen: {
    ventas: 2,
    total_centavos: 12345,
    unidades: 4,
    cobrado_centavos: 2345,
    saldo_centavos: 10000,
    cobros_periodo_centavos: 5000,
    entregadas: 1,
    pendientes: 1,
    incidencias: 0,
  },
  vendedores: [
    {
      nombre: "<img src=x onerror=alert(1)>",
      ventas: 2,
      total_centavos: 12345,
      unidades: 4,
      bajo_lista: 1,
      precio_especial: 1,
      cambio_manual: 0,
      precio_sin_lista: 3,
    },
  ],
  choferes: [],
};
function prueba(n, f) {
  f();
  console.log("✓ " + n);
}
function tick() {
  return new Promise(function (r) {
    setTimeout(r, 0);
  });
}
(async function () {
  prueba("Permisos: sesión, alcance completo y reportes; perfiles propios", function () {
    assert.strictEqual(P.puede("ver:panel"), false);
    ["dueno", "despacho"].forEach(function (rol) {
      P.poner({ rol: rol });
      assert.strictEqual(P.puedeRuta({ nombre: "panel" }), true);
    });
    ["vendedor", "chofer"].forEach(function (rol) {
      P.poner({ rol: rol });
      assert.strictEqual(P.puede("ver:panel"), false);
    });
    P.poner({ perfil: { permisos: ["ver:ventas"], alcance_ventas: "todas" } });
    assert.strictEqual(P.puede("ver:panel"), true);
    modulos.reportes = false;
    assert.strictEqual(P.puede("ver:panel"), false);
    delete modulos.reportes;
  });
  P.poner(sesion);
  prueba("Centavos, vocabulario, origen de precios y escape de nombres", function () {
    var h = ctx.LP.panel.html(d);
    assert(h.includes("$123.45"));
    assert(h.includes("Piezas"));
    assert(!h.includes("<img"));
    assert(h.includes("&lt;img"));
    assert(h.includes("Con precio especial"));
    assert(h.includes("Con cambio manual"));
  });
  prueba(
    "Alertas de precio: columna por persona y tarjeta de resumen solo si hay; un servidor anterior (sin el dato) no muestra tarjeta",
    function () {
      var h = ctx.LP.panel.html(d);
      assert(h.includes("<th>Alertas de precio</th>"));
      assert(h.includes("<td>3</td>"));
      assert(!h.includes('<span class="etq">Alertas de precio</span>'), "sin ventas con alerta no hay tarjeta");
      var con = JSON.parse(JSON.stringify(d));
      con.resumen.precio_sin_lista = 3;
      h = ctx.LP.panel.html(con);
      assert(h.includes('<span class="etq">Alertas de precio</span><span class="valor num">3</span>'));
      ctx.LP.i18n.cambiar("en");
      assert(ctx.LP.panel.html(con).includes('<span class="etq">Price alerts</span><span class="valor num">3</span>'));
      ctx.LP.i18n.cambiar("es");
    }
  );
  prueba("Los módulos apagados ocultan importes de cobros y rutas", function () {
    modulos.cobros = false;
    modulos.entregas = false;
    var h = ctx.LP.panel.html(d);
    assert(!h.includes("$50.00"));
    assert(!h.includes("Por chofer"));
    assert(!h.includes("<th>Saldo actual"));
    delete modulos.cobros;
    delete modulos.entregas;
  });
  ctx.LP.pantallas.panel.render(el);
  assert.strictEqual(peticiones[0].fn, "routero_panel");
  assert.strictEqual(peticiones[0].args.p_empresa, "e");
  assert.strictEqual(oyentes.length, 1, "subscribed through LP.syncEntidad.alSenal (no channel of its own)");
  selector.onchange({ target: { value: "mes" } });
  assert.strictEqual(peticiones[1].args.p_periodo, "mes");
  peticiones[1].resolve({ data: d });
  await tick();
  assert(cifras.innerHTML.includes("$123.45"));
  peticiones[0].resolve({ error: { message: "respuesta vieja" } });
  await tick();
  assert(cifras.innerHTML.includes("$123.45"));
  console.log("✓ La última consulta gana al cambiar de periodo");
  boton.onclick();
  peticiones[2].resolve({ error: { code: "42501" } });
  await tick();
  assert.strictEqual(cifras.innerHTML, "");
  assert(estado.textContent.includes("No se pudo"));
  console.log("✓ Red/permisos: sin cifras locales ni resultados viejos");
  boton.onclick();
  sesion = { empresaId: "otra", usuarioId: "otra", rol: "dueno" };
  peticiones[3].resolve({ data: d });
  await tick();
  assert.strictEqual(cifras.innerHTML, "");
  auth("SIGNED_OUT");
  assert.strictEqual(el.innerHTML, "");
  assert.strictEqual(quitados, 1);
  assert.strictEqual(oyentes.length, 0, "the signal listener is removed on close");
  console.log("✓ Cambiar cuenta descarta respuestas y SIGNED_OUT limpia datos y canal");
  sesion = { empresaId: "e", usuarioId: "u", rol: "dueno" };
  ctx.LP.pantallas.panel.render(el);
  var antes = peticiones.length;
  oyentes[0]({ new: { revision: 5 } });
  await new Promise(function (r) {
    setTimeout(r, 300);
  });
  assert.strictEqual(peticiones.length, antes + 1, "a company signal reloads the panel once");
  assert.strictEqual(peticiones[peticiones.length - 1].fn, "routero_panel");
  console.log("✓ La señal de la empresa recarga el panel por el cliente de sincronización");
})().catch(function (e) {
  console.error("✗ " + e.stack);
  process.exitCode = 1;
});
