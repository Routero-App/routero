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
   * @param {string|null} [prefijo]
   * @returns {string}
   */
  function id(prefijo) {
    var t = Date.now().toString(36);
    var r = Math.random().toString(36).slice(2, 8);
    return (prefijo || "") + t + r;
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
   * @param {"dinero"} tipo
   * @returns {Intl.NumberFormat|null}
   */
  /**
   * @overload
   * @param {"hora"} tipo
   * @param {Intl.DateTimeFormatOptions} opc
   * @returns {Intl.DateTimeFormat|null}
   */
  /**
   * Formateador de Intl para el idioma actual; null si no hay Intl o no se pudo crear.
   * @param {string} tipo  "dinero" da un NumberFormat en USD; cualquier otro, un DateTimeFormat con opc.
   * @param {Intl.DateTimeFormatOptions} [opc]  Sólo cuentan las de la primera llamada por tipo e idioma: la caché no las distingue.
   * @returns {Intl.NumberFormat|Intl.DateTimeFormat|null}
   */
  function intl(tipo, opc) {
    if (typeof Intl === "undefined") return null;
    var loc = LP.i18n.locale(),
      k = tipo + "|" + loc;
    if (cacheIntl[k] === undefined) {
      try {
        cacheIntl[k] =
          tipo === "dinero"
            ? new Intl.NumberFormat(loc, { style: "currency", currency: "USD" })
            : new Intl.DateTimeFormat(loc, opc);
      } catch (e) {
        cacheIntl[k] = null;
      }
    }
    return cacheIntl[k];
  }
  /** @returns {Intl.NumberFormat|null} */
  function formatoDinero() {
    return intl("dinero");
  }
  /**
   * 123456 → "$1,234.56"; negativos "-$1.00".
   * @param {number|string|null|undefined} centavos  Un texto numérico se convierte; null, undefined o algo no numérico cuentan como 0.
   * @returns {string}
   */
  function dinero(centavos) {
    var c = Math.round(Number(centavos) || 0);
    var fmt = formatoDinero();
    if (fmt) {
      var r = fmt.format(c / 100);
      return r === "-$0.00" ? "$0.00" : r;
    }
    var neg = c < 0;
    c = Math.abs(c);
    var enteros = Math.floor(c / 100)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var dec = (c % 100).toString();
    if (dec.length < 2) dec = "0" + dec;
    return (neg ? "-$" : "$") + enteros + "." + dec;
  }

  /**
   * Centavos → "1234.56" (para poner en un campo de texto).
   * @param {number|string|null|undefined} centavos  Como en dinero(): lo que no sea numérico cuenta como 0.
   * @returns {string}
   */
  function centavosATexto(centavos) {
    var c = Math.round(Number(centavos) || 0);
    var neg = c < 0;
    c = Math.abs(c);
    var dec = (c % 100).toString();
    if (dec.length < 2) dec = "0" + dec;
    return (neg ? "-" : "") + Math.floor(c / 100) + "." + dec;
  }

  /**
   * Texto escrito por la persona → centavos enteros, sin pasar por coma flotante.
   * Acepta "$1,234.5", "12", ".5", "-3.25". Devuelve null si no es un número.
   * @param {string|number|null|undefined} texto  Un número se toma como dólares: se multiplica por 100 y se redondea.
   * @returns {number|null}
   */
  function aCentavos(texto) {
    if (typeof texto === "number") return Math.round(texto * 100);
    var s = String(texto || "").replace(/[$,\s]/g, "");
    if (s === "") return null;
    var m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (m[2] === "" && (m[3] === undefined || m[3] === ""))) return null;
    var enteros = parseInt(m[2] || "0", 10);
    var dec = (m[3] || "") + "00";
    var cent = enteros * 100 + parseInt(dec.slice(0, 2), 10);
    // redondeo del tercer decimal (12.345 → 12.35)
    if (dec.length > 2 && parseInt(dec.charAt(2), 10) >= 5) cent += 1;
    return m[1] ? -cent : cent;
  }

  /**
   * Entero ≥ 0 desde texto ("12" → 12). Devuelve null si no es entero.
   * @param {string|number|null|undefined} texto
   * @returns {number|null}
   */
  function aEntero(texto) {
    var s = String(texto === undefined || texto === null ? "" : texto).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return parseInt(s, 10);
  }

  /* ---------------- Texto / búsqueda ---------------- */

  /**
   * Minúsculas y sin acentos, para buscar sin importar tildes ni mayúsculas.
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function normalizar(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  }

  /**
   * ¿El texto contiene todas las palabras de la consulta?
   * @param {string|null|undefined} texto
   * @param {string|null|undefined} consulta  Vacía: coincide siempre.
   * @returns {boolean}
   */
  function coincide(texto, consulta) {
    var q = normalizar(consulta);
    if (!q) return true;
    var t = normalizar(texto);
    return q.split(/\s+/).every(function (p) {
      return t.indexOf(p) >= 0;
    });
  }

  /**
   * "2155550142" / "+1 (215) 555-0142" → "215-555-0142". Si no son 10 dígitos lo deja igual.
   * @param {string|null|undefined} s
   * @returns {string}
   */
  function formatoTelefono(s) {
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
  function soloDigitos(s) {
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
  function dos(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  /**
   * Date → "YYYY-MM-DD" (hora local).
   * @param {Date|string|number|null} [d]  Fecha, texto ISO o milisegundos; sin ella, hoy.
   * @returns {string}
   */
  function fechaClave(d) {
    d = d ? new Date(d) : new Date();
    return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate());
  }
  /** @returns {string} Hoy como "YYYY-MM-DD" (hora local). */
  function hoy() {
    return fechaClave(new Date());
  }

  /**
   * "YYYY-MM-DD" → Date a mediodía local (evita saltos por horario de verano).
   * @param {string} clave
   * @returns {Date}
   */
  function deClave(clave) {
    var p = String(clave).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }

  /**
   * Suma n días (negativo: resta) a una fecha "YYYY-MM-DD".
   * @param {string} clave
   * @param {number} n
   * @returns {string}
   */
  function sumarDias(clave, n) {
    var d = deClave(clave);
    d.setDate(d.getDate() + n);
    return fechaClave(d);
  }

  /**
   * 1 = lunes … 7 = domingo.
   * @param {string} clave  "YYYY-MM-DD"
   * @returns {number}
   */
  function diaSemana(clave) {
    var g = deClave(clave).getDay();
    return g === 0 ? 7 : g;
  }

  /* Días de reparto/laborales de la empresa (1 = lunes … 7 = domingo). Los fija LP.datos desde config.diasReparto. */
  var DIAS_REPARTO_DEF = [1, 2, 3, 4, 5, 6, 7]; // whole week by default (Nov 2026); each company turns off the days it does not deliver
  var diasRepartoAct = DIAS_REPARTO_DEF.slice();
  /**
   * Lista de días tal como llega de la configuración: cada día es un número o un texto numérico ("6"), quizá repetido o fuera de 1–7.
   * @typedef {Array<number|string>} ListaDias
   */
  /**
   * Limpia una lista de días: enteros 1–7, sin repetir, ordenados. Lista vacía o inválida → lunes a domingo.
   * @param {ListaDias|null|undefined} lista  Lo que no sea un arreglo cuenta como lista vacía.
   * @returns {number[]}
   */
  function normalizarDiasReparto(lista) {
    /** @type {number[]} */
    var r = [];
    (Array.isArray(lista) ? lista : []).forEach(function (d) {
      d = +d;
      if (d >= 1 && d <= 7 && Math.round(d) === d && r.indexOf(d) < 0) r.push(d);
    });
    r.sort(function (a, b) {
      return a - b;
    });
    return r.length ? r : DIAS_REPARTO_DEF.slice();
  }
  /**
   * Fija los días de reparto de la empresa (ya limpios) y devuelve una copia.
   * @param {ListaDias|null|undefined} lista
   * @returns {number[]}
   */
  function setDiasReparto(lista) {
    diasRepartoAct = normalizarDiasReparto(lista);
    return diasRepartoAct.slice();
  }
  /** @returns {number[]} Copia de los días de reparto configurados. */
  function diasReparto() {
    return diasRepartoAct.slice();
  }
  /**
   * ¿Es día de reparto de la empresa? (lista opcional; si no, la configurada)
   * @param {string} clave  "YYYY-MM-DD"
   * @param {ListaDias|null} [lista]
   * @returns {boolean}
   */
  function esDiaReparto(clave, lista) {
    return (lista ? normalizarDiasReparto(lista) : diasRepartoAct).indexOf(diaSemana(clave)) >= 0;
  }

  /**
   * Próximo día hábil (según los días de reparto de la empresa; por defecto lunes a domingo) DESPUÉS de la fecha dada.
   * @param {string|null} [clave]  "YYYY-MM-DD"; sin ella, hoy.
   * @param {ListaDias|null} [lista]  Si se pasa, reemplaza a los días configurados.
   * @returns {string}
   */
  function proximoDiaHabil(clave, lista) {
    var dias = lista ? normalizarDiasReparto(lista) : diasRepartoAct;
    var c = sumarDias(clave || hoy(), 1);
    for (var i = 0; i < 8 && dias.indexOf(diaSemana(c)) < 0; i++) c = sumarDias(c, 1);
    return c;
  }

  /**
   * Nombres de los días por número (1 = lunes … 7 = domingo; el índice 0 queda vacío). Se rehacen solos al cambiar de idioma.
   * @type {string[]}
   */
  var DIAS = LP.i18n.vivo(function () {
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
  var DIAS_CORTOS = LP.i18n.vivo(function () {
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
  function nombreDia(n) {
    return DIAS[n] || "";
  }
  /**
   * Nombre abreviado del día en el idioma actual ("Lun").
   * @param {number} n  1 = lunes … 7 = domingo; con otro valor devuelve "".
   * @returns {string}
   */
  function nombreDiaCorto(n) {
    return DIAS_CORTOS[n] || "";
  }

  /**
   * "YYYY-MM-DD" → "11/12/2026"
   * @param {string|null|undefined} claveOIso  Clave "YYYY-MM-DD" o fecha ISO con hora; vacía o ilegible devuelve "". Una clave fuera de rango no se rechaza: "2026-13-45" da "02/14/2027".
   * @returns {string}
   */
  function fechaCorta(claveOIso) {
    if (!claveOIso) return "";
    var d = /^\d{4}-\d{2}-\d{2}$/.test(claveOIso) ? deClave(claveOIso) : new Date(claveOIso);
    if (isNaN(d)) return "";
    return dos(d.getMonth() + 1) + "/" + dos(d.getDate()) + "/" + d.getFullYear();
  }
  /**
   * ISO → "5:35 p.m."
   * @param {string|number|Date|undefined} iso  Lo que acepta new Date(); si no da una fecha válida (o falta) devuelve "".
   *   null no: new Date(null) es 1970-01-01 y saldría la hora de esa fecha.
   * @returns {string}
   */
  function hora(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var fh = intl("hora", { hour: "numeric", minute: "2-digit" });
    if (fh) return fh.format(d);
    var h = d.getHours(),
      m = d.getMinutes();
    var pm = h >= 12;
    h = h % 12;
    if (h === 0) h = 12;
    return h + ":" + dos(m) + (pm ? " p.m." : " a.m.");
  }
  /**
   * ISO → "11/12/2026 5:35 p.m."
   * @param {string|undefined} iso  Si falta o no es una fecha válida devuelve " " (las dos partes vacías).
   *   null no: la fecha saldría vacía pero la hora sería la de 1970-01-01 (ver hora).
   * @returns {string}
   */
  function fechaHora(iso) {
    return fechaCorta(iso) + " " + hora(iso);
  }

  /**
   * "YYYY-MM-DD" → "Jueves 11/13/2026"
   * @param {string} clave
   * @returns {string}
   */
  function fechaLarga(clave) {
    return nombreDia(diaSemana(clave)) + " " + fechaCorta(clave);
  }

  /**
   * Días completos entre una fecha ISO y hoy.
   * @param {string|number|Date} iso  Lo que acepta new Date().
   * @returns {number}  Nunca negativo; NaN si la fecha no es válida.
   */
  function diasDesde(iso) {
    var a = deClave(fechaClave(new Date(iso))),
      b = deClave(hoy());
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
   * @param {string} texto
   * @returns {SeparadorCSV}
   */
  function separadorCSV(texto) {
    /**
     * Veces que aparece cada separador posible en el encabezado; se consulta con cualquier carácter del texto.
     * @type {Record<string, number>}
     */
    var cuentas = { ",": 0, ";": 0, "\t": 0 },
      comillas = false,
      visto = false,
      iniCampo = true;
    for (var i = 0; i < texto.length; i++) {
      var ch = texto.charAt(i);
      if (ch === '"' && (comillas || iniCampo)) {
        comillas = !comillas;
        visto = true;
        iniCampo = false;
      } // una comilla solo abre comillas al INICIO del campo; en medio es texto
      else if (comillas) {
        visto = true;
      } else if (ch === "\n" || ch === "\r") {
        if (visto) break;
        iniCampo = true;
      } else if (cuentas[ch] !== undefined) {
        cuentas[ch]++;
        visto = true;
        iniCampo = true;
      } else {
        if (!/\s/.test(ch)) visto = true;
        iniCampo = false;
      }
    }
    /** @type {SeparadorCSV} */
    var sep = ",";
    if (cuentas["\t"] > cuentas[sep]) sep = "\t";
    if (cuentas[";"] > cuentas[sep]) sep = ";";
    return sep;
  }

  /** Convierte texto CSV a { filas, lineas, separador, error }.
      filas[i] = celdas del registro i; lineas[i] = número de línea FÍSICA (desde 1, contando líneas en blanco y saltos dentro de comillas)
      donde empieza ese registro. Los registros totalmente vacíos se omiten.
      error = null o { tipo: "comilla", linea } cuando una comilla se abre y nunca se cierra (el registro NO se agrega: no se traga el resto del archivo en silencio).
      @param {string|null|undefined} texto  El BOM inicial, si lo trae, se descarta.
      @returns {{ filas: string[][], lineas: number[], separador: SeparadorCSV, error: ErrorCSV|null }} */
  function leerCSVDetallado(texto) {
    texto = String(texto || "").replace(/^\uFEFF/, "");
    var sep = separadorCSV(texto);
    /** @type {string[][]} */
    var filas = [],
      /** @type {number[]} */
      lineas = [],
      /** @type {string[]} */
      fila = [],
      campo = "",
      comillas = false,
      usado = false,
      linea = 1,
      inicio = 1,
      aperturaComilla = 0,
      /** @type {ErrorCSV|null} */
      error = null;
    function cerrar() {
      fila.push(campo);
      campo = "";
      if (
        fila.some(function (x) {
          return x.trim() !== "";
        })
      ) {
        filas.push(fila);
        lineas.push(inicio);
      }
      fila = [];
    }
    for (var i = 0; i < texto.length; i++) {
      var ch = texto.charAt(i);
      if (comillas) {
        if (ch === '"') {
          if (texto.charAt(i + 1) === '"') {
            campo += '"';
            i++;
          } else comillas = false;
        } else {
          if (ch === "\n" || (ch === "\r" && texto.charAt(i + 1) !== "\n")) linea++;
          campo += ch;
        }
      } else if (ch === '"' && campo === "" && !usado) {
        comillas = true;
        usado = true;
        aperturaComilla = linea;
      } // solo al INICIO del campo; en medio es una comilla literal (Plate 12")
      else if (ch === sep) {
        fila.push(campo);
        campo = "";
        usado = false;
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && texto.charAt(i + 1) === "\n") i++;
        cerrar();
        usado = false;
        linea++;
        inicio = linea;
      } else {
        campo += ch;
        usado = true;
      }
    }
    if (comillas) {
      error = { tipo: "comilla", linea: aperturaComilla };
      fila = [];
      campo = "";
    } else cerrar();
    return { filas: filas, lineas: lineas, separador: sep, error: error };
  }
  /**
   * Convierte texto CSV a filas (arreglos). Detecta separador , ; o tabulador. (Ver leerCSVDetallado para números de línea y errores.)
   * @param {string|null|undefined} texto
   * @returns {string[][]}
   */
  function leerCSV(texto) {
    return leerCSVDetallado(texto).filas;
  }

  var MAX_CSV_BYTES = 5 * 1024 * 1024;
  var MAX_CSV_FILAS = 25000;
  var MAX_CSV_COLS = 120;
  var MAX_JSON_RESPALDO_BYTES = 15 * 1024 * 1024;

  /**
   * Decodifica un fragmento de URL sin lanzar URIError si trae secuencias % truncadas o inválidas.
   * @param {unknown} s
   * @returns {string}
   */
  function decodeURISeguro(s) {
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
  function claveSegura(k) {
    return typeof k === "string" && k.length > 0 && k !== "__proto__" && k !== "constructor" && k !== "prototype";
  }

  /**
   * Verifica que una ruta interna para hash (#/...) sea segura y no inyecte parámetros de autenticación.
   * @param {unknown} v
   * @returns {string}
   */
  function rutaHashSegura(v) {
    if (typeof v !== "string") return "/inicio";
    var limpia = v.trim().replace(/^#/, "");
    if (!limpia || limpia.charAt(0) !== "/" || limpia.indexOf("//") >= 0 || limpia.indexOf("\\") >= 0) return "/inicio";
    if (/[\u0000-\u001f\u007f]/.test(limpia)) return "/inicio";
    if (
      /(?:^|[?&/])(?:access_token|refresh_token|provider_token|error_code)=/i.test(limpia) ||
      /(?:^|[?&/])type=recovery(?:&|$)/i.test(limpia)
    )
      return "/inicio";
    var sinQuery = limpia.split("?")[0];
    if (!/^\/[a-z0-9/_-]*$/i.test(sinQuery)) return "/inicio";
    return limpia;
  }

  /**
   * Comprueba que una URL externa sea HTTPS, sin credenciales embebidas y con host exacto permitido.
   * @param {unknown} url
   * @param {string[]} hostsPermitidos
   * @returns {boolean}
   */
  function urlHttpsPermitida(url, hostsPermitidos) {
    if (typeof url !== "string" || !Array.isArray(hostsPermitidos) || !hostsPermitidos.length) return false;
    try {
      var u = new URL(url.trim());
      if (u.protocol !== "https:" || u.username || u.password) return false;
      var host = u.hostname.toLowerCase();
      return hostsPermitidos.some(function (h) {
        return typeof h === "string" && host === h.toLowerCase();
      });
    } catch (e) {
      return false;
    }
  }

  /**
   * Parsea JSON rechazando objetos con claves reservadas (__proto__, constructor, prototype).
   * @param {string} texto
   * @returns {unknown}
   */
  function leerJsonSeguro(texto) {
    if (/"(__proto__|constructor|prototype)"\s*:/.test(String(texto || ""))) {
      throw new Error("Invalid JSON key");
    }
    return JSON.parse(String(texto || ""));
  }

  /** Inyección de fórmulas (CSV injection): una celda que empieza con = + - @ | (o tabulador / retorno), incluso tras
      espacios iniciales, se ejecuta como fórmula en Excel y Sheets.
      Se antepone una comilla simple (OWASP). Números y teléfonos legítimos (p. ej. -12.50, +1 (215) 555-0142) quedan igual.
      @param {string} s
      @returns {string} */
  function celdaSegura(s) {
    var txt = String(s);
    if (!/^\s*[=+\-@|\t\r]/.test(txt)) return txt;
    var trimmed = txt.trim();
    if (/^[+-]?[\d\s().-]+$/.test(trimmed)) return txt;
    return "'" + txt;
  }
  /**
   * Filas (arreglos) → texto CSV con comillas donde haga falta.
   * @param {Array<Array<unknown>>} filas  Celdas de cualquier tipo: null y undefined quedan vacías; lo demás se convierte con String().
   * @returns {string}  Empieza con la marca BOM y separa las filas con CRLF.
   */
  function escribirCSV(filas) {
    return (
      "﻿" +
      filas
        .map(function (f) {
          return f
            .map(function (v) {
              var s = celdaSegura(v === null || v === undefined ? "" : String(v));
              return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
            })
            .join(",");
        })
        .join("\r\n")
    );
  }

  /**
   * Descarga un archivo generado (funciona en Safari de iPad 13+).
   * @param {string} nombre  Nombre con el que se guarda.
   * @param {BlobPart} contenido  Casi siempre texto (CSV, JSON).
   * @param {string} [tipo]  Tipo MIME; si falta, "text/plain;charset=utf-8".
   * @returns {boolean}  false si el navegador no pudo iniciar la descarga.
   */
  function descargar(nombre, contenido, tipo) {
    try {
      var blob = new Blob([contenido], { type: tipo || "text/plain;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = nombre;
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
   * @param {Blob} archivo  El File de un <input type="file">.
   * @returns {Promise<string>}  Se rechaza con el error del FileReader.
   */
  function leerArchivo(archivo) {
    return new Promise(function (ok, mal) {
      var fr = new FileReader();
      fr.onload = function () {
        ok(String(fr.result || ""));
      };
      fr.onerror = function () {
        mal(fr.error);
      };
      fr.readAsText(archivo);
    });
  }

  /**
   * Copia profunda pasando por JSON: sirve para datos (objetos, arreglos, textos, números), no para funciones ni fechas Date.
   * @template T
   * @param {T} o  undefined se devuelve tal cual.
   * @returns {T}
   */
  function clonar(o) {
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
    return normalizar(s)
      .replace(/&/g, "y")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  /**
   * plural(1, "parada", "paradas") → "1 parada"; plural(3, …) → "3 paradas"
   * @param {number} n
   * @param {string} uno
   * @param {string} varios
   * @returns {string}
   */
  function plural(n, uno, varios) {
    return n + " " + (n === 1 ? uno : varios);
  }

  /**
   * Rellena con ceros: (1001, 5) → "01001"
   * @param {number|string} n
   * @param {number} largo  Largo mínimo del resultado.
   * @returns {string}
   */
  function ceros(n, largo) {
    var s = String(n);
    while (s.length < largo) s = "0" + s;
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
  var HTTP_SOBRECARGA = { 429: 1, 502: 1, 503: 1, 504: 1, 520: 1, 521: 1, 522: 1, 523: 1, 524: 1 };
  /**
   * ¿El error es de sobrecarga o de tiempo agotado del servidor (algo TEMPORAL, nunca un rechazo de la operación)?
   * HTTP 429/502/503/504/520-524, SQLSTATE 57014 (statement timeout), PGRST003 (sin conexión libre en el pool) y
   * los tiempos agotados o abortados de fetch (TimeoutError / AbortError).
   * @param {ErrorRemoto|null|undefined} e
   * @returns {boolean}
   */
  function esSobrecarga(e) {
    if (!e) return false;
    if (HTTP_SOBRECARGA[Number(e.status) || 0]) return true;
    if (e.code === "57014" || e.code === "PGRST003") return true;
    if (e.name === "TimeoutError" || e.name === "AbortError") return true;
    return /\b(TimeoutError|AbortError)\b|statement timeout|no pool connection/i.test(String(e.message || ""));
  }
  /**
   * Retry-After del error en milisegundos (segundos o fecha HTTP), o 0 si no hay. supabase-js no expone las cabeceras: sólo si el error las trae.
   * @param {ErrorRemoto|null|undefined} e
   * @returns {number}
   */
  function esperaIndicada(e) {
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
   * @param {object} [opc]
   * @param {number} [opc.base]  Espera base en ms; 20 000 si falta o es 0.
   * @param {number} [opc.tope]  Espera máxima en ms; 300 000 si falta o es 0.
   * @param {number} [opc.jitter]  Variación al azar, como fracción; 0.2 si falta y 0 para quitarla.
   * @param {() => number} [opc.azar]  En lugar de Math.random.
   * @param {() => number} [opc.ahora]  En lugar de Date.now.
   */
  function crearReintentos(opc) {
    opc = opc || {};
    var base = opc.base || 20000,
      tope = opc.tope || 300000,
      jitter = opc.jitter === undefined ? 0.2 : opc.jitter;
    var azar = opc.azar || Math.random,
      ahora =
        opc.ahora ||
        function () {
          return Date.now();
        },
      fallos = 0,
      hasta = 0;
    return {
      /**
       * Registra un fallo; si es de sobrecarga programa la espera y devuelve los ms, si no devuelve 0 y no cambia nada.
       * @param {ErrorRemoto|null|undefined} e
       * @returns {number}
       */
      fallo: function (e) {
        if (!esSobrecarga(e)) return 0;
        fallos++;
        var ms = Math.min(tope, base * Math.pow(2, fallos));
        ms = Math.round(ms * (1 + jitter * (2 * azar() - 1)));
        ms = Math.max(ms, Math.min(esperaIndicada(e), 600000));
        hasta = ahora() + ms;
        return ms;
      },
      exito: function () {
        fallos = 0;
        hasta = 0;
      },
      enEspera: function () {
        return ahora() < hasta;
      },
      restante: function () {
        return Math.max(0, hasta - ahora());
      },
      fallos: function () {
        return fallos;
      },
    };
  }

  return {
    esSobrecarga: esSobrecarga,
    esperaIndicada: esperaIndicada,
    crearReintentos: crearReintentos,
    id: id,
    esc: esc,
    dinero: dinero,
    centavosATexto: centavosATexto,
    aCentavos: aCentavos,
    aEntero: aEntero,
    normalizar: normalizar,
    coincide: coincide,
    formatoTelefono: formatoTelefono,
    soloDigitos: soloDigitos,
    fechaClave: fechaClave,
    hoy: hoy,
    deClave: deClave,
    sumarDias: sumarDias,
    diaSemana: diaSemana,
    proximoDiaHabil: proximoDiaHabil,
    diasReparto: diasReparto,
    setDiasReparto: setDiasReparto,
    normalizarDiasReparto: normalizarDiasReparto,
    esDiaReparto: esDiaReparto,
    nombreDia: nombreDia,
    nombreDiaCorto: nombreDiaCorto,
    fechaCorta: fechaCorta,
    hora: hora,
    fechaHora: fechaHora,
    fechaLarga: fechaLarga,
    diasDesde: diasDesde,
    leerCSV: leerCSV,
    leerCSVDetallado: leerCSVDetallado,
    separadorCSV: separadorCSV,
    escribirCSV: escribirCSV,
    celdaSegura: celdaSegura,
    decodeURISeguro: decodeURISeguro,
    claveSegura: claveSegura,
    rutaHashSegura: rutaHashSegura,
    urlHttpsPermitida: urlHttpsPermitida,
    leerJsonSeguro: leerJsonSeguro,
    MAX_CSV_BYTES: MAX_CSV_BYTES,
    MAX_CSV_FILAS: MAX_CSV_FILAS,
    MAX_CSV_COLS: MAX_CSV_COLS,
    MAX_JSON_RESPALDO_BYTES: MAX_JSON_RESPALDO_BYTES,
    descargar: descargar,
    leerArchivo: leerArchivo,
    clonar: clonar,
    debounce: debounce,
    slug: slug,
    ceros: ceros,
    plural: plural,
  };
})();

/**
 * Atajo global para escapar (se usa muchísimo en las plantillas).
 * @type {(v: unknown) => string}
 */
var esc = LP.util.esc;
