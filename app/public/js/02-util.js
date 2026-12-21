// @ts-check
/* =====================================================================
   02-util.js — Utilidades generales (sin dependencias)
   Todo vive en LP.util. Dinero SIEMPRE en centavos enteros.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.util = (function () {
  "use strict";

  /**
   * Identificador único corto (no se usa para tickets: esos son correlativos).
   * @param {string|null} [prefix]
   * @returns {string}
   */
  function id(prefix) {
    var t = Date.now().toString(36);
    var r = Math.random().toString(36).slice(2, 8);
    return (prefix || "") + t + r;
  }

  /**
   * Escapa texto para meterlo en HTML. Úsalo SIEMPRE con datos del usuario.
   * @param {unknown} v  Cualquier valor: null y undefined dan ""; lo demás se convierte con String().
   * @returns {string}
   */
  function esc(v) {
    if (v === null || v === undefined) return "";
    return String(v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* ---------------- Dinero ---------------- */

  /* Formateadores de Intl (uno por locale: es-US y en-US dan "$1,234.56" y "-$1.00"; si Intl no está, queda el armado a mano). */
  /**
   * Caché por "tipo|locale"; null = Intl no pudo crear ese formateador.
   * @type {Record<string, Intl.NumberFormat|Intl.DateTimeFormat|null>}
   */
  var cacheIntl = {};
  /**
   * @overload
   * @param {"dinero"} type
   * @returns {Intl.NumberFormat|null}
   */
  /**
   * @overload
   * @param {"hora"} type
   * @param {Intl.DateTimeFormatOptions} opts
   * @returns {Intl.DateTimeFormat|null}
   */
  /**
   * Formateador de Intl para el idioma actual; null si no hay Intl o no se pudo crear.
   * @param {string} type  "dinero" da un NumberFormat en USD; cualquier otro, un DateTimeFormat con opc.
   * @param {Intl.DateTimeFormatOptions} [opts]  Sólo cuentan las de la primera llamada por tipo e idioma: la caché no las distingue.
   * @returns {Intl.NumberFormat|Intl.DateTimeFormat|null}
   */
  function intl(type, opts) {
    if (typeof Intl === "undefined") return null;
    var loc = LP.i18n.locale(),
      k = type + "|" + loc;
    if (cacheIntl[k] === undefined) {
      try {
        cacheIntl[k] =
          type === "dinero"
            ? new Intl.NumberFormat(loc, { style: "currency", currency: "USD" })
            : new Intl.DateTimeFormat(loc, opts);
      } catch (e) {
        cacheIntl[k] = null;
      }
    }
    return cacheIntl[k];
  }
  /** @returns {Intl.NumberFormat|null} */
  function moneyFormat() {
    return intl("dinero");
  }
  /**
   * 123456 → "$1,234.56"; negativos "-$1.00".
   * @param {number|string|null|undefined} cents  Un texto numérico se convierte; null, undefined o algo no numérico cuentan como 0.
   * @returns {string}
   */
  function money(cents) {
    var c = Math.round(Number(cents) || 0);
    var fmt = moneyFormat();
    if (fmt) {
      var r = fmt.format(c / 100);
      return r === "-$0.00" ? "$0.00" : r;
    }
    var neg = c < 0;
    c = Math.abs(c);
    var integers = Math.floor(c / 100)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var dec = (c % 100).toString();
    if (dec.length < 2) dec = "0" + dec;
    return (neg ? "-$" : "$") + integers + "." + dec;
  }

  /**
   * Centavos → "1234.56" (para poner en un campo de texto).
   * @param {number|string|null|undefined} cents  Como en dinero(): lo que no sea numérico cuenta como 0.
   * @returns {string}
   */
  function centsToText(cents) {
    var c = Math.round(Number(cents) || 0);
    var neg = c < 0;
    c = Math.abs(c);
    var dec = (c % 100).toString();
    if (dec.length < 2) dec = "0" + dec;
    return (neg ? "-" : "") + Math.floor(c / 100) + "." + dec;
  }

  /**
   * Texto escrito por la persona → centavos enteros, sin pasar por coma flotante.
   * Acepta "$1,234.5", "12", ".5", "-3.25". Devuelve null si no es un número.
   * @param {string|number|null|undefined} text  Un número se toma como dólares: se multiplica por 100 y se redondea.
   * @returns {number|null}
   */
  function toCents(text) {
    if (typeof text === "number") return Math.round(text * 100);
    var s = String(text || "").replace(/[$,\s]/g, "");
    if (s === "") return null;
    var m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (m[2] === "" && (m[3] === undefined || m[3] === ""))) return null;
    var integers = parseInt(m[2] || "0", 10);
    var dec = (m[3] || "") + "00";
    var cent = integers * 100 + parseInt(dec.slice(0, 2), 10);
    // redondeo del tercer decimal (12.345 → 12.35)
    if (dec.length > 2 && parseInt(dec.charAt(2), 10) >= 5) cent += 1;
    return m[1] ? -cent : cent;
  }

  /**
   * Entero ≥ 0 desde texto ("12" → 12). Devuelve null si no es entero.
   * @param {string|number|null|undefined} text
   * @returns {number|null}
   */
  function toInteger(text) {
    var s = String(text === undefined || text === null ? "" : text).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return parseInt(s, 10);
  }

  /* ---------------- Texto / búsqueda ---------------- */

  /**
   * Minúsculas y sin acentos, para buscar sin importar tildes ni mayúsculas.
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function normalize(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  }

  /**
   * ¿El texto contiene todas las palabras de la consulta?
   * @param {string|null|undefined} text
   * @param {string|null|undefined} query  Vacía: coincide siempre.
   * @returns {boolean}
   */
  function matches(text, query) {
    var q = normalize(query);
    if (!q) return true;
    var t = normalize(text);
    return q.split(/\s+/).every(function (p) {
      return t.indexOf(p) >= 0;
    });
  }

  /**
   * "2155550142" / "+1 (215) 555-0142" → "215-555-0142". Si no son 10 dígitos lo deja igual.
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function phoneFormat(s) {
    var d = String(s || "").replace(/\D/g, "");
    if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
    if (d.length !== 10) return String(s || "").trim();
    return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
  }
  /**
   * Quita todo lo que no sea un dígito: "(215) 555-0142" → "2155550142".
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function digitsOnly(s) {
    return String(s || "").replace(/\D/g, "");
  }

  /* ---------------- Fechas ----------------
     Las ventas guardan la fecha en ISO (con hora). Las entregas guardan
     "YYYY-MM-DD" en hora local (el día del reparto). */

  /**
   * Dos dígitos: 5 → "05".
   * @param {number} n
   * @returns {string}
   */
  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  /**
   * Date → "YYYY-MM-DD" (hora local).
   * @param {Date|string|number|null} [d]  Fecha, texto ISO o milisegundos; sin ella, hoy.
   * @returns {string}
   */
  function dateKey(d) {
    d = d ? new Date(d) : new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  /** @returns {string} Hoy como "YYYY-MM-DD" (hora local). */
  function today() {
    return dateKey(new Date());
  }

  /**
   * "YYYY-MM-DD" → Date a mediodía local (evita saltos por horario de verano).
   * @param {string} key
   * @returns {Date}
   */
  function fromKey(key) {
    var p = String(key).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }

  /**
   * Suma n días (negativo: resta) a una fecha "YYYY-MM-DD".
   * @param {string} key
   * @param {number} n
   * @returns {string}
   */
  function addDays(key, n) {
    var d = fromKey(key);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }

  /**
   * 1 = lunes … 7 = domingo.
   * @param {string} key  "YYYY-MM-DD"
   * @returns {number}
   */
  function weekday(key) {
    var g = fromKey(key).getDay();
    return g === 0 ? 7 : g;
  }

  /* Días de reparto/laborales de la empresa (1 = lunes … 7 = domingo). Los fija LP.datos desde config.diasReparto. */
  var DEFAULT_DELIVERY_DAYS = [1, 2, 3, 4, 5, 6, 7]; // whole week by default (Nov 2026); each company turns off the days it does not deliver
  var currentDeliveryDays = DEFAULT_DELIVERY_DAYS.slice();
  /**
   * Lista de días tal como llega de la configuración: cada día es un número o un texto numérico ("6"), quizá repetido o fuera de 1–7.
   * @typedef {Array<number|string>} ListaDias
   */
  /**
   * Limpia una lista de días: enteros 1–7, sin repetir, ordenados. Lista vacía o inválida → lunes a domingo.
   * @param {ListaDias|null|undefined} list  Lo que no sea un arreglo cuenta como lista vacía.
   * @returns {number[]}
   */
  function normalizeDeliveryDays(list) {
    /** @type {number[]} */
    var r = [];
    (Array.isArray(list) ? list : []).forEach(function (d) {
      d = +d;
      if (d >= 1 && d <= 7 && Math.round(d) === d && r.indexOf(d) < 0) r.push(d);
    });
    r.sort(function (a, b) {
      return a - b;
    });
    return r.length ? r : DEFAULT_DELIVERY_DAYS.slice();
  }
  /**
   * Fija los días de reparto de la empresa (ya limpios) y devuelve una copia.
   * @param {ListaDias|null|undefined} list
   * @returns {number[]}
   */
  function setDeliveryDays(list) {
    currentDeliveryDays = normalizeDeliveryDays(list);
    return currentDeliveryDays.slice();
  }
  /** @returns {number[]} Copia de los días de reparto configurados. */
  function deliveryDays() {
    return currentDeliveryDays.slice();
  }
  /**
   * ¿Es día de reparto de la empresa? (lista opcional; si no, la configurada)
   * @param {string} key  "YYYY-MM-DD"
   * @param {ListaDias|null} [list]
   * @returns {boolean}
   */
  function isDeliveryDay(key, list) {
    return (list ? normalizeDeliveryDays(list) : currentDeliveryDays).indexOf(weekday(key)) >= 0;
  }

  /**
   * Próximo día hábil (según los días de reparto de la empresa; por defecto lunes a domingo) DESPUÉS de la fecha dada.
   * @param {string|null} [key]  "YYYY-MM-DD"; sin ella, hoy.
   * @param {ListaDias|null} [list]  Si se pasa, reemplaza a los días configurados.
   * @returns {string}
   */
  function nextBusinessDay(key, list) {
    var days = list ? normalizeDeliveryDays(list) : currentDeliveryDays;
    var c = addDays(key || today(), 1);
    for (var i = 0; i < 8 && days.indexOf(weekday(c)) < 0; i++) c = addDays(c, 1);
    return c;
  }

  /**
   * Nombres de los días por número (1 = lunes … 7 = domingo; el índice 0 queda vacío). Se rehacen solos al cambiar de idioma.
   * @type {string[]}
   */
  var DAYS = LP.i18n.vivo(function () {
    return [
      "",
      LP.t("util.1"),
      LP.t("util.2"),
      LP.t("util.3"),
      LP.t("util.4"),
      LP.t("util.5"),
      LP.t("util.6"),
      LP.t("util.7"),
    ];
  });
  /**
   * Como DIAS, con los nombres abreviados.
   * @type {string[]}
   */
  var SHORT_DAYS = LP.i18n.vivo(function () {
    return [
      "",
      LP.t("util.8"),
      LP.t("util.9"),
      LP.t("util.a"),
      LP.t("util.b"),
      LP.t("util.c"),
      LP.t("util.d"),
      LP.t("util.e"),
    ];
  });
  /**
   * Nombre del día en el idioma actual ("Lunes").
   * @param {number} n  1 = lunes … 7 = domingo; con otro valor devuelve "".
   * @returns {string}
   */
  function dayName(n) {
    return DAYS[n] || "";
  }
  /**
   * Nombre abreviado del día en el idioma actual ("Lun").
   * @param {number} n  1 = lunes … 7 = domingo; con otro valor devuelve "".
   * @returns {string}
   */
  function shortDayName(n) {
    return SHORT_DAYS[n] || "";
  }

  /**
   * "YYYY-MM-DD" → "11/12/2026"
   * @param {string|null|undefined} keyOrIso  Clave "YYYY-MM-DD" o fecha ISO con hora; vacía o ilegible devuelve "". Una clave fuera de rango no se rechaza: "2026-13-45" da "02/14/2027".
   * @returns {string}
   */
  function shortDate(keyOrIso) {
    if (!keyOrIso) return "";
    var d = /^\d{4}-\d{2}-\d{2}$/.test(keyOrIso) ? fromKey(keyOrIso) : new Date(keyOrIso);
    if (isNaN(d)) return "";
    return pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + "/" + d.getFullYear();
  }
  /**
   * ISO → "5:35 p.m."
   * @param {string|number|Date|undefined} iso  Lo que acepta new Date(); si no da una fecha válida (o falta) devuelve "".
   *   null no: new Date(null) es 1970-01-01 y saldría la hora de esa fecha.
   * @returns {string}
   */
  function time(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var fh = intl("hora", { hour: "numeric", minute: "2-digit" });
    if (fh) return fh.format(d);
    var h = d.getHours(),
      m = d.getMinutes();
    var pm = h >= 12;
    h = h % 12;
    if (h === 0) h = 12;
    return h + ":" + pad2(m) + (pm ? " p.m." : " a.m.");
  }
  /**
   * ISO → "11/12/2026 5:35 p.m."
   * @param {string|undefined} iso  Si falta o no es una fecha válida devuelve " " (las dos partes vacías).
   *   null no: la fecha saldría vacía pero la hora sería la de 1970-01-01 (ver hora).
   * @returns {string}
   */
  function dateTime(iso) {
    return shortDate(iso) + " " + time(iso);
  }

  /**
   * "YYYY-MM-DD" → "Jueves 11/13/2026"
   * @param {string} key
   * @returns {string}
   */
  function longDate(key) {
    return dayName(weekday(key)) + " " + shortDate(key);
  }

  /**
   * Días completos entre una fecha ISO y hoy.
   * @param {string|number|Date} iso  Lo que acepta new Date().
   * @returns {number}  Nunca negativo; NaN si la fecha no es válida.
   */
  function daysSince(iso) {
    var a = fromKey(dateKey(new Date(iso))),
      b = fromKey(today());
    // @ts-expect-error  Date - Date gives the milliseconds between the two (valueOf); TypeScript only accepts numbers in a subtraction
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  /* ---------------- CSV ---------------- */

  /** @typedef {","|";"|"\t"} SeparadorCSV */
  /**
   * Comilla que se abre y nunca se cierra, con la línea física donde se abrió.
   * @typedef {{ tipo: "comilla", linea: number }} ErrorCSV
   */

  /**
   * Separador de un CSV: se decide SOLO con la línea de encabezado (la primera con contenido) y fuera de comillas. Coma por defecto.
   * @param {string} text
   * @returns {SeparadorCSV}
   */
  function csvSeparator(text) {
    /**
     * Veces que aparece cada separador posible en el encabezado; se consulta con cualquier carácter del texto.
     * @type {Record<string, number>}
     */
    var accounts = { ",": 0, ";": 0, "\t": 0 },
      quotes = false,
      seen = false,
      fieldStart = true;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '"' && (quotes || fieldStart)) {
        quotes = !quotes;
        seen = true;
        fieldStart = false;
      } // una comilla solo abre comillas al INICIO del campo; en medio es texto
      else if (quotes) {
        seen = true;
      } else if (ch === "\n" || ch === "\r") {
        if (seen) break;
        fieldStart = true;
      } else if (accounts[ch] !== undefined) {
        accounts[ch]++;
        seen = true;
        fieldStart = true;
      } else {
        if (!/\s/.test(ch)) seen = true;
        fieldStart = false;
      }
    }
    /** @type {SeparadorCSV} */
    var sep = ",";
    if (accounts["\t"] > accounts[sep]) sep = "\t";
    if (accounts[";"] > accounts[sep]) sep = ";";
    return sep;
  }

  /** Convierte texto CSV a { filas, lineas, separador, error }.
      filas[i] = celdas del registro i; lineas[i] = número de línea FÍSICA (desde 1, contando líneas en blanco y saltos dentro de comillas)
      donde empieza ese registro. Los registros totalmente vacíos se omiten.
      error = null o { tipo: "comilla", linea } cuando una comilla se abre y nunca se cierra (el registro NO se agrega: no se traga el resto del archivo en silencio).
      @param {string|null|undefined} text  El BOM inicial, si lo trae, se descarta.
      @returns {{ filas: string[][], lineas: number[], separador: SeparadorCSV, error: ErrorCSV|null }} */
  function readCSVDetailed(text) {
    text = String(text || "").replace(/^\uFEFF/, "");
    var sep = csvSeparator(text);
    /** @type {string[][]} */
    var rows = [],
      /** @type {number[]} */
      lines = [],
      /** @type {string[]} */
      row = [],
      field = "",
      quotes = false,
      used = false,
      line = 1,
      home = 1,
      openingQuote = 0,
      /** @type {ErrorCSV|null} */
      error = null;
    function close() {
      row.push(field);
      field = "";
      if (
        row.some(function (x) {
          return x.trim() !== "";
        })
      ) {
        rows.push(row);
        lines.push(home);
      }
      row = [];
    }
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (quotes) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') {
            field += '"';
            i++;
          } else quotes = false;
        } else {
          if (ch === "\n" || (ch === "\r" && text.charAt(i + 1) !== "\n")) line++;
          field += ch;
        }
      } else if (ch === '"' && field === "" && !used) {
        quotes = true;
        used = true;
        openingQuote = line;
      } // solo al INICIO del campo; en medio es una comilla literal (Plate 12")
      else if (ch === sep) {
        row.push(field);
        field = "";
        used = false;
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
        close();
        used = false;
        line++;
        home = line;
      } else {
        field += ch;
        used = true;
      }
    }
    if (quotes) {
      error = { tipo: "comilla", linea: openingQuote };
      row = [];
      field = "";
    } else close();
    return { filas: rows, lineas: lines, separador: sep, error: error };
  }
  /**
   * Convierte texto CSV a filas (arreglos). Detecta separador , ; o tabulador. (Ver leerCSVDetallado para números de línea y errores.)
   * @param {string|null|undefined} text
   * @returns {string[][]}
   */
  function readCSV(text) {
    return readCSVDetailed(text).filas;
  }

  var MAX_CSV_BYTES = 5 * 1024 * 1024;
  var MAX_CSV_ROWS = 25000;
  var MAX_CSV_COLS = 120;
  var MAX_BACKUP_JSON_BYTES = 15 * 1024 * 1024;

  /**
   * Decodifica un fragmento de URL sin lanzar URIError si trae secuencias % truncadas o inválidas.
   * @param {unknown} s
   * @returns {string}
   */
  function safeDecodeURI(s) {
    if (s === null || s === undefined) return "";
    var txt = String(s);
    try {
      return decodeURIComponent(txt);
    } catch (e) {
      return txt;
    }
  }

  /**
   * Rechaza claves reservadas capaces de contaminar prototipos en objetos planos.
   * @param {unknown} k
   * @returns {boolean}
   */
  function safeKey(k) {
    return typeof k === "string" && k.length > 0 && k !== "__proto__" && k !== "constructor" && k !== "prototype";
  }

  /**
   * Verifica que una ruta interna para hash (#/...) sea segura y no inyecte parámetros de autenticación.
   * @param {unknown} v
   * @returns {string}
   */
  function safeHashRoute(v) {
    if (typeof v !== "string") return "/inicio";
    var clean = v.trim().replace(/^#/, "");
    if (!clean || clean.charAt(0) !== "/" || clean.indexOf("//") >= 0 || clean.indexOf("\\") >= 0) return "/inicio";
    if (/[\u0000-\u001f\u007f]/.test(clean)) return "/inicio";
    if (
      /(?:^|[?&/])(?:access_token|refresh_token|provider_token|error_code)=/i.test(clean) ||
      /(?:^|[?&/])type=recovery(?:&|$)/i.test(clean)
    )
      return "/inicio";
    var withoutQuery = clean.split("?")[0];
    if (!/^\/[a-z0-9/_-]*$/i.test(withoutQuery)) return "/inicio";
    return clean;
  }

  /**
   * Comprueba que una URL externa sea HTTPS, sin credenciales embebidas y con host exacto permitido.
   * @param {unknown} url
   * @param {string[]} allowedHosts
   * @returns {boolean}
   */
  function allowedHttpsUrl(url, allowedHosts) {
    if (typeof url !== "string" || !Array.isArray(allowedHosts) || !allowedHosts.length) return false;
    try {
      var u = new URL(url.trim());
      if (u.protocol !== "https:" || u.username || u.password) return false;
      var host = u.hostname.toLowerCase();
      return allowedHosts.some(function (h) {
        return typeof h === "string" && host === h.toLowerCase();
      });
    } catch (e) {
      return false;
    }
  }

  /**
   * Parsea JSON rechazando objetos con claves reservadas (__proto__, constructor, prototype).
   * @param {string} text
   * @returns {unknown}
   */
  function readSafeJson(text) {
    if (/"(__proto__|constructor|prototype)"\s*:/.test(String(text || ""))) {
      throw new Error("Invalid JSON key");
    }
    return JSON.parse(String(text || ""));
  }

  /** Inyección de fórmulas (CSV injection): una celda que empieza con = + - @ | (o tabulador / retorno), incluso tras
      espacios iniciales, se ejecuta como fórmula en Excel y Sheets.
      Se antepone una comilla simple (OWASP). Números y teléfonos legítimos (p. ej. -12.50, +1 (215) 555-0142) quedan igual.
      @param {string} s
      @returns {string} */
  function safeCell(s) {
    var txt = String(s);
    if (!/^\s*[=+\-@|\t\r]/.test(txt)) return txt;
    var trimmed = txt.trim();
    if (/^[+-]?[\d\s().-]+$/.test(trimmed)) return txt;
    return "'" + txt;
  }
  /**
   * Filas (arreglos) → texto CSV con comillas donde haga falta.
   * @param {Array<Array<unknown>>} rows  Celdas de cualquier tipo: null y undefined quedan vacías; lo demás se convierte con String().
   * @returns {string}  Empieza con la marca BOM y separa las filas con CRLF.
   */
  function writeCSV(rows) {
    return (
      "﻿" +
      rows
        .map(function (f) {
          return f
            .map(function (v) {
              var s = safeCell(v === null || v === undefined ? "" : String(v));
              return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
            })
            .join(",");
        })
        .join("\r\n")
    );
  }

  /**
   * Descarga un archivo generado (funciona en Safari de iPad 13+).
   * @param {string} name  Nombre con el que se guarda.
   * @param {BlobPart} content  Casi siempre texto (CSV, JSON).
   * @param {string} [type]  Tipo MIME; si falta, "text/plain;charset=utf-8".
   * @returns {boolean}  false si el navegador no pudo iniciar la descarga.
   */
  function download(name, content, type) {
    try {
      var blob = new Blob([content], { type: type || "text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        a.remove();
      }, 1500);
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Lee un archivo elegido por la persona como texto (Promise).
   * @param {Blob} file  El File de un <input type="file">.
   * @returns {Promise<string>}  Se rechaza con el error del FileReader.
   */
  function readFile(file) {
    return new Promise(function (ok, bad) {
      var fr = new FileReader();
      fr.onload = function () {
        ok(String(fr.result || ""));
      };
      fr.onerror = function () {
        bad(fr.error);
      };
      fr.readAsText(file);
    });
  }

  /**
   * Copia profunda pasando por JSON: sirve para datos (objetos, arreglos, textos, números), no para funciones ni fechas Date.
   * @template T
   * @param {T} o  undefined se devuelve tal cual.
   * @returns {T}
   */
  function clone(o) {
    return o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  }

  /**
   * Devuelve una función que espera ms milisegundos sin otra llamada antes de ejecutar fn, con los argumentos y el this de la última.
   * @template {unknown[]} A
   * @param {(...args: A) => void} fn
   * @param {number} ms
   * @returns {(...args: A) => void}
   */
  function debounce(fn, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    var t;
    return function () {
      var a = arguments,
        s = this;
      clearTimeout(t);
      t = setTimeout(function () {
        fn.apply(s, a);
      }, ms);
    };
  }

  /**
   * "Coca-Cola" → "coca-cola" (para ids estables del catálogo)
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function slug(s) {
    return normalize(s)
      .replace(/&/g, "y")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  /**
   * plural(1, "parada", "paradas") → "1 parada"; plural(3, …) → "3 paradas"
   * @param {number} n
   * @param {string} one
   * @param {string} several
   * @returns {string}
   */
  function plural(n, one, several) {
    return n + " " + (n === 1 ? one : several);
  }

  /**
   * Rellena con ceros: (1001, 5) → "01001"
   * @param {number|string} n
   * @param {number} length  Largo mínimo del resultado.
   * @returns {string}
   */
  function zeros(n, length) {
    var s = String(n);
    while (s.length < length) s = "0" + s;
    return s;
  }

  /* ---------------- Sobrecarga del servidor: retroceso exponencial ---------------- */

  /**
   * Cabeceras de una respuesta: un objeto con get(nombre), como el Headers de fetch, o un diccionario simple nombre → valor (sin get).
   * @typedef {{ get(nombre: string): string|null } | (Record<string, string> & { get?: undefined })} Cabeceras
   */
  /**
   * Lo que se atrapa cuando falla una llamada al servidor: un Error, o un objeto suelto, que puede traer estos campos (todos opcionales).
   * @typedef {object} ErrorRemoto
   * @property {number|string|null} [status]  Estado HTTP.
   * @property {string|number|null} [code]  Código de PostgREST o SQLSTATE, como texto; un DOMException trae aquí un número.
   * @property {string} [name]
   * @property {string} [message]
   * @property {string|null} [retryAfter]  Valor de Retry-After: segundos o fecha HTTP.
   * @property {Cabeceras} [headers]
   * @property {{ headers?: Cabeceras }} [response]
   */

  /**
   * Estados HTTP que significan sobrecarga (el 1 solo marca que el estado está en la tabla).
   * @type {Record<number, number>}
   */
  var HTTP_OVERLOAD = { 429: 1, 502: 1, 503: 1, 504: 1, 520: 1, 521: 1, 522: 1, 523: 1, 524: 1 };
  /**
   * ¿El error es de sobrecarga o de tiempo agotado del servidor (algo TEMPORAL, nunca un rechazo de la operación)?
   * HTTP 429/502/503/504/520-524, SQLSTATE 57014 (statement timeout), PGRST003 (sin conexión libre en el pool) y
   * los tiempos agotados o abortados de fetch (TimeoutError / AbortError).
   * @param {ErrorRemoto|null|undefined} e
   * @returns {boolean}
   */
  function isOverload(e) {
    if (!e) return false;
    if (HTTP_OVERLOAD[Number(e.status) || 0]) return true;
    if (e.code === "57014" || e.code === "PGRST003") return true;
    if (e.name === "TimeoutError" || e.name === "AbortError") return true;
    return /\b(TimeoutError|AbortError)\b|statement timeout|no pool connection/i.test(String(e.message || ""));
  }
  /**
   * Retry-After del error en milisegundos (segundos o fecha HTTP), o 0 si no hay. supabase-js no expone las cabeceras: sólo si el error las trae.
   * @param {ErrorRemoto|null|undefined} e
   * @returns {number}
   */
  function indicatedWait(e) {
    var v = e && (e.retryAfter !== undefined ? e.retryAfter : null);
    if (v === null || v === undefined) {
      var h = e && (e.headers || (e.response && e.response.headers));
      if (h) v = typeof h.get === "function" ? h.get("retry-after") : h["retry-after"] || h["Retry-After"];
    }
    if (v === null || v === undefined || v === "") return 0;
    var n = Number(v);
    if (isFinite(n)) return n > 0 ? n * 1000 : 0;
    var f = Date.parse(v);
    return isFinite(f) ? Math.max(0, f - Date.now()) : 0;
  }
  /**
   * Controla cuándo puede volver a intentar un ciclo de sincronización. Tras un fallo de sobrecarga la espera es base·2^fallos
   * (con base 20 s: 40 s, 80 s, 160 s, …) con tope de 5 min, ±20 % al azar; el primer éxito lo reinicia. Un Retry-After mayor manda.
   * azar y ahora se pueden inyectar (pruebas).
   * @param {object} [opts]
   * @param {number} [opts.base]  Espera base en ms; 20 000 si falta o es 0.
   * @param {number} [opts.tope]  Espera máxima en ms; 300 000 si falta o es 0.
   * @param {number} [opts.jitter]  Variación al azar, como fracción; 0.2 si falta y 0 para quitarla.
   * @param {() => number} [opts.azar]  En lugar de Math.random.
   * @param {() => number} [opts.ahora]  En lugar de Date.now.
   */
  function createRetries(opts) {
    opts = opts || {};
    var base = opts.base || 20000,
      cap = opts.tope || 300000,
      jitter = opts.jitter === undefined ? 0.2 : opts.jitter;
    var random = opts.azar || Math.random,
      now =
        opts.ahora ||
        function () {
          return Date.now();
        },
      failures = 0,
      until = 0;
    return {
      /**
       * Registra un fallo; si es de sobrecarga programa la espera y devuelve los ms, si no devuelve 0 y no cambia nada.
       * @param {ErrorRemoto|null|undefined} e
       * @returns {number}
       */
      fallo: function (e) {
        if (!isOverload(e)) return 0;
        failures++;
        var ms = Math.min(cap, base * Math.pow(2, failures));
        ms = Math.round(ms * (1 + jitter * (2 * random() - 1)));
        ms = Math.max(ms, Math.min(indicatedWait(e), 600000));
        until = now() + ms;
        return ms;
      },
      exito: function () {
        failures = 0;
        until = 0;
      },
      enEspera: function () {
        return now() < until;
      },
      restante: function () {
        return Math.max(0, until - now());
      },
      fallos: function () {
        return failures;
      },
    };
  }

  return {
    esSobrecarga: isOverload,
    esperaIndicada: indicatedWait,
    crearReintentos: createRetries,
    id: id,
    esc: esc,
    dinero: money,
    centavosATexto: centsToText,
    aCentavos: toCents,
    aEntero: toInteger,
    normalizar: normalize,
    coincide: matches,
    formatoTelefono: phoneFormat,
    soloDigitos: digitsOnly,
    fechaClave: dateKey,
    hoy: today,
    deClave: fromKey,
    sumarDias: addDays,
    diaSemana: weekday,
    proximoDiaHabil: nextBusinessDay,
    diasReparto: deliveryDays,
    setDiasReparto: setDeliveryDays,
    normalizarDiasReparto: normalizeDeliveryDays,
    esDiaReparto: isDeliveryDay,
    nombreDia: dayName,
    nombreDiaCorto: shortDayName,
    fechaCorta: shortDate,
    hora: time,
    fechaHora: dateTime,
    fechaLarga: longDate,
    diasDesde: daysSince,
    leerCSV: readCSV,
    leerCSVDetallado: readCSVDetailed,
    separadorCSV: csvSeparator,
    escribirCSV: writeCSV,
    celdaSegura: safeCell,
    decodeURISeguro: safeDecodeURI,
    claveSegura: safeKey,
    rutaHashSegura: safeHashRoute,
    urlHttpsPermitida: allowedHttpsUrl,
    leerJsonSeguro: readSafeJson,
    MAX_CSV_BYTES: MAX_CSV_BYTES,
    MAX_CSV_FILAS: MAX_CSV_ROWS,
    MAX_CSV_COLS: MAX_CSV_COLS,
    MAX_JSON_RESPALDO_BYTES: MAX_BACKUP_JSON_BYTES,
    descargar: download,
    leerArchivo: readFile,
    clonar: clone,
    debounce: debounce,
    slug: slug,
    ceros: zeros,
    plural: plural,
  };
})();

/**
 * Atajo global para escapar (se usa muchísimo en las plantillas).
 * @type {(v: unknown) => string}
 */
var esc = LP.util.esc;
