/* =====================================================================
   pruebas/prueba_sync_compacto.js — Compact first sync: client logic with a scripted server (no PostgreSQL)
   The real js/01-almacen.js and js/04-sync-entidad.js (see ayuda_sync_entidad.js). Covers what is hard to provoke on a real
   database: the fallback when routero_sync_compacto does not exist or fails half-way (no stock counted twice), resuming an
   interrupted first sync from the same page, the hand-over to routero_cambios_desde (late rows, tombstones, rows sent twice),
   loading older history (never overwrites newer rows, never counts a movement twice), and the notice for the screens; an old sale
   brought back by the incremental feed is completed through mode 'ventas' (offline: retried; server without it: old behaviour);
   orphan rows keep their newest copy.
   The same flows against the real SQL functions, with thousands of sales: prueba_sync_compacto_pg.js.
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var COMPANY = A.EMP,
  USR = A.USR,
  P1 = A.P1,
  V1 = A.V1,
  C1 = A.C1;
var CORTE = "2026-08-28",
  DESDE = "2026-08-28T04:00:00.000Z",
  CAP = 6;
var VT_VIEJA = "e1000000-0000-4000-8000-000000000001",
  VT_ABIERTA = "e1000000-0000-4000-8000-000000000002",
  VT_NUEVA = "e1000000-0000-4000-8000-000000000003";

/* ---------------- scripted server ---------------- */
function row(entity, id, review, f) {
  return {
    entidad: entity,
    id: id,
    revision: review,
    baja: false,
    fila: Object.assign({ id: id, revision: review, version: 1 }, f),
  };
}
function server() {
  var s = { llamadas: [], rev: CAP, filas: [], desconectado: false, fallar: {} };
  // current state: catalog, a customer, an old paid sale, an old sale that still owes, and the stock movements of V1
  s.filas = [
    row("productos", P1, 1, { datos: { nombre: "Agua", activo: true } }),
    row("variantes", V1, 1, {
      producto_id: P1,
      precio_centavos: 1000,
      activo: true,
      datos: { tamano: "1L", unidades: 12 },
    }),
    row("clientes", C1, 1, { datos: { nombre: "Tienda Uno", activo: true } }),
    row("movimientos", "m-vieja-1", 2, {
      variante_id: V1,
      unidades: 100,
      tipo: "entrada",
      creado_en: "2026-01-01T12:00:00Z",
    }),
    row("ventas", VT_VIEJA, 3, {
      cliente_id: C1,
      ticket: 1,
      total_centavos: 1000,
      subtotal_centavos: 1000,
      estado: "activa",
      creada_en: "2026-02-01T12:00:00Z",
      datos: { fecha: "2026-02-01T12:00:00Z" },
    }),
    row("lineas_venta", "l-vieja", 3, {
      venta_id: VT_VIEJA,
      variante_id: V1,
      cantidad: 5,
      precio_centavos: 200,
      datos: {},
    }),
    row("pagos", "p-vieja", 3, {
      venta_id: VT_VIEJA,
      monto_centavos: 1000,
      recibo: 1,
      estado: "vigente",
      creado_en: "2026-02-01T12:00:00Z",
      datos: { metodo: "Efectivo" },
    }),
    row("movimientos", "m-vieja-2", 4, {
      variante_id: V1,
      unidades: -5,
      tipo: "venta",
      venta_id: VT_VIEJA,
      creado_en: "2026-02-01T12:00:00Z",
    }),
    row("ventas", VT_ABIERTA, 5, {
      cliente_id: C1,
      ticket: 2,
      total_centavos: 3000,
      subtotal_centavos: 3000,
      estado: "activa",
      creada_en: "2026-03-01T12:00:00Z",
      datos: { fecha: "2026-03-01T12:00:00Z" },
    }),
    row("lineas_venta", "l-abierta", 5, {
      venta_id: VT_ABIERTA,
      variante_id: V1,
      cantidad: 1,
      precio_centavos: 3000,
      datos: {},
    }),
    row("pagos", "p-abierta", 5, {
      venta_id: VT_ABIERTA,
      monto_centavos: 1000,
      recibo: 2,
      estado: "vigente",
      creado_en: "2026-03-01T12:00:00Z",
      datos: { metodo: "Efectivo" },
    }),
    row("movimientos", "m-nueva", 6, {
      variante_id: V1,
      unidades: 5,
      tipo: "ajuste",
      creado_en: "2026-11-20T12:00:00Z",
    }),
  ];
  function balance() {
    return {
      entidad: "existencias",
      id: V1,
      revision: CAP,
      baja: false,
      fila: { variante_id: V1, unidades: 95, cargado: true, movimientos: 2, corte: CORTE, tope: CAP },
    };
  }
  function de(ids) {
    return s.filas.filter(function (f) {
      return ids.indexOf(f.id) >= 0;
    });
  }
  // what routero_sync_compacto answers: page 1 = catalog, customer and the open sale; page 2 = stock (aggregate + recent rows)
  var pages = {
    inicial: [
      function () {
        return de([P1, V1, C1, VT_ABIERTA, "l-abierta", "p-abierta"]).concat(s.saldoPrimero ? [balance()] : []);
      },
      function () {
        return (s.saldoPrimero ? [] : [balance()]).concat(de(["m-nueva"]));
      },
    ],
    historial: [
      function () {
        return de([VT_VIEJA, "l-vieja", "p-vieja", VT_ABIERTA, "l-abierta", "p-abierta"]);
      },
      function () {
        return de(["m-vieja-1", "m-vieja-2"]);
      },
    ],
  };
  var profile = {
    id: "pf",
    nombre: "Dueño",
    permisos: [],
    alcance_ventas: "todas",
    pantalla_inicial: "inicio",
    version: 1,
  };
  var H = {
    routero_sync_compacto: function (a) {
      if (a.p_modo === "ventas") {
        // the given sales with all their lines and payments, current state
        if (s.fallar.ventas) return s.fallar.ventas;
        var ids = a.p_ventas || [];
        return {
          data: {
            estado: "ok",
            modo: "ventas",
            tope: s.rev,
            siguiente: null,
            perfil: profile,
            empresa: {},
            cambios: s.filas.filter(function (f) {
              return (
                (f.entidad === "ventas" && ids.indexOf(f.id) >= 0) ||
                ((f.entidad === "lineas_venta" || f.entidad === "pagos") && ids.indexOf(f.fila.venta_id) >= 0)
              );
            }),
          },
        };
      }
      var n = a.p_entidad === "movimientos" ? 1 : 0;
      if (s.fallar[a.p_modo + n]) return s.fallar[a.p_modo + n];
      var changes = pages[a.p_modo][n]();
      if (a.p_limite) changes = changes.slice(0, a.p_limite); // like the real server: at most p_limite rows per page
      return {
        data: {
          estado: "ok",
          modo: a.p_modo,
          tope: CAP,
          corte: CORTE,
          desde: DESDE,
          cambios: changes,
          perfil: profile,
          empresa: {},
          siguiente: n === 0 ? { entidad: "movimientos", despues: null } : null,
          numeracion: a.p_tope === null ? { ticket_max: 2, recibo_max: 2 } : null,
        },
      };
    },
    routero_cambios_desde: function (a) {
      var changes = s.filas.filter(function (f) {
        return f.revision > a.p_revision;
      });
      return {
        data: { estado: "ok", revision: s.rev, hay_mas: false, cambios: changes, perfil: profile, empresa: {} },
      };
    },
  };
  s.cliente = function () {
    return {
      rpc: function (name, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: name, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (!H[name])
              return {
                error: { message: "Could not find the function public." + name, code: "PGRST202" },
                status: 404,
              };
            return H[name](JSON.parse(JSON.stringify(args)));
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
  s.de = function (n) {
    return s.llamadas.filter(function (l) {
      return l.nombre === n;
    });
  };
  return s;
}
function mundo(srv) {
  return A.nuevoMundo({ srv: srv || server() });
}
function stock(m) {
  return m.D.variante(V1).variante.existencias;
}
function st(m) {
  return m.D.cola().compacto[COMPANY + "|" + USR];
}

/* ---------------- tests ---------------- */
var list = [];
function prueba(n, f) {
  list.push([n, f]);
}

prueba(
  "First sync: two pages, opening balance + recent movement = server stock, open sale with its line and payment, cursor = tope",
  async function () {
    var m = await A.arrancar(mundo());
    var initial = m.srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "inicial";
    });
    assert.equal(initial.length, 2);
    assert.equal(initial[1].args.p_tope, CAP);
    assert.equal(initial[1].args.p_corte, CORTE);
    var polling = m.srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "historial";
    });
    assert.equal(polling.length, 1, "one probe for older history");
    assert.equal(polling[0].args.p_limite, 1, "the probe asks for a single row");
    assert.equal(m.srv.de("routero_cambios_desde").length, 1);
    assert.equal(m.srv.de("routero_cambios_desde")[0].args.p_revision, CAP, "hand-over at the snapshot revision");
    assert.equal(stock(m), 100);
    assert.equal(m.D.saldoCliente(C1), 2000);
    assert.ok(!m.D.venta(VT_VIEJA), "the old paid sale stays in the history");
    var balance = m.D.movimientos().filter(function (x) {
      return x.tipo === "saldo";
    });
    assert.equal(balance.length, 1);
    assert.equal(balance[0].cajas, 95);
    assert.equal(m.D.estadoStock(m.D.variante(V1).variante), "ok", "an opening balance with a load counts as loaded");
    assert.ok(m.D.varianteConVentas(V1));
    assert.ok(
      m.D.config().numeracion.proximoTicket > 2 && m.D.config().numeracion.proximoRecibo > 2,
      "provisional numbers after the highest known"
    );
    assert.equal(m.D.cola().cursores[COMPANY + "|" + USR], CAP);
    assert.ok(st(m).terminado);
    A.eq(m.S.historial(), { desde: CORTE, cargando: false });
    assert.match(m.S.avisoHistorial(), /data-historial-cargar/);
    assert.equal(m.S.avisoHistorial("2026-09-01"), "");
    assert.match(m.S.avisoHistorial("2026-08-01"), /Load older history|Cargar historial/);
    await m.S.sincronizar();
    assert.equal(stock(m), 100, "a later sync counts nothing twice");
  }
);

prueba(
  "Failure half-way (an error that is not the network): the cycle fails, no full read; the next cycle resumes the SAME snapshot at page 2 and the opening balance counts once",
  async function () {
    var srv = server();
    srv.saldoPrimero = true;
    srv.fallar.inicial1 = { error: { message: "something broke", code: "XX000" }, status: 400 };
    var m = A.nuevoMundo({ srv: srv });
    await assert.rejects(A.arrancar(m), /something broke/, "the first read is incomplete: opening the company fails");
    assert.ok(st(m) && !st(m).terminado && !st(m).abandonado);
    assert.equal(srv.de("routero_cambios_desde").length, 0, "no second path: the full read is not tried");
    delete srv.fallar.inicial1;
    await m.S.sincronizar();
    assert.ok(st(m).terminado);
    assert.equal(
      srv.de("routero_cambios_desde")[0].args.p_revision,
      CAP,
      "the incremental read starts at the snapshot"
    );
    assert.equal(stock(m), 100, "95 (balance) + 5 (recent), counted once");
  }
);

prueba(
  "Interrupted (offline after page 1): the state stays in memory with the rows; the next sync resumes page 2 of the SAME snapshot",
  async function () {
    var srv = server(),
      m = mundo(srv),
      n = 0;
    var orig = srv.cliente;
    srv.cliente = function () {
      var c = orig();
      var rpc = c.rpc;
      c.rpc = function (name, args) {
        if (name === "routero_sync_compacto" && ++n === 2) srv.desconectado = true;
        return rpc(name, args);
      };
      return c;
    };
    m = A.nuevoMundo({ srv: srv });
    await assert.rejects(A.arrancar(m), /fetch/, "opening the company fails while the first read is incomplete");
    assert.ok(st(m) && !st(m).terminado);
    A.eq(st(m).siguiente, { entidad: "movimientos", despues: null }, "kept in memory with the page");
    assert.equal(
      m.D.cola().cursores[COMPANY + "|" + USR] || 0,
      0,
      "no incremental read applied before the hand-over (offline: the full read failed too)"
    );
    assert.ok(m.D.venta(VT_ABIERTA), "page 1 is on the device");
    srv.desconectado = false;
    await m.S.sincronizar();
    var initial = srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "inicial";
    });
    var last = initial.pop();
    assert.equal(last.args.p_entidad, "movimientos");
    assert.equal(last.args.p_tope, CAP);
    assert.equal(initial.length + 1, 3, "page 1 was not asked again");
    assert.equal(stock(m), 100);
    assert.ok(st(m).terminado);
    assert.equal(m.D.cola().cursores[COMPANY + "|" + USR], CAP);
  }
);

prueba(
  "Only the first compact call fails with a network error (the rest works): the cycle fails, no full read; the next cycle completes the first sync",
  async function () {
    var srv = server();
    srv.fallar.inicial0 = { error: { message: "TypeError: Failed to fetch", code: "" } };
    var m = A.nuevoMundo({ srv: srv });
    await assert.rejects(A.arrancar(m));
    assert.equal(srv.de("routero_cambios_desde").length, 0, "no full read as a second path");
    assert.ok(!st(m), "page 1 never arrived: nothing saved");
    delete srv.fallar.inicial0;
    await m.S.sincronizar();
    assert.ok(st(m).terminado);
    assert.equal(stock(m), 100);
  }
);

prueba("Repeated page (answer applied, then asked again): rows and opening balance are idempotent", async function () {
  var srv = server(),
    m = await A.arrancar(mundo(srv));
  st(m).terminado = false;
  st(m).siguiente = { entidad: "movimientos", despues: null };
  m.D.cola().cursores[COMPANY + "|" + USR] = 0;
  await m.S.sincronizar();
  assert.equal(stock(m), 100);
  assert.equal(m.D.movimientos().length, 2);
});

prueba(
  "Hand-over: a late old-dated movement (revision > tope) is added; a row sent again is not doubled; a tombstone removes the sale",
  async function () {
    var srv = server(),
      m = await A.arrancar(mundo(srv));
    srv.filas.push(
      row("movimientos", "m-tarde", 7, {
        variante_id: V1,
        unidades: 3,
        tipo: "entrada",
        creado_en: "2026-01-15T12:00:00Z",
      })
    );
    srv.filas.push(
      Object.assign(
        {},
        srv.filas.filter(function (f) {
          return f.id === "m-nueva";
        })[0],
        { revision: 8 }
      )
    ); // sent again (as if re-read)
    srv.filas.push(
      row("ventas", VT_NUEVA, 9, {
        cliente_id: C1,
        ticket: 3,
        total_centavos: 500,
        subtotal_centavos: 500,
        estado: "activa",
        creada_en: "2026-11-25T12:00:00Z",
        datos: {},
      })
    );
    srv.rev = 9;
    await m.S.sincronizar();
    assert.equal(stock(m), 103, "the late movement is not covered by the opening balance (revision > tope)");
    assert.ok(m.D.venta(VT_NUEVA));
    srv.filas.push({ entidad: "ventas", id: VT_NUEVA, revision: 10, baja: true, fila: null });
    srv.rev = 10;
    await m.S.sincronizar();
    assert.ok(!m.D.venta(VT_NUEVA), "the tombstone after the snapshot applies");
  }
);

prueba(
  "Hand-over: an OLD paid sale left out of the first sync comes back changed: its lines and payments are fetched (mode 'ventas'), no false balance",
  async function () {
    var srv = server(),
      m = await A.arrancar(mundo(srv));
    assert.ok(!m.D.venta(VT_VIEJA));
    assert.equal(m.D.saldoCliente(C1), 2000);
    // the sale row changes (e.g. the seller's account was deleted and anonymized); its line and payment do not
    var old = srv.filas.filter(function (f) {
      return f.id === VT_VIEJA;
    })[0];
    srv.filas.push(
      Object.assign({}, old, { revision: 7, fila: Object.assign({}, old.fila, { revision: 7, datos: {} }) })
    );
    srv.rev = 7;
    srv.fallar.ventas = { error: { message: "TypeError: Failed to fetch", code: "" } }; // offline right then: nothing is applied
    await m.S.sincronizar();
    assert.equal(m.D.cola().cursores[COMPANY + "|" + USR], CAP, "the page waits: the cursor did not move");
    assert.ok(!m.D.venta(VT_VIEJA));
    delete srv.fallar.ventas;
    await m.S.sincronizar();
    var requested = srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "ventas";
    });
    A.eq(requested.pop().args.p_ventas, [VT_VIEJA]);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(m.D.saldoVenta(m.D.venta(VT_VIEJA)), 0);
    assert.equal(m.D.saldoCliente(C1), 2000, "the paid old sale adds nothing to the balance");
    assert.equal(m.D.cola().cursores[COMPANY + "|" + USR], 7);
    assert.equal(stock(m), 100);
    // a NEW sale (after the cut-off) is not completed: its rows come with it
    var n = srv.de("routero_sync_compacto").length;
    srv.filas.push(
      row("ventas", VT_NUEVA, 8, {
        cliente_id: C1,
        ticket: 3,
        total_centavos: 500,
        subtotal_centavos: 500,
        estado: "activa",
        creada_en: "2026-11-25T12:00:00Z",
        datos: {},
      })
    );
    srv.rev = 8;
    await m.S.sincronizar();
    assert.equal(srv.de("routero_sync_compacto").length, n, "no extra call for a sale since the cut-off");
    // the history later does not duplicate anything
    assert.equal(await m.S.cargarHistorial(), true);
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(stock(m), 100);
  }
);

prueba(
  "Orphan rows: a later copy of a payment whose sale is not on the device replaces the earlier one (a void is not lost)",
  async function () {
    var srv = server(),
      m = await A.arrancar(mundo(srv));
    srv.filas.push(
      row("pagos", "p-vieja", 7, {
        venta_id: VT_VIEJA,
        monto_centavos: 1000,
        recibo: 1,
        estado: "vigente",
        creado_en: "2026-02-01T12:00:00Z",
        datos: {},
      })
    );
    srv.rev = 7;
    await m.S.sincronizar();
    srv.filas.push(
      row("pagos", "p-vieja", 8, {
        venta_id: VT_VIEJA,
        monto_centavos: 1000,
        recibo: 1,
        estado: "anulado",
        anulado_en: "2026-11-26T12:00:00Z",
        creado_en: "2026-02-01T12:00:00Z",
        datos: {},
      })
    );
    srv.rev = 8;
    await m.S.sincronizar();
    var h = m.D.cola().huerfanas.pagos[VT_VIEJA];
    assert.equal(h.length, 1);
    assert.equal(h[0].estado, "anulado", "the newest copy is kept");
  }
);

prueba(
  "Older history on demand: fills the gaps, never replaces a newer row, never counts an old movement twice; the notice goes away",
  async function () {
    var srv = server(),
      m = await A.arrancar(mundo(srv));
    m.D.venta(VT_ABIERTA).version = 7; // newer than the history copy (as if updated by cambios_desde)
    var progress = [];
    var ok = await m.S.cargarHistorial(function (n) {
      progress.push(n);
    });
    assert.equal(ok, true);
    A.eq(progress, [6, 8]);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(m.D.venta(VT_ABIERTA).version, 7, "the sale the device already had is not replaced");
    assert.equal(m.D.pagosDeVenta(VT_ABIERTA).length, 1, "its payment is not duplicated");
    assert.equal(stock(m), 100, "old movements were already in the opening balance");
    A.eq(
      m.D.movimientos()
        .map(function (x) {
          return x.id;
        })
        .sort(),
      ["m-nueva", "m-vieja-1", "m-vieja-2"]
    );
    assert.equal(m.S.historial(), null);
    assert.equal(m.S.avisoHistorial(), "");
    assert.equal(m.D.saldoCliente(C1), 2000);
    var h = srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "historial" && l.args.p_limite !== 1;
    });
    assert.equal(h.length, 2);
    assert.equal(h[0].args.p_tope, CAP);
    assert.equal(h[0].args.p_corte, CORTE);
    assert.equal(await m.S.cargarHistorial(), true, "asking again when complete does nothing");
    assert.equal(
      srv.de("routero_sync_compacto").filter(function (l) {
        return l.args.p_modo === "historial" && l.args.p_limite !== 1;
      }).length,
      2
    );
  }
);

prueba(
  "History interrupted: it resumes from its page; an error is reported and the button can try again",
  async function () {
    var srv = server(),
      m = await A.arrancar(mundo(srv));
    srv.fallar.historial1 = { error: { message: "Failed to fetch", code: "" } };
    await assert.rejects(m.S.cargarHistorial());
    A.eq(st(m).historial.siguiente, { entidad: "movimientos", despues: null });
    assert.ok(m.S.historial(), "still partial");
    delete srv.fallar.historial1;
    assert.equal(await m.S.cargarHistorial(), true);
    assert.equal(
      srv.de("routero_sync_compacto").filter(function (l) {
        return l.args.p_modo === "historial" && !l.args.p_entidad && l.args.p_limite !== 1;
      }).length,
      1,
      "page 1 was not asked again"
    );
    assert.equal(stock(m), 100);
  }
);

prueba(
  "A company with nothing older than the cut-off: the one-row probe finds nothing, so there is no older-history notice",
  async function () {
    var srv = server();
    // what the server answers when no row is older than the cut-off
    srv.fallar.historial0 = {
      data: { estado: "ok", modo: "historial", tope: CAP, corte: CORTE, desde: DESDE, cambios: [], siguiente: null },
    };
    var m = await A.arrancar(mundo(srv));
    assert.ok(st(m).terminado);
    assert.equal(m.S.historial(), null, "nothing older: the history is complete");
    assert.equal(m.S.avisoHistorial(), "");
    var n = srv.de("routero_sync_compacto").length;
    await m.S.sincronizar();
    assert.equal(srv.de("routero_sync_compacto").length, n, "the probe is not repeated");
  }
);

prueba(
  "A device that already has server rows (cursor 0 again after a profile change) keeps the full read: no opening balance on top",
  async function () {
    var srv = server();
    var m = await A.arrancar(A.nuevoMundo({ srv: srv, sinCompacto: true })); // a full read: the device has server rows
    delete m.ctx.ROUTERO_SIN_COMPACTO;
    m.D.cola().cursores[COMPANY + "|" + USR] = 0;
    var before = srv.de("routero_sync_compacto").length;
    await m.S.sincronizar();
    assert.equal(stock(m), 100);
    assert.equal(srv.de("routero_sync_compacto").length, before, "no compact call for a device with server rows");
  }
);

prueba("ROUTERO_SIN_COMPACTO (tests and emergencies) keeps the full read", async function () {
  var srv = server(),
    m = A.nuevoMundo({ srv: srv, sinCompacto: true });
  await A.arrancar(m);
  assert.equal(srv.de("routero_sync_compacto").length, 0);
  assert.equal(stock(m), 100);
  assert.ok(m.D.venta(VT_VIEJA));
});

(async function () {
  var ok = 0,
    bad = 0;
  for (var i = 0; i < list.length; i++) {
    try {
      await list[i][1]();
      console.log("✓ " + list[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + list[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n     ") : e));
      bad++;
    }
  }
  console.log(ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
