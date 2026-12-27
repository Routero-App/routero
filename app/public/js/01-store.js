/* =====================================================================
   01-store.js — Data layer (LP.datos)

   - Memory only. Nothing is stored on the device (no IndexedDB, no localStorage): the truth is in Supabase.
   - When a company is chosen the store starts empty and js/04-entity-sync.js fills it from the server; every write
     is sent to the server right away. Reads are synchronous over the in-memory copy.
   - Without Routero sign-in (tests and local development, without Supabase configuration) the
     neutral seed is loaded into memory.
   - All money in whole CENTS.
   - Collections: config, clientes, productos, ventas, pagos, movimientos, meta.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.datos = (function () {
  "use strict";
  var U = LP.util;
  var SCHEMA = 1;
  var COLLECTIONS = ["config", "clientes", "productos", "ventas", "pagos", "movimientos", "meta"];
  // In-memory space. Without a company (local mode) it's "lapopular". With Routero sign-in each company has its own
  // and they never mix: when the company changes everything starts from zero.
  var space = { empresaId: null, nombre: "" };
  function setSpace(companyId, name) {
    var id = companyId ? String(companyId).replace(/[^A-Za-z0-9_-]/g, "") : "";
    if (companyId && !id) throw new Error(LP.t("alm.1"));
    space = id ? { empresaId: id, nombre: String(name || "") } : { empresaId: null, nombre: "" };
  }

  var db = { config: null, clientes: [], productos: [], ventas: [], pagos: [], movimientos: [], meta: {}, cola: null };
  var listeners = [];
  var paidCache = null; // ventaId → centavos pagados
  var variantCache = null; // varianteId → { producto, variante }

  function clear() {
    db = { config: null, clientes: [], productos: [], ventas: [], pagos: [], movimientos: [], meta: {}, cola: null };
  }

  /** Starts the in-memory store: empty for a Routero company (the server fills it), with the seed in local mode. */
  function start(opts) {
    opts = opts || {};
    setSpace(opts.empresaId, opts.nombre);
    clear();
    if (space.empresaId) seedCompany(space.nombre);
    else if (window.LP_SIN_ASISTENTE) seed();
    else seedNew();
    db.cola = normalizeQueue(null);
    completeConfig();
    invalidate();
    return Promise.resolve();
  }

  /** Before a company is chosen (Routero mode): nothing from anyone. Neutral configuration, in memory only. */
  function startWithoutCompany() {
    setSpace(null);
    clear();
    db.config = neutralConfig("");
    db.cola = normalizeQueue(null);
    space = { empresaId: null, nombre: "", sinEmpresa: true };
    completeConfig();
    invalidate();
    return Promise.resolve();
  }

  /** Neutral configuration of a Routero company: nothing from La Popular (trucks, zones, minimum order, taxes, notices). */
  function neutralConfig(name) {
    var imp = ((LP.semilla || {}).config || {}).impresion;
    var n = String(name || "");
    return {
      esquema: SCHEMA,
      empresa: {
        nombre: n || "Mi empresa",
        telefono: "",
        email: "",
        avisoLegal: "",
        lineaSoda: "",
        pie1: "",
        pie2: LP.t("alm.6"),
      },
      marca: {
        nombre: n || "Mi empresa",
        nombreCorto: shortNameOf(n) || "Mi empresa",
        eslogan: "",
        logo: "",
        colorPrincipal: "#12263F",
        colorAcento: "#F0761E",
        telefono: "",
        email: "",
        sitioWeb: "",
        ciudad: "",
        estado: "",
        logoEnRecibo: false,
      },
      impresion: imp
        ? U.clonar(imp)
        : {
            metodo: "passprnt",
            papel: "3",
            copias: 1,
            corte: "partial",
            puntos: { 3: 576, 4: 832 },
            columnas: { 3: 42, 4: 60 },
            mostrarFirma: true,
          },
      numeracion: { proximoTicket: 1001, proximoRecibo: 1001, proximoCliente: 1000, proximaCotizacion: 1 },
      impuestos: { ivaPct: 0, ivaActivo: false, sodaCentavosOz: 0, sodaActivo: false },
      vendedores: [],
      vendedorActual: "",
      zonas: [],
      camiones: [],
      bases: [],
      diasPorZona: {},
      margenPorCaja: 0,
      pedidoMinimoCajas: 0,
      tiposCliente: [LP.t("alm.7"), LP.t("alm.8"), LP.t("alm.9"), LP.t("alm.a"), LP.t("alm.b")],
      categorias: ["General"],
    };
  }
  /** New Routero company: its own name, no products, no customers (only the "General public" used by the point of sale), no sales. */
  function seedCompany(name) {
    db.config = neutralConfig(name);
    db.clientes = [
      {
        id: "CL-0000",
        nombre: LP.t("alm.c"),
        contacto: "",
        cargoContacto: "",
        telefono: "",
        telefono2: "",
        email: "",
        direccion: "",
        ciudad: "",
        estado: "",
        cp: "",
        zona: "",
        tipo: "",
        estadoCliente: "Activo",
        vendedor: "",
        diasFijos: [],
        frecuencia: "Semanal",
        horaLlamar: "",
        formaContacto: "Llamada",
        formaPago: "",
        horaRecibir: "",
        avisoChofer: "",
        notas: LP.t("alm.f"),
        preciosEspeciales: {},
        creado: new Date().toISOString(),
        actualizado: new Date().toISOString(),
        especial: true,
      },
    ];
    db.productos = [];
    db.ventas = [];
    db.pagos = [];
    db.movimientos = [];
    db.meta = { esquema: SCHEMA, creado: new Date().toISOString(), empresaId: space.empresaId, nueva: true };
  }

  /** Factory data (first time). */
  function seed() {
    var s = LP.semilla || {};
    db.config = U.clonar(s.config || {});
    db.clientes = U.clonar(s.clientes || []);
    db.productos = U.clonar(s.productos || []);
    db.ventas = [];
    db.pagos = [];
    db.movimientos = [];
    db.meta = { esquema: SCHEMA, creado: new Date().toISOString() };
  }

  /** Fills in missing configuration fields (from old versions). */
  function completeConfig() {
    var neutral = !!space.empresaId || !!space.sinEmpresa;
    var def = neutral ? neutralConfig("") : (LP.semilla && LP.semilla.config) || {};
    var c = (db.config = db.config || {});
    Object.keys(def).forEach(function (k) {
      if (c[k] === undefined) c[k] = U.clonar(def[k]);
      else if (def[k] && typeof def[k] === "object" && !Array.isArray(def[k])) {
        Object.keys(def[k]).forEach(function (k2) {
          if (c[k][k2] === undefined) c[k][k2] = U.clonar(def[k][k2]);
        });
      }
    });
    c.numeracion = c.numeracion || {};
    if (!c.numeracion.proximaCotizacion) c.numeracion.proximaCotizacion = 1;
    if (!c.numeracion.proximoTicket) c.numeracion.proximoTicket = 1001;
    if (!c.numeracion.proximoRecibo) c.numeracion.proximoRecibo = 1001;
    if (!c.numeracion.proximoCliente) c.numeracion.proximoCliente = 1000;
    // margin: the seed stores it in cents (189). If it came in dollars (1.89) it's converted.
    if (
      typeof c.margenPorCaja === "number" &&
      c.margenPorCaja > 0 &&
      c.margenPorCaja < 50 &&
      Math.round(c.margenPorCaja) !== c.margenPorCaja
    ) {
      c.margenPorCaja = Math.round(c.margenPorCaja * 100);
    }
    if (!c.camiones) c.camiones = [];
    if (!Array.isArray(c.bases)) c.bases = []; // departure and parking bases (js/27-bases.js)
    if (!c.diasPorZona) c.diasPorZona = {};
    c.diasReparto = U.setDeliveryDays(c.diasReparto); // the company's delivery days (Monday to Sunday by default)
    completeBrand(c, neutral);
  }

  /** "Mi Empresa Distribuidora" → "Mi Empresa" (short name for the bar). */
  function shortNameOf(name) {
    var n = String(name || "")
      .replace(/\s+(distribuidora|distribuidor|distribuciones|distributors?|inc\.?|llc|corp\.?)\s*$/i, "")
      .trim();
    return n || String(name || "");
  }
  var LOGO_REF =
    /^storage:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/logo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpeg|png)$/;
  /**
   * config.marca = { nombre, nombreCorto, eslogan, logo ("storage:<path>" or ""), colorPrincipal, colorAcento, telefono, email, sitioWeb, ciudad, estado, logoEnRecibo }
   * Whatever is missing is taken from config.empresa and, if there is one, from the brand of the company's data package (seed),
   * so that existing installations look exactly the same.
   */
  function completeBrand(c, neutral) {
    var e = c.empresa || {},
      m = (c.marca = c.marca && typeof c.marca === "object" ? c.marca : {});
    function d(k, v) {
      if (m[k] === undefined || m[k] === null) m[k] = v;
    }
    d("nombre", e.nombre || "Mi empresa");
    d("nombreCorto", shortNameOf(m.nombre));
    d("eslogan", "");
    d("logo", "");
    // The logo can only be a Storage reference of this form (08-photo-storage.js); anything else (bytes, link) is dropped.
    if (typeof m.logo !== "string" || !LOGO_REF.test(m.logo)) m.logo = "";
    d("colorPrincipal", "#12263F");
    d("colorAcento", "#F0761E");
    d("telefono", e.telefono || "");
    d("email", e.email || "");
    d("sitioWeb", "");
    d("ciudad", "");
    d("estado", "");
    d("logoEnRecibo", false);
    if (!m.logo) m.logoEnRecibo = false;
  }

  /** New, empty installation (that of a company that hasn't chosen anything yet): filled by the wizard. */
  function seedNew() {
    var s = LP.semilla || {};
    seed();
    var c = db.config;
    c.empresa = {
      nombre: "Mi empresa",
      telefono: "",
      email: "",
      avisoLegal: "",
      lineaSoda: "",
      pie1: "",
      pie2: LP.t("alm.6"),
    };
    c.marca = {
      nombre: "Mi empresa",
      nombreCorto: "Mi empresa",
      eslogan: "",
      logo: "",
      colorPrincipal: "#12263F",
      colorAcento: "#F0761E",
      telefono: "",
      email: "",
      sitioWeb: "",
      ciudad: "",
      estado: "",
      logoEnRecibo: false,
    };
    c.vendedores = [];
    c.vendedorActual = "";
    c.zonas = [];
    c.camiones = [];
    c.diasPorZona = {};
    c.categorias = ["General"];
    c.margenPorCaja = 0;
    c.pedidoMinimoCajas = 0;
    c.numeracion = { proximoTicket: 1001, proximoRecibo: 1001, proximoCliente: 1000, proximaCotizacion: 1 };
    db.productos = [];
    db.clientes = U.clonar(
      (s.clientes || []).filter(function (x) {
        return x.id === "CL-0000";
      })
    );
    db.clientes.forEach(function (x) {
      x.ciudad = "";
      x.estado = "";
    });
    db.meta.asistentePendiente = true;
    db.meta.asistentePaso = 1;
    // What comes from the seed (the catalog of the company's data package) counts as "already seen": it isn't added again on its own.
  }
  /** Adds the sample products (the seed) to an empty catalog. */
  function loadSampleCatalog() {
    if (space.empresaId) return 0; // La Popular's catalog isn't offered to other companies: use "Load sample material"
    var s = LP.semilla || {},
      n = 0;
    (s.productos || []).forEach(function (sp) {
      if (
        db.productos.some(function (p) {
          return p.id === sp.id;
        })
      )
        return;
      db.productos.push(U.clonar(sp));
      n++;
    });
    ((s.config && s.config.categorias) || []).forEach(function (cat) {
      if (db.config.categorias.indexOf(cat) < 0) db.config.categorias.push(cat);
    });
    db.config.categorias = db.config.categorias.filter(function (cat) {
      return (
        cat !== "General" ||
        db.productos.some(function (p) {
          return p.categoria === "General";
        })
      );
    });
    change(["productos", "config"]);
    return n;
  }
  /** Is the first-time wizard still unfinished? */
  function pendingWizard() {
    return !!db.meta.asistentePendiente;
  }
  function finishWizard() {
    delete db.meta.asistentePendiente;
    delete db.meta.asistentePaso;
    change(["meta"]);
  }

  /** A change in memory: the screen is notified and, in Routero mode, the queue is sent to the server right away. Returns the send's promise. */
  function change(collections) {
    invalidate();
    var p = Promise.resolve();
    if (
      routeroMode() &&
      collections.some(function (c) {
        return c !== "meta";
      })
    )
      p = LP.syncEntidad.sincronizar();
    notify();
    return p;
  }

  /* ------------------------------------------------------------------
     Routero mode (per-entity sync, js/04-entity-sync.js)
     Only when there is a Routero sign-in and a chosen company.
     ------------------------------------------------------------------ */
  function routeroMode() {
    return !!(LP.syncEntidad && LP.syncEntidad.activo());
  }
  function normalizeQueue(c) {
    c = c && typeof c === "object" ? c : {};
    c.empresaId = c.empresaId || null;
    c.usuarioId = c.usuarioId || null;
    ["ops", "avisos"].forEach(function (k) {
      if (!Array.isArray(c[k])) c[k] = [];
    });
    ["cursores", "mapa", "versiones", "rutas", "paradas", "rutaIds", "soloLocal", "huerfanas", "compacto"].forEach(
      function (k) {
        if (!c[k] || typeof c[k] !== "object") c[k] = {};
      }
    );
    return c;
  }
  /** Id of a new record: UUID in Routero mode (the server requires UUIDs); without a session, the usual one. */
  function newId(prefix) {
    return routeroMode() && window.crypto && crypto.randomUUID ? crypto.randomUUID() : U.id(prefix);
  }
  /** Adds an operation to the in-memory queue (sent in the next sync cycle). */
  function enqueueOp(op) {
    db.cola.ops.push(op);
    return op;
  }
  /** Changes coming from the server, already applied in memory: caches and screen are refreshed, nothing is queued. */
  function remoteApplied() {
    invalidate();
    notify();
  }

  function notify() {
    listeners.forEach(function (fn) {
      try {
        fn("datos");
      } catch (er) {
        if (window.console) console.warn(er);
      }
    });
  }

  function invalidate() {
    paidCache = null;
    variantCache = null;
    loadedCache = null;
  }

  /* ------------------------------------------------------------------
     Configuration
     ------------------------------------------------------------------ */
  function config() {
    return db.config;
  }
  function saveConfig(c) {
    if (routeroMode()) LP.syncEntidad.opConfig(c);
    c.diasReparto = U.setDeliveryDays(c.diasReparto);
    db.config = c;
    change(["config"]);
  }
  /** Moves an old truck ("CAM-1") to a new id (Routero UUID) and also changes the deliveries that use it. */
  function renameTruck(old, newOne) {
    var list = db.config.camiones || [],
      cam = list.filter(function (x) {
        return x.id === old;
      })[0];
    if (
      !cam ||
      list.some(function (x) {
        return x.id === newOne;
      })
    )
      return false;
    cam.id = newOne;
    db.ventas.forEach(function (v) {
      if (v.entrega && v.entrega.camionId === old) v.entrega.camionId = newOne;
    });
    if (routeroMode()) LP.syncEntidad.opConfig(db.config);
    change(["config", "ventas"]);
    return true;
  }

  /* ------------------------------------------------------------------
     Clientes
     ------------------------------------------------------------------ */
  function customers() {
    return db.clientes;
  }
  function customer(id) {
    for (var i = 0; i < db.clientes.length; i++) if (db.clientes[i].id === id) return db.clientes[i];
    return null;
  }
  /** Applies a customer save (local record + sync operation) WITHOUT marking changes: returns the collections touched.
      guardarCliente uses it with a single record; saveCustomers (import) with a batch and a single cambiar. */
  function applyCustomer(c) {
    var now = new Date().toISOString();
    c.actualizado = now;
    var send = routeroMode() && !c.demo; // sample material belongs to this device only: it's never queued
    if (!c.id) {
      if (routeroMode()) {
        c.id = newId("CL-"); // Routero: UUID, no local counter
        c.creado = now;
        if (!c.preciosEspeciales) c.preciosEspeciales = {};
        LP.syncEntidad.customerOp(c, true);
        db.clientes.push(c);
        return ["clientes"];
      }
      var n = db.config.numeracion.proximoCliente;
      while (customer("CL-" + n)) n++;
      c.id = "CL-" + n;
      db.config.numeracion.proximoCliente = n + 1;
      c.creado = now;
      if (!c.preciosEspeciales) c.preciosEspeciales = {};
      db.clientes.push(c);
      return ["clientes", "config"];
    }
    if (send) LP.syncEntidad.customerOp(c, false);
    var i = db.clientes.findIndex(function (x) {
      return x.id === c.id;
    });
    if (i >= 0) db.clientes[i] = c;
    else db.clientes.push(c);
    return ["clientes"];
  }
  function saveCustomer(c) {
    change(applyCustomer(c));
    return c;
  }
  /** Saves several customers (batch import): a single call to cambiar → ONE save and ONE send to the server per batch, not one per row.
      Returns a promise that resolves when the batch has been written on the device. */
  function saveCustomers(list, opts) {
    var cols = {};
    opts = opts || {};
    list.forEach(function (c) {
      applyCustomer(c).forEach(function (k) {
        cols[k] = true;
      });
    });
    if (opts.antes) opts.antes(); // with the ids already assigned and before writing: whatever is noted in meta travels in the SAME write
    (opts.extra || []).forEach(function (k) {
      cols[k] = true;
    });
    return Object.keys(cols).length ? change(Object.keys(cols)) : Promise.resolve();
  }
  /** Removes several customers at once (undo an import). A customer with sales or collections isn't deleted: it's left Inactive.
      In Routero the removal travels through the queue (customerDeactivateOp). Returns { borrados, desactivados }. */
  function withdrawCustomers(ids) {
    var res = { borrados: 0, desactivados: 0 },
      remove = {},
      movement = {};
    db.ventas.forEach(function (v) {
      movement[v.clienteId] = true;
    });
    db.pagos.forEach(function (p) {
      movement[p.clienteId] = true;
    });
    ids.forEach(function (id) {
      var c = customer(id);
      if (!c || id === "CL-0000") return;
      if (movement[id]) {
        c.estadoCliente = "Inactivo";
        applyCustomer(c);
        res.desactivados++;
      } else {
        if (routeroMode() && !c.demo) LP.syncEntidad.customerDeactivateOp(c);
        remove[id] = true;
        res.borrados++;
      }
    });
    if (res.borrados)
      db.clientes = db.clientes.filter(function (c) {
        return !remove[c.id];
      });
    if (res.borrados || res.desactivados) change(["clientes"]);
    return res;
  }
  /** Possible duplicates by name+address or by phone. */
  function possibleDuplicates(c) {
    var n = U.normalizar(c.nombre),
      d = U.normalizar(c.direccion),
      t = U.digitsOnly(c.telefono);
    return db.clientes.filter(function (x) {
      if (x.id === c.id) return false;
      if (n && U.normalizar(x.nombre) === n && (!d || !x.direccion || U.normalizar(x.direccion) === d)) return true;
      if (d && U.normalizar(x.direccion) === d && d.length > 5) return true;
      if (t.length >= 10 && U.digitsOnly(x.telefono) === t) return true;
      return false;
    });
  }
  function customerHasMovements(id) {
    return (
      db.ventas.some(function (v) {
        return v.clienteId === id;
      }) ||
      db.pagos.some(function (p) {
        return p.clienteId === id;
      })
    );
  }
  function deleteCustomer(id) {
    if (id === "CL-0000" || customerHasMovements(id)) return false;
    if (routeroMode() && !(customer(id) || {}).demo) LP.syncEntidad.customerDeactivateOp(customer(id));
    db.clientes = db.clientes.filter(function (c) {
      return c.id !== id;
    });
    change(["clientes"]);
    return true;
  }

  /* ------------------------------------------------------------------
     Products and variants
     ------------------------------------------------------------------ */
  function products() {
    return db.productos;
  }
  function product(id) {
    for (var i = 0; i < db.productos.length; i++) if (db.productos[i].id === id) return db.productos[i];
    return null;
  }
  /** varianteId → { producto, variante } (with a cached index). */
  function variant(vid) {
    if (!variantCache) {
      variantCache = {};
      db.productos.forEach(function (p) {
        p.variantes.forEach(function (v) {
          variantCache[v.id] = { producto: p, variante: v };
        });
      });
    }
    return variantCache[vid] || null;
  }
  /** Applies a product save WITHOUT marking changes; returns true if it brought a new category (config must be saved too). */
  function applyProduct(p) {
    if (!p.id) p.id = newId("P-");
    p.editado = new Date().toISOString();
    p.variantes.forEach(function (v) {
      if (!v.id) v.id = newId("V-");
    });
    if (routeroMode() && !p.demo) LP.syncEntidad.productOp(p);
    var i = db.productos.findIndex(function (x) {
      return x.id === p.id;
    });
    // packs taken out of the product are deleted (the server deletes them too); a pack with sales is deactivated instead and comes back
    if (i >= 0) {
      var remaining = {};
      p.variantes.forEach(function (v) {
        remaining[v.id] = true;
      });
      var deletedOnes = db.productos[i].variantes.filter(function (v) {
        return !remaining[v.id] && !variantWithSales(v.id);
      });
      if (deletedOnes.length) removeMovementsOf(deletedOnes);
    }
    if (i >= 0) db.productos[i] = p;
    else db.productos.push(p);
    var newCategory = db.config.categorias.indexOf(p.categoria) < 0;
    if (newCategory) db.config.categorias.push(p.categoria);
    return newCategory;
  }
  function saveProduct(p) {
    var newCategory = applyProduct(p);
    change((newCategory ? ["config"] : []).concat(["productos", "movimientos"])); // a single write: product, category and operation together
    return p;
  }
  /** Saves several products (batch import) with ONE cambiar. Returns a promise (see saveCustomers). */
  function saveProducts(list, opts) {
    var cols = { productos: true };
    opts = opts || {};
    list.forEach(function (p) {
      if (applyProduct(p)) cols.config = true;
    });
    if (opts.antes) opts.antes();
    (opts.extra || []).forEach(function (k) {
      cols[k] = true;
    });
    return change(Object.keys(cols));
  }
  /** Removes products created by mistake (undo an import): those without sales are deleted (in Routero too); those already
      sold are deactivated (product and presentations). Returns { borrados, desactivados }. */
  function withdrawProducts(ids) {
    var res = { borrados: 0, desactivados: 0 },
      cols = {};
    ids.forEach(function (id) {
      var p = product(id);
      if (!p) return;
      if (removeProduct(p)) {
        res.borrados++;
        cols.movimientos = true;
      } else {
        p.activo = false;
        p.variantes.forEach(function (v) {
          v.activo = false;
        });
        p.editado = new Date().toISOString();
        if (routeroMode() && !p.demo) LP.syncEntidad.productOp(p);
        res.desactivados++;
      }
    });
    if (res.borrados || res.desactivados) change(["productos"].concat(Object.keys(cols)));
    return res;
  }
  /** Does any sale (live or voided) have this presentation? Then it can't be deleted: its history is kept. An opening
      balance (history before the cutoff that this device doesn't have) counts as history: the server decides with everything. */
  function variantWithSales(vid) {
    return (
      db.ventas.some(function (x) {
        return x.lineas.some(function (l) {
          return l.varianteId === vid;
        });
      }) ||
      db.movimientos.some(function (m) {
        return m.varianteId === vid && m.tipo === "saldo" && m.anteriores > 0;
      })
    );
  }
  function productWithSales(p) {
    return p.variantes.some(function (v) {
      return variantWithSales(v.id);
    });
  }
  /** Inventory movements of deleted presentations go with them (there's nothing to add them to). */
  function removeMovementsOf(variants) {
    var ids = {};
    variants.forEach(function (v) {
      ids[v.id] = true;
    });
    db.movimientos = db.movimientos.filter(function (m) {
      return !ids[m.varianteId];
    });
    var del = db.meta.borradorPOS; // a ticket draft with a deleted pack has nothing to point at
    if (
      del &&
      (del.lineas || []).some(function (l) {
        return ids[l.varianteId];
      })
    )
      delete db.meta.borradorPOS;
  }
  /** Takes a product off this device and queues its deletion in Routero (without cambiar()). false if it has sales. */
  function removeProduct(p) {
    if (productWithSales(p)) return false;
    if (routeroMode() && !p.demo) LP.syncEntidad.productDeleteOp(p);
    removeMovementsOf(p.variantes);
    db.productos = db.productos.filter(function (x) {
      return x.id !== p.id;
    });
    return true;
  }
  /** Deletes a product for good: its presentations and inventory movements, here and in Routero. false if it has sales
      (the sales history needs it: it's deactivated instead). */
  function deleteProduct(id) {
    var p = product(id);
    if (!p || !removeProduct(p)) return false;
    change(["productos", "movimientos"]);
    return true;
  }
  /** "Coca-Cola Latas 12 oz Cherry 24 ct" — full description of a variant. */
  function description(p, v) {
    var parts = [p.nombre];
    if (v.tamano) parts.push(v.tamano);
    if (v.sabor) parts.push(v.sabor);
    if (v.unidades && !/\bct\b/.test(v.tamano + " " + p.nombre)) parts.push(v.unidades + " ct");
    return parts.join(" ");
  }
  /** Suggested price = cost + margin per case. */
  function suggestedPrice(cost) {
    if (cost === null || cost === undefined || cost === "") return null;
    return cost + (db.config.margenPorCaja || 0);
  }
  /** Price for a customer: the special one if it has one, otherwise the list price. */
  function priceFor(customerId, vid) {
    var c = customer(customerId),
      x = variant(vid);
    if (!x) return { precio: 0, especial: false };
    // Price agreed by the company: applied even when editing the price by hand isn't allowed.
    var special = c && c.preciosEspeciales && c.preciosEspeciales[vid];
    if (Number.isInteger(special) && special > 0 && special <= 10000000000) return { precio: special, especial: true };
    return { precio: x.variante.precio, especial: false };
  }
  /** Neither a list price nor a special price for this customer: someone who can't change prices types the price and the server marks it "sin_lista". */
  function withoutListPrice(customerId, vid) {
    var x = variant(vid);
    return !!x && !!x.variante.sinPrecio && !priceFor(customerId, vid).especial;
  }

  /* ------------------------------------------------------------------
     Inventario (movimientos)
     ------------------------------------------------------------------ */
  function movements() {
    return db.movimientos;
  }
  /** How many there are, counting the recent ones that an opening balance still stands for (04-entity-sync.js, loadMovements). */
  function movementCount() {
    return db.movimientos.reduce(function (n, m) {
      return n + (m.recientes > 0 ? m.recientes + (m.anteriores > 0 ? 1 : 0) : 1);
    }, 0);
  }
  /** Records a movement and updates the stock. cajas: + in, − out. */
  function moveInventory(vid, type, boxes, note, ref, extra) {
    var x = variant(vid);
    if (!x) return null;
    var m = {
      id: newId("M-"),
      fecha: new Date().toISOString(),
      productoId: x.producto.id,
      varianteId: vid,
      tipo: type,
      cajas: boxes,
      nota: note || "",
      ref: ref || "",
    };
    if (extra)
      Object.keys(extra).forEach(function (k) {
        m[k] = extra[k];
      });
    if (x.producto.demo && !m.demo) m.demo = true; // inventory of a sample product: it's sample too
    x.variante.existencias = (x.variante.existencias || 0) + boxes;
    db.movimientos.push(m);
    return m;
  }
  /** Goods received: lineas = [{varianteId, cajas, costo?}] */
  function receiveGoods(lines, note) {
    var moves = [],
      productsWithCost = [];
    lines.forEach(function (l) {
      if (!l.cajas) return;
      var m = moveInventory(l.varianteId, "entrada", l.cajas, note);
      if (m && !m.demo) moves.push(m);
      if (l.costo !== null && l.costo !== undefined) {
        variant(l.varianteId).variante.costo = l.costo;
        if (!variant(l.varianteId).producto.demo && productsWithCost.indexOf(variant(l.varianteId).producto) < 0)
          productsWithCost.push(variant(l.varianteId).producto);
      }
    });
    if (routeroMode()) {
      if (moves.length) LP.syncEntidad.inventoryOp("entrada", moves, note); // a presentation's new cost goes out as a variant change
      productsWithCost.forEach(function (p) {
        LP.syncEntidad.productOp(p);
      });
    }
    change(["productos", "movimientos"]);
  }
  /** Physical count: sets the stock and stores the difference. */
  function adjustStock(vid, count, note) {
    var x = variant(vid);
    if (!x) return null;
    var diff = count - (x.variante.existencias || 0);
    var m = moveInventory(vid, "ajuste", diff, (note ? note + " · " : "") + LP.t("alm.j") + " " + count);
    if (routeroMode() && !m.demo) {
      var counts = {};
      counts[m.id] = count;
      LP.syncEntidad.inventoryOp("ajuste", [m], note, counts);
    }
    change(["productos", "movimientos"]);
    return m;
  }
  function refund(vid, boxes, note, ref) {
    var m = moveInventory(vid, "devolucion", boxes, note, ref);
    if (m && routeroMode() && !m.demo) LP.syncEntidad.inventoryOp("devolucion", [m], note);
    change(["productos", "movimientos"]);
    return m;
  }
  /** Is inventory tracked? (Settings › Inventory; on by default) */
  function inventoryControl() {
    return db.config.controlarInventario !== false;
  }

  /**
   * Has inventory been loaded for this variant yet? (at least one receipt, adjustment or
   * return). Until then, "Out of stock" isn't shown: it shows as neutral.
   */
  var loadedCache = null;
  function inventoryLoaded(vid) {
    if (!loadedCache) {
      loadedCache = {};
      // "saldo" = stock carried over from older history the compact first sync did not download (04-entity-sync.js); cargado = it included a load
      db.movimientos.forEach(function (m) {
        if (m.tipo === "entrada" || m.tipo === "ajuste" || m.tipo === "devolucion" || (m.tipo === "saldo" && m.cargado))
          loadedCache[m.varianteId] = true;
      });
    }
    return !!loadedCache[vid];
  }
  /**
   * Stock status of a variant:
   * "apagado" (not tracked) · "sincargar" (never loaded) · "negativo" · "agotado" · "bajo" · "ok"
   */
  function stockState(v) {
    if (!inventoryControl()) return "apagado";
    if (!inventoryLoaded(v.id)) return "sincargar";
    var e = v.existencias || 0;
    if (e < 0) return "negativo";
    if (e === 0) return "agotado";
    if (v.minimo > 0 && e < v.minimo) return "bajo";
    return "ok";
  }
  /** Active variants (with inventory loaded) below the minimum, out of stock or negative: shortage list. */
  function missingOnes() {
    var r = [];
    if (!inventoryControl()) return r;
    db.productos.forEach(function (p) {
      if (p.activo === false) return;
      p.variantes.forEach(function (v) {
        if (v.activo === false) return;
        var st = stockState(v);
        if (st !== "negativo" && st !== "agotado" && st !== "bajo") return;
        var e = v.existencias || 0;
        r.push({
          producto: p,
          variante: v,
          falta: Math.max((v.minimo || 0) - e, e < 0 ? -e : 0, st === "agotado" ? 1 : 0),
        });
      });
    });
    return r;
  }

  /* ------------------------------------------------------------------
     Sale calculation (pure function: the tests use it too)
     ------------------------------------------------------------------ */
  /**
   * Computes the totals in cents. Doesn't modify the sale.
   * venta: { lineas:[{cajas, precio, oz, unidades, aplicaSodaTax}], otrosCargos, descuento | (descuentoModo "%", descuentoValor) }
   */
  function computeSale(saleRow, cfg) {
    cfg = cfg || db.config;
    var imp = LP.pers && !LP.pers.modulo("impuestos") ? {} : cfg.impuestos || {}; // Taxes module off (Customize): neither sales tax nor beverage tax is charged
    var subtotal = 0,
      soda = 0,
      boxes = 0;
    (saleRow.lineas || []).forEach(function (l) {
      var n = Math.round(l.cajas || 0);
      subtotal += n * Math.round(l.precio || 0);
      boxes += n;
      if (imp.sodaActivo && l.aplicaSodaTax && l.oz && l.unidades) {
        soda += Math.round(l.oz * l.unidades * n * (imp.sodaCentavosOz || 0));
      }
    });
    var others = Math.round(saleRow.otrosCargos || 0);
    var discount;
    if (saleRow.descuentoModo === "%") {
      discount = Math.round((subtotal * (Number(saleRow.descuentoValor) || 0)) / 100);
    } else {
      discount = Math.round(saleRow.descuentoModo === "$" ? saleRow.descuentoValor || 0 : saleRow.descuento || 0);
    }
    var base = subtotal + others - discount;
    var iva = imp.ivaActivo ? Math.round((base * (Number(imp.ivaPct) || 0)) / 100) : 0;
    return {
      subtotal: subtotal,
      otrosCargos: others,
      descuento: discount,
      iva: iva,
      sodaTax: soda,
      total: base + iva + soda,
      cajas: boxes,
    };
  }

  /* ------------------------------------------------------------------
     Ventas
     ------------------------------------------------------------------ */
  function sales() {
    return db.ventas;
  }
  /**
   * Position of each sale, because the first sync looks one up for every line, payment and movement it receives. db.ventas is changed
   * from several places (this file, 04-entity-sync.js), so nobody has to remember to invalidate it: a list that only grew is indexed from
   * where it was left, and any other change (another array, a shorter one, another sale in the last known place) starts it over.
   */
  var saleIndex = { list: null, count: 0, last: null, at: new Map() };
  function sale(id) {
    var l = db.ventas,
      x = saleIndex;
    function restart() {
      x.list = l;
      x.count = 0;
      x.at.clear();
    }
    function extend() {
      for (; x.count < l.length; x.count++) if (!x.at.has(l[x.count].id)) x.at.set(l[x.count].id, x.count);
      x.last = l.length ? l[l.length - 1] : null;
    }
    if (x.list !== l || l.length < x.count || (x.count && l[x.count - 1] !== x.last)) restart();
    extend();
    var i = x.at.get(id);
    if (i !== undefined && l[i].id !== id) {
      restart();
      extend();
      i = x.at.get(id);
    }
    return i === undefined ? null : l[i];
  }
  function saleByTicket(t) {
    t = Number(t);
    for (var i = 0; i < db.ventas.length; i++) if (db.ventas[i].ticket === t) return db.ventas[i];
    return null;
  }
  /** Highest ticket number used (not counting DEMO). */
  function lastTicket() {
    var m = 0;
    db.ventas.forEach(function (v) {
      if (v.ticket && !v.demo && v.ticket > m) m = v.ticket;
    });
    return m;
  }
  function lastReceipt() {
    var m = 0;
    db.pagos.forEach(function (p) {
      if (!p.demo) {
        var n = parseInt(String(p.recibo).replace(/\D/g, ""), 10);
        if (n > m) m = n;
      }
    });
    return m;
  }
  /** Next ticket: never repeats even if someone lowered the number in Settings. */
  function takeTicket() {
    var n = Math.max(db.config.numeracion.proximoTicket, lastTicket() + 1);
    db.config.numeracion.proximoTicket = n + 1;
    return n;
  }
  function takeReceipt() {
    var n = Math.max(db.config.numeracion.proximoRecibo, lastReceipt() + 1);
    db.config.numeracion.proximoRecibo = n + 1;
    return "REC-" + U.zeros(n, 5);
  }

  /** Copy of the customer stored in the sale (in case it changes later). */
  function customerCopy(c) {
    c = c || {};
    return {
      nombre: c.nombre || "",
      direccion: c.direccion || "",
      ciudad: c.ciudad || "",
      cp: c.cp || "",
      zona: c.zona || "",
      telefono: c.telefono || "",
    };
  }

  /** Does the zone go out for delivery that day? (true if there's no zone) */
  function zoneLeavesThatDay(zone, date) {
    if (!zone) return true;
    var days = (db.config.diasPorZona || {})[zone];
    if (!days) return true;
    return days.indexOf(U.diaSemana(date)) >= 0;
  }
  /** Next date (from tomorrow) on which the zone goes out. */
  function nextZoneDelivery(zone, since) {
    var f = U.proximoDiaHabil(since || U.hoy());
    for (var i = 0; i < 14; i++) {
      if (zoneLeavesThatDay(zone, f)) return f;
      f = U.proximoDiaHabil(f);
    }
    return U.proximoDiaHabil(since || U.hoy());
  }
  /** Cases assigned to a truck on a date. */
  function truckBoxes(truckId, date, excludeSaleId) {
    var s = 0;
    db.ventas.forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || !v.entrega || v.id === excludeSaleId) return;
      if (v.entrega.fecha === date && v.entrega.camionId === truckId) s += saleBoxes(v);
    });
    return s;
  }
  /**
   * Suggested truck: the one already carrying customers from the same zone that day;
   * if none, the one with the most free space.
   */
  function suggestTruck(date, zone, customerId) {
    var cams = db.config.camiones || [];
    if (!cams.length) return "";
    // "fixed driver per customer": if the customer has a preferred driver, it goes in that driver's truck (if they have one)
    if (db.config.asignacionChofer === "fijo_por_cliente" && customerId) {
      var cl = customer(customerId),
        fixed =
          cl && cl.choferPreferido
            ? cams.filter(function (c) {
                return c.choferId === cl.choferPreferido;
              })[0]
            : null;
      if (fixed) return fixed.id;
    }
    var best = null,
      bestN = 0;
    cams.forEach(function (c) {
      var n = db.ventas.filter(function (v) {
        return (
          v.tipo === "venta" &&
          v.estado !== "anulada" &&
          v.entrega &&
          v.entrega.fecha === date &&
          v.entrega.camionId === c.id &&
          v.cliente &&
          v.cliente.zona === zone
        );
      }).length;
      if (zone && n > bestN) {
        best = c;
        bestN = n;
      }
    });
    if (best) return best.id;
    var free = cams.slice().sort(function (a, b) {
      return b.capacidad - truckBoxes(b.id, date) - (a.capacidad - truckBoxes(a.id, date));
    });
    return free[0].id;
  }
  function nextOrder(date, truckId) {
    var m = 0;
    db.ventas.forEach(function (v) {
      if (v.entrega && v.entrega.fecha === date && v.entrega.camionId === truckId && v.entrega.orden > m)
        m = v.entrega.orden;
    });
    return m + 1;
  }
  function saleBoxes(v) {
    return v.lineas.reduce(function (s, l) {
      return s + (l.cajas || 0);
    }, 0);
  }

  /** Builds the sale (without saving) from the Point of Sale draft. */
  /** Id of the signed-in person (the one creating the sale; the sales scope is decided by them, never by the name). */
  function currentUser() {
    var s = LP.permisos && LP.permisos.actual ? LP.permisos.actual() : null;
    return s ? s.usuarioId || "" : "";
  }
  function permission(p) {
    return !LP.permisos || !LP.permisos.puede || LP.permisos.puede(p);
  }
  /**
   * Is this a sample sale? Yes if the customer is sample or it carries any sample product. A sample sale never leaves the
   * device (no operations, no server number). Sample products are only sold to the "General public" or to sample customers; someone
   * trying Routero without an account may also sell them to a customer of their own, because none of it is a real sale (js/15-guest.js).
   */
  function saleIsDemo(b) {
    var c = customer(b.clienteId),
      demoLine = (b.lineas || []).some(function (l) {
        var x = variant(l.varianteId);
        return x && x.producto.demo;
      });
    if (demoLine && c && !c.demo && c.id !== "CL-0000" && !(LP.invitado && LP.invitado.activo()))
      throw new Error(LP.t("alm.l"));
    return !!(demoLine || (c && c.demo));
  }
  function nextDemoTicket() {
    var m = 90000;
    db.ventas.forEach(function (v) {
      if (v.demo && v.ticket > m) m = v.ticket;
    });
    return m + 1;
  }
  function nextDemoReceipt() {
    var m = 0;
    db.pagos.forEach(function (p) {
      if (p.demo) {
        var n = parseInt(String(p.recibo).replace(/\D/g, ""), 10) || 0;
        if (n > m) m = n;
      }
    });
    return "REC-DEMO" + (m + 1);
  }
  /** Lines of a sale that move inventory: in a sample sale, only those of sample products (real inventory isn't touched). */
  function inventoryLines(v) {
    if (!v.demo) return v.lineas;
    return v.lineas.filter(function (l) {
      var x = variant(l.varianteId);
      return x && x.producto.demo;
    });
  }
  function buildSale(b) {
    var c = customer(b.clienteId) || customer("CL-0000");
    var v = {
      id: newId("VT-"),
      tipo: b.tipo === "cotizacion" ? "cotizacion" : "venta",
      ticket: null,
      invoice: null,
      fecha: new Date().toISOString(),
      clienteId: c ? c.id : "CL-0000",
      cliente: customerCopy(c),
      vendedor: db.config.vendedorActual || "",
      creadaPor: currentUser(),
      lineas: b.lineas.map(function (l) {
        var line = {
          productoId: l.productoId,
          varianteId: l.varianteId,
          descripcion: l.descripcion,
          cajas: l.cajas,
          precio: l.precio,
          unidades: l.unidades || null,
          oz: l.oz || null,
          aplicaSodaTax: !!l.aplicaSodaTax,
          especial: !!l.especial,
          sku: l.sku || "",
        };
        if (routeroMode()) line.id = newId("L-"); // the server identifies each line by UUID
        if (l.origenPrecio === "sin_lista") line.origenPrecio = "sin_lista"; // price alert: visible before the server answers
        return line;
      }),
      otrosCargos: b.otrosCargos || 0,
      descuento: 0,
      descuentoModo: b.descuentoModo || "$",
      descuentoValor: b.descuentoValor || 0,
      subtotal: 0,
      iva: 0,
      sodaTax: 0,
      total: 0,
      estado: "abierta",
      notas: b.notas || "",
      firma: null,
      firmaNombre: "",
      entrega: null,
    };
    if (b.demo) v.demo = true;
    if (
      v.lineas.some(function (l) {
        return l.origenPrecio === "sin_lista";
      })
    )
      v.precioSinLista = true;
    var t = computeSale(v);
    v.subtotal = t.subtotal;
    v.descuento = t.descuento;
    v.iva = t.iva;
    v.sodaTax = t.sodaTax;
    v.total = t.total;
    if (v.tipo === "venta") {
      var date = (b.entrega && b.entrega.fecha) || U.proximoDiaHabil(U.hoy());
      var cam =
        b.entrega && b.entrega.camionId !== undefined
          ? b.entrega.camionId
          : suggestTruck(date, v.cliente.zona, c ? c.id : "");
      v.entrega = {
        fecha: date,
        camionId: cam || "",
        orden: nextOrder(date, cam || ""),
        estado: "pendiente",
        entregadoEn: null,
        recibidoPor: "",
        nota: "",
      };
    }
    return v;
  }

  /**
   * Saves the Point of Sale sale.
   * paymentInfo = { metodo, recibido (cents), referencia }  (metodo "Crédito" or recibido 0 → no payment)
   * Returns { venta, pago, avisos:[text] }.
   */
  function recordSale(b, paymentInfo) {
    var notices = [];
    if (b.editandoId) return editSale(b.editandoId, b, paymentInfo);
    b.demo = saleIsDemo(b);
    var v = buildSale(b);
    if (v.tipo === "cotizacion") {
      if (v.demo)
        v.cotizacion =
          "COT-DEMO-" +
          (db.ventas.filter(function (x) {
            return x.demo && x.tipo === "cotizacion";
          }).length +
            1);
      else {
        var nc = db.config.numeracion.proximaCotizacion++;
        v.cotizacion = "COT-" + U.zeros(nc, 4);
      }
      db.ventas.push(v);
      change(["ventas", "config"]);
      return { venta: v, pago: null, avisos: notices };
    }
    if (v.demo) {
      v.ticket = nextDemoTicket();
      v.invoice = "INV-DEMO-" + v.ticket; // its own numbering: doesn't use up the real one or the server's
    } else {
      v.ticket = takeTicket();
      v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
      if (routeroMode()) v.ticketProvisional = true; // the final number is assigned by the server
    }
    if (b.deCotizacionId) {
      v.deCotizacion = b.deCotizacionId;
      var quote = sale(b.deCotizacionId);
      if (quote) quote.convertidaA = v.id;
    }
    db.ventas.push(v);
    notices = deductInventory(v);
    var pay = salePayment(v, paymentInfo);
    if (routeroMode() && !v.demo) LP.syncEntidad.saleOp(v, pay);
    change(["ventas", "productos", "movimientos", "config", "pagos"]);
    return { venta: v, pago: pay, avisos: notices };
  }

  function deductInventory(v) {
    var notices = [];
    if (!inventoryControl()) {
      v.inventarioDescontado = false;
      return notices;
    } // inventory off: only invoiced
    v.inventarioDescontado = true;
    loadedCache = null;
    inventoryLines(v).forEach(function (l) {
      var m = moveInventory(
        l.varianteId,
        "venta",
        -l.cajas,
        LP.t("alm.n") + v.ticket,
        v.id,
        v.demo ? { demo: true } : null
      );
      var x = variant(l.varianteId);
      if (m && x && x.variante.existencias < 0 && inventoryLoaded(l.varianteId))
        notices.push(l.descripcion + LP.t("alm.o") + " " + x.variante.existencias + " " + LP.t("alm.p"));
    });
    return notices;
  }

  /** Creates the payment that comes with the sale (if any). */
  function salePayment(v, info) {
    if (!info || info.metodo === "Crédito" || !info.recibido || info.recibido <= 0) return null;
    var amount = Math.min(info.recibido, v.total);
    if (amount <= 0) return null;
    var p = {
      id: newId("PG-"),
      recibo: v.demo ? nextDemoReceipt() : takeReceipt(),
      fecha: new Date().toISOString(),
      clienteId: v.clienteId,
      cliente: { nombre: v.cliente.nombre, direccion: v.cliente.direccion },
      monto: amount,
      metodo: info.metodo,
      referencia: info.referencia || "",
      nota: "Pago con ticket #" + v.ticket,
      vendedor: v.vendedor,
      aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: amount }],
      anulado: false,
    };
    if (v.demo) p.demo = true;
    else if (routeroMode()) p.reciboProvisional = true;
    if (info.metodo === "Efectivo" && info.recibido > amount) {
      p.recibido = info.recibido;
      p.cambio = info.recibido - amount;
    }
    db.pagos.push(p);
    return p;
  }

  /** Edits a sale without payments or delivery: returns the old inventory and deducts the new one. Keeps the number. */
  function editSale(id, b, paymentInfo) {
    var old = sale(id);
    if (!old || !canBeEdited(old)) throw new Error(LP.t("alm.q"));
    if (routeroMode() && old.enRoutero) throw new Error(permission("venta:anular") ? LP.t("alm.r") : LP.t("alm.s"));
    if (old.inventarioDescontado !== false)
      inventoryLines(old).forEach(function (l) {
        moveInventory(
          l.varianteId,
          "anulacion",
          l.cajas,
          LP.t("alm.t") + old.ticket + " " + LP.t("alm.dev"),
          old.id,
          old.demo ? { demo: true } : null
        );
      });
    if (old.demo) b.demo = true;
    else b.demo = saleIsDemo(b);
    var newOne = buildSale(b);
    ["id", "tipo", "ticket", "invoice", "fecha", "firma", "firmaNombre", "estado"].forEach(function (k) {
      newOne[k] = old[k];
    });
    if (b.entrega) {
      newOne.entrega = old.entrega || newOne.entrega;
      if (newOne.entrega.fecha !== b.entrega.fecha || newOne.entrega.camionId !== b.entrega.camionId) {
        newOne.entrega.fecha = b.entrega.fecha;
        newOne.entrega.camionId = b.entrega.camionId;
        newOne.entrega.orden = nextOrder(b.entrega.fecha, b.entrega.camionId);
      }
    }
    newOne.editada = new Date().toISOString();
    db.ventas[db.ventas.indexOf(old)] = newOne;
    var notices = deductInventory(newOne);
    var pago = salePayment(newOne, paymentInfo);
    change(["ventas", "productos", "movimientos", "config", "pagos"]);
    return { venta: newOne, pago: pago, avisos: notices };
  }

  function canBeEdited(v) {
    return (
      v.tipo === "venta" &&
      v.estado !== "anulada" &&
      salePaid(v.id) === 0 &&
      !(v.entrega && v.entrega.estado === "entregado")
    );
  }

  /** Voids: returns inventory and voids the payments applied to the sale (as the server does). The number isn't reused. */
  function voidSale(id, reason) {
    var v = sale(id);
    if (!v || v.estado === "anulada") return null;
    if (!permission("venta:anular")) throw new Error(LP.t("alm.u"));
    // what was there before: if Routero rejects the void (no permission, or outside their scope) it's restored as is
    v.previaAnulacion = { estado: v.estado, anuladaEn: v.anuladaEn || null, motivoAnulacion: v.motivoAnulacion || "" };
    if (routeroMode() && v.enRoutero) {
      LP.syncEntidad.voidOp(v, reason);
      v.anuladaAqui = true;
    } else delete v.previaAnulacion;
    v.estado = "anulada";
    v.anuladaEn = new Date().toISOString();
    v.motivoAnulacion = reason || "";
    db.pagos.forEach(function (p) {
      voidPaymentParts(p, v.anuladaEn, function (a) {
        return a.ventaId === v.id;
      });
    });
    if (v.tipo === "venta" && v.inventarioDescontado !== false) {
      inventoryLines(v).forEach(function (l) {
        moveInventory(
          l.varianteId,
          "anulacion",
          l.cajas,
          LP.t("alm.v") + v.ticket,
          v.id,
          v.demo ? { demo: true } : null
        );
      });
    }
    change(["ventas", "pagos", "productos", "movimientos"]);
    return v;
  }

  /**
   * Routero rejected voiding this sale: what was done here is undone (status, reason and returned inventory).
   * Returns true if there was something to undo.
   */
  function revertVoid(id) {
    var v = sale(id);
    if (!v || v.estado !== "anulada" || !v.anuladaAqui || !v.previaAnulacion) return false;
    var pre = v.previaAnulacion;
    restorePaymentParts(v);
    v.estado = pre.estado;
    if (pre.anuladaEn) v.anuladaEn = pre.anuladaEn;
    else delete v.anuladaEn;
    if (pre.motivoAnulacion) v.motivoAnulacion = pre.motivoAnulacion;
    else delete v.motivoAnulacion;
    delete v.anuladaAqui;
    delete v.previaAnulacion;
    if (v.tipo === "venta" && v.inventarioDescontado !== false) {
      inventoryLines(v).forEach(function (l) {
        moveInventory(l.varianteId, "venta", -l.cajas, LP.t("alm.w") + v.ticket, v.id, v.demo ? { demo: true } : null);
      });
    }
    change(["ventas", "pagos", "productos", "movimientos"]);
    return true;
  }

  function saveSale(v) {
    var i = db.ventas.findIndex(function (x) {
      return x.id === v.id;
    });
    if (i >= 0) db.ventas[i] = v;
    change(["ventas"]);
  }

  /** Delivery changes: { fecha, camionId, orden, estado, recibidoPor, nota } */
  function updateDelivery(saleId, changes) {
    var v = sale(saleId);
    if (!v) return null;
    if (changes.estado === "entregado") {
      if (
        (changes.recibidoPor !== undefined &&
          (typeof changes.recibidoPor !== "string" || changes.recibidoPor.length > 120)) ||
        (changes.firmaNombre !== undefined &&
          (typeof changes.firmaNombre !== "string" || changes.firmaNombre.length > 120)) ||
        (changes.firma !== undefined &&
          (typeof changes.firma !== "string" ||
            changes.firma.length > 200022 ||
            !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(changes.firma)))
      ) {
        throw new Error("Invalid delivery evidence");
      }
      if (changes.firma !== undefined) {
        try {
          var png = atob(changes.firma.slice(22));
          var byte = function (i) {
            return png.charCodeAt(i);
          };
          var width = byte(16) * 16777216 + byte(17) * 65536 + byte(18) * 256 + byte(19);
          var height = byte(20) * 16777216 + byte(21) * 65536 + byte(22) * 256 + byte(23);
          if (
            png.length < 33 ||
            png.slice(12, 16) !== "IHDR" ||
            width < 1 ||
            width > 400 ||
            height < 1 ||
            height > 1200
          )
            throw new Error();
        } catch (_) {
          throw new Error("Invalid delivery evidence");
        }
      }
      if (routeroMode() && v.enRoutero && !(v.entrega && v.entrega.paradaId))
        throw new Error("Delivery stop unavailable");
    }
    v.entrega = v.entrega || {
      fecha: U.proximoDiaHabil(U.hoy()),
      camionId: "",
      orden: 1,
      estado: "pendiente",
      entregadoEn: null,
      recibidoPor: "",
      nota: "",
    };
    var moveTo =
      (changes.fecha && changes.fecha !== v.entrega.fecha) ||
      (changes.camionId !== undefined && changes.camionId !== v.entrega.camionId);
    // in Routero a stop's truck and day are part of the route, which only ruta:editar saves (a driver's move stayed local)
    if (moveTo && routeroMode() && v.enRoutero && !permission("ruta:editar"))
      throw new Error(LP.t("alm.rutaSinPermiso"));
    var routeBefore = { fecha: v.entrega.fecha, camionId: v.entrega.camionId };
    Object.keys(changes).forEach(function (k) {
      v.entrega[k] = changes[k];
    });
    if (moveTo && changes.orden === undefined) v.entrega.orden = nextOrder(v.entrega.fecha, v.entrega.camionId);
    if (changes.estado === "entregado" && !v.entrega.entregadoEn) v.entrega.entregadoEn = new Date().toISOString();
    if (changes.estado && changes.estado !== "entregado") v.entrega.entregadoEn = null;
    if (routeroMode()) LP.syncEntidad.deliveryOp(v, routeBefore, changes);
    change(["ventas"]);
    return v;
  }
  /** Moves a stop up (-1) or down (+1) within its truck/day. */
  function moveStop(saleId, dir) {
    var v = sale(saleId);
    if (!v || !v.entrega) return;
    if (routeroMode() && v.enRoutero && !permission("ruta:editar")) throw new Error(LP.t("alm.rutaSinPermiso"));
    var list = stops(v.entrega.fecha, v.entrega.camionId);
    var i = list.indexOf(v),
      j = i + dir;
    if (j < 0 || j >= list.length) return;
    var tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
    list.forEach(function (x, k) {
      x.entrega.orden = k + 1;
    });
    if (routeroMode()) LP.syncEntidad.routeOp(v.entrega.fecha, v.entrega.camionId);
    change(["ventas"]);
  }
  /** Sales to deliver on a day in a truck ("" = unassigned), in order. */
  function stops(date, truckId) {
    return db.ventas
      .filter(function (v) {
        return (
          v.tipo === "venta" &&
          v.estado !== "anulada" &&
          v.entrega &&
          v.entrega.fecha === date &&
          (v.entrega.camionId || "") === (truckId || "")
        );
      })
      .sort(function (a, b) {
        return (a.entrega.orden || 0) - (b.entrega.orden || 0) || a.ticket - b.ticket;
      });
  }

  /* ------------------------------------------------------------------
     Payments and balances
     ------------------------------------------------------------------ */
  function payments() {
    return db.pagos;
  }
  function payment(id) {
    for (var i = 0; i < db.pagos.length; i++) if (db.pagos[i].id === id) return db.pagos[i];
    return null;
  }
  function salePaid(saleId) {
    if (!paidCache) {
      paidCache = {};
      db.pagos.forEach(function (p) {
        if (p.anulado) return;
        p.aplicaciones.forEach(function (a) {
          paidCache[a.ventaId] = (paidCache[a.ventaId] || 0) + a.monto;
        });
      });
    }
    return paidCache[saleId] || 0;
  }
  /** Balance of a sale (0 if it's a quote or voided). */
  function saleBalance(v) {
    if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
    return v.total - salePaid(v.id);
  }
  /**
   * Voids the parts of a payment that match. The whole payment is voided when nothing else is left in it; if it also paid other
   * tickets, only that part leaves it. A part that was already voided no longer matches, so doing it twice changes nothing.
   */
  function voidPaymentParts(p, when, matches) {
    if (p.anulado) return;
    var parts = p.aplicaciones.filter(matches);
    if (!parts.length) return;
    if (parts.length === p.aplicaciones.length) {
      p.anulado = true;
      p.anuladoEn = when;
      return;
    }
    parts.forEach(function (a) {
      a.anuladoEn = when;
      p.aplicaciones.splice(p.aplicaciones.indexOf(a), 1);
      p.monto -= a.monto;
    });
    p.aplicacionesAnuladas = (p.aplicacionesAnuladas || []).concat(parts);
  }
  /** Undoes what voiding this sale did to its payments (the server refused the void). */
  function restorePaymentParts(v) {
    db.pagos.forEach(function (p) {
      (p.aplicacionesAnuladas || []).slice().forEach(function (a) {
        if (a.ventaId !== v.id || a.anuladoEn !== v.anuladaEn) return;
        p.aplicacionesAnuladas.splice(p.aplicacionesAnuladas.indexOf(a), 1);
        delete a.anuladoEn;
        p.aplicaciones.push(a);
        p.monto += a.monto;
      });
      if (
        p.anulado &&
        p.anuladoEn === v.anuladaEn &&
        p.aplicaciones.some(function (a) {
          return a.ventaId === v.id;
        })
      ) {
        p.anulado = false;
        delete p.anuladoEn;
      }
    });
  }
  /** Every part of a payment, with the moment it was voided ("" = it stands). */
  function paymentParts(p) {
    return p.aplicaciones
      .map(function (a) {
        return { ventaId: a.ventaId, monto: a.monto, anuladoEn: p.anulado ? p.anuladoEn : "" };
      })
      .concat(
        (p.aplicacionesAnuladas || []).map(function (a) {
          return { ventaId: a.ventaId, monto: a.monto, anuladoEn: a.anuladoEn };
        })
      );
  }
  /** What was paid on a sale: [{ pago, monto }]. For a voided sale, the payments that were voided with it. */
  function salePayments(saleId) {
    var voided = (sale(saleId) || {}).estado === "anulada",
      list = [];
    db.pagos.forEach(function (p) {
      var amount = paymentParts(p).reduce(function (s, a) {
        return a.ventaId === saleId && !!a.anuladoEn === voided ? s + a.monto : s;
      }, 0);
      if (amount) list.push({ pago: p, monto: amount });
    });
    return list;
  }
  /**
   * What a payment's receipt says was owed: { anterior, posterior, tickets: { saleId: left to pay } }, all right after THAT payment.
   * It is worked out from the sales and payments of that moment: the server keeps no balances, and today's balance gave the first
   * of two payments a "Current balance: $0.00" once the second one existed.
   */
  function paymentBalances(p) {
    var at = Date.parse(p.fecha);
    function stoodThen(voidedAt) {
      return !voidedAt || Date.parse(voidedAt) > at;
    }
    function before(q) {
      var t = Date.parse(q.fecha);
      // a payment over several tickets reaches other devices as one payment per ticket, all with the same date
      return t < at || (t === at && (q.recibo || q.id) < (p.recibo || p.id));
    }
    var own = {},
      tickets = {},
      owed = 0,
      now = 0;
    paymentParts(p).forEach(function (a) {
      own[a.ventaId] = true;
      now += a.monto;
    });
    db.ventas.forEach(function (v) {
      if (v.tipo !== "venta" || v.clienteId !== p.clienteId) return;
      // the sales it paid count even if the two dates come from devices whose clocks disagree
      if (!own[v.id] && (Date.parse(v.fecha) > at || (v.estado === "anulada" && !stoodThen(v.anuladaEn)))) return;
      owed += v.total;
      tickets[v.id] = v.total;
    });
    db.pagos.forEach(function (q) {
      if (q !== p && (q.clienteId !== p.clienteId || !before(q))) return;
      paymentParts(q).forEach(function (a) {
        if (tickets[a.ventaId] === undefined || (q !== p && !stoodThen(a.anuladoEn))) return;
        tickets[a.ventaId] -= a.monto;
        owed -= a.monto;
      });
    });
    Object.keys(tickets).forEach(function (id) {
      if (!own[id]) delete tickets[id];
    });
    return { anterior: owed + now, posterior: owed, tickets: tickets };
  }
  /** "Pagado" | "Parcial" | "Pendiente" */
  function paymentState(v) {
    if (v.tipo !== "venta" || v.estado === "anulada") return "";
    var s = saleBalance(v);
    if (s <= 0) return "Pagado";
    return salePaid(v.id) > 0 ? "Parcial" : "Pendiente";
  }
  function oldestFirst(a, b) {
    return a.fecha < b.fecha ? -1 : 1;
  }
  /** A customer's sales with a balance, oldest first. */
  function salesWithBalance(customerId) {
    return db.ventas
      .filter(function (v) {
        return v.clienteId === customerId && saleBalance(v) > 0;
      })
      .sort(oldestFirst);
  }
  /**
   * A customer's sales with a balance that THIS person can collect: those in their sales scope (or, for a driver, those on their routes).
   * The server rejects collecting any other, so a payment from the customer record is only split among these.
   */
  function collectibleSales(customerId) {
    return salesWithBalance(customerId).filter(collectible);
  }
  /**
   * The tickets one payment can cover: a payment never mixes sample and real ones (recordPayment refuses it). With a ticket, those of its
   * kind; without one, the real ones, and the sample ones only when no real one is owed.
   */
  function payableTogether(customerId, saleId) {
    var all = collectibleSales(customerId),
      from = saleId && sale(saleId);
    var sample = from
      ? !!from.demo
      : all.every(function (v) {
          return v.demo;
        });
    return all.filter(function (v) {
      return !!v.demo === sample;
    });
  }
  function collectible(v) {
    return !LP.permisos || !LP.permisos.puedeCobrar || LP.permisos.puedeCobrar(v);
  }
  function customerBalance(customerId) {
    return salesWithBalance(customerId).reduce(function (s, v) {
      return s + saleBalance(v);
    }, 0);
  }
  /** Days since the oldest sale with a balance (0 if nothing is owed). */
  function customerAge(customerId) {
    var l = salesWithBalance(customerId);
    return l.length ? U.daysSince(l[0].fecha) : 0;
  }
  /**
   * What every customer owes, read in one pass. For screens that show many customers: asking one by one (saldoCliente) goes through every
   * sale and payment again for each. Returns a function: customer id → { ventas (with a balance, oldest first), saldo, dias, cobrable }.
   */
  function receivables() {
    var by = new Map();
    function of(id) {
      if (!by.has(id)) by.set(id, { ventas: [], saldo: 0, dias: 0, cobrable: false });
      return by.get(id);
    }
    db.ventas.forEach(function (v) {
      var s = saleBalance(v);
      if (s <= 0) return;
      of(v.clienteId).ventas.push(v);
      of(v.clienteId).saldo += s;
    });
    by.forEach(function (x) {
      x.ventas.sort(oldestFirst);
      x.dias = x.ventas.length ? U.daysSince(x.ventas[0].fecha) : 0;
      x.cobrable = x.ventas.some(collectible);
    });
    return of;
  }
  /** Splits an amount over the oldest tickets first. */
  function distributePayment(customerId, amount) {
    var rest = amount,
      apps = [];
    payableTogether(customerId).forEach(function (v) {
      if (rest <= 0) return;
      var m = Math.min(rest, saleBalance(v));
      apps.push({ ventaId: v.id, ticket: v.ticket, monto: m });
      rest -= m;
    });
    return { aplicaciones: apps, sobrante: rest };
  }
  /**
   * Records a payment. datos = { clienteId, monto, metodo, referencia, nota, aplicaciones? }
   * There is no customer credit: an amount above what the tickets owe is refused.
   */
  function recordPayment(d) {
    var c = customer(d.clienteId);
    if (!c) throw new Error(LP.t("alm.x"));
    if (!d.monto || d.monto <= 0) throw new Error(LP.t("alm.y"));
    if (!permission("cobro:registrar")) throw new Error(LP.t("alm.z"));
    var apps = d.aplicaciones || distributePayment(d.clienteId, d.monto).aplicaciones;
    apps = apps.filter(function (a) {
      return a.monto > 0;
    });
    var applied = apps.reduce(function (s, a) {
      return s + a.monto;
    }, 0);
    if (applied > d.monto) throw new Error(LP.t("alm.10"));
    apps.forEach(function (a) {
      var v = sale(a.ventaId);
      if (!v || a.monto > saleBalance(v)) throw new Error(LP.t("alm.11") + (v ? v.ticket : "?") + " " + LP.t("alm.12"));
      if (LP.permisos && LP.permisos.puedeCobrar && !LP.permisos.puedeCobrar(v))
        throw new Error(LP.t("alm.13") + v.ticket + ".");
    });
    if (d.monto > applied) throw new Error(LP.t("alm.14"));
    var nDemo = apps.filter(function (a) {
      var v = sale(a.ventaId);
      return v && v.demo;
    }).length;
    if (nDemo && nDemo !== apps.length) throw new Error(LP.t("alm.15"));
    var demo = c.demo || nDemo > 0;
    var p = {
      id: newId("PG-"),
      recibo: demo ? nextDemoReceipt() : takeReceipt(),
      fecha: new Date().toISOString(),
      clienteId: c.id,
      cliente: { nombre: c.nombre, direccion: c.direccion },
      monto: d.monto,
      metodo: d.metodo || "Efectivo",
      referencia: d.referencia || "",
      nota: d.nota || "",
      vendedor: db.config.vendedorActual || "",
      aplicaciones: apps,
      anulado: false,
    };
    if (demo) p.demo = true;
    else if (routeroMode()) {
      p.reciboProvisional = true;
      LP.syncEntidad.creditsOp(p);
    }
    db.pagos.push(p);
    change(["pagos", "config"]);
    return p;
  }
  /** A payment already sent to Routero has no void of its own on the server: it is corrected by voiding the sale. */
  function canVoidPayment(p) {
    return !!p && !p.anulado && !(routeroMode() && p.enRoutero);
  }
  function voidPayment(id, reason) {
    var p = payment(id);
    if (!p || p.anulado) return null;
    if (!canVoidPayment(p)) throw new Error(LP.t("alm.17"));
    p.anulado = true;
    p.anuladoEn = new Date().toISOString();
    p.motivoAnulacion = reason || "";
    change(["pagos"]);
    return p;
  }

  /* ------------------------------------------------------------------
     Meta (POS draft, last backup, etc.)
     ------------------------------------------------------------------ */
  function meta(key) {
    return db.meta[key];
  }
  function saveMeta(key, value) {
    db.meta[key] = value;
  }

  /* ------------------------------------------------------------------
     Respaldo
     ------------------------------------------------------------------ */
  /** Deep copy for the backup file without the sync bookkeeping (`remoto` snapshots, `remota` flags): the live objects are not touched. */
  function withoutRemoteAccounting(v) {
    if (Array.isArray(v)) return v.map(withoutRemoteAccounting);
    if (!v || typeof v !== "object") return v;
    var r = {};
    Object.keys(v).forEach(function (k) {
      if (k !== "remoto" && k !== "remota") r[k] = withoutRemoteAccounting(v[k]);
    });
    return r;
  }
  function exportAll() {
    return withoutRemoteAccounting({
      app: "Routero",
      formato: 1,
      esquema: SCHEMA,
      exportado: new Date().toISOString(),
      datos: {
        config: db.config,
        clientes: db.clientes,
        productos: db.productos,
        ventas: db.ventas,
        pagos: db.pagos,
        movimientos: db.movimientos,
      },
    });
  }

  /** Checks that an object is a valid backup. Returns error text or "". */
  function validateBackup(o) {
    if (!o || typeof o !== "object" || !o.datos) return LP.t("alm.18");
    var d = o.datos;
    if (!d.config || !Array.isArray(d.clientes) || !Array.isArray(d.productos) || !Array.isArray(d.ventas))
      return LP.t("alm.19");
    return "";
  }
  /** "reemplazar" mode: everything as in the file. "combinar": adds what doesn't exist (by id). */
  function importAll(o, mode) {
    if (routeroMode()) throw new Error(LP.t("alm.1a"));
    var err = validateBackup(o);
    if (err) throw new Error(err);
    var d = o.datos;
    var res = { clientes: 0, productos: 0, ventas: 0, pagos: 0, movimientos: 0 };
    if (mode === "reemplazar") {
      db.config = d.config;
      db.clientes = d.clientes;
      db.productos = d.productos;
      db.ventas = d.ventas;
      db.pagos = d.pagos || [];
      db.movimientos = d.movimientos || [];
      Object.keys(res).forEach(function (k) {
        res[k] = db[k].length;
      });
      completeConfig();
    } else {
      ["clientes", "productos", "ventas", "pagos", "movimientos"].forEach(function (k) {
        var ids = {};
        db[k].forEach(function (x) {
          ids[x.id] = true;
        });
        (d[k] || []).forEach(function (x) {
          if (!ids[x.id]) {
            db[k].push(x);
            res[k]++;
          }
        });
      });
      // numbering: keeps the highest so nothing repeats
      var n = db.config.numeracion,
        m = d.config.numeracion || {};
      ["proximoTicket", "proximoRecibo", "proximoCliente", "proximaCotizacion"].forEach(function (k) {
        if (m[k] > n[k]) n[k] = m[k];
      });
      (d.config.categorias || []).forEach(function (c) {
        if (db.config.categorias.indexOf(c) < 0) db.config.categorias.push(c);
      });
    }
    change(
      COLLECTIONS.filter(function (c) {
        return c !== "meta";
      })
    );
    return res;
  }

  /* ------------------------------------------------------------------
     Demo data (marked demo:true; can be deleted)
     ------------------------------------------------------------------ */
  function hasDemo() {
    return (
      db.ventas.some(function (v) {
        return v.demo;
      }) ||
      db.movimientos.some(function (m) {
        return m.demo;
      }) ||
      db.productos.some(function (p) {
        return p.demo;
      }) ||
      db.clientes.some(function (c) {
        return c.demo;
      })
    );
  }

  /**
   * Generic, random sample material (LP.ejemplo, js/00-sample-data.js): invented products and customers, all with demo:true.
   * It belongs to this device only: nothing is queued for the server. Returns { surtido, clientes } or null.
   */
  function seedSample() {
    // Every load comes out different (businesses, products and prices invented at random) and leans toward the chosen business type.
    var ej =
      LP.ejemplo && LP.ejemplo.generar
        ? LP.ejemplo.generar({
            tipo: (db.config.personalizacion || {}).plantilla || "",
            semilla: window.LP_SEMILLA_EJEMPLO,
          })
        : null;
    if (!ej || !ej.productos || !ej.clientes) return null;
    var assortment = [],
      now = new Date().toISOString(),
      newCats = [];
    ej.productos.forEach(function (sp) {
      if (product(sp.id)) return;
      var p = U.clonar(sp);
      p.demo = true;
      p.activo = true;
      p.notas = p.notas || "";
      p.variantes.forEach(function (v) {
        v.demo = true;
        v.activo = true;
        v.existencias = 0;
        v.minimo = 0;
        v.sinPrecio = false;
        if (v.costo === undefined) v.costo = null;
      });
      db.productos.push(p);
      if (db.config.categorias.indexOf(p.categoria) < 0) {
        db.config.categorias.push(p.categoria);
        newCats.push(p.categoria);
      }
      p.variantes.forEach(function (v) {
        assortment.push({ p: p, v: v });
      });
    });
    db.meta.demoCategorias = newCats;
    invalidate();
    var customerList = [];
    ej.clientes.forEach(function (sc) {
      if (customer(sc.id)) return;
      var c = U.clonar(sc);
      c.demo = true;
      c.estadoCliente = "Activo";
      c.preciosEspeciales = c.preciosEspeciales || {};
      c.creado = now;
      c.actualizado = now;
      [
        "contacto",
        "cargoContacto",
        "telefono2",
        "email",
        "cp",
        "tipo",
        "vendedor",
        "horaLlamar",
        "horaRecibir",
        "avisoChofer",
        "notas",
        "zona",
      ].forEach(function (k) {
        if (c[k] === undefined) c[k] = "";
      });
      c.diasFijos = c.diasFijos || [];
      c.frecuencia = c.frecuencia || "Semanal";
      c.formaContacto = c.formaContacto || "Llamada";
      c.formaPago = c.formaPago || "";
      db.clientes.push(c);
      customerList.push(c);
    });
    return { surtido: assortment, clientes: customerList };
  }

  function loadDemo() {
    if (hasDemo()) return false;
    var generic = !!space.empresaId,
      sample = null;
    // real variants with a price (looked up by name so as not to depend on ids)
    function search(name, size, flavor) {
      var p = db.productos.find(function (x) {
        return x.nombre === name;
      });
      if (!p) return null;
      var v =
        p.variantes.find(function (y) {
          return (
            !y.sinPrecio && y.precio > 0 && (!size || y.tamano.indexOf(size) >= 0) && (!flavor || y.sabor === flavor)
          );
        }) ||
        p.variantes.find(function (y) {
          return !y.sinPrecio && y.precio > 0;
        });
      return v ? { p: p, v: v } : null;
    }
    var assortment = [
      search("Coca-Cola", "Latas 12 oz", "Original"),
      search("Pepsi", "Latas 12 oz", "Original"),
      search("Sprite", "Latas 12 oz"),
      search("Takis"),
      search("Lay's"),
      search("Malta Goya", "12 oz"),
      search("Deer Park", "16.9 oz"),
      search("Brisk", "Latas 12 oz"),
      search("Red Bull", "8 oz"),
      search("Fanta", "Latas 12 oz"),
    ].filter(Boolean);
    if (!generic && assortment.length < 4) generic = true; // without La Popular's catalog: generic material
    if (generic) {
      sample = seedSample();
      if (!sample) return false;
      assortment = sample.surtido;
    }
    // sample stock
    assortment.forEach(function (x) {
      moveInventory(x.v.id, "entrada", 80, generic ? LP.t("alm.1q") : LP.t("alm.1r"), "", { demo: true });
      if (!x.v.minimo) {
        x.v.minimo = 10;
        x.v._minimoDemo = true;
      }
    });
    var demoCustomers = generic
      ? sample.clientes
      : db.clientes.filter(function (c) {
          return c.id !== "CL-0000";
        });
    var today = U.hoy();
    var cams = db.config.camiones || [];
    var ticket = 90001;
    var plans = [
      {
        dias: -40,
        cli: 0,
        items: [
          [0, 12],
          [1, 10],
          [3, 5],
        ],
        pago: 0,
      },
      {
        dias: -12,
        cli: 1,
        items: [
          [2, 15],
          [4, 8],
          [5, 10],
        ],
        pago: 0.5,
      },
      {
        dias: -3,
        cli: 2,
        items: [
          [6, 20],
          [7, 12],
        ],
        pago: 1,
      },
      {
        dias: -1,
        cli: 3,
        items: [
          [0, 20],
          [8, 6],
          [9, 10],
        ],
        pago: 0,
      },
      {
        dias: 0,
        cli: 4,
        items: [
          [1, 18],
          [3, 6],
          [2, 10],
        ],
        pago: 0,
      },
      {
        dias: 0,
        cli: 6,
        items: [
          [0, 25],
          [5, 10],
          [6, 8],
        ],
        pago: 0,
      },
    ];
    plans.forEach(function (pl, k) {
      var c = demoCustomers[pl.cli % demoCustomers.length];
      var f = new Date();
      f.setDate(f.getDate() + pl.dias);
      f.setHours(9 + k, 15, 0, 0);
      var lines = pl.items.map(function (it) {
        var x = assortment[it[0] % assortment.length];
        return {
          productoId: x.p.id,
          varianteId: x.v.id,
          descripcion: description(x.p, x.v),
          cajas: it[1],
          precio: x.v.precio,
          unidades: x.v.unidades,
          oz: x.v.oz,
          aplicaSodaTax: x.p.aplicaSodaTax,
        };
      });
      var v = buildSale({
        tipo: "venta",
        clienteId: c.id,
        lineas: lines,
        entrega: {
          fecha: pl.dias < 0 ? U.dateKey(f) : U.proximoDiaHabil(today),
          camionId: cams.length ? cams[k % cams.length].id : "",
        },
      });
      v.fecha = f.toISOString();
      v.demo = true;
      v.ticket = ticket++;
      v.invoice = "INV-DEMO-" + v.ticket;
      v.notas = "DEMO";
      if (pl.dias < 0) {
        v.entrega.estado = "entregado";
        v.entrega.entregadoEn = f.toISOString();
        v.entrega.recibidoPor = "DEMO";
      }
      db.ventas.push(v);
      v.lineas.forEach(function (l) {
        moveInventory(l.varianteId, "venta", -l.cajas, LP.t("alm.1s") + v.ticket, v.id, { demo: true });
      });
      if (pl.pago > 0) {
        var amount = Math.round(v.total * pl.pago);
        db.pagos.push({
          id: U.id("PG-"),
          recibo: "REC-DEMO" + (k + 1),
          fecha: f.toISOString(),
          clienteId: c.id,
          cliente: { nombre: c.nombre, direccion: c.direccion },
          monto: amount,
          metodo: k % 2 ? "Efectivo" : "Zelle",
          referencia: k % 2 ? "" : "DEMO-ZELLE",
          nota: "DEMO",
          vendedor: v.vendedor,
          aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: amount }],
          anulado: false,
          demo: true,
        });
      }
    });
    // third demo payment: partial payment on the oldest sale
    var old = db.ventas.find(function (v) {
      return v.demo && v.ticket === 90001;
    });
    if (old) {
      db.pagos.push({
        id: U.id("PG-"),
        recibo: "REC-DEMO9",
        fecha: new Date().toISOString(),
        clienteId: old.clienteId,
        cliente: { nombre: old.cliente.nombre, direccion: old.cliente.direccion },
        monto: 5000,
        metodo: "Cheque",
        referencia: "1234",
        nota: "DEMO",
        vendedor: old.vendedor,
        aplicaciones: [{ ventaId: old.id, ticket: old.ticket, monto: 5000 }],
        anulado: false,
        demo: true,
      });
    }
    change(["ventas", "pagos", "productos", "movimientos", "clientes", "config"]);
    return true;
  }

  function deleteDemo() {
    // revert stock from the DEMO movements
    db.movimientos.forEach(function (m) {
      if (!m.demo) return;
      var x = variant(m.varianteId);
      if (x) x.variante.existencias = (x.variante.existencias || 0) - m.cajas;
    });
    db.productos.forEach(function (p) {
      p.variantes.forEach(function (v) {
        if (v._minimoDemo) {
          v.minimo = 0;
          delete v._minimoDemo;
        }
      });
    });
    db.movimientos = db.movimientos.filter(function (m) {
      return !m.demo;
    });
    db.ventas = db.ventas.filter(function (v) {
      return !v.demo;
    });
    db.pagos = db.pagos.filter(function (p) {
      return !p.demo;
    });
    db.productos = db.productos.filter(function (p) {
      return !p.demo;
    });
    db.clientes = db.clientes.filter(function (c) {
      return !c.demo;
    });
    invalidate();
    (db.meta.demoCategorias || []).forEach(function (cat) {
      // categories brought by the sample material (if nobody else uses them)
      if (
        !db.productos.some(function (p) {
          return p.categoria === cat;
        })
      )
        db.config.categorias = db.config.categorias.filter(function (x) {
          return x !== cat;
        });
    });
    if (db.config.categorias.length === 0) db.config.categorias = ["General"];
    delete db.meta.demoCategorias;
    var del = db.meta.borradorPOS; // a point-of-sale draft with sample items no longer has anything to point to
    if (
      del &&
      ((del.lineas || []).some(function (l) {
        return !variant(l.varianteId);
      }) ||
        (del.clienteId && !customer(del.clienteId)))
    )
      delete db.meta.borradorPOS;
    change(["ventas", "pagos", "productos", "movimientos", "clientes", "config", "meta"]);
  }

  /* ------------------------------------------------------------------ */
  return {
    cola: function () {
      return db.cola;
    },
    encolarOp: enqueueOp,
    remotoAplicado: remoteApplied,
    nuevoId: newId,
    iniciar: start,
    iniciarSinEmpresa: startWithoutCompany,
    companySpace: function () {
      return space.empresaId;
    },
    alCambiar: function (fn) {
      listeners.push(fn);
    },
    config: config,
    guardarConfig: saveConfig,
    renameTruck: renameTruck,
    asistentePendiente: pendingWizard,
    finishWizard: finishWizard,
    cargarCatalogoEjemplo: loadSampleCatalog,
    clientes: customers,
    cliente: customer,
    guardarCliente: saveCustomer,
    saveCustomers: saveCustomers,
    withdrawCustomers: withdrawCustomers,
    possibleDuplicates: possibleDuplicates,
    customerHasMovements: customerHasMovements,
    inventoryControl: inventoryControl,
    inventoryLoaded: inventoryLoaded,
    stockState: stockState,
    borrarCliente: deleteCustomer,
    productos: products,
    producto: product,
    variante: variant,
    guardarProducto: saveProduct,
    saveProducts: saveProducts,
    withdrawProducts: withdrawProducts,
    borrarProducto: deleteProduct,
    productWithSales: productWithSales,
    variantWithSales: variantWithSales,
    removeMovementsOf: removeMovementsOf,
    descripcion: description,
    precioSugerido: suggestedPrice,
    precioPara: priceFor,
    withoutListPrice: withoutListPrice,
    invalidate: invalidate,
    movimientos: movements,
    movementCount: movementCount,
    recibirMercancia: receiveGoods,
    ajustarExistencia: adjustStock,
    devolucion: refund,
    faltantes: missingOnes,
    calcularVenta: computeSale,
    ventas: sales,
    venta: sale,
    saleByTicket: saleByTicket,
    lastTicket: lastTicket,
    lastReceipt: lastReceipt,
    cajasVenta: saleBoxes,
    registrarVenta: recordSale,
    armarVenta: buildSale,
    anularVenta: voidSale,
    canBeEdited: canBeEdited,
    saveSale: saveSale,
    zoneLeavesThatDay: zoneLeavesThatDay,
    nextZoneDelivery: nextZoneDelivery,
    suggestTruck: suggestTruck,
    truckBoxes: truckBoxes,
    actualizarEntrega: updateDelivery,
    moverParada: moveStop,
    paradas: stops,
    pagos: payments,
    pago: payment,
    salePaid: salePaid,
    saldoVenta: saleBalance,
    salePayments: salePayments,
    paymentState: paymentState,
    salesWithBalance: salesWithBalance,
    ventasCobrables: collectibleSales,
    payableTogether: payableTogether,
    revertVoid: revertVoid,
    saldoCliente: customerBalance,
    paymentBalances: paymentBalances,
    voidPaymentParts: voidPaymentParts,
    customerAge: customerAge,
    receivables: receivables,
    distributePayment: distributePayment,
    registrarPago: recordPayment,
    canVoidPayment: canVoidPayment,
    anularPago: voidPayment,
    meta: meta,
    guardarMeta: saveMeta,
    exportAll: exportAll,
    validateBackup: validateBackup,
    importarTodo: importAll,
    hayDemo: hasDemo,
    cargarDemo: loadDemo,
    deleteDemo: deleteDemo,
  };
})();
