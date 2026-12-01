/* =====================================================================
   pruebas/prueba_reintentos.js — Retroceso ante sobrecarga del servidor (Node puro)
   Uso: node pruebas/prueba_reintentos.js
   Cubre LP.util.esSobrecarga / esperaIndicada / crearReintentos (js/02-util.js) y que un 504, un 57014 o un 429 al enviar una
   operación encolada la deja "pendiente" (nunca "rechazada") y frena los ciclos siguientes (js/04-sync-entidad.js).
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var A = require("./ayuda_sync_entidad.js");
var cola = [];
function prueba(nombre, fn) {
  cola.push([nombre, fn]);
}

var ctxU = { Date: Date, Math: Math, Intl: Intl, console: console };
ctxU.window = ctxU;
vm.createContext(ctxU);
require("./ayuda_i18n").preparar(ctxU);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-util.js"), "utf8"), ctxU, {
  filename: "js/02-util.js",
});
var U = ctxU.LP.util;

prueba("Clasificación: 429/502/503/504/520-524, 57014, PGRST003 y tiempos agotados son sobrecarga", function () {
  [429, 502, 503, 504, 520, 521, 522, 523, 524].forEach(function (s) {
    assert.ok(U.esSobrecarga({ status: s, code: "" }), "HTTP " + s);
  });
  assert.ok(U.esSobrecarga({ code: "57014", status: 500, message: "canceling statement due to statement timeout" }));
  assert.ok(U.esSobrecarga({ code: "57014" }));
  assert.ok(U.esSobrecarga({ code: "PGRST003", status: 504 }));
  assert.ok(U.esSobrecarga({ name: "TimeoutError", message: "signal timed out" }));
  assert.ok(U.esSobrecarga({ name: "AbortError", message: "aborted" }));
  assert.ok(U.esSobrecarga({ code: "", message: "TimeoutError: The operation was aborted due to timeout" }));
});
prueba("Clasificación: rechazos, sesión, conflictos y errores comunes NO son sobrecarga", function () {
  [
    null,
    undefined,
    {},
    { status: 400 },
    { status: 401 },
    { status: 403 },
    { status: 404 },
    { status: 500, code: "XX000" },
    { status: 501 },
    { status: 505 },
    { code: "22023", message: "custom-field" },
    { code: "23505" },
    { code: "42501" },
    { code: "P0001" },
    { code: "P0402" },
    { code: "PGRST301" },
    { code: "", message: "TypeError: Failed to fetch" },
  ].forEach(function (e) {
    assert.equal(U.esSobrecarga(e), false, JSON.stringify(e));
  });
});
prueba("Crecimiento: 2×, desde la base, con tope de 5 min", function () {
  var t = 0,
    r = U.crearReintentos({
      base: 20000,
      jitter: 0,
      ahora: function () {
        return t;
      },
    });
  var esperado = [40000, 80000, 160000, 300000, 300000, 300000];
  esperado.forEach(function (ms, i) {
    assert.equal(r.fallo({ status: 504 }), ms, "fallo " + (i + 1));
  });
  assert.equal(r.fallos(), 6);
});
prueba("Jitter: ±20 % exacto en los extremos del azar y siempre dentro de la banda", function () {
  var t = 0,
    az = 0,
    r = U.crearReintentos({
      base: 20000,
      azar: function () {
        return az;
      },
      ahora: function () {
        return t;
      },
    });
  assert.equal(r.fallo({ status: 503 }), 32000);
  r.exito();
  az = 1;
  assert.equal(r.fallo({ status: 503 }), 48000);
  r.exito();
  az = 0.5;
  assert.equal(r.fallo({ status: 503 }), 40000);
  r.exito();
  var r2 = U.crearReintentos({
    base: 20000,
    ahora: function () {
      return t;
    },
  });
  for (var i = 1; i <= 60; i++) {
    var ms = r2.fallo({ status: 504 }),
      nominal = Math.min(300000, 20000 * Math.pow(2, i));
    assert.ok(
      ms >= nominal * 0.8 - 1 && ms <= nominal * 1.2 + 1,
      "fallo " + i + ": " + ms + " fuera de ±20 % de " + nominal
    );
  }
});
prueba("Espera: enEspera/restante siguen al reloj y el primer éxito reinicia", function () {
  var t = 1000,
    r = U.crearReintentos({
      base: 20000,
      jitter: 0,
      ahora: function () {
        return t;
      },
    });
  assert.equal(r.enEspera(), false);
  r.fallo({ status: 504 });
  assert.equal(r.enEspera(), true);
  assert.equal(r.restante(), 40000);
  t += 39999;
  assert.equal(r.enEspera(), true);
  t += 1;
  assert.equal(r.enEspera(), false);
  r.fallo({ status: 504 });
  assert.equal(r.restante(), 80000);
  r.exito();
  assert.equal(r.enEspera(), false);
  assert.equal(r.fallos(), 0);
  assert.equal(r.fallo({ status: 504 }), 40000, "tras el éxito vuelve a empezar");
});
prueba("Un error que no es de sobrecarga no programa espera ni cuenta", function () {
  var r = U.crearReintentos({
    base: 20000,
    jitter: 0,
    ahora: function () {
      return 0;
    },
  });
  assert.equal(r.fallo({ code: "22023" }), 0);
  assert.equal(r.fallo(new Error("x")), 0);
  assert.equal(r.enEspera(), false);
  assert.equal(r.fallos(), 0);
});
prueba("Retry-After: segundos, fecha HTTP y objeto Headers; manda si es mayor, con tope de 10 min", function () {
  assert.equal(U.esperaIndicada({ retryAfter: "120" }), 120000);
  assert.equal(U.esperaIndicada({ headers: { "retry-after": "7" } }), 7000);
  assert.equal(
    U.esperaIndicada({
      response: {
        headers: {
          get: function (k) {
            return k === "retry-after" ? "9" : null;
          },
        },
      },
    }),
    9000
  );
  var fecha = new Date(Date.now() + 90000).toUTCString(),
    ms = U.esperaIndicada({ retryAfter: fecha });
  assert.ok(ms > 85000 && ms <= 90000, "fecha HTTP: " + ms);
  assert.equal(U.esperaIndicada({}), 0);
  assert.equal(U.esperaIndicada({ retryAfter: "abc" }), 0);
  assert.equal(U.esperaIndicada({ retryAfter: "-3" }), 0);
  var t = 0,
    r = U.crearReintentos({
      base: 20000,
      jitter: 0,
      ahora: function () {
        return t;
      },
    });
  assert.equal(r.fallo({ status: 429, retryAfter: "120" }), 120000, "mayor que 40 s");
  assert.equal(r.fallo({ status: 429, retryAfter: "5" }), 80000, "menor: manda el retroceso");
  r.exito();
  assert.equal(r.fallo({ status: 429, retryAfter: "99999" }), 600000, "tope de 10 min");
});

/* ---------------- Con la app real: servidor mínimo con fallos inyectables ---------------- */
var P1 = A.P1,
  V1 = A.V1,
  C1 = A.C1,
  EMP = A.EMP;
function servidor() {
  var s = { llamadas: [], falla: null, ventas: 0 };
  var filas = [
    {
      entidad: "productos",
      id: P1,
      revision: 1,
      baja: false,
      fila: { id: P1, version: 1, revision: 1, datos: { nombre: "Coca-Cola", activo: true } },
    },
    {
      entidad: "variantes",
      id: V1,
      revision: 2,
      baja: false,
      fila: {
        id: V1,
        version: 1,
        revision: 2,
        producto_id: P1,
        datos: { tamano: "12 oz", sabor: "Original", unidades: 24, precio: 1000, sku: "CC12" },
      },
    },
    {
      entidad: "clientes",
      id: C1,
      revision: 3,
      baja: false,
      fila: {
        id: C1,
        version: 3,
        revision: 3,
        datos: { nombre: "Tienda Uno", direccion: "Calle 1", telefono: "2155550100" },
      },
    },
  ];
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push(nombre);
            if (nombre === "routero_cambios_desde")
              return {
                data: { estado: "ok", revision: 3, hay_mas: false, cambios: args.p_revision >= 3 ? [] : filas },
              };
            if (s.falla) return Object.assign({ data: null }, s.falla);
            s.ventas++;
            return { data: { estado: "aplicada", ticket: s.ventas, recibo: null, revision: 4 } };
          },
        };
      },
      channel: function () {
        var ch = {
          on: function () {
            return ch;
          },
          subscribe: function () {
            return ch;
          },
          unsubscribe: function () {},
        };
        return ch;
      },
    };
  };
  return s;
}
function reloj(m) {
  // reloj falso dentro del contexto aislado (el helper lee Date.now() en cada consulta)
  var Real = m.ctx.Date,
    ahora = Date.now(),
    F = function () {
      return new (Function.prototype.bind.apply(Real, [null].concat([].slice.call(arguments))))();
    };
  F.prototype = Real.prototype;
  F.UTC = Real.UTC;
  F.parse = Real.parse;
  F.now = function () {
    return ahora;
  };
  m.ctx.Date = F;
  return {
    avanzar: function (ms) {
      ahora += ms;
    },
  };
}
async function conVenta(falla) {
  var m = await A.arrancar(A.nuevoMundo({ srv: servidor(), sinCompacto: true }));
  await m.S.sincronizar();
  await A.reposo(m);
  var rel = reloj(m);
  m.srv.falla = falla;
  A.ventaDe(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await A.asentar(m);
  await A.reposo(m);
  return { m: m, rel: rel };
}
var CASOS = [
  [
    "504 PGRST003 (sin conexión libre en el pool)",
    { error: { message: "no pool connection available", code: "PGRST003" }, status: 504 },
  ],
  [
    "500 con 57014 (statement timeout)",
    { error: { message: "canceling statement due to statement timeout", code: "57014" }, status: 500 },
  ],
  ["57014 sin estado HTTP", { error: { message: "canceling statement due to statement timeout", code: "57014" } }],
  ["429 con código", { error: { message: "Too many requests", code: "PGRST000" }, status: 429 }],
  ["503 sin código", { error: { message: "Service Unavailable", code: "" }, status: 503 }],
  ["523 de la red de entrega", { error: { message: "<html>origin unreachable</html>", code: "" }, status: 523 }],
  [
    "tiempo agotado del fetch",
    { error: { message: "TimeoutError: The operation was aborted due to timeout", code: "" } },
  ],
];
CASOS.forEach(function (c) {
  prueba(
    "Al enviar: " + c[0] + " deja la operación pendiente (no rechazada) y frena los ciclos siguientes",
    async function () {
      var x = await conVenta(c[1]),
        m = x.m,
        ops = A.ops(m);
      assert.equal(ops.length, 1, "la operación sigue en la cola");
      assert.equal(ops[0].estado, "pendiente");
      assert.ok(
        !ops.some(function (o) {
          return o.estado === "rechazada" || o.estado === "conflicto";
        })
      );
      var n = m.srv.llamadas.length;
      for (var i = 0; i < 5; i++) await m.S.sincronizar(); // ticks, señales en tiempo real y escrituras pasan por aquí
      assert.equal(m.srv.llamadas.length, n, "en espera no se llama al servidor");
      m.eventos && m.eventos.online && m.eventos.online();
      await A.reposo(m);
      assert.equal(m.srv.llamadas.length, n, "tampoco con el evento online");
      x.rel.avanzar(400000); // pasó el tope máximo con jitter
      m.srv.falla = null;
      await m.S.sincronizar();
      await A.reposo(m);
      assert.equal(A.ops(m).length, 0, "se envió y salió de la cola al volver el servidor");
      assert.equal(m.srv.ventas, 1);
    }
  );
});
prueba("Fallos repetidos: la espera crece y la operación sigue pendiente; el primer éxito reinicia", async function () {
  var x = await conVenta(CASOS[0][1]),
    m = x.m,
    llamadas = [];
  for (var i = 0; i < 4; i++) {
    x.rel.avanzar(400000);
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await A.reposo(m);
    llamadas.push(m.srv.llamadas.length - n);
    assert.equal(A.ops(m)[0].estado, "pendiente");
  }
  llamadas.forEach(function (k) {
    assert.ok(k >= 1 && k <= 2, "un ciclo por vez: " + k);
  });
  m.srv.falla = null;
  x.rel.avanzar(400000);
  await m.S.sincronizar();
  await A.reposo(m);
  assert.equal(A.ops(m).length, 0);
  A.ventaDe(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await A.asentar(m);
  await A.reposo(m);
  assert.equal(A.ops(m).length, 0, "sin espera residual tras el éxito");
});
prueba("Un rechazo definitivo (22023) sigue siendo rechazo y NO frena los ciclos", async function () {
  var x = await conVenta({ error: { message: "variante invalida", code: "22023" }, status: 400 }),
    m = x.m;
  assert.equal(A.ops(m)[0].estado, "rechazada");
  var n = m.srv.llamadas.length;
  await m.S.sincronizar();
  assert.ok(m.srv.llamadas.length > n, "se sigue sincronizando (lectura de cambios)");
});
prueba("Un ciclo en marcha no se duplica: dos disparos seguidos comparten la misma ejecución", async function () {
  var m = await A.arrancar(A.nuevoMundo({ srv: servidor(), sinCompacto: true }));
  await m.S.sincronizar();
  await A.reposo(m);
  var p1 = m.S.sincronizar(),
    p2 = m.S.sincronizar();
  assert.equal(p1, p2);
  await p1;
});

(async function () {
  var ok = 0,
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n   ") : e));
      mal++;
    }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
