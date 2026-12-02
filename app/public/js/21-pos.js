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
  var METODOS = LP.i18n.vivo(function () {
    return ["Efectivo", "Cheque", "Zelle", "Tarjeta", "Crédito"];
  });

  var b = null; // borrador en curso
  var raiz = null; // contenedor de la pantalla
  var vistaMovil = "productos"; // narrow screens: which panel shows ("productos" or "carrito")
  var masAbierto = false; // the "More options" disclosure of the total box
  var pagoAbierto = false; // the payment block shows its method buttons and fields
  var entrando = false; // true until the first paint after opening the screen (the search field takes the focus then)

  /**
   * Payment a NEW ticket starts with: on credit (nothing collected now, the total goes to the customer's balance) when the Collections module is on,
   * except for customers marked "cash only", who start on cash. Quotes ignore payment; edited sales and stored drafts keep their own.
   */
  function metodoInicial(clienteId) {
    var c = D.cliente(clienteId || "CL-0000");
    return mod("cobros") && !(c && c.formaPago === "Solo efectivo") ? "Crédito" : "Efectivo";
  }
  function borradorVacio(clienteId) {
    var fecha = U.proximoDiaHabil(U.hoy());
    return {
      tipo: "venta",
      clienteId: clienteId || "CL-0000",
      lineas: [],
      otrosCargos: 0,
      descuentoModo: "$",
      descuentoValor: 0,
      notas: "",
      entrega: { fecha: fecha, camionId: null, auto: true },
      pago: { metodo: metodoInicial(clienteId), recibido: null, referencia: "", auto: true },
      editandoId: null,
      deCotizacionId: null,
    };
  }
  // Se guarda en el acto (LP.datos ya agrupa las escrituras): así un recargar no pierde nada.
  function guardarBorrador() {
    D.guardarMeta("borradorPOS", b);
  }
  function cambio() {
    guardarBorrador();
  }

  /** Sin venta:cambiar_precio se aplica el acuerdo del cliente o la lista: no se ofrece cambiarlo ni dar descuento. */
  function puedePrecio() {
    return LP.permisos.puede("venta:cambiar_precio");
  }
  /**
   * Excepción a lo anterior: una presentación SIN precio de lista y SIN precio especial de este cliente la vende quien no puede cambiar
   * precios, con el precio que escribe (el servidor la marca "sin_lista": alerta de precio para quien revisa las ventas).
   */
  function precioPropio(clienteId, varianteId) {
    return !puedePrecio() && D.sinPrecioDeLista(clienteId, varianteId);
  }
  /** Revisión de un borrador, sin pantalla: faltan = líneas sin precio (bloquean cobrar), propias = líneas con precio fijado por quien vende. */
  function revisarPrecios(bor) {
    var r = { faltan: [], propias: [] };
    bor.lineas.forEach(function (l) {
      if (!l.precio || l.precio <= 0) r.faltan.push(l);
      if (precioPropio(bor.clienteId, l.varianteId)) r.propias.push(l);
    });
    return r;
  }
  /** Aviso para el ticket (antes de cobrar) con las descripciones de las líneas a precio propio; "" si no hay. */
  function avisoPrecioPropio(propias) {
    return propias.length
      ? LP.t("psl.caja", {
          x: propias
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
  function enTicket(varianteId, salvo) {
    return b.lineas.reduce(function (s, l, i) {
      return s + (l.varianteId === varianteId && i !== salvo ? l.cajas || 0 : 0);
    }, 0);
  }
  /**
   * "Bloquear venta sin existencias" (Personalizar → Módulos): true si pedir `cantidad` de esa presentación deja el ticket por encima de lo que hay.
   * Solo cuenta presentaciones con inventario ya cargado; sin controlar inventario nunca bloquea.
   */
  function sinExistencias(varianteId, cantidad, salvo) {
    if (
      !LP.pers.bloqueaSinExistencias() ||
      b.tipo !== "venta" ||
      !D.controlInventario() ||
      !D.inventarioCargado(varianteId)
    )
      return false;
    var x = D.variante(varianteId);
    return !!x && enTicket(varianteId, salvo) + cantidad > Math.max(0, x.variante.existencias || 0);
  }
  function avisoSinExistencias(descripcion) {
    ui.avisar(
      LP.t("com.h") +
        " " +
        voc("unidad", { plural: true }) +
        " " +
        LP.t("pos.sufi") +
        " " +
        descripcion +
        LP.t("pos.2"),
      LP.t("pos.3")
    );
  }
  function cliente() {
    return D.cliente(b.clienteId) || D.cliente("CL-0000");
  }
  function totales() {
    return D.calcularVenta(b);
  }

  /** Venta guardada → borrador (para editar, convertir o duplicar). */
  function borradorDesdeVenta(v, modo) {
    var n = borradorVacio(v.clienteId);
    n.lineas = v.lineas.map(function (l) {
      var x = D.variante(l.varianteId),
        pe = D.precioPara(v.clienteId, l.varianteId);
      return {
        productoId: l.productoId,
        varianteId: l.varianteId,
        descripcion: l.descripcion,
        cajas: l.cajas,
        precio:
          modo === "duplicar" && precioPropio(v.clienteId, l.varianteId)
            ? 0 // precio de otra venta: se escribe de nuevo, a propósito
            : modo === "duplicar" && x && (!x.variante.sinPrecio || pe.especial)
              ? pe.precio
              : l.precio,
        unidades: l.unidades,
        oz: l.oz,
        aplicaSodaTax: l.aplicaSodaTax,
        sku: l.sku || "",
        especial: modo === "duplicar" ? pe.especial : !!l.especial,
        manual: modo !== "duplicar" && !l.especial,
      };
    });
    n.otrosCargos = v.otrosCargos || 0;
    n.descuentoModo = v.descuentoModo || "$";
    n.descuentoValor = v.descuentoModo === "%" ? v.descuentoValor : v.descuento || 0;
    n.notas = modo === "duplicar" ? "" : v.notas || "";
    if (modo === "editar") {
      n.pago = { metodo: mod("cobros") ? "Crédito" : "Efectivo", recibido: null, referencia: "" }; // an editable sale has no payments: it is a credit sale, and keeps being one
      n.editandoId = v.id;
      if (v.pedidoHojaId) n.pedidoHojaId = v.pedidoHojaId;
      if (v.entrega) n.entrega = { fecha: v.entrega.fecha, camionId: v.entrega.camionId, auto: false };
    }
    if (modo === "convertir") n.deCotizacionId = v.id;
    return n;
  }

  /* ------------------------------------------------------------------ */
  LP.pantallas.pos = {
    render: function (el, args, q) {
      LP.lista.reiniciar("pos");
      raiz = el;
      vistaMovil = "productos";
      masAbierto = false;
      pagoAbierto = false;
      entrando = true;
      var accion = args[0];
      b = D.meta("borradorPOS") || null;
      if (b && !b.pago) b.pago = { metodo: "Efectivo", recibido: null, referencia: "" };
      if (accion === "nueva") {
        if (b && b.lineas.length && !b.editandoId) {
          // Hay una venta sin terminar: se pregunta antes de perderla
          b = b || borradorVacio();
          pintar();
          ui.confirmar(
            LP.t("pos.4") + " " + U.plural(b.lineas.length, LP.t("pl.producto"), LP.t("pl.productos")) + LP.t("pos.5"),
            { titulo: LP.t("pos.6"), textoSi: LP.t("pos.7"), textoNo: LP.t("pos.8") }
          ).then(function (nueva) {
            if (nueva) {
              b = borradorVacio(q.cliente);
              cambio();
            }
            history.replaceState(null, "", "#/pos");
            pintar();
          });
          return;
        }
        b = borradorVacio(q.cliente);
        cambio();
        history.replaceState(null, "", "#/pos");
      } else if ((accion === "editar" || accion === "convertir" || accion === "duplicar") && args[1]) {
        var v = D.venta(args[1]);
        if (!v) {
          ui.toast(LP.t("pos.9"), { tipo: "aviso" });
          b = b || borradorVacio();
        } else if (accion === "editar" && !D.sePuedeEditar(v)) {
          ui.avisar(LP.t("pos.a"), LP.t("pos.b"));
          b = b || borradorVacio();
        } else {
          b = borradorDesdeVenta(v, accion);
          cambio();
        }
        history.replaceState(null, "", "#/pos");
      }
      if (!b) {
        b = borradorVacio();
        cambio();
      }
      pintar();
    },
  };

  /* ------------------------------------------------------------------
     Dibujo
     ------------------------------------------------------------------ */
  function pintar() {
    var cfg = D.config();
    if (!mod("cotizaciones") && b.tipo === "cotizacion") b.tipo = "venta"; // módulo Cotizaciones apagado: un borrador viejo pasa a venta
    if (!mod("cobros") && b.pago && b.pago.metodo === "Crédito") {
      b.pago.metodo = "Efectivo";
      b.pago.recibido = null;
    }
    var vta = b.tipo === "venta";
    var titulo = b.editandoId
      ? LP.t("pos.c") + (D.venta(b.editandoId) || {}).ticket
      : vta
        ? LP.t("ini.1")
        : LP.t("pos.d");
    var pp = puedePrecio();
    if (!pp) b.descuentoValor = 0;
    var reservado = D.verProximo ? D.verProximo("ticket") : null;
    var proximo = reservado || Math.max(cfg.numeracion.proximoTicket, D.ultimoTicket() + 1);
    var aviso = D.usaRangos && D.usaRangos() && !reservado ? " " + LP.t("pos.e") : " " + LP.t("pos.asig");
    ui.encabezado(
      titulo,
      (vta ? (b.editandoId ? LP.t("pos.f") : LP.t("pos.g") + proximo + aviso) : LP.t("pos.h")) +
        " · " +
        voc("vendedor", { mayus: true }) +
        ": " +
        (cfg.vendedorActual || "—"),
      '<button type="button" class="btn btn-secundario" data-a="vaciar">' + IC.basura + LP.t("pos.i") + "</button>",
      function (btn, a) {
        if (a === "vaciar") vaciar();
      }
    );

    /* Two panels: products on the left; customer, ticket lines and the total box on the right.
       On narrow screens only one of "productos" / "carrito" shows at a time (data-vista), with a bar to switch. */
    raiz.innerHTML =
      '<div class="pos' +
      (masAbierto ? " pos-mas-abierto" : "") +
      '" id="pos" data-vista="' +
      vistaMovil +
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
      cabeceraCarritoHtml(vta) +
      '<div class="lineas-ticket" id="pos-lineas"></div></section>' +
      totalesHtml(vta, pp, cfg) +
      "</div>" +
      '<div class="pos-barra-movil" id="pos-barra-movil"><div class="pbm-info"><span id="pbm-cuenta" class="sub"></span><span class="monto" id="pbm-total"></span></div>' +
      '<button type="button" class="btn btn-primario" data-a="ver-carrito">' +
      LP.t("pos.ver") +
      "</button></div></div>";
    pintarCliente();
    pintarCamiones();
    pintarLineas();
    pintarResultados();
    enlazar();
    if (entrando) {
      entrando = false;
      enfocarBusqueda();
    }
  }

  /** On devices with a mouse or keyboard the search field is ready to type; on touch screens it is left alone (no keyboard pops up). */
  function enfocarBusqueda() {
    var q = raiz.querySelector("#pos-q");
    if (q && window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      try {
        q.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  /** Ticket header: sale/quote switch, line count and (narrow screens) the way back to the products. */
  function cabeceraCarritoHtml(vta) {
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
          (vta ? "activo" : "") +
          '">' +
          LP.t("sy.w") +
          "</button>" +
          '<button type="button" data-tipo="cotizacion" class="' +
          (!vta ? "activo" : "") +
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
  function totalesHtml(vta, pp, cfg) {
    return (
      '<div class="pos-total" id="pos-totales">' +
      '<div class="pos-avisos"><div id="pos-aviso-zona"></div><div id="t-minimo"></div><div id="pos-aviso-pago"></div><div id="pos-aviso-sinlista"></div></div>' +
      '<div class="pos-mas-panel" id="pos-mas-panel"' +
      (masAbierto ? "" : " hidden") +
      ">" +
      masHtml(vta, pp, cfg) +
      "</div>" +
      (vta ? pagoHtml() : "") +
      '<div class="pos-total-fijo"><div class="t-total">' +
      '<button type="button" class="btn btn-secundario pos-mas-btn" id="pos-mas" data-a="mas-opciones" aria-expanded="' +
      (masAbierto ? "true" : "false") +
      '" aria-controls="pos-mas-panel">' +
      (masAbierto ? IC.menos : IC.mas) +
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
  function masHtml(vta, pp, cfg) {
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
      (vta && mod("entregas")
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
  function pagoHtml() {
    return (
      '<div class="pos-pago"><button type="button" class="pos-pago-resumen" id="pos-pago-toggle" data-a="pago-opciones" aria-expanded="' +
      (pagoAbierto ? "true" : "false") +
      '" aria-controls="pos-pago-detalle">' +
      '<span class="pp-texto"><span class="pp-metodo" id="pp-metodo"></span><span class="sub" id="pp-ahora"></span></span><span id="pp-flecha">' +
      (pagoAbierto ? IC.arriba : IC.abajo) +
      "</span></button>" +
      '<div class="pos-pago-detalle" id="pos-pago-detalle"' +
      (pagoAbierto ? "" : " hidden") +
      ">" +
      '<div class="metodos" id="pos-metodos" role="group" aria-label="' +
      esc(LP.t("pos.r")) +
      '">' +
      METODOS.filter(function (m) {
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

  function pintarCliente() {
    var c = cliente() || { id: "CL-0000", nombre: LP.t("pos.33"), direccion: "", zona: "", formaPago: "" };
    var saldo = D.saldoCliente(c.id),
      favor = D.aFavorCliente(c.id);
    var el = raiz.querySelector("#pos-cliente");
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
        : saldo > 0
          ? '<div class="rojo negrita sub">' + LP.t("com.e") + " " + U.dinero(saldo) + " " + LP.t("pos.w") + "</div>"
          : saldo < 0
            ? '<div class="verde negrita sub">' + LP.t("pos.x") + " " + U.dinero(-saldo) + "</div>"
            : "") +
      (c.formaPago === "Solo efectivo" ? '<div class="mt-s">' + ui.insignia(LP.t("pos.y"), "peligro") + "</div>" : "") +
      '</div><span class="sub">' +
      LP.t("pos.z") +
      "</span></button>" +
      (favor > 0 && b.tipo === "venta" && mod("cobros")
        ? '<label class="casilla aviso-caja info mt-s"><input type="checkbox" id="pos-afavor"' +
          (b.aplicarFavor !== false ? " checked" : "") +
          "> <span>" +
          LP.t("pos.10") +
          U.dinero(favor) +
          LP.t("pos.11") +
          "</span></label>"
        : "");
    var af = el.querySelector("#pos-afavor");
    if (af)
      af.onchange = function () {
        b.aplicarFavor = af.checked;
        cambio();
      };
  }

  function pintarCamiones() {
    var s = raiz.querySelector("#pos-camion");
    if (!s) return;
    var cams = D.config().camiones || [];
    if (b.entrega.auto || b.entrega.camionId === null)
      b.entrega.camionId = D.sugerirCamion(b.entrega.fecha, cliente().zona);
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
    var z = cliente().zona,
      av = raiz.querySelector("#pos-aviso-zona");
    if (z && !D.zonaSaleEseDia(z, b.entrega.fecha)) {
      var prox = D.proximoRepartoZona(z, U.sumarDias(b.entrega.fecha, -1));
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
        esc(U.fechaLarga(prox)) +
        '.</span><button type="button" class="btn btn-chico" data-a="usar-fecha" data-f="' +
        prox +
        '">' +
        LP.t("pos.16") +
        "</button></div>";
    } else av.innerHTML = "";
  }

  /** Ticket lines: each one shows quantity × price and the line total; tapping it opens the line editor. `nueva` = index to scroll into view. */
  function pintarLineas(nueva) {
    var el = raiz.querySelector("#pos-lineas");
    raiz.querySelector("#pos-cuenta").textContent =
      voc("producto", { plural: true, mayus: true }) + " " + LP.t("pos.17") + b.lineas.length + ")";
    if (!b.lineas.length) {
      el.innerHTML = ui.vacio(
        LP.t("pos.18"),
        LP.t("pos.19") + " " + voc("producto", { art: "un" }) + " " + LP.t("pos.1a")
      );
    } else {
      el.innerHTML = b.lineas.map(lineaHtml).join("");
      if (nueva !== undefined) {
        var fila = el.querySelector('.lt-fila[data-i="' + nueva + '"]');
        if (fila) {
          fila.classList.add("lt-nueva");
          if (fila.scrollIntoView) fila.scrollIntoView({ block: "nearest" });
        }
      }
    }
    pintarTotales();
  }

  function lineaHtml(l, i) {
    var x = D.variante(l.varianteId);
    // si en el Catálogo se completaron onzas/unidades, la línea las toma
    if (x && !l.oz && x.variante.oz) l.oz = x.variante.oz;
    if (x && !l.unidades && x.variante.unidades) l.unidades = x.variante.unidades;
    var marca = l.especial
      ? '<span class="insignia info">' + LP.t("pos.1c") + "</span>"
      : x && x.variante.desde && !l.manual
        ? '<span class="insignia aviso">' + LP.t("pos.1d") + "</span>"
        : "";
    var propio = precioPropio(b.clienteId, l.varianteId);
    if (propio) marca += (marca ? " " : "") + '<span class="insignia aviso">' + LP.t("psl.insignia") + "</span>";
    var imp = D.config().impuestos;
    if (imp.sodaActivo && l.aplicaSodaTax && (!l.oz || !l.unidades)) {
      marca +=
        (marca ? " " : "") +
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
    var fijo = !puedePrecio() && !propio; // price read-only for this role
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
      (fijo ? " data-precio-fijo" : "") +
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
      (marca || propio
        ? '<div class="lt-marcas">' +
          marca +
          (propio
            ? '<div class="sub" data-sin-lista>' + esc(LP.t("psl.linea", { p: voc("producto") })) + "</div>"
            : "") +
          "</div>"
        : "") +
      "</div>"
    );
  }

  function pintarResultados() {
    var el = raiz.querySelector("#pos-resultados");
    LP.lista.montar(el, {
      ctx: "pos",
      idQ: "pos-q",
      placeholder: LP.t("pos.1k") + " " + voc("producto") + LP.t("pos.1l"),
      clienteId: b.clienteId,
      mostrarSinBuscar: false,
      vista: LP.pers.vistaPos().vista,
      mostrar: {
        foto: LP.pers.vistaPos().foto,
        existencias: LP.pers.vistaPos().existencias,
        precio: LP.pers.vistaPos().precio,
        sku: LP.pers.vistaPos().sku,
      },
      // "New mode" (default): a tap opens the quantity chooser. "Traditional method": a tap adds one unit at once (Personalize → Views).
      alElegir: function (x) {
        if (LP.pers.modoToque() === "tradicional") agregarPorToque(x);
        else
          LP.comun.selectorVariante(x.producto, {
            variante: x.variante,
            clienteId: b.clienteId,
            alAgregar: agregarLinea,
          });
      },
      alElegirProducto: function (p) {
        // grouped view: in traditional mode a product with one active presentation is added at once; otherwise the pack picker opens
        var activas = p.variantes.filter(function (v) {
          return v.activo !== false;
        });
        if (LP.pers.modoToque() === "tradicional" && activas.length === 1)
          agregarPorToque({ producto: p, variante: activas[0] });
        else LP.comun.selectorVariante(p, { clienteId: b.clienteId, alAgregar: agregarLinea });
      },
      vacioHtml: function (q) {
        return ui.vacio(
          q
            ? LP.t("com.h") + " " + voc("producto", { plural: true }) + " " + LP.t("pos.1m") + q + "”"
            : LP.t("com.h") + " " + voc("producto", { plural: true }),
          LP.t("com.j") + " " + voc("producto", { art: "el" }) + " " + LP.t("pos.1n"),
          '<a class="btn" href="#/catalogo/nuevo">+ ' + esc(voc.nuevo("producto")) + "</a>"
        );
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
              var cargado =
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
                (cargado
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
  function pintarTotales() {
    var t = totales(),
      cfg = D.config(),
      vta = b.tipo === "venta";
    function pon(id, txt) {
      var e = raiz.querySelector(id);
      if (e) e.textContent = txt;
    }
    pon("#t-sub", U.dinero(t.subtotal));
    pon("#t-iva", U.dinero(t.iva));
    pon("#t-soda", U.dinero(t.sodaTax));
    pon("#t-total", U.dinero(t.total));
    pon("#t-cajas", String(t.cajas));
    var min = raiz.querySelector("#t-minimo");
    min.innerHTML =
      vta && mod("pedidoMinimo") && t.cajas > 0 && t.cajas < cfg.pedidoMinimoCajas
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
    var recibido = montoRecibido(t);
    var saldoEl = raiz.querySelector("#t-saldo");
    var boton = raiz.querySelector("#pos-cobrar");
    if (!vta) {
      saldoEl.innerHTML = '<span class="sub">' + LP.t("pos.1q") + "</span>";
      boton.textContent = LP.t("pos.1r");
    } else {
      var queda = Math.max(0, t.total - recibido);
      saldoEl.innerHTML =
        queda > 0
          ? '<span class="rojo">' + LP.t("pos.1s") + " " + U.dinero(queda) + "</span>"
          : t.total > 0
            ? '<span class="verde">' + LP.t("pos.1t") + "</span>"
            : "";
      boton.textContent =
        b.pago.metodo === "Crédito" || recibido <= 0
          ? LP.t("pos.1u") + " " + U.dinero(t.total)
          : recibido < t.total
            ? LP.t("fx.cobrar", { monto: U.dinero(recibido) }) + " " + LP.t("pos.1v")
            : LP.t("fx.cobrar", { monto: U.dinero(t.total) });
      // Collapsed payment block: always says the method and what is collected now (so a credit sale is never taken for cash, or the other way round)
      raiz.querySelector("#pp-metodo").textContent = LP.t("pos.pagoetq", { m: LP.t.val(b.pago.metodo) });
      raiz.querySelector("#pp-ahora").textContent =
        LP.t("pos.ahora", { x: U.dinero(Math.max(0, Math.min(recibido, t.total))) }) +
        (b.pago.metodo === "Efectivo" && recibido > t.total && t.total > 0
          ? " · " + LP.t("pos.1z") + " " + U.dinero(recibido - t.total)
          : "");
      // Campo de monto: si la persona no lo tocó, sigue al total
      var inp = raiz.querySelector("#pos-recibido");
      if (inp && b.pago.recibido === null && document.activeElement !== inp)
        inp.value = b.pago.metodo === "Crédito" ? "" : U.centavosATexto(t.total);
      var campos = raiz.querySelector("#pos-pago-campos");
      if (campos) campos.classList.toggle("oculto", b.pago.metodo === "Crédito");
      var etq = raiz.querySelector("#pos-recibido-etq");
      if (etq)
        etq.textContent =
          b.pago.metodo === "Efectivo" ? LP.t("pos.s") : b.pago.metodo === "Cheque" ? LP.t("pos.1w") : LP.t("pos.1x");
      var ref = raiz.querySelector("#pos-ref-campo");
      if (ref) ref.classList.toggle("oculto", b.pago.metodo === "Efectivo");
      var cam = raiz.querySelector("#pos-cambio");
      if (cam) {
        if (b.pago.metodo === "Crédito") cam.innerHTML = '<div class="aviso-caja info">' + LP.t("pos.1y") + "</div>";
        else if (b.pago.metodo === "Efectivo" && recibido > t.total && t.total > 0)
          cam.innerHTML =
            '<div class="aviso-caja ok" style="font-size:1.25rem;font-weight:800">' +
            LP.t("pos.1z") +
            " " +
            U.dinero(recibido - t.total) +
            "</div>";
        else if (recibido > t.total)
          cam.innerHTML = '<div class="aviso-caja aviso">' + LP.t("pos.20") + U.dinero(t.total) + ").</div>";
        else if (recibido < t.total && recibido > 0)
          cam.innerHTML =
            '<div class="aviso-caja aviso">' + LP.t("pos.21") + " " + U.dinero(t.total - recibido) + ".</div>";
        else cam.innerHTML = "";
      }
    }
    var c = cliente(),
      av = raiz.querySelector("#pos-aviso-pago");
    av.innerHTML =
      vta && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || recibido < t.total)
        ? '<div class="aviso-caja peligro">' + IC.alerta + "<span>" + LP.t("pos.22") + "</span></div>"
        : "";
    var propias = avisoPrecioPropio(revisarPrecios(b).propias);
    raiz.querySelector("#pos-aviso-sinlista").innerHTML = propias
      ? '<div class="aviso-caja aviso" role="alert" data-aviso-sin-lista>' +
        IC.alerta +
        "<span>" +
        esc(propias) +
        "</span></div>"
      : "";
    boton.disabled = !b.lineas.length;
    pon("#pbm-cuenta", U.plural(b.lineas.length, LP.t("pl.producto"), LP.t("pl.productos")));
    pon("#pbm-total", U.dinero(t.total));
  }

  function montoRecibido(t) {
    if (b.tipo !== "venta" || b.pago.metodo === "Crédito") return 0;
    return b.pago.recibido === null ? t.total : b.pago.recibido;
  }

  /* ------------------------------------------------------------------
     Eventos
     ------------------------------------------------------------------ */
  /** Oyentes delegados: una sola vez por contenedor (pintar() se llama muchas veces). */
  function enlazarUnaVez() {
    if (raiz._enlazado) return;
    raiz._enlazado = true;
    ui.al(raiz, "click", "[data-tipo]", function (btn) {
      if (btn.disabled) return;
      b.tipo = btn.getAttribute("data-tipo");
      cambio();
      pintar();
    });
    ui.al(raiz, "click", "[data-dm]", function (btn) {
      b.descuentoModo = btn.getAttribute("data-dm");
      b.descuentoValor = 0;
      if (raiz.querySelector("#pos-desc")) raiz.querySelector("#pos-desc").value = "";
      raiz.querySelectorAll("[data-dm]").forEach(function (x) {
        x.classList.toggle("activo", x === btn);
      });
      cambio();
      pintarTotales();
    });
    ui.al(raiz, "click", "[data-m]", function (btn) {
      b.pago.metodo = btn.getAttribute("data-m");
      b.pago.recibido = null;
      delete b.pago.auto;
      raiz.querySelectorAll("[data-m]").forEach(function (x) {
        x.classList.toggle("activo", x === btn);
        x.setAttribute("aria-pressed", x === btn ? "true" : "false");
      });
      cambio();
      pintarTotales();
    });
    ui.al(raiz, "click", "[data-a]", function (btn, ev) {
      var a = btn.getAttribute("data-a");
      var fila = btn.closest("[data-i]"),
        i = fila ? +fila.getAttribute("data-i") : -1;
      if (a === "editar") editarLinea(i);
      else if (a === "quitar") quitarLinea(i);
      else if (a === "cliente") LP.comun.elegirCliente({ alElegir: ponerCliente });
      else if (a === "vaciar") vaciar();
      else if (a === "cobrar") cobrar();
      else if (a === "ver-carrito" || a === "ver-productos")
        cambiarVista(a === "ver-carrito" ? "carrito" : "productos");
      else if (a === "pago-opciones") {
        pagoAbierto = !pagoAbierto;
        btn.setAttribute("aria-expanded", pagoAbierto ? "true" : "false");
        btn.querySelector("#pp-flecha").innerHTML = pagoAbierto ? IC.arriba : IC.abajo;
        raiz.querySelector("#pos-pago-detalle").hidden = !pagoAbierto;
      } else if (a === "mas-opciones") {
        masAbierto = !masAbierto;
        btn.setAttribute("aria-expanded", masAbierto ? "true" : "false");
        var ico = btn.querySelector("svg");
        if (ico) ico.outerHTML = masAbierto ? IC.menos : IC.mas;
        raiz.querySelector("#pos-mas-panel").hidden = !masAbierto;
        raiz.querySelector("#pos").classList.toggle("pos-mas-abierto", masAbierto);
      } else if (a === "usar-fecha") {
        b.entrega.fecha = btn.getAttribute("data-f");
        var fch = raiz.querySelector("#pos-fecha");
        if (fch) fch.value = b.entrega.fecha;
        cambio();
        pintarCamiones();
      }
    });
  }

  /** Narrow screens: switch between the product list and the ticket. */
  function cambiarVista(v) {
    vistaMovil = v;
    raiz.querySelector("#pos").setAttribute("data-vista", v);
    window.scrollTo(0, 0);
    var destino = raiz.querySelector(v === "carrito" ? ".lt-abrir, #pos-cobrar" : "#pos-q");
    if (destino && destino.focus) {
      try {
        destino.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  function enlazar() {
    enlazarUnaVez();

    raiz.querySelector("#pos-otros").addEventListener("input", function (ev) {
      var c = U.aCentavos(ev.target.value);
      b.otrosCargos = c && c > 0 ? c : 0;
      cambio();
      pintarTotales();
    });
    if (raiz.querySelector("#pos-desc"))
      raiz.querySelector("#pos-desc").addEventListener("input", function (ev) {
        if (b.descuentoModo === "%") {
          var n = parseFloat(ev.target.value);
          b.descuentoValor = isFinite(n) && n > 0 ? Math.min(n, 100) : 0;
        } else {
          var c = U.aCentavos(ev.target.value);
          b.descuentoValor = c && c > 0 ? c : 0;
        }
        cambio();
        pintarTotales();
      });
    raiz.querySelector("#pos-notas").addEventListener("input", function (ev) {
      b.notas = ev.target.value;
      cambio();
    });
    var rec = raiz.querySelector("#pos-recibido");
    if (rec) {
      rec.addEventListener("input", function () {
        var c = U.aCentavos(rec.value);
        b.pago.recibido = c === null ? 0 : Math.max(0, c);
        cambio();
        pintarTotales();
      });
      rec.addEventListener("focus", function () {
        try {
          rec.select();
        } catch (e) {
          /* nada */
        }
      });
      raiz.querySelector("#pos-ref").addEventListener("input", function (ev) {
        b.pago.referencia = ev.target.value;
        cambio();
      });
    }
    var fe = raiz.querySelector("#pos-fecha"),
      ca = raiz.querySelector("#pos-camion"); // pueden no estar (módulos Entregas o Camiones apagados)
    if (fe)
      fe.addEventListener("change", function (ev) {
        if (!ev.target.value) {
          ev.target.value = b.entrega.fecha;
          return;
        }
        b.entrega.fecha = ev.target.value;
        cambio();
        pintarCamiones();
      });
    if (ca)
      ca.addEventListener("change", function (ev) {
        b.entrega.camionId = ev.target.value;
        b.entrega.auto = false;
        cambio();
        pintarCamiones();
      });
  }

  /** Adds a presentation to the ticket. Returns { indice, nueva } (nueva = a new line was created) or null when the stock rule blocks it. */
  function agregarLinea(x) {
    var p = x.producto,
      v = x.variante;
    if (sinExistencias(v.id, x.cajas, -1)) {
      avisoSinExistencias(D.descripcion(p, v));
      return null;
    }
    var existente = b.lineas.filter(function (l) {
        return l.varianteId === v.id && l.precio === x.precio;
      })[0],
      nueva = !existente;
    if (existente) existente.cajas += x.cajas;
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
    var indice = existente ? b.lineas.indexOf(existente) : b.lineas.length - 1;
    cambio();
    pintarLineas(indice);
    ui.toast(LP.t("pos.23") + " " + x.cajas + " × " + D.descripcion(p, v), { grupo: "pos-agregado" });
    return { indice: indice, nueva: nueva };
  }

  /** A tap on a presentation in the list: quantity 1 at the price this customer pays (or +1 on the line that already has it). */
  function agregarPorToque(x) {
    var v = x.variante,
      pe = D.precioPara(b.clienteId, v.id),
      falta = !!v.sinPrecio && !pe.especial;
    var r = agregarLinea({
      producto: x.producto,
      variante: v,
      cajas: 1,
      precio: falta ? 0 : pe.precio,
      especial: pe.especial,
      precioLista: v.precio,
    });
    if (r && falta) editarLinea(r.indice, { nuevo: r.nueva }); // no price yet: ask for it right away, as the old picker did
  }

  /* ------------------------------------------------------------------
     Editor de una línea del ticket (diálogo): cantidad, precio (solo si las reglas lo permiten), total en vivo, quitar
     ------------------------------------------------------------------ */
  function editorLineaHtml(l, x, pe, editable, propio) {
    var falta = !l.precio,
      desde = !!(x && x.variante.desde && !l.manual);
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
      (editable && falta ? "" : " data-autofocus") +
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
      (falta || desde ? " resaltar-precio" : "") +
      '">' +
      '<input type="text" inputmode="decimal" id="le-precio" value="' +
      (l.precio ? U.centavosATexto(l.precio) : "") +
      '" placeholder="0.00" aria-label="' +
      esc(LP.t("com.pxu", { u: voc("unidad") })) +
      '"' +
      (editable
        ? falta
          ? " data-autofocus"
          : ""
        : ' readonly data-precio-fijo title="' + esc(LP.t("com.pfijo")) + '"') +
      "></div>" +
      (falta && editable
        ? '<div class="aviso-caja aviso mt-s"' +
          (propio ? " data-aviso-sin-lista" : "") +
          ">" +
          IC.alerta +
          "<span>" +
          (propio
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
      (!falta && propio
        ? '<div class="aviso-caja aviso mt-s" data-aviso-sin-lista>' +
          IC.alerta +
          "<span>" +
          esc(LP.t("psl.linea", { p: voc("producto") })) +
          "</span></div>"
        : "") +
      (!falta && desde && editable
        ? '<div class="aviso-caja aviso mt-s">' + IC.alerta + "<span>" + LP.t("com.13") + "</span></div>"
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
  function editarLinea(i, op) {
    op = op || {};
    var l = b.lineas[i];
    if (!l) return;
    var x = D.variante(l.varianteId),
      pe = D.precioPara(b.clienteId, l.varianteId);
    var propio = precioPropio(b.clienteId, l.varianteId),
      editable = puedePrecio() || propio;
    var hecho = false,
      primerToque = true;
    var m = ui.modal({
      titulo: l.descripcion,
      tam: "grande",
      html: editorLineaHtml(l, x, pe, editable, propio),
      botones: (op.nuevo
        ? []
        : [
            {
              texto: LP.t("pos.quitarl"),
              clase: "btn-peligro",
              accion: function () {
                hecho = true;
                quitarLinea(i);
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
            return guardar();
          },
        },
      ]),
      alCerrar: function () {
        if (!hecho && op.nuevo) {
          b.lineas.splice(i, 1);
          cambio();
          pintarLineas();
        }
        var intentos = 0;
        (function devolverFoco() {
          // the page behind the dialog is inert until 18-accesibilidad.js lifts it (a moment after the dialog goes), so retry briefly
          var fila = raiz && raiz.isConnected ? raiz.querySelector('.lt-fila[data-i="' + i + '"] .lt-abrir') : null;
          var vuelta = fila || (raiz && raiz.isConnected && raiz.querySelector("#pos-q"));
          if (!vuelta || document.querySelector(".modal-capa")) return;
          try {
            vuelta.focus({ preventScroll: true });
          } catch (e) {
            /* nada */
          }
          if (document.activeElement !== vuelta && ++intentos < 20) setTimeout(devolverFoco, 25);
        })();
      },
    });
    var cajasEl = m.el.querySelector("#le-cajas"),
      precioEl = m.el.querySelector("#le-precio"),
      subEl = m.el.querySelector("#le-sub");
    [cajasEl, precioEl].forEach(function (c) {
      c.addEventListener("focus", function () {
        try {
          c.select();
        } catch (e) {
          /* nada */
        }
      });
    });
    function sub() {
      var pr = editable ? U.aCentavos(precioEl.value) : l.precio,
        n = U.aEntero(cajasEl.value) || 0;
      subEl.textContent = pr === null ? "—" : U.dinero(pr * n);
    }
    function ponerCajas(n) {
      cajasEl.value = Math.max(0, Math.min(99999, n));
      sub();
    }
    ui.al(m.el, "click", "[data-c]", function (btn) {
      primerToque = false;
      ponerCajas((U.aEntero(cajasEl.value) || 0) + +btn.getAttribute("data-c"));
    });
    ui.al(m.el, "click", "[data-k]", function (btn) {
      var k = btn.getAttribute("data-k"),
        act = String(cajasEl.value || "");
      if (k === "borrar") ponerCajas(U.aEntero(act.slice(0, -1)) || 0);
      else if (k === "+10") ponerCajas((U.aEntero(act) || 0) + 10);
      else ponerCajas(U.aEntero((primerToque ? "" : act) + k) || 0); // the first digit replaces the quantity that was there
      primerToque = false;
    });
    m.el.addEventListener("input", function (ev) {
      if (ev.target === cajasEl) primerToque = false;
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

    function guardar() {
      var n = U.aEntero(cajasEl.value);
      if (!n || n < 1) {
        ui.toast(LP.t("com.1c") + " " + voc("unidad", { plural: true }) + " " + LP.t("com.1d"), { tipo: "aviso" });
        cajasEl.focus();
        return false;
      }
      var precio = l.precio;
      if (editable) {
        precio = U.aCentavos(precioEl.value);
        if (precio === null || precio <= 0) {
          precioEl.focus();
          ui.toast(LP.t("com.10") + " " + voc("unidad") + ".", { tipo: "aviso" });
          return false;
        }
      }
      if (sinExistencias(l.varianteId, n, i)) {
        avisoSinExistencias(l.descripcion);
        return false;
      }
      l.cajas = n;
      if (precio !== l.precio) {
        l.precio = precio;
        l.manual = true;
        var pe2 = D.precioPara(b.clienteId, l.varianteId);
        l.especial = pe2.especial && pe2.precio === precio;
      }
      hecho = true;
      cambio();
      pintarLineas(i);
    }
  }

  function quitarLinea(i) {
    var l = b.lineas.splice(i, 1)[0];
    cambio();
    pintarLineas();
    ui.toast(LP.t("pos.24") + " " + l.descripcion, {
      deshacer: function () {
        b.lineas.splice(Math.min(i, b.lineas.length), 0, l);
        cambio();
        if (raiz && raiz.isConnected) pintarLineas();
      },
    });
  }

  function ponerCliente(c) {
    if (!c) return;
    if (b.pedidoHojaId && b.clienteId !== c.id) {
      ui.avisar(LP.t("pos.25"), LP.t("pos.26"));
      return;
    }
    b.clienteId = c.id;
    if (b.pago && b.pago.auto) {
      b.pago.metodo = metodoInicial(c.id);
      b.pago.recibido = null;
    } // payment not chosen by hand: follows the customer
    // re-precio de las líneas que no se cambiaron a mano (precio especial del nuevo cliente)
    b.lineas.forEach(function (l) {
      var pe = D.precioPara(c.id, l.varianteId);
      // quien no puede cambiar precios solo conserva un precio escrito si este cliente tampoco tiene precio especial de esa presentación
      if (l.manual && !l.especial && (puedePrecio() || !pe.especial)) return;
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
    cambio();
    pintar();
  }

  function vaciar() {
    if (!b.lineas.length && !b.editandoId && !b.pedidoHojaId) {
      b = borradorVacio();
      cambio();
      pintar();
      return;
    }
    ui.confirmar(b.editandoId ? LP.t("pos.27") : LP.t("pos.28"), {
      titulo: LP.t("pos.29"),
      textoSi: LP.t("pos.2a"),
      peligro: true,
    }).then(function (si) {
      if (si) {
        b = borradorVacio();
        cambio();
        pintar();
      }
    });
  }

  /* ------------------------------------------------------------------
     Cobrar / Guardar
     ------------------------------------------------------------------ */
  function cobrar() {
    if (!b.lineas.length) return;
    var sinPrecio = revisarPrecios(b).faltan;
    if (sinPrecio.length) {
      ui.avisar(
        LP.t("pos.2b") +
          " " +
          sinPrecio
            .map(function (l) {
              return l.descripcion;
            })
            .join(", ") +
          LP.t("pos.2c"),
        LP.t("pos.2d")
      );
      return;
    }
    var sinCajas = b.lineas.filter(function (l) {
      return !l.cajas;
    });
    if (sinCajas.length) {
      ui.avisar(LP.t("pos.2e") + " " + voc("unidad", { plural: true }) + LP.t("pos.2f"), LP.t("pos.2g"));
      return;
    }
    var faltan = b.lineas.filter(function (l, i) {
      return sinExistencias(l.varianteId, l.cajas, i);
    });
    if (faltan.length) {
      avisoSinExistencias(
        faltan
          .map(function (l) {
            return l.descripcion;
          })
          .join(", ")
      );
      return;
    }
    var t = totales();
    if (t.total < 0) {
      ui.avisar(LP.t("pos.2h"), LP.t("pos.l"));
      return;
    }
    var c = cliente();
    var recibido = montoRecibido(t);
    var paso = Promise.resolve(true);
    if (b.tipo === "venta" && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || recibido < t.total)) {
      paso = ui.confirmar("“" + c.nombre + LP.t("pos.2i"), {
        titulo: LP.t("pos.2j"),
        textoSi: LP.t("pos.2k"),
        peligro: true,
      });
    }
    paso.then(function (ok) {
      if (!ok) return;
      var res,
        aplicarFavor = b.aplicarFavor !== false;
      try {
        var copia = U.clonar(b);
        copia.lineas.forEach(function (l) {
          if (precioPropio(copia.clienteId, l.varianteId)) l.origenPrecio = "sin_lista";
          else delete l.origenPrecio;
        });
        res = D.registrarVenta(
          copia,
          b.tipo === "venta" ? { metodo: b.pago.metodo, recibido: recibido, referencia: b.pago.referencia } : null
        );
      } catch (e) {
        ui.avisar(e.message, LP.t("pos.2l"));
        return;
      }
      b = borradorVacio();
      D.guardarMeta("borradorPOS", b);
      res.avisos.forEach(function (a) {
        ui.toast(LP.t("pos.2m") + " " + a, { tipo: "aviso", ms: 6000 });
      });
      if (res.venta.tipo === "venta" && aplicarFavor && D.aFavorCliente(res.venta.clienteId) > 0) {
        var aplicado = D.aplicarAFavor(res.venta.clienteId);
        if (aplicado) ui.toast(LP.t("pos.2n") + " " + U.dinero(aplicado));
      }
      ui.toast(
        res.venta.tipo === "cotizacion"
          ? LP.t("pos.2o") + " " + res.venta.cotizacion
          : LP.t("pos.2p") + res.venta.ticket + (res.venta.ticketProvisional ? " (provisional)" : "")
      );
      ui.ir("ventas/" + res.venta.id + "?recibo=1");
    });
  }

  function ventaDePedido(pedido) {
    var actual = D.meta("borradorPOS");
    if (actual && actual.pedidoHojaId === pedido.id) {
      ui.ir("pos");
      return;
    }
    if (
      D.ventas().some(function (v) {
        return v.pedidoHojaId === pedido.id && v.tipo === "venta";
      })
    ) {
      ui.avisar(LP.t("pos.2q"), LP.t("pos.26"));
      return;
    }
    if (!D.cliente(pedido.clienteId)) {
      ui.avisar(LP.t("pos.2r"), LP.t("pos.26"));
      return;
    }
    var ocupado =
      actual &&
      (actual.pedidoHojaId ||
        actual.editandoId ||
        actual.deCotizacionId ||
        actual.lineas.length ||
        actual.notas ||
        actual.otrosCargos ||
        actual.descuentoValor ||
        actual.clienteId !== "CL-0000" ||
        (actual.pago && (actual.pago.recibido != null || actual.pago.referencia)));
    var paso = ocupado
      ? ui.confirmar(LP.t("pos.2s"), { titulo: LP.t("pos.6"), textoSi: LP.t("pos.2t"), textoNo: LP.t("pos.2u") })
      : Promise.resolve(true);
    paso.then(function (si) {
      if (!si) return;
      var nuevo = borradorVacio(pedido.clienteId);
      nuevo.pedidoHojaId = pedido.id;
      nuevo.notas =
        LP.t("pos.2v") +
        " " +
        U.fechaCorta(pedido.fecha) +
        (pedido.cajas ? " · " + LP.t("pos.cajinf", { n: pedido.cajas }) : "");
      D.guardarMeta("borradorPOS", nuevo);
      ui.ir("pos");
    });
  }

  LP.pantallas["pedidos-hoja"] = {
    menu: "inicio",
    render: function (el) {
      ui.encabezado(LP.t("pos.2w"), LP.t("pos.2x"));
      el.innerHTML = '<p role="status">' + LP.t("pos.2y") + "</p>";
      if (!LP.sync || !LP.sync.activo) {
        el.textContent = LP.t("pos.2z");
        return;
      }
      LP.sync
        .pedidosHoja()
        .then(function (pedidos) {
          if (!el.isConnected) return;
          pedidos = pedidos.filter(function (p) {
            return !D.ventas().some(function (v) {
              return v.tipo === "venta" && v.pedidoHojaId === p.id;
            });
          });
          el.innerHTML = pedidos.length
            ? '<div class="tarjeta lista-filas">' +
              pedidos
                .map(function (p, i) {
                  var clientePedido = D.cliente(p.clienteId);
                  return (
                    '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' +
                    U.esc(clientePedido ? clientePedido.nombre : p.clienteId) +
                    '</div><div class="sub">' +
                    U.esc(U.fechaCorta(p.fecha)) +
                    (p.cajas ? " · " + U.esc(U.plural(p.cajas, LP.t("pl.caja"), LP.t("pl.cajas"))) : "") +
                    '</div></div><button type="button" class="btn" data-pedido="' +
                    i +
                    '">' +
                    LP.t("pos.30") +
                    "</button></div>"
                  );
                })
                .join("") +
              "</div>"
            : '<p role="status">' + LP.t("pos.31") + "</p>";
          ui.al(el, "click", "[data-pedido]", function (boton) {
            ventaDePedido(pedidos[Number(boton.getAttribute("data-pedido"))]);
          });
        })
        .catch(function (e) {
          el.textContent = LP.t("pos.32") + " " + e.message;
        });
    },
  };

  LP.pos = {
    borradorVacio: borradorVacio,
    precioPropio: precioPropio,
    revisarPrecios: revisarPrecios,
    avisoPrecioPropio: avisoPrecioPropio,
  };
})();
