/* Mi cuenta: disponible para cualquier perfil; el servidor autoriza cada eliminación. */
var LP = (window.LP = window.LP || {});
LP.cuenta = (function () {
  "use strict";
  function cliente() {
    return LP.login && LP.login.cliente();
  }
  function sesion() {
    return LP.login && LP.login.sesion();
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
    // La solicitud queda en el servidor; en este equipo no hay nada guardado que limpiar después.
    return { id: r.data.id, locales: r.data.locales, tipo: solicitud.tipo, usuario: actor };
  }
  function limpiar(t) {
    return LP.borradoLocal(t);
  }
  function pintar(el) {
    var s = sesion();
    el.textContent = "";

    var cab = document.createElement("div");
    cab.className = "tarjeta-cab";
    var cabTxt = document.createElement("div");
    var h3 = document.createElement("h3");
    h3.textContent = LP.t("cuenta.menu");
    var sub = document.createElement("p");
    sub.className = "sub";
    sub.textContent = LP.t("cuenta.sub");
    cabTxt.append(h3, sub);
    cab.appendChild(cabTxt);
    el.appendChild(cab);

    if (s && s.correo) {
      var correo = document.createElement("div");
      correo.className = "cuenta-correo";
      correo.textContent = s.correo;
      el.appendChild(correo);
    }

    var notas = document.createElement("div");
    notas.classList.add("pila", "cuenta-notas");
    var p1 = document.createElement("p");
    p1.textContent = LP.t("cuenta.p1");
    var p2 = document.createElement("p");
    p2.textContent = LP.t("cuenta.p2");
    var p3 = document.createElement("p");
    p3.appendChild(document.createTextNode(LP.t("cuenta.p3") + " "));
    var aLegal = document.createElement("a");
    aLegal.href = "legal/eliminar-cuenta.html";
    aLegal.target = "_blank";
    aLegal.rel = "noopener";
    aLegal.textContent = LP.t("cuenta.p3b");
    p3.appendChild(aLegal);
    p3.appendChild(document.createTextNode("."));
    notas.append(p1, p2, p3);
    el.appendChild(notas);

    var accionesWrap = document.createElement("div");
    accionesWrap.className = "cfg-zona-acciones";
    var botones = document.createElement("div");
    botones.className = "grupo-botones";

    var btnBorrar = document.createElement("button");
    btnBorrar.type = "button";
    btnBorrar.className = "btn btn-peligro";
    btnBorrar.id = "cu-borrar";
    btnBorrar.textContent = LP.t("cuenta.bcuenta");
    btnBorrar.onclick = function () {
      confirmar("cuenta", el);
    };
    botones.appendChild(btnBorrar);

    if (LP.permisos.puede("equipo:gestionar")) {
      var btnEmp = document.createElement("button");
      btnEmp.type = "button";
      btnEmp.className = "btn btn-peligro";
      btnEmp.id = "cu-empresa";
      btnEmp.textContent = LP.t("cuenta.bemp");
      btnEmp.onclick = function () {
        confirmar("empresa", el);
      };
      botones.appendChild(btnEmp);
    }
    accionesWrap.appendChild(botones);

    if (LP.permisos.puede("equipo:gestionar")) {
      var notaDueno = document.createElement("p");
      notaDueno.className = "sub mt-s";
      notaDueno.textContent = LP.t("cuenta.solodueno");
      accionesWrap.appendChild(notaDueno);
    }

    var estado = document.createElement("p");
    estado.id = "cu-estado";
    estado.className = "sub mt-s";
    estado.setAttribute("role", "status");
    estado.setAttribute("aria-live", "polite");
    accionesWrap.appendChild(estado);

    el.appendChild(accionesWrap);
  }
  function confirmar(tipo, raiz) {
    var s = sesion();
    if (!s) return;
    var actor = s.usuarioId,
      empresa = s.empresaId,
      canon = tipo === "cuenta" ? "ELIMINAR MI CUENTA" : "ELIMINAR EMPRESA", // lo que valida el servidor: siempre esta frase en español
      frase = LP.t(tipo === "cuenta" ? "cuenta.fcuenta" : "cuenta.femp"); // lo que la persona escribe: en su idioma
    var cuerpo = document.createDocumentFragment();
    var aviso = document.createElement("p");
    aviso.textContent = LP.t("cuenta.irrev");
    var campo = document.createElement("div");
    campo.className = "campo";
    var etiqueta = document.createElement("label");
    etiqueta.htmlFor = "cu-frase";
    etiqueta.textContent = LP.t("cuenta.escriba", { x: frase });
    var entrada = document.createElement("input");
    entrada.id = "cu-frase";
    entrada.setAttribute("autocomplete", "off");
    entrada.setAttribute("spellcheck", "false");
    campo.append(etiqueta, entrada);
    var errorEl = document.createElement("p");
    errorEl.id = "cu-error";
    errorEl.setAttribute("role", "alert");
    cuerpo.append(aviso, campo, errorEl);
    LP.ui.modal({
      titulo: tipo === "cuenta" ? LP.t("cuenta.bcuenta") : LP.t("cuenta.tempresa", { x: s.empresa }),
      contenido: cuerpo,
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
