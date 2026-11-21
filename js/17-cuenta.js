/* Mi cuenta: disponible para cualquier perfil; el servidor autoriza cada eliminación. */
var LP = window.LP = window.LP || {};
LP.cuenta = (function () {
  "use strict";
  var esc = LP.util.esc;
  function cliente() { return LP.login && LP.login.cliente(); }
  function sesion() { return LP.login && LP.login.sesion(); }
  function clave(u) { return "routero:borrado:" + u; }
  async function pedir(sb, solicitud) {
    var guardada = await sb.auth.getSession();
    if (guardada.error || !guardada.data.session) throw new Error("Vuelva a iniciar sesión.");
    var token = guardada.data.session.access_token;
    var s = await sb.auth.getUser(token);
    if (s.error || !s.data.user) throw new Error("Vuelva a iniciar sesión.");
    var actor = s.data.user.id;
    if (solicitud.usuario && solicitud.usuario !== actor) throw new Error("La sesión cambió.");
    var r = await sb.functions.invoke("eliminar-cuenta", { body: Object.assign({ accion: "solicitar" }, solicitud), headers: { Authorization: "Bearer " + token } });
    if (r.error) {
      var mensaje = "No se pudo solicitar el borrado. Revise su conexión o contacte a soporte.";
      if (r.error.context && r.error.context.json) {
        try { mensaje = (await r.error.context.json()).message || mensaje; } catch (e) { /* error sin cuerpo */ }
      }
      throw new Error(mensaje);
    }
    if (!r.data || !r.data.id || !Array.isArray(r.data.locales)) throw new Error("Respuesta incompleta. Vuelva a comprobar su solicitud.");
    // Guardar antes de limpiar: una interrupción del navegador se puede recuperar tras volver a entrar.
    var trabajo = { id: r.data.id, locales: r.data.locales, tipo: solicitud.tipo, usuario: actor };
    try { localStorage.setItem(clave(actor), JSON.stringify(trabajo)); } catch (e) { /* la solicitud sigue persistida en el servidor */ }
    return trabajo;
  }
  function limpiar(t) { return LP.borradoLocal(t); }
  function pintar(el) {
    var s = sesion();
    el.innerHTML = '<h3>Mi cuenta</h3><p>' + esc(s ? s.correo : "") + '</p>' +
      '<p>Eliminar su cuenta quita el acceso a todas sus empresas y sus datos de perfil. Las empresas donde usted sea el único miembro también se eliminarán. En empresas compartidas debe quedar otra persona con gestión; su historial comercial se conserva sin su identidad de cuenta.</p>' +
      '<p>Eliminar empresa borra sus clientes, productos, ventas, cobros, rutas y fotos para todos sus miembros. Descargue un respaldo antes de continuar. También se borrará la copia local y sus cambios pendientes en este dispositivo. Eliminar la cuenta limpia todas las copias de empresas Routero guardadas aquí, incluidas las de otras cuentas; descargue los respaldos necesarios.</p>' +
      '<p>La evidencia legal mínima se conserva únicamente según la política aprobada. Las copias de seguridad siguen el plazo del proveedor; <a href="legal/eliminar-cuenta.html" target="_blank" rel="noopener">consulte el proceso de eliminación</a>.</p>' +
      '<button type="button" class="btn btn-peligro" id="cu-borrar">Eliminar mi cuenta</button>' +
      (LP.permisos.puede("equipo:gestionar") ? ' <button type="button" class="btn btn-peligro" id="cu-empresa">Eliminar empresa</button><p class="sub">Solo puede eliminarla su propietario; el servidor lo comprueba.</p>' : "") +
      '<p id="cu-estado" role="status" aria-live="polite"></p>';
    el.querySelector("#cu-borrar").onclick = function () { confirmar("cuenta", el); };
    var be = el.querySelector("#cu-empresa"); if (be) be.onclick = function () { confirmar("empresa", el); };
    var pendiente;
    try { pendiente = s && JSON.parse(localStorage.getItem(clave(s.usuarioId)) || "null"); } catch (e) { /* nada */ }
    if (pendiente) {
      el.querySelector("#cu-estado").textContent = "Tiene una solicitud aceptada. Falta terminar la limpieza de este dispositivo.";
      var b = document.createElement("button"); b.className = "btn"; b.textContent = "Reintentar limpieza";
      b.onclick = function () { terminar(pendiente, el); }; el.appendChild(b);
    }
  }
  function confirmar(tipo, raiz) {
    var s = sesion(); if (!s) return;
    var actor = s.usuarioId, empresa = s.empresaId, frase = tipo === "cuenta" ? "ELIMINAR MI CUENTA" : "ELIMINAR EMPRESA";
    LP.ui.modal({ titulo: tipo === "cuenta" ? "Eliminar mi cuenta" : "Eliminar empresa: " + s.empresa,
      html: '<p>Esta acción es irreversible. Se perderán datos y cambios locales pendientes. La cuenta afecta a todas sus empresas; eliminar empresa afecta a todos sus miembros.</p><div class="campo"><label for="cu-frase">Escriba ' + frase + '</label><input id="cu-frase" autocomplete="off" spellcheck="false"></div><p id="cu-error" role="alert"></p>',
      botones: [{ texto: "Cancelar" }, { texto: "Solicitar eliminación", clase: "btn-peligro", accion: async function (cuerpo, m) {
        var ahora = sesion();
        if (!ahora || ahora.usuarioId !== actor || ahora.empresaId !== empresa) { m.el.querySelector("#cu-error").textContent = "La sesión cambió."; return false; }
        if (m.el.querySelector("#cu-frase").value !== frase) { m.el.querySelector("#cu-error").textContent = "Escriba la confirmación exacta."; return false; }
        try {
          var t = await pedir(cliente(), { usuario: actor, tipo: tipo, empresa: tipo === "empresa" ? empresa : null, confirmacion: frase });
          if (!sesion() || sesion().usuarioId !== actor) { m.el.querySelector("#cu-error").textContent = "Solicitud aceptada para la cuenta anterior. Su sesión cambió; vuelva a entrar con ella para limpiar el dispositivo."; return false; }
          m.cerrar(); await terminar(t, raiz);
        } catch (e) { m.el.querySelector("#cu-error").textContent = e.message; }
        return false;
      } }] });
  }
  async function terminar(t, raiz) {
    var estado = raiz.querySelector("#cu-estado");
    try {
      estado.textContent = "Solicitud aceptada. Limpiando este dispositivo…";
      await limpiar(t);
      estado.textContent = "Solicitud aceptada; el servidor terminará el borrado. Se cerrará la sesión.";
      LP.login.salir();
    } catch (e) { estado.textContent = e.message + " Su solicitud sigue aceptada en el servidor. Vuelva a entrar para reintentar la limpieza."; }
  }
  LP.pantallas.cuenta = { menu: "config", render: function (el) { LP.ui.encabezado("Mi cuenta", "Acceso y eliminación"); pintar(el); } };
  return { pintar: pintar, pedir: pedir, limpiar: limpiar };
})();
