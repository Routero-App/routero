/* =====================================================================
   05-customization.js — Per-company customization (LP.pers and LP.voc)
   A single versioned object, config.personalizacion (saved with the configuration and, in Routero mode,
   uploaded to the company so all its devices see it; see js/15-login.js):
     { v: 1,
       vocabulario: { cliente: { s, p, g }, vehiculo, unidad, pedido, chofer, vendedor, producto, ruta },
       modulos:     { inventario, bloquearSinExistencias, entregas, cobros, impuestos, pedidoMinimo, preciosCliente,
                      cotizaciones, impresion, fotos, zonas, camiones, reportes, importar },
       vistas:      { pos: { vista, orden, foto, existencias, precio, sku }, inicio: [card ids, in order],
                      ruta: { modo: "lista"|"zona", campos: { direccion, telefono, saldo, productos, notas } } },
       recibo:      { vendedor, zona, entrega, telefonoCliente, telefonoEmpresa, notas, desglosePagos, firma },
       aspecto:     { tema, fuente },
       campos:      { clientes: [campo], productos: [campo] }   // custom fields; campo = { id, etiqueta, tipo: "texto"|"numero"|"sino", requerido, activo } (see js/28-fields.js) }
   Whatever is missing is filled with the factory values, which are EXACTLY what the app did before
   (the same Spanish names and everything on): with no changes in the config, the app looks the same.
   It's read ONCE (refrescar) and stays in memory: voc() and modulo() only query tables already built,
   they never recompute per row. There's no company's data here: these are Routero's generic values.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.pers = (function () {
  "use strict";
  var VERSION = 1;
  var MAX_WORD = 30;

  /** [key, singular, plural, gender (m/f)] — the factory names are the ones the app used before. */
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
  var SPANISH_GENDER = { unidad: "f", ruta: "f" }; // grammatical gender only matters in Spanish; in English everything is "m"
  function esEs() {
    return LP.i18n.idioma() === "es";
  }
  var VOCABULARY = LP.i18n.vivo(function () {
    return ["cliente", "vehiculo", "unidad", "pedido", "chofer", "vendedor", "producto", "ruta"].map(function (k) {
      return [k, LP.t(VOCABULARY_KEYS[k][0]), LP.t(VOCABULARY_KEYS[k][1]), esEs() ? SPANISH_GENDER[k] || "m" : "m"];
    });
  });
  /** Is "texto" that word's factory name in any language? (so what's saved without customizing follows the device's language) */
  function isFactoryName(key, text, i) {
    var t = String(text).toLowerCase();
    return LP.i18n.variantes(VOCABULARY_KEYS[key][i]).some(function (v) {
      return v.toLowerCase() === t;
    });
  }
  /** [key, name, help, depends on] */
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
  /** [key, name] — which data of each stop the driver sees. By default all but the products. */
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

  /* ---------- factory values ---------- */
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
    LP.pers.FACTORY = FACTORY;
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
  /** Simple Spanish plural of the first word ("Punto de venta" → "Puntos de venta"). */
  function pluralize(text) {
    var t = clear(text),
      i = t.indexOf(" "),
      w = i < 0 ? t : t.slice(0, i),
      rest = i < 0 ? "" : t.slice(i),
      p;
    if (!w) return t;
    if (!esEs()) {
      // English (and any other language: simple -s rule)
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

  /** Likely gender of a new word (can be corrected in the editor). */
  function likelyGender(s) {
    if (!esEs()) return "m";
    var w = minus(s.split(" ")[0]);
    return /(a|ción|sión|dad|tud|umbre)$/.test(w) && !/^(día|mapa|sistema|tema)$/.test(w) ? "f" : "m";
  }

  /* ---------- normalize: what's saved (partial, unknown or damaged) → complete object ---------- */
  function esObj(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  /** Driver view: what's saved (partial or damaged) → complete { modo, campos }. Also works for the old config.vistas.ruta. */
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
  /* ---------- custom fields for customers and products ---------- */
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
  /** What's saved (partial or damaged) → valid { clientes: [...], productos: [...] }: unique ids, known label and type, up to MAX_FIELDS per list. The array order is the order in the forms. */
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
  /** What's sent to the server: without "campos" when there are none (so a company that doesn't use them uploads the same as always). */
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
      if (!s) return; // no singular: the factory one remains
      if (isFactoryName(x[0], s, 0) && (!p || isFactoryName(x[0], p, 1))) return; // the factory one (in any language) follows the current language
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
      // the chosen cards, in the chosen order; no repeats, nothing invented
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
  /** Merges a partial change on top of the current one and returns the complete, valid object. */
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
  /** Is it the factory one? (so a company that never customized anything isn't uploaded to the server) */
  function isFactory(raw) {
    return JSON.stringify(normalize(raw)) === JSON.stringify(FACTORY);
  }

  /* ---------- in-memory state: built once ---------- */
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
    if (!modulesOf.entregas) modulesOf.camiones = false; // a truck only makes sense with deliveries
    if (!modulesOf.inventario) modulesOf.bloquearSinExistencias = false;
  }
  build(normalize(null));

  /** Reads config.personalizacion again. Cheap: if it didn't change it does nothing. Returns true if it changed. */
  function refresh() {
    var raw = LP.datos && LP.datos.config ? LP.datos.config().personalizacion : undefined,
      f = JSON.stringify(raw === undefined ? null : raw);
    if (f === signature) return false;
    signature = f;
    build(normalize(raw));
    applyLook();
    return true;
  }
  /** Goes back to the factory customization (when entering another company nothing of the previous one may remain). */
  function restart() {
    signature = null;
    build(normalize(null));
    applyLook();
  }

  /** Theme and typography on <html> (the rules are in css/settings.css). */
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
  /** Live preview (without saving). Pass null to go back to what's saved. */
  function lookPreview(a) {
    applyLook(a || undefined);
  }

  /* ---------- queries (fast: they only read tables) ---------- */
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
   * Driver view. config.personalizacion.vistas.ruta wins; if the company never customized it but has the old config.vistas.ruta
   * (PR #17), that's respected; if there's neither, the factory one. A copy is returned: whoever receives it doesn't alter what's saved.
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
   * Name of a business concept. Without options: lowercase singular ("cliente").
   *   plural: true → "clientes"; mayus: true → "Cliente" (initial), "todo" → "CLIENTE";
   *   art: "el" | "un" | "del" → "el cliente", "una tienda", "de la tienda" (agrees in gender and number).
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
  /** "Nuevo cliente" / "Nueva tienda" (the adjective agrees). */
  function newOne(key, o) {
    var f = shapes[key];
    o = o || {};
    if (!esEs()) return (o.mayus === false ? "new " : "New ") + voc(key);
    return (o.mayus === false ? "nuevo" : "Nuevo").replace(/o$/, f && f.g === "f" ? "a" : "o") + " " + voc(key);
  }
  function withGender(key) {
    return shapes[key] ? shapes[key].g : "m";
  }

  applyLook(); // factory theme until the company's data arrives

  return {
    VERSION: VERSION,
    VOCABULARY: VOCABULARY,
    MODULES: MODULES,
    CARDS: CARDS,
    POS_VIEWS: POS_VIEWS,
    POS_ORDERS: POS_ORDERS,
    ROUTE_MODES: ROUTE_MODES,
    ROUTE_FIELDS: ROUTE_FIELDS,
    RECEIPT_FIELDS: RECEIPT_FIELDS,
    THEMES: THEMES,
    FONTS: FONTS,
    FACTORY: FACTORY,
    MAX_WORD: MAX_WORD,
    FIELD_TYPES: FIELD_TYPES,
    MAX_FIELDS: MAX_FIELDS,
    MAX_LABEL: MAX_LABEL,
    normalizeFields: normalizeFields,
    cleanLabel: cleanLabel,
    paraServidor: forServer,
    campos: function (ent) {
      return currentObj.campos[ent] || [];
    },
    defecto: fallbackValue,
    normalizar: normalize,
    fusionar: merge,
    esDeFabrica: isFactory,
    pluralize: pluralize,
    refrescar: refresh,
    reiniciar: restart,
    actual: function () {
      return currentObj;
    },
    applyLook: applyLook,
    lookPreview: lookPreview,
    modulo: module,
    blocksWithoutStock: blocksWithoutStock,
    posView: posView,
    modoToque: tapMode,
    routeView: routeView,
    normalizeRoute: normalizeRoute,
    tarjetasInicio: homeCards,
    recibo: receipt,
    voc: voc,
    nuevo: newOne,
    genero: withGender,
  };
})();

/** LP.voc("cliente") · LP.voc("cliente", { plural: true, mayus: true }) · LP.voc("ruta", { art: "la" }) — see LP.pers.voc */
LP.voc = LP.pers.voc;
LP.voc.nuevo = LP.pers.nuevo;
