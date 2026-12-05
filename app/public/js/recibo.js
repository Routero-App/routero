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
(function (/** @type {Partial<Window>} window en el navegador; un objeto vacío en Node (las pruebas) */ raiz) {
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

  var LP = (raiz.LP = raiz.LP || {});

  /* En Node (pruebas, integración con Drive) no hay index.html que cargue el núcleo de idiomas: se carga aquí, en español
     (el idioma de siempre de esos recibos) salvo que quien llama ponga LP_IDIOMA_INICIAL antes. En el navegador ya está cargado. */
  if (!LP.i18n && typeof module !== "undefined" && typeof require === "function") {
    var fsI = require("fs"),
      paI = require("path");
    if (!raiz.LP_IDIOMA_INICIAL) raiz.LP_IDIOMA_INICIAL = "es";
    ["03-i18n.js", "i18n/en.js", "i18n/es.js"].forEach(function (f) {
      new Function("window", "LP", fsI.readFileSync(paI.join(__dirname, f), "utf8"))(raiz, LP);
    });
  }

  /* ------------------------------------------------------------------
     1. TEXTOS QUE SALEN EN LOS RECIBOS  (editar aquí; sin acentos raros
        no hace falta: se imprime como imagen, UTF-8 completo permitido)
     ------------------------------------------------------------------ */
  var TEXTOS = LP.i18n.vivo(function () {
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
  var AJUSTES = {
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
   * @param {Intl.DateTimeFormatOptions} opc
   * @returns {string} "" si Intl falla
   */
  function nombreIntl(d, opc) {
    try {
      return new Intl.DateTimeFormat(LP.i18n.locale(), opc).format(d);
    } catch (e) {
      return "";
    }
  }
  /**
   * @param {Date} d
   * @returns {string} sin el punto final de la abreviatura
   */
  function mesCorto(d) {
    return nombreIntl(d, { month: "short" }).replace(/\.$/, "");
  }
  /**
   * @param {Date} d
   * @returns {string}
   */
  function nombreDia(d) {
    return nombreIntl(d, { weekday: "long" });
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
   * @param {number} porDefecto lo que se devuelve si v no da un número finito
   * @returns {number}
   */
  function num(v, porDefecto) {
    var n = Number(v);
    return isFinite(n) ? n : porDefecto;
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
  function largo(s) {
    return Array.from(txt(s)).length;
  }
  /**
   * @param {number} n
   * @returns {string} "" si n no es positivo
   */
  function espacios(n) {
    return n > 0 ? new Array(n + 1).join(" ") : "";
  }
  /**
   * @param {string} c
   * @param {number} n
   * @returns {string} "" si n no es positivo
   */
  function repetir(c, n) {
    return n > 0 ? new Array(n + 1).join(c) : "";
  }
  /**
   * @param {Texto} s
   * @returns {string} en forma NFC (las letras con acento, de una sola pieza)
   */
  function normalizar(s) {
    s = txt(s);
    return s.normalize ? s.normalize("NFC") : s;
  }

  /**
   * @param {string} s
   * @param {number} ancho
   * @param {string} [alin] "der" o "cen"; cualquier otro valor deja el texto a la izquierda
   * @returns {string} con espacios solo por delante; sin cambios si ya mide `ancho` o más
   */
  function alinear(s, ancho, alin) {
    var l = largo(s);
    if (l >= ancho) return s;
    if (alin === "der") return espacios(ancho - l) + s;
    if (alin === "cen") return espacios(Math.floor((ancho - l) / 2)) + s;
    return s;
  }
  /**
   * @param {Texto} s
   * @param {number} ancho
   * @returns {string}
   */
  function der(s, ancho) {
    return alinear(txt(s), ancho, "der");
  }
  /**
   * @param {string} s
   * @param {number} ancho
   * @returns {string} con espacios por detrás hasta `ancho`
   */
  function rellenar(s, ancho) {
    var l = largo(s);
    return l < ancho ? s + espacios(ancho - l) : s;
  }

  /**
   * Parte un texto en renglones de máximo `ancho` letras: por palabras y,
   * si una palabra sola es más larga que el ancho, por letras. Nunca trunca.
   * @param {Texto} texto
   * @param {number} ancho mínimo 1
   * @returns {Array<string>} al menos un renglón (vacío si no hay texto)
   */
  function partir(texto, ancho) {
    ancho = Math.max(1, Math.floor(ancho));
    /** @type {Array<string>} */
    var salida = [];
    normalizar(texto)
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .forEach(function (parrafo) {
        parrafo = parrafo.replace(/\t/g, "    ").replace(/\s+$/, "");
        if (largo(parrafo) <= ancho) {
          salida.push(parrafo);
          return;
        }
        var actual = "";
        parrafo
          .trim()
          .split(/\s+/)
          .forEach(function (p) {
            if (actual && largo(actual) + 1 + largo(p) <= ancho) {
              actual += " " + p;
              return;
            }
            if (actual) {
              salida.push(actual);
              actual = "";
            }
            var letras = Array.from(p);
            while (letras.length > ancho) {
              salida.push(letras.splice(0, ancho).join(""));
            }
            actual = letras.join("");
          });
        if (actual) salida.push(actual);
      });
    return salida.length ? salida : [""];
  }

  /**
   * $1,234.56  (centavos enteros → texto). Negativos: -$12.00
   * @param {Numero} centavos
   * @returns {string}
   */
  function dinero(centavos) {
    var c = ent(centavos),
      signo = c < 0 ? "-" : "";
    c = Math.abs(c);
    var d = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var cc = String(c % 100);
    if (cc.length < 2) cc = "0" + cc;
    return signo + "$" + d + "." + cc;
  }
  /**
   * @param {Numero} n
   * @returns {string} entero con separador de miles: "1,234"
   */
  function entero(n) {
    return String(ent(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /**
   * Acepta ISO ("2026-11-12T17:35:00Z"), "YYYY-MM-DD" (fecha local) o Date
   * @param {Fecha} v
   * @returns {Date|null} null si falta o no es una fecha válida
   */
  function aFecha(v) {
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
  function dos(n) {
    return n < 10 ? "0" + n : String(n);
  }
  /** @type {Record<string, Intl.DateTimeFormat>} un formato de hora por locale */
  var fmtHora = {};
  /**
   * @param {Date} d
   * @returns {string} "5:35 p.m."
   */
  function hora12(d) {
    try {
      var loc = LP.i18n.locale();
      if (!fmtHora[loc]) fmtHora[loc] = new Intl.DateTimeFormat(loc, { hour: "numeric", minute: "2-digit" });
      return fmtHora[loc].format(d);
    } catch (e) {
      /* sin Intl: a mano */
    }
    var h = d.getHours(),
      ampm = h < 12 ? "a.m." : "p.m.";
    return (h % 12 || 12) + ":" + dos(d.getMinutes()) + " " + ampm;
  }
  /**
   * "nov 12, 2026  5:35 p.m."  (formato del recibo real)
   * @param {Fecha} v
   * @returns {string} el texto tal cual si no es una fecha
   */
  function fechaRecibo(v) {
    var d = aFecha(v);
    if (!d) return txt(v);
    var soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(txt(v)); // "YYYY-MM-DD" no trae hora
    return mesCorto(d) + " " + d.getDate() + ", " + d.getFullYear() + (soloFecha ? "" : "  " + hora12(d));
  }
  /**
   * "11/12/2026"
   * @param {Fecha} v
   * @returns {string} el texto tal cual si no es una fecha
   */
  function fechaCorta(v) {
    var d = aFecha(v);
    if (!d) return txt(v);
    return dos(d.getMonth() + 1) + "/" + dos(d.getDate()) + "/" + d.getFullYear();
  }
  /**
   * "jueves 11/13/2026"
   * @param {Fecha} v
   * @returns {string} el texto tal cual si no es una fecha
   */
  function fechaDia(v) {
    var d = aFecha(v);
    if (!d) return txt(v);
    return nombreDia(d) + " " + fechaCorta(d);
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
   * @param {Texto} texto
   * @param {Alin} [alin] por defecto "izq"
   * @param {Estilo & Record<string, unknown>} [estilo] se copian a la Linea todas sus propiedades propias, sean o no
   *   de Estilo
   * @returns {LineaTexto}
   */
  function T(texto, alin, estilo) {
    /** @type {LineaTexto & Record<string, unknown>} */
    var l = { tipo: "texto", texto: txt(texto), alin: alin || "izq" };
    if (estilo) for (var k in estilo) if (Object.prototype.hasOwnProperty.call(estilo, k)) l[k] = estilo[k];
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
   * @param {Texto} etiqueta
   * @param {Texto} valor
   * @param {number} cols
   * @param {Estilo} [estilo]
   * @returns {Array<LineaTexto>}
   */
  function par(etiqueta, valor, cols, estilo) {
    etiqueta = normalizar(etiqueta);
    valor = normalizar(valor);
    if (largo(etiqueta) + 1 + largo(valor) <= cols) {
      return [T(etiqueta + espacios(cols - largo(etiqueta) - largo(valor)) + valor, "izq", estilo)];
    }
    var r = [T(etiqueta, "izq", estilo)];
    partir(valor, cols).forEach(function (v) {
      r.push(T(der(v, cols), "izq", estilo));
    });
    return r;
  }

  /**
   * Renglón de totales: etiqueta alineada a la derecha terminando en
   * (cols - anchoMonto) y el monto alineado a la derecha al final del papel.
   * @param {Texto} etiqueta
   * @param {Texto} valor
   * @param {number} cols
   * @param {number} anchoMonto
   * @param {Estilo} [estilo]
   * @returns {Array<LineaTexto>}
   */
  function parTotal(etiqueta, valor, cols, anchoMonto, estilo) {
    var zona = Math.max(1, cols - anchoMonto);
    var partes = partir(etiqueta, zona),
      /** @type {Array<LineaTexto>} */
      r = [];
    partes.forEach(function (p, i) {
      var linea = der(p, zona);
      if (i === partes.length - 1) linea += der(valor, cols - zona);
      r.push(T(linea, "izq", estilo));
    });
    return r;
  }

  /**
   * Ancho de la columna de montos para un grupo de valores
   * @param {Array<Texto>} valores
   * @param {number} [minimo]
   * @returns {number} el valor más largo más 2, o `minimo` si es mayor
   */
  function anchoMontos(valores, minimo) {
    var w = minimo || 0;
    valores.forEach(function (v) {
      w = Math.max(w, largo(v) + 2);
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
  function papelDe(config) {
    var p = txt(config && config.impresion && config.impresion.papel) || "3";
    return p === "4" ? "4" : "3";
  }
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {number} columnas del papel activo: las configuradas si están entre 16 y 120; si no, 42 (3") o 60 (4")
   */
  function columnas(config) {
    var imp = (config && config.impresion) || {},
      papel = papelDe(config);
    var c = Math.floor(num(imp.columnas && imp.columnas[papel], 0));
    if (!(c >= 16 && c <= 120)) c = AJUSTES.columnasPorDefecto[papel];
    return c;
  }
  /**
   * @param {ConfigRecibo|null} [config]
   * @returns {number} puntos del papel activo: los configurados si están entre 120 y 832; si no, 576 (3") u 832 (4")
   */
  function puntos(config) {
    var imp = (config && config.impresion) || {},
      papel = papelDe(config);
    var p = Math.floor(num(imp.puntos && imp.puntos[papel], 0));
    if (!(p >= 120 && p <= 832)) p = AJUSTES.puntosPorDefecto[papel];
    return p;
  }
  /**
   * Textos de la empresa para el encabezado y el pie; lo que config.empresa no trae sale de TEXTOS.
   * @param {Ctx|null} [ctx]
   * @returns {{ nombre: string, telefono: string, avisoLegal: string, lineaSoda: string, pie1: string, pie2: string }}
   */
  function empresa(ctx) {
    var e = (ctx && ctx.config && ctx.config.empresa) || {};
    return {
      nombre: e.nombre || TEXTOS.empresaNombre,
      telefono: txt(e.telefono),
      avisoLegal: e.avisoLegal === undefined ? TEXTOS.avisoLegal : txt(e.avisoLegal),
      lineaSoda: e.lineaSoda === undefined ? TEXTOS.lineaSoda : txt(e.lineaSoda),
      pie1: e.pie1 === undefined ? TEXTOS.pie1 : txt(e.pie1),
      pie2: e.pie2 === undefined ? TEXTOS.pie2 : txt(LP.t.val(e.pie2)),
    };
  }
  /**
   * @param {Ctx|null} [ctx]
   * @returns {number} ctx.cols si es 8 o más; si no, las columnas del papel configurado
   */
  function colsDe(ctx) {
    var c = ctx && ctx.cols ? Math.floor(num(ctx.cols, 0)) : 0;
    return c >= 8 ? c : columnas(ctx && ctx.config);
  }
  /**
   * @param {ConfigRecibo|null|undefined} config
   * @param {string} camionId
   * @returns {string} el nombre en config.camiones, o el propio id si no está
   */
  function nombreCamion(config, camionId) {
    var lista = (config && config.camiones) || [];
    for (var i = 0; i < lista.length; i++) if (lista[i] && lista[i].id === camionId) return txt(lista[i].nombre);
    return txt(camionId);
  }

  /* ------------------------------------------------------------------
     4. RECIBO DE VENTA
     ------------------------------------------------------------------ */

  /**
   * Reparte las columnas de la tabla de productos según el ancho del papel.
   * Devuelve null si ni con títulos cortos caben (entonces se usa formato apilado).
   * @param {number} cols
   * @param {Array<FilaTabla>} filas
   * @returns {DisenoTabla|null}
   */
  function disenoTabla(cols, filas) {
    var intentos = [TEXTOS.colPrecio, TEXTOS.colPrecioCorto];
    for (var i = 0; i < intentos.length; i++) {
      var wSku = largo(TEXTOS.colSku);
      var wC =
        anchoMontos(
          filas.map(function (f) {
            return f.cant;
          }),
          largo(TEXTOS.colCant) + 2
        ) - 2;
      var wP =
        anchoMontos(
          filas.map(function (f) {
            return f.precio;
          }),
          largo(intentos[i]) + 2
        ) - 2;
      var wT =
        anchoMontos(
          filas.map(function (f) {
            return f.total;
          }),
          largo(TEXTOS.colTotal) + 2
        ) - 2;
      var necesario = wSku + wC + wP + wT + 3; // 3 = un espacio mínimo entre columnas
      if (necesario > cols) continue;
      var extra = cols - necesario;
      // El espacio sobrante se reparte entre los 3 huecos (más al primero, como el recibo real)
      var g1 = 1 + Math.ceil(extra * 0.4),
        g2 = 1 + Math.floor(extra * 0.25);
      var g3 = cols - (wSku + wC + wP + wT + g1 + g2);
      return { tituloPrecio: intentos[i], wSku: wSku, g1: g1, wC: wC, g2: g2, wP: wP, g3: g3, wT: wT };
    }
    return null;
  }
  /**
   * Un renglón de la tabla (los títulos o un producto), con cada texto en su columna.
   * @param {DisenoTabla} d
   * @param {string} sku
   * @param {string} cant
   * @param {string} precio
   * @param {string} total
   * @returns {string}
   */
  function filaTabla(d, sku, cant, precio, total) {
    return (
      rellenar(sku, d.wSku + d.g1 - 1) +
      " " +
      der(cant, d.wC) +
      espacios(d.g2) +
      der(precio, d.wP) +
      espacios(d.g3) +
      der(total, d.wT)
    );
  }

  /**
   * @param {LineaVenta} l
   * @returns {string} la descripción (con "24 ct" si no trae las unidades por caja) o el texto de "sin descripción"
   */
  function descripcionLinea(l) {
    var d = normalizar(l.descripcion || "").trim();
    // Agrega "24 ct" si la descripción no trae ya las unidades por caja
    if (l.unidades && !/\b\d+\s*ct\b/i.test(d)) d = (d ? d + " " : "") + ent(l.unidades) + " ct";
    return d || LP.t("rec.sd");
  }

  /**
   * Recibo de una venta o cotización.
   * @param {VentaRecibo|null} [venta]  objeto venta (SPEC §3)
   * @param {CtxVenta|null} [ctx]    objeto
   *   { config, pagos:[{fecha,metodo,referencia,monto,recibido?}], pagado, saldo, cols? }
   * @return {Array<Linea>} Linea[]
   */
  function lineasVenta(venta, ctx) {
    venta = venta || {};
    ctx = ctx || {};
    var cfg = ctx.config || {},
      emp = empresa(ctx),
      cols = colsDe(ctx);
    var imp = cfg.impresion || {},
      impuestos = cfg.impuestos || {};
    // Personalización de la empresa (config.personalizacion: ver js/05-personalizar.js). Sin ella, todo sale como siempre.
    var pers = cfg.personalizacion || {},
      persRec = pers.recibo || {},
      persMod = pers.modulos || {};
    /**
     * @param {string} campo
     * @returns {boolean} false solo si la empresa apagó ese campo del recibo
     */
    function opc(campo) {
      return persRec[campo] !== false;
    }
    /**
     * @param {string} clave
     * @param {string} def lo que se usa si la empresa no puso su palabra
     * @returns {string} la palabra de la empresa, con mayúscula inicial
     */
    function vocR(clave, def) {
      var e = pers.vocabulario && pers.vocabulario[clave];
      var s = e && typeof e.s === "string" ? e.s.replace(/\s+/g, " ").trim() : "";
      return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : def;
    }
    var conImpuestos = persMod.impuestos !== false;
    var esCotizacion = venta.tipo === "cotizacion";
    var anulada = venta.estado === "anulada";
    var lineas = venta.lineas || [];
    var cli = venta.cliente || {};
    /** @type {Array<Linea>} */
    var L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }

    // Totales (si no vienen calculados, se calculan aquí en centavos)
    var subtotal =
      venta.subtotal !== undefined
        ? ent(venta.subtotal)
        : lineas.reduce(function (s, l) {
            return s + ent(l.cajas) * ent(l.precio);
          }, 0);
    var otros = ent(venta.otrosCargos),
      descuento = ent(venta.descuento);
    var iva = ent(venta.iva),
      soda = ent(venta.sodaTax);
    var total = venta.total !== undefined ? ent(venta.total) : subtotal + otros - descuento + iva + soda;
    var pagos = ctx.pagos || [];
    var pagado =
      ctx.pagado !== undefined
        ? ent(ctx.pagado)
        : pagos.reduce(function (s, p) {
            return s + ent(p.monto);
          }, 0);
    var saldo = ctx.saldo !== undefined ? ent(ctx.saldo) : total - pagado;
    var articulos = lineas.reduce(function (s, l) {
      return s + ent(l.cajas);
    }, 0);

    // 0. Logo de la empresa (opcional: Configuración → Empresa y recibo)
    var mk = cfg.marca || {};
    // El logo vive en Storage (config.marca.logo = "storage:<ruta>"): el recibo toma la imagen de la copia en memoria de la sesión.
    var logoImagen = mk.logoEnRecibo && LP.fotosStorage ? LP.fotosStorage.logoEnMemoria(mk.logo) : "";
    if (logoImagen) add({ tipo: "imagen", src: logoImagen, altoPx: AJUSTES.altoLogoPx, etiqueta: "[logo]" });
    // 1. Aviso legal a todo el ancho (si no hay aviso, el nombre de la empresa abre el recibo)
    if (emp.avisoLegal) add(T(emp.avisoLegal, "izq"));
    else add(T(emp.nombre, "cen", { negrita: true, dobleAncho: true }));
    // 2. Línea del Soda Tax, centrada
    if (emp.lineaSoda) add(T(emp.lineaSoda, "cen"));
    // 3. Teléfono, centrado
    if (emp.telefono && opc("telefonoEmpresa")) add(T(emp.telefono, "cen"));
    // 4. Renglón en blanco
    add(E(1));

    // Marcas especiales arriba
    if (esCotizacion) {
      add(T(TEXTOS.cotizacion, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }
    if (anulada) {
      add(T(TEXTOS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
      add(E(1));
    }
    if (venta.demo) {
      add(T(TEXTOS.prueba, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }

    // 5. Pares etiqueta / valor
    if (esCotizacion) {
      add(par(TEXTOS.cotizacionNum, venta.cotizacion || venta.numero || venta.invoice || venta.id || "", cols));
    } else {
      if (venta.invoice) add(par(TEXTOS.invoice, venta.invoice, cols));
      if (venta.ticket !== null && venta.ticket !== undefined)
        add(par(TEXTOS.ticket, venta.ticket + (venta.ticketProvisional ? " " + TEXTOS.provisional : ""), cols));
    }
    add(par(TEXTOS.fecha, fechaRecibo(venta.fecha), cols));
    if (venta.vendedor && opc("vendedor")) add(par(vocR("vendedor", LP.t("pers.a")) + ":", venta.vendedor, cols));
    if (cli.zona && opc("zona")) add(par(TEXTOS.zona, cli.zona, cols));
    if (venta.entrega && venta.entrega.fecha && !esCotizacion && opc("entrega") && persMod.entregas !== false) {
      var ent_ = fechaCorta(venta.entrega.fecha);
      var cam = venta.entrega.camionId ? nombreCamion(cfg, venta.entrega.camionId) : "";
      add(par(TEXTOS.entrega, ent_ + (cam ? "  " + cam : ""), cols));
    }
    add(E(1));

    // 6. Cliente
    add(T(vocR("cliente", LP.t("pers.1")) + ":"));
    if (cli.zona && opc("zona")) add(T(cli.zona));
    var nombreDir = txt(LP.t.val(cli.nombre)) + (cli.direccion ? " (" + cli.direccion + ")" : "");
    if (nombreDir) add(T(nombreDir));
    if (cli.telefono && opc("telefonoCliente")) add(T(cli.telefono));
    add(E(1));

    // 7–8. Tabla de productos
    var filas = lineas.map(function (l) {
      return {
        sku: txt(l.sku),
        cant: entero(l.cajas),
        precio: dinero(l.precio),
        total: dinero(ent(l.cajas) * ent(l.precio)),
        desc: descripcionLinea(l),
      };
    });
    var d = disenoTabla(cols, filas);
    if (d) {
      add(
        T(filaTabla(d, TEXTOS.colSku, TEXTOS.colCant, d.tituloPrecio, TEXTOS.colTotal), "izq", {
          inverso: true,
          negrita: true,
        })
      );
    } else {
      // Papel demasiado angosto: "Cant. x Precio" a la izquierda y Total a la derecha
      add(par(TEXTOS.colCant + " x " + TEXTOS.colPrecioCorto, TEXTOS.colTotal, cols, { inverso: true, negrita: true }));
    }
    add(E(1));
    filas.forEach(function (f) {
      var desc = f.desc;
      if (d) {
        var skuCabe = largo(f.sku) <= d.wSku + d.g1 - 1;
        if (f.sku && !skuCabe) desc = f.sku + " " + desc;
        add(T(filaTabla(d, skuCabe ? f.sku : "", f.cant, f.precio, f.total)));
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
    var etIva = TEXTOS.iva.replace("{pct}", txt(num(impuestos.ivaPct, 8)));
    var etSoda = impuestos.sodaNombre
      ? txt(impuestos.sodaNombre) + ":"
      : TEXTOS.soda.replace("{c}", txt(num(impuestos.sodaCentavosOz, 1.5)));
    var montos = [
      dinero(subtotal),
      dinero(otros),
      dinero(-descuento),
      dinero(iva),
      dinero(soda),
      dinero(total),
      dinero(pagado),
      dinero(saldo),
      entero(articulos),
    ];
    var wM = anchoMontos(montos, 12);
    add(parTotal(TEXTOS.subtotal, dinero(subtotal), cols, wM));
    if (otros) add(parTotal(TEXTOS.otrosCargos, dinero(otros), cols, wM));
    if (descuento) add(parTotal(TEXTOS.descuento, dinero(-descuento), cols, wM));
    if (conImpuestos) {
      add(parTotal(etIva, dinero(iva), cols, wM));
      add(parTotal(etSoda, dinero(soda), cols, wM));
    }
    add(parTotal(TEXTOS.total, dinero(total), cols, wM, { negrita: true, dobleAlto: true }));
    add(E(1));

    // 11. Pagos / Saldo / Total de artículos  (la cotización no lleva pagos)
    if (!esCotizacion) {
      add(parTotal(TEXTOS.pagos, dinero(pagado), cols, wM));
      add(parTotal(TEXTOS.saldo, dinero(saldo), cols, wM, { negrita: true }));
    }
    add(parTotal(TEXTOS.articulos, entero(articulos), cols, wM));

    // 12. Desglose de pagos (fecha, método, referencia, monto) + Recibido / Cambio
    if (!esCotizacion && pagos.length && opc("desglosePagos")) {
      add(E(1));
      add(T(TEXTOS.pagos));
      pagos.forEach(function (p) {
        add(par(fechaCorta(p.fecha) + " " + txt(LP.t.val(p.metodo)), dinero(p.monto), cols));
        if (p.referencia) add(T("  " + TEXTOS.referencia + " " + txt(p.referencia)));
        var recibido = ent(p.recibido);
        if (p.recibido !== undefined && p.recibido !== null && recibido > ent(p.monto)) {
          add(parTotal(TEXTOS.recibido, dinero(recibido), cols, wM));
          add(parTotal(TEXTOS.cambio, dinero(recibido - ent(p.monto)), cols, wM, { negrita: true }));
        }
      });
    }

    // 13. Sello PAGADO (solo venta normal, no anulada, con saldo 0) / ANULADO
    if (!esCotizacion && !anulada && saldo === 0) {
      add(E(1));
      add(T(TEXTOS.pagado, "cen", { inverso: true, negrita: true, dobleAlto: true, dobleAncho: true }));
    }
    if (anulada) {
      add(E(1));
      add(T(TEXTOS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
    }

    // (extra) Notas de la venta, si hay
    if (txt(venta.notas).trim() && opc("notas")) {
      add(E(1));
      add(T(TEXTOS.notas + " " + txt(venta.notas).trim()));
    }

    // 14. Firma: imagen (o espacio), raya y "Firma del cliente"
    var hayFirma = typeof venta.firma === "string" && venta.firma.indexOf("data:image/") === 0;
    if ((hayFirma || imp.mostrarFirma !== false) && opc("firma")) {
      add(E(1));
      if (hayFirma) add({ tipo: "imagen", src: venta.firma, altoPx: AJUSTES.altoFirmaPx });
      else add(E(3));
      add(R("_"));
      add(T(TEXTOS.firmaCliente + (venta.firmaNombre ? ": " + venta.firmaNombre : ""), "cen"));
    }
    add(E(1));
    // 15–16. Pies centrados
    if (emp.pie1) add(T(emp.pie1, "cen"));
    if (emp.pie2) add(T(emp.pie2, "cen"));
    // 17. Tres renglones en blanco (para que el corte no se coma el pie)
    add(E(3));
    return L;
  }

  /* ------------------------------------------------------------------
     5. OTROS DOCUMENTOS
     ------------------------------------------------------------------ */

  /**
   * Recibo de pago (REC-…).
   * @param {PagoRecibo|null} [pago]  objeto pago (SPEC §3)
   * @param {CtxPago|null} [ctx]   objeto { config, saldoAnterior, saldoActual, cols? }
   * @returns {Array<Linea>}
   */
  function lineasPago(pago, ctx) {
    pago = pago || {};
    ctx = ctx || {};
    var emp = empresa(ctx),
      cols = colsDe(ctx);
    var cli = pago.cliente || {},
      /** @type {Array<Linea>} */
      L = [];
    var persP = (ctx.config && ctx.config.personalizacion) || {};
    /**
     * @param {string} clave
     * @param {string} def lo que se usa si la empresa no puso su palabra
     * @returns {string} la palabra de la empresa, con mayúscula inicial
     */
    function vocP(clave, def) {
      var e = persP.vocabulario && persP.vocabulario[clave];
      var s = e && typeof e.s === "string" ? e.s.replace(/\s+/g, " ").trim() : "";
      return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : def;
    }
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var aplic = pago.aplicaciones || [];
    var aplicado = aplic.reduce(function (s, a) {
      return s + ent(a.monto);
    }, 0);
    var aFavor = ent(pago.monto) - aplicado;
    var montos = [dinero(pago.monto), dinero(ctx.saldoAnterior), dinero(ctx.saldoActual), dinero(aFavor)].concat(
      aplic.map(function (a) {
        return dinero(a.monto);
      })
    );
    var wM = anchoMontos(montos, 12);

    add(T(emp.nombre, "cen", { negrita: true })); // aviso corto
    if (emp.telefono) add(T(emp.telefono, "cen"));
    add(E(1));
    add(T(TEXTOS.reciboPago, "cen", { negrita: true, dobleAncho: true }));
    add(E(1));
    if (pago.anulado) {
      add(T(TEXTOS.anulado, "cen", { inverso: true, negrita: true, dobleAlto: true }));
      add(E(1));
    }
    if (pago.demo) {
      add(T(TEXTOS.prueba, "cen", { inverso: true, negrita: true }));
      add(E(1));
    }
    add(par(TEXTOS.reciboNum, (pago.recibo || "") + (pago.reciboProvisional ? " " + TEXTOS.provisional : ""), cols));
    add(par(TEXTOS.fecha, fechaRecibo(pago.fecha), cols));
    if (pago.vendedor) add(par(vocP("vendedor", LP.t("pers.a")) + ":", pago.vendedor, cols));
    add(E(1));
    add(T(vocP("cliente", LP.t("pers.1")) + ":"));
    add(T(txt(LP.t.val(cli.nombre)) + (cli.direccion ? " (" + cli.direccion + ")" : "")));
    add(E(1));
    add(par(TEXTOS.montoRecibido, dinero(pago.monto), cols, { negrita: true, dobleAlto: true }));
    if (pago.metodo) add(par(TEXTOS.metodo, LP.t.val(pago.metodo), cols));
    if (pago.referencia) add(par(TEXTOS.referenciaLarga, pago.referencia, cols));
    if (pago.nota) add(T(TEXTOS.notas + " " + pago.nota));
    add(E(1));
    // Tabla "Aplicado a": ticket | monto
    add(par(TEXTOS.aplicadoA + " " + LP.t("rec.tk"), TEXTOS.colMonto, cols, { inverso: true, negrita: true }));
    var provTickets = ctx.ticketsProvisionales || {};
    aplic.forEach(function (a) {
      add(
        par(
          LP.t("imp.w") + " " + txt(a.ticket) + (provTickets[a.ventaId] ? " " + TEXTOS.provisionalCorto : ""),
          dinero(a.monto),
          cols
        )
      );
    });
    if (aFavor > 0) add(par(TEXTOS.aFavor, dinero(aFavor), cols));
    add(R("-"));
    if (ctx.saldoAnterior !== undefined) add(parTotal(TEXTOS.saldoAnterior, dinero(ctx.saldoAnterior), cols, wM));
    if (ctx.saldoActual !== undefined)
      add(parTotal(TEXTOS.saldoActual, dinero(ctx.saldoActual), cols, wM, { negrita: true }));
    add(E(4));
    add(R("_"));
    add(T(TEXTOS.recibidoPor + (pago.vendedor ? ": " + pago.vendedor : ""), "cen"));
    add(E(1));
    if (emp.pie2) add(T(emp.pie2, "cen"));
    add(E(3));
    return L;
  }

  /**
   * Hoja de ruta de un camión.
   * datos = { fecha, camion:{nombre,capacidad}, paradas:[{orden,ticket,cliente,direccion,zona,telefono,cajas,cobrar,aviso}] }
   * @param {DatosRuta|null} [datos]
   * @param {Ctx|null} [ctx] { config, cols? }
   * @returns {Array<Linea>}
   */
  function lineasRuta(datos, ctx) {
    datos = datos || {};
    ctx = ctx || {};
    var cols = colsDe(ctx),
      /** @type {Array<Linea>} */
      L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var cam = datos.camion || {},
      paradas = datos.paradas || [];
    var totalCajas = paradas.reduce(function (s, p) {
      return s + ent(p.cajas);
    }, 0);
    var totalCobrar = paradas.reduce(function (s, p) {
      return s + ent(p.cobrar);
    }, 0);

    add(T(TEXTOS.hojaRuta, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(par(TEXTOS.fecha, fechaDia(datos.fecha), cols));
    add(par(TEXTOS.camion, txt(cam.nombre), cols));
    add(par(TEXTOS.paradas, String(paradas.length), cols));
    add(par(TEXTOS.cajas, entero(totalCajas) + (cam.capacidad ? " / " + entero(cam.capacidad) : ""), cols));
    if (cam.capacidad && totalCajas > ent(cam.capacidad)) {
      add(
        T(
          LP.t("rec.18") + " " + entero(totalCajas - ent(cam.capacidad)) + " " + LP.t("pl.cajas").toUpperCase(),
          "cen",
          { inverso: true, negrita: true }
        )
      );
    }
    add(R("="));
    paradas.forEach(function (p, i) {
      var izq = "#" + txt(p.orden !== undefined && p.orden !== null ? p.orden : i + 1);
      add(par(izq, p.ticket ? LP.t("imp.w") + " " + txt(p.ticket) : "", cols, { negrita: true, inverso: true }));
      add(T(txt(p.cliente), "izq", { negrita: true }));
      if (p.direccion) add(T(p.direccion));
      var zt = [txt(p.zona), txt(p.telefono)].filter(Boolean).join("  Tel ");
      if (zt) add(T(zt));
      add(par(TEXTOS.cajas + " " + entero(p.cajas), TEXTOS.cobrar + " " + dinero(p.cobrar), cols, { negrita: true }));
      if (p.aviso) add(T(LP.t("rec.19") + " " + txt(p.aviso)));
      add(T(TEXTOS.entregadoCasilla));
      add(R("-"));
    });
    add(
      parTotal(TEXTOS.totalCajas, entero(totalCajas), cols, anchoMontos([dinero(totalCobrar)], 12), { negrita: true })
    );
    add(
      parTotal(TEXTOS.totalCobrar, dinero(totalCobrar), cols, anchoMontos([dinero(totalCobrar)], 12), { negrita: true })
    );
    add(E(3));
    return L;
  }

  /**
   * Lista de carga (suma de cajas por producto) de un camión.
   * datos = { fecha, camion, items:[{descripcion,cajas}], totalCajas }
   * `camion` puede ser {nombre,capacidad} o el nombre en texto.
   * @param {DatosCarga|null} [datos]
   * @param {Ctx|null} [ctx] { config, cols? }
   * @returns {Array<Linea>}
   */
  function lineasCarga(datos, ctx) {
    datos = datos || {};
    ctx = ctx || {};
    var cols = colsDe(ctx),
      /** @type {Array<Linea>} */
      L = [];
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var cam = typeof datos.camion === "object" && datos.camion ? datos.camion : { nombre: txt(datos.camion) };
    var items = datos.items || [];
    var total =
      datos.totalCajas !== undefined
        ? ent(datos.totalCajas)
        : items.reduce(function (s, it) {
            return s + ent(it.cajas);
          }, 0);
    var wC = anchoMontos(
      items
        .map(function (it) {
          return entero(it.cajas);
        })
        .concat([entero(total), TEXTOS.colCajas]),
      7
    );

    add(T(TEXTOS.listaCarga, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(par(TEXTOS.fecha, fechaDia(datos.fecha), cols));
    add(par(TEXTOS.camion, txt(cam.nombre), cols));
    add(E(1));
    add(T(rellenar(TEXTOS.colProducto, cols - wC) + der(TEXTOS.colCajas, wC), "izq", { inverso: true, negrita: true }));
    items.forEach(function (it) {
      // "[ ] descripción" a la izquierda (se parte) y las cajas en el primer renglón, a la derecha
      var partes = partir(txt(it.descripcion), Math.max(1, cols - wC - 4));
      partes.forEach(function (p, i) {
        add(T(i === 0 ? rellenar("[ ] " + p, cols - wC) + der(entero(it.cajas), wC) : "    " + p));
      });
    });
    add(R("-"));
    add(parTotal(TEXTOS.totalCajas, entero(total), cols, wC, { negrita: true, dobleAlto: true }));
    if (cam.capacidad) {
      var cap = ent(cam.capacidad);
      add(parTotal(TEXTOS.capacidad, entero(cap), cols, wC));
      if (total > cap)
        add(
          T(LP.t("rec.1a") + " " + entero(total - cap) + " " + LP.t("pl.cajas").toUpperCase(), "cen", {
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
  function lineasPrueba(ctx) {
    ctx = ctx || {};
    var cfg = ctx.config || {},
      cols = colsDe(ctx),
      /** @type {Array<Linea>} */
      L = [],
      emp = empresa(ctx);
    /** @param {Linea|Array<Linea>} x */
    function add(x) {
      if (Array.isArray(x)) L.push.apply(L, x);
      else L.push(x);
    }
    var papel = papelDe(cfg),
      pts = puntos(cfg);
    var metodo = (cfg.impresion && cfg.impresion.metodo) || "passprnt";
    var decenas = "",
      unidades = "";
    for (var i = 1; i <= cols; i++) {
      unidades += String(i % 10);
      decenas += i % 10 === 0 ? String((i / 10) % 10) : " ";
    }

    add(T(TEXTOS.paginaPrueba, "cen", { negrita: true, dobleAncho: true, dobleAlto: true }));
    add(E(1));
    add(T(emp.nombre, "cen"));
    add(par(TEXTOS.fecha, fechaRecibo(new Date()), cols));
    var papelSis = cfg.impresion && cfg.impresion.papelSistema;
    add(par(LP.t("rec.1b"), papelSis ? LP.t("imps.papel." + papelSis) : LP.t("fx.pulgadas", { n: papel }), cols));
    add(par(LP.t("rec.1c"), String(pts), cols));
    add(par(LP.t("rec.1d"), String(cols), cols));
    add(
      par(
        LP.t("rec.u"),
        metodo === "sistema" ? LP.t("imps.metodo") : metodo === "navegador" ? LP.t("imp.n") : "Star PassPRNT",
        cols
      )
    );
    add(E(1));
    add(T(LP.t("rec.1e")));
    add(T(decenas));
    add(T(unidades));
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
    add(parTotal(TEXTOS.total, dinero(12345678), cols, 14, { negrita: true, dobleAlto: true }));
    add(E(1));
    add(T(LP.t("rec.1n"), "izq"));
    add(E(1));
    add(T(emp.pie2, "cen"));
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
  function renglones(lineas, cols) {
    cols = Math.max(2, Math.floor(num(cols, 42)));
    /** @type {Array<Renglon>} */
    var out = [];
    (lineas || []).forEach(function (l) {
      if (!l) return;
      var tipo = l.tipo || "texto";
      if (tipo === "espacio") {
        var n = l.n === undefined ? 1 : Math.max(0, Math.floor(num(l.n, 1)));
        for (var i = 0; i < n; i++) out.push({ tipo: "texto", texto: "" });
        return;
      }
      if (tipo === "regla") {
        var c = Array.from(txt(l.caracter) || "-")[0];
        out.push({ tipo: "texto", texto: repetir(c, cols), negrita: !!l.negrita });
        return;
      }
      if (tipo === "imagen") {
        if (typeof l.src === "string" && /^data:image\//.test(l.src)) {
          out.push({
            tipo: "imagen",
            src: l.src,
            etiqueta: l.etiqueta === "[logo]" ? "[logo]" : "[firma]",
            altoPx: Math.max(10, Math.floor(num(l.altoPx, AJUSTES.altoFirmaPx))),
          });
        }
        return;
      }
      if (tipo === "salto") {
        out.push({ tipo: "salto" });
        return;
      }
      // texto
      var anchoLogico = l.dobleAncho ? Math.floor(cols / 2) : cols;
      partir(l.texto, anchoLogico).forEach(function (p) {
        var s = alinear(p, anchoLogico, l.alin);
        s = l.inverso ? rellenar(s, anchoLogico) : s.replace(/\s+$/, "");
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
  function aTexto(lineas, cols) {
    cols = Math.floor(num(cols, 42));
    /** @type {Array<string>} */
    var r = [];
    renglones(lineas, cols).forEach(function (x) {
      if (x.tipo === "imagen") r.push(alinear(x.etiqueta || "[firma]", cols, "cen"));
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
  function ratioFuente() {
    if (_ratio) return _ratio;
    var r = AJUSTES.anchoCaracterNode;
    try {
      if (typeof document !== "undefined" && document.createElement) {
        var cv = document.createElement("canvas"),
          cx = cv.getContext && cv.getContext("2d");
        if (cx) {
          cx.font = "100px " + AJUSTES.fuente;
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
  function medidas(pts, cols) {
    pts = Math.floor(num(pts, 576));
    cols = Math.floor(num(cols, 42));
    var margen = Math.max(4, Math.round(pts * AJUSTES.margenFraccion));
    var area = pts - 2 * margen;
    var fuente = Math.floor((area / cols / ratioFuente()) * 0.995 * 100) / 100;
    var lh = Math.ceil(fuente * AJUSTES.alturaRenglon);
    return { puntos: pts, cols: cols, margen: margen, area: area, fuente: fuente, lh: lh };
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
      AJUSTES.fuente +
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
  function marcado(rens, m) {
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
  function altoDe(rens, m) {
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
  function opcionesHtml(o) {
    o = o || {};
    var pts = Math.floor(num(o.puntos, 576));
    if (!(pts >= 120 && pts <= 2000)) pts = 576;
    var cols = Math.floor(num(o.cols, 0));
    if (!(cols >= 8)) cols = pts >= 800 ? 60 : 42;
    return {
      puntos: pts,
      cols: cols,
      paraImprimir: o.paraImprimir !== false,
      papelMm: num(o.papelMm, pts >= 700 ? AJUSTES.papelMm["4"] : AJUSTES.papelMm["3"]),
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
   * @param {OpcionesHtml|null} [opciones]
   * @returns {string}
   */
  function html(lineas, opciones) {
    var o = opcionesHtml(opciones);
    var m = medidas(o.puntos, o.cols);
    var rens = renglones(lineas, o.cols);
    var id = "lp-recibo";
    var estilo = "html,body{margin:0;padding:0;background:#fff;color:#000;width:" + m.puntos + "px}" + css(id, m);
    if (o.paraImprimir) {
      var anchoPapelPx = (o.papelMm * 96) / 25.4;
      var zoom = Math.round((anchoPapelPx / m.puntos) * 10000) / 10000;
      // Alto de la página = alto de la copia más larga (los navegadores ignoran
      // "size: 80mm auto", así que la segunda regla da el alto real en mm).
      var altoMax = 0,
        /** @type {Array<Renglon>} */
        tramo = [];
      rens.concat([{ tipo: "salto" }]).forEach(function (r) {
        if (r.tipo === "salto") {
          altoMax = Math.max(altoMax, altoDe(tramo, m));
          tramo = [];
        } else tramo.push(r);
      });
      var altoMm = Math.ceil((altoMax * zoom * 25.4) / 96) + 2;
      estilo +=
        "@page{size:" +
        o.papelMm +
        "mm auto;margin:0}" +
        "@page{size:" +
        o.papelMm +
        "mm " +
        altoMm +
        "mm;margin:0}" +
        "@media print{html{zoom:" +
        zoom +
        "}}";
    }
    // Ajuste fino al abrir: si la fuente real es más ancha de lo calculado,
    // achica la letra para que quepan las `cols` columnas (nunca la agranda).
    // Con sinScript el documento no lleva ningún <script> (la política de seguridad del sitio no los permite en la hoja que se imprime):
    // quien imprime aplica el mismo ajuste desde la página con ajustarAncho(). El texto de PassPRNT conserva el script (lo abre otra app).
    var ajuste = o.sinScript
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
      estilo +
      "</style></head>" +
      '<body><div id="' +
      id +
      '">' +
      marcado(rens, m) +
      "</div>" +
      ajuste +
      "</body></html>"
    );
  }

  /** Mismo ajuste fino que el script de html(), aplicado desde la página sobre un documento ya escrito (iframe de impresión).
   *  opciones.id: id of the receipt element (default "lp-recibo"; system printing uses its own id).
   * @param {Document} doc
   * @param {OpcionesHtml|null} [opciones] { puntos, cols, id }
   * @returns {boolean} false si el recibo no está en el documento o no se pudo medir
   */
  function ajustarAncho(doc, opciones) {
    try {
      var o = opcionesHtml(opciones),
        m = medidas(o.puntos, o.cols),
        p = doc.getElementById((opciones && opciones.id) || "lp-recibo");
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
   * @param {OpcionesHtml|null} [opciones]
   * @returns {number}
   */
  function altoPx(lineas, opciones) {
    var o = opcionesHtml(opciones),
      m = medidas(o.puntos, o.cols);
    return altoDe(renglones(lineas, o.cols), m);
  }

  var _contador = 0;
  /**
   * Pinta la vista previa "papel térmico" dentro de un elemento de la app.
   * opciones = { puntos, cols }. El papel se dibuja al ancho real (puntos) y se
   * reduce con transform para caber en el elemento. Devuelve { escala, actualizar }.
   * @param {HTMLElement|null|undefined} elemento
   * @param {Lineas} lineas
   * @param {OpcionesHtml|null} [opciones]
   * @returns {{ escala: number, actualizar: () => void }|null} null si no hay elemento o no hay document (Node).
   *   actualizar() vuelve a calcular la escala: se llama una vez al pintar y, si hay ResizeObserver, cada vez que
   *   cambia el ancho del marco
   */
  function vistaPrevia(elemento, lineas, opciones) {
    if (!elemento || typeof document === "undefined") return null;
    var o = opcionesHtml(opciones),
      m = medidas(o.puntos, o.cols);
    var id = "lp-vp-" + ++_contador;
    elemento.innerHTML = "";
    var marco = document.createElement("div");
    marco.style.cssText = "position:relative;overflow:hidden;width:100%;";
    var estilo = document.createElement("style");
    estilo.textContent =
      css(id, m) +
      "#" +
      id +
      "{box-shadow:0 1px 4px rgba(0,0,0,.18);border:1px solid #E5E9EF;transform-origin:0 0;-webkit-transform-origin:0 0}";
    var papel = document.createElement("div");
    papel.id = id;
    papel.setAttribute("aria-label", LP.t("rec.1o"));
    papel.innerHTML = marcado(renglones(lineas, o.cols), m); // todo el texto va escapado con esc()
    marco.appendChild(estilo);
    marco.appendChild(papel);
    elemento.appendChild(marco);
    var res = { escala: 1, actualizar: actualizar };
    function actualizar() {
      // ancho útil = ancho del marco (100 % del contenido del elemento, sin su padding)
      var disp = marco.clientWidth || elemento.clientWidth || o.puntos;
      var esc_ = Math.min(1, disp / (o.puntos + 2));
      papel.style.transform = papel.style.webkitTransform = "scale(" + esc_ + ")";
      marco.style.height = Math.ceil(papel.offsetHeight * esc_) + "px";
      res.escala = esc_;
    }
    actualizar();
    if (typeof ResizeObserver !== "undefined") {
      try {
        new ResizeObserver(actualizar).observe(marco);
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
  function codificar(s) {
    return encodeURIComponent(txt(s)).replace(/[!'()*]/g, function (c) {
      return "%" + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }

  var CORTES = ["partial", "full", "tearbar", "nocut"];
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
    var corte = CORTES.indexOf(o.corte) >= 0 ? o.corte : "partial";
    var back = o.back || urlRegreso();
    return (
      "starpassprnt://v1/print/nopreview?html=" +
      codificar(htmlDoc) +
      "&size=" +
      size +
      "&cut=" +
      corte +
      "&popup=" +
      (o.popup === "disable" ? "disable" : "enable") +
      "&back=" +
      codificar(back)
    );
  }

  /**
   * URL actual sin los parámetros de resultado de PassPRNT (para volver a la app)
   * @returns {string} "" si no hay location (Node)
   */
  function urlRegreso() {
    try {
      if (typeof location !== "undefined") return limpiarUrl(location.href);
    } catch (e) {
      /* nada */
    }
    return "";
  }
  /**
   * @param {Texto} u
   * @returns {string} la URL sin passprnt_code ni passprnt_message
   */
  function limpiarUrl(u) {
    return txt(u)
      .replace(/([?&])passprnt_(code|message)=[^&#]*/g, "$1")
      .replace(/[?&]+(#|$)/, "$1")
      .replace(/([?&])&+/g, "$1");
  }

  /**
   * Separación entre copias en una sola tira (PassPRNT corta solo al final)
   * @returns {Array<Linea>}
   */
  function separadorCopias() {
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
   * }|null} [opciones]
   * @returns {ResultadoImpresion}
   */
  function imprimir(lineas, config, opciones) {
    config = config || {};
    opciones = opciones || {};
    var imp = config.impresion || {};
    /** @type {"passprnt"|"navegador"} */
    var metodo = imp.metodo === "navegador" ? "navegador" : "passprnt";
    var cols = columnas(config),
      pts = puntos(config),
      papel = papelDe(config);
    var copias = Math.max(1, Math.min(10, Math.floor(num(imp.copias, 1))));
    /** @type {ResultadoImpresion} */
    var res = {
      ok: false,
      metodo: metodo,
      copias: copias,
      altoPx: 0,
      aviso: null,
      error: null,
      sugerirNavegador: false,
    };
    var alto1 = altoPx(lineas, { puntos: pts, cols: cols });
    var altoSep = altoPx(separadorCopias(), { puntos: pts, cols: cols });

    if (metodo === "passprnt") {
      var max = AJUSTES.altoMaxPassPRNT;
      if (alto1 > max) {
        res.aviso = LP.t("rec.1p") + alto1 + " " + LP.t("rec.1q") + max + " " + LP.t("rec.1r");
        copias = 1;
      } else if (copias > 1 && alto1 * copias + altoSep * (copias - 1) > max) {
        var caben = Math.max(1, Math.floor((max + altoSep) / (alto1 + altoSep)));
        res.aviso = LP.t("rec.1s") + " " + LP.t("fx.nDe", { n: caben, total: copias }) + " " + LP.t("rec.1t");
        copias = caben;
      }
      /** @type {Array<LineaSuelta|null|undefined>} */
      var todas = [];
      for (var i = 0; i < copias; i++) {
        if (i > 0) todas = todas.concat(separadorCopias());
        todas = todas.concat(lineas || []);
      }
      res.copias = copias;
      res.altoPx = alto1 * copias + altoSep * (copias - 1);
      if (res.aviso && typeof console !== "undefined") console.warn("[LP.recibo] " + res.aviso);
      var url = urlPassPRNT(html(todas, { puntos: pts, cols: cols, paraImprimir: false }), {
        puntos: pts,
        back: opciones.back,
        corte: imp.corte || "partial",
      });
      res.url = url;
      if (typeof window === "undefined") {
        res.error = LP.t("rec.1u");
        return res;
      }
      // Si la app corre dentro de un iframe, se navega la ventana de arriba
      /** @type {Window} */
      var destino = window;
      try {
        if (window.top && window.top !== window && window.top.location.href) destino = window.top;
      } catch (e) {
        destino = window;
      }
      try {
        destino.location.href = url;
        res.ok = true;
      } catch (e2) {
        res.error = LP.t("rec.1v");
        res.sugerirNavegador = true;
        return res;
      }
      if (
        typeof opciones.alNoAbrio === "function" &&
        typeof document !== "undefined" &&
        typeof setTimeout !== "undefined"
      ) {
        var salio = false;
        var marcar = function () {
          salio = true;
        };
        try {
          window.addEventListener("pagehide", marcar);
          window.addEventListener("blur", marcar);
          document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "hidden") salio = true;
          });
        } catch (e3) {
          /* nada */
        }
        setTimeout(function () {
          try {
            window.removeEventListener("pagehide", marcar);
            window.removeEventListener("blur", marcar);
          } catch (e4) {
            /* nada */
          }
          if (!salio && document.visibilityState !== "hidden") {
            opciones.alNoAbrio({ mensaje: LP.t("rec.1w"), sugerirNavegador: true });
          }
        }, 2500);
      }
      return res;
    }

    // ---- Método navegador: iframe oculto + print() ----
    /** @type {Array<LineaSuelta|null|undefined>} */
    var conSaltos = [];
    for (var j = 0; j < copias; j++) {
      if (j > 0) conSaltos.push({ tipo: "salto" });
      conSaltos = conSaltos.concat(lineas || []);
    }
    res.altoPx = alto1 * copias;
    if (typeof document === "undefined") {
      res.error = LP.t("rec.1u");
      return res;
    }
    try {
      var doc = html(conSaltos, {
        puntos: pts,
        cols: cols,
        paraImprimir: true,
        papelMm: AJUSTES.papelMm[papel],
        sinScript: true,
      });
      var viejo = document.getElementById("lp-recibo-iframe");
      if (viejo && viejo.parentNode) viejo.parentNode.removeChild(viejo);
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
      ajustarAncho(d, { puntos: pts, cols: cols });
      var quitar = function () {
        if (fr.parentNode) fr.parentNode.removeChild(fr);
      };
      var lanzar = function () {
        try {
          w.focus();
          w.print();
        } catch (e5) {
          if (typeof console !== "undefined") console.error(LP.t("rec.1x"), e5);
        }
        try {
          w.addEventListener("afterprint", function () {
            setTimeout(quitar, 500);
          });
        } catch (e6) {
          /* nada */
        }
        setTimeout(quitar, 120000); // por si no llega afterprint
      };
      // Espera a que carguen las imágenes (firma) antes de imprimir
      /** @type {Array<HTMLImageElement>} */
      var imgs = Array.prototype.slice.call(d.images || []);
      var pendientes = imgs.filter(function (im) {
        return !im.complete;
      });
      if (!pendientes.length) setTimeout(lanzar, 50);
      else {
        var falta = pendientes.length,
          listo = false;
        var uno = function () {
          if (--falta <= 0 && !listo) {
            listo = true;
            setTimeout(lanzar, 50);
          }
        };
        pendientes.forEach(function (im) {
          im.onload = im.onerror = uno;
        });
        setTimeout(function () {
          if (!listo) {
            listo = true;
            lanzar();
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
  var PAPELES_SISTEMA = {
    58: { mm: 58, base: "3", puntos: 384, cols: 32 }, // 58 mm roll: 384 dots / 32 columns (common 2-inch printers)
    80: { mm: 80, base: "3" }, // 80 mm roll: the configured 3-inch layout (576 dots / 42 columns)
    carta: { mm: 120, base: "4", carta: true }, // US Letter: the configured 4-inch layout, 120 mm wide, centred
  };
  /**
   * @param {Texto} p
   * @returns {string} una clave de PAPELES_SISTEMA: la misma si existe; si no, "80"
   */
  function papelSistemaValido(p) {
    p = txt(p);
    return Object.prototype.hasOwnProperty.call(PAPELES_SISTEMA, p) ? p : "80";
  }

  /** Copy of config whose impresion.papel/columnas/puntos describe the system paper (so every lineasXxx() and the
   *  on-screen preview use the right number of columns). Never changes the saved configuration.
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} papelSis "58", "80" o "carta"; otro valor vale "80"
   * @returns {ConfigRecibo & { impresion: ConfigImpresion }} copia con impresion siempre presente (papel "3" o "4" y
   *   papelSistema ya validado)
   */
  function configSistema(config, papelSis) {
    var c = JSON.parse(JSON.stringify(config || {}));
    var imp = (c.impresion = c.impresion || {});
    var e = PAPELES_SISTEMA[papelSistemaValido(papelSis)];
    imp.papel = e.base;
    if (e.puntos) {
      imp.puntos = Object.assign({}, imp.puntos);
      imp.puntos[e.base] = e.puntos;
      imp.columnas = Object.assign({}, imp.columnas);
      imp.columnas[e.base] = e.cols;
    }
    imp.papelSistema = papelSistemaValido(papelSis);
    return c;
  }

  /**
   * { papel, mm, carta, puntos, cols } for a system paper and a configuration.
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} papelSis "58", "80" o "carta"; otro valor vale "80"
   * @returns {EspecSistema}
   */
  function especSistema(config, papelSis) {
    var p = papelSistemaValido(papelSis),
      e = PAPELES_SISTEMA[p],
      c = configSistema(config, p);
    return { papel: p, mm: e.mm, carta: !!e.carta, puntos: puntos(c), cols: columnas(c) };
  }

  /**
   * Markup + print stylesheet for system printing inside the app page.
   * opciones = { idCont, id, copias }   (copias: 1–10, separated by page breaks)
   * → { estilo, html, spec, copias, idCont, id }
   * The container stays invisible on screen (but laid out, so ajustarAncho can measure it); in print it is the only
   * thing shown, scaled with zoom so the receipt fills the paper width.
   * @param {Lineas} lineas
   * @param {ConfigRecibo|null|undefined} config
   * @param {Texto} papelSis "58", "80" o "carta"; otro valor vale "80"
   * @param {{ idCont?: string, id?: string, copias?: Numero }|null} [opciones]
   * @returns {{ estilo: string, html: string, spec: EspecSistema, copias: number, idCont: string, id: string }}
   */
  function paginaSistema(lineas, config, papelSis, opciones) {
    opciones = opciones || {};
    var e = especSistema(config, papelSis);
    var idCont = opciones.idCont || "lp-impresion-sistema",
      id = opciones.id || "lp-impresion-sistema-recibo";
    var copias = Math.max(1, Math.min(10, Math.floor(num(opciones.copias, 1))));
    /** @type {Array<LineaSuelta|null|undefined>} */
    var todas = [];
    for (var i = 0; i < copias; i++) {
      if (i > 0) todas.push({ tipo: "salto" });
      todas = todas.concat(lineas || []);
    }
    var m = medidas(e.puntos, e.cols),
      rens = renglones(todas, e.cols);
    var zoom = Math.round(((e.mm * 96) / 25.4 / m.puntos) * 10000) / 10000;
    var pagina;
    if (e.carta) pagina = "@page{size:letter;margin:12.7mm}";
    else {
      var altoMax = 0,
        /** @type {Array<Renglon>} */
        tramo = [];
      rens.concat([{ tipo: "salto" }]).forEach(function (r) {
        if (r.tipo === "salto") {
          altoMax = Math.max(altoMax, altoDe(tramo, m));
          tramo = [];
        } else tramo.push(r);
      });
      var altoMm = Math.ceil((altoMax * zoom * 25.4) / 96) + 2;
      pagina = "@page{size:" + e.mm + "mm auto;margin:0}@page{size:" + e.mm + "mm " + altoMm + "mm;margin:0}";
    }
    var c = "#" + idCont;
    var estilo =
      css(id, m) +
      "@media screen{" +
      c +
      "{position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none}}" +
      pagina +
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
      estilo: estilo,
      html:
        '<div id="' + id + '" data-papel="' + e.papel + '" data-cols="' + e.cols + '">' + marcado(rens, m) + "</div>",
      spec: e,
      copias: copias,
      idCont: idCont,
      id: id,
    };
  }

  // Mensajes en español para los códigos de regreso de PassPRNT
  var MENSAJES_PASSPRNT = LP.i18n.vivo(function () {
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
   * @param {string} [urlActual] por defecto, location.href
   * @returns {{ ok: boolean, codigo: number, mensaje: string, mensajeOriginal: string }|null} codigo es -1 si el de la
   *   URL no es un número
   */
  function resultadoPassPRNT(urlActual) {
    var u = urlActual;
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
    var codigo = parseInt(dec(mc[1]), 10);
    var original = mm ? dec(mm[1]) : "";
    if (isNaN(codigo)) codigo = -1;
    var mensaje =
      MENSAJES_PASSPRNT[codigo] || LP.t("rec.28") + " " + codigo + (original ? ": " + original : "") + LP.t("rec.29");
    return { ok: codigo === 0, codigo: codigo, mensaje: mensaje, mensajeOriginal: original };
  }

  /* ------------------------------------------------------------------
     Interfaz pública (SPEC §6) + ayudantes extra
     ------------------------------------------------------------------ */
  var api = {
    columnas: columnas,
    lineasVenta: lineasVenta,
    lineasPago: lineasPago,
    lineasRuta: lineasRuta,
    lineasCarga: lineasCarga,
    lineasPrueba: lineasPrueba,
    aTexto: aTexto,
    html: html,
    vistaPrevia: vistaPrevia,
    urlPassPRNT: urlPassPRNT,
    imprimir: imprimir,
    resultadoPassPRNT: resultadoPassPRNT,
    // system printing (js/12-impresion-sistema.js)
    PAPELES_SISTEMA: PAPELES_SISTEMA,
    papelSistemaValido: papelSistemaValido,
    configSistema: configSistema,
    especSistema: especSistema,
    paginaSistema: paginaSistema,
    ajustarAncho: ajustarAncho,
    // extras (no forman parte de la interfaz fija; útiles para la app/pruebas)
    puntos: puntos,
    altoPx: altoPx,
    limpiarUrl: limpiarUrl,
    dinero: dinero,
    fechaRecibo: fechaRecibo,
    TEXTOS: TEXTOS,
    AJUSTES: AJUSTES,
    _interno: { partir: partir, renglones: renglones, medidas: medidas, largo: largo },
  };
  LP.recibo = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : {});
