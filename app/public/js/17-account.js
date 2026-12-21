/* Mi cuenta: disponible para cualquier perfil; el servidor autoriza cada eliminación. */
var LP = (window.LP = window.LP || {});
LP.cuenta = (function () {
  "use strict";
  function customer() {
    return LP.login && LP.login.cliente();
  }
  function session() {
    return LP.login && LP.login.sesion();
  }
  async function request(sb, solicitud) {
    var saved = await sb.auth.getSession();
    if (saved.error || !saved.data.session) throw new Error(LP.t("cuenta.reent"));
    var token = saved.data.session.access_token;
    var s = await sb.auth.getUser(token);
    if (s.error || !s.data.user) throw new Error(LP.t("cuenta.reent"));
    var actor = s.data.user.id;
    if (solicitud.usuario && solicitud.usuario !== actor) throw new Error(LP.t("cuenta.cambio"));
    var r = await sb.functions.invoke("eliminar-cuenta", {
      body: Object.assign({ accion: "solicitar" }, solicitud),
      headers: { Authorization: "Bearer " + token },
    });
    if (r.error) {
      var message = LP.t("cuenta.nosol");
      if (r.error.context && r.error.context.json) {
        try {
          message = (await r.error.context.json()).message || message;
        } catch (e) {
          /* error sin cuerpo */
        }
      }
      throw new Error(message);
    }
    if (!r.data || !r.data.id || !Array.isArray(r.data.locales)) throw new Error(LP.t("cuenta.incomp"));
    // La solicitud queda en el servidor; en este equipo no hay nada guardado que limpiar después.
    return { id: r.data.id, locales: r.data.locales, tipo: solicitud.tipo, usuario: actor };
  }
  function clear(t) {
    return LP.borradoLocal(t);
  }
  function paint(el) {
    var s = session();
    el.textContent = "";

    var header = document.createElement("div");
    header.className = "tarjeta-cab";
    var headerTxt = document.createElement("div");
    var h3 = document.createElement("h3");
    h3.textContent = LP.t("cuenta.menu");
    var sub = document.createElement("p");
    sub.className = "sub";
    sub.textContent = LP.t("cuenta.sub");
    headerTxt.append(h3, sub);
    header.appendChild(headerTxt);
    el.appendChild(header);

    if (s && s.correo) {
      var email = document.createElement("div");
      email.className = "cuenta-correo";
      email.textContent = s.correo;
      el.appendChild(email);
    }

    var notes = document.createElement("div");
    notes.classList.add("pila", "cuenta-notas");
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
    notes.append(p1, p2, p3);
    el.appendChild(notes);

    var actionsWrap = document.createElement("div");
    actionsWrap.className = "cfg-zona-acciones";
    var buttons = document.createElement("div");
    buttons.className = "grupo-botones";

    var btnDelete = document.createElement("button");
    btnDelete.type = "button";
    btnDelete.className = "btn btn-peligro";
    btnDelete.id = "cu-borrar";
    btnDelete.textContent = LP.t("cuenta.bcuenta");
    btnDelete.onclick = function () {
      confirm("cuenta", el);
    };
    buttons.appendChild(btnDelete);

    if (LP.permisos.puede("equipo:gestionar")) {
      var btnCompany = document.createElement("button");
      btnCompany.type = "button";
      btnCompany.className = "btn btn-peligro";
      btnCompany.id = "cu-empresa";
      btnCompany.textContent = LP.t("cuenta.bemp");
      btnCompany.onclick = function () {
        confirm("empresa", el);
      };
      buttons.appendChild(btnCompany);
    }
    actionsWrap.appendChild(buttons);

    if (LP.permisos.puede("equipo:gestionar")) {
      var ownerNote = document.createElement("p");
      ownerNote.className = "sub mt-s";
      ownerNote.textContent = LP.t("cuenta.solodueno");
      actionsWrap.appendChild(ownerNote);
    }

    var state = document.createElement("p");
    state.id = "cu-estado";
    state.className = "sub mt-s";
    state.setAttribute("role", "status");
    state.setAttribute("aria-live", "polite");
    actionsWrap.appendChild(state);

    el.appendChild(actionsWrap);
  }
  function confirm(type, root) {
    var s = session();
    if (!s) return;
    var actor = s.usuarioId,
      company = s.empresaId,
      canon = type === "cuenta" ? "ELIMINAR MI CUENTA" : "ELIMINAR EMPRESA", // lo que valida el servidor: siempre esta frase en español
      phrase = LP.t(type === "cuenta" ? "cuenta.fcuenta" : "cuenta.femp"); // lo que la persona escribe: en su idioma
    var body = document.createDocumentFragment();
    var notice = document.createElement("p");
    notice.textContent = LP.t("cuenta.irrev");
    var field = document.createElement("div");
    field.className = "campo";
    var label = document.createElement("label");
    label.htmlFor = "cu-frase";
    label.textContent = LP.t("cuenta.escriba", { x: phrase });
    var entry = document.createElement("input");
    entry.id = "cu-frase";
    entry.setAttribute("autocomplete", "off");
    entry.setAttribute("spellcheck", "false");
    field.append(label, entry);
    var errorEl = document.createElement("p");
    errorEl.id = "cu-error";
    errorEl.setAttribute("role", "alert");
    body.append(notice, field, errorEl);
    LP.ui.modal({
      titulo: type === "cuenta" ? LP.t("cuenta.bcuenta") : LP.t("cuenta.tempresa", { x: s.empresa }),
      contenido: body,
      botones: [
        { texto: LP.t("cuenta.cancel") },
        {
          texto: LP.t("cuenta.solic"),
          clase: "btn-peligro",
          accion: async function (cuerpo, m) {
            var now = session();
            if (!now || now.usuarioId !== actor || now.empresaId !== company) {
              m.el.querySelector("#cu-error").textContent = LP.t("cuenta.cambio");
              return false;
            }
            if (m.el.querySelector("#cu-frase").value !== phrase) {
              m.el.querySelector("#cu-error").textContent = LP.t("cuenta.exacta");
              return false;
            }
            try {
              var t = await request(customer(), {
                usuario: actor,
                tipo: type,
                empresa: type === "empresa" ? company : null,
                confirmacion: canon,
              });
              if (!session() || session().usuarioId !== actor) {
                m.el.querySelector("#cu-error").textContent = LP.t("cuenta.anterior");
                return false;
              }
              m.cerrar();
              await finish(t, root);
            } catch (e) {
              m.el.querySelector("#cu-error").textContent = e.message;
            }
            return false;
          },
        },
      ],
    });
  }
  async function finish(t, root) {
    var state = root.querySelector("#cu-estado");
    try {
      state.textContent = LP.t("cuenta.limp");
      await clear(t);
      state.textContent = LP.t("cuenta.fin");
      LP.login.salir();
    } catch (e) {
      state.textContent = e.message + " " + LP.t("cuenta.sigue");
    }
  }
  LP.pantallas.cuenta = {
    menu: "config",
    render: function (el) {
      LP.ui.encabezado(LP.t("cuenta.menu"), LP.t("cuenta.sub"));
      paint(el);
    },
  };
  return { pintar: paint, pedir: request, limpiar: clear };
})();
