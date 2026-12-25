/* =====================================================================
   tests/test_retries.js — Backoff on server overload (pure Node)
   Usage: node tests/test_retries.js
   Covers LP.util.isOverload / indicatedWait / createRetries (js/02-util.js) and that a 504, a 57014 or a 429 when sending a
   queued operation leaves it "pendiente" (never "rechazada"), slows the following cycles and is resent by itself when the
   wait ends (js/04-entity-sync.js).
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var A = require("./helper_entity_sync.js");
var queue = [];
function test(name, fn) {
  queue.push([name, fn]);
}

var ctxU = { Date: Date, Math: Math, Intl: Intl, console: console };
ctxU.window = ctxU;
vm.createContext(ctxU);
require("./helper_i18n").preparar(ctxU);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-util.js"), "utf8"), ctxU, {
  filename: "js/02-util.js",
});
var U = ctxU.LP.util;

test("Classification: 429/502/503/504/520-524, 57014, PGRST003 and timeouts are overload", function () {
  [429, 502, 503, 504, 520, 521, 522, 523, 524].forEach(function (s) {
    assert.ok(U.isOverload({ status: s, code: "" }), "HTTP " + s);
  });
  assert.ok(U.isOverload({ code: "57014", status: 500, message: "canceling statement due to statement timeout" }));
  assert.ok(U.isOverload({ code: "57014" }));
  assert.ok(U.isOverload({ code: "PGRST003", status: 504 }));
  assert.ok(U.isOverload({ name: "TimeoutError", message: "signal timed out" }));
  assert.ok(U.isOverload({ name: "AbortError", message: "aborted" }));
  assert.ok(U.isOverload({ code: "", message: "TimeoutError: The operation was aborted due to timeout" }));
});
test("Classification: rejections, session, conflicts and common errors are NOT overload", function () {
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
    assert.equal(U.isOverload(e), false, JSON.stringify(e));
  });
});
test("Growth: 2×, from the base, capped at 5 min", function () {
  var t = 0,
    r = U.createRetries({
      base: 20000,
      jitter: 0,
      ahora: function () {
        return t;
      },
    });
  var expected = [40000, 80000, 160000, 300000, 300000, 300000];
  expected.forEach(function (ms, i) {
    assert.equal(r.fallo({ status: 504 }), ms, "fallo " + (i + 1));
  });
  assert.equal(r.fallos(), 6);
});
test("Jitter: exactly ±20 % at the random extremes and always within the band", function () {
  var t = 0,
    az = 0,
    r = U.createRetries({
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
  var r2 = U.createRetries({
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
test("Backoff: enEspera/restante follow the clock and the first success resets", function () {
  var t = 1000,
    r = U.createRetries({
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
  assert.equal(r.fallo({ status: 504 }), 40000, "after success it starts over");
});
test("An error that is not overload schedules no wait and does not count", function () {
  var r = U.createRetries({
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
test("Retry-After: seconds, HTTP date and Headers object; it wins if larger, capped at 10 min", function () {
  assert.equal(U.indicatedWait({ retryAfter: "120" }), 120000);
  assert.equal(U.indicatedWait({ headers: { "retry-after": "7" } }), 7000);
  assert.equal(
    U.indicatedWait({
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
  var date = new Date(Date.now() + 90000).toUTCString(),
    ms = U.indicatedWait({ retryAfter: date });
  assert.ok(ms > 85000 && ms <= 90000, "fecha HTTP: " + ms);
  assert.equal(U.indicatedWait({}), 0);
  assert.equal(U.indicatedWait({ retryAfter: "abc" }), 0);
  assert.equal(U.indicatedWait({ retryAfter: "-3" }), 0);
  var t = 0,
    r = U.createRetries({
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

/* ---------------- With the real app: minimal server with injectable failures ---------------- */
var P1 = A.P1,
  V1 = A.V1,
  C1 = A.C1,
  COMPANY = A.EMP;
function server() {
  var s = { llamadas: [], opIds: [], falla: null, ventas: 0 };
  var rows = [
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
      rpc: function (name, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push(name);
            if (args.p_op) s.opIds.push(args.p_op);
            if (name === "routero_cambios_desde" && s.lecturaFalla)
              return Object.assign({ data: null }, s.lecturaFalla);
            if (name === "routero_cambios_desde")
              return {
                data: { estado: "ok", revision: 3, hay_mas: false, cambios: args.p_revision >= 3 ? [] : rows },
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
function clock(m) {
  // fake clock inside the isolated context (the helper reads Date.now() on every query)
  var Real = m.ctx.Date,
    now = Date.now(),
    F = function () {
      return new (Function.prototype.bind.apply(Real, [null].concat([].slice.call(arguments))))();
    };
  F.prototype = Real.prototype;
  F.UTC = Real.UTC;
  F.parse = Real.parse;
  F.now = function () {
    return now;
  };
  m.ctx.Date = F;
  return {
    avanzar: function (ms) {
      now += ms;
    },
  };
}
async function withSale(fails) {
  var m = await A.arrancar(A.nuevoMundo({ srv: server(), sinCompacto: true }));
  await m.S.sincronizar();
  await A.reposo(m);
  var rel = clock(m);
  m.srv.falla = fails;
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
  test(
    "Al enviar: " + c[0] + " deja la operación pendiente (no rechazada) y frena los ciclos siguientes",
    async function () {
      var x = await withSale(c[1]),
        m = x.m,
        ops = A.ops(m);
      assert.equal(ops.length, 1, "the operation stays in the queue");
      assert.equal(ops[0].estado, "pendiente");
      assert.ok(
        !ops.some(function (o) {
          return o.estado === "rechazada" || o.estado === "conflicto";
        })
      );
      var n = m.srv.llamadas.length;
      for (var i = 0; i < 5; i++) await m.S.sincronizar(); // ticks, realtime signals and writes go through here
      assert.equal(m.srv.llamadas.length, n, "while waiting the server is not called");
      m.eventos && m.eventos.online && m.eventos.online();
      await A.reposo(m);
      assert.equal(m.srv.llamadas.length, n, "not even with the online event");
      x.rel.avanzar(400000); // went past the maximum cap with jitter
      m.srv.falla = null;
      await m.S.sincronizar();
      await A.reposo(m);
      assert.equal(A.ops(m).length, 0, "it was sent and left the queue when the server came back");
      assert.equal(m.srv.ventas, 1);
    }
  );
});
test("Repeated failures: the wait grows and the operation stays pending; the first success resets", async function () {
  var x = await withSale(CASOS[0][1]),
    m = x.m,
    calls = [];
  for (var i = 0; i < 4; i++) {
    x.rel.avanzar(400000);
    var n = m.srv.llamadas.length;
    await m.S.sincronizar();
    await A.reposo(m);
    calls.push(m.srv.llamadas.length - n);
    assert.equal(A.ops(m)[0].estado, "pendiente");
  }
  calls.forEach(function (k) {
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
  assert.equal(A.ops(m).length, 0, "no leftover wait after success");
});
test("A final rejection (22023) is still a rejection and does NOT slow down the cycles", async function () {
  var x = await withSale({ error: { message: "variante invalida", code: "22023" }, status: 400 }),
    m = x.m;
  assert.equal(A.ops(m)[0].estado, "rechazada");
  var n = m.srv.llamadas.length;
  await m.S.sincronizar();
  assert.ok(m.srv.llamadas.length > n, "syncing continues (reading changes)");
});
test("A running cycle is not duplicated: two triggers in a row share the same run", async function () {
  var m = await A.arrancar(A.nuevoMundo({ srv: server(), sinCompacto: true }));
  await m.S.sincronizar();
  await A.reposo(m);
  var p1 = m.S.sincronizar(),
    p2 = m.S.sincronizar();
  assert.equal(p1, p2);
  await p1;
});

/* ---------------- The refused sale is resent by itself (nobody touches the device) ---------------- */
// Timers of the resend's size (the shortest wait is 32 s) are kept in a list and fired by hand; the rest run for real.
function waits(m, rel) {
  var list = [],
    set = m.ctx.setTimeout,
    clear = m.ctx.clearTimeout;
  m.ctx.setTimeout = function (fn, ms) {
    if (!(ms >= 20000)) return set.apply(null, arguments);
    var t = { fn: fn, ms: ms };
    list.push(t);
    return t;
  };
  m.ctx.clearTimeout = function (t) {
    if (list.indexOf(t) >= 0) list.splice(list.indexOf(t), 1);
    else clear(t);
  };
  return {
    list: list,
    fire: async function () {
      var t = list.shift();
      rel.avanzar(t.ms);
      t.fn();
      await A.reposo(m);
    },
  };
}
async function withWaits() {
  var m = await A.arrancar(A.nuevoMundo({ srv: server(), sinCompacto: true }));
  await m.S.sincronizar();
  await A.reposo(m);
  var rel = clock(m);
  return { m: m, rel: rel, w: waits(m, rel) };
}
async function sell(m) {
  A.ventaDe(m, 1, { pago: { metodo: "Efectivo", recibido: 100 } });
  await A.asentar(m);
  await A.reposo(m);
}
test("A refused sale is resent by itself, once and with the same op_id, when the wait ends", async function () {
  var x = await withWaits(),
    m = x.m;
  m.srv.falla = CASOS[0][1];
  await sell(m);
  assert.equal(x.w.list.length, 1, "one timer");
  assert.ok(x.w.list[0].ms >= 32000 && x.w.list[0].ms <= 48000, "the backoff's own wait: " + x.w.list[0].ms);
  for (var i = 0; i < 5; i++) await m.S.sincronizar();
  assert.equal(x.w.list.length, 1, "other triggers during the wait don't add timers");
  m.srv.falla = null;
  await x.w.fire();
  assert.equal(m.srv.ventas, 1);
  assert.equal(A.ops(m).length, 0);
  assert.equal(m.srv.opIds.length, 2);
  assert.equal(m.srv.opIds[0], m.srv.opIds[1], "same op_id: the server can't register the sale twice");
  assert.equal(x.w.list.length, 0, "nothing left scheduled");
});
test("If the server keeps refusing, each resend waits longer and the sale stays pending", async function () {
  var x = await withWaits(),
    m = x.m,
    seen = [];
  m.srv.falla = CASOS[0][1];
  await sell(m);
  for (var i = 0; i < 4; i++) {
    seen.push(x.w.list[0].ms);
    await x.w.fire();
    assert.equal(x.w.list.length, 1);
    assert.equal(A.ops(m)[0].estado, "pendiente");
  }
  assert.ok(seen[1] > seen[0] && seen[2] > seen[1] && seen[3] > seen[2], seen.join(" < "));
  assert.equal(m.srv.opIds.length, 5, "one attempt per wait");
});
test("Overload with nothing unsent sets no timer; a sale made during the wait does", async function () {
  var x = await withWaits(),
    m = x.m;
  m.srv.lecturaFalla = CASOS[0][1];
  await m.S.sincronizar();
  await A.reposo(m);
  assert.equal(x.w.list.length, 0, "reading is not retried on a timer");
  m.srv.lecturaFalla = null;
  await sell(m);
  assert.equal(m.srv.ventas, 0, "it respects the wait");
  assert.equal(x.w.list.length, 1);
  await x.w.fire();
  assert.equal(m.srv.ventas, 1);
});
test("A final rejection is not resent", async function () {
  var x = await withWaits();
  x.m.srv.falla = { error: { message: "variante invalida", code: "22023" }, status: 400 };
  await sell(x.m);
  assert.equal(A.ops(x.m)[0].estado, "rechazada");
  assert.equal(x.w.list.length, 0);
});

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
