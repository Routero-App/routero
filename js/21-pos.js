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
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC;
  var METODOS = ["Efectivo", "Cheque", "Zelle", "Tarjeta", "Crédito"];

  var b = null;          // borrador en curso
  var raiz = null;       // contenedor de la pantalla

  function borradorVacio(clienteId) {
    var fecha = U.proximoDiaHabil(U.hoy());
    return {
      tipo: "venta", clienteId: clienteId || "CL-0000", lineas: [], otrosCargos: 0, descuentoModo: "$", descuentoValor: 0,
      notas: "", entrega: { fecha: fecha, camionId: null, auto: true },
      pago: { metodo: "Efectivo", recibido: null, referencia: "" }, editandoId: null, deCotizacionId: null
    };
  }
  // Se guarda en el acto (LP.datos ya agrupa las escrituras): así un recargar no pierde nada.
  function guardarBorrador() { D.guardarMeta("borradorPOS", b); }
  function cambio() { guardarBorrador(); }

  /** Sin venta:cambiar_precio se aplica el acuerdo del cliente o la lista: no se ofrece cambiarlo ni dar descuento. */
  function puedePrecio() { return LP.permisos.puede("venta:cambiar_precio"); }
  var voc = LP.voc, mod = function (m) { return LP.pers.modulo(m); };
  /** Unidades (cajas) de esa presentación que ya hay en el ticket, sin contar la línea `salvo`. */
  function enTicket(varianteId, salvo) { return b.lineas.reduce(function (s, l, i) { return s + (l.varianteId === varianteId && i !== salvo ? l.cajas || 0 : 0); }, 0); }
  /**
   * "Bloquear venta sin existencias" (Personalizar → Módulos): true si pedir `cantidad` de esa presentación deja el ticket por encima de lo que hay.
   * Solo cuenta presentaciones con inventario ya cargado; sin controlar inventario nunca bloquea.
   */
  function sinExistencias(varianteId, cantidad, salvo) {
    if (!LP.pers.bloqueaSinExistencias() || b.tipo !== "venta" || !D.controlInventario() || !D.inventarioCargado(varianteId)) return false;
    var x = D.variante(varianteId);
    return !!x && enTicket(varianteId, salvo) + cantidad > Math.max(0, x.variante.existencias || 0);
  }
  function avisoSinExistencias(descripcion) {
    ui.avisar("No hay " + voc("unidad", { plural: true }) + " suficientes de " + descripcion + ". La empresa no permite vender sin existencias.", "Sin existencias");
  }
  function cliente() { return D.cliente(b.clienteId) || D.cliente("CL-0000"); }
  function totales() { return D.calcularVenta(b); }

  /** Venta guardada → borrador (para editar, convertir o duplicar). */
  function borradorDesdeVenta(v, modo) {
    var n = borradorVacio(v.clienteId);
    n.lineas = v.lineas.map(function (l) {
      var x = D.variante(l.varianteId), pe = D.precioPara(v.clienteId, l.varianteId);
      return { productoId: l.productoId, varianteId: l.varianteId, descripcion: l.descripcion, cajas: l.cajas,
               precio: modo === "duplicar" && x && (!x.variante.sinPrecio || pe.especial) ? pe.precio : l.precio,
               unidades: l.unidades, oz: l.oz, aplicaSodaTax: l.aplicaSodaTax, sku: l.sku || "", especial: modo === "duplicar" ? pe.especial : !!l.especial, manual: modo !== "duplicar" && !l.especial };
    });
    n.otrosCargos = v.otrosCargos || 0;
    n.descuentoModo = v.descuentoModo || "$";
    n.descuentoValor = v.descuentoModo === "%" ? v.descuentoValor : (v.descuento || 0);
    n.notas = modo === "duplicar" ? "" : v.notas || "";
    if (modo === "editar") {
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
      var accion = args[0];
      b = D.meta("borradorPOS") || null;
      if (b && !b.pago) b.pago = { metodo: "Efectivo", recibido: null, referencia: "" };
      if (accion === "nueva") {
        if (b && b.lineas.length && !b.editandoId) {
          // Hay una venta sin terminar: se pregunta antes de perderla
          b = b || borradorVacio();
          pintar();
          ui.confirmar("Hay una venta sin terminar con " + U.plural(b.lineas.length, "producto", "productos") + ". ¿Qué quiere hacer?",
            { titulo: "Venta sin terminar", textoSi: "Empezar una nueva", textoNo: "Seguir con la anterior" }).then(function (nueva) {
            if (nueva) { b = borradorVacio(q.cliente); cambio(); }
            history.replaceState(null, "", "#/pos"); pintar();
          });
          return;
        }
        b = borradorVacio(q.cliente);
        cambio();
        history.replaceState(null, "", "#/pos");
      } else if ((accion === "editar" || accion === "convertir" || accion === "duplicar") && args[1]) {
        var v = D.venta(args[1]);
        if (!v) { ui.toast("No se encontró esa venta.", { tipo: "aviso" }); b = b || borradorVacio(); }
        else if (accion === "editar" && !D.sePuedeEditar(v)) { ui.avisar("Esta venta ya tiene pagos o fue entregada: no se puede editar.", "Editar venta"); b = b || borradorVacio(); }
        else { b = borradorDesdeVenta(v, accion); cambio(); }
        history.replaceState(null, "", "#/pos");
      }
      if (!b) { b = borradorVacio(); cambio(); }
      pintar();
    }
  };

  /* ------------------------------------------------------------------
     Dibujo
     ------------------------------------------------------------------ */
  function pintar() {
    var cfg = D.config();
    if (!mod("cotizaciones") && b.tipo === "cotizacion") b.tipo = "venta";       // módulo Cotizaciones apagado: un borrador viejo pasa a venta
    if (!mod("cobros") && b.pago && b.pago.metodo === "Crédito") { b.pago.metodo = "Efectivo"; b.pago.recibido = null; }
    var vta = b.tipo === "venta";
    var titulo = b.editandoId ? "Editar ticket #" + (D.venta(b.editandoId) || {}).ticket : vta ? "Nueva venta" : "Nueva cotización";
    var pp = puedePrecio();
    if (!pp) b.descuentoValor = 0;
    var reservado = D.verProximo ? D.verProximo("ticket") : null;
    var proximo = reservado || Math.max(cfg.numeracion.proximoTicket, D.ultimoTicket() + 1);
    var aviso = D.usaRangos && D.usaRangos() && !reservado ? " — provisional: conecte el iPad para reservar números" : " (se asigna al guardar)";
    ui.encabezado(titulo, (vta ? (b.editandoId ? "Se mantiene el mismo número" : "Próximo ticket: #" + proximo + aviso) : "La cotización no usa número de ticket ni toca el inventario") +
      " · " + voc("vendedor", { mayus: true }) + ": " + (cfg.vendedorActual || "—"),
      '<button type="button" class="btn btn-secundario" data-a="vaciar">' + IC.basura + "Vaciar</button>",
      function (btn, a) { if (a === "vaciar") vaciar(); });

    var h = '<div class="pos">' +
      /* ---- Columna izquierda: productos y líneas ---- */
      '<div class="pos-col">' +
      '<div id="pos-resultados" class="pos-lista"></div>' +
      '<div class="tarjeta mt"><div class="fila-entre mb">' + (mod("cotizaciones") ? '<div class="segmentado" role="group" aria-label="Tipo de documento">' +
      '<button type="button" data-tipo="venta" class="' + (vta ? "activo" : "") + '">Venta</button>' +
      '<button type="button" data-tipo="cotizacion" class="' + (!vta ? "activo" : "") + '"' + (b.editandoId ? " disabled" : "") + ">Cotización</button></div>" : "<span></span>") +
      '<span class="seccion-titulo" style="margin:0" id="pos-cuenta"></span></div>' +
      '<div class="lineas-ticket" id="pos-lineas"></div></div>' +
      "</div>" +
      /* ---- Columna derecha: cliente, totales, entrega, pago ---- */
      '<div class="pos-col pos-derecha">' +
      '<p class="seccion-titulo">' + esc(voc("cliente", { mayus: true })) + ' seleccionado</p><div id="pos-cliente"></div>' +
      '<div class="tarjeta mt-s totales" id="pos-totales">' +
      '<div class="t-fila"><span>Subtotal</span><span class="monto" id="t-sub"></span></div>' +
      '<div class="t-fila"><label for="pos-otros">Otros cargos</label><div class="entrada-dinero" style="width:130px"><input class="entrada" id="pos-otros" inputmode="decimal" value="' + (b.otrosCargos ? U.centavosATexto(b.otrosCargos) : "") + '" placeholder="0.00"></div></div>' +
      (!pp ? "" : '<div class="t-fila"><label for="pos-desc">Descuento</label><div class="fila" style="flex-wrap:nowrap;gap:6px"><div class="segmentado" style="padding:2px"><button type="button" data-dm="$" class="' + (b.descuentoModo !== "%" ? "activo" : "") + '">$</button><button type="button" data-dm="%" class="' + (b.descuentoModo === "%" ? "activo" : "") + '">%</button></div>' +
      '<input class="entrada" id="pos-desc" style="width:96px;text-align:right" inputmode="decimal" value="' + (b.descuentoValor ? (b.descuentoModo === "%" ? b.descuentoValor : U.centavosATexto(b.descuentoValor)) : "") + '" placeholder="0"></div></div>') +
      (mod("impuestos") ? '<div class="t-fila"><span>IVA (' + esc(cfg.impuestos.ivaPct) + "%)" + (cfg.impuestos.ivaActivo ? "" : ' <span class="terc">· apagado</span>') + '</span><span class="monto" id="t-iva"></span></div>' +
      '<div class="t-fila"><span>' + esc(LP.marca.nombreImpuesto(cfg)) + (cfg.impuestos.sodaActivo ? "" : ' <span class="terc">· apagado</span>') + '</span><span class="monto" id="t-soda"></span></div>' : "") +
      '<div class="t-total"><span class="etq">TOTAL</span><span class="monto" id="t-total"></span></div>' +
      '<div class="saldo-linea" id="t-saldo"></div>' +
      '<div class="t-fila"><span>Total de ' + esc(voc("unidad", { plural: true })) + '</span><span class="monto" id="t-cajas"></span></div><div id="t-minimo"></div>' +
      "</div>" +
      (vta && mod("entregas") ? '<div class="tarjeta mt-s"><p class="seccion-titulo">Entrega</p><div class="mini-campos">' +
        '<div class="campo"><label for="pos-fecha">Fecha</label><input type="date" id="pos-fecha" value="' + esc(b.entrega.fecha) + '"></div>' +
        (mod("camiones") ? '<div class="campo"><label for="pos-camion">' + esc(voc("vehiculo", { mayus: true })) + '</label><select id="pos-camion"></select></div>' : "") + '</div><div id="pos-aviso-zona"></div></div>' : "") +
      (vta ? '<div class="tarjeta mt-s"><p class="seccion-titulo">Método de pago</p><div class="metodos" id="pos-metodos">' +
        METODOS.filter(function (m) { return m !== "Crédito" || mod("cobros"); }).map(function (m) { return '<button type="button" data-m="' + m + '" class="' + (b.pago.metodo === m ? "activo" : "") + '">' + m + "</button>"; }).join("") + "</div>" +
        '<div class="mini-campos mt-s" id="pos-pago-campos"><div class="campo"><label for="pos-recibido" id="pos-recibido-etq">Monto recibido</label><div class="entrada-dinero"><input id="pos-recibido" inputmode="decimal" placeholder="0.00"></div></div>' +
        '<div class="campo" id="pos-ref-campo"><label for="pos-ref">Referencia</label><input id="pos-ref" value="' + esc(b.pago.referencia) + '" placeholder="Nº de cheque / Zelle"></div></div>' +
        '<div id="pos-cambio" class="mt-s"></div></div>' : "") +
      '<div class="tarjeta mt-s"><div class="campo"><label for="pos-notas">Notas</label><textarea id="pos-notas" rows="2" placeholder="Notas ' + esc(voc("pedido", { art: "del" })) + ' (salen en el recibo)">' + esc(b.notas) + "</textarea></div></div>" +
      '<div id="pos-aviso-pago" class="mt-s"></div>' +
      '<button type="button" class="btn btn-primario btn-enorme mt-s" id="pos-cobrar" data-a="cobrar"></button>' +
      "</div></div>";
    raiz.innerHTML = h;
    pintarCliente();
    pintarCamiones();
    pintarLineas();
    pintarResultados();
    enlazar();
  }

  function pintarCliente() {
    var c = cliente();
    var saldo = D.saldoCliente(c.id), favor = D.aFavorCliente(c.id);
    var el = raiz.querySelector("#pos-cliente");
    el.innerHTML = '<button type="button" class="cliente-sel" data-a="cliente" id="pos-btn-cliente">' + IC.persona +
      '<div class="crece"><div class="cs-nombre">' + esc(c.nombre) + '</div><div class="sub">' + esc([c.direccion, c.zona, c.id].filter(Boolean).join(" · ")) + "</div>" +
      (!mod("cobros") ? "" : saldo > 0 ? '<div class="rojo negrita sub">Debe ' + U.dinero(saldo) + " de antes</div>" : saldo < 0 ? '<div class="verde negrita sub">A favor ' + U.dinero(-saldo) + "</div>" : "") +
      (c.formaPago === "Solo efectivo" ? '<div class="mt-s">' + ui.insignia("SOLO EFECTIVO", "peligro") + "</div>" : "") +
      '</div><span class="sub">Cambiar</span></button>' +
      (favor > 0 && b.tipo === "venta" && mod("cobros") ? '<label class="casilla aviso-caja info mt-s" style="display:flex"><input type="checkbox" id="pos-afavor"' + (b.aplicarFavor !== false ? " checked" : "") +
        "> <span>Aplicar saldo a favor (" + U.dinero(favor) + ") a sus tickets abiertos al guardar</span></label>" : "");
    var af = el.querySelector("#pos-afavor");
    if (af) af.onchange = function () { b.aplicarFavor = af.checked; cambio(); };
  }

  function pintarCamiones() {
    var s = raiz.querySelector("#pos-camion");
    if (!s) return;
    var cams = D.config().camiones || [];
    if (b.entrega.auto || b.entrega.camionId === null) b.entrega.camionId = D.sugerirCamion(b.entrega.fecha, cliente().zona);
    s.innerHTML = '<option value="">Sin asignar</option>' + cams.map(function (c) {
      var n = D.cajasCamion(c.id, b.entrega.fecha, b.editandoId);
      return '<option value="' + esc(c.id) + '"' + (c.id === b.entrega.camionId ? " selected" : "") + ">" + esc(c.nombre) + " (" + n + "/" + c.capacidad + ")" + (b.entrega.auto && c.id === b.entrega.camionId ? " · sugerido" : "") + "</option>";
    }).join("");
    var z = cliente().zona, av = raiz.querySelector("#pos-aviso-zona");
    if (z && !D.zonaSaleEseDia(z, b.entrega.fecha)) {
      var prox = D.proximoRepartoZona(z, U.sumarDias(b.entrega.fecha, -1));
      av.innerHTML = '<div class="aviso-caja aviso mt-s">' + IC.alerta + '<span style="flex:1">La zona ' + esc(z) + " no sale el " + esc(U.nombreDia(U.diaSemana(b.entrega.fecha)).toLowerCase()) +
        ". Próximo reparto: " + esc(U.fechaLarga(prox)) + '.</span><button type="button" class="btn btn-chico" data-a="usar-fecha" data-f="' + prox + '">Usar esa fecha</button></div>';
    } else av.innerHTML = "";
  }

  function pintarLineas() {
    var el = raiz.querySelector("#pos-lineas");
    raiz.querySelector("#pos-cuenta").textContent = voc("producto", { plural: true, mayus: true }) + " en ticket (" + b.lineas.length + ")";
    if (!b.lineas.length) {
      el.innerHTML = ui.vacio("El ticket está vacío", "Busque " + voc("producto", { art: "un" }) + " arriba (o elija una categoría) y tóquelo para agregarlo.");
    } else {
      el.innerHTML = '<div class="lt-fila lt-cab"><span>' + esc(voc("producto", { mayus: true })) + "</span><span>" + esc(voc("unidad", { plural: true, mayus: true })) + "</span>" + '<span class="derecha">Precio unit.</span><span class="derecha">Subtotal</span><span></span></div>' +
        b.lineas.map(function (l, i) {
          var x = D.variante(l.varianteId);
          // si en el Catálogo se completaron onzas/unidades, la línea las toma
          if (x && !l.oz && x.variante.oz) l.oz = x.variante.oz;
          if (x && !l.unidades && x.variante.unidades) l.unidades = x.variante.unidades;
          var marca = l.especial ? '<span class="insignia info">Precio especial</span>' : x && x.variante.desde && !l.manual ? '<span class="insignia aviso">Confirmar precio “Desde”</span>' : "";
          var sinPrecio = !l.precio;
          var imp = D.config().impuestos;
          if (imp.sodaActivo && l.aplicaSodaTax && (!l.oz || !l.unidades)) {
            marca += (marca ? " " : "") + '<span class="insignia aviso">Faltan ' + (!l.oz && !l.unidades ? "onzas y unidades" : !l.oz ? "onzas" : "unidades por caja") +
              ' para calcular Soda Tax</span> <a href="#/catalogo/' + esc(l.productoId) + '" class="sub">Completar en Catálogo</a>';
          }
          return '<div class="lt-fila" data-i="' + i + '">' +
            '<div class="lt-desc">' + esc(l.descripcion) + (marca ? '<div class="mt-s">' + marca + "</div>" : "") + "</div>" +
            '<div class="cantidad"><button type="button" data-a="menos" aria-label="Una ' + esc(voc("unidad")) + ' menos">' + IC.menos + "</button>" +
            '<input type="text" inputmode="numeric" pattern="[0-9]*" data-campo="cajas" value="' + l.cajas + '" aria-label="' + esc(voc("unidad", { plural: true, mayus: true })) + '">' +
            '<button type="button" data-a="mas" aria-label="Una ' + esc(voc("unidad")) + ' más">' + IC.mas + "</button></div>" +
            (!puedePrecio() ? '<div class="precio-linea' + (l.especial ? " especial" : "") + '" data-precio-fijo>' + U.dinero(l.precio) + (l.especial ? ' <span class="insignia info">Especial</span>' : "") + "</div>" : '<div class="precio-linea entrada-dinero' + (l.especial ? " especial" : "") + (sinPrecio || (x && x.variante.desde && !l.manual) ? " resaltar-precio" : "") + '"><input type="text" inputmode="decimal" data-campo="precio" value="' + (l.precio ? U.centavosATexto(l.precio) : "") + '" placeholder="Precio" aria-label="Precio unitario"></div>') +
            '<div class="lt-sub" data-sub="' + i + '">' + U.dinero(l.cajas * l.precio) + "</div>" +
            '<button type="button" class="btn-icono peligro" data-a="quitar" aria-label="Quitar ' + esc(l.descripcion) + '">' + IC.basura + "</button></div>";
        }).join("");
    }
    pintarTotales();
  }

  function pintarResultados() {
    var el = raiz.querySelector("#pos-resultados");
    LP.lista.montar(el, {
      ctx: "pos", idQ: "pos-q", placeholder: "Buscar " + voc("producto") + ", tamaño, sabor o SKU…", clienteId: b.clienteId, mostrarSinBuscar: false,
      vista: LP.pers.vistaPos().vista, mostrar: { foto: LP.pers.vistaPos().foto, existencias: LP.pers.vistaPos().existencias, precio: LP.pers.vistaPos().precio, sku: LP.pers.vistaPos().sku },
      alElegir: function (x) { LP.comun.selectorVariante(x.producto, { variante: x.variante, clienteId: b.clienteId, alAgregar: agregarLinea }); },
      alElegirProducto: function (p) { LP.comun.selectorVariante(p, { clienteId: b.clienteId, alAgregar: agregarLinea }); },
      vacioHtml: function (q) { return ui.vacio(q ? "No hay " + voc("producto", { plural: true }) + " con “" + q + "”" : "No hay " + voc("producto", { plural: true }), "Revise lo escrito o agregue " + voc("producto", { art: "el" }) + " en Catálogo.", '<a class="btn" href="#/catalogo/nuevo">+ ' + esc(voc.nuevo("producto")) + "</a>"); },
      htmlProducto: function (ps) {
        return '<div class="resultados-productos">' + ps.map(function (g) {
          var p = g.p, act = g.vars;
          var stock = act.reduce(function (s, v) { return s + (v.existencias || 0); }, 0);
          var cargado = mod("inventario") && LP.pers.vistaPos().existencias && D.controlInventario() && act.some(function (v) { return D.inventarioCargado(v.id); });
          return '<button type="button" class="tarjeta-producto" data-p="' + esc(p.id) + '"><span class="tp-nombre">' + esc(p.nombre) + "</span>" +
            '<span class="tp-det">' + esc(p.categoria) + " · " + U.plural(act.length, "presentación", "presentaciones") + "</span>" +
            (cargado ? '<span class="tp-det">' + (stock > 0 ? U.plural(stock, voc("unidad"), voc("unidad", { plural: true })) + " en stock" : "Agotado") + "</span>" : "") +
            '<span class="tp-precio">' + LP.comun.precioProductoHtml(p) + "</span></button>";
        }).join("") + "</div>";
      }
    });
  }

  /** Actualiza solo los textos de totales (no redibuja los campos que se están escribiendo). */
  function pintarTotales() {
    var t = totales(), cfg = D.config(), vta = b.tipo === "venta";
    function pon(id, txt) { var e = raiz.querySelector(id); if (e) e.textContent = txt; }
    pon("#t-sub", U.dinero(t.subtotal));
    pon("#t-iva", U.dinero(t.iva));
    pon("#t-soda", U.dinero(t.sodaTax));
    pon("#t-total", U.dinero(t.total));
    pon("#t-cajas", String(t.cajas));
    var min = raiz.querySelector("#t-minimo");
    min.innerHTML = vta && mod("pedidoMinimo") && t.cajas > 0 && t.cajas < cfg.pedidoMinimoCajas ?
      '<div class="aviso-caja aviso">' + IC.alerta + "<span>" + esc(voc("pedido", { mayus: true })) + " mínimo: " + cfg.pedidoMinimoCajas + " " + esc(voc("unidad", { plural: true })) + " (faltan " + (cfg.pedidoMinimoCajas - t.cajas) + "). Se puede guardar igual.</span></div>" : "";
    var recibido = montoRecibido(t);
    var saldoEl = raiz.querySelector("#t-saldo");
    var boton = raiz.querySelector("#pos-cobrar");
    if (!vta) {
      saldoEl.innerHTML = '<span class="sub">Cotización: no deja saldo</span>';
      boton.textContent = "GUARDAR COTIZACIÓN";
    } else {
      var queda = Math.max(0, t.total - recibido);
      saldoEl.innerHTML = queda > 0 ? '<span class="rojo">Saldo pendiente: ' + U.dinero(queda) + "</span>" : t.total > 0 ? '<span class="verde">Queda pagado</span>' : "";
      boton.textContent = b.pago.metodo === "Crédito" || recibido <= 0 ? "GUARDAR A CRÉDITO " + U.dinero(t.total) :
        recibido < t.total ? "COBRAR " + U.dinero(recibido) + " Y GUARDAR" : "COBRAR " + U.dinero(t.total);
      // Campo de monto: si la persona no lo tocó, sigue al total
      var inp = raiz.querySelector("#pos-recibido");
      if (inp && b.pago.recibido === null && document.activeElement !== inp) inp.value = b.pago.metodo === "Crédito" ? "" : U.centavosATexto(t.total);
      var campos = raiz.querySelector("#pos-pago-campos");
      if (campos) campos.classList.toggle("oculto", b.pago.metodo === "Crédito");
      var etq = raiz.querySelector("#pos-recibido-etq");
      if (etq) etq.textContent = b.pago.metodo === "Efectivo" ? "Monto recibido" : b.pago.metodo === "Cheque" ? "Monto del cheque" : "Monto pagado";
      var ref = raiz.querySelector("#pos-ref-campo");
      if (ref) ref.classList.toggle("oculto", b.pago.metodo === "Efectivo");
      var cam = raiz.querySelector("#pos-cambio");
      if (cam) {
        if (b.pago.metodo === "Crédito") cam.innerHTML = '<div class="aviso-caja info">Se guarda sin pago: todo queda como saldo pendiente.</div>';
        else if (b.pago.metodo === "Efectivo" && recibido > t.total && t.total > 0) cam.innerHTML = '<div class="aviso-caja ok" style="font-size:1.25rem;font-weight:800">Cambio: ' + U.dinero(recibido - t.total) + "</div>";
        else if (recibido > t.total) cam.innerHTML = '<div class="aviso-caja aviso">Solo se cobrará el total (' + U.dinero(t.total) + ").</div>";
        else if (recibido < t.total && recibido > 0) cam.innerHTML = '<div class="aviso-caja aviso">Pago parcial: queda saldo de ' + U.dinero(t.total - recibido) + ".</div>";
        else cam.innerHTML = "";
      }
    }
    var c = cliente(), av = raiz.querySelector("#pos-aviso-pago");
    av.innerHTML = vta && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || recibido < t.total) ?
      '<div class="aviso-caja peligro">' + IC.alerta + "<span>Este cliente es SOLO EFECTIVO. No se recomienda dejarle saldo ni aceptar otro método.</span></div>" : "";
    boton.disabled = !b.lineas.length;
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
      b.tipo = btn.getAttribute("data-tipo"); cambio(); pintar();
    });
    ui.al(raiz, "click", "[data-dm]", function (btn) {
      b.descuentoModo = btn.getAttribute("data-dm"); b.descuentoValor = 0;
      if (raiz.querySelector("#pos-desc")) raiz.querySelector("#pos-desc").value = "";
      raiz.querySelectorAll("[data-dm]").forEach(function (x) { x.classList.toggle("activo", x === btn); });
      cambio(); pintarTotales();
    });
    ui.al(raiz, "click", "[data-m]", function (btn) {
      b.pago.metodo = btn.getAttribute("data-m");
      b.pago.recibido = null;
      raiz.querySelectorAll("[data-m]").forEach(function (x) { x.classList.toggle("activo", x === btn); });
      cambio(); pintarTotales();
    });
    ui.al(raiz, "click", "[data-a]", function (btn, ev) {
      var a = btn.getAttribute("data-a");
      var fila = btn.closest("[data-i]"), i = fila ? +fila.getAttribute("data-i") : -1;
      if (a === "menos" || a === "mas") {
        var l = b.lineas[i];
        l.cajas = Math.max(1, l.cajas + (a === "mas" ? 1 : -1));
        fila.querySelector('[data-campo="cajas"]').value = l.cajas;
        actualizarSubLinea(i); cambio();
      } else if (a === "quitar") quitarLinea(i);
      else if (a === "cliente") LP.comun.elegirCliente({ alElegir: ponerCliente });
      else if (a === "vaciar") vaciar();
      else if (a === "cobrar") cobrar();
      else if (a === "usar-fecha") { b.entrega.fecha = btn.getAttribute("data-f"); var fch = raiz.querySelector("#pos-fecha"); if (fch) fch.value = b.entrega.fecha; cambio(); pintarCamiones(); }
    });
  }

  function enlazar() {
    enlazarUnaVez();

    // Campos de las líneas
    raiz.querySelector("#pos-lineas").addEventListener("input", function (ev) {
      var fila = ev.target.closest("[data-i]"); if (!fila) return;
      var i = +fila.getAttribute("data-i"), l = b.lineas[i], campo = ev.target.getAttribute("data-campo");
      if (campo === "cajas") { var n = U.aEntero(ev.target.value); if (n !== null && n >= 0) l.cajas = n; }
      if (campo === "precio") {
        var p = U.aCentavos(ev.target.value);
        if (p !== null && p >= 0) {
          l.precio = p; l.manual = true;
          var pe = D.precioPara(b.clienteId, l.varianteId);
          l.especial = pe.especial && pe.precio === p;
          fila.querySelector(".precio-linea").classList.toggle("especial", l.especial);
          fila.querySelector(".precio-linea").classList.toggle("resaltar-precio", !p);
        }
      }
      actualizarSubLinea(i); cambio();
    });
    raiz.querySelector("#pos-lineas").addEventListener("change", function (ev) {
      var fila = ev.target.closest("[data-i]"); if (!fila) return;
      var l = b.lineas[+fila.getAttribute("data-i")];
      if (ev.target.getAttribute("data-campo") === "cajas") {
        if (!l.cajas) l.cajas = 1;
        ev.target.value = l.cajas;
      }
      if (ev.target.getAttribute("data-campo") === "precio" && l.precio) ev.target.value = U.centavosATexto(l.precio);
      actualizarSubLinea(+fila.getAttribute("data-i")); cambio();
    });
    raiz.querySelector("#pos-otros").addEventListener("input", function (ev) {
      var c = U.aCentavos(ev.target.value); b.otrosCargos = c && c > 0 ? c : 0; cambio(); pintarTotales();
    });
    if (raiz.querySelector("#pos-desc")) raiz.querySelector("#pos-desc").addEventListener("input", function (ev) {
      if (b.descuentoModo === "%") { var n = parseFloat(ev.target.value); b.descuentoValor = isFinite(n) && n > 0 ? Math.min(n, 100) : 0; }
      else { var c = U.aCentavos(ev.target.value); b.descuentoValor = c && c > 0 ? c : 0; }
      cambio(); pintarTotales();
    });
    raiz.querySelector("#pos-notas").addEventListener("input", function (ev) { b.notas = ev.target.value; cambio(); });
    var rec = raiz.querySelector("#pos-recibido");
    if (rec) {
      rec.addEventListener("input", function () { var c = U.aCentavos(rec.value); b.pago.recibido = c === null ? 0 : Math.max(0, c); cambio(); pintarTotales(); });
      rec.addEventListener("focus", function () { try { rec.select(); } catch (e) { /* nada */ } });
      raiz.querySelector("#pos-ref").addEventListener("input", function (ev) { b.pago.referencia = ev.target.value; cambio(); });
    }
    var fe = raiz.querySelector("#pos-fecha"), ca = raiz.querySelector("#pos-camion");     // pueden no estar (módulos Entregas o Camiones apagados)
    if (fe) fe.addEventListener("change", function (ev) {
      if (!ev.target.value) { ev.target.value = b.entrega.fecha; return; }
      b.entrega.fecha = ev.target.value; cambio(); pintarCamiones();
    });
    if (ca) ca.addEventListener("change", function (ev) {
      b.entrega.camionId = ev.target.value; b.entrega.auto = false; cambio(); pintarCamiones();
    });
  }

  function actualizarSubLinea(i) {
    var l = b.lineas[i];
    var s = raiz.querySelector('[data-sub="' + i + '"]');
    if (s) s.textContent = U.dinero(l.cajas * l.precio);
    pintarTotales();
  }

  function agregarLinea(x) {
    var p = x.producto, v = x.variante;
    if (sinExistencias(v.id, x.cajas, -1)) { avisoSinExistencias(D.descripcion(p, v)); return; }
    var existente = b.lineas.filter(function (l) { return l.varianteId === v.id && l.precio === x.precio; })[0];
    if (existente) existente.cajas += x.cajas;
    else b.lineas.push({
      productoId: p.id, varianteId: v.id, descripcion: D.descripcion(p, v), cajas: x.cajas, precio: x.precio,
      unidades: v.unidades || null, oz: v.oz || null, aplicaSodaTax: !!p.aplicaSodaTax, sku: v.sku || "",
      especial: !!x.especial, manual: !x.especial && x.precio !== x.precioLista
    });
    cambio(); pintarLineas();
    ui.toast("Agregado: " + x.cajas + " × " + D.descripcion(p, v));
  }

  function quitarLinea(i) {
    var l = b.lineas.splice(i, 1)[0];
    cambio(); pintarLineas();
    ui.toast("Se quitó " + l.descripcion, { deshacer: function () {
      b.lineas.splice(Math.min(i, b.lineas.length), 0, l); cambio(); if (raiz && raiz.isConnected) pintarLineas();
    } });
  }

  function ponerCliente(c) {
    if (!c) return;
    if (b.pedidoHojaId && b.clienteId !== c.id) {
      ui.avisar("La venta debe quedar en el cliente vinculado al pedido de la hoja.", "Pedido de la hoja");
      return;
    }
    b.clienteId = c.id;
    // re-precio de las líneas que no se cambiaron a mano (precio especial del nuevo cliente)
    b.lineas.forEach(function (l) {
      if (l.manual && !l.especial) return;
      var pe = D.precioPara(c.id, l.varianteId);
      if (pe.precio) { l.precio = pe.precio; l.especial = pe.especial; }
    });
    if (b.entrega.auto) b.entrega.camionId = null;
    cambio(); pintar();
  }

  function vaciar() {
    if (!b.lineas.length && !b.editandoId && !b.pedidoHojaId) { b = borradorVacio(); cambio(); pintar(); return; }
    ui.confirmar(b.editandoId ? "Se cancela la edición. La venta queda como estaba." : "Se quitarán todos los productos del ticket.", { titulo: "Vaciar ticket", textoSi: "Sí, vaciar", peligro: true })
      .then(function (si) { if (si) { b = borradorVacio(); cambio(); pintar(); } });
  }

  /* ------------------------------------------------------------------
     Cobrar / Guardar
     ------------------------------------------------------------------ */
  function cobrar() {
    if (!b.lineas.length) return;
    var sinPrecio = b.lineas.filter(function (l) { return !l.precio || l.precio <= 0; });
    if (sinPrecio.length) {
      ui.avisar("Falta el precio de: " + sinPrecio.map(function (l) { return l.descripcion; }).join(", ") + ". Escríbalo en la línea.", "Falta precio");
      return;
    }
    var sinCajas = b.lineas.filter(function (l) { return !l.cajas; });
    if (sinCajas.length) { ui.avisar("Hay líneas con 0 " + voc("unidad", { plural: true }) + ". Corrija la cantidad o quite la línea.", "Cantidad"); return; }
    var faltan = b.lineas.filter(function (l, i) { return sinExistencias(l.varianteId, l.cajas, i); });
    if (faltan.length) { avisoSinExistencias(faltan.map(function (l) { return l.descripcion; }).join(", ")); return; }
    var t = totales();
    if (t.total < 0) { ui.avisar("El descuento es mayor que la venta.", "Descuento"); return; }
    var c = cliente();
    var recibido = montoRecibido(t);
    var paso = Promise.resolve(true);
    if (b.tipo === "venta" && c.formaPago === "Solo efectivo" && (b.pago.metodo !== "Efectivo" || recibido < t.total)) {
      paso = ui.confirmar("“" + c.nombre + "” es cliente SOLO EFECTIVO y esta venta deja saldo o usa otro método. ¿Guardar igual?",
        { titulo: "Cliente solo efectivo", textoSi: "Guardar igual", peligro: true });
    }
    paso.then(function (ok) {
      if (!ok) return;
      var res, aplicarFavor = b.aplicarFavor !== false;
      try {
        res = D.registrarVenta(U.clonar(b), b.tipo === "venta" ? { metodo: b.pago.metodo, recibido: recibido, referencia: b.pago.referencia } : null);
      } catch (e) { ui.avisar(e.message, "No se pudo guardar"); return; }
      b = borradorVacio();
      D.guardarMeta("borradorPOS", b);
      res.avisos.forEach(function (a) { ui.toast("Inventario: " + a, { tipo: "aviso", ms: 6000 }); });
      if (res.venta.tipo === "venta" && aplicarFavor && D.aFavorCliente(res.venta.clienteId) > 0) {
        var aplicado = D.aplicarAFavor(res.venta.clienteId);
        if (aplicado) ui.toast("Saldo a favor aplicado: " + U.dinero(aplicado));
      }
      ui.toast(res.venta.tipo === "cotizacion" ? "Cotización guardada: " + res.venta.cotizacion : "Venta guardada: ticket #" + res.venta.ticket + (res.venta.ticketProvisional ? " (provisional)" : ""));
      ui.ir("ventas/" + res.venta.id + "?recibo=1");
    });
  }

  function ventaDePedido(pedido) {
    var actual = D.meta("borradorPOS");
    if (actual && actual.pedidoHojaId === pedido.id) { ui.ir("pos"); return; }
    if (D.ventas().some(function (v) { return v.pedidoHojaId === pedido.id && v.tipo === "venta"; })) {
      ui.avisar("Este pedido ya tiene una venta en el iPad.", "Pedido de la hoja"); return;
    }
    if (!D.cliente(pedido.clienteId)) {
      ui.avisar("El ID del cliente de la hoja no existe en la app.", "Pedido de la hoja"); return;
    }
    var ocupado = actual && (actual.pedidoHojaId || actual.editandoId || actual.deCotizacionId || actual.lineas.length ||
      actual.notas || actual.otrosCargos || actual.descuentoValor || actual.clienteId !== "CL-0000" ||
      (actual.pago && (actual.pago.recibido != null || actual.pago.referencia)));
    var paso = ocupado ? ui.confirmar("Hay una venta sin terminar. Puede volver a Punto de Venta para guardarla antes de abrir este pedido.",
      { titulo: "Venta sin terminar", textoSi: "Reemplazar borrador", textoNo: "Conservar borrador" }) : Promise.resolve(true);
    paso.then(function (si) {
      if (!si) return;
      var nuevo = borradorVacio(pedido.clienteId);
      nuevo.pedidoHojaId = pedido.id;
      nuevo.notas = "Pedido de la hoja del " + U.fechaCorta(pedido.fecha) + (pedido.cajas ? " · " + pedido.cajas + " cajas informadas" : "");
      D.guardarMeta("borradorPOS", nuevo);
      ui.ir("pos");
    });
  }

  LP.pantallas["pedidos-hoja"] = {
    menu: "inicio",
    render: function (el) {
      ui.encabezado("Pedidos de la hoja", "Agregue los productos en Punto de Venta.");
      el.innerHTML = '<p role="status">Buscando pedidos pendientes…</p>';
      if (!LP.sync || !LP.sync.activo) { el.textContent = "La sincronización está desactivada."; return; }
      LP.sync.pedidosHoja().then(function (pedidos) {
        if (!el.isConnected) return;
        pedidos = pedidos.filter(function (p) {
          return !D.ventas().some(function (v) { return v.tipo === "venta" && v.pedidoHojaId === p.id; });
        });
        el.innerHTML = pedidos.length ? '<div class="tarjeta lista-filas">' + pedidos.map(function (p, i) {
          var clientePedido = D.cliente(p.clienteId);
          return '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' + U.esc(clientePedido ? clientePedido.nombre : p.clienteId) +
            '</div><div class="sub">' + U.esc(U.fechaCorta(p.fecha)) + (p.cajas ? " · " + U.esc(p.cajas) + " cajas" : "") +
            '</div></div><button type="button" class="btn" data-pedido="' + i + '">Abrir pedido</button></div>';
        }).join("") + "</div>" : '<p role="status">No hay pedidos pendientes.</p>';
        ui.al(el, "click", "[data-pedido]", function (boton) {
          ventaDePedido(pedidos[Number(boton.getAttribute("data-pedido"))]);
        });
      }).catch(function (e) {
        el.textContent = "No se pudieron cargar los pedidos. " + e.message;
      });
    }
  };

  LP.pos = { borradorVacio: borradorVacio };
})();
