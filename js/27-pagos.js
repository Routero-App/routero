/* =====================================================================
   27-pagos.js — Pagos y Cobros
   Rutas: #/pagos   #/pagos/recibo/ID
   LP.pagosUI.registrar({ clienteId, ventaId, alTerminar }) abre "Registrar pago"
   desde cualquier pantalla. El pago se aplica a los tickets más viejos primero
   (o primero al ticket desde el que se abrió); la distribución se puede cambiar.
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC;
  var METODOS = ["Efectivo", "Cheque", "Zelle", "Tarjeta"];
  var POR_PAGINA = 40;
  var fh = { q: "", metodo: "", desde: "", hasta: "", anulados: false }, pagH = 0;

  function semaforo(dias) {
    var d = U.plural(dias, "día", "días");
    if (dias > 30) return '<span class="semaforo rojo">' + d + " · Vencido</span>";
    if (dias >= 7) return '<span class="semaforo ambar">' + d + " · Atrasado</span>";
    return '<span class="semaforo verde">' + d + " · Al día</span>";
  }

  /* ------------------------------------------------------------------
     Registrar pago (ventana)
     ------------------------------------------------------------------ */
  function registrar(op) {
    op = op || {};
    if (!op.clienteId) {
      LP.comun.elegirCliente({ titulo: "¿Quién paga?", permitirNuevo: false, alElegir: function (c) { op.clienteId = c.id; registrar(op); } });
      return;
    }
    var c = D.cliente(op.clienteId);
    if (LP.permisos && !LP.permisos.puede("cobro:registrar")) { ui.toast("Su perfil no puede registrar cobros.", { tipo: "aviso" }); return; }
    var tickets = D.ventasCobrables(c.id);     // solo los tickets que esta persona puede cobrar (el servidor rechaza los demás)
    if (op.ventaId) tickets.sort(function (a, b) { return a.id === op.ventaId ? -1 : b.id === op.ventaId ? 1 : 0; });
    var saldoTotal = tickets.length === D.ventasConSaldo(c.id).length ? D.saldoCliente(c.id)
      : tickets.reduce(function (s, v) { return s + D.saldoVenta(v); }, 0);      // sin poder cobrarlo todo, "Debe" es solo lo que sí puede cobrar
    var st = { monto: null, metodo: "Efectivo", manual: false, apps: {} };   // apps: ventaId → centavos

    function repartir() {
      var resto = st.monto || 0;
      st.apps = {};
      tickets.forEach(function (v) { var m = Math.min(resto, D.saldoVenta(v)); st.apps[v.id] = m; resto -= m; });
    }
    var m = ui.modal({
      titulo: "Registrar pago", tam: "grande",
      html:
        '<div class="fila-entre"><div><div class="nombre-fila" style="font-size:18px">' + esc(c.nombre) + '</div><div class="sub">' + esc(c.direccion || c.id) + "</div></div>" +
        '<div class="derecha"><div class="sub">Debe</div><div class="negrita num ' + (saldoTotal > 0 ? "rojo" : "verde") + '" style="font-size:24px">' + U.dinero(Math.max(0, saldoTotal)) + "</div></div></div>" +
        (c.formaPago === "Solo efectivo" ? '<div class="aviso-caja peligro mt-s">' + IC.alerta + "<span>Cliente SOLO EFECTIVO.</span></div>" : "") +
        (D.aFavorCliente(c.id) > 0 && tickets.length ? '<div class="aviso-caja info mt-s"><span>Tiene ' + U.dinero(D.aFavorCliente(c.id)) + ' a favor sin usar.</span><button type="button" class="btn btn-chico" id="rp-afavor">Aplicar a sus tickets</button></div>' : "") +
        '<div class="rejilla r2 mt"><div class="campo"><label for="rp-monto">Monto recibido</label><div class="entrada-dinero"><input id="rp-monto" inputmode="decimal" placeholder="0.00" style="font-size:24px;font-weight:800;min-height:60px" data-autofocus></div>' +
        '<div class="grupo-botones mt-s"><button type="button" class="btn btn-chico" data-monto="saldo"' + (saldoTotal > 0 ? "" : " disabled") + '>Saldo completo</button><button type="button" class="btn btn-chico" data-monto="10000">$100</button><button type="button" class="btn btn-chico" data-monto="50000">$500</button></div></div>' +
        '<div class="campo"><span class="etiqueta">Método</span><div class="metodos" id="rp-metodos" style="grid-template-columns:repeat(2,1fr)">' + METODOS.map(function (x) { return '<button type="button" data-met="' + x + '" class="' + (x === "Efectivo" ? "activo" : "") + '">' + x + "</button>"; }).join("") + "</div></div></div>" +
        '<div class="rejilla r2 mt"><div class="campo" id="rp-ref-c"><label for="rp-ref">Referencia</label><input id="rp-ref" placeholder="Nº de cheque o confirmación Zelle"></div>' +
        '<div class="campo"><label for="rp-nota">Nota</label><input id="rp-nota" placeholder="Opcional"></div></div>' +
        '<div class="fila-entre mt"><p class="seccion-titulo" style="margin:0">Aplicar a los tickets (más viejos primero)</p><button type="button" class="btn btn-chico" id="rp-auto">Repartir automático</button></div>' +
        '<div id="rp-tickets" class="mt-s"></div><div id="rp-resumen" class="mt-s"></div>',
      botones: [{ texto: "Cancelar" }, { texto: "Guardar pago", clase: "btn-primario", id: "rp-guardar", accion: guardar }]
    });
    var el = m.el;
    function pintarTickets() {
      el.querySelector("#rp-tickets").innerHTML = tickets.length ? '<div class="tabla-env"><table class="tabla tabla-variantes"><thead><tr><th>Ticket</th><th>Fecha</th><th class="num">Saldo</th><th>Aplicar</th></tr></thead><tbody>' +
        tickets.map(function (v) {
          return '<tr><td class="negrita">#' + v.ticket + (v.id === op.ventaId ? " " + ui.insignia("Este", "info") : "") + "</td><td>" + esc(U.fechaCorta(v.fecha)) + '<div class="sub">' + U.diasDesde(v.fecha) + ' días</div></td><td class="num">' + U.dinero(D.saldoVenta(v)) + "</td>" +
            '<td class="c-dinero"><div class="entrada-dinero"><input data-app="' + esc(v.id) + '" inputmode="decimal" value="' + (st.apps[v.id] ? U.centavosATexto(st.apps[v.id]) : "") + '" placeholder="0.00" aria-label="Aplicar al ticket ' + v.ticket + '"></div></td></tr>';
        }).join("") + "</tbody></table></div>" : '<p class="sub">Este cliente no tiene tickets con saldo: el pago quedará a favor.</p>';
    }
    function resumen() {
      var aplicado = Object.keys(st.apps).reduce(function (s, k) { return s + (st.apps[k] || 0); }, 0);
      var monto = st.monto || 0, sobra = monto - aplicado;
      var h = '<div class="t-fila"><span>Aplicado a tickets</span><b class="num">' + U.dinero(aplicado) + "</b></div>";
      if (aplicado > monto) h += '<div class="aviso-caja peligro">Lo aplicado es mayor que el monto recibido.</div>';
      else if (sobra > 0) h += '<div class="aviso-caja aviso">' + IC.alerta + '<span style="flex:1">Sobran ' + U.dinero(sobra) + " (más de lo que debe en estos tickets).</span></div>" +
        '<label class="casilla mt-s"><input type="checkbox" id="rp-favor"> Dejar ' + U.dinero(sobra) + " a favor del cliente</label>";
      el.querySelector("#rp-resumen").innerHTML = h;
      el.querySelector("#rp-guardar").disabled = !monto || aplicado > monto;
    }
    el.querySelector("#rp-monto").addEventListener("input", function (ev) {
      var c2 = U.aCentavos(ev.target.value); st.monto = c2 && c2 > 0 ? c2 : 0;
      if (!st.manual) { repartir(); pintarTickets(); }
      resumen();
    });
    el.querySelector("#rp-tickets").addEventListener("input", function (ev) {
      var id = ev.target.getAttribute("data-app"); if (!id) return;
      var c2 = U.aCentavos(ev.target.value), v = D.venta(id);
      st.apps[id] = Math.max(0, Math.min(c2 || 0, D.saldoVenta(v)));
      st.manual = true; resumen();
    });
    el.querySelector("#rp-auto").onclick = function () { st.manual = false; repartir(); pintarTickets(); resumen(); };
    ui.al(el, "click", "[data-monto]", function (b) {
      var x = b.getAttribute("data-monto");
      st.monto = x === "saldo" ? Math.max(0, saldoTotal) : +x;
      el.querySelector("#rp-monto").value = U.centavosATexto(st.monto);
      st.manual = false; repartir(); pintarTickets(); resumen();
    });
    ui.al(el, "click", "[data-met]", function (b) {
      st.metodo = b.getAttribute("data-met");
      el.querySelectorAll("[data-met]").forEach(function (x) { x.classList.toggle("activo", x === b); });
      el.querySelector("#rp-ref-c").classList.toggle("oculto", st.metodo === "Efectivo");
    });
    el.querySelector("#rp-ref-c").classList.add("oculto");
    var bf = el.querySelector("#rp-afavor");
    if (bf) bf.onclick = function () {
      var t = D.aplicarAFavor(c.id);
      ui.toast("Aplicado " + U.dinero(t) + " a favor");
      m.cerrar();
      if (D.saldoCliente(c.id) > 0) registrar(op); else if (op.alTerminar) op.alTerminar(); else ui.refrescar();
    };
    if (op.ventaId) {   // desde un ticket: se propone su saldo
      var vt = D.venta(op.ventaId);
      st.monto = Math.max(0, D.saldoVenta(vt));
      el.querySelector("#rp-monto").value = st.monto ? U.centavosATexto(st.monto) : "";
    }
    repartir(); pintarTickets(); resumen();

    function guardar() {
      if (!st.monto) { ui.toast("Escriba el monto.", { tipo: "aviso" }); return false; }
      var apps = tickets.filter(function (v) { return st.apps[v.id] > 0; }).map(function (v) { return { ventaId: v.id, ticket: v.ticket, monto: st.apps[v.id] }; });
      var favor = el.querySelector("#rp-favor");
      var p;
      try {
        p = D.registrarPago({ clienteId: c.id, monto: st.monto, metodo: st.metodo, referencia: el.querySelector("#rp-ref").value.trim(),
          nota: el.querySelector("#rp-nota").value.trim(), aplicaciones: apps, aFavor: favor ? favor.checked : false });
      } catch (e) { ui.toast(e.message, { tipo: "aviso", ms: 5000 }); return false; }
      ui.toast("Pago guardado: " + p.recibo + " · " + U.dinero(p.monto));
      setTimeout(function () {
        if (op.alTerminar) op.alTerminar(p); else ui.refrescar();
        LP.impresion.vistaPrevia({ tipo: "pago", id: p.id }, { titulo: "Recibo de pago " + p.recibo });
      }, 20);
    }
    return m;
  }
  LP.pagosUI = { registrar: registrar };

  /* ------------------------------------------------------------------ */
  LP.pantallas.pagos = {
    render: function (el, args) {
      if (args[0] === "recibo" && args[1]) return reciboPago(el, args[1]);
      principal(el);
    }
  };

  function principal(el) {
    var deudores = [], cartera = 0, afavor = 0, conFavor = [];
    D.clientes().forEach(function (c) {
      var s = D.saldoCliente(c.id), f = D.aFavorCliente(c.id);
      if (s > 0) { cartera += s; deudores.push({ c: c, s: s, d: D.antiguedadCliente(c.id), n: D.ventasConSaldo(c.id).length }); }
      if (f > 0) { afavor += f; conFavor.push({ c: c, f: f, abiertos: D.ventasConSaldo(c.id).length }); }
    });
    deudores.sort(function (a, b) { return b.d - a.d || b.s - a.s; });
    ui.encabezado("Pagos y Cobros", deudores.length + " " + LP.voc("cliente", { plural: true }) + " con saldo", LP.permisos.puede("cobro:registrar") ? '<button type="button" class="btn btn-primario" data-a="registrar">' + IC.pagos + "Registrar pago</button>" : "",
      function (b, a) { if (a === "registrar") registrar({}); });
    var vencido = deudores.filter(function (x) { return x.d > 30; }).reduce(function (s, x) { return s + x.s; }, 0);
    var h = '<div class="rejilla r3"><div class="tarjeta indicador"><span class="etq">Cartera total (por cobrar)</span><span class="valor rojo">' + U.dinero(cartera) + '</span><span class="det">' + deudores.length + " clientes</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">Vencido (más de 30 días)</span><span class="valor' + (vencido ? " rojo" : "") + '">' + U.dinero(vencido) + "</span></div>" +
      '<div class="tarjeta indicador"><span class="etq">Saldo a favor de clientes</span><span class="valor verde">' + U.dinero(afavor) + "</span></div></div>";
    h += '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>Clientes con saldo (más viejo primero)</h3><span class="sub">Verde &lt; 7 días · Ámbar 7–30 · Rojo &gt; 30</span></div>' +
      (deudores.length ? '<div class="lista-filas">' + deudores.map(function (x) {
        return '<div class="fila-lista"><div class="crece"><a class="nombre-fila" href="#/clientes/' + esc(x.c.id) + '">' + esc(x.c.nombre) + '</a><div class="sub">' + esc(x.c.direccion) + " · " + U.plural(x.n, "ticket", "tickets") + "</div>" + semaforo(x.d) + "</div>" +
          '<span class="rojo negrita num" style="font-size:18px">' + U.dinero(x.s) + '</span>' + (LP.permisos.puede("cobro:registrar") && D.ventasCobrables(x.c.id).length ? '<button type="button" class="btn btn-ok" data-cobrar="' + esc(x.c.id) + '">Cobrar</button>' : "") + '</div>';
      }).join("") + "</div>" : ui.vacio("Nadie debe", "Cuando una venta quede con saldo, el cliente aparecerá aquí.")) + "</div>";
    if (conFavor.length) {
      h += '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>Clientes con saldo a favor</h3><span class="sub">Pagos sin aplicar o de tickets anulados</span></div><div class="lista-filas">' +
        conFavor.map(function (x) {
          return '<div class="fila-lista"><div class="crece"><a class="nombre-fila" href="#/clientes/' + esc(x.c.id) + '">' + esc(x.c.nombre) + '</a><div class="sub">' +
            (x.abiertos ? U.plural(x.abiertos, "ticket abierto", "tickets abiertos") : "Sin tickets abiertos") + '</div></div><span class="verde negrita num" style="font-size:18px">A favor ' + U.dinero(x.f) + "</span>" +
            (x.abiertos ? '<button type="button" class="btn btn-azul" data-afavor="' + esc(x.c.id) + '">Aplicar</button>' : "") + "</div>";
        }).join("") + "</div></div>";
    }
    h += '<div class="tarjeta mt"><div class="tarjeta-cab"><h3>Historial de pagos</h3></div>' +
      '<div class="buscador">' + IC.buscar + '<input type="search" id="ph-q" placeholder="Buscar cliente, recibo o referencia…" value="' + esc(fh.q) + '"></div>' +
      '<div class="chips mt-s" id="ph-f"><select class="chip" data-f="metodo" aria-label="Método">' + ui.opciones(METODOS, fh.metodo, "Método: todos") + "</select>" +
      '<label class="chip">Desde <input type="date" data-f="desde" value="' + esc(fh.desde) + '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip">Hasta <input type="date" data-f="hasta" value="' + esc(fh.hasta) + '" style="border:0;background:transparent;min-height:40px"></label>' +
      '<label class="chip"><input type="checkbox" data-f="anulados"' + (fh.anulados ? " checked" : "") + ' style="width:20px;height:20px"> Ver anulados</label></div><div id="ph-lista" class="mt"></div></div>';
    el.innerHTML = h;
    function pintarHist() {
      var r = D.pagos().filter(function (p) {
        var d = U.fechaClave(p.fecha);
        if (!fh.anulados && p.anulado) return false;
        if (fh.metodo && p.metodo !== fh.metodo) return false;
        if (fh.desde && d < fh.desde) return false;
        if (fh.hasta && d > fh.hasta) return false;
        return U.coincide([p.recibo, p.cliente.nombre, p.referencia, p.nota, p.metodo].join(" "), fh.q);
      }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
      var trozo = r.slice(pagH * POR_PAGINA, (pagH + 1) * POR_PAGINA);
      el.querySelector("#ph-lista").innerHTML = r.length ? '<div class="tabla-env"><table class="tabla"><thead><tr><th>Recibo</th><th>Cliente</th><th class="ocultar-movil">Fecha</th><th>Método</th><th class="num">Monto</th></tr></thead><tbody>' +
        trozo.map(function (p) {
          return '<tr class="clic" data-pago="' + esc(p.id) + '"><td class="negrita">' + esc(p.recibo) + ui.provisional(p.reciboProvisional) + (p.demo ? ' <span class="insignia neutro">DEMO</span>' : "") + '</td><td><div class="nombre-fila">' + esc(p.cliente.nombre) + '</div><div class="sub">' +
            esc(p.aplicaciones.map(function (a) { return "#" + a.ticket; }).join(", ")) + '</div></td><td class="ocultar-movil">' + esc(U.fechaHora(p.fecha)) + "</td><td>" + esc(p.metodo) + (p.referencia ? '<div class="sub">' + esc(p.referencia) + "</div>" : "") + "</td>" +
            '<td class="num">' + (p.anulado ? ui.insignia("Anulado", "neutro") + ' <s class="terc">' + U.dinero(p.monto) + "</s>" : '<span class="verde negrita">' + U.dinero(p.monto) + "</span>") + "</td></tr>";
        }).join("") + "</tbody></table></div>" + LP.comun.paginador(pagH, r.length, POR_PAGINA) : ui.vacio("Sin pagos", "Los pagos registrados aparecen aquí.");
    }
    el.querySelector("#ph-q").addEventListener("input", U.debounce(function (ev) { fh.q = ev.target.value; pagH = 0; pintarHist(); }, 150));
    el.querySelector("#ph-f").addEventListener("change", function (ev) {
      var f = ev.target.getAttribute("data-f"); if (!f) return;
      fh[f] = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value; pagH = 0; pintarHist();
    });
    ui.al(el, "click", "[data-cobrar]", function (b) { registrar({ clienteId: b.getAttribute("data-cobrar") }); });
    ui.al(el, "click", "[data-afavor]", function (b) {
      var id = b.getAttribute("data-afavor");
      var t = D.aplicarAFavor(id);
      ui.toast("Aplicado " + U.dinero(t) + " a favor de " + D.cliente(id).nombre);
      ui.refrescar();
    });
    ui.al(el, "click", "tr[data-pago]", function (tr) { ui.ir("pagos/recibo/" + tr.getAttribute("data-pago")); });
    ui.al(el, "click", "[data-pagina]", function (b) { pagH = +b.getAttribute("data-pagina"); pintarHist(); });
    pintarHist();
  }

  function reciboPago(el, id) {
    var p = D.pago(id);
    if (!p) { ui.encabezado("Recibo", ""); el.innerHTML = '<div class="tarjeta">' + ui.vacio("No se encontró el pago", "", '<a class="btn" href="#/pagos">Volver</a>') + "</div>"; return; }
    ui.encabezado("Recibo " + p.recibo, U.fechaHora(p.fecha) + " · " + p.metodo + (p.anulado ? " · ANULADO" : ""), '<a class="btn btn-secundario" href="#/pagos">' + IC.atras + "Pagos</a>");
    el.innerHTML = (p.reciboProvisional ? '<div class="aviso-caja aviso mb">' + IC.alerta + "<span>Recibo provisional: este número es de este dispositivo. Routero asigna el definitivo cuando haya conexión; el recibo impreso ahora dice “provisional”.</span></div>" : "") + (p.anulado ? '<div class="aviso-caja peligro mb">' + IC.alerta + "<span>Pago ANULADO el " + esc(U.fechaHora(p.anuladoEn)) + (p.motivoAnulacion ? " · " + esc(p.motivoAnulacion) : "") + ". Los tickets volvieron a deber ese monto.</span></div>" : "") +
      '<div class="grupo-botones mb"><button type="button" class="btn btn-primario" data-a="ver">' + IC.imprimir + "Ver / imprimir recibo</button>" +
      (!p.anulado ? '<button type="button" class="btn btn-peligro-borde" data-a="anular">Anular pago</button>' : "") + "</div>" +
      '<div class="rejilla r2"><div class="tarjeta"><div class="indicador" style="min-height:0"><span class="etq">Monto</span><span class="valor verde">' + U.dinero(p.monto) + "</span></div>" +
      '<dl class="ficha-datos mt"><dt>Cliente</dt><dd><a href="#/clientes/' + esc(p.clienteId) + '">' + esc(p.cliente.nombre) + "</a></dd><dt>Método</dt><dd>" + esc(p.metodo) + "</dd>" +
      (p.referencia ? "<dt>Referencia</dt><dd>" + esc(p.referencia) + "</dd>" : "") + (p.nota ? "<dt>Nota</dt><dd>" + esc(p.nota) + "</dd>" : "") +
      "<dt>Vendedor</dt><dd>" + esc(p.vendedor || "—") + "</dd>" + (p.cambio ? "<dt>Recibido / cambio</dt><dd>" + U.dinero(p.recibido) + " / " + U.dinero(p.cambio) + "</dd>" : "") + "</dl></div>" +
      '<div class="tarjeta"><h3>Aplicado a</h3><div class="lista-filas mt-s">' + (p.aplicaciones.length ? p.aplicaciones.map(function (a) {
        return '<a class="fila-lista" href="#/ventas/' + esc(a.ventaId) + '"><span class="crece negrita">Ticket #' + a.ticket + ui.provisional((D.venta(a.ventaId) || {}).ticketProvisional) + '</span><span class="num negrita">' + U.dinero(a.monto) + "</span></a>";
      }).join("") : '<p class="sub">Sin tickets (a favor del cliente).</p>') + "</div>" +
      (p.monto > p.aplicaciones.reduce(function (s, a) { return s + a.monto; }, 0) ? '<p class="verde negrita mt-s">A favor: ' + U.dinero(p.monto - p.aplicaciones.reduce(function (s, a) { return s + a.monto; }, 0)) + "</p>" : "") + "</div></div>";
    ui.al(el, "click", "[data-a]", function (b) {
      if (b.getAttribute("data-a") === "ver") LP.impresion.vistaPrevia({ tipo: "pago", id: p.id });
      else ui.confirmar("Se anulará el pago " + p.recibo + " de " + U.dinero(p.monto) + ". Los tickets volverán a deber ese monto. El número de recibo no se vuelve a usar.", { titulo: "Anular pago", textoSi: "Sí, anular", peligro: true })
        .then(function (si) { if (si) { D.anularPago(p.id); ui.toast("Pago anulado"); ui.refrescar(); } });
    });
  }
})();
