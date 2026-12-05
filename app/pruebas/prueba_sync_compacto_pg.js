/* =====================================================================
   pruebas/prueba_sync_compacto_pg.js — Compact first sync (routero_sync_compacto) against REAL PostgreSQL
   Usage: PGURL=postgres://user:pass@localhost:5432 node pruebas/prueba_sync_compacto_pg.js
   Without PGURL it is skipped (correr.js skips it). NEVER point PGURL at a real Supabase: it creates and drops a database.
   A company with a generated history of thousands of sales over two years. The real js/01-almacen.js and js/04-sync-entidad.js
   talk to the real SQL functions through psql (role authenticated, the device's user in request.jwt.claim.sub):
     - a device with the full read and one with the compact first sync: bytes, requests and server time of each (printed),
       and the same balances, stock, open sales and recent sales on both
     - hand-over: what happens after the snapshot (payment on an old sale, a void, a new sale) reaches the compact device once
     - older history on demand: afterwards the compact device has exactly what the full one has, stock unchanged
     - an interrupted first sync resumes from the same snapshot page; a server without the function falls back to the full read
     - a driver gets the same pending stops either way
     - an OLD paid sale that changes after the snapshot (anonymization, void) arrives complete (mode 'ventas'): no false balance
     - an offline sale in the middle of an interrupted first sync; 'sin_lista' price fields on every path
     - differential per profile (driver, seller, dispatch): compact + all the history = the full read
   ===================================================================== */
"use strict";
var PGURL = process.env.PGURL;
if (!PGURL) {
  console.log("(omitida: falta PGURL, prueba contra PostgreSQL real)");
  process.exit(0);
}
var cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."),
  BD = "lp_sync_compacto_" + process.pid;
var EMP = A.EMP,
  USR = A.USR,
  CHOF = A.CHO,
  VEND = "a0000000-0000-4000-8000-000000000002",
  DESP = "a0000000-0000-4000-8000-000000000004";
var VENTAS = Number(process.env.VENTAS_COMPACTO) || 3000; // generated history (sales)

/* ---------------- psql ---------------- */
function psql(url, sql, vars) {
  return new Promise(function (ok, mal) {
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
      code === 0 ? ok(out) : mal(Object.assign(new Error(err.trim()), { stderr: err }));
    });
    p.stdin.end(sql);
  });
}
function baseUrl(db) {
  return PGURL.replace(/\/$/, "") + "/" + db;
}
async function consulta(sql) {
  return (await psql(baseUrl(BD), sql)).trim();
}
async function numero(sql) {
  return Number(await consulta(sql));
}

var FIRMAS = {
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
  routero_abono_registrar: { p_empresa: "uuid", p_op: "uuid", p_abono: "jsonb" },
  routero_venta_confirmar: { p_empresa: "uuid", p_op: "uuid", p_venta: "jsonb" },
  routero_venta_anular: { p_empresa: "uuid", p_op: "uuid", p_venta: "uuid", p_motivo: "text" },
  routero_aplicar: {
    p_empresa: "uuid",
    p_op: "uuid",
    p_entidad: "text",
    p_id: "uuid",
    p_version: "integer",
    p_cambios: "jsonb",
  },
};
/**
 * Server of one device: every RPC runs in a psql session as "authenticated" with that user. Counts what a device downloads:
 * bytes of the JSON answers of the read functions, number of requests, and the server time of each call (measured inside
 * PostgreSQL, without psql start-up). opc.sinFuncion: answers like PostgREST when routero_sync_compacto does not exist.
 */
function servidor(usuario, opc) {
  opc = opc || {};
  var s = { llamadas: [], desconectado: false, cortarTras: null, bytes: 0, lecturas: 0, ms: 0, porFuncion: {} };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
            if (s.cortarTras !== null && nombre === "routero_sync_compacto" && --s.cortarTras < 0)
              s.desconectado = true;
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (opc.sinFuncion && nombre === "routero_sync_compacto")
              return {
                error: { message: "Could not find the function public.routero_sync_compacto", code: "PGRST202" },
                status: 404,
              };
            var firma = FIRMAS[nombre],
              vars = { sub: usuario },
              llamada = [];
            Object.keys(firma).forEach(function (k, i) {
              if (args[k] === null || args[k] === undefined) {
                llamada.push(k + " => null::" + firma[k]);
                return;
              }
              vars["a" + i] =
                Array.isArray(args[k]) && /\[\]$/.test(firma[k])
                  ? "{" + args[k].join(",") + "}"
                  : typeof args[k] === "object"
                    ? JSON.stringify(args[k])
                    : String(args[k]); // arrays as SQL array literals
              llamada.push(k + " => :'a" + i + "'::" + firma[k]);
            });
            var sql =
              "set role authenticated;\nselect set_config('request.jwt.claim.sub', :'sub', false) \\g /dev/null\n" +
              "select public." +
              nombre +
              "(" +
              llamada.join(", ") +
              ")::text || chr(1) || round(extract(epoch from clock_timestamp() - statement_timestamp()) * 1000, 2);\n";
            var salida;
            try {
              salida = await psql(baseUrl(BD), sql, vars);
            } catch (e) {
              var m = /ERROR:\s+(\w{5}):\s+(.*)/.exec(e.stderr || "");
              return { error: { message: m ? m[2] : e.message, code: m ? m[1] : "" } };
            }
            var t = salida.replace(/\n$/, ""),
              i = t.lastIndexOf("\u0001"),
              json = t.slice(0, i),
              ms = Number(t.slice(i + 1));
            if (nombre === "routero_cambios_desde" || nombre === "routero_sync_compacto") {
              s.bytes += Buffer.byteLength(json);
              s.lecturas++;
              s.ms += ms;
              var pf = (s.porFuncion[nombre] = s.porFuncion[nombre] || { bytes: 0, llamadas: 0, ms: 0 });
              pf.bytes += Buffer.byteLength(json);
              pf.llamadas++;
              pf.ms += ms;
            }
            return { data: JSON.parse(json) };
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
  s.reiniciarCuenta = function () {
    s.bytes = 0;
    s.lecturas = 0;
    s.ms = 0;
    s.porFuncion = {};
  };
  return s;
}
function dispositivo(usuario, rol, opc) {
  opc = Object.assign({}, opc || {});
  opc.srv = servidor(usuario, opc);
  opc.sesion = {
    rol: rol,
    empresaId: EMP,
    usuarioId: usuario,
    nombre: rol,
    correo: rol + "@x.com",
    empresa: "Empresa A",
  };
  return A.nuevoMundo(opc);
}

/* ---------------- Disposable database with a long history ---------------- */
async function preparar() {
  var admin = baseUrl("postgres");
  await psql(admin, "drop database if exists " + BD + ";\ncreate database " + BD + ";\n");
  await psql(
    admin,
    "do $$ begin create role anon; exception when duplicate_object then null; end $$;\ndo $$ begin create role authenticated; exception when duplicate_object then null; end $$;\n"
  );
  var boot = fs
    .readFileSync(path.join(RAIZ, "../supabase/pruebas/boot.sql"), "utf8")
    .split("\n")
    .filter(function (l) {
      return !/^create role/.test(l);
    })
    .join("\n");
  await psql(baseUrl(BD), boot);
  await psql(baseUrl(BD), fs.readFileSync(path.join(RAIZ, "../supabase/pruebas/storage_boot.sql"), "utf8"));
  var dirMig = path.join(RAIZ, "../supabase/migrations");
  for (var mig of fs
    .readdirSync(dirMig)
    .filter(function (f) {
      return /\.sql$/.test(f);
    })
    .sort())
    await psql(baseUrl(BD), fs.readFileSync(path.join(dirMig, mig), "utf8"));
  // Generated, neutral data (no real company data). Sales spread over 730 days, 3 lines each, one payment each; every 23rd sale still
  // owes half; every 50th is voided; one route per day with a stop per sale (the last 2 days still pending).
  await psql(
    baseUrl(BD),
    `
insert into auth.users(id,email) values ('${USR}','dueno@x.com'),('${VEND}','vend@x.com'),('${CHOF}','chofer@x.com'),('${DESP}','despacho@x.com');
insert into public.empresas(id,nombre) values ('${EMP}','Empresa A');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values ('${EMP}','${USR}','dueno',true),('${EMP}','${VEND}','vendedor',true),('${EMP}','${CHOF}','chofer',true),('${EMP}','${DESP}','despacho',true);
insert into public.config(empresa_id,id,datos) values ('${EMP}','${EMP}','{"zona_horaria":"America/New_York","moneda":"USD"}');
insert into public.clientes(empresa_id,id,datos)
  select '${EMP}', ('c0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
         jsonb_build_object('nombre','Customer ' || n,'direccion',n || ' Generated Street, Suite ' || n,'telefono','555-01' || lpad(n::text,2,'0'),'activo',true)
  from generate_series(1,40) n;
insert into public.productos(empresa_id,id,datos)
  select '${EMP}', ('b0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, jsonb_build_object('nombre','Product ' || n,'activo',true,'categoria','General')
  from generate_series(1,15) n;
insert into public.variantes(empresa_id,id,producto_id,precio_centavos,datos)
  select '${EMP}', ('d0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, ('b0000000-0000-4000-8000-' || lpad(((n+1)/2)::text,12,'0'))::uuid, 500 + n * 10,
         jsonb_build_object('tamano', case when n % 2 = 0 then '24 ct' else '12 ct' end,'sabor','Flavor ' || n,'unidades',24,'sku','SKU' || n)
  from generate_series(1,30) n;
insert into routero_private.costos(empresa_id,variante_id,costo_centavos) select '${EMP}', id, 300 from public.variantes where empresa_id='${EMP}';
insert into public.camiones(empresa_id,id,datos) values ('${EMP}','${A.CAM}','{"nombre":"Truck 1","capacidad":400,"chofer_id":"${CHOF}"}');
insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo,creado_en)
  select '${EMP}', gen_random_uuid(), id, 100000, 'entrada', now() - interval '740 days' from public.variantes where empresa_id='${EMP}';
create temp table g as
  select n, ('e1000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid as id,
         now() - make_interval(secs => (${VENTAS} - n) * (730.0 * 86400 / ${VENTAS})) as creada,
         ('c0000000-0000-4000-8000-' || lpad((1 + n % 40)::text,12,'0'))::uuid as cliente,
         case when n % 7 = 0 then '${VEND}'::uuid else '${USR}'::uuid end as por,
         n % 50 = 0 as anulada, n % 23 = 0 and n % 50 <> 0 as debe
  from generate_series(1, ${VENTAS}) n;
insert into public.ventas(empresa_id,id,cliente_id,ticket,subtotal_centavos,total_centavos,pagado_centavos,creada_por,creada_en,estado,anulada_en,datos)
  select '${EMP}', id, cliente, n, 3000, 3000, case when anulada then 0 when debe then 1500 else 3000 end, por, creada,
         case when anulada then 'anulada' else 'activa' end, case when anulada then creada + interval '1 day' end,
         jsonb_build_object('fecha', creada, 'cliente', jsonb_build_object('nombre','Customer ' || (1 + n % 40),'direccion',(1 + n % 40) || ' Generated Street'),
                            'vendedor', case when n % 7 = 0 then 'Seller' else 'Owner' end, 'notas', '', 'iva', 0, 'sodaTax', 0, 'otrosCargos', 0)
  from g;
insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos,precio_lista_centavos,datos)
  select '${EMP}', gen_random_uuid(), g.id, ('d0000000-0000-4000-8000-' || lpad((1 + (g.n * 3 + k) % 30)::text,12,'0'))::uuid, 2, 500, 500,
         jsonb_build_object('productoId', ('b0000000-0000-4000-8000-' || lpad((1 + ((g.n * 3 + k) % 30) / 2)::text,12,'0')), 'descripcion', 'Product line ' || k, 'unidades', 24, 'sku', 'SKU' || k)
  from g, generate_series(1,3) k;
insert into public.pagos(empresa_id,id,venta_id,monto_centavos,recibo,creado_en,estado,anulado_en,datos)
  select '${EMP}', gen_random_uuid(), id, case when debe then 1500 else 3000 end, n, creada + interval '1 hour',
         case when anulada then 'anulado' else 'vigente' end, case when anulada then creada + interval '1 day' end,
         jsonb_build_object('metodo','Efectivo','fecha', creada + interval '1 hour','vendedor','Owner')
  from g;
insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo,venta_id,creado_en)
  select '${EMP}', gen_random_uuid(), l.variante_id, -l.cantidad, 'venta', g.id, g.creada from public.lineas_venta l join g on g.id = l.venta_id;
insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo,venta_id,creado_en)
  select '${EMP}', gen_random_uuid(), l.variante_id, l.cantidad, 'anulacion', g.id, g.creada + interval '1 day' from public.lineas_venta l join g on g.id = l.venta_id where g.anulada;
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha)
  select distinct on (d) '${EMP}', gen_random_uuid(), '${A.CAM}'::uuid, '${CHOF}'::uuid, d
  from (select (creada at time zone 'America/New_York')::date as d from g where not anulada) x order by d;
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden,estado)
  select '${EMP}', gen_random_uuid(), r.id, g.id, row_number() over (partition by r.id order by g.n),
         case when r.fecha >= (now() at time zone 'America/New_York')::date - 1 then 'pendiente' else 'entregada' end
  from g join public.rutas r on r.empresa_id = '${EMP}' and r.fecha = (g.creada at time zone 'America/New_York')::date where not g.anulada;
insert into routero_private.contadores(empresa_id,tipo,ultimo) values ('${EMP}','ticket',${VENTAS}),('${EMP}','recibo',${VENTAS})
  on conflict (empresa_id,tipo) do update set ultimo = excluded.ultimo;
`
  );
}
async function limpiar() {
  try {
    await psql(baseUrl("postgres"), "drop database if exists " + BD + ";\n");
  } catch (e) {
    /* nada */
  }
}

/* ---------------- What a device can show: numbers that must be identical ---------------- */
// "Since the cut-off" is an instant, not a date string: the server's window starts at local midnight of the cut-off day in the COMPANY's
// time zone (America/New_York here), which is 04:00 or 05:00 UTC. Comparing the UTC text of a sale with the date counted the sales
// created between 00:00 UTC and that instant as recent, so the test failed or passed depending on the time of day it ran.
var INICIO = { 0: -Infinity };
async function inicioCorte(corte) {
  if (!(corte in INICIO))
    INICIO[corte] = Number(
      await consulta(
        "select extract(epoch from ('" +
          corte +
          "'::date)::timestamp at time zone routero_private.zona_empresa('" +
          EMP +
          "')) * 1000"
      )
    );
  return corte;
}
function resumen(m, desde) {
  var D = m.D,
    r = { saldos: {}, existencias: {}, abiertas: [], recientes: [], cobros: [], pendientes: [] };
  var ms = INICIO[desde];
  assert.ok(ms !== undefined && !Number.isNaN(ms), "inicioCorte() first: " + desde);
  D.clientes().forEach(function (c) {
    var s = D.saldoCliente(c.id);
    if (s) r.saldos[c.id] = s;
  });
  D.ventas().forEach(function (v) {
    if (D.saldoVenta(v) > 0) r.abiertas.push(v.id + ":" + D.saldoVenta(v));
    if (Date.parse(v.fecha) >= ms)
      r.recientes.push(v.id + ":" + v.total + ":" + v.estado + ":" + v.lineas.length + ":" + v.ticket);
    if (v.entrega && v.entrega.camionId && v.entrega.estado === "pendiente")
      r.pendientes.push(v.id + ":" + v.entrega.fecha); // stops on a route
  });
  D.pagos().forEach(function (p) {
    if (Date.parse(p.fecha) >= ms) r.cobros.push(p.id + ":" + p.monto + ":" + !!p.anulado + ":" + p.recibo);
  });
  D.productos().forEach(function (p) {
    p.variantes.forEach(function (v) {
      r.existencias[v.id] = v.existencias || 0;
    });
  });
  ["abiertas", "recientes", "cobros", "pendientes"].forEach(function (k) {
    r[k].sort();
  });
  return r;
}
async function existenciasServidor() {
  var filas = (
    await consulta(
      "select variante_id || ':' || sum(unidades) from public.movimientos where empresa_id='" +
        EMP +
        "' group by variante_id"
    )
  ).split("\n");
  var r = {};
  filas.forEach(function (l) {
    var p = l.split(":");
    r[p[0]] = Number(p[1]);
  });
  return r;
}
function kb(n) {
  return (n / 1024).toFixed(0) + " KB";
}

/* ---------------- Tests ---------------- */
var cola = [];
function prueba(nombre, fn) {
  cola.push([nombre, fn]);
}
var FULL,
  COMP,
  medidas = {};

prueba(
  "Large history (" +
    VENTAS +
    " sales over 2 years): the compact first sync downloads far less than the full one; both sizes are reported",
  async function () {
    FULL = await A.arrancar(dispositivo(USR, "dueno", { sinCompacto: true }));
    COMP = await A.arrancar(dispositivo(USR, "dueno"));
    var f = FULL.srv,
      c = COMP.srv;
    assert.equal(f.porFuncion.routero_sync_compacto, undefined, "the full device did not use the compact sync");
    assert.ok(
      c.porFuncion.routero_sync_compacto && c.porFuncion.routero_sync_compacto.llamadas >= 1,
      "the compact device used it"
    );
    assert.equal(FULL.D.ventas().length, VENTAS, "the full device has every sale");
    assert.ok(COMP.D.ventas().length < VENTAS / 3, "the compact device has the recent ones: " + COMP.D.ventas().length);
    medidas = {
      full: { bytes: f.bytes, lecturas: f.lecturas, ms: f.ms, ventas: FULL.D.ventas().length },
      compacto: { bytes: c.bytes, lecturas: c.lecturas, ms: c.ms, ventas: COMP.D.ventas().length },
    };
    console.log(
      "   full read   : " +
        kb(f.bytes) +
        " in " +
        f.lecturas +
        " requests (pages of 200), server " +
        f.ms.toFixed(0) +
        " ms, " +
        FULL.D.ventas().length +
        " sales on the device"
    );
    console.log(
      "   compact sync: " +
        kb(c.bytes) +
        " in " +
        c.lecturas +
        " requests (" +
        JSON.stringify(c.porFuncion) +
        "), server " +
        c.ms.toFixed(0) +
        " ms, " +
        COMP.D.ventas().length +
        " sales on the device"
    );
    console.log(
      "   ratio       : " +
        ((100 * c.bytes) / f.bytes).toFixed(1) +
        "% of the bytes, " +
        ((100 * c.lecturas) / f.lecturas).toFixed(1) +
        "% of the requests, " +
        ((100 * c.ms) / f.ms).toFixed(1) +
        "% of the server time"
    );
    assert.ok(c.bytes * 4 < f.bytes, "compact < 25% of the full bytes");
    assert.ok(c.lecturas * 4 < f.lecturas, "compact < 25% of the requests");
  }
);

prueba(
  "Same balances, stock, open sales, recent sales and payments on the compact device as on the full one (and stock = server)",
  async function () {
    var corte = await inicioCorte(COMP.D.cola().compacto[EMP + "|" + USR].corte);
    var a = resumen(FULL, corte),
      b = resumen(COMP, corte);
    A.eq(b.saldos, a.saldos, "customer balances");
    A.eq(b.abiertas, a.abiertas, "open sales");
    A.eq(b.recientes, a.recientes, "sales since the cut-off");
    A.eq(b.cobros, a.cobros, "payments since the cut-off");
    A.eq(b.pendientes, a.pendientes, "pending deliveries");
    A.eq(b.existencias, a.existencias, "stock");
    A.eq(b.existencias, await existenciasServidor(), "stock = server");
    assert.ok(
      Object.keys(a.saldos).length > 5 && a.abiertas.length > 50,
      "the fixture has open balances: " + a.abiertas.length
    );
    // the opening balance counts as "stock loaded" and the variant as used (it cannot be deleted as unused)
    var v = COMP.D.productos()[0].variantes[0];
    assert.equal(COMP.D.estadoStock(v), FULL.D.estadoStock(v));
    assert.ok(COMP.D.varianteConVentas(v.id));
    var cfg = COMP.D.config().numeracion;
    assert.ok(
      cfg.proximoTicket > VENTAS && cfg.proximoRecibo > VENTAS,
      "provisional numbers start after the highest known: " + JSON.stringify(cfg)
    );
    assert.equal(
      COMP.D.cola().cursores[EMP + "|" + USR],
      COMP.D.cola().compacto[EMP + "|" + USR].tope,
      "hand-over: the cursor is the snapshot revision"
    );
    assert.ok(COMP.S.historial() && COMP.S.historial().desde === corte, "the device knows its history is partial");
    assert.equal(FULL.S.historial(), null);
  }
);

prueba(
  "Hand-over: a payment on an OLD open sale, a void and a new sale after the snapshot reach the compact device once, with right numbers",
  async function () {
    var vieja = FULL.D.ventas()
      .filter(function (v) {
        return FULL.D.saldoVenta(v) > 0;
      })
      .sort(function (x, y) {
        return x.fecha < y.fecha ? -1 : 1;
      })[0];
    assert.ok(
      String(vieja.fecha) < COMP.D.cola().compacto[EMP + "|" + USR].corte,
      "an open sale older than the window"
    );
    FULL.D.registrarPago({ clienteId: vieja.clienteId, monto: 500, metodo: "Efectivo" });
    var reciente = FULL.D.ventas()
      .filter(function (v) {
        return v.estado !== "anulada" && v.tipo === "venta" && !(v.entrega && v.entrega.estado === "pendiente");
      })
      .sort(function (x, y) {
        return x.fecha < y.fecha ? 1 : -1;
      })[0];
    FULL.D.anularVenta(reciente.id, "Customer returned it");
    var x = FULL.D.productos()[0],
      vv = x.variantes[0];
    var nueva = FULL.D.registrarVenta(
      {
        clienteId: vieja.clienteId,
        lineas: [{ productoId: x.id, varianteId: vv.id, descripcion: "x", cajas: 3, precio: vv.precio }],
        entrega: { fecha: FULL.LP.util.hoy(), camionId: "" },
      },
      null
    ).venta;
    await A.asentar(FULL);
    await FULL.S.sincronizar();
    assert.equal(
      A.ops(FULL).length,
      0,
      JSON.stringify(
        A.ops(FULL).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(FULL.D.venta(nueva.id).ticket, VENTAS + 1);
    COMP.srv.reiniciarCuenta();
    await COMP.S.sincronizar();
    assert.deepEqual(Object.keys(COMP.srv.porFuncion), ["routero_cambios_desde"], "only the incremental read");
    var corte = await inicioCorte(COMP.D.cola().compacto[EMP + "|" + USR].corte),
      a = resumen(FULL, corte),
      b = resumen(COMP, corte);
    A.eq(b.saldos, a.saldos);
    A.eq(b.abiertas, a.abiertas);
    A.eq(b.recientes, a.recientes);
    A.eq(b.cobros, a.cobros);
    A.eq(b.existencias, a.existencias);
    A.eq(b.existencias, await existenciasServidor());
    assert.equal(COMP.D.venta(reciente.id).estado, "anulada");
    assert.equal(COMP.D.venta(nueva.id).ticket, VENTAS + 1);
    assert.equal(
      COMP.D.pagosDeVenta(vieja.id).length,
      2,
      "the old sale's first payment (from the snapshot) and the new one"
    );
  }
);

prueba(
  "Hand-over: an OLD fully paid sale that changes after the snapshot (account-deletion anonymization, a void) arrives complete: no false balance",
  async function () {
    var corte = await inicioCorte(COMP.D.cola().compacto[EMP + "|" + USR].corte);
    var viejas = FULL.D.ventas()
      .filter(function (v) {
        return String(v.fecha) < corte && v.estado !== "anulada" && FULL.D.saldoVenta(v) === 0 && !COMP.D.venta(v.id);
      })
      .sort(function (x, y) {
        return x.fecha < y.fecha ? -1 : 1;
      });
    var anonimizada = viejas.filter(function (v) {
        return v.creadaPor === VEND;
      })[0],
      anulada = viejas.filter(function (v) {
        return v.creadaPor !== VEND;
      })[0];
    assert.ok(anonimizada && anulada, "old paid sales outside the window");
    // what routero_private.borrado_procesar does to a deleted account's sales (datos - vendedor...): the sale row changes, its lines and payments do not
    await consulta(
      "update public.ventas set datos = datos - array['vendedor','creadaPor','correoVendedor'] where empresa_id='" +
        EMP +
        "' and id='" +
        anonimizada.id +
        "'"
    );
    FULL.D.anularVenta(anulada.id, "Old sale returned");
    await A.asentar(FULL);
    await FULL.S.sincronizar();
    assert.equal(A.ops(FULL).length, 0);
    await COMP.S.sincronizar();
    var a = resumen(FULL, corte),
      b = resumen(COMP, corte);
    A.eq(b.saldos, a.saldos, "customer balances");
    A.eq(b.abiertas, a.abiertas, "open sales");
    A.eq(b.existencias, a.existencias, "stock");
    [anonimizada.id, anulada.id].forEach(function (id) {
      var x = COMP.D.venta(id),
        y = FULL.D.venta(id);
      assert.ok(x, "the changed old sale is on the compact device");
      assert.equal(x.lineas.length, y.lineas.length, "with all its lines");
      assert.equal(
        COMP.D.pagos().filter(function (p) {
          return p.aplicaciones.some(function (k) {
            return k.ventaId === id;
          });
        }).length,
        FULL.D.pagos().filter(function (p) {
          return p.aplicaciones.some(function (k) {
            return k.ventaId === id;
          });
        }).length,
        "and all its payments"
      );
      assert.equal(COMP.D.saldoVenta(x), FULL.D.saldoVenta(y));
      assert.equal(x.estado, y.estado);
    });
  }
);

prueba(
  "Older history on demand: afterwards the compact device has exactly what the full one has; stock unchanged; the notice goes away",
  async function () {
    var antes = resumen(COMP, "0"),
      n = 0;
    assert.notEqual(COMP.S.avisoHistorial(), "");
    assert.equal(COMP.S.avisoHistorial("2999-01-01"), "", "no notice for a period inside the window");
    COMP.srv.reiniciarCuenta();
    var ok = await COMP.S.cargarHistorial(function (k) {
      n = k;
    });
    assert.equal(ok, true);
    assert.ok(n > VENTAS, "progress reported: " + n);
    console.log(
      "   older history: " +
        kb(COMP.srv.bytes) +
        " in " +
        COMP.srv.lecturas +
        " requests, server " +
        COMP.srv.ms.toFixed(0) +
        " ms"
    );
    assert.equal(COMP.D.ventas().length, FULL.D.ventas().length);
    assert.equal(COMP.D.pagos().length, FULL.D.pagos().length);
    assert.equal(
      COMP.D.movimientos().length,
      FULL.D.movimientos().length,
      "every movement, and no opening balance left"
    );
    assert.ok(
      !COMP.D.movimientos().some(function (m) {
        return m.tipo === "saldo";
      })
    );
    var a = resumen(FULL, "0"),
      b = resumen(COMP, "0");
    A.eq(b, a, "everything the same, including every sale and payment");
    A.eq(b.existencias, antes.existencias, "stock unchanged by the history");
    assert.equal(COMP.S.historial(), null);
    assert.equal(COMP.S.avisoHistorial(), "");
    await COMP.S.sincronizar();
    A.eq(resumen(COMP, "0"), a, "a later sync changes nothing");
  }
);

prueba(
  "Interrupted first sync: it resumes from the same snapshot page (same tope and cut-off) and ends equal to the full device",
  async function () {
    var D3 = dispositivo(USR, "dueno", { paginaCompacta: 300 });
    D3.srv.cortarTras = 2; // the network drops after two pages
    await assert.rejects(A.arrancar(D3), undefined, "opening the company fails while the first read is incomplete");
    var st = D3.D.cola().compacto[EMP + "|" + USR];
    assert.ok(st && !st.terminado && st.siguiente, "stopped in the middle: " + JSON.stringify(st));
    var hechas = D3.srv.llamadas.length;
    D3.srv.desconectado = false;
    D3.srv.cortarTras = null;
    await D3.S.sincronizar();
    var siguiente = D3.srv.llamadas.slice(hechas).filter(function (l) {
      return l.nombre === "routero_sync_compacto";
    })[0];
    assert.equal(siguiente.args.p_tope, st.tope);
    assert.equal(siguiente.args.p_corte, st.corte);
    assert.ok(siguiente.args.p_entidad, "continues from its page");
    assert.ok(D3.D.cola().compacto[EMP + "|" + USR].terminado);
    var corte = await inicioCorte(st.corte);
    A.eq(resumen(D3, corte), resumen(FULL, corte));
  }
);

prueba(
  "Offline sale in the middle of an interrupted first sync: sent first, the first sync then resumes; stock and balance right, nothing counted twice",
  async function () {
    var D5 = dispositivo(USR, "dueno", { paginaCompacta: 300 });
    D5.srv.cortarTras = 2; // the catalog and the customers are on the device, then the network drops
    await assert.rejects(
      A.arrancar(D5),
      undefined,
      "opening fails while the first read is incomplete (the app keeps the login screen)"
    );
    var st = D5.D.cola().compacto[EMP + "|" + USR];
    assert.ok(st && !st.terminado, "first sync not finished");
    var vid = "d0000000-0000-4000-8000-000000000007",
      cli = "c0000000-0000-4000-8000-000000000005";
    assert.ok(D5.D.variante(vid) && D5.D.cliente(cli), "catalog and customer already on the device");
    var antes = D5.D.variante(vid).variante.existencias;
    var r = A.ventaDe(D5, 4, { varianteId: vid, clienteId: cli, entrega: { fecha: D5.LP.util.hoy(), camionId: "" } });
    assert.equal(D5.D.variante(vid).variante.existencias, antes - 4, "the local sale takes the stock right away");
    assert.ok(A.ops(D5).length > 0, "the sale waits in the outbox");
    D5.srv.desconectado = false;
    D5.srv.cortarTras = null;
    await A.asentar(D5);
    await D5.S.sincronizar();
    await A.reposo(D5);
    await D5.S.sincronizar();
    assert.equal(
      A.ops(D5).length,
      0,
      JSON.stringify(
        A.ops(D5).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.ok(D5.D.cola().compacto[EMP + "|" + USR].terminado, "the first sync finished from its saved page");
    A.eq(resumen(D5, "0").existencias, await existenciasServidor(), "stock = server (the local sale counted once)");
    var v = D5.D.venta(r.venta.id);
    assert.ok(v && !v.ticketProvisional && v.ticket > VENTAS, "the server numbered it: " + (v && v.ticket));
    await FULL.S.sincronizar();
    assert.equal(D5.D.saldoCliente(cli), FULL.D.saldoCliente(cli), "the customer's balance equals the full device's");
  }
);

prueba(
  "Deploy order: a server without routero_sync_compacto (404 / PGRST202) gets the full read, once, with the same result",
  async function () {
    var D4 = await A.arrancar(dispositivo(USR, "dueno", { sinFuncion: true }));
    assert.equal(
      D4.srv.llamadas.filter(function (l) {
        return l.nombre === "routero_sync_compacto";
      }).length,
      1
    );
    assert.ok(
      D4.srv.llamadas.some(function (l) {
        return l.nombre === "routero_cambios_desde" && l.args.p_revision === 0;
      })
    );
    A.eq(resumen(D4, "0"), resumen(FULL, "0"));
    assert.equal(D4.S.historial(), null, "a full read has the whole history");
    await D4.S.sincronizar();
    assert.equal(
      D4.srv.llamadas.filter(function (l) {
        return l.nombre === "routero_sync_compacto";
      }).length,
      1,
      "not asked again every cycle"
    );
  }
);

prueba(
  "Price with no list price (20261126000200): the compact snapshot, the history and the incremental feed carry origen_precio 'sin_lista' and precio_sin_lista exactly like the full read",
  async function () {
    var rpc = function (usuario, nombre, args) {
      return servidor(usuario).cliente().rpc(nombre, args).abortSignal();
    };
    var sv = "d0000000-0000-4000-8000-000000000030";
    await consulta("update public.variantes set precio_centavos = null where id = '" + sv + "'");
    var venta = async function () {
      // through the real server: dispatch has no venta:cambiar_precio
      var id = A.randomUUID(),
        x = await rpc(DESP, "routero_venta_confirmar", {
          p_empresa: EMP,
          p_op: A.randomUUID(),
          p_venta: {
            id: id,
            cliente_id: "c0000000-0000-4000-8000-000000000003",
            lineas: [{ id: A.randomUUID(), variante_id: sv, cantidad: 2, precio_centavos: 777 }],
          },
        });
      assert.equal(x.data && x.data.precios_lineas[0].origen, "sin_lista", JSON.stringify(x));
      return id;
    };
    var antes = await venta(); // in the compact snapshot of a new device
    var c = await A.arrancar(dispositivo(USR, "dueno")),
      corte = c.D.cola().compacto[EMP + "|" + USR].corte;
    var despues = await venta(); // through the incremental feed
    // an OLD paid sale written the same way, changed after c's snapshot: completed through mode 'ventas'
    var vieja = FULL.D.ventas().filter(function (v) {
      return String(v.fecha) < corte && v.estado !== "anulada" && FULL.D.saldoVenta(v) === 0 && !c.D.venta(v.id);
    })[5];
    await consulta(
      'update public.lineas_venta set datos = datos || \'{"origen_precio":"sin_lista"}\', precio_lista_centavos = null where venta_id = \'' +
        vieja.id +
        "';" +
        "update public.ventas set datos = datos || '{\"precio_sin_lista\":true}' where id = '" +
        vieja.id +
        "'"
    );
    var otra = FULL.D.ventas().filter(function (v) {
      return String(v.fecha) < corte && v.estado !== "anulada" && v.id !== vieja.id && !c.D.venta(v.id);
    })[9];
    await consulta(
      'update public.lineas_venta set datos = datos || \'{"origen_precio":"sin_lista"}\', precio_lista_centavos = null where venta_id = \'' +
        otra.id +
        "'"
    );
    await c.S.sincronizar();
    var f = await A.arrancar(dispositivo(USR, "dueno", { sinCompacto: true }));
    var vista = function (m, id) {
      var v = m.D.venta(id);
      return (
        v && {
          sinLista: v.precioSinLista,
          lineas: v.lineas
            .map(function (l) {
              return [l.origenPrecio, l.precio, l.precioLista === undefined ? "u" : l.precioLista, l.especial];
            })
            .sort(),
        }
      );
    };
    [antes, despues].forEach(function (id) {
      assert.equal(vista(f, id).sinLista, true);
      A.eq(vista(f, id).lineas, [["sin_lista", 777, null, false]]);
    });
    A.eq(vista(c, antes), vista(f, antes), "sale in the compact snapshot = full read");
    A.eq(vista(c, despues), vista(f, despues), "sale from the incremental feed after the hand-over = full read");
    assert.equal(vista(f, vieja.id).sinLista, true);
    A.eq(
      vista(c, vieja.id),
      vista(f, vieja.id),
      "old sale changed after the snapshot (completed through mode 'ventas') = full read"
    );
    assert.ok(!c.D.venta(otra.id), "an old sale whose lines changed but not the sale row stays in the history");
    assert.equal(await c.S.cargarHistorial(), true);
    A.eq(vista(c, otra.id), vista(f, otra.id), "old sale loaded with the history = full read");
    // stock is compared with the server: the full read gets a variant's stock wrong when the variant row changed after its movements
    // (rows arrive by revision, the movements before the variant exists on the device); a known limitation of the old path, reported
    var rc = resumen(c, "0"),
      rf = resumen(f, "0"),
      srvStock = await existenciasServidor();
    A.eq(rc.existencias, srvStock, "stock = server");
    delete rc.existencias;
    delete rf.existencias;
    A.eq(rc, rf, "and after the history everything equals the full read");
  }
);

prueba("Driver: the compact first sync has the same pending stops as the full one, and no stock", async function () {
  var a = await A.arrancar(dispositivo(CHOF, "chofer", { sinCompacto: true })),
    b = await A.arrancar(dispositivo(CHOF, "chofer"));
  var ra = resumen(a, "0"),
    rb = resumen(b, "0");
  assert.ok(ra.pendientes.length > 0);
  A.eq(rb.pendientes, ra.pendientes);
  assert.equal(b.D.movimientos().length, 0);
  assert.ok(b.D.ventas().length < a.D.ventas().length / 3);
  b.D.ventas().forEach(function (v) {
    assert.ok(a.D.venta(v.id), "nothing the full read would not have");
  });
});

prueba(
  "Differential, per profile (driver, seller, dispatch): compact first sync + all the history on demand = exactly what the full read gives",
  async function () {
    var ids = function (l) {
      return l
        .map(function (x) {
          return x.id;
        })
        .sort();
    };
    for (var p of [
      [CHOF, "chofer"],
      [VEND, "vendedor"],
      [DESP, "despacho"],
    ]) {
      var a = await A.arrancar(dispositivo(p[0], p[1], { sinCompacto: true })),
        b = await A.arrancar(dispositivo(p[0], p[1]));
      assert.ok(
        b.D.cola().compacto[EMP + "|" + p[0]] && b.D.cola().compacto[EMP + "|" + p[0]].terminado,
        p[1] + ": used the compact sync"
      );
      if (b.S.historial()) assert.equal(await b.S.cargarHistorial(), true);
      A.eq(ids(b.D.ventas()), ids(a.D.ventas()), p[1] + ": same sales");
      A.eq(ids(b.D.pagos()), ids(a.D.pagos()), p[1] + ": same payments");
      A.eq(ids(b.D.movimientos()), ids(a.D.movimientos()), p[1] + ": same movements");
      A.eq(ids(b.D.clientes()), ids(a.D.clientes()), p[1] + ": same customers");
      A.eq(Object.keys(b.D.cola().paradas).sort(), Object.keys(a.D.cola().paradas).sort(), p[1] + ": same stops");
      A.eq(Object.keys(b.D.cola().rutas).sort(), Object.keys(a.D.cola().rutas).sort(), p[1] + ": same routes");
      var ra = resumen(a, "0"),
        rb = resumen(b, "0");
      delete ra.existencias;
      delete rb.existencias; // stock: see the 'sin_lista' test
      A.eq(rb, ra, p[1] + ": same balances, sales, payments and deliveries");
      A.eq(
        b.D.ventas()
          .map(function (v) {
            return v.id + ":" + v.lineas.length;
          })
          .sort(),
        a.D.ventas()
          .map(function (v) {
            return v.id + ":" + v.lineas.length;
          })
          .sort(),
        p[1] + ": same lines"
      );
    }
  }
);

(async function () {
  var ok = 0,
    mal = 0;
  try {
    await preparar();
  } catch (e) {
    console.log("✗ No se pudo preparar la base de pruebas\n   → " + e.message);
    await limpiar();
    process.exit(1);
  }
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log(
        "✗ " +
          cola[i][0] +
          "\n   → " +
          (e && e.stack
            ? [e.message.split("\n").slice(0, 6).join(" ")]
                .concat(
                  e.stack
                    .split("\n")
                    .filter(function (l) {
                      return /prueba_sync_compacto_pg\.js|js\/0/.test(l);
                    })
                    .slice(0, 3)
                )
                .join("\n   ")
            : e)
      );
      mal++;
    }
  }
  await limpiar();
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
