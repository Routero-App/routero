/* =====================================================================
   04-sync-entidad.js — Sincronización por entidad del modo Routero (LP.syncEntidad)

   Solo funciona con inicio de sesión de Routero (js/15-login.js) y una empresa elegida.

   Diseño (protocolo "Routero — Protocolo de sincronización por entidad"), SOLO EN LÍNEA: nada se guarda en el
   dispositivo. La copia en memoria (js/01-almacen.js) se llena desde el servidor en cada apertura y cada escritura
   sale al servidor en el momento.
   - COLA EN MEMORIA: cada escritura local crea una operación { op_id, empresa_id, usuario_id, accion, entidad, id,
     version_base, cambios, depende_de[], estado } en LP.datos.cola().ops y dispara el envío de inmediato.
   - ENVÍO: en orden de creación. Una operación con antecedente espera a que este se aplique; las independientes
     siguen aunque otra quede en conflicto. Un reintento reutiliza el mismo op_id (el servidor es idempotente).
     El resultado (ticket, recibo, versión) se aplica al registro en memoria. Un conflicto o rechazo NO se
     sobrescribe: queda en la cola, con indicador, para conciliar a mano. Si no hay red, la operación queda
     pendiente en memoria hasta que vuelva la conexión; cerrar la pestaña con pendientes se avisa (beforeunload).
   - LECTURA: routero_cambios_desde con cursor en memoria y paginado (hay_mas). Si hay una operación pendiente
     sobre la misma entidad, la fila del servidor se guarda aparte (op.servidor) y no pisa la edición local.
     Cada lectura trae también el estado del plan ("plan": LP.suscripciones.recibir) y la versión de la personalización
     (empresa.personalizacion_version: LP.login.personalizacionLeida), así que ningún ciclo pide esas dos cosas aparte.
     Lo que el servidor rechazó se vuelve a leer solo por id (routero_filas, cola().releer), sin releer la empresa.
   - FIRST SYNC (compact, see SYNC_COMPACTO.md): every opening starts from nothing, so it asks routero_sync_compacto for the
     current state (recent sales, every open balance, one stock aggregate per variant) and then continues with
     routero_cambios_desde from the snapshot revision. Older history loads on demand (cargarHistorial).
   - Disparadores (solo eventos, sin sondeo): al abrir, con cada escritura, al volver la conexión, al volver a ser visible
     la pestaña, con la señal de Realtime (routero_senal) y al pulsar el indicador.
     La suscripción Realtime es UNA: otras pantallas (el panel) se enganchan con alSenal(fn).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.syncEntidad = (function () {
  "use strict";
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var TIEMPO = 15000,
    PAGINA = 200,
    MAX_PAGINAS = 200;
  var reintentos = LP.util.crearReintentos({ base: 20000 });
  var abierto = false,
    bloqueado = "",
    corriendo = null,
    otraVez = false,
    canal = null,
    ultimoError = "",
    errorCiclo = null,
    leidas = {}, // empresa|usuario → true cuando la primera lectura del servidor terminó en esta pestaña
    canalEmpresa = "",
    sinRed = false;
  // Compact first sync (SYNC_COMPACTO.md). DIAS_RECIENTES is the product choice of what "recent" means: every report preset
  // (today, this week, this month, last month: at most 62 days back) stays complete; older periods show a notice and a button.
  var DIAS_RECIENTES = 90,
    PAGINA_COMPACTA = 1000;
  var paginaHistorial = null,
    historialEnCurso = null;
  var texto = "";

  function D() {
    return LP.datos;
  }
  function uuid() {
    return window.crypto.randomUUID();
  }
  function sesion() {
    return LP.login && LP.login.activo && LP.login.sesion ? LP.login.sesion() : null;
  }
  function clienteSb() {
    return LP.login && LP.login.cliente ? LP.login.cliente() : null;
  }
  function ahora() {
    return new Date().toISOString();
  }
  function cola() {
    return D().cola();
  }
  function entero(n) {
    return Math.round(Number(n) || 0);
  }

  /** ¿Se usa la cola por entidad? Solo con sesión Routero, IndexedDB, una sola ventana y la empresa de este dispositivo. */
  function activo() {
    var s = sesion();
    if (!s || bloqueado || !D()) return false;
    var c = cola();
    return !!c && !(c.empresaId && c.empresaId !== s.empresaId);
  }
  /** Sesión + cliente listos para hablar con el servidor, o null. */
  function ctx() {
    var s = sesion(),
      sb = clienteSb();
    if (!s || !sb || !activo()) return null;
    return { sb: sb, empresaId: s.empresaId, usuarioId: s.usuarioId, rol: s.rol };
  }
  function vinculo() {
    var s = sesion(),
      c = cola();
    if (!s || !c) return;
    if (!c.empresaId) {
      c.empresaId = s.empresaId;
      c.usuarioId = s.usuarioId;
    }
  }

  /* ------------------------------------------------------------------
     Indicador visible
     ------------------------------------------------------------------ */
  function cuentas() {
    var c = cola(),
      r = { pendientes: 0, conflictos: 0, rechazadas: 0, ajenas: 0, soloLocal: 0 };
    if (!c) return r;
    var s = sesion();
    c.ops.forEach(function (o) {
      if (s && (o.empresa_id !== s.empresaId || o.usuario_id !== s.usuarioId)) r.ajenas++;
      else if (o.estado === "conflicto") r.conflictos++;
      else if (o.estado === "rechazada") r.rechazadas++;
      else r.pendientes++;
    });
    Object.keys(c.soloLocal).forEach(function (k) {
      r.soloLocal += c.soloLocal[k];
    });
    return r;
  }
  var hayPeligro = false;
  function calcularTexto() {
    var s = sesion(),
      c = cuentas();
    if (!s) return "";
    if (bloqueado) return LP.t("sy.1") + " " + bloqueado;
    var cola0 = cola();
    if (cola0 && cola0.empresaId && cola0.empresaId !== s.empresaId) return LP.t("sy.2");
    var partes = [];
    hayPeligro = !!(c.conflictos || c.rechazadas);
    if (c.conflictos) partes.push(LP.t.plural("sy.conf", c.conflictos) + " " + LP.t("sy.3"));
    if (c.rechazadas) partes.push(LP.t.plural("sy.rech", c.rechazadas) + " " + LP.t("sy.3"));
    if (c.pendientes) partes.push(LP.t("sy.pend", { n: c.pendientes }));
    if (c.ajenas) partes.push(c.ajenas + " " + LP.t("sy.4"));
    if (c.soloLocal) partes.push(LP.t("sy.5") + " " + c.soloLocal); // cambios que Routero aún no guarda: no se dice "Sincronizado"
    if (LP.legal && LP.legal.cuentas) {
      var le = LP.legal.cuentas();
      if (le.pendientes) partes.push(LP.t("sy.6") + " " + le.pendientes);
      if (le.rechazadas) partes.push(LP.t("sy.7") + " " + le.rechazadas);
    }
    if (sinRed || ultimoError) partes.unshift(LP.t("sy.8"));
    return partes.length ? partes.join(" · ") : LP.t("sync.d");
  }
  function mostrar() {
    texto = calcularTexto();
    if (typeof document === "undefined") return;
    var boton = document.getElementById("sync-chip"),
      salida = document.getElementById("sync-status");
    if (boton) {
      boton.textContent = texto;
      boton.classList.toggle("peligro", hayPeligro);
    }
    if (salida) salida.textContent = texto + (ultimoError ? " · " + ultimoError : "");
  }

  /** Cambios que Routero todavía no puede guardar en el servidor (queda solo en este dispositivo). */
  function soloLocal(tipo, aviso) {
    var c = cola();
    if (!c) return;
    c.soloLocal[tipo] = (c.soloLocal[tipo] || 0) + 1;
    if (aviso) avisoUsuario(aviso);
  }

  /* ------------------------------------------------------------------
     Operaciones
     ------------------------------------------------------------------ */
  function opsDe(entidad, id) {
    return cola().ops.filter(function (o) {
      return o.entidad === entidad && o.id === id;
    });
  }
  function ultimaOp(entidad, id, accion) {
    var l = opsDe(entidad, id).filter(function (o) {
      return !accion || o.accion === accion;
    });
    return l.length ? l[l.length - 1] : null;
  }
  function crearOp(accion, entidad, id, versionBase, cambios, depende) {
    var s = sesion(),
      dep = [];
    (depende || []).forEach(function (d) {
      if (d && dep.indexOf(d) < 0) dep.push(d);
    });
    var op = {
      op_id: uuid(),
      empresa_id: s.empresaId,
      usuario_id: s.usuarioId,
      accion: accion,
      entidad: entidad,
      id: id,
      version_base: versionBase,
      cambios: cambios,
      depende_de: dep,
      estado: "pendiente",
      intentos: 0,
      creada: ahora(),
    };
    vinculo();
    return D().encolarOp(op);
  }
  function idOp(o) {
    return o ? o.op_id : null;
  }

  /* ---- clientes ---- */
  /** Text columns of a customer: wire key, JS field, maximum length (docs/SYNC_CAMPOS_2026-12-03.md). */
  var TEXTOS_CLIENTE = [
    ["nombre", "nombre", 200],
    ["direccion", "direccion", 300],
    ["telefono", "telefono", 40],
    ["telefono_2", "telefono2", 40],
    ["email", "email", 254],
    ["contacto", "contacto", 120],
    ["cargo_contacto", "cargoContacto", 120],
    ["forma_contacto", "formaContacto", 30],
    ["hora_llamar", "horaLlamar", 80],
    ["ciudad", "ciudad", 120],
    ["estado", "estado", 40],
    ["cp", "cp", 20],
    ["zona", "zona", 120],
    ["tipo", "tipo", 120],
    ["vendedor", "vendedor", 120],
    ["frecuencia", "frecuencia", 40],
    ["forma_pago", "formaPago", 40],
    ["hora_recibir", "horaRecibir", 80],
    ["aviso_chofer", "avisoChofer", 300],
    ["notas", "notas", 2000],
  ];
  var ESTADOS_CLIENTE = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var CAMPOS_CLIENTE = TEXTOS_CLIENTE.map(function (t) {
    return t[0];
  }).concat(["estado_cliente", "dias_fijos", "activo", "chofer_preferido", "precios_especiales", "campos"]);
  function txtRec(v, max) {
    return recortar(String(v === undefined || v === null ? "" : v).trim(), max);
  }
  function diasValidos(v) {
    var r = [];
    (Array.isArray(v) ? v : []).forEach(function (d) {
      d = Number(d);
      if (Number.isInteger(d) && d >= 1 && d <= 7 && r.indexOf(d) < 0 && r.length < 7) r.push(d);
    });
    return r;
  }
  /** Valores de los campos personalizados (js/28-campos.js): solo viajan cuando hay alguno o ya había (así un registro sin ellos no genera cambios). */
  function camposPers(reg, remoto) {
    var v = reg.campos && typeof reg.campos === "object" ? reg.campos : {};
    return Object.keys(v).length || (remoto && remoto.campos !== undefined) ? JSON.parse(JSON.stringify(v)) : undefined;
  }
  function camposCliente(c) {
    var r = {};
    TEXTOS_CLIENTE.forEach(function (t) {
      r[t[0]] = txtRec(c[t[1]], t[2]);
    });
    r.estado_cliente = ESTADOS_CLIENTE.indexOf(c.estadoCliente) >= 0 ? c.estadoCliente : "Activo";
    r.dias_fijos = diasValidos(c.diasFijos);
    r.activo = r.estado_cliente !== "Inactivo";
    r.chofer_preferido = UUID.test(c.choferPreferido || "") ? c.choferPreferido : null;
    if (LP.permisos ? LP.permisos.puede("catalogo:editar") : sesion().rol === "dueno")
      r.precios_especiales = JSON.parse(JSON.stringify(c.preciosEspeciales || {}));
    var cp = camposPers(c, c.remoto);
    if (cp !== undefined) r.campos = cp;
    return r;
  }
  function difCampos(actual, base, claves) {
    var d = {},
      n = 0;
    claves.forEach(function (k) {
      if (actual[k] !== undefined && (!base || JSON.stringify(actual[k]) !== JSON.stringify(base[k]))) {
        d[k] = actual[k];
        n++;
      }
    });
    return n ? d : null;
  }
  function mapaClientes() {
    var m = (cola().mapa[sesion().empresaId] = cola().mapa[sesion().empresaId] || {});
    return (m.clientes = m.clientes || {});
  }
  /**
   * The placeholder customer "General public" (CL-0000) has ONE id in Routero per company, the same on every device: it is derived
   * from the company id. A random id per device created a new "General public" customer in Routero from each device.
   */
  var PUBLICO = "CL-0000";
  function fnv(texto, semilla) {
    var h = semilla >>> 0;
    for (var i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return ("00000000" + h.toString(16)).slice(-8);
  }
  function idPublico(empresaId) {
    var base = "routero:publico-general:" + empresaId,
      hex = fnv(base, 2166136261) + fnv(base, 1540483477) + fnv(base, 2654435761) + fnv(base, 374761393);
    // RFC 4122 shape: version 8 (custom) and variant 10xx
    hex = hex.slice(0, 12) + "8" + hex.slice(13, 16) + ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17);
    return (
      hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20)
    );
  }
  /** Id del cliente en Routero. Un cliente de antes (CL-1008…) recibe su UUID y una operación de alta. */
  function clienteRemoto(c) {
    if (!c) return null;
    if (UUID.test(c.id)) return { id: c.id, dep: idOp(ultimaOp("clientes", c.id)) };
    var mapa = mapaClientes();
    if (c.id === PUBLICO && mapa[c.id] !== idPublico(sesion().empresaId)) {
      mapa[c.id] = idPublico(sesion().empresaId);
      if (c.version) return { id: mapa[c.id], dep: null }; // already read from Routero: nothing to create
    } else if (mapa[c.id]) return { id: mapa[c.id], dep: idOp(ultimaOp("clientes", mapa[c.id])) };
    var rid = c.id === PUBLICO ? mapa[c.id] : uuid();
    mapa[c.id] = rid;
    var campos = camposCliente(c);
    var op = crearOp("aplicar", "clientes", rid, 0, campos, []);
    c.remoto = campos;
    return { id: rid, dep: op.op_id };
  }
  function clienteLocal(rid) {
    var s = sesion();
    if (s && rid === idPublico(s.empresaId)) return PUBLICO;
    var mapa = mapaClientes();
    for (var k in mapa) if (mapa[k] === rid) return k;
    return rid;
  }
  function opCliente(c, nuevo) {
    var campos = camposCliente(c);
    if (nuevo || (!UUID.test(c.id) && !mapaClientes()[c.id])) {
      if (nuevo) {
        crearOp("aplicar", "clientes", c.id, 0, campos, []);
        c.remoto = campos;
        return;
      }
      clienteRemoto(c); // cliente de antes que nunca se subió: se sube completo
      return;
    }
    var rid = UUID.test(c.id) ? c.id : mapaClientes()[c.id];
    var dif = difCampos(campos, c.remoto, CAMPOS_CLIENTE);
    if (!dif) return;
    var prev = ultimaOp("clientes", rid);
    crearOp("aplicar", "clientes", rid, prev ? null : c.version || 0, dif, [idOp(prev)]);
    c.remoto = Object.assign({}, c.remoto || {}, dif);
  }
  function opClienteBaja(c) {
    if (!c) return;
    var rid = UUID.test(c.id) ? c.id : mapaClientes()[c.id];
    if (!rid || !(c.version || ultimaOp("clientes", rid))) return; // nunca llegó al servidor: nada que dar de baja
    var prev = ultimaOp("clientes", rid);
    crearOp("aplicar", "clientes", rid, prev ? null : c.version, { activo: false }, [idOp(prev)]);
  }

  /* ---- productos ---- */
  function camposProducto(p) {
    var r = {
      nombre: String(p.nombre || ""),
      activo: p.activo !== false,
      foto: String(p.foto || ""),
      categoria: recortar(p.categoria || "General", 120),
      notas: txtRec(p.notas, 500),
      aplica_soda_tax: p.aplicaSodaTax === true,
    };
    var cp = camposPers(p, p.remoto);
    if (cp !== undefined) r.campos = cp;
    return r;
  }
  function opProducto(p) {
    if (!UUID.test(p.id)) return soloLocal("producto");
    var campos = camposProducto(p);
    var prev = ultimaOp("productos", p.id);
    if (!p.version && !prev) {
      crearOp("aplicar", "productos", p.id, 0, campos, []);
      p.remoto = campos;
    } else {
      var dif = difCampos(campos, p.remoto, [
        "nombre",
        "activo",
        "foto",
        "categoria",
        "notas",
        "aplica_soda_tax",
        "campos",
      ]);
      if (dif) {
        crearOp("aplicar", "productos", p.id, prev ? null : p.version, dif, [idOp(prev)]);
        p.remoto = Object.assign({}, p.remoto || {}, dif);
      }
    }
    opVariantes(p);
  }
  /** Borrado definitivo de un producto (routero_producto_borrar): sus presentaciones y movimientos se van con él. Depende de todo lo
      pendiente del producto y de sus presentaciones, así una alta aún no enviada llega antes que su borrado. Si nunca llegó al
      servidor y nada está en cola, no hay nada que borrar allá. */
  function opProductoBorrar(p) {
    if (!UUID.test(p.id)) return;
    var deps = [idOp(ultimaOp("productos", p.id))];
    (p.variantes || []).forEach(function (v) {
      deps.push(idOp(ultimaOp("variantes", v.id)));
    });
    var pendientes = deps.filter(Boolean);
    if (!p.version && !pendientes.length) return;
    crearOp("producto.borrar", "productos", p.id, 1, {}, pendientes);
  }

  /* ---- variantes: alta/edición de presentaciones, precio por caja y costo (solo dueño; routero_variante_guardar) ---- */
  var CAMPOS_VARIANTE = [
    "activo",
    "precio_centavos",
    "costo_centavos",
    "tamano",
    "sabor",
    "unidades",
    "oz",
    "sku",
    "minimo",
    "foto",
  ];
  function numeroONulo(n) {
    return n === null || n === undefined || n === "" || isNaN(Number(n)) ? null : Number(n);
  }
  /** La variante local como campos planos comparables. El costo solo lo conoce (y lo manda) el dueño. */
  function planoVariante(v, conCosto) {
    var pl = {
      activo: v.activo !== false,
      precio_centavos: v.sinPrecio || numeroONulo(v.precio) === null ? null : entero(v.precio),
      tamano: recortar(v.tamano, 120),
      sabor: recortar(v.sabor, 120),
      unidades: v.unidades ? entero(v.unidades) : null,
      oz: numeroONulo(v.oz),
      sku: recortar(v.sku, 120),
      minimo: entero(v.minimo),
      foto: String(v.foto || ""),
    };
    if (conCosto && numeroONulo(v.costo) !== null) pl.costo_centavos = entero(v.costo);
    return pl;
  }
  /** Campos planos → forma de la RPC: activo, precio y costo van sueltos; el resto, dentro de datos. */
  function cambiosVariante(plano, id, productoId) {
    var c = { id: id },
      datos = {},
      hay = false;
    if (productoId) c.producto_id = productoId;
    Object.keys(plano).forEach(function (k) {
      if (k === "activo" || k === "precio_centavos" || k === "costo_centavos") c[k] = plano[k];
      else {
        datos[k] = plano[k];
        hay = true;
      }
    });
    if (hay) c.datos = datos;
    return c;
  }
  function opVariantes(p) {
    var s = sesion(),
      antes = D().producto(p.id),
      ids = {};
    var lista = (p.variantes || []).filter(function (v) {
      ids[v.id] = true;
      return true;
    });
    // presentaciones que ya existían en Routero y ya no están: se borran (routero_variante_borrar, con sus movimientos); una que ya
    // tiene ventas se desactiva, porque el historial la sigue referenciando
    // (a pack created here whose creation is still queued counts too: its delete waits for the creation and follows it)
    var quitadas =
      antes && antes !== p
        ? antes.variantes.filter(function (v) {
            return !ids[v.id] && UUID.test(v.id) && (v.remota || ultimaOp("variantes", v.id));
          })
        : [];
    var hayTrabajo =
      quitadas.length ||
      lista.some(function (v) {
        var pl = planoVariante(v, s.rol === "dueno");
        return (
          UUID.test(v.id) && (!(v.remota || ultimaOp("variantes", v.id)) || difCampos(pl, v.remoto, Object.keys(pl)))
        );
      });
    if (!hayTrabajo) return;
    if (!(LP.permisos ? LP.permisos.puede("catalogo:editar") : s.rol === "dueno"))
      return soloLocal("variante", LP.t("sy.9"));
    var depProducto = idOp(ultimaOp("productos", p.id));
    quitadas.forEach(function (v) {
      var prev = ultimaOp("variantes", v.id);
      if (D().varianteConVentas(v.id))
        crearOp("variante.guardar", "variantes", v.id, prev ? null : v.version || 0, { id: v.id, activo: false }, [
          idOp(prev),
        ]);
      else crearOp("variante.borrar", "variantes", v.id, 1, {}, [idOp(prev)]);
    });
    lista.forEach(function (v) {
      if (!UUID.test(v.id)) return soloLocal("variante");
      var plano = planoVariante(v, true),
        prev = ultimaOp("variantes", v.id);
      if (!v.remota && !prev) {
        // alta: depende de que exista el producto
        crearOp("variante.guardar", "variantes", v.id, 0, cambiosVariante(plano, v.id, p.id), [depProducto]);
        v.remoto = plano;
        return;
      }
      var dif = difCampos(plano, v.remoto, Object.keys(plano));
      if (!dif) return;
      crearOp("variante.guardar", "variantes", v.id, prev ? null : v.version || 0, cambiosVariante(dif, v.id, null), [
        idOp(prev),
      ]);
      v.remoto = Object.assign({}, v.remoto || {}, dif);
    });
  }

  /* ---- company settings: time zone, currency, driver assignment and every value of the Settings screens ---- */
  function entRango(n, min, max, def) {
    n = Math.round(Number(n));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  }
  function numRango(n, min, max) {
    n = Number(n);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  }
  function listaTextos(v, max) {
    var r = [];
    (Array.isArray(v) ? v : []).forEach(function (t) {
      if (typeof t === "string" && r.length < max) r.push(txtRec(t, 120));
    });
    return r;
  }
  function parImpresion(o, min, max, def) {
    o = o && typeof o === "object" ? o : {};
    return { 3: entRango(o[3], min[0], max[0], def[0]), 4: entRango(o[4], min[1], max[1], def[1]) };
  }
  /** Local config (camelCase) → the wire keys of the contract that exist in it. Nested groups are always whole. */
  function configAWire(c) {
    var w = {};
    if (c.empresa && typeof c.empresa === "object") {
      var e = c.empresa;
      w.empresa = {
        aviso_legal: txtRec(e.avisoLegal, 1000),
        linea_soda: txtRec(e.lineaSoda, 120),
        pie_1: txtRec(e.pie1, 300),
        pie_2: txtRec(e.pie2, 300),
        telefono: txtRec(e.telefono, 40),
        email: txtRec(e.email, 254),
      };
    }
    if (c.impresion && typeof c.impresion === "object") {
      var i = c.impresion,
        col = parImpresion(i.columnas, [20, 20], [80, 100], [42, 60]),
        pun = parImpresion(i.puntos, [120, 120], [832, 832], [576, 832]);
      // receipt printing defaults of the company; the printing method and paper are each person's preference (LP.prefs)
      w.recibo = {
        copias: entRango(i.copias, 1, 5, 1),
        corte: txtRec(i.corte, 20),
        mostrar_firma: i.mostrarFirma !== false,
        columnas: { 3: col[3], 4: col[4] },
        puntos: { 3: pun[3], 4: pun[4] },
      };
    }
    if (c.impuestos && typeof c.impuestos === "object") {
      var t = c.impuestos;
      w.impuestos = {
        iva_pct: numRango(t.ivaPct, 0, 30),
        iva_activo: t.ivaActivo === true,
        soda_centavos_oz: numRango(t.sodaCentavosOz, 0, 10),
        soda_activo: t.sodaActivo === true,
        soda_nombre: txtRec(t.sodaNombre, 60),
      };
    }
    if (typeof c.controlarInventario === "boolean") w.controlar_inventario = c.controlarInventario;
    if (Array.isArray(c.vendedores)) w.vendedores = listaTextos(c.vendedores, 200);
    if (Array.isArray(c.zonas)) w.zonas = listaTextos(c.zonas, 200);
    if (c.diasPorZona && typeof c.diasPorZona === "object") {
      w.dias_por_zona = {};
      Object.keys(c.diasPorZona)
        .slice(0, 200)
        .forEach(function (z) {
          w.dias_por_zona[z] = diasValidos(c.diasPorZona[z]);
        });
    }
    if (Array.isArray(c.diasReparto)) w.dias_reparto = diasValidos(c.diasReparto);
    if (typeof c.margenPorCaja === "number") w.margen_por_caja_centavos = entRango(c.margenPorCaja, 0, 100000000, 0);
    if (typeof c.pedidoMinimoCajas === "number") w.pedido_minimo_cajas = entRango(c.pedidoMinimoCajas, 0, 100000, 0);
    if (Array.isArray(c.tiposCliente)) w.tipos_cliente = listaTextos(c.tiposCliente, 200);
    if (Array.isArray(c.categorias)) w.categorias = listaTextos(c.categorias, 500);
    return w;
  }
  function opConfig(c) {
    var s = sesion(),
      emp = s.empresaId,
      v = (cola().versiones[emp] = cola().versiones[emp] || {});
    var campos = {};
    if (typeof c.zonaHoraria === "string" && c.zonaHoraria) campos.zona_horaria = c.zonaHoraria;
    if (typeof c.moneda === "string" && c.moneda) campos.moneda = c.moneda;
    if (c.asignacionChofer === "ruta_diaria" || c.asignacionChofer === "fijo_por_cliente")
      campos.asignacion_chofer = c.asignacionChofer;
    Object.assign(campos, configAWire(c));
    // The company's settings travel only after the first read of the company (the server's row is the base the diff is taken
    // against; before it, the sign-in path saves the brand locally and that must not overwrite the server) and only when this
    // person may edit them. Every company has its config row (crear_empresa), so the version is always known after that read.
    var leida = !!leidas[emp + "|" + s.usuarioId],
      puede = !LP.permisos || LP.permisos.puede("config:empresa");
    var dif = leida && puede ? difCampos(campos, v.configRemoto || {}, Object.keys(campos)) : null;
    if (dif) {
      var prev = ultimaOp("config", emp);
      crearOp("aplicar", "config", emp, prev ? null : v.config === undefined ? null : v.config, dif, [idOp(prev)]);
      v.configRemoto = Object.assign({}, v.configRemoto || {}, dif);
    }
    opBases(c); // primero las bases: un camión que las elige depende de su alta
    opCamiones(c);
  }

  /* ---- bases de la empresa: salida y estacionamiento (routero_base_guardar; config:empresa o camiones:editar). Sin borrado: se desactivan ---- */
  function camposBase(b) {
    return {
      nombre: String(b.nombre || ""),
      tipos: (b.tipos || []).slice(),
      direccion: String(b.direccion || ""),
      notas: String(b.notas || ""),
      lat: typeof b.lat === "number" ? b.lat : null,
      lng: typeof b.lng === "number" ? b.lng : null,
      activo: b.activo !== false,
      defecto_salida: !!b.defectoSalida,
      defecto_estacionamiento: !!b.defectoEstacionamiento,
    };
  }
  function basesConocidas() {
    var m = (cola().mapa[sesion().empresaId] = cola().mapa[sesion().empresaId] || {});
    return (m.bases = m.bases || {});
  }
  function puedeBases() {
    if (LP.permisos && LP.permisos.puede)
      return LP.permisos.puede("camiones:editar") || LP.permisos.puede("config:empresa");
    return sesion().rol === "dueno" || sesion().rol === "despacho";
  }
  function opBases(c) {
    var conocidas = basesConocidas(),
      lista = c.bases || [];
    if (!lista.length && !Object.keys(conocidas).length) return;
    if (!puedeBases()) return;
    lista.forEach(function (b) {
      // base de antes del inicio de sesión (id local): recibe su UUID y los camiones que la usan la siguen
      if (UUID.test(b.id)) return;
      var nuevo = uuid();
      (c.camiones || []).forEach(function (cam) {
        if (cam.baseSalidaId === b.id) cam.baseSalidaId = nuevo;
        if (cam.baseEstacionamientoId === b.id) cam.baseEstacionamientoId = nuevo;
      });
      b.id = nuevo;
    });
    var cambios = [];
    lista.forEach(function (b) {
      var campos = camposBase(b),
        nueva = !(b.id in conocidas) && !ultimaOp("bases", b.id);
      var dif = nueva ? campos : difCampos(campos, b.remoto, Object.keys(campos));
      if (dif) cambios.push({ b: b, campos: campos, dif: dif, nueva: nueva });
    });
    // las que sueltan una predeterminada van primero: el servidor la quita sola a la anterior cuando otra la toma
    var suelta = function (x) {
      return x.dif.defecto_salida === false || x.dif.defecto_estacionamiento === false ? 0 : 1;
    };
    cambios.sort(function (x, y) {
      return suelta(x) - suelta(y);
    });
    cambios.forEach(function (x) {
      var b = x.b,
        prev = ultimaOp("bases", b.id);
      if (x.nueva) {
        crearOp("base.guardar", "bases", b.id, 0, Object.assign({ id: b.id }, x.campos), []);
        b.remoto = x.campos;
        conocidas[b.id] = 0;
        return;
      }
      crearOp("base.guardar", "bases", b.id, prev ? null : conocidas[b.id] || 0, Object.assign({ id: b.id }, x.dif), [
        idOp(prev),
      ]);
      b.remoto = Object.assign({}, b.remoto || {}, x.dif);
    });
  }

  /* ---- camiones: nombre, capacidad, chofer asignado y baja (routero_camion_guardar; dueño y despacho) ---- */
  function camposCamion(cam) {
    var r = {
      nombre: String(cam.nombre || ""),
      capacidad: entero(cam.capacidad),
      chofer_id: UUID.test(cam.choferId || "") ? cam.choferId : null,
      activo: true,
    };
    // bases de salida y estacionamiento (null = la predeterminada de la empresa). Solo viajan si hay una elegida o si había una y se quitó
    [
      ["base_salida_id", "baseSalidaId"],
      ["base_estacionamiento_id", "baseEstacionamientoId"],
    ].forEach(function (k) {
      var v = UUID.test(cam[k[1]] || "") ? cam[k[1]] : null;
      if (v || (cam.remoto && cam.remoto[k[0]])) r[k[0]] = v;
    });
    return r;
  }
  /** Versiones de camiones conocidas por el servidor (para dar de baja uno que ya no está en la lista local). */
  function camionesConocidos() {
    var m = (cola().mapa[sesion().empresaId] = cola().mapa[sesion().empresaId] || {});
    return (m.camiones = m.camiones || {});
  }
  function opCamiones(c) {
    var s = sesion(),
      conocidos = camionesConocidos(),
      lista = c.camiones || [];
    if (!lista.length && !Object.keys(conocidos).length) return;
    if (s.rol !== "dueno" && s.rol !== "despacho") return;
    var cambiaChofer = {};
    lista.forEach(function (cam) {
      if (!UUID.test(cam.id)) return; // camión de antes: se activa desde Configuración → Camiones
      var campos = camposCamion(cam),
        prev = ultimaOp("camiones", cam.id);
      var deBases = [campos.base_salida_id, campos.base_estacionamiento_id].map(function (b) {
        return b ? idOp(ultimaOp("bases", b)) : null;
      });
      if (!(cam.id in conocidos) && !prev) {
        crearOp("camion.guardar", "camiones", cam.id, 0, Object.assign({ id: cam.id }, campos), deBases);
        cam.remoto = campos;
        conocidos[cam.id] = 0;
        return;
      }
      var dif = difCampos(campos, cam.remoto, Object.keys(campos));
      if (!dif) return;
      crearOp(
        "camion.guardar",
        "camiones",
        cam.id,
        prev ? null : conocidos[cam.id] || 0,
        Object.assign({ id: cam.id }, dif),
        [idOp(prev)].concat(deBases)
      );
      if ("chofer_id" in dif) cambiaChofer[cam.id] = cam;
      cam.remoto = Object.assign({}, cam.remoto || {}, dif);
    });
    Object.keys(conocidos).forEach(function (id) {
      // quitados de la lista: se desactivan en Routero
      if (
        lista.some(function (x) {
          return x.id === id;
        })
      )
        return;
      var prev = ultimaOp("camiones", id);
      crearOp("camion.guardar", "camiones", id, prev ? null : conocidos[id] || 0, { id: id, activo: false }, [
        idOp(prev),
      ]);
      delete conocidos[id];
    });
    // las rutas de hoy en adelante de un camión cuyo chofer cambió pasan al chofer nuevo (el servidor reasigna ruta por ruta)
    var hoy = LP.util && LP.util.hoy ? LP.util.hoy() : ahora().slice(0, 10),
      ids = rutasEmpresa();
    Object.keys(ids).forEach(function (clave) {
      var partes = clave.split("|"),
        cam = cambiaChofer[partes[1]];
      if (cam && partes[0] >= hoy) opRuta(partes[0], cam.id, cam);
    });
  }

  /** Choferes activos de la empresa para elegir el del camión. Sin conexión: la última lista conocida. */
  async function choferes() {
    var c = ctx(),
      m = cola() && sesion() ? (cola().mapa[sesion().empresaId] = cola().mapa[sesion().empresaId] || {}) : null;
    if (!c) return m && m.choferes ? m.choferes : [];
    try {
      var l = await rpc(c, "routero_choferes", { p_empresa: c.empresaId });
      if (Array.isArray(l)) {
        m.choferes = l;
        await D().guardarAhora();
      }
    } catch (e) {
      /* sin conexión: queda la última lista */
    }
    return m.choferes || [];
  }

  /* ---- inventario: entradas, ajustes y devoluciones (routero_inventario_registrar; dueño y despacho) ---- */
  /** movs = movimientos locales ya creados (con UUID). Todo o nada: si alguna presentación no existe en Routero queda solo local. */
  function opInventario(tipo, movs, nota, conteos) {
    var s = sesion(),
      lineas = [],
      dep = [];
    if (s.rol !== "dueno" && s.rol !== "despacho") return soloLocal("inventario");
    for (var i = 0; i < movs.length; i++) {
      var m = movs[i],
        u = entero(m.cajas);
      if (!UUID.test(m.id) || !varianteRemota(m.varianteId)) return soloLocal("inventario");
      if (!u) continue; // un ajuste sin diferencia no mueve nada
      var l = { id: m.id, variante_id: m.varianteId, unidades: u };
      if (conteos && conteos[m.id] !== undefined) l.conteo = entero(conteos[m.id]);
      lineas.push(l);
      dep.push(idOp(ultimaOp("variantes", m.varianteId)));
    }
    if (!lineas.length) return;
    var cambios = { tipo: tipo, lineas: lineas };
    if (nota) cambios.nota = recortar(nota, 300);
    crearOp("inventario.registrar", "movimientos", lineas[0].id, 0, cambios, dep);
  }

  /* ---- ventas, cobros y anulaciones ---- */
  /** ¿La variante existe en Routero o su alta va en la cola (la venta o el inventario esperan a esa alta)? */
  function varianteRemota(id) {
    var x = D().variante(id);
    return !!(x && UUID.test(id) && (x.variante.remota || ultimaOp("variantes", id)));
  }
  function recortar(t, n) {
    t = String(t || "");
    return t.length > n ? t.slice(0, n) : t;
  }

  /** Venta confirmada en el POS → routero_venta_confirmar (cabecera + líneas + inventario + cobro inicial). */
  function opVenta(v, pago) {
    var AVISO = LP.t("sy.a");
    if (v.tipo !== "venta") return soloLocal("cotizacion");
    if (!UUID.test(v.id)) return soloLocal("venta", AVISO);
    var cliente = D().cliente(v.clienteId),
      cr = clienteRemoto(cliente);
    if (!cr) return soloLocal("venta", AVISO);
    var lineas = [],
      depVar = [];
    for (var i = 0; i < v.lineas.length; i++) {
      var l = v.lineas[i],
        cant = entero(l.cajas),
        precio = entero(l.precio);
      if (!UUID.test(l.id || "") || !varianteRemota(l.varianteId) || cant < 1 || precio < 0)
        return soloLocal("venta", AVISO);
      depVar.push(idOp(ultimaOp("variantes", l.varianteId))); // una presentación nueva espera a que exista en Routero
      lineas.push({
        id: l.id,
        variante_id: l.varianteId,
        cantidad: cant,
        precio_centavos: precio,
        datos: {
          productoId: l.productoId,
          descripcion: recortar(l.descripcion, 300),
          unidades: l.unidades || null,
          oz: l.oz || null,
          aplicaSodaTax: !!l.aplicaSodaTax,
          especial: !!l.especial,
          sku: recortar(l.sku, 60),
        },
      });
    }
    var cambios = {
      id: v.id,
      cliente_id: cr.id,
      lineas: lineas,
      descuento_centavos: entero(v.descuento),
      cargos_centavos: entero(v.otrosCargos) + entero(v.iva) + entero(v.sodaTax),
      datos: {
        fecha: v.fecha,
        cliente: v.cliente,
        vendedor: v.vendedor,
        iva: entero(v.iva),
        sodaTax: entero(v.sodaTax),
        otrosCargos: entero(v.otrosCargos),
        descuentoModo: v.descuentoModo,
        descuentoValor: v.descuentoValor || 0,
        notas: recortar(v.notas, 2000),
      },
    };
    if (pago && pago.monto > 0) {
      cambios.pago = {
        id: pago.id,
        monto_centavos: entero(pago.monto),
        datos: {
          metodo: pago.metodo,
          referencia: recortar(pago.referencia, 200),
          vendedor: pago.vendedor,
          fecha: pago.fecha,
          recibido: pago.recibido || null,
          cambio: pago.cambio || null,
        },
      };
      pago.enRoutero = true;
    }
    // La parada va DENTRO de la venta (no hace falta ruta:editar: el vendedor también asigna su camión): el servidor busca la ruta
    // de ese camión y día (o la crea) y agrega la parada al final. Sin camión o chofer de Routero, la entrega queda local.
    var cam = v.entrega && v.entrega.camionId ? camion(v.entrega.camionId) : null;
    if (cam && UUID.test(cam.id) && UUID.test(cam.choferId || "")) {
      var ids = rutasEmpresa(),
        clave = claveRuta(v.entrega.fecha, cam.id);
      var rutaId = (ids[clave] = ids[clave] || uuid());
      var pid = (v.entrega.paradaId = uuid());
      cambios.asignar = {
        ruta_id: rutaId,
        camion_id: cam.id,
        chofer_id: cam.choferId,
        fecha: v.entrega.fecha,
        parada_id: pid,
      };
    }
    crearOp("venta.confirmar", "ventas", v.id, 0, cambios, [cr.dep].concat(depVar));
    v.enRoutero = true;
  }

  /** Cobro de saldo → una operación routero_abono_registrar por cada ticket al que se aplica. */
  function opAbonos(p) {
    var usadas = 0;
    p.aplicaciones.forEach(function (a, i) {
      var v = D().venta(a.ventaId);
      if (!v || !v.enRoutero || !UUID.test(p.id)) return;
      var pagoId = (a.pagoId = i === 0 ? p.id : uuid());
      var prev = ultimaOp("ventas", v.id, "venta.confirmar");
      crearOp(
        "abono.registrar",
        "pagos",
        pagoId,
        0,
        {
          id: pagoId,
          venta_id: v.id,
          monto_centavos: entero(a.monto),
          datos: {
            metodo: p.metodo,
            referencia: recortar(p.referencia, 200),
            nota: recortar(p.nota, 300),
            vendedor: p.vendedor,
            fecha: p.fecha,
            cobro_id: p.id,
          },
        },
        [idOp(prev)]
      );
      usadas++;
    });
    var aplicado = p.aplicaciones.reduce(function (t, a) {
      return t + (a.pagoId ? entero(a.monto) : 0);
    }, 0);
    if (usadas) p.enRoutero = true;
    if (!usadas || aplicado < entero(p.monto)) soloLocal("cobro"); // lo que queda a favor del cliente no tiene operación en el servidor
  }

  function opAnular(v, motivo) {
    var m = String(motivo || "").trim();
    if (m.length < 5) throw new Error(LP.t("sy.b"));
    // la anulación espera a la venta y a sus cobros que todavía no se hayan enviado
    var dep = [idOp(ultimaOp("ventas", v.id, "venta.confirmar"))];
    cola().ops.forEach(function (o) {
      if (o.accion === "abono.registrar" && o.cambios.venta_id === v.id) dep.push(o.op_id);
    });
    crearOp("venta.anular", "ventas", v.id, 0, { motivo: recortar(m, 500) }, dep);
  }

  /* ---- rutas y paradas ---- */
  var ESTADO_PARADA = {
    pendiente: "pendiente",
    en_camino: "en_camino",
    entregado: "entregada",
    no_entregado: "incidencia",
  };
  function claveRuta(fecha, camionId) {
    return fecha + "|" + camionId;
  }
  function rutasEmpresa() {
    var e = sesion().empresaId;
    return (cola().rutaIds[e] = cola().rutaIds[e] || {});
  }
  function camion(id) {
    var l = D().config().camiones || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  /** La lista ordenada de paradas de (fecha, camión) → routero_ruta_guardar. Sin camión/chofer de Routero queda local. */
  function opRuta(fecha, camionId, camObj, despuesDe) {
    if (LP.permisos && LP.permisos.puede && !LP.permisos.puede("ruta:editar")) return; // armar rutas es de quien tiene ruta:editar; el servidor lo rechazaría
    var cam = camionId ? camObj || camion(camionId) : null;
    if (!cam || !UUID.test(cam.id) || !UUID.test(cam.choferId || "")) return; // sin camión o chofer de Routero: la ruta queda local
    var ids = rutasEmpresa(),
      clave = claveRuta(fecha, camionId),
      conocida = !!ids[clave];
    var rutaId = (ids[clave] = ids[clave] || uuid());
    var paradas = [],
      dep = (despuesDe || []).slice();
    D()
      .paradas(fecha, camionId)
      .forEach(function (v) {
        if (!v.enRoutero || !v.entrega) return;
        var pid = v.entrega.paradaId,
          reg = pid && cola().paradas[pid];
        if (!pid || (reg && reg.rutaId !== rutaId)) pid = v.entrega.paradaId = uuid(); // una parada pertenece a una sola ruta
        paradas.push({ id: pid, venta_id: v.id });
        dep.push(idOp(ultimaOp("ventas", v.id, "venta.confirmar")));
      });
    var reg0 = cola().rutas[rutaId];
    var cambios = { id: rutaId, camion_id: cam.id, chofer_id: cam.choferId, fecha: fecha, paradas: paradas };
    var prev = ultimaOp("rutas", rutaId);
    if (prev && prev.estado === "pendiente" && !prev.intentos) {
      // aún no salió del dispositivo: se junta con la anterior
      prev.cambios = cambios;
      dep.concat(prev.depende_de).forEach(function (d) {
        if (d && prev.depende_de.indexOf(d) < 0) prev.depende_de.push(d);
      });
      return;
    }
    dep.push(idOp(prev));
    // una ruta que ya se conocía pero cuya versión aún no llegó (la creó una venta con asignación) espera la lectura
    crearOp("ruta.guardar", "rutas", rutaId, prev ? null : reg0 ? reg0.version : conocida ? null : 0, cambios, dep);
  }
  /** Cambio de una entrega: la ruta (si cambió de día/camión/orden) y el estado de la parada. */
  function opEntrega(v, antes, cambios) {
    if (!v.enRoutero || !v.entrega) return;
    var e = v.entrega;
    if (e.fecha !== antes.fecha || e.camionId !== antes.camionId || cambios.orden !== undefined) {
      // primero se SACA de la ruta vieja y después se mete en la nueva (una venta está en una sola parada pendiente)
      var salio = null;
      if (antes.camionId && (e.fecha !== antes.fecha || e.camionId !== antes.camionId)) {
        opRuta(antes.fecha, antes.camionId);
        salio = ultimaOp("rutas", rutasEmpresa()[claveRuta(antes.fecha, antes.camionId)]);
      }
      opRuta(e.fecha, e.camionId, null, salio ? [salio.op_id] : []);
    }
    if (cambios.estado !== undefined && e.paradaId) {
      var estado = ESTADO_PARADA[cambios.estado];
      if (!estado) return;
      var pid = e.paradaId,
        prev = ultimaOp("paradas", pid),
        rutaOp = null;
      cola().ops.forEach(function (o) {
        if (
          o.accion === "ruta.guardar" &&
          o.cambios.paradas.some(function (p) {
            return p.id === pid;
          })
        )
          rutaOp = o;
      });
      var datos = { estado: estado };
      if (estado === "entregada" && cambios.recibidoPor !== undefined) {
        datos.recibido_por = cambios.recibidoPor;
        datos.entregado_en = e.entregadoEn;
        if (cambios.firma !== undefined) {
          datos.firma = cambios.firma;
          datos.firma_nombre = cambios.firma ? cambios.firmaNombre || cambios.recibidoPor : "";
        }
      }
      crearOp("aplicar", "paradas", pid, null, datos, [idOp(prev), idOp(rutaOp)]);
    }
  }

  /* ------------------------------------------------------------------
     Envío
     ------------------------------------------------------------------ */
  var ACCIONES = {
    aplicar: function (op) {
      return [
        "routero_aplicar",
        {
          p_empresa: op.empresa_id,
          p_op: op.op_id,
          p_entidad: op.entidad,
          p_id: op.id,
          p_version: op.version_base,
          p_cambios: op.cambios,
        },
      ];
    },
    "venta.confirmar": function (op) {
      return ["routero_venta_confirmar", { p_empresa: op.empresa_id, p_op: op.op_id, p_venta: op.cambios }];
    },
    "abono.registrar": function (op) {
      return ["routero_abono_registrar", { p_empresa: op.empresa_id, p_op: op.op_id, p_abono: op.cambios }];
    },
    "venta.anular": function (op) {
      return [
        "routero_venta_anular",
        { p_empresa: op.empresa_id, p_op: op.op_id, p_venta: op.id, p_motivo: op.cambios.motivo },
      ];
    },
    "ruta.guardar": function (op) {
      return [
        "routero_ruta_guardar",
        { p_empresa: op.empresa_id, p_op: op.op_id, p_version: op.version_base, p_ruta: op.cambios },
      ];
    },
    "variante.guardar": function (op) {
      return [
        "routero_variante_guardar",
        { p_empresa: op.empresa_id, p_op: op.op_id, p_version: op.version_base, p_variante: op.cambios },
      ];
    },
    "producto.borrar": function (op) {
      return ["routero_producto_borrar", { p_empresa: op.empresa_id, p_op: op.op_id, p_producto: op.id }];
    },
    "variante.borrar": function (op) {
      return ["routero_variante_borrar", { p_empresa: op.empresa_id, p_op: op.op_id, p_variante: op.id }];
    },
    "base.guardar": function (op) {
      return [
        "routero_base_guardar",
        { p_empresa: op.empresa_id, p_op: op.op_id, p_version: op.version_base, p_base: op.cambios },
      ];
    },
    "camion.guardar": function (op) {
      return [
        "routero_camion_guardar",
        { p_empresa: op.empresa_id, p_op: op.op_id, p_version: op.version_base, p_camion: op.cambios },
      ];
    },
    "inventario.registrar": function (op) {
      return ["routero_inventario_registrar", { p_empresa: op.empresa_id, p_op: op.op_id, p_mov: op.cambios }];
    },
  };

  async function rpc(c, nombre, args) {
    var r = await c.sb.rpc(nombre, args).abortSignal(AbortSignal.timeout(TIEMPO));
    if (r && r.error) {
      var e = new Error(r.error.message || LP.t("sy.c"));
      e.code = r.error.code || "";
      e.status = r.status || 0;
      throw e;
    }
    return r ? r.data : null;
  }
  /** Rechazo definitivo del servidor (regla de negocio, permisos, forma): no se reintenta. */
  function esRechazo(e) {
    return /^(22|23)\d{3}$/.test(e.code) || e.code === "42501" || e.code === "P0001";
  }
  function esRed(e) {
    return !e.code || e.status >= 500 || LP.util.esSobrecarga(e);
  }
  function pedirSesion() {
    if (LP.login && LP.login.reautenticar) LP.login.reautenticar();
    var e = new Error(LP.t("sy.d"));
    e.code = "AUTH_REQUIRED";
    return e;
  }
  async function verificarSesion(c) {
    // Clientes simulados antiguos no tienen Auth; el cliente de producción siempre lo incluye.
    if (!c.sb.auth || !c.sb.auth.getSession) return;
    var r = await c.sb.auth.getSession(),
      s = r.data && r.data.session;
    if (r.error) {
      if (r.error.status >= 400 && r.error.status < 500 && r.error.status !== 429) throw pedirSesion();
      throw r.error;
    }
    if (!s || !s.user || s.user.id !== c.usuarioId) throw pedirSesion();
    var actual = ctx();
    if (!actual || actual.empresaId !== c.empresaId || actual.usuarioId !== c.usuarioId) throw pedirSesion();
  }

  function bloqueada(op) {
    var c = cola();
    return op.depende_de.some(function (d) {
      return c.ops.some(function (o) {
        return o.op_id === d;
      });
    });
  }
  /** Versión vigente de la entidad (para operaciones que dependían de otra anterior). undefined si aún no se conoce. */
  function versionActual(op) {
    var c = cola(),
      emp = op.empresa_id;
    if (op.entidad === "clientes") {
      var cl = D().cliente(clienteLocal(op.id));
      return cl && cl.version;
    }
    if (op.entidad === "productos") {
      var p = D().producto(op.id);
      return p && p.version;
    }
    if (op.entidad === "config") {
      return (c.versiones[emp] || {}).config;
    }
    if (op.entidad === "paradas") {
      return (c.paradas[op.id] || {}).version;
    }
    if (op.entidad === "rutas") {
      return (c.rutas[op.id] || {}).version;
    }
    if (op.entidad === "variantes") {
      var x = D().variante(op.id);
      return x && x.variante.version;
    }
    if (op.entidad === "bases") {
      var kb = ((c.mapa[emp] || {}).bases || {})[op.id];
      return typeof kb === "number" && kb > 0 ? kb : undefined;
    }
    if (op.entidad === "camiones") {
      var k = ((c.mapa[emp] || {}).camiones || {})[op.id];
      return typeof k === "number" && k > 0 ? k : undefined;
    }
    return undefined;
  }

  /** Operaciones de cliente/producto que llevan valores de campos personalizados: el servidor las valida contra las definiciones de la empresa. */
  function llevaCampos(op) {
    return (
      op.accion === "aplicar" &&
      (op.entidad === "clientes" || op.entidad === "productos") &&
      !!op.cambios &&
      op.cambios.campos !== undefined
    );
  }
  var MAX_REINTENTOS_CAMPOS = 3;
  /** Rechazada por la validación de campos personalizados (migración 000700: 22023 "custom-field"), con reintentos disponibles. */
  function rechazoDeCampos(op) {
    return (
      op.estado === "rechazada" &&
      llevaCampos(op) &&
      /custom-field/i.test(op.error || "") &&
      (op.reintentosCampos || 0) < MAX_REINTENTOS_CAMPOS
    );
  }
  /**
   * Las definiciones de la empresa cambiaron (se subió la personalización de este dispositivo o llegó la de otro): las operaciones
   * rechazadas por campos personalizados se reintentan, con un op_id nuevo y hasta MAX_REINTENTOS_CAMPOS veces cada una.
   */
  async function definicionesCambiaron() {
    var s = sesion(),
      c = cola();
    if (!s || !c) return 0;
    var n = 0;
    c.ops.forEach(function (op) {
      if (op.empresa_id !== s.empresaId || op.usuario_id !== s.usuarioId || !rechazoDeCampos(op)) return;
      var viejo = op.op_id,
        nuevo = uuid();
      op.op_id = nuevo;
      op.estado = "pendiente";
      op.intentos = 0;
      op.reintentosCampos = (op.reintentosCampos || 0) + 1;
      delete op.respuesta;
      delete op.error;
      c.ops.forEach(function (o) {
        o.depende_de = o.depende_de.map(function (d) {
          return d === viejo ? nuevo : d;
        });
      });
      n++;
    });
    if (!n) return 0;
    mostrar();
    sincronizar();
    return n;
  }

  async function enviar(c) {
    if (LP.suscripciones && LP.suscripciones.soloLectura()) return 0;
    var vistas = {},
      esperan = 0,
      persLista = null;
    while (true) {
      var op = cola().ops.filter(function (o) {
        return (
          !vistas[o.op_id] &&
          o.estado === "pendiente" &&
          o.empresa_id === c.empresaId &&
          o.usuario_id === c.usuarioId &&
          !bloqueada(o)
        );
      })[0];
      if (!op) break;
      vistas[op.op_id] = true;
      if (llevaCampos(op) && LP.login && LP.login.personalizacionLista) {
        // los valores van después de las definiciones: si este dispositivo tiene una personalización sin subir, primero se sube; si falla, se espera
        if (persLista === null) persLista = !!(await LP.login.personalizacionLista());
        if (!persLista) continue;
      }
      if (op.version_base === null) {
        var vb = versionActual(op);
        if (vb === undefined || vb === null) {
          esperan++;
          continue;
        } // el servidor aún no devolvió esa fila: se reintenta tras leer
        op.version_base = vb;
      }
      var pet, r;
      op.intentos++;
      try {
        await verificarSesion(c);
        if (LP.fotosStorage) await LP.fotosStorage.prepararOperacion(c, op);
        var actual = ctx();
        if (!actual || actual.empresaId !== c.empresaId || actual.usuarioId !== c.usuarioId)
          throw new Error(LP.t("sy.f"));
        pet = ACCIONES[op.accion](op);
        r = await rpc(c, pet[0], pet[1]);
      } catch (e) {
        var nuevoError = op.error !== e.message; // the same failure on a retry of this operation is not announced again
        if (e.code === "P0402") {
          op.error = e.message;
          if (nuevoError && LP.ui) LP.ui.avisoServidor(e);
          if (LP.suscripciones) await LP.suscripciones.actualizar();
          ultimoError = e.message;
          break;
        }
        if (e.code === "AUTH_REQUIRED" || e.status === 401 || /^PGRST30[12]$/.test(e.code)) throw pedirSesion();
        if (e.code === "42501") await verificarSesion(c);
        if (esRechazo(e)) {
          op.estado = "rechazada";
          op.error = e.message;
          revertir(op);
          await revertirRechazo(op);
          if (LP.ui) LP.ui.avisoServidor(e);
          continue;
        }
        op.error = e.message;
        if (esRed(e)) {
          sinRed = true;
          throw e;
        } // sin conexión: se corta y se reintenta con el mismo op_id
        ultimoError = e.message;
        if (nuevoError && LP.ui) LP.ui.avisoServidor(e);
        continue;
      }
      sinRed = false;
      ultimoError = "";
      await aplicarRespuesta(op, r);
    }
    return esperan;
  }

  function quitarOp(op) {
    var c = cola();
    c.ops.splice(c.ops.indexOf(op), 1);
  }

  async function aplicarRespuesta(op, r) {
    if (!r || typeof r !== "object") {
      op.estado = "rechazada";
      op.error = LP.t("sync.8");
      return;
    }
    if (
      r.estado === "conflicto_o_inaccesible" &&
      op.accion === "aplicar" &&
      op.entidad === "clientes" &&
      op.version_base === 0 &&
      op.id === idPublico(op.empresa_id)
    ) {
      quitarOp(op); // another device already created this company's "General public": the next read brings it
      return;
    }
    if (r.estado === "conflicto" || r.estado === "conflicto_o_inaccesible") {
      op.estado = "conflicto";
      op.respuesta = r;
      revertir(op);
      avisoUsuario(LP.t("sy.h"));
      return;
    }
    if (r.estado !== "aplicada") {
      op.estado = "rechazada";
      op.error = LP.t("sy.i") + " " + r.estado;
      await revertirRechazo(op);
      return;
    }
    var tocadas = {};
    var f = RESPUESTAS[op.accion];
    if (f) f(op, r, tocadas);
    quitarOp(op);
    D().remotoAplicado(Object.keys(tocadas));
  }

  /**
   * Lo que el servidor NO aceptó se deshace en este dispositivo: así nunca queda una venta "anulada" aquí y viva en Routero
   * (con el inventario devuelto de más).
   */
  var REVERTIR = {
    "venta.anular": function (op) {
      var v = D().venta(op.id),
        t = v ? v.ticket : "";
      if (D().revertirAnulacion && D().revertirAnulacion(op.id)) avisoUsuario(LP.t("sy.j") + t + LP.t("sy.k"));
    },
  };
  function revertir(op) {
    if (REVERTIR[op.accion]) REVERTIR[op.accion](op);
  }

  /**
   * The server DEFINITIVELY refused (not a network error) an operation that is not a sale: the device goes back to the server's state
   * instead of keeping the change until someone discards the rejection.
   *  - inventario.registrar: its movements only exist here, so they are taken out and the stock they moved is given back.
   *  - the rest (aplicar: customers, products, settings, stops; variante/base/camion/ruta.guardar): the affected rows (entity + id of the
   *    operation) are queued in cola().releer and read again with routero_filas at the start of the next read (only those rows, the
   *    queue is kept) and the rejected operation stops holding them back (pendientesDe), so the server's row replaces the local change.
   *    A product brings its variants and a route its stops (the server returns the children of the root). Creations (version 0) have no
   *    server row to come back.
   * Sales keep their own paths (venta.anular above; a refused sale or payment is reviewed in the panel).
   */
  var RELEER = {
    aplicar: true,
    "variante.guardar": true,
    "producto.borrar": true, // refused (it has sales on the server): the row comes back from the server
    "variante.borrar": true,
    "base.guardar": true,
    "camion.guardar": true,
    "ruta.guardar": true,
  };
  async function revertirRechazo(op) {
    var T = {};
    if (RELEER[op.accion]) {
      if (op.version_base === 0) return;
      var c = cola(),
        clave = op.empresa_id + "|" + op.usuario_id;
      op.releer = true;
      var lista = ((c.releer = c.releer || {})[clave] = c.releer[clave] || []);
      if (
        !lista.some(function (x) {
          return x[0] === op.entidad && x[1] === op.id;
        })
      )
        lista.push([op.entidad, op.id]);
    } else if (op.accion === "inventario.registrar") {
      ((op.cambios || {}).lineas || []).forEach(function (l) {
        var lista = D().movimientos(),
          i = lista.findIndex(function (m) {
            return m.id === l.id && !m.remoto;
          });
        if (i < 0) return;
        var x = D().variante(l.variante_id || lista[i].varianteId);
        if (x) x.variante.existencias = (x.variante.existencias || 0) - lista[i].cajas;
        lista.splice(i, 1);
        T.movimientos = true;
        T.productos = true;
      });
      if (T.movimientos) avisoUsuario(LP.t("sy.j2"));
    } else return;
    D().remotoAplicado(Object.keys(T));
  }

  function reciboTexto(r) {
    return r && r.recibo_texto ? r.recibo_texto : null;
  }
  /** El servidor renumeró el ticket: se corrige en la venta, sus cobros y la factura. */
  function ponerTicket(v, ticket, T) {
    var viejo = v.ticket;
    v.ticket = ticket;
    v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + ticket;
    delete v.ticketProvisional;
    D()
      .pagos()
      .forEach(function (p) {
        p.aplicaciones.forEach(function (a) {
          if (a.ventaId === v.id) a.ticket = ticket;
        });
        if (
          viejo !== ticket &&
          p.nota === "Pago con ticket #" + viejo &&
          p.aplicaciones.some(function (a) {
            return a.ventaId === v.id;
          })
        )
          p.nota = "Pago con ticket #" + ticket;
      });
    T.pagos = true;
  }
  function pagoDeId(id) {
    var l = D().pagos();
    for (var i = 0; i < l.length; i++)
      if (
        l[i].id === id ||
        l[i].aplicaciones.some(function (a) {
          return a.pagoId === id;
        })
      )
        return l[i];
    return null;
  }
  var RESPUESTAS = {
    "venta.confirmar": function (op, r, T) {
      var v = D().venta(op.id);
      T.ventas = true;
      if (v) {
        v.version = r.version;
        ponerTicket(v, r.ticket, T);
        if (typeof r.total_centavos === "number" && r.total_centavos !== v.total)
          avisar(
            "venta",
            v.id,
            LP.t("sy.l") + v.ticket + " " + LP.t("sy.m") + r.total_centavos + " " + LP.t("sy.n") + v.total + ")."
          );
      }
      if (v) {
        v.bajoLista = !!r.bajo_lista;
        v.precioEspecialAplicado = !!r.precio_especial_aplicado;
        v.cambioManualPrecio = !!r.cambio_manual_precio;
        v.precioSinLista = !!r.precio_sin_lista; // lo que registró el servidor manda sobre la alerta local
        (r.precios_lineas || []).forEach(function (a) {
          var l = v.lineas.find(function (x) {
            return x.id === a.id;
          });
          if (l) {
            l.origenPrecio = a.origen;
            l.especial = a.origen === "especial";
            l.precioLista = a.lista;
          }
        });
      }
      if (r.ruta_id && op.cambios.asignar) {
        // la parada ya existe en Routero (la ruta puede ser otra de la que se pidió: la de ese camión y día)
        var a = op.cambios.asignar,
          c = cola();
        rutasEmpresa()[claveRuta(a.fecha, a.camion_id)] = r.ruta_id;
        c.paradas[a.parada_id] = c.paradas[a.parada_id] || {
          rutaId: r.ruta_id,
          ventaId: op.id,
          orden: 0,
          estado: "pendiente",
          version: 1,
        };
        if (v && v.entrega) v.entrega.paradaId = a.parada_id;
      }
      if (r.pago && r.pago.id) {
        var p = pagoDeId(r.pago.id);
        if (p) {
          p.recibo = reciboTexto(r.pago);
          delete p.reciboProvisional;
          T.pagos = true;
        }
      }
    },
    "abono.registrar": function (op, r, T) {
      var p = pagoDeId(op.id),
        v = D().venta(r.venta_id);
      if (v) {
        v.version = r.version;
        T.ventas = true;
      }
      if (p) {
        p.aplicaciones.forEach(function (a) {
          if (a.pagoId === op.id) a.recibo = reciboTexto(r);
        });
        if (
          p.aplicaciones.length &&
          p.aplicaciones.every(function (a) {
            return !a.pagoId || a.recibo;
          })
        )
          delete p.reciboProvisional;
        if (p.aplicaciones[0] && p.aplicaciones[0].pagoId === op.id) p.recibo = reciboTexto(r);
        T.pagos = true;
      }
    },
    "venta.anular": function (op, r, T) {
      var v = D().venta(op.id);
      if (v) {
        v.version = r.version;
        delete v.previaAnulacion;
        T.ventas = true;
      }
    },
    "ruta.guardar": function (op, r) {
      var c = cola(),
        reg = (c.rutas[op.id] = c.rutas[op.id] || {});
      reg.version = r.version;
      reg.camionId = op.cambios.camion_id;
      reg.choferId = op.cambios.chofer_id;
      reg.fecha = op.cambios.fecha;
    },
    "variante.guardar": function (op, r, T) {
      var x = D().variante(op.id);
      if (x) {
        x.variante.remota = true;
        x.variante.version = r.version;
        T.productos = true;
      }
    },
    "base.guardar": function (op, r, T) {
      basesConocidas()[op.id] = r.version;
      var b = (D().config().bases || []).filter(function (x) {
        return x.id === op.id;
      })[0];
      if (b) {
        b.version = r.version;
        T.config = true;
      }
    },
    "camion.guardar": function (op, r, T) {
      var conocidos = camionesConocidos();
      if (op.cambios.activo === false) delete conocidos[op.id];
      else conocidos[op.id] = r.version;
      var cam = camion(op.id);
      if (cam) {
        cam.version = r.version;
        T.config = true;
      }
    },
    "inventario.registrar": function () {
      /* los movimientos locales ya tienen el UUID del servidor: la lectura no los cuenta dos veces */
    },
    aplicar: function (op, r, T) {
      var c = cola(),
        emp = op.empresa_id;
      if (op.entidad === "clientes") {
        var cl = D().cliente(clienteLocal(op.id));
        if (cl) {
          cl.version = r.version;
          T.clientes = true;
        }
      } else if (op.entidad === "productos") {
        var p = D().producto(op.id);
        if (p) {
          p.version = r.version;
          T.productos = true;
        }
      } else if (op.entidad === "config") {
        (c.versiones[emp] = c.versiones[emp] || {}).config = r.version;
      } else if (op.entidad === "paradas") {
        var reg = c.paradas[op.id];
        if (reg) reg.version = r.version;
      }
    },
  };

  function avisar(tipo, id, textoAviso) {
    var c = cola();
    c.avisos.push({ tipo: tipo, id: id, texto: textoAviso, fecha: ahora() });
    if (c.avisos.length > 50) c.avisos.shift();
  }
  function avisoUsuario(t) {
    try {
      if (LP.ui && LP.ui.toast && typeof document !== "undefined" && document.getElementById("toasts"))
        LP.ui.toast(t, { tipo: "aviso", ms: 5000 });
    } catch (e) {
      /* nada */
    }
  }

  /* ------------------------------------------------------------------
     Lectura: routero_cambios_desde con cursor
     ------------------------------------------------------------------ */
  function pendientesDe(entidad, id) {
    return opsDe(entidad, id).filter(function (o) {
      return o.estado !== "aplicada" && !o.releer;
    });
  } // a refused op already given back (releer) no longer holds the server's row
  function guardarAparte(ops, fila) {
    ops.forEach(function (o) {
      o.servidor = { version: fila.version, fila: fila };
    });
  }
  function guardarBaja(ops) {
    ops.forEach(function (o) {
      o.servidor = { baja: true };
    });
  }
  function fechaFila(f, k) {
    return f[k] || ahora();
  }

  /** Server config row (wire keys) → local config (camelCase). Only the keys the server sent are touched. */
  function leerConfig(cfg, d) {
    function grupo(k, mapa, destino) {
      if (!d[k] || typeof d[k] !== "object" || Array.isArray(d[k])) return;
      var g = destino ? destino() : (cfg[k] = cfg[k] && typeof cfg[k] === "object" ? cfg[k] : {});
      Object.keys(mapa).forEach(function (w) {
        if (d[k][w] !== undefined) g[mapa[w]] = JSON.parse(JSON.stringify(d[k][w]));
      });
    }
    grupo("empresa", {
      aviso_legal: "avisoLegal",
      linea_soda: "lineaSoda",
      pie_1: "pie1",
      pie_2: "pie2",
      telefono: "telefono",
      email: "email",
    });
    // the company's receipt printing defaults live locally in cfg.impresion (next to nothing of the person's: method and paper
    // are preferences, LP.prefs)
    grupo(
      "recibo",
      { copias: "copias", corte: "corte", mostrar_firma: "mostrarFirma", columnas: "columnas", puntos: "puntos" },
      function () {
        return (cfg.impresion = cfg.impresion && typeof cfg.impresion === "object" ? cfg.impresion : {});
      }
    );
    grupo("impuestos", {
      iva_pct: "ivaPct",
      iva_activo: "ivaActivo",
      soda_centavos_oz: "sodaCentavosOz",
      soda_activo: "sodaActivo",
      soda_nombre: "sodaNombre",
    });
    [
      ["controlar_inventario", "controlarInventario"],
      ["vendedores", "vendedores"],
      ["zonas", "zonas"],
      ["dias_por_zona", "diasPorZona"],
      ["dias_reparto", "diasReparto"],
      ["margen_por_caja_centavos", "margenPorCaja"],
      ["pedido_minimo_cajas", "pedidoMinimoCajas"],
      ["tipos_cliente", "tiposCliente"],
      ["categorias", "categorias"],
    ].forEach(function (m) {
      if (d[m[0]] !== undefined) cfg[m[1]] = JSON.parse(JSON.stringify(d[m[0]]));
    });
  }

  var FILAS = {
    clientes: function (f, T) {
      var rid = f.id,
        localId = clienteLocal(rid),
        d = f.fila.datos || {};
      var pend = pendientesDe("clientes", rid);
      if (pend.length) return guardarAparte(pend, f.fila);
      var base = {};
      TEXTOS_CLIENTE.forEach(function (t) {
        base[t[0]] = txtRec(d[t[0]], t[2]);
      });
      base.activo = d.activo !== false;
      base.estado_cliente = !base.activo
        ? "Inactivo"
        : ["Nuevo", "En Pausa"].indexOf(d.estado_cliente) >= 0
          ? d.estado_cliente
          : "Activo";
      base.dias_fijos = diasValidos(d.dias_fijos);
      base.chofer_preferido = UUID.test(d.chofer_preferido || "") ? d.chofer_preferido : null;
      base.precios_especiales = d.precios_especiales || {};
      if (d.campos && typeof d.campos === "object" && !Array.isArray(d.campos)) base.campos = d.campos;
      var c = D().cliente(localId);
      if (!c) {
        if (!base.activo) return;
        c = {
          id: rid,
          preciosEspeciales: {},
          estadoCliente: "Activo",
          diasFijos: [],
          creado: ahora(),
          actualizado: ahora(),
        };
        TEXTOS_CLIENTE.forEach(function (t) {
          c[t[1]] = "";
        });
        D().clientes().push(c);
      } else if (
        !base.activo &&
        !D()
          .ventas()
          .some(function (v) {
            return v.clienteId === c.id;
          }) &&
        !D()
          .pagos()
          .some(function (p) {
            return p.clienteId === c.id;
          })
      ) {
        D().clientes().splice(D().clientes().indexOf(c), 1);
        T.clientes = true;
        return;
      }
      TEXTOS_CLIENTE.forEach(function (t) {
        if (d[t[0]] !== undefined || !c.remoto) c[t[1]] = base[t[0]];
      });
      c.choferPreferido = base.chofer_preferido || "";
      c.preciosEspeciales = JSON.parse(JSON.stringify(base.precios_especiales));
      if (base.campos) c.campos = JSON.parse(JSON.stringify(base.campos));
      if (d.estado_cliente !== undefined || !base.activo || c.estadoCliente === "Inactivo")
        c.estadoCliente = base.estado_cliente;
      if (Array.isArray(d.dias_fijos)) c.diasFijos = base.dias_fijos.slice();
      c.version = f.fila.version;
      c.remoto = base;
      T.clientes = true;
    },
    productos: function (f, T) {
      var pend = pendientesDe("productos", f.id);
      if (pend.length) return guardarAparte(pend, f.fila);
      var d = f.fila.datos || {},
        p = D().producto(f.id);
      if (!p) {
        p = { id: f.id, nombre: "", categoria: "General", variantes: [] };
        D().productos().push(p);
      }
      if (typeof d.categoria === "string" && d.categoria) p.categoria = d.categoria; // filas anteriores a la categoría: queda la local
      var cats = (D().config().categorias = D().config().categorias || []);
      if (cats.indexOf(p.categoria) < 0) {
        cats.push(p.categoria);
        T.config = true;
      }
      p.nombre = String(d.nombre || p.nombre || "");
      p.activo = d.activo !== false;
      p.foto = String(d.foto || "");
      p.notas = txtRec(d.notas, 500);
      p.aplicaSodaTax = d.aplica_soda_tax === true;
      var campos = d.campos && typeof d.campos === "object" && !Array.isArray(d.campos) ? d.campos : null;
      if (campos) p.campos = JSON.parse(JSON.stringify(campos));
      p.version = f.fila.version;
      p.remoto = {
        nombre: p.nombre,
        activo: p.activo,
        foto: p.foto,
        categoria: recortar(p.categoria || "General", 120),
        notas: p.notas,
        aplica_soda_tax: p.aplicaSodaTax,
      };
      delete p.stub;
      if (campos) p.remoto.campos = JSON.parse(JSON.stringify(campos));
      T.productos = true;
    },
    variantes: function (f, T, ix) {
      var pend = pendientesDe("variantes", f.id);
      if (pend.length) return guardarAparte(pend, f.fila);
      var fila = f.fila,
        d = fila.datos || {},
        p = D().producto(fila.producto_id);
      if (!p) {
        p = { id: fila.producto_id, nombre: LP.t("sy.stub"), categoria: "General", variantes: [], stub: true };
        D().productos().push(p);
      }
      var v = p.variantes.filter(function (x) {
        return x.id === f.id;
      })[0];
      if (!v) {
        v = { id: f.id, existencias: 0 };
        p.variantes.push(v);
      }
      Object.keys(d).forEach(function (k) {
        if (k !== "existencias" && k !== "id") v[k] = d[k];
      });
      // precio y activo son columnas desde 20261118000200; las filas anteriores traían el precio dentro de datos
      if (fila.precio_centavos !== undefined && fila.precio_centavos !== null) {
        v.precio = fila.precio_centavos;
        v.sinPrecio = false;
      } else if (fila.precio_centavos === null && d.precio === undefined) {
        v.precio = 0;
        v.sinPrecio = true;
      }
      if (fila.activo !== undefined) v.activo = fila.activo !== false;
      if (fila.costo_centavos !== undefined && fila.costo_centavos !== null) v.costo = fila.costo_centavos;
      v.remota = true;
      v.version = fila.version;
      v.remoto = planoVariante(v, fila.costo_centavos !== undefined);
      T.productos = true;
      D().invalidar(); // the presentation index must know this one before its held movements are applied
      soltarMovimientos(f.id, T, ix);
    },
    camiones: function (f, T) {
      var pend = pendientesDe("camiones", f.id);
      if (pend.length) return guardarAparte(pend, f.fila);
      var d = f.fila.datos || {},
        lista = (D().config().camiones = D().config().camiones || []);
      var cam = lista.filter(function (x) {
        return x.id === f.id;
      })[0];
      var conocidos = camionesConocidos();
      if (d.activo === false) {
        // desactivado en Routero: sale de la lista local
        if (cam) {
          lista.splice(lista.indexOf(cam), 1);
          T.config = true;
        }
        delete conocidos[f.id];
        return;
      }
      conocidos[f.id] = f.fila.version;
      if (!cam) {
        cam = { id: f.id };
        lista.push(cam);
      }
      cam.nombre = d.nombre || cam.nombre || LP.t("sy.o");
      cam.capacidad = d.capacidad || cam.capacidad || 450;
      if ("chofer_id" in d || "choferId" in d) cam.choferId = d.chofer_id || d.choferId || ""; // null = sin chofer
      cam.baseSalidaId = UUID.test(d.base_salida_id || "") ? d.base_salida_id : ""; // "" = la predeterminada de la empresa
      cam.baseEstacionamientoId = UUID.test(d.base_estacionamiento_id || "") ? d.base_estacionamiento_id : "";
      cam.version = f.fila.version;
      cam.remoto = camposCamion(cam);
      T.config = true;
    },
    bases: function (f, T) {
      var pend = pendientesDe("bases", f.id);
      if (pend.length) return guardarAparte(pend, f.fila);
      var d = f.fila.datos || {},
        cfg = D().config(),
        lista = (cfg.bases = cfg.bases || []);
      var b = lista.filter(function (x) {
        return x.id === f.id;
      })[0];
      if (!b) {
        b = { id: f.id };
        lista.push(b);
      }
      b.nombre = String(d.nombre || "");
      b.tipos = Array.isArray(d.tipos)
        ? d.tipos.filter(function (x) {
            return x === "salida" || x === "estacionamiento";
          })
        : [];
      b.direccion = String(d.direccion || "");
      b.notas = String(d.notas || "");
      b.lat = typeof d.lat === "number" ? d.lat : null;
      b.lng = typeof d.lng === "number" ? d.lng : null;
      b.activo = d.activo !== false;
      b.defectoSalida = d.defecto_salida === true;
      b.defectoEstacionamiento = d.defecto_estacionamiento === true;
      b.version = f.fila.version;
      b.remoto = camposBase(b);
      basesConocidas()[f.id] = f.fila.version;
      T.config = true;
    },
    config: function (f, T) {
      var emp = sesion().empresaId,
        v = (cola().versiones[emp] = cola().versiones[emp] || {}),
        d = f.fila.datos || {};
      var pend = pendientesDe("config", emp);
      if (pend.length) return guardarAparte(pend, f.fila);
      var cfg = D().config();
      if (d.zona_horaria) cfg.zonaHoraria = d.zona_horaria;
      if (d.moneda) cfg.moneda = d.moneda;
      if (d.asignacion_chofer) cfg.asignacionChofer = d.asignacion_chofer;
      leerConfig(cfg, d);
      v.config = f.fila.version;
      v.configRemoto = { zona_horaria: d.zona_horaria, moneda: d.moneda, asignacion_chofer: d.asignacion_chofer };
      var w = configAWire(cfg);
      Object.keys(w).forEach(function (k) {
        if (d[k] !== undefined) v.configRemoto[k] = w[k];
      });
      T.config = true;
    },
    ventas: function (f, T, ix) {
      var fila = f.fila,
        d = fila.datos || {},
        v = D().venta(f.id);
      if (!v) {
        var cli = D().cliente(clienteLocal(fila.cliente_id));
        v = {
          id: f.id,
          tipo: "venta",
          ticket: fila.ticket,
          invoice: null,
          fecha: d.fecha || fila.creada_en,
          clienteId: cli ? cli.id : fila.cliente_id,
          cliente: d.cliente || {},
          vendedor: d.vendedor || "",
          lineas: [],
          otrosCargos: d.otrosCargos || 0,
          descuento: fila.descuento_centavos || 0,
          descuentoModo: d.descuentoModo || "$",
          descuentoValor: d.descuentoValor || 0,
          subtotal: fila.subtotal_centavos || 0,
          iva: d.iva || 0,
          sodaTax: d.sodaTax || 0,
          total: fila.total_centavos || 0,
          estado: "abierta",
          notas: d.notas || "",
          firma: null,
          firmaNombre: "",
          entrega: null,
          inventarioDescontado: true,
          enRoutero: true,
          origen: "servidor",
          creadaPor: fila.creada_por || "",
        };
        v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
        D().ventas().push(v);
        ix.ventas[v.id] = v;
      } else if (v.origen !== "servidor" && v.ticketProvisional && fila.ticket) {
        ponerTicket(v, fila.ticket, T);
      }
      v.version = fila.version;
      if (fila.creada_por && !v.creadaPor) v.creadaPor = fila.creada_por;
      v.bajoLista = !!fila.bajo_lista;
      v.precioEspecialAplicado = !!d.precio_especial_aplicado;
      v.cambioManualPrecio = !!d.cambio_manual_precio;
      v.precioSinLista = !!d.precio_sin_lista;
      if (fila.ticket && v.ticket !== fila.ticket && v.origen === "servidor") {
        v.ticket = fila.ticket;
      }
      soltarHuerfanas(v, T);
      if (fila.estado === "anulada" && v.estado !== "anulada") {
        v.estado = "anulada";
        v.anuladaEn = fila.anulada_en;
        v.motivoAnulacion = fila.motivo_anulacion || "";
      }
      if (v.total !== fila.total_centavos && v.origen !== "servidor" && !ultimaOp("ventas", v.id, "venta.confirmar")) {
        avisar(
          "venta",
          v.id,
          LP.t("sy.l") + v.ticket + " " + LP.t("sy.m") + fila.total_centavos + LP.t("sy.p") + v.total + ")."
        );
      }
      T.ventas = true;
    },
    lineas_venta: function (f, T) {
      var fila = f.fila,
        v = D().venta(fila.venta_id);
      if (!v) return retener("lineas", fila);
      if (
        (v.lineas || []).some(function (l) {
          return l.id === f.id;
        })
      )
        return;
      var d = fila.datos || {},
        x = D().variante(fila.variante_id);
      v.lineas.push({
        id: f.id,
        productoId: d.productoId || (x ? x.producto.id : ""),
        varianteId: fila.variante_id,
        descripcion: d.descripcion || "",
        cajas: fila.cantidad,
        precio: fila.precio_centavos,
        unidades: d.unidades || null,
        oz: d.oz || null,
        aplicaSodaTax: !!d.aplicaSodaTax,
        especial: d.origen_precio ? d.origen_precio === "especial" : !!d.especial,
        origenPrecio: d.origen_precio || "",
        precioLista: fila.precio_lista_centavos,
        sku: d.sku || "",
      });
      T.ventas = true;
    },
    pagos: function (f, T) {
      var fila = f.fila,
        d = fila.datos || {},
        p = pagoDeId(f.id),
        v = D().venta(fila.venta_id);
      var recibo = fila.recibo ? "REC-" + String(fila.recibo).padStart(5, "0") : null;
      if (!p) {
        if (!v) return retener("pagos", fila);
        p = {
          id: f.id,
          recibo: recibo,
          fecha: d.fecha || fila.creado_en,
          clienteId: v.clienteId,
          cliente: { nombre: (v.cliente || {}).nombre || "", direccion: (v.cliente || {}).direccion || "" },
          monto: fila.monto_centavos,
          metodo: d.metodo || "Efectivo",
          referencia: d.referencia || "",
          nota: d.nota || "",
          vendedor: d.vendedor || "",
          aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: fila.monto_centavos, pagoId: f.id, recibo: recibo }],
          anulado: false,
          enRoutero: true,
          origen: "servidor",
        };
        D().pagos().push(p);
      } else {
        var app = p.aplicaciones.filter(function (a) {
          return a.pagoId === f.id;
        })[0];
        if (app && recibo) app.recibo = recibo;
        if (recibo && p.aplicaciones[0] && (p.aplicaciones[0].pagoId === f.id || p.id === f.id)) {
          p.recibo = recibo;
        }
        if (
          recibo &&
          p.aplicaciones.every(function (a) {
            return !a.pagoId || a.recibo;
          })
        )
          delete p.reciboProvisional;
      }
      if (fila.estado === "anulado" && !p.anulado) {
        if (p.aplicaciones.length <= 1) {
          p.anulado = true;
          p.anuladoEn = fila.anulado_en;
        } else {
          // cobro repartido en varios tickets: solo se anula la parte de este ticket
          var parte = p.aplicaciones.filter(function (a) {
            return a.pagoId === f.id;
          })[0];
          if (parte) {
            p.aplicaciones.splice(p.aplicaciones.indexOf(parte), 1);
            p.monto -= parte.monto;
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
      // the row of its presentation can have a newer revision than the movement (a price edit), so it arrives later: the
      // units wait for it instead of being dropped (applied once the presentation exists, see soltarMovimientos)
      if (!x) return retener("movimientos", fila, fila.variante_id);
      // an older movement already counted in the opening balance of the compact first sync only joins the list
      var enSaldo = !!ix.movimientos["saldo-" + fila.variante_id] && cubiertoPorSaldo(fila);
      if (x && !enSaldo) x.variante.existencias = (x.variante.existencias || 0) + fila.unidades;
      var m = {
        id: f.id,
        fecha: fila.creado_en,
        productoId: x ? x.producto.id : "",
        varianteId: fila.variante_id,
        tipo: fila.tipo || "ajuste",
        cajas: fila.unidades,
        nota: fila.datos && fila.datos.ticket ? LP.t("alm.n") + fila.datos.ticket : "",
        ref: fila.venta_id || "",
        remoto: true,
      };
      if (enSaldo) m.enSaldo = true;
      D().movimientos().push(m);
      ix.movimientos[f.id] = true;
      T.movimientos = true;
      T.productos = true;
    },
    /* Compact first sync: the sum of a variant's movements older than the cut-off (revision <= tope), as ONE "saldo" movement.
       Applied once (its id is fixed), so a repeated page never counts it twice. */
    existencias: function (f, T, ix) {
      var d = f.fila || {},
        id = "saldo-" + d.variante_id;
      if (!d.variante_id || ix.movimientos[id]) return;
      var x = D().variante(d.variante_id),
        u = entero(d.unidades);
      if (x) x.variante.existencias = (x.variante.existencias || 0) + u;
      D()
        .movimientos()
        .push({
          id: id,
          fecha: inicioDia(d.corte),
          productoId: x ? x.producto.id : "",
          varianteId: d.variante_id,
          tipo: "saldo",
          cajas: u,
          nota: LP.t("sy.saldo", { fecha: LP.util && LP.util.fechaCorta ? LP.util.fechaCorta(d.corte) : d.corte }),
          ref: "",
          remoto: true,
          cargado: !!d.cargado,
        });
      ix.movimientos[id] = true;
      T.movimientos = true;
      T.productos = true;
    },
    rutas: function (f, T) {
      var c = cola(),
        fila = f.fila;
      var pend = pendientesDe("rutas", f.id);
      // lo local pendiente no se pisa. Si todo lo pendiente solo esperaba esta versión (la ruta la creó una venta con asignación), esta fila la define.
      var fijas = pend.filter(function (o) {
        return o.version_base !== null;
      });
      if (fijas.length) return guardarAparte(fijas, fila);
      c.rutas[f.id] = { camionId: fila.camion_id, choferId: fila.chofer_id, fecha: fila.fecha, version: fila.version };
      var ids = rutasEmpresa();
      ids[claveRuta(fila.fecha, fila.camion_id)] = f.id;
      Object.keys(c.paradas).forEach(function (pid) {
        if (c.paradas[pid].rutaId === f.id) aplicarParada(pid, T);
      });
    },
    paradas: function (f, T) {
      var c = cola(),
        fila = f.fila;
      var pend = pendientesDe("paradas", f.id).concat(pendientesDe("rutas", fila.ruta_id));
      if (pend.length) {
        // lo local pendiente no se pisa. Si todo lo pendiente esperaba su versión (dependía de otra operación nuestra), esta fila la define.
        var fijas = pend.filter(function (o) {
          return o.version_base !== null;
        });
        if (fijas.length) return guardarAparte(fijas, fila);
        c.paradas[f.id] = {
          rutaId: fila.ruta_id,
          ventaId: fila.venta_id,
          orden: fila.orden,
          estado: fila.estado,
          version: fila.version,
          datos: fila.datos || {},
        };
        return;
      }
      c.paradas[f.id] = {
        rutaId: fila.ruta_id,
        ventaId: fila.venta_id,
        orden: fila.orden,
        estado: fila.estado,
        version: fila.version,
        datos: fila.datos || {},
      };
      aplicarParada(f.id, T);
    },
  };
  /* La fila de una venta lleva la revisión de su ÚLTIMO cambio (un cobro o una anulación la actualizan), así que sus
     líneas y cobros pueden llegar antes que ella. Se guardan hasta que llegue la venta. */
  function retener(tipo, fila, clave) {
    var h = cola().huerfanas,
      l = (h[tipo] = h[tipo] || {}),
      k = clave || fila.venta_id,
      lista = (l[k] = l[k] || []);
    var i = lista.findIndex(function (x) {
      return x.id === fila.id;
    });
    if (i < 0) lista.push(fila);
    else if (!(Number(lista[i].revision) > Number(fila.revision))) lista[i] = fila; // a later copy (e.g. the payment voided) replaces the earlier one
  }
  /** Stock movements that arrived before their presentation: applied (once) when the presentation row arrives. */
  function soltarMovimientos(varianteId, T, ix) {
    var h = cola().huerfanas,
      lista = h.movimientos && h.movimientos[varianteId];
    if (!lista) return;
    delete h.movimientos[varianteId];
    ix = ix || { movimientos: {}, ventas: {} };
    lista.forEach(function (fila) {
      FILAS.movimientos({ id: fila.id, fila: fila }, T, ix);
    });
  }
  function soltarHuerfanas(v, T) {
    var h = cola().huerfanas;
    if (h.lineas && h.lineas[v.id]) {
      h.lineas[v.id].forEach(function (fila) {
        FILAS.lineas_venta({ id: fila.id, fila: fila }, T);
      });
      delete h.lineas[v.id];
    }
    if (h.pagos && h.pagos[v.id]) {
      h.pagos[v.id].forEach(function (fila) {
        FILAS.pagos({ id: fila.id, fila: fila }, T);
      });
      delete h.pagos[v.id];
    }
    var c = cola();
    Object.keys(c.paradas).forEach(function (pid) {
      if (c.paradas[pid].ventaId === v.id) aplicarParada(pid, T);
    });
  }
  var ESTADO_LOCAL = {
    pendiente: "pendiente",
    en_camino: "en_camino",
    entregada: "entregado",
    incidencia: "no_entregado",
  };
  function aplicarParada(pid, T) {
    var c = cola(),
      p = c.paradas[pid],
      r = p && c.rutas[p.rutaId],
      v = p && D().venta(p.ventaId);
    if (!r || !v) return;
    var e = (v.entrega = v.entrega || {
      fecha: r.fecha,
      camionId: r.camionId,
      orden: p.orden,
      estado: "pendiente",
      entregadoEn: null,
      recibidoPor: "",
      nota: "",
    });
    e.fecha = r.fecha;
    e.camionId = r.camionId;
    e.orden = p.orden;
    e.paradaId = pid;
    var est = ESTADO_LOCAL[p.estado] || "pendiente";
    if (e.estado !== est) {
      e.estado = est;
      e.entregadoEn = est === "entregado" ? e.entregadoEn || ahora() : null;
    }
    var evidencia = p.datos || {};
    if (Object.prototype.hasOwnProperty.call(evidencia, "recibido_por")) e.recibidoPor = evidencia.recibido_por;
    if (Object.prototype.hasOwnProperty.call(evidencia, "firma")) e.firma = evidencia.firma;
    if (Object.prototype.hasOwnProperty.call(evidencia, "firma_nombre")) e.firmaNombre = evidencia.firma_nombre;
    if (est === "entregado" && evidencia.entregado_en) e.entregadoEn = evidencia.entregado_en;
    if (evidencia.registrado_en_servidor) e.registradoEnServidor = evidencia.registrado_en_servidor;
    T.ventas = true;
  }
  var BAJAS = {
    paradas: function (f, T) {
      var c = cola(),
        reg = c.paradas[f.id];
      delete c.paradas[f.id];
      D()
        .ventas()
        .forEach(function (v) {
          if (v.entrega && v.entrega.paradaId === f.id) {
            delete v.entrega.paradaId;
            if (reg) v.entrega.camionId = "";
            T.ventas = true;
          }
        });
    },
    rutas: function (f) {
      var c = cola();
      delete c.rutas[f.id];
      Object.keys(c.rutaIds).forEach(function (e) {
        Object.keys(c.rutaIds[e]).forEach(function (k) {
          if (c.rutaIds[e][k] === f.id) delete c.rutaIds[e][k];
        });
      });
    },
    clientes: function (f, T) {
      if (!pendientesDe("clientes", f.id).length)
        FILAS.clientes({ id: f.id, fila: { version: 0, datos: { activo: false } } }, T);
    },
    // A product or pack deleted from another device (routero_producto_borrar / routero_variante_borrar): it goes with its stock
    // movements. Nothing pending here for it: a device with its own change in the queue keeps it until the server answers.
    // With an op pending for the row, the tombstone is kept on the op (op.servidor.baja): the op will come back as a conflict and
    // "keep the server's" then applies the tombstone (resolver), instead of leaving a product that no longer exists.
    productos: function (f, T) {
      var p = D().producto(f.id),
        pend = pendientesDe("productos", f.id);
      if (!p) return;
      if (pend.length) return guardarBaja(pend);
      D().quitarMovimientosDe(p.variantes);
      D().productos().splice(D().productos().indexOf(p), 1);
      T.productos = true;
      T.movimientos = true;
    },
    variantes: function (f, T) {
      var x = D().variante(f.id),
        pend = pendientesDe("variantes", f.id);
      if (!x) return;
      if (pend.length) return guardarBaja(pend);
      D().quitarMovimientosDe([x.variante]);
      x.producto.variantes.splice(x.producto.variantes.indexOf(x.variante), 1);
      T.productos = true;
      T.movimientos = true;
    },
    // Lápidas que recibe un chofer cuando la parada que hacía visible una venta se quita o la ruta pasa a otro chofer.
    // Solo se borra lo que vino del servidor y no tiene nada pendiente en la cola: lo hecho en este dispositivo no se pierde.
    ventas: function (f, T) {
      var l = D().ventas(),
        i = l.findIndex(function (v) {
          return v.id === f.id;
        });
      if (i < 0 || l[i].origen !== "servidor" || pendientesDe("ventas", f.id).length) return;
      l.splice(i, 1);
      D()
        .pagos()
        .filter(function (p) {
          return p.aplicaciones.every(function (a) {
            return a.ventaId === f.id;
          });
        })
        .forEach(function (p) {
          D().pagos().splice(D().pagos().indexOf(p), 1);
        });
      var h = cola().huerfanas;
      if (h.lineas) delete h.lineas[f.id];
      if (h.pagos) delete h.pagos[f.id];
      T.ventas = true;
      T.pagos = true;
    },
    lineas_venta: function (f, T) {
      D()
        .ventas()
        .forEach(function (v) {
          if (v.origen !== "servidor") return;
          var n = (v.lineas || []).length;
          v.lineas = (v.lineas || []).filter(function (l) {
            return l.id !== f.id;
          });
          if (v.lineas.length !== n) T.ventas = true;
        });
    },
    pagos: function (f, T) {
      var p = pagoDeId(f.id);
      if (p && p.origen === "servidor") {
        D().pagos().splice(D().pagos().indexOf(p), 1);
        T.pagos = true;
      }
    },
  };

  function aplicarCambios(cambios, T) {
    var ix = { movimientos: {}, ventas: {} };
    D()
      .movimientos()
      .forEach(function (m) {
        ix.movimientos[m.id] = true;
      });
    // filas con la misma revisión llegan ordenadas por nombre de entidad: los movimientos van al final para que la
    // presentación (y su venta) ya exista cuando se suman a la existencia
    var alFinal = function (f) {
      return !f.baja && (f.entidad === "movimientos" || f.entidad === "existencias");
    };
    var ordenados = cambios
      .filter(function (f) {
        return !alFinal(f);
      })
      .concat(cambios.filter(alFinal));
    ordenados.forEach(function (f) {
      var h = f.baja ? BAJAS[f.entidad] : FILAS[f.entidad];
      if (h) h(f, T, ix);
      if (f.entidad === "productos" || f.entidad === "variantes") D().invalidar(); // el índice de presentaciones se rehace con la nueva
    });
  }

  /** The rows of refused operations, read again by id (same visibility as the incremental read). Returns the rows applied. */
  async function releerFilas(c, cl, clave) {
    var lista = cl.releer[clave].slice(),
      porEntidad = {},
      cambios = [];
    lista.forEach(function (x) {
      (porEntidad[x[0]] = porEntidad[x[0]] || []).push(x[1]);
    });
    var entidades = Object.keys(porEntidad),
      incompleto = false; // the page cap was hit with more rows still to read: the entry stays for the next cycle
    for (var e = 0; e < entidades.length; e++) {
      var entidad = entidades[e],
        ids = porEntidad[entidad];
      for (var i = 0; i < ids.length; i += 100) {
        var cursor = 0;
        for (var pagina = 0; pagina < MAX_PAGINAS; pagina++) {
          var r = await rpc(c, "routero_filas", {
            p_empresa: c.empresaId,
            p_entidad: entidad,
            p_ids: ids.slice(i, i + 100),
            p_revision: cursor,
          });
          if (!r || r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error(LP.t("sy.q"));
          cambios = cambios.concat(r.cambios);
          if (!r.hay_mas || !(Number(r.revision) > cursor)) break;
          cursor = Number(r.revision);
        }
        if (pagina >= MAX_PAGINAS) incompleto = true;
      }
    }
    var T = {};
    aplicarCambios(cambios, T);
    D().remotoAplicado(Object.keys(T));
    if (!incompleto) {
      cl.releer[clave] = cl.releer[clave].filter(function (x) {
        return lista.indexOf(x) < 0;
      });
      if (!cl.releer[clave].length) delete cl.releer[clave];
    }
    return cambios.length;
  }

  async function traer(c) {
    var cl = cola(),
      clave = c.empresaId + "|" + c.usuarioId,
      reinicio = false,
      aplicados = 0;
    if (!(cl.cursores[clave] > 0) && usarCompacto(clave)) {
      var ini = await inicial(c, clave),
        st0 = estadoCompacto(clave);
      if (ini !== null) aplicados += ini;
      if (ini !== null && st0 && !st0.terminado && !st0.abandonado) return aplicados; // still on its pages: the incremental read waits for the hand-over
    }
    // refused operations asked to be given back: only their rows are read again (routero_filas), the queue and the cursor are kept
    if (cl.releer && cl.releer[clave] && cl.releer[clave].length) aplicados += await releerFilas(c, cl, clave);
    var desdeCero = !(cl.cursores[clave] > 0);
    for (var pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      var cursor = cl.cursores[clave] || 0;
      var r = await rpc(c, "routero_cambios_desde", {
        p_empresa: c.empresaId,
        p_revision: cursor,
        p_limite: Math.max(1, Number(window.ROUTERO_PAGINA) || PAGINA),
      });
      if (!r || typeof r !== "object") throw new Error(LP.t("sy.q"));
      if (r.estado === "cursor_invalido") {
        // el cursor quedó por delante del servidor: se baja otra vista completa conservando la cola
        if (reinicio || cursor === 0) throw new Error(LP.t("sy.r"));
        reinicio = true;
        desdeCero = true;
        cl.cursores[clave] = 0;
        continue;
      }
      if (r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error(LP.t("sy.q"));
      // the plan state (read-only, grace period…) travels with every read: no routero_acceso_plan call per cycle
      if (LP.suscripciones) LP.suscripciones.recibir(r.plan, c.empresaId, c.usuarioId);
      // the personalization is fetched only when the version this read announces is newer than the device's copy
      if (LP.login && LP.login.personalizacionLeida && r.empresa) {
        LP.login.personalizacionLeida(r.empresa.personalizacion_version).catch(function () {
          /* the next read announces it again */
        });
      }
      // el perfil de esta persona viaja con cada lectura: un cambio de permisos o de alcance llega a todos sus equipos. Si cambió lo que
      // puede ver, se vuelve a leer desde el principio (conservando la cola) para que el dispositivo quede con lo que su perfil permite.
      if (
        LP.permisos &&
        LP.permisos.actualizar &&
        LP.permisos.actualizar(r.perfil, r.empresa) &&
        cursor > 0 &&
        !reinicio
      ) {
        reinicio = true;
        desdeCero = true;
        cl.cursores[clave] = 0;
        avisoUsuario(LP.t("sy.s"));
        refrescarPerfil();
        continue;
      }
      // an OLD sale the first sync left out can come back changed (a void, an anonymized account) without its unchanged lines and
      // payments: those are asked for before the page is applied, so it never shows a false balance (SYNC_COMPACTO.md)
      var completas = desdeCero ? [] : await completarVentas(c, clave, r.cambios);
      var T = {};
      aplicarCambios(r.cambios, T);
      if (completas.length) aplicarHistorial(completas, T);
      aplicados += r.cambios.length;
      var nuevo = Number(r.revision);
      if (nuevo >= cursor) cl.cursores[clave] = nuevo;
      // a full read from revision 0 brings every older row too: whatever the compact first sync left out is now on the device
      if (desdeCero && !r.hay_mas) historialCompleto(clave, T);
      // filas y cursor en una sola transacción: el cursor solo avanza si lo recibido ya quedó aplicado
      D().remotoAplicado(Object.keys(T));
      if (!r.hay_mas) break;
      if (nuevo <= cursor) break; // sin avance: evita un ciclo infinito
    }
    leidas[clave] = true;
    return aplicados;
  }

  /* ------------------------------------------------------------------
     Compact first sync and older history (SYNC_COMPACTO.md)
     State per company|user in cola().compacto[clave], saved with the rows of every page:
       { tope, corte, desde, siguiente, terminado, abandonado, historial: { siguiente, completo, cargadas } }
     ------------------------------------------------------------------ */
  function estadoCompacto(clave) {
    var c = cola();
    return c && c.compacto ? c.compacto[clave] || null : null;
  }
  function claveSesion() {
    var s = sesion();
    return s ? s.empresaId + "|" + s.usuarioId : "";
  }
  /** Local midnight of a "YYYY-MM-DD" day, as an ISO date (the date shown for an opening balance). */
  function inicioDia(clave) {
    var d = new Date(String(clave || "") + "T00:00:00");
    return isNaN(d.getTime()) ? ahora() : d.toISOString();
  }
  /** Was this older movement already counted in the opening balance (created before the cut-off, revision <= tope)? */
  function cubiertoPorSaldo(fila) {
    var st = estadoCompacto(claveSesion());
    if (!st || !st.desde || !(Number(fila.revision) <= Number(st.tope))) return false;
    return new Date(fila.creado_en).getTime() < new Date(st.desde).getTime();
  }
  /**
   * The compact first sync is used only by a device that never read anything from the server for this company and person
   * (or to resume one that was interrupted). A device with server rows keeps the full incremental read: an opening balance
   * on top of movements it already counted would double its stock.
   */
  function usarCompacto(clave) {
    if (window.ROUTERO_SIN_COMPACTO) return false;
    var st = estadoCompacto(clave);
    if (st) return !st.terminado && !st.abandonado;
    return (
      !D()
        .ventas()
        .some(function (v) {
          return v.origen === "servidor";
        }) &&
      !D()
        .pagos()
        .some(function (p) {
          return p.origen === "servidor";
        }) &&
      !D()
        .movimientos()
        .some(function (m) {
          return m.remoto;
        })
    );
  }
  /**
   * What the person may see changed half-way through the compact first sync: the snapshot is dropped and the caller reads the whole
   * company from revision 0 (rows are idempotent; an opening balance already applied keeps older movements out of the stock
   * through cubiertoPorSaldo).
   */
  function abandonar(clave) {
    var st = estadoCompacto(clave);
    if (st) {
      st.abandonado = true;
      st.siguiente = null;
    }
    return null;
  }
  /** Settings → Numbering when signed in: the server owns the counters. Returns the server's next numbers. */
  async function contadoresIniciar(ticket, recibo) {
    var c = ctx();
    if (!c) throw new Error(LP.t("sy.d"));
    var r = await rpc(c, "routero_contadores_iniciar", {
      p_empresa: c.empresaId,
      p_proximo_ticket: ticket,
      p_proximo_recibo: recibo,
    });
    var num = (D().config().numeracion = D().config().numeracion || {});
    num.proximoTicket = entero(r.proximo_ticket);
    num.proximoRecibo = entero(r.proximo_recibo);
    D().guardarConfig(D().config());
    return r;
  }
  /** Highest ticket / receipt the person can see: keeps the provisional numbers of offline sales in the same range as before. */
  function numeracion(n) {
    if (!n || typeof n !== "object") return;
    var cfg = D().config(),
      num = (cfg.numeracion = cfg.numeracion || {});
    var t = entero(n.ticket_max),
      r = entero(n.recibo_max);
    if (t > 0 && !(num.proximoTicket > t)) num.proximoTicket = t + 1;
    if (r > 0 && !(num.proximoRecibo > r)) num.proximoRecibo = r + 1;
  }
  async function pedirCompacto(c, modo, st, sig, limite) {
    return rpc(c, "routero_sync_compacto", {
      p_empresa: c.empresaId,
      p_modo: modo,
      p_tope: st ? st.tope : null,
      p_corte: st ? st.corte : null,
      p_dias: DIAS_RECIENTES,
      p_entidad: sig ? sig.entidad : null,
      p_despues: sig ? sig.despues : null,
      p_limite: limite || Math.max(1, Number(window.ROUTERO_PAGINA_COMPACTA) || PAGINA_COMPACTA),
    });
  }
  /**
   * Once the compact first sync is done, ONE row of older history is asked for: when there is none (a new company), the history is
   * already complete and the "older history" notice never shows. Nothing is applied from the answer: the row only proves there is more.
   * An error leaves it for the next cycle.
   */
  async function sondearHistorial(c, clave) {
    var st = estadoCompacto(clave);
    if (!st || !st.terminado || st.abandonado || !st.historial || st.historial.completo || st.historial.sondeado)
      return;
    if (st.historial.siguiente || st.historial.cargadas) return; // loading already started: there is history
    var r = await pedirCompacto(c, "historial", st, null, 1);
    if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios)) return;
    st.historial.sondeado = true;
    if (r.cambios.length || (r.siguiente && r.siguiente.entidad)) return;
    var T = {};
    historialCompleto(clave, T);
    D().remotoAplicado(Object.keys(T));
    refrescarPantalla();
  }
  /** Pages of the compact first sync. Returns the rows applied, or null when a profile change dropped it (the caller reads from 0). */
  async function inicial(c, clave) {
    var cl = cola(),
      aplicados = 0;
    for (var pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      var st = estadoCompacto(clave),
        r;
      // Any error ends the cycle: the saved page is where the first sync resumes on the next event (no second path).
      r = await pedirCompacto(c, "inicial", st, st ? st.siguiente : null);
      if (
        !r ||
        typeof r !== "object" ||
        r.estado !== "ok" ||
        !Array.isArray(r.cambios) ||
        !(Number(r.tope) >= 0) ||
        !r.corte
      )
        throw new Error(LP.t("sy.q"));
      var cambioPerfil = LP.permisos && LP.permisos.actualizar ? LP.permisos.actualizar(r.perfil, r.empresa) : false;
      if (st && cambioPerfil) {
        avisoUsuario(LP.t("sy.s"));
        refrescarPerfil();
        return abandonar(clave);
      } // what the person may see changed mid-way
      if (!st) {
        st = cl.compacto[clave] = {
          tope: Number(r.tope),
          corte: String(r.corte),
          desde: String(r.desde || inicioDia(r.corte)),
          siguiente: null,
          terminado: false,
          abandonado: false,
          historial: { siguiente: null, completo: false },
        };
        numeracion(r.numeracion);
      }
      var T = { config: true };
      aplicarCambios(r.cambios, T);
      aplicados += r.cambios.length;
      st.siguiente =
        r.siguiente && r.siguiente.entidad
          ? { entidad: String(r.siguiente.entidad), despues: r.siguiente.despues || null }
          : null;
      if (!st.siguiente) {
        st.terminado = true;
        cl.cursores[clave] = st.tope;
      } // hand-over: the incremental read starts at the snapshot revision
      D().remotoAplicado(Object.keys(T));
      if (st.terminado) return aplicados;
    }
    return aplicados;
  }
  /** Every older row is on the device: the opening balances leave the movement list (the stock already includes them). */
  function historialCompleto(clave, T) {
    var st = estadoCompacto(clave);
    if (!st || (st.historial && st.historial.completo)) return;
    st.historial = st.historial || {};
    st.historial.completo = true;
    st.historial.siguiente = null;
    var l = D().movimientos();
    for (var i = l.length - 1; i >= 0; i--) if (l[i].tipo === "saldo" && /^saldo-/.test(l[i].id)) l.splice(i, 1);
    D().invalidar();
    T.movimientos = true;
  }
  /* Older rows only fill gaps: a row the device already has is never replaced by the history copy (anything that changed after the
     snapshot already arrived through routero_cambios_desde). */
  var YA = {
    ventas: function (f) {
      return !!D().venta(f.id);
    },
    pagos: function (f) {
      return !!pagoDeId(f.id);
    },
    rutas: function (f) {
      return !!cola().rutas[f.id];
    },
    paradas: function (f) {
      return !!cola().paradas[f.id];
    },
  };
  function aplicarHistorial(cambios, T) {
    aplicarCambios(
      cambios.filter(function (f) {
        return !(YA[f.entidad] && YA[f.entidad](f));
      }),
      T
    );
  }
  /**
   * Sales in an incremental page that the compact first sync left out (created before the cut-off, not on this device) arrive with
   * only what changed: their other lines and payments are fetched (routero_sync_compacto mode 'ventas', current state, same visibility).
   * Any error stops the cycle (nothing applied, retried on the next event).
   */
  async function completarVentas(c, clave, cambios) {
    var st = estadoCompacto(clave);
    if (!st || !st.terminado || st.abandonado || !st.desde || (st.historial && st.historial.completo)) return [];
    var desde = new Date(st.desde).getTime(),
      ids = [],
      visto = {};
    cambios.forEach(function (f) {
      if (f.baja || f.entidad !== "ventas" || !f.fila || visto[f.id] || D().venta(f.id)) return;
      if (!(new Date(f.fila.creada_en).getTime() < desde)) return; // a sale since the cut-off: its rows come with it
      visto[f.id] = true;
      ids.push(f.id);
    });
    var filas = [];
    for (var i = 0; i < ids.length; i += 200) {
      var lote = ids.slice(i, i + 200),
        sig = null;
      for (var n = 0; n < MAX_PAGINAS; n++) {
        var r = await rpc(c, "routero_sync_compacto", {
          p_empresa: c.empresaId,
          p_modo: "ventas",
          p_tope: null,
          p_corte: null,
          p_dias: DIAS_RECIENTES,
          p_entidad: sig ? sig.entidad : null,
          p_despues: sig ? sig.despues : null,
          p_limite: Math.max(1, Number(window.ROUTERO_PAGINA_COMPACTA) || PAGINA_COMPACTA),
          p_ventas: lote,
        });
        if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios))
          throw new Error(LP.t("sy.q"));
        filas = filas.concat(r.cambios);
        sig = r.siguiente && r.siguiente.entidad ? r.siguiente : null;
        if (!sig) break;
      }
    }
    return filas;
  }
  /** One page of history, never at the same time as a sync cycle (a tombstone read by the cycle must not be undone by an older copy). */
  async function paginaDeHistorial(c, clave) {
    while (corriendo || paginaHistorial) {
      try {
        await (corriendo || paginaHistorial);
      } catch (e) {
        /* the cycle reports its own error */
      }
    }
    paginaHistorial = (async function () {
      var st = estadoCompacto(clave);
      if (!st || !st.historial || st.historial.completo) return true;
      var r = await pedirCompacto(c, "historial", st, st.historial.siguiente);
      if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error(LP.t("sy.q"));
      var T = {};
      aplicarHistorial(r.cambios, T);
      st.historial.cargadas = (st.historial.cargadas || 0) + r.cambios.length;
      st.historial.siguiente =
        r.siguiente && r.siguiente.entidad
          ? { entidad: String(r.siguiente.entidad), despues: r.siguiente.despues || null }
          : null;
      if (!st.historial.siguiente) historialCompleto(clave, T);
      D().remotoAplicado(Object.keys(T));
      return !st.historial.siguiente;
    })();
    try {
      return await paginaHistorial;
    } finally {
      paginaHistorial = null;
    }
  }
  /**
   * Loads the older history this device left out at the first sync, page by page (resumes where it stopped). alAvanzar(n) gets
   * the rows received so far. Resolves true when everything is on the device.
   */
  function cargarHistorial(alAvanzar) {
    if (historialEnCurso) return historialEnCurso;
    historialEnCurso = (async function () {
      var c = ctx(),
        clave = claveSesion();
      if (!c) throw new Error(LP.t("sy.hist.sinRed"));
      for (var i = 0; i < MAX_PAGINAS * 10; i++) {
        var listo = await paginaDeHistorial(c, clave);
        var st = estadoCompacto(clave);
        if (alAvanzar) {
          try {
            alAvanzar(st && st.historial ? st.historial.cargadas || 0 : 0);
          } catch (e) {
            /* nada */
          }
        }
        if (listo) return true;
      }
      return false;
    })();
    historialEnCurso.then(
      function () {
        historialEnCurso = null;
      },
      function () {
        historialEnCurso = null;
      }
    );
    return historialEnCurso;
  }
  /** For the screens: null when this device has the whole history, else { desde: "YYYY-MM-DD" (first day it has), cargando }. */
  function historial() {
    var st = estadoCompacto(claveSesion());
    if (!st || !st.corte || !st.terminado || (st.historial && st.historial.completo)) return null;
    return { desde: st.corte, cargando: !!historialEnCurso };
  }
  /**
   * The notice a screen shows while older history is not on this device. desde = first day the screen needs ("YYYY-MM-DD"); without
   * it the notice is shown whenever history is missing. "" when nothing is missing.
   */
  function avisoHistorial(desde) {
    var h = historial();
    if (!h || (desde && desde >= h.desde)) return "";
    var U = LP.util,
      ic = LP.ui && LP.ui.IC ? LP.ui.IC.alerta || "" : "";
    return (
      '<div class="aviso-caja aviso mb" data-historial-aviso>' +
      ic +
      '<span class="crece">' +
      U.esc(LP.t("sy.hist.aviso", { fecha: U.fechaCorta(h.desde) })) +
      "</span>" +
      '<button type="button" class="btn btn-chico" data-historial-cargar' +
      (h.cargando ? " disabled" : "") +
      ">" +
      U.esc(LP.t(h.cargando ? "sy.hist.cargando" : "sy.hist.cargar")) +
      "</button></div>"
    );
  }
  function alPulsarHistorial(ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-historial-cargar]") : null;
    if (!b || b.disabled) return;
    b.disabled = true;
    b.textContent = LP.t("sy.hist.cargando");
    cargarHistorial(function (n) {
      b.textContent = LP.t("sy.hist.progreso", { n: n });
    }).then(
      function () {
        if (LP.ui && LP.ui.toast) LP.ui.toast(LP.t("sy.hist.listo"));
        try {
          if (LP.ui && LP.ui.refrescar) LP.ui.refrescar();
        } catch (e) {
          /* nada */
        }
      },
      function (e) {
        b.disabled = false;
        b.textContent = LP.t("sy.hist.cargar");
        if (LP.ui && LP.ui.toast)
          LP.ui.toast(LP.t("sy.hist.error") + " " + (e && e.message ? e.message : ""), { tipo: "aviso", ms: 6000 });
      }
    );
  }
  if (typeof document !== "undefined" && document.addEventListener)
    document.addEventListener("click", alPulsarHistorial);

  function refrescarPerfil() {
    try {
      if (LP.ui && LP.ui.refrescarMenu) LP.ui.refrescarMenu();
    } catch (e) {
      /* nada */
    }
  }
  /**
   * Redraws the screen with what the server just sent. While a dialog is open or the person is typing it waits: the redraw runs
   * when the last dialog closes (lp:sin-modales) or the field loses focus. Without that wait, a sale saved online kept its
   * "provisional ticket" notice: the final number arrived while the receipt preview was open (tester, Dec 18).
   */
  var refrescoEnEspera = false;
  function ocupada() {
    return (
      !!document.querySelector("#capa-modales [role=dialog]:not(.cerrando *)") ||
      !!(
        document.activeElement &&
        document.activeElement.matches &&
        document.activeElement.matches("input, select, textarea, [contenteditable]")
      )
    );
  }
  function esperarYRefrescar() {
    if (refrescoEnEspera) return;
    refrescoEnEspera = true;
    var listo = function (ev) {
      if (ev.type === "focusout" && ev.relatedTarget) return; // focus moved to another field: still typing
      document.removeEventListener("lp:sin-modales", listo);
      document.removeEventListener("focusout", listo);
      refrescoEnEspera = false;
      refrescarPantalla();
    };
    document.addEventListener("lp:sin-modales", listo);
    document.addEventListener("focusout", listo);
  }
  function refrescarPantalla() {
    try {
      if (typeof document === "undefined" || !LP.ui || !LP.ui.ruta) return;
      var ruta = LP.ui.ruta();
      if (!ruta || !/^(inicio|ventas|entregas|clientes|pagos)$/.test(ruta.nombre)) return;
      if (ocupada()) return esperarYRefrescar();
      LP.ui.refrescar();
    } catch (e) {
      /* nada */
    }
  }

  /** Un ciclo: enviar la cola y leer los cambios. Si algo esperaba una versión que la lectura trajo, se repite una vez. */
  async function ciclo() {
    var c = ctx();
    if (!c) return;
    try {
      await verificarSesion(c);
      if (LP.legal) await LP.legal.sincronizarPendientes();
      for (var vuelta = 0; vuelta < 2; vuelta++) {
        var esperan = await enviar(c);
        var n = await traer(c);
        sinRed = false;
        ultimoError = "";
        errorCiclo = null;
        reintentos.exito();
        if (n) refrescarPantalla();
        if (!esperan || !n) break;
      }
      await sondearHistorial(c, claveSesion());
    } catch (e) {
      if (e.status === 401 || /^PGRST30[12]$/.test(e.code)) pedirSesion();
      ultimoError = e.message;
      errorCiclo = e;
      reintentos.fallo(e); // overload (429/5xx/57014/timeouts): the next triggers (Realtime signal, user action, reconnect) are skipped until the backoff ends; queued ops stay "pendiente"
    } finally {
      mostrar();
    }
  }
  /** Sincroniza ya. Si ya hay un ciclo en marcha, pide otro al terminar y devuelve la misma promesa. */
  function sincronizar() {
    if (!abierto || !ctx()) return Promise.resolve();
    if (corriendo) {
      otraVez = true;
      return corriendo;
    }
    if (reintentos.enEspera()) return Promise.resolve(); // server overloaded: signals, reconnects and writes wait for the backoff
    corriendo = (async function () {
      try {
        while (paginaHistorial) {
          try {
            await paginaHistorial;
          } catch (e) {
            /* the history loader reports it */
          }
        }
        do {
          otraVez = false;
          await ciclo();
        } while (otraVez && ctx() && !reintentos.enEspera());
      } finally {
        corriendo = null;
      }
    })();
    return corriendo;
  }

  /* ------------------------------------------------------------------
     Conciliación manual
     ------------------------------------------------------------------ */
  /** Quita una operación y todo lo que dependía de ella. Devuelve cuántas se quitaron. */
  /** Acciones que se pueden reenviar con la versión vigente y un op_id nuevo (el servidor responde "conflicto" con la fila). */
  var REENVIABLE = {
    aplicar: true,
    "ruta.guardar": true,
    "variante.guardar": true,
    "camion.guardar": true,
    "base.guardar": true,
  };
  function descartar(opId) {
    var c = cola(),
      n = 0,
      fuera = [opId],
      cambio = true;
    while (cambio) {
      cambio = false;
      c.ops.forEach(function (o) {
        if (
          fuera.indexOf(o.op_id) < 0 &&
          o.depende_de.some(function (d) {
            return fuera.indexOf(d) >= 0;
          })
        ) {
          fuera.push(o.op_id);
          cambio = true;
        }
      });
    }
    c.ops = c.ops.filter(function (o) {
      if (fuera.indexOf(o.op_id) >= 0) {
        n++;
        return false;
      }
      return true;
    });
    return n;
  }
  /**
   * "servidor": se descarta el cambio local y se usa la fila vigente del servidor.
   * "mio": se vuelve a enviar el mismo cambio sobre la versión vigente, con un op_id nuevo.
   */
  async function resolver(opId, como) {
    var c = cola(),
      op = c.ops.filter(function (o) {
        return o.op_id === opId;
      })[0];
    if (!op) return false;
    var T = {},
      ix = { movimientos: {}, ventas: {} },
      servidor = op.servidor;
    if (como === "mio" && servidor && servidor.baja) return false; // nothing to resend onto: the row no longer exists there
    if (como === "mio" && op.estado === "conflicto" && servidor && REENVIABLE[op.accion]) {
      var nuevo = uuid(),
        viejo = op.op_id;
      op.op_id = nuevo;
      op.version_base = servidor.version;
      op.estado = "pendiente";
      op.intentos = 0;
      delete op.respuesta;
      delete op.error;
      delete op.servidor;
      c.ops.forEach(function (o) {
        o.depende_de = o.depende_de.map(function (d) {
          return d === viejo ? nuevo : d;
        });
      });
    } else {
      descartar(opId);
      if (como === "servidor" && servidor && servidor.baja && BAJAS[op.entidad])
        BAJAS[op.entidad]({ entidad: op.entidad, id: op.id, baja: true }, T, ix);
      else if (como === "servidor" && servidor && FILAS[op.entidad])
        FILAS[op.entidad]({ entidad: op.entidad, id: op.id, fila: servidor.fila }, T, ix);
    }
    D().remotoAplicado(Object.keys(T));
    mostrar();
    sincronizar();
    return true;
  }

  /* ------------------------------------------------------------------
     Arranque: eventos y Realtime
     ------------------------------------------------------------------ */
  async function iniciar() {
    if (!LP.login || !LP.login.activo) return;
    if (!window.crypto || !window.crypto.randomUUID) bloqueado = LP.t("sy.t");
  }
  /** Cerrar la pestaña con operaciones sin enviar las perdería: el navegador pide confirmación. */
  function antesDeCerrar(ev) {
    if (!cuentas().pendientes) return;
    ev.preventDefault();
    ev.returnValue = "";
  }

  /** Screens that react to the company's signal (the panel) share this client's single Realtime subscription. Returns the way out. */
  var oyentesSenal = [];
  function alSenal(f) {
    oyentesSenal.push(f);
    return function () {
      var i = oyentesSenal.indexOf(f);
      if (i >= 0) oyentesSenal.splice(i, 1);
    };
  }
  /** A signal from the server. This device's own writes come back as a signal too: when the revision it announces is already
      read (the write's own cycle read it) and nothing is queued, there is nothing new to fetch, so that echo costs no request. */
  function avisarOyentes(payload) {
    oyentesSenal.slice().forEach(function (f) {
      try {
        f(payload);
      } catch (e) {
        /* one screen's error must not stop the others or the sync */
      }
    });
  }
  function senalRecibida(payload) {
    avisarOyentes(payload);
    var c = ctx(),
      fila = payload && payload.new;
    if (c && fila && fila.revision !== undefined) {
      var cl = cola(),
        cursor = cl.cursores[c.empresaId + "|" + c.usuarioId] || 0;
      if (Number(fila.revision) <= cursor && !cuentas().pendientes) return;
    }
    sincronizar();
  }
  function escuchar(c) {
    if (canal && canalEmpresa !== c.empresaId) {
      canal.unsubscribe(); // otra empresa en la misma pestaña: la señal es por empresa
      canal = null;
    }
    if (canal || !c.sb.channel) return;
    canalEmpresa = c.empresaId;
    try {
      canal = c.sb
        .channel("routero-" + c.empresaId)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "routero_senal", filter: "empresa_id=eq." + c.empresaId },
          senalRecibida
        )
        .subscribe(function (st) {
          if (st === "SUBSCRIBED") {
            avisarOyentes(null); // (re)connected: signals may have been missed, so screens that listen (the panel) read again too
            sincronizar();
          }
        });
    } catch (e) {
      canal = null;
    }
  }

  /**
   * Al elegir empresa: deja los disparadores puestos y hace la PRIMERA lectura completa. Falla si esa lectura no llegó a leer
   * el servidor (sin red, sesión vencida…): sin servidor no se entra. Se puede volver a llamar al cambiar de empresa.
   */
  async function abrir() {
    var c = ctx();
    if (!c) {
      mostrar();
      return;
    }
    vinculo();
    mostrar();
    escuchar(c);
    if (LP.suscripciones) await LP.suscripciones.actualizar(); // opening the company: the one read that does not come with a sync page
    if (!abierto) {
      abierto = true;
      if (typeof window.addEventListener === "function") {
        window.addEventListener("online", sincronizar);
        window.addEventListener("beforeunload", antesDeCerrar);
      }
      if (typeof document !== "undefined" && document.addEventListener)
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") sincronizar();
        });
    }
    await sincronizar();
    if (!leidas[c.empresaId + "|" + c.usuarioId]) throw errorCiclo || new Error(ultimoError || LP.t("sy.c"));
  }

  /* ------------------------------------------------------------------
     Panel (conflictos y pendientes)
     ------------------------------------------------------------------ */
  var NOMBRE_ACCION = LP.i18n.vivo(function () {
    return {
      "venta.confirmar": LP.t("sy.w"),
      "abono.registrar": LP.t("sy.x"),
      "venta.anular": LP.t("sy.y"),
      "ruta.guardar": LP.t("sy.z"),
      aplicar: LP.t("sy.10"),
      "variante.guardar": LP.t("sy.11"),
      "camion.guardar": LP.t("sy.o"),
      "base.guardar": LP.t("sy.base"),
      "inventario.registrar": LP.t("sy.12"),
    };
  });
  function panel() {
    if (!LP.ui || !sesion()) return;
    var esc = LP.util.esc,
      c = cola(),
      s = sesion();
    var propias = c.ops.filter(function (o) {
      return o.empresa_id === s.empresaId && o.usuario_id === s.usuarioId;
    });
    function fila(o) {
      var baja = !!(o.servidor && o.servidor.baja), // the row was deleted on the server: only "keep the server's" makes sense
        cierre = "</button>";
      var estado =
        o.estado === "conflicto"
          ? LP.t(baja ? "sy.bajaServidor" : "sy.13")
          : o.estado === "rechazada"
            ? LP.t("sy.14") + " " + esc(o.error || "")
            : bloqueada(o)
              ? LP.t("sy.15")
              : LP.t.val("Pendiente") + (o.error ? " · " + esc(o.error) : "");
      var botones = "";
      if (o.estado === "conflicto" && o.servidor && REENVIABLE[o.accion])
        botones +=
          '<button type="button" class="btn btn-chico" data-r="servidor" data-op="' +
          o.op_id +
          '">' +
          LP.t("sy.16") +
          cierre +
          (baja
            ? ""
            : '<button type="button" class="btn btn-chico" data-r="mio" data-op="' +
              o.op_id +
              '">' +
              LP.t("sy.17") +
              cierre);
      if (o.estado !== "pendiente")
        botones +=
          '<button type="button" class="btn btn-chico" data-r="descartar" data-op="' +
          o.op_id +
          '">' +
          LP.t("sy.18") +
          cierre;
      return (
        '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' +
        esc(NOMBRE_ACCION[o.accion] || o.accion) +
        " · " +
        esc(o.entidad) +
        '</div><div class="sub">' +
        estado +
        "</div></div>" +
        botones +
        "</div>"
      );
    }
    var sl = Object.keys(c.soloLocal)
      .map(function (k) {
        return LP.t("fx.nDe", { n: c.soloLocal[k], total: LP.t("fx.sl." + k) });
      })
      .join(", ");
    var m = LP.ui.modal({
      titulo: LP.t("sy.19"),
      html:
        '<p role="status" id="sync-status">' +
        esc(texto) +
        "</p>" +
        (propias.length
          ? '<div class="lista-filas">' + propias.map(fila).join("") + "</div>"
          : '<p class="sub">' + LP.t("sy.1a") + "</p>") +
        (cuentas().ajenas ? '<p class="aviso-caja aviso">' + LP.t("sy.1b") + "</p>" : "") +
        (sl ? '<p class="sub mt">' + LP.t("sy.1c") + " " + esc(sl) + ".</p>" : "") +
        (c.avisos.length
          ? '<h4 class="mt">' +
            LP.t("sy.1d") +
            "</h4><ul>" +
            c.avisos
              .slice(-5)
              .map(function (a) {
                return "<li>" + esc(a.texto) + "</li>";
              })
              .join("") +
            "</ul>"
          : ""),
      botones: [
        {
          texto: LP.t("sy.1e"),
          accion: function () {
            reintentos.exito();
            sincronizar();
            return false;
          },
        },
        { texto: LP.t("sync.12") },
      ],
    });
    LP.ui.al(m.el, "click", "[data-r]", function (b) {
      var id = b.getAttribute("data-op"),
        como = b.getAttribute("data-r");
      Promise.resolve(como === "descartar" ? (descartar(id), D().guardarAhora()) : resolver(id, como)).then(
        function () {
          m.cerrar();
          mostrar();
          panel();
        }
      );
    });
  }

  return {
    detener: function () {
      bloqueado = true;
      if (canal) {
        canal.unsubscribe();
        canal = null;
      }
    },
    activo: activo,
    iniciar: iniciar,
    abrir: abrir,
    alSenal: alSenal,
    sincronizar: sincronizar,
    texto: function () {
      texto = calcularTexto();
      return texto;
    },
    panel: panel,
    resolver: resolver,
    definicionesCambiaron: definicionesCambiaron,
    descartar: descartar,
    cuentas: cuentas,
    soloLocal: soloLocal,
    opVenta: opVenta,
    opAbonos: opAbonos,
    opAnular: opAnular,
    opCliente: opCliente,
    opClienteBaja: opClienteBaja,
    opProductoBorrar: opProductoBorrar,
    opProducto: opProducto,
    opConfig: opConfig,
    contadoresIniciar: contadoresIniciar,
    opRuta: opRuta,
    opEntrega: opEntrega,
    opInventario: opInventario,
    choferes: choferes,
    historial: historial,
    avisoHistorial: avisoHistorial,
    cargarHistorial: cargarHistorial,
    DIAS_RECIENTES: DIAS_RECIENTES,
  };
})();
