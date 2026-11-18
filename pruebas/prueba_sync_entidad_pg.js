/* =====================================================================
   pruebas/prueba_sync_entidad_pg.js — Sincronización por entidad contra PostgreSQL REAL con el esquema v2
   Uso: PGURL=postgres://usuario:clave@localhost:5432 node pruebas/prueba_sync_entidad_pg.js
   Sin PGURL se omite (correr.js la salta). NUNCA apuntar PGURL a un Supabase real: crea y borra una base.
   Los archivos reales js/01-almacen.js y js/04-sync-entidad.js hablan con las funciones SQL de verdad
   (routero_venta_confirmar, routero_abono_registrar, routero_venta_anular, routero_ruta_guardar,
   routero_aplicar y routero_cambios_desde) a través de psql, con el rol "authenticated" y el usuario del
   dispositivo en request.jwt.claim.sub. Varios dispositivos (dueño, vendedor, chofer) con su IndexedDB falso.
   ===================================================================== */
"use strict";
var PGURL = process.env.PGURL;
if (!PGURL) { console.log("(omitida: falta PGURL, prueba contra PostgreSQL real)"); process.exit(0); }
var cp = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."), BD = "lp_sync_entidad_" + process.pid;
var EMP = A.EMP, P1 = A.P1, V1 = A.V1, C1 = A.C1, CAM = A.CAM, USR = A.USR;
var VEND = "a0000000-0000-4000-8000-000000000002", CHOF = A.CHO;

/* ---------------- psql ---------------- */
function psql(url, sql, vars, entrada) {
  return new Promise(function (ok, mal) {
    var args = ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
    Object.keys(vars || {}).forEach(function (k) { args.push("-v", k + "=" + vars[k]); });
    args.push(url);
    var p = cp.spawn("psql", args), out = "", err = "";
    p.stdout.on("data", function (d) { out += d; }); p.stderr.on("data", function (d) { err += d; });
    p.on("close", function (code) { code === 0 ? ok(out) : mal(Object.assign(new Error(err.trim()), { stderr: err })); });
    p.stdin.end(sql);
  });
}
function baseUrl(db) { return PGURL.replace(/\/$/, "") + "/" + db; }
async function consulta(sql) { return (await psql(baseUrl(BD), sql)).trim(); }
async function numero(sql) { return Number(await consulta(sql)); }

var FIRMAS = {
  routero_aplicar: { p_empresa: "uuid", p_op: "uuid", p_entidad: "text", p_id: "uuid", p_version: "integer", p_cambios: "jsonb" },
  routero_venta_confirmar: { p_empresa: "uuid", p_op: "uuid", p_venta: "jsonb" },
  routero_abono_registrar: { p_empresa: "uuid", p_op: "uuid", p_abono: "jsonb" },
  routero_venta_anular: { p_empresa: "uuid", p_op: "uuid", p_venta: "uuid", p_motivo: "text" },
  routero_ruta_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_ruta: "jsonb" },
  routero_cambios_desde: { p_empresa: "uuid", p_revision: "bigint", p_limite: "integer" }
};
/** Servidor de un dispositivo: cada RPC corre en una sesión psql con rol authenticated y ese usuario. */
function servidor(usuario) {
  var s = { llamadas: [], desconectado: false, perderRespuesta: 0 };
  s.cliente = function () {
    return { rpc: function (nombre, args) { return { abortSignal: async function () {
      s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
      if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
      var firma = FIRMAS[nombre], vars = { sub: usuario }, llamada = [];
      Object.keys(firma).forEach(function (k, i) {
        vars["a" + i] = typeof args[k] === "object" && args[k] !== null ? JSON.stringify(args[k]) : String(args[k]);
        llamada.push(k + " => :'a" + i + "'::" + firma[k]);
      });
      var sql = "set role authenticated;\nselect set_config('request.jwt.claim.sub', :'sub', false);\nselect public." + nombre + "(" + llamada.join(", ") + ")::text;\n";
      var salida;
      try { salida = await psql(baseUrl(BD), sql, vars); }
      catch (e) { var m = /ERROR:\s+(\w{5}):\s+(.*)/.exec(e.stderr || ""); return { error: { message: m ? m[2] : e.message, code: m ? m[1] : "" } }; }
      if (s.perderRespuesta > 0 && nombre !== "routero_cambios_desde") { s.perderRespuesta--; return { error: { message: "AbortError: timeout", code: "" } }; }
      var lineas = salida.trim().split("\n");
      return { data: JSON.parse(lineas[lineas.length - 1]) };
    } }; },
      channel: function () { var ch = { on: function () { return ch; }, subscribe: function () { return ch; } }; return ch; } };
  };
  return s;
}
function dispositivo(usuario, rol, opc) {
  opc = Object.assign({}, opc || {});
  opc.srv = servidor(usuario);
  opc.sesion = { rol: rol, empresaId: EMP, usuarioId: usuario, nombre: rol, correo: rol + "@x.com", empresa: "Empresa A" };
  return A.nuevoMundo(opc);
}

/* ---------------- Base de datos desechable ---------------- */
async function preparar() {
  var admin = baseUrl("postgres");
  await psql(admin, "drop database if exists " + BD + ";\ncreate database " + BD + ";\n");
  await psql(admin, "do $$ begin create role anon; exception when duplicate_object then null; end $$;\ndo $$ begin create role authenticated; exception when duplicate_object then null; end $$;\n");
  var boot = fs.readFileSync(path.join(RAIZ, "routero-v1/boot.sql"), "utf8").split("\n").filter(function (l) { return !/^create role/.test(l); }).join("\n");
  await psql(baseUrl(BD), boot);
  var migs = fs.readdirSync(path.join(RAIZ, "supabase/migrations")).filter(function (f) { return /^2026111[68]/.test(f); }).sort();
  for (var f of migs) await psql(baseUrl(BD), fs.readFileSync(path.join(RAIZ, "supabase/migrations", f), "utf8"));
  var u = function (x) { return "'" + x + "'"; };
  await psql(baseUrl(BD), [
    "insert into auth.users(id,email) values (" + u(USR) + ",'dueno@x.com'),(" + u(VEND) + ",'vend@x.com'),(" + u(CHOF) + ",'chofer@x.com');",
    "insert into public.empresas(id,nombre) values (" + u(EMP) + ",'Empresa A');",
    "insert into public.membresias(empresa_id,usuario_id,rol,activa) values (" + u(EMP) + "," + u(USR) + ",'dueno',true),(" + u(EMP) + "," + u(VEND) + ",'vendedor',true),(" + u(EMP) + "," + u(CHOF) + ",'chofer',true);",
    "insert into public.productos(empresa_id,id,datos) values (" + u(EMP) + "," + u(P1) + ",'{\"nombre\":\"Coca-Cola\",\"activo\":true}');",
    "insert into public.variantes(empresa_id,id,producto_id,datos) values (" + u(EMP) + "," + u(V1) + "," + u(P1) + ",'{\"tamano\":\"12 oz\",\"sabor\":\"Original\",\"unidades\":24,\"precio\":1000}');",
    "insert into public.clientes(empresa_id,id,datos) values (" + u(EMP) + "," + u(C1) + ",'{\"nombre\":\"Tienda Uno\",\"direccion\":\"Calle 1\",\"telefono\":\"2155550100\"}');",
    "insert into public.camiones(empresa_id,id,datos) values (" + u(EMP) + "," + u(CAM) + ",'{\"nombre\":\"Camion 1\",\"capacidad\":400,\"chofer_id\":\"" + CHOF + "\"}');",
    "insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo) values (" + u(EMP) + ",gen_random_uuid()," + u(V1) + ",100,'entrada');"
  ].join("\n"));
}
async function limpiar() { try { await psql(baseUrl("postgres"), "drop database if exists " + BD + ";\n"); } catch (e) { /* nada */ } }

/* ---------------- Pruebas ---------------- */
var cola = [];
function prueba(nombre, fn) { cola.push([nombre, fn]); }
var ops = A.ops;
var existenciasServidor = function () { return numero("select coalesce(sum(unidades),0) from public.movimientos where variante_id='" + V1 + "'"); };
var D1, D2, D3, vtA, vtB, pagoA;   // dispositivos: dueño, vendedor, chofer

prueba("Dueño: baja el catálogo, el cliente y las existencias con cambios_desde paginado (páginas de 2)", async function () {
  D1 = await A.arrancar(dispositivo(USR, "dueno", { pagina: 2 }));
  assert.equal(D1.D.productos().length, 1); assert.equal(D1.D.variante(V1).variante.precio, 1000); assert.equal(D1.D.variante(V1).variante.existencias, 100);
  assert.equal(D1.D.cliente(C1).nombre, "Tienda Uno"); assert.equal(D1.D.cliente(C1).version, 1);
  var camion = D1.D.config().camiones.filter(function (c) { return c.id === CAM; })[0];
  assert.equal(camion.choferId, CHOF);
  var paginas = D1.srv.llamadas.filter(function (l) { return l.nombre === "routero_cambios_desde"; }).length;
  assert.ok(paginas >= 3, "se leyó por páginas: " + paginas);
  assert.equal(D1.idb.kv.get("cola").cursores[EMP + "|" + USR], await numero("select revision from public.routero_senal where empresa_id='" + EMP + "'"));
});

prueba("Sin conexión: cliente nuevo, venta con cobro, abono y ruta se encolan y al volver se aplican en orden con números del servidor", async function () {
  D1.srv.desconectado = true;
  var cli = D1.D.guardarCliente({ nombre: "Bodega Dos", direccion: "Av 2", telefono: "215-555-0102", ciudad: "", estado: "", cp: "", zona: "" });
  var r = A.ventaDe(D1, 5, { clienteId: cli.id, pago: { metodo: "Efectivo", recibido: 2000 }, entrega: { fecha: "2026-11-19", camionId: CAM } });
  vtA = r.venta; pagoA = r.pago;
  var abono = D1.D.registrarPago({ clienteId: cli.id, monto: 1000, metodo: "Zelle" });
  await A.asentar(D1);
  A.eq(ops(D1).map(function (o) { return o.accion; }).sort(), ["abono.registrar", "aplicar", "ruta.guardar", "venta.confirmar"]);
  D1.srv.desconectado = false;
  await D1.S.sincronizar();
  assert.equal(ops(D1).length, 0, JSON.stringify(ops(D1).map(function (o) { return [o.accion, o.estado, o.error]; })));
  assert.equal(D1.D.venta(vtA.id).ticket, 1); assert.equal(D1.D.pago(pagoA.id).recibo, "REC-00001"); assert.equal(D1.D.pago(abono.id).recibo, "REC-00002");
  assert.equal(await numero("select ticket from public.ventas where id='" + vtA.id + "'"), 1);
  assert.equal(await numero("select pagado_centavos from public.ventas where id='" + vtA.id + "'"), 3000);
  assert.equal(await numero("select count(*) from public.paradas where venta_id='" + vtA.id + "'"), 1);
  assert.equal(D1.D.variante(V1).variante.existencias, 95); assert.equal(await existenciasServidor(), 95);
  assert.equal(await numero("select count(*) from public.clientes where id='" + cli.id + "'"), 1);
});

prueba("Reintento tras un tiempo agotado: mismo op_id, una sola venta y ticket consecutivo", async function () {
  D1.srv.perderRespuesta = 1; D1.srv.llamadas.length = 0;
  var r = A.ventaDe(D1, 1, { clienteId: C1 });
  await A.asentar(D1); await D1.S.sincronizar();
  var envios = D1.srv.llamadas.filter(function (l) { return l.nombre === "routero_venta_confirmar"; });
  assert.equal(envios.length, 2); assert.equal(envios[0].args.p_op, envios[1].args.p_op);
  assert.equal(await numero("select count(*) from public.ventas where empresa_id='" + EMP + "'"), 2);
  assert.equal(D1.D.venta(r.venta.id).ticket, 2); assert.equal(ops(D1).length, 0);
  assert.equal(await numero("select count(*) from routero_private.operaciones_aplicadas where op_id='" + envios[0].args.p_op + "'"), 1);
});

prueba("Vendedor (otro dispositivo): recibe lo del dueño una sola vez, vende y los números siguen sin repetirse", async function () {
  D2 = await A.arrancar(dispositivo(VEND, "vendedor"));
  assert.equal(D2.D.ventas().length, 2); assert.equal(D2.D.venta(vtA.id).lineas.length, 1); assert.equal(D2.D.venta(vtA.id).ticket, 1);
  assert.equal(D2.D.pagadoVenta(vtA.id), 3000);
  assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor(), "inventario igual al del servidor");
  var r = A.ventaDe(D2, 2, { clienteId: C1, pago: { metodo: "Efectivo", recibido: 500 } }); vtB = r.venta;
  await A.asentar(D2);
  assert.equal(D2.D.venta(vtB.id).ticket, 3); assert.equal(D2.D.pago(r.pago.id).recibo, "REC-00003");
  await D2.S.sincronizar();
  assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor(), "su propia venta no se cuenta dos veces");
  await D1.S.sincronizar();
  assert.equal(D1.D.venta(vtB.id).ticket, 3); assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor());
});

prueba("Anular (dueño): el servidor revierte inventario y cobros; el vendedor lo ve al leer; el vendedor no puede anular", async function () {
  assert.throws(function () { D2.D.anularVenta(vtB.id, "no"); }, /motivo/);
  D2.D.anularVenta(vtB.id, "Anulada por el vendedor");
  await A.asentar(D2);
  var op = null;
  assert.equal(await numero("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"), 0, "sin permiso de dueño no se anula");
  var rechazada = ops(D2).filter(function (o) { return o.accion === "venta.anular"; })[0];
  assert.equal(rechazada.estado, "rechazada"); assert.match(rechazada.error, /sin permiso/);
  assert.match(D2.S.texto(), /rechazo/);
  D2.S.descartar(rechazada.op_id);
  await D1.S.sincronizar();
  D1.D.anularVenta(vtB.id, "Cliente canceló el pedido");
  await A.asentar(D1); await D1.S.sincronizar();
  assert.equal(await numero("select count(*) from public.ventas where id='" + vtB.id + "' and estado='anulada'"), 1);
  assert.equal(await numero("select count(*) from public.pagos where venta_id='" + vtB.id + "' and estado='anulado'"), 1);
  assert.equal(await numero("select count(*) from public.movimientos where venta_id='" + vtB.id + "' and tipo='anulacion'"), 1);
  assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor(), "el dueño no cuenta dos veces la reversión");
  await D2.S.sincronizar();
  assert.equal(D2.D.venta(vtB.id).estado, "anulada"); assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
  assert.equal(D2.D.pagadoVenta(vtB.id), 0); void op;
});

prueba("Conflicto real: dos dispositivos editan la misma ficha; el que llega tarde queda en conflicto y puede reenviar", async function () {
  var c2 = D2.D.cliente(C1); c2.telefono = "215-555-2222";
  D1.srv.desconectado = true;
  var c1 = D1.D.cliente(C1); c1.telefono = "215-555-1111"; D1.D.guardarCliente(c1); await A.asentar(D1);
  D2.D.guardarCliente(c2); await A.asentar(D2);                  // llega primero
  assert.equal(await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"), "215-555-2222");
  D1.srv.desconectado = false; await D1.S.sincronizar();
  var op = ops(D1).filter(function (o) { return o.entidad === "clientes"; })[0];
  assert.equal(op.estado, "conflicto"); assert.match(D1.S.texto(), /conflicto/);
  assert.equal(D1.D.cliente(C1).telefono, "215-555-1111", "lo local se conserva");
  assert.equal(await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"), "215-555-2222", "el servidor no se pisa");
  var viejo = op.op_id; await D1.S.resolver(viejo, "mio"); await D1.S.sincronizar();
  assert.equal(await consulta("select datos->>'telefono' from public.clientes where id='" + C1 + "'"), "215-555-1111");
  assert.equal(ops(D1).length, 0);
});

prueba("Chofer: solo recibe su ruta y paradas (nada de ventas, clientes ni inventario) y ve la baja al quitarle una parada", async function () {
  D3 = await A.arrancar(dispositivo(CHOF, "chofer"));
  var c = D3.D.cola();
  assert.equal(Object.keys(c.rutas).length, 1); assert.equal(Object.keys(c.paradas).length, 1);
  assert.equal(D3.D.ventas().length, 0); assert.equal(D3.D.pagos().length, 0); assert.equal(D3.D.movimientos().length, 0);
  assert.ok(!D3.D.cliente(C1), "el chofer no recibe fichas de clientes");
  // el dueño quita la parada: el chofer recibe la lápida
  var v = D1.D.venta(vtA.id); D1.D.actualizarEntrega(v.id, { camionId: "" });
  await A.asentar(D1); await D1.S.sincronizar();
  assert.equal(await numero("select count(*) from public.paradas where venta_id='" + vtA.id + "'"), 0);
  await D3.S.sincronizar();
  assert.equal(Object.keys(D3.D.cola().paradas).length, 0, "la baja llegó al chofer");
  assert.equal(D3.idb.kv.get("cola").cursores[EMP + "|" + CHOF], await numero("select revision from public.routero_senal where empresa_id='" + EMP + "'"));
});

prueba("Al final los tres dispositivos y el servidor coinciden", async function () {
  await D1.S.sincronizar(); await D2.S.sincronizar();
  var tot = await numero("select coalesce(sum(total_centavos),0) from public.ventas where estado='activa'");
  var vivo = function (m) { return m.D.ventas().filter(function (v) { return v.estado !== "anulada"; }).reduce(function (t, v) { return t + v.total; }, 0); };
  assert.equal(vivo(D1), tot); assert.equal(vivo(D2), tot);
  var cobrado = await numero("select coalesce(sum(monto_centavos),0) from public.pagos where estado='vigente'");
  var local = function (m) { return m.D.pagos().filter(function (p) { return !p.anulado; }).reduce(function (t, p) { return t + p.monto; }, 0); };
  assert.equal(local(D1), cobrado); assert.equal(local(D2), cobrado);
  assert.equal(D1.D.variante(V1).variante.existencias, await existenciasServidor()); assert.equal(D2.D.variante(V1).variante.existencias, await existenciasServidor());
  [D1, D2, D3].forEach(function (m) { assert.equal(ops(m).length, 0); });
});

(async function () {
  var ok = 0, mal = 0;
  try { await preparar(); }
  catch (e) { console.log("✗ No se pudo preparar la base de pruebas\n   → " + e.message); await limpiar(); process.exit(1); }
  for (var i = 0; i < cola.length; i++) {
    try { await cola[i][1](); console.log("✓ " + cola[i][0]); ok++; }
    catch (e) { console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? [e.message.split("\n").slice(0, 6).join(" ")].concat(e.stack.split("\n").filter(function (l) { return /prueba_sync_entidad_pg\.js|js\/0/.test(l); }).slice(0, 2)).join("\n   ") : e)); mal++; }
  }
  await limpiar();
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
