// @ts-check
/* =====================================================================
   03-i18n.js — Interface languages (LP.t and LP.i18n)
   The MAIN language is English (owner's decision, Nov 21 2026); Spanish is a translation the
   person chooses. Adding a language = a js/i18n/<code>.js file with LP.i18n.registrar(code, name, {...})
   and listing it in index.html and in sw.js (see CONTRIBUTING.md, "Languages").

   API (contract, don't change without notice):
     LP.t(clave, params)           → text in the current language. {nombre} is filled with params.nombre.
                                      If missing in the current language it uses English; if missing there too, returns the key.
     LP.t.plural(clave, n, params) → picks key + ".one" / ".other" (and ".zero" if it exists and n === 0; also ".two", ".few", ".many"
                                      by the language's Intl.PluralRules). {n} is filled only with n (formatted). If
                                      key.one/key.other don't exist it uses the key alone.
     LP.t.tiene(clave)             → true if the key exists in the current language or in English.
     LP.i18n.idioma()              → current code ("en", "es"…).
     LP.i18n.cambiar(codigo, opc)  → saves the "idioma" preference (LP.prefs: in Supabase with a session, in the tab's sessionStorage
                                      without one; opc.sinGuardar applies it without saving), updates <html lang>, the static texts
                                      of index.html and redraws the current screen (LP.ui.refrescar).
     LP.i18n.disponibles()         → [{ code: "en", nombre: "English" }, { code: "es", nombre: "Español" }]
     LP.i18n.registrar(codigo, nombre, dic)  → adds/merges a flat dictionary { "key": "text" } (the special key "_locale"
                                      sets the Intl locale; by default en → en-US, es → es-US, other → the same code).
     LP.i18n.agregar(prefijo, { en: {...}, es: {...} }) → merges a module's block at run time. If the keys already carry
                                      the prefix ("a11y.titulo") they're used as is; otherwise prefix + "." is prepended.
     LP.i18n.locale()              → "en-US" / "es-US" (for Intl).
     LP.i18n.vivo(fn)              → builds a table with texts (array/object) and rebuilds it in place when the language changes.
     LP.i18n.valor(v)              → label of a data value in Spanish ("Pagado"): uses the key val.<value> if it exists.
     LP.i18n.variantes(clave)      → that key's texts in every language.
     LP.i18n.alCambiar(fn)         → fn(code) when the language changes (modules that cache texts rebuild them).
   Initial language: the one chosen in this tab before entering (sessionStorage) → if none, English (not guessed from the browser:
   owner's decision). On entering, LP.prefs applies the person's saved language.
   Dictionaries are data: product names, customer names and technical values are never translated.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

/**
 * A language's flat dictionary: key → text. The special key "_locale" sets the Intl locale.
 * @typedef {Record<string, string>} Diccionario
 */
/**
 * Values to fill {name} in a text: each one goes through String(); with null or undefined the slot stays as is.
 * @typedef {Record<string, unknown>} Parametros
 */
/**
 * A language from the disponibles() list.
 * @typedef {{ code: string, nombre: string }} IdiomaDisponible
 */

LP.i18n = (function () {
  "use strict";
  var KEY = "idioma";
  var MAIN = "en";
  var /** @type {Record<string, Diccionario>} dictionaries by language code */
    dicts = {},
    /** @type {Record<string, string>} visible name of each language, by code */
    names = {},
    current = MAIN,
    /** @type {Array<(codigo: string) => void>} */
    listeners = [],
    /** @type {Record<string, Intl.PluralRules>} cache by locale */
    rules = {};

  /* Test hook (like LP_SIN_SW): window.LP_IDIOMA_INICIAL only applies while the tab hasn't chosen a language. */
  /**
   * @returns {string|null} the code chosen in this tab before entering (or the test hook's); null if there is none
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
   * @param {string} v language code to save as the person's preference (or the tab's, without a session)
   * @returns {void}
   */
  function savePreference(v) {
    if (!LP.prefs) return;
    LP.prefs.guardar(KEY, v).catch(function () {
      /* LP.prefs gives the notice; the language stays applied on screen */
    });
  }

  /**
   * @param {string|null|undefined} code lowercased; empty or null: does nothing
   * @param {string|null} [name] visible name; if missing the previous one is kept (or the code remains)
   * @param {Diccionario|null} [dict] merged with what's already registered for that code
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
    // if the language the device had already chosen is registered, it becomes the current one
    if (code === savedWithoutSession()) current = code;
  }

  /**
   * @param {string|null|undefined} prefix empty or null: keys are used as is
   * @param {Record<string, Diccionario|null|undefined>|null} [block] one dictionary per language code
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
   * @returns {string|undefined} the text in the current language or, if missing, in the main one; undefined if it exists in neither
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
   * @returns {string} the filled-in text; the key itself if it exists neither in the current language nor in the main one
   */
  function t(key, params) {
    var x = search(key);
    return x === undefined ? String(key) : fill(x, params);
  }

  /**
   * @param {number} n
   * @returns {Intl.LDMLPluralRule} plural category of the current language ("one", "other"…); without Intl.PluralRules, "one" only for 1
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
   * @param {string} key base key: ".zero", ".one", ".other"… is appended
   * @param {number} n amount that decides the form; fills {n} already formatted if params doesn't carry n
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
   * @returns {boolean} true if it exists in the current language or in the main one
   */
  t.tiene = function (key) {
    return search(key) !== undefined;
  };

  /**
   * @returns {string} locale for Intl ("en-US", "es-US"…)
   */
  function locale() {
    var d = dicts[current];
    if (d && d._locale) return d._locale;
    return current === "en" ? "en-US" : current === "es" ? "es-US" : current;
  }
  /**
   * @param {number} n
   * @param {Intl.NumberFormatOptions} [options]
   * @returns {string} n in the current locale's format; String(n) if Intl fails
   */
  function numberFormat(n, options) {
    try {
      return new Intl.NumberFormat(locale(), options).format(n);
    } catch (e) {
      return String(n);
    }
  }

  /**
   * @returns {string} current language code
   */
  function language() {
    return current;
  }
  /**
   * @returns {Array<IdiomaDisponible>} the main language first; the rest by code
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
   * Static texts of index.html: data-i18n="key" (content), data-i18n-attr="attribute:key;attribute:key".
   * @param {ParentNode|null} [root] where to look; the whole document by default
   * @returns {void}
   */
  function applyDOM(root) {
    if (typeof document === "undefined") return;
    root = root || document;
    /** @type {NodeListOf<Element>|Array<Element>} empty if root can't search */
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
   * @param {string|null|undefined} code lowercased
   * @param {{ sinGuardar?: boolean }} [opts] sinGuardar: apply what's already saved (used by LP.prefs on entering)
   * @returns {boolean} false if that language isn't registered (changes nothing)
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
        /* no DOM */
      }
      listeners.slice().forEach(function (f) {
        try {
          f(code);
        } catch (e) {
          /* a broken listener doesn't stop the others */
        }
      });
      try {
        if (LP.ui && LP.ui.refrescar && document.getElementById("principal")) LP.ui.refrescar();
      } catch (e) {
        /* no screen yet */
      }
    }
    return true;
  }
  /**
   * @param {(codigo: string) => void} fn receives the new code; ignored if it isn't a function
   * @returns {void}
   */
  function onChange(fn) {
    if (typeof fn === "function") listeners.push(fn);
  }

  // initial language: the one chosen in this tab before entering; otherwise the main one. Only tests use LP_IDIOMA_INICIAL.
  (function () {
    var g = typeof window !== "undefined" ? window.LP_IDIOMA_INICIAL : null;
    current = savedWithoutSession() || g || MAIN;
  })();

  /* Tables with texts (option lists, menus, permissions…) built once on load: vivo(fn) returns the array or object
     built by fn() and REBUILDS IT IN PLACE every time the language changes (the same object, so nobody is left with old texts). */
  /**
   * @param {any} target array or object that is emptied and filled again (any: free shape, whatever each module builds)
   * @param {any} origin of the same kind as target: array if target is an array, object otherwise (any: same as target)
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
   * @param {() => T} fn builds the table; called again on every language change
   * @returns {T} what fn returned the first time; if it isn't an array or an object it's returned as is and not rebuilt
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
   * A key's texts in EVERY language (to accept CSV headers or words in any language).
   * @param {string} key
   * @returns {Array<string>} without repeats; empty if no language has it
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
   * Label for a data value the app stores in Spanish ("Pagado", "Efectivo"…): if there's "val.<value>" it translates it; otherwise it's left as is.
   * @param {unknown} v goes through String(); null or undefined count as ""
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
    MAIN: MAIN,
    CLAVE: KEY,
    idioma: language,
    cambiar: change,
    disponibles: available,
    registrar: register,
    agregar: add,
    locale: locale,
    alCambiar: onChange,
    applyDOM: applyDOM,
    numero: numberFormat,
    vivo: live,
    variantes: variants,
    valor: value,
    /**
     * tests only: a language's raw dictionary
     * @param {string} c language code
     * @returns {Diccionario|undefined} undefined if that language isn't registered
     */
    diccionario: function (c) {
      return dicts[c];
    },
  };
})();
