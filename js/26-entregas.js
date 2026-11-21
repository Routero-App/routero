/* =====================================================================
   26-entregas.js — Entregas por día y camión
   Rutas: #/entregas y #/entregas/chofer (fecha=YYYY-MM-DD opcional)
   Estados: pendiente → en_camino → entregado | no_entregado (reponer otro día)
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos, IC = LP.ui.IC;
  var fecha = null, zona = "", camionChofer = "";

  LP.pantallas.entregas = {
    render: function (el, args, q) {
      el.modoChofer = args[0] === "chofer";
      var fechaRuta = q.fecha && /^\d{4}-\d{2}-\d{2}$/.test(q.fecha) ? q.fecha : "";
      if (el.modoChofer) el.fechaChofer = fechaRuta || U.hoy();
      else if (fechaRuta) fecha = fechaRuta;
      if (!fecha) fecha = U.proximoDiaHabil(U.hoy());
      pintar(el);
    }
  };

  function pintar(el) {
    var cfg = D.config();
    if (el.modoChofer) {
      pintarChofer(el, cfg.camiones || []);
      enlazar(el);
      return;
    }
    var todas = D.ventas().filter(function (v) { return v.tipo === "venta" && v.estado !== "anulada" && v.entrega && v.entrega.fecha === fecha; });
    var entregadas = todas.filter(function (v) { return v.entrega.estado === "entregado"; }).length;
    var zonasDia = cfg.zonas.filter(function (z) { return D.zonaSaleEseDia(z, fecha); });
    ui.encabezado("Entregas", U.fechaLarga(fecha) + " · " + U.plural(todas.length, LP.voc("pedido"), LP.voc("pedido", { plural: true })) + " · " + U.plural(entregadas, "entregado", "entregados") +
      (!U.esDiaReparto(fecha) ? " · No se reparte este día" : " · Zonas del día: " + (zonasDia.join(", ") || "ninguna")));
    var hoy = U.hoy();
    var h = '<div class="fila mb">' +
      '<button type="button" class="btn" data-a="dia" data-d="-1" aria-label="Día anterior">' + IC.atras + "</button>" +
      '<input type="date" class="entrada" id="en-fecha" value="' + esc(fecha) + '" style="width:auto" aria-label="Fecha de reparto">' +
      '<button type="button" class="btn" data-a="dia" data-d="1" aria-label="Día siguiente" style="transform:scaleX(-1)">' + IC.atras + "</button>" +
      '<button type="button" class="btn' + (fecha === hoy ? " btn-azul" : "") + '" data-a="hoy">Hoy</button>' +
      '<button type="button" class="btn' + (fecha === U.proximoDiaHabil(hoy) ? " btn-azul" : "") + '" data-a="proximo">Próximo reparto</button>' +
      '<select class="chip" id="en-zona" aria-label="Zona">' + ui.opciones(cfg.zonas, zona, "Zona: todas") + '</select>' +
      '<a class="btn" href="#/entregas/chofer">' + IC.camion + "Modo " + esc(LP.voc("chofer")) + "</a></div>";

    var grupos = (cfg.camiones || []).map(function (c) { return { id: c.id, nombre: c.nombre, capacidad: c.capacidad }; });
    grupos.push({ id: "", nombre: "Sin asignar", capacidad: 0 });
    h += '<div class="columnas-camiones">' + grupos.map(function (g) {
      var paradas = D.paradas(fecha, g.id);
      if (!g.id && !paradas.length) return "";
      var cajas = paradas.reduce(function (s, v) { return s + D.cajasVenta(v); }, 0);
      var cobrar = paradas.reduce(function (s, v) { return s + Math.max(0, D.saldoVenta(v)); }, 0);
      var visibles = paradas.filter(function (v) { return !zona || v.cliente.zona === zona; });
      var pasado = g.capacidad && cajas > g.capacidad;
      return '<div class="tarjeta" data-camion="' + esc(g.id) + '"><div class="tarjeta-cab"><h3>' + IC.camion + " " + esc(g.nombre) + "</h3>" +
        ui.insignia(U.plural(paradas.length, "parada", "paradas"), "neutro") + "</div>" +
        (g.id ? '<div class="fila-entre sub"><span>Cajas: <b class="num' + (pasado ? " rojo" : "") + '">' + cajas + " / " + g.capacidad + "</b>" + (pasado ? ' <span class="rojo negrita">· se pasa por ' + (cajas - g.capacidad) + "</span>" : "") + "</span><span>Cobrar: <b class=\"num\">" + U.dinero(cobrar) + "</b></span></div>" +
          '<div class="barra-progreso mt-s' + (pasado ? " pasado" : cajas > g.capacidad * 0.9 ? " casi" : "") + '"><div style="width:' + Math.min(100, g.capacidad ? cajas * 100 / g.capacidad : 0) + '%"></div></div>' +
          '<div class="grupo-botones mt"><button type="button" class="btn btn-chico" data-a="ruta" data-c="' + esc(g.id) + '"' + (paradas.length ? "" : " disabled") + ">" + IC.imprimir + "Hoja de ruta</button>" +
          '<button type="button" class="btn btn-chico" data-a="ruta-carta" data-c="' + esc(g.id) + '"' + (paradas.length ? "" : " disabled") + ">Ruta en hoja carta</button>" +
          '<button type="button" class="btn btn-chico" data-a="carga" data-c="' + esc(g.id) + '"' + (paradas.length ? "" : " disabled") + ">" + IC.inventario + "Lista de carga</button>" +
          '<button type="button" class="btn btn-chico" data-a="carga-carta" data-c="' + esc(g.id) + '"' + (paradas.length ? "" : " disabled") + ">Carga en hoja carta</button></div>"
          : '<p class="sub">Pedidos de este día sin camión: asígnelos.</p>') +
        '<div class="mt">' + (visibles.length ? visibles.map(function (v) { return parada(v, paradas.indexOf(v), paradas.length); }).join("") :
          '<p class="sub">' + (paradas.length ? "Ninguna parada de la zona elegida." : "Sin pedidos para este camión.") + "</p>") + "</div></div>";
    }).join("") + "</div>";
    if (!todas.length) h += '<div class="tarjeta mt">' + ui.vacio("No hay entregas este día", "Los pedidos guardados en el Punto de Venta aparecen aquí según su fecha de entrega.", '<a class="btn btn-primario" href="#/pos/nueva">Nueva venta</a>') + "</div>";
    el.innerHTML = h;
    enlazar(el);
  }

  // Preferencias de presentación: no conceden permisos ni cambian el orden guardado.
  function vistaRuta() {
    return LP.pers.vistaRuta();       // personalización de la empresa; con config.vistas.ruta de antes como respaldo
  }
  function campoRuta(modoChofer, k) { return !modoChofer || vistaRuta().campos[k]; }
  function listaChofer(paradas, vista) {
    if (vista.modo !== "zona") return paradas;
    var zonas = D.config().zonas || [];
    // El orden de zonas de la empresa manda; zonas desconocidas al final, sin alterar las paradas de cada zona.
    return paradas.map(function (v, i) { return { venta: v, orden: i, zona: String(v.cliente.zona || "") }; }).sort(function (a, b) {
      var ai = zonas.indexOf(a.zona), bi = zonas.indexOf(b.zona);
      if (ai < 0) ai = zonas.length;
      if (bi < 0) bi = zonas.length;
      return ai - bi || a.zona.localeCompare(b.zona) || a.orden - b.orden;
    }).map(function (x) { return x.venta; });
  }
  function pintarChofer(el, camiones) {
    var fechaRuta = el.fechaChofer;
    if (!camiones.some(function (c) { return c.id === camionChofer; })) camionChofer = camiones.length ? camiones[0].id : "";
    var paradas = camionChofer ? D.paradas(fechaRuta, camionChofer) : [];
    var vista = vistaRuta(), cfg = D.config();
    var camionActual = camiones.filter(function (c) { return c.id === camionChofer; })[0] || null;      // para las bases de salida y estacionamiento
    paradas = listaChofer(paradas, vista);
    var entregadas = paradas.filter(function (v) { return v.entrega.estado === "entregado"; }).length;
    ui.encabezado("Modo " + LP.voc("chofer"), U.fechaLarga(fechaRuta) + " · " + entregadas + " de " + U.plural(paradas.length, "parada entregada", "paradas entregadas"));
    el.innerHTML = '<div class="fila mb"><a class="btn" href="#/entregas">' + IC.atras + 'Entregas</a>' +
      '<input type="date" class="entrada" id="en-fecha" value="' + esc(fechaRuta) + '" style="width:auto" aria-label="Fecha de reparto">' +
      '<a class="btn' + (fechaRuta === U.hoy() ? " btn-azul" : "") + '" href="#/entregas/chofer">Hoy</a>' +
      '<select class="chip" id="en-camion-chofer" aria-label="' + esc(LP.voc("vehiculo", { mayus: true })) + '"' + (camiones.length ? "" : " disabled") + '>' +
      ui.opciones(camiones.map(function (c) { return { v: c.id, t: c.nombre }; }), camionChofer, camiones.length ? undefined : "Sin " + LP.voc("vehiculo", { plural: true })) + '</select></div>' +
      '<div class="tarjeta" data-ruta-vista="' + vista.modo + '">' + (paradas.length && LP.bases ? LP.bases.tarjetaRuta(cfg, camionActual, "salida") : "") + (paradas.length ? paradas.map(function (v, i) {
        var z = String(v.cliente.zona || ""), anterior = i ? String(paradas[i - 1].cliente.zona || "") : null;
        var cabecera = vista.modo === "zona" && z !== anterior ? '<h3 class="mt" data-ruta-zona>' + esc(z || "Sin zona") + "</h3>" : "";
        return cabecera + parada(v, i, paradas.length, true);
      }).join("") + (LP.bases ? LP.bases.tarjetaRuta(cfg, camionActual, "estacionamiento") : "") :
        ui.vacio(camiones.length ? "Sin paradas asignadas" : "Sin camiones", camiones.length ?
          "Elija otro día o camión para ver sus paradas." : "Agregue " + LP.voc("vehiculo", { art: "un" }) + " en Configuración.")) + "</div>";
  }

  function parada(v, i, n, modoChofer) {
    var c = D.cliente(v.clienteId) || {};
    var saldo = Math.max(0, D.saldoVenta(v));
    var e = v.entrega.estado;
    var avisos = [c.avisoChofer, c.horaRecibir ? "Recibe: " + c.horaRecibir : "", v.entrega.nota].filter(Boolean);
    var mapa = campoRuta(modoChofer, "direccion") && v.cliente.direccion ? '<a class="btn btn-chico" target="_blank" rel="noopener" href="' + esc(LP.comun.urlMapa(v.cliente)) + '">' + IC.mapa + "Mapa</a>" : "";
    var botones = "";
    if (e === "pendiente") botones += '<button type="button" class="btn btn-chico btn-azul" data-a="estado" data-e="en_camino">En camino</button>';
    if (e === "pendiente" || e === "en_camino") botones += '<button type="button" class="btn btn-chico btn-ok" data-a="entregado">' + IC.check + 'Entregado</button><button type="button" class="btn btn-chico btn-peligro-borde" data-a="no-entregado">No entregado</button>';
    if (e === "entregado") botones += (modoChofer ? "" : '<button type="button" class="btn btn-chico" data-a="estado" data-e="pendiente">Deshacer entrega</button>') + (saldo > 0 && LP.permisos.puedeCobrar(v) ? '<button type="button" class="btn btn-chico btn-ok" data-a="cobrar">Cobrar ' + (campoRuta(modoChofer, "saldo") ? U.dinero(saldo) : "") + "</button>" : "");
    if (!modoChofer && e === "no_entregado") botones += '<button type="button" class="btn btn-chico btn-azul" data-a="reponer">Reponer otro día</button>';
    var nombre = "#" + esc(v.ticket) + ui.provisional(v.ticketProvisional) + " · " + esc(v.cliente.nombre);
    return '<div class="parada ' + esc(e) + '" data-v="' + esc(v.id) + '"><div class="fila" style="flex-wrap:nowrap;align-items:flex-start">' +
      '<span class="parada-num">' + (i + 1) + '</span><div style="flex:1;min-width:0"><div class="fila-entre">' +
      (modoChofer ? '<strong>' + nombre + '</strong>' : '<a class="nombre-fila" href="#/ventas/' + esc(v.id) + '">' + nombre + "</a>") +
      ui.insigniaEntrega(e) + "</div>" +
      '<div class="sub">' + [
        campoRuta(modoChofer, "direccion") ? v.cliente.direccion : "",
        v.cliente.zona,
        campoRuta(modoChofer, "telefono") ? v.cliente.telefono : ""
      ].filter(Boolean).map(esc).join(" · ") + "</div>" +
      '<div class="fila mt-s"><span><b class="num">' + D.cajasVenta(v) + "</b> cajas</span>" + (campoRuta(modoChofer, "saldo") ? '<span>A cobrar: <b class="num' + (saldo > 0 ? " rojo" : " verde") + '">' + (saldo > 0 ? U.dinero(saldo) : "Pagado") + "</b></span>" : "") + "</div>" +
      (modoChofer && campoRuta(true, "productos") ? '<ul class="sub mt-s" data-ruta-productos>' + (v.lineas || []).map(function (l) {
        return "<li>" + esc(l.descripcion || "Producto") + " · " + esc(U.plural(l.cajas, "caja", "cajas")) + "</li>";
      }).join("") + "</ul>" : "") +
      (campoRuta(modoChofer, "notas") && avisos.length ? '<div class="aviso-caja aviso mt-s" style="padding:8px 10px">' + IC.alerta + "<span>" + esc(avisos.join(" · ")) + "</span></div>" : "") +
      (v.entrega.recibidoPor ? '<div class="sub mt-s">Recibió: ' + esc(v.entrega.recibidoPor) + (v.entrega.entregadoEn ? " · " + esc(U.hora(v.entrega.entregadoEn)) : "") + "</div>" : "") +
      "</div></div>" +
      '<div class="grupo-botones mt-s">' + (modoChofer ? mapa : "") + botones + "</div>" +
      (modoChofer ? "" : '<div class="fila mt-s"><button type="button" class="btn-icono" data-a="subir" aria-label="Subir parada"' + (i === 0 ? " disabled" : "") + ">" + IC.arriba + "</button>" +
      '<button type="button" class="btn-icono" data-a="bajar" aria-label="Bajar parada"' + (i === n - 1 ? " disabled" : "") + ">" + IC.abajo + "</button>" +
      '<select class="chip" data-a-cambio="camion" aria-label="Mover de ' + esc(LP.voc("vehiculo")) + '" style="min-height:44px">' + ui.opciones([{ v: "", t: "Sin asignar" }].concat((D.config().camiones || []).map(function (c) { return { v: c.id, t: c.nombre }; })), v.entrega.camionId || "") + "</select>" +
      '<button type="button" class="btn btn-chico" data-a="fecha">Cambiar fecha</button>' +
      mapa + "</div>") + "</div>";
  }

  function enlazar(el) {
    el.querySelector("#en-fecha").addEventListener("change", function (ev) {
      if (!ev.target.value) return;
      if (el.modoChofer) ui.ir("entregas/chofer?fecha=" + encodeURIComponent(ev.target.value));
      else { fecha = ev.target.value; pintar(el); }
    });
    if (el.modoChofer) {
      el.querySelector("#en-camion-chofer").addEventListener("change", function (ev) { camionChofer = ev.target.value; pintar(el); });
    } else {
      el.querySelector("#en-zona").addEventListener("change", function (ev) { zona = ev.target.value; pintar(el); });
    }
    // Los oyentes delegados se ponen una sola vez por contenedor (pintar() se llama muchas veces).
    if (el._enlazado) return;
    el._enlazado = true;
    el.addEventListener("change", function (ev) {
      if (ev.target.getAttribute("data-a-cambio") !== "camion") return;
      var id = ev.target.closest("[data-v]").getAttribute("data-v");
      D.actualizarEntrega(id, { camionId: ev.target.value });
      ui.toast("Movido a " + ui.nombreCamion(ev.target.value));
      pintar(el);
    });
    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a");
      var cont = b.closest("[data-v]"), id = cont ? cont.getAttribute("data-v") : null;
      var v = id ? D.venta(id) : null;
      if (a === "dia") {
        var d = +b.getAttribute("data-d"), f = U.sumarDias(fecha, d);
        for (var g = 0; g < 8 && !U.esDiaReparto(f); g++) f = U.sumarDias(f, d);
        fecha = f; pintar(el);
      } else if (a === "hoy") { fecha = U.hoy(); pintar(el); }
      else if (a === "proximo") { fecha = U.proximoDiaHabil(U.hoy()); pintar(el); }
      else if (a === "ruta") LP.impresion.vistaPrevia({ tipo: "ruta", fecha: fecha, camionId: b.getAttribute("data-c") });
      else if (a === "carga") LP.impresion.vistaPrevia({ tipo: "carga", fecha: fecha, camionId: b.getAttribute("data-c") });
      else if (a === "ruta-carta") LP.impresion.rutaCarta(fecha, b.getAttribute("data-c"));
      else if (a === "carga-carta") LP.impresion.cargaCarta(fecha, b.getAttribute("data-c"));
      else if (a === "subir" || a === "bajar") { D.moverParada(id, a === "subir" ? -1 : 1); pintar(el); }
      else if (a === "estado") { D.actualizarEntrega(id, { estado: b.getAttribute("data-e") }); ui.toast(ui.ESTADOS_ENTREGA[b.getAttribute("data-e")][0]); pintar(el); }
      else if (a === "entregado") marcarEntregado(el, v);
      else if (a === "no-entregado") noEntregado(el, v);
      else if (a === "reponer" || a === "fecha") cambiarFecha(el, v, a === "reponer");
      else if (a === "cobrar") LP.pagosUI.registrar({ clienteId: v.clienteId, ventaId: v.id, alTerminar: function () { pintar(el); } });
    });
  }

  function marcarEntregado(el, v) {
    var saldo = Math.max(0, D.saldoVenta(v));
    var firmaNueva = null, nombreFirma = "";
    function confirmarEntrega(modalEl, cobrar) {
      var quien = modalEl.querySelector("#me-quien").value.trim();
      D.actualizarEntrega(v.id, { estado: "entregado", recibidoPor: quien });
      if (firmaNueva) { v.firma = firmaNueva; v.firmaNombre = nombreFirma || quien; D.guardarVenta(v); }
      ui.toast("Ticket #" + v.ticket + " entregado");
      pintar(el);
      if (cobrar) setTimeout(function () { LP.pagosUI.registrar({ clienteId: v.clienteId, ventaId: v.id, alTerminar: function () { pintar(el); } }); }, 30);
    }
    var botones = [{ texto: "Cancelar" }, { texto: "Marcar entregado", clase: saldo > 0 ? "" : "btn-ok", accion: function (m) { confirmarEntrega(m, false); } }];
    if (saldo > 0 && LP.permisos.puedeCobrar(v)) botones.push({ texto: "Entregado y cobrar ahora", clase: "btn-ok", accion: function (m) { confirmarEntrega(m, true); } });
    var md = ui.modal({
      titulo: "Entregar ticket #" + v.ticket,
      html: '<p class="negrita">' + esc(v.cliente.nombre) + '</p><p class="sub">' +
        (campoRuta(el.modoChofer, "direccion") ? esc(v.cliente.direccion) + " · " : "") +
        U.plural(D.cajasVenta(v), "caja", "cajas") +
        (campoRuta(el.modoChofer, "saldo") ? " · " + (saldo > 0 ? "A cobrar " + U.dinero(saldo) : "Pagado") : "") + "</p>" +
        '<div class="campo mt"><label for="me-quien">¿Quién recibió?</label><input id="me-quien" data-autofocus placeholder="Nombre"></div>' +
        '<div class="fila mt"><button type="button" class="btn" id="me-firma">' + IC.firma + 'Firma (opcional)</button><span class="sub" id="me-firma-ok">' + (v.firma ? "Ya tiene firma" : "") + "</span></div>",
      botones: botones
    });
    md.el.querySelector("#me-firma").onclick = function () {
      LP.comun.firma({ nombre: md.el.querySelector("#me-quien").value, alConfirmar: function (png, nombre) {
        firmaNueva = png; nombreFirma = nombre;
        md.el.querySelector("#me-firma-ok").textContent = "Firma lista ✓";
        if (nombre && !md.el.querySelector("#me-quien").value) md.el.querySelector("#me-quien").value = nombre;
      } });
    };
  }

  function noEntregado(el, v) {
    ui.modal({
      titulo: "No se entregó el ticket #" + v.ticket,
      html: '<div class="campo"><label for="ne-nota">¿Qué pasó?</label><input id="ne-nota" data-autofocus placeholder="Ej.: estaba cerrado"></div>' +
        '<div class="campo mt"><label for="ne-fecha">Reponer el día (opcional)</label><input type="date" id="ne-fecha" value="' + esc(D.proximoRepartoZona(v.cliente.zona, v.entrega.fecha)) + '"><span class="ayuda">Si elige fecha, el pedido pasa a ese día como pendiente.</span></div>',
      botones: [{ texto: "Cancelar" },
        { texto: "Solo marcar No entregado", accion: function (m) { D.actualizarEntrega(v.id, { estado: "no_entregado", nota: m.querySelector("#ne-nota").value.trim() }); ui.toast("Marcado: No entregado"); pintar(el); } },
        { texto: "Reponer ese día", clase: "btn-primario", accion: function (m) {
          var f = m.querySelector("#ne-fecha").value;
          if (!f) { ui.toast("Elija la fecha.", { tipo: "aviso" }); return false; }
          D.actualizarEntrega(v.id, { estado: "pendiente", fecha: f, nota: "No entregado el " + U.fechaCorta(v.entrega.fecha) + (m.querySelector("#ne-nota").value.trim() ? ": " + m.querySelector("#ne-nota").value.trim() : "") });
          ui.toast("Repuesto para el " + U.fechaLarga(f)); pintar(el);
        } }]
    });
  }

  function cambiarFecha(el, v, reponer) {
    ui.modal({
      titulo: (reponer ? "Reponer" : "Cambiar fecha de") + " ticket #" + v.ticket,
      html: '<div class="campo"><label for="cf-fecha">Nueva fecha de entrega</label><input type="date" id="cf-fecha" value="' + esc(reponer ? D.proximoRepartoZona(v.cliente.zona, v.entrega.fecha) : v.entrega.fecha) + '"></div><div id="cf-aviso"></div>',
      botones: [{ texto: "Cancelar" }, { texto: "Guardar fecha", clase: "btn-primario", accion: function (m) {
        var f = m.querySelector("#cf-fecha").value;
        if (!f) return false;
        var cambios = { fecha: f };
        if (reponer) cambios.estado = "pendiente";
        D.actualizarEntrega(v.id, cambios);
        ui.toast("Entrega pasada al " + U.fechaLarga(f) + (D.zonaSaleEseDia(v.cliente.zona, f) ? "" : " (la zona no sale ese día)"), { tipo: D.zonaSaleEseDia(v.cliente.zona, f) ? "ok" : "aviso" });
        pintar(el);
      } }]
    });
  }
})();
