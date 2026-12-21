// @ts-check
/* =====================================================================
   03-i18n.js — Idiomas de la interfaz (LP.t y LP.i18n)
   El idioma PRINCIPAL es el inglés (decisión del dueño, 21 nov 2026); el español es una traducción que la
   persona elige. Agregar un idioma = un archivo js/i18n/<código>.js con LP.i18n.registrar(código, nombre, {...})
   y listarlo en index.html y en sw.js (ver CONTRIBUTING.md, "Idiomas").

   API (contrato, no cambiar sin avisar):
     LP.t(clave, params)           → texto en el idioma actual. {nombre} se rellena con params.nombre.
                                      Si falta en el idioma actual usa el inglés; si falta también, devuelve la clave.
     LP.t.plural(clave, n, params) → elige clave + ".one" / ".other" (y ".zero" si existe y n === 0; también ".two", ".few", ".many"
                                      según Intl.PluralRules del idioma). {n} se rellena solo con n (formateado). Si no existe
                                      clave.one/clave.other usa la clave sola.
     LP.t.tiene(clave)             → true si la clave existe en el idioma actual o en inglés.
     LP.i18n.idioma()              → código actual ("en", "es"…).
     LP.i18n.cambiar(codigo, opc)  → guarda la preferencia "idioma" (LP.prefs: en Supabase con sesión, en sessionStorage de la
                                      pestaña sin sesión; opc.sinGuardar la aplica sin guardar), actualiza <html lang>, los textos
                                      estáticos de index.html y vuelve a dibujar la pantalla actual (LP.ui.refrescar).
     LP.i18n.disponibles()         → [{ code: "en", nombre: "English" }, { code: "es", nombre: "Español" }]
     LP.i18n.registrar(codigo, nombre, dic)  → agrega/mezcla un diccionario plano { "clave": "texto" } (la clave especial "_locale"
                                      fija el locale de Intl; por defecto en → en-US, es → es-US, otro → el mismo código).
     LP.i18n.agregar(prefijo, { en: {...}, es: {...} }) → mezcla en tiempo de ejecución el bloque de un módulo. Si las claves ya traen
                                      el prefijo ("a11y.titulo") se usan tal cual; si no, se les antepone prefijo + ".".
     LP.i18n.locale()              → "en-US" / "es-US" (para Intl).
     LP.i18n.vivo(fn)              → arma una tabla con textos (arreglo/objeto) y la rehace en sitio al cambiar de idioma.
     LP.i18n.valor(v)              → etiqueta de un valor de datos en español ("Pagado"): usa la clave val.<valor> si existe.
     LP.i18n.variantes(clave)      → los textos de esa clave en todos los idiomas.
     LP.i18n.alCambiar(fn)         → fn(codigo) cuando cambia el idioma (los módulos que guardan textos en caché los rehacen).
   Idioma inicial: lo elegido en esta pestaña antes de entrar (sessionStorage) → si no hay, inglés (no se adivina por el navegador:
   decisión del dueño). Al entrar, LP.prefs aplica el idioma guardado de la persona.
   Los diccionarios son datos: nunca se traducen nombres de productos, clientes ni valores técnicos.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

/**
 * Diccionario plano de un idioma: clave → texto. La clave especial "_locale" fija el locale de Intl.
 * @typedef {Record<string, string>} Diccionario
 */
/**
 * Valores para rellenar {nombre} en un texto: cada uno se pasa por String(); con null o undefined el hueco queda como está.
 * @typedef {Record<string, unknown>} Parametros
 */
/**
 * Un idioma de la lista de disponibles().
 * @typedef {{ code: string, nombre: string }} IdiomaDisponible
 */

LP.i18n = (function () {
  "use strict";
  var KEY = "idioma";
  var MAIN = "en";
  var /** @type {Record<string, Diccionario>} diccionarios por código de idioma */
    dicts = {},
    /** @type {Record<string, string>} nombre visible de cada idioma, por código */
    names = {},
    current = MAIN,
    /** @type {Array<(codigo: string) => void>} */
    listeners = [],
    /** @type {Record<string, Intl.PluralRules>} caché por locale */
    rules = {};

  /* Gancho de pruebas (como LP_SIN_SW): window.LP_IDIOMA_INICIAL vale solo mientras la pestaña no haya elegido idioma. */
  /**
   * @returns {string|null} el código elegido en esta pestaña antes de entrar (o el del gancho de pruebas); null si no hay ninguno
   */
  function savedWithoutSession() {
    var v = null;
    try {
      v = LP.prefs ? LP.prefs.sesion(null).leer(KEY) : null;
    } catch (e) {
      v = null;
    }
    return (typeof v === "string" && v) || (typeof window !== "undefined" && window.LP_IDIOMA_INICIAL) || null;
  }
  /**
   * @param {string} v código de idioma a guardar como preferencia de la persona (o de la pestaña, sin sesión)
   * @returns {void}
   */
  function savePreference(v) {
    if (!LP.prefs) return;
    LP.prefs.guardar(KEY, v).catch(function () {
      /* el aviso lo da LP.prefs; el idioma queda aplicado en pantalla */
    });
  }

  /**
   * @param {string|null|undefined} code se pasa a minúsculas; vacío o nulo: no hace nada
   * @param {string|null} [name] nombre visible; si falta se conserva el que había (o queda el código)
   * @param {Diccionario|null} [dict] se mezcla con lo ya registrado para ese código
   * @returns {void}
   */
  function register(code, name, dict) {
    code = String(code || "").toLowerCase();
    if (!code) return;
    if (!dicts[code]) dicts[code] = {};
    if (name) names[code] = name;
    else if (!names[code]) names[code] = code;
    var d = dict || {};
    Object.keys(d).forEach(function (k) {
      dicts[code][k] = d[k];
    });
    // si se registra el idioma que el dispositivo ya había elegido, pasa a ser el actual
    if (code === savedWithoutSession()) current = code;
  }

  /**
   * @param {string|null|undefined} prefix vacío o nulo: las claves se usan tal cual
   * @param {Record<string, Diccionario|null|undefined>|null} [block] un diccionario por código de idioma
   * @returns {void}
   */
  function add(prefix, block) {
    var b = block || {};
    Object.keys(b).forEach(function (code) {
      var d = b[code] || {},
        /** @type {Diccionario} */
        o = {};
      Object.keys(d).forEach(function (k) {
        o[prefix && k.indexOf(prefix + ".") !== 0 && k.indexOf(".") < 0 ? prefix + "." + k : k] = d[k];
      });
      register(code, null, o);
    });
  }

  /**
   * @param {string} key
   * @returns {string|undefined} el texto en el idioma actual o, si falta, en el principal; undefined si no existe en ninguno
   */
  function search(key) {
    var d = dicts[current];
    if (d && Object.prototype.hasOwnProperty.call(d, key)) return d[key];
    d = dicts[MAIN];
    if (d && Object.prototype.hasOwnProperty.call(d, key)) return d[key];
    return undefined;
  }

  /**
   * @param {string} text
   * @param {Parametros|null} [params]
   * @returns {string}
   */
  function fill(text, params) {
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, function (all, name) {
      var v = params[name];
      return v === undefined || v === null ? all : String(v);
    });
  }

  /**
   * @param {string} key
   * @param {Parametros|null} [params]
   * @returns {string} el texto ya rellenado; la propia clave si no existe en el idioma actual ni en el principal
   */
  function t(key, params) {
    var x = search(key);
    return x === undefined ? String(key) : fill(x, params);
  }

  /**
   * @param {number} n
   * @returns {Intl.LDMLPluralRule} categoría de plural del idioma actual ("one", "other"…); sin Intl.PluralRules, "one" solo para 1
   */
  function category(n) {
    var loc = locale();
    try {
      if (typeof Intl !== "undefined" && Intl.PluralRules) {
        if (!rules[loc]) rules[loc] = new Intl.PluralRules(loc);
        return rules[loc].select(n);
      }
    } catch (e) {
      /* abajo */
    }
    return n === 1 ? "one" : "other";
  }
  /**
   * @param {string} key clave base: se le agrega ".zero", ".one", ".other"…
   * @param {number} n cantidad que decide la forma; rellena {n} ya formateada si params no trae n
   * @param {Parametros|null} [params]
   * @returns {string}
   */
  t.plural = function (key, n, params) {
    var p = Object.assign({}, params || {});
    if (p.n === undefined) p.n = numberFormat(n);
    var cat = n === 0 && search(key + ".zero") !== undefined ? "zero" : category(n);
    var k = key + "." + cat;
    if (search(k) === undefined) k = key + ".other";
    if (search(k) === undefined) k = key;
    return t(k, p);
  };
  /**
   * @param {string} key
   * @returns {boolean} true si existe en el idioma actual o en el principal
   */
  t.tiene = function (key) {
    return search(key) !== undefined;
  };

  /**
   * @returns {string} locale para Intl ("en-US", "es-US"…)
   */
  function locale() {
    var d = dicts[current];
    if (d && d._locale) return d._locale;
    return current === "en" ? "en-US" : current === "es" ? "es-US" : current;
  }
  /**
   * @param {number} n
   * @param {Intl.NumberFormatOptions} [options]
   * @returns {string} n con el formato del locale actual; String(n) si Intl falla
   */
  function numberFormat(n, options) {
    try {
      return new Intl.NumberFormat(locale(), options).format(n);
    } catch (e) {
      return String(n);
    }
  }

  /**
   * @returns {string} código del idioma actual
   */
  function language() {
    return current;
  }
  /**
   * @returns {Array<IdiomaDisponible>} el idioma principal primero; los demás por código
   */
  function available() {
    return Object.keys(dicts)
      .sort(function (a, b) {
        return a === MAIN ? -1 : b === MAIN ? 1 : a < b ? -1 : 1;
      })
      .map(function (c) {
        return { code: c, nombre: names[c] || c };
      });
  }

  /**
   * Textos estáticos de index.html: data-i18n="clave" (contenido), data-i18n-attr="atributo:clave;atributo:clave".
   * @param {ParentNode|null} [root] dónde buscar; por defecto todo el documento
   * @returns {void}
   */
  function applyDOM(root) {
    if (typeof document === "undefined") return;
    root = root || document;
    /** @type {NodeListOf<Element>|Array<Element>} vacío si raiz no sabe buscar */
    var q = root.querySelectorAll ? root.querySelectorAll("[data-i18n],[data-i18n-attr]") : [];
    for (var i = 0; i < q.length; i++) {
      var el = q[i],
        c = el.getAttribute("data-i18n");
      if (c) el.textContent = t(c);
      var a = el.getAttribute("data-i18n-attr");
      if (a)
        a.split(";").forEach(function (par) {
          var m = par.split(":");
          if (m.length === 2) el.setAttribute(m[0].trim(), t(m[1].trim()));
        });
    }
    if (document.documentElement) document.documentElement.setAttribute("lang", current);
  }

  /**
   * @param {string|null|undefined} code se pasa a minúsculas
   * @param {{ sinGuardar?: boolean }} [opts] sinGuardar: aplicar lo que ya está guardado (lo usa LP.prefs al entrar)
   * @returns {boolean} false si ese idioma no está registrado (no cambia nada)
   */
  function change(code, opts) {
    code = String(code || "").toLowerCase();
    if (!dicts[code]) return false;
    var cambio = code !== current;
    current = code;
    if (!(opts && opts.sinGuardar)) savePreference(code);
    applyDOM();
    if (cambio) {
      try {
        if (typeof document !== "undefined" && typeof CustomEvent === "function")
          document.dispatchEvent(new CustomEvent("lp:idioma", { detail: { idioma: code } }));
      } catch (e) {
        /* sin DOM */
      }
      listeners.slice().forEach(function (f) {
        try {
          f(code);
        } catch (e) {
          /* un oyente roto no frena a los demás */
        }
      });
      try {
        if (LP.ui && LP.ui.refrescar && document.getElementById("principal")) LP.ui.refrescar();
      } catch (e) {
        /* aún sin pantalla */
      }
    }
    return true;
  }
  /**
   * @param {(codigo: string) => void} fn recibe el código nuevo; si no es una función se ignora
   * @returns {void}
   */
  function onChange(fn) {
    if (typeof fn === "function") listeners.push(fn);
  }

  // idioma inicial: lo elegido en esta pestaña antes de entrar; si no, el principal. LP_IDIOMA_INICIAL solo lo usan las pruebas.
  (function () {
    var g = typeof window !== "undefined" ? window.LP_IDIOMA_INICIAL : null;
    current = savedWithoutSession() || g || MAIN;
  })();

  /* Tablas con textos (listas de opciones, menús, permisos…) que se arman una vez al cargar: vivo(fn) devuelve el arreglo u objeto
     que arma fn() y lo REHACE EN SITIO cada vez que cambia el idioma (el mismo objeto, así nadie queda con textos viejos). */
  /**
   * @param {any} target arreglo u objeto que se vacía y se vuelve a llenar (any: forma libre, la que arme cada módulo)
   * @param {any} origin de la misma clase que destino: arreglo si destino es arreglo, objeto si no (any: igual que destino)
   * @returns {void}
   */
  function rellenar(target, origin) {
    if (Array.isArray(target)) {
      target.length = 0;
      origin.forEach(
        /** @param {unknown} x */ function (x) {
          target.push(x);
        }
      );
    } else {
      Object.keys(target).forEach(function (k) {
        delete target[k];
      });
      Object.keys(origin).forEach(function (k) {
        target[k] = origin[k];
      });
    }
  }
  /**
   * @template T
   * @param {() => T} fn arma la tabla; se vuelve a llamar en cada cambio de idioma
   * @returns {T} lo que devolvió fn la primera vez; si no es un arreglo ni un objeto se devuelve tal cual y no se rehace
   */
  function live(fn) {
    var v = fn();
    if (!v || typeof v !== "object") return v;
    onChange(function () {
      rellenar(v, fn());
    });
    return v;
  }
  /**
   * Los textos de una clave en TODOS los idiomas (para aceptar encabezados de CSV o palabras en cualquier idioma).
   * @param {string} key
   * @returns {Array<string>} sin repetidos; vacío si ningún idioma la tiene
   */
  function variants(key) {
    /** @type {Array<string>} */
    var r = [];
    Object.keys(dicts).forEach(function (c) {
      var x = dicts[c][key];
      if (x !== undefined && r.indexOf(x) < 0) r.push(x);
    });
    return r;
  }
  /**
   * Etiqueta para un valor de datos que la app guarda en español ("Pagado", "Efectivo"…): si hay "val.<valor>" lo traduce; si no, lo deja igual.
   * @param {unknown} v se pasa por String(); null o undefined cuentan como ""
   * @returns {string}
   */
  function value(v) {
    var k =
      "val." +
      String(v === undefined || v === null ? "" : v)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
    return k !== "val." && search(k) !== undefined ? t(k) : v === undefined || v === null ? "" : String(v);
  }

  t.val = value;
  LP.t = t;
  return {
    PRINCIPAL: MAIN,
    CLAVE: KEY,
    idioma: language,
    cambiar: change,
    disponibles: available,
    registrar: register,
    agregar: add,
    locale: locale,
    alCambiar: onChange,
    aplicarDOM: applyDOM,
    numero: numberFormat,
    vivo: live,
    variantes: variants,
    valor: value,
    /**
     * solo pruebas: diccionario crudo de un idioma
     * @param {string} c código de idioma
     * @returns {Diccionario|undefined} undefined si ese idioma no está registrado
     */
    diccionario: function (c) {
      return dicts[c];
    },
  };
})();
