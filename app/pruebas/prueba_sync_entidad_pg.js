/* =====================================================================
   pruebas/prueba_sync_entidad_pg.js — Sincronización por entidad contra PostgreSQL REAL con el esquema v2
   Uso: PGURL=postgres://usuario:clave@localhost:5432 node pruebas/prueba_sync_entidad_pg.js
   Sin PGURL se omite (correr.js la salta). NUNCA apuntar PGURL a un Supabase real: crea y borra una base.
   Los archivos reales js/01-almacen.js y js/04-sync-entidad.js hablan con las funciones SQL de verdad
   (routero_venta_confirmar, routero_abono_registrar, routero_venta_anular, routero_ruta_guardar,
   routero_aplicar, routero_variante_guardar, routero_inventario_registrar, routero_camion_guardar, routero_choferes
   y routero_cambios_desde) a través de psql, con el rol "authenticated" y el usuario del
   dispositivo en request.jwt.claim.sub. Varios dispositivos (dueño, vendedor, chofer) con su IndexedDB falso.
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
  vm = require("node:vm"),
  assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."),
  BD = "lp_sync_entidad_" + process.pid;
var EMP = A.EMP,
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
function psql(url, sql, vars, entrada) {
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
/** Servidor de un dispositivo: cada RPC corre en una sesión psql con rol authenticated y ese usuario. */
function servidor(usuario) {
  var s = { llamadas: [], desconectado: false, perderRespuesta: 0 };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            var firma = FIRMAS[nombre],
              vars = { sub: usuario },
              llamada = [];
            Object.keys(firma).forEach(function (k, i) {
              if (args[k] === null || args[k] === undefined) {
                llamada.push(k + " => null::" + firma[k]);
                return;
              } // SQL NULL, like PostgREST
              vars["a" + i] =
                Array.isArray(args[k]) && /\[\]$/.test(firma[k])
                  ? "{" + args[k].join(",") + "}"
                  : typeof args[k] === "object"
                    ? JSON.stringify(args[k])
                    : String(args[k]); // arrays as SQL array literals
              llamada.push(k + " => :'a" + i + "'::" + firma[k]);
            });
            var sql =
              "set role authenticated;\nselect set_config('request.jwt.claim.sub', :'sub', false);\nselect public." +
              nombre +
              "(" +
              llamada.join(", ") +
              ")::text;\n";
            var salida;
            try {
              salida = await psql(baseUrl(BD), sql, vars);
            } catch (e) {
              var m = /ERROR:\s+(\w{5}):\s+(.*)/.exec(e.stderr || "");
              return { error: { message: m ? m[2] : e.message, code: m ? m[1] : "" } };
            }
            if (s.perderRespuesta > 0 && nombre !== "routero_cambios_desde") {
              s.perderRespuesta--;
              return { error: { message: "AbortError: timeout", code: "" } };
            }
            var lineas = salida.trim().split("\n");
            return { data: JSON.parse(lineas[lineas.length - 1]) };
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
function dispositivo(usuario, rol, opc) {
  opc = Object.assign({}, opc || {});
  opc.srv = servidor(usuario);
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

/* ---------------- Base de datos desechable ---------------- */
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
  // every migration in name order (the baseline schema first, then each later file)
  var dirMig = path.join(RAIZ, "../supabase/migrations");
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
      "insert into public.empresas(id,nombre) values (" + u(EMP) + ",'Empresa A');",
      "insert into public.membresias(empresa_id,usuario_id,rol,activa) values (" +
        u(EMP) +
        "," +
        u(USR) +
        ",'dueno',true),(" +
        u(EMP) +
        "," +
        u(VEND) +
        ",'vendedor',true),(" +
        u(EMP) +
        "," +
        u(CHOF) +
        ",'chofer',true),(" +
        u(EMP) +
        "," +
        u(CHOF2) +
        ",'chofer',true),(" +
        u(EMP) +
        "," +
        u(DESP) +
        ",'despacho',true);",
      "insert into public.productos(empresa_id,id,datos) values (" +
        u(EMP) +
        "," +
        u(P1) +
        ',\'{"nombre":"Coca-Cola","activo":true}\');',
      "insert into public.variantes(empresa_id,id,producto_id,datos) values (" +
        u(EMP) +
        "," +
        u(V1) +
        "," +
        u(P1) +
        ',\'{"tamano":"12 oz","sabor":"Original","unidades":24,"precio":1000}\');',
      "insert into public.clientes(empresa_id,id,datos) values (" +
        u(EMP) +
        "," +
        u(C1) +
        ',\'{"nombre":"Tienda Uno","direccion":"Calle 1","telefono":"2155550100"}\');',
      "insert into public.camiones(empresa_id,id,datos) values (" +
        u(EMP) +
        "," +
        u(CAM) +
        ',\'{"nombre":"Camion 1","capacidad":400,"chofer_id":"' +
        CHOF +
        "\"}');",
      "insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values (" +
        u(EMP) +
        ",gen_random_uuid()," +
        u(V1) +
        ",100,'entrada');",
    ].join("\n")
  );
}
async function limpiar() {
  try {
    await psql(baseUrl("postgres"), "drop database if exists " + BD + ";\n");
  } catch (e) {
    /* nada */
  }
}

/* ---------------- Pruebas ---------------- */
var cola = [];
function prueba(nombre, fn) {
  cola.push([nombre, fn]);
}
var ops = A.ops;
var existenciasServidor = function () {
  return numero("select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + V1 + "'");
};
var D1, D2, D3, vtA, vtB, pagoA; // dispositivos: dueño, vendedor, chofer

prueba(
  "Dueño: baja el catálogo, el cliente y las existencias con cambios_desde paginado (páginas de 2)",
  async function () {
    D1 = await A.arrancar(dispositivo(USR, "dueno", { pagina: 2, sinCompacto: true })); // this test is about cambios_desde paging
    assert.equal(D1.D.productos().length, 1);
    assert.equal(D1.D.variante(V1).variante.precio, 1000);
    assert.equal(D1.D.variante(V1).variante.existencias, 100);
    assert.equal(D1.D.cliente(C1).nombre, "Tienda Uno");
    assert.equal(D1.D.cliente(C1).version, 1);
    var camion = D1.D.config().camiones.filter(function (c) {
      return c.id === CAM;
    })[0];
    assert.equal(camion.choferId, CHOF);
    var paginas = D1.srv.llamadas.filter(function (l) {
      return l.nombre === "routero_cambios_desde";
    }).length;
    assert.ok(paginas >= 3, "se leyó por páginas: " + paginas);
    assert.equal(
      D1.idb.kv.get("cola").cursores[EMP + "|" + USR],
      await numero("select revision from public.routero_senal where empresa_id='" + EMP + "'")
    );
  }
);

prueba(
  "Sin conexión: cliente nuevo, venta con cobro, abono y ruta se encolan y al volver se aplican en orden con números del servidor",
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
      entrega: { fecha: D1.LP.util.sumarDias(D1.LP.util.hoy(), 1), camionId: CAM },
    });
    vtA = r.venta;
    pagoA = r.pago;
    var abono = D1.D.registrarPago({ clienteId: cli.id, monto: 1000, metodo: "Zelle" });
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
    assert.equal(D1.D.pago(abono.id).recibo, "REC-00002");
    assert.equal(await numero("select ticket from public.ventas where id='" + vtA.id + "'"), 1);
    assert.equal(await numero("select pagado_centavos from public.ventas where id='" + vtA.id + "'"), 3000);
    assert.equal(await numero("select count(*) from public.paradas where venta_id='" + vtA.id + "'"), 1);
    assert.equal(D1.D.variante(V1).variante.existencias, 95);
    assert.equal(await existenciasServidor(), 95);
    assert.equal(await numero("select count(*) from public.clientes where id='" + cli.id + "'"), 1);
  }
);

prueba("Reintento tras un tiempo agotado: mismo op_id, una sola venta y ticket consecutivo", async function () {
  D1.srv.perderRespuesta = 1;
  D1.srv.llamadas.length = 0;
  var r = A.ventaDe(D1, 1, { clienteId: C1 });
  await A.asentar(D1);
  var ahora = Date.now; // a timeout starts the overload backoff: let the wait pass for the retry
  Date.now = function () {
    return ahora() + 400000;
  };
  try {
    await D1.S.sincronizar();
  } finally {
    Date.now = ahora;
  }
  var envios = D1.srv.llamadas.filter(function (l) {
    return l.nombre === "routero_venta_confirmar";
  });
  assert.equal(envios.length, 2);
  assert.equal(envios[0].args.p_op, envios[1].args.p_op);
  assert.equal(await numero("select count(*) from public.ventas where empresa_id='" + EMP + "'"), 2);
  assert.equal(D1.D.venta(r.venta.id).ticket, 2);
  assert.equal(ops(D1).length, 0);
  assert.equal(
    await numero(
      "select count(*) from routero_private.operaciones_aplicadas where op_id='" + envios[0].args.p_op + "'"
    ),
    1
  );
});

prueba(
  "Vendedor (otro dispositivo): recibe lo del dueño una sola vez, vende y los números siguen sin repetirse",
  async function () {
    D2 = await A.arrancar(dispositivo(VEND, "vendedor"));
    // el vendedor (propias_dia) NO recibe las ventas de otras personas: se filtran en el servidor por quien las creó
    assert.equal(D2.D.ventas().length, 0, "el vendedor no baja las ventas del dueño");
    assert.ok(!D2.D.venta(vtA.id));
    assert.equal(
      D2.D.variante(V1).variante.existencias,
      await existenciasServidor(),
      "inventario igual al del servidor"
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
      "su propia venta no se cuenta dos veces"
    );
    await D1.S.sincronizar();
    assert.equal(D1.D.venta(vtB.id).ticket, 3);
    assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor());
  }
);

prueba(
  "Anular (dueño): el servidor revierte inventario y cobros; el vendedor lo ve al leer; el vendedor no puede anular",
  async function () {
    assert.throws(function () {
      D2.D.anularVenta(vtB.id, "no");
    }, /motivo/);
    var antesInv = D2.D.variante(V1).variante.existencias;
    D2.D.anularVenta(vtB.id, "Anulada por el vendedor");
    await A.asentar(D2);
    // hallazgo 5: Routero rechazó la anulación, así que aquí NO queda anulada ni con el inventario devuelto de más
    assert.equal(D2.D.venta(vtB.id).estado, "abierta", "la anulación rechazada se revierte en este dispositivo");
    assert.equal(D2.D.variante(V1).variante.existencias, antesInv, "el inventario quedó como estaba");
    assert.ok(!D2.D.venta(vtB.id).anuladaAqui);
    var op = null;
    assert.equal(
      await numero("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"),
      0,
      "sin permiso de dueño no se anula"
    );
    var rechazada = ops(D2).filter(function (o) {
      return o.accion === "venta.anular";
    })[0];
    assert.equal(rechazada.estado, "rechazada");
    assert.match(rechazada.error, /sin permiso/);
    assert.match(D2.S.texto(), /rechazo/);
    D2.S.descartar(rechazada.op_id);
    await D1.S.sincronizar();
    D1.D.anularVenta(vtB.id, "Cliente canceló el pedido");
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(await numero("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"), 1);
    assert.equal(
      await numero("select count(*) from public.pagos where venta_id='" + vtB.id + "' and estado='anulado'"),
      1
    );
    assert.equal(
      await numero("select count(*) from public.movimientos where venta_id='" + vtB.id + "' and tipo='anulacion'"),
      1
    );
    assert.equal(
      D1.D.variante(V1).variante.existencias,
      await existenciasServidor(),
      "el dueño no cuenta dos veces la reversión"
    );
    await D2.S.sincronizar();
    assert.equal(D2.D.venta(vtB.id).estado, "anulada");
    assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
    assert.equal(D2.D.pagadoVenta(vtB.id), 0);
    void op;
  }
);

prueba(
  "Conflicto real: dos dispositivos editan la misma ficha; el que llega tarde queda en conflicto y puede reenviar",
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
    assert.equal(
      await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"),
      "215-555-2222"
    );
    D1.srv.desconectado = false;
    await D1.S.sincronizar();
    var op = ops(D1).filter(function (o) {
      return o.entidad === "clientes";
    })[0];
    assert.equal(op.estado, "conflicto");
    assert.match(D1.S.texto(), /conflicto/);
    assert.equal(D1.D.cliente(C1).telefono, "215-555-1111", "lo local se conserva");
    assert.equal(
      await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"),
      "215-555-2222",
      "el servidor no se pisa"
    );
    var viejo = op.op_id;
    await D1.S.resolver(viejo, "mio");
    await D1.S.sincronizar();
    assert.equal(
      await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"),
      "215-555-1111"
    );
    assert.equal(ops(D1).length, 0);
  }
);

prueba(
  "Variante: el dueño edita precio y atributos; el vendedor lo recibe; el servidor no deja editar a quien no es dueño",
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
    assert.equal(await numero("select precio_centavos from public.variantes where id='" + V1 + "'"), 1250);
    assert.equal(
      await consulta("select datos->>'sabor' || '/' || (datos->>'minimo') from public.variantes where id='" + V1 + "'"),
      "Clásica/6"
    );
    assert.equal(await numero("select costo_centavos from routero_private.costos where variante_id='" + V1 + "'"), 700);
    assert.equal(await numero("select version from public.variantes where id='" + V1 + "'"), 2);
    assert.equal(D1.D.variante(V1).variante.version, 2);
    await D2.S.sincronizar();
    var vv = D2.D.variante(V1).variante;
    assert.equal(vv.precio, 1250);
    assert.equal(vv.minimo, 6);
    assert.equal(vv.sabor, "Clásica");
    assert.ok(vv.costo === undefined, "el vendedor no recibe el costo");
    // el dueño que lee desde cero recibe también el costo
    assert.equal(D1.D.variante(V1).variante.costo, 700);
    // presentación nueva con producto nuevo: alta de ambas y una venta que la usa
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
    assert.equal(await numero("select precio_centavos from public.variantes where id='" + nv + "'"), 500);
    assert.equal(
      await numero("select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + nv + "'"),
      26
    );
    assert.equal(D1.D.variante(nv).variante.existencias, 26);
    assert.ok(D1.D.venta(rr.venta.id).ticket > 0 && !D1.D.venta(rr.venta.id).ticketProvisional);
    // permisos del servidor (llamada directa, sin pasar por el cliente): vendedor y chofer no escriben variantes ni inventario
    var rpc = function (usuario, nombre, args) {
      return servidor(usuario).cliente().rpc(nombre, args).abortSignal();
    };
    var r = await rpc(VEND, "routero_variante_guardar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_version: 2,
      p_variante: { id: V1, precio_centavos: 1 },
    });
    assert.equal(r.error.code, "42501");
    r = await rpc(VEND, "routero_inventario_registrar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_mov: { tipo: "entrada", lineas: [{ id: A.randomUUID(), variante_id: V1, unidades: 1 }] },
    });
    assert.equal(r.error.code, "42501");
    r = await rpc(CHOF, "routero_choferes", { p_empresa: EMP });
    assert.equal(r.error.code, "42501");
    assert.equal(await numero("select precio_centavos from public.variantes where id='" + V1 + "'"), 1250);
  }
);

prueba(
  "Inventario: la entrada y el conteo físico del despacho se aplican en el servidor y llegan al dueño y al vendedor sin contarse dos veces",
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
    var antes = await existenciasServidor();
    assert.equal(
      await numero(
        "select count(*) from public.movimientos where tipo='entrada' and variante_id='" +
          V1 +
          "' and unidades=20 and usuario_id='" +
          DESP +
          "'"
      ),
      1
    );
    assert.equal(DD.D.variante(V1).variante.existencias, antes, "su existencia local coincide con la del servidor");
    var conteo = antes - 7;
    DD.D.ajustarExistencia(V1, conteo, "Conteo de la tarde");
    await A.asentar(DD);
    await DD.S.sincronizar();
    assert.equal(await existenciasServidor(), conteo);
    assert.equal(
      await numero(
        "select count(*) from public.movimientos where tipo='ajuste' and unidades=-7 and (datos->>'conteo')::int=" +
          conteo
      ),
      1
    );
    assert.equal(
      await numero(
        "select count(*) from routero_private.auditoria where accion='inventario.ajuste' and usuario_id='" + DESP + "'"
      ),
      1
    );
    assert.equal(DD.D.variante(V1).variante.existencias, conteo, "el eco del servidor no cuenta el ajuste dos veces");
    await D1.S.sincronizar();
    await D2.S.sincronizar();
    assert.equal(D1.D.variante(V1).variante.existencias, conteo);
    assert.equal(D2.D.variante(V1).variante.existencias, conteo);
    // el vendedor no sube movimientos: queda solo local, sin llamada
    var n = D2.srv.llamadas.length;
    D2.D.recibirMercancia([{ varianteId: V1, cajas: 3 }], "no debe subir");
    await A.asentar(D2);
    assert.equal(
      D2.srv.llamadas.slice(n).filter(function (l) {
        return l.nombre === "routero_inventario_registrar";
      }).length,
      0
    );
    assert.equal(await existenciasServidor(), conteo);
    D2.D.ajustarExistencia(V1, conteo, "volver al valor del servidor");
    await A.asentar(D2); // deja el local cerca del servidor
  }
);

prueba(
  "Chofer: recibe las ventas (líneas y cobros) y los clientes de las paradas de SU ruta y nada de inventario; las lápidas llegan al quitarle una parada",
  async function () {
    D3 = await A.arrancar(dispositivo(CHOF, "chofer"));
    var c = D3.D.cola();
    assert.equal(Object.keys(c.rutas).length, 1);
    assert.equal(Object.keys(c.paradas).length, 1);
    assert.equal(D3.D.ventas().length, 1);
    assert.equal(D3.D.ventas()[0].id, vtA.id);
    assert.equal(D3.D.venta(vtA.id).lineas.length, 1);
    assert.equal(D3.D.pagadoVenta(vtA.id), 3000, "sus cobros llegaron");
    assert.equal(D3.D.venta(vtA.id).ticket, D1.D.venta(vtA.id).ticket);
    assert.equal(D3.D.movimientos().length, 0, "nada de inventario");
    assert.ok(!D3.D.cliente(C1), "no recibe fichas de clientes que no están en su ruta");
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
      "ni las ventas de otras rutas"
    );
    // lo que ve por la API de tablas (RLS) es lo mismo: su venta, sus cobros y su cliente; nada de movimientos ni catálogo
    var rls = async function (t) {
      return numero(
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
    // el chofer marca la entrega y cobra el saldo: el servidor lo acepta (es su ruta) y el dueño lo recibe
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
    assert.equal(await consulta("select estado from public.paradas where venta_id='" + vtA.id + "'"), "entregada");
    // otra venta del mismo cliente en su ruta: llega; el dueño le quita la parada y el chofer recibe las lápidas de la parada, la venta y sus líneas (el cliente se queda: sigue en otra parada)
    var rc = A.ventaDe(D1, 1, {
      clienteId: D1.D.clientes().filter(function (x) {
        return x.nombre === "Bodega Dos";
      })[0].id,
      entrega: { fecha: D1.LP.util.sumarDias(D1.LP.util.hoy(), 1), camionId: CAM },
    });
    await A.asentar(D1);
    await D1.S.sincronizar();
    await D3.S.sincronizar();
    assert.equal(D3.D.ventas().length, 2);
    assert.equal(Object.keys(D3.D.cola().paradas).length, 2);
    D1.D.actualizarEntrega(rc.venta.id, { camionId: "" });
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(await numero("select count(*) from public.paradas where venta_id='" + rc.venta.id + "'"), 0);
    await D3.S.sincronizar();
    assert.equal(Object.keys(D3.D.cola().paradas).length, 1, "la baja de la parada llegó al chofer");
    assert.equal(D3.D.ventas().length, 1, "la venta que ya no es de su ruta desapareció de su teléfono");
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
      "el cliente sigue: la otra parada lo necesita"
    );
    assert.equal(
      D3.idb.kv.get("cola").cursores[EMP + "|" + CHOF],
      await numero("select revision from public.routero_senal where empresa_id='" + EMP + "'")
    );
    assert.equal(
      await numero("select count(*) from public.ventas where id='" + rc.venta.id + "'"),
      1,
      "la venta sigue en el servidor para el dueño"
    );
  }
);

prueba(
  "Camión: el dueño asigna un chofer de la lista del equipo; la ruta futura pasa al chofer nuevo; el anterior recibe las lápidas y el nuevo las ventas",
  async function () {
    var lista = await D1.S.choferes();
    assert.deepEqual(
      lista
        .map(function (x) {
          return x.correo;
        })
        .sort(),
      ["chofer2@x.com", "chofer@x.com"]
    );
    // ruta futura con una venta y su cobro, del chofer 1
    var fecha = D1.LP.util.sumarDias(D1.LP.util.hoy(), 2);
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
      entrega: { fecha: fecha, camionId: CAM },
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
    var ruta = await consulta("select chofer_id from public.rutas where fecha='" + fecha + "'");
    assert.equal(ruta, CHOF);
    var D4 = await A.arrancar(dispositivo(CHOF2, "chofer")),
      D5 = await A.arrancar(dispositivo(CHOF, "chofer"));
    assert.equal(D5.D.ventas().length, 2, "el chofer 1 tiene la venta de su ruta (y la de la ruta de mañana)");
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
    assert.equal(await consulta("select datos->>'chofer_id' from public.camiones where id='" + CAM + "'"), CHOF2);
    assert.equal(
      await consulta("select chofer_id from public.rutas where fecha='" + fecha + "'"),
      CHOF2,
      "la ruta de esa fecha pasó al chofer nuevo"
    );
    await D4.S.sincronizar();
    await D5.S.sincronizar();
    assert.equal(
      D4.D.ventas().length,
      2,
      "(la ruta de mañana también pasó a él) el chofer nuevo recibe la venta, su cobro y su cliente aunque esas filas sean más viejas que su cursor"
    );
    assert.equal(D4.D.venta(r.venta.id).lineas.length, 1);
    assert.equal(D4.D.pagadoVenta(r.venta.id), D1.D.pagadoVenta(r.venta.id));
    assert.ok(D4.D.cliente(cli.id));
    assert.equal(D4.D.paradas(fecha, CAM).length, 1);
    assert.equal(D5.D.ventas().length, 0, "el chofer anterior ya no la tiene");
    assert.equal(
      D5.D.clientes().filter(function (x) {
        return x.nombre !== "Público en general";
      }).length,
      0
    );
    assert.equal(Object.keys(D5.D.cola().paradas).length, 0);
    // el dueño (alcance todas) sigue viendo todo; el vendedor (propias_dia) no ve ventas ajenas
    await D2.S.sincronizar();
    assert.ok(!D2.D.venta(r.venta.id), "el vendedor no ve la venta del dueño");
    assert.ok(D1.D.venta(r.venta.id));
    // despacho puede asignar; el vendedor no genera operaciones de camión; un chofer que no existe en el equipo no se acepta
    var rpc = function (usuario, nombre, args) {
      return servidor(usuario).cliente().rpc(nombre, args).abortSignal();
    };
    var x = await rpc(VEND, "routero_camion_guardar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, capacidad: 10 },
    });
    assert.equal(x.error.code, "42501");
    x = await rpc(DESP, "routero_camion_guardar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, chofer_id: VEND },
    });
    assert.equal(x.error.code, "22023");
    x = await rpc(DESP, "routero_camion_guardar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_version: 2,
      p_camion: { id: CAM, chofer_id: CHOF },
    });
    assert.equal(x.data.estado, "aplicada");
  }
);

prueba("Despacho cobra offline una venta ajena y reintenta sin duplicar pago ni recibo", async function () {
  var cli = D2.D.guardarCliente({ nombre: "Abono de despacho", direccion: "Prueba", telefono: "" });
  var venta = A.ventaDe(D2, 2, { clienteId: cli.id }).venta;
  await A.asentar(D2);
  await D2.S.sincronizar();
  assert.equal(ops(D2).length, 0);
  var DD = await A.arrancar(dispositivo(DESP, "despacho"));
  assert.ok(DD.D.venta(venta.id), "despacho recibe la venta del vendedor");
  var antes = await numero("select coalesce(max(recibo),0) from public.pagos");
  DD.srv.desconectado = true;
  var pago = DD.D.registrarPago({ clienteId: cli.id, monto: 500, metodo: "Efectivo" });
  await A.asentar(DD);
  assert.equal(ops(DD).length, 1);
  assert.equal(ops(DD)[0].accion, "abono.registrar");
  DD.srv.desconectado = false;
  DD.srv.perderRespuesta = 1;
  await DD.S.sincronizar();
  var ahora = Date.now; // the lost response (timeout) starts the backoff: let the wait pass
  Date.now = function () {
    return ahora() + 400000;
  };
  try {
    await DD.S.sincronizar();
  } finally {
    Date.now = ahora;
  }
  await A.asentar(DD);
  assert.equal(ops(DD).length, 0, JSON.stringify(ops(DD)));
  assert.equal(await numero("select count(*) from public.pagos where venta_id='" + venta.id + "'"), 1);
  assert.equal(await consulta("select usuario_id from public.pagos where venta_id='" + venta.id + "'"), DESP);
  assert.equal(await numero("select recibo from public.pagos where venta_id='" + venta.id + "'"), antes + 1);
  assert.equal(await numero("select pagado_centavos from public.ventas where id='" + venta.id + "'"), 500);
  await D1.S.sincronizar();
  await D2.S.sincronizar();
  assert.equal(DD.D.pagadoVenta(venta.id), 500);
  assert.equal(D1.D.pagadoVenta(venta.id), 500);
  assert.equal(D2.D.pagadoVenta(venta.id), 500);
  assert.equal(DD.D.pago(pago.id).recibo, "REC-" + String(antes + 1).padStart(5, "0"));
});

prueba(
  "Traer datos del piloto: las operaciones generadas las acepta el esquema real (catálogo, categorías, clientes con precios especiales, existencias) y repetir no envía nada",
  async function () {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, "public/js/29-traer-piloto.js"), "utf8"), D1.ctx, {
      filename: "public/js/29-traer-piloto.js",
    });
    var T = D1.LP.traerPiloto,
      productos = [];
    for (var i = 0; i < 24; i++)
      productos.push({
        id: "P-" + i,
        nombre: "Piloto " + i,
        categoria: i % 2 ? "Sodas" : "Aguas",
        aplicaSodaTax: false,
        notas: "",
        activo: true,
        variantes: [0, 1].map(function (j) {
          return {
            id: "V-" + i + "-" + j,
            sabor: "S" + j,
            tamano: "Lata",
            unidades: 24,
            oz: 12,
            sku: "SK" + i + j,
            precio: 1000 + j,
            desde: j === 1,
            sugerido: false,
            costo: 700,
            existencias: j === 0 ? 5 + i : 0,
            minimo: 1,
            activo: true,
          };
        }),
      });
    var datos = {
      origen: "archivo",
      config: {},
      productos: productos,
      ventas: [],
      pagos: [],
      movimientos: [],
      clientes: [
        {
          id: "CL-1",
          nombre: "Piloto Uno",
          direccion: "Calle 9",
          telefono: "555",
          estadoCliente: "Activo",
          preciosEspeciales: { "V-0-0": 900, "V-3-1": 950, "V-9-9": 5 },
        },
        {
          id: "CL-2",
          nombre: "Piloto Dos",
          direccion: "",
          telefono: "",
          estadoCliente: "Activo",
          preciosEspeciales: {},
        },
      ],
    };
    var res = await T.importar(datos, { catalogo: true, clientes: true, existencias: true }, {});
    assert.equal(res.productos.nuevos, 24);
    assert.equal(res.presentaciones.nuevas, 48);
    assert.equal(res.clientes.nuevos, 2);
    assert.equal(res.preciosEspeciales.nuevos, 2);
    await D1.S.sincronizar();
    await A.reposo(D1);
    await D1.S.sincronizar();
    var rechazadas = ops(D1).map(function (o) {
      return o.accion + ":" + o.estado + ":" + (o.error || "");
    });
    assert.equal(ops(D1).length, 0, "ninguna operación rechazada ni pendiente: " + JSON.stringify(rechazadas));
    var p0 = T.uuidDe(EMP, "productos", "P-1"),
      v00 = T.uuidDe(EMP, "variantes", "V-0-0"),
      c1 = T.uuidDe(EMP, "clientes", "CL-1");
    assert.equal(await consulta("select datos->>'categoria' from public.productos where id='" + p0 + "'"), "Sodas");
    assert.equal(await numero("select count(*) from public.productos where datos->>'nombre' like 'Piloto %'"), 24);
    assert.equal(await numero("select count(*) from public.variantes where datos->>'sku' like 'SK%'"), 48);
    assert.equal(await numero("select precio_centavos from public.variantes where id='" + v00 + "'"), 1000);
    assert.equal(
      await consulta("select datos->'precios_especiales'->>'" + v00 + "' from public.clientes where id='" + c1 + "'"),
      "900"
    );
    assert.equal(
      await numero(
        "select count(*) from jsonb_object_keys((select datos->'precios_especiales' from public.clientes where id='" +
          c1 +
          "'))"
      ),
      2
    );
    assert.equal(
      await numero(
        "select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + v00 + "' and tipo='ajuste'"
      ),
      5
    );
    assert.equal(
      await numero(
        "select coalesce(sum(m.unidades),0) from public.movimientos m join public.variantes v on v.id=m.variante_id where v.datos->>'sku' like 'SK%'"
      ),
      (function () {
        var t = 0;
        for (var k = 0; k < 24; k++) t += 5 + k;
        return t;
      })()
    );
    // el vendedor (otro dispositivo) recibe todo, con categoría, precios especiales y existencias
    await D2.S.sincronizar();
    assert.equal(D2.D.producto(p0).categoria, "Sodas");
    assert.equal(D2.D.cliente(c1).preciosEspeciales[v00], 900);
    assert.equal(D2.D.variante(v00).variante.existencias, 5);
    assert.equal(D2.D.variante(v00).variante.precio, 1000);
    // repetir: nada nuevo, ninguna llamada de escritura
    var antes = D1.srv.llamadas.length,
      cuentaServidor = await numero("select count(*) from public.movimientos");
    var r2 = await T.importar(datos, { catalogo: true, clientes: true, existencias: true }, {});
    await D1.S.sincronizar();
    assert.equal(r2.productos.nuevos + r2.clientes.nuevos + r2.existencias.nuevas, 0);
    assert.equal(
      D1.srv.llamadas.slice(antes).filter(function (l) {
        return l.nombre !== "routero_cambios_desde";
      }).length,
      0
    );
    assert.equal(await numero("select count(*) from public.movimientos"), cuentaServidor);
    assert.equal(await numero("select count(*) from public.productos where datos->>'nombre' like 'Piloto %'"), 24);
  }
);

prueba(
  "Precio sin lista (20261126000200): el despacho (sin venta:cambiar_precio) vende una presentación sin precio de lista; el servidor real la marca 'sin_lista' y el cliente queda igual; el dueño la recibe; 0 y descuento se rechazan",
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
      await consulta("select coalesce(precio_centavos::text,'null') from public.variantes where id='" + sv + "'"),
      "null"
    );
    var DD = await A.arrancar(dispositivo(DESP, "despacho"));
    await DD.S.sincronizar();
    assert.equal(DD.D.variante(sv).variante.sinPrecio, true);
    var venta = function (precio, extra) {
      // lo que arma el POS: la línea de precio propio lleva origenPrecio "sin_lista"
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
                precio: precio,
                origenPrecio: "sin_lista",
              },
            ],
          },
          extra || {}
        ),
        null
      );
    };
    var r = venta(777);
    assert.equal(r.venta.precioSinLista, true, "alerta local antes de que el servidor responda");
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
      await consulta(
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
    assert.ok(vd, "el dueño recibe la venta");
    assert.equal(vd.precioSinLista, true);
    assert.equal(vd.lineas[0].origenPrecio, "sin_lista");
    await D2.S.sincronizar();
    assert.ok(!D2.D.venta(r.venta.id), "un vendedor que solo ve lo suyo no recibe la venta marcada de otra persona");
    // lo que sigue rechazado en el servidor real: precio 0 y descuento
    var rpc = function (usuario, nombre, args) {
      return servidor(usuario).cliente().rpc(nombre, args).abortSignal();
    };
    var base = function (precio, extra) {
      var id = A.randomUUID();
      return {
        p_empresa: EMP,
        p_op: A.randomUUID(),
        p_venta: Object.assign(
          {
            id: id,
            cliente_id: C1,
            lineas: [{ id: A.randomUUID(), variante_id: sv, cantidad: 1, precio_centavos: precio }],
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
    // el dueño, con el permiso, no genera alerta: 'manual'
    x = await rpc(USR, "routero_venta_confirmar", base(600));
    assert.equal(x.data.precios_lineas[0].origen, "manual");
    assert.equal(x.data.precio_sin_lista, false);
    await DD.S.sincronizar();
    await D1.S.sincronizar();
  }
);

prueba(
  "Bug #30: presentación editada DESPUÉS de sus movimientos; un dispositivo nuevo (lectura completa paginada) queda con la existencia del servidor",
  async function () {
    var V9 = "d0000000-0000-4000-8000-000000000009",
      u = "'" + V9 + "'";
    await consulta(
      "insert into public.variantes(empresa_id,id,producto_id,datos) values ('" +
        EMP +
        "'," +
        u +
        ",'" +
        P1 +
        '\',\'{"tamano":"20 oz","sabor":"Lima","unidades":12,"precio":900}\');\n' +
        "insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values ('" +
        EMP +
        "',gen_random_uuid()," +
        u +
        ",99400,'entrada'),('" +
        EMP +
        "',gen_random_uuid()," +
        u +
        ",-4,'ajuste');\n" +
        "update public.variantes set datos = datos || '{\"precio\":950}' where id=" +
        u +
        ";"
    ); // the edit bumps its revision above its movements
    assert.equal(
      await numero(
        "select case when (select revision from public.variantes where id=" +
          u +
          ") > (select max(revision) from public.movimientos where variante_id=" +
          u +
          ") then 1 else 0 end"
      ),
      1,
      "la presentación tiene la revisión más nueva"
    );
    var esperado = await numero("select coalesce(sum(unidades),0) from public.movimientos where variante_id=" + u);
    assert.equal(esperado, 99396);
    for (var opc of [{ pagina: 2, sinCompacto: true }, { sinCompacto: true }]) {
      var n = await A.arrancar(dispositivo(USR, "dueno", opc));
      assert.equal(n.D.variante(V9).variante.existencias, esperado, "lectura completa " + JSON.stringify(opc));
      assert.equal(n.D.variante(V1).variante.existencias, await existenciasServidor());
    }
    var c = await A.arrancar(dispositivo(USR, "dueno", {})); // compact first sync: always right
    assert.equal(c.D.variante(V9).variante.existencias, esperado);
  }
);

prueba("Al final los tres dispositivos y el servidor coinciden", async function () {
  await D1.S.sincronizar();
  await D2.S.sincronizar();
  var tot = await numero("select coalesce(sum(total_centavos),0) from public.ventas where estado='activa'");
  var vivo = function (m) {
    return m.D.ventas()
      .filter(function (v) {
        return v.estado !== "anulada";
      })
      .reduce(function (t, v) {
        return t + v.total;
      }, 0);
  };
  var totV = await numero(
    "select coalesce(sum(total_centavos),0) from public.ventas where estado='activa' and creada_por='" + VEND + "'"
  );
  assert.equal(vivo(D1), tot);
  assert.equal(vivo(D2), totV, "el vendedor solo tiene sus propias ventas");
  var cobrado = await numero("select coalesce(sum(monto_centavos),0) from public.pagos where estado='vigente'");
  var local = function (m) {
    return m.D.pagos()
      .filter(function (p) {
        return !p.anulado;
      })
      .reduce(function (t, p) {
        return t + p.monto;
      }, 0);
  };
  var cobradoV = await numero(
    "select coalesce(sum(p.monto_centavos),0) from public.pagos p join public.ventas v on v.id=p.venta_id and v.empresa_id=p.empresa_id where p.estado='vigente' and v.creada_por='" +
      VEND +
      "'"
  );
  assert.equal(local(D1), cobrado);
  assert.equal(local(D2), cobradoV);
  assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor());
  assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
  [D1, D2, D3].forEach(function (m) {
    assert.equal(ops(m).length, 0);
  });
});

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
                      return /prueba_sync_entidad_pg\.js|js\/0/.test(l);
                    })
                    .slice(0, 2)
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
