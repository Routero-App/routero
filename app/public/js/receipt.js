// @ts-check
/* =====================================================================
   js/receipt.js — Thermal receipts and printing (Star Micronics / browser)
   ---------------------------------------------------------------------
   Routero · Sales. Classic script (no modules, no dependencies).
   In the browser it ends up in  window.LP.recibo ; in Node it's loaded with
   require("./js/receipt.js") for the tests (doesn't touch window/document on load).

   HOW IT'S LAID OUT (top to bottom):
     1. TEXTS ............. every label that comes out printed (change them here)
     2. SETTINGS .......... font, margins, PassPRNT maximum height, etc.
     3. Utilities ......... money, dates, splitting text into rows
     4. SALE receipt ...... lineasVenta()  (the order of the blocks is numbered 1–17
                            as in SPEC §5: to move a block, move its piece)
     5. Other documents ... lineasPago(), lineasRuta(), lineasCarga(), lineasPrueba()
     6. Plain text ........ aTexto()  (fits each row to the width; used by the tests)
     7. HTML .............. html(), vistaPrevia()
     8. Printing .......... urlPassPRNT(), imprimir(), resultadoPassPRNT()

   A "Linea" (what the lineasXxx functions return) is an object:
     { tipo:"texto", texto, alin:"izq"|"cen"|"der", negrita, dobleAlto, dobleAncho, inverso }
     { tipo:"regla", caracter:"-" }        full row of that character
     { tipo:"espacio", n }                 n blank rows
     { tipo:"imagen", src:dataURL, altoPx } (signature)
   Lines are NOT tied to the printer: aTexto()/html() fit them to the
   number of columns. Tables ARE built for a number of columns (ctx.cols
   or the configured paper's), which is why the same `cols` must be passed when printing.

   All amounts arrive in whole CENTS (2599 = $25.99).
   ===================================================================== */
(function (/** @type {Partial<Window>} window in the browser; an empty object in Node (the tests) */ root) {
  "use strict";

  /**
   * Value printed as text: txt() converts it (null and undefined give "").
   * @typedef {string|number|null|undefined} Texto
   */
  /**
   * Number, or text with a number: num() and ent() normalize it (anything that isn't a finite number takes the
   * default value).
   * @typedef {number|string|null|undefined} Numero
   */
  /**
   * Date as toDate() and the fechaXxx() accept it: ISO, "YYYY-MM-DD" (local date) or Date. Any other text is printed
   * as is.
   * @typedef {string|Date|null|undefined} Fecha
   */

  /** @typedef {"izq"|"cen"|"der"} Alin */
  /** @typedef {{ negrita?: boolean, dobleAlto?: boolean, dobleAncho?: boolean, inverso?: boolean }} Estilo */
  /** @typedef {{ tipo: "texto", texto: string, alin: Alin } & Estilo} LineaTexto */
  /**
   * Full row of that character.
   * @typedef {{ tipo: "regla", caracter: string }} LineaRegla
   */
  /**
   * n blank rows.
   * @typedef {{ tipo: "espacio", n: number }} LineaEspacio
   */
  /**
   * Signature or logo (dataURL). aTexto() writes the label in its place; without one, "[firma]".
   * @typedef {{ tipo: "imagen", src: string, altoPx: number, etiqueta?: string }} LineaImagen
   */
  /**
   * What the lineasXxx functions return (see the file header).
   * @typedef {LineaTexto|LineaRegla|LineaEspacio|LineaImagen} Linea
   */
  /**
   * What renglones() tolerates in each element (and with it aTexto, html, imprimir...): a Linea, the page break
   * { tipo: "salto" } inserted between copies, or a half-built object: without tipo it counts as text, an unknown alin
   * as "izq", and n / altoPx go through num().
   * @typedef {{
   *   tipo?: string,
   *   texto?: Texto,
   *   alin?: string,
   *   negrita?: boolean,
   *   dobleAlto?: boolean,
   *   dobleAncho?: boolean,
   *   inverso?: boolean,
   *   caracter?: Texto,
   *   n?: Numero,
   *   src?: string,
   *   altoPx?: Numero,
   *   etiqueta?: string
   * }} LineaSuelta
   */
  /**
   * The lines aTexto, html, imprimir... receive: empty elements are skipped and null counts as an empty list.
   * @typedef {Array<LineaSuelta|null|undefined>|null|undefined} Lineas
   */

  /** @typedef {{ tipo: "texto", texto: string } & Estilo} RenglonTexto */
  /** @typedef {{ tipo: "imagen", src: string, etiqueta: string, altoPx: number }} RenglonImagen */
  /** @typedef {{ tipo: "salto" }} RenglonSalto */
  /**
   * Row already fitted to the width, as renglones() returns it.
   * @typedef {RenglonTexto|RenglonImagen|RenglonSalto} Renglon
   */

  /**
   * config.empresa: the header and footer texts. Whatever is missing comes from TEXTOS.
   * @typedef {{
   *   nombre?: string,
   *   telefono?: Texto,
   *   avisoLegal?: Texto,
   *   lineaSoda?: Texto,
   *   pie1?: Texto,
   *   pie2?: Texto
   * }} ConfigEmpresa
   */
  /**
   * config.impresion. papel: "3" or "4" (inches; any other value counts as "3"). puntos and columnas go per paper ("3", "4").
   * lenguaje: a key of PRINTER_LANGUAGES (otherwise PassPRNT decides).
   * metodo: "passprnt", "navegador", "sistema" or "directa" (js/12-direct-printing.js). papelSistema ("58", "80", "carta") is only set by configSistema().
   * @typedef {{
   *   metodo?: string,
   *   papel?: Texto,
   *   papelSistema?: string,
   *   copias?: Numero,
   *   corte?: string,
   *   lenguaje?: string,
   *   puntos?: Record<string, Numero>,
   *   columnas?: Record<string, Numero>,
   *   mostrarFirma?: boolean
   * }} ConfigImpresion
   */
  /**
   * config.personalizacion (js/05-customization.js). recibo: receipt fields the company turned off (false = not printed).
   * vocabulario: the company's own word per key ("vendedor", "cliente"), in singular (s).
   * @typedef {{
   *   recibo?: Record<string, boolean>,
   *   modulos?: { impuestos?: boolean, entregas?: boolean },
   *   vocabulario?: Record<string, { s?: string }>
   * }} ConfigPersonalizacion
   */
  /**
   * The app's configuration (SPEC §3): only what this file reads. The real object has more fields.
   * @typedef {{
   *   empresa?: ConfigEmpresa,
   *   impresion?: ConfigImpresion,
   *   impuestos?: { ivaPct?: Numero, sodaNombre?: Texto, sodaCentavosOz?: Numero },
   *   camiones?: Array<{ id?: string, nombre?: Texto }|null>,
   *   personalizacion?: ConfigPersonalizacion,
   *   marca?: { logoEnRecibo?: boolean, logo?: string|null },
   *   [otro: string]: unknown
   * }} ConfigRecibo
   */
  /**
   * What every lineasXxx reads from its ctx. cols: the paper's columns; if missing or less than 8, the config's.
   * @typedef {{ config?: ConfigRecibo, cols?: Numero }} Ctx
   */

  /** @typedef {{ sku?: Texto, descripcion?: string, cajas?: Numero, precio?: Numero, unidades?: Numero }} LineaVenta */
  /** @typedef {{ nombre?: Texto, direccion?: Texto, zona?: Texto, telefono?: Texto }} ClienteRecibo */
  /**
   * Sale or quote (SPEC §3): only what lineasVenta() reads. Amounts in cents; missing ones are computed.
   * @typedef {{
   *   id?: Texto,
   *   tipo?: string,
   *   estado?: string,
   *   demo?: boolean,
   *   ticket?: Texto,
   *   ticketProvisional?: boolean,
   *   invoice?: Texto,
   *   cotizacion?: Texto,
   *   numero?: Texto,
   *   fecha?: Fecha,
   *   vendedor?: Texto,
   *   cliente?: ClienteRecibo,
   *   lineas?: Array<LineaVenta>,
   *   subtotal?: Numero,
   *   otrosCargos?: Numero,
   *   descuento?: Numero,
   *   iva?: Numero,
   *   sodaTax?: Numero,
   *   total?: Numero,
   *   notas?: Texto,
   *   firma?: string|null,
   *   firmaNombre?: Texto,
   *   entrega?: {
   *     fecha?: Fecha,
   *     camionId?: string,
   *     estado?: string,
   *     recibidoPor?: Texto,
   *     firma?: string|null,
   *     firmaNombre?: Texto
   *   }|null,
   *   [otro: string]: unknown
   * }} VentaRecibo
   */
  /**
   * A payment applied to the sale, for the breakdown. recibido: what the customer handed over (if more than monto, there's
   * change).
   * @typedef {{ fecha?: Fecha, metodo?: Texto, referencia?: Texto, monto?: Numero, recibido?: Numero }} PagoDeVenta
   */
  /**
   * ctx of lineasVenta(). pagado and saldo in cents: if missing, they come from pagos and the total.
   * @typedef {Ctx & { pagos?: Array<PagoDeVenta>, pagado?: Numero, saldo?: Numero }} CtxVenta
   */

  /**
   * Payment (SPEC §3): only what lineasPago() reads.
   * @typedef {{
   *   recibo?: Texto,
   *   reciboProvisional?: boolean,
   *   fecha?: Fecha,
   *   vendedor?: Texto,
   *   cliente?: { nombre?: Texto, direccion?: Texto },
   *   monto?: Numero,
   *   metodo?: Texto,
   *   referencia?: Texto,
   *   nota?: Texto,
   *   aplicaciones?: Array<{ ventaId?: string, ticket?: Texto, monto?: Numero }>,
   *   anulado?: boolean,
   *   demo?: boolean,
   *   [otro: string]: unknown
   * }} PagoRecibo
   */
  /**
   * ctx of lineasPago(). Balances (cents) are only printed if they come; saldoTickets: by sale id, what that ticket still owed. ticketsProvisionales: by sale id,
   * true if its ticket is still provisional.
   * @typedef {Ctx & {
   *   saldoAnterior?: Numero,
   *   saldoActual?: Numero,
   *   saldoTickets?: Record<string, Numero>,
   *   ticketsProvisionales?: Record<string, boolean>
   * }} CtxPago
   */

  /** @typedef {{ nombre?: Texto, capacidad?: Numero }} CamionRuta */
  /**
   * Stop on the route sheet. orden: if missing, its position in the list. cobrar: cents.
   * @typedef {{
   *   orden?: Texto,
   *   ticket?: Texto,
   *   cliente?: Texto,
   *   direccion?: Texto,
   *   zona?: Texto,
   *   telefono?: Texto,
   *   cajas?: Numero,
   *   cobrar?: Numero,
   *   aviso?: Texto,
   *   productos?: Array<{ descripcion?: Texto, cajas?: Numero }>
   * }} Parada
   */
  /** @typedef {{ fecha?: Fecha, camion?: CamionRuta|null, paradas?: Array<Parada> }} DatosRuta */
  /**
   * @typedef {{
   *   fecha?: Fecha,
   *   camion?: CamionRuta|string|null,
   *   items?: Array<{ descripcion?: Texto, cajas?: Numero }>,
   *   totalCajas?: Numero
   * }} DatosCarga
   */

  /**
   * Row of the products table, with the amounts already as text.
   * @typedef {{ sku: string, cant: string, precio: string, total: string, desc: string }} FilaTabla
   */
  /**
   * Layout of the products table: column widths (w) and gaps between columns (g), in characters.
   * @typedef {{
   *   tituloPrecio: string,
   *   wSku: number,
   *   g1: number,
   *   wC: number,
   *   g2: number,
   *   wP: number,
   *   g3: number,
   *   wT: number
   * }} DisenoTabla
   */

  /**
   * Drawing measures in px: paper width, margin on each side, usable area, font size and row height.
   * @typedef {{ puntos: number, cols: number, margen: number, area: number, fuente: number, lh: number }} Medidas
   */
  /**
   * Options of html(), altoPx(), vistaPrevia() and ajustarAncho(); opcionesHtml() normalizes them. puntos: 120–2000
   * (otherwise 576). cols: minimum 8 (otherwise 42, or 60 with 800 dots or more). papelMm: roll width. id: only
   * ajustarAncho(). tramado: only aLienzo().
   * @typedef {{
   *   puntos?: Numero,
   *   cols?: Numero,
   *   paraImprimir?: boolean,
   *   papelMm?: Numero,
   *   titulo?: string,
   *   sinScript?: boolean,
   *   id?: string,
   *   tramado?: boolean
   * }} OpcionesHtml
   */
  /**
   * What imprimir() returns. metodo: the one actually used (everything that isn't "navegador" goes through PassPRNT).
   * aviso: fewer copies than asked for were printed or the receipt is too long.
   * url: PassPRNT's (only with that method).
   * @typedef {{
   *   ok: boolean,
   *   metodo: "passprnt"|"navegador",
   *   copias: number,
   *   altoPx: number,
   *   aviso: string|null,
   *   error: string|null,
   *   sugerirNavegador: boolean,
   *   url?: string
   * }} ResultadoImpresion
   */
  /**
   * Paper for system printing. base: the configured paper ("3" or "4") whose layout it uses. puntos and cols: if
   * given, they replace that paper's. carta: Letter sheet with normal pagination.
   * @typedef {{ mm: number, base: "3"|"4", puntos?: number, cols?: number, carta?: boolean }} PapelSistema
   */
  /** @typedef {{ papel: string, mm: number, carta: boolean, puntos: number, cols: number }} EspecSistema */

  var LP = (root.LP = root.LP || {});

  /* In Node (tests, Drive integration) there's no index.html loading the language core: it's loaded here, in Spanish
     (the usual language of those receipts) unless the caller sets LP_IDIOMA_INICIAL first. In the browser it's already loaded. */
  if (!LP.i18n && typeof module !== "undefined" && typeof require === "function") {
    var fsI = require("fs"),
      paI = require("path");
    if (!root.LP_IDIOMA_INICIAL) root.LP_IDIOMA_INICIAL = "es";
    ["03-i18n.js", "i18n/en.js", "i18n/es.js"].forEach(function (f) {
      new Function("window", "LP", fsI.readFileSync(paI.join(__dirname, f), "utf8"))(root, LP);
    });
  }

  /* ------------------------------------------------------------------
     1. TEXTS PRINTED ON RECEIPTS  (edit here; no need to avoid
        unusual accents: it prints as an image, full UTF-8 allowed)
     ------------------------------------------------------------------ */
  var TEXTS = LP.i18n.vivo(function () {
    return {
      // Default values if config.empresa doesn't carry the field
      empresaNombre: "Mi empresa",
      avisoLegal: "",
      lineaSoda: "",
      pie1: "",
      pie2: LP.t("alm.6"),

      // Sale receipt
      invoice: LP.t("rec.1"),
      ticket: LP.t("rec.2"),
      provisional: "(provisional)", // local number: the server confirms the final one when there's a connection
      provisionalCorto: "(prov.)",
      cotizacionNum: LP.t("rec.3"),
      fecha: LP.t("rec.4"),
      vendedor: LP.t("rec.5"),
      zona: LP.t("rec.6"),
      entrega: LP.t("rec.7"),
      cliente: LP.t("rec.8"),
      colSku: "SKU",
      colCant: LP.t("rec.9"),
      colPrecio: LP.t("rec.a"),
      colPrecioCorto: LP.t("rec.b"), // used if the paper is very narrow
      colTotal: LP.t("imp.15"),
      subtotal: LP.t("rec.c"),
      otrosCargos: LP.t("rec.d"),
      descuento: LP.t("rec.e"),
      iva: LP.t("rec.f"),
      soda: LP.t("rec.g"),
      total: LP.t("rec.h"),
      pagos: LP.t("rec.i"),
      pagosAnulados: LP.t("rec.pagosAnulados"),
      saldo: LP.t("rec.j"),
      articulos: LP.t("rec.k"),
      recibido: LP.t("rec.l"),
      cambio: LP.t("pos.1z"),
      referencia: LP.t("rec.m"),
      referenciaLarga: LP.t("rec.n"),
      notas: LP.t("ven.1l"),
      pagado: LP.t("rec.pag"),
      cotizacion: LP.t("rec.o"),
      anulado: LP.t("rec.p"),
      prueba: LP.t("rec.q"),
      firmaCliente: LP.t("com.1e"),

      // Payment receipt
      reciboPago: LP.t("rec.r"),
      reciboNum: LP.t("rec.s"),
      montoRecibido: LP.t("rec.t"),
      metodo: LP.t("rec.u"),
      aplicadoA: LP.t("pag.1g"),
      colMonto: LP.t("pag.15"),
      faltaTicket: LP.t("rec.falta"),
      saldoAnterior: LP.t("rec.w"),
      saldoActual: LP.t("rec.x"),
      recibidoPor: LP.t("rec.y"),

      // Route sheet and load list
      hojaRuta: LP.t("rec.z"),
      listaCarga: LP.t("rec.10"),
      camion: LP.t("rec.11"),
      paradas: LP.t("rec.12"),
      cajas: LP.t("ent.7"),
      cobrar: LP.t("ent.9"),
      totalCajas: LP.t("rec.13"),
      totalCobrar: LP.t("rec.14"),
      capacidad: LP.t("rec.15"),
      colProducto: LP.t("pers.c"),
      colCajas: LP.t("pers.5"),
      entregadoCasilla: LP.t("rec.16"),

      // Printer test page (its title; the banner of a sample sale or payment is "prueba", further up)
      paginaPrueba: LP.t("rec.17"),
    };
  });

  /* ------------------------------------------------------------------
     2. DRAWING SETTINGS
     ------------------------------------------------------------------ */
  var SETTINGS = {
    // System monospace font (the first one that exists on the computer)
    fuente: '"Courier New", Courier, "Roboto Mono", Menlo, monospace',
    anchoCaracterNode: 0.6, // character width / font size (approx. outside the browser)
    margenFraccion: 0.014, // margin on each side = 1.4 % of the width (576 px → 8 px)
    alturaRenglon: 1.22, // row height = font size × this
    altoMaxPassPRNT: 8000, // PassPRNT renders as an image: max ≈ 8000 px high
    altoLogoPx: 90, // logo height in the receipt header
    altoFirmaPx: 120, // signature height if the Linea doesn't carry it
    papelMm: { 3: 80, 4: 112 },
    puntosPorDefecto: { 3: 576, 4: 832 },
    columnasPorDefecto: { 3: 42, 4: 60 },
  };

  // One-color small logo, already in black and white at the size it prints (8 dots per mm): a grey or scaled picture gets ragged on
  // thermal paper. Drawn from the small cut in docs/BRAND.md with wider gaps between the pieces, so the paper doesn't close them.
  var ROUTERO_MARK =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAAoAQAAAACnHkmtAAABs0lEQVR42nWUQW7bMBRE36eEmgsj4g2qI+QAga0g" +
    "F+kRih6g/kH3PYNvEsbooksfQUuvAnpVxaDJLijFRmtxRXI+hsOZT0pmbphneXSzaFflm8MAaYYQyPMQ+i71DOThrOPGr2toRQ9sb3Fm/TxAM+" +
    "r6caVQSsFw86wuAPECejhxAKrsm6EZqsS6X/f3NKFKi9fIxoyVNSf2Zbo/QxfZmg/qYWL0aObAwTRpPDMQC6R46Im1+4Z3AP3oZYa+VB/XaLH4" +
    "YfRSehL+IRl0U3T4J4C76s24AOwwLTtaiDC5WFv4rpLN75ctHUdrQRUgAlEFassX9B3uP25hQQA10AtQ+YmPo714aLjK65KigZdIyav713l5tg" +
    "AB/P+hRGhCWfZAk8OFFbCDjkhxOYPh09SHWi5dc+4o4i0ZqCMoYc95H+MeVAWWsBmaWPmVBNyKpYS7KutKzJQS7IBWMNkB3c5MLWpSO0oScNCC" +
    "oR6FOWpLh6K04FgaKp1ctaXxOzqwOFgozdAkyWySDOu+CZKqnNjUnGBYBBJ/LG8LnwM/JSKZS7NhwYHA1yv77e2npxluv3OZ/xz+Ap7jwnnB+s" +
    "skAAAAAElFTkSuQmCC";

  /* ------------------------------------------------------------------
     3. UTILIDADES
     ------------------------------------------------------------------ */
  /**
   * Month and day names by the receipt's language (Intl with the locale; "nov 12, 2026" / "Nov 12, 2026").
   * @param {Date} d
   * @param {Intl.DateTimeFormatOptions} opts
   * @returns {string} "" if Intl fails
   */
  function intlName(d, opts) {
    try {
      return new Intl.DateTimeFormat(LP.i18n.locale(), opts).format(d);
    } catch (e) {
      return "";
    }
  }
  /**
   * @param {Date} d
   * @returns {string} without the abbreviation's final period
   */
  function shortMonth(d) {
    return intlName(d, { month: "short" }).replace(/\.$/, "");
  }
  /**
   * @param {Date} d
   * @returns {string}
   */
  function dayName(d) {
    return intlName(d, { weekday: "long" });
  }

  /**
   * @param {unknown} v any value: goes through String()
   * @returns {string} "" for null and undefined
   */
  function txt(v) {
    return v === null || v === undefined ? "" : String(v);
  }
  /**
   * @param {unknown} v any value: goes through Number()
   * @param {number} byDefault what's returned if v doesn't give a finite number
   * @returns {number}
   */
  function num(v, byDefault) {
    var n = Number(v);
    return isFinite(n) ? n : byDefault;
  }
  /**
   * @param {unknown} v any value: goes through Number()
   * @returns {number} rounded integer; 0 if v doesn't give a finite number
   */
  function ent(v) {
    return Math.round(num(v, 0));
  }

  /**
   * Visible length of a text (counts letters, not UTF-16 units)
   * @param {Texto} s
   * @returns {number}
   */
  function length(s) {
    return Array.from(txt(s)).length;
  }
  /**
   * @param {number} n
   * @returns {string} "" if n isn't positive
   */
  function spaces(n) {
    return n > 0 ? new Array(n + 1).join(" ") : "";
  }
  /**
   * @param {string} c
   * @param {number} n
   * @returns {string} "" if n isn't positive
   */
  function repeat(c, n) {
    return n > 0 ? new Array(n + 1).join(c) : "";
  }
  /**
   * @param {Texto} s
   * @returns {string} in NFC form (accented letters as a single piece)
   */
  function normalize(s) {
    s = txt(s);
    return s.normalize ? s.normalize("NFC") : s;
  }

  /**
   * @param {string} s
   * @param {number} width
   * @param {string} [alin] "der" or "cen"; any other value leaves the text on the left
   * @returns {string} with spaces only in front; unchanged if it's already `width` or longer
   */
  function align(s, width, alin) {
    var l = length(s);
    if (l >= width) return s;
    if (alin === "der") return spaces(width - l) + s;
    if (alin === "cen") return spaces(Math.floor((width - l) / 2)) + s;
    return s;
  }
  /**
   * @param {Texto} s
   * @param {number} width
   * @returns {string}
   */
  function right(s, width) {
    return align(txt(s), width, "der");
  }
  /**
   * @param {string} s
   * @param {number} width
   * @returns {string} with trailing spaces up to `width`
   */
  function fill(s, width) {
    var l = length(s);
    return l < width ? s + spaces(width - l) : s;
  }

  /**
   * Splits a text into rows of at most `width` letters: by words and,
   * if a single word is longer than the width, by letters. Never truncates.
   * @param {Texto} text
   * @param {number} width minimum 1
   * @returns {Array<string>} at least one row (empty if there's no text)
   */
  function split(text, width) {
    width = Math.max(1, Math.floor(width));
    /** @type {Array<string>} */
    var output = [];
    normalize(text)
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .forEach(function (paragraph) {
        paragraph = paragraph.replace(/\t/g, "    ").replace(/\s+$/, "");
        if (length(paragraph) <= width) {
          output.push(paragraph);
          return;
        }
        var current = "";
        paragraph
          .trim()
          .split(/\s+/)
          .forEach(function (p) {
            if (current && length(current) + 1 + length(p) <= width) {
              current += " " + p;
              return;
            }
            if (current) {
              output.push(current);
              current = "";
            }
            var letters = Array.from(p);
            while (letters.length > width) {
              output.push(letters.splice(0, width).join(""));
            }
            current = letters.join("");
          });
        if (current) output.push(current);
      });
    return output.length ? output : [""];
  }

  /**
   * $1,234.56  (centavos enteros → texto). Negativos: -$12.00
   * @param {Numero} cents
   * @returns {string}
   */
  function money(cents) {
    var c = ent(cents),
      sign = c < 0 ? "-" : "";
    c = Math.abs(c);
    var d = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var cc = String(c % 100);
    if (cc.length < 2) cc = "0" + cc;
    return sign + "$" + d + "." + cc;
  }
  /**
   * @param {Numero} n
   * @returns {string} integer with a thousands separator: "1,234"
   */
  function integer(n) {
    return String(ent(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /**
   * Accepts ISO ("2026-11-12T17:35:00Z"), "YYYY-MM-DD" (local date) or Date
   * @param {Fecha} v
   * @returns {Date|null} null if missing or not a valid date
   */
  function toDate(v) {
    if (v instanceof Date) return isNaN(v) ? null : v;
    var s = txt(v);
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    var d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
    return isNaN(d) ? null : d;
  }
  /**
   * @param {number} n
   * @returns {string} with two digits: "07"
   */
  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }
  /** @type {Record<string, Intl.DateTimeFormat>} one time format per locale */
  var fmtTime = {};
  /**
   * @param {Date} d
   * @returns {string} "5:35 p.m."
   */
  function hora12(d) {
    try {
      var loc = LP.i18n.locale();
      if (!fmtTime[loc]) fmtTime[loc] = new Intl.DateTimeFormat(loc, { hour: "numeric", minute: "2-digit" });
      return fmtTime[loc].format(d);
    } catch (e) {
      /* sin Intl: a mano */
    }
    var h = d.getHours(),
      ampm = h < 12 ? "a.m." : "p.m.";
    return (h % 12 || 12) + ":" + pad2(d.getMinutes()) + " " + ampm;
  }
  /**
   * "nov 12, 2026  5:35 p.m."  (the real receipt's format)
   * @param {Fecha} v
   * @returns {string} the text as is if it isn't a date
   */
  function receiptDate(v) {
    var d = toDate(v);
    if (!d) return txt(v);
    var dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(txt(v)); // "YYYY-MM-DD" no trae hora
    return shortMonth(d) + " " + d.getDate() + ", " + d.getFullYear() + (dateOnly ? "" : "  " + hora12(d));
  }
  /**
   * "11/12/2026"
   * @param {Fecha} v
   * @returns {string} the text as is if it isn't a date
   */
  function shortDate(v) {
    var d = toDate(v);
    if (!d) return txt(v);
    return pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + "/" + d.getFullYear();
  }
  /**
   * "jueves 11/13/2026"
   * @param {Fecha} v
   * @returns {string} the text as is if it isn't a date
   */
  function dayDate(v) {
    var d = toDate(v);
    if (!d) return txt(v);
    return dayName(d) + " " + shortDate(d);
  }

  /**
   * @param {Texto} s
   * @returns {string} with & < > " ' escaped for HTML
   */
  function esc(s) {
    return txt(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * @param {unknown} src
   * @returns {src is string}
   */
  function isImage(src) {
    return typeof src === "string" && /^data:image\//.test(src);
  }

  // Short Linea constructors
  /**
   * @param {Texto} text
   * @param {Alin} [alin] "izq" by default
   * @param {Estilo & Record<string, unknown>} [style] all its own properties are copied to the Linea, whether or not
   *   they're from Estilo
   * @returns {LineaTexto}
   */
  function T(text, alin, style) {
    /** @type {LineaTexto & Record<string, unknown>} */
    var l = { tipo: "texto", texto: txt(text), alin: alin || "izq" };
    if (style) for (var k in style) if (Object.prototype.hasOwnProperty.call(style, k)) l[k] = style[k];
    return l;
  }
  /**
   * @param {string} [c] "-" by default
   * @returns {LineaRegla}
   */
  function R(c) {
    return { tipo: "regla", caracter: c || "-" };
  }
  /**
   * @param {number} [n] 1 by default
   * @returns {LineaEspacio}
   */
  function E(n) {
    return { tipo: "espacio", n: n === undefined ? 1 : n };
  }

  /** @returns {Array<Linea>} the Routero logo that closes what the customer takes home (sale, quote and payment receipt) */
  function routeroMark() {
    return [E(1), { tipo: "imagen", src: ROUTERO_MARK, altoPx: 40, etiqueta: "[Routero]" }];
  }

  /**
   * Label on the left, value on the right. If they don't fit in one row,
   * the label goes alone and the value below, aligned right.
   * @param {Texto} label
   * @param {Texto} value
   * @param {number} cols
   * @param {Estilo} [style]
   * @returns {Array<LineaTexto>}
   */
  function par(label, value, cols, style) {
    label = normalize(label);
    value = normalize(value);
    if (length(label) + 1 + length(value) <= cols) {
      return [T(label + spaces(cols - length(label) - length(value)) + value, "izq", style)];
    }
    var r = [T(label, "izq", style)];
    split(value, cols).forEach(function (v) {
      r.push(T(right(v, cols), "izq", style));
    });
    return r;
  }

  /**
   * Totals row: label aligned right ending at
   * (cols - amountWidth) and the amount aligned right at the end of the paper.
   * @param {Texto} label
   * @param {Texto} value
   * @param {number} cols
   * @param {number} amountWidth
   * @param {Estilo} [style]
   * @returns {Array<LineaTexto>}
   */
  function parTotal(label, value, cols, amountWidth, style) {
    var zone = Math.max(1, cols - amountWidth);
    var parts = split(label, zone),
      /** @type {Array<LineaTexto>} */
      r = [];
    parts.forEach(function (p, i) {
      var line = right(p, zone);
      if (i === parts.length - 1) line += right(value, cols - zone);
      r.push(T(line, "izq", style));
    });
    return r;
  }

  /**
   * Width of the amounts column for a group of values
   * @param {Array<Texto>} values
   * @param {number} [min]
   * @returns {number} the longest value plus 2, or `min` if larger
   */
  function amountsWidth(values, min) {
    var w = min || 0;
    values.forEach(function (v) {
      w = Math.max(w, length(v) + 2);
    });
    return w;
  }

  /* ------------------------------------------------------------------
     Configuration: columns and dots of the active paper
     ------------------------------------------------------------------ */
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {"3"|"4"} "3" if config.impresion.papel is missing or isn't "4"
   */
  function paperOf(config) {
    var p = txt(config && config.impresion && config.impresion.papel) || "3";
    return p === "4" ? "4" : "3";
  }
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {number} columns of the active paper: the configured ones if between 16 and 120; otherwise 42 (3") or 60 (4")
   */
  function columns(config) {
    var imp = (config && config.impresion) || {},
      paper = paperOf(config);
    var c = Math.floor(num(imp.columnas && imp.columnas[paper], 0));
    if (!(c >= 16 && c <= 120)) c = SETTINGS.columnasPorDefecto[paper];
    return c;
  }
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {number} dots of the active paper: the configured ones if between 120 and 832; otherwise 576 (3") or 832 (4")
   */
  function points(config) {
    var imp = (config && config.impresion) || {},
      paper = paperOf(config);
    var p = Math.floor(num(imp.puntos && imp.puntos[paper], 0));
    if (!(p >= 120 && p <= 832)) p = SETTINGS.puntosPorDefecto[paper];
    return p;
  }
  /**
   * The company's texts for the header and the footer; whatever config.empresa doesn't carry comes from TEXTOS.
   * @param {Ctx|null} [ctx]
   * @returns {{ nombre: string, telefono: string, avisoLegal: string, lineaSoda: string, pie1: string, pie2: string }}
   */
  function company(ctx) {
    var e = (ctx && ctx.config && ctx.config.empresa) || {};
    return {
      nombre: e.nombre || TEXTS.empresaNombre,
      telefono: txt(e.telefono),
      avisoLegal: e.avisoLegal === undefined ? TEXTS.avisoLegal : txt(e.avisoLegal),
      lineaSoda: e.lineaSoda === undefined ? TEXTS.lineaSoda : txt(e.lineaSoda),
      pie1: e.pie1 === undefined ? TEXTS.pie1 : txt(e.pie1),
      pie2: e.pie2 === undefined ? TEXTS.pie2 : txt(LP.t.val(e.pie2)),
    };
  }
  /**
   * @param {Ctx|null} [ctx]
   * @returns {number} ctx.cols if 8 or more; otherwise the configured paper's columns
   */
  function colsOf(ctx) {
    var c = ctx && ctx.cols ? Math.floor(num(ctx.cols, 0)) : 0;
    return c >= 8 ? c : columns(ctx && ctx.config);
  }
  /**
   * @param {ConfigRecibo|null|undefined} config
   * @param {string} truckId
   * @returns {string} the name in config.camiones, or the id itself if it isn't there
   */
  function truckName(config, truckId) {
    var list = (config && config.camiones) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === truckId) return txt(list[i].nombre);
    return txt(truckId);
  }

  /* ------------------------------------------------------------------
     4. SALE RECEIPT
     ------------------------------------------------------------------ */

  /**
   * Splits the products table's columns by the paper width.
   * Returns null if they don't fit even with short titles (then the stacked format is used).
   * @param {number} cols
   * @param {Array<FilaTabla>} rows
   * @returns {DisenoTabla|null}
   */
  function tableLayout(cols, rows) {
    var attempts = [TEXTS.colPrecio, TEXTS.colPrecioCorto];
    for (var i = 0; i < attempts.length; i++) {
      var wSku = length(TEXTS.colSku);
      var wC =
        amountsWidth(
          rows.map(function (f) {
            return f.cant;
          }),
          length(TEXTS.colCant) + 2
        ) - 2;
      var wP =
        amountsWidth(
          rows.map(function (f) {
            return f.precio;
          }),
          length(attempts[i]) + 2
        ) - 2;
      var wT =
        amountsWidth(
          rows.map(function (f) {
            return f.total;
          }),
          length(TEXTS.colTotal) + 2
        ) - 2;
      var needed = wSku + wC + wP + wT + 3; // 3 = a minimum space between columns
      if (needed > cols) continue;
      var extra = cols - needed;
      // The leftover space is split among the 3 gaps (more to the first, like the real receipt)
      var g1 = 1 + Math.ceil(extra * 0.4),
        g2 = 1 + Math.floor(extra * 0.25);
      var g3 = cols - (wSku + wC + wP + wT + g1 + g2);
      return { tituloPrecio: attempts[i], wSku: wSku, g1: g1, wC: wC, g2: g2, wP: wP, g3: g3, wT: wT };
    }
    return null;
  }
  /**
   * A row of the table (the titles or a product), with each text in its column.
   * @param {DisenoTabla} d
   * @param {string} sku
   * @param {string} qty
   * @param {string} price
   * @param {string} total
   * @returns {string}
   */
  function tableRow(d, sku, qty, price, total) {
    return (
      fill(sku, d.wSku + d.g1 - 1) +
      " " +
      right(qty, d.wC) +
      spaces(d.g2) +
      right(price, d.wP) +
      spaces(d.g3) +
      right(total, d.wT)
    );
  }

  /**
   * @param {LineaVenta} l
   * @returns {string} the description (with "24 ct" if it doesn't carry the units per case) or the "no description" text
   */
  function lineDescription(l) {
    var d = normalize(l.descripcion || "").trim();
    // Adds "24 ct" if the description doesn't already carry the units per case
    if (l.unidades && !/\b\d+\s*ct\b/i.test(d)) d = (d ? d + " " : "") + ent(l.unidades) + " ct";
    return d || LP.t("rec.sd");
  }

  /**
   * Receipt for a sale or quote.
   * @param {VentaRecibo|null} [sale]  sale object (SPEC §3)
   * @param {CtxVenta|null} [ctx]    object
   *   { config, pagos:[{fecha,metodo,referencia,monto,recibido?}], pagado, saldo, cols? }
   * @return {Array<Linea>} Linea[]
   */
  function saleLines(sale, ctx) {
    sale = sale || {};
    ctx = ctx || {};
    var cfg = ctx.config || {},
      co = company(ctx),
      cols = colsOf(ctx);
    var imp = cfg.impresion || {},
      taxes = cfg.impuestos || {};
    // The company's customization (config.personalizacion: see js/05-customization.js). Without it, everything prints as always.
    var pers = cfg.personalizacion || {},
      persRec = pers.recibo || {},
      persMod = pers.modulos || {};
    /**
     * @param {string} field
     * @returns {boolean} false only if the company turned that receipt field off
     */
    function opts(field) {
      return persRec[field] !== false;
    }
    /**
     * @param {string} key
     * @param {string} def what's used if the company didn't set its word
     * @returns {string} the company's word, with an initial capital
     */
    function vocR(key, def) {
      var e = pers.vocabulario && pers.vocabulario[key];
      var s = e && typeof e.s === "string" ? e.s.replace(/\s+/g, " ").trim() : "";
      return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : def;
    }
    var withTaxes = persMod.impuestos !== false;
    var isQuote = sale.tipo === "cotizacion";
    var voided = sale.estado === "anulada";
    var lineList = sale.lineas || [];
    var cli = sale.cliente || {};
    /** @type {Array<Linea>} */
    var L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }

    // Totals (if they don't come computed, they're computed here in cents)
    var subtotal =
      sale.subtotal !== undefined
        ? ent(sale.subtotal)
        : lineList.reduce(function (s, l) {
            return s + ent(l.cajas) * ent(l.precio);
          }, 0);
    var others = ent(sale.otrosCargos),
      discount = ent(sale.descuento);
    var iva = ent(sale.iva),
      soda = ent(sale.sodaTax);
    var total = sale.total !== undefined ? ent(sale.total) : subtotal + others - discount + iva + soda;
    var payments = ctx.pagos || [];
    var paid =
      ctx.pagado !== undefined
        ? ent(ctx.pagado)
        : payments.reduce(function (s, p) {
            return s + ent(p.monto);
          }, 0);
    var balance = ctx.saldo !== undefined ? ent(ctx.saldo) : total - paid;
    var items = lineList.reduce(function (s, l) {
      return s + ent(l.cajas);
    }, 0);

    // 0. Company logo (optional: Settings → Company and receipt)
    var mk = cfg.marca || {};
    // The logo lives in Storage (config.marca.logo = "storage:<path>"): the receipt takes the image from the session's in-memory copy.
    var logoImage = mk.logoEnRecibo && LP.fotosStorage ? LP.fotosStorage.logoEnMemoria(mk.logo) : "";
    if (logoImage) add({ tipo: "imagen", src: logoImage, altoPx: SETTINGS.altoLogoPx, etiqueta: "[logo]" });
    // 1. Full-width legal notice (if there's no notice, the company name opens the receipt)
    if (co.avisoLegal) add(T(co.avisoLegal, "izq"));
    else add(T(co.nombre, "cen", { negrita: true, dobleAncho: true }));
    // 2. Soda Tax line, centered
    if (co.lineaSoda) add(T(co.lineaSoda, "cen"));
    // 3. Phone, centered
    if (co.telefono && opts("telefonoEmpresa")) add(T(co.telefono, "cen"));
    // 4. Blank row
    add(E(1));

    // Marcas especiales arriba
    if (isQuote) {
      add(T(TEXTS.cotizacion, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }
    if (voided) {
      add(T(TEXTS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
      add(E(1));
    }
    if (sale.demo) {
      add(T(TEXTS.prueba, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }

    // 5. Pares etiqueta / valor
    if (isQuote) {
      add(par(TEXTS.cotizacionNum, sale.cotizacion || sale.numero || sale.invoice || sale.id || "", cols));
    } else {
      if (sale.invoice) add(par(TEXTS.invoice, sale.invoice, cols));
      if (sale.ticket !== null && sale.ticket !== undefined)
        add(par(TEXTS.ticket, sale.ticket + (sale.ticketProvisional ? " " + TEXTS.provisional : ""), cols));
    }
    add(par(TEXTS.fecha, receiptDate(sale.fecha), cols));
    if (sale.vendedor && opts("vendedor")) add(par(vocR("vendedor", LP.t("pers.a")) + ":", sale.vendedor, cols));
    if (cli.zona && opts("zona")) add(par(TEXTS.zona, cli.zona, cols));
    if (sale.entrega && sale.entrega.fecha && !isQuote && opts("entrega") && persMod.entregas !== false) {
      var ent_ = shortDate(sale.entrega.fecha);
      var cam = sale.entrega.camionId ? truckName(cfg, sale.entrega.camionId) : "";
      add(par(TEXTS.entrega, ent_ + (cam ? "  " + cam : ""), cols));
    }
    add(E(1));

    // 6. Cliente
    add(T(vocR("cliente", LP.t("pers.1")) + ":"));
    if (cli.zona && opts("zona")) add(T(cli.zona));
    var dirName = txt(LP.t.val(cli.nombre)) + (cli.direccion ? " (" + cli.direccion + ")" : "");
    if (dirName) add(T(dirName));
    if (cli.telefono && opts("telefonoCliente")) add(T(cli.telefono));
    add(E(1));

    // 7–8. Products table
    var rows = lineList.map(function (l) {
      return {
        sku: txt(l.sku),
        cant: integer(l.cajas),
        precio: money(l.precio),
        total: money(ent(l.cajas) * ent(l.precio)),
        desc: lineDescription(l),
      };
    });
    var d = tableLayout(cols, rows);
    if (d) {
      add(
        T(tableRow(d, TEXTS.colSku, TEXTS.colCant, d.tituloPrecio, TEXTS.colTotal), "izq", {
          inverso: true,
          negrita: true,
        })
      );
    } else {
      // Paper too narrow: "Qty x Price" on the left and Total on the right
      add(par(TEXTS.colCant + " x " + TEXTS.colPrecioCorto, TEXTS.colTotal, cols, { inverso: true, negrita: true }));
    }
    add(E(1));
    rows.forEach(function (f) {
      var desc = f.desc;
      if (d) {
        var skuFits = length(f.sku) <= d.wSku + d.g1 - 1;
        if (f.sku && !skuFits) desc = f.sku + " " + desc;
        add(T(tableRow(d, skuFits ? f.sku : "", f.cant, f.precio, f.total)));
      } else {
        add(par(f.cant + " x " + f.precio, f.total, cols));
        if (f.sku) desc = f.sku + " " + desc;
      }
      add(T(desc)); // row 2: full description (wraps by itself if it doesn't fit)
      add(E(1)); // blank line between products
    });

    // 9. Dashed rule
    add(R("-"));

    // 10. Totales
    var etIva = TEXTS.iva.replace("{pct}", txt(num(taxes.ivaPct, 8)));
    var etSoda = taxes.sodaNombre
      ? txt(taxes.sodaNombre) + ":"
      : TEXTS.soda.replace("{c}", txt(num(taxes.sodaCentavosOz, 1.5)));
    var amounts = [
      money(subtotal),
      money(others),
      money(-discount),
      money(iva),
      money(soda),
      money(total),
      money(paid),
      money(balance),
      integer(items),
    ];
    var wM = amountsWidth(amounts, 12);
    add(parTotal(TEXTS.subtotal, money(subtotal), cols, wM));
    if (others) add(parTotal(TEXTS.otrosCargos, money(others), cols, wM));
    if (discount) add(parTotal(TEXTS.descuento, money(-discount), cols, wM));
    if (withTaxes) {
      add(parTotal(etIva, money(iva), cols, wM));
      add(parTotal(etSoda, money(soda), cols, wM));
    }
    add(parTotal(TEXTS.total, money(total), cols, wM, { negrita: true, dobleAlto: true }));
    add(E(1));

    // 11. Payments / Balance / Total items  (the quote carries no payments)
    if (!isQuote) {
      add(parTotal(TEXTS.pagos, money(paid), cols, wM));
      add(parTotal(TEXTS.saldo, money(balance), cols, wM, { negrita: true }));
    }
    add(parTotal(TEXTS.articulos, integer(items), cols, wM));

    // 12. Payment breakdown (date, method, reference, amount) + Received / Change
    if (!isQuote && payments.length && opts("desglosePagos")) {
      add(E(1));
      add(T(voided ? TEXTS.pagosAnulados : TEXTS.pagos));
      payments.forEach(function (p) {
        add(par(shortDate(p.fecha) + " " + txt(LP.t.val(p.metodo)), money(p.monto), cols));
        if (p.referencia) add(T("  " + TEXTS.referencia + " " + txt(p.referencia)));
        var received = ent(p.recibido);
        if (p.recibido !== undefined && p.recibido !== null && received > ent(p.monto)) {
          add(parTotal(TEXTS.recibido, money(received), cols, wM));
          add(parTotal(TEXTS.cambio, money(received - ent(p.monto)), cols, wM, { negrita: true }));
        }
      });
    }

    // 13. PAID stamp (only a normal sale, not voided, with balance 0) / VOID
    if (!isQuote && !voided && balance === 0) {
      add(E(1));
      add(T(TEXTS.pagado, "cen", { inverso: true, negrita: true, dobleAlto: true, dobleAncho: true }));
    }
    if (voided) {
      add(E(1));
      add(T(TEXTS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
    }

    // (extra) The sale's notes, if any
    if (txt(sale.notas).trim() && opts("notas")) {
      add(E(1));
      add(T(TEXTS.notas + " " + txt(sale.notas).trim()));
    }

    // 14. Signature: image (or space), line and "Customer signature". The one given at delivery only fills the blank
    // space: it never replaces the sale's own, nor prints where the company turned the line off.
    var delivery = sale.entrega || {};
    var hasSignature = isImage(sale.firma);
    var signedAtDelivery =
      !hasSignature && delivery.estado === "entregado" && persMod.entregas !== false && isImage(delivery.firma);
    if ((hasSignature || imp.mostrarFirma !== false) && opts("firma")) {
      var signature = signedAtDelivery ? delivery.firma : sale.firma;
      var signer = signedAtDelivery ? delivery.firmaNombre || delivery.recibidoPor : sale.firmaNombre;
      add(E(1));
      if (isImage(signature)) add({ tipo: "imagen", src: signature, altoPx: SETTINGS.altoFirmaPx });
      else add(E(3));
      add(R("_"));
      add(T(TEXTS.firmaCliente + (signer ? ": " + signer : ""), "cen"));
    }
    add(E(1));
    // 15–16. Pies centrados
    if (co.pie1) add(T(co.pie1, "cen"));
    if (co.pie2) add(T(co.pie2, "cen"));
    add(routeroMark());
    // 17. Three blank rows (so the cut doesn't eat the footer)
    add(E(3));
    return L;
  }

  /* ------------------------------------------------------------------
     5. OTROS DOCUMENTOS
     ------------------------------------------------------------------ */

  /**
   * Payment receipt (REC-…).
   * @param {PagoRecibo|null} [payment]  payment object (SPEC §3)
   * @param {CtxPago|null} [ctx]   object { config, saldoAnterior, saldoActual, cols? }
   * @returns {Array<Linea>}
   */
  function paymentLines(payment, ctx) {
    payment = payment || {};
    ctx = ctx || {};
    var co = company(ctx),
      cols = colsOf(ctx);
    var cli = payment.cliente || {},
      /** @type {Array<Linea>} */
      L = [];
    var persP = (ctx.config && ctx.config.personalizacion) || {};
    /**
     * @param {string} key
     * @param {string} def what's used if the company didn't set its word
     * @returns {string} the company's word, with an initial capital
     */
    function vocP(key, def) {
      var e = persP.vocabulario && persP.vocabulario[key];
      var s = e && typeof e.s === "string" ? e.s.replace(/\s+/g, " ").trim() : "";
      return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : def;
    }
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var app = payment.aplicaciones || [];
    var amounts = [money(payment.monto), money(ctx.saldoAnterior), money(ctx.saldoActual)].concat(
      app.map(function (a) {
        return money(a.monto);
      })
    );
    var wM = amountsWidth(amounts, 12);

    add(T(co.nombre, "cen", { negrita: true })); // aviso corto
    if (co.telefono) add(T(co.telefono, "cen"));
    add(E(1));
    add(T(TEXTS.reciboPago, "cen", { negrita: true, dobleAncho: true }));
    add(E(1));
    if (payment.anulado) {
      add(T(TEXTS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
      add(E(1));
    }
    if (payment.demo) {
      add(T(TEXTS.prueba, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }
    add(
      par(TEXTS.reciboNum, (payment.recibo || "") + (payment.reciboProvisional ? " " + TEXTS.provisional : ""), cols)
    );
    add(par(TEXTS.fecha, receiptDate(payment.fecha), cols));
    if (payment.vendedor) add(par(vocP("vendedor", LP.t("pers.a")) + ":", payment.vendedor, cols));
    add(E(1));
    add(T(vocP("cliente", LP.t("pers.1")) + ":"));
    add(T(txt(LP.t.val(cli.nombre)) + (cli.direccion ? " (" + cli.direccion + ")" : "")));
    add(E(1));
    add(par(TEXTS.montoRecibido, money(payment.monto), cols, { negrita: true, dobleAlto: true }));
    if (payment.metodo) add(par(TEXTS.metodo, LP.t.val(payment.metodo), cols));
    if (payment.referencia) add(par(TEXTS.referenciaLarga, payment.referencia, cols));
    if (payment.nota) add(T(TEXTS.notas + " " + payment.nota));
    add(E(1));
    // Tabla "Aplicado a": ticket | monto
    add(par(TEXTS.aplicadoA + " " + LP.t("rec.tk"), TEXTS.colMonto, cols, { inverso: true, negrita: true }));
    var provTickets = ctx.ticketsProvisionales || {},
      left = ctx.saldoTickets || {};
    app.forEach(function (a) {
      add(
        par(
          LP.t("imp.w") + " " + txt(a.ticket) + (provTickets[a.ventaId] ? " " + TEXTS.provisionalCorto : ""),
          money(a.monto),
          cols
        )
      );
      var rest = left[a.ventaId || ""];
      if (rest !== undefined) add(par("  " + TEXTS.faltaTicket, money(rest), cols));
    });
    add(R("-"));
    if (ctx.saldoAnterior !== undefined) add(parTotal(TEXTS.saldoAnterior, money(ctx.saldoAnterior), cols, wM));
    if (ctx.saldoActual !== undefined)
      add(parTotal(TEXTS.saldoActual, money(ctx.saldoActual), cols, wM, { negrita: true }));
    add(E(4));
    add(R("_"));
    add(T(TEXTS.recibidoPor + (payment.vendedor ? ": " + payment.vendedor : ""), "cen"));
    add(E(1));
    if (co.pie2) add(T(co.pie2, "cen"));
    add(routeroMark());
    add(E(3));
    return L;
  }

  /**
   * Route sheet for a truck.
   * datos = { fecha, camion:{nombre,capacidad}, paradas:[{orden,ticket,cliente,direccion,zona,telefono,cajas,cobrar,aviso,
   * productos:[{descripcion,cajas}]}] }
   * @param {DatosRuta|null} [data]
   * @param {Ctx|null} [ctx] { config, cols? }
   * @returns {Array<Linea>}
   */
  function routeLines(data, ctx) {
    data = data || {};
    ctx = ctx || {};
    var cols = colsOf(ctx),
      /** @type {Array<Linea>} */
      L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var cam = data.camion || {},
      stops = data.paradas || [];
    var totalBoxes = stops.reduce(function (s, p) {
      return s + ent(p.cajas);
    }, 0);
    var totalToCollect = stops.reduce(function (s, p) {
      return s + ent(p.cobrar);
    }, 0);

    add(T(TEXTS.hojaRuta, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(par(TEXTS.fecha, dayDate(data.fecha), cols));
    add(par(TEXTS.camion, txt(cam.nombre), cols));
    add(par(TEXTS.paradas, String(stops.length), cols));
    add(par(TEXTS.cajas, integer(totalBoxes) + (cam.capacidad ? " / " + integer(cam.capacidad) : ""), cols));
    if (cam.capacidad && totalBoxes > ent(cam.capacidad)) {
      add(
        T(
          LP.t("rec.18") + " " + integer(totalBoxes - ent(cam.capacidad)) + " " + LP.t("pl.cajas").toUpperCase(),
          "cen",
          { inverso: true, negrita: true }
        )
      );
    }
    add(R("="));
    stops.forEach(function (p, i) {
      var left = "#" + txt(p.orden !== undefined && p.orden !== null ? p.orden : i + 1);
      add(par(left, p.ticket ? LP.t("imp.w") + " " + txt(p.ticket) : "", cols, { negrita: true, inverso: true }));
      add(T(txt(p.cliente), "izq", { negrita: true }));
      if (p.direccion) add(T(p.direccion));
      var zt = [txt(p.zona), txt(p.telefono)].filter(Boolean).join("  Tel ");
      if (zt) add(T(zt));
      add(par(TEXTS.cajas + " " + integer(p.cajas), TEXTS.cobrar + " " + money(p.cobrar), cols, { negrita: true }));
      (p.productos || []).forEach(function (x) {
        add(T("  " + integer(x.cajas) + " x " + txt(x.descripcion)));
      });
      if (p.aviso) add(T(LP.t("rec.19") + " " + txt(p.aviso)));
      add(T(TEXTS.entregadoCasilla));
      add(R("-"));
    });
    add(
      parTotal(TEXTS.totalCajas, integer(totalBoxes), cols, amountsWidth([money(totalToCollect)], 12), {
        negrita: true,
      })
    );
    add(
      parTotal(TEXTS.totalCobrar, money(totalToCollect), cols, amountsWidth([money(totalToCollect)], 12), {
        negrita: true,
      })
    );
    add(E(3));
    return L;
  }

  /**
   * Load list (sum of cases per product) for a truck.
   * datos = { fecha, camion, items:[{descripcion,cajas}], totalCajas }
   * `camion` can be {nombre,capacidad} or the name as text.
   * @param {DatosCarga|null} [data]
   * @param {Ctx|null} [ctx] { config, cols? }
   * @returns {Array<Linea>}
   */
  function loadLines(data, ctx) {
    data = data || {};
    ctx = ctx || {};
    var cols = colsOf(ctx),
      /** @type {Array<Linea>} */
      L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var cam = typeof data.camion === "object" && data.camion ? data.camion : { nombre: txt(data.camion) };
    var items = data.items || [];
    var total =
      data.totalCajas !== undefined
        ? ent(data.totalCajas)
        : items.reduce(function (s, it) {
            return s + ent(it.cajas);
          }, 0);
    var wC = amountsWidth(
      items
        .map(function (it) {
          return integer(it.cajas);
        })
        .concat([integer(total), TEXTS.colCajas]),
      7
    );

    add(T(TEXTS.listaCarga, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(par(TEXTS.fecha, dayDate(data.fecha), cols));
    add(par(TEXTS.camion, txt(cam.nombre), cols));
    add(E(1));
    add(T(fill(TEXTS.colProducto, cols - wC) + right(TEXTS.colCajas, wC), "izq", { inverso: true, negrita: true }));
    items.forEach(function (it) {
      // "[ ] description" on the left (wraps) and the cases on the first row, on the right
      var parts = split(txt(it.descripcion), Math.max(1, cols - wC - 4));
      parts.forEach(function (p, i) {
        add(T(i === 0 ? fill("[ ] " + p, cols - wC) + right(integer(it.cajas), wC) : "    " + p));
      });
    });
    add(R("-"));
    add(parTotal(TEXTS.totalCajas, integer(total), cols, wC, { negrita: true, dobleAlto: true }));
    if (cam.capacidad) {
      var cap = ent(cam.capacidad);
      add(parTotal(TEXTS.capacidad, integer(cap), cols, wC));
      if (total > cap)
        add(
          T(LP.t("rec.1a") + " " + integer(total - cap) + " " + LP.t("pl.cajas").toUpperCase(), "cen", {
            inverso: true,
            negrita: true,
          })
        );
    }
    add(E(3));
    return L;
  }

  /**
   * Test page: column ruler, styles, width. ctx = { config, cols? }
   * @param {Ctx|null} [ctx]
   * @returns {Array<Linea>}
   */
  function testLines(ctx) {
    ctx = ctx || {};
    var cfg = ctx.config || {},
      cols = colsOf(ctx),
      /** @type {Array<Linea>} */
      L = [],
      co = company(ctx);
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var paper = paperOf(cfg),
      pts = points(cfg);
    var method = (cfg.impresion && cfg.impresion.metodo) || "passprnt";
    var tens = "",
      units = "";
    for (var i = 1; i <= cols; i++) {
      units += String(i % 10);
      tens += i % 10 === 0 ? String((i / 10) % 10) : " ";
    }

    add(T(TEXTS.paginaPrueba, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(T(co.nombre, "cen"));
    add(par(TEXTS.fecha, receiptDate(new Date()), cols));
    var sysPaper = cfg.impresion && cfg.impresion.papelSistema;
    add(par(LP.t("rec.1b"), sysPaper ? LP.t("imps.papel." + sysPaper) : LP.t("fx.pulgadas", { n: paper }), cols));
    add(par(LP.t("rec.1c"), String(pts), cols));
    add(par(LP.t("rec.1d"), String(cols), cols));
    add(
      par(
        LP.t("rec.u"),
        method === "sistema"
          ? LP.t("imps.metodo")
          : method === "navegador"
            ? LP.t("imp.n")
            : method === "directa"
              ? LP.t("dir.metodo")
              : "Star PassPRNT",
        cols
      )
    );
    var language = (cfg.impresion && cfg.impresion.lenguaje) || "auto";
    if (method === "passprnt" || method === "directa")
      add(par(LP.t("rec.lenguaje"), LP.t("imp.lenguaje." + language), cols));
    add(E(1));
    add(T(LP.t("rec.1e")));
    add(T(tens));
    add(T(units));
    add(R("-"));
    add(T(LP.t("rec.1f"), "izq"));
    add(T(LP.t("rec.1g"), "cen"));
    add(T(LP.t("rec.1h"), "der"));
    add(T(LP.t("rec.1i"), "izq", { negrita: true }));
    add(T(LP.t("rec.1j"), "izq", { dobleAlto: true }));
    add(T(LP.t("rec.1k"), "izq", { dobleAncho: true }));
    add(T(LP.t("rec.1l"), "cen", { dobleAlto: true, dobleAncho: true, negrita: true }));
    add(T(LP.t("rec.1m"), "cen", { inverso: true, negrita: true }));
    add(R("="));
    add(T(LP.t("rec.ac") + " áéíóú ÁÉÍÓÚ ñÑ ü ¡¿ $1,234.56"));
    add(parTotal(TEXTS.total, money(12345678), cols, 14, { negrita: true, dobleAlto: true }));
    add(E(1));
    add(T(LP.t("rec.1n"), "izq"));
    add(E(1));
    add(T(co.pie2, "cen"));
    add(E(3));
    return L;
  }

  /* ------------------------------------------------------------------
     6. PLAIN TEXT: converts Linea[] into rows already fitted
     ------------------------------------------------------------------ */

  /**
   * Rows with their style (used by aTexto and html). In double-width rows the
   * text has at most cols/2 letters (each letter takes 2 columns).
   * @param {Lineas} lineas
   * @param {Numero} [cols] 42 by default; minimum 2
   * @returns {Array<Renglon>}
   */
  function lines(lineas, cols) {
    cols = Math.max(2, Math.floor(num(cols, 42)));
    /** @type {Array<Renglon>} */
    var out = [];
    (lineas || []).forEach(function (l) {
      if (!l) return;
      var type = l.tipo || "texto";
      if (type === "espacio") {
        var n = l.n === undefined ? 1 : Math.max(0, Math.floor(num(l.n, 1)));
        for (var i = 0; i < n; i++) out.push({ tipo: "texto", texto: "" });
        return;
      }
      if (type === "regla") {
        var c = Array.from(txt(l.caracter) || "-")[0];
        out.push({ tipo: "texto", texto: repeat(c, cols), negrita: !!l.negrita });
        return;
      }
      if (type === "imagen") {
        if (isImage(l.src)) {
          out.push({
            tipo: "imagen",
            src: l.src,
            etiqueta: l.etiqueta || "[firma]",
            altoPx: Math.max(10, Math.floor(num(l.altoPx, SETTINGS.altoFirmaPx))),
          });
        }
        return;
      }
      if (type === "salto") {
        out.push({ tipo: "salto" });
        return;
      }
      // texto
      var logicalWidth = l.dobleAncho ? Math.floor(cols / 2) : cols;
      split(l.texto, logicalWidth).forEach(function (p) {
        var s = align(p, logicalWidth, l.alin);
        s = l.inverso ? fill(s, logicalWidth) : s.replace(/\s+$/, "");
        out.push({
          tipo: "texto",
          texto: s,
          negrita: !!l.negrita,
          dobleAlto: !!l.dobleAlto,
          dobleAncho: !!l.dobleAncho,
          inverso: !!l.inverso,
        });
      });
    });
    return out;
  }

  /**
   * → string[] of plain text already fitted (no row > cols).
   * @param {Lineas} lineas
   * @param {Numero} [cols] 42 by default
   * @returns {Array<string>}
   */
  function toText(lineas, cols) {
    cols = Math.floor(num(cols, 42));
    /** @type {Array<string>} */
    var r = [];
    lines(lineas, cols).forEach(function (x) {
      if (x.tipo === "imagen") r.push(align(x.etiqueta || "[firma]", cols, "cen"));
      else if (x.tipo === "texto") r.push(x.texto);
    });
    return r;
  }

  /* ------------------------------------------------------------------
     7. HTML
     ------------------------------------------------------------------ */
  /** @type {number|null} what fontRatio() measured the first time */
  var _ratio = null;
  /**
   * Real width of a character / font size. In the browser it's measured with
   * canvas; in Node the 0.6 approximation is used.
   * @returns {number}
   */
  function fontRatio() {
    if (_ratio) return _ratio;
    var r = SETTINGS.anchoCaracterNode;
    try {
      if (typeof document !== "undefined" && document.createElement) {
        var cv = document.createElement("canvas"),
          cx = cv.getContext && cv.getContext("2d");
        if (cx) {
          cx.font = "100px " + SETTINGS.fuente;
          var w = cx.measureText("0000000000").width / 10;
          if (w > 30 && w < 100) r = w / 100;
        }
      }
    } catch (e) {
      /* stays at 0.6 */
    }
    _ratio = r;
    return r;
  }

  /**
   * Drawing measures for a width in dots and a number of columns
   * @param {Numero} [pts] 576 by default
   * @param {Numero} [cols] 42 by default
   * @returns {Medidas}
   */
  function measures(pts, cols) {
    pts = Math.floor(num(pts, 576));
    cols = Math.floor(num(cols, 42));
    var margin = Math.max(4, Math.round(pts * SETTINGS.margenFraccion));
    var area = pts - 2 * margin;
    var font = Math.floor((area / cols / fontRatio()) * 0.995 * 100) / 100;
    var lh = Math.ceil(font * SETTINGS.alturaRenglon);
    return { puntos: pts, cols: cols, margen: margin, area: area, fuente: font, lh: lh };
  }

  /**
   * CSS for the rows, scoped to a container (#id) so it doesn't affect the app
   * @param {string} id
   * @param {Medidas} m
   * @returns {string}
   */
  function css(id, m) {
    var s = "#" + id;
    return (
      s +
      "{width:" +
      m.puntos +
      "px;box-sizing:border-box;margin:0;padding:" +
      m.margen +
      "px 0 0 0;background:#fff;color:#000;" +
      "font-family:" +
      SETTINGS.fuente +
      ";font-size:" +
      m.fuente +
      "px;line-height:" +
      m.lh +
      "px;font-weight:normal;" +
      "letter-spacing:0;word-spacing:0;font-kerning:none;font-variant-ligatures:none;text-align:left;" +
      "-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
      s +
      " .r{height:" +
      m.lh +
      "px;padding:0 " +
      m.margen +
      "px;white-space:pre;overflow:visible}" +
      s +
      " .r2{height:" +
      2 * m.lh +
      "px}" +
      s +
      " .b{font-weight:bold}" +
      s +
      " .i{background:#000;color:#fff}" +
      s +
      " .e{display:inline-block;transform-origin:0 0;-webkit-transform-origin:0 0}" +
      s +
      " .x{transform:scale(2,1);-webkit-transform:scale(2,1)}" +
      s +
      " .y{transform:scale(1,2);-webkit-transform:scale(1,2)}" +
      s +
      " .xy{transform:scale(2,2);-webkit-transform:scale(2,2)}" +
      s +
      " .img{padding:0 " +
      m.margen +
      "px;text-align:center;overflow:hidden}" +
      s +
      " .img img{display:inline-block;vertical-align:top;max-width:100%;object-fit:contain}" +
      s +
      " .salto{height:0;break-after:page;page-break-after:always}" +
      s +
      " a{color:inherit;text-decoration:none}"
    );
  }

  /**
   * @param {Array<Renglon>} rens
   * @param {Medidas} m unused
   * @returns {string} one <div> per row, with the text escaped
   */
  function marked(rens, m) {
    /** @type {Array<string>} */
    var p = [];
    rens.forEach(function (r) {
      if (r.tipo === "imagen") {
        p.push(
          '<div class="img" style="height:' +
            r.altoPx +
            'px"><img alt="" src="' +
            esc(r.src) +
            '" style="height:' +
            r.altoPx +
            'px"></div>'
        );
        return;
      }
      if (r.tipo === "salto") {
        p.push('<div class="salto"></div>');
        return;
      }
      var cls = "r" + (r.dobleAlto ? " r2" : "") + (r.negrita ? " b" : "") + (r.inverso ? " i" : "");
      var t = esc(r.texto);
      var esc_ = r.dobleAncho && r.dobleAlto ? "xy" : r.dobleAncho ? "x" : r.dobleAlto ? "y" : "";
      if (esc_) t = '<span class="e ' + esc_ + '">' + t + "</span>";
      p.push('<div class="' + cls + '">' + t + "</div>");
    });
    return p.join("");
  }

  /**
   * @param {Array<Renglon>} rens
   * @param {Medidas} m
   * @returns {number} height in px, with the top margin (breaks don't count)
   */
  function heightOf(rens, m) {
    var h = m.margen;
    rens.forEach(function (r) {
      if (r.tipo === "imagen") h += r.altoPx;
      else if (r.tipo === "texto") h += m.lh * (r.dobleAlto ? 2 : 1);
    });
    return h;
  }

  /**
   * @param {OpcionesHtml|null} [o]
   * @returns {{ puntos: number, cols: number, paraImprimir: boolean, papelMm: number, titulo: string, sinScript: boolean }}
   */
  function optionsHtml(o) {
    o = o || {};
    var pts = Math.floor(num(o.puntos, 576));
    if (!(pts >= 120 && pts <= 2000)) pts = 576;
    var cols = Math.floor(num(o.cols, 0));
    if (!(cols >= 8)) cols = pts >= 800 ? 60 : 42;
    return {
      puntos: pts,
      cols: cols,
      paraImprimir: o.paraImprimir !== false,
      papelMm: num(o.papelMm, pts >= 700 ? SETTINGS.papelMm["4"] : SETTINGS.papelMm["3"]),
      titulo: o.titulo || LP.t("pag.14"),
      sinScript: o.sinScript === true,
    };
  }

  /**
   * Complete, self-contained HTML document.
   * options = { puntos, cols, paraImprimir:true|false }
   * paraImprimir=true adds @page { size: 80mm|112mm auto; margin:0 } and scales
   * the paper so the content takes the roll's width when printing.
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [options]
   * @returns {string}
   */
  function html(lineas, options) {
    var o = optionsHtml(options);
    var m = measures(o.puntos, o.cols);
    var rens = lines(lineas, o.cols);
    var id = "lp-recibo";
    var style = "html,body{margin:0;padding:0;background:#fff;color:#000;width:" + m.puntos + "px}" + css(id, m);
    if (o.paraImprimir) {
      var paperWidthPx = (o.papelMm * 96) / 25.4;
      var zoom = Math.round((paperWidthPx / m.puntos) * 10000) / 10000;
      // Page height = height of the longest copy (browsers ignore
      // "size: 80mm auto", so the second rule gives the real height in mm).
      var maxHeight = 0,
        /** @type {Array<Renglon>} */
        segment = [];
      rens.concat([{ tipo: "salto" }]).forEach(function (r) {
        if (r.tipo === "salto") {
          maxHeight = Math.max(maxHeight, heightOf(segment, m));
          segment = [];
        } else segment.push(r);
      });
      var heightMm = Math.ceil((maxHeight * zoom * 25.4) / 96) + 2;
      style +=
        "@page{size:" +
        o.papelMm +
        "mm auto;margin:0}" +
        "@page{size:" +
        o.papelMm +
        "mm " +
        heightMm +
        "mm;margin:0}" +
        "@media print{html{zoom:" +
        zoom +
        "}}";
    }
    // Fine adjustment on opening: if the real font is wider than computed,
    // shrinks the font so the `cols` columns fit (never enlarges it).
    // With sinScript the document carries no <script> (the site's security policy doesn't allow them in the sheet being printed):
    // the printer applies the same adjustment from the page with ajustarAncho(). The PassPRNT text keeps the script (another app opens it).
    var setting = o.sinScript
      ? ""
      : "<script>(function(){try{var p=document.getElementById('" +
        id +
        "');var s=document.createElement('span');" +
        "s.style.cssText='position:absolute;visibility:hidden;white-space:pre';s.textContent=new Array(" +
        (o.cols + 1) +
        ").join('0');" +
        "p.appendChild(s);var w=s.getBoundingClientRect().width;p.removeChild(s);" +
        "if(w>" +
        m.area +
        "){p.style.fontSize=(" +
        m.fuente +
        "*" +
        m.area +
        "/w*0.995)+'px';}}catch(e){}})();<\/script>";
    return (
      '<!DOCTYPE html><html lang="' +
      LP.i18n.idioma() +
      '"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=' +
      m.puntos +
      '">' +
      '<meta name="format-detection" content="telephone=no">' +
      "<title>" +
      esc(o.titulo) +
      "</title><style>" +
      style +
      "</style></head>" +
      '<body><div id="' +
      id +
      '">' +
      marked(rens, m) +
      "</div>" +
      setting +
      "</body></html>"
    );
  }

  /** Same fine adjustment as html()'s script, applied from the page to an already written document (printing iframe).
   *  opciones.id: id of the receipt element (default "lp-recibo"; system printing uses its own id).
   * @param {Document} doc
   * @param {OpcionesHtml|null} [options] { puntos, cols, id }
   * @returns {boolean} false if the receipt isn't in the document or couldn't be measured
   */
  function adjustWidth(doc, options) {
    try {
      var o = optionsHtml(options),
        m = measures(o.puntos, o.cols),
        p = doc.getElementById((options && options.id) || "lp-recibo");
      if (!p) return false;
      var sp = doc.createElement("span");
      sp.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
      sp.textContent = new Array(o.cols + 1).join("0");
      p.appendChild(sp);
      var w = sp.getBoundingClientRect().width;
      p.removeChild(sp);
      if (w > m.area) p.style.fontSize = ((m.fuente * m.area) / w) * 0.995 + "px";
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Approximate height in px (at those dots) of some lines. options = { puntos, cols }
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [options]
   * @returns {number}
   */
  function heightPx(lineas, options) {
    var o = optionsHtml(options),
      m = measures(o.puntos, o.cols);
    return heightOf(lines(lineas, o.cols), m);
  }

  var _counter = 0;
  /**
   * Paints the "thermal paper" preview inside an app element.
   * options = { puntos, cols }. The paper is drawn at its real width (dots) and
   * shrunk with transform to fit the element. Returns { escala, actualizar }.
   * @param {HTMLElement|null|undefined} element
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [options]
   * @returns {{ escala: number, actualizar: () => void }|null} null if there's no element or no document (Node).
   *   actualizar() recomputes the scale: called once when painting and, if there's a ResizeObserver, every time
   *   the frame's width changes
   */
  function preview(element, lineas, options) {
    if (!element || typeof document === "undefined") return null;
    var o = optionsHtml(options),
      m = measures(o.puntos, o.cols);
    var id = "lp-vp-" + ++_counter;
    element.innerHTML = "";
    var frame = document.createElement("div");
    frame.style.cssText = "position:relative;overflow:hidden;width:100%;";
    var style = document.createElement("style");
    style.textContent =
      css(id, m) +
      "#" +
      id +
      "{box-shadow:0 1px 4px rgba(0,0,0,.18);border:1px solid #E5E9EF;transform-origin:0 0;-webkit-transform-origin:0 0}";
    var paper = document.createElement("div");
    paper.id = id;
    paper.setAttribute("aria-label", LP.t("rec.1o"));
    paper.innerHTML = marked(lines(lineas, o.cols), m); // all text is escaped with esc()
    frame.appendChild(style);
    frame.appendChild(paper);
    element.appendChild(frame);
    var res = { escala: 1, actualizar: update };
    function update() {
      // usable width = the frame's width (100 % of the element's content, without its padding)
      var avail = frame.clientWidth || element.clientWidth || o.puntos;
      var esc_ = Math.min(1, avail / (o.puntos + 2));
      paper.style.transform = paper.style.webkitTransform = "scale(" + esc_ + ")";
      frame.style.height = Math.ceil(paper.offsetHeight * esc_) + "px";
      res.escala = esc_;
    }
    update();
    if (typeof ResizeObserver !== "undefined") {
      try {
        new ResizeObserver(update).observe(frame);
      } catch (e) {
        /* no auto-fit */
      }
    }
    return res;
  }

  /**
   * Turns the greys and colors of a picture into black dots (Floyd-Steinberg): a light logo would vanish on thermal paper.
   * @param {CanvasRenderingContext2D} cx
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   */
  function dither(cx, x, y, w, h) {
    var image = cx.getImageData(x, y, w, h),
      px = image.data,
      grey = new Float32Array(w * h);
    for (var i = 0; i < grey.length; i++) grey[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
    for (var r = 0; r < h; r++)
      for (var c = 0; c < w; c++) {
        var k = r * w + c,
          dot = grey[k] < 128 ? 0 : 255,
          rest = (grey[k] - dot) / 16;
        px[k * 4] = px[k * 4 + 1] = px[k * 4 + 2] = dot;
        if (c + 1 < w) grey[k + 1] += rest * 7;
        if (r + 1 < h) {
          if (c > 0) grey[k + w - 1] += rest * 3;
          grey[k + w] += rest * 5;
          if (c + 1 < w) grey[k + w + 1] += rest;
        }
      }
    cx.putImageData(image, x, y);
  }

  /**
   * The receipt drawn on a canvas, to share it as a picture or send it to the printer (tramado: pictures in black dots only).
   * Same rows and measures as the preview.
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [options]
   * @returns {Promise<HTMLCanvasElement>}
   */
  function toCanvas(lineas, options) {
    var o = optionsHtml(options),
      m = measures(o.puntos, o.cols),
      rens = lines(lineas, o.cols);
    var canvas = document.createElement("canvas");
    canvas.width = m.puntos;
    canvas.height = Math.ceil(heightOf(rens, m) + m.margen);
    var cx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.textBaseline = "middle";
    /**
     * A damaged picture leaves its space blank, as when printing: it must not stop the receipt from being shared.
     * @param {string} src
     * @returns {Promise<HTMLImageElement|null>}
     */
    function load(src) {
      return new Promise(function (ok) {
        var im = new Image();
        im.onload = function () {
          ok(im);
        };
        im.onerror = function () {
          ok(null);
        };
        im.src = src;
      });
    }
    return Promise.all(
      rens.map(function (r) {
        return r.tipo === "imagen" ? load(r.src) : null;
      })
    ).then(function (images) {
      var y = m.margen;
      rens.forEach(function (r, i) {
        if (r.tipo === "imagen") {
          var im = images[i];
          if (im) {
            var scale = Math.min(m.area / im.naturalWidth, r.altoPx / im.naturalHeight);
            var w = im.naturalWidth * scale,
              hi = im.naturalHeight * scale;
            cx.drawImage(im, (m.puntos - w) / 2, y + (r.altoPx - hi) / 2, w, hi);
            if (options && options.tramado) dither(cx, 0, Math.floor(y), m.puntos, Math.ceil(r.altoPx));
          }
          y += r.altoPx;
          return;
        }
        if (r.tipo !== "texto") return;
        var h = m.lh * (r.dobleAlto ? 2 : 1);
        if (r.inverso) {
          cx.fillStyle = "#000";
          cx.fillRect(0, y, m.puntos, h);
        }
        cx.fillStyle = r.inverso ? "#fff" : "#000";
        cx.font = (r.negrita ? "bold " : "") + m.fuente + "px " + SETTINGS.fuente;
        cx.save();
        cx.translate(m.margen, y + h / 2);
        cx.scale(r.dobleAncho ? 2 : 1, r.dobleAlto ? 2 : 1);
        cx.fillText(r.texto, 0, 0);
        cx.restore();
        y += h;
      });
      return canvas;
    });
  }

  /* ------------------------------------------------------------------
     8. PRINTING
     ------------------------------------------------------------------ */

  /**
   * Strict encodeURIComponent per RFC 3986 (also ! ' ( ) *)
   * @param {Texto} s
   * @returns {string}
   */
  function encode(s) {
    return encodeURIComponent(txt(s)).replace(/[!'()*]/g, function (c) {
      return "%" + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }

  var CUTS = ["partial", "full", "tearbar", "nocut"];
  /**
   * PassPRNT's "settings" value (StarIO port settings) per command language. It wins over the model chosen in PassPRNT, which is
   * what a printer missing from Star's list needs: sent in the wrong language, it connects and the paper stays blank or never moves.
   * @type {Record<string, string>}
   */
  var PRINTER_LANGUAGES = { starprnt: "portable;", escpos: "portable;escpos" };
  /**
   * Star PassPRNT URL.
   * → "starpassprnt://v1/print/nopreview?html=…&size=576&cut=partial&popup=enable&back=…"
   * @param {Texto} htmlDoc
   * @param {{ puntos?: Numero, corte?: string, back?: string, popup?: string, lenguaje?: string }|null} [o] puntos: 120–832 (otherwise 576).
   *   corte: one of CORTES (otherwise "partial"). back: return URL (by default, the current one without the previous result).
   *   popup: "disable" turns it off. lenguaje: a key of PRINTER_LANGUAGES (otherwise nothing is sent and PassPRNT decides)
   * @returns {string}
   */
  function urlPassPRNT(htmlDoc, o) {
    o = o || {};
    var size = Math.floor(num(o.puntos, 576));
    if (!(size >= 120 && size <= 832)) size = 576;
    var cut = CUTS.indexOf(o.corte) >= 0 ? o.corte : "partial";
    var back = o.back || returnUrl();
    var language = PRINTER_LANGUAGES[o.lenguaje || ""];
    return (
      "starpassprnt://v1/print/nopreview?html=" +
      encode(htmlDoc) +
      "&size=" +
      size +
      "&cut=" +
      cut +
      "&popup=" +
      (o.popup === "disable" ? "disable" : "enable") +
      (language ? "&settings=" + encode(language) : "") +
      "&back=" +
      encode(back)
    );
  }

  /**
   * Current URL without PassPRNT's result parameters (to go back to the app)
   * @returns {string} "" if there's no location (Node)
   */
  function returnUrl() {
    try {
      if (typeof location !== "undefined") return cleanUrl(location.href);
    } catch (e) {
      /* nada */
    }
    return "";
  }
  /**
   * @param {Texto} u
   * @returns {string} the URL without passprnt_code or passprnt_message
   */
  function cleanUrl(u) {
    return txt(u)
      .replace(/([?&])passprnt_(code|message)=[^&#]*/g, "$1")
      .replace(/[?&]+(#|$)/, "$1")
      .replace(/([?&])&+/g, "$1");
  }

  /**
   * Separation between copies on a single strip (PassPRNT only cuts at the end)
   * @returns {Array<Linea>}
   */
  function copiesSeparator() {
    return [E(2), R("-"), E(2)];
  }

  /**
   * Prints according to config.impresion.metodo.
   *  - "passprnt": opens Star PassPRNT with the HTML (N copies in the same HTML, a single trip).
   *  - "navegador": hidden iframe + print() with @page { size: 80mm|112mm auto; margin:0 }.
   * options = { back, alNoAbrio?(info) }   (alNoAbrio: optional, called if after
   *            2.5 s the app is still visible: PassPRNT is probably not installed)
   * Returns { ok, metodo, copias, altoPx, aviso, error, sugerirNavegador }.
   * @param {Lineas} lineas
   * @param {ConfigRecibo|null} [config]
   * @param {{
   *   back?: string,
   *   alNoAbrio?: (info: { mensaje: string, sugerirNavegador: boolean }) => void
   * }|null} [options]
   * @returns {ResultadoImpresion}
   */
  function print(lineas, config, options) {
    config = config || {};
    options = options || {};
    var imp = config.impresion || {};
    /** @type {"passprnt"|"navegador"} */
    var method = imp.metodo === "navegador" ? "navegador" : "passprnt";
    var cols = columns(config),
      pts = points(config),
      paper = paperOf(config);
    var copies = Math.max(1, Math.min(10, Math.floor(num(imp.copias, 1))));
    /** @type {ResultadoImpresion} */
    var res = {
      ok: false,
      metodo: method,
      copias: copies,
      altoPx: 0,
      aviso: null,
      error: null,
      sugerirNavegador: false,
    };
    var alto1 = heightPx(lineas, { puntos: pts, cols: cols });
    var separatorHeight = heightPx(copiesSeparator(), { puntos: pts, cols: cols });

    if (method === "passprnt") {
      var max = SETTINGS.altoMaxPassPRNT;
      if (alto1 > max) {
        res.aviso = LP.t("rec.1p") + alto1 + " " + LP.t("rec.1q") + max + " " + LP.t("rec.1r");
        copies = 1;
      } else if (copies > 1 && alto1 * copies + separatorHeight * (copies - 1) > max) {
        var fit = Math.max(1, Math.floor((max + separatorHeight) / (alto1 + separatorHeight)));
        res.aviso = LP.t("rec.1s") + " " + LP.t("fx.nDe", { n: fit, total: copies }) + " " + LP.t("rec.1t");
        copies = fit;
      }
      /** @type {Array<LineaSuelta|null|undefined>} */
      var all = [];
      for (var i = 0; i < copies; i++) {
        if (i > 0) all = all.concat(copiesSeparator());
        all = all.concat(lineas || []);
      }
      res.copias = copies;
      res.altoPx = alto1 * copies + separatorHeight * (copies - 1);
      if (res.aviso && typeof console !== "undefined") console.warn("[LP.recibo] " + res.aviso);
      var url = urlPassPRNT(html(all, { puntos: pts, cols: cols, paraImprimir: false }), {
        puntos: pts,
        back: options.back,
        corte: imp.corte || "partial",
        lenguaje: imp.lenguaje,
      });
      res.url = url;
      if (typeof window === "undefined") {
        res.error = LP.t("rec.1u");
        return res;
      }
      // If the app runs inside an iframe, the top window is navigated
      /** @type {Window} */
      var target = window;
      try {
        if (window.top && window.top !== window && window.top.location.href) target = window.top;
      } catch (e) {
        target = window;
      }
      try {
        target.location.href = url;
        res.ok = true;
      } catch (e2) {
        res.error = LP.t("rec.1v");
        res.sugerirNavegador = true;
        return res;
      }
      if (
        typeof options.alNoAbrio === "function" &&
        typeof document !== "undefined" &&
        typeof setTimeout !== "undefined"
      ) {
        var exited = false;
        var mark = function () {
          exited = true;
        };
        try {
          window.addEventListener("pagehide", mark);
          window.addEventListener("blur", mark);
          document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") exited = true;
          });
        } catch (e3) {
          /* nada */
        }
        setTimeout(function () {
          try {
            window.removeEventListener("pagehide", mark);
            window.removeEventListener("blur", mark);
          } catch (e4) {
            /* nada */
          }
          if (!exited && document.visibilityState !== "hidden") {
            options.alNoAbrio({ mensaje: LP.t("rec.1w"), sugerirNavegador: true });
          }
        }, 2500);
      }
      return res;
    }

    // ---- Browser method: hidden iframe + print() ----
    /** @type {Array<LineaSuelta|null|undefined>} */
    var withBreaks = [];
    for (var j = 0; j < copies; j++) {
      if (j > 0) withBreaks.push({ tipo: "salto" });
      withBreaks = withBreaks.concat(lineas || []);
    }
    res.altoPx = alto1 * copies;
    if (typeof document === "undefined") {
      res.error = LP.t("rec.1u");
      return res;
    }
    try {
      var doc = html(withBreaks, {
        puntos: pts,
        cols: cols,
        paraImprimir: true,
        papelMm: SETTINGS.papelMm[paper],
        sinScript: true,
      });
      var old = document.getElementById("lp-recibo-iframe");
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var fr = document.createElement("iframe");
      fr.id = "lp-recibo-iframe";
      fr.setAttribute("aria-hidden", "true");
      fr.setAttribute("tabindex", "-1");
      fr.style.cssText =
        "position:fixed;right:0;bottom:0;width:" +
        pts +
        "px;height:10px;border:0;opacity:0;pointer-events:none;z-index:-1;";
      document.body.appendChild(fr);
      var w = fr.contentWindow,
        d = w.document;
      d.open();
      d.write(doc);
      d.close();
      adjustWidth(d, { puntos: pts, cols: cols });
      var remove = function () {
        if (fr.parentNode) fr.parentNode.removeChild(fr);
      };
      var throwIt = function () {
        try {
          w.focus();
          w.print();
        } catch (e5) {
          if (typeof console !== "undefined") console.error(LP.t("rec.1x"), e5);
        }
        try {
          w.addEventListener("afterprint", function () {
            setTimeout(remove, 500);
          });
        } catch (e6) {
          /* nada */
        }
        setTimeout(remove, 120000); // in case afterprint never arrives
      };
      // Waits for the images (signature) to load before printing
      /** @type {Array<HTMLImageElement>} */
      var imgs = Array.prototype.slice.call(d.images || []);
      var pendingOnes = imgs.filter(function (im) {
        return !im.complete;
      });
      if (!pendingOnes.length) setTimeout(throwIt, 50);
      else {
        var missing = pendingOnes.length,
          ready = false;
        var one = function () {
          if (--missing <= 0 && !ready) {
            ready = true;
            setTimeout(throwIt, 50);
          }
        };
        pendingOnes.forEach(function (im) {
          im.onload = im.onerror = one;
        });
        setTimeout(function () {
          if (!ready) {
            ready = true;
            throwIt();
          }
        }, 3000);
      }
      res.ok = true;
    } catch (e7) {
      res.error = LP.t("rec.1y") + " " + (e7 && e7.message ? e7.message : e7);
    }
    return res;
  }

  /* ------------------------------------------------------------------
     8b. SYSTEM PRINTING (AirPrint / Android print / browser print dialog)
     The receipt is injected into the app page itself (no iframe, no <script>) with a print stylesheet that hides
     everything else, then window.print() (web/PWA) or the native printer plugin prints the web view.
     Paper sizes: "58" and "80" mm thermal rolls (one long page per copy) or "carta" (US Letter, receipt centred,
     normal pagination). Used by js/12-system-printing.js.
     ------------------------------------------------------------------ */
  /** @type {Record<string, PapelSistema>} */
  var SYSTEM_PAPERS = {
    58: { mm: 58, base: "3", puntos: 384, cols: 32 }, // 58 mm roll: 384 dots / 32 columns (common 2-inch printers)
    80: { mm: 80, base: "3" }, // 80 mm roll: the configured 3-inch layout (576 dots / 42 columns)
    carta: { mm: 120, base: "4", carta: true }, // US Letter: the configured 4-inch layout, 120 mm wide, centred
  };
  /**
   * @param {Texto} p
   * @returns {string} a PAPELES_SISTEMA key: the same one if it exists; otherwise "80"
   */
  function validSystemPaper(p) {
    p = txt(p);
    return Object.prototype.hasOwnProperty.call(SYSTEM_PAPERS, p) ? p : "80";
  }

  /** Copy of config whose impresion.papel/columnas/puntos describe the system paper (so every lineasXxx() and the
   *  on-screen preview use the right number of columns). Never changes the saved configuration.
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} sysPaper "58", "80" o "carta"; otro valor vale "80"
   * @returns {ConfigRecibo & { impresion: ConfigImpresion }} copia con impresion siempre presente (papel "3" o "4" y
   *   papelSistema ya validado)
   */
  function systemConfig(config, sysPaper) {
    var c = JSON.parse(JSON.stringify(config || {}));
    var imp = (c.impresion = c.impresion || {});
    var e = SYSTEM_PAPERS[validSystemPaper(sysPaper)];
    imp.papel = e.base;
    if (e.puntos) {
      imp.puntos = Object.assign({}, imp.puntos);
      imp.puntos[e.base] = e.puntos;
      imp.columnas = Object.assign({}, imp.columnas);
      imp.columnas[e.base] = e.cols;
    }
    imp.papelSistema = validSystemPaper(sysPaper);
    return c;
  }

  /**
   * { papel, mm, carta, puntos, cols } for a system paper and a configuration.
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} sysPaper "58", "80" o "carta"; otro valor vale "80"
   * @returns {EspecSistema}
   */
  function systemSpec(config, sysPaper) {
    var p = validSystemPaper(sysPaper),
      e = SYSTEM_PAPERS[p],
      c = systemConfig(config, p);
    return { papel: p, mm: e.mm, carta: !!e.carta, puntos: points(c), cols: columns(c) };
  }

  /**
   * Markup + print stylesheet for system printing inside the app page.
   * opciones = { idCont, id, copias }   (copias: 1–10, separated by page breaks)
   * → { estilo, html, spec, copias, idCont, id }
   * The container stays invisible on screen (but laid out, so ajustarAncho can measure it); in print it is the only
   * thing shown, scaled with zoom so the receipt fills the paper width.
   * @param {Lineas} lineas
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} sysPaper "58", "80" o "carta"; otro valor vale "80"
   * @param {{ idCont?: string, id?: string, copias?: Numero }|null} [options]
   * @returns {{ estilo: string, html: string, spec: EspecSistema, copias: number, idCont: string, id: string }}
   */
  function systemPage(lineas, config, sysPaper, options) {
    options = options || {};
    var e = systemSpec(config, sysPaper);
    var idCont = options.idCont || "lp-impresion-sistema",
      id = options.id || "lp-impresion-sistema-recibo";
    var copies = Math.max(1, Math.min(10, Math.floor(num(options.copias, 1))));
    /** @type {Array<LineaSuelta|null|undefined>} */
    var all = [];
    for (var i = 0; i < copies; i++) {
      if (i > 0) all.push({ tipo: "salto" });
      all = all.concat(lineas || []);
    }
    var m = measures(e.puntos, e.cols),
      rens = lines(all, e.cols);
    var zoom = Math.round(((e.mm * 96) / 25.4 / m.puntos) * 10000) / 10000;
    var page;
    if (e.carta) page = "@page{size:letter;margin:12.7mm}";
    else {
      var maxHeight = 0,
        /** @type {Array<Renglon>} */
        segment = [];
      rens.concat([{ tipo: "salto" }]).forEach(function (r) {
        if (r.tipo === "salto") {
          maxHeight = Math.max(maxHeight, heightOf(segment, m));
          segment = [];
        } else segment.push(r);
      });
      var heightMm = Math.ceil((maxHeight * zoom * 25.4) / 96) + 2;
      page = "@page{size:" + e.mm + "mm auto;margin:0}@page{size:" + e.mm + "mm " + heightMm + "mm;margin:0}";
    }
    var c = "#" + idCont;
    var style =
      css(id, m) +
      "@media screen{" +
      c +
      "{position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none}}" +
      page +
      "@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;height:auto!important;min-height:0!important;" +
      "overflow:visible!important;width:auto!important}" +
      "body *:not(" +
      c +
      "):not(" +
      c +
      " *){display:none!important}" +
      c +
      "{display:block!important;position:static!important;visibility:visible!important;left:auto!important;margin:0!important;padding:0!important}" +
      "#" +
      id +
      "{zoom:" +
      zoom +
      ";" +
      (e.carta ? "margin:0 auto" : "margin:0") +
      "}}";
    return {
      estilo: style,
      html:
        '<div id="' + id + '" data-papel="' + e.papel + '" data-cols="' + e.cols + '">' + marked(rens, m) + "</div>",
      spec: e,
      copias: copies,
      idCont: idCont,
      id: id,
    };
  }

  // Spanish messages for PassPRNT's return codes
  var PASSPRNT_MESSAGES = LP.i18n.vivo(function () {
    return {
      0: LP.t("rec.1z"),
      3: LP.t("rec.20"),
      4: LP.t("rec.21"),
      5: LP.t("rec.22"),
      6: LP.t("rec.23"),
      7: LP.t("rec.24"),
      8: LP.t("rec.25"),
      9: LP.t("rec.26"),
      12: LP.t("rec.27"),
    };
  });

  /**
   * Reads passprnt_code / passprnt_message from the return URL.
   * → { ok, codigo, mensaje (Spanish), mensajeOriginal } | null if there's no result
   * @param {string} [currentUrl] location.href by default
   * @returns {{ ok: boolean, codigo: number, mensaje: string, mensajeOriginal: string }|null} codigo is -1 if the
   *   URL's isn't a number
   */
  function passPRNTResult(currentUrl) {
    var u = currentUrl;
    if (u === undefined) {
      try {
        u = typeof location !== "undefined" ? location.href : "";
      } catch (e) {
        u = "";
      }
    }
    u = txt(u);
    var mc = /[?&#]passprnt_code=([^&#]*)/.exec(u);
    if (!mc) return null;
    var mm = /[?&#]passprnt_message=([^&#]*)/.exec(u);
    /**
     * @param {string} s
     * @returns {string}
     */
    var dec = function (s) {
      try {
        return decodeURIComponent(txt(s).replace(/\+/g, " "));
      } catch (e) {
        return txt(s);
      }
    };
    var code = parseInt(dec(mc[1]), 10);
    var original = mm ? dec(mm[1]) : "";
    if (isNaN(code)) code = -1;
    var message =
      PASSPRNT_MESSAGES[code] || LP.t("rec.28") + " " + code + (original ? ": " + original : "") + LP.t("rec.29");
    return { ok: code === 0, codigo: code, mensaje: message, mensajeOriginal: original };
  }

  /* ------------------------------------------------------------------
     Public interface (SPEC §6) + extra helpers
     ------------------------------------------------------------------ */
  var api = {
    columnas: columns,
    lineasVenta: saleLines,
    lineasPago: paymentLines,
    lineasRuta: routeLines,
    lineasCarga: loadLines,
    lineasPrueba: testLines,
    aTexto: toText,
    html: html,
    vistaPrevia: preview,
    aLienzo: toCanvas,
    urlPassPRNT: urlPassPRNT,
    imprimir: print,
    resultadoPassPRNT: passPRNTResult,
    // system printing (js/12-system-printing.js)
    PAPELES_SISTEMA: SYSTEM_PAPERS,
    papelSistemaValido: validSystemPaper,
    configSistema: systemConfig,
    especSistema: systemSpec,
    paginaSistema: systemPage,
    ajustarAncho: adjustWidth,
    // extras (not part of the fixed interface; useful for the app/tests)
    puntos: points,
    altoPx: heightPx,
    limpiarUrl: cleanUrl,
    dinero: money,
    fechaRecibo: receiptDate,
    TEXTOS: TEXTS,
    AJUSTES: SETTINGS,
    _interno: { partir: split, renglones: lines, medidas: measures, largo: length },
  };
  LP.recibo = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : {});
