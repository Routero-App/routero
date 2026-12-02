/* Panel del dueño: cifras del servidor, nunca de una descarga local parcial. */
(function () {
  "use strict";
  var ui = LP.ui,
    esc = LP.util.esc,
    activo = null;
  function numero(n) {
    return Number(n || 0).toLocaleString(LP.i18n.locale());
  }
  function dinero(n) {
    return LP.util.dinero(Number(n || 0));
  }
  function modulo(k, datos) {
    return (!LP.pers || LP.pers.modulo(k)) && (!datos.modulos || datos.modulos[k] !== false);
  }
  function tarjeta(t, v) {
    return (
      '<div class="tarjeta indicador"><span class="etq">' +
      esc(t) +
      '</span><span class="valor num">' +
      esc(v) +
      "</span></div>"
    );
  }
  function tabla(filas, clave, d) {
    var cobra = modulo("cobros", d),
      entrega = modulo("entregas", d);
    var h = "<h2>" + LP.t("panel.1") + " " + esc(LP.voc(clave)) + "</h2>";
    if (!filas.length) return h + '<p class="sub">' + LP.t("panel.2") + "</p>";
    h +=
      '<div class="tabla-env" tabindex="0" role="region" aria-label="' +
      esc(LP.t("panel.res", { x: LP.voc(clave) })) +
      '"><table class="tabla"><thead><tr>' +
      "<th>" +
      esc(LP.voc(clave, { mayus: true })) +
      "</th><th>" +
      LP.t("perm.h") +
      "</th><th>" +
      LP.t("imp.15") +
      "</th><th>" +
      esc(LP.voc("unidad", { plural: true, mayus: true })) +
      "</th>" +
      (cobra ? "<th>" + LP.t("panel.3") + "</th><th>" + LP.t("panel.4") + "</th>" : "") +
      (entrega
        ? "<th>" + LP.t("panel.5") + "</th><th>" + LP.t("panel.6") + "</th><th>" + LP.t("panel.7") + "</th>"
        : "") +
      "<th>" +
      LP.t("panel.8") +
      "</th><th>" +
      LP.t("panel.9") +
      "</th><th>" +
      LP.t("panel.a") +
      "</th><th>" +
      LP.t("psl.panel") +
      "</th>" +
      "</tr></thead><tbody>";
    filas.forEach(function (f) {
      h +=
        "<tr><td>" +
        esc(f.nombre) +
        "</td><td>" +
        numero(f.ventas) +
        "</td><td>" +
        esc(dinero(f.total_centavos)) +
        "</td><td>" +
        numero(f.unidades) +
        "</td>" +
        (cobra
          ? "<td>" + esc(dinero(f.cobrado_centavos)) + "</td><td>" + esc(dinero(f.saldo_centavos)) + "</td>"
          : "") +
        (entrega
          ? "<td>" +
            numero(f.entregadas) +
            "</td><td>" +
            numero(f.pendientes) +
            "</td><td>" +
            numero(f.incidencias) +
            "</td>"
          : "") +
        "<td>" +
        numero(f.bajo_lista) +
        "</td><td>" +
        numero(f.precio_especial) +
        "</td><td>" +
        numero(f.cambio_manual) +
        "</td><td>" +
        numero(f.precio_sin_lista) +
        "</td>" +
        "</tr>";
    });
    return h + "</tbody></table></div>";
  }
  function html(d) {
    var r = d.resumen,
      h =
        '<p class="sub">' +
        esc(d.desde) +
        " a " +
        esc(d.hasta) +
        " · " +
        esc(d.zona) +
        '</p><div class="rejilla r3">' +
        tarjeta(LP.t("perm.h"), numero(r.ventas)) +
        tarjeta(LP.t("panel.b"), dinero(r.total_centavos)) +
        tarjeta(LP.voc("unidad", { plural: true, mayus: true }), numero(r.unidades));
    if (modulo("cobros", d))
      h +=
        tarjeta(LP.t("panel.3"), dinero(r.cobrado_centavos)) +
        tarjeta(LP.t("panel.c"), dinero(r.saldo_centavos)) +
        tarjeta(LP.t("panel.d"), dinero(r.cobros_periodo_centavos));
    if (modulo("entregas", d))
      h +=
        tarjeta(LP.t("panel.5"), numero(r.entregadas)) +
        tarjeta(LP.t("panel.6"), numero(r.pendientes)) +
        tarjeta(LP.t("panel.7"), numero(r.incidencias));
    if (r.precio_sin_lista > 0) h += tarjeta(LP.t("psl.panel"), numero(r.precio_sin_lista)); // old server: no field, no card
    h +=
      '</div><p class="sub mt-s">' +
      LP.t("panel.e") +
      (modulo("cobros", d) ? " " + LP.t("panel.f") : "") +
      "</p>" +
      tabla(d.vendedores || [], "vendedor", d) +
      '<p class="sub">' +
      LP.t("panel.g") +
      (modulo("entregas", d) ? " " + LP.t("panel.h") + " " + esc(LP.voc("vendedor")) + LP.t("panel.i") : "") +
      "</p>";
    if (modulo("entregas", d))
      h +=
        tabla(d.choferes || [], "chofer", d) +
        '<p class="sub">' +
        LP.t("panel.j") +
        (modulo("cobros", d) ? " " + LP.t("panel.k") : "") +
        "</p>";
    return h;
  }
  function sesion() {
    return LP.login && LP.login.sesion();
  }
  function misma(a) {
    var s = sesion();
    return (
      activo === a &&
      a.el.isConnected &&
      s &&
      s.empresaId === a.empresa &&
      s.usuarioId === a.usuario &&
      LP.permisos.puede("ver:panel") &&
      location.hash.split("?")[0] === "#/panel"
    );
  }
  function cerrar() {
    var a = activo;
    if (!a) return;
    activo = null;
    a.revision++;
    clearTimeout(a.reloj);
    if (a.canal) a.cliente.removeChannel(a.canal);
    if (a.auth) a.auth.unsubscribe();
    // También borra resultados al cambiar de cuenta o cerrar la sesión.
    a.el.innerHTML = "";
  }
  function render(el) {
    cerrar();
    var s = sesion(),
      cliente = LP.login && LP.login.cliente();
    ui.encabezado(LP.t("panel.l"), LP.t("panel.m"), '<a class="btn" href="#/inicio">' + LP.t("app.1") + "</a>");
    if (!s || !cliente || !LP.permisos.puede("ver:panel")) {
      el.innerHTML = '<p role="alert">' + LP.t("panel.n") + "</p>";
      return;
    }
    var a = (activo = {
      el: el,
      cliente: cliente,
      empresa: s.empresaId,
      usuario: s.usuarioId,
      periodo: "hoy",
      revision: 0,
    });
    el.innerHTML =
      '<div class="fila"><label>' +
      LP.t("panel.o") +
      ' <select id="panel-periodo"><option value="hoy">' +
      LP.t("panel.p") +
      '</option><option value="semana">' +
      LP.t("panel.q") +
      '</option><option value="mes">' +
      LP.t("panel.r") +
      "</option></select></label>" +
      '<button type="button" class="btn" id="panel-refrescar">' +
      LP.t("panel.s") +
      '</button></div><p id="panel-estado" role="status" aria-live="polite"></p><div id="panel-cifras"></div>';
    var estado = el.querySelector("#panel-estado"),
      cifras = el.querySelector("#panel-cifras");
    a.cargar = function () {
      if (!misma(a)) {
        if (activo === a) cerrar();
        return;
      }
      var revision = ++a.revision;
      // No presentar como vigentes cifras que aún no se han vuelto a comprobar.
      cifras.innerHTML = "";
      estado.textContent = LP.t("panel.t");
      cliente
        .rpc("routero_panel", { p_empresa: a.empresa, p_periodo: a.periodo })
        .then(function (r) {
          if (!misma(a) || a.revision !== revision) return;
          if (r.error) throw r.error;
          if (!r.data || !r.data.resumen) throw new Error("respuesta incompleta");
          cifras.innerHTML = html(r.data);
          estado.textContent = LP.t("panel.u") + " " + new Date().toLocaleTimeString(LP.i18n.locale());
        })
        .catch(function () {
          if (!misma(a) || a.revision !== revision) return;
          cifras.innerHTML = "";
          estado.textContent = LP.t("panel.v");
        });
    };
    a.refrescar = function () {
      clearTimeout(a.reloj);
      a.reloj = setTimeout(a.cargar, 200);
    };
    el.querySelector("#panel-periodo").onchange = function (ev) {
      a.periodo = ev.target.value;
      a.cargar();
    };
    el.querySelector("#panel-refrescar").onclick = a.cargar;
    try {
      a.canal = cliente
        .channel("panel-" + a.empresa)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "routero_senal", filter: "empresa_id=eq." + a.empresa },
          a.refrescar
        )
        .subscribe(function (st) {
          if (st === "SUBSCRIBED") a.refrescar();
        });
      a.auth = cliente.auth.onAuthStateChange(function (evento) {
        if (evento === "SIGNED_OUT") cerrar();
      }).data.subscription;
    } catch (e) {
      /* Actualizar y foco siguen disponibles si realtime no conecta. */
    }
    a.cargar();
  }
  window.addEventListener("hashchange", function () {
    if (activo && !misma(activo)) cerrar();
  });
  window.addEventListener("focus", function () {
    if (activo) activo.refrescar();
  });
  window.addEventListener("online", function () {
    if (activo) activo.refrescar();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && activo) activo.refrescar();
  });
  LP.panel = { html: html };
  LP.pantallas.panel = { menu: "inicio", render: render };
})();
