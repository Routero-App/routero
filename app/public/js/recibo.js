// @ts-check
/* =====================================================================
   js/recibo.js — Recibos térmicos e impresión (Star Micronics / navegador)
   ---------------------------------------------------------------------
   Routero · Ventas. Script clásico (sin módulos, sin dependencias).
   En el navegador queda en  window.LP.recibo ; en Node se carga con
   require("./js/recibo.js") para las pruebas (no toca window/document al cargar).

   CÓMO ESTÁ ARMADO (de arriba hacia abajo):
     1. TEXTOS ............ todas las etiquetas que salen impresas (cámbielas aquí)
     2. AJUSTES ........... fuente, márgenes, alto máximo de PassPRNT, etc.
     3. Utilidades ........ dinero, fechas, partir texto en renglones
     4. Recibo de VENTA ... lineasVenta()  (el orden de los bloques está numerado 1–17
                            igual que en SPEC §5: para mover un bloque, mueva su trozo)
     5. Otros documentos .. lineasPago(), lineasRuta(), lineasCarga(), lineasPrueba()
     6. Texto plano ....... aTexto()  (ajusta cada renglón al ancho; lo usan las pruebas)
     7. HTML .............. html(), vistaPrevia()
     8. Impresión ......... urlPassPRNT(), imprimir(), resultadoPassPRNT()

   Una "Linea" (lo que devuelven las funciones lineasXxx) es un objeto:
     { tipo:"texto", texto, alin:"izq"|"cen"|"der", negrita, dobleAlto, dobleAncho, inverso }
     { tipo:"regla", caracter:"-" }        renglón completo de ese carácter
     { tipo:"espacio", n }                 n renglones en blanco
     { tipo:"imagen", src:dataURL, altoPx } (firma)
   Las líneas NO están atadas a la impresora: aTexto()/html() las ajustan al
   número de columnas. Las tablas sí se arman para un número de columnas (ctx.cols
   o el del papel configurado), por eso hay que pasar el mismo `cols` al imprimir.

   Todos los montos llegan en CENTAVOS enteros (2599 = $25.99).
   ===================================================================== */
(function (/** @type {Partial<Window>} window en el navegador; un objeto vacío en Node (las pruebas) */ root) {
  "use strict";

  /**
   * Valor que se imprime como texto: txt() lo convierte (null y undefined dan "").
   * @typedef {string|number|null|undefined} Texto
   */
  /**
   * Número, o texto con un número: num() y ent() lo normalizan (lo que no es un número finito toma el valor por
   * defecto).
   * @typedef {number|string|null|undefined} Numero
   */
  /**
   * Fecha como la aceptan aFecha() y las fechaXxx(): ISO, "YYYY-MM-DD" (fecha local) o Date. Otro texto se imprime
   * tal cual.
   * @typedef {string|Date|null|undefined} Fecha
   */

  /** @typedef {"izq"|"cen"|"der"} Alin */
  /** @typedef {{ negrita?: boolean, dobleAlto?: boolean, dobleAncho?: boolean, inverso?: boolean }} Estilo */
  /** @typedef {{ tipo: "texto", texto: string, alin: Alin } & Estilo} LineaTexto */
  /**
   * Renglón completo de ese carácter.
   * @typedef {{ tipo: "regla", caracter: string }} LineaRegla
   */
  /**
   * n renglones en blanco.
   * @typedef {{ tipo: "espacio", n: number }} LineaEspacio
   */
  /**
   * Firma o logo (dataURL). etiqueta "[logo]" marca el logo; sin ella, aTexto() escribe "[firma]".
   * @typedef {{ tipo: "imagen", src: string, altoPx: number, etiqueta?: string }} LineaImagen
   */
  /**
   * Lo que devuelven las funciones lineasXxx (ver la cabecera del archivo).
   * @typedef {LineaTexto|LineaRegla|LineaEspacio|LineaImagen} Linea
   */
  /**
   * Lo que renglones() tolera en cada elemento (y con él aTexto, html, imprimir...): una Linea, el salto de página
   * { tipo: "salto" } que se intercala entre copias, o un objeto a medias: sin tipo vale como texto, alin desconocida
   * como "izq", y n / altoPx pasan por num().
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
   * Las líneas que reciben aTexto, html, imprimir...: se saltan los elementos vacíos y null vale como lista vacía.
   * @typedef {Array<LineaSuelta|null|undefined>|null|undefined} Lineas
   */

  /** @typedef {{ tipo: "texto", texto: string } & Estilo} RenglonTexto */
  /** @typedef {{ tipo: "imagen", src: string, etiqueta: string, altoPx: number }} RenglonImagen */
  /** @typedef {{ tipo: "salto" }} RenglonSalto */
  /**
   * Renglón ya ajustado al ancho, como lo devuelve renglones().
   * @typedef {RenglonTexto|RenglonImagen|RenglonSalto} Renglon
   */

  /**
   * config.empresa: los textos del encabezado y del pie. Lo que falta sale de TEXTOS.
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
   * config.impresion. papel: "3" o "4" (pulgadas; otro valor vale "3"). puntos y columnas van por papel ("3", "4").
   * metodo: "passprnt", "navegador" o "sistema". papelSistema ("58", "80", "carta") solo lo pone configSistema().
   * @typedef {{
   *   metodo?: string,
   *   papel?: Texto,
   *   papelSistema?: string,
   *   copias?: Numero,
   *   corte?: string,
   *   puntos?: Record<string, Numero>,
   *   columnas?: Record<string, Numero>,
   *   mostrarFirma?: boolean
   * }} ConfigImpresion
   */
  /**
   * config.personalizacion (js/05-personalizar.js). recibo: campos del recibo que la empresa apagó (false = no sale).
   * vocabulario: palabra propia de la empresa por clave ("vendedor", "cliente"), en singular (s).
   * @typedef {{
   *   recibo?: Record<string, boolean>,
   *   modulos?: { impuestos?: boolean, entregas?: boolean },
   *   vocabulario?: Record<string, { s?: string }>
   * }} ConfigPersonalizacion
   */
  /**
   * Configuración de la app (SPEC §3): solo lo que este archivo lee. El objeto real trae más campos.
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
   * Lo que todas las lineasXxx leen de su ctx. cols: columnas del papel; si falta o es menor que 8, las de config.
   * @typedef {{ config?: ConfigRecibo, cols?: Numero }} Ctx
   */

  /** @typedef {{ sku?: Texto, descripcion?: string, cajas?: Numero, precio?: Numero, unidades?: Numero }} LineaVenta */
  /** @typedef {{ nombre?: Texto, direccion?: Texto, zona?: Texto, telefono?: Texto }} ClienteRecibo */
  /**
   * Venta o cotización (SPEC §3): solo lo que lee lineasVenta(). Montos en centavos; los que faltan se calculan.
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
   *   entrega?: { fecha?: Fecha, camionId?: string }|null,
   *   [otro: string]: unknown
   * }} VentaRecibo
   */
  /**
   * Un pago aplicado a la venta, para el desglose. recibido: lo que entregó el cliente (si es más que monto, hay
   * cambio).
   * @typedef {{ fecha?: Fecha, metodo?: Texto, referencia?: Texto, monto?: Numero, recibido?: Numero }} PagoDeVenta
   */
  /**
   * ctx de lineasVenta(). pagado y saldo en centavos: si faltan, salen de pagos y del total.
   * @typedef {Ctx & { pagos?: Array<PagoDeVenta>, pagado?: Numero, saldo?: Numero }} CtxVenta
   */

  /**
   * Pago (SPEC §3): solo lo que lee lineasPago().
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
   * ctx de lineasPago(). Los saldos (centavos) solo se imprimen si vienen. ticketsProvisionales: por id de venta,
   * true si su ticket todavía es provisional.
   * @typedef {Ctx & {
   *   saldoAnterior?: Numero,
   *   saldoActual?: Numero,
   *   ticketsProvisionales?: Record<string, boolean>
   * }} CtxPago
   */

  /** @typedef {{ nombre?: Texto, capacidad?: Numero }} CamionRuta */
  /**
   * Parada de la hoja de ruta. orden: si falta, su posición en la lista. cobrar: centavos.
   * @typedef {{
   *   orden?: Texto,
   *   ticket?: Texto,
   *   cliente?: Texto,
   *   direccion?: Texto,
   *   zona?: Texto,
   *   telefono?: Texto,
   *   cajas?: Numero,
   *   cobrar?: Numero,
   *   aviso?: Texto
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
   * Fila de la tabla de productos, con los montos ya como texto.
   * @typedef {{ sku: string, cant: string, precio: string, total: string, desc: string }} FilaTabla
   */
  /**
   * Reparto de la tabla de productos: anchos de columna (w) y huecos entre columnas (g), en letras.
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
   * Medidas de dibujo en px: ancho del papel, margen a cada lado, área útil, tamaño de letra y alto de renglón.
   * @typedef {{ puntos: number, cols: number, margen: number, area: number, fuente: number, lh: number }} Medidas
   */
  /**
   * Opciones de html(), altoPx(), vistaPrevia() y ajustarAncho(); opcionesHtml() las normaliza. puntos: 120–2000
   * (si no, 576). cols: mínimo 8 (si no, 42, o 60 con 800 puntos o más). papelMm: ancho del rollo. id: solo
   * ajustarAncho().
   * @typedef {{
   *   puntos?: Numero,
   *   cols?: Numero,
   *   paraImprimir?: boolean,
   *   papelMm?: Numero,
   *   titulo?: string,
   *   sinScript?: boolean,
   *   id?: string
   * }} OpcionesHtml
   */
  /**
   * Lo que devuelve imprimir(). metodo: el que se usó de verdad (todo lo que no es "navegador" sale por PassPRNT).
   * aviso: se imprimieron menos copias de las pedidas o el recibo es muy largo.
   * url: la de PassPRNT (solo con ese método).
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
   * Papel de la impresión del sistema. base: el papel configurado ("3" o "4") cuyo diseño usa. puntos y cols: si
   * vienen, reemplazan los de ese papel. carta: hoja Letter con paginación normal.
   * @typedef {{ mm: number, base: "3"|"4", puntos?: number, cols?: number, carta?: boolean }} PapelSistema
   */
  /** @typedef {{ papel: string, mm: number, carta: boolean, puntos: number, cols: number }} EspecSistema */

  var LP = (root.LP = root.LP || {});

  /* En Node (pruebas, integración con Drive) no hay index.html que cargue el núcleo de idiomas: se carga aquí, en español
     (el idioma de siempre de esos recibos) salvo que quien llama ponga LP_IDIOMA_INICIAL antes. En el navegador ya está cargado. */
  if (!LP.i18n && typeof module !== "undefined" && typeof require === "function") {
    var fsI = require("fs"),
      paI = require("path");
    if (!root.LP_IDIOMA_INICIAL) root.LP_IDIOMA_INICIAL = "es";
    ["03-i18n.js", "i18n/en.js", "i18n/es.js"].forEach(function (f) {
      new Function("window", "LP", fsI.readFileSync(paI.join(__dirname, f), "utf8"))(root, LP);
    });
  }

  /* ------------------------------------------------------------------
     1. TEXTOS QUE SALEN EN LOS RECIBOS  (editar aquí; sin acentos raros
        no hace falta: se imprime como imagen, UTF-8 completo permitido)
     ------------------------------------------------------------------ */
  var TEXTS = LP.i18n.vivo(function () {
    return {
      // Valores por defecto si config.empresa no trae el dato
      empresaNombre: "Mi empresa",
      avisoLegal: "",
      lineaSoda: "",
      pie1: "",
      pie2: LP.t("alm.6"),

      // Recibo de venta
      invoice: LP.t("rec.1"),
      ticket: LP.t("rec.2"),
      provisional: "(provisional)", // número local: el servidor confirma el definitivo cuando hay conexión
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
      colPrecioCorto: LP.t("rec.b"), // se usa si el papel es muy angosto
      colTotal: LP.t("imp.15"),
      subtotal: LP.t("rec.c"),
      otrosCargos: LP.t("rec.d"),
      descuento: LP.t("rec.e"),
      iva: LP.t("rec.f"),
      soda: LP.t("rec.g"),
      total: LP.t("rec.h"),
      pagos: LP.t("rec.i"),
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

      // Recibo de pago
      reciboPago: LP.t("rec.r"),
      reciboNum: LP.t("rec.s"),
      montoRecibido: LP.t("rec.t"),
      metodo: LP.t("rec.u"),
      aplicadoA: LP.t("pag.1g"),
      colMonto: LP.t("pag.15"),
      aFavor: LP.t("rec.v"),
      saldoAnterior: LP.t("rec.w"),
      saldoActual: LP.t("rec.x"),
      recibidoPor: LP.t("rec.y"),

      // Hoja de ruta y lista de carga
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

      // Página de prueba de la impresora (su título; la franja de una venta o un pago de prueba es "prueba", más arriba)
      paginaPrueba: LP.t("rec.17"),
    };
  });

  /* ------------------------------------------------------------------
     2. AJUSTES DE DIBUJO
     ------------------------------------------------------------------ */
  var SETTINGS = {
    // Fuente monoespaciada del sistema (la primera que exista en el equipo)
    fuente: '"Courier New", Courier, "Roboto Mono", Menlo, monospace',
    anchoCaracterNode: 0.6, // ancho de un carácter / tamaño de letra (aprox. fuera del navegador)
    margenFraccion: 0.014, // margen a cada lado = 1.4 % del ancho (576 px → 8 px)
    alturaRenglon: 1.22, // alto de renglón = tamaño de letra × esto
    altoMaxPassPRNT: 8000, // PassPRNT renderiza como imagen: máx. ≈ 8000 px de alto
    altoLogoPx: 90, // alto del logo en el encabezado del recibo
    altoFirmaPx: 120, // alto de la firma si la Linea no lo trae
    papelMm: { 3: 80, 4: 112 },
    puntosPorDefecto: { 3: 576, 4: 832 },
    columnasPorDefecto: { 3: 42, 4: 60 },
  };

  /* ------------------------------------------------------------------
     3. UTILIDADES
     ------------------------------------------------------------------ */
  /**
   * Nombres de mes y día según el idioma del recibo (Intl con el locale; "nov 12, 2026" / "Nov 12, 2026").
   * @param {Date} d
   * @param {Intl.DateTimeFormatOptions} opts
   * @returns {string} "" si Intl falla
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
   * @returns {string} sin el punto final de la abreviatura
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
   * @param {unknown} v cualquier valor: pasa por String()
   * @returns {string} "" para null y undefined
   */
  function txt(v) {
    return v === null || v === undefined ? "" : String(v);
  }
  /**
   * @param {unknown} v cualquier valor: pasa por Number()
   * @param {number} byDefault lo que se devuelve si v no da un número finito
   * @returns {number}
   */
  function num(v, byDefault) {
    var n = Number(v);
    return isFinite(n) ? n : byDefault;
  }
  /**
   * @param {unknown} v cualquier valor: pasa por Number()
   * @returns {number} entero redondeado; 0 si v no da un número finito
   */
  function ent(v) {
    return Math.round(num(v, 0));
  }

  /**
   * Largo visible de un texto (cuenta letras, no unidades UTF-16)
   * @param {Texto} s
   * @returns {number}
   */
  function length(s) {
    return Array.from(txt(s)).length;
  }
  /**
   * @param {number} n
   * @returns {string} "" si n no es positivo
   */
  function spaces(n) {
    return n > 0 ? new Array(n + 1).join(" ") : "";
  }
  /**
   * @param {string} c
   * @param {number} n
   * @returns {string} "" si n no es positivo
   */
  function repeat(c, n) {
    return n > 0 ? new Array(n + 1).join(c) : "";
  }
  /**
   * @param {Texto} s
   * @returns {string} en forma NFC (las letras con acento, de una sola pieza)
   */
  function normalize(s) {
    s = txt(s);
    return s.normalize ? s.normalize("NFC") : s;
  }

  /**
   * @param {string} s
   * @param {number} width
   * @param {string} [alin] "der" o "cen"; cualquier otro valor deja el texto a la izquierda
   * @returns {string} con espacios solo por delante; sin cambios si ya mide `ancho` o más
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
   * @returns {string} con espacios por detrás hasta `ancho`
   */
  function fill(s, width) {
    var l = length(s);
    return l < width ? s + spaces(width - l) : s;
  }

  /**
   * Parte un texto en renglones de máximo `ancho` letras: por palabras y,
   * si una palabra sola es más larga que el ancho, por letras. Nunca trunca.
   * @param {Texto} text
   * @param {number} width mínimo 1
   * @returns {Array<string>} al menos un renglón (vacío si no hay texto)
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
   * @returns {string} entero con separador de miles: "1,234"
   */
  function integer(n) {
    return String(ent(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /**
   * Acepta ISO ("2026-11-12T17:35:00Z"), "YYYY-MM-DD" (fecha local) o Date
   * @param {Fecha} v
   * @returns {Date|null} null si falta o no es una fecha válida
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
   * @returns {string} con dos cifras: "07"
   */
  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }
  /** @type {Record<string, Intl.DateTimeFormat>} un formato de hora por locale */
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
   * "nov 12, 2026  5:35 p.m."  (formato del recibo real)
   * @param {Fecha} v
   * @returns {string} el texto tal cual si no es una fecha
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
   * @returns {string} el texto tal cual si no es una fecha
   */
  function shortDate(v) {
    var d = toDate(v);
    if (!d) return txt(v);
    return pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + "/" + d.getFullYear();
  }
  /**
   * "jueves 11/13/2026"
   * @param {Fecha} v
   * @returns {string} el texto tal cual si no es una fecha
   */
  function dayDate(v) {
    var d = toDate(v);
    if (!d) return txt(v);
    return dayName(d) + " " + shortDate(d);
  }

  /**
   * @param {Texto} s
   * @returns {string} con & < > " ' escapados para HTML
   */
  function esc(s) {
    return txt(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Constructores cortos de Linea
  /**
   * @param {Texto} text
   * @param {Alin} [alin] por defecto "izq"
   * @param {Estilo & Record<string, unknown>} [style] se copian a la Linea todas sus propiedades propias, sean o no
   *   de Estilo
   * @returns {LineaTexto}
   */
  function T(text, alin, style) {
    /** @type {LineaTexto & Record<string, unknown>} */
    var l = { tipo: "texto", texto: txt(text), alin: alin || "izq" };
    if (style) for (var k in style) if (Object.prototype.hasOwnProperty.call(style, k)) l[k] = style[k];
    return l;
  }
  /**
   * @param {string} [c] por defecto "-"
   * @returns {LineaRegla}
   */
  function R(c) {
    return { tipo: "regla", caracter: c || "-" };
  }
  /**
   * @param {number} [n] por defecto 1
   * @returns {LineaEspacio}
   */
  function E(n) {
    return { tipo: "espacio", n: n === undefined ? 1 : n };
  }

  /**
   * Etiqueta a la izquierda, valor a la derecha. Si no caben en un renglón,
   * la etiqueta va sola y el valor abajo, alineado a la derecha.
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
   * Renglón de totales: etiqueta alineada a la derecha terminando en
   * (cols - anchoMonto) y el monto alineado a la derecha al final del papel.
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
   * Ancho de la columna de montos para un grupo de valores
   * @param {Array<Texto>} values
   * @param {number} [min]
   * @returns {number} el valor más largo más 2, o `minimo` si es mayor
   */
  function amountsWidth(values, min) {
    var w = min || 0;
    values.forEach(function (v) {
      w = Math.max(w, length(v) + 2);
    });
    return w;
  }

  /* ------------------------------------------------------------------
     Configuración: columnas y puntos del papel activo
     ------------------------------------------------------------------ */
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {"3"|"4"} "3" si config.impresion.papel falta o no es "4"
   */
  function paperOf(config) {
    var p = txt(config && config.impresion && config.impresion.papel) || "3";
    return p === "4" ? "4" : "3";
  }
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {number} columnas del papel activo: las configuradas si están entre 16 y 120; si no, 42 (3") o 60 (4")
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
   * @returns {number} puntos del papel activo: los configurados si están entre 120 y 832; si no, 576 (3") u 832 (4")
   */
  function points(config) {
    var imp = (config && config.impresion) || {},
      paper = paperOf(config);
    var p = Math.floor(num(imp.puntos && imp.puntos[paper], 0));
    if (!(p >= 120 && p <= 832)) p = SETTINGS.puntosPorDefecto[paper];
    return p;
  }
  /**
   * Textos de la empresa para el encabezado y el pie; lo que config.empresa no trae sale de TEXTOS.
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
   * @returns {number} ctx.cols si es 8 o más; si no, las columnas del papel configurado
   */
  function colsOf(ctx) {
    var c = ctx && ctx.cols ? Math.floor(num(ctx.cols, 0)) : 0;
    return c >= 8 ? c : columns(ctx && ctx.config);
  }
  /**
   * @param {ConfigRecibo|null|undefined} config
   * @param {string} truckId
   * @returns {string} el nombre en config.camiones, o el propio id si no está
   */
  function truckName(config, truckId) {
    var list = (config && config.camiones) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === truckId) return txt(list[i].nombre);
    return txt(truckId);
  }

  /* ------------------------------------------------------------------
     4. RECIBO DE VENTA
     ------------------------------------------------------------------ */

  /**
   * Reparte las columnas de la tabla de productos según el ancho del papel.
   * Devuelve null si ni con títulos cortos caben (entonces se usa formato apilado).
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
      var needed = wSku + wC + wP + wT + 3; // 3 = un espacio mínimo entre columnas
      if (needed > cols) continue;
      var extra = cols - needed;
      // El espacio sobrante se reparte entre los 3 huecos (más al primero, como el recibo real)
      var g1 = 1 + Math.ceil(extra * 0.4),
        g2 = 1 + Math.floor(extra * 0.25);
      var g3 = cols - (wSku + wC + wP + wT + g1 + g2);
      return { tituloPrecio: attempts[i], wSku: wSku, g1: g1, wC: wC, g2: g2, wP: wP, g3: g3, wT: wT };
    }
    return null;
  }
  /**
   * Un renglón de la tabla (los títulos o un producto), con cada texto en su columna.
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
   * @returns {string} la descripción (con "24 ct" si no trae las unidades por caja) o el texto de "sin descripción"
   */
  function lineDescription(l) {
    var d = normalize(l.descripcion || "").trim();
    // Agrega "24 ct" si la descripción no trae ya las unidades por caja
    if (l.unidades && !/\b\d+\s*ct\b/i.test(d)) d = (d ? d + " " : "") + ent(l.unidades) + " ct";
    return d || LP.t("rec.sd");
  }

  /**
   * Recibo de una venta o cotización.
   * @param {VentaRecibo|null} [sale]  objeto venta (SPEC §3)
   * @param {CtxVenta|null} [ctx]    objeto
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
    // Personalización de la empresa (config.personalizacion: ver js/05-personalizar.js). Sin ella, todo sale como siempre.
    var pers = cfg.personalizacion || {},
      persRec = pers.recibo || {},
      persMod = pers.modulos || {};
    /**
     * @param {string} field
     * @returns {boolean} false solo si la empresa apagó ese campo del recibo
     */
    function opts(field) {
      return persRec[field] !== false;
    }
    /**
     * @param {string} key
     * @param {string} def lo que se usa si la empresa no puso su palabra
     * @returns {string} la palabra de la empresa, con mayúscula inicial
     */
    function vocR(key, def) {
      var e = pers.vocabulario && pers.vocabulario[key];
      var s = e && typeof e.s === "string" ? e.s.replace(/\s+/g, " ").trim() : "";
      return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : def;
    }
    var withTaxes = persMod.impuestos !== false;
    var isQuote = sale.tipo === "cotizacion";
    var voided = sale.estado === "anulada";
    var lineas = sale.lineas || [];
    var cli = sale.cliente || {};
    /** @type {Array<Linea>} */
    var L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }

    // Totales (si no vienen calculados, se calculan aquí en centavos)
    var subtotal =
      sale.subtotal !== undefined
        ? ent(sale.subtotal)
        : lineas.reduce(function (s, l) {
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
    var items = lineas.reduce(function (s, l) {
      return s + ent(l.cajas);
    }, 0);

    // 0. Logo de la empresa (opcional: Configuración → Empresa y recibo)
    var mk = cfg.marca || {};
    // El logo vive en Storage (config.marca.logo = "storage:<ruta>"): el recibo toma la imagen de la copia en memoria de la sesión.
    var logoImage = mk.logoEnRecibo && LP.fotosStorage ? LP.fotosStorage.logoEnMemoria(mk.logo) : "";
    if (logoImage) add({ tipo: "imagen", src: logoImage, altoPx: SETTINGS.altoLogoPx, etiqueta: "[logo]" });
    // 1. Aviso legal a todo el ancho (si no hay aviso, el nombre de la empresa abre el recibo)
    if (co.avisoLegal) add(T(co.avisoLegal, "izq"));
    else add(T(co.nombre, "cen", { negrita: true, dobleAncho: true }));
    // 2. Línea del Soda Tax, centrada
    if (co.lineaSoda) add(T(co.lineaSoda, "cen"));
    // 3. Teléfono, centrado
    if (co.telefono && opts("telefonoEmpresa")) add(T(co.telefono, "cen"));
    // 4. Renglón en blanco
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

    // 7–8. Tabla de productos
    var rows = lineas.map(function (l) {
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
      // Papel demasiado angosto: "Cant. x Precio" a la izquierda y Total a la derecha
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
      add(T(desc)); // renglón 2: descripción completa (se parte sola si no cabe)
      add(E(1)); // línea en blanco entre productos
    });

    // 9. Regla de guiones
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

    // 11. Pagos / Saldo / Total de artículos  (la cotización no lleva pagos)
    if (!isQuote) {
      add(parTotal(TEXTS.pagos, money(paid), cols, wM));
      add(parTotal(TEXTS.saldo, money(balance), cols, wM, { negrita: true }));
    }
    add(parTotal(TEXTS.articulos, integer(items), cols, wM));

    // 12. Desglose de pagos (fecha, método, referencia, monto) + Recibido / Cambio
    if (!isQuote && payments.length && opts("desglosePagos")) {
      add(E(1));
      add(T(TEXTS.pagos));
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

    // 13. Sello PAGADO (solo venta normal, no anulada, con saldo 0) / ANULADO
    if (!isQuote && !voided && balance === 0) {
      add(E(1));
      add(T(TEXTS.pagado, "cen", { inverso: true, negrita: true, dobleAlto: true, dobleAncho: true }));
    }
    if (voided) {
      add(E(1));
      add(T(TEXTS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
    }

    // (extra) Notas de la venta, si hay
    if (txt(sale.notas).trim() && opts("notas")) {
      add(E(1));
      add(T(TEXTS.notas + " " + txt(sale.notas).trim()));
    }

    // 14. Firma: imagen (o espacio), raya y "Firma del cliente"
    var hasSignature = typeof sale.firma === "string" && sale.firma.indexOf("data:image/") === 0;
    if ((hasSignature || imp.mostrarFirma !== false) && opts("firma")) {
      add(E(1));
      if (hasSignature) add({ tipo: "imagen", src: sale.firma, altoPx: SETTINGS.altoFirmaPx });
      else add(E(3));
      add(R("_"));
      add(T(TEXTS.firmaCliente + (sale.firmaNombre ? ": " + sale.firmaNombre : ""), "cen"));
    }
    add(E(1));
    // 15–16. Pies centrados
    if (co.pie1) add(T(co.pie1, "cen"));
    if (co.pie2) add(T(co.pie2, "cen"));
    // 17. Tres renglones en blanco (para que el corte no se coma el pie)
    add(E(3));
    return L;
  }

  /* ------------------------------------------------------------------
     5. OTROS DOCUMENTOS
     ------------------------------------------------------------------ */

  /**
   * Recibo de pago (REC-…).
   * @param {PagoRecibo|null} [payment]  objeto pago (SPEC §3)
   * @param {CtxPago|null} [ctx]   objeto { config, saldoAnterior, saldoActual, cols? }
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
     * @param {string} def lo que se usa si la empresa no puso su palabra
     * @returns {string} la palabra de la empresa, con mayúscula inicial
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
    var applied = app.reduce(function (s, a) {
      return s + ent(a.monto);
    }, 0);
    var credit = ent(payment.monto) - applied;
    var amounts = [money(payment.monto), money(ctx.saldoAnterior), money(ctx.saldoActual), money(credit)].concat(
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
    var provTickets = ctx.ticketsProvisionales || {};
    app.forEach(function (a) {
      add(
        par(
          LP.t("imp.w") + " " + txt(a.ticket) + (provTickets[a.ventaId] ? " " + TEXTS.provisionalCorto : ""),
          money(a.monto),
          cols
        )
      );
    });
    if (credit > 0) add(par(TEXTS.aFavor, money(credit), cols));
    add(R("-"));
    if (ctx.saldoAnterior !== undefined) add(parTotal(TEXTS.saldoAnterior, money(ctx.saldoAnterior), cols, wM));
    if (ctx.saldoActual !== undefined)
      add(parTotal(TEXTS.saldoActual, money(ctx.saldoActual), cols, wM, { negrita: true }));
    add(E(4));
    add(R("_"));
    add(T(TEXTS.recibidoPor + (payment.vendedor ? ": " + payment.vendedor : ""), "cen"));
    add(E(1));
    if (co.pie2) add(T(co.pie2, "cen"));
    add(E(3));
    return L;
  }

  /**
   * Hoja de ruta de un camión.
   * datos = { fecha, camion:{nombre,capacidad}, paradas:[{orden,ticket,cliente,direccion,zona,telefono,cajas,cobrar,aviso}] }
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
   * Lista de carga (suma de cajas por producto) de un camión.
   * datos = { fecha, camion, items:[{descripcion,cajas}], totalCajas }
   * `camion` puede ser {nombre,capacidad} o el nombre en texto.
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
      // "[ ] descripción" a la izquierda (se parte) y las cajas en el primer renglón, a la derecha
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
   * Página de prueba: regla de columnas, estilos, ancho. ctx = { config, cols? }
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
        method === "sistema" ? LP.t("imps.metodo") : method === "navegador" ? LP.t("imp.n") : "Star PassPRNT",
        cols
      )
    );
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
     6. TEXTO PLANO: convierte Linea[] en renglones ya ajustados
     ------------------------------------------------------------------ */

  /**
   * Renglones con su estilo (lo usan aTexto y html). En los de doble ancho el
   * texto tiene como máximo cols/2 letras (cada letra ocupa 2 columnas).
   * @param {Lineas} lineas
   * @param {Numero} [cols] por defecto 42; mínimo 2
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
        if (typeof l.src === "string" && /^data:image\//.test(l.src)) {
          out.push({
            tipo: "imagen",
            src: l.src,
            etiqueta: l.etiqueta === "[logo]" ? "[logo]" : "[firma]",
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
   * → string[] de texto plano ya ajustado (ningún renglón > cols).
   * @param {Lineas} lineas
   * @param {Numero} [cols] por defecto 42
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
  /** @type {number|null} lo que midió ratioFuente() la primera vez */
  var _ratio = null;
  /**
   * Ancho real de un carácter / tamaño de letra. En el navegador se mide con
   * canvas; en Node se usa la aproximación 0.6.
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
      /* se queda con 0.6 */
    }
    _ratio = r;
    return r;
  }

  /**
   * Medidas de dibujo para un ancho en puntos y un número de columnas
   * @param {Numero} [pts] por defecto 576
   * @param {Numero} [cols] por defecto 42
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
   * CSS de los renglones, limitado a un contenedor (#id) para no afectar la app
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
      " .img img{display:inline-block;vertical-align:top;max-width:100%}" +
      s +
      " .salto{height:0;break-after:page;page-break-after:always}" +
      s +
      " a{color:inherit;text-decoration:none}"
    );
  }

  /**
   * @param {Array<Renglon>} rens
   * @param {Medidas} m no se usa
   * @returns {string} un <div> por renglón, con el texto escapado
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
   * @returns {number} alto en px, con el margen de arriba (los saltos no cuentan)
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
   * Documento HTML completo y autónomo.
   * opciones = { puntos, cols, paraImprimir:true|false }
   * paraImprimir=true agrega @page { size: 80mm|112mm auto; margin:0 } y escala
   * el papel para que el contenido ocupe el ancho del rollo al imprimir.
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
      // Alto de la página = alto de la copia más larga (los navegadores ignoran
      // "size: 80mm auto", así que la segunda regla da el alto real en mm).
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
    // Ajuste fino al abrir: si la fuente real es más ancha de lo calculado,
    // achica la letra para que quepan las `cols` columnas (nunca la agranda).
    // Con sinScript el documento no lleva ningún <script> (la política de seguridad del sitio no los permite en la hoja que se imprime):
    // quien imprime aplica el mismo ajuste desde la página con ajustarAncho(). El texto de PassPRNT conserva el script (lo abre otra app).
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

  /** Mismo ajuste fino que el script de html(), aplicado desde la página sobre un documento ya escrito (iframe de impresión).
   *  opciones.id: id of the receipt element (default "lp-recibo"; system printing uses its own id).
   * @param {Document} doc
   * @param {OpcionesHtml|null} [options] { puntos, cols, id }
   * @returns {boolean} false si el recibo no está en el documento o no se pudo medir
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
   * Alto aproximado en px (a esos puntos) de unas líneas. opciones = { puntos, cols }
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
   * Pinta la vista previa "papel térmico" dentro de un elemento de la app.
   * opciones = { puntos, cols }. El papel se dibuja al ancho real (puntos) y se
   * reduce con transform para caber en el elemento. Devuelve { escala, actualizar }.
   * @param {HTMLElement|null|undefined} element
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [options]
   * @returns {{ escala: number, actualizar: () => void }|null} null si no hay elemento o no hay document (Node).
   *   actualizar() vuelve a calcular la escala: se llama una vez al pintar y, si hay ResizeObserver, cada vez que
   *   cambia el ancho del marco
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
    paper.innerHTML = marked(lines(lineas, o.cols), m); // todo el texto va escapado con esc()
    frame.appendChild(style);
    frame.appendChild(paper);
    element.appendChild(frame);
    var res = { escala: 1, actualizar: update };
    function update() {
      // ancho útil = ancho del marco (100 % del contenido del elemento, sin su padding)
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
        /* sin auto-ajuste */
      }
    }
    return res;
  }

  /* ------------------------------------------------------------------
     8. IMPRESIÓN
     ------------------------------------------------------------------ */

  /**
   * encodeURIComponent estricto según RFC 3986 (también ! ' ( ) *)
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
   * URL de Star PassPRNT.
   * → "starpassprnt://v1/print/nopreview?html=…&size=576&cut=partial&popup=enable&back=…"
   * @param {Texto} htmlDoc
   * @param {{ puntos?: Numero, corte?: string, back?: string, popup?: string }|null} [o] puntos: 120–832 (si no, 576).
   *   corte: uno de CORTES (si no, "partial"). back: URL de regreso (por defecto, la actual sin el resultado anterior).
   *   popup: "disable" lo apaga
   * @returns {string}
   */
  function urlPassPRNT(htmlDoc, o) {
    o = o || {};
    var size = Math.floor(num(o.puntos, 576));
    if (!(size >= 120 && size <= 832)) size = 576;
    var cut = CUTS.indexOf(o.corte) >= 0 ? o.corte : "partial";
    var back = o.back || returnUrl();
    return (
      "starpassprnt://v1/print/nopreview?html=" +
      encode(htmlDoc) +
      "&size=" +
      size +
      "&cut=" +
      cut +
      "&popup=" +
      (o.popup === "disable" ? "disable" : "enable") +
      "&back=" +
      encode(back)
    );
  }

  /**
   * URL actual sin los parámetros de resultado de PassPRNT (para volver a la app)
   * @returns {string} "" si no hay location (Node)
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
   * @returns {string} la URL sin passprnt_code ni passprnt_message
   */
  function cleanUrl(u) {
    return txt(u)
      .replace(/([?&])passprnt_(code|message)=[^&#]*/g, "$1")
      .replace(/[?&]+(#|$)/, "$1")
      .replace(/([?&])&+/g, "$1");
  }

  /**
   * Separación entre copias en una sola tira (PassPRNT corta solo al final)
   * @returns {Array<Linea>}
   */
  function copiesSeparator() {
    return [E(2), R("-"), E(2)];
  }

  /**
   * Imprime según config.impresion.metodo.
   *  - "passprnt": abre Star PassPRNT con el HTML (N copias en el mismo HTML, una sola ida).
   *  - "navegador": iframe oculto + print() con @page { size: 80mm|112mm auto; margin:0 }.
   * opciones = { back, alNoAbrio?(info) }   (alNoAbrio: opcional, se llama si a los
   *            2.5 s la app sigue visible: probablemente PassPRNT no está instalado)
   * Devuelve { ok, metodo, copias, altoPx, aviso, error, sugerirNavegador }.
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
      });
      res.url = url;
      if (typeof window === "undefined") {
        res.error = LP.t("rec.1u");
        return res;
      }
      // Si la app corre dentro de un iframe, se navega la ventana de arriba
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

    // ---- Método navegador: iframe oculto + print() ----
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
        setTimeout(remove, 120000); // por si no llega afterprint
      };
      // Espera a que carguen las imágenes (firma) antes de imprimir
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
     normal pagination). Used by js/12-impresion-sistema.js.
     ------------------------------------------------------------------ */
  /** @type {Record<string, PapelSistema>} */
  var SYSTEM_PAPERS = {
    58: { mm: 58, base: "3", puntos: 384, cols: 32 }, // 58 mm roll: 384 dots / 32 columns (common 2-inch printers)
    80: { mm: 80, base: "3" }, // 80 mm roll: the configured 3-inch layout (576 dots / 42 columns)
    carta: { mm: 120, base: "4", carta: true }, // US Letter: the configured 4-inch layout, 120 mm wide, centred
  };
  /**
   * @param {Texto} p
   * @returns {string} una clave de PAPELES_SISTEMA: la misma si existe; si no, "80"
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

  // Mensajes en español para los códigos de regreso de PassPRNT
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
   * Lee passprnt_code / passprnt_message de la URL de regreso.
   * → { ok, codigo, mensaje (español), mensajeOriginal } | null si no hay resultado
   * @param {string} [currentUrl] por defecto, location.href
   * @returns {{ ok: boolean, codigo: number, mensaje: string, mensajeOriginal: string }|null} codigo es -1 si el de la
   *   URL no es un número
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
     Interfaz pública (SPEC §6) + ayudantes extra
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
    urlPassPRNT: urlPassPRNT,
    imprimir: print,
    resultadoPassPRNT: passPRNTResult,
    // system printing (js/12-impresion-sistema.js)
    PAPELES_SISTEMA: SYSTEM_PAPERS,
    papelSistemaValido: validSystemPaper,
    configSistema: systemConfig,
    especSistema: systemSpec,
    paginaSistema: systemPage,
    ajustarAncho: adjustWidth,
    // extras (no forman parte de la interfaz fija; útiles para la app/pruebas)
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
