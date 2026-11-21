/* =====================================================================
   22-ventas.js — Ventas: lista de tickets y detalle
   Rutas: #/ventas (?desde=&hasta=&cliente=)   #/ventas/ID (?recibo=1 abre la vista previa)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC, esc = LP.util.esc;
  var POR_PAGINA = 50;
  var filtros = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
  var pagina = 0;

  LP.pantallas.ventas = {
    render: function (el, args, q) {
      if (args[0]) return detalle(el, args[0], q);
      if (q.desde !== undefined || q.cliente !== undefined) {
        filtros = { q: q.cliente || "", desde: q.desde || "", hasta: q.hasta || "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" };
        pagina = 0;
      }
      lista(el);
    }
  };

  /* ------------------------------------------------------------------
     Lista
     ------------------------------------------------------------------ */
  function filtrar() {
    return LP.permisos.ventas().filter(function (v) {
      var dia = U.fechaClave(v.fecha);
      if (filtros.desde && dia < filtros.desde) return false;
      if (filtros.hasta && dia > filtros.hasta) return false;
      if (filtros.zona && v.cliente.zona !== filtros.zona) return false;
      if (filtros.vendedor && v.vendedor !== filtros.vendedor) return false;
      if (filtros.tipo && v.tipo !== filtros.tipo) return false;
      if (filtros.precio === "bajo" && !v.bajoLista) return false;
      if (filtros.pago) {
        if (filtros.pago === "Anulada") { if (v.estado !== "anulada") return false; }
        else if (D.estadoPago(v) !== filtros.pago) return false;
      }
      if (filtros.q && !U.coincide([v.ticket, v.invoice, v.cotizacion, v.cliente.nombre, v.cliente.direccion, v.clienteId, v.notas].join(" "), filtros.q)) return false;
      return true;
    }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.ticket || 0) - (a.ticket || 0); });
  }

  function lista(el) {
    var cfg = D.config();
    var todas = LP.permisos.ventas().filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada"; });
    ui.encabezado("Ventas", U.plural(todas.length, "ticket", "tickets") + (LP.pers.modulo("cotizaciones") ? " · " + U.plural(LP.permisos.ventas().filter(function (v) { return v.tipo === "cotizacion"; }).length, "cotización", "cotizaciones") : ""),
      '<a class="btn btn-primario" href="#/pos/nueva">' + IC.mas + "Nueva venta</a>");
    el.innerHTML =
      '<div class="buscador">' + IC.buscar + '<input type="search" id="v-q" placeholder="Buscar por ticket, ' + esc(LP.voc("cliente")) + ' o dirección…" value="' + esc(filtros.q) + '"></div>' +
      '<div class="chips mt-s" id="v-filtros">' +
      '<label class="chip">Desde <input type="date" data-f="desde" value="' + esc(filtros.desde) + '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">Hasta <input type="date" data-f="hasta" value="' + esc(filtros.hasta) + '" style="border:0;background:transparent;min-height:40px"></label>' +
      (LP.pers.modulo("zonas") ? '<select class="chip" data-f="zona" aria-label="Zona">' + ui.opciones(cfg.zonas, filtros.zona, "Zona: todas") + "</select>" : "") +
      '<select class="chip" data-f="vendedor" aria-label="' + esc(LP.voc("vendedor", { mayus: true })) + '">' + ui.opciones(cfg.vendedores, filtros.vendedor, LP.voc("vendedor", { mayus: true }) + ": todos") + "</select>" +
      '<select class="chip" data-f="pago" aria-label="Estado de pago">' + ui.opciones(["Pendiente", "Parcial", "Pagado", "Anulada"], filtros.pago, "Pago: todos") + "</select>" +
      (LP.pers.modulo("cotizaciones") ? '<select class="chip" data-f="tipo" aria-label="Tipo">' + ui.opciones([{ v: "venta", t: "Ventas" }, { v: "cotizacion", t: "Cotizaciones" }], filtros.tipo, "Tipo: todos") + "</select>" : "") +
      (LP.permisos.puede("ventas:todas") ? '<select class="chip" data-f="precio" aria-label="Precio">' + ui.opciones([{ v: "bajo", t: "Ventas bajo precio de lista" }], filtros.precio, "Precio: todos") + "</select>" : "") +
      '<button type="button" class="chip" id="v-limpiar">Quitar filtros</button></div>' +
      '<details class="tarjeta mt' + (LP.pers.modulo("reportes") ? "" : " oculto") + '" id="v-reporte"><summary>Reporte de ventas</summary><div id="v-totales"></div>' +
      '<h3 class="mt">' + esc(LP.voc("cliente", { plural: true, mayus: true })) + ' que dejaron de pedir</h3><p class="sub">' + esc(LP.voc("cliente", { plural: true, mayus: true })) + ' con compras anteriores y sin ' + esc(LP.voc("pedido", { plural: true })) + ' en los últimos 30 días. Usa todo el historial.</p><div id="v-inactivos"></div></details>' +
      '<div class="tarjeta mt" id="v-tabla"></div>';
    function pintar() {
      var r = filtrar();
      if (el.querySelector("#v-reporte").open) pintarReporte(el, r);
      var trozo = r.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
      var suma = r.filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada"; }).reduce(function (s, v) { return s + v.total; }, 0);
      el.querySelector("#v-tabla").innerHTML = r.length ?
        '<div class="fila-entre mb"><span class="sub">' + U.plural(r.length, "resultado", "resultados") + '</span><span class="sub">Suma: <b class="num">' + U.dinero(suma) + "</b></span></div>" +
        '<div class="tabla-env"><table class="tabla"><thead><tr><th class="ocultar-movil">Ticket</th><th>Cliente</th><th class="ocultar-movil">Zona</th><th class="ocultar-movil">Fecha</th><th class="num">Total</th><th class="num">Saldo</th></tr></thead><tbody>' +
        trozo.map(function (v) {
          var saldo = D.saldoVenta(v);
          var estado = v.estado === "anulada" ? ui.insignia("Anulada", "neutro") : v.tipo === "cotizacion" ? ui.insignia(v.convertidaA ? "Convertida" : "Cotización", "info") :
            saldo > 0 ? '<span class="rojo negrita">' + U.dinero(saldo) + "</span>" : '<span class="insignia ok">Pagado</span>';
          var num = (v.tipo === "cotizacion" ? esc(v.cotizacion) : "#" + v.ticket + ui.provisional(v.ticketProvisional)) + LP.comun.insigniaPrueba(v) + (v.bajoLista ? ' <span class="insignia aviso" title="Se vendió por debajo del precio de lista">Bajo lista</span>' : "");
          return '<tr class="clic" data-id="' + esc(v.id) + '"><td class="negrita tabular ocultar-movil">' + num + "</td>" +
            '<td><div class="negrita solo-movil">' + num + '</div><div class="nombre-fila">' + esc(v.cliente.nombre) + '</div><div class="sub">' + esc(v.cliente.direccion) + '</div><div class="sub solo-movil">' + esc(U.fechaHora(v.fecha)) + "</div></td>" +
            '<td class="ocultar-movil">' + esc(v.cliente.zona) + '</td><td class="ocultar-movil">' + esc(U.fechaCorta(v.fecha)) + '<div class="sub">' + esc(U.hora(v.fecha)) + "</div></td>" +
            '<td class="num negrita"' + (v.estado === "anulada" ? ' style="text-decoration:line-through"' : "") + ">" + U.dinero(v.total) + '</td><td class="num">' + estado + "</td></tr>";
        }).join("") + "</tbody></table></div>" + LP.comun.paginador(pagina, r.length, POR_PAGINA)
        : ui.vacio(LP.permisos.ventas().length ? "No hay ventas con esos filtros" : "Todavía no hay ventas",
          LP.permisos.ventas().length ? "Cambie o quite los filtros." : "Las ventas aparecen aquí al guardarlas en el Punto de Venta.",
          '<a class="btn btn-primario" href="#/pos/nueva">Nueva venta</a>');
    }
    el.querySelector("#v-q").addEventListener("input", U.debounce(function (ev) { filtros.q = ev.target.value; pagina = 0; pintar(); }, 150));
    el.querySelector("#v-filtros").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f"); if (!f) return;
      filtros[f] = ev.target.value; pagina = 0; pintar();
    });
    el.querySelector("#v-limpiar").onclick = function () { filtros = { q: "", desde: "", hasta: "", zona: "", vendedor: "", pago: "", tipo: "", precio: "" }; pagina = 0; ui.refrescar(); };
    el.querySelector("#v-reporte").addEventListener("toggle", function (ev) {
      if (ev.target.open) {
        pintarReporte(el, filtrar());
        pintarClientesSinPedido(el);
      }
    });
    ui.al(el, "click", "tr[data-id]", function (tr) { ui.ir("ventas/" + tr.getAttribute("data-id")); });
    ui.al(el, "click", "[data-pagina]", function (b) { pagina = +b.getAttribute("data-pagina"); pintar(); window.scrollTo(0, 0); });
    pintar();
  }

  function pintarReporte(el, resultado) {
    var ventas = resultado.filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada" && !v.demo; });
    var dias = new Map(), vendedores = new Map(), zonas = new Map(), productos = new Map();
    function sumar(grupo, clave, nombre, total, cajas) {
      var fila = grupo.get(clave) || { nombre: nombre, total: 0, cajas: 0 };
      fila.total += total;
      fila.cajas += cajas;
      grupo.set(clave, fila);
    }
    ventas.forEach(function (v) {
      var dia = U.fechaClave(v.fecha), vendedor = v.vendedor || "Sin vendedor", zona = v.cliente.zona || "Sin zona";
      sumar(dias, dia, dia, v.total, 0);
      sumar(vendedores, vendedor, vendedor, v.total, 0);
      sumar(zonas, zona, zona, v.total, 0);
      v.lineas.forEach(function (l) {
        var p = l.productoId && D.producto(l.productoId);
        sumar(productos, l.productoId || l.descripcion, p ? p.nombre : l.descripcion, l.precio * l.cajas, l.cajas);
      });
    });
    function tabla(titulo, grupo, ordenar, esProducto) {
      var filas = Array.from(grupo.values()).sort(ordenar);
      return '<section class="mt"><h3>' + titulo + '</h3><div class="tabla-env"><table class="tabla"><thead><tr><th>Grupo</th>' +
        (esProducto ? '<th class="num">Cajas</th><th class="num">Importe bruto</th>' : '<th class="num">Total</th>') +
        '</tr></thead><tbody>' + filas.map(function (f) {
          return '<tr><td>' + esc(f.nombre) + '</td>' + (esProducto ? '<td class="num">' + f.cajas + '</td>' : '') +
            '<td class="num">' + U.dinero(f.total) + '</td></tr>';
        }).join("") + '</tbody></table></div></section>';
    }
    function porTotal(a, b) { return b.total - a.total || a.nombre.localeCompare(b.nombre); }
    el.querySelector("#v-totales").innerHTML = ventas.length ?
      tabla("Por día", dias, function (a, b) { return b.nombre.localeCompare(a.nombre); }) +
      tabla("Por vendedor", vendedores, porTotal) + tabla("Por zona", zonas, porTotal) +
      tabla("Productos por cajas vendidas", productos, function (a, b) { return b.cajas - a.cajas || porTotal(a, b); }, true) :
      '<p class="sub mt">No hay ventas confirmadas para estos filtros.</p>';
  }

  function pintarClientesSinPedido(el) {
    var ultimoPedido = new Map();
    LP.permisos.ventas().forEach(function (v) {
      if (v.tipo !== "venta" || v.estado === "anulada" || v.demo || !v.clienteId || v.clienteId === "CL-0000") return;
      var dia = U.fechaClave(v.fecha);
      if (dia > (ultimoPedido.get(v.clienteId) || "")) ultimoPedido.set(v.clienteId, dia);
    });
    var limite = U.sumarDias(U.hoy(), -30);
    var clientes = D.clientes().filter(function (c) {
      var dia = ultimoPedido.get(c.id);
      return dia && dia <= limite;
    }).sort(function (a, b) { return ultimoPedido.get(a.id).localeCompare(ultimoPedido.get(b.id)); });
    el.querySelector("#v-inactivos").innerHTML = clientes.length ? '<ul>' + clientes.map(function (c) {
      return '<li><a href="#/clientes/' + encodeURIComponent(c.id) + '">' + esc(c.nombre) + '</a> · ' + esc(U.fechaCorta(ultimoPedido.get(c.id))) + '</li>';
    }).join("") + '</ul>' : '<p class="sub">No hay clientes en este grupo.</p>';
  }

  /* ------------------------------------------------------------------
     Detalle
     ------------------------------------------------------------------ */
  function detalle(el, id, q) {
    var v = D.venta(id);
    if (!v) {
      ui.encabezado("Venta", "");
      el.innerHTML = '<div class="tarjeta">' + ui.vacio("No se encontró la venta", "Puede que se haya borrado al importar un respaldo.", '<a class="btn" href="#/ventas">Volver a Ventas</a>') + "</div>";
      return;
    }
    var esCot = v.tipo === "cotizacion";
    var saldo = D.saldoVenta(v), pagado = D.pagadoVenta(v.id);
    var titulo = esCot ? "Cotización " + (v.cotizacion || "") : "Ticket #" + v.ticket;
    ui.encabezado(titulo, (esCot ? "" : (v.invoice || "") + " · ") + U.fechaHora(v.fecha) + " · " + (v.vendedor || "") + (v.demo ? " · Prueba" : ""),
      '<a class="btn btn-secundario" href="#/ventas">' + IC.atras + "Ventas</a>");
    var acc = [];
    acc.push('<button type="button" class="btn btn-primario" data-a="recibo">' + IC.imprimir + (esCot ? "Ver / imprimir" : "Reimprimir") + "</button>");
    if (!esCot && v.estado !== "anulada" && saldo > 0 && LP.permisos.puedeCobrar(v)) acc.push('<button type="button" class="btn btn-ok" data-a="pago">' + IC.pagos + "Registrar pago</button>");
    if (v.estado !== "anulada") acc.push('<button type="button" class="btn" data-a="firma">' + IC.firma + (v.firma ? "Cambiar firma" : "Firma") + "</button>");
    if (!esCot && D.sePuedeEditar(v)) acc.push('<a class="btn" href="#/pos/editar/' + esc(v.id) + '">' + IC.lapiz + "Editar</a>");
    if (esCot && v.estado !== "anulada") acc.push('<a class="btn btn-azul" href="#/pos/convertir/' + esc(v.id) + '">Convertir en venta</a>');
    acc.push('<a class="btn" href="#/pos/duplicar/' + esc(v.id) + '">Duplicar como venta nueva</a>');
    if (v.estado !== "anulada" && LP.permisos.puedeAnular()) acc.push('<button type="button" class="btn btn-peligro-borde" data-a="anular">' + IC.basura + "Anular</button>");

    var c = D.cliente(v.clienteId);
    var pagos = D.pagosDeVenta(v.id);
    var h = "";
    if (v.bajoLista) h += '<div class="aviso-caja aviso mb" data-bajo-lista>' + IC.alerta + "<span>Vendida por debajo del precio de lista. " + (v.precioEspecialAplicado ? "Incluye precio especial acordado con el cliente. " : "") + (v.cambioManualPrecio ? "Incluye cambio manual de precio o descuento. " : "") + (!v.precioEspecialAplicado && !v.cambioManualPrecio ? "Consulte el detalle de precios de esta venta." : "") + "</span></div>";
    if (v.estado === "anulada") h += '<div class="aviso-caja peligro mb">' + IC.alerta + "<span>ANULADA el " + esc(U.fechaHora(v.anuladaEn)) + (v.motivoAnulacion ? " · Motivo: " + esc(v.motivoAnulacion) : "") + ". El inventario se devolvió; el número no se vuelve a usar.</span></div>";
    if (esCot && v.convertidaA) { var cv = D.venta(v.convertidaA); h += '<div class="aviso-caja info mb">Convertida en ' + (cv ? '<a href="#/ventas/' + esc(cv.id) + '">ticket #' + cv.ticket + "</a>" : "venta") + ".</div>"; }
    if (v.ticketProvisional && !esCot) h += '<div class="aviso-caja aviso mb">' + IC.alerta + "<span>Ticket provisional: este número es de este dispositivo. Routero asigna el definitivo cuando haya conexión; el recibo impreso ahora dice “provisional”.</span></div>";
    h += '<div class="grupo-botones mb">' + acc.join("") + "</div>";
    h += '<div class="rejilla r3">' +
      '<div class="tarjeta indicador"><span class="etq">Total</span><span class="valor">' + U.dinero(v.total) + '</span><span class="det">' + D.cajasVenta(v) + " cajas</span></div>" +
      (esCot ? '<div class="tarjeta indicador"><span class="etq">Tipo</span><span class="valor" style="font-size:1.5rem">Cotización</span><span class="det">No toca inventario ni saldo</span></div>' :
        '<div class="tarjeta indicador"><span class="etq">Pagado</span><span class="valor verde">' + U.dinero(pagado) + '</span><span class="det">' + (pagos.length === 0 ? "Ningún pago" : U.plural(pagos.length, "pago", "pagos")) + "</span></div>" +
        '<div class="tarjeta indicador"><span class="etq">Saldo</span><span class="valor' + (saldo > 0 ? " rojo" : " verde") + '">' + (saldo > 0 ? U.dinero(saldo) : v.estado === "anulada" ? "—" : "Pagado") + '</span><span class="det">' + esc(D.estadoPago(v)) + "</span></div>") +
      (esCot ? '<div class="tarjeta indicador"><span class="etq">Número</span><span class="valor" style="font-size:1.5rem">' + esc(v.cotizacion) + "</span></div>" : "") +
      "</div>";

    h += '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>Cliente</h3>' + (c ? '<a class="btn btn-chico" href="#/clientes/' + esc(c.id) + '">Ver ficha</a>' : "") + "</div>" +
      '<div class="nombre-fila">' + esc(v.cliente.nombre) + '</div><div class="sub">' + esc([v.cliente.direccion, v.cliente.ciudad, v.cliente.cp].filter(Boolean).join(", ")) + "</div>" +
      '<div class="sub">' + esc([v.cliente.zona && "Zona " + v.cliente.zona, v.cliente.telefono].filter(Boolean).join(" · ")) + "</div>" +
      (v.notas ? '<p class="mt-s"><b>Notas:</b> ' + esc(v.notas) + "</p>" : "") + "</div>";
    if (!esCot && v.entrega) {
      h += '<div class="tarjeta"><div class="tarjeta-cab"><h3>Entrega</h3><a class="btn btn-chico" href="#/entregas?fecha=' + esc(v.entrega.fecha) + '">Ver reparto</a></div>' +
        '<div class="fila">' + ui.insigniaEntrega(v.entrega.estado) + "<b>" + esc(U.fechaLarga(v.entrega.fecha)) + "</b></div>" +
        '<div class="sub mt-s">' + esc(ui.nombreCamion(v.entrega.camionId)) + " · Parada " + (v.entrega.orden || "—") + "</div>" +
        (v.entrega.entregadoEn ? '<div class="sub">Entregado ' + esc(U.fechaHora(v.entrega.entregadoEn)) + (v.entrega.recibidoPor ? " · Recibió: " + esc(v.entrega.recibidoPor) : "") + "</div>" : "") +
        (v.entrega.nota ? '<div class="sub">Nota: ' + esc(v.entrega.nota) + "</div>" : "") + "</div>";
    } else h += '<div class="tarjeta"><h3>Firma</h3>' + (v.firma ? '<img class="firma-img mt-s" alt="Firma" src="' + esc(v.firma) + '">' : '<p class="sub mt-s">Sin firma.</p>') + "</div>";
    h += "</div>";

    h += '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>Productos</h3></div><div class="tabla-env"><table class="tabla"><thead><tr><th>Producto</th><th class="num">Cajas</th><th class="num">Precio</th><th class="num">Subtotal</th></tr></thead><tbody>' +
      v.lineas.map(function (l) {
        return "<tr><td>" + esc(l.descripcion) + (l.especial ? ' <span class="insignia info">Especial</span>' : "") + '</td><td class="num">' + l.cajas + '</td><td class="num">' + U.dinero(l.precio) + '</td><td class="num negrita azul">' + U.dinero(l.cajas * l.precio) + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<div class="totales mt" style="max-width:360px;margin-left:auto">' +
      '<div class="t-fila"><span>Subtotal</span><span class="monto">' + U.dinero(v.subtotal) + "</span></div>" +
      (v.otrosCargos ? '<div class="t-fila"><span>Otros cargos</span><span class="monto">' + U.dinero(v.otrosCargos) + "</span></div>" : "") +
      (v.descuento ? '<div class="t-fila"><span>Descuento</span><span class="monto">-' + U.dinero(v.descuento) + "</span></div>" : "") +
      '<div class="t-fila"><span>IVA</span><span class="monto">' + U.dinero(v.iva) + "</span></div>" +
      '<div class="t-fila"><span>Soda Tax</span><span class="monto">' + U.dinero(v.sodaTax) + "</span></div>" +
      '<div class="t-total"><span class="etq">TOTAL</span><span class="monto" style="font-size:1.75rem">' + U.dinero(v.total) + "</span></div></div></div>";

    if (!esCot) {
      h += '<div class="rejilla r2 mt"><div class="tarjeta"><div class="tarjeta-cab"><h3>Pagos aplicados</h3></div>' +
        (pagos.length ? '<div class="lista-filas">' + pagos.map(function (p) {
          var a = p.aplicaciones.filter(function (x) { return x.ventaId === v.id; })[0];
          return '<a class="fila-lista" href="#/pagos/recibo/' + esc(p.id) + '"><div class="crece"><div class="nombre-fila">' + esc(p.recibo) + " · " + esc(p.metodo) + '</div><div class="sub">' + esc(U.fechaHora(p.fecha)) + (p.referencia ? " · Ref " + esc(p.referencia) : "") + "</div></div>" +
            '<span class="verde negrita num">' + U.dinero(a ? a.monto : 0) + "</span></a>";
        }).join("") + "</div>" : '<p class="sub">Sin pagos todavía.</p>') + "</div>" +
        '<div class="tarjeta"><h3>Firma</h3>' + (v.firma ? '<img class="firma-img mt-s" alt="Firma" src="' + esc(v.firma) + '"><div class="sub">' + esc(v.firmaNombre || "") + "</div>" : '<p class="sub mt-s">Sin firma. Toque “Firma” para que el cliente firme.</p>') + "</div></div>";
    }
    el.innerHTML = h;

    function verRecibo(despuesDeVender) {
      var extra = [];
      if (v.estado !== "anulada") extra.push({ texto: "Firma", accion: function () { pedirFirma(true); } });
      if (despuesDeVender) extra.push({ texto: "Nueva venta", clase: "btn-azul", accion: function () { ui.ir("pos/nueva"); } });
      LP.impresion.vistaPrevia({ tipo: "venta", id: v.id }, { botones: extra });
    }
    function pedirFirma(volverAlRecibo) {
      LP.comun.firma({ nombre: v.firmaNombre || v.cliente.nombre, alConfirmar: function (png, nombre) {
        v.firma = png; v.firmaNombre = nombre; D.guardarVenta(v);
        ui.toast("Firma guardada");
        ui.refrescar();
        if (volverAlRecibo) setTimeout(function () { verRecibo(false); }, 50);
      } });
    }
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      if (a === "recibo") verRecibo(false);
      else if (a === "firma") pedirFirma(false);
      else if (a === "pago") LP.pagosUI.registrar({ clienteId: v.clienteId, ventaId: v.id });
      else if (a === "anular") anular(v);
    });
    if (q.recibo === "1") {
      history.replaceState(null, "", "#/ventas/" + v.id);
      setTimeout(function () { verRecibo(true); }, 30);
    }
  }

  function anular(v) {
    var motivo = "";
    var conPagos = D.pagadoVenta(v.id) > 0;
    var exigeMotivo = !!(v.enRoutero && LP.syncEntidad && LP.syncEntidad.activo());   // Routero guarda el motivo en la auditoría
    ui.confirmar((v.tipo === "venta" ? "Se anulará el ticket #" + v.ticket + " y se devolverán " + U.plural(D.cajasVenta(v), "caja", "cajas") + " al inventario." : "Se anulará la cotización " + v.cotizacion + ".") +
      (conPagos ? (exigeMotivo ? " Los cobros ya hechos (" + U.dinero(D.pagadoVenta(v.id)) + ") se anulan con la venta." : " Los pagos ya hechos (" + U.dinero(D.pagadoVenta(v.id)) + ") quedan a favor del cliente.") : "") + " El número no se vuelve a usar.",
      { titulo: "Anular", textoSi: "Sí, anular", peligro: true,
        validar: function (el) {
          motivo = el.querySelector("#anular-motivo").value;
          if (exigeMotivo && motivo.trim().length < 5) { el.querySelector("#anular-motivo").focus(); LP.ui.toast("Escriba el motivo (mínimo 5 letras): queda en la auditoría.", { tipo: "aviso" }); return false; }
          return true;
        },
        extraHtml: '<div class="campo mt"><label for="anular-motivo">Motivo (' + (exigeMotivo ? "obligatorio, mínimo 5 letras" : "opcional") + ')</label><input id="anular-motivo" type="text" placeholder="Ej.: el cliente canceló"></div>' })
      .then(function (si) {
        if (!si) return;
        D.anularVenta(v.id, motivo);
        ui.toast("Anulada.");
        ui.refrescar();
      });
  }
})();
