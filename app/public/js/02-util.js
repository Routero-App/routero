/* =====================================================================
   02-util.js — Utilidades generales (sin dependencias)
   Todo vive en LP.util. Dinero SIEMPRE en centavos enteros.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.util = (function () {
  "use strict";

  /** Identificador único corto (no se usa para tickets: esos son correlativos). */
  function id(prefijo) {
    var t = Date.now().toString(36);
    var r = Math.random().toString(36).slice(2, 8);
    return (prefijo || "") + t + r;
  }

  /** Escapa texto para meterlo en HTML. Úsalo SIEMPRE con datos del usuario. */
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
  var cacheIntl = {};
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
  function formatoDinero() {
    return intl("dinero");
  }
  /** 123456 → "$1,234.56"; negativos "-$1.00". */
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

  /** Centavos → "1234.56" (para poner en un campo de texto). */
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

  /** Entero ≥ 0 desde texto ("12" → 12). Devuelve null si no es entero. */
  function aEntero(texto) {
    var s = String(texto === undefined || texto === null ? "" : texto).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return parseInt(s, 10);
  }

  /* ---------------- Texto / búsqueda ---------------- */

  /** Minúsculas y sin acentos, para buscar sin importar tildes ni mayúsculas. */
  function normalizar(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  }

  /** ¿El texto contiene todas las palabras de la consulta? */
  function coincide(texto, consulta) {
    var q = normalizar(consulta);
    if (!q) return true;
    var t = normalizar(texto);
    return q.split(/\s+/).every(function (p) {
      return t.indexOf(p) >= 0;
    });
  }

  /** "2155550142" / "+1 (215) 555-0142" → "215-555-0142". Si no son 10 dígitos lo deja igual. */
  function formatoTelefono(s) {
    var d = String(s || "").replace(/\D/g, "");
    if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
    if (d.length !== 10) return String(s || "").trim();
    return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
  }
  function soloDigitos(s) {
    return String(s || "").replace(/\D/g, "");
  }

  /* ---------------- Fechas ----------------
     Las ventas guardan la fecha en ISO (con hora). Las entregas guardan
     "YYYY-MM-DD" en hora local (el día del reparto). */

  function dos(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  /** Date → "YYYY-MM-DD" (hora local). */
  function fechaClave(d) {
    d = d ? new Date(d) : new Date();
    return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate());
  }
  function hoy() {
    return fechaClave(new Date());
  }

  /** "YYYY-MM-DD" → Date a mediodía local (evita saltos por horario de verano). */
  function deClave(clave) {
    var p = String(clave).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }

  function sumarDias(clave, n) {
    var d = deClave(clave);
    d.setDate(d.getDate() + n);
    return fechaClave(d);
  }

  /** 1 = lunes … 7 = domingo. */
  function diaSemana(clave) {
    var g = deClave(clave).getDay();
    return g === 0 ? 7 : g;
  }

  /* Días de reparto/laborales de la empresa (1 = lunes … 7 = domingo). Los fija LP.datos desde config.diasReparto. */
  var DIAS_REPARTO_DEF = [1, 2, 3, 4, 5, 6, 7]; // whole week by default (Nov 2026); each company turns off the days it does not deliver
  var diasRepartoAct = DIAS_REPARTO_DEF.slice();
  /** Limpia una lista de días: enteros 1–7, sin repetir, ordenados. Lista vacía o inválida → lunes a domingo. */
  function normalizarDiasReparto(lista) {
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
  function setDiasReparto(lista) {
    diasRepartoAct = normalizarDiasReparto(lista);
    return diasRepartoAct.slice();
  }
  function diasReparto() {
    return diasRepartoAct.slice();
  }
  /** ¿Es día de reparto de la empresa? (lista opcional; si no, la configurada) */
  function esDiaReparto(clave, lista) {
    return (lista ? normalizarDiasReparto(lista) : diasRepartoAct).indexOf(diaSemana(clave)) >= 0;
  }

  /** Próximo día hábil (según los días de reparto de la empresa; por defecto lunes a domingo) DESPUÉS de la fecha dada. */
  function proximoDiaHabil(clave, lista) {
    var dias = lista ? normalizarDiasReparto(lista) : diasRepartoAct;
    var c = sumarDias(clave || hoy(), 1);
    for (var i = 0; i < 8 && dias.indexOf(diaSemana(c)) < 0; i++) c = sumarDias(c, 1);
    return c;
  }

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
  function nombreDia(n) {
    return DIAS[n] || "";
  }
  function nombreDiaCorto(n) {
    return DIAS_CORTOS[n] || "";
  }

  /** "YYYY-MM-DD" → "11/12/2026" */
  function fechaCorta(claveOIso) {
    if (!claveOIso) return "";
    var d = /^\d{4}-\d{2}-\d{2}$/.test(claveOIso) ? deClave(claveOIso) : new Date(claveOIso);
    if (isNaN(d)) return "";
    return dos(d.getMonth() + 1) + "/" + dos(d.getDate()) + "/" + d.getFullYear();
  }
  /** ISO → "5:35 p.m." */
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
  /** ISO → "11/12/2026 5:35 p.m." */
  function fechaHora(iso) {
    return fechaCorta(iso) + " " + hora(iso);
  }

  /** "YYYY-MM-DD" → "Jueves 11/13/2026" */
  function fechaLarga(clave) {
    return nombreDia(diaSemana(clave)) + " " + fechaCorta(clave);
  }

  /** Días completos entre una fecha ISO y hoy. */
  function diasDesde(iso) {
    var a = deClave(fechaClave(new Date(iso))),
      b = deClave(hoy());
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  /* ---------------- CSV ---------------- */

  /** Separador de un CSV: se decide SOLO con la línea de encabezado (la primera con contenido) y fuera de comillas. Coma por defecto. */
  function separadorCSV(texto) {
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
    var sep = ",";
    if (cuentas["\t"] > cuentas[sep]) sep = "\t";
    if (cuentas[";"] > cuentas[sep]) sep = ";";
    return sep;
  }

  /** Convierte texto CSV a { filas, lineas, separador, error }.
      filas[i] = celdas del registro i; lineas[i] = número de línea FÍSICA (desde 1, contando líneas en blanco y saltos dentro de comillas)
      donde empieza ese registro. Los registros totalmente vacíos se omiten.
      error = null o { tipo: "comilla", linea } cuando una comilla se abre y nunca se cierra (el registro NO se agrega: no se traga el resto del archivo en silencio). */
  function leerCSVDetallado(texto) {
    texto = String(texto || "").replace(/^\uFEFF/, "");
    var sep = separadorCSV(texto);
    var filas = [],
      lineas = [],
      fila = [],
      campo = "",
      comillas = false,
      usado = false,
      linea = 1,
      inicio = 1,
      aperturaComilla = 0,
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
  /** Convierte texto CSV a filas (arreglos). Detecta separador , ; o tabulador. (Ver leerCSVDetallado para números de línea y errores.) */
  function leerCSV(texto) {
    return leerCSVDetallado(texto).filas;
  }

  /** Inyección de fórmulas (CSV injection): una celda que empieza con = + - @ (o tabulador / retorno) se ejecuta como fórmula en Excel y
      Sheets. Un cliente llamado «=HYPERLINK(...)» creado por un vendedor no debe ejecutarse en la computadora del dueño al abrir el CSV.
      Se antepone una comilla simple (el estándar de OWASP). Números y teléfonos (solo dígitos, espacios, paréntesis y guiones, con +/- inicial) quedan igual. */
  function celdaSegura(s) {
    return /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s) ? "'" + s : s;
  }
  /** Filas (arreglos) → texto CSV con comillas donde haga falta. */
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

  /** Descarga un archivo generado (funciona en Safari de iPad 13+). */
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

  /** Lee un archivo elegido por la persona como texto (Promise). */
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

  function clonar(o) {
    return o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  }

  function debounce(fn, ms) {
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

  /** "Coca-Cola" → "coca-cola" (para ids estables del catálogo) */
  function slug(s) {
    return normalizar(s)
      .replace(/&/g, "y")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  /** plural(1, "parada", "paradas") → "1 parada"; plural(3, …) → "3 paradas" */
  function plural(n, uno, varios) {
    return n + " " + (n === 1 ? uno : varios);
  }

  /** Rellena con ceros: (1001, 5) → "01001" */
  function ceros(n, largo) {
    var s = String(n);
    while (s.length < largo) s = "0" + s;
    return s;
  }

  /* ---------------- Sobrecarga del servidor: retroceso exponencial ---------------- */

  var HTTP_SOBRECARGA = { 429: 1, 502: 1, 503: 1, 504: 1, 520: 1, 521: 1, 522: 1, 523: 1, 524: 1 };
  /**
   * ¿El error es de sobrecarga o de tiempo agotado del servidor (algo TEMPORAL, nunca un rechazo de la operación)?
   * HTTP 429/502/503/504/520-524, SQLSTATE 57014 (statement timeout), PGRST003 (sin conexión libre en el pool) y
   * los tiempos agotados o abortados de fetch (TimeoutError / AbortError).
   */
  function esSobrecarga(e) {
    if (!e) return false;
    if (HTTP_SOBRECARGA[Number(e.status) || 0]) return true;
    if (e.code === "57014" || e.code === "PGRST003") return true;
    if (e.name === "TimeoutError" || e.name === "AbortError") return true;
    return /\b(TimeoutError|AbortError)\b|statement timeout|no pool connection/i.test(String(e.message || ""));
  }
  /** Retry-After del error en milisegundos (segundos o fecha HTTP), o 0 si no hay. supabase-js no expone las cabeceras: sólo si el error las trae. */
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
      /** Registra un fallo; si es de sobrecarga programa la espera y devuelve los ms, si no devuelve 0 y no cambia nada. */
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
    descargar: descargar,
    leerArchivo: leerArchivo,
    clonar: clonar,
    debounce: debounce,
    slug: slug,
    ceros: ceros,
    plural: plural,
  };
})();

/** Atajo global para escapar (se usa muchísimo en las plantillas). */
var esc = LP.util.esc;
