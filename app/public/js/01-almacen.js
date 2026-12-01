/* =====================================================================
   01-almacen.js — Capa de datos (LP.datos)

   - Al iniciar carga TODO en memoria (caché). Las lecturas son síncronas.
   - Cada cambio marca la colección como "sucia" y se guarda en segundo
     plano (≈150 ms después) en IndexedDB. Si IndexedDB no sirve se usa
     localStorage; si tampoco, queda en memoria y se avisa en pantalla.
   - Todo el dinero en CENTAVOS enteros.
   - Colecciones: config, clientes, productos, ventas, pagos, movimientos, meta.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.datos = (function () {
  "use strict";
  var U = LP.util;
  var ESQUEMA = 1;
  var COLECCIONES = ["config", "clientes", "productos", "ventas", "pagos", "movimientos", "meta"];
  // Claves extra del mismo almacén: la cola de operaciones del modo Routero (js/04-sync-entidad.js). No van en respaldos.
  var EXTRAS = ["cola"];
  var PREFIJO_LS = "lapopular:";
  // Espacio de almacenamiento. Sin empresa (piloto y modo local) es el de siempre ("lapopular"). Con inicio de sesión de Routero
  // cada empresa tiene el suyo: base IndexedDB "routero-emp-<empresa_id>" y prefijo propio en localStorage. Nunca se mezclan.
  var espacio = { empresaId: null, idb: "lapopular", ls: PREFIJO_LS };
  function fijarEspacio(empresaId, nombre) {
    var id = empresaId ? String(empresaId).replace(/[^A-Za-z0-9_-]/g, "") : "";
    if (empresaId && !id) throw new Error(LP.t("alm.1"));
    espacio = id
      ? { empresaId: id, idb: "routero-emp-" + id, ls: "routero:emp:" + id + ":", nombre: String(nombre || "") }
      : { empresaId: null, idb: "lapopular", ls: PREFIJO_LS };
  }

  var db = { config: null, clientes: [], productos: [], ventas: [], pagos: [], movimientos: [], meta: {}, cola: null };
  var motor = "memoria"; // "indexeddb" | "localstorage" | "memoria"
  var idb = null,
    borrando = false;
  var sync = null;
  var compartidas = COLECCIONES.filter(function (c) {
    return c !== "meta";
  });
  var sucias = {};
  var temporizador = null;
  var estado = "guardado"; // "guardado" | "guardando" | "error"
  var oyentes = [];
  var promesaGuardado = Promise.resolve();
  var cachePagado = null; // ventaId → centavos pagados
  var cacheVariantes = null; // varianteId → { producto, variante }

  /* ------------------------------------------------------------------
     Motor de almacenamiento
     ------------------------------------------------------------------ */

  function abrirIDB() {
    return new Promise(function (ok, mal) {
      try {
        if (!window.indexedDB) return mal(new Error(LP.t("alm.2")));
        var pet = indexedDB.open(espacio.idb, 1);
        pet.onupgradeneeded = function () {
          if (!pet.result.objectStoreNames.contains("kv")) pet.result.createObjectStore("kv");
        };
        pet.onsuccess = function () {
          ok(pet.result);
        };
        pet.onerror = function () {
          mal(pet.error);
        };
        pet.onblocked = function () {
          mal(new Error(LP.t("alm.3")));
        };
        setTimeout(function () {
          mal(new Error(LP.t("alm.4")));
        }, 4000);
      } catch (e) {
        mal(e);
      }
    });
  }

  function leerIDB(clave) {
    return new Promise(function (ok, mal) {
      try {
        var tx = idb.transaction("kv", "readonly");
        var pet = tx.objectStore("kv").get(clave);
        pet.onsuccess = function () {
          ok(pet.result);
        };
        pet.onerror = function () {
          mal(pet.error);
        };
      } catch (e) {
        mal(e);
      }
    });
  }

  function escribirIDB(pares) {
    return new Promise(function (ok, mal) {
      try {
        var tx = idb.transaction("kv", "readwrite");
        var st = tx.objectStore("kv");
        pares.forEach(function (p) {
          st.put(p[1], p[0]);
        });
        tx.oncomplete = function () {
          ok();
        };
        tx.onerror = function () {
          mal(tx.error);
        };
        tx.onabort = function () {
          mal(tx.error || new Error(LP.t("alm.5")));
        };
      } catch (e) {
        mal(e);
      }
    });
  }

  function lsDisponible() {
    try {
      localStorage.setItem(espacio.ls + "prueba", "1");
      localStorage.removeItem(espacio.ls + "prueba");
      return true;
    } catch (e) {
      return false;
    }
  }
  function leerLS(clave) {
    try {
      var t = localStorage.getItem(espacio.ls + clave);
      return t ? JSON.parse(t) : undefined;
    } catch (e) {
      return undefined;
    }
  }

  /** Inicia el almacén: abre el motor, carga o siembra los datos, migra. */
  function iniciar(opc) {
    borrando = false;
    opc = opc || {};
    var cierre = Promise.resolve();
    if (idb) {
      // ya había un espacio abierto (otra empresa): se guarda y se cierra antes de abrir el nuevo
      cierre = guardarAhora().then(function () {
        try {
          idb.close();
        } catch (e) {
          /* nada */
        }
        idb = null;
      });
    }
    return cierre
      .then(function () {
        clearTimeout(temporizador);
        fijarEspacio(opc.empresaId, opc.nombre);
        db = {
          config: null,
          clientes: [],
          productos: [],
          ventas: [],
          pagos: [],
          movimientos: [],
          meta: {},
          cola: null,
        };
        sucias = {};
        sync = null;
        sinRango = false;
        promesaGuardado = Promise.resolve();
        return abrirIDB();
      })
      .then(function (base) {
        idb = base;
        motor = "indexeddb";
        return Promise.all(
          COLECCIONES.concat(EXTRAS).map(function (c) {
            return leerIDB(c);
          })
        );
      })
      .catch(function () {
        idb = null;
        motor = lsDisponible() ? "localstorage" : "memoria";
        return COLECCIONES.map(function (c) {
          return motor === "localstorage" ? leerLS(c) : undefined;
        });
      })
      .then(function (valores) {
        // Si IndexedDB está vacía pero hay datos de una vez que se usó localStorage, se recuperan.
        if (motor === "indexeddb" && !valores[0] && lsDisponible() && leerLS("config")) {
          valores = COLECCIONES.map(function (c) {
            return leerLS(c);
          });
          COLECCIONES.forEach(function (c) {
            sucias[c] = true;
          });
        }
        if (!valores[0]) {
          if (espacio.empresaId) sembrarEmpresa(espacio.nombre);
          else if (window.LP_SIN_ASISTENTE || (LP.sync && LP.sync.activo && !window.LP_ASISTENTE)) sembrar();
          else sembrarNueva();
        } else {
          COLECCIONES.forEach(function (c, i) {
            if (valores[i] !== undefined) db[c] = valores[i];
          });
        }
        db.cola = normalizarCola(valores[COLECCIONES.length]);
        sync = (LP.sync && LP.sync.activo && db.meta.sync) || null;
        completarConfig();
        migrar();
        if (!sync && !espacio.empresaId) fusionarSemilla(); // la semilla de La Popular solo existe en el piloto y en modo local
        invalidar();
        try {
          if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
        } catch (e) {
          /* nada */
        }
        if (Object.keys(sucias).length) programarGuardado();
        return motor;
      });
  }

  /** Antes de elegir empresa (modo Routero): nada guardado, nada de nadie. Configuración neutra solo en memoria. */
  function iniciarSinEmpresa() {
    fijarEspacio(null);
    db = {
      config: configNeutra(""),
      clientes: [],
      productos: [],
      ventas: [],
      pagos: [],
      movimientos: [],
      meta: {},
      cola: null,
    };
    db.cola = normalizarCola(null);
    idb = null;
    motor = "memoria";
    sucias = {};
    sync = null;
    espacio = { empresaId: null, idb: "", ls: "routero:sin-empresa:" };
    completarConfig();
    invalidar();
    return Promise.resolve(motor);
  }

  /** Configuración neutra de una empresa de Routero: nada de La Popular (camiones, zonas, pedido mínimo, impuestos, avisos). */
  function configNeutra(nombre) {
    var imp = ((LP.semilla || {}).config || {}).impresion;
    var n = String(nombre || "");
    return {
      esquema: ESQUEMA,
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
        nombreCorto: nombreCortoDe(n) || "Mi empresa",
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
  function sembrarEmpresa(nombre) {
    db.config = configNeutra(nombre);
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
    db.meta = { esquema: ESQUEMA, creado: new Date().toISOString(), empresaId: espacio.empresaId, nueva: true };
    COLECCIONES.forEach(function (c) {
      sucias[c] = true;
    });
  }

  /** Datos de fábrica (primera vez o "Borrar todo"). */
  function sembrar() {
    var s = LP.semilla || {};
    db.config = U.clonar(s.config || {});
    db.clientes = U.clonar(s.clientes || []);
    db.productos = U.clonar(s.productos || []);
    db.ventas = [];
    db.pagos = [];
    db.movimientos = [];
    db.meta = { esquema: ESQUEMA, creado: new Date().toISOString() };
    db.meta.firmaSemilla = firmaSemilla();
    db.meta.idsSemilla = idsDeSemilla();
    COLECCIONES.forEach(function (c) {
      sucias[c] = true;
    });
  }

  /* ------------------------------------------------------------------
     Fusión con una semilla nueva
     Cuando se publica una versión nueva de js/00-datos-semilla.js (más
     productos, sabores…), quien ya tiene datos guardados recibe SOLO lo
     nuevo: productos/variantes/clientes cuyo id nunca había visto. Lo que
     la persona editó (precios, existencias, variantes quitadas) no se toca.
     ------------------------------------------------------------------ */
  function idsDeSemilla() {
    var s = LP.semilla || {},
      ids = {};
    (s.productos || []).forEach(function (p) {
      ids[p.id] = 1;
      p.variantes.forEach(function (v) {
        ids[v.id] = 1;
      });
    });
    (s.clientes || []).forEach(function (c) {
      ids[c.id] = 1;
    });
    return Object.keys(ids);
  }
  /** Huella corta de la semilla (cambia si cambian los ids). */
  function firmaSemilla() {
    var ids = idsDeSemilla(),
      h = 0,
      t = ids.join("|") + "#" + fotosDeSemilla().join("|"); // si cambian las fotos de la semilla, se vuelve a fusionar
    for (var i = 0; i < t.length; i++) {
      h = ((h << 5) - h + t.charCodeAt(i)) | 0;
    }
    return ids.length + ":" + (h >>> 0).toString(36);
  }
  /** "id=ruta" de cada foto de la semilla (producto o presentación). */
  function fotosDeSemilla() {
    var r = [];
    ((LP.semilla || {}).productos || []).forEach(function (p) {
      if (p.foto) r.push(p.id + "=" + p.foto);
      (p.variantes || []).forEach(function (v) {
        if (v.foto) r.push(v.id + "=" + v.foto);
      });
    });
    return r;
  }
  /** Completa la foto de la semilla SOLO si el producto/presentación no tiene foto propia ni la quitó a propósito. */
  function completarFoto(actual, deSemilla) {
    if (!deSemilla.foto || actual.foto || actual.fotoQuitada) return false;
    if (actual.fotoUrl) return false;
    actual.foto = deSemilla.foto;
    return true;
  }
  /** Devuelve el resumen { productos, variantes, clientes, fotos } agregados. */
  function fusionarSemilla() {
    var s = LP.semilla || {};
    var firma = firmaSemilla();
    var res = { productos: 0, variantes: 0, clientes: 0, fotos: 0 };
    if (db.meta.firmaSemilla === firma) return res;
    var vistos = {};
    // Si no hay registro de ids vistos (datos de antes de esta función) se toman los que ya existen.
    if (db.meta.idsSemilla)
      db.meta.idsSemilla.forEach(function (id) {
        vistos[id] = 1;
      });
    var existentes = {};
    db.productos.forEach(function (p) {
      existentes[p.id] = p;
      p.variantes.forEach(function (v) {
        vistos[v.id] = vistos[v.id] || 0;
        existentes[v.id] = v;
      });
    });
    db.clientes.forEach(function (c) {
      existentes[c.id] = c;
    });
    (s.productos || []).forEach(function (sp) {
      if (vistos[sp.id] && !existentes[sp.id]) return; // la persona lo borró: no se revive
      var p = existentes[sp.id];
      if (!p) {
        var nuevo = U.clonar(sp);
        nuevo.variantes = nuevo.variantes.filter(function (v) {
          return !vistos[v.id] || existentes[v.id];
        });
        db.productos.push(nuevo);
        res.productos++;
        res.variantes += nuevo.variantes.length;
        return;
      }
      if (completarFoto(p, sp)) res.fotos++;
      sp.variantes.forEach(function (sv) {
        if (existentes[sv.id]) {
          if (completarFoto(existentes[sv.id], sv)) res.fotos++;
          return;
        }
        if (vistos[sv.id]) return;
        p.variantes.push(U.clonar(sv));
        res.variantes++;
      });
    });
    (s.clientes || []).forEach(function (sc) {
      if (existentes[sc.id] || vistos[sc.id]) return;
      db.clientes.push(U.clonar(sc));
      res.clientes++;
    });
    ((s.config && s.config.categorias) || []).forEach(function (c) {
      if (db.config.categorias.indexOf(c) < 0) db.config.categorias.push(c);
    });
    var todos = {};
    (db.meta.idsSemilla || []).concat(idsDeSemilla()).forEach(function (id) {
      todos[id] = 1;
    });
    db.meta.idsSemilla = Object.keys(todos);
    db.meta.firmaSemilla = firma;
    db.meta.ultimaFusion = {
      fecha: new Date().toISOString(),
      productos: res.productos,
      variantes: res.variantes,
      clientes: res.clientes,
      fotos: res.fotos,
    };
    sucias.meta = true;
    if (res.productos || res.variantes || res.fotos) sucias.productos = true;
    if (res.clientes) sucias.clientes = true;
    sucias.config = true;
    return res;
  }

  /** Rellena campos de configuración que falten (por versiones viejas). */
  function completarConfig() {
    var neutro = !!espacio.empresaId || espacio.ls === "routero:sin-empresa:";
    var def = neutro ? configNeutra("") : (LP.semilla && LP.semilla.config) || {};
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
    completarMarca(c, neutro);
  }

  /** "Mi Empresa Distribuidora" → "Mi Empresa" (nombre corto para la barra). */
  function nombreCortoDe(nombre) {
    var n = String(nombre || "")
      .replace(/\s+(distribuidora|distribuidor|distribuciones|distributors?|inc\.?|llc|corp\.?)\s*$/i, "")
      .trim();
    return n || String(nombre || "");
  }
  /**
   * config.marca = { nombre, nombreCorto, eslogan, logo, colorPrincipal, colorAcento, telefono, email, sitioWeb, ciudad, estado, logoEnRecibo }
   * Lo que falte se toma de config.empresa y, si la hay, de la marca del paquete de datos de la empresa (semilla),
   * para que las instalaciones que ya existen se vean exactamente igual.
   */
  function completarMarca(c, neutro) {
    var e = c.empresa || {},
      m = (c.marca = c.marca && typeof c.marca === "object" ? c.marca : {});
    function d(k, v) {
      if (m[k] === undefined || m[k] === null) m[k] = v;
    }
    d("nombre", e.nombre || "Mi empresa");
    d("nombreCorto", nombreCortoDe(m.nombre));
    d("eslogan", "");
    d("logo", "");
    d("colorPrincipal", "#12263F");
    d("colorAcento", "#F0761E");
    d("telefono", e.telefono || "");
    d("email", e.email || "");
    d("sitioWeb", "");
    d("ciudad", "");
    d("estado", "");
    d("logoEnRecibo", false);
  }

  /** Instalación nueva y vacía (la de una empresa que aún no ha elegido nada): se llena con el asistente. */
  function sembrarNueva() {
    var s = LP.semilla || {};
    sembrar();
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
  function cargarCatalogoEjemplo() {
    if (espacio.empresaId) return 0; // el catálogo de La Popular no se ofrece a otras empresas: use "Cargar material de prueba"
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
    cambiar(["productos", "config"]);
    return n;
  }
  /** ¿Falta terminar el asistente de primera vez? */
  function asistentePendiente() {
    return !sync && !!db.meta.asistentePendiente;
  }
  function terminarAsistente() {
    delete db.meta.asistentePendiente;
    delete db.meta.asistentePaso;
    cambiar(["meta"]);
  }

  /** Migraciones de esquema. Agrega aquí un paso por cada versión nueva. */
  function migrar() {
    var v = db.meta.esquema || 1;
    // ejemplo para el futuro: if (v < 2) { ...; v = 2; }
    if (v !== ESQUEMA) {
      db.meta.esquema = ESQUEMA;
      sucias.meta = true;
    }
  }

  /** Marca colecciones como cambiadas y programa el guardado. */
  function cambiar(colecciones) {
    colecciones.forEach(function (c) {
      sucias[c] = true;
    });
    invalidar();
    if (
      sync &&
      colecciones.some(function (c) {
        return c !== "meta";
      })
    ) {
      LP.sync.encolar(copiaSync());
      guardarSync().then(LP.sync.sincronizar);
    } else if (
      modoRoutero() &&
      colecciones.some(function (c) {
        return c !== "meta";
      })
    ) {
      // Modo Routero: la mutación y sus operaciones (sucias.cola, ya marcada por encolarOp) se escriben en UNA transacción
      guardarAhora().then(LP.syncEntidad.sincronizar);
    } else programarGuardado();
    avisar();
  }

  /* ------------------------------------------------------------------
     Modo Routero (sincronización por entidad, js/04-sync-entidad.js)
     Solo cuando hay inicio de sesión de Routero y empresa elegida. El piloto (sync) nunca entra aquí.
     ------------------------------------------------------------------ */
  function modoRoutero() {
    return !sync && !!(LP.syncEntidad && LP.syncEntidad.activo());
  }
  function normalizarCola(c) {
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
  /** Id de un registro nuevo: UUID en modo Routero (el servidor exige UUID); en el piloto y sin sesión, el de siempre. */
  function nuevoId(prefijo) {
    return modoRoutero() && window.crypto && crypto.randomUUID ? crypto.randomUUID() : U.id(prefijo);
  }
  /** Agrega una operación a la cola. Se guarda junto con la mutación local (misma transacción de guardarAhora). */
  function encolarOp(op) {
    db.cola.ops.push(op);
    sucias.cola = true;
    return op;
  }
  /** Marca la cola como cambiada (estados, mapas, cursores). */
  function colaCambio() {
    sucias.cola = true;
  }
  /** Guarda cambios que vienen del servidor (filas aplicadas + cursor) en una sola transacción, sin encolar nada. */
  function remotoAplicado(colecciones) {
    (colecciones || []).forEach(function (c) {
      sucias[c] = true;
    });
    sucias.cola = true;
    invalidar();
    var p = guardarAhora();
    avisar();
    return p;
  }

  /** Guarda un lote de cambios locales con sus operaciones (importaciones grandes) en UNA transacción, sin lanzar la sincronización. */
  function guardarLote(colecciones) {
    (colecciones || []).forEach(function (c) {
      sucias[c] = true;
    });
    sucias.cola = true;
    invalidar();
    var p = guardarAhora();
    avisar();
    return p;
  }

  function copiaSync() {
    var copia = U.clonar(exportarTodo().datos);
    delete copia.config.impresion;
    delete copia.config.vendedorActual;
    return copia;
  }

  function aplicarSync(datos) {
    var local = db.config;
    compartidas.forEach(function (c) {
      db[c] = U.clonar(datos[c]);
      sucias[c] = true;
    });
    db.config.impresion = local.impresion;
    db.config.vendedorActual = local.vendedorActual;
    completarConfig();
    invalidar();
  }

  function vincularSync(estado, datos) {
    sync = db.meta.sync = estado;
    if (datos) aplicarSync(datos);
  }

  function guardarSync() {
    sucias.meta = true;
    return guardarAhora();
  }

  function programarGuardado() {
    if (borrando) return;
    ponerEstado("guardando");
    clearTimeout(temporizador);
    temporizador = setTimeout(guardarAhora, 150);
  }

  /** Escribe ya lo pendiente. Devuelve una promesa. */
  function guardarAhora() {
    if (borrando) return Promise.resolve();
    clearTimeout(temporizador);
    var nombres = Object.keys(sucias);
    if (!nombres.length) return promesaGuardado;
    sucias = {};
    var instantanea = !!(sync || modoRoutero()); // con cola de operaciones se guarda una copia exacta del momento
    var pares = nombres.map(function (c) {
      return [c, instantanea ? U.clonar(db[c]) : db[c]];
    });
    promesaGuardado = promesaGuardado
      .then(function () {
        if (motor === "indexeddb") {
          return escribirIDB(pares).catch(function () {
            if (instantanea) throw new Error(LP.t("alm.g"));
            motor = lsDisponible() ? "localstorage" : "memoria";
            COLECCIONES.forEach(function (c) {
              sucias[c] = true;
            });
            setTimeout(guardarAhora, 0);
            throw new Error(LP.t("alm.h"));
          });
        }
        if (motor === "localstorage") {
          try {
            pares.forEach(function (p) {
              localStorage.setItem(espacio.ls + p[0], JSON.stringify(p[1]));
            });
          } catch (e) {
            motor = "memoria";
            throw e;
          }
        }
        if (motor === "memoria") throw new Error(LP.t("alm.i"));
      })
      .then(function () {
        ponerEstado("guardado");
      })
      .catch(function () {
        nombres.forEach(function (c) {
          sucias[c] = true;
        });
        ponerEstado("error");
      });
    return promesaGuardado;
  }

  function ponerEstado(e) {
    if (motor === "memoria") e = "error";
    if (estado === e) return;
    estado = e;
    oyentes.forEach(function (fn) {
      try {
        fn("estado", e);
      } catch (er) {
        /* nada */
      }
    });
  }
  function avisar() {
    oyentes.forEach(function (fn) {
      try {
        fn("datos");
      } catch (er) {
        if (window.console) console.warn(er);
      }
    });
  }

  // Antes de cerrar o esconder la app se guarda lo pendiente.
  if (typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", function () {
      guardarAhora();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") guardarAhora();
    });
  }

  function invalidar() {
    cachePagado = null;
    cacheVariantes = null;
    cacheCargadas = null;
  }

  /* ------------------------------------------------------------------
     Configuración
     ------------------------------------------------------------------ */
  function config() {
    return db.config;
  }
  function guardarConfig(c) {
    if (modoRoutero()) LP.syncEntidad.opConfig(c);
    c.diasReparto = U.setDiasReparto(c.diasReparto);
    db.config = c;
    cambiar(["config"]);
  }
  /** Pasa un camión de antes ("CAM-1") a un id nuevo (UUID de Routero) y cambia también las entregas que lo usan. */
  function renombrarCamion(viejo, nuevo) {
    var lista = db.config.camiones || [],
      cam = lista.filter(function (x) {
        return x.id === viejo;
      })[0];
    if (
      !cam ||
      lista.some(function (x) {
        return x.id === nuevo;
      })
    )
      return false;
    cam.id = nuevo;
    db.ventas.forEach(function (v) {
      if (v.entrega && v.entrega.camionId === viejo) v.entrega.camionId = nuevo;
    });
    if (modoRoutero()) LP.syncEntidad.opConfig(db.config);
    cambiar(["config", "ventas"]);
    return true;
  }

  /* ------------------------------------------------------------------
     Clientes
     ------------------------------------------------------------------ */
  function clientes() {
    return db.clientes;
  }
  function cliente(id) {
    for (var i = 0; i < db.clientes.length; i++) if (db.clientes[i].id === id) return db.clientes[i];
    return null;
  }
  /** Aplica el guardado de un cliente (registro local + operación de sincronización) SIN marcar cambios: devuelve las colecciones tocadas.
      guardarCliente lo usa con un solo registro; guardarClientes (importación) con un lote y un único cambiar. */
  function aplicarCliente(c) {
    var ahora = new Date().toISOString();
    c.actualizado = ahora;
    var enviar = modoRoutero() && !c.demo; // el material de prueba es solo de este dispositivo: nunca se encola
    if (!c.id) {
      if (modoRoutero()) {
        c.id = nuevoId("CL-"); // Routero: UUID, sin contador local
        c.creado = ahora;
        if (!c.preciosEspeciales) c.preciosEspeciales = {};
        LP.syncEntidad.opCliente(c, true);
        db.clientes.push(c);
        return ["clientes"];
      }
      var n = db.config.numeracion.proximoCliente;
      while (cliente("CL-" + n)) n++;
      c.id = "CL-" + n;
      db.config.numeracion.proximoCliente = n + 1;
      c.creado = ahora;
      if (!c.preciosEspeciales) c.preciosEspeciales = {};
      db.clientes.push(c);
      return ["clientes", "config"];
    }
    if (enviar) LP.syncEntidad.opCliente(c, false);
    var i = db.clientes.findIndex(function (x) {
      return x.id === c.id;
    });
    if (i >= 0) db.clientes[i] = c;
    else db.clientes.push(c);
    return ["clientes"];
  }
  function guardarCliente(c) {
    cambiar(aplicarCliente(c));
    return c;
  }
  /** Guarda varios clientes (importación por lotes): una sola llamada a cambiar → UN guardado y UN envío al servidor por lote, no uno por fila.
      Devuelve una promesa que se cumple cuando el lote quedó escrito en el dispositivo. */
  function guardarClientes(lista, opc) {
    var cols = {};
    opc = opc || {};
    lista.forEach(function (c) {
      aplicarCliente(c).forEach(function (k) {
        cols[k] = true;
      });
    });
    if (opc.antes) opc.antes(); // con los ids ya asignados y antes de escribir: lo que se anote en meta viaja en la MISMA escritura
    (opc.extra || []).forEach(function (k) {
      cols[k] = true;
    });
    if (Object.keys(cols).length) cambiar(Object.keys(cols));
    return guardarAhora();
  }
  /** Quita varios clientes de una vez (deshacer una importación). Un cliente con ventas o cobros no se borra: se deja Inactivo.
      En Routero la baja viaja por la cola (opClienteBaja). Devuelve { borrados, desactivados }. */
  function retirarClientes(ids) {
    var res = { borrados: 0, desactivados: 0 },
      quitar = {},
      mov = {};
    db.ventas.forEach(function (v) {
      mov[v.clienteId] = true;
    });
    db.pagos.forEach(function (p) {
      mov[p.clienteId] = true;
    });
    ids.forEach(function (id) {
      var c = cliente(id);
      if (!c || id === "CL-0000") return;
      if (mov[id]) {
        c.estadoCliente = "Inactivo";
        aplicarCliente(c);
        res.desactivados++;
      } else {
        if (modoRoutero() && !c.demo) LP.syncEntidad.opClienteBaja(c);
        quitar[id] = true;
        res.borrados++;
      }
    });
    if (res.borrados)
      db.clientes = db.clientes.filter(function (c) {
        return !quitar[c.id];
      });
    if (res.borrados || res.desactivados) cambiar(["clientes"]);
    return res;
  }
  /** Posibles duplicados por nombre+dirección o por teléfono. */
  function posiblesDuplicados(c) {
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
  function clienteTieneMovimientos(id) {
    return (
      db.ventas.some(function (v) {
        return v.clienteId === id;
      }) ||
      db.pagos.some(function (p) {
        return p.clienteId === id;
      })
    );
  }
  function borrarCliente(id) {
    if (id === "CL-0000" || clienteTieneMovimientos(id)) return false;
    if (modoRoutero() && !(cliente(id) || {}).demo) LP.syncEntidad.opClienteBaja(cliente(id));
    db.clientes = db.clientes.filter(function (c) {
      return c.id !== id;
    });
    cambiar(["clientes"]);
    return true;
  }

  /* ------------------------------------------------------------------
     Productos y variantes
     ------------------------------------------------------------------ */
  function productos() {
    return db.productos;
  }
  function producto(id) {
    for (var i = 0; i < db.productos.length; i++) if (db.productos[i].id === id) return db.productos[i];
    return null;
  }
  /** varianteId → { producto, variante } (con índice en caché). */
  function variante(vid) {
    if (!cacheVariantes) {
      cacheVariantes = {};
      db.productos.forEach(function (p) {
        p.variantes.forEach(function (v) {
          cacheVariantes[v.id] = { producto: p, variante: v };
        });
      });
    }
    return cacheVariantes[vid] || null;
  }
  /** Aplica el guardado de un producto SIN marcar cambios; devuelve true si trajo una categoría nueva (hay que guardar también config). */
  function aplicarProducto(p) {
    if (!p.id) p.id = nuevoId("P-");
    p.editado = new Date().toISOString();
    p.variantes.forEach(function (v) {
      if (!v.id) v.id = nuevoId("V-");
    });
    if (modoRoutero() && !p.demo) LP.syncEntidad.opProducto(p);
    var i = db.productos.findIndex(function (x) {
      return x.id === p.id;
    });
    if (i >= 0) db.productos[i] = p;
    else db.productos.push(p);
    var categoriaNueva = db.config.categorias.indexOf(p.categoria) < 0;
    if (categoriaNueva) db.config.categorias.push(p.categoria);
    return categoriaNueva;
  }
  function guardarProducto(p) {
    var categoriaNueva = aplicarProducto(p);
    cambiar(categoriaNueva ? ["config", "productos"] : ["productos"]); // una sola escritura: producto, categoría y operación juntos
    return p;
  }
  /** Guarda varios productos (importación por lotes) con UN cambiar. Devuelve una promesa (ver guardarClientes). */
  function guardarProductos(lista, opc) {
    var cols = { productos: true };
    opc = opc || {};
    lista.forEach(function (p) {
      if (aplicarProducto(p)) cols.config = true;
    });
    if (opc.antes) opc.antes();
    (opc.extra || []).forEach(function (k) {
      cols[k] = true;
    });
    cambiar(Object.keys(cols));
    return guardarAhora();
  }
  /** Quita productos creados por error (deshacer una importación): se desactivan (producto y presentaciones, por la cola en Routero)
      y, si ninguna presentación tiene ventas ni inventario, se borran del dispositivo. Devuelve { borrados, desactivados }. */
  function retirarProductos(ids) {
    var res = { borrados: 0, desactivados: 0 },
      quitar = {};
    ids.forEach(function (id) {
      var p = producto(id);
      if (!p) return;
      var usado = p.variantes.some(function (v) {
        return varianteUsada(v.id);
      });
      p.activo = false;
      p.variantes.forEach(function (v) {
        v.activo = false;
      });
      p.editado = new Date().toISOString();
      if (modoRoutero() && !p.demo) LP.syncEntidad.opProducto(p);
      if (usado) res.desactivados++;
      else {
        quitar[id] = true;
        res.borrados++;
      }
    });
    if (res.borrados)
      db.productos = db.productos.filter(function (p) {
        return !quitar[p.id];
      });
    if (res.borrados || res.desactivados) cambiar(["productos"]);
    return res;
  }
  /** "Coca-Cola Latas 12 oz Cherry 24 ct" — descripción completa de una variante. */
  function descripcion(p, v) {
    var partes = [p.nombre];
    if (v.tamano) partes.push(v.tamano);
    if (v.sabor) partes.push(v.sabor);
    if (v.unidades && !/\bct\b/.test(v.tamano + " " + p.nombre)) partes.push(v.unidades + " ct");
    return partes.join(" ");
  }
  function varianteUsada(vid) {
    return (
      db.ventas.some(function (x) {
        return x.lineas.some(function (l) {
          return l.varianteId === vid;
        });
      }) ||
      db.movimientos.some(function (m) {
        return m.varianteId === vid;
      })
    );
  }
  /** Precio sugerido = costo + margen por caja. */
  function precioSugerido(costo) {
    if (costo === null || costo === undefined || costo === "") return null;
    return costo + (db.config.margenPorCaja || 0);
  }
  /** Precio para un cliente: el especial si lo tiene, si no el de lista. */
  function precioPara(clienteId, vid) {
    var c = cliente(clienteId),
      x = variante(vid);
    if (!x) return { precio: 0, especial: false };
    // Precio acordado por la empresa: se aplica aunque no se permita editar el precio manualmente.
    var especial = c && c.preciosEspeciales && c.preciosEspeciales[vid];
    if (Number.isInteger(especial) && especial > 0 && especial <= 10000000000)
      return { precio: especial, especial: true };
    return { precio: x.variante.precio, especial: false };
  }
  /** Ni precio de lista ni precio especial de este cliente: quien no puede cambiar precios escribe el precio y el servidor lo marca "sin_lista". */
  function sinPrecioDeLista(clienteId, vid) {
    var x = variante(vid);
    return !!x && !!x.variante.sinPrecio && !precioPara(clienteId, vid).especial;
  }

  /* ------------------------------------------------------------------
     Inventario (movimientos)
     ------------------------------------------------------------------ */
  function movimientos() {
    return db.movimientos;
  }
  /** Registra un movimiento y actualiza la existencia. cajas: + entra, − sale. */
  function moverInventario(vid, tipo, cajas, nota, ref, extra) {
    var x = variante(vid);
    if (!x) return null;
    var m = {
      id: nuevoId("M-"),
      fecha: new Date().toISOString(),
      productoId: x.producto.id,
      varianteId: vid,
      tipo: tipo,
      cajas: cajas,
      nota: nota || "",
      ref: ref || "",
    };
    if (extra)
      Object.keys(extra).forEach(function (k) {
        m[k] = extra[k];
      });
    if (x.producto.demo && !m.demo) m.demo = true; // inventario de un producto de prueba: también es de prueba
    x.variante.existencias = (x.variante.existencias || 0) + cajas;
    db.movimientos.push(m);
    return m;
  }
  /** Entrada de mercancía: lineas = [{varianteId, cajas, costo?}] */
  function recibirMercancia(lineas, nota) {
    var movs = [],
      productosConCosto = [];
    lineas.forEach(function (l) {
      if (!l.cajas) return;
      var m = moverInventario(l.varianteId, "entrada", l.cajas, nota);
      if (m && !m.demo) movs.push(m);
      if (l.costo !== null && l.costo !== undefined) {
        variante(l.varianteId).variante.costo = l.costo;
        if (!variante(l.varianteId).producto.demo && productosConCosto.indexOf(variante(l.varianteId).producto) < 0)
          productosConCosto.push(variante(l.varianteId).producto);
      }
    });
    if (modoRoutero()) {
      if (movs.length) LP.syncEntidad.opInventario("entrada", movs, nota); // el costo nuevo de una presentación sale como cambio de variante
      productosConCosto.forEach(function (p) {
        LP.syncEntidad.opProducto(p);
      });
    }
    cambiar(["productos", "movimientos"]);
  }
  /** Conteo físico: fija la existencia y guarda la diferencia. */
  function ajustarExistencia(vid, conteo, nota) {
    var x = variante(vid);
    if (!x) return null;
    var dif = conteo - (x.variante.existencias || 0);
    var m = moverInventario(vid, "ajuste", dif, (nota ? nota + " · " : "") + LP.t("alm.j") + " " + conteo);
    if (modoRoutero() && !m.demo) {
      var conteos = {};
      conteos[m.id] = conteo;
      LP.syncEntidad.opInventario("ajuste", [m], nota, conteos);
    }
    cambiar(["productos", "movimientos"]);
    return m;
  }
  function devolucion(vid, cajas, nota, ref) {
    var m = moverInventario(vid, "devolucion", cajas, nota, ref);
    if (m && modoRoutero() && !m.demo) LP.syncEntidad.opInventario("devolucion", [m], nota);
    cambiar(["productos", "movimientos"]);
    return m;
  }
  /** ¿Se controla el inventario? (Configuración › Inventario; encendido por defecto) */
  function controlInventario() {
    return db.config.controlarInventario !== false;
  }

  /**
   * ¿Ya se cargó inventario de esta variante? (al menos una entrada, ajuste o
   * devolución). Mientras no, no se muestra "Agotado": se muestra neutro.
   */
  var cacheCargadas = null;
  function inventarioCargado(vid) {
    if (!cacheCargadas) {
      cacheCargadas = {};
      // "saldo" = stock carried over from older history the compact first sync did not download (04-sync-entidad.js); cargado = it included a load
      db.movimientos.forEach(function (m) {
        if (m.tipo === "entrada" || m.tipo === "ajuste" || m.tipo === "devolucion" || (m.tipo === "saldo" && m.cargado))
          cacheCargadas[m.varianteId] = true;
      });
    }
    return !!cacheCargadas[vid];
  }
  /**
   * Estado de existencias de una variante:
   * "apagado" (no se controla) · "sincargar" (nunca se cargó) · "negativo" · "agotado" · "bajo" · "ok"
   */
  function estadoStock(v) {
    if (!controlInventario()) return "apagado";
    if (!inventarioCargado(v.id)) return "sincargar";
    var e = v.existencias || 0;
    if (e < 0) return "negativo";
    if (e === 0) return "agotado";
    if (v.minimo > 0 && e < v.minimo) return "bajo";
    return "ok";
  }
  /** Variantes activas (con inventario cargado) bajo el mínimo, agotadas o negativas: lista de faltantes. */
  function faltantes() {
    var r = [];
    if (!controlInventario()) return r;
    db.productos.forEach(function (p) {
      if (p.activo === false) return;
      p.variantes.forEach(function (v) {
        if (v.activo === false) return;
        var st = estadoStock(v);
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
  function calcularVenta(venta, cfg) {
    cfg = cfg || db.config;
    var imp = LP.pers && !LP.pers.modulo("impuestos") ? {} : cfg.impuestos || {}; // módulo Impuestos apagado (Personalizar): no se cobra ni IVA ni impuesto a bebidas
    var subtotal = 0,
      soda = 0,
      cajas = 0;
    (venta.lineas || []).forEach(function (l) {
      var n = Math.round(l.cajas || 0);
      subtotal += n * Math.round(l.precio || 0);
      cajas += n;
      if (imp.sodaActivo && l.aplicaSodaTax && l.oz && l.unidades) {
        soda += Math.round(l.oz * l.unidades * n * (imp.sodaCentavosOz || 0));
      }
    });
    var otros = Math.round(venta.otrosCargos || 0);
    var descuento;
    if (venta.descuentoModo === "%") {
      descuento = Math.round((subtotal * (Number(venta.descuentoValor) || 0)) / 100);
    } else {
      descuento = Math.round(venta.descuentoModo === "$" ? venta.descuentoValor || 0 : venta.descuento || 0);
    }
    var base = subtotal + otros - descuento;
    var iva = imp.ivaActivo ? Math.round((base * (Number(imp.ivaPct) || 0)) / 100) : 0;
    return {
      subtotal: subtotal,
      otrosCargos: otros,
      descuento: descuento,
      iva: iva,
      sodaTax: soda,
      total: base + iva + soda,
      cajas: cajas,
    };
  }

  /* ------------------------------------------------------------------
     Ventas
     ------------------------------------------------------------------ */
  function ventas() {
    return db.ventas;
  }
  function venta(id) {
    for (var i = 0; i < db.ventas.length; i++) if (db.ventas[i].id === id) return db.ventas[i];
    return null;
  }
  function ventaPorTicket(t) {
    t = Number(t);
    for (var i = 0; i < db.ventas.length; i++) if (db.ventas[i].ticket === t) return db.ventas[i];
    return null;
  }
  /** Mayor número de ticket usado (sin contar DEMO). */
  function ultimoTicket() {
    var m = 0;
    db.ventas.forEach(function (v) {
      if (v.ticket && !v.demo && v.ticket > m) m = v.ticket;
    });
    return m;
  }
  function ultimoRecibo() {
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
  function tomarTicket() {
    var r = tomarDeRango("ticket");
    if (r) return r;
    var n = Math.max(db.config.numeracion.proximoTicket, ultimoTicket() + 1);
    db.config.numeracion.proximoTicket = n + 1;
    return n;
  }
  function tomarRecibo() {
    var n = tomarDeRango("recibo");
    if (!n) {
      n = Math.max(db.config.numeracion.proximoRecibo, ultimoRecibo() + 1);
      db.config.numeracion.proximoRecibo = n + 1;
    }
    return "REC-" + U.ceros(n, 5);
  }

  /* Numeración compartida (solo con sincronización): cada iPad usa bloques de números
     reservados en el servidor y guardados en meta (no se comparten con otros iPads). */
  function rangos() {
    db.meta.rangos = db.meta.rangos || { ticket: [], recibo: [] };
    return db.meta.rangos;
  }
  function usaRangos() {
    return !!sync;
  }
  function quedanEnRango(tipo) {
    return rangos()[tipo].reduce(function (s, r) {
      return s + (r.hasta - r.siguiente + 1);
    }, 0);
  }
  function verProximo(tipo) {
    var lista = usaRangos() ? rangos()[tipo] : [];
    if (lista.length) return lista[0].siguiente;
    return null;
  }
  function tomarDeRango(tipo) {
    if (!usaRangos()) return null;
    var lista = rangos()[tipo];
    while (lista.length && lista[0].siguiente > lista[0].hasta) lista.shift();
    if (!lista.length) {
      sinRango = true;
      return null; // sin números reservados (p. ej. sin conexión desde el inicio): número local provisional
    }
    var n = lista[0].siguiente++;
    if (lista[0].siguiente > lista[0].hasta) lista.shift();
    sucias.meta = true;
    return n;
  }
  function agregarRango(tipo, r) {
    if (!r || !(r.desde > 0) || !(r.hasta >= r.desde)) throw new Error(LP.t("alm.k"));
    rangos()[tipo].push({ desde: r.desde, hasta: r.hasta, siguiente: r.desde });
    sucias.meta = true;
  }
  var sinRango = false;

  /** Copia del cliente que queda guardada en la venta (por si luego cambia). */
  function copiaCliente(c) {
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
  function zonaSaleEseDia(zona, fecha) {
    if (!zona) return true;
    var dias = (db.config.diasPorZona || {})[zona];
    if (!dias) return true;
    return dias.indexOf(U.diaSemana(fecha)) >= 0;
  }
  /** Siguiente fecha (desde mañana) en que sale la zona. */
  function proximoRepartoZona(zona, desde) {
    var f = U.proximoDiaHabil(desde || U.hoy());
    for (var i = 0; i < 14; i++) {
      if (zonaSaleEseDia(zona, f)) return f;
      f = U.proximoDiaHabil(f);
    }
    return U.proximoDiaHabil(desde || U.hoy());
  }
  /** Cajas asignadas a un camión en una fecha. */
  function cajasCamion(camionId, fecha, excluirVentaId) {
    var s = 0;
    db.ventas.forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || !v.entrega || v.id === excluirVentaId) return;
      if (v.entrega.fecha === fecha && v.entrega.camionId === camionId) s += cajasVenta(v);
    });
    return s;
  }
  /**
   * Camión sugerido: el que ya lleva clientes de la misma zona ese día;
   * si ninguno, el que tenga más espacio libre.
   */
  function sugerirCamion(fecha, zona, clienteId) {
    var cams = db.config.camiones || [];
    if (!cams.length) return "";
    // "chofer fijo por cliente": si el cliente tiene chofer preferido, va en el camión de ese chofer (si lo tiene)
    if (db.config.asignacionChofer === "fijo_por_cliente" && clienteId) {
      var cl = cliente(clienteId),
        fijo =
          cl && cl.choferPreferido
            ? cams.filter(function (c) {
                return c.choferId === cl.choferPreferido;
              })[0]
            : null;
      if (fijo) return fijo.id;
    }
    var mejor = null,
      mejorN = 0;
    cams.forEach(function (c) {
      var n = db.ventas.filter(function (v) {
        return (
          v.tipo === "venta" &&
          v.estado !== "anulada" &&
          v.entrega &&
          v.entrega.fecha === fecha &&
          v.entrega.camionId === c.id &&
          v.cliente &&
          v.cliente.zona === zona
        );
      }).length;
      if (zona && n > mejorN) {
        mejor = c;
        mejorN = n;
      }
    });
    if (mejor) return mejor.id;
    var libre = cams.slice().sort(function (a, b) {
      return b.capacidad - cajasCamion(b.id, fecha) - (a.capacidad - cajasCamion(a.id, fecha));
    });
    return libre[0].id;
  }
  function siguienteOrden(fecha, camionId) {
    var m = 0;
    db.ventas.forEach(function (v) {
      if (v.entrega && v.entrega.fecha === fecha && v.entrega.camionId === camionId && v.entrega.orden > m)
        m = v.entrega.orden;
    });
    return m + 1;
  }
  function cajasVenta(v) {
    return v.lineas.reduce(function (s, l) {
      return s + (l.cajas || 0);
    }, 0);
  }

  /** Arma la venta (sin guardar) a partir del borrador del Punto de Venta. */
  /** Id de la persona con sesión (la que crea la venta; el alcance de ventas se decide por ella, nunca por el nombre). */
  function usuarioActual() {
    var s = LP.permisos && LP.permisos.actual ? LP.permisos.actual() : null;
    return s ? s.usuarioId || "" : "";
  }
  function permiso(p) {
    return !LP.permisos || !LP.permisos.puede || LP.permisos.puede(p);
  }
  /**
   * ¿Esta venta es de prueba? Sí si el cliente es de prueba o si lleva algún producto de prueba. Una venta de prueba nunca sale del
   * dispositivo (sin operaciones, sin número del servidor). Los productos de prueba solo se venden al "Público en general" o a clientes de prueba.
   */
  function ventaEsDemo(b) {
    var c = cliente(b.clienteId),
      lineaDemo = (b.lineas || []).some(function (l) {
        var x = variante(l.varianteId);
        return x && x.producto.demo;
      });
    if (lineaDemo && c && !c.demo && c.id !== "CL-0000") throw new Error(LP.t("alm.l"));
    return !!(lineaDemo || (c && c.demo));
  }
  function siguienteTicketDemo() {
    var m = 90000;
    db.ventas.forEach(function (v) {
      if (v.demo && v.ticket > m) m = v.ticket;
    });
    return m + 1;
  }
  function siguienteReciboDemo() {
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
  function lineasDeInventario(v) {
    if (!v.demo) return v.lineas;
    return v.lineas.filter(function (l) {
      var x = variante(l.varianteId);
      return x && x.producto.demo;
    });
  }
  function armarVenta(b) {
    var c = cliente(b.clienteId) || cliente("CL-0000");
    var v = {
      id: nuevoId("VT-"),
      tipo: b.tipo === "cotizacion" ? "cotizacion" : "venta",
      ticket: null,
      invoice: null,
      fecha: new Date().toISOString(),
      clienteId: c ? c.id : "CL-0000",
      cliente: copiaCliente(c),
      vendedor: db.config.vendedorActual || "",
      creadaPor: usuarioActual(),
      lineas: b.lineas.map(function (l) {
        var linea = {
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
        if (modoRoutero()) linea.id = nuevoId("L-"); // el servidor identifica cada línea por UUID
        if (l.origenPrecio === "sin_lista") linea.origenPrecio = "sin_lista"; // alerta de precio: ya se ve antes de que el servidor responda
        return linea;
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
    var t = calcularVenta(v);
    v.subtotal = t.subtotal;
    v.descuento = t.descuento;
    v.iva = t.iva;
    v.sodaTax = t.sodaTax;
    v.total = t.total;
    if (v.tipo === "venta") {
      if (b.pedidoHojaId) v.pedidoHojaId = b.pedidoHojaId;
      var fecha = (b.entrega && b.entrega.fecha) || U.proximoDiaHabil(U.hoy());
      var cam =
        b.entrega && b.entrega.camionId !== undefined
          ? b.entrega.camionId
          : sugerirCamion(fecha, v.cliente.zona, c ? c.id : "");
      v.entrega = {
        fecha: fecha,
        camionId: cam || "",
        orden: siguienteOrden(fecha, cam || ""),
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
  function registrarVenta(b, pagoInfo) {
    var avisos = [];
    if (b.editandoId) return editarVenta(b.editandoId, b, pagoInfo);
    b.demo = ventaEsDemo(b);
    var v = armarVenta(b);
    if (
      v.pedidoHojaId &&
      db.ventas.some(function (otra) {
        return otra.pedidoHojaId === v.pedidoHojaId;
      })
    ) {
      throw new Error(LP.t("alm.m"));
    }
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
      cambiar(["ventas", "config"]);
      return { venta: v, pago: null, avisos: avisos };
    }
    if (v.demo) {
      v.ticket = siguienteTicketDemo();
      v.invoice = "INV-DEMO-" + v.ticket; // numeración propia: no consume la real ni la del servidor
    } else {
      v.ticket = tomarTicket();
      v.invoice = "INV-" + new Date(v.fecha).getFullYear() + "-" + v.ticket;
      if (modoRoutero()) v.ticketProvisional = true; // el número definitivo lo asigna el servidor
    }
    if (b.deCotizacionId) {
      v.deCotizacion = b.deCotizacionId;
      var cot = venta(b.deCotizacionId);
      if (cot) cot.convertidaA = v.id;
    }
    db.ventas.push(v);
    avisos = descontarInventario(v);
    var pago = pagoDeVenta(v, pagoInfo);
    if (modoRoutero() && !v.demo) LP.syncEntidad.opVenta(v, pago);
    cambiar(["ventas", "productos", "movimientos", "config", "pagos"]);
    return { venta: v, pago: pago, avisos: avisos };
  }

  function descontarInventario(v) {
    var avisos = [];
    if (!controlInventario()) {
      v.inventarioDescontado = false;
      return avisos;
    } // inventario apagado: solo se factura
    v.inventarioDescontado = true;
    cacheCargadas = null;
    lineasDeInventario(v).forEach(function (l) {
      var m = moverInventario(
        l.varianteId,
        "venta",
        -l.cajas,
        LP.t("alm.n") + v.ticket,
        v.id,
        v.demo ? { demo: true } : null
      );
      var x = variante(l.varianteId);
      if (m && x && x.variante.existencias < 0 && inventarioCargado(l.varianteId))
        avisos.push(l.descripcion + LP.t("alm.o") + " " + x.variante.existencias + " " + LP.t("alm.p"));
    });
    return avisos;
  }

  /** Crea el pago que viene con la venta (si lo hay). */
  function pagoDeVenta(v, info) {
    if (!info || info.metodo === "Crédito" || !info.recibido || info.recibido <= 0) return null;
    var monto = Math.min(info.recibido, v.total);
    if (monto <= 0) return null;
    var p = {
      id: nuevoId("PG-"),
      recibo: v.demo ? siguienteReciboDemo() : tomarRecibo(),
      fecha: new Date().toISOString(),
      clienteId: v.clienteId,
      cliente: { nombre: v.cliente.nombre, direccion: v.cliente.direccion },
      monto: monto,
      metodo: info.metodo,
      referencia: info.referencia || "",
      nota: "Pago con ticket #" + v.ticket,
      vendedor: v.vendedor,
      aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: monto }],
      anulado: false,
    };
    if (v.demo) p.demo = true;
    else if (modoRoutero()) p.reciboProvisional = true;
    if (info.metodo === "Efectivo" && info.recibido > monto) {
      p.recibido = info.recibido;
      p.cambio = info.recibido - monto;
    }
    db.pagos.push(p);
    return p;
  }

  /** Edita una venta sin pagos ni entrega: devuelve el inventario viejo y descuenta el nuevo. Mantiene el número. */
  function editarVenta(id, b, pagoInfo) {
    var vieja = venta(id);
    if (!vieja || !sePuedeEditar(vieja)) throw new Error(LP.t("alm.q"));
    if (modoRoutero() && vieja.enRoutero) throw new Error(permiso("venta:anular") ? LP.t("alm.r") : LP.t("alm.s"));
    if (vieja.inventarioDescontado !== false)
      lineasDeInventario(vieja).forEach(function (l) {
        moverInventario(
          l.varianteId,
          "anulacion",
          l.cajas,
          LP.t("alm.t") + vieja.ticket + " " + LP.t("alm.dev"),
          vieja.id,
          vieja.demo ? { demo: true } : null
        );
      });
    if (vieja.demo) b.demo = true;
    else b.demo = ventaEsDemo(b);
    var nueva = armarVenta(b);
    if (vieja.pedidoHojaId) nueva.pedidoHojaId = vieja.pedidoHojaId;
    ["id", "tipo", "ticket", "invoice", "fecha", "firma", "firmaNombre", "estado"].forEach(function (k) {
      nueva[k] = vieja[k];
    });
    if (b.entrega) {
      nueva.entrega = vieja.entrega || nueva.entrega;
      if (nueva.entrega.fecha !== b.entrega.fecha || nueva.entrega.camionId !== b.entrega.camionId) {
        nueva.entrega.fecha = b.entrega.fecha;
        nueva.entrega.camionId = b.entrega.camionId;
        nueva.entrega.orden = siguienteOrden(b.entrega.fecha, b.entrega.camionId);
      }
    }
    nueva.editada = new Date().toISOString();
    db.ventas[db.ventas.indexOf(vieja)] = nueva;
    var avisos = descontarInventario(nueva);
    var pago = pagoDeVenta(nueva, pagoInfo);
    cambiar(["ventas", "productos", "movimientos", "config", "pagos"]);
    return { venta: nueva, pago: pago, avisos: avisos };
  }

  function sePuedeEditar(v) {
    return (
      v.tipo === "venta" &&
      v.estado !== "anulada" &&
      pagadoVenta(v.id) === 0 &&
      !(v.entrega && v.entrega.estado === "entregado")
    );
  }

  /** Anula: devuelve inventario, quita los pagos aplicados de la cuenta (quedan a favor del cliente). El número no se reutiliza. */
  function anularVenta(id, motivo) {
    var v = venta(id);
    if (!v || v.estado === "anulada") return null;
    if (!permiso("venta:anular")) throw new Error(LP.t("alm.u"));
    // lo que había antes: si Routero rechaza la anulación (sin permiso, o fuera de su alcance) se devuelve tal cual
    v.previaAnulacion = { estado: v.estado, anuladaEn: v.anuladaEn || null, motivoAnulacion: v.motivoAnulacion || "" };
    if (modoRoutero() && v.enRoutero) {
      LP.syncEntidad.opAnular(v, motivo);
      v.anuladaAqui = true;
    } else delete v.previaAnulacion;
    v.estado = "anulada";
    v.anuladaEn = new Date().toISOString();
    v.motivoAnulacion = motivo || "";
    if (v.tipo === "venta" && v.inventarioDescontado !== false) {
      lineasDeInventario(v).forEach(function (l) {
        moverInventario(
          l.varianteId,
          "anulacion",
          l.cajas,
          LP.t("alm.v") + v.ticket,
          v.id,
          v.demo ? { demo: true } : null
        );
      });
    }
    cambiar(["ventas", "productos", "movimientos"]);
    return v;
  }

  /**
   * Routero rechazó la anulación de esta venta: se deshace lo que se hizo aquí (estado, motivo e inventario devuelto).
   * Devuelve true si había algo que deshacer.
   */
  function revertirAnulacion(id) {
    var v = venta(id);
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
      lineasDeInventario(v).forEach(function (l) {
        moverInventario(
          l.varianteId,
          "venta",
          -l.cajas,
          LP.t("alm.w") + v.ticket,
          v.id,
          v.demo ? { demo: true } : null
        );
      });
    }
    cambiar(["ventas", "productos", "movimientos"]);
    return true;
  }

  function guardarVenta(v) {
    var i = db.ventas.findIndex(function (x) {
      return x.id === v.id;
    });
    if (i >= 0) db.ventas[i] = v;
    cambiar(["ventas"]);
  }

  /** Cambios de entrega: { fecha, camionId, orden, estado, recibidoPor, nota } */
  function actualizarEntrega(ventaId, cambios) {
    var v = venta(ventaId);
    if (!v) return null;
    if (cambios.estado === "entregado") {
      if (
        (cambios.recibidoPor !== undefined &&
          (typeof cambios.recibidoPor !== "string" || cambios.recibidoPor.length > 120)) ||
        (cambios.firmaNombre !== undefined &&
          (typeof cambios.firmaNombre !== "string" || cambios.firmaNombre.length > 120)) ||
        (cambios.firma !== undefined &&
          (typeof cambios.firma !== "string" ||
            cambios.firma.length > 200022 ||
            !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(cambios.firma)))
      ) {
        throw new Error("Invalid delivery evidence");
      }
      if (cambios.firma !== undefined) {
        try {
          var png = atob(cambios.firma.slice(22));
          var byte = function (i) {
            return png.charCodeAt(i);
          };
          var ancho = byte(16) * 16777216 + byte(17) * 65536 + byte(18) * 256 + byte(19);
          var alto = byte(20) * 16777216 + byte(21) * 65536 + byte(22) * 256 + byte(23);
          if (png.length < 33 || png.slice(12, 16) !== "IHDR" || ancho < 1 || ancho > 400 || alto < 1 || alto > 1200)
            throw new Error();
        } catch (_) {
          throw new Error("Invalid delivery evidence");
        }
      }
      if (modoRoutero() && v.enRoutero && !(v.entrega && v.entrega.paradaId))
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
    var moverA =
      (cambios.fecha && cambios.fecha !== v.entrega.fecha) ||
      (cambios.camionId !== undefined && cambios.camionId !== v.entrega.camionId);
    var rutaAntes = { fecha: v.entrega.fecha, camionId: v.entrega.camionId };
    Object.keys(cambios).forEach(function (k) {
      v.entrega[k] = cambios[k];
    });
    if (moverA && cambios.orden === undefined) v.entrega.orden = siguienteOrden(v.entrega.fecha, v.entrega.camionId);
    if (cambios.estado === "entregado" && !v.entrega.entregadoEn) v.entrega.entregadoEn = new Date().toISOString();
    if (cambios.estado && cambios.estado !== "entregado") v.entrega.entregadoEn = null;
    if (modoRoutero()) LP.syncEntidad.opEntrega(v, rutaAntes, cambios);
    cambiar(["ventas"]);
    return v;
  }
  /** Sube (-1) o baja (+1) una parada dentro de su camión/día. */
  function moverParada(ventaId, dir) {
    var v = venta(ventaId);
    if (!v || !v.entrega) return;
    var lista = paradas(v.entrega.fecha, v.entrega.camionId);
    var i = lista.indexOf(v),
      j = i + dir;
    if (j < 0 || j >= lista.length) return;
    var tmp = lista[i];
    lista[i] = lista[j];
    lista[j] = tmp;
    lista.forEach(function (x, k) {
      x.entrega.orden = k + 1;
    });
    if (modoRoutero()) LP.syncEntidad.opRuta(v.entrega.fecha, v.entrega.camionId);
    cambiar(["ventas"]);
  }
  /** Ventas a repartir un día en un camión ("" = sin asignar), ordenadas. */
  function paradas(fecha, camionId) {
    return db.ventas
      .filter(function (v) {
        return (
          v.tipo === "venta" &&
          v.estado !== "anulada" &&
          v.entrega &&
          v.entrega.fecha === fecha &&
          (v.entrega.camionId || "") === (camionId || "")
        );
      })
      .sort(function (a, b) {
        return (a.entrega.orden || 0) - (b.entrega.orden || 0) || a.ticket - b.ticket;
      });
  }

  /* ------------------------------------------------------------------
     Pagos y saldos
     ------------------------------------------------------------------ */
  function pagos() {
    return db.pagos;
  }
  function pago(id) {
    for (var i = 0; i < db.pagos.length; i++) if (db.pagos[i].id === id) return db.pagos[i];
    return null;
  }
  function pagadoVenta(ventaId) {
    if (!cachePagado) {
      cachePagado = {};
      db.pagos.forEach(function (p) {
        if (p.anulado) return;
        p.aplicaciones.forEach(function (a) {
          cachePagado[a.ventaId] = (cachePagado[a.ventaId] || 0) + a.monto;
        });
      });
    }
    return cachePagado[ventaId] || 0;
  }
  /** Saldo de una venta (0 si es cotización o anulada). */
  function saldoVenta(v) {
    if (!v || v.tipo !== "venta" || v.estado === "anulada") return 0;
    return v.total - pagadoVenta(v.id);
  }
  function pagosDeVenta(ventaId) {
    return db.pagos.filter(function (p) {
      return (
        !p.anulado &&
        p.aplicaciones.some(function (a) {
          return a.ventaId === ventaId;
        })
      );
    });
  }
  /** "Pagado" | "Parcial" | "Pendiente" */
  function estadoPago(v) {
    if (v.tipo !== "venta" || v.estado === "anulada") return "";
    var s = saldoVenta(v);
    if (s <= 0) return "Pagado";
    return pagadoVenta(v.id) > 0 ? "Parcial" : "Pendiente";
  }
  /** Ventas con saldo de un cliente, la más vieja primero. */
  function ventasConSaldo(clienteId) {
    return db.ventas
      .filter(function (v) {
        return v.clienteId === clienteId && saldoVenta(v) > 0;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
  }
  /**
   * Ventas con saldo de un cliente que ESTA persona puede cobrar: las de su alcance de ventas (o, si es chofer, las de sus rutas).
   * El servidor rechaza el cobro de cualquier otra, así que un pago desde la ficha del cliente solo se reparte entre estas.
   */
  function ventasCobrables(clienteId) {
    var l = ventasConSaldo(clienteId);
    if (!LP.permisos || !LP.permisos.puedeCobrar) return l;
    return l.filter(function (v) {
      return LP.permisos.puedeCobrar(v);
    });
  }
  /** Dinero a favor del cliente: pagos (no anulados) que no quedaron aplicados a tickets abiertos. */
  function aFavorCliente(clienteId) {
    var s = 0;
    db.pagos.forEach(function (p) {
      if (p.anulado || p.clienteId !== clienteId) return;
      var aplicado = 0;
      p.aplicaciones.forEach(function (a) {
        var v = venta(a.ventaId);
        if (v && v.estado !== "anulada") aplicado += a.monto;
      });
      s += p.monto - aplicado;
    });
    return s;
  }
  function saldoCliente(clienteId) {
    return (
      ventasConSaldo(clienteId).reduce(function (s, v) {
        return s + saldoVenta(v);
      }, 0) - aFavorCliente(clienteId)
    );
  }
  /** Días desde la venta con saldo más vieja (0 si no debe). */
  function antiguedadCliente(clienteId) {
    var l = ventasConSaldo(clienteId);
    return l.length ? U.diasDesde(l[0].fecha) : 0;
  }
  /** Reparte un monto entre los tickets más viejos primero. */
  function distribuirPago(clienteId, monto) {
    var resto = monto,
      apps = [];
    ventasCobrables(clienteId).forEach(function (v) {
      if (resto <= 0) return;
      var m = Math.min(resto, saldoVenta(v));
      apps.push({ ventaId: v.id, ticket: v.ticket, monto: m });
      resto -= m;
    });
    return { aplicaciones: apps, sobrante: resto };
  }
  /**
   * Registra un pago. datos = { clienteId, monto, metodo, referencia, nota, aplicaciones? , aFavor:bool }
   * Si el monto excede el saldo y no se confirmó aFavor, lanza error.
   */
  function registrarPago(d) {
    var c = cliente(d.clienteId);
    if (!c) throw new Error(LP.t("alm.x"));
    if (!d.monto || d.monto <= 0) throw new Error(LP.t("alm.y"));
    if (!permiso("cobro:registrar")) throw new Error(LP.t("alm.z"));
    var apps = d.aplicaciones || distribuirPago(d.clienteId, d.monto).aplicaciones;
    apps = apps.filter(function (a) {
      return a.monto > 0;
    });
    var aplicado = apps.reduce(function (s, a) {
      return s + a.monto;
    }, 0);
    if (aplicado > d.monto) throw new Error(LP.t("alm.10"));
    apps.forEach(function (a) {
      var v = venta(a.ventaId);
      if (!v || a.monto > saldoVenta(v)) throw new Error(LP.t("alm.11") + (v ? v.ticket : "?") + " " + LP.t("alm.12"));
      if (LP.permisos && LP.permisos.puedeCobrar && !LP.permisos.puedeCobrar(v))
        throw new Error(LP.t("alm.13") + v.ticket + ".");
    });
    if (d.monto > aplicado && !d.aFavor) throw new Error(LP.t("alm.14"));
    var saldoAnterior = saldoCliente(c.id);
    var nDemo = apps.filter(function (a) {
      var v = venta(a.ventaId);
      return v && v.demo;
    }).length;
    if (nDemo && nDemo !== apps.length) throw new Error(LP.t("alm.15"));
    var demo = c.demo || nDemo > 0;
    var p = {
      id: nuevoId("PG-"),
      recibo: demo ? siguienteReciboDemo() : tomarRecibo(),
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
      saldoAnterior: saldoAnterior,
    };
    if (demo) p.demo = true;
    else if (modoRoutero()) {
      p.reciboProvisional = true;
      LP.syncEntidad.opAbonos(p);
    }
    db.pagos.push(p);
    cambiar(["pagos", "config"]);
    p.saldoPosterior = saldoCliente(c.id);
    return p;
  }
  /**
   * Aplica el dinero a favor del cliente (pagos que quedaron sin ticket o cuyo
   * ticket se anuló) a sus tickets abiertos, del más viejo al más nuevo.
   * Devuelve el total aplicado en centavos.
   */
  function aplicarAFavor(clienteId) {
    var total = 0;
    if (modoRoutero()) return 0; // el servidor no reasigna cobros: en Routero un cobro solo se corrige anulando la venta
    var lista = db.pagos
      .filter(function (p) {
        return !p.anulado && p.clienteId === clienteId;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
    lista.forEach(function (p) {
      var validas = p.aplicaciones.filter(function (a) {
        var v = venta(a.ventaId);
        return v && v.estado !== "anulada";
      });
      var libre =
        p.monto -
        validas.reduce(function (s, a) {
          return s + a.monto;
        }, 0);
      if (libre <= 0) return;
      var tickets = ventasConSaldo(clienteId);
      if (!tickets.length) return;
      var quitadas = p.aplicaciones.filter(function (a) {
        return validas.indexOf(a) < 0;
      });
      if (quitadas.length) p.aplicacionesAnuladas = (p.aplicacionesAnuladas || []).concat(quitadas);
      p.aplicaciones = validas;
      tickets.forEach(function (v) {
        if (libre <= 0) return;
        cachePagado = null;
        var m = Math.min(libre, saldoVenta(v));
        if (m <= 0) return;
        var ya = p.aplicaciones.filter(function (a) {
          return a.ventaId === v.id;
        })[0];
        if (ya) ya.monto += m;
        else p.aplicaciones.push({ ventaId: v.id, ticket: v.ticket, monto: m });
        libre -= m;
        total += m;
      });
      p.nota = (p.nota ? p.nota + " · " : "") + LP.t("alm.16") + " " + U.fechaCorta(new Date().toISOString());
      cachePagado = null;
    });
    if (total) cambiar(["pagos"]);
    return total;
  }

  function anularPago(id, motivo) {
    var p = pago(id);
    if (!p || p.anulado) return null;
    if (modoRoutero() && p.enRoutero) throw new Error(LP.t("alm.17"));
    p.anulado = true;
    p.anuladoEn = new Date().toISOString();
    p.motivoAnulacion = motivo || "";
    cambiar(["pagos"]);
    return p;
  }

  /* ------------------------------------------------------------------
     Meta (borrador del POS, último respaldo, etc.)
     ------------------------------------------------------------------ */
  function meta(clave) {
    return db.meta[clave];
  }
  function guardarMeta(clave, valor) {
    db.meta[clave] = valor;
    sucias.meta = true;
    programarGuardado();
  }

  /* ------------------------------------------------------------------
     Respaldo
     ------------------------------------------------------------------ */
  function exportarTodo() {
    return {
      app: "Routero",
      formato: 1,
      esquema: ESQUEMA,
      exportado: new Date().toISOString(),
      datos: {
        config: db.config,
        clientes: db.clientes,
        productos: db.productos,
        ventas: db.ventas,
        pagos: db.pagos,
        movimientos: db.movimientos,
      },
    };
  }
  function marcarRespaldo() {
    guardarMeta("ultimoRespaldo", new Date().toISOString());
  }

  /** Revisa que un objeto sea un respaldo válido. Devuelve texto de error o "". */
  function validarRespaldo(o) {
    if (!o || typeof o !== "object" || !o.datos) return LP.t("alm.18");
    var d = o.datos;
    if (!d.config || !Array.isArray(d.clientes) || !Array.isArray(d.productos) || !Array.isArray(d.ventas))
      return LP.t("alm.19");
    return "";
  }
  /** modo "reemplazar": todo como en el archivo. "combinar": agrega lo que no existe (por id). */
  function importarTodo(o, modo) {
    if (sync || modoRoutero()) throw new Error(LP.t("alm.1a"));
    var err = validarRespaldo(o);
    if (err) throw new Error(err);
    var d = o.datos;
    var res = { clientes: 0, productos: 0, ventas: 0, pagos: 0, movimientos: 0 };
    if (modo === "reemplazar") {
      db.config = d.config;
      db.clientes = d.clientes;
      db.productos = d.productos;
      db.ventas = d.ventas;
      db.pagos = d.pagos || [];
      db.movimientos = d.movimientos || [];
      Object.keys(res).forEach(function (k) {
        res[k] = db[k].length;
      });
      completarConfig();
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
    cambiar(
      COLECCIONES.filter(function (c) {
        return c !== "meta";
      })
    );
    return res;
  }

  /** Borra todo y vuelve a los datos de fábrica. */
  function borrarTodo() {
    if (sync || modoRoutero()) return false;
    sembrar();
    completarConfig();
    invalidar();
    try {
      COLECCIONES.forEach(function (c) {
        localStorage.removeItem(espacio.ls + c);
      });
    } catch (e) {
      /* nada */
    }
    programarGuardado();
    avisar();
  }

  /* ------------------------------------------------------------------
     Datos de demostración (marcados demo:true; se pueden borrar)
     ------------------------------------------------------------------ */
  function hayDemo() {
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
  function sembrarEjemplo() {
    // Cada carga sale distinta (negocios, productos y precios inventados al azar) y se inclina al tipo de negocio elegido.
    var ej =
      LP.ejemplo && LP.ejemplo.generar
        ? LP.ejemplo.generar({
            tipo: (db.config.personalizacion || {}).plantilla || "",
            semilla: window.LP_SEMILLA_EJEMPLO,
          })
        : null;
    if (!ej || !ej.productos || !ej.clientes) return null;
    var surtido = [],
      ahora = new Date().toISOString(),
      nuevasCat = [];
    ej.productos.forEach(function (sp) {
      if (producto(sp.id)) return;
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
        v.sugerido = false;
        v.desde = false;
        if (v.costo === undefined) v.costo = null;
      });
      db.productos.push(p);
      if (db.config.categorias.indexOf(p.categoria) < 0) {
        db.config.categorias.push(p.categoria);
        nuevasCat.push(p.categoria);
      }
      p.variantes.forEach(function (v) {
        surtido.push({ p: p, v: v });
      });
    });
    db.meta.demoCategorias = nuevasCat;
    sucias.meta = true;
    invalidar();
    var clientes = [];
    ej.clientes.forEach(function (sc) {
      if (cliente(sc.id)) return;
      var c = U.clonar(sc);
      c.demo = true;
      c.estadoCliente = "Activo";
      c.preciosEspeciales = c.preciosEspeciales || {};
      c.creado = ahora;
      c.actualizado = ahora;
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
    return { surtido: surtido, clientes: clientes };
  }

  function cargarDemo() {
    if (sync) return false;
    if (hayDemo()) return false;
    var generico = !!espacio.empresaId,
      ejemplo = null;
    // variantes reales con precio (se buscan por nombre para no depender de ids)
    function buscar(nombre, tamano, sabor) {
      var p = db.productos.find(function (x) {
        return x.nombre === nombre;
      });
      if (!p) return null;
      var v =
        p.variantes.find(function (y) {
          return (
            !y.sinPrecio && y.precio > 0 && (!tamano || y.tamano.indexOf(tamano) >= 0) && (!sabor || y.sabor === sabor)
          );
        }) ||
        p.variantes.find(function (y) {
          return !y.sinPrecio && y.precio > 0;
        });
      return v ? { p: p, v: v } : null;
    }
    var surtido = [
      buscar("Coca-Cola", "Latas 12 oz", "Original"),
      buscar("Pepsi", "Latas 12 oz", "Original"),
      buscar("Sprite", "Latas 12 oz"),
      buscar("Takis"),
      buscar("Lay's"),
      buscar("Malta Goya", "12 oz"),
      buscar("Deer Park", "16.9 oz"),
      buscar("Brisk", "Latas 12 oz"),
      buscar("Red Bull", "8 oz"),
      buscar("Fanta", "Latas 12 oz"),
    ].filter(Boolean);
    if (!generico && surtido.length < 4) generico = true; // sin el catálogo de La Popular: material genérico
    if (generico) {
      ejemplo = sembrarEjemplo();
      if (!ejemplo) return false;
      surtido = ejemplo.surtido;
    }
    // existencias de ejemplo
    surtido.forEach(function (x) {
      moverInventario(x.v.id, "entrada", 80, generico ? LP.t("alm.1q") : LP.t("alm.1r"), "", { demo: true });
      if (!x.v.minimo) {
        x.v.minimo = 10;
        x.v._minimoDemo = true;
      }
    });
    var clientesDemo = generico
      ? ejemplo.clientes
      : db.clientes.filter(function (c) {
          return c.id !== "CL-0000";
        });
    var hoy = U.hoy();
    var cams = db.config.camiones || [];
    var ticket = 90001;
    var planes = [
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
    planes.forEach(function (pl, k) {
      var c = clientesDemo[pl.cli % clientesDemo.length];
      var f = new Date();
      f.setDate(f.getDate() + pl.dias);
      f.setHours(9 + k, 15, 0, 0);
      var lineas = pl.items.map(function (it) {
        var x = surtido[it[0] % surtido.length];
        return {
          productoId: x.p.id,
          varianteId: x.v.id,
          descripcion: descripcion(x.p, x.v),
          cajas: it[1],
          precio: x.v.precio,
          unidades: x.v.unidades,
          oz: x.v.oz,
          aplicaSodaTax: x.p.aplicaSodaTax,
        };
      });
      var v = armarVenta({
        tipo: "venta",
        clienteId: c.id,
        lineas: lineas,
        entrega: {
          fecha: pl.dias < 0 ? U.fechaClave(f) : U.proximoDiaHabil(hoy),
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
        moverInventario(l.varianteId, "venta", -l.cajas, LP.t("alm.1s") + v.ticket, v.id, { demo: true });
      });
      if (pl.pago > 0) {
        var monto = Math.round(v.total * pl.pago);
        db.pagos.push({
          id: U.id("PG-"),
          recibo: "REC-DEMO" + (k + 1),
          fecha: f.toISOString(),
          clienteId: c.id,
          cliente: { nombre: c.nombre, direccion: c.direccion },
          monto: monto,
          metodo: k % 2 ? "Efectivo" : "Zelle",
          referencia: k % 2 ? "" : "DEMO-ZELLE",
          nota: "DEMO",
          vendedor: v.vendedor,
          aplicaciones: [{ ventaId: v.id, ticket: v.ticket, monto: monto }],
          anulado: false,
          demo: true,
        });
      }
    });
    // tercer pago demo: abono parcial a la venta más vieja
    var vieja = db.ventas.find(function (v) {
      return v.demo && v.ticket === 90001;
    });
    if (vieja) {
      db.pagos.push({
        id: U.id("PG-"),
        recibo: "REC-DEMO9",
        fecha: new Date().toISOString(),
        clienteId: vieja.clienteId,
        cliente: { nombre: vieja.cliente.nombre, direccion: vieja.cliente.direccion },
        monto: 5000,
        metodo: "Cheque",
        referencia: "1234",
        nota: "DEMO",
        vendedor: vieja.vendedor,
        aplicaciones: [{ ventaId: vieja.id, ticket: vieja.ticket, monto: 5000 }],
        anulado: false,
        demo: true,
      });
    }
    cambiar(["ventas", "pagos", "productos", "movimientos", "clientes", "config"]);
    return true;
  }

  function borrarDemo() {
    // revertir existencias de los movimientos DEMO
    db.movimientos.forEach(function (m) {
      if (!m.demo) return;
      var x = variante(m.varianteId);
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
    invalidar();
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
    sucias.meta = true;
    var bor = db.meta.borradorPOS; // un borrador del punto de venta con cosas de prueba ya no tiene a qué apuntar
    if (
      bor &&
      ((bor.lineas || []).some(function (l) {
        return !variante(l.varianteId);
      }) ||
        (bor.clienteId && !cliente(bor.clienteId)))
    )
      delete db.meta.borradorPOS;
    cambiar(["ventas", "pagos", "productos", "movimientos", "clientes", "config", "meta"]);
  }

  /* ------------------------------------------------------------------ */
  return {
    estadoSync: function () {
      return sync;
    },
    copiaSync: copiaSync,
    aplicarSync: aplicarSync,
    vincularSync: vincularSync,
    guardarSync: guardarSync,
    quedanEnRango: quedanEnRango,
    agregarRango: agregarRango,
    verProximo: verProximo,
    usaRangos: usaRangos,
    huboSinRango: function () {
      var s = sinRango;
      sinRango = false;
      return s;
    },
    cola: function () {
      return db.cola;
    },
    encolarOp: encolarOp,
    colaCambio: colaCambio,
    remotoAplicado: remotoAplicado,
    guardarLote: guardarLote,
    nuevoId: nuevoId,
    cerrarParaBorrado: async function () {
      borrando = true;
      clearTimeout(temporizador);
      await promesaGuardado.catch(function () {});
      if (idb) {
        idb.close();
        idb = null;
      }
      sucias = {};
      sync = null;
      motor = "memoria";
      return iniciarSinEmpresa();
    },
    iniciar: iniciar,
    iniciarSinEmpresa: iniciarSinEmpresa,
    empresaEspacio: function () {
      return espacio.empresaId;
    },
    nombreBase: function () {
      return espacio.idb;
    },
    guardarAhora: guardarAhora,
    fusionarSemilla: fusionarSemilla,
    motor: function () {
      return motor;
    },
    estado: function () {
      return estado;
    },
    alCambiar: function (fn) {
      oyentes.push(fn);
    },
    config: config,
    guardarConfig: guardarConfig,
    renombrarCamion: renombrarCamion,
    asistentePendiente: asistentePendiente,
    terminarAsistente: terminarAsistente,
    cargarCatalogoEjemplo: cargarCatalogoEjemplo,
    clientes: clientes,
    cliente: cliente,
    guardarCliente: guardarCliente,
    guardarClientes: guardarClientes,
    retirarClientes: retirarClientes,
    posiblesDuplicados: posiblesDuplicados,
    clienteTieneMovimientos: clienteTieneMovimientos,
    controlInventario: controlInventario,
    inventarioCargado: inventarioCargado,
    estadoStock: estadoStock,
    borrarCliente: borrarCliente,
    productos: productos,
    producto: producto,
    variante: variante,
    guardarProducto: guardarProducto,
    guardarProductos: guardarProductos,
    retirarProductos: retirarProductos,
    descripcion: descripcion,
    varianteUsada: varianteUsada,
    precioSugerido: precioSugerido,
    precioPara: precioPara,
    sinPrecioDeLista: sinPrecioDeLista,
    invalidar: invalidar,
    movimientos: movimientos,
    recibirMercancia: recibirMercancia,
    ajustarExistencia: ajustarExistencia,
    devolucion: devolucion,
    faltantes: faltantes,
    calcularVenta: calcularVenta,
    ventas: ventas,
    venta: venta,
    ventaPorTicket: ventaPorTicket,
    ultimoTicket: ultimoTicket,
    ultimoRecibo: ultimoRecibo,
    cajasVenta: cajasVenta,
    registrarVenta: registrarVenta,
    armarVenta: armarVenta,
    anularVenta: anularVenta,
    sePuedeEditar: sePuedeEditar,
    guardarVenta: guardarVenta,
    zonaSaleEseDia: zonaSaleEseDia,
    proximoRepartoZona: proximoRepartoZona,
    sugerirCamion: sugerirCamion,
    cajasCamion: cajasCamion,
    actualizarEntrega: actualizarEntrega,
    moverParada: moverParada,
    paradas: paradas,
    pagos: pagos,
    pago: pago,
    pagadoVenta: pagadoVenta,
    saldoVenta: saldoVenta,
    pagosDeVenta: pagosDeVenta,
    estadoPago: estadoPago,
    ventasConSaldo: ventasConSaldo,
    ventasCobrables: ventasCobrables,
    revertirAnulacion: revertirAnulacion,
    saldoCliente: saldoCliente,
    aFavorCliente: aFavorCliente,
    antiguedadCliente: antiguedadCliente,
    distribuirPago: distribuirPago,
    registrarPago: registrarPago,
    anularPago: anularPago,
    aplicarAFavor: aplicarAFavor,
    meta: meta,
    guardarMeta: guardarMeta,
    exportarTodo: exportarTodo,
    marcarRespaldo: marcarRespaldo,
    validarRespaldo: validarRespaldo,
    importarTodo: importarTodo,
    borrarTodo: borrarTodo,
    hayDemo: hayDemo,
    cargarDemo: cargarDemo,
    borrarDemo: borrarDemo,
  };
})();
