/* Aceptaciones separadas, documentos versionados y evidencia autenticada.
   La lectura de privacidad no autoriza publicidad, cookies opcionales ni cobros. */
var LP = (window.LP = window.LP || {});
LP.legal = (function () {
  "use strict";
  var last = null,
    sending = null,
    identity = null;
  function omitted() {
    return !!window.LP_SIN_LEGAL;
  } // pruebas locales; el servidor nunca confía en esta bandera
  function ready() {
    return !!(LP.LEGALES && LP.LEGALES.config.publicado);
  }
  function documentos() {
    var d = LP.LEGALES.documentos;
    var r = {};
    Object.keys(d).forEach(function (k) {
      r[k] = { id: d[k].id, sha256: d[k].sha256 };
    });
    return r;
  }
  /** Element with attributes (true = present, empty value) and children (nodes or text). */
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] === true) e.setAttribute(k, "");
      else if (attrs[k] !== false && attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, String(attrs[k]));
    });
    (children || []).forEach(function (h) {
      e.appendChild(typeof h === "string" ? document.createTextNode(h) : h);
    });
    return e;
  }
  function docLink(k, text) {
    return el("a", { href: "legal/" + k + ".html", target: "_blank", rel: "noopener", "data-legal-doc": k }, [text]);
  }
  /** Links to the legal documents, as nodes. conExportar: also the "Download my acceptances" button (Settings → About only; never on
      the sign-in or loading screens). */
  function links(withExport) {
    var nav = el("nav", { class: "legal-enlaces", "aria-label": LP.t("leg.1") });
    Object.keys(LP.LEGALES.documentos).forEach(function (k, i) {
      if (i) nav.appendChild(document.createTextNode(" · "));
      nav.appendChild(docLink(k, LP.LEGALES.documentos[k].titulo));
    });
    if (!(withExport && LP.login && LP.login.sesion())) return [nav];
    return [nav, el("button", { type: "button", class: "btn", "data-legal-exportar": true }, [LP.t("leg.2")])];
  }
  /** The two acceptance boxes (terms, privacy) for `contexto`, or null when legal acceptance is off. */
  function checkboxes(context, optional) {
    if (omitted()) return null;
    function checkbox(attr, before, doc, text) {
      var box = el("input", { type: "checkbox" });
      box.setAttribute(attr, "");
      return el("label", { class: "casilla" }, [box, " ", el("span", {}, [before + " ", docLink(doc, text), "."])]);
    }
    return el(
      "fieldset",
      { class: "legal-casillas", "data-legal-contexto": context, "data-legal-opcional": optional ? "1" : null },
      [
        el("legend", {}, [LP.t("leg.3")]),
        checkbox("data-legal-terminos", LP.t("leg.4"), "terminos", LP.t("leg.5")),
        checkbox("data-legal-privacidad", LP.t("leg.6"), "privacidad", LP.t("leg.7")),
        el("p", { class: "sub" }, [LP.t("leg.8") + " " + (optional ? LP.t("leg.9") : LP.t("leg.a"))]),
      ]
        .concat(!ready() ? [el("p", { class: "legal-borrador" }, [LP.t("leg.b")])] : [])
        .concat([el("p", { class: "legal-error", role: "alert" })])
    );
  }
  function validate(el) {
    if (omitted()) return true;
    var f = el.querySelector("[data-legal-contexto]");
    if (!f) return true;
    var t = f.querySelector("[data-legal-terminos]").checked,
      p = f.querySelector("[data-legal-privacidad]").checked;
    if (f.hasAttribute("data-legal-opcional")) return true;
    var msg = !ready() ? LP.t("leg.c") : !t || !p ? LP.t("leg.d") : "";
    f.querySelector(".legal-error").textContent = msg;
    if (msg) {
      f.querySelector(!t ? "[data-legal-terminos]" : "[data-legal-privacidad]").focus();
      return false;
    }
    last = {
      id: crypto.randomUUID(),
      contexto: f.getAttribute("data-legal-contexto"),
      documentos: documentos(),
      terminos: true,
      privacidad: true,
      ocurridaCliente: new Date().toISOString(),
    };
    var s = LP.login && LP.login.sesion(),
      email = el.querySelector("#lg-correo");
    last.actor = s
      ? { usuarioId: s.usuarioId, empresaId: s.empresaId }
      : identity
        ? { usuarioId: identity.usuarioId }
        : null;
    last.correoEsperado = email ? email.value.trim().toLowerCase() : "";
    return true;
  }
  function isPublic(c) {
    return {
      id: c.id,
      contexto: c.contexto,
      documentos: c.documentos,
      terminos: c.terminos,
      privacidad: c.privacidad,
      ocurridaCliente: c.ocurridaCliente,
    };
  }
  function recordMetadata() {
    return !omitted() && last ? { routero_legal: JSON.parse(JSON.stringify(isPublic(last))) } : {};
  }
  async function register(sb, company, capture, user) {
    var r = await sb.rpc("routero_legal_aceptar", {
      p_evento: capture.id,
      p_empresa: company || null,
      p_contexto: capture.contexto,
      p_documentos: capture.documentos,
      p_terminos: capture.terminos,
      p_privacidad: capture.privacidad,
      p_ocurrida_cliente: capture.ocurridaCliente,
      p_usuario_esperado: user,
    });
    if (r.error) throw r.error;
    if (!r.data || r.data.id !== capture.id || !r.data.fecha_servidor || isNaN(Date.parse(r.data.fecha_servidor)))
      throw new Error(LP.t("leg.e"));
    return r.data;
  }
  function request(sb, user) {
    return new Promise(function (ok, bad) {
      var box = document.createElement("div");
      box.className = "legal-capa";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", LP.t("leg.f"));
      box.appendChild(
        el("section", { class: "legal-caja" }, [
          el("h2", {}, [LP.t("leg.g")]),
          checkboxes("sesion"),
          el("button", { type: "button", class: "btn btn-primario", "data-legal-continuar": true }, [LP.t("leg.h")]),
          el("button", { type: "button", class: "btn", "data-legal-salir": true }, [LP.t("leg.i")]),
        ])
      );
      document.body.appendChild(box);
      box.querySelector("[data-legal-salir]").onclick = function () {
        box.remove();
        ok(false);
      };
      box.querySelector("[data-legal-continuar]").onclick = async function () {
        if (!validate(box)) return;
        this.disabled = true;
        try {
          await register(sb, null, last, user);
          last = null;
          box.remove();
          ok(true);
        } catch (e) {
          box.querySelector(".legal-error").textContent = LP.t("leg.j");
          this.disabled = false;
        }
      };
      box.querySelector("input").focus();
    });
  }
  async function beforeSession(sb, user, email) {
    if (omitted() || !ready()) return true;
    if (
      last &&
      ((last.actor && last.actor.usuarioId !== user) ||
        (last.correoEsperado && last.correoEsperado !== String(email || "").toLowerCase()))
    )
      throw new Error(LP.t("leg.k"));
    identity = { usuarioId: user };
    var r = await sb.rpc("routero_legal_estado", {});
    if (r.error) throw r.error;
    if (!r.data || r.data.usuario_id !== user) throw new Error(LP.t("leg.l"));
    if (r.data && r.data.habilitado) {
      var ds = documentos();
      if (
        Object.keys(ds).some(function (k) {
          return r.data[k + "_id"] !== ds[k].id;
        })
      )
        throw new Error(LP.t("leg.m"));
    }
    if (last) {
      await register(sb, null, last, user);
      last = null;
      return true;
    }
    return r.data && r.data.vigente ? true : request(sb, user);
  }
  async function registerCurrent(context) {
    if (omitted() || !ready()) return;
    var s = LP.login && LP.login.sesion();
    if (!s || !last || last.contexto !== context) throw new Error(LP.t("leg.n"));
    if (!last.actor || last.actor.usuarioId !== s.usuarioId || last.actor.empresaId !== s.empresaId)
      throw new Error(LP.t("leg.o"));
    var capture = isPublic(last);
    last = null;
    capture.empresaId = s.empresaId;
    capture.usuarioId = s.usuarioId;
    var l = (LP.datos.meta("legalPendientes") || []).slice();
    l.push(capture);
    LP.datos.guardarMeta("legalPendientes", l);
    // Se conserva la fecha declarada y se distingue de la fecha del servidor.
    try {
      await syncPending();
    } catch (e) {
      if (LP.ui) LP.ui.toast(LP.t("leg.q"), { tipo: "info" });
    }
  }
  function syncPending() {
    if (omitted() || !ready()) return Promise.resolve();
    if (sending) return sending;
    sending = (async function () {
      var s = LP.login && LP.login.sesion();
      if (!s) return;
      var sb = LP.login.cliente(),
        l = LP.datos.meta("legalPendientes") || [];
      for (var i = 0; i < l.length; i++) {
        var c = l[i];
        if (c.empresaId !== s.empresaId || c.usuarioId !== s.usuarioId) continue;
        var session = LP.login.sesion();
        if (!session || session.usuarioId !== s.usuarioId || session.empresaId !== s.empresaId) return;
        if (c.estado === "rechazada") continue;
        try {
          await register(sb, c.empresaId, c, c.usuarioId);
        } catch (e) {
          var now = LP.login.sesion();
          if (!now || now.usuarioId !== s.usuarioId || now.empresaId !== s.empresaId) return;
          if (e.code === "42501" || e.code === "P0001" || /^(22|23)\d{3}$/.test(e.code || "")) {
            var saved = LP.datos.meta("legalPendientes") || [];
            var rejected = saved.filter(function (x) {
              return x.id === c.id;
            })[0];
            if (rejected) {
              rejected.estado = "rechazada";
              rejected.codigoError = String(e.code);
            }
            LP.datos.guardarMeta("legalPendientes", saved);
            if (LP.ui) LP.ui.toast(LP.t("leg.s"), { tipo: "aviso" });
            continue;
          }
          throw e;
        }
        session = LP.login.sesion();
        if (!session || session.usuarioId !== s.usuarioId || session.empresaId !== s.empresaId) return;
        var current = LP.datos.meta("legalPendientes") || [];
        LP.datos.guardarMeta(
          "legalPendientes",
          current.filter(function (x) {
            return x.id !== c.id;
          })
        );
      }
    })().finally(function () {
      sending = null;
    });
    return sending;
  }
  function button(text, attribute) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.setAttribute(attribute, "");
    b.textContent = text;
    return b;
  }
  /** A line of segments as DOM nodes: bold -> <strong>, italic -> <em>, the rest text. Text is never parsed as markup. */
  function domLine(line) {
    return line.map(function (s) {
      if (s.formato === "normal") return document.createTextNode(s.texto);
      var e = document.createElement(s.formato === "negrita" ? "strong" : "em");
      e.textContent = s.texto;
      return e;
    });
  }
  /** One block of LP.LEGALES.documentos[tipo].bloques as an element (h1-h3, p with <br>, ul/li). */
  function domBlock(b) {
    var e;
    if (b.tipo === "titulo") {
      e = document.createElement("h" + b.nivel);
      e.append.apply(e, domLine(b.linea));
    } else if (b.tipo === "lista") {
      e = document.createElement("ul");
      b.items.forEach(function (item) {
        var li = document.createElement("li");
        li.append.apply(li, domLine(item));
        e.appendChild(li);
      });
    } else {
      e = document.createElement("p");
      b.lineas.forEach(function (line, i) {
        if (i) e.appendChild(document.createElement("br"));
        e.append.apply(e, domLine(line));
      });
    }
    return e;
  }
  function seeDocument(type) {
    var d = LP.LEGALES.documentos[type];
    if (!d) return;
    var previous = document.activeElement,
      layer = document.createElement("div");
    layer.className = "legal-capa legal-documento";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-label", d.titulo);
    var box = document.createElement("article");
    box.className = "legal-caja";
    layer.appendChild(box);
    var closeBtn = button(LP.t("leg.u"), "data-cerrar-documento"),
      downloadBtn = button(LP.t("leg.v"), "data-descargar-documento"),
      footer = document.createElement("small");
    footer.textContent = LP.t("leg.w") + " " + d.id + " · SHA-256 " + d.sha256;
    box.append(closeBtn, downloadBtn);
    d.bloques.forEach(function (b) {
      box.appendChild(domBlock(b));
    });
    box.appendChild(footer);
    document.body.appendChild(layer);
    function close() {
      layer.remove();
      if (previous && previous.isConnected) previous.focus();
    }
    layer.querySelector("[data-cerrar-documento]").onclick = close;
    layer.querySelector("[data-descargar-documento]").onclick = function () {
      LP.util.descargar("routero-" + d.id + ".txt", d.texto, "text/plain;charset=utf-8");
    };
    layer.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "Tab") {
        var b = layer.querySelectorAll("button"),
          p = document.activeElement;
        if (e.shiftKey && p === b[0]) {
          e.preventDefault();
          b[1].focus();
        } else if (!e.shiftKey && p === b[1]) {
          e.preventDefault();
          b[0].focus();
        }
      }
    });
    layer.querySelector("button").focus();
  }
  function accounts() {
    var s = LP.login && LP.login.sesion(),
      l = (LP.datos && LP.datos.meta("legalPendientes")) || [],
      r = { pendientes: 0, rechazadas: 0 };
    l.forEach(function (c) {
      if (s && c.usuarioId === s.usuarioId && c.empresaId === s.empresaId)
        r[c.estado === "rechazada" ? "rechazadas" : "pendientes"]++;
    });
    return r;
  }
  function abandon() {
    last = null;
  }
  function signOut() {
    last = null;
    identity = null;
  }
  async function exportIt() {
    var sb = LP.login && LP.login.cliente(),
      cursor = null,
      until = null,
      events = [],
      docs = {};
    if (!sb) return;
    do {
      var r = await sb.rpc("routero_legal_evidencias", { p_empresa: null, p_cursor: cursor, p_hasta: until });
      if (r.error) throw r.error;
      var d = r.data;
      events = events.concat(d.eventos);
      d.documentos.forEach(function (x) {
        docs[x.id] = x;
      });
      if (d.hay_mas && (!d.cursor || d.cursor === cursor)) throw new Error(LP.t("leg.x"));
      cursor = d.cursor;
      until = d.hasta;
    } while (d.hay_mas);
    LP.util.descargar(
      "routero-aceptaciones.json",
      JSON.stringify(
        {
          hasta: until,
          eventos: events,
          documentos: Object.keys(docs).map(function (k) {
            return docs[k];
          }),
        },
        null,
        2
      ),
      "application/json"
    );
  }
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-legal-doc]");
      if (a) {
        e.preventDefault();
        seeDocument(a.getAttribute("data-legal-doc"));
      }
      var b = e.target.closest && e.target.closest("[data-legal-exportar]");
      if (b) {
        b.disabled = true;
        exportIt()
          .catch(function () {
            LP.ui.toast(LP.t("leg.y"), { tipo: "aviso" });
          })
          .finally(function () {
            b.disabled = false;
          });
      }
    });
  }
  return {
    enlaces: links,
    casillas: checkboxes,
    validar: validate,
    metadatosRegistro: recordMetadata,
    antesDeSesion: beforeSession,
    registrarActual: registerCurrent,
    sincronizarPendientes: syncPending,
    documentos: documentos,
    listo: ready,
    cuentas: accounts,
    abandonar: abandon,
    cerrarSesion: signOut,
  };
})();
