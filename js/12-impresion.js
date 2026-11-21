/* =====================================================================
   12-impresion.js — Puente entre las pantallas y LP.recibo (LP.impresion)
   - Arma las líneas de cada documento (venta, pago, hoja de ruta, lista de
     carga, página de prueba) con los datos de LP.datos.
   - Vista previa "papel térmico" con selector 3″ / 4″ y botón Imprimir.
   - Regreso de Star PassPRNT: muestra "Impreso ✓" o el error con Reintentar.
   - Hoja carta (impresora normal) para ruta, carga y faltantes.
   Un "documento" se describe así:
     { tipo:"venta", id } | { tipo:"pago", id } | { tipo:"ruta", fecha, camionId }
     | { tipo:"carga", fecha, camionId } | { tipo:"prueba" }
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.impresion = (function () {
  "use strict";
  var U = LP.util, ui = LP.ui, D = LP.datos;

  /** Copia de la configuración con el papel elegido (no cambia la guardada). */
  function cfgConPapel(papel) {
    var c = U.clonar(D.config());
    if (papel) c.impresion.papel = String(papel);
    return c;
  }
  function colsDe(cfg) { return LP.recibo.columnas(cfg); }
  function puntosDe(cfg) {
    var p = cfg.impresion.papel;
    return (cfg.impresion.puntos && cfg.impresion.puntos[p]) || (p === "4" ? 832 : 576);
  }

  /* ---------------- Datos de cada documento ---------------- */

  function ctxVenta(v, cfg) {
    var pagos = D.pagosDeVenta(v.id).map(function (p) {
      var a = p.aplicaciones.filter(function (x) { return x.ventaId === v.id; })[0];
      var o = { fecha: p.fecha, metodo: p.metodo, referencia: p.referencia, monto: a ? a.monto : p.monto };
      if (p.recibido) o.recibido = p.recibido;
      return o;
    });
    return { config: cfg, pagos: pagos, pagado: D.pagadoVenta(v.id), saldo: D.saldoVenta(v), cols: colsDe(cfg) };
  }

  function datosRuta(fecha, camionId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) { return c.id === camionId; })[0] || { nombre: "Sin asignar", capacidad: 0 };
    return {
      fecha: fecha, camion: { nombre: cam.nombre, capacidad: cam.capacidad },
      paradas: D.paradas(fecha, camionId).map(function (v, i) {
        var c = D.cliente(v.clienteId) || {};
        var avisos = [c.avisoChofer, c.horaRecibir ? "Recibe: " + c.horaRecibir : "", v.entrega.nota].filter(Boolean).join(" · ");
        return { orden: i + 1, ticket: v.ticket, cliente: v.cliente.nombre, direccion: v.cliente.direccion, zona: v.cliente.zona,
                 telefono: v.cliente.telefono || c.telefono || "", cajas: D.cajasVenta(v), cobrar: Math.max(0, D.saldoVenta(v)), aviso: avisos };
      })
    };
  }

  /** Suma de cajas por producto/variante de un camión en un día. */
  function datosCarga(fecha, camionId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) { return c.id === camionId; })[0] || { nombre: "Sin asignar", capacidad: 0 };
    var porVar = {}, orden = [];
    D.paradas(fecha, camionId).forEach(function (v) {
      v.lineas.forEach(function (l) {
        if (!porVar[l.varianteId]) { porVar[l.varianteId] = { descripcion: l.descripcion, cajas: 0 }; orden.push(l.varianteId); }
        porVar[l.varianteId].cajas += l.cajas;
      });
    });
    var items = orden.map(function (k) { return porVar[k]; }).sort(function (a, b) { return a.descripcion.localeCompare(b.descripcion); });
    return { fecha: fecha, camion: { nombre: cam.nombre, capacidad: cam.capacidad }, items: items,
             totalCajas: items.reduce(function (s, x) { return s + x.cajas; }, 0) };
  }

  /** Devuelve { lineas, cfg, titulo } del documento. */
  function preparar(doc, papel) {
    var cfg = cfgConPapel(papel);
    var cols = colsDe(cfg);
    if (doc.tipo === "venta") {
      var v = D.venta(doc.id);
      if (!v) throw new Error("No se encontró la venta.");
      return { cfg: cfg, lineas: LP.recibo.lineasVenta(v, ctxVenta(v, cfg)),
               titulo: v.tipo === "cotizacion" ? "Cotización " + (v.cotizacion || "") : "Ticket #" + v.ticket + (v.ticketProvisional ? " (provisional)" : "") };
    }
    if (doc.tipo === "pago") {
      var p = D.pago(doc.id);
      if (!p) throw new Error("No se encontró el pago.");
      var actual = D.saldoCliente(p.clienteId);
      var anterior = p.saldoAnterior !== undefined ? p.saldoAnterior : actual + p.monto;
      var posterior = p.saldoPosterior !== undefined ? p.saldoPosterior : actual;
      var provisionales = {};
      p.aplicaciones.forEach(function (a) { var vt = D.venta(a.ventaId); if (vt && vt.ticketProvisional) provisionales[a.ventaId] = true; });
      return { cfg: cfg, lineas: LP.recibo.lineasPago(p, { config: cfg, saldoAnterior: anterior, saldoActual: posterior, cols: cols, ticketsProvisionales: provisionales }),
               titulo: "Recibo de pago " + p.recibo + (p.reciboProvisional ? " (provisional)" : "") };
    }
    if (doc.tipo === "ruta") {
      return { cfg: cfg, lineas: LP.recibo.lineasRuta(datosRuta(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
               titulo: "Hoja de ruta · " + ui.nombreCamion(doc.camionId) };
    }
    if (doc.tipo === "carga") {
      return { cfg: cfg, lineas: LP.recibo.lineasCarga(datosCarga(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
               titulo: "Lista de carga · " + ui.nombreCamion(doc.camionId) };
    }
    return { cfg: cfg, lineas: LP.recibo.lineasPrueba({ config: cfg, cols: cols }), titulo: "Página de prueba" };
  }

  /* ---------------- Imprimir ---------------- */

  function marcaDoc(doc) {
    return [doc.tipo, doc.id || "", doc.fecha || "", doc.camionId || ""].join("~");
  }
  function docDeMarca(m) {
    var p = String(m || "").split("~");
    return { tipo: p[0], id: p[1] || undefined, fecha: p[2] || undefined, camionId: p[3] || "" };
  }
  /** URL de regreso para PassPRNT: la app + qué se imprimió + a qué pantalla volver. */
  function urlRegreso(doc, papel) {
    var base = (LP.nativo && LP.nativo.urlVuelta("imprimir")) || location.href.split("#")[0].split("?")[0];     // en la app nativa: <appId>://imprimir
    return base + "?lp_doc=" + encodeURIComponent(marcaDoc(doc)) + "&lp_papel=" + encodeURIComponent(papel || "") +
      "&lp_volver=" + encodeURIComponent((location.hash || "#/inicio").replace(/^#/, ""));
  }

  /** Imprime un documento con el método configurado. */
  function imprimir(doc, papel) {
    var x;
    try { x = preparar(doc, papel); } catch (e) { ui.avisar(e.message, "No se pudo imprimir"); return; }
    var metodo = x.cfg.impresion.metodo;
    // Dentro de un iframe sin acceso a la ventana de arriba, Star PassPRNT no puede abrirse
    // (y el intento deja el marco bloqueado en algunos navegadores): se ofrece el navegador.
    if (metodo === "passprnt" && enMarcoAislado()) {
      ofrecerNavegador(doc, papel, "La app está abierta dentro de otra página (vista previa), y desde ahí no se puede abrir Star PassPRNT. Ábrala sola (pantalla de inicio o Safari) para usar la impresora Star, o imprima ahora desde el navegador.");
      return;
    }
    var r;
    try {
      r = LP.recibo.imprimir(x.lineas, x.cfg, {
        back: urlRegreso(doc, x.cfg.impresion.papel),
        alNoAbrio: function (info) { ofrecerNavegador(doc, papel, info.mensaje); }
      });
    } catch (e) {
      r = { ok: false, error: e.message, sugerirNavegador: metodo === "passprnt" };
    }
    if (r && r.aviso) ui.toast(r.aviso, { tipo: "aviso", ms: 7000 });
    if (!r || !r.ok) {
      if (r && r.sugerirNavegador) ofrecerNavegador(doc, papel, r.error);
      else ui.avisar((r && r.error) || "No se pudo imprimir.", "No se pudo imprimir");
      return;
    }
    if (metodo === "navegador") ui.toast("Se abrió la ventana de impresión" + (r.copias > 1 ? " (" + r.copias + " copias)" : "") + ".");
    else ui.toast("Enviando a Star PassPRNT…");
  }

  /** ¿Corre dentro de un iframe cuya ventana de arriba no se puede tocar? */
  function enMarcoAislado() {
    try {
      if (window.top === window.self) return false;
      void window.top.location.href;     // lanza error si es de otro origen
      return false;
    } catch (e) { return true; }
  }

  /** Si PassPRNT no abrió: ofrece imprimir por el navegador esta vez. */
  function ofrecerNavegador(doc, papel, mensaje) {
    ui.confirmar(mensaje || "No se pudo abrir Star PassPRNT.", { titulo: "Impresora", textoSi: "Imprimir desde el navegador", textoNo: "Cerrar" })
      .then(function (si) {
        if (!si) return;
        var x = preparar(doc, papel);
        x.cfg.impresion.metodo = "navegador";
        var r = LP.recibo.imprimir(x.lineas, x.cfg, {});
        if (!r.ok) ui.avisar(r.error || "No se pudo imprimir.", "No se pudo imprimir");
      });
  }

  /* ---------------- Vista previa ---------------- */
  /**
   * Muestra el documento como papel térmico, con selector 3″/4″ e Imprimir.
   * op = { botones:[{texto, clase, accion}] (extra, a la izquierda de Imprimir), titulo, alCerrar }
   */
  function vistaPrevia(doc, op) {
    op = op || {};
    var papel = String(D.config().impresion.papel || "3");
    var x0 = preparar(doc, papel);
    var botones = [{ texto: "Cerrar" }].concat(op.botones || []).concat(!LP.pers.modulo("impresion") ? [] : [      // módulo Impresión apagado (Personalizar): el recibo se ve en pantalla, sin botón de imprimir
      { texto: "Imprimir", clase: "btn-primario", id: "vp-imprimir", accion: function () { imprimir(doc, papel); return false; } }
    ]);
    var m = ui.modal({
      titulo: op.titulo || x0.titulo, tam: "grande", alCerrar: op.alCerrar,
      html: (op.arribaHtml || "") +
        '<div class="fila-entre mb"><div class="segmentado" role="group" aria-label="Papel">' +
        '<button type="button" data-papel="3">Papel 3″</button><button type="button" data-papel="4">Papel 4″</button></div>' +
        '<span class="sub" id="vp-info"></span></div>' +
        '<div class="vista-recibo"><div class="vista-recibo-cont" id="vp-papel"></div></div>',
      botones: botones
    });
    function pintar() {
      var x = preparar(doc, papel);
      m.el.querySelectorAll("[data-papel]").forEach(function (b) { b.classList.toggle("activo", b.getAttribute("data-papel") === papel); });
      var cont = m.el.querySelector("#vp-papel");
      var pts = puntosDe(x.cfg), cols = colsDe(x.cfg);
      cont.style.width = Math.min(pts, 760) + "px";
      LP.recibo.vistaPrevia(cont, x.lineas, { puntos: pts, cols: cols });
      m.el.querySelector("#vp-info").textContent = cols + " columnas · " + pts + " puntos · " +
        (x.cfg.impresion.metodo === "passprnt" ? "Star PassPRNT" : "Navegador");
      cont.setAttribute("data-cols", cols);
    }
    ui.al(m.el, "click", "[data-papel]", function (b) { papel = b.getAttribute("data-papel"); pintar(); });
    pintar();
    return m;
  }

  /* ---------------- Regreso desde Star PassPRNT ---------------- */
  /** Se llama al arrancar: si la URL trae el resultado, lo muestra y limpia la dirección. */
  function revisarRegreso() {
    var res = null;
    try { res = LP.recibo.resultadoPassPRNT(location.href); } catch (e) { res = null; }
    var q = {};
    (location.search || "").replace(/^\?/, "").split("&").forEach(function (kv) {
      if (!kv) return; var p = kv.split("="); q[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || "").replace(/\+/g, " "));
    });
    if (!res && !q.lp_doc) return;
    var base = location.href.split("#")[0].split("?")[0];
    var volver = q.lp_volver || (location.hash || "#/inicio").replace(/^#/, "").split("&passprnt_")[0];
    try { history.replaceState(null, "", base + "#" + volver); } catch (e) { location.hash = volver; }
    if (!res) return;
    if (res.ok) { setTimeout(function () { ui.toast("Impreso ✓"); }, 300); return; }
    var doc = q.lp_doc ? docDeMarca(q.lp_doc) : null;
    setTimeout(function () {
      ui.modal({
        titulo: "No se pudo imprimir",
        html: '<div class="aviso-caja peligro">' + ui.IC.alerta + "<span>" + esc(res.mensaje) + "</span></div>",
        botones: [{ texto: "Cerrar" }].concat(doc ? [{ texto: "Reintentar", clase: "btn-primario", accion: function () { imprimir(doc, q.lp_papel); } }] : [])
      });
    }, 300);
  }

  /* ---------------- Hoja carta (impresora normal) ---------------- */
  /** Imprime un documento HTML sencillo en hoja carta mediante un iframe oculto. */
  function hojaCarta(titulo, cuerpoHtml) {
    var cfg = D.config();
    var doc = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no"><title>' + esc(titulo) + "</title>" +
      "<style>@page{size:letter;margin:12mm}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:12px;color:#000}" +
      "h1{font-size:20px;margin:0 0 4px}p{margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:8px}" +
      "th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}td.n,th.n{text-align:right;white-space:nowrap}" +
      ".pie{margin-top:16px;font-size:11px;color:#444}</style></head><body>" +
      "<h1>" + esc(titulo) + "</h1><p>" + esc(cfg.empresa.nombre) + " · " + esc(cfg.empresa.telefono) + " · Impreso " + esc(U.fechaHora(new Date().toISOString())) + "</p>" +
      cuerpoHtml + "</body></html>";
    try {
      var viejo = document.getElementById("lp-carta-iframe");
      if (viejo) viejo.parentNode.removeChild(viejo);
      var fr = document.createElement("iframe");
      fr.id = "lp-carta-iframe";
      fr.setAttribute("aria-hidden", "true");
      fr.style.cssText = "position:fixed;right:0;bottom:0;width:800px;height:10px;border:0;opacity:0;pointer-events:none;z-index:-1;";
      document.body.appendChild(fr);
      var d = fr.contentWindow.document;
      d.open(); d.write(doc); d.close();
      setTimeout(function () {
        try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { ui.avisar("No se pudo abrir la impresión.", "Impresión"); }
      }, 100);
      ui.toast("Se abrió la ventana de impresión (hoja carta).");
    } catch (e) {
      ui.avisar("No se pudo preparar la hoja: " + e.message, "Impresión");
    }
  }

  /** Hoja de ruta en hoja carta. */
  function rutaCarta(fecha, camionId) {
    var d = datosRuta(fecha, camionId);
    var cuerpo = "<p><b>" + esc(d.camion.nombre) + "</b> · " + esc(U.fechaLarga(fecha)) + " · " + d.paradas.length + " paradas · " +
      d.paradas.reduce(function (s, p) { return s + p.cajas; }, 0) + " cajas (capacidad " + (d.camion.capacidad || 0) + ")</p>" +
      "<table><tr><th>#</th><th>Ticket</th><th>Cliente / dirección</th><th>Zona</th><th class=n>Cajas</th><th class=n>Cobrar</th><th>Avisos</th><th>Firma / estado</th></tr>" +
      d.paradas.map(function (p) {
        return "<tr><td>" + p.orden + "</td><td>" + esc(p.ticket) + "</td><td><b>" + esc(p.cliente) + "</b><br>" + esc(p.direccion) +
          (p.telefono ? "<br>" + esc(p.telefono) : "") + "</td><td>" + esc(p.zona) + "</td><td class=n>" + p.cajas + "</td><td class=n>" +
          esc(U.dinero(p.cobrar)) + "</td><td>" + esc(p.aviso) + "</td><td style='width:120px'>&nbsp;</td></tr>";
      }).join("") + "</table>";
    hojaCarta("Hoja de ruta", cuerpo);
  }
  function cargaCarta(fecha, camionId) {
    var d = datosCarga(fecha, camionId);
    var cuerpo = "<p><b>" + esc(d.camion.nombre) + "</b> · " + esc(U.fechaLarga(fecha)) + " · Total " + d.totalCajas + " cajas</p>" +
      "<table><tr><th>Producto</th><th class=n>Cajas</th><th>Cargado</th></tr>" +
      d.items.map(function (it) { return "<tr><td>" + esc(it.descripcion) + "</td><td class=n>" + it.cajas + "</td><td style='width:80px'>&nbsp;</td></tr>"; }).join("") +
      "<tr><th>Total</th><th class=n>" + d.totalCajas + "</th><th></th></tr></table>";
    hojaCarta("Lista de carga", cuerpo);
  }

  return {
    preparar: preparar, imprimir: imprimir, vistaPrevia: vistaPrevia, revisarRegreso: revisarRegreso,
    hojaCarta: hojaCarta, rutaCarta: rutaCarta, cargaCarta: cargaCarta, datosRuta: datosRuta, datosCarga: datosCarga,
    ctxVenta: ctxVenta
  };
})();
