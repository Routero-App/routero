/* Mi cuenta: disponible para cualquier perfil; el servidor autoriza cada eliminación. */
var LP = (window.LP = window.LP || {});
LP.cuenta = (function () {
  "use strict";
  var esc = LP.util.esc;
  function cliente() {
    return LP.login && LP.login.cliente();
  }
  function sesion() {
    return LP.login && LP.login.sesion();
  }
  function clave(u) {
    return "routero:borrado:" + u;
  }
  async function pedir(sb, solicitud) {
    var guardada = await sb.auth.getSession();
    if (guardada.error || !guardada.data.session) throw new Error(LP.t("cuenta.reent"));
    var token = guardada.data.session.access_token;
    var s = await sb.auth.getUser(token);
    if (s.error || !s.data.user) throw new Error(LP.t("cuenta.reent"));
    var actor = s.data.user.id;
    if (solicitud.usuario && solicitud.usuario !== actor) throw new Error(LP.t("cuenta.cambio"));
    var r = await sb.functions.invoke("eliminar-cuenta", {
      body: Object.assign({ accion: "solicitar" }, solicitud),
      headers: { Authorization: "Bearer " + token },
    });
    if (r.error) {
      var mensaje = LP.t("cuenta.nosol");
      if (r.error.context && r.error.context.json) {
        try {
          mensaje = (await r.error.context.json()).message || mensaje;
        } catch (e) {
          /* error sin cuerpo */
        }
      }
      throw new Error(mensaje);
    }
    if (!r.data || !r.data.id || !Array.isArray(r.data.locales)) throw new Error(LP.t("cuenta.incomp"));
    // Guardar antes de limpiar: una interrupción del navegador se puede recuperar tras volver a entrar.
    var trabajo = { id: r.data.id, locales: r.data.locales, tipo: solicitud.tipo, usuario: actor };
    try {
      localStorage.setItem(clave(actor), JSON.stringify(trabajo));
    } catch (e) {
      /* la solicitud sigue persistida en el servidor */
    }
    return trabajo;
  }
  function limpiar(t) {
    return LP.borradoLocal(t);
  }
  function pintar(el) {
    var s = sesion();
    el.innerHTML =
      "<h3>" +
      esc(LP.t("cuenta.menu")) +
      "</h3><p>" +
      esc(s ? s.correo : "") +
      "</p>" +
      "<p>" +
      esc(LP.t("cuenta.p1")) +
      "</p>" +
      "<p>" +
      esc(LP.t("cuenta.p2")) +
      "</p>" +
      "<p>" +
      esc(LP.t("cuenta.p3")) +
      ' <a href="legal/eliminar-cuenta.html" target="_blank" rel="noopener">' +
      esc(LP.t("cuenta.p3b")) +
      "</a>.</p>" +
      '<button type="button" class="btn btn-peligro" id="cu-borrar">' +
      esc(LP.t("cuenta.bcuenta")) +
      "</button>" +
      (LP.permisos.puede("equipo:gestionar")
        ? ' <button type="button" class="btn btn-peligro" id="cu-empresa">' +
          esc(LP.t("cuenta.bemp")) +
          '</button><p class="sub">' +
          esc(LP.t("cuenta.solodueno")) +
          "</p>"
        : "") +
      '<p id="cu-estado" role="status" aria-live="polite"></p>';
    el.querySelector("#cu-borrar").onclick = function () {
      confirmar("cuenta", el);
    };
    var be = el.querySelector("#cu-empresa");
    if (be)
      be.onclick = function () {
        confirmar("empresa", el);
      };
    var pendiente;
    try {
      pendiente = s && JSON.parse(localStorage.getItem(clave(s.usuarioId)) || "null");
    } catch (e) {
      /* nada */
    }
    if (pendiente) {
      el.querySelector("#cu-estado").textContent = LP.t("cuenta.pend");
      var b = document.createElement("button");
      b.className = "btn";
      b.textContent = LP.t("cuenta.reint");
      b.onclick = function () {
        terminar(pendiente, el);
      };
      el.appendChild(b);
    }
  }
  function confirmar(tipo, raiz) {
    var s = sesion();
    if (!s) return;
    var actor = s.usuarioId,
      empresa = s.empresaId,
      canon = tipo === "cuenta" ? "ELIMINAR MI CUENTA" : "ELIMINAR EMPRESA", // lo que valida el servidor: siempre esta frase en español
      frase = LP.t(tipo === "cuenta" ? "cuenta.fcuenta" : "cuenta.femp"); // lo que la persona escribe: en su idioma
    LP.ui.modal({
      titulo: tipo === "cuenta" ? LP.t("cuenta.bcuenta") : LP.t("cuenta.tempresa", { x: s.empresa }),
      html:
        "<p>" +
        esc(LP.t("cuenta.irrev")) +
        '</p><div class="campo"><label for="cu-frase">' +
        esc(LP.t("cuenta.escriba", { x: frase })) +
        '</label><input id="cu-frase" autocomplete="off" spellcheck="false"></div><p id="cu-error" role="alert"></p>',
      botones: [
        { texto: LP.t("cuenta.cancel") },
        {
          texto: LP.t("cuenta.solic"),
          clase: "btn-peligro",
          accion: async function (cuerpo, m) {
            var ahora = sesion();
            if (!ahora || ahora.usuarioId !== actor || ahora.empresaId !== empresa) {
              m.el.querySelector("#cu-error").textContent = LP.t("cuenta.cambio");
              return false;
            }
            if (m.el.querySelector("#cu-frase").value !== frase) {
              m.el.querySelector("#cu-error").textContent = LP.t("cuenta.exacta");
              return false;
            }
            try {
              var t = await pedir(cliente(), {
                usuario: actor,
                tipo: tipo,
                empresa: tipo === "empresa" ? empresa : null,
                confirmacion: canon,
              });
              if (!sesion() || sesion().usuarioId !== actor) {
                m.el.querySelector("#cu-error").textContent = LP.t("cuenta.anterior");
                return false;
              }
              m.cerrar();
              await terminar(t, raiz);
            } catch (e) {
              m.el.querySelector("#cu-error").textContent = e.message;
            }
            return false;
          },
        },
      ],
    });
  }
  async function terminar(t, raiz) {
    var estado = raiz.querySelector("#cu-estado");
    try {
      estado.textContent = LP.t("cuenta.limp");
      await limpiar(t);
      estado.textContent = LP.t("cuenta.fin");
      LP.login.salir();
    } catch (e) {
      estado.textContent = e.message + " " + LP.t("cuenta.sigue");
    }
  }
  LP.pantallas.cuenta = {
    menu: "config",
    render: function (el) {
      LP.ui.encabezado(LP.t("cuenta.menu"), LP.t("cuenta.sub"));
      pintar(el);
    },
  };
  return { pintar: pintar, pedir: pedir, limpiar: limpiar };
})();
