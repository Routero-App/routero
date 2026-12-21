/* =====================================================================
   01-almacen.js — Capa de datos (LP.datos)

   - Solo memoria. Nada se guarda en el dispositivo (ni IndexedDB ni localStorage): la verdad está en Supabase.
   - Al elegir empresa el almacén nace vacío y js/04-sync-entidad.js lo llena desde el servidor; cada escritura
     se envía al servidor en el momento. Las lecturas son síncronas sobre la copia en memoria.
   - Sin inicio de sesión de Routero (pruebas y desarrollo local, sin configuración de Supabase) se carga la
     semilla neutra en memoria.
   - Todo el dinero en CENTAVOS enteros.
   - Colecciones: config, clientes, productos, ventas, pagos, movimientos, meta.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.datos = (function () {
  "use strict";
  var U = LP.util;
  var SCHEMA = 1;
  var COLLECTIONS = ["config", "clientes", "productos", "ventas", "pagos", "movimientos", "meta"];
  // Espacio en memoria. Sin empresa (modo local) es "lapopular". Con inicio de sesión de Routero cada empresa tiene el suyo
  // y nunca se mezclan: al cambiar de empresa se vuelve a empezar de cero.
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

  /** Inicia el almacén en memoria: vacío para una empresa de Routero (el servidor lo llena), con semilla en modo local. */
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

  /** Antes de elegir empresa (modo Routero): nada de nadie. Configuración neutra solo en memoria. */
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

  /** Configuración neutra de una empresa de Routero: nada de La Popular (camiones, zonas, pedido mínimo, impuestos, avisos). */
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
  /** Empresa nueva de Routero: nombre propio, sin productos, sin clientes (solo el "Público en general" que usa el punto de venta), sin ventas. */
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

  /** Datos de fábrica (primera vez). */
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

  /** Rellena campos de configuración que falten (por versiones viejas). */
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
    // margen: la semilla lo guarda en centavos (189). Si viniera en dólares (1.89) se convierte.
    if (
      typeof c.margenPorCaja === "number" &&
      c.margenPorCaja > 0 &&
      c.margenPorCaja < 50 &&
      Math.round(c.margenPorCaja) !== c.margenPorCaja
    ) {
      c.margenPorCaja = Math.round(c.margenPorCaja * 100);
    }
    if (!c.camiones) c.camiones = [];
    if (!Array.isArray(c.bases)) c.bases = []; // bases de salida y estacionamiento (js/27-bases.js)
    if (!c.diasPorZona) c.diasPorZona = {};
    c.diasReparto = U.setDiasReparto(c.diasReparto); // días de reparto de la empresa (por defecto lunes a domingo)
    completeBrand(c, neutral);
  }

  /** "Mi Empresa Distribuidora" → "Mi Empresa" (nombre corto para la barra). */
  function shortNameOf(name) {
    var n = String(name || "")
      .replace(/\s+(distribuidora|distribuidor|distribuciones|distributors?|inc\.?|llc|corp\.?)\s*$/i, "")
      .trim();
    return n || String(name || "");
  }
  var LOGO_REF =
    /^storage:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/logo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpeg|png)$/;
  /**
   * config.marca = { nombre, nombreCorto, eslogan, logo ("storage:<ruta>" o ""), colorPrincipal, colorAcento, telefono, email, sitioWeb, ciudad, estado, logoEnRecibo }
   * Lo que falte se toma de config.empresa y, si la hay, de la marca del paquete de datos de la empresa (semilla),
   * para que las instalaciones que ya existen se vean exactamente igual.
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
    // El logo solo puede ser una referencia de Storage de esta forma (08-fotos-storage.js); cualquier otra cosa (bytes, enlace) se descarta.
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

  /** Instalación nueva y vacía (la de una empresa que aún no ha elegido nada): se llena con el asistente. */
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
    // Lo de la semilla (el catálogo del paquete de datos de la empresa) se considera "ya visto": no se vuelve a agregar solo.
  }
  /** Agrega los productos de ejemplo (la semilla) a un catálogo vacío. */
  function loadSampleCatalog() {
    if (space.empresaId) return 0; // el catálogo de La Popular no se ofrece a otras empresas: use "Cargar material de prueba"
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
  /** ¿Falta terminar el asistente de primera vez? */
  function pendingWizard() {
    return !!db.meta.asistentePendiente;
  }
  function finishWizard() {
    delete db.meta.asistentePendiente;
    delete db.meta.asistentePaso;
    change(["meta"]);
  }

  /** Un cambio en memoria: se avisa a la pantalla y, en modo Routero, la cola se envía al servidor ya. Devuelve la promesa del envío. */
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
     Modo Routero (sincronización por entidad, js/04-sync-entidad.js)
     Solo cuando hay inicio de sesión de Routero y empresa elegida.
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
  /** Id de un registro nuevo: UUID en modo Routero (el servidor exige UUID); sin sesión, el de siempre. */
  function newId(prefix) {
    return routeroMode() && window.crypto && crypto.randomUUID ? crypto.randomUUID() : U.id(prefix);
  }
  /** Agrega una operación a la cola en memoria (se envía en el siguiente ciclo de sincronización). */
  function enqueueOp(op) {
    db.cola.ops.push(op);
    return op;
  }
  /** Cambios que vienen del servidor ya aplicados en memoria: se refrescan las cachés y la pantalla, sin encolar nada. */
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
     Configuración
     ------------------------------------------------------------------ */
  function config() {
    return db.config;
  }
  function saveConfig(c) {
    if (routeroMode()) LP.syncEntidad.opConfig(c);
    c.diasReparto = U.setDiasReparto(c.diasReparto);
    db.config = c;
    change(["config"]);
  }
  /** Pasa un camión de antes ("CAM-1") a un id nuevo (UUID de Routero) y cambia también las entregas que lo usan. */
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
  /** Aplica el guardado de un cliente (registro local + operación de sincronización) SIN marcar cambios: devuelve las colecciones tocadas.
      guardarCliente lo usa con un solo registro; guardarClientes (importación) con un lote y un único cambiar. */
  function applyCustomer(c) {
    var now = new Date().toISOString();
    c.actualizado = now;
    var send = routeroMode() && !c.demo; // el material de prueba es solo de este dispositivo: nunca se encola
    if (!c.id) {
      if (routeroMode()) {
        c.id = newId("CL-"); // Routero: UUID, sin contador local
        c.creado = now;
        if (!c.preciosEspeciales) c.preciosEspeciales = {};
        LP.syncEntidad.opCliente(c, true);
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
    if (send) LP.syncEntidad.opCliente(c, false);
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
  /** Guarda varios clientes (importación por lotes): una sola llamada a cambiar → UN guardado y UN envío al servidor por lote, no uno por fila.
      Devuelve una promesa que se cumple cuando el lote quedó escrito en el dispositivo. */
  function saveCustomers(list, opts) {
    var cols = {};
    opts = opts || {};
    list.forEach(function (c) {
      applyCustomer(c).forEach(function (k) {
        cols[k] = true;
      });
    });
    if (opts.antes) opts.antes(); // con los ids ya asignados y antes de escribir: lo que se anote en meta viaja en la MISMA escritura
    (opts.extra || []).forEach(function (k) {
      cols[k] = true;
    });
    return Object.keys(cols).length ? change(Object.keys(cols)) : Promise.resolve();
  }
  /** Quita varios clientes de una vez (deshacer una importación). Un cliente con ventas o cobros no se borra: se deja Inactivo.
      En Routero la baja viaja por la cola (opClienteBaja). Devuelve { borrados, desactivados }. */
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
        if (routeroMode() && !c.demo) LP.syncEntidad.opClienteBaja(c);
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
  /** Posibles duplicados por nombre+dirección o por teléfono. */
  function possibleDuplicates(c) {
    var n = U.normalizar(c.nombre),
      d = U.normalizar(c.direccion),
      t = U.soloDigitos(c.telefono);
    return db.clientes.filter(function (x) {
      if (x.id === c.id) return false;
      if (n && U.normalizar(x.nombre) === n && (!d || !x.direccion || U.normalizar(x.direccion) === d)) return true;
      if (d && U.normalizar(x.direccion) === d && d.length > 5) return true;
      if (t.length >= 10 && U.soloDigitos(x.telefono) === t) return true;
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
    if (routeroMode() && !(customer(id) || {}).demo) LP.syncEntidad.opClienteBaja(customer(id));
    db.clientes = db.clientes.filter(function (c) {
      return c.id !== id;
    });
    change(["clientes"]);
    return true;
  }

  /* ------------------------------------------------------------------
     Productos y variantes
     ------------------------------------------------------------------ */
  function products() {
    return db.productos;
  }
  function product(id) {
    for (var i = 0; i < db.productos.length; i++) if (db.productos[i].id === id) return db.productos[i];
    return null;
  }
  /** varianteId → { producto, variante } (con índice en caché). */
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
  /** Aplica el guardado de un producto SIN marcar cambios; devuelve true si trajo una categoría nueva (hay que guardar también config). */
  function applyProduct(p) {
    if (!p.id) p.id = newId("P-");
    p.editado = new Date().toISOString();
    p.variantes.forEach(function (v) {
      if (!v.id) v.id = newId("V-");
    });
    if (routeroMode() && !p.demo) LP.syncEntidad.opProducto(p);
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
    change((newCategory ? ["config"] : []).concat(["productos", "movimientos"])); // una sola escritura: producto, categoría y operación juntos
    return p;
  }
  /** Guarda varios productos (importación por lotes) con UN cambiar. Devuelve una promesa (ver guardarClientes). */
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
  /** Quita productos creados por error (deshacer una importación): los que no tienen ventas se borran (también en Routero); los que ya
      se vendieron se desactivan (producto y presentaciones). Devuelve { borrados, desactivados }. */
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
        if (routeroMode() && !p.demo) LP.syncEntidad.opProducto(p);
        res.desactivados++;
      }
    });
    if (res.borrados || res.desactivados) change(["productos"].concat(Object.keys(cols)));
    return res;
  }
  /** ¿Alguna venta (viva o anulada) tiene esta presentación? Entonces no se puede borrar: su historial se conserva. Un saldo de
      apertura (historial anterior al corte que este dispositivo no tiene) cuenta como historial: el servidor decide con todo. */
  function variantWithSales(vid) {
    return (
      db.ventas.some(function (x) {
        return x.lineas.some(function (l) {
          return l.varianteId === vid;
        });
      }) ||
      db.movimientos.some(function (m) {
        return m.varianteId === vid && m.tipo === "saldo";
      })
    );
  }
  function productWithSales(p) {
    return p.variantes.some(function (v) {
      return variantWithSales(v.id);
    });
  }
  /** Los movimientos de inventario de presentaciones borradas se van con ellas (no hay nada a qué sumarlos). */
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
  /** Saca un producto de este dispositivo y encola su borrado en Routero (sin cambiar()). false si tiene ventas. */
  function removeProduct(p) {
    if (productWithSales(p)) return false;
    if (routeroMode() && !p.demo) LP.syncEntidad.opProductoBorrar(p);
    removeMovementsOf(p.variantes);
    db.productos = db.productos.filter(function (x) {
      return x.id !== p.id;
    });
    return true;
  }
  /** Borra un producto para siempre: sus presentaciones y sus movimientos de inventario, aquí y en Routero. false si tiene ventas
      (el historial de ventas lo necesita: se desactiva en su lugar). */
  function deleteProduct(id) {
    var p = product(id);
    if (!p || !removeProduct(p)) return false;
    change(["productos", "movimientos"]);
    return true;
  }
  /** "Coca-Cola Latas 12 oz Cherry 24 ct" — descripción completa de una variante. */
  function description(p, v) {
    var parts = [p.nombre];
    if (v.tamano) parts.push(v.tamano);
    if (v.sabor) parts.push(v.sabor);
    if (v.unidades && !/\bct\b/.test(v.tamano + " " + p.nombre)) parts.push(v.unidades + " ct");
    return parts.join(" ");
  }
  /** Precio sugerido = costo + margen por caja. */
  function suggestedPrice(cost) {
    if (cost === null || cost === undefined || cost === "") return null;
    return cost + (db.config.margenPorCaja || 0);
  }
  /** Precio para un cliente: el especial si lo tiene, si no el de lista. */
  function priceFor(customerId, vid) {
    var c = customer(customerId),
      x = variant(vid);
    if (!x) return { precio: 0, especial: false };
    // Precio acordado por la empresa: se aplica aunque no se permita editar el precio manualmente.
    var special = c && c.preciosEspeciales && c.preciosEspeciales[vid];
    if (Number.isInteger(special) && special > 0 && special <= 10000000000) return { precio: special, especial: true };
    return { precio: x.variante.precio, especial: false };
  }
  /** Ni precio de lista ni precio especial de este cliente: quien no puede cambiar precios escribe el precio y el servidor lo marca "sin_lista". */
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
  /** Registra un movimiento y actualiza la existencia. cajas: + entra, − sale. */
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
    if (x.producto.demo && !m.demo) m.demo = true; // inventario de un producto de prueba: también es de prueba
    x.variante.existencias = (x.variante.existencias || 0) + boxes;
    db.movimientos.push(m);
    return m;
  }
  /** Entrada de mercancía: lineas = [{varianteId, cajas, costo?}] */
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
      if (moves.length) LP.syncEntidad.opInventario("entrada", moves, note); // el costo nuevo de una presentación sale como cambio de variante
      productsWithCost.forEach(function (p) {
        LP.syncEntidad.opProducto(p);
      });
    }
    change(["productos", "movimientos"]);
  }
  /** Conteo físico: fija la existencia y guarda la diferencia. */
  function adjustStock(vid, count, note) {
    var x = variant(vid);
    if (!x) return null;
    var diff = count - (x.variante.existencias || 0);
    var m = moveInventory(vid, "ajuste", diff, (note ? note + " · " : "") + LP.t("alm.j") + " " + count);
    if (routeroMode() && !m.demo) {
      var counts = {};
      counts[m.id] = count;
      LP.syncEntidad.opInventario("ajuste", [m], note, counts);
    }
    change(["productos", "movimientos"]);
    return m;
  }
  function refund(vid, boxes, note, ref) {
    var m = moveInventory(vid, "devolucion", boxes, note, ref);
    if (m && routeroMode() && !m.demo) LP.syncEntidad.opInventario("devolucion", [m], note);
    change(["productos", "movimientos"]);
    return m;
  }
  /** ¿Se controla el inventario? (Configuración › Inventario; encendido por defecto) */
  function inventoryControl() {
    return db.config.controlarInventario !== false;
  }

  /**
   * ¿Ya se cargó inventario de esta variante? (al menos una entrada, ajuste o
   * devolución). Mientras no, no se muestra "Agotado": se muestra neutro.
   */
  var loadedCache = null;
  function inventoryLoaded(vid) {
    if (!loadedCache) {
      loadedCache = {};
      // "saldo" = stock carried over from older history the compact first sync did not download (04-sync-entidad.js); cargado = it included a load
      db.movimientos.forEach(function (m) {
        if (m.tipo === "entrada" || m.tipo === "ajuste" || m.tipo === "devolucion" || (m.tipo === "saldo" && m.cargado))
          loadedCache[m.varianteId] = true;
      });
    }
    return !!loadedCache[vid];
  }
  /**
   * Estado de existencias de una variante:
   * "apagado" (no se controla) · "sincargar" (nunca se cargó) · "negativo" · "agotado" · "bajo" · "ok"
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
  /** Variantes activas (con inventario cargado) bajo el mínimo, agotadas o negativas: lista de faltantes. */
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
     Cálculo de venta (función pura: también la usan las pruebas)
     ------------------------------------------------------------------ */
  /**
   * Calcula los totales en centavos. No modifica la venta.
   * venta: { lineas:[{cajas, precio, oz, unidades, aplicaSodaTax}], otrosCargos, descuento | (descuentoModo "%", descuentoValor) }
   */
  function computeSale(venta, cfg) {
    cfg = cfg || db.config;
    var imp = LP.pers && !LP.pers.modulo("impuestos") ? {} : cfg.impuestos || {}; // módulo Impuestos apagado (Personalizar): no se cobra ni IVA ni impuesto a bebidas
    var subtotal = 0,
      soda = 0,
      boxes = 0;
    (venta.lineas || []).forEach(function (l) {
      var n = Math.round(l.cajas || 0);
      subtotal += n * Math.round(l.precio || 0);
      boxes += n;
      if (imp.sodaActivo && l.aplicaSodaTax && l.oz && l.unidades) {
        soda += Math.round(l.oz * l.unidades * n * (imp.sodaCentavosOz || 0));
      }
    });
    var others = Math.round(venta.otrosCargos || 0);
    var discount;
    if (venta.descuentoModo === "%") {
      discount = Math.round((subtotal * (Number(venta.descuentoValor) || 0)) / 100);
    } else {
      discount = Math.round(venta.descuentoModo === "$" ? venta.descuentoValor || 0 : venta.descuento || 0);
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
  function sale(id) {
    for (var i = 0; i < db.ventas.length; i++) if (db.ventas[i].id === id) return db.ventas[i];
    return null;
  }
  function saleByTicket(t) {
    t = Number(t);
    for (var i = 0; i < db.ventas.length; i++) if (db.ventas[i].ticket === t) return db.ventas[i];
    return null;
  }
  /** Mayor número de ticket usado (sin contar DEMO). */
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
  /** Siguiente ticket: nunca se repite aunque alguien haya bajado el número en Configuración. */
  function takeTicket() {
    var n = Math.max(db.config.numeracion.proximoTicket, lastTicket() + 1);
    db.config.numeracion.proximoTicket = n + 1;
    return n;
  }
  function takeReceipt() {
    var n = Math.max(db.config.numeracion.proximoRecibo, lastReceipt() + 1);
    db.config.numeracion.proximoRecibo = n + 1;
    return "REC-" + U.ceros(n, 5);
  }

  /** Copia del cliente que queda guardada en la venta (por si luego cambia). */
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

  /** ¿La zona sale a reparto ese día? (true si no hay zona) */
  function zoneLeavesThatDay(zone, date) {
    if (!zone) return true;
    var days = (db.config.diasPorZona || {})[zone];
    if (!days) return true;
    return days.indexOf(U.diaSemana(date)) >= 0;
  }
  /** Siguiente fecha (desde mañana) en que sale la zona. */
  function nextZoneDelivery(zone, since) {
    var f = U.proximoDiaHabil(since || U.hoy());
    for (var i = 0; i < 14; i++) {
      if (zoneLeavesThatDay(zone, f)) return f;
      f = U.proximoDiaHabil(f);
    }
    return U.proximoDiaHabil(since || U.hoy());
  }
  /** Cajas asignadas a un camión en una fecha. */
  function truckBoxes(truckId, date, excludeSaleId) {
    var s = 0;
    db.ventas.forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || !v.entrega || v.id === excludeSaleId) return;
      if (v.entrega.fecha === date && v.entrega.camionId === truckId) s += saleBoxes(v);
    });
    return s;
  }
  /**
   * Camión sugerido: el que ya lleva clientes de la misma zona ese día;
   * si ninguno, el que tenga más espacio libre.
   */
  function suggestTruck(date, zone, customerId) {
    var cams = db.config.camiones || [];
    if (!cams.length) return "";
    // "chofer fijo por cliente": si el cliente tiene chofer preferido, va en el camión de ese chofer (si lo tiene)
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

  /** Arma la venta (sin guardar) a partir del borrador del Punto de Venta. */
  /** Id de la persona con sesión (la que crea la venta; el alcance de ventas se decide por ella, nunca por el nombre). */
  function currentUser() {
    var s = LP.permisos && LP.permisos.actual ? LP.permisos.actual() : null;
    return s ? s.usuarioId || "" : "";
  }
  function permission(p) {
    return !LP.permisos || !LP.permisos.puede || LP.permisos.puede(p);
  }
  /**
   * ¿Esta venta es de prueba? Sí si el cliente es de prueba o si lleva algún producto de prueba. Una venta de prueba nunca sale del
   * dispositivo (sin operaciones, sin número del servidor). Los productos de prueba solo se venden al "Público en general" o a clientes de prueba.
   */
  function saleIsDemo(b) {
    var c = customer(b.clienteId),
      demoLine = (b.lineas || []).some(function (l) {
        var x = variant(l.varianteId);
        return x && x.producto.demo;
      });
    if (demoLine && c && !c.demo && c.id !== "CL-0000") throw new Error(LP.t("alm.l"));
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
  /** Líneas de una venta que mueven inventario: en una venta de prueba, solo las de productos de prueba (el inventario real no se toca). */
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
        if (routeroMode()) line.id = newId("L-"); // el servidor identifica cada línea por UUID
        if (l.origenPrecio === "sin_lista") line.origenPrecio = "sin_lista"; // alerta de precio: ya se ve antes de que el servidor responda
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
   * Guarda la venta del Punto de Venta.
   * pagoInfo = { metodo, recibido (centavos), referencia }  (metodo "Crédito" o recibido 0 → sin pago)
   * Devuelve { venta, pago, avisos:[texto] }.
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
        v.cotizacion = "COT-" + U.ceros(nc, 4);
      }
      db.ventas.push(v);
      change(["ventas", "config"]);
      return { venta: v, pago: null, avisos: notices };
    }
    if (v.demo) {
      v.ticket = nextDemoTicket();
      v.invoice = "INV-DEMO-" + v.ticket; // numeración propia: no consume la real ni la del servidor
    } else {
      v.ticket = takeTicket();
      v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
      if (routeroMode()) v.ticketProvisional = true; // el número definitivo lo asigna el servidor
    }
    if (b.deCotizacionId) {
      v.deCotizacion = b.deCotizacionId;
      var quote = sale(b.deCotizacionId);
      if (quote) quote.convertidaA = v.id;
    }
    db.ventas.push(v);
    notices = deductInventory(v);
    var pago = salePayment(v, paymentInfo);
    if (routeroMode() && !v.demo) LP.syncEntidad.opVenta(v, pago);
    change(["ventas", "productos", "movimientos", "config", "pagos"]);
    return { venta: v, pago: pago, avisos: notices };
  }

  function deductInventory(v) {
    var notices = [];
    if (!inventoryControl()) {
      v.inventarioDescontado = false;
      return notices;
    } // inventario apagado: solo se factura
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

  /** Crea el pago que viene con la venta (si lo hay). */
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

  /** Edita una venta sin pagos ni entrega: devuelve el inventario viejo y descuenta el nuevo. Mantiene el número. */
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

  /** Anula: devuelve inventario, quita los pagos aplicados de la cuenta (quedan a favor del cliente). El número no se reutiliza. */
  function voidSale(id, reason) {
    var v = sale(id);
    if (!v || v.estado === "anulada") return null;
    if (!permission("venta:anular")) throw new Error(LP.t("alm.u"));
    // lo que había antes: si Routero rechaza la anulación (sin permiso, o fuera de su alcance) se devuelve tal cual
    v.previaAnulacion = { estado: v.estado, anuladaEn: v.anuladaEn || null, motivoAnulacion: v.motivoAnulacion || "" };
    if (routeroMode() && v.enRoutero) {
      LP.syncEntidad.opAnular(v, reason);
      v.anuladaAqui = true;
    } else delete v.previaAnulacion;
    v.estado = "anulada";
    v.anuladaEn = new Date().toISOString();
    v.motivoAnulacion = reason || "";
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
    change(["ventas", "productos", "movimientos"]);
    return v;
  }

  /**
   * Routero rechazó la anulación de esta venta: se deshace lo que se hizo aquí (estado, motivo e inventario devuelto).
   * Devuelve true si había algo que deshacer.
   */
  function revertVoid(id) {
    var v = sale(id);
    if (!v || v.estado !== "anulada" || !v.anuladaAqui || !v.previaAnulacion) return false;
    var pre = v.previaAnulacion;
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
    change(["ventas", "productos", "movimientos"]);
    return true;
  }

  function saveSale(v) {
    var i = db.ventas.findIndex(function (x) {
      return x.id === v.id;
    });
    if (i >= 0) db.ventas[i] = v;
    change(["ventas"]);
  }

  /** Cambios de entrega: { fecha, camionId, orden, estado, recibidoPor, nota } */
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
    if (routeroMode()) LP.syncEntidad.opEntrega(v, routeBefore, changes);
    change(["ventas"]);
    return v;
  }
  /** Sube (-1) o baja (+1) una parada dentro de su camión/día. */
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
    if (routeroMode()) LP.syncEntidad.opRuta(v.entrega.fecha, v.entrega.camionId);
    change(["ventas"]);
  }
  /** Ventas a repartir un día en un camión ("" = sin asignar), ordenadas. */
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
     Pagos y saldos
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
  /** Saldo de una venta (0 si es cotización o anulada). */
  function saleBalance(v) {
    if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
    return v.total - salePaid(v.id);
  }
  function salePayments(saleId) {
    return db.pagos.filter(function (p) {
      return (
        !p.anulado &&
        p.aplicaciones.some(function (a) {
          return a.ventaId === saleId;
        })
      );
    });
  }
  /** "Pagado" | "Parcial" | "Pendiente" */
  function paymentState(v) {
    if (v.tipo !== "venta" || v.estado === "anulada") return "";
    var s = saleBalance(v);
    if (s <= 0) return "Pagado";
    return salePaid(v.id) > 0 ? "Parcial" : "Pendiente";
  }
  /** Ventas con saldo de un cliente, la más vieja primero. */
  function salesWithBalance(customerId) {
    return db.ventas
      .filter(function (v) {
        return v.clienteId === customerId && saleBalance(v) > 0;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
  }
  /**
   * Ventas con saldo de un cliente que ESTA persona puede cobrar: las de su alcance de ventas (o, si es chofer, las de sus rutas).
   * El servidor rechaza el cobro de cualquier otra, así que un pago desde la ficha del cliente solo se reparte entre estas.
   */
  function collectibleSales(customerId) {
    var l = salesWithBalance(customerId);
    if (!LP.permisos || !LP.permisos.puedeCobrar) return l;
    return l.filter(function (v) {
      return LP.permisos.puedeCobrar(v);
    });
  }
  /** Dinero a favor del cliente: pagos (no anulados) que no quedaron aplicados a tickets abiertos. */
  function customerCredit(customerId) {
    var s = 0;
    db.pagos.forEach(function (p) {
      if (p.anulado || p.clienteId !== customerId) return;
      var applied = 0;
      p.aplicaciones.forEach(function (a) {
        var v = sale(a.ventaId);
        if (v && v.estado !== "anulada") applied += a.monto;
      });
      s += p.monto - applied;
    });
    return s;
  }
  function customerBalance(customerId) {
    return (
      salesWithBalance(customerId).reduce(function (s, v) {
        return s + saleBalance(v);
      }, 0) - customerCredit(customerId)
    );
  }
  /** Días desde la venta con saldo más vieja (0 si no debe). */
  function customerAge(customerId) {
    var l = salesWithBalance(customerId);
    return l.length ? U.diasDesde(l[0].fecha) : 0;
  }
  /** Reparte un monto entre los tickets más viejos primero. */
  function distributePayment(customerId, amount) {
    var rest = amount,
      apps = [];
    collectibleSales(customerId).forEach(function (v) {
      if (rest <= 0) return;
      var m = Math.min(rest, saleBalance(v));
      apps.push({ ventaId: v.id, ticket: v.ticket, monto: m });
      rest -= m;
    });
    return { aplicaciones: apps, sobrante: rest };
  }
  /**
   * Registra un pago. datos = { clienteId, monto, metodo, referencia, nota, aplicaciones? , aFavor:bool }
   * Si el monto excede el saldo y no se confirmó aFavor, lanza error.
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
    // signed in to Routero there is no customer credit on the server: only what is applied to tickets is kept
    if (d.monto > applied && routeroMode()) throw new Error(LP.t("alm.sinCredito"));
    if (d.monto > applied && !d.aFavor) throw new Error(LP.t("alm.14"));
    var previousBalance = customerBalance(c.id);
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
      saldoAnterior: previousBalance,
    };
    if (demo) p.demo = true;
    else if (routeroMode()) {
      p.reciboProvisional = true;
      LP.syncEntidad.opAbonos(p);
    }
    db.pagos.push(p);
    change(["pagos", "config"]);
    p.saldoPosterior = customerBalance(c.id);
    return p;
  }
  /**
   * Aplica el dinero a favor del cliente (pagos que quedaron sin ticket o cuyo
   * ticket se anuló) a sus tickets abiertos, del más viejo al más nuevo.
   * Devuelve el total aplicado en centavos.
   */
  function applyCredit(customerId) {
    var total = 0;
    if (routeroMode()) return 0; // el servidor no reasigna cobros: en Routero un cobro solo se corrige anulando la venta
    var list = db.pagos
      .filter(function (p) {
        return !p.anulado && p.clienteId === customerId;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
    list.forEach(function (p) {
      var valid = p.aplicaciones.filter(function (a) {
        var v = sale(a.ventaId);
        return v && v.estado !== "anulada";
      });
      var free =
        p.monto -
        valid.reduce(function (s, a) {
          return s + a.monto;
        }, 0);
      if (free <= 0) return;
      var tickets = salesWithBalance(customerId);
      if (!tickets.length) return;
      var removed = p.aplicaciones.filter(function (a) {
        return valid.indexOf(a) < 0;
      });
      if (removed.length) p.aplicacionesAnuladas = (p.aplicacionesAnuladas || []).concat(removed);
      p.aplicaciones = valid;
      tickets.forEach(function (v) {
        if (free <= 0) return;
        paidCache = null;
        var m = Math.min(free, saleBalance(v));
        if (m <= 0) return;
        var already = p.aplicaciones.filter(function (a) {
          return a.ventaId === v.id;
        })[0];
        if (already) already.monto += m;
        else p.aplicaciones.push({ ventaId: v.id, ticket: v.ticket, monto: m });
        free -= m;
        total += m;
      });
      p.nota = (p.nota ? p.nota + " · " : "") + LP.t("alm.16") + " " + U.fechaCorta(new Date().toISOString());
      paidCache = null;
    });
    if (total) change(["pagos"]);
    return total;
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
     Meta (borrador del POS, último respaldo, etc.)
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

  /** Revisa que un objeto sea un respaldo válido. Devuelve texto de error o "". */
  function validateBackup(o) {
    if (!o || typeof o !== "object" || !o.datos) return LP.t("alm.18");
    var d = o.datos;
    if (!d.config || !Array.isArray(d.clientes) || !Array.isArray(d.productos) || !Array.isArray(d.ventas))
      return LP.t("alm.19");
    return "";
  }
  /** modo "reemplazar": todo como en el archivo. "combinar": agrega lo que no existe (por id). */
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
      // numeración: se queda con el mayor para no repetir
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
     Datos de demostración (marcados demo:true; se pueden borrar)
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
   * Material de prueba genérico y aleatorio (LP.ejemplo, js/00-datos-ejemplo.js): productos y clientes inventados, todos con demo:true.
   * Es solo de este dispositivo: no se encola nada para el servidor. Devuelve { surtido, clientes } o null.
   */
  function seedSample() {
    // Cada carga sale distinta (negocios, productos y precios inventados al azar) y se inclina al tipo de negocio elegido.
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
    var clientes = [];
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
      clientes.push(c);
    });
    return { surtido: assortment, clientes: clientes };
  }

  function loadDemo() {
    if (hasDemo()) return false;
    var generic = !!space.empresaId,
      sample = null;
    // variantes reales con precio (se buscan por nombre para no depender de ids)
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
    if (!generic && assortment.length < 4) generic = true; // sin el catálogo de La Popular: material genérico
    if (generic) {
      sample = seedSample();
      if (!sample) return false;
      assortment = sample.surtido;
    }
    // existencias de ejemplo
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
          fecha: pl.dias < 0 ? U.fechaClave(f) : U.proximoDiaHabil(today),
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
    // tercer pago demo: abono parcial a la venta más vieja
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
    // revertir existencias de los movimientos DEMO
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
      // categorías que trajo el material de prueba (si nadie más las usa)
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
    var del = db.meta.borradorPOS; // un borrador del punto de venta con cosas de prueba ya no tiene a qué apuntar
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
    empresaEspacio: function () {
      return space.empresaId;
    },
    alCambiar: function (fn) {
      listeners.push(fn);
    },
    config: config,
    guardarConfig: saveConfig,
    renombrarCamion: renameTruck,
    asistentePendiente: pendingWizard,
    terminarAsistente: finishWizard,
    cargarCatalogoEjemplo: loadSampleCatalog,
    clientes: customers,
    cliente: customer,
    guardarCliente: saveCustomer,
    guardarClientes: saveCustomers,
    retirarClientes: withdrawCustomers,
    posiblesDuplicados: possibleDuplicates,
    clienteTieneMovimientos: customerHasMovements,
    controlInventario: inventoryControl,
    inventarioCargado: inventoryLoaded,
    estadoStock: stockState,
    borrarCliente: deleteCustomer,
    productos: products,
    producto: product,
    variante: variant,
    guardarProducto: saveProduct,
    guardarProductos: saveProducts,
    retirarProductos: withdrawProducts,
    borrarProducto: deleteProduct,
    productoConVentas: productWithSales,
    varianteConVentas: variantWithSales,
    quitarMovimientosDe: removeMovementsOf,
    descripcion: description,
    precioSugerido: suggestedPrice,
    precioPara: priceFor,
    sinPrecioDeLista: withoutListPrice,
    invalidar: invalidate,
    movimientos: movements,
    recibirMercancia: receiveGoods,
    ajustarExistencia: adjustStock,
    devolucion: refund,
    faltantes: missingOnes,
    calcularVenta: computeSale,
    ventas: sales,
    venta: sale,
    ventaPorTicket: saleByTicket,
    ultimoTicket: lastTicket,
    ultimoRecibo: lastReceipt,
    cajasVenta: saleBoxes,
    registrarVenta: recordSale,
    armarVenta: buildSale,
    anularVenta: voidSale,
    sePuedeEditar: canBeEdited,
    guardarVenta: saveSale,
    zonaSaleEseDia: zoneLeavesThatDay,
    proximoRepartoZona: nextZoneDelivery,
    sugerirCamion: suggestTruck,
    cajasCamion: truckBoxes,
    actualizarEntrega: updateDelivery,
    moverParada: moveStop,
    paradas: stops,
    pagos: payments,
    pago: payment,
    pagadoVenta: salePaid,
    saldoVenta: saleBalance,
    pagosDeVenta: salePayments,
    estadoPago: paymentState,
    ventasConSaldo: salesWithBalance,
    ventasCobrables: collectibleSales,
    revertirAnulacion: revertVoid,
    saldoCliente: customerBalance,
    aFavorCliente: customerCredit,
    antiguedadCliente: customerAge,
    distribuirPago: distributePayment,
    registrarPago: recordPayment,
    puedeAnularPago: canVoidPayment,
    anularPago: voidPayment,
    aplicarAFavor: applyCredit,
    meta: meta,
    guardarMeta: saveMeta,
    exportarTodo: exportAll,
    validarRespaldo: validateBackup,
    importarTodo: importAll,
    hayDemo: hasDemo,
    cargarDemo: loadDemo,
    borrarDemo: deleteDemo,
  };
})();
