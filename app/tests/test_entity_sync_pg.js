/* =====================================================================
   tests/test_entity_sync_pg.js — Per-entity sync against REAL PostgreSQL with the v2 schema
   Usage: PGURL=postgres://user:password@localhost:5432 node tests/test_entity_sync_pg.js
   Without PGURL it's skipped (run.js skips it). NEVER point PGURL at a real Supabase: it creates and drops a database.
   The real files js/01-store.js and js/04-entity-sync.js talk to the real SQL functions
   (routero_venta_confirmar, routero_abono_registrar, routero_venta_anular, routero_ruta_guardar,
   routero_aplicar, routero_variante_guardar, routero_inventario_registrar, routero_camion_guardar, routero_choferes
   and routero_cambios_desde) through psql, with the "authenticated" role and the
   device's user in request.jwt.claim.sub. Several devices (owner, seller, driver) with their fake IndexedDB.
   ===================================================================== */
"use strict";
var PGURL = process.env.PGURL;
if (!PGURL) {
  console.log("(skipped: PGURL is missing, test against real PostgreSQL)");
  process.exit(0);
}
var cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
var A = require("./helper_entity_sync.js");
var ROOT = path.join(__dirname, ".."),
  BD = "lp_sync_entidad_" + process.pid;
var COMPANY = A.EMP,
  P1 = A.P1,
  V1 = A.V1,
  C1 = A.C1,
  CAM = A.CAM,
  USR = A.USR;
var VEND = "a0000000-0000-4000-8000-000000000002",
  CHOF = A.CHO,
  CHOF2 = "a0000000-0000-4000-8000-0000000000c6",
  DESP = "a0000000-0000-4000-8000-0000000000d2";

/* ---------------- psql ---------------- */
function psql(url, sql, vars, entry) {
  return new Promise(function (ok, bad) {
    var args = ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
    Object.keys(vars || {}).forEach(function (k) {
      args.push("-v", k + "=" + vars[k]);
    });
    args.push(url);
    var p = cp.spawn("psql", args),
      out = "",
      err = "";
    p.stdout.on("data", function (d) {
      out += d;
    });
    p.stderr.on("data", function (d) {
      err += d;
    });
    p.on("close", function (code) {
      code === 0 ? ok(out) : bad(Object.assign(new Error(err.trim()), { stderr: err }));
    });
    p.stdin.end(sql);
  });
}
function baseUrl(db) {
  return PGURL.replace(/\/$/, "") + "/" + db;
}
async function query(sql) {
  return (await psql(baseUrl(BD), sql)).trim();
}
async function number(sql) {
  return Number(await query(sql));
}

var FIRMAS = {
  routero_aplicar: {
    p_empresa: "uuid",
    p_op: "uuid",
    p_entidad: "text",
    p_id: "uuid",
    p_version: "integer",
    p_cambios: "jsonb",
  },
  routero_venta_confirmar: { p_empresa: "uuid", p_op: "uuid", p_venta: "jsonb" },
  routero_abono_registrar: { p_empresa: "uuid", p_op: "uuid", p_abono: "jsonb" },
  routero_venta_anular: { p_empresa: "uuid", p_op: "uuid", p_venta: "uuid", p_motivo: "text" },
  routero_ruta_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_ruta: "jsonb" },
  routero_cambios_desde: { p_empresa: "uuid", p_revision: "bigint", p_limite: "integer" },
  routero_sync_compacto: {
    p_empresa: "uuid",
    p_modo: "text",
    p_tope: "bigint",
    p_corte: "date",
    p_dias: "integer",
    p_entidad: "text",
    p_despues: "uuid",
    p_limite: "integer",
    p_ventas: "uuid[]",
  },
  routero_variante_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_variante: "jsonb" },
  routero_inventario_registrar: { p_empresa: "uuid", p_op: "uuid", p_mov: "jsonb" },
  routero_camion_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_camion: "jsonb" },
  routero_choferes: { p_empresa: "uuid" },
};
/** A device's server: each RPC runs in a psql session with the authenticated role and that user. */
function server(user) {
  var s = { llamadas: [], desconectado: false, perderRespuesta: 0 };
  s.cliente = function () {
    return {
      rpc: function (name, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: name, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            var signature = FIRMAS[name],
              vars = { sub: user },
              call = [];
            Object.keys(signature).forEach(function (k, i) {
              if (args[k] === null || args[k] === undefined) {
                call.push(k + " => null::" + signature[k]);
                return;
              } // SQL NULL, like PostgREST
              vars["a" + i] =
                Array.isArray(args[k]) && /\[\]$/.test(signature[k])
                  ? "{" + args[k].join(",") + "}"
                  : typeof args[k] === "object"
                    ? JSON.stringify(args[k])
                    : String(args[k]); // arrays as SQL array literals
              call.push(k + " => :'a" + i + "'::" + signature[k]);
            });
            var sql =
              "set role authenticated;\nselect set_config('request.jwt.claim.sub', :'sub', false);\nselect public." +
              name +
              "(" +
              call.join(", ") +
              ")::text;\n";
            var output;
            try {
              output = await psql(baseUrl(BD), sql, vars);
            } catch (e) {
              var m = /ERROR:\s+(\w{5}):\s+(.*)/.exec(e.stderr || "");
              return { error: { message: m ? m[2] : e.message, code: m ? m[1] : "" } };
            }
            if (s.perderRespuesta > 0 && name !== "routero_cambios_desde") {
              s.perderRespuesta--;
              return { error: { message: "AbortError: timeout", code: "" } };
            }
            var lines = output.trim().split("\n");
            return { data: JSON.parse(lines[lines.length - 1]) };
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
        };
        return ch;
      },
    };
  };
  return s;
}
function dispositivo(user, role, opts) {
  opts = Object.assign({}, opts || {});
  opts.srv = server(user);
  opts.sesion = {
    rol: role,
    empresaId: COMPANY,
    usuarioId: user,
    nombre: role,
    correo: role + "@x.com",
    empresa: "Empresa A",
  };
  return A.nuevoMundo(opts);
}

/* ---------------- Disposable database ---------------- */
async function prepare() {
  var admin = baseUrl("postgres");
  await psql(admin, "drop database if exists " + BD + ";\ncreate database " + BD + ";\n");
  await psql(
    admin,
    "do $$ begin create role anon; exception when duplicate_object then null; end $$;\ndo $$ begin create role authenticated; exception when duplicate_object then null; end $$;\n"
  );
  var boot = fs
    .readFileSync(path.join(ROOT, "../supabase/tests/boot.sql"), "utf8")
    .split("\n")
    .filter(function (l) {
      return !/^create role/.test(l);
    })
    .join("\n");
  await psql(baseUrl(BD), boot);
  await psql(baseUrl(BD), fs.readFileSync(path.join(ROOT, "../supabase/tests/storage_boot.sql"), "utf8"));
  // every migration in name order (the baseline schema first, then each later file)
  var dirMig = path.join(ROOT, "../supabase/migrations");
  for (var mig of fs
    .readdirSync(dirMig)
    .filter(function (n) {
      return /\.sql$/.test(n);
    })
    .sort())
    await psql(baseUrl(BD), fs.readFileSync(path.join(dirMig, mig), "utf8"));
  var u = function (x) {
    return "'" + x + "'";
  };
  await psql(
    baseUrl(BD),
    [
      "insert into auth.users(id,email) values (" +
        u(USR) +
        ",'dueno@x.com'),(" +
        u(VEND) +
        ",'vend@x.com'),(" +
        u(CHOF) +
        ",'chofer@x.com'),(" +
        u(CHOF2) +
        ",'chofer2@x.com'),(" +
        u(DESP) +
        ",'despacho@x.com');",
      "insert into public.empresas(id,nombre) values (" + u(COMPANY) + ",'Empresa A');",
      // every company has its config row from creation (crear_empresa, migration 20261203000900)
      "insert into public.config(empresa_id,id,datos) values (" + u(COMPANY) + "," + u(COMPANY) + ",'{}');",
      "insert into public.membresias(empresa_id,usuario_id,rol,activa) values (" +
        u(COMPANY) +
        "," +
        u(USR) +
        ",'dueno',true),(" +
        u(COMPANY) +
        "," +
        u(VEND) +
        ",'vendedor',true),(" +
        u(COMPANY) +
        "," +
        u(CHOF) +
        ",'chofer',true),(" +
        u(COMPANY) +
        "," +
        u(CHOF2) +
        ",'chofer',true),(" +
        u(COMPANY) +
        "," +
        u(DESP) +
        ",'despacho',true);",
      "insert into public.productos(empresa_id,id,datos) values (" +
        u(COMPANY) +
        "," +
        u(P1) +
        ',\'{"nombre":"Coca-Cola","activo":true}\');',
      "insert into public.variantes(empresa_id,id,producto_id,datos) values (" +
        u(COMPANY) +
        "," +
        u(V1) +
        "," +
        u(P1) +
        ',\'{"tamano":"12 oz","sabor":"Original","unidades":24,"precio":1000}\');',
      "insert into public.clientes(empresa_id,id,datos) values (" +
        u(COMPANY) +
        "," +
        u(C1) +
        ',\'{"nombre":"Tienda Uno","direccion":"Calle 1","telefono":"2155550100"}\');',
      "insert into public.camiones(empresa_id,id,datos) values (" +
        u(COMPANY) +
        "," +
        u(CAM) +
        ',\'{"nombre":"Camion 1","capacidad":400,"chofer_id":"' +
        CHOF +
        "\"}');",
      "insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values (" +
        u(COMPANY) +
        ",gen_random_uuid()," +
        u(V1) +
        ",100,'entrada');",
    ].join("\n")
  );
}
async function clear() {
  try {
    await psql(baseUrl("postgres"), "drop database if exists " + BD + ";\n");
  } catch (e) {
    /* nada */
  }
}

/* ---------------- Pruebas ---------------- */
var queue = [];
function prueba(name, fn) {
  queue.push([name, fn]);
}
var ops = A.ops;
var existenciasServidor = function () {
  return number("select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + V1 + "'");
};
var D1, D2, D3, vtA, vtB, pagoA; // devices: owner, seller, driver

prueba(
  "Owner: downloads the catalog, the customer and the stock with paginated cambios_desde (pages of 2)",
  async function () {
    D1 = await A.arrancar(dispositivo(USR, "dueno", { pagina: 2, sinCompacto: true })); // this test is about cambios_desde paging
    assert.equal(D1.D.productos().length, 1);
    assert.equal(D1.D.variante(V1).variante.precio, 1000);
    assert.equal(D1.D.variante(V1).variante.existencias, 100);
    assert.equal(D1.D.cliente(C1).nombre, "Tienda Uno");
    assert.equal(D1.D.cliente(C1).version, 1);
    var truck = D1.D.config().camiones.filter(function (c) {
      return c.id === CAM;
    })[0];
    assert.equal(truck.choferId, CHOF);
    var pages = D1.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_cambios_desde";
    }).length;
    assert.ok(pages >= 3, "se leyó por páginas: " + pages);
    assert.equal(
      D1.D.cola().cursores[COMPANY + "|" + USR],
      await number("select revision from public.routero_senal where empresa_id='" + COMPANY + "'")
    );
  }
);

prueba(
  "Offline: new customer, sale with a payment, a later payment and route are queued and applied in order on return with the server's numbers",
  async function () {
    D1.srv.desconectado = true;
    var cli = D1.D.guardarCliente({
      nombre: "Bodega Dos",
      direccion: "Av 2",
      telefono: "215-555-0102",
      ciudad: "",
      estado: "",
      cp: "",
      zona: "",
    });
    var r = A.ventaDe(D1, 5, {
      clienteId: cli.id,
      pago: { metodo: "Efectivo", recibido: 2000 },
      entrega: { fecha: D1.LP.util.addDays(D1.LP.util.hoy(), 1), camionId: CAM },
    });
    vtA = r.venta;
    pagoA = r.pago;
    var creditAmount = D1.D.registrarPago({ clienteId: cli.id, monto: 1000, metodo: "Zelle" });
    await A.asentar(D1);
    A.eq(
      ops(D1)
        .map(function (o) {
          return o.accion;
        })
        .sort(),
      ["abono.registrar", "aplicar", "venta.confirmar"]
    );
    D1.srv.desconectado = false;
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(D1.D.venta(vtA.id).ticket, 1);
    assert.equal(D1.D.pago(pagoA.id).recibo, "REC-00001");
    assert.equal(D1.D.pago(creditAmount.id).recibo, "REC-00002");
    assert.equal(await number("select ticket from public.ventas where id='" + vtA.id + "'"), 1);
    assert.equal(await number("select pagado_centavos from public.ventas where id='" + vtA.id + "'"), 3000);
    assert.equal(await number("select count(*) from public.paradas where venta_id='" + vtA.id + "'"), 1);
    assert.equal(D1.D.variante(V1).variante.existencias, 95);
    assert.equal(await existenciasServidor(), 95);
    assert.equal(await number("select count(*) from public.clientes where id='" + cli.id + "'"), 1);
  }
);

prueba("A retry after a timeout: the same op_id, a single sale and a consecutive ticket", async function () {
  D1.srv.perderRespuesta = 1;
  D1.srv.llamadas.length = 0;
  var r = A.ventaDe(D1, 1, { clienteId: C1 });
  await A.asentar(D1);
  var now = Date.now; // a timeout starts the overload backoff: let the wait pass for the retry
  Date.now = function () {
    return now() + 400000;
  };
  try {
    await D1.S.sincronizar();
  } finally {
    Date.now = now;
  }
  var sends = D1.srv.llamadas.filter(function (l) {
    return l.nombre === "routero_venta_confirmar";
  });
  assert.equal(sends.length, 2);
  assert.equal(sends[0].args.p_op, sends[1].args.p_op);
  assert.equal(await number("select count(*) from public.ventas where empresa_id='" + COMPANY + "'"), 2);
  assert.equal(D1.D.venta(r.venta.id).ticket, 2);
  assert.equal(ops(D1).length, 0);
  assert.equal(
    await number("select count(*) from routero_private.operaciones_aplicadas where op_id='" + sends[0].args.p_op + "'"),
    1
  );
});

prueba(
  "Salesperson (another device): receives the owner's data only once, sells and the numbers still don't repeat",
  async function () {
    D2 = await A.arrancar(dispositivo(VEND, "vendedor"));
    // the seller (propias_dia) does NOT receive other people's sales: they're filtered on the server by who created them
    assert.equal(D2.D.ventas().length, 0, "the salesperson doesn't download the owner's sales");
    assert.ok(!D2.D.venta(vtA.id));
    assert.equal(
      D2.D.variante(V1).variante.existencias,
      await existenciasServidor(),
      "inventory equal to the server's"
    );
    var r = A.ventaDe(D2, 2, { clienteId: C1, pago: { metodo: "Efectivo", recibido: 500 } });
    vtB = r.venta;
    await A.asentar(D2);
    assert.equal(D2.D.venta(vtB.id).ticket, 3);
    assert.equal(D2.D.pago(r.pago.id).recibo, "REC-00003");
    await D2.S.sincronizar();
    assert.equal(
      D2.D.variante(V1).variante.existencias,
      await existenciasServidor(),
      "their own sale isn't counted twice"
    );
    await D1.S.sincronizar();
    assert.equal(D1.D.venta(vtB.id).ticket, 3);
    assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor());
  }
);

prueba(
  "Void (owner): the server reverts inventory and payments; the salesperson sees it on reading; the salesperson can't void",
  async function () {
    assert.throws(function () {
      D2.D.anularVenta(vtB.id, "no");
    }, /motivo/);
    var beforeInv = D2.D.variante(V1).variante.existencias;
    D2.D.anularVenta(vtB.id, "Anulada por el vendedor");
    await A.asentar(D2);
    // finding 5: Routero rejected the void, so here it is NOT left voided or with too much inventory returned
    assert.equal(D2.D.venta(vtB.id).estado, "abierta", "the refused void is reverted on this device");
    assert.equal(D2.D.variante(V1).variante.existencias, beforeInv, "the inventory stayed as it was");
    assert.ok(!D2.D.venta(vtB.id).anuladaAqui);
    var op = null;
    assert.equal(
      await number("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"),
      0,
      "without the owner's permission nothing is voided"
    );
    var rejected = ops(D2).filter(function (o) {
      return o.accion === "venta.anular";
    })[0];
    assert.equal(rejected.estado, "rechazada");
    assert.match(rejected.error, /sin permiso/);
    assert.match(D2.S.texto(), /rechazo/);
    D2.S.descartar(rejected.op_id);
    await D1.S.sincronizar();
    D1.D.anularVenta(vtB.id, "Cliente canceló el pedido");
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(await number("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"), 1);
    assert.equal(
      await number("select count(*) from public.pagos where venta_id='" + vtB.id + "' and estado='anulado'"),
      1
    );
    assert.equal(
      await number("select count(*) from public.movimientos where venta_id='" + vtB.id + "' and tipo='anulacion'"),
      1
    );
    assert.equal(
      D1.D.variante(V1).variante.existencias,
      await existenciasServidor(),
      "the owner doesn't count the reversal twice"
    );
    await D2.S.sincronizar();
    assert.equal(D2.D.venta(vtB.id).estado, "anulada");
    assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
    assert.equal(D2.D.salePaid(vtB.id), 0);
    void op;
  }
);

prueba(
  "A real conflict: two devices edit the same record; the late one ends up in conflict and can resend",
  async function () {
    var c2 = D2.D.cliente(C1);
    c2.telefono = "215-555-2222";
    D1.srv.desconectado = true;
    var c1 = D1.D.cliente(C1);
    c1.telefono = "215-555-1111";
    D1.D.guardarCliente(c1);
    await A.asentar(D1);
    D2.D.guardarCliente(c2);
    await A.asentar(D2); // llega primero
    assert.equal(await query("select datos->>'telefono' from public.clientes where id='" + C1 + "'"), "215-555-2222");
    D1.srv.desconectado = false;
    await D1.S.sincronizar();
    var op = ops(D1).filter(function (o) {
      return o.entidad === "clientes";
    })[0];
    assert.equal(op.estado, "conflicto");
    assert.match(D1.S.texto(), /conflicto/);
    assert.equal(D1.D.cliente(C1).telefono, "215-555-1111", "what is local is kept");
    assert.equal(
      await query("select datos->>'telefono' from public.clientes where id='" + C1 + "'"),
      "215-555-2222",
      "the server isn't overwritten"
    );
    var old = op.op_id;
    await D1.S.resolver(old, "mio");
    await D1.S.sincronizar();
    assert.equal(await query("select datos->>'telefono' from public.clientes where id='" + C1 + "'"), "215-555-1111");
    assert.equal(ops(D1).length, 0);
  }
);

prueba(
  "Variant: the owner edits price and attributes; the salesperson receives it; the server doesn't let someone who isn't the owner edit",
  async function () {
    var p = D1.LP.util.clonar(D1.D.producto(P1)),
      v = p.variantes.filter(function (x) {
        return x.id === V1;
      })[0];
    v.precio = 1250;
    v.minimo = 6;
    v.sabor = "Clásica";
    v.costo = 700;
    D1.D.guardarProducto(p);
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await number("select precio_centavos from public.variantes where id='" + V1 + "'"), 1250);
    assert.equal(
      await query("select datos->>'sabor' || '/' || (datos->>'minimo') from public.variantes where id='" + V1 + "'"),
      "Clásica/6"
    );
    assert.equal(await number("select costo_centavos from routero_private.costos where variante_id='" + V1 + "'"), 700);
    assert.equal(await number("select version from public.variantes where id='" + V1 + "'"), 2);
    assert.equal(D1.D.variante(V1).variante.version, 2);
    await D2.S.sincronizar();
    var vv = D2.D.variante(V1).variante;
    assert.equal(vv.precio, 1250);
    assert.equal(vv.minimo, 6);
    assert.equal(vv.sabor, "Clásica");
    assert.ok(vv.costo === undefined, "the salesperson doesn't receive the cost");
    // the owner reading from scratch also receives the cost
    assert.equal(D1.D.variante(V1).variante.costo, 700);
    // new presentation with a new product: both created and a sale that uses it
    D1.srv.desconectado = true;
    var np = D1.D.guardarProducto({
      nombre: "Agua",
      categoria: "General",
      variantes: [{ tamano: "16 oz", sabor: "", precio: 500, unidades: 24, minimo: 2, existencias: 0 }],
    });
    var nv = np.variantes[0].id;
    D1.D.recibirMercancia([{ varianteId: nv, cajas: 30 }], "Existencia inicial");
    var rr = A.ventaDe(D1, 4, { clienteId: C1, varianteId: nv });
    await A.asentar(D1);
    D1.srv.desconectado = false;
    await D1.S.sincronizar();
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await number("select precio_centavos from public.variantes where id='" + nv + "'"), 500);
    assert.equal(
      await number("select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + nv + "'"),
      26
    );
    assert.equal(D1.D.variante(nv).variante.existencias, 26);
    assert.ok(D1.D.venta(rr.venta.id).ticket > 0 && !D1.D.venta(rr.venta.id).ticketProvisional);
    // server permissions (direct call, without going through the client): seller and driver don't write variants or inventory
    var rpc = function (user, name, args) {
      return server(user).cliente().rpc(name, args).abortSignal();
    };
    var r = await rpc(VEND, "routero_variante_guardar", {
      p_empresa: COMPANY,
      p_op: A.randomUUID(),
      p_version: 2,
      p_variante: { id: V1, precio_centavos: 1 },
    });
    assert.equal(r.error.code, "42501");
    r = await rpc(VEND, "routero_inventario_registrar", {
      p_empresa: COMPANY,
      p_op: A.randomUUID(),
      p_mov: { tipo: "entrada", lineas: [{ id: A.randomUUID(), variante_id: V1, unidades: 1 }] },
    });
    assert.equal(r.error.code, "42501");
    r = await rpc(CHOF, "routero_choferes", { p_empresa: COMPANY });
    assert.equal(r.error.code, "42501");
    assert.equal(await number("select precio_centavos from public.variantes where id='" + V1 + "'"), 1250);
  }
);

prueba(
  "Inventory: dispatch's receipt and physical count are applied on the server and reach the owner and the salesperson without being counted twice",
  async function () {
    var DD = await A.arrancar(dispositivo(DESP, "despacho"));
    assert.equal(DD.D.variante(V1).variante.existencias, await existenciasServidor());
    DD.D.recibirMercancia([{ varianteId: V1, cajas: 20 }], "Camión de proveedor");
    await A.asentar(DD);
    assert.equal(
      ops(DD).length,
      0,
      JSON.stringify(
        ops(DD).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    var before = await existenciasServidor();
    assert.equal(
      await number(
        "select count(*) from public.movimientos where tipo='entrada' and variante_id='" +
          V1 +
          "' and unidades=20 and usuario_id='" +
          DESP +
          "'"
      ),
      1
    );
    assert.equal(DD.D.variante(V1).variante.existencias, before, "its local stock matches the server's");
    var count = before - 7;
    DD.D.ajustarExistencia(V1, count, "Conteo de la tarde");
    await A.asentar(DD);
    await DD.S.sincronizar();
    assert.equal(await existenciasServidor(), count);
    assert.equal(
      await number(
        "select count(*) from public.movimientos where tipo='ajuste' and unidades=-7 and (datos->>'conteo')::int=" +
          count
      ),
      1
    );
    assert.equal(
      await number(
        "select count(*) from routero_private.auditoria where accion='inventario.ajuste' and usuario_id='" + DESP + "'"
      ),
      1
    );
    assert.equal(DD.D.variante(V1).variante.existencias, count, "the server's echo doesn't count the adjustment twice");
    await D1.S.sincronizar();
    await D2.S.sincronizar();
    assert.equal(D1.D.variante(V1).variante.existencias, count);
    assert.equal(D2.D.variante(V1).variante.existencias, count);
    // the seller doesn't upload movements: it stays local only, no call
    var n = D2.srv.llamadas.length;
    D2.D.recibirMercancia([{ varianteId: V1, cajas: 3 }], "no debe subir");
    await A.asentar(D2);
    assert.equal(
      D2.srv.llamadas.slice(n).filter(function (l) {
        return l.nombre === "routero_inventario_registrar";
      }).length,
      0
    );
    assert.equal(await existenciasServidor(), count);
    D2.D.ajustarExistencia(V1, count, "volver al valor del servidor");
    await A.asentar(D2); // brings the local copy close to the server
  }
);

prueba(
  "Driver: receives the sales (lines and payments) and the customers of the stops on THEIR route and no inventory; the tombstones arrive when a stop is taken away",
  async function () {
    D3 = await A.arrancar(dispositivo(CHOF, "chofer"));
    var c = D3.D.cola();
    assert.equal(Object.keys(c.rutas).length, 1);
    assert.equal(Object.keys(c.paradas).length, 1);
    assert.equal(D3.D.ventas().length, 1);
    assert.equal(D3.D.ventas()[0].id, vtA.id);
    assert.equal(D3.D.venta(vtA.id).lineas.length, 1);
    assert.equal(D3.D.salePaid(vtA.id), 3000, "sus cobros llegaron");
    assert.equal(D3.D.venta(vtA.id).ticket, D1.D.venta(vtA.id).ticket);
    assert.equal(D3.D.movimientos().length, 0, "nada de inventario");
    assert.ok(!D3.D.cliente(C1), "doesn't receive records of customers that aren't on their route");
    assert.equal(
      D3.D.clientes().filter(function (x) {
        return x.nombre === "Bodega Dos";
      }).length,
      1
    );
    assert.ok(
      !D3.D.ventas().some(function (v) {
        return v.id === vtB.id;
      }),
      "nor the sales of other routes"
    );
    // what they see through the table API (RLS) is the same: their sale, their collections and their customer; no movements or catalog
    var rls = async function (t) {
      return number(
        "set role authenticated; select set_config('request.jwt.claim.sub','" +
          CHOF +
          "',false); select count(*) from public." +
          t
      );
    };
    var ver = async function (t) {
      return Number(
        (
          await psql(
            baseUrl(BD),
            "set role authenticated;\nselect set_config('request.jwt.claim.sub','" +
              CHOF +
              "',false) \\g /dev/null\nselect count(*) from public." +
              t +
              ";\n"
          )
        )
          .trim()
          .split("\n")
          .pop()
      );
    };
    assert.equal(await ver("ventas"), 1);
    assert.equal(await ver("movimientos"), 0);
    assert.equal(await ver("variantes"), 0);
    assert.equal(await ver("clientes"), 1);
    void rls;
    // the driver marks the delivery and collects the balance: the server accepts it (it's their route) and the owner receives it
    D3.D.actualizarEntrega(vtA.id, { estado: "entregado", recibidoPor: "Luis" });
    await A.asentar(D3);
    assert.equal(
      ops(D3).length,
      0,
      JSON.stringify(
        ops(D3).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await query("select estado from public.paradas where venta_id='" + vtA.id + "'"), "entregada");
    // another sale of the same customer on their route: it arrives; the owner removes the stop and the driver gets the tombstones of the stop, the sale and its lines (the customer stays: still on another stop)
    var rc = A.ventaDe(D1, 1, {
      clienteId: D1.D.clientes().filter(function (x) {
        return x.nombre === "Bodega Dos";
      })[0].id,
      entrega: { fecha: D1.LP.util.addDays(D1.LP.util.hoy(), 1), camionId: CAM },
    });
    await A.asentar(D1);
    await D1.S.sincronizar();
    await D3.S.sincronizar();
    assert.equal(D3.D.ventas().length, 2);
    assert.equal(Object.keys(D3.D.cola().paradas).length, 2);
    D1.D.actualizarEntrega(rc.venta.id, { camionId: "" });
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(await number("select count(*) from public.paradas where venta_id='" + rc.venta.id + "'"), 0);
    await D3.S.sincronizar();
    assert.equal(Object.keys(D3.D.cola().paradas).length, 1, "the stop's removal reached the driver");
    assert.equal(D3.D.ventas().length, 1, "the sale that is no longer on their route disappeared from their phone");
    assert.equal(D3.D.ventas()[0].id, vtA.id);
    assert.deepEqual(
      D3.D.clientes()
        .map(function (x) {
          return x.nombre;
        })
        .filter(function (n) {
          return n !== "Público en general";
        }),
      ["Bodega Dos"],
      "the customer stays: the other stop needs them"
    );
    assert.equal(
      D3.D.cola().cursores[COMPANY + "|" + CHOF],
      await number("select revision from public.routero_senal where empresa_id='" + COMPANY + "'")
    );
    assert.equal(
      await number("select count(*) from public.ventas where id='" + rc.venta.id + "'"),
      1,
      "the sale stays on the server for the owner"
    );
  }
);

prueba(
  "Truck: the owner assigns a driver from the team list; the future route goes to the new driver; the previous one receives the tombstones and the new one the sales",
  async function () {
    var list = await D1.S.choferes();
    assert.deepEqual(
      list
        .map(function (x) {
          return x.correo;
        })
        .sort(),
      ["chofer2@x.com", "chofer@x.com"]
    );
    // future route with a sale and its collection, for driver 1
    var date = D1.LP.util.addDays(D1.LP.util.hoy(), 2);
    var cli = D1.D.guardarCliente({
      nombre: "Tienda Tres",
      direccion: "Av 3",
      telefono: "215-555-0103",
      ciudad: "",
      estado: "",
      cp: "",
      zona: "",
    });
    var r = A.ventaDe(D1, 2, {
      clienteId: cli.id,
      pago: { metodo: "Efectivo", recibido: 600 },
      entrega: { fecha: date, camionId: CAM },
    });
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    var route = await query("select chofer_id from public.rutas where fecha='" + date + "'");
    assert.equal(route, CHOF);
    var D4 = await A.arrancar(dispositivo(CHOF2, "chofer")),
      D5 = await A.arrancar(dispositivo(CHOF, "chofer"));
    assert.equal(D5.D.ventas().length, 2, "driver 1 has the sale on their route (and the one on tomorrow's route)");
    assert.equal(D4.D.ventas().length, 0);
    var cfg = D1.D.config(),
      cam = cfg.camiones.filter(function (x) {
        return x.id === CAM;
      })[0];
    cam.choferId = CHOF2;
    D1.D.guardarConfig(cfg);
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await query("select datos->>'chofer_id' from public.camiones where id='" + CAM + "'"), CHOF2);
    assert.equal(
      await query("select chofer_id from public.rutas where fecha='" + date + "'"),
      CHOF2,
      "that date's route went to the new driver"
    );
    await D4.S.sincronizar();
    await D5.S.sincronizar();
    assert.equal(
      D4.D.ventas().length,
      2,
      "(tomorrow's route went to them too) the new driver receives the sale, its payment and its customer even though those rows are older than their cursor"
    );
    assert.equal(D4.D.venta(r.venta.id).lineas.length, 1);
    assert.equal(D4.D.salePaid(r.venta.id), D1.D.salePaid(r.venta.id));
    assert.ok(D4.D.cliente(cli.id));
    assert.equal(D4.D.paradas(date, CAM).length, 1);
    assert.equal(D5.D.ventas().length, 0, "the previous driver no longer has it");
    assert.equal(
      D5.D.clientes().filter(function (x) {
        return x.nombre !== "Público en general";
      }).length,
      0
    );
    assert.equal(Object.keys(D5.D.cola().paradas).length, 0);
    // the owner (scope todas) still sees everything; the seller (propias_dia) doesn't see other people's sales
    await D2.S.sincronizar();
    assert.ok(!D2.D.venta(r.venta.id), "the salesperson doesn't see the owner's sale");
    assert.ok(D1.D.venta(r.venta.id));
    // dispatch can assign; the seller generates no truck operations; a driver who isn't on the team isn't accepted
    var rpc = function (user, name, args) {
      return server(user).cliente().rpc(name, args).abortSignal();
    };
    var x = await rpc(VEND, "routero_camion_guardar", {
      p_empresa: COMPANY,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, capacidad: 10 },
    });
    assert.equal(x.error.code, "42501");
    x = await rpc(DESP, "routero_camion_guardar", {
      p_empresa: COMPANY,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, chofer_id: VEND },
    });
    assert.equal(x.error.code, "22023");
    x = await rpc(DESP, "routero_camion_guardar", {
      p_empresa: COMPANY,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, chofer_id: CHOF },
    });
    assert.equal(x.data.estado, "aplicada");
  }
);

prueba(
  "Dispatch collects someone else's sale offline and retries without duplicating the payment or the receipt",
  async function () {
    var cli = D2.D.guardarCliente({ nombre: "Abono de despacho", direccion: "Prueba", telefono: "" });
    var sale = A.ventaDe(D2, 2, { clienteId: cli.id }).venta;
    await A.asentar(D2);
    await D2.S.sincronizar();
    assert.equal(ops(D2).length, 0);
    var DD = await A.arrancar(dispositivo(DESP, "despacho"));
    assert.ok(DD.D.venta(sale.id), "dispatch receives the salesperson's sale");
    var before = await number("select coalesce(max(recibo),0) from public.pagos");
    DD.srv.desconectado = true;
    var payment = DD.D.registrarPago({ clienteId: cli.id, monto: 500, metodo: "Efectivo" });
    await A.asentar(DD);
    assert.equal(ops(DD).length, 1);
    assert.equal(ops(DD)[0].accion, "abono.registrar");
    DD.srv.desconectado = false;
    DD.srv.perderRespuesta = 1;
    await DD.S.sincronizar();
    var now = Date.now; // the lost response (timeout) starts the backoff: let the wait pass
    Date.now = function () {
      return now() + 400000;
    };
    try {
      await DD.S.sincronizar();
    } finally {
      Date.now = now;
    }
    await A.asentar(DD);
    assert.equal(ops(DD).length, 0, JSON.stringify(ops(DD)));
    assert.equal(await number("select count(*) from public.pagos where venta_id='" + sale.id + "'"), 1);
    assert.equal(await query("select usuario_id from public.pagos where venta_id='" + sale.id + "'"), DESP);
    assert.equal(await number("select recibo from public.pagos where venta_id='" + sale.id + "'"), before + 1);
    assert.equal(await number("select pagado_centavos from public.ventas where id='" + sale.id + "'"), 500);
    await D1.S.sincronizar();
    await D2.S.sincronizar();
    assert.equal(DD.D.salePaid(sale.id), 500);
    assert.equal(D1.D.salePaid(sale.id), 500);
    assert.equal(D2.D.salePaid(sale.id), 500);
    assert.equal(DD.D.pago(payment.id).recibo, "REC-" + String(before + 1).padStart(5, "0"));
  }
);

prueba(
  "Price without a list (20261126000200): dispatch (without venta:cambiar_precio) sells a presentation without a list price; the real server marks it 'sin_lista' and the client matches; the owner receives it; 0 and a discount are refused",
  async function () {
    var np = D1.D.guardarProducto({
      nombre: "Sin lista",
      categoria: "General",
      variantes: [{ tamano: "Caja", sabor: "", precio: 0, sinPrecio: true, unidades: 1, minimo: 0, existencias: 0 }],
    });
    var sv = np.variantes[0].id;
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(
      ops(D1).length,
      0,
      JSON.stringify(
        ops(D1).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(
      await query("select coalesce(precio_centavos::text,'null') from public.variantes where id='" + sv + "'"),
      "null"
    );
    var DD = await A.arrancar(dispositivo(DESP, "despacho"));
    await DD.S.sincronizar();
    assert.equal(DD.D.variante(sv).variante.sinPrecio, true);
    var sale = function (price, extra) {
      // what the POS builds: the line at the seller's own price carries origenPrecio "sin_lista"
      var x = DD.D.variante(sv);
      return DD.D.registrarVenta(
        Object.assign(
          {
            clienteId: C1,
            tipo: "venta",
            entrega: { fecha: "2026-11-19", camionId: "" },
            lineas: [
              {
                productoId: x.producto.id,
                varianteId: sv,
                descripcion: "Sin lista",
                cajas: 2,
                precio: price,
                origenPrecio: "sin_lista",
              },
            ],
          },
          extra || {}
        ),
        null
      );
    };
    var r = sale(777);
    assert.equal(r.venta.precioSinLista, true, "local alert before the server answers");
    await A.asentar(DD);
    await DD.S.sincronizar();
    await A.reposo(DD);
    assert.equal(
      ops(DD).length,
      0,
      JSON.stringify(
        ops(DD).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(
      await query(
        "select l.datos->>'origen_precio' || '/' || l.precio_centavos || '/' || coalesce(l.precio_lista_centavos::text,'null') || '/' || v.total_centavos || '/' || (v.datos->>'precio_sin_lista') || '/' || v.bajo_lista from public.lineas_venta l join public.ventas v on v.id=l.venta_id where v.id='" +
          r.venta.id +
          "'"
      ),
      "sin_lista/777/null/1554/true/false"
    );
    var vl = DD.D.venta(r.venta.id);
    assert.equal(vl.precioSinLista, true);
    assert.equal(vl.lineas[0].origenPrecio, "sin_lista");
    assert.ok(!vl.ticketProvisional);
    await D1.S.sincronizar();
    var vd = D1.D.venta(r.venta.id);
    assert.ok(vd, "the owner receives the sale");
    assert.equal(vd.precioSinLista, true);
    assert.equal(vd.lineas[0].origenPrecio, "sin_lista");
    await D2.S.sincronizar();
    assert.ok(
      !D2.D.venta(r.venta.id),
      "a seller who only sees their own does not receive another person's flagged sale"
    );
    // what's still rejected on the real server: price 0 and discount
    var rpc = function (user, name, args) {
      return server(user).cliente().rpc(name, args).abortSignal();
    };
    var base = function (price, extra) {
      var id = A.randomUUID();
      return {
        p_empresa: COMPANY,
        p_op: A.randomUUID(),
        p_venta: Object.assign(
          {
            id: id,
            cliente_id: C1,
            lineas: [{ id: A.randomUUID(), variante_id: sv, cantidad: 1, precio_centavos: price }],
          },
          extra || {}
        ),
      };
    };
    var x = await rpc(DESP, "routero_venta_confirmar", base(0));
    assert.equal(x.error.code, "42501");
    x = await rpc(DESP, "routero_venta_confirmar", base(500, { descuento_centavos: 1 }));
    assert.equal(x.error.code, "42501");
    x = await rpc(DESP, "routero_venta_confirmar", base(500));
    assert.equal(x.data.estado, "aplicada");
    assert.equal(x.data.precios_lineas[0].origen, "sin_lista");
    // the owner, with the permission, doesn't generate an alert: 'manual'
    x = await rpc(USR, "routero_venta_confirmar", base(600));
    assert.equal(x.data.precios_lineas[0].origen, "manual");
    assert.equal(x.data.precio_sin_lista, false);
    await DD.S.sincronizar();
    await D1.S.sincronizar();
  }
);

prueba(
  "Bug #30: variant edited AFTER its movements; a new device (full paginated read) ends up with the server's stock",
  async function () {
    var V9 = "d0000000-0000-4000-8000-000000000009",
      u = "'" + V9 + "'";
    await query(
      "insert into public.variantes(empresa_id,id,producto_id,datos) values ('" +
        COMPANY +
        "'," +
        u +
        ",'" +
        P1 +
        '\',\'{"tamano":"20 oz","sabor":"Lima","unidades":12,"precio":900}\');\n' +
        "insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values ('" +
        COMPANY +
        "',gen_random_uuid()," +
        u +
        ",99400,'entrada'),('" +
        COMPANY +
        "',gen_random_uuid()," +
        u +
        ",-4,'ajuste');\n" +
        "update public.variantes set datos = datos || '{\"precio\":950}' where id=" +
        u +
        ";"
    ); // the edit bumps its revision above its movements
    assert.equal(
      await number(
        "select case when (select revision from public.variantes where id=" +
          u +
          ") > (select max(revision) from public.movimientos where variante_id=" +
          u +
          ") then 1 else 0 end"
      ),
      1,
      "the variant has the newest revision"
    );
    var expected = await number("select coalesce(sum(unidades),0) from public.movimientos where variante_id=" + u);
    assert.equal(expected, 99396);
    for (var opts of [{ pagina: 2, sinCompacto: true }, { sinCompacto: true }]) {
      var n = await A.arrancar(dispositivo(USR, "dueno", opts));
      assert.equal(n.D.variante(V9).variante.existencias, expected, "lectura completa " + JSON.stringify(opts));
      assert.equal(n.D.variante(V1).variante.existencias, await existenciasServidor());
    }
    var c = await A.arrancar(dispositivo(USR, "dueno", {})); // compact first sync: always right
    assert.equal(c.D.variante(V9).variante.existencias, expected);
  }
);

prueba("In the end the three devices and the server agree", async function () {
  await D1.S.sincronizar();
  await D2.S.sincronizar();
  var tot = await number("select coalesce(sum(total_centavos),0) from public.ventas where estado='activa'");
  var live = function (m) {
    return m.D.ventas()
      .filter(function (v) {
        return v.estado !== "anulada";
      })
      .reduce(function (t, v) {
        return t + v.total;
      }, 0);
  };
  var totV = await number(
    "select coalesce(sum(total_centavos),0) from public.ventas where estado='activa' and creada_por='" + VEND + "'"
  );
  assert.equal(live(D1), tot);
  assert.equal(live(D2), totV, "the seller only has their own sales");
  var collected = await number("select coalesce(sum(monto_centavos),0) from public.pagos where estado='vigente'");
  var local = function (m) {
    return m.D.pagos()
      .filter(function (p) {
        return !p.anulado;
      })
      .reduce(function (t, p) {
        return t + p.monto;
      }, 0);
  };
  var collectedV = await number(
    "select coalesce(sum(p.monto_centavos),0) from public.pagos p join public.ventas v on v.id=p.venta_id and v.empresa_id=p.empresa_id where p.estado='vigente' and v.creada_por='" +
      VEND +
      "'"
  );
  assert.equal(local(D1), collected);
  assert.equal(local(D2), collectedV);
  assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor());
  assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
  [D1, D2, D3].forEach(function (m) {
    assert.equal(ops(m).length, 0);
  });
});

(async function () {
  var ok = 0,
    bad = 0;
  try {
    await prepare();
  } catch (e) {
    console.log("✗ The test database could not be prepared\n   → " + e.message);
    await clear();
    process.exit(1);
  }
  for (var i = 0; i < queue.length; i++) {
    try {
      await queue[i][1]();
      console.log("✓ " + queue[i][0]);
      ok++;
    } catch (e) {
      console.log(
        "✗ " +
          queue[i][0] +
          "\n   → " +
          (e && e.stack
            ? [e.message.split("\n").slice(0, 6).join(" ")]
                .concat(
                  e.stack
                    .split("\n")
                    .filter(function (l) {
                      return /test_entity_sync_pg\.js|js\/0/.test(l);
                    })
                    .slice(0, 2)
                )
                .join("\n   ")
            : e)
      );
      bad++;
    }
  }
  await clear();
  console.log(ok + " ✓   " + bad + " ✗");
  process.exit(bad ? 1 : 0);
})();
