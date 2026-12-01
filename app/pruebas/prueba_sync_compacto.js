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
var EMP = A.EMP,
  USR = A.USR,
  P1 = A.P1,
  V1 = A.V1,
  C1 = A.C1;
var CORTE = "2026-08-28",
  DESDE = "2026-08-28T04:00:00.000Z",
  TOPE = 6;
var VT_VIEJA = "e1000000-0000-4000-8000-000000000001",
  VT_ABIERTA = "e1000000-0000-4000-8000-000000000002",
  VT_NUEVA = "e1000000-0000-4000-8000-000000000003";

/* ---------------- scripted server ---------------- */
function fila(entidad, id, revision, f) {
  return {
    entidad: entidad,
    id: id,
    revision: revision,
    baja: false,
    fila: Object.assign({ id: id, revision: revision, version: 1 }, f),
  };
}
function servidor() {
  var s = { llamadas: [], rev: TOPE, filas: [], desconectado: false, fallar: {}, sinFuncion: false };
  // current state: catalog, a customer, an old paid sale, an old sale that still owes, and the stock movements of V1
  s.filas = [
    fila("productos", P1, 1, { datos: { nombre: "Agua", activo: true } }),
    fila("variantes", V1, 1, {
      producto_id: P1,
      precio_centavos: 1000,
      activo: true,
      datos: { tamano: "1L", unidades: 12 },
    }),
    fila("clientes", C1, 1, { datos: { nombre: "Tienda Uno", activo: true } }),
    fila("movimientos", "m-vieja-1", 2, {
      variante_id: V1,
      unidades: 100,
      tipo: "entrada",
      creado_en: "2026-01-01T12:00:00Z",
    }),
    fila("ventas", VT_VIEJA, 3, {
      cliente_id: C1,
      ticket: 1,
      total_centavos: 1000,
      subtotal_centavos: 1000,
      estado: "activa",
      creada_en: "2026-02-01T12:00:00Z",
      datos: { fecha: "2026-02-01T12:00:00Z" },
    }),
    fila("lineas_venta", "l-vieja", 3, {
      venta_id: VT_VIEJA,
      variante_id: V1,
      cantidad: 5,
      precio_centavos: 200,
      datos: {},
    }),
    fila("pagos", "p-vieja", 3, {
      venta_id: VT_VIEJA,
      monto_centavos: 1000,
      recibo: 1,
      estado: "vigente",
      creado_en: "2026-02-01T12:00:00Z",
      datos: { metodo: "Efectivo" },
    }),
    fila("movimientos", "m-vieja-2", 4, {
      variante_id: V1,
      unidades: -5,
      tipo: "venta",
      venta_id: VT_VIEJA,
      creado_en: "2026-02-01T12:00:00Z",
    }),
    fila("ventas", VT_ABIERTA, 5, {
      cliente_id: C1,
      ticket: 2,
      total_centavos: 3000,
      subtotal_centavos: 3000,
      estado: "activa",
      creada_en: "2026-03-01T12:00:00Z",
      datos: { fecha: "2026-03-01T12:00:00Z" },
    }),
    fila("lineas_venta", "l-abierta", 5, {
      venta_id: VT_ABIERTA,
      variante_id: V1,
      cantidad: 1,
      precio_centavos: 3000,
      datos: {},
    }),
    fila("pagos", "p-abierta", 5, {
      venta_id: VT_ABIERTA,
      monto_centavos: 1000,
      recibo: 2,
      estado: "vigente",
      creado_en: "2026-03-01T12:00:00Z",
      datos: { metodo: "Efectivo" },
    }),
    fila("movimientos", "m-nueva", 6, {
      variante_id: V1,
      unidades: 5,
      tipo: "ajuste",
      creado_en: "2026-11-20T12:00:00Z",
    }),
  ];
  function saldo() {
    return {
      entidad: "existencias",
      id: V1,
      revision: TOPE,
      baja: false,
      fila: { variante_id: V1, unidades: 95, cargado: true, movimientos: 2, corte: CORTE, tope: TOPE },
    };
  }
  function de(ids) {
    return s.filas.filter(function (f) {
      return ids.indexOf(f.id) >= 0;
    });
  }
  // what routero_sync_compacto answers: page 1 = catalog, customer and the open sale; page 2 = stock (aggregate + recent rows)
  var paginas = {
    inicial: [
      function () {
        return de([P1, V1, C1, VT_ABIERTA, "l-abierta", "p-abierta"]).concat(s.saldoPrimero ? [saldo()] : []);
      },
      function () {
        return (s.saldoPrimero ? [] : [saldo()]).concat(de(["m-nueva"]));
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
  var perfil = {
    id: "pf",
    nombre: "Dueño",
    permisos: [],
    alcance_ventas: "todas",
    pantalla_inicial: "inicio",
    version: 1,
  };
  var H = {
    routero_sync_compacto: function (a) {
      if (s.sinFuncion)
        return {
          error: { message: "Could not find the function public.routero_sync_compacto", code: "PGRST202" },
          status: 404,
        };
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
            perfil: perfil,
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
      var cambios = paginas[a.p_modo][n]();
      return {
        data: {
          estado: "ok",
          modo: a.p_modo,
          tope: TOPE,
          corte: CORTE,
          desde: DESDE,
          cambios: cambios,
          perfil: perfil,
          empresa: {},
          siguiente: n === 0 ? { entidad: "movimientos", despues: null } : null,
          numeracion: a.p_tope === null ? { ticket_max: 2, recibo_max: 2 } : null,
        },
      };
    },
    routero_cambios_desde: function (a) {
      var cambios = s.filas.filter(function (f) {
        return f.revision > a.p_revision;
      });
      return { data: { estado: "ok", revision: s.rev, hay_mas: false, cambios: cambios, perfil: perfil, empresa: {} } };
    },
  };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (!H[nombre])
              return {
                error: { message: "Could not find the function public." + nombre, code: "PGRST202" },
                status: 404,
              };
            return H[nombre](JSON.parse(JSON.stringify(args)));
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
  return A.nuevoMundo({ srv: srv || servidor() });
}
function existencias(m) {
  return m.D.variante(V1).variante.existencias;
}
function st(m) {
  return m.D.cola().compacto[EMP + "|" + USR];
}

/* ---------------- tests ---------------- */
var lista = [];
function prueba(n, f) {
  lista.push([n, f]);
}

prueba(
  "First sync: two pages, opening balance + recent movement = server stock, open sale with its line and payment, cursor = tope",
  async function () {
    var m = await A.arrancar(mundo());
    assert.equal(m.srv.de("routero_sync_compacto").length, 2);
    assert.equal(m.srv.de("routero_sync_compacto")[1].args.p_tope, TOPE);
    assert.equal(m.srv.de("routero_sync_compacto")[1].args.p_corte, CORTE);
    assert.equal(m.srv.de("routero_cambios_desde").length, 1);
    assert.equal(m.srv.de("routero_cambios_desde")[0].args.p_revision, TOPE, "hand-over at the snapshot revision");
    assert.equal(existencias(m), 100);
    assert.equal(m.D.saldoCliente(C1), 2000);
    assert.ok(!m.D.venta(VT_VIEJA), "the old paid sale stays in the history");
    var saldo = m.D.movimientos().filter(function (x) {
      return x.tipo === "saldo";
    });
    assert.equal(saldo.length, 1);
    assert.equal(saldo[0].cajas, 95);
    assert.equal(m.D.estadoStock(m.D.variante(V1).variante), "ok", "an opening balance with a load counts as loaded");
    assert.ok(m.D.varianteUsada(V1));
    assert.ok(
      m.D.config().numeracion.proximoTicket > 2 && m.D.config().numeracion.proximoRecibo > 2,
      "provisional numbers after the highest known"
    );
    assert.equal(m.D.cola().cursores[EMP + "|" + USR], TOPE);
    assert.ok(st(m).terminado);
    A.eq(m.S.historial(), { desde: CORTE, cargando: false });
    assert.match(m.S.avisoHistorial(), /data-historial-cargar/);
    assert.equal(m.S.avisoHistorial("2026-09-01"), "");
    assert.match(m.S.avisoHistorial("2026-08-01"), /Load older history|Cargar historial/);
    await m.S.sincronizar();
    assert.equal(existencias(m), 100, "a later sync counts nothing twice");
  }
);

prueba(
  "Deploy order: without routero_sync_compacto (404 PGRST202) the full read from revision 0, and it is not asked again",
  async function () {
    var srv = servidor();
    srv.sinFuncion = true;
    var m = await A.arrancar(mundo(srv));
    assert.equal(srv.de("routero_cambios_desde")[0].args.p_revision, 0);
    assert.equal(existencias(m), 100);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.D.movimientos().length, 3);
    assert.equal(m.S.historial(), null, "a full read has the whole history: no notice");
    await m.S.sincronizar();
    await m.S.sincronizar();
    assert.equal(srv.de("routero_sync_compacto").length, 1);
  }
);

prueba(
  "Failure half-way (an error that is not the network): the full read from 0; the opening balance already applied is not counted twice",
  async function () {
    var srv = servidor();
    srv.saldoPrimero = true;
    srv.fallar.inicial1 = { error: { message: "something broke", code: "XX000" }, status: 400 };
    var m = await A.arrancar(mundo(srv));
    assert.ok(st(m).abandonado);
    assert.ok(
      srv.de("routero_sync_compacto")[0] &&
        srv.llamadas.indexOf(srv.de("routero_cambios_desde")[0]) >
          srv.llamadas.indexOf(srv.de("routero_sync_compacto")[1]),
      "page 1 (with the balance) applied, page 2 failed, then the full read"
    );
    assert.equal(srv.de("routero_cambios_desde")[0].args.p_revision, 0);
    assert.equal(existencias(m), 100, "95 (balance) + 5 (recent); the two old movements only join the list");
    A.eq(
      m.D.movimientos()
        .map(function (x) {
          return x.id;
        })
        .sort(),
      ["m-nueva", "m-vieja-1", "m-vieja-2"],
      "the full read completed the history: no opening balance left"
    );
    assert.ok(
      m.D.movimientos().filter(function (x) {
        return x.enSaldo;
      }).length === 2
    );
    assert.equal(m.S.historial(), null);
    assert.ok(m.D.venta(VT_VIEJA));
    await m.S.sincronizar();
    assert.equal(srv.de("routero_sync_compacto").length, 2, "no compact call after the failure");
    assert.equal(existencias(m), 100);
  }
);

prueba(
  "Interrupted (offline after page 1): the state is saved with the rows; the next sync resumes page 2 of the SAME snapshot",
  async function () {
    var srv = servidor(),
      m = mundo(srv),
      n = 0;
    var orig = srv.cliente;
    srv.cliente = function () {
      var c = orig();
      var rpc = c.rpc;
      c.rpc = function (nombre, args) {
        if (nombre === "routero_sync_compacto" && ++n === 2) srv.desconectado = true;
        return rpc(nombre, args);
      };
      return c;
    };
    m = A.nuevoMundo({ srv: srv });
    await A.arrancar(m);
    assert.ok(st(m) && !st(m).terminado);
    A.eq(st(m).siguiente, { entidad: "movimientos", despues: null });
    A.eq(
      m.idb.kv.get("cola").compacto[EMP + "|" + USR].siguiente,
      { entidad: "movimientos", despues: null },
      "saved in IndexedDB with the page"
    );
    assert.equal(
      m.D.cola().cursores[EMP + "|" + USR] || 0,
      0,
      "no incremental read applied before the hand-over (offline: the full read failed too)"
    );
    assert.ok(m.D.venta(VT_ABIERTA), "page 1 is on the device");
    srv.desconectado = false;
    await m.S.sincronizar();
    var ult = srv.de("routero_sync_compacto").pop();
    assert.equal(ult.args.p_entidad, "movimientos");
    assert.equal(ult.args.p_tope, TOPE);
    assert.equal(srv.de("routero_sync_compacto").length, 3, "page 1 was not asked again");
    assert.equal(existencias(m), 100);
    assert.ok(st(m).terminado);
    assert.equal(m.D.cola().cursores[EMP + "|" + USR], TOPE);
  }
);

prueba(
  "Only the compact call times out (network-like error, the rest works): the full read in the same cycle, stock right",
  async function () {
    var srv = servidor();
    srv.fallar.inicial0 = { error: { message: "AbortError: The operation was aborted due to timeout", code: "" } };
    var m = await A.arrancar(mundo(srv));
    assert.equal(srv.de("routero_cambios_desde")[0].args.p_revision, 0);
    assert.equal(existencias(m), 100);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.S.historial(), null);
    await m.S.sincronizar();
    assert.equal(srv.de("routero_sync_compacto").length, 1, "a device with server rows does not try it again");
  }
);

prueba("Repeated page (answer applied, then asked again): rows and opening balance are idempotent", async function () {
  var srv = servidor(),
    m = await A.arrancar(mundo(srv));
  st(m).terminado = false;
  st(m).siguiente = { entidad: "movimientos", despues: null };
  m.D.cola().cursores[EMP + "|" + USR] = 0;
  await m.S.sincronizar();
  assert.equal(existencias(m), 100);
  assert.equal(m.D.movimientos().length, 2);
});

prueba(
  "Hand-over: a late old-dated movement (revision > tope) is added; a row sent again is not doubled; a tombstone removes the sale",
  async function () {
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    srv.filas.push(
      fila("movimientos", "m-tarde", 7, {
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
      fila("ventas", VT_NUEVA, 9, {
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
    assert.equal(existencias(m), 103, "the late movement is not covered by the opening balance (revision > tope)");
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
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    assert.ok(!m.D.venta(VT_VIEJA));
    assert.equal(m.D.saldoCliente(C1), 2000);
    // the sale row changes (e.g. the seller's account was deleted and anonymized); its line and payment do not
    var vieja = srv.filas.filter(function (f) {
      return f.id === VT_VIEJA;
    })[0];
    srv.filas.push(
      Object.assign({}, vieja, { revision: 7, fila: Object.assign({}, vieja.fila, { revision: 7, datos: {} }) })
    );
    srv.rev = 7;
    srv.fallar.ventas = { error: { message: "TypeError: Failed to fetch", code: "" } }; // offline right then: nothing is applied
    await m.S.sincronizar();
    assert.equal(m.D.cola().cursores[EMP + "|" + USR], TOPE, "the page waits: the cursor did not move");
    assert.ok(!m.D.venta(VT_VIEJA));
    delete srv.fallar.ventas;
    await m.S.sincronizar();
    var pedidas = srv.de("routero_sync_compacto").filter(function (l) {
      return l.args.p_modo === "ventas";
    });
    A.eq(pedidas.pop().args.p_ventas, [VT_VIEJA]);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(m.D.saldoVenta(m.D.venta(VT_VIEJA)), 0);
    assert.equal(m.D.saldoCliente(C1), 2000, "the paid old sale adds nothing to the balance");
    assert.equal(m.D.cola().cursores[EMP + "|" + USR], 7);
    assert.equal(existencias(m), 100);
    // a NEW sale (after the cut-off) is not completed: its rows come with it
    var n = srv.de("routero_sync_compacto").length;
    srv.filas.push(
      fila("ventas", VT_NUEVA, 8, {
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
    assert.equal(existencias(m), 100);
  }
);

prueba(
  "Hand-over without mode 'ventas' on the server (rolled back): the changed old sale is applied as before and the history completes it",
  async function () {
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    var vieja = srv.filas.filter(function (f) {
      return f.id === VT_VIEJA;
    })[0];
    srv.filas.push(Object.assign({}, vieja, { revision: 7 }));
    srv.rev = 7;
    srv.fallar.ventas = { error: { message: "Could not find the function", code: "PGRST202" }, status: 404 };
    await m.S.sincronizar();
    assert.equal(m.D.cola().cursores[EMP + "|" + USR], 7, "the sync is not blocked");
    assert.ok(m.D.venta(VT_VIEJA));
    delete srv.fallar.ventas;
    assert.equal(await m.S.cargarHistorial(), true);
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(m.D.saldoCliente(C1), 2000);
  }
);

prueba(
  "Orphan rows: a later copy of a payment whose sale is not on the device replaces the earlier one (a void is not lost)",
  async function () {
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    srv.filas.push(
      fila("pagos", "p-vieja", 7, {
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
      fila("pagos", "p-vieja", 8, {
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
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    m.D.venta(VT_ABIERTA).version = 7; // newer than the history copy (as if updated by cambios_desde)
    var progreso = [];
    var ok = await m.S.cargarHistorial(function (n) {
      progreso.push(n);
    });
    assert.equal(ok, true);
    A.eq(progreso, [6, 8]);
    assert.ok(m.D.venta(VT_VIEJA));
    assert.equal(m.D.venta(VT_VIEJA).lineas.length, 1);
    assert.equal(m.D.pagosDeVenta(VT_VIEJA).length, 1);
    assert.equal(m.D.venta(VT_ABIERTA).version, 7, "the sale the device already had is not replaced");
    assert.equal(m.D.pagosDeVenta(VT_ABIERTA).length, 1, "its payment is not duplicated");
    assert.equal(existencias(m), 100, "old movements were already in the opening balance");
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
      return l.args.p_modo === "historial";
    });
    assert.equal(h.length, 2);
    assert.equal(h[0].args.p_tope, TOPE);
    assert.equal(h[0].args.p_corte, CORTE);
    assert.equal(await m.S.cargarHistorial(), true, "asking again when complete does nothing");
    assert.equal(
      srv.de("routero_sync_compacto").filter(function (l) {
        return l.args.p_modo === "historial";
      }).length,
      2
    );
  }
);

prueba(
  "History interrupted: it resumes from its page; an error is reported and the button can try again",
  async function () {
    var srv = servidor(),
      m = await A.arrancar(mundo(srv));
    srv.fallar.historial1 = { error: { message: "Failed to fetch", code: "" } };
    await assert.rejects(m.S.cargarHistorial());
    A.eq(st(m).historial.siguiente, { entidad: "movimientos", despues: null });
    assert.ok(m.S.historial(), "still partial");
    delete srv.fallar.historial1;
    assert.equal(await m.S.cargarHistorial(), true);
    assert.equal(
      srv.de("routero_sync_compacto").filter(function (l) {
        return l.args.p_modo === "historial" && !l.args.p_entidad;
      }).length,
      1,
      "page 1 was not asked again"
    );
    assert.equal(existencias(m), 100);
  }
);

prueba(
  "A device that already has server rows (cursor 0 again after a profile change) keeps the full read: no opening balance on top",
  async function () {
    var srv = servidor();
    srv.sinFuncion = true;
    var m = await A.arrancar(mundo(srv));
    srv.sinFuncion = false;
    m.D.cola().cursores[EMP + "|" + USR] = 0;
    var antes = srv.de("routero_sync_compacto").length;
    await m.S.sincronizar();
    assert.equal(existencias(m), 100);
    assert.equal(srv.de("routero_sync_compacto").length, antes, "no compact call for a device with server rows");
  }
);

prueba("ROUTERO_SIN_COMPACTO (tests and emergencies) keeps the full read", async function () {
  var srv = servidor(),
    m = A.nuevoMundo({ srv: srv, sinCompacto: true });
  await A.arrancar(m);
  assert.equal(srv.de("routero_sync_compacto").length, 0);
  assert.equal(existencias(m), 100);
  assert.ok(m.D.venta(VT_VIEJA));
});

(async function () {
  var ok = 0,
    mal = 0;
  for (var i = 0; i < lista.length; i++) {
    try {
      await lista[i][1]();
      console.log("✓ " + lista[i][0]);
      ok++;
    } catch (e) {
      console.log(
        "✗ " + lista[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n     ") : e)
      );
      mal++;
    }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
