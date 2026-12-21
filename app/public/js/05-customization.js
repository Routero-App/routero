/* =====================================================================
   05-customization.js — Personalización por empresa (LP.pers y LP.voc)
   Un solo objeto versionado, config.personalizacion (se guarda con la configuración y, en modo Routero,
   se sube a la empresa para que lo vean todos sus dispositivos; ver js/15-login.js):
     { v: 1,
       vocabulario: { cliente: { s, p, g }, vehiculo, unidad, pedido, chofer, vendedor, producto, ruta },
       modulos:     { inventario, bloquearSinExistencias, entregas, cobros, impuestos, pedidoMinimo, preciosCliente,
                      cotizaciones, impresion, fotos, zonas, camiones, reportes, importar },
       vistas:      { pos: { vista, orden, foto, existencias, precio, sku }, inicio: [ids de tarjetas, en orden],
                      ruta: { modo: "lista"|"zona", campos: { direccion, telefono, saldo, productos, notas } } },
       recibo:      { vendedor, zona, entrega, telefonoCliente, telefonoEmpresa, notas, desglosePagos, firma },
       aspecto:     { tema, fuente },
       campos:      { clientes: [campo], productos: [campo] }   // campos personalizados; campo = { id, etiqueta, tipo: "texto"|"numero"|"sino", requerido, activo } (ver js/28-fields.js) }
   Lo que falte se completa con los valores de fábrica, que son EXACTAMENTE lo que la app hacía antes
   (los mismos nombres en español y todo encendido): sin cambios en la config, la app se ve igual.
   Se lee UNA vez (refrescar) y queda en memoria: voc() y modulo() solo consultan tablas ya armadas,
   nunca recalculan por renglón. Aquí no hay datos de ninguna empresa: son los valores genéricos de Routero.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.pers = (function () {
  "use strict";
  var VERSION = 1;
  var MAX_WORD = 30;

  /** [clave, singular, plural, género (m/f)] — los nombres de fábrica son los que la app usaba antes. */
  var VOCABULARY_KEYS = {
    cliente: ["pers.1", "pers.2"],
    vehiculo: ["sy.o", "pers.3"],
    unidad: ["pers.4", "pers.5"],
    pedido: ["pers.6", "pers.7"],
    chofer: ["pers.8", "pers.9"],
    vendedor: ["pers.a", "pers.b"],
    producto: ["pers.c", "pers.d"],
    ruta: ["sy.z", "pers.e"],
  };
  var SPANISH_GENDER = { unidad: "f", ruta: "f" }; // el género gramatical solo importa en español; en inglés todo es "m"
  function esEs() {
    return LP.i18n.idioma() === "es";
  }
  var VOCABULARY = LP.i18n.vivo(function () {
    return ["cliente", "vehiculo", "unidad", "pedido", "chofer", "vendedor", "producto", "ruta"].map(function (k) {
      return [k, LP.t(VOCABULARY_KEYS[k][0]), LP.t(VOCABULARY_KEYS[k][1]), esEs() ? SPANISH_GENDER[k] || "m" : "m"];
    });
  });
  /** ¿Es "texto" el nombre de fábrica de esa palabra en cualquier idioma? (así lo guardado sin personalizar sigue el idioma del dispositivo) */
  function isFactoryName(key, text, i) {
    var t = String(text).toLowerCase();
    return LP.i18n.variantes(VOCABULARY_KEYS[key][i]).some(function (v) {
      return v.toLowerCase() === t;
    });
  }
  /** [clave, nombre, ayuda, depende de] */
  var MODULES = LP.i18n.vivo(function () {
    return [
      ["inventario", LP.t("sy.12"), LP.t("pers.f")],
      ["entregas", LP.t("pers.g"), LP.t("pers.h")],
      ["cobros", LP.t("pers.i"), LP.t("pers.j")],
      ["impuestos", LP.t("pers.k"), LP.t("pers.l")],
      ["pedidoMinimo", LP.t("pers.m"), LP.t("pers.n")],
      ["preciosCliente", LP.t("pers.o"), LP.t("pers.p")],
      ["cotizaciones", LP.t("pers.q"), LP.t("pers.r")],
      ["impresion", LP.t("pers.s"), LP.t("pers.t")],
      ["fotos", LP.t("pers.u"), LP.t("pers.v")],
      ["zonas", LP.t("pers.w"), LP.t("pers.x")],
      ["camiones", LP.t("pers.3"), LP.t("pers.y"), "entregas"],
      ["reportes", LP.t("pers.z"), LP.t("pers.10"), ""],
      ["importar", LP.t("pers.11"), LP.t("pers.12")],
    ];
  });
  var CARDS = LP.i18n.vivo(function () {
    return [
      ["ventasHoy", LP.t("pers.15")],
      ["cajasHoy", LP.t("pers.16")],
      ["cartera", LP.t("pers.17")],
      ["stockBajo", LP.t("pers.18")],
      ["entregasHoy", LP.t("pers.19")],
      ["entregasManana", LP.t("pers.1a")],
      ["ultimosTickets", LP.t("pers.1b")],
      ["deudores", LP.t("pers.1c")],
      ["productosBajos", LP.t("pers.1d")],
    ];
  });
  var POS_VIEWS = LP.i18n.vivo(function () {
    return [
      ["lista", LP.t("pers.1e")],
      ["cuadricula", LP.t("pers.1f")],
      ["categorias", LP.t("pers.1g")],
    ];
  });
  var POS_ORDERS = ["categoria", "az", "za", "precioAsc", "precioDesc", "vendidos", "existencias", "recientes"];
  var ROUTE_MODES = LP.i18n.vivo(function () {
    return [
      ["lista", LP.t("pers.1h")],
      ["zona", LP.t("pers.1i")],
    ];
  });
  /** [clave, nombre] — qué datos de cada parada ve el chofer. De fábrica todos menos los productos. */
  var ROUTE_FIELDS = LP.i18n.vivo(function () {
    return [
      ["direccion", LP.t("pers.1j")],
      ["telefono", LP.t("pers.1k")],
      ["saldo", LP.t("pers.1l")],
      ["productos", LP.t("pers.1m")],
      ["notas", LP.t("pers.1n")],
    ];
  });
  var RECEIPT_FIELDS = LP.i18n.vivo(function () {
    return [
      ["vendedor", LP.t("pers.1o")],
      ["zona", LP.t("pers.1p")],
      ["entrega", LP.t("pers.1q")],
      ["telefonoCliente", LP.t("pers.1r")],
      ["telefonoEmpresa", LP.t("pers.1s")],
      ["notas", LP.t("pers.1t")],
      ["desglosePagos", LP.t("pers.1u")],
      ["firma", LP.t("pers.1v")],
    ];
  });
  var THEMES = LP.i18n.vivo(function () {
    return [
      ["claro", LP.t("pers.1w")],
      ["oscuro", LP.t("pers.1x")],
      ["auto", LP.t("pers.1y")],
    ];
  });
  var FONTS = LP.i18n.vivo(function () {
    return [
      ["estandar", LP.t("pers.1z")],
      ["grande", LP.t("pers.20")],
      ["clasica", LP.t("pers.21")],
    ];
  });

  /* ---------- valores de fábrica ---------- */
  function fallbackValue() {
    var d = {
      v: VERSION,
      vocabulario: {},
      modulos: {},
      vistas: {
        pos: { vista: "lista", orden: "categoria", foto: true, existencias: true, precio: true, sku: false },
        inicio: [],
        ruta: { modo: "lista", campos: {} },
      },
      recibo: {},
      aspecto: { tema: "claro", fuente: "estandar" },
      campos: { clientes: [], productos: [] },
    };
    VOCABULARY.forEach(function (x) {
      d.vocabulario[x[0]] = { s: x[1], p: x[2], g: x[3] };
    });
    MODULES.forEach(function (x) {
      d.modulos[x[0]] = true;
    });
    d.modulos.bloquearSinExistencias = false;
    CARDS.forEach(function (x) {
      d.vistas.inicio.push(x[0]);
    });
    ROUTE_FIELDS.forEach(function (x) {
      d.vistas.ruta.campos[x[0]] = x[0] !== "productos";
    });
    RECEIPT_FIELDS.forEach(function (x) {
      d.recibo[x[0]] = true;
    });
    return d;
  }
  var FACTORY = fallbackValue();
  LP.i18n.alCambiar(function () {
    FACTORY = fallbackValue();
    LP.pers.FABRICA = FACTORY;
  });

  /* ---------- textos ---------- */
  function clear(t) {
    return String(t === undefined || t === null ? "" : t)
      .replace(/[\u0000-\u001f\u007f<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_WORD)
      .trim();
  }
  function minus(t) {
    return t.toLowerCase();
  }
  function initial(t) {
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }
  /** Plural sencillo en español de la primera palabra ("Punto de venta" → "Puntos de venta"). */
  function pluralize(text) {
    var t = clear(text),
      i = t.indexOf(" "),
      w = i < 0 ? t : t.slice(0, i),
      rest = i < 0 ? "" : t.slice(i),
      p;
    if (!w) return t;
    if (!esEs()) {
      // inglés (y cualquier otro idioma: regla sencilla en -s)
      if (/[^aeiou]y$/i.test(w)) p = w.slice(0, -1) + "ies";
      else if (/(s|x|z|ch|sh)$/i.test(w)) p = w + "es";
      else p = w + "s";
      return p + rest;
    }
    if (/[aeiouáéíóú]$/i.test(w)) p = w + "s";
    else if (/ión$/i.test(w) || /ón$/i.test(w)) p = w.replace(/ión$/i, "iones").replace(/ón$/i, "ones");
    else if (/z$/i.test(w)) p = w.slice(0, -1) + "ces";
    else if (/s$/i.test(w)) p = w;
    else p = w + "es";
    return p + rest;
  }

  /** Género probable de una palabra nueva (se puede corregir en el editor). */
  function likelyGender(s) {
    if (!esEs()) return "m";
    var w = minus(s.split(" ")[0]);
    return /(a|ción|sión|dad|tud|umbre)$/.test(w) && !/^(día|mapa|sistema|tema)$/.test(w) ? "f" : "m";
  }

  /* ---------- normalizar: lo guardado (parcial, desconocido o dañado) → objeto completo ---------- */
  function esObj(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  /** Vista del chofer: lo guardado (parcial o dañado) → { modo, campos } completo. También sirve para el config.vistas.ruta de antes. */
  function normalizeRoute(raw) {
    var r = fallbackValue().vistas.ruta;
    if (!esObj(raw)) return r;
    if (
      ROUTE_MODES.some(function (x) {
        return x[0] === raw.modo;
      })
    )
      r.modo = raw.modo;
    var c = esObj(raw.campos) ? raw.campos : {};
    ROUTE_FIELDS.forEach(function (x) {
      if (typeof c[x[0]] === "boolean") r.campos[x[0]] = c[x[0]];
    });
    return r;
  }
  /* ---------- campos personalizados de clientes y productos ---------- */
  var FIELD_TYPES = ["texto", "numero", "sino"],
    FIELD_ENTITIES = ["clientes", "productos"],
    MAX_FIELDS = 20,
    MAX_LABEL = 40,
    FIELD_ID = /^f[a-z0-9]{3,15}$/;
  function cleanLabel(t) {
    return String(t === undefined || t === null ? "" : t)
      .replace(/[\u0000-\u001f\u007f<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_LABEL)
      .trim();
  }
  /** Lo guardado (parcial o dañado) → { clientes: [...], productos: [...] } válido: ids únicos, etiqueta y tipo conocidos, hasta MAX_CAMPOS por lista. El orden del arreglo es el orden en los formularios. */
  function normalizeFields(raw) {
    var r = { clientes: [], productos: [] };
    FIELD_ENTITIES.forEach(function (ent) {
      var list = esObj(raw) && Array.isArray(raw[ent]) ? raw[ent] : [],
        seen = {};
      list.forEach(function (x) {
        if (!esObj(x) || r[ent].length >= MAX_FIELDS) return;
        var id = typeof x.id === "string" ? x.id : "",
          label = cleanLabel(x.etiqueta);
        if (!FIELD_ID.test(id) || seen[id] || !label || FIELD_TYPES.indexOf(x.tipo) < 0) return;
        seen[id] = true;
        r[ent].push({
          id: id,
          etiqueta: label,
          tipo: x.tipo,
          requerido: x.requerido === true,
          activo: x.activo !== false,
        });
      });
    });
    return r;
  }
  /** Lo que se manda al servidor: sin "campos" cuando no hay ninguno (así una empresa que no los usa sube lo mismo de siempre). */
  function forServer(obj) {
    var o = JSON.parse(JSON.stringify(normalize(obj)));
    if (!o.campos.clientes.length && !o.campos.productos.length) delete o.campos;
    return o;
  }

  function normalize(raw) {
    var d = fallbackValue();
    if (!esObj(raw)) return d;
    if (["bebidas", "abarrotes", "panaderia", "desechables", "generica"].indexOf(raw.plantilla) >= 0)
      d.plantilla = raw.plantilla;
    var voc = esObj(raw.vocabulario) ? raw.vocabulario : {};
    VOCABULARY.forEach(function (x) {
      var e = voc[x[0]];
      if (!esObj(e)) return;
      var s = clear(e.s),
        p = clear(e.p),
        g = e.g === "f" || e.g === "m" ? e.g : null;
      if (!s) return; // sin singular: queda el de fábrica
      if (isFactoryName(x[0], s, 0) && (!p || isFactoryName(x[0], p, 1))) return; // el de fábrica (en cualquier idioma) sigue el idioma actual
      d.vocabulario[x[0]] = {
        s: s,
        p: p || (s === x[1] ? x[2] : pluralize(s)),
        g: g || (s === x[1] ? x[3] : likelyGender(s)),
      };
    });
    var mod = esObj(raw.modulos) ? raw.modulos : {};
    Object.keys(d.modulos).forEach(function (k) {
      if (typeof mod[k] === "boolean") d.modulos[k] = mod[k];
    });
    var views = esObj(raw.vistas) ? raw.vistas : {},
      pos = esObj(views.pos) ? views.pos : {};
    if (
      POS_VIEWS.some(function (x) {
        return x[0] === pos.vista;
      })
    )
      d.vistas.pos.vista = pos.vista;
    if (POS_ORDERS.indexOf(pos.orden) >= 0) d.vistas.pos.orden = pos.orden;
    ["foto", "existencias", "precio", "sku"].forEach(function (k) {
      if (typeof pos[k] === "boolean") d.vistas.pos[k] = pos[k];
    });
    d.vistas.ruta = normalizeRoute(views.ruta);
    if (Array.isArray(views.inicio)) {
      // las tarjetas elegidas, en el orden elegido; sin repetir ni inventar
      var vistas = [];
      views.inicio.forEach(function (id) {
        if (
          CARDS.some(function (t) {
            return t[0] === id;
          }) &&
          vistas.indexOf(id) < 0
        )
          vistas.push(id);
      });
      d.vistas.inicio = vistas;
    }
    var rc = esObj(raw.recibo) ? raw.recibo : {};
    Object.keys(d.recibo).forEach(function (k) {
      if (typeof rc[k] === "boolean") d.recibo[k] = rc[k];
    });
    var a = esObj(raw.aspecto) ? raw.aspecto : {};
    if (
      THEMES.some(function (x) {
        return x[0] === a.tema;
      })
    )
      d.aspecto.tema = a.tema;
    if (
      FONTS.some(function (x) {
        return x[0] === a.fuente;
      })
    )
      d.aspecto.fuente = a.fuente;
    d.campos = normalizeFields(raw.campos);
    return d;
  }
  /** Mezcla un cambio parcial encima de lo actual y devuelve el objeto completo y válido. */
  function merge(base, change) {
    var b = normalize(base),
      c = esObj(change) ? change : {},
      r = JSON.parse(JSON.stringify(b));
    if (c.plantilla !== undefined) r.plantilla = c.plantilla;
    ["vocabulario", "modulos", "recibo", "aspecto"].forEach(function (sec) {
      if (esObj(c[sec]))
        Object.keys(c[sec]).forEach(function (k) {
          if (esObj(r[sec][k]) && esObj(c[sec][k])) r[sec][k] = Object.assign({}, r[sec][k], c[sec][k]);
          else r[sec][k] = c[sec][k];
        });
    });
    if (esObj(c.vistas)) {
      if (esObj(c.vistas.pos)) r.vistas.pos = Object.assign({}, r.vistas.pos, c.vistas.pos);
      if (esObj(c.vistas.ruta))
        r.vistas.ruta = Object.assign({}, r.vistas.ruta, c.vistas.ruta, {
          campos: Object.assign({}, r.vistas.ruta.campos, esObj(c.vistas.ruta.campos) ? c.vistas.ruta.campos : {}),
        });
      if (Array.isArray(c.vistas.inicio)) r.vistas.inicio = c.vistas.inicio.slice();
    }
    return normalize(r);
  }
  /** ¿Es lo de fábrica? (para no subir al servidor una empresa que nunca personalizó nada) */
  function isFactory(raw) {
    return JSON.stringify(normalize(raw)) === JSON.stringify(FACTORY);
  }

  /* ---------- estado en memoria: se arma una vez ---------- */
  var currentObj = null,
    shapes = {},
    signature = "",
    modulesOf = {};
  function build(obj) {
    currentObj = obj;
    shapes = {};
    modulesOf = {};
    VOCABULARY.forEach(function (x) {
      var e = obj.vocabulario[x[0]],
        s = e.s,
        p = e.p;
      shapes[x[0]] = {
        s: minus(s),
        S: initial(minus(s)),
        SS: s.toUpperCase(),
        p: minus(p),
        P: initial(minus(p)),
        PP: p.toUpperCase(),
        g: e.g,
      };
    });
    Object.keys(obj.modulos).forEach(function (k) {
      modulesOf[k] = obj.modulos[k] === true;
    });
    if (!modulesOf.entregas) modulesOf.camiones = false; // un camión solo tiene sentido con entregas
    if (!modulesOf.inventario) modulesOf.bloquearSinExistencias = false;
  }
  build(normalize(null));

  /** Vuelve a leer config.personalizacion. Barato: si no cambió no hace nada. Devuelve true si cambió. */
  function refresh() {
    var raw = LP.datos && LP.datos.config ? LP.datos.config().personalizacion : undefined,
      f = JSON.stringify(raw === undefined ? null : raw);
    if (f === signature) return false;
    signature = f;
    build(normalize(raw));
    applyLook();
    return true;
  }
  /** Vuelve a la personalización de fábrica (al entrar a otra empresa no puede quedar nada de la anterior). */
  function restart() {
    signature = null;
    build(normalize(null));
    applyLook();
  }

  /** Tema y tipografía en <html> (las reglas están en css/settings.css). */
  function applyLook(a) {
    if (typeof document === "undefined" || !document.documentElement) return;
    a = a || currentObj.aspecto;
    var theme = a.tema;
    if (theme === "auto") {
      try {
        theme =
          typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
      } catch (e) {
        theme = "claro";
      }
    }
    var h = document.documentElement;
    if (theme === "oscuro") h.setAttribute("data-tema", "oscuro");
    else h.removeAttribute("data-tema");
    if (a.fuente && a.fuente !== "estandar") h.setAttribute("data-fuente", a.fuente);
    else h.removeAttribute("data-fuente");
  }
  /** Vista previa en vivo (sin guardar). Pasar null para volver a lo guardado. */
  function lookPreview(a) {
    applyLook(a || undefined);
  }

  /* ---------- consultas (rápidas: solo leen tablas) ---------- */
  function module(key) {
    var plan = LP.suscripciones && LP.suscripciones.actual();
    return modulesOf[key] !== false && (!plan || !Array.isArray(plan.modulos) || plan.modulos.indexOf(key) >= 0);
  }
  function blocksWithoutStock() {
    return modulesOf.bloquearSinExistencias === true;
  }
  function posView() {
    return currentObj.vistas.pos;
  }
  /**
   * What tapping a product in the POS list does: "nuevo" (default) opens the quantity chooser first, "tradicional" adds one unit at once.
   * Kept in config.modoToquePos (this device): config.personalizacion only carries what the server's validator accepts, so a company-wide
   * setting needs a migration first.
   */
  function tapMode() {
    var c = LP.datos && LP.datos.config ? LP.datos.config() : null;
    return c && c.modoToquePos === "tradicional" ? "tradicional" : "nuevo";
  }
  /**
   * Vista del chofer. Manda config.personalizacion.vistas.ruta; si la empresa nunca la personalizó pero tiene el config.vistas.ruta
   * de antes (PR #17), se respeta; si no hay ninguno, lo de fábrica. Se devuelve una copia: quien la reciba no altera lo guardado.
   */
  function routeView() {
    var cfg = LP.datos && LP.datos.config ? LP.datos.config() : {},
      pz = cfg && cfg.personalizacion,
      pv = esObj(pz) && esObj(pz.vistas) ? pz.vistas : null;
    if (pv && esObj(pv.ruta)) return normalizeRoute(pv.ruta);
    if (cfg && esObj(cfg.vistas) && esObj(cfg.vistas.ruta)) return normalizeRoute(cfg.vistas.ruta);
    return normalizeRoute(null);
  }
  function homeCards() {
    return currentObj.vistas.inicio.slice();
  }
  function receipt(field) {
    return currentObj.recibo[field] !== false;
  }

  /**
   * Nombre de un concepto del negocio. Sin opciones: singular en minúscula ("cliente").
   *   plural: true → "clientes"; mayus: true → "Cliente" (inicial), "todo" → "CLIENTE";
   *   art: "el" | "un" | "del" → "el cliente", "una tienda", "de la tienda" (concuerda en género y número).
   */
  function voc(key, o) {
    var f = shapes[key];
    if (!f) return String(key);
    o = o || {};
    var pl = !!o.plural,
      t = o.mayus === "todo" ? (pl ? f.PP : f.SS) : o.mayus ? (pl ? f.P : f.S) : pl ? f.p : f.s;
    if (!o.art) return t;
    var art;
    if (!esEs()) {
      t = pl ? f.p : f.s;
      art = o.art === "un" ? (pl ? "" : /^[aeiou]/i.test(t) ? "an" : "a") : o.art === "del" ? "of the" : "the";
      var re = art ? art + " " + t : t;
      return o.mayus === true || o.mayus === "todo" ? (o.mayus === "todo" ? re.toUpperCase() : initial(re)) : re;
    }
    var fem = f.g === "f";
    art =
      o.art === "un"
        ? pl
          ? fem
            ? "unas"
            : "unos"
          : fem
            ? "una"
            : "un"
        : o.art === "del"
          ? pl
            ? fem
              ? "de las"
              : "de los"
            : fem
              ? "de la"
              : "del"
          : pl
            ? fem
              ? "las"
              : "los"
            : fem
              ? "la"
              : "el";
    var r = art + " " + t;
    return o.mayus === true || o.mayus === "todo" ? (o.mayus === "todo" ? r.toUpperCase() : initial(r)) : r;
  }
  /** "Nuevo cliente" / "Nueva tienda" (el adjetivo concuerda). */
  function newOne(key, o) {
    var f = shapes[key];
    o = o || {};
    if (!esEs()) return (o.mayus === false ? "new " : "New ") + voc(key);
    return (o.mayus === false ? "nuevo" : "Nuevo").replace(/o$/, f && f.g === "f" ? "a" : "o") + " " + voc(key);
  }
  function withGender(key) {
    return shapes[key] ? shapes[key].g : "m";
  }

  applyLook(); // tema de fábrica hasta que lleguen los datos de la empresa

  return {
    VERSION: VERSION,
    VOCABULARIO: VOCABULARY,
    MODULOS: MODULES,
    TARJETAS: CARDS,
    VISTAS_POS: POS_VIEWS,
    ORDENES_POS: POS_ORDERS,
    MODOS_RUTA: ROUTE_MODES,
    CAMPOS_RUTA: ROUTE_FIELDS,
    CAMPOS_RECIBO: RECEIPT_FIELDS,
    TEMAS: THEMES,
    FUENTES: FONTS,
    FABRICA: FACTORY,
    MAX_PALABRA: MAX_WORD,
    TIPOS_CAMPO: FIELD_TYPES,
    MAX_CAMPOS: MAX_FIELDS,
    MAX_ETIQUETA: MAX_LABEL,
    normalizarCampos: normalizeFields,
    limpiarEtiqueta: cleanLabel,
    paraServidor: forServer,
    campos: function (ent) {
      return currentObj.campos[ent] || [];
    },
    defecto: fallbackValue,
    normalizar: normalize,
    fusionar: merge,
    esDeFabrica: isFactory,
    pluralizar: pluralize,
    refrescar: refresh,
    reiniciar: restart,
    actual: function () {
      return currentObj;
    },
    aplicarAspecto: applyLook,
    vistaPreviaAspecto: lookPreview,
    modulo: module,
    bloqueaSinExistencias: blocksWithoutStock,
    vistaPos: posView,
    modoToque: tapMode,
    vistaRuta: routeView,
    normalizarRuta: normalizeRoute,
    tarjetasInicio: homeCards,
    recibo: receipt,
    voc: voc,
    nuevo: newOne,
    genero: withGender,
  };
})();

/** LP.voc("cliente") · LP.voc("cliente", { plural: true, mayus: true }) · LP.voc("ruta", { art: "la" }) — ver LP.pers.voc */
LP.voc = LP.pers.voc;
LP.voc.nuevo = LP.pers.nuevo;
