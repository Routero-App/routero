/* =====================================================================
   04-entity-sync.js — Per-entity sync in Routero mode (LP.syncEntidad)

   Only works with Routero sign-in (js/15-login.js) and a chosen company.

   Design (protocol "Routero — Per-entity sync protocol"), ONLINE ONLY: nothing is stored on the
   device. The in-memory copy (js/01-store.js) is filled from the server on every opening and every write
   goes out to the server right away.
   - IN-MEMORY QUEUE: every local write creates an operation { op_id, empresa_id, usuario_id, accion, entidad, id,
     version_base, cambios, depende_de[], estado } in LP.datos.cola().ops and triggers sending at once.
   - SENDING: in creation order. An operation with a predecessor waits for it to be applied; independent ones
     go on even if another is left in conflict. A retry reuses the same op_id (the server is idempotent).
     The result (ticket, receipt, version) is applied to the in-memory record. A conflict or rejection is NOT
     overwritten: it stays in the queue, with an indicator, to be reconciled by hand. Without network, the operation stays
     pending in memory until the connection returns; closing the tab with pending ones shows a warning (beforeunload).
   - READING: routero_cambios_desde with an in-memory cursor and paging (hay_mas). If there's a pending operation
     on the same entity, the server row is kept aside (op.servidor) and doesn't overwrite the local edit.
     Each read also brings the plan status ("plan": LP.suscripciones.recibir) and the customization version
     (empresa.personalizacion_version: LP.login.personalizacionLeida), so no cycle asks for those two things separately.
     What the server rejected is re-read only by id (routero_filas, cola().releer), without re-reading the company.
   - FIRST SYNC (compact, see COMPACT_SYNC.md): every opening starts from nothing, so it asks routero_sync_compacto for the
     current state (recent sales, every open balance, one stock aggregate per variant) and then continues with
     routero_cambios_desde from the snapshot revision. Older history loads on demand (loadHistory).
   - Triggers (events only, no polling): on opening, with every write, when the connection returns, when the tab becomes
     visible again, with the Realtime signal (routero_senal) and when the indicator is tapped.
     If the server refuses the live channel (its plan's limit of open devices), the indicator says so until it comes back.
     One timer exists, resendWhenWaitEnds: only for this person's own unsent work after the server refused it for being
     overloaded, because no event tells a device that the server has room again. Without unsent work it is never set.
     There is ONE Realtime subscription: other screens (the dashboard) hook in with alSenal(fn).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.syncEntidad = (function () {
  "use strict";
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var TIMEOUT = 15000,
    PAGE = 200,
    MAX_PAGES = 200;
  var retries = LP.util.createRetries({ base: 20000 });
  var open = false,
    blocked = "",
    running = null,
    again = false,
    channel = null,
    lastError = "",
    cycleError = null,
    read = {}, // company|user → true when the first server read finished in this tab
    companyChannel = "",
    liveOff = false, // the server refused or closed the live channel: other people's changes no longer arrive by themselves
    offline = false;
  // Compact first sync (COMPACT_SYNC.md). RECENT_DAYS is the product choice of what "recent" means: every report preset
  // (today, this week, this month, last month: at most 62 days back) stays complete; older periods show a notice and a button.
  var RECENT_DAYS = 90,
    COMPACT_PAGE = 2000;
  var latePage = null,
    loading = { movimientos: null, historial: null };
  var text = "",
    resendTimer = 0;

  function D() {
    return LP.datos;
  }
  function uuid() {
    return window.crypto.randomUUID();
  }
  function session() {
    return LP.login && LP.login.activo && LP.login.sesion ? LP.login.sesion() : null;
  }
  function supabaseClient() {
    return LP.login && LP.login.cliente ? LP.login.cliente() : null;
  }
  function now() {
    return new Date().toISOString();
  }
  function queue() {
    return D().cola();
  }
  function integer(n) {
    return Math.round(Number(n) || 0);
  }

  /** Is the per-entity queue in use? Only with a Routero session, IndexedDB, a single window and this device's company. */
  function active() {
    var s = session();
    if (!s || blocked || !D()) return false;
    var c = queue();
    return !!c && !(c.empresaId && c.empresaId !== s.empresaId);
  }
  /** Session + client ready to talk to the server, or null. */
  function ctx() {
    var s = session(),
      sb = supabaseClient();
    if (!s || !sb || !active()) return null;
    return { sb: sb, empresaId: s.empresaId, usuarioId: s.usuarioId, rol: s.rol };
  }
  function link() {
    var s = session(),
      c = queue();
    if (!s || !c) return;
    if (!c.empresaId) {
      c.empresaId = s.empresaId;
      c.usuarioId = s.usuarioId;
    }
  }

  /* ------------------------------------------------------------------
     Indicador visible
     ------------------------------------------------------------------ */
  function accounts() {
    var c = queue(),
      r = { pendientes: 0, conflictos: 0, rechazadas: 0, ajenas: 0, soloLocal: 0 };
    if (!c) return r;
    var s = session();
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
  var hasDanger = false;
  function computeText() {
    var s = session(),
      c = accounts();
    if (!s) return "";
    if (blocked) return LP.t("sy.1") + " " + blocked;
    var cola0 = queue();
    if (cola0 && cola0.empresaId && cola0.empresaId !== s.empresaId) return LP.t("sy.2");
    var parts = [];
    hasDanger = !!(c.conflictos || c.rechazadas);
    if (c.conflictos) parts.push(LP.t.plural("sy.conf", c.conflictos) + " " + LP.t("sy.3"));
    if (c.rechazadas) parts.push(LP.t.plural("sy.rech", c.rechazadas) + " " + LP.t("sy.3"));
    if (c.pendientes) parts.push(LP.t("sy.pend", { n: c.pendientes }));
    if (c.ajenas) parts.push(c.ajenas + " " + LP.t("sy.4"));
    if (c.soloLocal) parts.push(LP.t("sy.5") + " " + c.soloLocal); // changes Routero doesn't save yet: "Synced" isn't shown
    if (LP.legal && LP.legal.cuentas) {
      var le = LP.legal.cuentas();
      if (le.pendientes) parts.push(LP.t("sy.6") + " " + le.pendientes);
      if (le.rechazadas) parts.push(LP.t("sy.7") + " " + le.rechazadas);
    }
    if (offline || lastError) parts.unshift(LP.t("sy.8"));
    else if (liveOff && navigator.onLine !== false) parts.push(LP.t("sy.live"));
    return parts.length ? parts.join(" · ") : LP.t("sync.d");
  }
  function show() {
    text = computeText();
    if (typeof document === "undefined") return;
    var button = document.getElementById("sync-chip"),
      output = document.getElementById("sync-status");
    if (button) {
      button.textContent = text;
      button.classList.toggle("peligro", hasDanger);
    }
    if (output) output.textContent = text + (lastError ? " · " + lastError : "");
  }

  /** Changes Routero can't save on the server yet (they stay only on this device). */
  function localOnly(type, notice) {
    var c = queue();
    if (!c) return;
    c.soloLocal[type] = (c.soloLocal[type] || 0) + 1;
    if (notice) userNotice(notice);
  }

  /* ------------------------------------------------------------------
     Operaciones
     ------------------------------------------------------------------ */
  function opsOf(entity, id) {
    return queue().ops.filter(function (o) {
      return o.entidad === entity && o.id === id;
    });
  }
  function lastOp(entity, id, action) {
    var l = opsOf(entity, id).filter(function (o) {
      return !action || o.accion === action;
    });
    return l.length ? l[l.length - 1] : null;
  }
  function createOp(action, entity, id, baseVersion, changes, dependsOn) {
    var s = session(),
      dep = [];
    (dependsOn || []).forEach(function (d) {
      if (d && dep.indexOf(d) < 0) dep.push(d);
    });
    var op = {
      op_id: uuid(),
      empresa_id: s.empresaId,
      usuario_id: s.usuarioId,
      accion: action,
      entidad: entity,
      id: id,
      version_base: baseVersion,
      cambios: changes,
      depende_de: dep,
      estado: "pendiente",
      intentos: 0,
      creada: now(),
    };
    link();
    return D().encolarOp(op);
  }
  function idOp(o) {
    return o ? o.op_id : null;
  }

  /* ---- clientes ---- */
  /** Text columns of a customer: wire key, JS field, maximum length (docs/SYNC_FIELDS_2026-12-03.md). */
  var CUSTOMER_TEXTS = [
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
  var CUSTOMER_STATES = ["Activo", "Nuevo", "En Pausa", "Inactivo"];
  var CUSTOMER_FIELDS = CUSTOMER_TEXTS.map(function (t) {
    return t[0];
  }).concat(["estado_cliente", "dias_fijos", "activo", "chofer_preferido", "precios_especiales", "campos"]);
  function txtRec(v, max) {
    return trim(String(v === undefined || v === null ? "" : v).trim(), max);
  }
  function validDays(v) {
    var r = [];
    (Array.isArray(v) ? v : []).forEach(function (d) {
      d = Number(d);
      if (Number.isInteger(d) && d >= 1 && d <= 7 && r.indexOf(d) < 0 && r.length < 7) r.push(d);
    });
    return r;
  }
  /** Custom field values (js/28-fields.js): they only travel when there is one or there already was one (so a record without them generates no changes). */
  function customFields(reg, remote) {
    var v = reg.campos && typeof reg.campos === "object" ? reg.campos : {};
    return Object.keys(v).length || (remote && remote.campos !== undefined) ? JSON.parse(JSON.stringify(v)) : undefined;
  }
  function customerFields(c) {
    var r = {};
    CUSTOMER_TEXTS.forEach(function (t) {
      r[t[0]] = txtRec(c[t[1]], t[2]);
    });
    r.estado_cliente = CUSTOMER_STATES.indexOf(c.estadoCliente) >= 0 ? c.estadoCliente : "Activo";
    r.dias_fijos = validDays(c.diasFijos);
    r.activo = r.estado_cliente !== "Inactivo";
    r.chofer_preferido = UUID.test(c.choferPreferido || "") ? c.choferPreferido : null;
    if (LP.permisos ? LP.permisos.puede("catalogo:editar") : session().rol === "dueno")
      r.precios_especiales = JSON.parse(JSON.stringify(c.preciosEspeciales || {}));
    var cp = customFields(c, c.remoto);
    if (cp !== undefined) r.campos = cp;
    return r;
  }
  function fieldsDiff(current, base, keys) {
    var d = {},
      n = 0;
    keys.forEach(function (k) {
      if (current[k] !== undefined && (!base || JSON.stringify(current[k]) !== JSON.stringify(base[k]))) {
        d[k] = current[k];
        n++;
      }
    });
    return n ? d : null;
  }
  function customerMap() {
    var m = (queue().mapa[session().empresaId] = queue().mapa[session().empresaId] || {});
    return (m.clientes = m.clientes || {});
  }
  /**
   * The placeholder customer "General public" (CL-0000) has ONE id in Routero per company, the same on every device: it is derived
   * from the company id. A random id per device created a new "General public" customer in Routero from each device.
   */
  var PUBLIC = "CL-0000";
  function fnv(textValue, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < textValue.length; i++) {
      h ^= textValue.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return ("00000000" + h.toString(16)).slice(-8);
  }
  function publicId(companyId) {
    var base = "routero:publico-general:" + companyId,
      hex = fnv(base, 2166136261) + fnv(base, 1540483477) + fnv(base, 2654435761) + fnv(base, 374761393);
    // RFC 4122 shape: version 8 (custom) and variant 10xx
    hex = hex.slice(0, 12) + "8" + hex.slice(13, 16) + ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17);
    return (
      hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20)
    );
  }
  /** The customer's id in Routero. An old customer (CL-1008…) gets its UUID and a create operation. */
  function remoteCustomer(c) {
    if (!c) return null;
    if (UUID.test(c.id)) return { id: c.id, dep: idOp(lastOp("clientes", c.id)) };
    var map = customerMap();
    if (c.id === PUBLIC && map[c.id] !== publicId(session().empresaId)) {
      map[c.id] = publicId(session().empresaId);
      if (c.version) return { id: map[c.id], dep: null }; // already read from Routero: nothing to create
    } else if (map[c.id]) return { id: map[c.id], dep: idOp(lastOp("clientes", map[c.id])) };
    var rid = c.id === PUBLIC ? map[c.id] : uuid();
    map[c.id] = rid;
    var fields = customerFields(c);
    var op = createOp("aplicar", "clientes", rid, 0, fields, []);
    c.remoto = fields;
    return { id: rid, dep: op.op_id };
  }
  function localCustomer(rid) {
    var s = session();
    if (s && rid === publicId(s.empresaId)) return PUBLIC;
    var map = customerMap();
    for (var k in map) if (map[k] === rid) return k;
    return rid;
  }
  function customerOp(c, newOne) {
    var fields = customerFields(c);
    if (newOne || (!UUID.test(c.id) && !customerMap()[c.id])) {
      if (newOne) {
        createOp("aplicar", "clientes", c.id, 0, fields, []);
        c.remoto = fields;
        return;
      }
      remoteCustomer(c); // old customer that was never uploaded: uploaded in full
      return;
    }
    var rid = UUID.test(c.id) ? c.id : customerMap()[c.id];
    var diff = fieldsDiff(fields, c.remoto, CUSTOMER_FIELDS);
    if (!diff) return;
    var prev = lastOp("clientes", rid);
    createOp("aplicar", "clientes", rid, prev ? null : c.version || 0, diff, [idOp(prev)]);
    c.remoto = Object.assign({}, c.remoto || {}, diff);
  }
  function customerDeactivateOp(c) {
    if (!c) return;
    var rid = UUID.test(c.id) ? c.id : customerMap()[c.id];
    if (!rid || !(c.version || lastOp("clientes", rid))) return; // never reached the server: nothing to remove
    var prev = lastOp("clientes", rid);
    createOp("aplicar", "clientes", rid, prev ? null : c.version, { activo: false }, [idOp(prev)]);
  }

  /* ---- productos ---- */
  function productFields(p) {
    var r = {
      nombre: String(p.nombre || ""),
      activo: p.activo !== false,
      foto: String(p.foto || ""),
      categoria: trim(p.categoria || "General", 120),
      notas: txtRec(p.notas, 500),
      aplica_soda_tax: p.aplicaSodaTax === true,
    };
    var cp = customFields(p, p.remoto);
    if (cp !== undefined) r.campos = cp;
    return r;
  }
  function productOp(p) {
    if (!UUID.test(p.id)) return localOnly("producto");
    var fields = productFields(p);
    var prev = lastOp("productos", p.id);
    if (!p.version && !prev) {
      createOp("aplicar", "productos", p.id, 0, fields, []);
      p.remoto = fields;
    } else {
      var diff = fieldsDiff(fields, p.remoto, [
        "nombre",
        "activo",
        "foto",
        "categoria",
        "notas",
        "aplica_soda_tax",
        "campos",
      ]);
      if (diff) {
        createOp("aplicar", "productos", p.id, prev ? null : p.version, diff, [idOp(prev)]);
        p.remoto = Object.assign({}, p.remoto || {}, diff);
      }
    }
    variantsOp(p);
  }
  /** Permanent deletion of a product (routero_producto_borrar): its presentations and movements go with it. Depends on everything
      pending for the product and its presentations, so a create not yet sent arrives before its deletion. If it never reached the
      server and nothing is queued, there's nothing to delete there. */
  function productDeleteOp(p) {
    if (!UUID.test(p.id)) return;
    var deps = [idOp(lastOp("productos", p.id))];
    (p.variantes || []).forEach(function (v) {
      deps.push(idOp(lastOp("variantes", v.id)));
    });
    var pendingOnes = deps.filter(Boolean);
    if (!p.version && !pendingOnes.length) return;
    createOp("producto.borrar", "productos", p.id, 1, {}, pendingOnes);
  }

  /* ---- variants: create/edit presentations, price per case and cost (owner only; routero_variante_guardar) ---- */
  var VARIANT_FIELDS = [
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
  function numberOrNull(n) {
    return n === null || n === undefined || n === "" || isNaN(Number(n)) ? null : Number(n);
  }
  /** The local variant as comparable flat fields. Only the owner knows (and sends) the cost. */
  function flatVariant(v, withCost) {
    var pl = {
      activo: v.activo !== false,
      precio_centavos: v.sinPrecio || numberOrNull(v.precio) === null ? null : integer(v.precio),
      tamano: trim(v.tamano, 120),
      sabor: trim(v.sabor, 120),
      unidades: v.unidades ? integer(v.unidades) : null,
      oz: numberOrNull(v.oz),
      sku: trim(v.sku, 120),
      minimo: integer(v.minimo),
      foto: String(v.foto || ""),
    };
    if (withCost && numberOrNull(v.costo) !== null) pl.costo_centavos = integer(v.costo);
    return pl;
  }
  /** Flat fields → the RPC's shape: activo, precio and costo go loose; the rest, inside datos. */
  function variantChanges(flat, id, productId) {
    var c = { id: id },
      data = {},
      has = false;
    if (productId) c.producto_id = productId;
    Object.keys(flat).forEach(function (k) {
      if (k === "activo" || k === "precio_centavos" || k === "costo_centavos") c[k] = flat[k];
      else {
        data[k] = flat[k];
        has = true;
      }
    });
    if (has) c.datos = data;
    return c;
  }
  function variantsOp(p) {
    var s = session(),
      before = D().producto(p.id),
      ids = {};
    var list = (p.variantes || []).filter(function (v) {
      ids[v.id] = true;
      return true;
    });
    // presentations that already existed in Routero and are gone: deleted (routero_variante_borrar, with their movements); one that already
    // has sales is deactivated, because the history still references it
    // (a pack created here whose creation is still queued counts too: its delete waits for the creation and follows it)
    var removed =
      before && before !== p
        ? before.variantes.filter(function (v) {
            return !ids[v.id] && UUID.test(v.id) && (v.remota || lastOp("variantes", v.id));
          })
        : [];
    var hasWork =
      removed.length ||
      list.some(function (v) {
        var pl = flatVariant(v, s.rol === "dueno");
        return (
          UUID.test(v.id) && (!(v.remota || lastOp("variantes", v.id)) || fieldsDiff(pl, v.remoto, Object.keys(pl)))
        );
      });
    if (!hasWork) return;
    if (!(LP.permisos ? LP.permisos.puede("catalogo:editar") : s.rol === "dueno"))
      return localOnly("variante", LP.t("sy.9"));
    var productDep = idOp(lastOp("productos", p.id));
    removed.forEach(function (v) {
      var prev = lastOp("variantes", v.id);
      if (D().variantWithSales(v.id))
        createOp("variante.guardar", "variantes", v.id, prev ? null : v.version || 0, { id: v.id, activo: false }, [
          idOp(prev),
        ]);
      else createOp("variante.borrar", "variantes", v.id, 1, {}, [idOp(prev)]);
    });
    list.forEach(function (v) {
      if (!UUID.test(v.id)) return localOnly("variante");
      var flat = flatVariant(v, true),
        prev = lastOp("variantes", v.id);
      if (!v.remota && !prev) {
        // create: depends on the product existing
        createOp("variante.guardar", "variantes", v.id, 0, variantChanges(flat, v.id, p.id), [productDep]);
        v.remoto = flat;
        return;
      }
      var diff = fieldsDiff(flat, v.remoto, Object.keys(flat));
      if (!diff) return;
      createOp("variante.guardar", "variantes", v.id, prev ? null : v.version || 0, variantChanges(diff, v.id, null), [
        idOp(prev),
      ]);
      v.remoto = Object.assign({}, v.remoto || {}, diff);
    });
  }

  /* ---- company settings: time zone, currency, driver assignment and every value of the Settings screens ---- */
  function inRange(n, min, max, def) {
    n = Math.round(Number(n));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  }
  function rangeNum(n, min, max) {
    n = Number(n);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  }
  function textList(v, max) {
    var r = [];
    (Array.isArray(v) ? v : []).forEach(function (t) {
      if (typeof t === "string" && r.length < max) r.push(txtRec(t, 120));
    });
    return r;
  }
  function printPair(o, min, max, def) {
    o = o && typeof o === "object" ? o : {};
    return { 3: inRange(o[3], min[0], max[0], def[0]), 4: inRange(o[4], min[1], max[1], def[1]) };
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
        col = printPair(i.columnas, [20, 20], [80, 100], [42, 60]),
        pun = printPair(i.puntos, [120, 120], [832, 832], [576, 832]);
      // receipt printing defaults of the company; the printing method and paper are each person's preference (LP.prefs)
      w.recibo = {
        copias: inRange(i.copias, 1, 5, 1),
        corte: txtRec(i.corte, 20),
        mostrar_firma: i.mostrarFirma !== false,
        columnas: { 3: col[3], 4: col[4] },
        puntos: { 3: pun[3], 4: pun[4] },
      };
    }
    if (c.impuestos && typeof c.impuestos === "object") {
      var t = c.impuestos;
      w.impuestos = {
        iva_pct: rangeNum(t.ivaPct, 0, 30),
        iva_activo: t.ivaActivo === true,
        soda_centavos_oz: rangeNum(t.sodaCentavosOz, 0, 10),
        soda_activo: t.sodaActivo === true,
        soda_nombre: txtRec(t.sodaNombre, 60),
      };
    }
    if (typeof c.controlarInventario === "boolean") w.controlar_inventario = c.controlarInventario;
    if (Array.isArray(c.vendedores)) w.vendedores = textList(c.vendedores, 200);
    if (Array.isArray(c.zonas)) w.zonas = textList(c.zonas, 200);
    if (c.diasPorZona && typeof c.diasPorZona === "object") {
      w.dias_por_zona = {};
      Object.keys(c.diasPorZona)
        .slice(0, 200)
        .forEach(function (z) {
          w.dias_por_zona[z] = validDays(c.diasPorZona[z]);
        });
    }
    if (Array.isArray(c.diasReparto)) w.dias_reparto = validDays(c.diasReparto);
    if (typeof c.margenPorCaja === "number") w.margen_por_caja_centavos = inRange(c.margenPorCaja, 0, 100000000, 0);
    if (typeof c.pedidoMinimoCajas === "number") w.pedido_minimo_cajas = inRange(c.pedidoMinimoCajas, 0, 100000, 0);
    if (Array.isArray(c.tiposCliente)) w.tipos_cliente = textList(c.tiposCliente, 200);
    if (Array.isArray(c.categorias)) w.categorias = textList(c.categorias, 500);
    return w;
  }
  function opConfig(c) {
    var s = session(),
      co = s.empresaId,
      v = (queue().versiones[co] = queue().versiones[co] || {});
    var fields = {};
    if (typeof c.zonaHoraria === "string" && c.zonaHoraria) fields.zona_horaria = c.zonaHoraria;
    if (typeof c.moneda === "string" && c.moneda) fields.moneda = c.moneda;
    if (c.asignacionChofer === "ruta_diaria" || c.asignacionChofer === "fijo_por_cliente")
      fields.asignacion_chofer = c.asignacionChofer;
    Object.assign(fields, configAWire(c));
    // The company's settings travel only after the first read of the company (the server's row is the base the diff is taken
    // against; before it, the sign-in path saves the brand locally and that must not overwrite the server) and only when this
    // person may edit them. Every company has its config row (crear_empresa), so the version is always known after that read.
    var leida = !!read[co + "|" + s.usuarioId],
      can = !LP.permisos || LP.permisos.puede("config:empresa");
    var diff = leida && can ? fieldsDiff(fields, v.configRemoto || {}, Object.keys(fields)) : null;
    if (diff) {
      var prev = lastOp("config", co);
      createOp("aplicar", "config", co, prev ? null : v.config === undefined ? null : v.config, diff, [idOp(prev)]);
      v.configRemoto = Object.assign({}, v.configRemoto || {}, diff);
    }
    opBases(c); // bases first: a truck that picks them depends on their creation
    trucksOp(c);
  }

  /* ---- company bases: departure and parking (routero_base_guardar; config:empresa or camiones:editar). No deletion: they're deactivated ---- */
  function baseFields(b) {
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
  function knownBases() {
    var m = (queue().mapa[session().empresaId] = queue().mapa[session().empresaId] || {});
    return (m.bases = m.bases || {});
  }
  function canBases() {
    if (LP.permisos && LP.permisos.puede)
      return LP.permisos.puede("camiones:editar") || LP.permisos.puede("config:empresa");
    return session().rol === "dueno" || session().rol === "despacho";
  }
  function opBases(c) {
    var known = knownBases(),
      list = c.bases || [];
    if (!list.length && !Object.keys(known).length) return;
    if (!canBases()) return;
    list.forEach(function (b) {
      // base from before sign-in (local id): gets its UUID and the trucks that use it follow it
      if (UUID.test(b.id)) return;
      var newOne = uuid();
      (c.camiones || []).forEach(function (cam) {
        if (cam.baseSalidaId === b.id) cam.baseSalidaId = newOne;
        if (cam.baseEstacionamientoId === b.id) cam.baseEstacionamientoId = newOne;
      });
      b.id = newOne;
    });
    var changes = [];
    list.forEach(function (b) {
      var fields = baseFields(b),
        newOne = !(b.id in known) && !lastOp("bases", b.id);
      var diff = newOne ? fields : fieldsDiff(fields, b.remoto, Object.keys(fields));
      if (diff) changes.push({ b: b, campos: fields, dif: diff, nueva: newOne });
    });
    // those releasing a default go first: the server removes it from the previous one by itself when another takes it
    var loose = function (x) {
      return x.dif.defecto_salida === false || x.dif.defecto_estacionamiento === false ? 0 : 1;
    };
    changes.sort(function (x, y) {
      return loose(x) - loose(y);
    });
    changes.forEach(function (x) {
      var b = x.b,
        prev = lastOp("bases", b.id);
      if (x.nueva) {
        createOp("base.guardar", "bases", b.id, 0, Object.assign({ id: b.id }, x.campos), []);
        b.remoto = x.campos;
        known[b.id] = 0;
        return;
      }
      createOp("base.guardar", "bases", b.id, prev ? null : known[b.id] || 0, Object.assign({ id: b.id }, x.dif), [
        idOp(prev),
      ]);
      b.remoto = Object.assign({}, b.remoto || {}, x.dif);
    });
  }

  /* ---- trucks: name, capacity, assigned driver and removal (routero_camion_guardar; owner and dispatch) ---- */
  function truckFields(cam) {
    var r = {
      nombre: String(cam.nombre || ""),
      capacidad: integer(cam.capacidad),
      chofer_id: UUID.test(cam.choferId || "") ? cam.choferId : null,
      activo: true,
    };
    // departure and parking bases (null = the company's default). They only travel if one is chosen or one was there and was removed
    [
      ["base_salida_id", "baseSalidaId"],
      ["base_estacionamiento_id", "baseEstacionamientoId"],
    ].forEach(function (k) {
      var v = UUID.test(cam[k[1]] || "") ? cam[k[1]] : null;
      if (v || (cam.remoto && cam.remoto[k[0]])) r[k[0]] = v;
    });
    return r;
  }
  /** Truck versions known by the server (to remove one that's no longer in the local list). */
  function knownTrucks() {
    var m = (queue().mapa[session().empresaId] = queue().mapa[session().empresaId] || {});
    return (m.camiones = m.camiones || {});
  }
  function trucksOp(c) {
    var s = session(),
      known = knownTrucks(),
      list = c.camiones || [];
    if (!list.length && !Object.keys(known).length) return;
    if (s.rol !== "dueno" && s.rol !== "despacho") return;
    var driverChanges = {};
    list.forEach(function (cam) {
      if (!UUID.test(cam.id)) return; // old truck: activated from Settings → Trucks
      var fields = truckFields(cam),
        prev = lastOp("camiones", cam.id);
      var fromBases = [fields.base_salida_id, fields.base_estacionamiento_id].map(function (b) {
        return b ? idOp(lastOp("bases", b)) : null;
      });
      if (!(cam.id in known) && !prev) {
        createOp("camion.guardar", "camiones", cam.id, 0, Object.assign({ id: cam.id }, fields), fromBases);
        cam.remoto = fields;
        known[cam.id] = 0;
        return;
      }
      var diff = fieldsDiff(fields, cam.remoto, Object.keys(fields));
      if (!diff) return;
      createOp(
        "camion.guardar",
        "camiones",
        cam.id,
        prev ? null : known[cam.id] || 0,
        Object.assign({ id: cam.id }, diff),
        [idOp(prev)].concat(fromBases)
      );
      if ("chofer_id" in diff) driverChanges[cam.id] = cam;
      cam.remoto = Object.assign({}, cam.remoto || {}, diff);
    });
    Object.keys(known).forEach(function (id) {
      // removed from the list: deactivated in Routero
      if (
        list.some(function (x) {
          return x.id === id;
        })
      )
        return;
      var prev = lastOp("camiones", id);
      createOp("camion.guardar", "camiones", id, prev ? null : known[id] || 0, { id: id, activo: false }, [idOp(prev)]);
      delete known[id];
    });
    // routes from today on of a truck whose driver changed go to the new driver (the server reassigns route by route)
    var today = LP.util && LP.util.hoy ? LP.util.hoy() : now().slice(0, 10),
      ids = companyRoutes();
    Object.keys(ids).forEach(function (key) {
      var parts = key.split("|"),
        cam = driverChanges[parts[1]];
      if (cam && parts[0] >= today) routeOp(parts[0], cam.id, cam);
    });
  }

  /** The company's active drivers to pick the truck's one. Offline: the last known list. */
  async function drivers() {
    var c = ctx(),
      m = queue() && session() ? (queue().mapa[session().empresaId] = queue().mapa[session().empresaId] || {}) : null;
    if (!c) return m && m.choferes ? m.choferes : [];
    try {
      var l = await rpc(c, "routero_choferes", { p_empresa: c.empresaId });
      if (Array.isArray(l)) {
        m.choferes = l;
        await D().guardarAhora();
      }
    } catch (e) {
      /* offline: the last list remains */
    }
    return m.choferes || [];
  }

  /* ---- inventory: receipts, adjustments and returns (routero_inventario_registrar; owner and dispatch) ---- */
  /** movs = local movements already created (with UUID). All or nothing: if any presentation doesn't exist in Routero it stays local only. */
  function inventoryOp(type, moves, note, counts) {
    var s = session(),
      lines = [],
      dep = [];
    if (s.rol !== "dueno" && s.rol !== "despacho") return localOnly("inventario");
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i],
        u = integer(m.cajas);
      if (!UUID.test(m.id) || !remoteVariant(m.varianteId)) return localOnly("inventario");
      if (!u) continue; // an adjustment with no difference moves nothing
      var l = { id: m.id, variante_id: m.varianteId, unidades: u };
      if (counts && counts[m.id] !== undefined) l.conteo = integer(counts[m.id]);
      lines.push(l);
      dep.push(idOp(lastOp("variantes", m.varianteId)));
    }
    if (!lines.length) return;
    var changes = { tipo: type, lineas: lines };
    if (note) changes.nota = trim(note, 300);
    createOp("inventario.registrar", "movimientos", lines[0].id, 0, changes, dep);
  }

  /* ---- sales, collections and voids ---- */
  /** Does the variant exist in Routero or is its create in the queue (the sale or the inventory wait for that create)? */
  function remoteVariant(id) {
    var x = D().variante(id);
    return !!(x && UUID.test(id) && (x.variante.remota || lastOp("variantes", id)));
  }
  function trim(t, n) {
    t = String(t || "");
    return t.length > n ? t.slice(0, n) : t;
  }

  /** Sale confirmed at the POS → routero_venta_confirmar (header + lines + inventory + initial collection). */
  function saleOp(v, payment) {
    var NOTICE = LP.t("sy.a");
    if (v.tipo !== "venta") return localOnly("cotizacion");
    if (!UUID.test(v.id)) return localOnly("venta", NOTICE);
    var customer = D().cliente(v.clienteId),
      cr = remoteCustomer(customer);
    if (!cr) return localOnly("venta", NOTICE);
    var lines = [],
      depVar = [];
    for (var i = 0; i < v.lineas.length; i++) {
      var l = v.lineas[i],
        qty = integer(l.cajas),
        price = integer(l.precio);
      if (!UUID.test(l.id || "") || !remoteVariant(l.varianteId) || qty < 1 || price < 0)
        return localOnly("venta", NOTICE);
      depVar.push(idOp(lastOp("variantes", l.varianteId))); // a new presentation waits until it exists in Routero
      lines.push({
        id: l.id,
        variante_id: l.varianteId,
        cantidad: qty,
        precio_centavos: price,
        datos: {
          productoId: l.productoId,
          descripcion: trim(l.descripcion, 300),
          unidades: l.unidades || null,
          oz: l.oz || null,
          aplicaSodaTax: !!l.aplicaSodaTax,
          especial: !!l.especial,
          sku: trim(l.sku, 60),
        },
      });
    }
    var changes = {
      id: v.id,
      cliente_id: cr.id,
      lineas: lines,
      descuento_centavos: integer(v.descuento),
      cargos_centavos: integer(v.otrosCargos) + integer(v.iva) + integer(v.sodaTax),
      datos: {
        fecha: v.fecha,
        cliente: v.cliente,
        vendedor: v.vendedor,
        iva: integer(v.iva),
        sodaTax: integer(v.sodaTax),
        otrosCargos: integer(v.otrosCargos),
        descuentoModo: v.descuentoModo,
        descuentoValor: v.descuentoValor || 0,
        notas: trim(v.notas, 2000),
      },
    };
    if (payment && payment.monto > 0) {
      changes.pago = {
        id: payment.id,
        monto_centavos: integer(payment.monto),
        datos: {
          metodo: payment.metodo,
          referencia: trim(payment.referencia, 200),
          vendedor: payment.vendedor,
          fecha: payment.fecha,
          recibido: payment.recibido || null,
          cambio: payment.cambio || null,
        },
      };
      payment.enRoutero = true;
    }
    // The stop goes INSIDE the sale (ruta:editar isn't needed: the seller also assigns their truck): the server looks up the route
    // of that truck and day (or creates it) and adds the stop at the end. Without a Routero truck or driver, the delivery stays local.
    var cam = v.entrega && v.entrega.camionId ? truck(v.entrega.camionId) : null;
    if (cam && UUID.test(cam.id) && UUID.test(cam.choferId || "")) {
      var ids = companyRoutes(),
        key = routeKey(v.entrega.fecha, cam.id);
      var routeId = (ids[key] = ids[key] || uuid());
      var pid = (v.entrega.paradaId = uuid());
      changes.asignar = {
        ruta_id: routeId,
        camion_id: cam.id,
        chofer_id: cam.choferId,
        fecha: v.entrega.fecha,
        parada_id: pid,
      };
    }
    createOp("venta.confirmar", "ventas", v.id, 0, changes, [cr.dep].concat(depVar));
    v.enRoutero = true;
  }

  /** Balance collection → one routero_abono_registrar operation per ticket it's applied to. */
  function creditsOp(p) {
    var used = 0;
    p.aplicaciones.forEach(function (a, i) {
      var v = D().venta(a.ventaId);
      if (!v || !v.enRoutero || !UUID.test(p.id)) return;
      var paymentId = (a.pagoId = i === 0 ? p.id : uuid());
      var prev = lastOp("ventas", v.id, "venta.confirmar");
      createOp(
        "abono.registrar",
        "pagos",
        paymentId,
        0,
        {
          id: paymentId,
          venta_id: v.id,
          monto_centavos: integer(a.monto),
          datos: {
            metodo: p.metodo,
            referencia: trim(p.referencia, 200),
            nota: trim(p.nota, 300),
            vendedor: p.vendedor,
            fecha: p.fecha,
            cobro_id: p.id,
          },
        },
        [idOp(prev)]
      );
      used++;
    });
    if (used) p.enRoutero = true;
    else localOnly("cobro");
  }

  function voidOp(v, reason) {
    var m = String(reason || "").trim();
    if (m.length < 5) throw new Error(LP.t("sy.b"));
    // the void waits for the sale and for its collections not yet sent
    var dep = [idOp(lastOp("ventas", v.id, "venta.confirmar"))];
    queue().ops.forEach(function (o) {
      if (o.accion === "abono.registrar" && o.cambios.venta_id === v.id) dep.push(o.op_id);
    });
    createOp("venta.anular", "ventas", v.id, 0, { motivo: trim(m, 500) }, dep);
  }

  /* ---- routes and stops ---- */
  var STOP_STATE = {
    pendiente: "pendiente",
    en_camino: "en_camino",
    entregado: "entregada",
    no_entregado: "incidencia",
  };
  function routeKey(date, truckId) {
    return date + "|" + truckId;
  }
  function companyRoutes() {
    var e = session().empresaId;
    return (queue().rutaIds[e] = queue().rutaIds[e] || {});
  }
  function truck(id) {
    var l = D().config().camiones || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  /** The ordered list of stops of (date, truck) → routero_ruta_guardar. Without a Routero truck/driver it stays local. */
  function routeOp(date, truckId, camObj, afterOf) {
    if (LP.permisos && LP.permisos.puede && !LP.permisos.puede("ruta:editar")) return; // building routes belongs to whoever has ruta:editar; the server would reject it
    var cam = truckId ? camObj || truck(truckId) : null;
    if (!cam || !UUID.test(cam.id) || !UUID.test(cam.choferId || "")) return; // without a Routero truck or driver: the route stays local
    var ids = companyRoutes(),
      key = routeKey(date, truckId),
      known = !!ids[key];
    var routeId = (ids[key] = ids[key] || uuid());
    var stops = [],
      dep = (afterOf || []).slice();
    D()
      .paradas(date, truckId)
      .forEach(function (v) {
        if (!v.enRoutero || !v.entrega) return;
        var pid = v.entrega.paradaId,
          reg = pid && queue().paradas[pid];
        if (!pid || (reg && reg.rutaId !== routeId)) pid = v.entrega.paradaId = uuid(); // a stop belongs to a single route
        stops.push({ id: pid, venta_id: v.id });
        dep.push(idOp(lastOp("ventas", v.id, "venta.confirmar")));
      });
    var reg0 = queue().rutas[routeId];
    var changes = { id: routeId, camion_id: cam.id, chofer_id: cam.choferId, fecha: date, paradas: stops };
    var prev = lastOp("rutas", routeId);
    if (prev && prev.estado === "pendiente" && !prev.intentos) {
      // hasn't left the device yet: merged with the previous one
      prev.cambios = changes;
      dep.concat(prev.depende_de).forEach(function (d) {
        if (d && prev.depende_de.indexOf(d) < 0) prev.depende_de.push(d);
      });
      return;
    }
    dep.push(idOp(prev));
    // a route already known but whose version hasn't arrived yet (created by a sale with an assignment) waits for the read
    createOp("ruta.guardar", "rutas", routeId, prev ? null : reg0 ? reg0.version : known ? null : 0, changes, dep);
  }
  /** Change to a delivery: the route (if the day/truck/order changed) and the stop's status. */
  function deliveryOp(v, before, changes) {
    if (!v.enRoutero || !v.entrega) return;
    var e = v.entrega;
    if (e.fecha !== before.fecha || e.camionId !== before.camionId || changes.orden !== undefined) {
      // first it's TAKEN OUT of the old route and then put in the new one (a sale is in a single pending stop)
      var exited = null;
      if (before.camionId && (e.fecha !== before.fecha || e.camionId !== before.camionId)) {
        routeOp(before.fecha, before.camionId);
        exited = lastOp("rutas", companyRoutes()[routeKey(before.fecha, before.camionId)]);
      }
      routeOp(e.fecha, e.camionId, null, exited ? [exited.op_id] : []);
    }
    if (changes.estado !== undefined && e.paradaId) {
      var state = STOP_STATE[changes.estado];
      if (!state) return;
      var pid = e.paradaId,
        prev = lastOp("paradas", pid),
        lastRouteSave = null;
      queue().ops.forEach(function (o) {
        if (
          o.accion === "ruta.guardar" &&
          o.cambios.paradas.some(function (p) {
            return p.id === pid;
          })
        )
          lastRouteSave = o;
      });
      var data = { estado: state };
      if (state === "entregada" && changes.recibidoPor !== undefined) {
        data.recibido_por = changes.recibidoPor;
        data.entregado_en = e.entregadoEn;
        if (changes.firma !== undefined) {
          data.firma = changes.firma;
          data.firma_nombre = changes.firma ? changes.firmaNombre || changes.recibidoPor : "";
        }
      }
      createOp("aplicar", "paradas", pid, null, data, [idOp(prev), idOp(lastRouteSave)]);
    }
  }

  /* ------------------------------------------------------------------
     Sending
     ------------------------------------------------------------------ */
  var ACTIONS = {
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

  async function rpc(c, name, args) {
    var r = await c.sb.rpc(name, args).abortSignal(AbortSignal.timeout(TIMEOUT));
    if (r && r.error) {
      var e = new Error(r.error.message || LP.t("sy.c"));
      e.code = r.error.code || "";
      e.status = r.status || 0;
      throw e;
    }
    return r ? r.data : null;
  }
  /** Final rejection by the server (business rule, permissions, shape): not retried. */
  function isRejection(e) {
    return /^(22|23)\d{3}$/.test(e.code) || e.code === "42501" || e.code === "P0001";
  }
  function isNetwork(e) {
    return !e.code || e.status >= 500 || LP.util.isOverload(e);
  }
  function requestSession() {
    if (LP.login && LP.login.reautenticar) LP.login.reautenticar();
    var e = new Error(LP.t("sy.d"));
    e.code = "AUTH_REQUIRED";
    return e;
  }
  async function verifySession(c) {
    // Old simulated clients have no Auth; the production client always includes it.
    if (!c.sb.auth || !c.sb.auth.getSession) return;
    var r = await c.sb.auth.getSession(),
      s = r.data && r.data.session;
    if (r.error) {
      if (r.error.status >= 400 && r.error.status < 500 && r.error.status !== 429) throw requestSession();
      throw r.error;
    }
    if (!s || !s.user || s.user.id !== c.usuarioId) throw requestSession();
    var current = ctx();
    if (!current || current.empresaId !== c.empresaId || current.usuarioId !== c.usuarioId) throw requestSession();
  }

  function bloqueada(op) {
    var c = queue();
    return op.depende_de.some(function (d) {
      return c.ops.some(function (o) {
        return o.op_id === d;
      });
    });
  }
  /** Current version of the entity (for operations that depended on an earlier one). undefined if not known yet. */
  function currentVersion(op) {
    var c = queue(),
      co = op.empresa_id;
    if (op.entidad === "clientes") {
      var cl = D().cliente(localCustomer(op.id));
      return cl && cl.version;
    }
    if (op.entidad === "productos") {
      var p = D().producto(op.id);
      return p && p.version;
    }
    if (op.entidad === "config") {
      return (c.versiones[co] || {}).config;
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
      var kb = ((c.mapa[co] || {}).bases || {})[op.id];
      return typeof kb === "number" && kb > 0 ? kb : undefined;
    }
    if (op.entidad === "camiones") {
      var k = ((c.mapa[co] || {}).camiones || {})[op.id];
      return typeof k === "number" && k > 0 ? k : undefined;
    }
    return undefined;
  }

  /** Customer/product operations carrying custom field values: the server validates them against the company's definitions. */
  function hasFields(op) {
    return (
      op.accion === "aplicar" &&
      (op.entidad === "clientes" || op.entidad === "productos") &&
      !!op.cambios &&
      op.cambios.campos !== undefined
    );
  }
  var MAX_FIELD_RETRIES = 3;
  /** Rejected by custom field validation (migration 000700: 22023 "custom-field"), with retries available. */
  function fieldsRejection(op) {
    return (
      op.estado === "rechazada" &&
      hasFields(op) &&
      /custom-field/i.test(op.error || "") &&
      (op.reintentosCampos || 0) < MAX_FIELD_RETRIES
    );
  }
  /**
   * The company's definitions changed (this device's customization was uploaded or another's arrived): operations
   * rejected for custom fields are retried, with a new op_id and up to MAX_FIELD_RETRIES times each.
   */
  async function definitionsChanged() {
    var s = session(),
      c = queue();
    if (!s || !c) return 0;
    var n = 0;
    c.ops.forEach(function (op) {
      if (op.empresa_id !== s.empresaId || op.usuario_id !== s.usuarioId || !fieldsRejection(op)) return;
      var old = op.op_id,
        newOne = uuid();
      op.op_id = newOne;
      op.estado = "pendiente";
      op.intentos = 0;
      op.reintentosCampos = (op.reintentosCampos || 0) + 1;
      delete op.respuesta;
      delete op.error;
      c.ops.forEach(function (o) {
        o.depende_de = o.depende_de.map(function (d) {
          return d === old ? newOne : d;
        });
      });
      n++;
    });
    if (!n) return 0;
    show();
    sync();
    return n;
  }

  async function send(c) {
    if (LP.suscripciones && LP.suscripciones.soloLectura()) return 0;
    var views = {},
      expect = 0,
      customReady = null;
    while (true) {
      var op = queue().ops.filter(function (o) {
        return (
          !views[o.op_id] &&
          o.estado === "pendiente" &&
          o.empresa_id === c.empresaId &&
          o.usuario_id === c.usuarioId &&
          !bloqueada(o)
        );
      })[0];
      if (!op) break;
      views[op.op_id] = true;
      if (hasFields(op) && LP.login && LP.login.personalizacionLista) {
        // values go after definitions: if this device has a customization not yet uploaded, it's uploaded first; if that fails, it waits
        if (customReady === null) customReady = !!(await LP.login.personalizacionLista());
        if (!customReady) continue;
      }
      if (op.version_base === null) {
        var vb = currentVersion(op);
        if (vb === undefined || vb === null) {
          expect++;
          continue;
        } // the server hasn't returned that row yet: retried after reading
        op.version_base = vb;
      }
      var pet, r;
      op.intentos++;
      try {
        await verifySession(c);
        if (LP.fotosStorage) await LP.fotosStorage.prepararOperacion(c, op);
        var current = ctx();
        if (!current || current.empresaId !== c.empresaId || current.usuarioId !== c.usuarioId)
          throw new Error(LP.t("sy.f"));
        pet = ACTIONS[op.accion](op);
        r = await rpc(c, pet[0], pet[1]);
      } catch (e) {
        var newError = op.error !== e.message; // the same failure on a retry of this operation is not announced again
        if (e.code === "P0402") {
          op.error = e.message;
          if (newError && LP.ui) LP.ui.avisoServidor(e);
          if (LP.suscripciones) await LP.suscripciones.actualizar();
          lastError = e.message;
          break;
        }
        if (e.code === "AUTH_REQUIRED" || e.status === 401 || /^PGRST30[12]$/.test(e.code)) throw requestSession();
        if (e.code === "42501") await verifySession(c);
        if (isRejection(e)) {
          op.estado = "rechazada";
          op.error = e.message;
          revert(op);
          await revertRejection(op);
          if (LP.ui) LP.ui.avisoServidor(e);
          continue;
        }
        op.error = e.message;
        if (isNetwork(e)) {
          offline = true;
          throw e;
        } // offline: stops and retries with the same op_id
        lastError = e.message;
        if (newError && LP.ui) LP.ui.avisoServidor(e);
        continue;
      }
      offline = false;
      lastError = "";
      await applyResponse(op, r);
    }
    return expect;
  }

  function removeOp(op) {
    var c = queue();
    c.ops.splice(c.ops.indexOf(op), 1);
  }

  async function applyResponse(op, r) {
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
      op.id === publicId(op.empresa_id)
    ) {
      removeOp(op); // another device already created this company's "General public": the next read brings it
      return;
    }
    if (r.estado === "conflicto" || r.estado === "conflicto_o_inaccesible") {
      op.estado = "conflicto";
      op.respuesta = r;
      revert(op);
      userNotice(LP.t("sy.h"));
      return;
    }
    if (r.estado !== "aplicada") {
      op.estado = "rechazada";
      op.error = LP.t("sy.i") + " " + r.estado;
      await revertRejection(op);
      return;
    }
    var touched = {};
    var f = RESPONSES[op.accion];
    if (f) f(op, r, touched);
    removeOp(op);
    D().remotoAplicado(Object.keys(touched));
  }

  /**
   * What the server did NOT accept is undone on this device: that way a sale is never left "voided" here and live in Routero
   * (with too much inventory returned).
   */
  var REVERT = {
    "venta.anular": function (op) {
      var v = D().venta(op.id),
        t = v ? v.ticket : "";
      if (D().revertVoid && D().revertVoid(op.id)) userNotice(LP.t("sy.j") + t + LP.t("sy.k"));
    },
  };
  function revert(op) {
    if (REVERT[op.accion]) REVERT[op.accion](op);
  }

  /**
   * The server DEFINITIVELY refused (not a network error) an operation that is not a sale: the device goes back to the server's state
   * instead of keeping the change until someone discards the rejection.
   *  - inventario.registrar: its movements only exist here, so they are taken out and the stock they moved is given back.
   *  - the rest (aplicar: customers, products, settings, stops; variante/base/camion/ruta.guardar): the affected rows (entity + id of the
   *    operation) are queued in cola().releer and read again with routero_filas at the start of the next read (only those rows, the
   *    queue is kept) and the rejected operation stops holding them back (pendingOf), so the server's row replaces the local change.
   *    A product brings its variants and a route its stops (the server returns the children of the root). Creations (version 0) have no
   *    server row to come back.
   * Sales keep their own paths (venta.anular above; a refused sale or payment is reviewed in the panel).
   */
  var REREAD = {
    aplicar: true,
    "variante.guardar": true,
    "producto.borrar": true, // refused (it has sales on the server): the row comes back from the server
    "variante.borrar": true,
    "base.guardar": true,
    "camion.guardar": true,
    "ruta.guardar": true,
  };
  async function revertRejection(op) {
    var T = {};
    if (REREAD[op.accion]) {
      if (op.version_base === 0) return;
      var c = queue(),
        key = op.empresa_id + "|" + op.usuario_id;
      op.releer = true;
      var list = ((c.releer = c.releer || {})[key] = c.releer[key] || []);
      if (
        !list.some(function (x) {
          return x[0] === op.entidad && x[1] === op.id;
        })
      )
        list.push([op.entidad, op.id]);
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
      if (T.movimientos) userNotice(LP.t("sy.j2"));
    } else return;
    D().remotoAplicado(Object.keys(T));
  }

  function receiptText(r) {
    return r && r.recibo_texto ? r.recibo_texto : null;
  }
  /** The server renumbered the ticket: corrected in the sale, its collections and the invoice. */
  function putTicket(v, ticket, T) {
    var old = v.ticket;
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
          old !== ticket &&
          p.nota === "Pago con ticket #" + old &&
          p.aplicaciones.some(function (a) {
            return a.ventaId === v.id;
          })
        )
          p.nota = "Pago con ticket #" + ticket;
      });
    T.pagos = true;
  }
  function paymentFromId(id) {
    var l = D().pagos();
    for (var i = 0; i < l.length; i++)
      if (
        l[i].id === id ||
        l[i].aplicaciones.concat(l[i].aplicacionesAnuladas || []).some(function (a) {
          return a.pagoId === id;
        })
      )
        return l[i];
    return null;
  }
  /** Every payment by its id and by the id of each of its parts: a page brings hundreds of payments, and looking each one up in the
      whole list was most of the wait of a large company. */
  function paymentIndex() {
    var ids = new Map();
    D()
      .pagos()
      .forEach(function (p) {
        rememberPayment(ids, p);
      });
    return ids;
  }
  function rememberPayment(ids, p) {
    [p.id]
      .concat(
        p.aplicaciones.concat(p.aplicacionesAnuladas || []).map(function (a) {
          return a.pagoId;
        })
      )
      .forEach(function (id) {
        if (id && !ids.has(id)) ids.set(id, p);
      });
  }
  var RESPONSES = {
    "venta.confirmar": function (op, r, T) {
      var v = D().venta(op.id);
      T.ventas = true;
      if (v) {
        v.version = r.version;
        putTicket(v, r.ticket, T);
        if (typeof r.total_centavos === "number" && r.total_centavos !== v.total)
          notify(
            "venta",
            v.id,
            LP.t("sy.l") + v.ticket + " " + LP.t("sy.m") + r.total_centavos + " " + LP.t("sy.n") + v.total + ")."
          );
      }
      if (v) {
        v.bajoLista = !!r.bajo_lista;
        v.precioEspecialAplicado = !!r.precio_especial_aplicado;
        v.cambioManualPrecio = !!r.cambio_manual_precio;
        v.precioSinLista = !!r.precio_sin_lista; // what the server recorded wins over the local alert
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
        // the stop already exists in Routero (the route may be different from the one asked for: the one of that truck and day)
        var a = op.cambios.asignar,
          c = queue();
        companyRoutes()[routeKey(a.fecha, a.camion_id)] = r.ruta_id;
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
        var p = paymentFromId(r.pago.id);
        if (p) {
          p.recibo = receiptText(r.pago);
          delete p.reciboProvisional;
          T.pagos = true;
        }
      }
    },
    "abono.registrar": function (op, r, T) {
      var p = paymentFromId(op.id),
        v = D().venta(r.venta_id);
      if (v) {
        v.version = r.version;
        T.ventas = true;
      }
      if (p) {
        p.aplicaciones.forEach(function (a) {
          if (a.pagoId === op.id) a.recibo = receiptText(r);
        });
        if (
          p.aplicaciones.length &&
          p.aplicaciones.every(function (a) {
            return !a.pagoId || a.recibo;
          })
        )
          delete p.reciboProvisional;
        if (p.aplicaciones[0] && p.aplicaciones[0].pagoId === op.id) p.recibo = receiptText(r);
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
      var c = queue(),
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
      knownBases()[op.id] = r.version;
      var b = (D().config().bases || []).filter(function (x) {
        return x.id === op.id;
      })[0];
      if (b) {
        b.version = r.version;
        T.config = true;
      }
    },
    "camion.guardar": function (op, r, T) {
      var known = knownTrucks();
      if (op.cambios.activo === false) delete known[op.id];
      else known[op.id] = r.version;
      var cam = truck(op.id);
      if (cam) {
        cam.version = r.version;
        T.config = true;
      }
    },
    "inventario.registrar": function () {
      /* local movements already have the server's UUID: the read doesn't count them twice */
    },
    aplicar: function (op, r, T) {
      var c = queue(),
        co = op.empresa_id;
      if (op.entidad === "clientes") {
        var cl = D().cliente(localCustomer(op.id));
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
        (c.versiones[co] = c.versiones[co] || {}).config = r.version;
      } else if (op.entidad === "paradas") {
        var reg = c.paradas[op.id];
        if (reg) reg.version = r.version;
      }
    },
  };

  function notify(type, id, noticeText) {
    var c = queue();
    c.avisos.push({ tipo: type, id: id, texto: noticeText, fecha: now() });
    if (c.avisos.length > 50) c.avisos.shift();
  }
  function userNotice(t) {
    try {
      if (LP.ui && LP.ui.toast && typeof document !== "undefined" && document.getElementById("toasts"))
        LP.ui.toast(t, { tipo: "aviso", ms: 5000 });
    } catch (e) {
      /* nada */
    }
  }

  /* ------------------------------------------------------------------
     Reading: routero_cambios_desde with a cursor
     ------------------------------------------------------------------ */
  function pendingOf(entity, id) {
    return opsOf(entity, id).filter(function (o) {
      return o.estado !== "aplicada" && !o.releer;
    });
  } // a refused op already given back (releer) no longer holds the server's row
  function saveSeparately(ops, row) {
    ops.forEach(function (o) {
      o.servidor = { version: row.version, fila: row };
    });
  }
  function saveDeactivation(ops) {
    ops.forEach(function (o) {
      o.servidor = { baja: true };
    });
  }
  function rowDate(f, k) {
    return f[k] || now();
  }

  /** Server config row (wire keys) → local config (camelCase). Only the keys the server sent are touched. */
  function readConfig(cfg, d) {
    function group(k, map, target) {
      if (!d[k] || typeof d[k] !== "object" || Array.isArray(d[k])) return;
      var g = target ? target() : (cfg[k] = cfg[k] && typeof cfg[k] === "object" ? cfg[k] : {});
      Object.keys(map).forEach(function (w) {
        if (d[k][w] !== undefined) g[map[w]] = JSON.parse(JSON.stringify(d[k][w]));
      });
    }
    group("empresa", {
      aviso_legal: "avisoLegal",
      linea_soda: "lineaSoda",
      pie_1: "pie1",
      pie_2: "pie2",
      telefono: "telefono",
      email: "email",
    });
    // the company's receipt printing defaults live locally in cfg.impresion (next to nothing of the person's: method and paper
    // are preferences, LP.prefs)
    group(
      "recibo",
      { copias: "copias", corte: "corte", mostrar_firma: "mostrarFirma", columnas: "columnas", puntos: "puntos" },
      function () {
        return (cfg.impresion = cfg.impresion && typeof cfg.impresion === "object" ? cfg.impresion : {});
      }
    );
    group("impuestos", {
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

  var ROWS = {
    clientes: function (f, T) {
      var rid = f.id,
        localId = localCustomer(rid),
        d = f.fila.datos || {};
      var pending = pendingOf("clientes", rid);
      if (pending.length) return saveSeparately(pending, f.fila);
      var base = {};
      CUSTOMER_TEXTS.forEach(function (t) {
        base[t[0]] = txtRec(d[t[0]], t[2]);
      });
      base.activo = d.activo !== false;
      base.estado_cliente = !base.activo
        ? "Inactivo"
        : ["Nuevo", "En Pausa"].indexOf(d.estado_cliente) >= 0
          ? d.estado_cliente
          : "Activo";
      base.dias_fijos = validDays(d.dias_fijos);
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
          creado: now(),
          actualizado: now(),
        };
        CUSTOMER_TEXTS.forEach(function (t) {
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
      CUSTOMER_TEXTS.forEach(function (t) {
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
      var pending = pendingOf("productos", f.id);
      if (pending.length) return saveSeparately(pending, f.fila);
      var d = f.fila.datos || {},
        p = D().producto(f.id);
      if (!p) {
        p = { id: f.id, nombre: "", categoria: "General", variantes: [] };
        D().productos().push(p);
      }
      if (typeof d.categoria === "string" && d.categoria) p.categoria = d.categoria; // rows from before the category: the local one remains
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
      var fields = d.campos && typeof d.campos === "object" && !Array.isArray(d.campos) ? d.campos : null;
      if (fields) p.campos = JSON.parse(JSON.stringify(fields));
      p.version = f.fila.version;
      p.remoto = {
        nombre: p.nombre,
        activo: p.activo,
        foto: p.foto,
        categoria: trim(p.categoria || "General", 120),
        notas: p.notas,
        aplica_soda_tax: p.aplicaSodaTax,
      };
      delete p.stub;
      if (fields) p.remoto.campos = JSON.parse(JSON.stringify(fields));
      T.productos = true;
    },
    variantes: function (f, T, ix) {
      var pending = pendingOf("variantes", f.id);
      if (pending.length) return saveSeparately(pending, f.fila);
      var row = f.fila,
        d = row.datos || {},
        p = D().producto(row.producto_id);
      if (!p) {
        p = { id: row.producto_id, nombre: LP.t("sy.stub"), categoria: "General", variantes: [], stub: true };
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
      // precio and activo are columns since 20261118000200; earlier rows carried the price inside datos
      if (row.precio_centavos !== undefined && row.precio_centavos !== null) {
        v.precio = row.precio_centavos;
        v.sinPrecio = false;
      } else if (row.precio_centavos === null && d.precio === undefined) {
        v.precio = 0;
        v.sinPrecio = true;
      }
      if (row.activo !== undefined) v.activo = row.activo !== false;
      if (row.costo_centavos !== undefined && row.costo_centavos !== null) v.costo = row.costo_centavos;
      v.remota = true;
      v.version = row.version;
      v.remoto = flatVariant(v, row.costo_centavos !== undefined);
      T.productos = true;
      D().invalidate(); // the presentation index must know this one before its held movements are applied
      releaseMovements(f.id, T, ix);
    },
    camiones: function (f, T) {
      var pending = pendingOf("camiones", f.id);
      if (pending.length) return saveSeparately(pending, f.fila);
      var d = f.fila.datos || {},
        list = (D().config().camiones = D().config().camiones || []);
      var cam = list.filter(function (x) {
        return x.id === f.id;
      })[0];
      var known = knownTrucks();
      if (d.activo === false) {
        // deactivated in Routero: leaves the local list
        if (cam) {
          list.splice(list.indexOf(cam), 1);
          T.config = true;
        }
        delete known[f.id];
        return;
      }
      known[f.id] = f.fila.version;
      if (!cam) {
        cam = { id: f.id };
        list.push(cam);
      }
      cam.nombre = d.nombre || cam.nombre || LP.t("sy.o");
      cam.capacidad = d.capacidad || cam.capacidad || 450;
      if ("chofer_id" in d || "choferId" in d) cam.choferId = d.chofer_id || d.choferId || ""; // null = no driver
      cam.baseSalidaId = UUID.test(d.base_salida_id || "") ? d.base_salida_id : ""; // "" = the company's default
      cam.baseEstacionamientoId = UUID.test(d.base_estacionamiento_id || "") ? d.base_estacionamiento_id : "";
      cam.version = f.fila.version;
      cam.remoto = truckFields(cam);
      T.config = true;
    },
    bases: function (f, T) {
      var pending = pendingOf("bases", f.id);
      if (pending.length) return saveSeparately(pending, f.fila);
      var d = f.fila.datos || {},
        cfg = D().config(),
        list = (cfg.bases = cfg.bases || []);
      var b = list.filter(function (x) {
        return x.id === f.id;
      })[0];
      if (!b) {
        b = { id: f.id };
        list.push(b);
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
      b.remoto = baseFields(b);
      knownBases()[f.id] = f.fila.version;
      T.config = true;
    },
    config: function (f, T) {
      var co = session().empresaId,
        v = (queue().versiones[co] = queue().versiones[co] || {}),
        d = f.fila.datos || {};
      var pending = pendingOf("config", co);
      if (pending.length) return saveSeparately(pending, f.fila);
      var cfg = D().config();
      if (d.zona_horaria) cfg.zonaHoraria = d.zona_horaria;
      if (d.moneda) cfg.moneda = d.moneda;
      if (d.asignacion_chofer) cfg.asignacionChofer = d.asignacion_chofer;
      readConfig(cfg, d);
      v.config = f.fila.version;
      v.configRemoto = { zona_horaria: d.zona_horaria, moneda: d.moneda, asignacion_chofer: d.asignacion_chofer };
      var w = configAWire(cfg);
      Object.keys(w).forEach(function (k) {
        if (d[k] !== undefined) v.configRemoto[k] = w[k];
      });
      T.config = true;
    },
    ventas: function (f, T, ix) {
      var row = f.fila,
        d = row.datos || {},
        v = D().venta(f.id);
      if (!v) {
        var cli = D().cliente(localCustomer(row.cliente_id));
        v = {
          id: f.id,
          tipo: "venta",
          ticket: row.ticket,
          invoice: null,
          fecha: d.fecha || row.creada_en,
          clienteId: cli ? cli.id : row.cliente_id,
          cliente: d.cliente || {},
          vendedor: d.vendedor || "",
          lineas: [],
          otrosCargos: d.otrosCargos || 0,
          descuento: row.descuento_centavos || 0,
          descuentoModo: d.descuentoModo || "$",
          descuentoValor: d.descuentoValor || 0,
          subtotal: row.subtotal_centavos || 0,
          iva: d.iva || 0,
          sodaTax: d.sodaTax || 0,
          total: row.total_centavos || 0,
          estado: "abierta",
          notas: d.notas || "",
          firma: null,
          firmaNombre: "",
          entrega: null,
          inventarioDescontado: true,
          enRoutero: true,
          origen: "servidor",
          creadaPor: row.creada_por || "",
        };
        v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
        D().ventas().push(v);
        ix.ventas[v.id] = v;
      } else if (v.origen !== "servidor" && v.ticketProvisional && row.ticket) {
        putTicket(v, row.ticket, T);
      }
      v.version = row.version;
      if (row.creada_por && !v.creadaPor) v.creadaPor = row.creada_por;
      v.bajoLista = !!row.bajo_lista;
      v.precioEspecialAplicado = !!d.precio_especial_aplicado;
      v.cambioManualPrecio = !!d.cambio_manual_precio;
      v.precioSinLista = !!d.precio_sin_lista;
      if (row.ticket && v.ticket !== row.ticket && v.origen === "servidor") {
        v.ticket = row.ticket;
      }
      releaseOrphans(v, T, ix);
      if (row.estado === "anulada" && v.estado !== "anulada") {
        v.estado = "anulada";
        v.anuladaEn = row.anulada_en;
        v.motivoAnulacion = row.motivo_anulacion || "";
      }
      if (v.total !== row.total_centavos && v.origen !== "servidor" && !lastOp("ventas", v.id, "venta.confirmar")) {
        notify(
          "venta",
          v.id,
          LP.t("sy.l") + v.ticket + " " + LP.t("sy.m") + row.total_centavos + LP.t("sy.p") + v.total + ")."
        );
      }
      T.ventas = true;
    },
    lineas_venta: function (f, T) {
      var row = f.fila,
        v = D().venta(row.venta_id);
      if (!v) return retain("lineas", row);
      if (
        (v.lineas || []).some(function (l) {
          return l.id === f.id;
        })
      )
        return;
      var d = row.datos || {},
        x = D().variante(row.variante_id);
      v.lineas.push({
        id: f.id,
        productoId: d.productoId || (x ? x.producto.id : ""),
        varianteId: row.variante_id,
        descripcion: d.descripcion || "",
        cajas: row.cantidad,
        precio: row.precio_centavos,
        unidades: d.unidades || null,
        oz: d.oz || null,
        aplicaSodaTax: !!d.aplicaSodaTax,
        especial: d.origen_precio ? d.origen_precio === "especial" : !!d.especial,
        origenPrecio: d.origen_precio || "",
        precioLista: row.precio_lista_centavos,
        sku: d.sku || "",
      });
      T.ventas = true;
    },
    pagos: function (f, T, ix) {
      if (!ix.pagos) ix.pagos = paymentIndex();
      var row = f.fila,
        d = row.datos || {},
        p = ix.pagos.get(f.id),
        v = D().venta(row.venta_id);
      var receipt = row.recibo ? "REC-" + String(row.recibo).padStart(5, "0") : null;
      if (!p) {
        if (!v) return retain("pagos", row);
        p = {
          id: f.id,
          recibo: receipt,
          fecha: d.fecha || row.creado_en,
          clienteId: v.clienteId,
          cliente: { nombre: (v.cliente || {}).nombre || "", direccion: (v.cliente || {}).direccion || "" },
          monto: row.monto_centavos,
          metodo: d.metodo || "Efectivo",
          referencia: d.referencia || "",
          nota: d.nota || "",
          vendedor: d.vendedor || "",
          aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: row.monto_centavos, pagoId: f.id, recibo: receipt }],
          anulado: false,
          enRoutero: true,
          origen: "servidor",
        };
        D().pagos().push(p);
        rememberPayment(ix.pagos, p);
      } else {
        var app = p.aplicaciones.filter(function (a) {
          return a.pagoId === f.id;
        })[0];
        if (app && receipt) app.recibo = receipt;
        if (receipt && p.aplicaciones[0] && (p.aplicaciones[0].pagoId === f.id || p.id === f.id)) {
          p.recibo = receipt;
        }
        if (
          receipt &&
          p.aplicaciones.every(function (a) {
            return !a.pagoId || a.recibo;
          })
        )
          delete p.reciboProvisional;
      }
      if (row.estado === "anulado") {
        D().voidPaymentParts(p, row.anulado_en, function (a) {
          return (a.pagoId || p.id) === f.id;
        });
      }
      T.pagos = true;
    },
    movimientos: function (f, T, ix) {
      var row = f.fila;
      if (ix.movimientos[f.id]) return;
      var v = row.venta_id ? D().venta(row.venta_id) : null;
      // what this device already deducted/returned when selling or voiding isn't counted twice
      if (row.tipo === "venta" && v && v.origen !== "servidor") return;
      if (row.tipo === "anulacion" && v && v.anuladaAqui) return;
      var x = D().variante(row.variante_id);
      // the row of its presentation can have a newer revision than the movement (a price edit), so it arrives later: the
      // units wait for it instead of being dropped (applied once the presentation exists, see releaseMovements)
      if (!x) return retain("movimientos", row, row.variante_id);
      // a movement already counted in the stock total of the compact first sync only joins the list
      var inBalance = !!ix.movimientos["saldo-" + row.variante_id] && coveredByBalance(row);
      if (x && !inBalance) x.variante.existencias = (x.variante.existencias || 0) + row.unidades;
      var m = {
        id: f.id,
        fecha: row.creado_en,
        productoId: x ? x.producto.id : "",
        varianteId: row.variante_id,
        tipo: row.tipo || "ajuste",
        cajas: row.unidades,
        nota: row.datos && row.datos.ticket ? LP.t("alm.n") + row.datos.ticket : "",
        ref: row.venta_id || "",
        remoto: true,
      };
      if (inBalance) m.enSaldo = true;
      D().movimientos().push(m);
      ix.movimientos[f.id] = true;
      T.movimientos = true;
      T.productos = true;
    },
    /* Compact first sync: the sum of ALL of a variant's movements up to the snapshot (revision <= tope), as ONE "saldo" movement.
       Applied once (its id is fixed), so a repeated page never counts it twice. It stands for "recientes" movements that
       loadMovements brings when a screen needs them, and for "anteriores" from before the cut-off (settleBalances). */
    existencias: function (f, T, ix) {
      var d = f.fila || {},
        id = "saldo-" + d.variante_id;
      if (!d.variante_id || ix.movimientos[id]) return;
      var x = D().variante(d.variante_id),
        u = integer(d.unidades);
      if (x) x.variante.existencias = (x.variante.existencias || 0) + u;
      D()
        .movimientos()
        .push({
          id: id,
          fecha: dayStart(d.corte),
          productoId: x ? x.producto.id : "",
          varianteId: d.variante_id,
          tipo: "saldo",
          cajas: u,
          nota: LP.t("sy.saldo", { fecha: LP.util && LP.util.shortDate ? LP.util.shortDate(d.corte) : d.corte }),
          ref: "",
          remoto: true,
          cargado: !!d.cargado,
          recientes: integer(d.recientes),
          anteriores: integer(d.anteriores),
          cajasAnteriores: integer(d.unidades_anteriores),
        });
      ix.movimientos[id] = true;
      T.movimientos = true;
      T.productos = true;
    },
    rutas: function (f, T) {
      var c = queue(),
        row = f.fila;
      var pending = pendingOf("rutas", f.id);
      // pending local work isn't overwritten. If everything pending was only waiting for this version (the route was created by a sale with an assignment), this row defines it.
      var fixed = pending.filter(function (o) {
        return o.version_base !== null;
      });
      if (fixed.length) return saveSeparately(fixed, row);
      c.rutas[f.id] = { camionId: row.camion_id, choferId: row.chofer_id, fecha: row.fecha, version: row.version };
      var ids = companyRoutes();
      ids[routeKey(row.fecha, row.camion_id)] = f.id;
      Object.keys(c.paradas).forEach(function (pid) {
        if (c.paradas[pid].rutaId === f.id) applyStop(pid, T);
      });
    },
    paradas: function (f, T) {
      var c = queue(),
        row = f.fila;
      var pending = pendingOf("paradas", f.id).concat(pendingOf("rutas", row.ruta_id));
      if (pending.length) {
        // pending local work isn't overwritten. If everything pending was waiting for its version (it depended on another operation of ours), this row defines it.
        var fixed = pending.filter(function (o) {
          return o.version_base !== null;
        });
        if (fixed.length) return saveSeparately(fixed, row);
        c.paradas[f.id] = {
          rutaId: row.ruta_id,
          ventaId: row.venta_id,
          orden: row.orden,
          estado: row.estado,
          version: row.version,
          datos: row.datos || {},
        };
        return;
      }
      c.paradas[f.id] = {
        rutaId: row.ruta_id,
        ventaId: row.venta_id,
        orden: row.orden,
        estado: row.estado,
        version: row.version,
        datos: row.datos || {},
      };
      applyStop(f.id, T);
    },
  };
  /* A sale's row carries the revision of its LAST change (a collection or a void updates it), so its
     lines and collections can arrive before it. They're kept until the sale arrives. */
  function retain(type, row, key) {
    var h = queue().huerfanas,
      l = (h[type] = h[type] || {}),
      k = key || row.venta_id,
      list = (l[k] = l[k] || []);
    var i = list.findIndex(function (x) {
      return x.id === row.id;
    });
    if (i < 0) list.push(row);
    else if (!(Number(list[i].revision) > Number(row.revision))) list[i] = row; // a later copy (e.g. the payment voided) replaces the earlier one
  }
  /** Stock movements that arrived before their presentation: applied (once) when the presentation row arrives. */
  function releaseMovements(variantId, T, ix) {
    var h = queue().huerfanas,
      list = h.movimientos && h.movimientos[variantId];
    if (!list) return;
    delete h.movimientos[variantId];
    ix = ix || { movimientos: {}, ventas: {} };
    list.forEach(function (row) {
      ROWS.movimientos({ id: row.id, fila: row }, T, ix);
    });
  }
  function releaseOrphans(v, T, ix) {
    var h = queue().huerfanas;
    if (h.lineas && h.lineas[v.id]) {
      h.lineas[v.id].forEach(function (row) {
        ROWS.lineas_venta({ id: row.id, fila: row }, T);
      });
      delete h.lineas[v.id];
    }
    if (h.pagos && h.pagos[v.id]) {
      h.pagos[v.id].forEach(function (row) {
        ROWS.pagos({ id: row.id, fila: row }, T, ix || {});
      });
      delete h.pagos[v.id];
    }
    var c = queue();
    Object.keys(c.paradas).forEach(function (pid) {
      if (c.paradas[pid].ventaId === v.id) applyStop(pid, T);
    });
  }
  var LOCAL_STATE = {
    pendiente: "pendiente",
    en_camino: "en_camino",
    entregada: "entregado",
    incidencia: "no_entregado",
  };
  function applyStop(pid, T) {
    var c = queue(),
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
    var state = LOCAL_STATE[p.estado] || "pendiente";
    if (e.estado !== state) {
      e.estado = state;
      e.entregadoEn = state === "entregado" ? e.entregadoEn || now() : null;
    }
    var evidence = p.datos || {};
    if (Object.prototype.hasOwnProperty.call(evidence, "recibido_por")) e.recibidoPor = evidence.recibido_por;
    if (Object.prototype.hasOwnProperty.call(evidence, "firma")) e.firma = evidence.firma;
    if (Object.prototype.hasOwnProperty.call(evidence, "firma_nombre")) e.firmaNombre = evidence.firma_nombre;
    if (state === "entregado" && evidence.entregado_en) e.entregadoEn = evidence.entregado_en;
    if (evidence.registrado_en_servidor) e.registradoEnServidor = evidence.registrado_en_servidor;
    T.ventas = true;
  }
  var DEACTIVATED = {
    paradas: function (f, T) {
      var c = queue(),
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
      var c = queue();
      delete c.rutas[f.id];
      Object.keys(c.rutaIds).forEach(function (e) {
        Object.keys(c.rutaIds[e]).forEach(function (k) {
          if (c.rutaIds[e][k] === f.id) delete c.rutaIds[e][k];
        });
      });
    },
    clientes: function (f, T) {
      if (!pendingOf("clientes", f.id).length)
        ROWS.clientes({ id: f.id, fila: { version: 0, datos: { activo: false } } }, T);
    },
    // A product or pack deleted from another device (routero_producto_borrar / routero_variante_borrar): it goes with its stock
    // movements. Nothing pending here for it: a device with its own change in the queue keeps it until the server answers.
    // With an op pending for the row, the tombstone is kept on the op (op.servidor.baja): the op will come back as a conflict and
    // "keep the server's" then applies the tombstone (resolver), instead of leaving a product that no longer exists.
    productos: function (f, T) {
      var p = D().producto(f.id),
        pending = pendingOf("productos", f.id);
      if (!p) return;
      if (pending.length) return saveDeactivation(pending);
      D().removeMovementsOf(p.variantes);
      D().productos().splice(D().productos().indexOf(p), 1);
      T.productos = true;
      T.movimientos = true;
    },
    variantes: function (f, T) {
      var x = D().variante(f.id),
        pending = pendingOf("variantes", f.id);
      if (!x) return;
      if (pending.length) return saveDeactivation(pending);
      D().removeMovementsOf([x.variante]);
      x.producto.variantes.splice(x.producto.variantes.indexOf(x.variante), 1);
      T.productos = true;
      T.movimientos = true;
    },
    // Tombstones a driver receives when the stop that made a sale visible is removed or the route goes to another driver.
    // Only what came from the server and has nothing pending in the queue is deleted: what was done on this device is not lost.
    ventas: function (f, T, ix) {
      var l = D().ventas(),
        i = l.findIndex(function (v) {
          return v.id === f.id;
        });
      if (i < 0 || l[i].origen !== "servidor" || pendingOf("ventas", f.id).length) return;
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
      ix.pagos = null;
      var h = queue().huerfanas;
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
    pagos: function (f, T, ix) {
      var p = paymentFromId(f.id);
      if (p && p.origen === "servidor") {
        D().pagos().splice(D().pagos().indexOf(p), 1);
        ix.pagos = null;
        T.pagos = true;
      }
    },
  };

  /** Ids of the movements on the device, kept between pages: the first sync applies one page after another onto a list that only grows.
      A list changed by anyone else (another array, length or last movement) is read again from the start. */
  var movementIds = { list: null, count: 0, last: null, ids: {} };
  function knownMovements() {
    var l = D().movimientos(),
      x = movementIds;
    if (x.list !== l || x.count !== l.length || x.last !== l[l.length - 1]) {
      x.ids = {};
      l.forEach(function (m) {
        x.ids[m.id] = true;
      });
    }
    return x.ids;
  }
  function rememberMovements() {
    var l = D().movimientos();
    movementIds.list = l;
    movementIds.count = l.length;
    movementIds.last = l[l.length - 1];
  }
  function applyChanges(changes, T) {
    var ix = { movimientos: knownMovements(), ventas: {} };
    // rows with the same revision arrive sorted by entity name: movements go last so that the
    // presentation (and its sale) already exists when they're added to the stock
    var atEnd = function (f) {
      return !f.baja && (f.entidad === "movimientos" || f.entidad === "existencias");
    };
    var sorted = changes
      .filter(function (f) {
        return !atEnd(f);
      })
      .concat(changes.filter(atEnd));
    sorted.forEach(function (f) {
      var h = f.baja ? DEACTIVATED[f.entidad] : ROWS[f.entidad];
      if (h) h(f, T, ix);
      if (f.entidad === "productos" || f.entidad === "variantes") D().invalidate(); // the presentation index is rebuilt with the new one
    });
    rememberMovements();
  }

  /** The rows of refused operations, read again by id (same visibility as the incremental read). Returns the rows applied. */
  async function rereadRows(c, cl, key) {
    var list = cl.releer[key].slice(),
      byEntity = {},
      changes = [];
    list.forEach(function (x) {
      (byEntity[x[0]] = byEntity[x[0]] || []).push(x[1]);
    });
    var entities = Object.keys(byEntity),
      incomplete = false; // the page cap was hit with more rows still to read: the entry stays for the next cycle
    for (var e = 0; e < entities.length; e++) {
      var entity = entities[e],
        ids = byEntity[entity];
      for (var i = 0; i < ids.length; i += 100) {
        var cursor = 0;
        for (var page = 0; page < MAX_PAGES; page++) {
          var r = await rpc(c, "routero_filas", {
            p_empresa: c.empresaId,
            p_entidad: entity,
            p_ids: ids.slice(i, i + 100),
            p_revision: cursor,
          });
          if (!r || r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error(LP.t("sy.q"));
          changes = changes.concat(r.cambios);
          if (!r.hay_mas || !(Number(r.revision) > cursor)) break;
          cursor = Number(r.revision);
        }
        if (page >= MAX_PAGES) incomplete = true;
      }
    }
    var T = {};
    applyChanges(changes, T);
    D().remotoAplicado(Object.keys(T));
    if (!incomplete) {
      cl.releer[key] = cl.releer[key].filter(function (x) {
        return list.indexOf(x) < 0;
      });
      if (!cl.releer[key].length) delete cl.releer[key];
    }
    return changes.length;
  }

  async function fetchIt(c) {
    var cl = queue(),
      key = c.empresaId + "|" + c.usuarioId,
      restart = false,
      appliedOnes = 0;
    if (!(cl.cursores[key] > 0) && useCompact(key)) {
      var ini = await initial(c, key),
        st0 = compactState(key);
      if (ini !== null) appliedOnes += ini;
      if (ini !== null && st0 && !st0.terminado && !st0.abandonado) return appliedOnes; // still on its pages: the incremental read waits for the hand-over
    }
    // refused operations asked to be given back: only their rows are read again (routero_filas), the queue and the cursor are kept
    if (cl.releer && cl.releer[key] && cl.releer[key].length) appliedOnes += await rereadRows(c, cl, key);
    var fromScratch = !(cl.cursores[key] > 0);
    for (var page = 0; page < MAX_PAGES; page++) {
      var cursor = cl.cursores[key] || 0;
      var r = await rpc(c, "routero_cambios_desde", {
        p_empresa: c.empresaId,
        p_revision: cursor,
        p_limite: Math.max(1, Number(window.ROUTERO_PAGINA) || PAGE),
      });
      if (!r || typeof r !== "object") throw new Error(LP.t("sy.q"));
      if (r.estado === "cursor_invalido") {
        // the cursor got ahead of the server: another full view is downloaded keeping the queue
        if (restart || cursor === 0) throw new Error(LP.t("sy.r"));
        restart = true;
        fromScratch = true;
        cl.cursores[key] = 0;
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
      // this person's profile travels with every read: a change of permissions or scope reaches all their devices. If what they
      // can see changed, it's read again from the start (keeping the queue) so the device ends up with what their profile allows.
      if (
        LP.permisos &&
        LP.permisos.actualizar &&
        LP.permisos.actualizar(r.perfil, r.empresa) &&
        cursor > 0 &&
        !restart
      ) {
        restart = true;
        fromScratch = true;
        cl.cursores[key] = 0;
        userNotice(LP.t("sy.s"));
        refreshProfile();
        continue;
      }
      // an OLD sale the first sync left out can come back changed (a void, an anonymized account) without its unchanged lines and
      // payments: those are asked for before the page is applied, so it never shows a false balance (COMPACT_SYNC.md)
      var complete = fromScratch ? [] : await completeSales(c, key, r.cambios);
      var T = {};
      applyChanges(r.cambios, T);
      if (complete.length) applyHistory(complete, T);
      appliedOnes += r.cambios.length;
      var newOne = Number(r.revision);
      if (newOne >= cursor) cl.cursores[key] = newOne;
      // a full read from revision 0 brings every older row too: whatever the compact first sync left out is now on the device
      if (fromScratch && !r.hay_mas) {
        var whole = compactState(key);
        if (whole) whole.movimientos.completo = true;
        fullHistory(key, T);
      }
      // rows and cursor in a single transaction: the cursor only advances if what was received has been applied
      D().remotoAplicado(Object.keys(T));
      if (!r.hay_mas) break;
      if (newOne <= cursor) break; // no progress: avoids an infinite loop
    }
    read[key] = true;
    return appliedOnes;
  }

  /* ------------------------------------------------------------------
     Compact first sync and older history (COMPACT_SYNC.md)
     State per company|user in cola().compacto[clave], saved with the rows of every page:
       { tope, corte, desde, momento, siguiente, terminado, abandonado, movimientos: { siguiente, completo, cargadas },
         historial: { siguiente, completo, cargadas } }
     movimientos = the ones since the cut-off (loadMovements); historial = every row from before it (loadHistory).
     ------------------------------------------------------------------ */
  function compactState(key) {
    var c = queue();
    return c && c.compacto ? c.compacto[key] || null : null;
  }
  function sessionKey() {
    var s = session();
    return s ? s.empresaId + "|" + s.usuarioId : "";
  }
  /** Local midnight of a "YYYY-MM-DD" day, as an ISO date (the date shown for an opening balance). */
  function dayStart(key) {
    var d = new Date(String(key || "") + "T00:00:00");
    return isNaN(d.getTime()) ? now() : d.toISOString();
  }
  /** Was this movement already counted in the stock total of the first sync? */
  function coveredByBalance(row) {
    var st = compactState(sessionKey());
    if (!st) return false;
    if (Number(row.revision) <= Number(st.tope)) return true;
    // Deleting a person's account clears usuario_id in their movements, which gives them a new revision: the row comes back, but
    // its units were already in the total.
    return row.usuario_id === null && new Date(row.creado_en).getTime() < new Date(st.momento).getTime();
  }
  /**
   * The compact first sync is used only by a device that never read anything from the server for this company and person
   * (or to resume one that was interrupted). A device with server rows keeps the full incremental read: an opening balance
   * on top of movements it already counted would double its stock.
   */
  function useCompact(key) {
    if (window.ROUTERO_SIN_COMPACTO) return false;
    var st = compactState(key);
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
   * through coveredByBalance).
   */
  function abandon(key) {
    var st = compactState(key);
    if (st) {
      st.abandonado = true;
      st.siguiente = null;
    }
    return null;
  }
  /** Settings → Numbering when signed in: the server owns the counters. Returns the server's next numbers. */
  async function startCounters(ticket, receipt) {
    var c = ctx();
    if (!c) throw new Error(LP.t("sy.d"));
    var r = await rpc(c, "routero_contadores_iniciar", {
      p_empresa: c.empresaId,
      p_proximo_ticket: ticket,
      p_proximo_recibo: receipt,
    });
    var num = (D().config().numeracion = D().config().numeracion || {});
    num.proximoTicket = integer(r.proximo_ticket);
    num.proximoRecibo = integer(r.proximo_recibo);
    D().guardarConfig(D().config());
    return r;
  }
  /** Highest ticket / receipt the person can see: keeps the provisional numbers of offline sales in the same range as before. */
  function numbering(n) {
    if (!n || typeof n !== "object") return;
    var cfg = D().config(),
      num = (cfg.numeracion = cfg.numeracion || {});
    var t = integer(n.ticket_max),
      r = integer(n.recibo_max);
    if (t > 0 && !(num.proximoTicket > t)) num.proximoTicket = t + 1;
    if (r > 0 && !(num.proximoRecibo > r)) num.proximoRecibo = r + 1;
  }
  async function requestCompact(c, mode, st, sig, limit) {
    return rpc(c, "routero_sync_compacto", {
      p_empresa: c.empresaId,
      p_modo: mode,
      p_tope: st ? st.tope : null,
      p_corte: st ? st.corte : null,
      p_dias: RECENT_DAYS,
      p_entidad: sig ? sig.entidad : null,
      p_despues: sig ? sig.despues : null,
      p_limite: limit || Math.max(1, Number(window.ROUTERO_PAGINA_COMPACTA) || COMPACT_PAGE),
    });
  }
  /**
   * Once the compact first sync is done, ONE row of older history is asked for: when there is none (a new company), the history is
   * already complete and the "older history" notice never shows. Nothing is applied from the answer: the row only proves there is more.
   * An error leaves it for the next cycle.
   */
  async function pollHistory(c, key) {
    var st = compactState(key);
    if (!st || !st.terminado || st.abandonado || !st.historial || st.historial.completo || st.historial.sondeado)
      return;
    if (st.historial.siguiente || st.historial.cargadas) return; // loading already started: there is history
    var r = await requestCompact(c, "historial", st, null, 1);
    if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios)) return;
    st.historial.sondeado = true;
    if (r.cambios.length || (r.siguiente && r.siguiente.entidad)) return;
    var T = {};
    fullHistory(key, T);
    D().remotoAplicado(Object.keys(T));
    refreshScreen();
  }
  /** Told after each page of the first read (what comes next, rows so far): the loading screen shows it. */
  var pageRead = null;
  /** Pages of the compact first sync. Returns the rows applied, or null when a profile change dropped it (the caller reads from 0). */
  async function initial(c, key) {
    var cl = queue(),
      appliedOnes = 0;
    for (var page = 0; page < MAX_PAGES; page++) {
      var st = compactState(key),
        r;
      // Any error ends the cycle: the saved page is where the first sync resumes on the next event (no second path).
      r = await requestCompact(c, "inicial", st, st ? st.siguiente : null);
      if (
        !r ||
        typeof r !== "object" ||
        r.estado !== "ok" ||
        !Array.isArray(r.cambios) ||
        !(Number(r.tope) >= 0) ||
        !r.corte
      )
        throw new Error(LP.t("sy.q"));
      var profileChange = LP.permisos && LP.permisos.actualizar ? LP.permisos.actualizar(r.perfil, r.empresa) : false;
      if (st && profileChange) {
        userNotice(LP.t("sy.s"));
        refreshProfile();
        return abandon(key);
      } // what the person may see changed mid-way
      if (!st) {
        st = cl.compacto[key] = {
          tope: Number(r.tope),
          corte: String(r.corte),
          desde: String(r.desde || dayStart(r.corte)),
          momento: String(r.momento),
          siguiente: null,
          terminado: false,
          abandonado: false,
          movimientos: { siguiente: null, completo: false },
          historial: { siguiente: null, completo: false },
        };
        numbering(r.numeracion);
      }
      var T = { config: true };
      applyChanges(r.cambios, T);
      appliedOnes += r.cambios.length;
      st.siguiente =
        r.siguiente && r.siguiente.entidad
          ? { entidad: String(r.siguiente.entidad), despues: r.siguiente.despues || null }
          : null;
      if (st.siguiente && pageRead) pageRead(st.siguiente.entidad, appliedOnes);
      if (!st.siguiente) {
        st.terminado = true;
        cl.cursores[key] = st.tope;
        // nothing recent to ask for later: a new company, or a person who doesn't see the stock
        st.movimientos.completo = !D()
          .movimientos()
          .some(function (m) {
            return m.recientes > 0;
          });
      } // hand-over: the incremental read starts at the snapshot revision
      D().remotoAplicado(Object.keys(T));
      if (st.terminado) return appliedOnes;
    }
    return appliedOnes;
  }
  /** Every older row is on the device. */
  function fullHistory(key, T) {
    var st = compactState(key);
    if (!st || (st.historial && st.historial.completo)) return;
    st.historial = st.historial || {};
    st.historial.completo = true;
    st.historial.siguiente = null;
    settleBalances(st);
    D().invalidate();
    T.movimientos = true;
  }
  /** Once the recent movements are in the list, an opening balance stands only for what came before the cut-off, and leaves the list when
      that is here too or never existed. The stock doesn't change: it always included everything. */
  function settleBalances(st) {
    if (!st.movimientos.completo) return;
    var l = D().movimientos(),
      kept = l.filter(function (m) {
        if (m.tipo !== "saldo" || !/^saldo-/.test(m.id)) return true;
        m.cajas = m.cajasAnteriores;
        m.recientes = 0;
        return !st.historial.completo && m.anteriores > 0;
      });
    l.length = 0;
    kept.forEach(function (m) {
      l.push(m);
    });
    movementIds.list = null; // same array with other rows: read again
  }
  /* Older rows only fill gaps: a row the device already has is never replaced by the history copy (anything that changed after the
     snapshot already arrived through routero_cambios_desde). */
  var ALREADY = {
    ventas: function (f) {
      return !!D().venta(f.id);
    },
    pagos: function (f, payments) {
      return payments.has(f.id);
    },
    rutas: function (f) {
      return !!queue().rutas[f.id];
    },
    paradas: function (f) {
      return !!queue().paradas[f.id];
    },
  };
  function applyHistory(changes, T) {
    var payments = paymentIndex();
    applyChanges(
      changes.filter(function (f) {
        return !(ALREADY[f.entidad] && ALREADY[f.entidad](f, payments));
      }),
      T
    );
  }
  /**
   * Sales in an incremental page that the compact first sync left out (created before the cut-off, not on this device) arrive with
   * only what changed: their other lines and payments are fetched (routero_sync_compacto mode 'ventas', current state, same visibility).
   * Any error stops the cycle (nothing applied, retried on the next event).
   */
  async function completeSales(c, key, changes) {
    var st = compactState(key);
    if (!st || !st.terminado || st.abandonado || !st.desde || (st.historial && st.historial.completo)) return [];
    var since = new Date(st.desde).getTime(),
      ids = [],
      seen = {};
    changes.forEach(function (f) {
      if (f.baja || f.entidad !== "ventas" || !f.fila || seen[f.id] || D().venta(f.id)) return;
      if (!(new Date(f.fila.creada_en).getTime() < since)) return; // a sale since the cut-off: its rows come with it
      seen[f.id] = true;
      ids.push(f.id);
    });
    var rows = [];
    for (var i = 0; i < ids.length; i += 200) {
      var batch = ids.slice(i, i + 200),
        sig = null;
      for (var n = 0; n < MAX_PAGES; n++) {
        var r = await rpc(c, "routero_sync_compacto", {
          p_empresa: c.empresaId,
          p_modo: "ventas",
          p_tope: null,
          p_corte: null,
          p_dias: RECENT_DAYS,
          p_entidad: sig ? sig.entidad : null,
          p_despues: sig ? sig.despues : null,
          p_limite: Math.max(1, Number(window.ROUTERO_PAGINA_COMPACTA) || COMPACT_PAGE),
          p_ventas: batch,
        });
        if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios))
          throw new Error(LP.t("sy.q"));
        rows = rows.concat(r.cambios);
        sig = r.siguiente && r.siguiente.entidad ? r.siguiente : null;
        if (!sig) break;
      }
    }
    return rows;
  }
  /**
   * One page of what the first sync left out, never at the same time as a sync cycle (a tombstone read by the cycle must not be undone
   * by an older copy). part = "movimientos" or "historial": the server's mode and the place in the state. Resolves true when it was the last.
   */
  async function latePageOf(c, key, part) {
    while (running || latePage) {
      try {
        await (running || latePage);
      } catch (e) {
        /* the cycle reports its own error */
      }
    }
    latePage = (async function () {
      var st = compactState(key);
      if (!st || !st[part] || st[part].completo) return true;
      var r = await requestCompact(c, part, st, st[part].siguiente);
      if (r && r.estado === "cursor_invalido" && st[part].siguiente) {
        st[part].siguiente = null; // the row the next page started from was deleted: from the first page (what is here is not repeated)
        return false;
      }
      if (!r || typeof r !== "object" || r.estado !== "ok" || !Array.isArray(r.cambios)) throw new Error(LP.t("sy.q"));
      var T = {};
      if (part === "movimientos") applyMovements(r.cambios, T);
      else applyHistory(r.cambios, T);
      st[part].cargadas = (st[part].cargadas || 0) + r.cambios.length;
      st[part].siguiente =
        r.siguiente && r.siguiente.entidad
          ? { entidad: String(r.siguiente.entidad), despues: r.siguiente.despues || null }
          : null;
      var last = !st[part].siguiente;
      if (last && part === "movimientos") {
        st.movimientos.completo = true;
        settleBalances(st);
      } else if (last) fullHistory(key, T);
      D().remotoAplicado(Object.keys(T));
      return last;
    })();
    try {
      return await latePage;
    } finally {
      latePage = null;
    }
  }
  /** Pages come newest first and the list is kept oldest first: each page goes before what is already there, after the opening balances. */
  function applyMovements(changes, T) {
    var l = D().movimientos(),
      before = l.length;
    applyChanges(changes, T);
    var page = l.splice(before).reverse(),
      start = l.findIndex(function (m) {
        return m.tipo !== "saldo";
      });
    var rest = l.splice(start < 0 ? l.length : start);
    page.concat(rest).forEach(function (m) {
      l.push(m);
    });
    rememberMovements();
  }
  /** Every page of one part, one load at a time. onAdvance(n) gets the rows received so far. */
  function loadPart(part, onAdvance) {
    if (loading[part]) return loading[part];
    loading[part] = (async function () {
      var c = ctx(),
        key = sessionKey();
      if (!c) throw new Error(LP.t("sy.hist.sinRed"));
      for (var i = 0; i < MAX_PAGES * 10; i++) {
        var ready = await latePageOf(c, key, part);
        var st = compactState(key);
        if (onAdvance) {
          try {
            onAdvance(st && st[part] ? st[part].cargadas || 0 : 0);
          } catch (e) {
            /* nada */
          }
        }
        if (ready) return true;
      }
      return false;
    })();
    var over = function () {
      loading[part] = null;
    };
    loading[part].then(over, over);
    return loading[part];
  }
  /** Are there stock movements since the cut-off that this device has not asked for? (The stock itself is always complete.) */
  function movementsPending() {
    var st = compactState(sessionKey());
    return !!st && st.terminado && !st.movimientos.completo;
  }
  /** Brings the stock movements since the cut-off, for the screens that list them. Resumes where it stopped. */
  function loadMovements(onAdvance) {
    return movementsPending() ? loadPart("movimientos", onAdvance) : Promise.resolve(true);
  }
  /**
   * Loads the older history this device left out at the first sync, page by page (resumes where it stopped). Resolves true when
   * everything is on the device.
   */
  function loadHistory(onAdvance) {
    // the recent movements first: the opening balances can only leave the list when nothing is missing after them either
    return loadMovements().then(function () {
      return loadPart("historial", onAdvance);
    });
  }
  /** For the screens: null when this device has the whole history, else { desde: "YYYY-MM-DD" (first day it has), cargando }. */
  function history() {
    var st = compactState(sessionKey());
    if (!st || !st.corte || !st.terminado || (st.historial && st.historial.completo)) return null;
    return { desde: st.corte, cargando: !!loading.historial };
  }
  /**
   * The notice a screen shows while older history is not on this device. desde = first day the screen needs ("YYYY-MM-DD"); without
   * it the notice is shown whenever history is missing. "" when nothing is missing.
   */
  function historyNotice(since) {
    var h = history();
    if (!h || (since && since >= h.desde)) return null;
    var U = LP.util,
      ic = LP.ui && LP.ui.IC ? LP.ui.IC.alerta || null : null;
    return dom(
      "div",
      { class: "aviso-caja aviso mb", "data-historial-aviso": "" },
      ic,
      dom("span", { class: "crece" }, LP.t("sy.hist.aviso", { fecha: U.shortDate(h.desde) })),
      dom(
        "button",
        { type: "button", class: "btn btn-chico", "data-historial-cargar": "", disabled: h.cargando },
        LP.t(h.cargando ? "sy.hist.cargando" : "sy.hist.cargar")
      )
    );
  }
  function onHistoryPress(ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("[data-historial-cargar]") : null;
    if (!b || b.disabled) return;
    b.disabled = true;
    b.textContent = LP.t("sy.hist.cargando");
    loadHistory(function (n) {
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
  if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("click", onHistoryPress);

  function refreshProfile() {
    try {
      if (LP.ui && LP.ui.refreshMenu) LP.ui.refreshMenu();
    } catch (e) {
      /* nada */
    }
  }
  /**
   * Redraws the screen with what the server just sent. While a dialog is open or the person is typing it waits: the redraw runs
   * when the last dialog closes (lp:sin-modales) or the field loses focus. Without that wait, a sale saved online kept its
   * "provisional ticket" notice: the final number arrived while the receipt preview was open (tester, Dec 18).
   */
  var pendingRefresh = false;
  function busy() {
    return (
      !!document.querySelector("#capa-modales [role=dialog]:not(.cerrando *)") ||
      !!(
        document.activeElement &&
        document.activeElement.matches &&
        document.activeElement.matches("input, select, textarea, [contenteditable]")
      )
    );
  }
  function waitAndRefresh() {
    if (pendingRefresh) return;
    pendingRefresh = true;
    var ready = function (ev) {
      if (ev.type === "focusout" && ev.relatedTarget) return; // focus moved to another field: still typing
      document.removeEventListener("lp:sin-modales", ready);
      document.removeEventListener("focusout", ready);
      pendingRefresh = false;
      refreshScreen();
    };
    document.addEventListener("lp:sin-modales", ready);
    document.addEventListener("focusout", ready);
  }
  function refreshScreen() {
    try {
      if (typeof document === "undefined" || !LP.ui || !LP.ui.ruta) return;
      var route = LP.ui.ruta();
      if (!route || !/^(inicio|ventas|entregas|clientes|pagos)$/.test(route.nombre)) return;
      if (busy()) return waitAndRefresh();
      LP.ui.refrescar();
    } catch (e) {
      /* nada */
    }
  }

  /** One cycle: send the queue and read the changes. If something was waiting for a version the read brought, it repeats once. */
  async function cycle() {
    var c = ctx();
    if (!c) return;
    try {
      await verifySession(c);
      if (liveOff) listen(c);
      if (LP.legal) await LP.legal.syncPending();
      for (var back = 0; back < 2; back++) {
        var expect = await send(c);
        var n = await fetchIt(c);
        offline = false;
        lastError = "";
        cycleError = null;
        retries.exito();
        clearTimeout(resendTimer);
        resendTimer = 0;
        if (n) refreshScreen();
        if (!expect || !n) break;
      }
      await pollHistory(c, sessionKey());
    } catch (e) {
      if (e.status === 401 || /^PGRST30[12]$/.test(e.code)) requestSession();
      lastError = e.message;
      cycleError = e;
      retries.fallo(e); // overload (429/5xx/57014/timeouts): the next triggers (Realtime signal, user action, reconnect) are skipped until the backoff ends; queued ops stay "pendiente" and resendWhenWaitEnds sends them
    } finally {
      show();
    }
  }
  function resendWhenWaitEnds() {
    if (resendTimer || !retries.enEspera() || !accounts().pendientes) return;
    resendTimer = setTimeout(function () {
      resendTimer = 0;
      sync();
    }, retries.restante());
  }
  /** Syncs now. If a cycle is already running, asks for another when it finishes and returns the same promise. */
  function sync() {
    if (!open || !ctx()) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    if (retries.enEspera()) {
      resendWhenWaitEnds(); // server overloaded: signals, reconnects and writes wait for the backoff
      return Promise.resolve();
    }
    running = (async function () {
      try {
        while (latePage) {
          try {
            await latePage;
          } catch (e) {
            /* the history loader reports it */
          }
        }
        do {
          again = false;
          await cycle();
        } while (again && ctx() && !retries.enEspera());
      } finally {
        running = null;
        resendWhenWaitEnds();
      }
    })();
    return running;
  }

  /* ------------------------------------------------------------------
     Manual reconciliation
     ------------------------------------------------------------------ */
  /** Removes an operation and everything that depended on it. Returns how many were removed. */
  /** Actions that can be resent with the current version and a new op_id (the server answers "conflicto" with the row). */
  var RESENDABLE = {
    aplicar: true,
    "ruta.guardar": true,
    "variante.guardar": true,
    "camion.guardar": true,
    "base.guardar": true,
  };
  function discard(opId) {
    var c = queue(),
      n = 0,
      outside = [opId],
      change = true;
    while (change) {
      change = false;
      c.ops.forEach(function (o) {
        if (
          outside.indexOf(o.op_id) < 0 &&
          o.depende_de.some(function (d) {
            return outside.indexOf(d) >= 0;
          })
        ) {
          outside.push(o.op_id);
          change = true;
        }
      });
    }
    c.ops = c.ops.filter(function (o) {
      if (outside.indexOf(o.op_id) >= 0) {
        n++;
        return false;
      }
      return true;
    });
    return n;
  }
  /**
   * "servidor": the local change is discarded and the server's current row is used.
   * "mio": the same change is sent again on top of the current version, with a new op_id.
   */
  async function resolve(opId, asText) {
    var c = queue(),
      op = c.ops.filter(function (o) {
        return o.op_id === opId;
      })[0];
    if (!op) return false;
    var T = {},
      ix = { movimientos: {}, ventas: {} },
      server = op.servidor;
    if (asText === "mio" && server && server.baja) return false; // nothing to resend onto: the row no longer exists there
    if (asText === "mio" && op.estado === "conflicto" && server && RESENDABLE[op.accion]) {
      var newOne = uuid(),
        old = op.op_id;
      op.op_id = newOne;
      op.version_base = server.version;
      op.estado = "pendiente";
      op.intentos = 0;
      delete op.respuesta;
      delete op.error;
      delete op.servidor;
      c.ops.forEach(function (o) {
        o.depende_de = o.depende_de.map(function (d) {
          return d === old ? newOne : d;
        });
      });
    } else {
      discard(opId);
      if (asText === "servidor" && server && server.baja && DEACTIVATED[op.entidad])
        DEACTIVATED[op.entidad]({ entidad: op.entidad, id: op.id, baja: true }, T, ix);
      else if (asText === "servidor" && server && ROWS[op.entidad])
        ROWS[op.entidad]({ entidad: op.entidad, id: op.id, fila: server.fila }, T, ix);
    }
    D().remotoAplicado(Object.keys(T));
    show();
    sync();
    return true;
  }

  /* ------------------------------------------------------------------
     Startup: events and Realtime
     ------------------------------------------------------------------ */
  async function start() {
    if (!LP.login || !LP.login.activo) return;
    if (!window.crypto || !window.crypto.randomUUID) blocked = LP.t("sy.t");
  }
  /** Closing the tab with unsent operations would lose them: the browser asks for confirmation. */
  function beforeClose(ev) {
    if (!accounts().pendientes) return;
    ev.preventDefault();
    ev.returnValue = "";
  }

  /** Screens that react to the company's signal (the panel) share this client's single Realtime subscription. Returns the way out. */
  var signalListeners = [];
  function onSignal(f) {
    signalListeners.push(f);
    return function () {
      var i = signalListeners.indexOf(f);
      if (i >= 0) signalListeners.splice(i, 1);
    };
  }
  /** A signal from the server. This device's own writes come back as a signal too: when the revision it announces is already
      read (the write's own cycle read it) and nothing is queued, there is nothing new to fetch, so that echo costs no request. */
  function notifyListeners(payload) {
    signalListeners.slice().forEach(function (f) {
      try {
        f(payload);
      } catch (e) {
        /* one screen's error must not stop the others or the sync */
      }
    });
  }
  function signalReceived(payload) {
    notifyListeners(payload);
    var c = ctx(),
      row = payload && payload.new;
    if (c && row && row.revision !== undefined) {
      var cl = queue(),
        cursor = cl.cursores[c.empresaId + "|" + c.usuarioId] || 0;
      if (Number(row.revision) <= cursor && !accounts().pendientes) return;
    }
    sync();
  }
  function leaveChannel() {
    var old = channel;
    channel = null;
    liveOff = false;
    old.unsubscribe();
  }
  function listen(c) {
    if (channel && companyChannel !== c.empresaId) leaveChannel(); // another company in the same tab: the signal is per company
    if (channel || !c.sb.channel) return;
    companyChannel = c.empresaId;
    try {
      var own = c.sb
        .channel("routero-" + c.empresaId)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "routero_senal", filter: "empresa_id=eq." + c.empresaId },
          signalReceived
        );
      channel = own;
      own.subscribe(function (st) {
        if (channel !== own) return; // a channel this device already left also says CLOSED
        liveOff = st !== "SUBSCRIBED";
        if (st === "CLOSED") channel = null; // the library only rejoins by itself after an error; the next cycle opens a new one
        show();
        if (liveOff) return;
        notifyListeners(null); // (re)connected: signals may have been missed, so screens that listen (the panel) read again too
        sync();
      });
    } catch (e) {
      channel = null;
    }
  }

  /**
   * When a company is chosen: sets up the triggers and does the FIRST full read. Fails if that read didn't get to read
   * the server (no network, expired session…): without a server there's no entering. Can be called again when the company changes.
   */
  async function openIt() {
    var c = ctx();
    if (!c) {
      show();
      return;
    }
    link();
    show();
    listen(c);
    if (LP.suscripciones) await LP.suscripciones.actualizar(); // opening the company: the one read that does not come with a sync page
    if (!open) {
      open = true;
      if (typeof window.addEventListener === "function") {
        window.addEventListener("online", sync);
        window.addEventListener("beforeunload", beforeClose);
      }
      if (typeof document !== "undefined" && document.addEventListener)
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") sync();
        });
    }
    await sync();
    if (!read[c.empresaId + "|" + c.usuarioId]) throw cycleError || new Error(lastError || LP.t("sy.c"));
  }

  /* ------------------------------------------------------------------
     Panel (conflicts and pending items)
     ------------------------------------------------------------------ */
  var ACTION_NAME = LP.i18n.vivo(function () {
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
    if (!LP.ui || !session()) return;
    var c = queue(),
      s = session();
    var own = c.ops.filter(function (o) {
      return o.empresa_id === s.empresaId && o.usuario_id === s.usuarioId;
    });
    function row(o) {
      var deactivated = !!(o.servidor && o.servidor.baja); // the row was deleted on the server: only "keep the server's" makes sense
      var state =
        o.estado === "conflicto"
          ? LP.t(deactivated ? "sy.bajaServidor" : "sy.13")
          : o.estado === "rechazada"
            ? LP.t("sy.14") + " " + o.error || ""
            : bloqueada(o)
              ? LP.t("sy.15")
              : LP.t.val("Pendiente") + (o.error ? " · " + o.error : "");
      var buttons = [];
      if (o.estado === "conflicto" && o.servidor && RESENDABLE[o.accion])
        buttons.push(
          dom(
            "button",
            { type: "button", class: "btn btn-chico", "data-r": "servidor", "data-op": o.op_id },
            LP.t("sy.16")
          ),
          deactivated
            ? null
            : dom(
                "button",
                { type: "button", class: "btn btn-chico", "data-r": "mio", "data-op": o.op_id },
                LP.t("sy.17")
              )
        );
      if (o.estado !== "pendiente")
        buttons.push(
          dom(
            "button",
            { type: "button", class: "btn btn-chico", "data-r": "descartar", "data-op": o.op_id },
            LP.t("sy.18")
          )
        );
      return dom(
        "div",
        { class: "fila-lista" },
        dom(
          "div",
          { class: "crece" },
          dom("div", { class: "nombre-fila" }, ACTION_NAME[o.accion] || o.accion, " · ", o.entidad),
          dom("div", { class: "sub" }, state)
        ),
        buttons
      );
    }
    var sl = Object.keys(c.soloLocal)
      .map(function (k) {
        return LP.t("fx.nDe", { n: c.soloLocal[k], total: LP.t("fx.sl." + k) });
      })
      .join(", ");
    var m = LP.ui.modal({
      titulo: LP.t("sy.19"),
      contenido: [
        dom("p", { role: "status", id: "sync-status" }, text),
        liveOff ? dom("p", { class: "aviso-caja aviso" }, LP.t("sy.liveLong")) : null,
        own.length ? dom("div", { class: "lista-filas" }, own.map(row)) : dom("p", { class: "sub" }, LP.t("sy.1a")),
        accounts().ajenas ? dom("p", { class: "aviso-caja aviso" }, LP.t("sy.1b")) : null,
        sl ? dom("p", { class: "sub mt" }, LP.t("sy.1c") + " ", sl, ".") : null,
        c.avisos.length
          ? [
              dom("h4", { class: "mt" }, LP.t("sy.1d")),
              dom(
                "ul",
                null,
                c.avisos.slice(-5).map(function (a) {
                  return dom("li", null, a.texto);
                })
              ),
            ]
          : null,
      ],
      botones: [
        {
          texto: LP.t("sy.1e"),
          accion: function () {
            retries.exito();
            sync();
            return false;
          },
        },
        { texto: LP.t("sync.12") },
      ],
    });
    LP.ui.al(m.el, "click", "[data-r]", function (b) {
      var id = b.getAttribute("data-op"),
        asText = b.getAttribute("data-r");
      Promise.resolve(asText === "descartar" ? (discard(id), D().guardarAhora()) : resolve(id, asText)).then(
        function () {
          m.cerrar();
          show();
          panel();
        }
      );
    });
  }

  return {
    detener: function () {
      blocked = true;
      if (channel) leaveChannel();
    },
    activo: active,
    iniciar: start,
    abrir: openIt,
    alLeerPagina: function (fn) {
      pageRead = fn;
    },
    alSenal: onSignal,
    sincronizar: sync,
    texto: function () {
      text = computeText();
      return text;
    },
    panel: panel,
    resolver: resolve,
    definitionsChanged: definitionsChanged,
    descartar: discard,
    cuentas: accounts,
    soloLocal: localOnly,
    saleOp: saleOp,
    creditsOp: creditsOp,
    voidOp: voidOp,
    customerOp: customerOp,
    customerDeactivateOp: customerDeactivateOp,
    productDeleteOp: productDeleteOp,
    productOp: productOp,
    opConfig: opConfig,
    startCounters: startCounters,
    routeOp: routeOp,
    deliveryOp: deliveryOp,
    inventoryOp: inventoryOp,
    choferes: drivers,
    historial: history,
    historyNotice: historyNotice,
    loadHistory: loadHistory,
    movementsPending: movementsPending,
    loadMovements: loadMovements,
    RECENT_DAYS: RECENT_DAYS,
  };
})();
