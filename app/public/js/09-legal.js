/* Aceptaciones separadas, documentos versionados y evidencia autenticada.
   La lectura de privacidad no autoriza publicidad, cookies opcionales ni cobros. */
var LP = (window.LP = window.LP || {});
LP.legal = (function () {
  "use strict";
  var ultima = null,
    enviando = null,
    identidad = null;
  function omitido() {
    return !!window.LP_SIN_LEGAL;
  } // pruebas locales; el servidor nunca confía en esta bandera
  function listo() {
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
  function el(tag, attrs, hijos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] === true) e.setAttribute(k, "");
      else if (attrs[k] !== false && attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, String(attrs[k]));
    });
    (hijos || []).forEach(function (h) {
      e.appendChild(typeof h === "string" ? document.createTextNode(h) : h);
    });
    return e;
  }
  function enlaceDoc(k, texto) {
    return el("a", { href: "legal/" + k + ".html", target: "_blank", rel: "noopener", "data-legal-doc": k }, [texto]);
  }
  /** Links to the legal documents, as nodes. conExportar: also the "Download my acceptances" button (Settings → About only; never on
      the sign-in or loading screens). */
  function enlaces(conExportar) {
    var nav = el("nav", { class: "legal-enlaces", "aria-label": LP.t("leg.1") });
    Object.keys(LP.LEGALES.documentos).forEach(function (k, i) {
      if (i) nav.appendChild(document.createTextNode(" · "));
      nav.appendChild(enlaceDoc(k, LP.LEGALES.documentos[k].titulo));
    });
    if (!(conExportar && LP.login && LP.login.sesion())) return [nav];
    return [nav, el("button", { type: "button", class: "btn", "data-legal-exportar": true }, [LP.t("leg.2")])];
  }
  /** The two acceptance boxes (terms, privacy) for `contexto`, or null when legal acceptance is off. */
  function casillas(contexto, opcional) {
    if (omitido()) return null;
    function casilla(attr, antes, doc, texto) {
      var caja = el("input", { type: "checkbox" });
      caja.setAttribute(attr, "");
      return el("label", { class: "casilla" }, [caja, " ", el("span", {}, [antes + " ", enlaceDoc(doc, texto), "."])]);
    }
    return el(
      "fieldset",
      { class: "legal-casillas", "data-legal-contexto": contexto, "data-legal-opcional": opcional ? "1" : null },
      [
        el("legend", {}, [LP.t("leg.3")]),
        casilla("data-legal-terminos", LP.t("leg.4"), "terminos", LP.t("leg.5")),
        casilla("data-legal-privacidad", LP.t("leg.6"), "privacidad", LP.t("leg.7")),
        el("p", { class: "sub" }, [LP.t("leg.8") + " " + (opcional ? LP.t("leg.9") : LP.t("leg.a"))]),
      ]
        .concat(!listo() ? [el("p", { class: "legal-borrador" }, [LP.t("leg.b")])] : [])
        .concat([el("p", { class: "legal-error", role: "alert" })])
    );
  }
  function validar(el) {
    if (omitido()) return true;
    var f = el.querySelector("[data-legal-contexto]");
    if (!f) return true;
    var t = f.querySelector("[data-legal-terminos]").checked,
      p = f.querySelector("[data-legal-privacidad]").checked;
    if (f.hasAttribute("data-legal-opcional")) return true;
    var msg = !listo() ? LP.t("leg.c") : !t || !p ? LP.t("leg.d") : "";
    f.querySelector(".legal-error").textContent = msg;
    if (msg) {
      f.querySelector(!t ? "[data-legal-terminos]" : "[data-legal-privacidad]").focus();
      return false;
    }
    ultima = {
      id: crypto.randomUUID(),
      contexto: f.getAttribute("data-legal-contexto"),
      documentos: documentos(),
      terminos: true,
      privacidad: true,
      ocurridaCliente: new Date().toISOString(),
    };
    var s = LP.login && LP.login.sesion(),
      correo = el.querySelector("#lg-correo");
    ultima.actor = s
      ? { usuarioId: s.usuarioId, empresaId: s.empresaId }
      : identidad
        ? { usuarioId: identidad.usuarioId }
        : null;
    ultima.correoEsperado = correo ? correo.value.trim().toLowerCase() : "";
    return true;
  }
  function publica(c) {
    return {
      id: c.id,
      contexto: c.contexto,
      documentos: c.documentos,
      terminos: c.terminos,
      privacidad: c.privacidad,
      ocurridaCliente: c.ocurridaCliente,
    };
  }
  function metadatosRegistro() {
    return !omitido() && ultima ? { routero_legal: JSON.parse(JSON.stringify(publica(ultima))) } : {};
  }
  async function registrar(sb, empresa, captura, usuario) {
    var r = await sb.rpc("routero_legal_aceptar", {
      p_evento: captura.id,
      p_empresa: empresa || null,
      p_contexto: captura.contexto,
      p_documentos: captura.documentos,
      p_terminos: captura.terminos,
      p_privacidad: captura.privacidad,
      p_ocurrida_cliente: captura.ocurridaCliente,
      p_usuario_esperado: usuario,
    });
    if (r.error) throw r.error;
    if (!r.data || r.data.id !== captura.id || !r.data.fecha_servidor || isNaN(Date.parse(r.data.fecha_servidor)))
      throw new Error(LP.t("leg.e"));
    return r.data;
  }
  function pedir(sb, usuario) {
    return new Promise(function (ok, mal) {
      var caja = document.createElement("div");
      caja.className = "legal-capa";
      caja.setAttribute("role", "dialog");
      caja.setAttribute("aria-modal", "true");
      caja.setAttribute("aria-label", LP.t("leg.f"));
      caja.appendChild(
        el("section", { class: "legal-caja" }, [
          el("h2", {}, [LP.t("leg.g")]),
          casillas("sesion"),
          el("button", { type: "button", class: "btn btn-primario", "data-legal-continuar": true }, [LP.t("leg.h")]),
          el("button", { type: "button", class: "btn", "data-legal-salir": true }, [LP.t("leg.i")]),
        ])
      );
      document.body.appendChild(caja);
      caja.querySelector("[data-legal-salir]").onclick = function () {
        caja.remove();
        ok(false);
      };
      caja.querySelector("[data-legal-continuar]").onclick = async function () {
        if (!validar(caja)) return;
        this.disabled = true;
        try {
          await registrar(sb, null, ultima, usuario);
          ultima = null;
          caja.remove();
          ok(true);
        } catch (e) {
          caja.querySelector(".legal-error").textContent = LP.t("leg.j");
          this.disabled = false;
        }
      };
      caja.querySelector("input").focus();
    });
  }
  async function antesDeSesion(sb, usuario, correo) {
    if (omitido() || !listo()) return true;
    if (
      ultima &&
      ((ultima.actor && ultima.actor.usuarioId !== usuario) ||
        (ultima.correoEsperado && ultima.correoEsperado !== String(correo || "").toLowerCase()))
    )
      throw new Error(LP.t("leg.k"));
    identidad = { usuarioId: usuario };
    var r = await sb.rpc("routero_legal_estado", {});
    if (r.error) throw r.error;
    if (!r.data || r.data.usuario_id !== usuario) throw new Error(LP.t("leg.l"));
    if (r.data && r.data.habilitado) {
      var ds = documentos();
      if (
        Object.keys(ds).some(function (k) {
          return r.data[k + "_id"] !== ds[k].id;
        })
      )
        throw new Error(LP.t("leg.m"));
    }
    if (ultima) {
      await registrar(sb, null, ultima, usuario);
      ultima = null;
      return true;
    }
    return r.data && r.data.vigente ? true : pedir(sb, usuario);
  }
  async function registrarActual(contexto) {
    if (omitido() || !listo()) return;
    var s = LP.login && LP.login.sesion();
    if (!s || !ultima || ultima.contexto !== contexto) throw new Error(LP.t("leg.n"));
    if (!ultima.actor || ultima.actor.usuarioId !== s.usuarioId || ultima.actor.empresaId !== s.empresaId)
      throw new Error(LP.t("leg.o"));
    var captura = publica(ultima);
    ultima = null;
    captura.empresaId = s.empresaId;
    captura.usuarioId = s.usuarioId;
    var l = (LP.datos.meta("legalPendientes") || []).slice();
    l.push(captura);
    LP.datos.guardarMeta("legalPendientes", l);
    // Se conserva la fecha declarada y se distingue de la fecha del servidor.
    try {
      await sincronizarPendientes();
    } catch (e) {
      if (LP.ui) LP.ui.toast(LP.t("leg.q"), { tipo: "info" });
    }
  }
  function sincronizarPendientes() {
    if (omitido() || !listo()) return Promise.resolve();
    if (enviando) return enviando;
    enviando = (async function () {
      var s = LP.login && LP.login.sesion();
      if (!s) return;
      var sb = LP.login.cliente(),
        l = LP.datos.meta("legalPendientes") || [];
      for (var i = 0; i < l.length; i++) {
        var c = l[i];
        if (c.empresaId !== s.empresaId || c.usuarioId !== s.usuarioId) continue;
        var ses = LP.login.sesion();
        if (!ses || ses.usuarioId !== s.usuarioId || ses.empresaId !== s.empresaId) return;
        if (c.estado === "rechazada") continue;
        try {
          await registrar(sb, c.empresaId, c, c.usuarioId);
        } catch (e) {
          var ahora = LP.login.sesion();
          if (!ahora || ahora.usuarioId !== s.usuarioId || ahora.empresaId !== s.empresaId) return;
          if (e.code === "42501" || e.code === "P0001" || /^(22|23)\d{3}$/.test(e.code || "")) {
            var guardadas = LP.datos.meta("legalPendientes") || [];
            var rechazada = guardadas.filter(function (x) {
              return x.id === c.id;
            })[0];
            if (rechazada) {
              rechazada.estado = "rechazada";
              rechazada.codigoError = String(e.code);
            }
            LP.datos.guardarMeta("legalPendientes", guardadas);
            if (LP.ui) LP.ui.toast(LP.t("leg.s"), { tipo: "aviso" });
            continue;
          }
          throw e;
        }
        ses = LP.login.sesion();
        if (!ses || ses.usuarioId !== s.usuarioId || ses.empresaId !== s.empresaId) return;
        var actual = LP.datos.meta("legalPendientes") || [];
        LP.datos.guardarMeta(
          "legalPendientes",
          actual.filter(function (x) {
            return x.id !== c.id;
          })
        );
      }
    })().finally(function () {
      enviando = null;
    });
    return enviando;
  }
  function boton(texto, atributo) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.setAttribute(atributo, "");
    b.textContent = texto;
    return b;
  }
  /** A line of segments as DOM nodes: bold -> <strong>, italic -> <em>, the rest text. Text is never parsed as markup. */
  function lineaDom(linea) {
    return linea.map(function (s) {
      if (s.formato === "normal") return document.createTextNode(s.texto);
      var e = document.createElement(s.formato === "negrita" ? "strong" : "em");
      e.textContent = s.texto;
      return e;
    });
  }
  /** One block of LP.LEGALES.documentos[tipo].bloques as an element (h1-h3, p with <br>, ul/li). */
  function bloqueDom(b) {
    var e;
    if (b.tipo === "titulo") {
      e = document.createElement("h" + b.nivel);
      e.append.apply(e, lineaDom(b.linea));
    } else if (b.tipo === "lista") {
      e = document.createElement("ul");
      b.items.forEach(function (item) {
        var li = document.createElement("li");
        li.append.apply(li, lineaDom(item));
        e.appendChild(li);
      });
    } else {
      e = document.createElement("p");
      b.lineas.forEach(function (linea, i) {
        if (i) e.appendChild(document.createElement("br"));
        e.append.apply(e, lineaDom(linea));
      });
    }
    return e;
  }
  function verDocumento(tipo) {
    var d = LP.LEGALES.documentos[tipo];
    if (!d) return;
    var anterior = document.activeElement,
      capa = document.createElement("div");
    capa.className = "legal-capa legal-documento";
    capa.setAttribute("role", "dialog");
    capa.setAttribute("aria-modal", "true");
    capa.setAttribute("aria-label", d.titulo);
    var caja = document.createElement("article");
    caja.className = "legal-caja";
    capa.appendChild(caja);
    var cerrarBtn = boton(LP.t("leg.u"), "data-cerrar-documento"),
      descargarBtn = boton(LP.t("leg.v"), "data-descargar-documento"),
      pie = document.createElement("small");
    pie.textContent = LP.t("leg.w") + " " + d.id + " · SHA-256 " + d.sha256;
    caja.append(cerrarBtn, descargarBtn);
    d.bloques.forEach(function (b) {
      caja.appendChild(bloqueDom(b));
    });
    caja.appendChild(pie);
    document.body.appendChild(capa);
    function cerrar() {
      capa.remove();
      if (anterior && anterior.isConnected) anterior.focus();
    }
    capa.querySelector("[data-cerrar-documento]").onclick = cerrar;
    capa.querySelector("[data-descargar-documento]").onclick = function () {
      LP.util.descargar("routero-" + d.id + ".txt", d.texto, "text/plain;charset=utf-8");
    };
    capa.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        cerrar();
      }
      if (e.key === "Tab") {
        var b = capa.querySelectorAll("button"),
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
    capa.querySelector("button").focus();
  }
  function cuentas() {
    var s = LP.login && LP.login.sesion(),
      l = (LP.datos && LP.datos.meta("legalPendientes")) || [],
      r = { pendientes: 0, rechazadas: 0 };
    l.forEach(function (c) {
      if (s && c.usuarioId === s.usuarioId && c.empresaId === s.empresaId)
        r[c.estado === "rechazada" ? "rechazadas" : "pendientes"]++;
    });
    return r;
  }
  function abandonar() {
    ultima = null;
  }
  function cerrarSesion() {
    ultima = null;
    identidad = null;
  }
  async function exportar() {
    var sb = LP.login && LP.login.cliente(),
      cursor = null,
      hasta = null,
      eventos = [],
      docs = {};
    if (!sb) return;
    do {
      var r = await sb.rpc("routero_legal_evidencias", { p_empresa: null, p_cursor: cursor, p_hasta: hasta });
      if (r.error) throw r.error;
      var d = r.data;
      eventos = eventos.concat(d.eventos);
      d.documentos.forEach(function (x) {
        docs[x.id] = x;
      });
      if (d.hay_mas && (!d.cursor || d.cursor === cursor)) throw new Error(LP.t("leg.x"));
      cursor = d.cursor;
      hasta = d.hasta;
    } while (d.hay_mas);
    LP.util.descargar(
      "routero-aceptaciones.json",
      JSON.stringify(
        {
          hasta: hasta,
          eventos: eventos,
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
        verDocumento(a.getAttribute("data-legal-doc"));
      }
      var b = e.target.closest && e.target.closest("[data-legal-exportar]");
      if (b) {
        b.disabled = true;
        exportar()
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
    enlaces: enlaces,
    casillas: casillas,
    validar: validar,
    metadatosRegistro: metadatosRegistro,
    antesDeSesion: antesDeSesion,
    registrarActual: registrarActual,
    sincronizarPendientes: sincronizarPendientes,
    documentos: documentos,
    listo: listo,
    cuentas: cuentas,
    abandonar: abandonar,
    cerrarSesion: cerrarSesion,
  };
})();
