/* Panel del dueño: cifras del servidor, nunca de una descarga local parcial. */
(function () {
  "use strict";
  var ui = LP.ui, esc = LP.util.esc, activo = null;
  function numero(n) { return Number(n || 0).toLocaleString("es"); }
  function dinero(n) { return LP.util.dinero(Number(n || 0)); }
  function modulo(k, datos) {
    return (!LP.pers || LP.pers.modulo(k)) && (!datos.modulos || datos.modulos[k] !== false);
  }
  function tarjeta(t, v) { return '<div class="tarjeta"><div class="sub">' + esc(t) + '</div><div class="num">' + esc(v) + '</div></div>'; }
  function tabla(filas, clave, d) {
    var cobra = modulo("cobros", d), entrega = modulo("entregas", d);
    var h = '<h2>Por ' + esc(LP.voc(clave)) + '</h2>';
    if (!filas.length) return h + '<p class="sub">Sin movimientos en este periodo.</p>';
    h += '<div style="overflow-x:auto;max-width:100%" tabindex="0" role="region" aria-label="Resultados por ' + esc(LP.voc(clave)) + '"><table class="tabla"><thead><tr>' +
      '<th>' + esc(LP.voc(clave, { mayus: true })) + '</th><th>Ventas</th><th>Total</th><th>' + esc(LP.voc("unidad", { plural: true, mayus: true })) + '</th>' +
      (cobra ? '<th>Cobrado de estas ventas</th><th>Saldo actual</th>' : '') +
      (entrega ? '<th>Entregadas</th><th>Pendientes</th><th>Incidencias</th>' : '') + '<th>Bajo lista</th><th>Con precio especial</th><th>Con cambio manual</th>' + '</tr></thead><tbody>';
    filas.forEach(function (f) {
      h += '<tr><td>' + esc(f.nombre) + '</td><td>' + numero(f.ventas) + '</td><td>' + esc(dinero(f.total_centavos)) + '</td><td>' + numero(f.unidades) + '</td>' +
        (cobra ? '<td>' + esc(dinero(f.cobrado_centavos)) + '</td><td>' + esc(dinero(f.saldo_centavos)) + '</td>' : '') +
        (entrega ? '<td>' + numero(f.entregadas) + '</td><td>' + numero(f.pendientes) + '</td><td>' + numero(f.incidencias) + '</td>' : '') +
          '<td>' + numero(f.bajo_lista) + '</td><td>' + numero(f.precio_especial) + '</td><td>' + numero(f.cambio_manual) + '</td>' + '</tr>';
    });
    return h + '</tbody></table></div>';
  }
  function html(d) {
    var r = d.resumen, h = '<p class="sub">' + esc(d.desde) + ' a ' + esc(d.hasta) + ' · ' + esc(d.zona) + '</p><div class="rejilla r3">' +
      tarjeta("Ventas", numero(r.ventas)) + tarjeta("Total vendido", dinero(r.total_centavos)) +
      tarjeta(LP.voc("unidad", { plural: true, mayus: true }), numero(r.unidades));
    if (modulo("cobros", d)) h += tarjeta("Cobrado de estas ventas", dinero(r.cobrado_centavos)) +
      tarjeta("Saldo actual de estas ventas", dinero(r.saldo_centavos)) + tarjeta("Cobros registrados en el periodo", dinero(r.cobros_periodo_centavos));
    if (modulo("entregas", d)) h += tarjeta("Entregadas", numero(r.entregadas)) + tarjeta("Pendientes", numero(r.pendientes)) + tarjeta("Incidencias", numero(r.incidencias));
    h += '</div><p class="sub mt-s">Ventas activas por fecha de emisión, desde el inicio del periodo hasta hoy.' +
      (modulo("cobros", d) ? ' Los cobros del periodo incluyen abonos a ventas anteriores; el saldo es el pendiente actual de las ventas emitidas en el periodo.' : '') + '</p>' +
      tabla(d.vendedores || [], "vendedor", d) +
      '<p class="sub">Bajo lista cuenta ventas. Una venta puede incluir precio especial y cambio manual; las columnas pueden coincidir. Ventas antiguas pueden carecer del detalle del origen.' +
      (modulo("entregas", d) ? ' En ventas por ' + esc(LP.voc("vendedor")) + ', la entrega es su estado actual en la última ruta; pendientes incluye ventas sin ruta.' : '') + '</p>';
    if (modulo("entregas", d)) h += tabla(d.choferes || [], "chofer", d) +
      '<p class="sub">Por fecha de ruta: cada venta aparece en su última parada del periodo, aunque se haya emitido antes.' + (modulo("cobros", d) ? ' Cobrado y saldo corresponden a esas ventas; no identifican quién recibió el dinero.' : '') + '</p>';
    return h;
  }
  function sesion() { return LP.login && LP.login.sesion(); }
  function misma(a) {
    var s = sesion();
    return activo === a && a.el.isConnected && s && s.empresaId === a.empresa && s.usuarioId === a.usuario &&
      LP.permisos.puede("ver:panel") && location.hash.split("?")[0] === "#/panel";
  }
  function cerrar() {
    var a = activo;
    if (!a) return;
    activo = null; a.revision++; clearTimeout(a.reloj);
    if (a.canal) a.cliente.removeChannel(a.canal);
    if (a.auth) a.auth.unsubscribe();
    // También borra resultados al cambiar de cuenta o cerrar la sesión.
    a.el.innerHTML = "";
  }
  function render(el) {
    cerrar();
    var s = sesion(), cliente = LP.login && LP.login.cliente();
    ui.encabezado("Panel del dueño", "Ventas, cobros y entregas", '<a class="btn" href="#/inicio">Inicio</a>');
    if (!s || !cliente || !LP.permisos.puede("ver:panel")) {
      el.innerHTML = '<p role="alert">Necesita una sesión con acceso a todas las ventas.</p>'; return;
    }
    var a = activo = { el: el, cliente: cliente, empresa: s.empresaId, usuario: s.usuarioId, periodo: "hoy", revision: 0 };
    el.innerHTML = '<div class="fila"><label>Periodo <select id="panel-periodo"><option value="hoy">Hoy</option><option value="semana">Semana actual</option><option value="mes">Mes actual</option></select></label>' +
      '<button type="button" class="btn" id="panel-refrescar">Actualizar</button></div><p id="panel-estado" role="status" aria-live="polite"></p><div id="panel-cifras"></div>';
    var estado = el.querySelector("#panel-estado"), cifras = el.querySelector("#panel-cifras");
    a.cargar = function () {
      if (!misma(a)) { if (activo === a) cerrar(); return; }
      var revision = ++a.revision;
      // No presentar como vigentes cifras que aún no se han vuelto a comprobar.
      cifras.innerHTML = ""; estado.textContent = "Consultando cifras…";
      cliente.rpc("routero_panel", { p_empresa: a.empresa, p_periodo: a.periodo }).then(function (r) {
        if (!misma(a) || a.revision !== revision) return;
        if (r.error) throw r.error;
        if (!r.data || !r.data.resumen) throw new Error("respuesta incompleta");
        cifras.innerHTML = html(r.data);
        estado.textContent = "Actualizado " + new Date().toLocaleTimeString("es");
      }).catch(function () {
        if (!misma(a) || a.revision !== revision) return;
        cifras.innerHTML = "";
        estado.textContent = "No se pudo consultar el panel. Revise su conexión y sus permisos, y pulse Actualizar.";
      });
    };
    a.refrescar = function () { clearTimeout(a.reloj); a.reloj = setTimeout(a.cargar, 200); };
    el.querySelector("#panel-periodo").onchange = function (ev) { a.periodo = ev.target.value; a.cargar(); };
    el.querySelector("#panel-refrescar").onclick = a.cargar;
    try {
      a.canal = cliente.channel("panel-" + a.empresa).on("postgres_changes",
        { event: "*", schema: "public", table: "routero_senal", filter: "empresa_id=eq." + a.empresa }, a.refrescar)
        .subscribe(function (st) { if (st === "SUBSCRIBED") a.refrescar(); });
      a.auth = cliente.auth.onAuthStateChange(function (evento) { if (evento === "SIGNED_OUT") cerrar(); }).data.subscription;
    } catch (e) { /* Actualizar y foco siguen disponibles si realtime no conecta. */ }
    a.cargar();
  }
  window.addEventListener("hashchange", function () { if (activo && !misma(activo)) cerrar(); });
  window.addEventListener("focus", function () { if (activo) activo.refrescar(); });
  window.addEventListener("online", function () { if (activo) activo.refrescar(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && activo) activo.refrescar(); });
  LP.panel = { html: html };
  LP.pantallas.panel = { menu: "inicio", render: render };
})();
