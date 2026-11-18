/* =====================================================================
   04-sync-entidad.js — Sincronización por entidad del modo Routero (LP.syncEntidad)

   Solo funciona con inicio de sesión de Routero (js/15-login.js) y una empresa elegida. El piloto de
   La Popular sigue con js/03-sync.js (lp_commit / lp_snapshot) y este módulo no lo toca.

   Diseño (protocolo "Routero — Protocolo de sincronización por entidad"):
   - COLA: cada escritura local crea una operación { op_id, empresa_id, usuario_id, accion, entidad, id,
     version_base, cambios, depende_de[], estado } en LP.datos.cola().ops. La operación se guarda en IndexedDB en la
     MISMA transacción que la mutación local (guardarAhora escribe colecciones + "cola" juntas).
   - ENVÍO: en orden de creación. Una operación con antecedente espera a que este se aplique; las independientes
     siguen aunque otra quede en conflicto. Los reintentos reutilizan el mismo op_id (el servidor es idempotente).
     El resultado (ticket, recibo, versión) se guarda en el registro local. Un conflicto o rechazo NO se
     sobrescribe: queda en la cola, con indicador, para conciliar a mano.
   - LECTURA: routero_cambios_desde con cursor persistido y paginado (hay_mas). Filas y lápidas se aplican en
     IndexedDB junto con el cursor. Si hay una operación pendiente sobre la misma entidad, la fila del servidor
     se guarda aparte (op.servidor) y no pisa la edición local.
   - Disparadores: al abrir, al volver la conexión, al volver a ser visible la pestaña, cada 20 s y con la
     señal de Realtime (routero_senal).
   - Una sola ventana (navigator.locks), igual que el piloto.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.syncEntidad = (function () {
  "use strict";
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var INTERVALO = 20000, TIEMPO = 15000, PAGINA = 200, MAX_PAGINAS = 200;
  var abierto = false, bloqueado = "", corriendo = null, otraVez = false, canal = null, ultimoError = "", sinRed = false;
  var texto = "";

  function D() { return LP.datos; }
  function uuid() { return window.crypto.randomUUID(); }
  function sesion() { return LP.login && LP.login.activo && LP.login.sesion ? LP.login.sesion() : null; }
  function clienteSb() { return LP.login && LP.login.cliente ? LP.login.cliente() : null; }
  function ahora() { return new Date().toISOString(); }
  function cola() { return D().cola(); }
  function entero(n) { return Math.round(Number(n) || 0); }

  /** ¿Se usa la cola por entidad? Solo con sesión Routero, IndexedDB, una sola ventana y la empresa de este dispositivo. */
  function activo() {
    var s = sesion();
    if (!s || bloqueado || !D() || D().motor() !== "indexeddb") return false;
    var c = cola();
    return !!c && !(c.empresaId && c.empresaId !== s.empresaId);
  }
  /** Sesión + cliente listos para hablar con el servidor, o null. */
  function ctx() {
    var s = sesion(), sb = clienteSb();
    if (!s || !sb || !activo()) return null;
    return { sb: sb, empresaId: s.empresaId, usuarioId: s.usuarioId, rol: s.rol };
  }
  function vinculo() {
    var s = sesion(), c = cola();
    if (!s || !c) return;
    if (!c.empresaId) { c.empresaId = s.empresaId; c.usuarioId = s.usuarioId; D().colaCambio(); }
  }

  /* ------------------------------------------------------------------
     Indicador visible
     ------------------------------------------------------------------ */
  function cuentas() {
    var c = cola(), r = { pendientes: 0, conflictos: 0, rechazadas: 0, ajenas: 0, soloLocal: 0 };
    if (!c) return r;
    var s = sesion();
    c.ops.forEach(function (o) {
      if (s && (o.empresa_id !== s.empresaId || o.usuario_id !== s.usuarioId)) r.ajenas++;
      else if (o.estado === "conflicto") r.conflictos++;
      else if (o.estado === "rechazada") r.rechazadas++;
      else r.pendientes++;
    });
    Object.keys(c.soloLocal).forEach(function (k) { r.soloLocal += c.soloLocal[k]; });
    return r;
  }
  function calcularTexto() {
    var s = sesion(), c = cuentas();
    if (!s) return "";
    if (bloqueado) return "Sincronización apagada: " + bloqueado;
    var cola0 = cola();
    if (cola0 && cola0.empresaId && cola0.empresaId !== s.empresaId) return "Este dispositivo guarda datos de otra empresa: no se sincroniza";
    var partes = [];
    if (c.conflictos) partes.push(c.conflictos + (c.conflictos === 1 ? " conflicto" : " conflictos") + " por revisar");
    if (c.rechazadas) partes.push(c.rechazadas + (c.rechazadas === 1 ? " rechazo" : " rechazos") + " por revisar");
    if (c.pendientes) partes.push("pendientes: " + c.pendientes);
    if (c.ajenas) partes.push(c.ajenas + " de otra cuenta");
    if (sinRed || ultimoError) partes.unshift("Sin sincronizar");
    return partes.length ? partes.join(" · ") : "Sincronizado";
  }
  function mostrar() {
    texto = calcularTexto();
    if (typeof document === "undefined") return;
    var boton = document.getElementById("sync-chip"), salida = document.getElementById("sync-status");
    if (boton) { boton.textContent = texto; boton.classList.toggle("peligro", /conflicto|rechazo/.test(texto)); }
    if (salida) salida.textContent = texto + (ultimoError ? " · " + ultimoError : "");
  }

  /** Cambios que Routero todavía no puede guardar en el servidor (queda solo en este dispositivo). */
  function soloLocal(tipo, aviso) {
    var c = cola(); if (!c) return;
    c.soloLocal[tipo] = (c.soloLocal[tipo] || 0) + 1;
    D().colaCambio();
    if (aviso) avisoUsuario(aviso);
  }

  /* ------------------------------------------------------------------
     Operaciones
     ------------------------------------------------------------------ */
  function opsDe(entidad, id) {
    return cola().ops.filter(function (o) { return o.entidad === entidad && o.id === id; });
  }
  function ultimaOp(entidad, id, accion) {
    var l = opsDe(entidad, id).filter(function (o) { return !accion || o.accion === accion; });
    return l.length ? l[l.length - 1] : null;
  }
  function crearOp(accion, entidad, id, versionBase, cambios, depende) {
    var s = sesion(), dep = [];
    (depende || []).forEach(function (d) { if (d && dep.indexOf(d) < 0) dep.push(d); });
    var op = { op_id: uuid(), empresa_id: s.empresaId, usuario_id: s.usuarioId, accion: accion, entidad: entidad, id: id,
               version_base: versionBase, cambios: cambios, depende_de: dep, estado: "pendiente", intentos: 0, creada: ahora() };
    vinculo();
    return D().encolarOp(op);
  }
  function idOp(o) { return o ? o.op_id : null; }

  /* ---- clientes ---- */
  var CAMPOS_CLIENTE = ["nombre", "direccion", "telefono", "activo"];
  function camposCliente(c) {
    return { nombre: String(c.nombre || ""), direccion: String(c.direccion || ""), telefono: String(c.telefono || ""),
             activo: c.estadoCliente !== "Inactivo" };
  }
  function difCampos(actual, base, claves) {
    var d = {}, n = 0;
    claves.forEach(function (k) { if (!base || actual[k] !== base[k]) { d[k] = actual[k]; n++; } });
    return n ? d : null;
  }
  function mapaClientes() {
    var m = cola().mapa[sesion().empresaId] = cola().mapa[sesion().empresaId] || {};
    return (m.clientes = m.clientes || {});
  }
  /** Id del cliente en Routero. Un cliente de antes (CL-0000, CL-1008…) recibe su UUID y una operación de alta. */
  function clienteRemoto(c) {
    if (!c) return null;
    if (UUID.test(c.id)) return { id: c.id, dep: idOp(ultimaOp("clientes", c.id)) };
    var mapa = mapaClientes();
    if (mapa[c.id]) return { id: mapa[c.id], dep: idOp(ultimaOp("clientes", mapa[c.id])) };
    var rid = uuid(); mapa[c.id] = rid;
    var campos = camposCliente(c);
    var op = crearOp("aplicar", "clientes", rid, 0, campos, []);
    c.remoto = campos;
    return { id: rid, dep: op.op_id };
  }
  function clienteLocal(rid) {
    var mapa = mapaClientes();
    for (var k in mapa) if (mapa[k] === rid) return k;
    return rid;
  }
  function opCliente(c, nuevo) {
    var campos = camposCliente(c);
    if (nuevo || !UUID.test(c.id) && !mapaClientes()[c.id]) {
      if (nuevo) { crearOp("aplicar", "clientes", c.id, 0, campos, []); c.remoto = campos; return; }
      clienteRemoto(c);      // cliente de antes que nunca se subió: se sube completo
      return;
    }
    var rid = UUID.test(c.id) ? c.id : mapaClientes()[c.id];
    var dif = difCampos(campos, c.remoto, CAMPOS_CLIENTE);
    if (!dif) return;
    var prev = ultimaOp("clientes", rid);
    crearOp("aplicar", "clientes", rid, prev ? null : (c.version || 0), dif, [idOp(prev)]);
    c.remoto = Object.assign({}, c.remoto || {}, dif);
  }
  function opClienteBaja(c) {
    if (!c) return;
    var rid = UUID.test(c.id) ? c.id : mapaClientes()[c.id];
    if (!rid || !(c.version || ultimaOp("clientes", rid))) return;   // nunca llegó al servidor: nada que dar de baja
    var prev = ultimaOp("clientes", rid);
    crearOp("aplicar", "clientes", rid, prev ? null : c.version, { activo: false }, [idOp(prev)]);
  }

  /* ---- productos ---- */
  function camposProducto(p) {
    return { nombre: String(p.nombre || ""), activo: p.activo !== false, foto_url: String(p.fotoUrl || "") };
  }
  function opProducto(p) {
    var campos = camposProducto(p);
    if (!UUID.test(p.id)) return soloLocal("producto");
    var prev = ultimaOp("productos", p.id);
    if (!p.version && !prev) { crearOp("aplicar", "productos", p.id, 0, campos, []); p.remoto = campos; return; }
    var dif = difCampos(campos, p.remoto, ["nombre", "activo", "foto_url"]);
    if (!dif) return;
    crearOp("aplicar", "productos", p.id, prev ? null : p.version, dif, [idOp(prev)]);
    p.remoto = Object.assign({}, p.remoto || {}, dif);
  }

  /* ---- configuración de la empresa (zona horaria y moneda) ---- */
  function opConfig(c) {
    var s = sesion(), emp = s.empresaId, v = cola().versiones[emp] = cola().versiones[emp] || {};
    var campos = {};
    if (typeof c.zonaHoraria === "string" && c.zonaHoraria) campos.zona_horaria = c.zonaHoraria;
    if (typeof c.moneda === "string" && c.moneda) campos.moneda = c.moneda;
    var dif = difCampos(campos, v.configRemoto || {}, Object.keys(campos));
    if (!dif) return;
    var prev = ultimaOp("config", emp);
    crearOp("aplicar", "config", emp, prev ? null : (v.config || 0), dif, [idOp(prev)]);
    v.configRemoto = Object.assign({}, v.configRemoto || {}, dif);
    D().colaCambio();
  }

  /* ---- ventas, cobros y anulaciones ---- */
  function varianteRemota(id) {
    var x = D().variante(id);
    return !!(x && x.variante.remota && UUID.test(id));
  }
  function recortar(t, n) { t = String(t || ""); return t.length > n ? t.slice(0, n) : t; }

  /** Venta confirmada en el POS → routero_venta_confirmar (cabecera + líneas + inventario + cobro inicial). */
  function opVenta(v, pago) {
    var AVISO = "Esta venta se guardó solo en este dispositivo: sus productos todavía no existen en Routero.";
    if (v.tipo !== "venta") return soloLocal("cotizacion");
    if (!UUID.test(v.id)) return soloLocal("venta", AVISO);
    var cliente = D().cliente(v.clienteId), cr = clienteRemoto(cliente);
    if (!cr) return soloLocal("venta", AVISO);
    var lineas = [];
    for (var i = 0; i < v.lineas.length; i++) {
      var l = v.lineas[i], cant = entero(l.cajas), precio = entero(l.precio);
      if (!UUID.test(l.id || "") || !varianteRemota(l.varianteId) || cant < 1 || precio < 0) return soloLocal("venta", AVISO);
      lineas.push({ id: l.id, variante_id: l.varianteId, cantidad: cant, precio_centavos: precio,
        datos: { productoId: l.productoId, descripcion: recortar(l.descripcion, 300), unidades: l.unidades || null, oz: l.oz || null,
                 aplicaSodaTax: !!l.aplicaSodaTax, especial: !!l.especial, sku: recortar(l.sku, 60) } });
    }
    var cambios = { id: v.id, cliente_id: cr.id, lineas: lineas, descuento_centavos: entero(v.descuento),
      cargos_centavos: entero(v.otrosCargos) + entero(v.iva) + entero(v.sodaTax),
      datos: { fecha: v.fecha, cliente: v.cliente, vendedor: v.vendedor, iva: entero(v.iva), sodaTax: entero(v.sodaTax),
               otrosCargos: entero(v.otrosCargos), descuentoModo: v.descuentoModo, descuentoValor: v.descuentoValor || 0,
               notas: recortar(v.notas, 2000) } };
    if (pago && pago.monto > 0) {
      cambios.pago = { id: pago.id, monto_centavos: entero(pago.monto),
        datos: { metodo: pago.metodo, referencia: recortar(pago.referencia, 200), vendedor: pago.vendedor, fecha: pago.fecha,
                 recibido: pago.recibido || null, cambio: pago.cambio || null } };
      pago.enRoutero = true;
    }
    crearOp("venta.confirmar", "ventas", v.id, 0, cambios, [cr.dep]);
    v.enRoutero = true;
    if (v.entrega && v.entrega.camionId) opRuta(v.entrega.fecha, v.entrega.camionId);
  }

  /** Cobro de saldo → una operación routero_abono_registrar por cada ticket al que se aplica. */
  function opAbonos(p) {
    var usadas = 0;
    p.aplicaciones.forEach(function (a, i) {
      var v = D().venta(a.ventaId);
      if (!v || !v.enRoutero || !UUID.test(p.id)) return;
      var pagoId = a.pagoId = i === 0 ? p.id : uuid();
      var prev = ultimaOp("ventas", v.id, "venta.confirmar");
      crearOp("abono.registrar", "pagos", pagoId, 0, { id: pagoId, venta_id: v.id, monto_centavos: entero(a.monto),
        datos: { metodo: p.metodo, referencia: recortar(p.referencia, 200), nota: recortar(p.nota, 300), vendedor: p.vendedor,
                 fecha: p.fecha, cobro_id: p.id } }, [idOp(prev)]);
      usadas++;
    });
    var aplicado = p.aplicaciones.reduce(function (t, a) { return t + (a.pagoId ? entero(a.monto) : 0); }, 0);
    if (usadas) p.enRoutero = true;
    if (!usadas || aplicado < entero(p.monto)) soloLocal("cobro");   // lo que queda a favor del cliente no tiene operación en el servidor
  }

  function opAnular(v, motivo) {
    var m = String(motivo || "").trim();
    if (m.length < 5) throw new Error("Escriba el motivo de la anulación (mínimo 5 letras): Routero lo guarda en la auditoría.");
    // la anulación espera a la venta y a sus cobros que todavía no se hayan enviado
    var dep = [idOp(ultimaOp("ventas", v.id, "venta.confirmar"))];
    cola().ops.forEach(function (o) { if (o.accion === "abono.registrar" && o.cambios.venta_id === v.id) dep.push(o.op_id); });
    crearOp("venta.anular", "ventas", v.id, 0, { motivo: recortar(m, 500) }, dep);
  }

  /* ---- rutas y paradas ---- */
  var ESTADO_PARADA = { pendiente: "pendiente", entregado: "entregada", no_entregado: "incidencia" };
  function claveRuta(fecha, camionId) { return fecha + "|" + camionId; }
  function rutasEmpresa() { var e = sesion().empresaId; return (cola().rutaIds[e] = cola().rutaIds[e] || {}); }
  function camion(id) {
    var l = (D().config().camiones || []);
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  /** La lista ordenada de paradas de (fecha, camión) → routero_ruta_guardar. Sin camión/chofer de Routero queda local. */
  function opRuta(fecha, camionId) {
    var cam = camionId ? camion(camionId) : null;
    if (!cam || !UUID.test(cam.id) || !UUID.test(cam.choferId || "")) return;   // sin camión o chofer de Routero: la ruta queda local
    var ids = rutasEmpresa(), clave = claveRuta(fecha, camionId);
    var rutaId = ids[clave] = ids[clave] || uuid();
    var paradas = [], dep = [];
    D().paradas(fecha, camionId).forEach(function (v) {
      if (!v.enRoutero || !v.entrega) return;
      var pid = v.entrega.paradaId, reg = pid && cola().paradas[pid];
      if (!pid || (reg && reg.rutaId !== rutaId)) pid = v.entrega.paradaId = uuid();   // una parada pertenece a una sola ruta
      paradas.push({ id: pid, venta_id: v.id });
      dep.push(idOp(ultimaOp("ventas", v.id, "venta.confirmar")));
    });
    var reg0 = cola().rutas[rutaId];
    var cambios = { id: rutaId, camion_id: cam.id, chofer_id: cam.choferId, fecha: fecha, paradas: paradas };
    var prev = ultimaOp("rutas", rutaId);
    if (prev && prev.estado === "pendiente" && !prev.intentos) {      // aún no salió del dispositivo: se junta con la anterior
      prev.cambios = cambios;
      dep.concat(prev.depende_de).forEach(function (d) { if (d && prev.depende_de.indexOf(d) < 0) prev.depende_de.push(d); });
      D().colaCambio();
      return;
    }
    dep.push(idOp(prev));
    crearOp("ruta.guardar", "rutas", rutaId, prev ? null : (reg0 ? reg0.version : 0), cambios, dep);
  }
  /** Cambio de una entrega: la ruta (si cambió de día/camión/orden) y el estado de la parada. */
  function opEntrega(v, antes, cambios) {
    if (!v.enRoutero || !v.entrega) return;
    var e = v.entrega;
    if (e.fecha !== antes.fecha || e.camionId !== antes.camionId || cambios.orden !== undefined) {
      opRuta(e.fecha, e.camionId);
      if (antes.camionId && (e.fecha !== antes.fecha || e.camionId !== antes.camionId)) opRuta(antes.fecha, antes.camionId);
    }
    if (cambios.estado !== undefined && e.paradaId) {
      var estado = ESTADO_PARADA[cambios.estado];
      if (!estado) return;
      var pid = e.paradaId, prev = ultimaOp("paradas", pid), rutaOp = null;
      cola().ops.forEach(function (o) { if (o.accion === "ruta.guardar" && o.cambios.paradas.some(function (p) { return p.id === pid; })) rutaOp = o; });
      crearOp("aplicar", "paradas", pid, null, { estado: estado }, [idOp(prev), idOp(rutaOp)]);
    }
  }

  /* ------------------------------------------------------------------
     Envío
     ------------------------------------------------------------------ */
  var ACCIONES = {
    "aplicar": function (op) { return ["routero_aplicar", { p_empresa: op.empresa_id, p_op: op.op_id, p_entidad: op.entidad, p_id: op.id, p_version: op.version_base, p_cambios: op.cambios }]; },
    "venta.confirmar": function (op) { return ["routero_venta_confirmar", { p_empresa: op.empresa_id, p_op: op.op_id, p_venta: op.cambios }]; },
    "abono.registrar": function (op) { return ["routero_abono_registrar", { p_empresa: op.empresa_id, p_op: op.op_id, p_abono: op.cambios }]; },
    "venta.anular": function (op) { return ["routero_venta_anular", { p_empresa: op.empresa_id, p_op: op.op_id, p_venta: op.id, p_motivo: op.cambios.motivo }]; },
    "ruta.guardar": function (op) { return ["routero_ruta_guardar", { p_empresa: op.empresa_id, p_op: op.op_id, p_version: op.version_base, p_ruta: op.cambios }]; }
  };

  async function rpc(c, nombre, args) {
    var r = await c.sb.rpc(nombre, args).abortSignal(AbortSignal.timeout(TIEMPO));
    if (r && r.error) { var e = new Error(r.error.message || "Error del servidor"); e.code = r.error.code || ""; e.status = r.status || 0; throw e; }
    return r ? r.data : null;
  }
  /** Rechazo definitivo del servidor (regla de negocio, permisos, forma): no se reintenta. */
  function esRechazo(e) { return /^(22|23)\d{3}$/.test(e.code) || e.code === "42501" || e.code === "P0001"; }
  function esRed(e) { return !e.code || e.status >= 500; }

  async function guardarOk() {
    await D().guardarAhora();
    if (D().estado() !== "guardado") throw new Error("No se guardó la cola en este dispositivo");
  }

  function bloqueada(op) {
    var c = cola();
    return op.depende_de.some(function (d) { return c.ops.some(function (o) { return o.op_id === d; }); });
  }
  /** Versión vigente de la entidad (para operaciones que dependían de otra anterior). undefined si aún no se conoce. */
  function versionActual(op) {
    var c = cola(), emp = op.empresa_id;
    if (op.entidad === "clientes") { var cl = D().cliente(clienteLocal(op.id)); return cl && cl.version; }
    if (op.entidad === "productos") { var p = D().producto(op.id); return p && p.version; }
    if (op.entidad === "config") { return (c.versiones[emp] || {}).config; }
    if (op.entidad === "paradas") { return (c.paradas[op.id] || {}).version; }
    if (op.entidad === "rutas") { return (c.rutas[op.id] || {}).version; }
    return undefined;
  }

  async function enviar(c) {
    var vistas = {}, esperan = 0;
    while (true) {
      var op = cola().ops.filter(function (o) {
        return !vistas[o.op_id] && o.estado === "pendiente" && o.empresa_id === c.empresaId && o.usuario_id === c.usuarioId && !bloqueada(o);
      })[0];
      if (!op) break;
      vistas[op.op_id] = true;
      if (op.version_base === null) {
        var vb = versionActual(op);
        if (vb === undefined || vb === null) { esperan++; continue; }   // el servidor aún no devolvió esa fila: se reintenta tras leer
        op.version_base = vb;
        D().colaCambio();
      }
      await guardarOk();                       // la operación ya está guardada antes de salir
      var pet = ACCIONES[op.accion](op), r;
      op.intentos++;
      try {
        r = await rpc(c, pet[0], pet[1]);
      } catch (e) {
        if (esRechazo(e)) { op.estado = "rechazada"; op.error = e.message; D().colaCambio(); await guardarOk(); avisoUsuario("Routero rechazó un cambio: " + e.message); continue; }
        op.error = e.message; D().colaCambio();
        if (esRed(e)) { sinRed = true; throw e; }   // sin conexión: se corta y se reintenta con el mismo op_id
        ultimoError = e.message;
        continue;
      }
      sinRed = false; ultimoError = "";
      await aplicarRespuesta(op, r);
    }
    return esperan;
  }

  function quitarOp(op) { var c = cola(); c.ops.splice(c.ops.indexOf(op), 1); }

  async function aplicarRespuesta(op, r) {
    if (!r || typeof r !== "object") { op.estado = "rechazada"; op.error = "Respuesta inesperada"; D().colaCambio(); return guardarOk(); }
    if (r.estado === "conflicto" || r.estado === "conflicto_o_inaccesible") {
      op.estado = "conflicto"; op.respuesta = r; D().colaCambio();
      avisoUsuario("Un cambio chocó con otra persona y quedó por revisar.");
      return guardarOk();
    }
    if (r.estado !== "aplicada") { op.estado = "rechazada"; op.error = "Estado desconocido: " + r.estado; D().colaCambio(); return guardarOk(); }
    var tocadas = {};
    var f = RESPUESTAS[op.accion];
    if (f) f(op, r, tocadas);
    quitarOp(op);
    await D().remotoAplicado(Object.keys(tocadas));
    if (D().estado() !== "guardado") throw new Error("No se guardó la confirmación");
  }

  function reciboTexto(r) { return r && r.recibo_texto ? r.recibo_texto : null; }
  /** El servidor renumeró el ticket: se corrige en la venta, sus cobros y la factura. */
  function ponerTicket(v, ticket, T) {
    var viejo = v.ticket;
    v.ticket = ticket; v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + ticket; delete v.ticketProvisional;
    D().pagos().forEach(function (p) {
      p.aplicaciones.forEach(function (a) { if (a.ventaId === v.id) a.ticket = ticket; });
      if (viejo !== ticket && p.nota === "Pago con ticket #" + viejo && p.aplicaciones.some(function (a) { return a.ventaId === v.id; })) p.nota = "Pago con ticket #" + ticket;
    });
    T.pagos = true;
  }
  function pagoDeId(id) {
    var l = D().pagos();
    for (var i = 0; i < l.length; i++) if (l[i].id === id || l[i].aplicaciones.some(function (a) { return a.pagoId === id; })) return l[i];
    return null;
  }
  var RESPUESTAS = {
    "venta.confirmar": function (op, r, T) {
      var v = D().venta(op.id);
      T.ventas = true;
      if (v) {
        v.version = r.version;
        ponerTicket(v, r.ticket, T);
        if (typeof r.total_centavos === "number" && r.total_centavos !== v.total) avisar("venta", v.id, "El total de la venta #" + v.ticket + " en Routero (" + r.total_centavos + " centavos) no coincide con el de este dispositivo (" + v.total + ").");
      }
      if (r.pago && r.pago.id) {
        var p = pagoDeId(r.pago.id);
        if (p) { p.recibo = reciboTexto(r.pago); delete p.reciboProvisional; T.pagos = true; }
      }
    },
    "abono.registrar": function (op, r, T) {
      var p = pagoDeId(op.id), v = D().venta(r.venta_id);
      if (v) { v.version = r.version; T.ventas = true; }
      if (p) {
        p.aplicaciones.forEach(function (a) { if (a.pagoId === op.id) a.recibo = reciboTexto(r); });
        if (p.aplicaciones.length && p.aplicaciones.every(function (a) { return !a.pagoId || a.recibo; }) ) delete p.reciboProvisional;
        if (p.aplicaciones[0] && p.aplicaciones[0].pagoId === op.id) p.recibo = reciboTexto(r);
        T.pagos = true;
      }
    },
    "venta.anular": function (op, r, T) {
      var v = D().venta(op.id);
      if (v) { v.version = r.version; T.ventas = true; }
    },
    "ruta.guardar": function (op, r) {
      var c = cola(), reg = c.rutas[op.id] = c.rutas[op.id] || {};
      reg.version = r.version; reg.camionId = op.cambios.camion_id; reg.choferId = op.cambios.chofer_id; reg.fecha = op.cambios.fecha;
    },
    "aplicar": function (op, r, T) {
      var c = cola(), emp = op.empresa_id;
      if (op.entidad === "clientes") { var cl = D().cliente(clienteLocal(op.id)); if (cl) { cl.version = r.version; T.clientes = true; } }
      else if (op.entidad === "productos") { var p = D().producto(op.id); if (p) { p.version = r.version; T.productos = true; } }
      else if (op.entidad === "config") { (c.versiones[emp] = c.versiones[emp] || {}).config = r.version; }
      else if (op.entidad === "paradas") { var reg = c.paradas[op.id]; if (reg) reg.version = r.version; }
    }
  };

  function avisar(tipo, id, textoAviso) {
    var c = cola();
    c.avisos.push({ tipo: tipo, id: id, texto: textoAviso, fecha: ahora() });
    if (c.avisos.length > 50) c.avisos.shift();
    D().colaCambio();
  }
  function avisoUsuario(t) { try { if (LP.ui && LP.ui.toast && typeof document !== "undefined" && document.getElementById("toasts")) LP.ui.toast(t, { tipo: "aviso", ms: 5000 }); } catch (e) { /* nada */ } }

  /* ------------------------------------------------------------------
     Lectura: routero_cambios_desde con cursor
     ------------------------------------------------------------------ */
  function pendientesDe(entidad, id) { return opsDe(entidad, id).filter(function (o) { return o.estado !== "aplicada"; }); }
  function guardarAparte(ops, fila) {
    ops.forEach(function (o) { o.servidor = { version: fila.version, fila: fila }; });
    D().colaCambio();
  }
  function fechaFila(f, k) { return f[k] || ahora(); }

  var FILAS = {
    clientes: function (f, T) {
      var rid = f.id, localId = clienteLocal(rid), d = f.fila.datos || {};
      var pend = pendientesDe("clientes", rid);
      if (pend.length) return guardarAparte(pend, f.fila);
      var base = { nombre: String(d.nombre || ""), direccion: String(d.direccion || ""), telefono: String(d.telefono || ""), activo: d.activo !== false };
      var c = D().cliente(localId);
      if (!c) {
        if (!base.activo) return;
        c = { id: rid, nombre: "", direccion: "", telefono: "", ciudad: "", estado: "", cp: "", zona: "", preciosEspeciales: {},
              estadoCliente: "Activo", creado: ahora(), actualizado: ahora() };
        D().clientes().push(c);
      } else if (!base.activo && !D().ventas().some(function (v) { return v.clienteId === c.id; }) && !D().pagos().some(function (p) { return p.clienteId === c.id; })) {
        D().clientes().splice(D().clientes().indexOf(c), 1); T.clientes = true; return;
      }
      c.nombre = base.nombre; c.direccion = base.direccion; c.telefono = base.telefono;
      if (!base.activo) c.estadoCliente = "Inactivo"; else if (c.estadoCliente === "Inactivo") c.estadoCliente = "Activo";
      c.version = f.fila.version; c.remoto = base;
      T.clientes = true;
    },
    productos: function (f, T) {
      var pend = pendientesDe("productos", f.id);
      if (pend.length) return guardarAparte(pend, f.fila);
      var d = f.fila.datos || {}, p = D().producto(f.id);
      if (!p) { p = { id: f.id, nombre: "", categoria: "General", variantes: [] }; D().productos().push(p); }
      var cats = D().config().categorias = D().config().categorias || [];
      if (cats.indexOf(p.categoria) < 0) { cats.push(p.categoria); T.config = true; }
      p.nombre = String(d.nombre || p.nombre || ""); p.activo = d.activo !== false; p.fotoUrl = String(d.foto_url || "");
      p.version = f.fila.version; p.remoto = { nombre: p.nombre, activo: p.activo, foto_url: p.fotoUrl }; delete p.stub;
      T.productos = true;
    },
    variantes: function (f, T) {
      var d = f.fila.datos || {}, p = D().producto(f.fila.producto_id);
      if (!p) { p = { id: f.fila.producto_id, nombre: "(producto)", categoria: "General", variantes: [], stub: true }; D().productos().push(p); }
      var v = p.variantes.filter(function (x) { return x.id === f.id; })[0];
      if (!v) { v = { id: f.id, existencias: 0 }; p.variantes.push(v); }
      Object.keys(d).forEach(function (k) { if (k !== "existencias" && k !== "id") v[k] = d[k]; });
      v.remota = true; v.version = f.fila.version;
      T.productos = true;
    },
    camiones: function (f, T) {
      var d = f.fila.datos || {}, lista = D().config().camiones = D().config().camiones || [];
      var cam = lista.filter(function (x) { return x.id === f.id; })[0];
      if (!cam) { cam = { id: f.id }; lista.push(cam); }
      cam.nombre = d.nombre || cam.nombre || "Camión"; cam.capacidad = d.capacidad || cam.capacidad || 450;
      if (d.chofer_id || d.choferId) cam.choferId = d.chofer_id || d.choferId;
      T.config = true;
    },
    config: function (f, T) {
      var emp = sesion().empresaId, v = cola().versiones[emp] = cola().versiones[emp] || {}, d = f.fila.datos || {};
      var pend = pendientesDe("config", emp);
      if (pend.length) return guardarAparte(pend, f.fila);
      if (d.zona_horaria) D().config().zonaHoraria = d.zona_horaria;
      if (d.moneda) D().config().moneda = d.moneda;
      v.config = f.fila.version; v.configRemoto = { zona_horaria: d.zona_horaria, moneda: d.moneda };
      T.config = true;
    },
    ventas: function (f, T, ix) {
      var fila = f.fila, d = fila.datos || {}, v = D().venta(f.id);
      if (!v) {
        var cli = D().cliente(clienteLocal(fila.cliente_id));
        v = { id: f.id, tipo: "venta", ticket: fila.ticket, invoice: null, fecha: d.fecha || fila.creada_en, clienteId: cli ? cli.id : fila.cliente_id,
              cliente: d.cliente || {}, vendedor: d.vendedor || "", lineas: [], otrosCargos: d.otrosCargos || 0, descuento: fila.descuento_centavos || 0,
              descuentoModo: d.descuentoModo || "$", descuentoValor: d.descuentoValor || 0, subtotal: fila.subtotal_centavos || 0,
              iva: d.iva || 0, sodaTax: d.sodaTax || 0, total: fila.total_centavos || 0, estado: "abierta", notas: d.notas || "",
              firma: null, firmaNombre: "", entrega: null, inventarioDescontado: true, enRoutero: true, origen: "servidor" };
        v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
        D().ventas().push(v); ix.ventas[v.id] = v;
      } else if (v.origen !== "servidor" && v.ticketProvisional && fila.ticket) {
        ponerTicket(v, fila.ticket, T);
      }
      v.version = fila.version;
      if (fila.ticket && v.ticket !== fila.ticket && v.origen === "servidor") { v.ticket = fila.ticket; }
      soltarHuerfanas(v, T);
      if (fila.estado === "anulada" && v.estado !== "anulada") {
        v.estado = "anulada"; v.anuladaEn = fila.anulada_en; v.motivoAnulacion = fila.motivo_anulacion || "";
      }
      if (v.total !== fila.total_centavos && v.origen !== "servidor" && !ultimaOp("ventas", v.id, "venta.confirmar")) {
        avisar("venta", v.id, "El total de la venta #" + v.ticket + " en Routero (" + fila.total_centavos + ") no coincide con el local (" + v.total + ").");
      }
      T.ventas = true;
    },
    lineas_venta: function (f, T) {
      var fila = f.fila, v = D().venta(fila.venta_id);
      if (!v) return retener("lineas", fila);
      if ((v.lineas || []).some(function (l) { return l.id === f.id; })) return;
      var d = fila.datos || {}, x = D().variante(fila.variante_id);
      v.lineas.push({ id: f.id, productoId: d.productoId || (x ? x.producto.id : ""), varianteId: fila.variante_id, descripcion: d.descripcion || "",
        cajas: fila.cantidad, precio: fila.precio_centavos, unidades: d.unidades || null, oz: d.oz || null,
        aplicaSodaTax: !!d.aplicaSodaTax, especial: !!d.especial, sku: d.sku || "" });
      T.ventas = true;
    },
    pagos: function (f, T) {
      var fila = f.fila, d = fila.datos || {}, p = pagoDeId(f.id), v = D().venta(fila.venta_id);
      var recibo = fila.recibo ? "REC-" + String(fila.recibo).padStart(5, "0") : null;
      if (!p) {
        if (!v) return retener("pagos", fila);
        p = { id: f.id, recibo: recibo, fecha: d.fecha || fila.creado_en, clienteId: v.clienteId, cliente: { nombre: (v.cliente || {}).nombre || "", direccion: (v.cliente || {}).direccion || "" },
              monto: fila.monto_centavos, metodo: d.metodo || "Efectivo", referencia: d.referencia || "", nota: d.nota || "", vendedor: d.vendedor || "",
              aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: fila.monto_centavos, pagoId: f.id, recibo: recibo }], anulado: false, enRoutero: true, origen: "servidor" };
        D().pagos().push(p);
      } else {
        var app = p.aplicaciones.filter(function (a) { return a.pagoId === f.id; })[0];
        if (app && recibo) app.recibo = recibo;
        if (recibo && p.aplicaciones[0] && (p.aplicaciones[0].pagoId === f.id || p.id === f.id)) { p.recibo = recibo; }
        if (recibo && p.aplicaciones.every(function (a) { return !a.pagoId || a.recibo; })) delete p.reciboProvisional;
      }
      if (fila.estado === "anulado" && !p.anulado) {
        if (p.aplicaciones.length <= 1) { p.anulado = true; p.anuladoEn = fila.anulado_en; }
        else {   // cobro repartido en varios tickets: solo se anula la parte de este ticket
          var parte = p.aplicaciones.filter(function (a) { return a.pagoId === f.id; })[0];
          if (parte) {
            p.aplicaciones.splice(p.aplicaciones.indexOf(parte), 1); p.monto -= parte.monto;
            p.aplicacionesAnuladas = (p.aplicacionesAnuladas || []).concat([parte]);
          }
        }
      }
      T.pagos = true;
    },
    movimientos: function (f, T, ix) {
      var fila = f.fila;
      if (ix.movimientos[f.id]) return;
      var v = fila.venta_id ? D().venta(fila.venta_id) : null;
      // lo que este dispositivo ya descontó/devolvió al vender o anular no se cuenta dos veces
      if (fila.tipo === "venta" && v && v.origen !== "servidor") return;
      if (fila.tipo === "anulacion" && v && v.anuladaAqui) return;
      var x = D().variante(fila.variante_id);
      if (x) x.variante.existencias = (x.variante.existencias || 0) + fila.unidades;
      var m = { id: f.id, fecha: fila.creado_en, productoId: x ? x.producto.id : "", varianteId: fila.variante_id, tipo: fila.tipo || "ajuste",
                cajas: fila.unidades, nota: (fila.datos && fila.datos.ticket) ? "Ticket #" + fila.datos.ticket : "", ref: fila.venta_id || "", remoto: true };
      D().movimientos().push(m); ix.movimientos[f.id] = true;
      T.movimientos = true; T.productos = true;
    },
    rutas: function (f, T) {
      var c = cola(), fila = f.fila;
      var pend = pendientesDe("rutas", f.id);
      if (pend.length) return guardarAparte(pend, fila);
      c.rutas[f.id] = { camionId: fila.camion_id, choferId: fila.chofer_id, fecha: fila.fecha, version: fila.version };
      var ids = rutasEmpresa(); ids[claveRuta(fila.fecha, fila.camion_id)] = f.id;
      Object.keys(c.paradas).forEach(function (pid) { if (c.paradas[pid].rutaId === f.id) aplicarParada(pid, T); });
      D().colaCambio();
    },
    paradas: function (f, T) {
      var c = cola(), fila = f.fila;
      var pend = pendientesDe("paradas", f.id).concat(pendientesDe("rutas", fila.ruta_id));
      if (pend.length) {
        // lo local pendiente no se pisa. Si todo lo pendiente esperaba su versión (dependía de otra operación nuestra), esta fila la define.
        var fijas = pend.filter(function (o) { return o.version_base !== null; });
        if (fijas.length) return guardarAparte(fijas, fila);
        c.paradas[f.id] = { rutaId: fila.ruta_id, ventaId: fila.venta_id, orden: fila.orden, estado: fila.estado, version: fila.version };
        D().colaCambio();
        return;
      }
      c.paradas[f.id] = { rutaId: fila.ruta_id, ventaId: fila.venta_id, orden: fila.orden, estado: fila.estado, version: fila.version };
      aplicarParada(f.id, T);
    }
  };
  /* La fila de una venta lleva la revisión de su ÚLTIMO cambio (un cobro o una anulación la actualizan), así que sus
     líneas y cobros pueden llegar antes que ella. Se guardan hasta que llegue la venta. */
  function retener(tipo, fila) {
    var h = cola().huerfanas, l = h[tipo] = h[tipo] || {}, lista = l[fila.venta_id] = l[fila.venta_id] || [];
    if (!lista.some(function (x) { return x.id === fila.id; })) lista.push(fila);
    D().colaCambio();
  }
  function soltarHuerfanas(v, T) {
    var h = cola().huerfanas;
    if (h.lineas && h.lineas[v.id]) { h.lineas[v.id].forEach(function (fila) { FILAS.lineas_venta({ id: fila.id, fila: fila }, T); }); delete h.lineas[v.id]; }
    if (h.pagos && h.pagos[v.id]) { h.pagos[v.id].forEach(function (fila) { FILAS.pagos({ id: fila.id, fila: fila }, T); }); delete h.pagos[v.id]; }
    var c = cola();
    Object.keys(c.paradas).forEach(function (pid) { if (c.paradas[pid].ventaId === v.id) aplicarParada(pid, T); });
  }
  var ESTADO_LOCAL = { pendiente: "pendiente", entregada: "entregado", incidencia: "no_entregado" };
  function aplicarParada(pid, T) {
    var c = cola(), p = c.paradas[pid], r = p && c.rutas[p.rutaId], v = p && D().venta(p.ventaId);
    if (!r || !v) return;
    var e = v.entrega = v.entrega || { fecha: r.fecha, camionId: r.camionId, orden: p.orden, estado: "pendiente", entregadoEn: null, recibidoPor: "", nota: "" };
    e.fecha = r.fecha; e.camionId = r.camionId; e.orden = p.orden; e.paradaId = pid;
    var est = ESTADO_LOCAL[p.estado] || "pendiente";
    if (e.estado !== est) { e.estado = est; e.entregadoEn = est === "entregado" ? (e.entregadoEn || ahora()) : null; }
    T.ventas = true;
  }
  var BAJAS = {
    paradas: function (f, T) {
      var c = cola(), reg = c.paradas[f.id];
      delete c.paradas[f.id];
      D().ventas().forEach(function (v) {
        if (v.entrega && v.entrega.paradaId === f.id) { delete v.entrega.paradaId; if (reg) v.entrega.camionId = ""; T.ventas = true; }
      });
    },
    rutas: function (f) {
      var c = cola(); delete c.rutas[f.id];
      Object.keys(c.rutaIds).forEach(function (e) { Object.keys(c.rutaIds[e]).forEach(function (k) { if (c.rutaIds[e][k] === f.id) delete c.rutaIds[e][k]; }); });
    },
    clientes: function (f, T) { if (!pendientesDe("clientes", f.id).length) FILAS.clientes({ id: f.id, fila: { version: 0, datos: { activo: false } } }, T); }
  };

  function aplicarCambios(cambios, T) {
    var ix = { movimientos: {}, ventas: {} };
    D().movimientos().forEach(function (m) { ix.movimientos[m.id] = true; });
    cambios.forEach(function (f) {
      var h = f.baja ? BAJAS[f.entidad] : FILAS[f.entidad];
      if (h) h(f, T, ix);
    });
  }

  async function traer(c) {
    var cl = cola(), clave = c.empresaId + "|" + c.usuarioId, reinicio = false, aplicados = 0;
    for (var pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      var cursor = cl.cursores[clave] || 0;
      var r = await rpc(c, "routero_cambios_desde", { p_empresa: c.empresaId, p_revision: cursor, p_limite: Math.max(1, Number(window.ROUTERO_PAGINA) || PAGINA) });
      if (!r || typeof r !== "object") throw new Error("Respuesta inesperada de cambios_desde");
      if (r.estado === "cursor_invalido") {
        // el cursor quedó por delante del servidor: se baja otra vista completa conservando la cola
        if (reinicio || cursor === 0) throw new Error("El servidor rechazó el cursor de lectura");
        reinicio = true; cl.cursores[clave] = 0; D().colaCambio();
        continue;
      }
      if (r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error("Respuesta inesperada de cambios_desde");
      var T = {};
      aplicarCambios(r.cambios, T);
      aplicados += r.cambios.length;
      var nuevo = Number(r.revision);
      if (nuevo >= cursor) cl.cursores[clave] = nuevo;
      // filas y cursor en una sola transacción: el cursor solo avanza si lo recibido ya quedó aplicado
      await D().remotoAplicado(Object.keys(T));
      if (D().estado() !== "guardado") throw new Error("No se guardaron los cambios recibidos");
      if (!r.hay_mas) break;
      if (nuevo <= cursor) break;           // sin avance: evita un ciclo infinito
    }
    return aplicados;
  }

  function refrescarPantalla() {
    try {
      if (typeof document === "undefined" || !LP.ui || !LP.ui.ruta) return;
      var ruta = LP.ui.ruta();
      if (ruta && /^(inicio|ventas|entregas|clientes|pagos)$/.test(ruta.nombre) && !document.querySelector("#capa-modales [role=dialog]") &&
          !(document.activeElement && document.activeElement.matches && document.activeElement.matches("input, select, textarea, [contenteditable]"))) LP.ui.refrescar();
    } catch (e) { /* nada */ }
  }

  /** Un ciclo: enviar la cola y leer los cambios. Si algo esperaba una versión que la lectura trajo, se repite una vez. */
  async function ciclo() {
    var c = ctx();
    if (!c) return;
    try {
      for (var vuelta = 0; vuelta < 2; vuelta++) {
        var esperan = await enviar(c);
        var n = await traer(c);
        sinRed = false; ultimoError = "";
        if (n) refrescarPantalla();
        if (!esperan || !n) break;
      }
    } catch (e) {
      ultimoError = e.message;
    } finally {
      mostrar();
    }
  }
  /** Sincroniza ya. Si ya hay un ciclo en marcha, pide otro al terminar y devuelve la misma promesa. */
  function sincronizar() {
    if (!abierto || !ctx()) return Promise.resolve();
    if (corriendo) { otraVez = true; return corriendo; }
    corriendo = (async function () {
      try { do { otraVez = false; await ciclo(); } while (otraVez && ctx()); }
      finally { corriendo = null; }
    })();
    return corriendo;
  }

  /* ------------------------------------------------------------------
     Conciliación manual
     ------------------------------------------------------------------ */
  /** Quita una operación y todo lo que dependía de ella. Devuelve cuántas se quitaron. */
  function descartar(opId) {
    var c = cola(), n = 0, fuera = [opId], cambio = true;
    while (cambio) {
      cambio = false;
      c.ops.forEach(function (o) {
        if (fuera.indexOf(o.op_id) < 0 && o.depende_de.some(function (d) { return fuera.indexOf(d) >= 0; })) { fuera.push(o.op_id); cambio = true; }
      });
    }
    c.ops = c.ops.filter(function (o) { if (fuera.indexOf(o.op_id) >= 0) { n++; return false; } return true; });
    D().colaCambio();
    return n;
  }
  /**
   * "servidor": se descarta el cambio local y se usa la fila vigente del servidor.
   * "mio": se vuelve a enviar el mismo cambio sobre la versión vigente, con un op_id nuevo.
   */
  async function resolver(opId, como) {
    var c = cola(), op = c.ops.filter(function (o) { return o.op_id === opId; })[0];
    if (!op) return false;
    var T = {}, ix = { movimientos: {}, ventas: {} }, servidor = op.servidor;
    if (como === "mio" && op.estado === "conflicto" && servidor && (op.accion === "aplicar" || op.accion === "ruta.guardar")) {
      var nuevo = uuid(), viejo = op.op_id;
      op.op_id = nuevo; op.version_base = servidor.version; op.estado = "pendiente"; op.intentos = 0; delete op.respuesta; delete op.error; delete op.servidor;
      c.ops.forEach(function (o) { o.depende_de = o.depende_de.map(function (d) { return d === viejo ? nuevo : d; }); });
      D().colaCambio();
    } else {
      descartar(opId);
      if (como === "servidor" && servidor && FILAS[op.entidad]) FILAS[op.entidad]({ entidad: op.entidad, id: op.id, fila: servidor.fila }, T, ix);
    }
    await D().remotoAplicado(Object.keys(T));
    mostrar();
    sincronizar();
    return true;
  }

  /* ------------------------------------------------------------------
     Arranque: una sola ventana, eventos, Realtime
     ------------------------------------------------------------------ */
  async function iniciar() {
    if (!LP.login || !LP.login.activo) return;
    if (!window.crypto || !window.crypto.randomUUID) { bloqueado = "este navegador no genera identificadores únicos (use una versión reciente de Safari)"; return; }
    if (!navigator.locks) { bloqueado = "este navegador no permite garantizar una sola ventana"; return; }   // sin cerrojo no se sincroniza
    await new Promise(function (ok, mal) {
      navigator.locks.request("routero-sync", { ifAvailable: true }, function (lock) {
        if (!lock) return mal(new Error("Routero ya está abierto en otra ventana."));
        ok();
        return new Promise(function () {});
      }).catch(mal);
    });
  }

  function escuchar(c) {
    if (canal || !c.sb.channel) return;
    try {
      canal = c.sb.channel("routero-" + c.empresaId).on("postgres_changes",
        { event: "*", schema: "public", table: "routero_senal", filter: "empresa_id=eq." + c.empresaId }, sincronizar)
        .subscribe(function (st) { if (st === "SUBSCRIBED") sincronizar(); });
    } catch (e) { canal = null; }
  }

  async function abrir() {
    var c = ctx();
    if (!c) { mostrar(); return; }
    abierto = true;
    vinculo();
    await guardarOk();
    mostrar();
    escuchar(c);
    if (typeof window.addEventListener === "function") window.addEventListener("online", sincronizar);
    if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") sincronizar();
    });
    setInterval(sincronizar, INTERVALO);
    return sincronizar();
  }

  /* ------------------------------------------------------------------
     Panel (conflictos y pendientes)
     ------------------------------------------------------------------ */
  var NOMBRE_ACCION = { "venta.confirmar": "Venta", "abono.registrar": "Cobro", "venta.anular": "Anulación", "ruta.guardar": "Ruta", "aplicar": "Cambio" };
  function panel() {
    if (!LP.ui || !sesion()) return;
    var esc = LP.util.esc, c = cola(), s = sesion();
    var propias = c.ops.filter(function (o) { return o.empresa_id === s.empresaId && o.usuario_id === s.usuarioId; });
    function fila(o) {
      var estado = o.estado === "conflicto" ? "Conflicto: otra persona cambió esto antes" : o.estado === "rechazada" ? "Rechazado: " + esc(o.error || "") : (bloqueada(o) ? "Espera a otro cambio" : "Pendiente" + (o.error ? " · " + esc(o.error) : ""));
      var botones = "";
      if (o.estado === "conflicto" && o.servidor && (o.accion === "aplicar" || o.accion === "ruta.guardar")) botones += '<button type="button" class="btn btn-chico" data-r="servidor" data-op="' + o.op_id + '">Usar lo de Routero</button><button type="button" class="btn btn-chico" data-r="mio" data-op="' + o.op_id + '">Enviar el mío otra vez</button>';
      if (o.estado !== "pendiente") botones += '<button type="button" class="btn btn-chico" data-r="descartar" data-op="' + o.op_id + '">Descartar</button>';
      return '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' + esc(NOMBRE_ACCION[o.accion] || o.accion) + " · " + esc(o.entidad) + '</div><div class="sub">' + estado + "</div></div>" + botones + "</div>";
    }
    var sl = Object.keys(c.soloLocal).map(function (k) { return c.soloLocal[k] + " de " + k; }).join(", ");
    var m = LP.ui.modal({ titulo: "Sincronización con Routero",
      html: '<p role="status" id="sync-status">' + esc(texto) + "</p>" +
        (propias.length ? '<div class="lista-filas">' + propias.map(fila).join("") + "</div>" : '<p class="sub">No hay cambios esperando.</p>') +
        (sl ? '<p class="sub mt">Solo en este dispositivo (Routero todavía no los guarda): ' + esc(sl) + ".</p>" : "") +
        (c.avisos.length ? '<h4 class="mt">Diferencias</h4><ul>' + c.avisos.slice(-5).map(function (a) { return "<li>" + esc(a.texto) + "</li>"; }).join("") + "</ul>" : ""),
      botones: [{ texto: "Revisar ahora", accion: function () { sincronizar(); return false; } }, { texto: "Cerrar" }] });
    LP.ui.al(m.el, "click", "[data-r]", function (b) {
      var id = b.getAttribute("data-op"), como = b.getAttribute("data-r");
      Promise.resolve(como === "descartar" ? (descartar(id), D().guardarAhora()) : resolver(id, como)).then(function () { m.cerrar(); mostrar(); panel(); });
    });
  }

  return { activo: activo, iniciar: iniciar, abrir: abrir, sincronizar: sincronizar, texto: function () { texto = calcularTexto(); return texto; },
    panel: panel, resolver: resolver, descartar: descartar, cuentas: cuentas, soloLocal: soloLocal,
    opVenta: opVenta, opAbonos: opAbonos, opAnular: opAnular, opCliente: opCliente, opClienteBaja: opClienteBaja, opProducto: opProducto,
    opConfig: opConfig, opRuta: opRuta, opEntrega: opEntrega };
})();
