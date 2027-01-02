/* =====================================================================
   21-pos.js — Point of Sale
   Routes: #/pos               continues the draft in progress
           #/pos/nueva         new sale (?cliente=CL-1000)
           #/pos/editar/ID     edit a sale without payments or delivery
           #/pos/convertir/ID  convert a quote into a sale
           #/pos/duplicar/ID   new sale with the same lines
   The draft is saved in LP.datos.meta("borradorPOS") on every change:
   it survives reloading the page.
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

  var b = null; // draft in progress
  var root = null; // the screen's container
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
  // Saved right away (LP.datos already batches writes): that way a reload loses nothing.
  function saveDraft() {
    D.guardarMeta("borradorPOS", b);
  }
  function change() {
    saveDraft();
  }

  /** Without venta:cambiar_precio the customer's agreement or the list price applies: changing it or giving a discount isn't offered. */
  function canPrice() {
    return LP.permisos.puede("venta:cambiar_precio");
  }
  /**
   * Exception to the above: a presentation WITHOUT a list price and WITHOUT a special price for this customer can be sold by someone who can't change
   * prices, at the price they type (the server marks it "sin_lista": a price alert for whoever reviews sales).
   */
  function ownPrice(customerId, variantId) {
    return !canPrice() && D.withoutListPrice(customerId, variantId);
  }
  /** Review of a draft, without a screen: faltan = lines without a price (they block charging), propias = lines with a price set by the seller. */
  function reviewPrices(del) {
    var r = { faltan: [], propias: [] };
    del.lineas.forEach(function (l) {
      if (!l.precio || l.precio <= 0) r.faltan.push(l);
      if (ownPrice(del.clienteId, l.varianteId)) r.propias.push(l);
    });
    return r;
  }
  /** Notice for the ticket (before charging) with the descriptions of the lines at the seller's own price; "" if there are none. */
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
  /** Units (cases) of that presentation already in the ticket, not counting the `salvo` line. */
  function inTicket(variantId, except) {
    return b.lineas.reduce(function (s, l, i) {
      return s + (l.varianteId === variantId && i !== except ? l.cajas || 0 : 0);
    }, 0);
  }
  /**
   * "Block sale without stock" (Customize → Modules): true if asking for `cantidad` of that presentation puts the ticket above what's available.
   * Only counts presentations with inventory already loaded; without inventory tracking it never blocks.
   */
  function outOfStock(variantId, quantity, except) {
    if (!LP.pers.blocksWithoutStock() || b.tipo !== "venta" || !D.inventoryControl() || !D.inventoryLoaded(variantId))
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

  /** Saved sale → draft (to edit, convert or duplicate). */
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
            ? 0 // price from another sale: typed again, on purpose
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
          // There's an unfinished sale: ask before losing it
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
        } else if (action === "editar" && !D.canBeEdited(v)) {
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
    if (!mod("cotizaciones") && b.tipo === "cotizacion") b.tipo = "venta"; // Quotes module off: an old draft becomes a sale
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
    var next = Math.max(cfg.numeracion.proximoTicket, D.lastTicket() + 1);
    var notice = " " + LP.t("pos.asig");
    ui.encabezado(
      title,
      (sale ? (b.editandoId ? LP.t("pos.f") : LP.t("pos.g") + next + notice) : LP.t("pos.h")) +
        " · " +
        voc("vendedor", { mayus: true }) +
        ": " +
        (cfg.vendedorActual || "—"),
      dom("button", { type: "button", class: "btn btn-secundario", "data-a": "vaciar" }, IC.basura, LP.t("pos.i")),
      function (btn, a) {
        if (a === "vaciar") clear();
      }
    );

    /* Two panels: products on the left; customer, ticket lines and the total box on the right.
       On narrow screens only one of "productos" / "carrito" shows at a time (data-vista), with a bar to switch. */
    dom.fill(
      root,
      dom(
        "div",
        { class: "pos" + (moreOpen ? " pos-mas-abierto" : ""), id: "pos", "data-vista": mobileView },
        dom(
          "section",
          { class: "pos-izq", "aria-label": voc("producto", { plural: true, mayus: true }) },
          dom("div", { id: "pos-resultados", class: "pos-lista" })
        ),
        dom(
          "div",
          { class: "pos-derecha" },
          dom(
            "section",
            { class: "pos-cliente-caja", "aria-label": voc("cliente", { mayus: true }) },
            dom("p", { class: "a11y-solo-lector" }, voc("cliente", { mayus: true }), " " + LP.t("pos.33")),
            dom("div", { id: "pos-cliente" })
          ),
          dom(
            "section",
            { class: "pos-carrito", "aria-label": LP.t("pos.cart") },
            cartHeaderNode(sale),
            dom("div", { class: "lineas-ticket", id: "pos-lineas" })
          ),
          totalsNode(sale, pp, cfg)
        ),
        dom(
          "div",
          { class: "pos-barra-movil", id: "pos-barra-movil" },
          dom(
            "div",
            { class: "pbm-info" },
            dom("span", { id: "pbm-cuenta", class: "sub" }),
            dom("span", { class: "monto", id: "pbm-total" })
          ),
          dom("button", { type: "button", class: "btn btn-primario", "data-a": "ver-carrito" }, LP.t("pos.ver"))
        )
      )
    );
    var cartHeader = root.querySelector(".pos-carrito-cab");
    if (cartHeader && LP.guia && LP.guia.panelButton) {
      cartHeader.appendChild(LP.guia.panelButton("posTicket", LP.t("pos.cart")));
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
  function cartHeaderNode(sale) {
    return dom(
      "div",
      { class: "pos-carrito-cab" },
      dom(
        "button",
        { type: "button", class: "btn btn-chico solo-estrecho", "data-a": "ver-productos" },
        IC.atras,
        voc("producto", { plural: true, mayus: true })
      ),
      mod("cotizaciones")
        ? dom(
            "div",
            { class: "segmentado", role: "group", "aria-label": LP.t("pos.j") },
            dom("button", { type: "button", "data-tipo": "venta", class: sale ? "activo" : "" }, LP.t("sy.w")),
            dom(
              "button",
              { type: "button", "data-tipo": "cotizacion", class: !sale ? "activo" : "", disabled: b.editandoId },
              LP.t("imp.3")
            )
          )
        : null,
      dom("span", { class: "seccion-titulo crece derecha", id: "pos-cuenta" })
    );
  }

  /** Total box (always visible, bottom of the right panel): warnings, "more options", payment, total and the collect button. */
  function totalsNode(sale, pp, cfg) {
    return dom(
      "div",
      { class: "pos-total", id: "pos-totales" },
      dom(
        "div",
        { class: "pos-avisos" },
        dom("div", { id: "pos-aviso-zona" }),
        dom("div", { id: "t-minimo" }),
        dom("div", { id: "pos-aviso-pago" }),
        dom("div", { id: "pos-aviso-sinlista" })
      ),
      dom("div", { class: "pos-mas-panel", id: "pos-mas-panel", hidden: !moreOpen }, moreNode(sale, pp, cfg)),
      sale ? paymentNode() : null,
      dom(
        "div",
        { class: "pos-total-fijo" },
        dom(
          "div",
          { class: "t-total" },
          dom(
            "button",
            {
              type: "button",
              class: "btn btn-secundario pos-mas-btn",
              id: "pos-mas",
              "data-a": "mas-opciones",
              "aria-expanded": moreOpen ? "true" : "false",
              "aria-controls": "pos-mas-panel",
            },
            moreOpen ? IC.menos : IC.mas,
            " " + LP.t("pos.mas")
          ),
          dom(
            "div",
            { class: "t-monto-col" },
            dom("span", { class: "etq" }, LP.t("pos.34")),
            dom("span", { class: "monto", id: "t-total" }),
            dom("div", { class: "saldo-linea", id: "t-saldo" })
          )
        ),
        dom("button", { type: "button", class: "btn btn-primario btn-enorme", id: "pos-cobrar", "data-a": "cobrar" })
      )
    );
  }

  /** Behind "More options": breakdown and tax lines, other charges, discount, delivery and notes. */
  function moreNode(sale, pp, cfg) {
    return [
      dom(
        "div",
        { class: "totales" },
        dom(
          "div",
          { class: "t-fila" },
          dom("span", null, LP.t("com.17")),
          dom("span", { class: "monto", id: "t-sub" })
        ),
        dom(
          "div",
          { class: "t-fila" },
          dom("label", { for: "pos-otros" }, LP.t("pos.k")),
          dom(
            "div",
            { class: "entrada-dinero pos-ancho-dinero" },
            dom("input", {
              class: "entrada",
              id: "pos-otros",
              inputmode: "decimal",
              value: b.otrosCargos ? U.centsToText(b.otrosCargos) : "",
              placeholder: "0.00",
            })
          )
        ),
        !pp
          ? null
          : dom(
              "div",
              { class: "t-fila" },
              dom("label", { for: "pos-desc" }, LP.t("pos.l")),
              dom(
                "div",
                { class: "fila pos-descuento" },
                dom(
                  "div",
                  { class: "segmentado" },
                  dom(
                    "button",
                    { type: "button", "data-dm": "$", class: b.descuentoModo !== "%" ? "activo" : "" },
                    "$"
                  ),
                  dom("button", { type: "button", "data-dm": "%", class: b.descuentoModo === "%" ? "activo" : "" }, "%")
                ),
                dom("input", {
                  class: "entrada",
                  id: "pos-desc",
                  inputmode: "decimal",
                  value: b.descuentoValor
                    ? b.descuentoModo === "%"
                      ? b.descuentoValor
                      : U.centsToText(b.descuentoValor)
                    : "",
                  placeholder: "0",
                })
              )
            ),
        mod("impuestos")
          ? [
              dom(
                "div",
                { class: "t-fila" },
                dom(
                  "span",
                  null,
                  LP.t("pos.m"),
                  cfg.impuestos.ivaPct,
                  "%)",
                  cfg.impuestos.ivaActivo ? null : [" ", dom("span", { class: "terc" }, LP.t("pos.n"))]
                ),
                dom("span", { class: "monto", id: "t-iva" })
              ),
              dom(
                "div",
                { class: "t-fila" },
                dom(
                  "span",
                  null,
                  LP.marca.taxName(cfg),
                  cfg.impuestos.sodaActivo ? null : [" ", dom("span", { class: "terc" }, LP.t("pos.n"))]
                ),
                dom("span", { class: "monto", id: "t-soda" })
              ),
            ]
          : null,
        dom(
          "div",
          { class: "t-fila" },
          dom("span", null, LP.t("pos.o") + " ", voc("unidad", { plural: true })),
          dom("span", { class: "monto", id: "t-cajas" })
        )
      ),
      sale && mod("entregas")
        ? dom(
            "div",
            { class: "pos-grupo" },
            dom("p", { class: "seccion-titulo" }, LP.t("pos.p")),
            dom(
              "div",
              { class: "mini-campos" },
              dom(
                "div",
                { class: "campo" },
                dom("label", { for: "pos-fecha" }, LP.t("pos.q")),
                dom("input", { type: "date", id: "pos-fecha", value: b.entrega.fecha })
              ),
              mod("camiones")
                ? dom(
                    "div",
                    { class: "campo" },
                    dom("label", { for: "pos-camion" }, voc("vehiculo", { mayus: true })),
                    dom("select", { id: "pos-camion" })
                  )
                : null
            )
          )
        : null,
      dom(
        "div",
        { class: "pos-grupo" },
        dom(
          "div",
          { class: "campo" },
          dom("label", { for: "pos-notas" }, LP.t("pos.u")),
          dom("textarea", { id: "pos-notas", rows: "2", placeholder: LP.t("pos.notph", { x: voc("pedido") }) }, b.notas)
        )
      ),
    ];
  }

  /** Payment: a summary line (method and amount collected now) that opens the method buttons, amount received, reference and change. */
  function paymentNode() {
    return dom(
      "div",
      { class: "pos-pago" },
      dom(
        "button",
        {
          type: "button",
          class: "pos-pago-resumen",
          id: "pos-pago-toggle",
          "data-a": "pago-opciones",
          "aria-expanded": paymentOpen ? "true" : "false",
          "aria-controls": "pos-pago-detalle",
        },
        dom(
          "span",
          { class: "pp-texto" },
          dom("span", { class: "pp-metodo", id: "pp-metodo" }),
          dom("span", { class: "sub", id: "pp-ahora" })
        ),
        dom("span", { id: "pp-flecha" }, IC.desplegar)
      ),
      dom(
        "div",
        { class: "pos-pago-detalle", id: "pos-pago-detalle", hidden: !paymentOpen },
        dom(
          "div",
          { class: "metodos", id: "pos-metodos", role: "group", "aria-label": LP.t("pos.r") },
          METHODS.filter(function (m) {
            return m !== "Crédito" || mod("cobros");
          }).map(function (m) {
            return dom(
              "button",
              {
                type: "button",
                "data-m": m,
                class: b.pago.metodo === m ? "activo" : "",
                "aria-pressed": b.pago.metodo === m ? "true" : "false",
              },
              LP.t.val(m)
            );
          })
        ),
        dom(
          "div",
          { class: "mini-campos", id: "pos-pago-campos" },
          dom(
            "div",
            { class: "campo" },
            dom("label", { for: "pos-recibido", id: "pos-recibido-etq" }, LP.t("pos.s")),
            dom(
              "div",
              { class: "entrada-dinero" },
              dom("input", { id: "pos-recibido", inputmode: "decimal", placeholder: "0.00" })
            )
          ),
          dom(
            "div",
            { class: "campo", id: "pos-ref-campo" },
            dom("label", { for: "pos-ref" }, LP.t("pos.t")),
            dom("input", { id: "pos-ref", value: b.pago.referencia, placeholder: LP.t("pos.refph") })
          )
        ),
        dom("div", { id: "pos-cambio" })
      )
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
    var balance = D.saldoCliente(c.id);
    var el = root.querySelector("#pos-cliente");
    if (!el) return;
    dom.fill(
      el,
      dom(
        "button",
        { type: "button", class: "cliente-sel", "data-a": "cliente", id: "pos-btn-cliente" },
        IC.persona,
        dom(
          "div",
          { class: "crece" },
          dom("div", { class: "cs-nombre" }, LP.t.val(c.nombre)),
          dom("div", { class: "sub" }, [c.direccion, mod("zonas") && c.zona, c.id].filter(Boolean).join(" · ")),
          !mod("cobros")
            ? null
            : balance > 0
              ? dom("div", { class: "rojo negrita sub" }, LP.t("com.e") + " " + U.dinero(balance) + " " + LP.t("pos.w"))
              : null,
          c.formaPago === "Solo efectivo" ? dom("div", { class: "mt-s" }, ui.insignia(LP.t("pos.y"), "peligro")) : null
        ),
        dom("span", { class: "sub" }, LP.t("pos.z"))
      )
    );
  }

  function paintTrucks() {
    var s = root.querySelector("#pos-camion");
    if (!s) return;
    var cams = D.config().camiones || [];
    if (b.entrega.auto || b.entrega.camionId === null)
      b.entrega.camionId = D.suggestTruck(b.entrega.fecha, customer().zona);
    dom.fill(s, [
      dom("option", { value: "" }, LP.t("app.r")),
      cams.map(function (c) {
        var n = D.truckBoxes(c.id, b.entrega.fecha, b.editandoId);
        return dom(
          "option",
          { value: c.id, selected: c.id === b.entrega.camionId },
          c.nombre,
          " (",
          n,
          "/",
          c.capacidad,
          ")" + (b.entrega.auto && c.id === b.entrega.camionId ? " " + LP.t("pos.12") : "")
        );
      }),
    ]);
    var z = customer().zona,
      av = root.querySelector("#pos-aviso-zona");
    if (mod("zonas") && z && !D.zoneLeavesThatDay(z, b.entrega.fecha)) {
      var next = D.nextZoneDelivery(z, U.addDays(b.entrega.fecha, -1));
      dom.fill(
        av,
        dom(
          "div",
          { class: "aviso-caja aviso mt-s" },
          IC.alerta,
          dom(
            "span",
            { style: "flex:1" },
            LP.t("pos.13") + " ",
            z,
            " " + LP.t("pos.14") + " " + U.dayName(U.diaSemana(b.entrega.fecha)).toLowerCase() + LP.t("pos.15") + " ",
            U.longDate(next),
            "."
          ),
          dom(
            "button",
            { type: "button", class: "btn btn-chico", "data-a": "usar-fecha", "data-f": next },
            LP.t("pos.16")
          )
        )
      );
    } else dom.fill(av);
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
      dom.fill(el, b.lineas.map(lineNode));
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

  function lineNode(l, i) {
    var x = D.variante(l.varianteId);
    // if ounces/units were filled in the Catalog, the line takes them
    if (x && !l.oz && x.variante.oz) l.oz = x.variante.oz;
    if (x && !l.unidades && x.variante.unidades) l.unidades = x.variante.unidades;
    var brand = l.especial ? [dom("span", { class: "insignia info" }, LP.t("pos.1c"))] : [];
    var own = ownPrice(b.clienteId, l.varianteId);
    if (own) brand.push(brand.length ? " " : null, dom("span", { class: "insignia aviso" }, LP.t("psl.insignia")));
    var imp = D.config().impuestos;
    if (imp.sodaActivo && l.aplicaSodaTax && (!l.oz || !l.unidades)) {
      brand.push(
        brand.length ? " " : null,
        dom(
          "span",
          { class: "insignia aviso" },
          LP.t("pos.1e") +
            " " +
            (!l.oz && !l.unidades ? LP.t("pos.1f") : !l.oz ? "onzas" : LP.t("pos.1g")) +
            " " +
            LP.t("pos.1h")
        ),
        " ",
        ui.opens("#/catalogo/" + l.productoId)
          ? dom("a", { href: "#/catalogo/" + (l.productoId || ""), class: "sub" }, LP.t("pos.1i"))
          : null
      );
    }
    var fixed = !canPrice() && !own; // price read-only for this role
    return dom(
      "div",
      { class: "lt-fila" + (!l.precio ? " lt-sin-precio" : ""), "data-i": i },
      dom(
        "button",
        { type: "button", class: "lt-abrir", "data-a": "editar", "aria-haspopup": "dialog" },
        dom("span", { class: "lt-desc" }, l.descripcion),
        dom(
          "span",
          { class: "lt-det num" },
          dom("span", { class: "lt-cant" }, l.cajas),
          " × ",
          dom(
            "span",
            { class: "lt-precio" + (l.especial ? " especial" : ""), "data-precio-fijo": fixed ? "" : null },
            l.precio ? U.dinero(l.precio) : LP.t("pos.precio")
          )
        ),
        dom("span", { class: "lt-sub", "data-sub": i }, U.dinero(l.cajas * l.precio))
      ),
      dom(
        "button",
        {
          type: "button",
          class: "btn-icono peligro",
          "data-a": "quitar",
          "aria-label": LP.t("com.quitar", { x: l.descripcion }),
        },
        IC.basura
      ),
      brand.length || own
        ? dom(
            "div",
            { class: "lt-marcas" },
            brand,
            own ? dom("div", { class: "sub", "data-sin-lista": "" }, LP.t("psl.linea", { p: voc("producto") })) : null
          )
        : null
    );
  }

  function paintResults() {
    var el = root.querySelector("#pos-resultados");
    LP.lista.mount(el, {
      ctx: "pos",
      idQ: "pos-q",
      placeholder: LP.t("pos.1k") + " " + voc("producto") + LP.t("pos.1l"),
      clienteId: b.clienteId,
      vista: LP.pers.posView().vista,
      mostrar: {
        foto: LP.pers.posView().foto,
        existencias: LP.pers.posView().existencias,
        precio: LP.pers.posView().precio,
        sku: LP.pers.posView().sku,
      },
      // "New mode" (default): a tap opens the quantity chooser. "Traditional method": a tap adds one unit at once (Personalize → Views).
      alElegir: function (x) {
        if (LP.pers.modoToque() === "tradicional") addByTap(x);
        else
          LP.comun.variantSelector(x.producto, {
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
        else LP.comun.variantSelector(p, { clienteId: b.clienteId, alAgregar: addLine });
      },
      vacioNuevo: {
        icono: "caja",
        titulo: LP.t("vacio.pos.t"),
        texto: LP.t("vacio.pos.x"),
        accion: ui.opens("#/catalogo/nuevo") ? { texto: "+ " + voc.nuevo("producto"), href: "#/catalogo/nuevo" } : null,
      },
      nodosProducto: function (ps) {
        return dom(
          "div",
          { class: "resultados-productos" },
          ps.map(function (g) {
            var p = g.p,
              act = g.vars;
            var stock = act.reduce(function (s, v) {
              return s + (v.existencias || 0);
            }, 0);
            var loaded =
              mod("inventario") &&
              LP.pers.posView().existencias &&
              D.inventoryControl() &&
              act.some(function (v) {
                return D.inventoryLoaded(v.id);
              });
            return dom(
              "button",
              { type: "button", class: "tarjeta-producto", "data-p": p.id },
              dom("span", { class: "tp-nombre" }, p.nombre),
              dom(
                "span",
                { class: "tp-det" },
                p.categoria,
                " · " + U.plural(act.length, LP.t("lista.p"), LP.t("pl.presentaciones"))
              ),
              loaded
                ? dom(
                    "span",
                    { class: "tp-det" },
                    stock > 0
                      ? U.plural(stock, voc("unidad"), voc("unidad", { plural: true })) + " " + LP.t("pos.1o")
                      : LP.t("com.7")
                  )
                : null,
              dom("span", { class: "tp-precio" }, LP.comun.productPriceNode(p))
            );
          })
        );
      },
    });
  }

  /** Updates only the totals' texts (doesn't redraw the fields being typed in). */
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
    ui.rollTo(root.querySelector("#t-total"), U.dinero(t.total));
    put("#t-cajas", String(t.cajas));
    var min = root.querySelector("#t-minimo");
    dom.fill(
      min,
      sale && mod("pedidoMinimo") && t.cajas > 0 && t.cajas < cfg.pedidoMinimoCajas
        ? dom(
            "div",
            { class: "aviso-caja aviso" },
            IC.alerta,
            dom(
              "span",
              null,
              voc("pedido", { mayus: true }),
              " " + LP.t("ini.9") + " ",
              cfg.pedidoMinimoCajas,
              " ",
              voc("unidad", { plural: true }),
              " " + LP.t("pos.falt", { n: cfg.pedidoMinimoCajas - t.cajas })
            )
          )
        : null
    );
    var received = receivedAmount(t);
    var balanceEl = root.querySelector("#t-saldo");
    var button = root.querySelector("#pos-cobrar");
    if (!sale) {
      dom.fill(balanceEl, dom("span", { class: "sub" }, LP.t("pos.1q")));
      button.textContent = LP.t("pos.1r");
    } else {
      var remains = Math.max(0, t.total - received);
      dom.fill(
        balanceEl,
        remains > 0
          ? dom("span", { class: "rojo" }, LP.t("pos.1s") + " " + U.dinero(remains))
          : t.total > 0
            ? dom("span", { class: "verde" }, LP.t("pos.1t"))
            : null
      );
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
      // Amount field: if the person didn't touch it, it follows the total
      var inp = root.querySelector("#pos-recibido");
      if (inp && b.pago.recibido === null && document.activeElement !== inp)
        inp.value = b.pago.metodo === "Crédito" ? "" : U.centsToText(t.total);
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
        if (b.pago.metodo === "Crédito") dom.fill(cam, dom("div", { class: "aviso-caja info" }, LP.t("pos.1y")));
        else if (b.pago.metodo === "Efectivo" && received > t.total && t.total > 0)
          dom.fill(
            cam,
            dom(
              "div",
              { class: "aviso-caja ok", style: "font-size:1.25rem;font-weight:800" },
              LP.t("pos.1z") + " " + U.dinero(received - t.total)
            )
          );
        else if (received > t.total)
          dom.fill(cam, dom("div", { class: "aviso-caja aviso" }, LP.t("pos.20") + U.dinero(t.total) + ")."));
        else if (received < t.total && received > 0)
          dom.fill(
            cam,
            dom("div", { class: "aviso-caja aviso" }, LP.t("pos.21") + " " + U.dinero(t.total - received) + ".")
          );
        else dom.fill(cam);
      }
    }
    var c = customer(),
      av = root.querySelector("#pos-aviso-pago");
    dom.fill(
      av,
      sale && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || received < t.total)
        ? dom("div", { class: "aviso-caja peligro" }, IC.alerta, dom("span", null, LP.t("pos.22")))
        : null
    );
    var own = ownPriceNotice(reviewPrices(b).propias);
    dom.fill(
      root.querySelector("#pos-aviso-sinlista"),
      own
        ? dom(
            "div",
            { class: "aviso-caja aviso", role: "alert", "data-aviso-sin-lista": "" },
            IC.alerta,
            dom("span", null, own)
          )
        : null
    );
    put("#pbm-cuenta", U.plural(b.lineas.length, LP.t("pl.producto"), LP.t("pl.productos")));
    ui.rollTo(root.querySelector("#pbm-total"), U.dinero(t.total));
  }

  function receivedAmount(t) {
    if (b.tipo !== "venta" || b.pago.metodo === "Crédito") return 0;
    return b.pago.recibido === null ? t.total : b.pago.recibido;
  }

  /* ------------------------------------------------------------------
     Eventos
     ------------------------------------------------------------------ */
  /** Delegated listeners: once per container (pintar() is called many times). */
  function bindOnce() {
    if (root._enlazado) return;
    root._enlazado = true;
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
      else if (a === "cliente") LP.comun.chooseCustomer({ alElegir: putCustomer });
      else if (a === "vaciar") clear();
      else if (a === "cobrar") collect();
      else if (a === "ver-carrito" || a === "ver-productos") {
        if (a === "ver-carrito" && !b.lineas.length) emptyTicketNotice(); // the ticket side still opens: customer, date and notes live there
        changeView(a === "ver-carrito" ? "carrito" : "productos");
      } else if (a === "pago-opciones") {
        paymentOpen = !paymentOpen;
        btn.setAttribute("aria-expanded", paymentOpen ? "true" : "false");
        root.querySelector("#pos-pago-detalle").hidden = !paymentOpen;
      } else if (a === "mas-opciones") {
        moreOpen = !moreOpen;
        btn.setAttribute("aria-expanded", moreOpen ? "true" : "false");
        var ico = btn.querySelector("svg");
        if (ico) ico.replaceWith(moreOpen ? IC.menos : IC.mas);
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
          var n = U.toNumber(ev.target.value.replace("%", ""));
          b.descuentoValor = n > 0 ? Math.min(n, 100) : 0;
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
      ca = root.querySelector("#pos-camion"); // they may be missing (Deliveries or Trucks modules off)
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
    LP.nativo.vibrar("toque");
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
     Editor for a ticket line (dialog): quantity, price (only if the rules allow it), live total, remove
     ------------------------------------------------------------------ */
  function lineEditorNode(l, x, pe, editable, own) {
    var missing = !l.precio;
    return dom(
      "div",
      { class: "rejilla r2" },
      dom(
        "div",
        null,
        dom("p", { class: "seccion-titulo" }, voc("unidad", { plural: true, mayus: true })),
        dom(
          "div",
          { class: "cant-grande" },
          dom(
            "button",
            { type: "button", "data-c": "-1", "aria-label": LP.t("com.menos", { u: voc("unidad") }) },
            IC.menos
          ),
          dom("input", {
            type: "text",
            inputmode: "numeric",
            pattern: "[0-9]*",
            id: "le-cajas",
            value: l.cajas,
            "aria-label": voc("unidad", { plural: true, mayus: true }),
            "data-autofocus": editable && missing ? null : "",
          }),
          dom("button", { type: "button", "data-c": "1", "aria-label": LP.t("com.mas", { u: voc("unidad") }) }, IC.mas)
        ),
        dom(
          "div",
          { class: "teclado mt-s" },
          [1, 2, 3, 4, 5, 6, 7, 8, 9, "borrar", 0, "+10"].map(function (k) {
            return dom(
              "button",
              { type: "button", "data-k": k, "aria-label": k === "borrar" ? LP.t("com.borrarUltimo") : null },
              k === "borrar" ? IC.borrarUltimo : k
            );
          })
        )
      ),
      dom(
        "div",
        null,
        dom("p", { class: "seccion-titulo" }, LP.t("com.y") + " ", voc("unidad")),
        dom(
          "div",
          { class: "campo" },
          dom(
            "div",
            { class: "entrada-dinero" + (missing ? " resaltar-precio" : "") },
            dom("input", {
              type: "text",
              inputmode: "decimal",
              id: "le-precio",
              value: l.precio ? U.centsToText(l.precio) : "",
              placeholder: "0.00",
              "aria-label": LP.t("com.pxu", { u: voc("unidad") }),
              "data-autofocus": editable ? (missing ? "" : null) : null,
              readonly: !editable,
              "data-precio-fijo": editable ? null : "",
              title: editable ? null : LP.t("com.pfijo"),
            })
          ),
          missing && editable
            ? dom(
                "div",
                { class: "aviso-caja aviso mt-s", "data-aviso-sin-lista": own ? "" : null },
                IC.alerta,
                dom(
                  "span",
                  null,
                  own
                    ? LP.t("psl.linea", { p: voc("producto") })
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
                        LP.t("com.11")
                )
              )
            : null,
          !missing && own
            ? dom(
                "div",
                { class: "aviso-caja aviso mt-s", "data-aviso-sin-lista": "" },
                IC.alerta,
                dom("span", null, LP.t("psl.linea", { p: voc("producto") }))
              )
            : null,
          l.especial ? dom("div", { class: "aviso-caja info mt-s" }, LP.t("com.14") + " ", voc("cliente"), ".") : null
        ),
        LP.pers.modulo("inventario") && x
          ? dom(
              "div",
              { class: "mt" },
              dom("div", { class: "sub" }, LP.t("com.16") + " ", LP.comun.stockText(x.variante))
            )
          : null,
        dom(
          "div",
          { class: "mt" },
          dom("div", { class: "sub" }, LP.t("com.17")),
          dom("div", { id: "le-sub", class: "negrita azul num pos-sub-grande" })
        )
      )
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
      contenido: lineEditorNode(l, x, pe, editable, own),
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
          // the page behind the dialog is inert until 18-accessibility.js lifts it (a moment after the dialog goes), so retry briefly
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
        n = U.toInteger(boxesEl.value) || 0;
      subEl.textContent = pr === null ? "—" : U.dinero(pr * n);
    }
    function putBoxes(n) {
      boxesEl.value = Math.max(0, Math.min(99999, n));
      sub();
    }
    ui.al(m.el, "click", "[data-c]", function (btn) {
      firstTap = false;
      putBoxes((U.toInteger(boxesEl.value) || 0) + +btn.getAttribute("data-c"));
    });
    ui.al(m.el, "click", "[data-k]", function (btn) {
      var k = btn.getAttribute("data-k"),
        act = String(boxesEl.value || "");
      if (k === "borrar") putBoxes(U.toInteger(act.slice(0, -1)) || 0);
      else if (k === "+10") putBoxes((U.toInteger(act) || 0) + 10);
      else putBoxes(U.toInteger((firstTap ? "" : act) + k) || 0); // the first digit replaces the quantity that was there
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
      var n = U.toInteger(boxesEl.value);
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
    ui.foldAway(root.querySelector('#pos-lineas .lt-fila[data-i="' + i + '"]'), paintLines);
    ui.toast(LP.t("pos.24") + " " + l.descripcion, {
      deshacer: function () {
        var place = Math.min(i, b.lineas.length);
        b.lineas.splice(place, 0, l);
        change();
        if (root && root.isConnected) paintLines(place); // marked like a new line: that is where it came back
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
    // re-price lines that weren't changed by hand (the new customer's special price)
    b.lineas.forEach(function (l) {
      var pe = D.precioPara(c.id, l.varianteId);
      // someone who can't change prices only keeps a typed price if this customer has no special price for that presentation either
      if (l.manual && !l.especial && (canPrice() || !pe.especial)) return;
      if (pe.precio) {
        l.precio = pe.precio;
        l.especial = pe.especial;
      } else if (l.especial) {
        l.precio = 0;
        l.especial = false;
        l.manual = false;
      } // the special price belonged to the previous customer and this presentation has no list price: it's typed again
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
    if (!b.lineas.length) {
      emptyTicketNotice();
      changeView("productos"); // what is missing is there; it also takes the focus to the search box
      return;
    }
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
      var res;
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
      LP.nativo.vibrar("listo");
      ui.toast(
        res.venta.tipo === "cotizacion"
          ? LP.t("pos.2o") + " " + res.venta.cotizacion
          : LP.t("pos.2p") + res.venta.ticket + (res.venta.ticketProvisional ? " (provisional)" : ""),
        { done: true }
      );
      ui.ir("ventas/" + res.venta.id + "?recibo=1");
    });
  }

  LP.pos = {
    emptyDraft: emptyDraft,
    ownPrice: ownPrice,
    reviewPrices: reviewPrices,
    ownPriceNotice: ownPriceNotice,
  };
})();
