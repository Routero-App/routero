/* =====================================================================
   21-pos.js — Punto de Venta
   Rutas:  #/pos               sigue con el borrador en curso
           #/pos/nueva         venta nueva (?cliente=CL-1000)
           #/pos/editar/ID     editar una venta sin pagos ni entrega
           #/pos/convertir/ID  convertir una cotización en venta
           #/pos/duplicar/ID   nueva venta con las mismas líneas
   El borrador se guarda en LP.datos.meta("borradorPOS") a cada cambio:
   sobrevive a recargar la página.
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var METHODS = LP.i18n.vivo(function () {
    return ["Efectivo", "Cheque", "Zelle", "Tarjeta", "Crédito"];
  });

  var b = null; // borrador en curso
  var root = null; // contenedor de la pantalla
  var mobileView = "productos"; // narrow screens: which panel shows ("productos" or "carrito")
  var moreOpen = false; // the "More options" disclosure of the total box
  var paymentOpen = false; // the payment block shows its method buttons and fields
  var entering = false; // true until the first paint after opening the screen (the search field takes the focus then)

  /**
   * Payment a NEW ticket starts with: on credit (nothing collected now, the total goes to the customer's balance) when the Collections module is on,
   * except for customers marked "cash only", who start on cash. Quotes ignore payment; edited sales and stored drafts keep their own.
   */
  function initialMethod(customerId) {
    var c = D.cliente(customerId || "CL-0000");
    return mod("cobros") && !(c && c.formaPago === "Solo efectivo") ? "Crédito" : "Efectivo";
  }
  function emptyDraft(customerId) {
    var date = U.proximoDiaHabil(U.hoy());
    return {
      tipo: "venta",
      clienteId: customerId || "CL-0000",
      lineas: [],
      otrosCargos: 0,
      descuentoModo: "$",
      descuentoValor: 0,
      notas: "",
      entrega: { fecha: date, camionId: null, auto: true },
      pago: { metodo: initialMethod(customerId), recibido: null, referencia: "", auto: true },
      editandoId: null,
      deCotizacionId: null,
    };
  }
  // Se guarda en el acto (LP.datos ya agrupa las escrituras): así un recargar no pierde nada.
  function saveDraft() {
    D.guardarMeta("borradorPOS", b);
  }
  function change() {
    saveDraft();
  }

  /** Sin venta:cambiar_precio se aplica el acuerdo del cliente o la lista: no se ofrece cambiarlo ni dar descuento. */
  function canPrice() {
    return LP.permisos.puede("venta:cambiar_precio");
  }
  /**
   * Excepción a lo anterior: una presentación SIN precio de lista y SIN precio especial de este cliente la vende quien no puede cambiar
   * precios, con el precio que escribe (el servidor la marca "sin_lista": alerta de precio para quien revisa las ventas).
   */
  function ownPrice(customerId, variantId) {
    return !canPrice() && D.sinPrecioDeLista(customerId, variantId);
  }
  /** Revisión de un borrador, sin pantalla: faltan = líneas sin precio (bloquean cobrar), propias = líneas con precio fijado por quien vende. */
  function reviewPrices(del) {
    var r = { faltan: [], propias: [] };
    del.lineas.forEach(function (l) {
      if (!l.precio || l.precio <= 0) r.faltan.push(l);
      if (ownPrice(del.clienteId, l.varianteId)) r.propias.push(l);
    });
    return r;
  }
  /** Aviso para el ticket (antes de cobrar) con las descripciones de las líneas a precio propio; "" si no hay. */
  function ownPriceNotice(own) {
    return own.length
      ? LP.t("psl.caja", {
          x: own
            .map(function (l) {
              return l.descripcion;
            })
            .join(", "),
        })
      : "";
  }
  var voc = LP.voc,
    mod = function (m) {
      return LP.pers.modulo(m);
    };
  /** Unidades (cajas) de esa presentación que ya hay en el ticket, sin contar la línea `salvo`. */
  function inTicket(variantId, except) {
    return b.lineas.reduce(function (s, l, i) {
      return s + (l.varianteId === variantId && i !== except ? l.cajas || 0 : 0);
    }, 0);
  }
  /**
   * "Bloquear venta sin existencias" (Personalizar → Módulos): true si pedir `cantidad` de esa presentación deja el ticket por encima de lo que hay.
   * Solo cuenta presentaciones con inventario ya cargado; sin controlar inventario nunca bloquea.
   */
  function outOfStock(variantId, quantity, except) {
    if (
      !LP.pers.bloqueaSinExistencias() ||
      b.tipo !== "venta" ||
      !D.controlInventario() ||
      !D.inventarioCargado(variantId)
    )
      return false;
    var x = D.variante(variantId);
    return !!x && inTicket(variantId, except) + quantity > Math.max(0, x.variante.existencias || 0);
  }
  function outOfStockNotice(description) {
    ui.toast(
      LP.t("com.h") +
        " " +
        voc("unidad", { plural: true }) +
        " " +
        LP.t("pos.sufi") +
        " " +
        description +
        LP.t("pos.2"),
      { tipo: "aviso", titulo: LP.t("pos.3"), grupo: "pos-stock" }
    );
  }
  function customer() {
    return D.cliente(b.clienteId) || D.cliente("CL-0000");
  }
  function totals() {
    return D.calcularVenta(b);
  }

  /** Venta guardada → borrador (para editar, convertir o duplicar). */
  function draftFromSale(v, mode) {
    var n = emptyDraft(v.clienteId);
    n.lineas = v.lineas.map(function (l) {
      var x = D.variante(l.varianteId),
        pe = D.precioPara(v.clienteId, l.varianteId);
      return {
        productoId: l.productoId,
        varianteId: l.varianteId,
        descripcion: l.descripcion,
        cajas: l.cajas,
        precio:
          mode === "duplicar" && ownPrice(v.clienteId, l.varianteId)
            ? 0 // precio de otra venta: se escribe de nuevo, a propósito
            : mode === "duplicar" && x && (!x.variante.sinPrecio || pe.especial)
              ? pe.precio
              : l.precio,
        unidades: l.unidades,
        oz: l.oz,
        aplicaSodaTax: l.aplicaSodaTax,
        sku: l.sku || "",
        especial: mode === "duplicar" ? pe.especial : !!l.especial,
        manual: mode !== "duplicar" && !l.especial,
      };
    });
    n.otrosCargos = v.otrosCargos || 0;
    n.descuentoModo = v.descuentoModo || "$";
    n.descuentoValor = v.descuentoModo === "%" ? v.descuentoValor : v.descuento || 0;
    n.notas = mode === "duplicar" ? "" : v.notas || "";
    if (mode === "editar") {
      n.pago = { metodo: mod("cobros") ? "Crédito" : "Efectivo", recibido: null, referencia: "" }; // an editable sale has no payments: it is a credit sale, and keeps being one
      n.editandoId = v.id;
      if (v.entrega) n.entrega = { fecha: v.entrega.fecha, camionId: v.entrega.camionId, auto: false };
    }
    if (mode === "convertir") n.deCotizacionId = v.id;
    return n;
  }

  /* ------------------------------------------------------------------ */
  LP.pantallas.pos = {
    render: function (el, args, q) {
      LP.lista.reiniciar("pos");
      root = el;
      mobileView = "productos";
      moreOpen = false;
      paymentOpen = false;
      entering = true;
      var action = args[0];
      b = D.meta("borradorPOS") || null;
      if (b && !b.pago) b.pago = { metodo: "Efectivo", recibido: null, referencia: "" };
      if (action === "nueva") {
        if (b && b.lineas.length && !b.editandoId) {
          // Hay una venta sin terminar: se pregunta antes de perderla
          b = b || emptyDraft();
          paint();
          ui.confirmar(
            LP.t("pos.4") + " " + U.plural(b.lineas.length, LP.t("pl.producto"), LP.t("pl.productos")) + LP.t("pos.5"),
            { titulo: LP.t("pos.6"), textoSi: LP.t("pos.7"), textoNo: LP.t("pos.8") }
          ).then(function (newOne) {
            if (newOne) {
              b = emptyDraft(q.cliente);
              change();
            }
            history.replaceState(null, "", "#/pos");
            paint();
          });
          return;
        }
        b = emptyDraft(q.cliente);
        change();
        history.replaceState(null, "", "#/pos");
      } else if ((action === "editar" || action === "convertir" || action === "duplicar") && args[1]) {
        var v = D.venta(args[1]);
        if (!v) {
          ui.toast(LP.t("pos.9"), { tipo: "aviso" });
          b = b || emptyDraft();
        } else if (action === "editar" && !D.sePuedeEditar(v)) {
          ui.toast(LP.t("pos.a"), { tipo: "aviso", titulo: LP.t("pos.b") });
          b = b || emptyDraft();
        } else {
          b = draftFromSale(v, action);
          change();
        }
        history.replaceState(null, "", "#/pos");
      }
      if (!b) {
        b = emptyDraft();
        change();
      }
      paint();
    },
  };

  /* ------------------------------------------------------------------
     Dibujo
     ------------------------------------------------------------------ */
  function paint() {
    var cfg = D.config();
    if (!mod("cotizaciones") && b.tipo === "cotizacion") b.tipo = "venta"; // módulo Cotizaciones apagado: un borrador viejo pasa a venta
    if (!mod("cobros") && b.pago && b.pago.metodo === "Crédito") {
      b.pago.metodo = "Efectivo";
      b.pago.recibido = null;
    }
    var sale = b.tipo === "venta";
    var title = b.editandoId
      ? LP.t("pos.c") + (D.venta(b.editandoId) || {}).ticket
      : sale
        ? LP.t("ini.1")
        : LP.t("pos.d");
    var pp = canPrice();
    if (!pp) b.descuentoValor = 0;
    var next = Math.max(cfg.numeracion.proximoTicket, D.ultimoTicket() + 1);
    var notice = " " + LP.t("pos.asig");
    ui.encabezado(
      title,
      (sale ? (b.editandoId ? LP.t("pos.f") : LP.t("pos.g") + next + notice) : LP.t("pos.h")) +
        " · " +
        voc("vendedor", { mayus: true }) +
        ": " +
        (cfg.vendedorActual || "—"),
      '<button type="button" class="btn btn-secundario" data-a="vaciar">' + IC.basura + LP.t("pos.i") + "</button>",
      function (btn, a) {
        if (a === "vaciar") clear();
      }
    );

    /* Two panels: products on the left; customer, ticket lines and the total box on the right.
       On narrow screens only one of "productos" / "carrito" shows at a time (data-vista), with a bar to switch. */
    root.innerHTML =
      '<div class="pos' +
      (moreOpen ? " pos-mas-abierto" : "") +
      '" id="pos" data-vista="' +
      mobileView +
      '">' +
      '<section class="pos-izq" aria-label="' +
      esc(voc("producto", { plural: true, mayus: true })) +
      '"><div id="pos-resultados" class="pos-lista"></div></section>' +
      '<div class="pos-derecha">' +
      '<section class="pos-cliente-caja" aria-label="' +
      esc(voc("cliente", { mayus: true })) +
      '"><p class="a11y-solo-lector">' +
      esc(voc("cliente", { mayus: true })) +
      " " +
      LP.t("pos.33") +
      '</p><div id="pos-cliente"></div></section>' +
      '<section class="pos-carrito" aria-label="' +
      esc(LP.t("pos.cart")) +
      '">' +
      cartHeaderHtml(sale) +
      '<div class="lineas-ticket" id="pos-lineas"></div></section>' +
      totalsHtml(sale, pp, cfg) +
      "</div>" +
      '<div class="pos-barra-movil" id="pos-barra-movil"><div class="pbm-info"><span id="pbm-cuenta" class="sub"></span><span class="monto" id="pbm-total"></span></div>' +
      '<button type="button" class="btn btn-primario" data-a="ver-carrito">' +
      LP.t("pos.ver") +
      "</button></div></div>";
    var cartHeader = root.querySelector(".pos-carrito-cab");
    if (cartHeader && LP.guia && LP.guia.botonPanel) {
      cartHeader.appendChild(LP.guia.botonPanel("posTicket", LP.t("pos.cart")));
    }
    paintCustomer();
    paintTrucks();
    paintLines();
    paintResults();
    paymentHints();
    bind();
    if (entering) {
      entering = false;
      focusSearch();
    }
  }

  /** On devices with a mouse or keyboard the search field is ready to type; on touch screens it is left alone (no keyboard pops up). */
  function focusSearch() {
    var q = root.querySelector("#pos-q");
    if (q && window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      try {
        q.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  /** Ticket header: sale/quote switch, line count and (narrow screens) the way back to the products. */
  function cartHeaderHtml(sale) {
    return (
      '<div class="pos-carrito-cab"><button type="button" class="btn btn-chico solo-estrecho" data-a="ver-productos">' +
      IC.atras +
      esc(voc("producto", { plural: true, mayus: true })) +
      "</button>" +
      (mod("cotizaciones")
        ? '<div class="segmentado" role="group" aria-label="' +
          esc(LP.t("pos.j")) +
          '">' +
          '<button type="button" data-tipo="venta" class="' +
          (sale ? "activo" : "") +
          '">' +
          LP.t("sy.w") +
          "</button>" +
          '<button type="button" data-tipo="cotizacion" class="' +
          (!sale ? "activo" : "") +
          '"' +
          (b.editandoId ? " disabled" : "") +
          ">" +
          LP.t("imp.3") +
          "</button></div>"
        : "") +
      '<span class="seccion-titulo crece derecha" id="pos-cuenta"></span></div>'
    );
  }

  /** Total box (always visible, bottom of the right panel): warnings, "more options", payment, total and the collect button. */
  function totalsHtml(sale, pp, cfg) {
    return (
      '<div class="pos-total" id="pos-totales">' +
      '<div class="pos-avisos"><div id="pos-aviso-zona"></div><div id="t-minimo"></div><div id="pos-aviso-pago"></div><div id="pos-aviso-sinlista"></div></div>' +
      '<div class="pos-mas-panel" id="pos-mas-panel"' +
      (moreOpen ? "" : " hidden") +
      ">" +
      moreHtml(sale, pp, cfg) +
      "</div>" +
      (sale ? paymentHtml() : "") +
      '<div class="pos-total-fijo"><div class="t-total">' +
      '<button type="button" class="btn btn-secundario pos-mas-btn" id="pos-mas" data-a="mas-opciones" aria-expanded="' +
      (moreOpen ? "true" : "false") +
      '" aria-controls="pos-mas-panel">' +
      (moreOpen ? IC.menos : IC.mas) +
      " " +
      LP.t("pos.mas") +
      "</button>" +
      '<div class="t-monto-col"><span class="etq">' +
      LP.t("pos.34") +
      '</span><span class="monto" id="t-total"></span><div class="saldo-linea" id="t-saldo"></div></div></div>' +
      '<button type="button" class="btn btn-primario btn-enorme" id="pos-cobrar" data-a="cobrar"></button></div></div>'
    );
  }

  /** Behind "More options": breakdown and tax lines, other charges, discount, delivery and notes. */
  function moreHtml(sale, pp, cfg) {
    return (
      '<div class="totales"><div class="t-fila"><span>' +
      LP.t("com.17") +
      '</span><span class="monto" id="t-sub"></span></div>' +
      '<div class="t-fila"><label for="pos-otros">' +
      LP.t("pos.k") +
      '</label><div class="entrada-dinero pos-ancho-dinero"><input class="entrada" id="pos-otros" inputmode="decimal" value="' +
      (b.otrosCargos ? U.centavosATexto(b.otrosCargos) : "") +
      '" placeholder="0.00"></div></div>' +
      (!pp
        ? ""
        : '<div class="t-fila"><label for="pos-desc">' +
          LP.t("pos.l") +
          '</label><div class="fila pos-descuento"><div class="segmentado"><button type="button" data-dm="$" class="' +
          (b.descuentoModo !== "%" ? "activo" : "") +
          '">$</button><button type="button" data-dm="%" class="' +
          (b.descuentoModo === "%" ? "activo" : "") +
          '">%</button></div>' +
          '<input class="entrada" id="pos-desc" inputmode="decimal" value="' +
          (b.descuentoValor ? (b.descuentoModo === "%" ? b.descuentoValor : U.centavosATexto(b.descuentoValor)) : "") +
          '" placeholder="0"></div></div>') +
      (mod("impuestos")
        ? '<div class="t-fila"><span>' +
          LP.t("pos.m") +
          esc(cfg.impuestos.ivaPct) +
          "%)" +
          (cfg.impuestos.ivaActivo ? "" : ' <span class="terc">' + LP.t("pos.n") + "</span>") +
          '</span><span class="monto" id="t-iva"></span></div>' +
          '<div class="t-fila"><span>' +
          esc(LP.marca.nombreImpuesto(cfg)) +
          (cfg.impuestos.sodaActivo ? "" : ' <span class="terc">' + LP.t("pos.n") + "</span>") +
          '</span><span class="monto" id="t-soda"></span></div>'
        : "") +
      '<div class="t-fila"><span>' +
      LP.t("pos.o") +
      " " +
      esc(voc("unidad", { plural: true })) +
      '</span><span class="monto" id="t-cajas"></span></div></div>' +
      (sale && mod("entregas")
        ? '<div class="pos-grupo"><p class="seccion-titulo">' +
          LP.t("pos.p") +
          '</p><div class="mini-campos">' +
          '<div class="campo"><label for="pos-fecha">' +
          LP.t("pos.q") +
          '</label><input type="date" id="pos-fecha" value="' +
          esc(b.entrega.fecha) +
          '"></div>' +
          (mod("camiones")
            ? '<div class="campo"><label for="pos-camion">' +
              esc(voc("vehiculo", { mayus: true })) +
              '</label><select id="pos-camion"></select></div>'
            : "") +
          "</div></div>"
        : "") +
      '<div class="pos-grupo"><div class="campo"><label for="pos-notas">' +
      LP.t("pos.u") +
      '</label><textarea id="pos-notas" rows="2" placeholder="' +
      esc(LP.t("pos.notph", { x: voc("pedido") })) +
      '">' +
      esc(b.notas) +
      "</textarea></div></div>"
    );
  }

  /** Payment: a summary line (method and amount collected now) that opens the method buttons, amount received, reference and change. */
  function paymentHtml() {
    return (
      '<div class="pos-pago"><button type="button" class="pos-pago-resumen" id="pos-pago-toggle" data-a="pago-opciones" aria-expanded="' +
      (paymentOpen ? "true" : "false") +
      '" aria-controls="pos-pago-detalle">' +
      '<span class="pp-texto"><span class="pp-metodo" id="pp-metodo"></span><span class="sub" id="pp-ahora"></span></span><span id="pp-flecha">' +
      (paymentOpen ? IC.arriba : IC.abajo) +
      "</span></button>" +
      '<div class="pos-pago-detalle" id="pos-pago-detalle"' +
      (paymentOpen ? "" : " hidden") +
      ">" +
      '<div class="metodos" id="pos-metodos" role="group" aria-label="' +
      esc(LP.t("pos.r")) +
      '">' +
      METHODS.filter(function (m) {
        return m !== "Crédito" || mod("cobros");
      })
        .map(function (m) {
          return (
            '<button type="button" data-m="' +
            m +
            '" class="' +
            (b.pago.metodo === m ? "activo" : "") +
            '" aria-pressed="' +
            (b.pago.metodo === m ? "true" : "false") +
            '">' +
            esc(LP.t.val(m)) +
            "</button>"
          );
        })
        .join("") +
      "</div>" +
      '<div class="mini-campos" id="pos-pago-campos"><div class="campo"><label for="pos-recibido" id="pos-recibido-etq">' +
      LP.t("pos.s") +
      '</label><div class="entrada-dinero"><input id="pos-recibido" inputmode="decimal" placeholder="0.00"></div></div>' +
      '<div class="campo" id="pos-ref-campo"><label for="pos-ref">' +
      LP.t("pos.t") +
      '</label><input id="pos-ref" value="' +
      esc(b.pago.referencia) +
      '" placeholder="' +
      esc(LP.t("pos.refph")) +
      '"></div></div>' +
      '<div id="pos-cambio"></div></div></div>'
    );
  }

  /** "?" help next to the payment method and the amount collected now (built with DOM calls). */
  function paymentHints() {
    var methods = root.querySelector("#pos-metodos"),
      received = root.querySelector("#pos-recibido-etq");
    if (methods) {
      var label = document.createElement("span");
      label.className = "etiqueta";
      label.textContent = LP.t("pos.r");
      methods.before(label);
      ui.ayudaEn(label, "posMetodo");
    }
    if (received) ui.ayudaEn(received, "posAhora");
  }

  function paintCustomer() {
    var c = customer() || { id: "CL-0000", nombre: LP.t("pos.33"), direccion: "", zona: "", formaPago: "" };
    var balance = D.saldoCliente(c.id),
      credit = D.aFavorCliente(c.id);
    var el = root.querySelector("#pos-cliente");
    if (!el) return;
    el.innerHTML =
      '<button type="button" class="cliente-sel" data-a="cliente" id="pos-btn-cliente">' +
      IC.persona +
      '<div class="crece"><div class="cs-nombre">' +
      esc(LP.t.val(c.nombre)) +
      '</div><div class="sub">' +
      esc([c.direccion, c.zona, c.id].filter(Boolean).join(" · ")) +
      "</div>" +
      (!mod("cobros")
        ? ""
        : balance > 0
          ? '<div class="rojo negrita sub">' + LP.t("com.e") + " " + U.dinero(balance) + " " + LP.t("pos.w") + "</div>"
          : balance < 0
            ? '<div class="verde negrita sub">' + LP.t("pos.x") + " " + U.dinero(-balance) + "</div>"
            : "") +
      (c.formaPago === "Solo efectivo" ? '<div class="mt-s">' + ui.insignia(LP.t("pos.y"), "peligro") + "</div>" : "") +
      '</div><span class="sub">' +
      LP.t("pos.z") +
      "</span></button>" +
      (credit > 0 && b.tipo === "venta" && mod("cobros")
        ? '<label class="casilla aviso-caja info mt-s"><input type="checkbox" id="pos-afavor"' +
          (b.aplicarFavor !== false ? " checked" : "") +
          "> <span>" +
          LP.t("pos.10") +
          U.dinero(credit) +
          LP.t("pos.11") +
          "</span></label>"
        : "");
    var af = el.querySelector("#pos-afavor");
    if (af)
      af.onchange = function () {
        b.aplicarFavor = af.checked;
        change();
      };
  }

  function paintTrucks() {
    var s = root.querySelector("#pos-camion");
    if (!s) return;
    var cams = D.config().camiones || [];
    if (b.entrega.auto || b.entrega.camionId === null)
      b.entrega.camionId = D.sugerirCamion(b.entrega.fecha, customer().zona);
    s.innerHTML =
      '<option value="">' +
      LP.t("app.r") +
      "</option>" +
      cams
        .map(function (c) {
          var n = D.cajasCamion(c.id, b.entrega.fecha, b.editandoId);
          return (
            '<option value="' +
            esc(c.id) +
            '"' +
            (c.id === b.entrega.camionId ? " selected" : "") +
            ">" +
            esc(c.nombre) +
            " (" +
            n +
            "/" +
            c.capacidad +
            ")" +
            (b.entrega.auto && c.id === b.entrega.camionId ? " " + LP.t("pos.12") : "") +
            "</option>"
          );
        })
        .join("");
    var z = customer().zona,
      av = root.querySelector("#pos-aviso-zona");
    if (z && !D.zonaSaleEseDia(z, b.entrega.fecha)) {
      var next = D.proximoRepartoZona(z, U.sumarDias(b.entrega.fecha, -1));
      av.innerHTML =
        '<div class="aviso-caja aviso mt-s">' +
        IC.alerta +
        '<span style="flex:1">' +
        LP.t("pos.13") +
        " " +
        esc(z) +
        " " +
        LP.t("pos.14") +
        " " +
        esc(U.nombreDia(U.diaSemana(b.entrega.fecha)).toLowerCase()) +
        LP.t("pos.15") +
        " " +
        esc(U.fechaLarga(next)) +
        '.</span><button type="button" class="btn btn-chico" data-a="usar-fecha" data-f="' +
        next +
        '">' +
        LP.t("pos.16") +
        "</button></div>";
    } else av.innerHTML = "";
  }

  /** Ticket lines: each one shows quantity × price and the line total; tapping it opens the line editor. `nueva` = index to scroll into view. */
  function paintLines(newOne) {
    var el = root.querySelector("#pos-lineas");
    root.querySelector("#pos-cuenta").textContent =
      voc("producto", { plural: true, mayus: true }) + " " + LP.t("pos.17") + b.lineas.length + ")";
    if (!b.lineas.length) {
      el.replaceChildren(
        LP.comun.vacio({ icono: "recibo", titulo: LP.t("vacio.ticket.t"), texto: LP.t("vacio.ticket.x") })
      );
    } else {
      el.innerHTML = b.lineas.map(lineHtml).join("");
      if (newOne !== undefined) {
        var row = el.querySelector('.lt-fila[data-i="' + newOne + '"]');
        if (row) {
          row.classList.add("lt-nueva");
          if (row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
        }
      }
    }
    paintTotals();
  }

  function lineHtml(l, i) {
    var x = D.variante(l.varianteId);
    // si en el Catálogo se completaron onzas/unidades, la línea las toma
    if (x && !l.oz && x.variante.oz) l.oz = x.variante.oz;
    if (x && !l.unidades && x.variante.unidades) l.unidades = x.variante.unidades;
    var brand = l.especial ? '<span class="insignia info">' + LP.t("pos.1c") + "</span>" : "";
    var own = ownPrice(b.clienteId, l.varianteId);
    if (own) brand += (brand ? " " : "") + '<span class="insignia aviso">' + LP.t("psl.insignia") + "</span>";
    var imp = D.config().impuestos;
    if (imp.sodaActivo && l.aplicaSodaTax && (!l.oz || !l.unidades)) {
      brand +=
        (brand ? " " : "") +
        '<span class="insignia aviso">' +
        LP.t("pos.1e") +
        " " +
        (!l.oz && !l.unidades ? LP.t("pos.1f") : !l.oz ? "onzas" : LP.t("pos.1g")) +
        " " +
        LP.t("pos.1h") +
        '</span> <a href="#/catalogo/' +
        esc(l.productoId) +
        '" class="sub">' +
        LP.t("pos.1i") +
        "</a>";
    }
    var fixed = !canPrice() && !own; // price read-only for this role
    return (
      '<div class="lt-fila' +
      (!l.precio ? " lt-sin-precio" : "") +
      '" data-i="' +
      i +
      '">' +
      '<button type="button" class="lt-abrir" data-a="editar" aria-haspopup="dialog">' +
      '<span class="lt-desc">' +
      esc(l.descripcion) +
      "</span>" +
      '<span class="lt-det num"><span class="lt-cant">' +
      l.cajas +
      '</span> × <span class="lt-precio' +
      (l.especial ? " especial" : "") +
      '"' +
      (fixed ? " data-precio-fijo" : "") +
      ">" +
      (l.precio ? U.dinero(l.precio) : esc(LP.t("pos.precio"))) +
      "</span></span>" +
      '<span class="lt-sub" data-sub="' +
      i +
      '">' +
      U.dinero(l.cajas * l.precio) +
      "</span></button>" +
      '<button type="button" class="btn-icono peligro" data-a="quitar" aria-label="' +
      esc(LP.t("com.quitar", { x: l.descripcion })) +
      '">' +
      IC.basura +
      "</button>" +
      (brand || own
        ? '<div class="lt-marcas">' +
          brand +
          (own ? '<div class="sub" data-sin-lista>' + esc(LP.t("psl.linea", { p: voc("producto") })) + "</div>" : "") +
          "</div>"
        : "") +
      "</div>"
    );
  }

  function paintResults() {
    var el = root.querySelector("#pos-resultados");
    LP.lista.montar(el, {
      ctx: "pos",
      idQ: "pos-q",
      placeholder: LP.t("pos.1k") + " " + voc("producto") + LP.t("pos.1l"),
      clienteId: b.clienteId,
      vista: LP.pers.vistaPos().vista,
      mostrar: {
        foto: LP.pers.vistaPos().foto,
        existencias: LP.pers.vistaPos().existencias,
        precio: LP.pers.vistaPos().precio,
        sku: LP.pers.vistaPos().sku,
      },
      // "New mode" (default): a tap opens the quantity chooser. "Traditional method": a tap adds one unit at once (Personalize → Views).
      alElegir: function (x) {
        if (LP.pers.modoToque() === "tradicional") addByTap(x);
        else
          LP.comun.selectorVariante(x.producto, {
            variante: x.variante,
            clienteId: b.clienteId,
            alAgregar: addLine,
          });
      },
      alElegirProducto: function (p) {
        // grouped view: in traditional mode a product with one active presentation is added at once; otherwise the pack picker opens
        var activeOnes = p.variantes.filter(function (v) {
          return v.activo !== false;
        });
        if (LP.pers.modoToque() === "tradicional" && activeOnes.length === 1)
          addByTap({ producto: p, variante: activeOnes[0] });
        else LP.comun.selectorVariante(p, { clienteId: b.clienteId, alAgregar: addLine });
      },
      vacioNuevo: {
        icono: "caja",
        titulo: LP.t("vacio.pos.t"),
        texto: LP.t("vacio.pos.x"),
        accion: { texto: "+ " + voc.nuevo("producto"), href: "#/catalogo/nuevo" },
      },
      htmlProducto: function (ps) {
        return (
          '<div class="resultados-productos">' +
          ps
            .map(function (g) {
              var p = g.p,
                act = g.vars;
              var stock = act.reduce(function (s, v) {
                return s + (v.existencias || 0);
              }, 0);
              var loaded =
                mod("inventario") &&
                LP.pers.vistaPos().existencias &&
                D.controlInventario() &&
                act.some(function (v) {
                  return D.inventarioCargado(v.id);
                });
              return (
                '<button type="button" class="tarjeta-producto" data-p="' +
                esc(p.id) +
                '"><span class="tp-nombre">' +
                esc(p.nombre) +
                "</span>" +
                '<span class="tp-det">' +
                esc(p.categoria) +
                " · " +
                U.plural(act.length, LP.t("lista.p"), LP.t("pl.presentaciones")) +
                "</span>" +
                (loaded
                  ? '<span class="tp-det">' +
                    (stock > 0
                      ? U.plural(stock, voc("unidad"), voc("unidad", { plural: true })) + " " + LP.t("pos.1o")
                      : LP.t("com.7")) +
                    "</span>"
                  : "") +
                '<span class="tp-precio">' +
                LP.comun.precioProductoHtml(p) +
                "</span></button>"
              );
            })
            .join("") +
          "</div>"
        );
      },
    });
  }

  /** Actualiza solo los textos de totales (no redibuja los campos que se están escribiendo). */
  function paintTotals() {
    var t = totals(),
      cfg = D.config(),
      sale = b.tipo === "venta";
    function put(id, txt) {
      var e = root.querySelector(id);
      if (e) e.textContent = txt;
    }
    put("#t-sub", U.dinero(t.subtotal));
    put("#t-iva", U.dinero(t.iva));
    put("#t-soda", U.dinero(t.sodaTax));
    put("#t-total", U.dinero(t.total));
    put("#t-cajas", String(t.cajas));
    var min = root.querySelector("#t-minimo");
    min.innerHTML =
      sale && mod("pedidoMinimo") && t.cajas > 0 && t.cajas < cfg.pedidoMinimoCajas
        ? '<div class="aviso-caja aviso">' +
          IC.alerta +
          "<span>" +
          esc(voc("pedido", { mayus: true })) +
          " " +
          LP.t("ini.9") +
          " " +
          cfg.pedidoMinimoCajas +
          " " +
          esc(voc("unidad", { plural: true })) +
          " " +
          LP.t("pos.falt", { n: cfg.pedidoMinimoCajas - t.cajas }) +
          "</span></div>"
        : "";
    var received = receivedAmount(t);
    var balanceEl = root.querySelector("#t-saldo");
    var button = root.querySelector("#pos-cobrar");
    if (!sale) {
      balanceEl.innerHTML = '<span class="sub">' + LP.t("pos.1q") + "</span>";
      button.textContent = LP.t("pos.1r");
    } else {
      var remains = Math.max(0, t.total - received);
      balanceEl.innerHTML =
        remains > 0
          ? '<span class="rojo">' + LP.t("pos.1s") + " " + U.dinero(remains) + "</span>"
          : t.total > 0
            ? '<span class="verde">' + LP.t("pos.1t") + "</span>"
            : "";
      button.textContent =
        b.pago.metodo === "Crédito" || received <= 0
          ? LP.t("pos.1u") + " " + U.dinero(t.total)
          : received < t.total
            ? LP.t("fx.cobrar", { monto: U.dinero(received) }) + " " + LP.t("pos.1v")
            : LP.t("fx.cobrar", { monto: U.dinero(t.total) });
      // Collapsed payment block: always says the method and what is collected now (so a credit sale is never taken for cash, or the other way round)
      root.querySelector("#pp-metodo").textContent = LP.t("pos.pagoetq", { m: LP.t.val(b.pago.metodo) });
      root.querySelector("#pp-ahora").textContent =
        LP.t("pos.ahora", { x: U.dinero(Math.max(0, Math.min(received, t.total))) }) +
        (b.pago.metodo === "Efectivo" && received > t.total && t.total > 0
          ? " · " + LP.t("pos.1z") + " " + U.dinero(received - t.total)
          : "");
      // Campo de monto: si la persona no lo tocó, sigue al total
      var inp = root.querySelector("#pos-recibido");
      if (inp && b.pago.recibido === null && document.activeElement !== inp)
        inp.value = b.pago.metodo === "Crédito" ? "" : U.centavosATexto(t.total);
      var fields = root.querySelector("#pos-pago-campos");
      if (fields) fields.classList.toggle("oculto", b.pago.metodo === "Crédito");
      var label = root.querySelector("#pos-recibido-etq");
      if (label)
        label.textContent =
          b.pago.metodo === "Efectivo" ? LP.t("pos.s") : b.pago.metodo === "Cheque" ? LP.t("pos.1w") : LP.t("pos.1x");
      var ref = root.querySelector("#pos-ref-campo");
      if (ref) ref.classList.toggle("oculto", b.pago.metodo === "Efectivo");
      var cam = root.querySelector("#pos-cambio");
      if (cam) {
        if (b.pago.metodo === "Crédito") cam.innerHTML = '<div class="aviso-caja info">' + LP.t("pos.1y") + "</div>";
        else if (b.pago.metodo === "Efectivo" && received > t.total && t.total > 0)
          cam.innerHTML =
            '<div class="aviso-caja ok" style="font-size:1.25rem;font-weight:800">' +
            LP.t("pos.1z") +
            " " +
            U.dinero(received - t.total) +
            "</div>";
        else if (received > t.total)
          cam.innerHTML = '<div class="aviso-caja aviso">' + LP.t("pos.20") + U.dinero(t.total) + ").</div>";
        else if (received < t.total && received > 0)
          cam.innerHTML =
            '<div class="aviso-caja aviso">' + LP.t("pos.21") + " " + U.dinero(t.total - received) + ".</div>";
        else cam.innerHTML = "";
      }
    }
    var c = customer(),
      av = root.querySelector("#pos-aviso-pago");
    av.innerHTML =
      sale && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || received < t.total)
        ? '<div class="aviso-caja peligro">' + IC.alerta + "<span>" + LP.t("pos.22") + "</span></div>"
        : "";
    var own = ownPriceNotice(reviewPrices(b).propias);
    root.querySelector("#pos-aviso-sinlista").innerHTML = own
      ? '<div class="aviso-caja aviso" role="alert" data-aviso-sin-lista>' +
        IC.alerta +
        "<span>" +
        esc(own) +
        "</span></div>"
      : "";
    button.disabled = !b.lineas.length;
    button.style.pointerEvents = button.disabled ? "none" : ""; // a disabled button swallows taps: let them reach the save area (avisoTicketVacio)
    put("#pbm-cuenta", U.plural(b.lineas.length, LP.t("pl.producto"), LP.t("pl.productos")));
    put("#pbm-total", U.dinero(t.total));
  }

  function receivedAmount(t) {
    if (b.tipo !== "venta" || b.pago.metodo === "Crédito") return 0;
    return b.pago.recibido === null ? t.total : b.pago.recibido;
  }

  /* ------------------------------------------------------------------
     Eventos
     ------------------------------------------------------------------ */
  /** Oyentes delegados: una sola vez por contenedor (pintar() se llama muchas veces). */
  function bindOnce() {
    if (root._enlazado) return;
    root._enlazado = true;
    root.addEventListener("pointerdown", function (ev) {
      // the save button is disabled with an empty ticket: a tap on it explains why nothing happens
      var save = root.querySelector("#pos-cobrar"),
        r = save && save.getBoundingClientRect();
      if (
        r &&
        !b.lineas.length &&
        ev.clientX >= r.left &&
        ev.clientX <= r.right &&
        ev.clientY >= r.top &&
        ev.clientY <= r.bottom
      )
        emptyTicketNotice();
    });
    ui.al(root, "click", "[data-tipo]", function (btn) {
      if (btn.disabled) return;
      b.tipo = btn.getAttribute("data-tipo");
      change();
      paint();
    });
    ui.al(root, "click", "[data-dm]", function (btn) {
      b.descuentoModo = btn.getAttribute("data-dm");
      b.descuentoValor = 0;
      if (root.querySelector("#pos-desc")) root.querySelector("#pos-desc").value = "";
      root.querySelectorAll("[data-dm]").forEach(function (x) {
        x.classList.toggle("activo", x === btn);
      });
      change();
      paintTotals();
    });
    ui.al(root, "click", "[data-m]", function (btn) {
      b.pago.metodo = btn.getAttribute("data-m");
      b.pago.recibido = null;
      delete b.pago.auto;
      root.querySelectorAll("[data-m]").forEach(function (x) {
        x.classList.toggle("activo", x === btn);
        x.setAttribute("aria-pressed", x === btn ? "true" : "false");
      });
      change();
      paintTotals();
    });
    ui.al(root, "click", "[data-a]", function (btn, ev) {
      var a = btn.getAttribute("data-a");
      var row = btn.closest("[data-i]"),
        i = row ? +row.getAttribute("data-i") : -1;
      if (a === "editar") editLine(i);
      else if (a === "quitar") removeLine(i);
      else if (a === "cliente") LP.comun.elegirCliente({ alElegir: putCustomer });
      else if (a === "vaciar") clear();
      else if (a === "cobrar") collect();
      else if (a === "ver-carrito" || a === "ver-productos") {
        if (a === "ver-carrito" && !b.lineas.length) emptyTicketNotice(); // the ticket side still opens: customer, date and notes live there
        changeView(a === "ver-carrito" ? "carrito" : "productos");
      } else if (a === "pago-opciones") {
        paymentOpen = !paymentOpen;
        btn.setAttribute("aria-expanded", paymentOpen ? "true" : "false");
        btn.querySelector("#pp-flecha").innerHTML = paymentOpen ? IC.arriba : IC.abajo;
        root.querySelector("#pos-pago-detalle").hidden = !paymentOpen;
      } else if (a === "mas-opciones") {
        moreOpen = !moreOpen;
        btn.setAttribute("aria-expanded", moreOpen ? "true" : "false");
        var ico = btn.querySelector("svg");
        if (ico) ico.outerHTML = moreOpen ? IC.menos : IC.mas;
        root.querySelector("#pos-mas-panel").hidden = !moreOpen;
        root.querySelector("#pos").classList.toggle("pos-mas-abierto", moreOpen);
      } else if (a === "usar-fecha") {
        b.entrega.fecha = btn.getAttribute("data-f");
        var date = root.querySelector("#pos-fecha");
        if (date) date.value = b.entrega.fecha;
        change();
        paintTrucks();
      }
    });
  }

  function emptyTicketNotice() {
    ui.toast(LP.t("pos.sinProductos"), { tipo: "aviso", grupo: "pos-vacio" });
  }

  /** Narrow screens: switch between the product list and the ticket. */
  function changeView(v) {
    mobileView = v;
    root.querySelector("#pos").setAttribute("data-vista", v);
    window.scrollTo(0, 0);
    var target = root.querySelector(v === "carrito" ? ".lt-abrir, #pos-cobrar" : "#pos-q");
    if (target && target.focus) {
      try {
        target.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  function bind() {
    bindOnce();

    root.querySelector("#pos-otros").addEventListener("input", function (ev) {
      var c = U.aCentavos(ev.target.value);
      b.otrosCargos = c && c > 0 ? c : 0;
      change();
      paintTotals();
    });
    if (root.querySelector("#pos-desc"))
      root.querySelector("#pos-desc").addEventListener("input", function (ev) {
        if (b.descuentoModo === "%") {
          var n = parseFloat(ev.target.value);
          b.descuentoValor = isFinite(n) && n > 0 ? Math.min(n, 100) : 0;
        } else {
          var c = U.aCentavos(ev.target.value);
          b.descuentoValor = c && c > 0 ? c : 0;
        }
        change();
        paintTotals();
      });
    root.querySelector("#pos-notas").addEventListener("input", function (ev) {
      b.notas = ev.target.value;
      change();
    });
    var rec = root.querySelector("#pos-recibido");
    if (rec) {
      rec.addEventListener("input", function () {
        var c = U.aCentavos(rec.value);
        b.pago.recibido = c === null ? 0 : Math.max(0, c);
        change();
        paintTotals();
      });
      rec.addEventListener("focus", function () {
        try {
          rec.select();
        } catch (e) {
          /* nada */
        }
      });
      root.querySelector("#pos-ref").addEventListener("input", function (ev) {
        b.pago.referencia = ev.target.value;
        change();
      });
    }
    var fe = root.querySelector("#pos-fecha"),
      ca = root.querySelector("#pos-camion"); // pueden no estar (módulos Entregas o Camiones apagados)
    if (fe)
      fe.addEventListener("change", function (ev) {
        if (!ev.target.value) {
          ev.target.value = b.entrega.fecha;
          return;
        }
        b.entrega.fecha = ev.target.value;
        change();
        paintTrucks();
      });
    if (ca)
      ca.addEventListener("change", function (ev) {
        b.entrega.camionId = ev.target.value;
        b.entrega.auto = false;
        change();
        paintTrucks();
      });
  }

  /** Adds a presentation to the ticket. Returns { indice, nueva } (nueva = a new line was created) or null when the stock rule blocks it. */
  function addLine(x) {
    var p = x.producto,
      v = x.variante;
    if (outOfStock(v.id, x.cajas, -1)) {
      outOfStockNotice(D.descripcion(p, v));
      return null;
    }
    var existing = b.lineas.filter(function (l) {
        return l.varianteId === v.id && l.precio === x.precio;
      })[0],
      newOne = !existing;
    if (existing) existing.cajas += x.cajas;
    else
      b.lineas.push({
        productoId: p.id,
        varianteId: v.id,
        descripcion: D.descripcion(p, v),
        cajas: x.cajas,
        precio: x.precio,
        unidades: v.unidades || null,
        oz: v.oz || null,
        aplicaSodaTax: !!p.aplicaSodaTax,
        sku: v.sku || "",
        especial: !!x.especial,
        manual: !x.especial && x.precio !== x.precioLista,
      });
    var index = existing ? b.lineas.indexOf(existing) : b.lineas.length - 1;
    change();
    paintLines(index);
    ui.toast(LP.t("pos.23") + " " + x.cajas + " × " + D.descripcion(p, v), { grupo: "pos-agregado" });
    return { indice: index, nueva: newOne };
  }

  /** A tap on a presentation in the list: quantity 1 at the price this customer pays (or +1 on the line that already has it). */
  function addByTap(x) {
    var v = x.variante,
      pe = D.precioPara(b.clienteId, v.id),
      missing = !!v.sinPrecio && !pe.especial;
    var r = addLine({
      producto: x.producto,
      variante: v,
      cajas: 1,
      precio: missing ? 0 : pe.precio,
      especial: pe.especial,
      precioLista: v.precio,
    });
    if (r && missing) editLine(r.indice, { nuevo: r.nueva }); // no price yet: ask for it right away, as the old picker did
  }

  /* ------------------------------------------------------------------
     Editor de una línea del ticket (diálogo): cantidad, precio (solo si las reglas lo permiten), total en vivo, quitar
     ------------------------------------------------------------------ */
  function lineEditorHtml(l, x, pe, editable, own) {
    var missing = !l.precio;
    return (
      '<div class="rejilla r2"><div><p class="seccion-titulo">' +
      esc(voc("unidad", { plural: true, mayus: true })) +
      "</p>" +
      '<div class="cant-grande"><button type="button" data-c="-1" aria-label="' +
      esc(LP.t("com.menos", { u: voc("unidad") })) +
      '">' +
      IC.menos +
      "</button>" +
      '<input type="text" inputmode="numeric" pattern="[0-9]*" id="le-cajas" value="' +
      l.cajas +
      '" aria-label="' +
      esc(voc("unidad", { plural: true, mayus: true })) +
      '"' +
      (editable && missing ? "" : " data-autofocus") +
      ">" +
      '<button type="button" data-c="1" aria-label="' +
      esc(LP.t("com.mas", { u: voc("unidad") })) +
      '">' +
      IC.mas +
      "</button></div>" +
      '<div class="teclado mt-s">' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, "borrar", 0, "+10"]
        .map(function (k) {
          return (
            '<button type="button" data-k="' +
            k +
            '"' +
            (k === "borrar" ? ' class="teclado-texto"' : "") +
            ">" +
            (k === "borrar" ? esc(LP.t("com.borrar")) : k) +
            "</button>"
          );
        })
        .join("") +
      "</div></div>" +
      '<div><p class="seccion-titulo">' +
      LP.t("com.y") +
      " " +
      esc(voc("unidad")) +
      "</p>" +
      '<div class="campo"><div class="entrada-dinero' +
      (missing ? " resaltar-precio" : "") +
      '">' +
      '<input type="text" inputmode="decimal" id="le-precio" value="' +
      (l.precio ? U.centavosATexto(l.precio) : "") +
      '" placeholder="0.00" aria-label="' +
      esc(LP.t("com.pxu", { u: voc("unidad") })) +
      '"' +
      (editable
        ? missing
          ? " data-autofocus"
          : ""
        : ' readonly data-precio-fijo title="' + esc(LP.t("com.pfijo")) + '"') +
      "></div>" +
      (missing && editable
        ? '<div class="aviso-caja aviso mt-s"' +
          (own ? " data-aviso-sin-lista" : "") +
          ">" +
          IC.alerta +
          "<span>" +
          (own
            ? esc(LP.t("psl.linea", { p: voc("producto") }))
            : LP.t("com.s") +
              " " +
              voc("producto") +
              " " +
              LP.t("com.z") +
              " " +
              LP.t("com.10") +
              " " +
              voc("unidad") +
              " " +
              LP.t("com.11")) +
          "</span></div>"
        : "") +
      (!missing && own
        ? '<div class="aviso-caja aviso mt-s" data-aviso-sin-lista>' +
          IC.alerta +
          "<span>" +
          esc(LP.t("psl.linea", { p: voc("producto") })) +
          "</span></div>"
        : "") +
      (l.especial
        ? '<div class="aviso-caja info mt-s">' + LP.t("com.14") + " " + esc(voc("cliente")) + ".</div>"
        : "") +
      "</div>" +
      (LP.pers.modulo("inventario") && x
        ? '<div class="mt"><div class="sub">' +
          LP.t("com.16") +
          " " +
          LP.comun.textoExistencias(x.variante) +
          "</div></div>"
        : "") +
      '<div class="mt"><div class="sub">' +
      LP.t("com.17") +
      '</div><div id="le-sub" class="negrita azul num pos-sub-grande"></div></div></div></div>'
    );
  }

  /** op.nuevo: the line was just created by a tap that still needs its price; cancelling removes it again. */
  function editLine(i, op) {
    op = op || {};
    var l = b.lineas[i];
    if (!l) return;
    var x = D.variante(l.varianteId),
      pe = D.precioPara(b.clienteId, l.varianteId);
    var own = ownPrice(b.clienteId, l.varianteId),
      editable = canPrice() || own;
    var done = false,
      firstTap = true;
    var m = ui.modal({
      titulo: l.descripcion,
      tam: "grande",
      html: lineEditorHtml(l, x, pe, editable, own),
      botones: (op.nuevo
        ? []
        : [
            {
              texto: LP.t("pos.quitarl"),
              clase: "btn-peligro",
              accion: function () {
                done = true;
                removeLine(i);
              },
            },
          ]
      ).concat([
        { texto: LP.t("app.a") },
        {
          texto: LP.t("pos.guardarl"),
          clase: "btn-primario btn-grande",
          id: "le-guardar",
          accion: function () {
            return save();
          },
        },
      ]),
      alCerrar: function () {
        if (!done && op.nuevo) {
          b.lineas.splice(i, 1);
          change();
          paintLines();
        }
        var attempts = 0;
        (function restoreFocus() {
          // the page behind the dialog is inert until 18-accesibilidad.js lifts it (a moment after the dialog goes), so retry briefly
          var row = root && root.isConnected ? root.querySelector('.lt-fila[data-i="' + i + '"] .lt-abrir') : null;
          var back = row || (root && root.isConnected && root.querySelector("#pos-q"));
          if (!back || document.querySelector(".modal-capa:not(.cerrando)")) return;
          try {
            back.focus({ preventScroll: true });
          } catch (e) {
            /* nada */
          }
          if (document.activeElement !== back && ++attempts < 20) setTimeout(restoreFocus, 25);
        })();
      },
    });
    var boxesEl = m.el.querySelector("#le-cajas"),
      priceEl = m.el.querySelector("#le-precio"),
      subEl = m.el.querySelector("#le-sub");
    ui.ayudaEn(priceEl.closest(".campo").previousElementSibling, "posPrecio");
    [boxesEl, priceEl].forEach(function (c) {
      c.addEventListener("focus", function () {
        try {
          c.select();
        } catch (e) {
          /* nada */
        }
      });
    });
    function sub() {
      var pr = editable ? U.aCentavos(priceEl.value) : l.precio,
        n = U.aEntero(boxesEl.value) || 0;
      subEl.textContent = pr === null ? "—" : U.dinero(pr * n);
    }
    function putBoxes(n) {
      boxesEl.value = Math.max(0, Math.min(99999, n));
      sub();
    }
    ui.al(m.el, "click", "[data-c]", function (btn) {
      firstTap = false;
      putBoxes((U.aEntero(boxesEl.value) || 0) + +btn.getAttribute("data-c"));
    });
    ui.al(m.el, "click", "[data-k]", function (btn) {
      var k = btn.getAttribute("data-k"),
        act = String(boxesEl.value || "");
      if (k === "borrar") putBoxes(U.aEntero(act.slice(0, -1)) || 0);
      else if (k === "+10") putBoxes((U.aEntero(act) || 0) + 10);
      else putBoxes(U.aEntero((firstTap ? "" : act) + k) || 0); // the first digit replaces the quantity that was there
      firstTap = false;
    });
    m.el.addEventListener("input", function (ev) {
      if (ev.target === boxesEl) firstTap = false;
      sub();
    });
    m.el.addEventListener("keydown", function (ev) {
      // Enter confirms (Escape cancels: the dialog already does that)
      if (ev.key === "Enter" && ev.target.tagName === "INPUT") {
        ev.preventDefault();
        m.el.querySelector("#le-guardar").click();
      }
    });
    sub();

    function save() {
      var n = U.aEntero(boxesEl.value);
      LP.comun.limpiarErrores(m.el);
      if (!n || n < 1) {
        LP.comun.marcarError(
          boxesEl,
          LP.t("com.1c") + " " + voc("unidad", { plural: true }) + " " + LP.t("com.1d"),
          boxesEl.closest(".cant-grande").parentNode
        );
        return false;
      }
      var price = l.precio;
      if (editable) {
        price = U.aCentavos(priceEl.value);
        if (price === null || price <= 0) {
          LP.comun.marcarError(priceEl, LP.t("com.10") + " " + voc("unidad") + ".");
          return false;
        }
      }
      if (outOfStock(l.varianteId, n, i)) {
        outOfStockNotice(l.descripcion);
        return false;
      }
      l.cajas = n;
      if (price !== l.precio) {
        l.precio = price;
        l.manual = true;
        var pe2 = D.precioPara(b.clienteId, l.varianteId);
        l.especial = pe2.especial && pe2.precio === price;
      }
      done = true;
      change();
      paintLines(i);
    }
  }

  function removeLine(i) {
    var l = b.lineas.splice(i, 1)[0];
    change();
    paintLines();
    ui.toast(LP.t("pos.24") + " " + l.descripcion, {
      deshacer: function () {
        b.lineas.splice(Math.min(i, b.lineas.length), 0, l);
        change();
        if (root && root.isConnected) paintLines();
      },
    });
  }

  function putCustomer(c) {
    if (!c) return;
    b.clienteId = c.id;
    if (b.pago && b.pago.auto) {
      b.pago.metodo = initialMethod(c.id);
      b.pago.recibido = null;
    } // payment not chosen by hand: follows the customer
    // re-precio de las líneas que no se cambiaron a mano (precio especial del nuevo cliente)
    b.lineas.forEach(function (l) {
      var pe = D.precioPara(c.id, l.varianteId);
      // quien no puede cambiar precios solo conserva un precio escrito si este cliente tampoco tiene precio especial de esa presentación
      if (l.manual && !l.especial && (canPrice() || !pe.especial)) return;
      if (pe.precio) {
        l.precio = pe.precio;
        l.especial = pe.especial;
      } else if (l.especial) {
        l.precio = 0;
        l.especial = false;
        l.manual = false;
      } // el especial era del cliente anterior y esta presentación no tiene lista: se escribe de nuevo
    });
    if (b.entrega.auto) b.entrega.camionId = null;
    change();
    paint();
  }

  function clear() {
    if (!b.lineas.length && !b.editandoId) {
      b = emptyDraft();
      change();
      paint();
      return;
    }
    ui.confirmar(b.editandoId ? LP.t("pos.27") : LP.t("pos.28"), {
      titulo: LP.t("pos.29"),
      textoSi: LP.t("pos.2a"),
      peligro: true,
    }).then(function (yes) {
      if (yes) {
        b = emptyDraft();
        change();
        paint();
      }
    });
  }

  /* ------------------------------------------------------------------
     Cobrar / Guardar
     ------------------------------------------------------------------ */
  function collect() {
    if (!b.lineas.length) return;
    var unpriced = reviewPrices(b).faltan;
    if (unpriced.length) {
      ui.avisar(
        LP.t("pos.2b") +
          " " +
          unpriced
            .map(function (l) {
              return l.descripcion;
            })
            .join(", ") +
          LP.t("pos.2c"),
        LP.t("pos.2d")
      );
      return;
    }
    var withoutBoxes = b.lineas.filter(function (l) {
      return !l.cajas;
    });
    if (withoutBoxes.length) {
      ui.toast(LP.t("pos.2e") + " " + voc("unidad", { plural: true }) + LP.t("pos.2f"), {
        tipo: "aviso",
        titulo: LP.t("pos.2g"),
        grupo: "pos-val",
      });
      return;
    }
    var missingOnes = b.lineas.filter(function (l, i) {
      return outOfStock(l.varianteId, l.cajas, i);
    });
    if (missingOnes.length) {
      outOfStockNotice(
        missingOnes
          .map(function (l) {
            return l.descripcion;
          })
          .join(", ")
      );
      return;
    }
    var t = totals();
    if (t.total < 0) {
      ui.toast(LP.t("pos.2h"), { tipo: "aviso", titulo: LP.t("pos.l"), grupo: "pos-val" });
      return;
    }
    var c = customer();
    var received = receivedAmount(t);
    var step = Promise.resolve(true);
    if (b.tipo === "venta" && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || received < t.total)) {
      step = ui.confirmar("“" + c.nombre + LP.t("pos.2i"), {
        titulo: LP.t("pos.2j"),
        textoSi: LP.t("pos.2k"),
        peligro: true,
      });
    }
    step.then(function (ok) {
      if (!ok) return;
      var res,
        applyCreditBalance = b.aplicarFavor !== false;
      try {
        var copy = U.clonar(b);
        copy.lineas.forEach(function (l) {
          if (ownPrice(copy.clienteId, l.varianteId)) l.origenPrecio = "sin_lista";
          else delete l.origenPrecio;
        });
        res = D.registrarVenta(
          copy,
          b.tipo === "venta" ? { metodo: b.pago.metodo, recibido: received, referencia: b.pago.referencia } : null
        );
      } catch (e) {
        ui.toast(e.message, { tipo: "peligro", titulo: LP.t("pos.2l"), grupo: "pos-err" });
        return;
      }
      b = emptyDraft();
      D.guardarMeta("borradorPOS", b);
      res.avisos.forEach(function (a) {
        ui.toast(LP.t("pos.2m") + " " + a, { tipo: "aviso", ms: 6000 });
      });
      if (res.venta.tipo === "venta" && applyCreditBalance && D.aFavorCliente(res.venta.clienteId) > 0) {
        var applied = D.aplicarAFavor(res.venta.clienteId);
        if (applied) ui.toast(LP.t("pos.2n") + " " + U.dinero(applied));
      }
      ui.toast(
        res.venta.tipo === "cotizacion"
          ? LP.t("pos.2o") + " " + res.venta.cotizacion
          : LP.t("pos.2p") + res.venta.ticket + (res.venta.ticketProvisional ? " (provisional)" : "")
      );
      ui.ir("ventas/" + res.venta.id + "?recibo=1");
    });
  }

  LP.pos = {
    borradorVacio: emptyDraft,
    precioPropio: ownPrice,
    revisarPrecios: reviewPrices,
    avisoPrecioPropio: ownPriceNotice,
  };
})();
