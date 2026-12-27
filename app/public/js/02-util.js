// @ts-check
/* =====================================================================
   02-util.js — General utilities (no dependencies)
   Everything lives in LP.util. Money ALWAYS in whole cents.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.util = (function () {
  "use strict";

  /**
   * Short unique identifier (not used for tickets: those are sequential).
   * @param {string|null} [prefix]
   * @returns {string}
   */
  function id(prefix) {
    var t = Date.now().toString(36);
    var r = Math.random().toString(36).slice(2, 8);
    return (prefix || "") + t + r;
  }

  /* ---------------- Building the page ---------------- */

  /** @type {Record<string, number>} */
  var SVG_TAGS = { svg: 1, path: 1, rect: 1, circle: 1, title: 1 };
  /** Attributes that are on when present: a falsy value leaves them out. @type {Record<string, number>} */
  var ON_OFF = { checked: 1, disabled: 1, hidden: 1, multiple: 1, open: 1, readonly: 1, required: 1, selected: 1 };

  /**
   * Builds an element: dom("p", { class: "sub" }, "Total: ", dom("b", null, total)).
   * @param {string} tag
   * @param {Record<string, unknown>|null} [attrs]  null and undefined leave the attribute out; any other value is written as text.
   * @param {...unknown} content  Nodes, texts, numbers or lists of them. null, undefined, false and true add nothing.
   * @returns {Element}
   */
  function dom(tag, attrs) {
    var el = SVG_TAGS[tag] ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) {
      var value = attrs[name];
      if (ON_OFF[name]) {
        if (value) el.setAttribute(name, "");
      } else if (value !== null && value !== undefined) el.setAttribute(name, String(value));
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  /**
   * @param {Node} el
   * @param {any} content
   */
  function add(el, content) {
    if (Array.isArray(content))
      content.forEach(function (c) {
        add(el, c);
      });
    else if (content !== null && content !== undefined && typeof content !== "boolean" && content !== "")
      el.appendChild(typeof content === "object" ? content : document.createTextNode(String(content)));
  }
  /**
   * Replaces what an element contains (same kinds of content as dom()).
   * @param {Element} el
   * @param {any} [content]
   */
  dom.fill = function (el, content) {
    el.textContent = "";
    add(el, content);
  };

  /* ---------------- Dinero ---------------- */

  /* Intl formatters (one per locale: es-US and en-US give "$1,234.56" and "-$1.00"; if Intl is missing, the hand-built one remains). */
  /**
   * Cache by "type|locale"; null = Intl couldn't create that formatter.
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
   * Intl formatter for the current language; null if there's no Intl or it couldn't be created.
   * @param {string} type  "dinero" gives a NumberFormat in USD; anything else, a DateTimeFormat with opts.
   * @param {Intl.DateTimeFormatOptions} [opts]  Only those of the first call per type and language count: the cache doesn't tell them apart.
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
   * 123456 → "$1,234.56"; negatives "-$1.00".
   * @param {number|string|null|undefined} cents  Numeric text is converted; null, undefined or anything non-numeric counts as 0.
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
   * Cents → "1234.56" (to put in a text field).
   * @param {number|string|null|undefined} cents  As in dinero(): anything non-numeric counts as 0.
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
   * Text typed by the person → whole cents, without going through floating point.
   * Accepts "$1,234.5", "12", ".5", "-3.25", and a decimal comma ("12,50", "1.234,50"): US keyboards set to Spanish type it, and
   * dropping the comma turned $12.50 into $1,250.00. Returns null if it isn't an amount.
   * @param {string|number|null|undefined} text  A number is taken as dollars: multiplied by 100 and rounded.
   * @returns {number|null}
   */
  function toCents(text) {
    if (typeof text === "number") return Math.round(text * 100);
    var s = String(text || "").replace(/[$\s]/g, "");
    if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d*,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    else if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, "");
    var m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (m[2] === "" && (m[3] === undefined || m[3] === ""))) return null;
    var integers = parseInt(m[2] || "0", 10);
    var dec = (m[3] || "") + "00";
    var cent = integers * 100 + parseInt(dec.slice(0, 2), 10);
    // rounding of the third decimal (12.345 → 12.35)
    if (dec.length > 2 && parseInt(dec.charAt(2), 10) >= 5) cent += 1;
    return m[1] ? -cent : cent;
  }

  /**
   * Integer ≥ 0 from text ("12" → 12). Returns null if it isn't an integer.
   * @param {string|number|null|undefined} text
   * @returns {number|null}
   */
  function toInteger(text) {
    var s = String(text === undefined || text === null ? "" : text).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return parseInt(s, 10);
  }

  /**
   * A number's text as the person typed it ("12,5" or "12.5" → 12.5; "1,234" depends on the language).
   * @param {string|number} t
   * @returns {number|null} null if it isn't a valid number.
   */
  function toNumber(t) {
    var x = String(t).trim().replace(/\s/g, "");
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(x))
      x = x.replace(/\./g, "").replace(",", "."); // 1.234,50 (thousands dot and decimal comma)
    else if (/^-?\d{1,3},\d{3}$/.test(x)) {
      if (LP.i18n.idioma() === "es") x = x.replace(",", ".");
      else x = x.replace(",", "");
    } // "1,234" is ambiguous: English → thousands (1234), Spanish → decimal (1.234)
    else if (/^-?\d+,\d{1,2}$/.test(x)) x = x.replace(",", ".");
    else x = x.replace(/,(?=\d{3}(\D|$))/g, "");
    if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(x)) return null;
    var n = Number(x);
    return isFinite(n) && Math.abs(n) < 1e12 ? n : null;
  }

  /* ---------------- Text / search ---------------- */

  /**
   * Lowercase and without accents, to search regardless of accents or capitals.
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
   * Does the text contain every word of the query?
   * @param {string|null|undefined} text
   * @param {string|null|undefined} query  Empty: always matches.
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
   * "2155550142" / "+1 (215) 555-0142" → "215-555-0142". If it isn't 10 digits it's left as is.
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
   * Removes everything that isn't a digit: "(215) 555-0142" → "2155550142".
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function digitsOnly(s) {
    return String(s || "").replace(/\D/g, "");
  }

  /* ---------------- Dates ----------------
     Sales store the date in ISO (with time). Deliveries store
     "YYYY-MM-DD" in local time (the delivery day). */

  /**
   * Two digits: 5 → "05".
   * @param {number} n
   * @returns {string}
   */
  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  /**
   * Date → "YYYY-MM-DD" (local time).
   * @param {Date|string|number|null} [d]  Date, ISO text or milliseconds; without it, today.
   * @returns {string}
   */
  function dateKey(d) {
    d = d ? new Date(d) : new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  /** @returns {string} Today as "YYYY-MM-DD" (local time). */
  function today() {
    return dateKey(new Date());
  }

  /**
   * "YYYY-MM-DD" → Date at local noon (avoids daylight-saving jumps).
   * @param {string} key
   * @returns {Date}
   */
  function fromKey(key) {
    var p = String(key).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }

  /**
   * Adds n days (negative: subtracts) to a "YYYY-MM-DD" date.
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

  /* The company's delivery/working days (1 = Monday … 7 = Sunday). Set by LP.datos from config.diasReparto. */
  var DEFAULT_DELIVERY_DAYS = [1, 2, 3, 4, 5, 6, 7]; // whole week by default (Nov 2026); each company turns off the days it does not deliver
  var currentDeliveryDays = DEFAULT_DELIVERY_DAYS.slice();
  /**
   * List of days as it comes from the configuration: each day is a number or numeric text ("6"), maybe repeated or outside 1–7.
   * @typedef {Array<number|string>} ListaDias
   */
  /**
   * Cleans a list of days: integers 1–7, no repeats, sorted. Empty or invalid list → Monday to Sunday.
   * @param {ListaDias|null|undefined} list  Anything that isn't an array counts as an empty list.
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
   * Sets the company's delivery days (already cleaned) and returns a copy.
   * @param {ListaDias|null|undefined} list
   * @returns {number[]}
   */
  function setDeliveryDays(list) {
    currentDeliveryDays = normalizeDeliveryDays(list);
    return currentDeliveryDays.slice();
  }
  /** @returns {number[]} Copy of the configured delivery days. */
  function deliveryDays() {
    return currentDeliveryDays.slice();
  }
  /**
   * Is it one of the company's delivery days? (optional list; otherwise the configured one)
   * @param {string} key  "YYYY-MM-DD"
   * @param {ListaDias|null} [list]
   * @returns {boolean}
   */
  function isDeliveryDay(key, list) {
    return (list ? normalizeDeliveryDays(list) : currentDeliveryDays).indexOf(weekday(key)) >= 0;
  }

  /**
   * Next working day (by the company's delivery days; Monday to Sunday by default) AFTER the given date.
   * @param {string|null} [key]  "YYYY-MM-DD"; without it, today.
   * @param {ListaDias|null} [list]  If given, replaces the configured days.
   * @returns {string}
   */
  function nextBusinessDay(key, list) {
    var days = list ? normalizeDeliveryDays(list) : currentDeliveryDays;
    var c = addDays(key || today(), 1);
    for (var i = 0; i < 8 && days.indexOf(weekday(c)) < 0; i++) c = addDays(c, 1);
    return c;
  }

  /**
   * Day names by number (1 = Monday … 7 = Sunday; index 0 stays empty). They rebuild themselves when the language changes.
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
   * Like DIAS, with abbreviated names.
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
   * Day name in the current language ("Lunes").
   * @param {number} n  1 = Monday … 7 = Sunday; any other value returns "".
   * @returns {string}
   */
  function dayName(n) {
    return DAYS[n] || "";
  }
  /**
   * Abbreviated day name in the current language ("Lun").
   * @param {number} n  1 = Monday … 7 = Sunday; any other value returns "".
   * @returns {string}
   */
  function shortDayName(n) {
    return SHORT_DAYS[n] || "";
  }

  /**
   * "YYYY-MM-DD" → "11/12/2026"
   * @param {string|null|undefined} keyOrIso  "YYYY-MM-DD" key or ISO date with time; empty or unreadable returns "". An out-of-range key isn't rejected: "2026-13-45" gives "02/14/2027".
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
   * @param {string|number|Date|undefined} iso  Whatever new Date() accepts; if it doesn't give a valid date (or is missing) returns "".
   *   Not null: new Date(null) is 1970-01-01 and that date's time would come out.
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
   * @param {string|undefined} iso  If missing or not a valid date returns " " (both parts empty).
   *   Not null: the date would come out empty but the time would be 1970-01-01's (see hora).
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
   * Whole days between an ISO date and today.
   * @param {string|number|Date} iso  Whatever new Date() accepts.
   * @returns {number}  Never negative; NaN if the date isn't valid.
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
   * A quote that opens and never closes, with the physical line where it opened.
   * @typedef {{ tipo: "comilla", linea: number }} ErrorCSV
   */

  /**
   * Separator of a CSV: decided ONLY by the header line (the first with content) and outside quotes. Comma by default.
   * @param {string} text
   * @returns {SeparadorCSV}
   */
  function csvSeparator(text) {
    /**
     * Times each possible separator appears in the header; queried with any character of the text.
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
      } // a quote only opens quoting at the START of the field; in the middle it's text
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

  /** Converts CSV text to { filas, lineas, separador, error }.
      filas[i] = cells of record i; lineas[i] = PHYSICAL line number (from 1, counting blank lines and line breaks inside quotes)
      where that record starts. Completely empty records are skipped.
      error = null or { tipo: "comilla", linea } when a quote opens and never closes (the record is NOT added: the rest of the file isn't silently swallowed).
      @param {string|null|undefined} text  The leading BOM, if any, is dropped.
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
      } // only at the START of the field; in the middle it's a literal quote (Plate 12")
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
   * Converts CSV text to rows (arrays). Detects , ; or tab separator. (See readCSVDetailed for line numbers and errors.)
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
   * Decodes a URL fragment without throwing URIError on truncated or invalid % sequences.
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
   * Rejects reserved keys that can pollute prototypes in plain objects.
   * @param {unknown} k
   * @returns {boolean}
   */
  function safeKey(k) {
    return typeof k === "string" && k.length > 0 && k !== "__proto__" && k !== "constructor" && k !== "prototype";
  }

  /**
   * Checks that an internal hash route (#/...) is safe and doesn't inject authentication parameters.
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
   * Checks that an external URL is HTTPS, without embedded credentials and with an exact allowed host.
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
   * Parses JSON rejecting objects with reserved keys (__proto__, constructor, prototype).
   * @param {string} text
   * @returns {unknown}
   */
  function readSafeJson(text) {
    if (/"(__proto__|constructor|prototype)"\s*:/.test(String(text || ""))) {
      throw new Error("Invalid JSON key");
    }
    return JSON.parse(String(text || ""));
  }

  /** Formula injection (CSV injection): a cell that starts with = + - @ | (or tab / carriage return), even after
      leading spaces, runs as a formula in Excel and Sheets.
      A single quote is prepended (OWASP). Legitimate numbers and phones (e.g. -12.50, +1 (215) 555-0142) stay the same.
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
   * Rows (arrays) → CSV text with quotes where needed.
   * @param {Array<Array<unknown>>} rows  Cells of any type: null and undefined stay empty; anything else is converted with String().
   * @returns {string}  Starts with the BOM mark and separates rows with CRLF.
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
   * Downloads a generated file (works in Safari on iPad 13+).
   * @param {string} name  Name it's saved with.
   * @param {BlobPart} content  Almost always text (CSV, JSON).
   * @param {string} [type]  MIME type; if missing, "text/plain;charset=utf-8".
   * @returns {boolean}  false if the browser couldn't start the download.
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
   * Reads a file chosen by the person as text (Promise).
   * @param {Blob} file  The File from an <input type="file">.
   * @returns {Promise<string>}  Rejects with the FileReader's error.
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
   * Deep copy through JSON: works for data (objects, arrays, strings, numbers), not for functions or Date objects.
   * @template T
   * @param {T} o  undefined is returned as is.
   * @returns {T}
   */
  function clone(o) {
    return o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  }

  /**
   * Returns a function that waits ms milliseconds without another call before running fn, with the arguments and this of the last one.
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
   * "Coca-Cola" → "coca-cola" (for stable catalog ids)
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
   * Pads with zeros: (1001, 5) → "01001"
   * @param {number|string} n
   * @param {number} length  Minimum length of the result.
   * @returns {string}
   */
  function zeros(n, length) {
    var s = String(n);
    while (s.length < length) s = "0" + s;
    return s;
  }

  /* ---------------- Server overload: exponential backoff ---------------- */

  /**
   * Headers of a response: an object with get(name), like fetch's Headers, or a plain name → value dictionary (without get).
   * @typedef {{ get(nombre: string): string|null } | (Record<string, string> & { get?: undefined })} Cabeceras
   */
  /**
   * What's caught when a server call fails: an Error, or a loose object, that may carry these fields (all optional).
   * @typedef {object} ErrorRemoto
   * @property {number|string|null} [status]  HTTP status.
   * @property {string|number|null} [code]  PostgREST code or SQLSTATE, as text; a DOMException carries a number here.
   * @property {string} [name]
   * @property {string} [message]
   * @property {string|null} [retryAfter]  Retry-After value: seconds or HTTP date.
   * @property {Cabeceras} [headers]
   * @property {{ headers?: Cabeceras }} [response]
   */

  /**
   * HTTP statuses that mean overload (the 1 only marks that the status is in the table).
   * @type {Record<number, number>}
   */
  var HTTP_OVERLOAD = { 429: 1, 502: 1, 503: 1, 504: 1, 520: 1, 521: 1, 522: 1, 523: 1, 524: 1 };
  /**
   * Is the error a server overload or timeout (something TEMPORARY, never a rejection of the operation)?
   * HTTP 429/502/503/504/520-524, SQLSTATE 57014 (statement timeout), PGRST003 (no free connection in the pool) and
   * fetch timeouts or aborts (TimeoutError / AbortError).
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
   * The error's Retry-After in milliseconds (seconds or HTTP date), or 0 if there is none. supabase-js doesn't expose headers: only if the error carries them.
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
   * Controls when a sync cycle may try again. After an overload failure the wait is base·2^failures
   * (with base 20 s: 40 s, 80 s, 160 s, …) capped at 5 min, ±20 % at random; the first success resets it. A larger Retry-After wins.
   * azar and ahora can be injected (tests).
   * @param {object} [opts]
   * @param {number} [opts.base]  Base wait in ms; 20 000 if missing or 0.
   * @param {number} [opts.tope]  Maximum wait in ms; 300 000 if missing or 0.
   * @param {number} [opts.jitter]  Random variation, as a fraction; 0.2 if missing and 0 to remove it.
   * @param {() => number} [opts.azar]  Instead of Math.random.
   * @param {() => number} [opts.ahora]  Instead of Date.now.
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
       * Records a failure; if it's an overload it schedules the wait and returns the ms, otherwise returns 0 and changes nothing.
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
    isOverload: isOverload,
    indicatedWait: indicatedWait,
    createRetries: createRetries,
    id: id,
    dom: dom,
    dinero: money,
    centsToText: centsToText,
    aCentavos: toCents,
    toNumber: toNumber,
    toInteger: toInteger,
    normalizar: normalize,
    coincide: matches,
    formatoTelefono: phoneFormat,
    digitsOnly: digitsOnly,
    dateKey: dateKey,
    hoy: today,
    fromKey: fromKey,
    addDays: addDays,
    diaSemana: weekday,
    proximoDiaHabil: nextBusinessDay,
    diasReparto: deliveryDays,
    setDeliveryDays: setDeliveryDays,
    normalizeDeliveryDays: normalizeDeliveryDays,
    isDeliveryDay: isDeliveryDay,
    dayName: dayName,
    shortDayName: shortDayName,
    shortDate: shortDate,
    hora: time,
    dateTime: dateTime,
    longDate: longDate,
    daysSince: daysSince,
    readCSV: readCSV,
    readCSVDetailed: readCSVDetailed,
    csvSeparator: csvSeparator,
    escribirCSV: writeCSV,
    celdaSegura: safeCell,
    decodeURISeguro: safeDecodeURI,
    claveSegura: safeKey,
    rutaHashSegura: safeHashRoute,
    urlHttpsPermitida: allowedHttpsUrl,
    leerJsonSeguro: readSafeJson,
    MAX_CSV_BYTES: MAX_CSV_BYTES,
    MAX_CSV_ROWS: MAX_CSV_ROWS,
    MAX_CSV_COLS: MAX_CSV_COLS,
    MAX_BACKUP_JSON_BYTES: MAX_BACKUP_JSON_BYTES,
    descargar: download,
    readFile: readFile,
    clonar: clone,
    debounce: debounce,
    slug: slug,
    zeros: zeros,
    plural: plural,
  };
})();

/**
 * Global shortcut for escaping (used a lot in the templates).
 * @type {(v: unknown) => string}
 */
var dom = LP.util.dom;
