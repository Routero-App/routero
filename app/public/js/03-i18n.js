// @ts-check
/* =====================================================================
   03-i18n.js — Idiomas de la interfaz (LP.t y LP.i18n)
   El idioma PRINCIPAL es el inglés (decisión del dueño, 21 nov 2026); el español es una traducción que la
   persona elige. Agregar un idioma = un archivo js/i18n/<código>.js con LP.i18n.registrar(código, nombre, {...})
   y listarlo en index.html y en sw.js (ver CONTRIBUIR.md, "Idiomas").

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
  var CLAVE = "idioma";
  var PRINCIPAL = "en";
  var /** @type {Record<string, Diccionario>} diccionarios por código de idioma */
    dics = {},
    /** @type {Record<string, string>} nombre visible de cada idioma, por código */
    nombres = {},
    actual = PRINCIPAL,
    /** @type {Array<(codigo: string) => void>} */
    oyentes = [],
    /** @type {Record<string, Intl.PluralRules>} caché por locale */
    reglas = {};

  /* Gancho de pruebas (como LP_SIN_SW): window.LP_IDIOMA_INICIAL vale solo mientras la pestaña no haya elegido idioma. */
  /**
   * @returns {string|null} el código elegido en esta pestaña antes de entrar (o el del gancho de pruebas); null si no hay ninguno
   */
  function guardadoSinSesion() {
    var v = null;
    try {
      v = LP.prefs ? LP.prefs.sesion(null).leer(CLAVE) : null;
    } catch (e) {
      v = null;
    }
    return (typeof v === "string" && v) || (typeof window !== "undefined" && window.LP_IDIOMA_INICIAL) || null;
  }
  /**
   * @param {string} v código de idioma a guardar como preferencia de la persona (o de la pestaña, sin sesión)
   * @returns {void}
   */
  function guardarPreferencia(v) {
    if (!LP.prefs) return;
    LP.prefs.guardar(CLAVE, v).catch(function () {
      /* el aviso lo da LP.prefs; el idioma queda aplicado en pantalla */
    });
  }

  /**
   * @param {string|null|undefined} codigo se pasa a minúsculas; vacío o nulo: no hace nada
   * @param {string|null} [nombre] nombre visible; si falta se conserva el que había (o queda el código)
   * @param {Diccionario|null} [dic] se mezcla con lo ya registrado para ese código
   * @returns {void}
   */
  function registrar(codigo, nombre, dic) {
    codigo = String(codigo || "").toLowerCase();
    if (!codigo) return;
    if (!dics[codigo]) dics[codigo] = {};
    if (nombre) nombres[codigo] = nombre;
    else if (!nombres[codigo]) nombres[codigo] = codigo;
    var d = dic || {};
    Object.keys(d).forEach(function (k) {
      dics[codigo][k] = d[k];
    });
    // si se registra el idioma que el dispositivo ya había elegido, pasa a ser el actual
    if (codigo === guardadoSinSesion()) actual = codigo;
  }

  /**
   * @param {string|null|undefined} prefijo vacío o nulo: las claves se usan tal cual
   * @param {Record<string, Diccionario|null|undefined>|null} [bloque] un diccionario por código de idioma
   * @returns {void}
   */
  function agregar(prefijo, bloque) {
    var b = bloque || {};
    Object.keys(b).forEach(function (cod) {
      var d = b[cod] || {},
        /** @type {Diccionario} */
        o = {};
      Object.keys(d).forEach(function (k) {
        o[prefijo && k.indexOf(prefijo + ".") !== 0 && k.indexOf(".") < 0 ? prefijo + "." + k : k] = d[k];
      });
      registrar(cod, null, o);
    });
  }

  /**
   * @param {string} clave
   * @returns {string|undefined} el texto en el idioma actual o, si falta, en el principal; undefined si no existe en ninguno
   */
  function buscar(clave) {
    var d = dics[actual];
    if (d && Object.prototype.hasOwnProperty.call(d, clave)) return d[clave];
    d = dics[PRINCIPAL];
    if (d && Object.prototype.hasOwnProperty.call(d, clave)) return d[clave];
    return undefined;
  }

  /**
   * @param {string} texto
   * @param {Parametros|null} [params]
   * @returns {string}
   */
  function llenar(texto, params) {
    if (!params) return texto;
    return texto.replace(/\{(\w+)\}/g, function (todo, nombre) {
      var v = params[nombre];
      return v === undefined || v === null ? todo : String(v);
    });
  }

  /**
   * @param {string} clave
   * @param {Parametros|null} [params]
   * @returns {string} el texto ya rellenado; la propia clave si no existe en el idioma actual ni en el principal
   */
  function t(clave, params) {
    var x = buscar(clave);
    return x === undefined ? String(clave) : llenar(x, params);
  }

  /**
   * @param {number} n
   * @returns {Intl.LDMLPluralRule} categoría de plural del idioma actual ("one", "other"…); sin Intl.PluralRules, "one" solo para 1
   */
  function categoria(n) {
    var loc = locale();
    try {
      if (typeof Intl !== "undefined" && Intl.PluralRules) {
        if (!reglas[loc]) reglas[loc] = new Intl.PluralRules(loc);
        return reglas[loc].select(n);
      }
    } catch (e) {
      /* abajo */
    }
    return n === 1 ? "one" : "other";
  }
  /**
   * @param {string} clave clave base: se le agrega ".zero", ".one", ".other"…
   * @param {number} n cantidad que decide la forma; rellena {n} ya formateada si params no trae n
   * @param {Parametros|null} [params]
   * @returns {string}
   */
  t.plural = function (clave, n, params) {
    var p = Object.assign({}, params || {});
    if (p.n === undefined) p.n = formatoNumero(n);
    var cat = n === 0 && buscar(clave + ".zero") !== undefined ? "zero" : categoria(n);
    var k = clave + "." + cat;
    if (buscar(k) === undefined) k = clave + ".other";
    if (buscar(k) === undefined) k = clave;
    return t(k, p);
  };
  /**
   * @param {string} clave
   * @returns {boolean} true si existe en el idioma actual o en el principal
   */
  t.tiene = function (clave) {
    return buscar(clave) !== undefined;
  };

  /**
   * @returns {string} locale para Intl ("en-US", "es-US"…)
   */
  function locale() {
    var d = dics[actual];
    if (d && d._locale) return d._locale;
    return actual === "en" ? "en-US" : actual === "es" ? "es-US" : actual;
  }
  /**
   * @param {number} n
   * @param {Intl.NumberFormatOptions} [opciones]
   * @returns {string} n con el formato del locale actual; String(n) si Intl falla
   */
  function formatoNumero(n, opciones) {
    try {
      return new Intl.NumberFormat(locale(), opciones).format(n);
    } catch (e) {
      return String(n);
    }
  }

  /**
   * @returns {string} código del idioma actual
   */
  function idioma() {
    return actual;
  }
  /**
   * @returns {Array<IdiomaDisponible>} el idioma principal primero; los demás por código
   */
  function disponibles() {
    return Object.keys(dics)
      .sort(function (a, b) {
        return a === PRINCIPAL ? -1 : b === PRINCIPAL ? 1 : a < b ? -1 : 1;
      })
      .map(function (c) {
        return { code: c, nombre: nombres[c] || c };
      });
  }

  /**
   * Textos estáticos de index.html: data-i18n="clave" (contenido), data-i18n-attr="atributo:clave;atributo:clave".
   * @param {ParentNode|null} [raiz] dónde buscar; por defecto todo el documento
   * @returns {void}
   */
  function aplicarDOM(raiz) {
    if (typeof document === "undefined") return;
    raiz = raiz || document;
    /** @type {NodeListOf<Element>|Array<Element>} vacío si raiz no sabe buscar */
    var q = raiz.querySelectorAll ? raiz.querySelectorAll("[data-i18n],[data-i18n-attr]") : [];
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
    if (document.documentElement) document.documentElement.setAttribute("lang", actual);
  }

  /**
   * @param {string|null|undefined} codigo se pasa a minúsculas
   * @param {{ sinGuardar?: boolean }} [opc] sinGuardar: aplicar lo que ya está guardado (lo usa LP.prefs al entrar)
   * @returns {boolean} false si ese idioma no está registrado (no cambia nada)
   */
  function cambiar(codigo, opc) {
    codigo = String(codigo || "").toLowerCase();
    if (!dics[codigo]) return false;
    var cambio = codigo !== actual;
    actual = codigo;
    if (!(opc && opc.sinGuardar)) guardarPreferencia(codigo);
    aplicarDOM();
    if (cambio) {
      try {
        if (typeof document !== "undefined" && typeof CustomEvent === "function")
          document.dispatchEvent(new CustomEvent("lp:idioma", { detail: { idioma: codigo } }));
      } catch (e) {
        /* sin DOM */
      }
      oyentes.slice().forEach(function (f) {
        try {
          f(codigo);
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
  function alCambiar(fn) {
    if (typeof fn === "function") oyentes.push(fn);
  }

  // idioma inicial: lo elegido en esta pestaña antes de entrar; si no, el principal. LP_IDIOMA_INICIAL solo lo usan las pruebas.
  (function () {
    var g = typeof window !== "undefined" ? window.LP_IDIOMA_INICIAL : null;
    actual = guardadoSinSesion() || g || PRINCIPAL;
  })();

  /* Tablas con textos (listas de opciones, menús, permisos…) que se arman una vez al cargar: vivo(fn) devuelve el arreglo u objeto
     que arma fn() y lo REHACE EN SITIO cada vez que cambia el idioma (el mismo objeto, así nadie queda con textos viejos). */
  /**
   * @param {any} destino arreglo u objeto que se vacía y se vuelve a llenar (any: forma libre, la que arme cada módulo)
   * @param {any} origen de la misma clase que destino: arreglo si destino es arreglo, objeto si no (any: igual que destino)
   * @returns {void}
   */
  function rellenar(destino, origen) {
    if (Array.isArray(destino)) {
      destino.length = 0;
      origen.forEach(
        /** @param {unknown} x */ function (x) {
          destino.push(x);
        }
      );
    } else {
      Object.keys(destino).forEach(function (k) {
        delete destino[k];
      });
      Object.keys(origen).forEach(function (k) {
        destino[k] = origen[k];
      });
    }
  }
  /**
   * @template T
   * @param {() => T} fn arma la tabla; se vuelve a llamar en cada cambio de idioma
   * @returns {T} lo que devolvió fn la primera vez; si no es un arreglo ni un objeto se devuelve tal cual y no se rehace
   */
  function vivo(fn) {
    var v = fn();
    if (!v || typeof v !== "object") return v;
    alCambiar(function () {
      rellenar(v, fn());
    });
    return v;
  }
  /**
   * Los textos de una clave en TODOS los idiomas (para aceptar encabezados de CSV o palabras en cualquier idioma).
   * @param {string} clave
   * @returns {Array<string>} sin repetidos; vacío si ningún idioma la tiene
   */
  function variantes(clave) {
    /** @type {Array<string>} */
    var r = [];
    Object.keys(dics).forEach(function (c) {
      var x = dics[c][clave];
      if (x !== undefined && r.indexOf(x) < 0) r.push(x);
    });
    return r;
  }
  /**
   * Etiqueta para un valor de datos que la app guarda en español ("Pagado", "Efectivo"…): si hay "val.<valor>" lo traduce; si no, lo deja igual.
   * @param {unknown} v se pasa por String(); null o undefined cuentan como ""
   * @returns {string}
   */
  function valor(v) {
    var k =
      "val." +
      String(v === undefined || v === null ? "" : v)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
    return k !== "val." && buscar(k) !== undefined ? t(k) : v === undefined || v === null ? "" : String(v);
  }

  t.val = valor;
  LP.t = t;
  return {
    PRINCIPAL: PRINCIPAL,
    CLAVE: CLAVE,
    idioma: idioma,
    cambiar: cambiar,
    disponibles: disponibles,
    registrar: registrar,
    agregar: agregar,
    locale: locale,
    alCambiar: alCambiar,
    aplicarDOM: aplicarDOM,
    numero: formatoNumero,
    vivo: vivo,
    variantes: variantes,
    valor: valor,
    /**
     * solo pruebas: diccionario crudo de un idioma
     * @param {string} c código de idioma
     * @returns {Diccionario|undefined} undefined si ese idioma no está registrado
     */
    diccionario: function (c) {
      return dics[c];
    },
  };
})();
