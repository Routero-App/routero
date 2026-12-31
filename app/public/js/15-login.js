/* =====================================================================
   15-login.js — Sign-in, companies and team (LP.login)
   Routero mode (optional): email + password with Supabase Auth, "Create my company",
   invitations, choosing a company, per-role permissions (LP.permisos) and the company brand.
   Off if window.ROUTERO has no url/key. Business data lives in memory and is synced with Supabase (js/01-store.js).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.login = (function () {
  "use strict";
  var U = LP.util;
  var cfg = window.ROUTERO || null;
  var active = !!(cfg && cfg.url && cfg.publishableKey) && !window.LP_SIN_LOGIN;
  var ROLES_LIST = LP.i18n.vivo(function () {
    return { dueno: LP.t("perm.1c"), despacho: LP.t("perm.1d"), vendedor: LP.t("pers.a"), chofer: LP.t("pers.8") };
  });
  var BRAND_KEYS = [
    "nombre",
    "nombreCorto",
    "eslogan",
    "logo",
    "colorPrincipal",
    "colorAcento",
    "telefono",
    "email",
    "sitioWeb",
    "ciudad",
    "estado",
    "logoEnRecibo",
  ];
  var customer = null,
    layer = null,
    onReady = null,
    authSession = null,
    memberships = [],
    session = null,
    recovering = false;
  // The app's public address and the Routero website (public; also in js/28-config.js and venta/config.json)
  var HOST_APP = "app.routerodispatch.com",
    WEB_ROUTERO = "https://routerodispatch.com/";
  var sessionReview = 0,
    pendingOnes = []; // open invitations addressed to the session's email (routero_invitaciones_pendientes)
  function isNetwork(e) {
    return !!e && !e.status && !e.code && /fetch|network|load failed|offline|conexi[oó]n/i.test(String(e.message || e));
  }
  /* Sign-in refused because the sign-up email was never confirmed ("Confirm email" is ON in Supabase Auth). */
  function isUnconfirmed(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || e || ""),
      c = String((e && (e.code || e.error_code)) || "");
    return /email not confirmed/i.test(t) || c === "email_not_confirmed";
  }
  /* This tab's sessionStorage (js/02-preferences.js): without a session, "anon"; with a session, by user hash. */
  function tab(uid) {
    return LP.prefs.sesion(uid || null);
  }
  function reauthenticate() {
    sessionReview++;
    recovering = false;
    tab().quitar("elegir-clave");
    authSession = null;
    session = null;
    memberships = [];
    pendingOnes = [];
    removeNotice();
    LP.prefs.descargar(); // preferences and accessibility: the login screen's settings come back
    LP.permisos.poner(null);
    if (LP.legal) LP.legal.cerrarSesion();
    pEnter(LP.t("login.1"));
  }

  function profileName(m) {
    return (m.perfil && m.perfil.nombre) || ROLES_LIST[m.rol] || m.rol || LP.t("perm.1e");
  }

  /* ---------- errors in Spanish ---------- */
  function msgError(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || e || ""),
      c = String((e && (e.code || e.error_code)) || "");
    if (LP.captcha.esError(e)) return LP.t(e.sinCargar ? "login.captchaCaido" : "login.captcha");
    if (/invalid login credentials/i.test(t) || c === "invalid_credentials") return LP.t("login.2");
    if (isUnconfirmed(e)) return LP.t("login.3");
    if (/already registered|already been registered|user_already_exists/i.test(t + c)) return LP.t("login.4");
    if (/password should be at least|weak_password|at least 8/i.test(t + c)) {
      // Supabase Auth says why (AuthWeakPasswordError.reasons): the server's rule decides, the client only explains it
      var by = (e && e.reasons) || [];
      if (by.indexOf("pwned") >= 0) return LP.t("login.debilFiltrada");
      if (by.indexOf("characters") >= 0) return LP.t("login.debilCaracteres");
      return LP.t("login.5");
    }
    // The hourly email limit belongs to the whole project: this person did nothing too many times (supabase/tests/load, "Phase 3").
    if ((c === "over_email_send_rate_limit" && /email rate limit/i.test(t)) || (e && e.status === 504))
      return LP.t("login.lleno");
    if (/rate limit|too many|over_.*_rate_limit/i.test(t + c)) return LP.t("login.6");
    if (/invitacion invalida/i.test(t)) return LP.t("login.7");
    if (/nombre invalido/i.test(t)) return LP.t("login.8");
    if (/demasiadas empresas/i.test(t)) return LP.t("login.9");
    if (/sin permiso|42501|permission denied/i.test(t + c)) return LP.t("login.a");
    if (/correo sin confirmar/i.test(t)) return LP.t("login.b");
    if (/el creador de la empresa conserva/i.test(t)) return LP.t("login.c");
    if (/debe quedar al menos un miembro activo con equipo:gestionar/i.test(t)) return LP.t("login.d");
    if (/debe quedar al menos un miembro activo con perfiles:editar/i.test(t)) return LP.t("login.e");
    if (/debe quedar al menos un miembro/i.test(t)) return LP.t("login.f");
    if (/perfil en uso/i.test(t)) return LP.t("login.g");
    if (/ya hay un perfil con ese nombre/i.test(t)) return LP.t("login.h");
    if (/perfil invalido|permiso desconocido|campo invalido/i.test(t)) return LP.t("login.i");
    if (/jwt|token.*expired|not authenticated/i.test(t)) return LP.t("login.j");
    if (/failed to fetch|networkerror|load failed|network/i.test(t)) return LP.t("login.k");
    if (/valid email|email address.*invalid|invalid.*email/i.test(t)) return LP.t("login.l");
    return LP.t("login.m") + (t ? " (" + t.slice(0, 80) + ")" : "");
  }

  /* ---------- pantalla ---------- */
  function mount() {
    if (layer) return layer;
    layer = document.createElement("div");
    layer.id = "login";
    layer.className = "login";
    document.body.appendChild(layer);
    return layer;
  }
  function unmount() {
    LP.captcha.quitar();
    if (layer) layer.remove();
    layer = null;
    LP.door.open();
  }
  /* Language selector on the entry screen (before signing in): changes this device's language and redraws the screen. */
  var redraw = null;
  function languageSelector() {
    var cur = LP.i18n.idioma(),
      sel = h("select", { id: "lg-idioma", class: "entrada", "aria-label": LP.t("idioma.rot") });
    LP.i18n.disponibles().forEach(function (d) {
      var o = h("option", { value: d.code }, [d.nombre]);
      if (d.code === cur) o.selected = true;
      sel.appendChild(o);
    });
    return h("div", { class: "lg-idioma" }, [sel]);
  }
  function bindLanguage(el) {
    var sel = el.querySelector("#lg-idioma");
    if (sel)
      sel.onchange = function () {
        var r = layer._redib;
        LP.i18n.cambiar(sel.value);
        if (r) r();
      };
  }
  /** Draws a login screen from DOM nodes: cuerpo goes before the error line, pie (buttons) in a .login-pie row after it.
   *  loading: nothing to do on this screen yet, so the truck door may cover it. Its language list and links are left
   *  out, because the keyboard would reach them behind the door. */
  function screen(title, body, footer, loading) {
    if (layer && layer._legalCaptura) layer.removeEventListener("click", layer._legalCaptura, true);
    LP.captcha.quitar(); // each screen mounts its own widget (montar) after it is drawn
    var box = h("div", { class: "login-caja", role: "main" }, [
      h("div", { class: "login-marca" }, [
        h("img", { src: "iconos/routero-small.svg", alt: "", width: "36", height: "36" }),
        "Routero",
      ]),
      loading ? "" : languageSelector(),
      h("h1", { class: "login-titulo" }, [title]),
    ]);
    (body || []).forEach(function (n) {
      box.appendChild(n);
    });
    box.appendChild(h("div", { id: "lg-error", class: "login-error", role: "alert", "aria-live": "assertive" }));
    if (footer && footer.length) box.appendChild(h("div", { class: "login-pie" }, footer));
    if (LP.legal && !loading)
      LP.legal.enlaces().forEach(function (n) {
        box.appendChild(n);
      });
    box.appendChild(guardBox());
    mount().replaceChildren(box);
    layer.toggleAttribute("data-abriendo", !!loading);
    if (!loading) LP.door.open();
    if (LP.legal && layer.querySelector("input")) {
      // The checkboxes are asked for ONCE: when the account is created (sign-up). On sign-in, if the person
      // hasn't accepted the current version yet (never, or because a new one was published), LP.legal.beforeSession shows a window once.
      var contexts = {};
      ["login.crearTitulo", "login.crearInvitado"].forEach(function (k) {
        contexts[LP.t(k)] = "registro";
      });
      var context = contexts[title];
      if (context) {
        var b0 = layer.querySelector("[data-enviar], #lg-crear-ok"),
          checkboxes = LP.legal.casillas(context, context === "recuperacion");
        if (b0 && checkboxes) b0.parentNode.insertBefore(checkboxes, b0);
        layer._legalCaptura = function (ev) {
          var b = ev.target.closest && ev.target.closest("[data-enviar], #lg-crear-ok");
          if (b && !LP.legal.validar(layer)) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          }
        };
        layer.addEventListener("click", layer._legalCaptura, true);
      }
    }
    layer._redib = redraw;
    redraw = null; // only screens that can be redrawn without losing anything offer it
    bindLanguage(layer);
    var first = layer.querySelector("[data-foco]");
    // initial focus goes to the first field, but NEVER takes focus away from someone who already started typing in another field of this screen
    if (first)
      setTimeout(function () {
        try {
          var already = document.activeElement;
          if (!already || already === document.body || !layer.contains(already)) first.focus();
        } catch (e) {
          /* nada */
        }
      }, 30);
    return layer;
  }
  /** A big company arrives in several pages: says what is being read and how many records have arrived. No percentage and no time
   *  left, because the server doesn't say how many there are. A small company fits in one page and never sees this. */
  function followFirstRead(line) {
    var KIND = {
      clientes: "login.lee.clientes",
      productos: "login.lee.productos",
      variantes: "login.lee.productos",
      rutas: "login.lee.entregas",
      paradas: "login.lee.entregas",
      ventas: "login.lee.ventas",
      existencias: "login.lee.inventario",
      movimientos: "login.lee.inventario",
    };
    LP.syncEntidad.alLeerPagina(function (entity, rows) {
      line.textContent = LP.t(KIND[entity] || "login.lee.resto", { n: rows.toLocaleString(LP.i18n.idioma()) });
      LP.door.say(line.textContent);
    });
  }
  /** The box on top of the card. It looks away while a password is being typed (css: .lg-caja). */
  function guardBox() {
    return h("div", { class: "lg-caja", "aria-hidden": "true" }, [
      h("span", { class: "lg-solapa" }),
      h("span", { class: "lg-solapa" }),
      h("span", { class: "lg-cinta" }),
      h("span", { class: "lg-ojo" }),
      h("span", { class: "lg-ojo" }),
    ]);
  }
  /** Shimmering preview of the app (sidebar strip + three cards) shown while the company's first read runs.
   *  Decorative only: the text under it is what assistive technology reads. */
  function loadingSkeleton() {
    var e = node("div", "esqueleto-app");
    e.id = "lg-esqueleto";
    e.setAttribute("aria-hidden", "true");
    var bar = node("div", "esqueleto-barra");
    for (var i = 0; i < 4; i++) bar.appendChild(node("span", "esqueleto"));
    var body = node("div", "esqueleto-cuerpo");
    for (var j = 0; j < 3; j++) {
      var t = node("div", "esqueleto-tarjeta");
      t.appendChild(node("span", "esqueleto esqueleto-ancho"));
      t.appendChild(node("span", "esqueleto"));
      t.appendChild(node("span", "esqueleto esqueleto-corto"));
      body.appendChild(t);
    }
    e.appendChild(bar);
    e.appendChild(body);
    return e;
  }
  function node(label, className, text) {
    var n = document.createElement(label);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  /** Element with attributes (true = present with no value; false/null/undefined = left out) and children (nodes or text). */
  function h(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === true) e.setAttribute(k, "");
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, String(v));
    });
    (children || []).forEach(function (n) {
      e.appendChild(typeof n === "string" ? document.createTextNode(n) : n);
    });
    return e;
  }
  /** Big primary button of a form (data-enviar: Enter in any field presses it). */
  function sendButton(id, text, send) {
    return h(
      "button",
      { type: "button", class: "btn btn-primario btn-enorme", id: id, "data-enviar": send !== false },
      [text]
    );
  }
  function footerButton(id, text) {
    return h("button", { type: "button", class: "btn", id: id }, [text]);
  }
  function button(text, className, onPress) {
    var b = node("button", className, text);
    b.type = "button";
    b.onclick = onPress;
    return b;
  }
  function error(t) {
    var e = layer && layer.querySelector("#lg-error");
    if (e) e.textContent = t || "";
  }
  /* Before creating a company: asks the server whether a free trial is still available. Resolves true to go ahead, false when the person
     chose "Not now". A failed request rejects (nothing is created). */
  function confirmWithoutTest() {
    return customer.rpc("routero_prueba_disponible").then(function (r) {
      if (r.error) throw r.error;
      if (!r.data) return true;
      return LP.ui.confirmar(r.data === "ip" ? LP.t("login.notrial.network") : LP.t("login.notrial.account"), {
        titulo: LP.t("login.notrial.title"),
        textoSi: LP.t("login.notrial.yes"),
        textoNo: LP.t("login.notrial.no"),
      });
    });
  }
  function busy(b, yes, text) {
    if (!b) return;
    b.disabled = !!yes;
    // working, not switched off: while busy the button shows an indeterminate bar (.btn[aria-busy])
    b.setAttribute("aria-busy", yes ? "true" : "false");
    if (text) b.textContent = text;
  }
  /** The request worked: the button says so (with a check) for a moment, then the app opens. */
  function success(b, key) {
    if (!b) return Promise.resolve();
    b.setAttribute("aria-busy", "false");
    b.classList.add("btn-hecho");
    b.textContent = "✓ " + LP.t(key);
    return new Promise(function (ready) {
      setTimeout(ready, 650);
    });
  }
  /** A weak password on a refused attempt (client minimum or the server): the bars flash; the text stays as typed. */
  function passwordRejection(h, e) {
    if (
      h &&
      (!e ||
        /weak_password|password should be at least|at least 8/i.test(String(e.code || "") + String(e.message || "")))
    )
      h.rechazar();
  }
  function field(id, label, type, valor, extra) {
    extra = extra || {};
    var etq = h("label", { for: id }, [label]);
    if (type === "password") {
      var key = h("input", {
        id: id,
        type: "password",
        autocomplete: extra.nueva ? "new-password" : "current-password",
        value: valor || "",
        "data-foco": !!extra.foco,
      });
      var ver = h(
        "button",
        { type: "button", class: "btn lg-ver", "data-ver": id, "aria-label": LP.t("login.q"), "aria-pressed": "false" },
        [LP.t("login.n")]
      );
      return h("div", { class: "campo" }, [etq, h("div", { class: "lg-clave" }, [key, ver])]);
    }
    var email = type === "email";
    var entry = h("input", {
      id: id,
      type: type || "text",
      value: valor || "",
      autocomplete: extra.auto || "off",
      inputmode: email ? "email" : null,
      autocapitalize: email ? "off" : null,
      autocorrect: email ? "off" : null,
      spellcheck: email ? "false" : null,
      "data-foco": !!extra.foco,
      maxlength: extra.max || null,
    });
    return h("div", { class: "campo" }, [etq, entry]);
  }
  function bindCommon(el) {
    el.querySelectorAll("[data-ver]").forEach(function (b) {
      b.onclick = function () {
        var i = el.querySelector("#" + b.getAttribute("data-ver")),
          ver = i.type === "password";
        i.type = ver ? "text" : "password";
        b.textContent = ver ? LP.t("login.o") : LP.t("login.n");
        b.setAttribute("aria-pressed", ver ? "true" : "false");
        b.setAttribute("aria-label", ver ? LP.t("login.p") : LP.t("login.q"));
      };
    });
    el.querySelectorAll("input").forEach(function (i) {
      i.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          var b = el.querySelector("[data-enviar]");
          if (b && !b.disabled) b.click();
        }
      });
    });
  }
  function value(id) {
    var i = layer.querySelector("#" + id);
    return i ? i.value.trim() : "";
  }
  /** What is missing or wrong is said at its own field, with the focus there; the line under the form is for the server's answers. */
  function refuse(id, key) {
    error("");
    LP.comun.marcarError(layer.querySelector("#" + id), LP.t(key));
  }
  function valid(email) {
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  }

  /* ---------- pantallas ---------- */
  function pEnter(message, email, unconfirmed) {
    redraw = function () {
      pEnter(
        unconfirmed ? LP.t("login.3") : message,
        layer && layer.querySelector("#lg-correo") ? layer.querySelector("#lg-correo").value : email,
        unconfirmed
      );
    };
    if (LP.legal) LP.legal.abandon();
    var el = screen(
      LP.t("login.r"),
      [
        field("lg-correo", LP.t("login.s"), "email", email, { auto: "username", foco: true }),
        field("lg-clave", LP.t("login.t"), "password", ""),
        sendButton("lg-entrar", LP.t("login.r")),
        h("button", { type: "button", class: "lg-enlace", id: "lg-olvide" }, [LP.t("login.u")]),
        h("div", { id: "lg-reenvio-caja" }),
      ],
      [footerButton("lg-crear", LP.t("login.irCrear"))].concat(LP.invitado.activo() ? [keepTrying()] : [])
    );
    bindCommon(el);
    if (message) error(message);
    function typedEmail() {
      return value("lg-correo").toLowerCase();
    }
    LP.captcha.mount(el.querySelector("#lg-entrar"));
    if (unconfirmed) offerResend(typedEmail, confirmationUrl, false);
    el.querySelector("#lg-entrar").onclick = function () {
      var c = value("lg-correo").toLowerCase(),
        k = el.querySelector("#lg-clave").value;
      if (!valid(c)) return refuse("lg-correo", "login.x");
      if (!k) return refuse("lg-clave", "login.y");
      var b = el.querySelector("#lg-entrar");
      error("");
      busy(b, true, LP.t("login.z"));
      LP.captcha
        .withToken(function (extra) {
          return customer.auth.signInWithPassword({ email: c, password: k, options: extra });
        })
        .then(function (r) {
          if (r.error) throw r.error;
          return withSession(r.data.session);
        })
        .catch(function (e) {
          error(msgError(e));
          busy(b, false, LP.t("login.r"));
          if (isUnconfirmed(e) && layer && layer.querySelector("#lg-reenvio-caja")) {
            unconfirmed = true;
            offerResend(typedEmail, confirmationUrl, true);
          }
        });
    };
    el.querySelector("#lg-olvide").onclick = function () {
      pForgot(value("lg-correo"));
    };
    el.querySelector("#lg-crear").onclick = function () {
      pCreate();
    };
  }
  /** Star PassPRNT comes back in a new browser tab, which has no session (it lives in the tab that printed, still open). */
  function pPrinted(res) {
    redraw = function () {
      pPrinted(res);
    };
    var el = screen(
      res.ok ? LP.t("imp.o") : LP.t("imp.9"),
      [h("p", { id: "lg-impreso", role: "status" }, [(res.ok ? "" : res.mensaje + " ") + LP.t("imp.regreso")])],
      [footerButton("lg-entrar-aqui", LP.t("imp.entrarAqui"))]
    );
    el.querySelector("#lg-entrar-aqui").onclick = function () {
      pEnter();
    };
  }
  function pForgot(email) {
    redraw = function () {
      pForgot(layer && layer.querySelector("#lg-correo") ? layer.querySelector("#lg-correo").value : email);
    };
    if (LP.legal) LP.legal.abandon();
    var el = screen(
      LP.t("login.u"),
      [
        h("p", { class: "sub mb" }, [LP.t("login.10")]),
        field("lg-correo", LP.t("login.s"), "email", email, { auto: "username", foco: true }),
        sendButton("lg-enviar", LP.t("login.11")),
      ],
      [footerButton("lg-volver", LP.t("login.12"))]
    );
    bindCommon(el);
    LP.captcha.mount(el.querySelector("#lg-enviar"));
    el.querySelector("#lg-volver").onclick = function () {
      pEnter();
    };
    el.querySelector("#lg-enviar").onclick = function () {
      var c = value("lg-correo").toLowerCase();
      if (!valid(c)) return refuse("lg-correo", "login.x");
      var b = el.querySelector("#lg-enviar");
      error("");
      busy(b, true, LP.t("login.13"));
      LP.captcha
        .withToken(function (extra) {
          return customer.auth.resetPasswordForEmail(
            c,
            Object.assign(
              { redirectTo: (LP.nativo && LP.nativo.backUrl("auth")) || location.origin + location.pathname },
              extra
            )
          );
        })
        .then(function (r) {
          if (r.error) throw r.error;
          screen(LP.t("login.14"), [
            h("p", { class: "texto-confirmar" }, [LP.t("login.15")]),
            sendButton("lg-volver", LP.t("login.16"), false),
          ]);
          layer.querySelector("#lg-volver").onclick = function () {
            pEnter();
          };
        })
        .catch(function (e) {
          error(msgError(e));
          busy(b, false, LP.t("login.11"));
        });
    };
  }
  /** The person proved the mailbox is theirs (email link) and now chooses the password: a new one after "Forgot my password", or the
   *  first one of a new account. Until it is saved nothing else opens, not even after a reload (the tab remembers it).
   *  The first password is asked here and not on the sign-up form because anyone can type someone else's email there: a password
   *  written before the mailbox is proven could belong to another person, and the server throws it away (migration 20261227000100). */
  function pNewPassword(first) {
    redraw = function () {
      pNewPassword(first);
    };
    if (LP.legal && !first) LP.legal.abandon();
    recovering = true;
    tab().guardar("elegir-clave", first ? "primera" : "nueva");
    var body = [
      field("lg-k1", LP.t(first ? "login.1e" : "login.18"), "password", "", { nueva: true, foco: true }),
      field("lg-k2", LP.t("login.19"), "password", "", { nueva: true }),
      sendButton("lg-guardar", LP.t("login.1a")),
    ];
    if (first)
      body.unshift(
        h("p", { class: "sub mb" }, [LP.t("login.claveNota")]),
        field("lg-nombre", LP.t("login.1d"), "text", "", { auto: "nickname", max: 80 })
      );
    var el = screen(LP.t(first ? "login.claveTitulo" : "login.17"), body);
    bindCommon(el);
    var meter = LP.clave.medidor(el.querySelector("#lg-k1"), {
      boton: el.querySelector("#lg-guardar"),
      contexto: function () {
        return [authSession && authSession.user && authSession.user.email, value("lg-nombre")];
      },
    });
    el.querySelector("#lg-guardar").onclick = function () {
      var a = el.querySelector("#lg-k1").value,
        b2 = el.querySelector("#lg-k2").value;
      if (a.length < LP.clave.MINIMUM) {
        meter.rechazar();
        return error(LP.t("login.5"));
      }
      if (a !== b2) return refuse("lg-k2", "login.1b");
      var b = el.querySelector("#lg-guardar");
      error("");
      busy(b, true, LP.t("login.guardando"));
      customer.auth
        // the name too: whatever was written with this email before the mailbox was proven is replaced
        .updateUser(first ? { password: a, data: { nombre: value("lg-nombre") } } : { password: a })
        .then(function (r) {
          if (r.error) throw r.error;
          recovering = false;
          tab().quitar("elegir-clave");
          return success(b, "login.claveGuardada").then(function () {
            return customer.auth.getSession();
          });
        })
        .then(function (s) {
          return withSession(s.data.session);
        })
        .catch(function (e) {
          b.classList.remove("btn-hecho");
          error(msgError(e));
          passwordRejection(meter, e);
          busy(b, false, LP.t("login.1a"));
        });
    };
  }
  /** Sign-up with an email address. Supabase Auth insists on a password, so it gets a random one that nobody sees and that stops working
   *  the moment the mailbox is confirmed; the person chooses theirs right after (pNewPassword). Promise<session|null>. */
  function confirmationUrl() {
    return (LP.nativo && LP.nativo.backUrl("auth")) || location.origin + location.pathname;
  }
  function register(email) {
    return LP.captcha
      .withToken(function (extra) {
        return customer.auth.signUp({
          email: email,
          password: "Aa1!" + crypto.randomUUID(),
          options: Object.assign(
            {
              emailRedirectTo: confirmationUrl(),
              data: LP.legal ? LP.legal.recordMetadata() : {},
            },
            extra
          ),
        });
      })
      .then(function (r) {
        if (r.error) throw r.error;
        if (r.data.user && r.data.user.identities && r.data.user.identities.length === 0)
          throw { message: "User already registered" };
        return r.data.session || null;
      });
  }

  /* ---------- "Send the email again" (sign-up confirmation) ----------
     The address and the cooldown live only in memory (never in localStorage/IndexedDB): after a reload the person signs in
     again and, if the email is still unconfirmed, is offered the same action (login.3). */
  var RESEND_MS = 60000;
  var resendUntil = {},
    resendClock = null,
    lastResend = null;
  function isNetworkFailure(e) {
    return isNetwork(e) || !!(e && e.name === "AuthRetryableFetchError");
  }
  function isSendLimit(e) {
    var t = String((e && (e.message || e.msg)) || ""),
      c = String((e && (e.code || e.error_code)) || "");
    return (
      !!e &&
      (e.status === 429 ||
        /over_.*rate_limit|rate limit|too many|only request this once|for security purposes/i.test(t + " " + c))
    );
  }
  function resendWait(email) {
    return Math.max(0, Math.ceil(((resendUntil[email] || 0) - Date.now()) / 1000));
  }
  function notice(t) {
    var a = layer && layer.querySelector("#lg-reenvio-msg");
    if (a) a.textContent = t || "";
  }
  /* aria-disabled (not disabled) so the focus stays on the button while the countdown runs */
  function paintResend(b, email) {
    var s = resendWait(email);
    b.textContent = s ? LP.t("login.reenviarEspera", { s: s }) : LP.t("login.reenviar");
    b.setAttribute("aria-disabled", s ? "true" : "false");
    return s;
  }
  function relojReenvio(b, readEmail) {
    clearTimeout(resendClock);
    (function tic() {
      if (!layer || layer.querySelector("#lg-reenviar") !== b) return; // the screen changed: stop
      if (paintResend(b, readEmail())) {
        resendClock = setTimeout(tic, 1000);
        if (resendClock && resendClock.unref) resendClock.unref();
      }
    })();
  }
  function showResult(r) {
    lastResend = r;
    if (!r) {
      error("");
      notice("");
      return;
    }
    if (r.ok) {
      error("");
      notice(LP.t(r.clave));
    } else {
      notice("");
      error(LP.t(r.clave));
    }
  }
  /** Wires the #lg-reenviar button already in the screen. readEmail() gives the typed address; readUrl() the redirect, which is the
      same one the sign-up used (confirmationUrl). */
  function bindResend(readEmail, readUrl, newOne) {
    var b = layer.querySelector("#lg-reenviar");
    if (!b) return;
    LP.captcha.mount(b);
    if (newOne) lastResend = null;
    else if (lastResend && lastResend.correo === readEmail()) showResult(lastResend);
    relojReenvio(b, readEmail);
    b.onclick = function () {
      var c = readEmail();
      if (!valid(c)) return error(LP.t("login.x"));
      if (resendWait(c)) return; // inside the cooldown (it starts with the request, so rapid taps send one): nothing is sent
      resendUntil[c] = Date.now() + RESEND_MS;
      showResult(null);
      relojReenvio(b, readEmail);
      var url = readUrl();
      Promise.resolve()
        .then(function () {
          return LP.captcha.withToken(function (extra) {
            return customer.auth.resend({
              type: "signup",
              email: c,
              options: Object.assign({ emailRedirectTo: url }, extra),
            });
          });
        })
        .then(function (r) {
          if (r && r.error) throw r.error;
          return { ok: true, clave: "login.reenvioOk" };
        })
        .catch(function (e) {
          // never the server's own text: only our messages
          if (isNetworkFailure(e)) {
            delete resendUntil[c];
            return { ok: false, clave: "login.k" };
          } // nothing was sent: allow trying again
          if (LP.captcha.esError(e)) {
            delete resendUntil[c];
            return { ok: false, clave: "login.captcha" };
          }
          return { ok: false, clave: isSendLimit(e) ? "login.reenvioLimite" : "login.m" };
        })
        .then(function (res) {
          res.correo = c;
          var current = layer && layer.querySelector("#lg-reenviar");
          if (current) {
            showResult(res);
            relojReenvio(current, readEmail);
          } else lastResend = res;
        });
    };
  }
  /** The "send the email again" link and the line that announces its result. */
  function resendNodes() {
    return [
      h("button", { type: "button", class: "lg-enlace", id: "lg-reenviar" }, [LP.t("login.reenviar")]),
      h("div", { id: "lg-reenvio-msg", class: "sub", role: "status", "aria-live": "polite" }),
    ];
  }
  /** Shows the action under a sign-in that failed because the email is not confirmed (the screen has an empty #lg-reenvio-caja). */
  function offerResend(readEmail, readUrl, newOne) {
    var box = layer && layer.querySelector("#lg-reenvio-caja");
    if (!box) return;
    box.replaceChildren.apply(box, resendNodes());
    bindResend(readEmail, readUrl, newOne);
  }
  function pRevise(email, finalKey, newOne) {
    redraw = function () {
      pRevise(email, finalKey, false);
    };
    screen(
      LP.t("login.14"),
      [
        h("p", { class: "texto-confirmar" }, [LP.t("login.1g") + " " + email + LP.t(finalKey)]),
        sendButton("lg-volver", LP.t("login.1c"), false),
      ].concat(resendNodes())
    );
    layer.querySelector("#lg-volver").onclick = function () {
      pEnter(undefined, email);
    };
    bindResend(
      function () {
        return email;
      },
      confirmationUrl,
      newOne !== false
    );
  }
  /** Create account: only the email and the two acceptances. The password and the name come after the mailbox is proven, and the company
   *  after that (or the invitation, for someone who was invited). */
  function pCreate() {
    redraw = function () {
      pCreate();
    };
    if (LP.legal) LP.legal.abandon();
    var guest = LP.invitado.activo();
    var el = screen(
      LP.t(guest ? "login.crearInvitado" : "login.crearTitulo"),
      [
        h("p", { class: "sub" }, [LP.t(guest ? "login.crearInvitadoNota" : "login.crearNota")]),
        field("lg-correo", LP.t("login.s"), "email", "", { auto: "username", foco: true }),
        sendButton("lg-crear-ok", LP.t("login.crearBoton")),
      ],
      [footerButton("lg-volver", LP.t("login.irEntrar"))].concat(guest ? [keepTrying()] : [])
    );
    bindCommon(el);
    LP.captcha.mount(el.querySelector("#lg-crear-ok"));
    el.querySelector("#lg-volver").onclick = function () {
      pEnter();
    };
    el.querySelector("#lg-crear-ok").onclick = function () {
      var c = value("lg-correo").toLowerCase();
      if (!valid(c)) return refuse("lg-correo", "login.x");
      var b = el.querySelector("#lg-crear-ok");
      error("");
      busy(b, true, LP.t("login.1f"));
      register(c)
        .then(function (ses) {
          if (!ses) return pRevise(c, LP.invitado.activo() ? "login.reviseInvitado" : "login.1h");
          // a project that doesn't ask to confirm the email gives the session at once
          authSession = ses;
          pNewPassword(true);
        })
        .catch(function (e) {
          error(msgError(e));
          busy(b, false, LP.t("login.crearBoton"));
        });
    };
  }
  /** Someone trying Routero without an account can always go back to what they were doing. */
  function keepTrying() {
    var b = footerButton("lg-seguir", LP.t("prueba.seguir"));
    b.onclick = function () {
      if (LP.legal) LP.legal.abandon();
      unmount();
      setTimeout(function () {
        document.getElementById("prueba-guardar").focus(); // once js/18-accessibility.js has given the app behind back to the keyboard
      }, 0);
    };
    return b;
  }
  /* ---------- invitations by email ----------
     The person types no code: the server lists the open invitations addressed to their session's confirmed email
     (routero_invitaciones_pendientes) and one card per invitation is shown here, built with DOM nodes. */
  function invitationCard(inv) {
    var t = node("div", "lg-invitacion-tarjeta"),
      company = (inv.empresa && inv.empresa.nombre) || "",
      profile = (inv.perfil && inv.perfil.nombre) || LP.t("perm.1e");
    t.setAttribute("data-invitacion", inv.id);
    t.appendChild(node("p", "nombre-fila", LP.t("login.inv.texto", { empresa: company, perfil: profile })));
    if (inv.invitado_por_nombre)
      t.appendChild(node("p", "sub", LP.t("login.inv.por", { nombre: inv.invitado_por_nombre })));
    t.appendChild(node("p", "sub", LP.t("login.inv.vence", { fecha: U.dateTime(inv.vence) })));
    var actions = node("div", "lg-invitacion-acciones"),
      yes = button(LP.t("login.1m"), "btn btn-primario", function () {
        acceptInvitation(inv, t, yes, no);
      }),
      no = button(LP.t("login.inv.rechazar"), "btn", function () {
        rejectInvitation(inv, t, yes, no);
      });
    actions.appendChild(yes);
    actions.appendChild(no);
    t.appendChild(actions);
    return t;
  }
  function putCards(el) {
    if (!pendingOnes.length) return;
    var title = el.querySelector(".login-titulo"),
      box = node("div", "lg-invitaciones");
    pendingOnes.forEach(function (inv) {
      box.appendChild(invitationCard(inv));
    });
    title.parentNode.insertBefore(box, title.nextSibling);
  }
  function removeCard(inv, t) {
    pendingOnes = pendingOnes.filter(function (x) {
      return x.id !== inv.id;
    });
    var box = t.parentNode;
    t.remove();
    if (box && !box.children.length) box.remove();
  }
  function acceptInvitation(inv, t, yes, no) {
    var actor = authSession;
    error("");
    busy(yes, true, LP.t("login.1o"));
    no.disabled = true;
    customer
      .rpc("routero_aceptar_invitacion", { p_id: inv.id })
      .then(function (r) {
        if (authSession !== actor || recovering) return;
        if (r.error) throw r.error;
        tab(actor.user.id).guardar("empresa", r.data.empresa_id); // enters the company they accepted directly
        pendingOnes = [];
        return withSession(actor);
      })
      .catch(function (e) {
        error(msgError(e));
        if (/invitacion invalida/i.test(String(e && e.message))) return removeCard(inv, t);
        busy(yes, false, LP.t("login.1m"));
        no.disabled = false;
      });
  }
  function rejectInvitation(inv, t, yes, no) {
    var actor = authSession;
    error("");
    busy(no, true);
    yes.disabled = true;
    customer
      .rpc("routero_rechazar_invitacion", { p_id: inv.id })
      .then(function (r) {
        if (authSession !== actor || recovering) return;
        if (r.error) throw r.error;
        removeCard(inv, t);
      })
      .catch(function (e) {
        error(msgError(e));
        if (/invitacion invalida/i.test(String(e && e.message))) return removeCard(inv, t);
        busy(no, false);
        yes.disabled = false;
      });
  }
  /* A person who already has a company and receives an invitation doesn't go through the choose screen: when the company opens they're told
     with a banner (DOM nodes) and "View" opens the selector with the cards. */
  var noticeNode = null;
  function removeNotice() {
    if (noticeNode) noticeNode.remove();
    noticeNode = null;
  }
  function notifyInvitations() {
    removeNotice();
    if (!pendingOnes.length) return;
    var a = node("div", "lg-aviso-invitacion"),
      txt =
        pendingOnes.length === 1
          ? LP.t("login.inv.aviso", { empresa: (pendingOnes[0].empresa && pendingOnes[0].empresa.nombre) || "" })
          : LP.t("login.inv.avisos", { n: pendingOnes.length });
    a.id = "lg-aviso-invitacion";
    noticeNode = a;
    a.setAttribute("role", "status");
    a.appendChild(node("span", "", txt));
    a.appendChild(
      button(LP.t("login.inv.ver"), "btn btn-chico btn-primario", function () {
        removeNotice();
        pChoose();
      })
    );
    document.body.appendChild(a);
  }
  function pNoCompany() {
    redraw = function () {
      pNoCompany();
    };
    var el = screen(
      LP.t("login.1q"),
      [
        h("p", { class: "sub mb" }, [
          LP.t("login.1r") +
            " " +
            (authSession && authSession.user ? authSession.user.email : "") +
            " " +
            LP.t("login.1s"),
        ]),
        field("lg-empresa", LP.t("login.1t"), "text", LP.invitado.empresa(), { max: 120, foco: true }),
        sendButton("lg-crear-ok", LP.t("login.v")),
      ],
      [footerButton("lg-salir", LP.t("leg.i"))]
    );
    bindCommon(el);
    putCards(el);
    var account = document.createElement("a");
    account.href = "legal/eliminar-cuenta.html";
    account.className = "btn";
    account.textContent = LP.t("cuenta.bcuenta");
    var footer = el.querySelector(".login-pie") || el;
    footer.appendChild(account);
    el.querySelector("#lg-salir").onclick = exit;
    function follow(action, b, t) {
      var actor = authSession.user.id,
        email = authSession.user.email;
      error("");
      busy(b, true, LP.t("login.1w"));
      (LP.legal ? LP.legal.beforeSession(customer, actor, email) : Promise.resolve(true))
        .then(function (yes) {
          if (!yes) {
            exit();
            return;
          }
          if (!authSession || authSession.user.id !== actor) throw new Error(LP.t("sy.f"));
          return action().then(function (done) {
            if (done === false) return busy(b, false, t); // "Not now": same form, name kept
            return withSession(authSession);
          });
        })
        .catch(function (e) {
          error(msgError(e));
          busy(b, false, t);
        });
    }
    el.querySelector("#lg-crear-ok").onclick = function () {
      var co = value("lg-empresa");
      if (!co) return error(LP.t("asis.q"));
      follow(
        function () {
          return confirmWithoutTest().then(function (next) {
            if (!next) return false;
            return customer.rpc("routero_crear_empresa", { p_nombre: co }).then(function (r) {
              if (r.error) throw r.error;
            });
          });
        },
        el.querySelector("#lg-crear-ok"),
        LP.t("login.v")
      );
    };
  }
  function pChoose() {
    redraw = function () {
      pChoose();
    };
    var el = screen(
      LP.t("login.1x"),
      [
        h(
          "div",
          { class: "lg-empresas" },
          memberships.map(function (m, i) {
            return h("button", { type: "button", class: "opcion-grande lg-empresa", "data-i": i }, [
              h("span", {}, [String(m.empresa || "")]),
              h("span", { class: "sub" }, [profileName(m)]),
            ]);
          })
        ),
      ],
      [footerButton("lg-salir", LP.t("leg.i"))]
    );
    el.querySelector("#lg-salir").onclick = exit;
    putCards(el);
    el.querySelectorAll(".lg-empresa").forEach(function (b) {
      b.onclick = function () {
        choose(memberships[+b.getAttribute("data-i")]);
      };
    });
  }

  /* ---------- session and company ---------- */
  function withSession(ses) {
    if (recovering) return Promise.resolve();
    if (!ses) return pEnter();
    var review = ++sessionReview;
    function current() {
      return review === sessionReview && !recovering && authSession === ses;
    }
    authSession = ses;
    pendingOnes = [];
    screen(LP.t("login.1w"), [h("p", { class: "sub" }, [LP.t("login.1y")])], null, true);
    return (LP.legal ? LP.legal.beforeSession(customer, ses.user.id, ses.user.email) : Promise.resolve(true))
      .then(function (yes) {
        if (!current()) return null;
        if (!yes) {
          exit();
          return null;
        }
        return customer.rpc("routero_mis_membresias");
      })
      .then(function (r) {
        if (!r || !current()) return;
        if (r.error) {
          if (/jwt|expired|401/i.test(String(r.error.message) + r.error.code))
            return customer.auth.signOut().then(function () {
              pEnter(LP.t("login.j"));
            });
          throw r.error;
        }
        memberships = Array.isArray(r.data) ? r.data : [];
        // a single query per sign-in (no polling): the invitations addressed to this session's confirmed email
        return customer.rpc("routero_invitaciones_pendientes").then(function (ri) {
          if (!current()) return;
          // entering doesn't depend on this notice: if it fails, this session enters without invitations
          if (ri.error) console.warn("routero_invitaciones_pendientes:", ri.error.message || ri.error);
          pendingOnes = !ri.error && Array.isArray(ri.data) ? ri.data : [];
          if (!memberships.length) return pNoCompany();
          if (memberships.length === 1) return choose(memberships[0]);
          // the company chosen in this tab (on reload it isn't asked again)
          var chosen = tab(ses.user.id).leer("empresa"),
            m = memberships.filter(function (x) {
              return x.empresa_id === chosen;
            })[0];
          if (m) return choose(m);
          pChoose();
        });
      })
      .catch(function (e) {
        if (!current()) return;
        if (/jwt|expired|401|PGRST30[12]/i.test(String(e.message) + e.code + e.status)) return reauthenticate();
        screen(
          LP.t("login.1z"),
          [h("p", { class: "texto-confirmar" }, [msgError(e)]), sendButton("lg-reint", LP.t("imp.p"), false)],
          [footerButton("lg-salir", LP.t("leg.i"))]
        );
        layer.querySelector("#lg-reint").onclick = function () {
          withSession(ses);
        };
        layer.querySelector("#lg-salir").onclick = exit;
      });
  }
  function nameOf(user) {
    var m = (user && user.user_metadata) || {};
    return String(m.nombre || (user && user.email ? user.email.split("@")[0] : LP.t("login.24")));
  }
  function choose(m) {
    if (recovering || !authSession) return;
    LP.invitado.empacar(); // what was made without an account is set apart before the store becomes this company's
    var user = authSession.user,
      actor = authSession;
    var own = (session = {
      rol: m.rol,
      perfil: m.perfil || null,
      empresaId: m.empresa_id,
      empresa: m.empresa,
      usuarioId: user.id,
      correo: user.email,
      nombre: nameOf(user),
    });
    LP.permisos.poner(session);
    // The "Routero admin" button in My session only exists for the platform operator (the server decides).
    customer.rpc("routero_soy_operador").then(function (r) {
      if (session === own && !r.error && r.data === true) own.operador = true;
    });
    tab(user.id).guardar("empresa", m.empresa_id);
    removeNotice();
    var line = node("p", "sub", LP.t("login.cargando"));
    line.setAttribute("role", "status");
    screen(LP.t("login.1w"), [loadingSkeleton(), line], null, true);
    LP.door.close();
    LP.door.say(line.textContent);
    followFirstRead(line);
    // The in-memory copy belongs to THIS company and starts empty: before showing anything everything is fetched from the server
    // (the person's preferences and the company's data). Without a server there's no entering: Routero only works online.
    return LP.datos
      .iniciar({ empresaId: m.empresa_id, nombre: m.empresa })
      .then(function () {
        if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar(); // nothing from another company's customization
        if (LP.marca.liberar) LP.marca.liberar();
        applyServerBrand(m);
        applyServerCustomization(m);
        return LP.prefs.cargar(customer, user.id);
      })
      .then(function () {
        return LP.syncEntidad.abrir();
      })
      .then(function () {
        if (authSession !== actor || session !== own) return; // while it was loading, someone signed out or changed company
        if (!LP.permisos.puede("config:empresa") && LP.datos.asistentePendiente()) LP.datos.finishWizard();
        unmount();
        if (onReady) {
          var f = onReady;
          onReady = null;
          f();
        } else if (LP.invitado.traeAlgo()) {
          // the app was already drawn for the trial: the menu gains the account's buttons and the screen leaves the sample company
          LP.marca.aplicar();
          onShow();
          LP.ui.refrescar();
          LP.invitado
            .llevar()
            .catch(function (e) {
              console.error(e);
              LP.ui.toast(LP.t("prueba.llevadoError"), { tipo: "peligro" });
            })
            .then(function () {
              LP.ui.ir(LP.permisos.inicio()); // after the question it may ask: changing screen closes the dialogs
              LP.asistente.iniciar();
            });
        } else if (LP.ui) {
          LP.marca.aplicar();
          LP.ui.ir(LP.permisos.inicio());
        }
        if (LP.ui && LP.ui.paintChip) LP.ui.paintChip();
        notifyInvitations();
      })
      .catch(function (e) {
        if (authSession !== actor || session !== own) return;
        if (/jwt|expired|401|PGRST30[12]/i.test(String(e.message) + e.code + e.status)) return reauthenticate();
        var retry = button(LP.t("imp.p"), "btn btn-primario btn-enorme", function () {
          choose(m);
        });
        retry.id = "lg-reint";
        var close = button(LP.t("leg.i"), "btn", exit);
        close.id = "lg-salir";
        screen(LP.t("login.1z"), [node("p", "texto-confirmar", msgError(e)), retry], [close]);
      });
  }
  /** The company's brand (server) wins on all its devices. */
  function applyServerBrand(m) {
    var c = LP.datos.config(),
      before = JSON.stringify([c.marca, c.vendedorActual, c.empresa.nombre]),
      brand = m.marca || {};
    c.marca = c.marca || {};
    var nameBefore = c.marca.nombre || "";
    BRAND_KEYS.forEach(function (k) {
      if (brand[k] !== undefined && brand[k] !== null) c.marca[k] = brand[k];
    });
    if (m.empresa) {
      var other = nameBefore !== m.empresa && !brand.nombreCorto; // this device carried another company's name
      c.empresa.nombre = m.empresa;
      if (!brand.nombre) c.marca.nombre = m.empresa;
      if (other || /^Mi empresa$/.test(c.marca.nombreCorto || "")) c.marca.nombreCorto = brand.nombreCorto || m.empresa;
    }
    c.vendedorActual = session.nombre;
    if (JSON.stringify([c.marca, c.vendedorActual, c.empresa.nombre]) !== before) LP.datos.guardarConfig(c);
    LP.marca.aplicar();
    // new company (the server only has the name) and the person entering is the owner: what's already on this device is uploaded
    if (LP.permisos.puede("config:empresa") && !brand.colorPrincipal) setTimeout(uploadBrand, 0);
  }
  function uploadBrand() {
    if (!active || !session || !LP.permisos.puede("config:empresa") || !customer) return Promise.resolve();
    var src = LP.datos.config().marca || {},
      brand = {};
    BRAND_KEYS.forEach(function (k) {
      if (src[k] !== undefined) brand[k] = src[k];
    });
    return customer.rpc("routero_guardar_marca", { p_empresa: session.empresaId, p_marca: brand }).then(
      function (r) {
        if (r.error) LP.ui.avisoServidor(r.error);
      },
      function (e) {
        LP.ui.avisoServidor(e);
      }
    );
  }
  /* ---------- company customization (vocabulary, modules, views, receipt, look) ----------
     The server stores ONE versioned object per company. On the device it lives in config.personalizacion and its "account"
     (which company it belongs to, which server version it is and whether there's an unsent change) in config.personalizacionMeta. */
  function metaPers(c, companyId) {
    var x = c.personalizacionMeta;
    return x && x.empresaId === companyId ? x : null;
  }
  function applyServerCustomization(m) {
    if (!LP.pers) return;
    var c = LP.datos.config(),
      id = session.empresaId,
      meta = metaPers(c, id),
      before = JSON.stringify([c.personalizacion, c.personalizacionMeta]);
    var ver = Number(m.personalizacion_version) || 0,
      srv = m.personalizacion && typeof m.personalizacion === "object" ? m.personalizacion : {};
    var upload = false;
    if (ver > 0 && !(meta && meta.pendiente)) {
      // the server's wins
      c.personalizacion = LP.pers.normalizar(srv);
      c.personalizacionMeta = { empresaId: id, version: ver };
    } else if (ver > 0) {
      // there's an unsent local change: it's kept and retried
      upload = true;
    } else {
      // the server has nothing yet
      if (c.personalizacionMeta && c.personalizacionMeta.empresaId !== id) {
        delete c.personalizacion;
        c.personalizacionMeta = { empresaId: id, version: 0 };
      } // it was another company's
      else {
        c.personalizacionMeta = {
          empresaId: id,
          version: 0,
          pendiente: !!(meta && meta.pendiente) || (!!c.personalizacion && !LP.pers.esDeFabrica(c.personalizacion)),
        };
        upload = !!c.personalizacionMeta.pendiente;
      }
    }
    if (JSON.stringify([c.personalizacion, c.personalizacionMeta]) !== before) LP.datos.guardarConfig(c);
    LP.pers.refrescar();
    if (upload && LP.permisos.puede("config:empresa")) setTimeout(uploadCustomization, 0);
  }
  /** Uploads this device's customization to the company (only with config:empresa). Promise: true if it was saved or wasn't needed. */
  var uploadingCustom = null;
  /** Tells the sync queue that the company's definitions changed (retries what was rejected for custom fields). */
  function definitionsChanged() {
    if (LP.syncEntidad && LP.syncEntidad.definitionsChanged)
      Promise.resolve(LP.syncEntidad.definitionsChanged()).catch(function () {
        /* retried on the next change */
      });
  }
  function uploadCustomization(force, silent) {
    if (!active || !session || !customer || !LP.pers || !LP.permisos.puede("config:empresa"))
      return Promise.resolve(true);
    if (uploadingCustom) return uploadingCustom; // a single upload at a time
    var c = LP.datos.config(),
      meta = metaPers(c, session.empresaId) || { empresaId: session.empresaId, version: 0 };
    if (!force && !meta.pendiente) return Promise.resolve(true);
    meta.pendiente = true;
    c.personalizacionMeta = meta;
    LP.datos.guardarConfig(c); // if the network drops, retried when it returns
    function failure(e) {
      if (!silent) LP.ui.avisoServidor(e);
      return false;
    }
    var p = Promise.resolve()
      .then(function () {
        return customer.rpc("routero_guardar_personalizacion", {
          p_empresa: session.empresaId,
          p_personalizacion: LP.pers.paraServidor(c.personalizacion),
        });
      })
      .then(function (r) {
        if (r.error) return failure(r.error);
        var c2 = LP.datos.config();
        c2.personalizacionMeta = { empresaId: session.empresaId, version: Number(r.data && r.data.version) || 0 };
        LP.datos.guardarConfig(c2);
        definitionsChanged();
        return true;
      }, failure)
      .then(function (ok) {
        uploadingCustom = null;
        return ok;
      });
    uploadingCustom = p;
    return p;
  }
  /** Before sending custom field values: uploads this device's pending customization. true if it's already up to date; false if it couldn't (retried on the next sync). */
  function customizationReady() {
    if (!active || !session || !LP.pers) return Promise.resolve(true);
    var meta = metaPers(LP.datos.config(), session.empresaId);
    if (!meta || !meta.pendiente) return Promise.resolve(true);
    return uploadCustomization(false, true);
  }
  /** Fetches the latest from the server (another device may have changed it). Only called by personalizacionLeida, when the version the read brought changed. */
  function fetchCustomization() {
    if (
      !active ||
      !session ||
      !customer ||
      !LP.pers ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    )
      return Promise.resolve();
    var c = LP.datos.config(),
      meta = metaPers(c, session.empresaId);
    if (meta && meta.pendiente) return uploadCustomization();
    return customer.rpc("routero_personalizacion", { p_empresa: session.empresaId }).then(
      function (r) {
        var d = r && r.data;
        if (!d || !(Number(d.version) > ((meta && meta.version) || 0))) return;
        var c2 = LP.datos.config();
        c2.personalizacion = LP.pers.normalizar(d.datos || {});
        c2.personalizacionMeta = { empresaId: session.empresaId, version: Number(d.version) };
        LP.datos.guardarConfig(c2);
        LP.pers.refrescar(); // (guardarConfig already does it when notifying; here just in case)
        definitionsChanged();
        if (LP.ui && LP.ui.refrescar) LP.ui.refrescar(); // redraws the menu and the screen with the new names
      },
      function () {
        /* offline: tried again later */
      }
    );
  }
  /**
   * Called by the sync client with every read: routero_cambios_desde carries empresa.personalizacion_version. Nothing is fetched
   * unless the version is newer than this device's copy (or a local change is waiting to be uploaded): no refetch on every tab
   * return or reconnect (those trigger a sync read, which brings the version).
   */
  var customReading = null; // { clave, promesa }: the fetch in flight for a company and version (the pages of one read all announce the same version)
  function customizationRead(version) {
    if (!active || !session || !customer || !LP.pers) return Promise.resolve();
    var meta = metaPers(LP.datos.config(), session.empresaId);
    if (!(meta && meta.pendiente) && !(Number(version) > ((meta && meta.version) || 0))) return Promise.resolve();
    var key = session.empresaId + "|" + Number(version);
    if (customReading && customReading.clave === key) return customReading.promesa;
    var state = { clave: key, promesa: null },
      free = function () {
        if (customReading === state) customReading = null;
      };
    state.promesa = fetchCustomization();
    customReading = state;
    state.promesa.then(free, free);
    return state.promesa;
  }
  function exit() {
    if (LP.legal) LP.legal.cerrarSesion();
    var end = function () {
      // Even if Auth doesn't answer, nothing of this account stays in the tab for the next person.
      try {
        sessionStorage.clear();
      } catch (e) {
        /* almacenamiento no disponible */
      }
      LP.nativo.borrarGuardado();
      LP.prefs.descargar(); // the next person doesn't inherit this account's language or accessibility
      LP.permisos.poner(null);
      location.reload();
    };
    (customer ? customer.auth.signOut() : Promise.resolve()).then(end, end);
  }

  /* ---------- arranque ---------- */
  function start() {
    if (!active) return Promise.resolve();
    if (!window.supabase || !window.supabase.createClient) return Promise.resolve();
    if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar();
    if (LP.marca && LP.marca.neutro) LP.marca.neutro(); // before entering it isn't known which company it is: "Routero"
    // Email links that prove the mailbox: a sign-up confirmation chooses the first password, a reset the new one (also after a reload)
    var firstPassword = /(?:^#|[&?])type=signup(?:&|$)/.test(location.hash) || tab().leer("elegir-clave") === "primera";
    recovering =
      firstPassword || /(?:^#|[&?])type=recovery(?:&|$)/.test(location.hash) || tab().leer("elegir-clave") === "nueva";
    /* An email link (password reset, sign-up confirmation) that expired or was already used comes back as
       #error=access_denied&error_code=otp_expired&error_description=…: sign-in says so and offers a new link, and the error leaves the
       address (it is not a screen of the app). Before, the sign-in screen showed with no word about the link (tester, Dec 10). */
    var failedLink = /(?:^#|[&?])error_code=[A-Za-z0-9_]+/.test(location.hash);
    if (failedLink) {
      recovering = false;
      tab().quitar("elegir-clave");
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch (e) {
        /* nada */
      }
    }
    /* In a browser the Auth session lives in sessionStorage: it dies with the tab and never stays on a shared computer's disk. A phone
       belongs to one person, so the store apps keep it until they sign out (Matías, 2026-12-26). */
    customer = window.supabase.createClient(cfg.url, cfg.publishableKey, {
      auth: {
        storageKey: "routero-auth",
        storage: LP.nativo.activo ? window.localStorage : window.sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    /* From the sales website ("Start free trial"): ?crear=1 or #crear opens the Create account tab directly. Removed from the address once read. */
    var wantsCreate = !recovering && (/[?&]crear=1(?:&|$)/.test(location.search) || location.hash === "#crear");
    if (wantsCreate) {
      try {
        history.replaceState(
          null,
          "",
          location.pathname +
            location.search
              .replace(/([?&])crear=1(&|$)/, function (_, a, z) {
                return z ? a : "";
              })
              .replace(/\?$/, "")
        );
      } catch (e) {
        /* nada */
      }
    }
    /* Opening the bare app address (app.routerodispatch.com, nothing after the "/") without a session goes to the website, which
       explains Routero; its "Sign in" link comes back with ?entrar=1, which opens sign-in and leaves the address (tester, Dec 16).
       Any ?query or #hash (email links, a screen, ?crear=1), /index.html (the installed app), the store apps and every other host
       (previews, localhost, file://) open sign-in as before. */
    var toWeb =
      !recovering &&
      !failedLink &&
      !wantsCreate &&
      !(LP.nativo && LP.nativo.activo) &&
      location.hostname === HOST_APP &&
      location.pathname === "/" &&
      !location.search &&
      (!location.hash || location.hash === "#");
    if (/[?&]entrar=1(?:&|$)/.test(location.search)) {
      try {
        history.replaceState(
          null,
          "",
          location.pathname +
            location.search
              .replace(/([?&])entrar=1(&|$)/, function (_, a, z) {
                return z ? a : "";
              })
              .replace(/\?$/, "") +
            location.hash
        );
      } catch (e) {
        /* nada */
      }
    }
    if (recovering) pNewPassword(firstPassword);
    return new Promise(function (ready) {
      onReady = ready;
      customer.auth.onAuthStateChange(function (ev) {
        /* The library tells every tab of the browser about it, but only the tab that opened the link has the session to change the
           password. `recovering` already comes from its address: any other tab, a trial included, stays where it was. */
        if (ev === "PASSWORD_RECOVERY" && recovering) {
          sessionReview++;
          setTimeout(function () {
            if (!layer || !layer.querySelector("#lg-k1")) pNewPassword();
          }, 0);
        }
        // a trial has no session to lose when another tab signs out
        if (ev === "SIGNED_OUT" && !LP.invitado.activo()) {
          sessionReview++;
          setTimeout(reauthenticate, 0);
        }
      });
      var bootReview = sessionReview;
      customer.auth.getSession().then(
        function (r) {
          if (bootReview !== sessionReview) return;
          if (recovering) {
            if (r.data && r.data.session) authSession = r.data.session;
            else {
              // choosing a password needs the session the link gave: without it (it expired) the person asks for a new link
              recovering = false;
              tab().quitar("elegir-clave");
              pEnter(LP.t("login.enlaceVencido"));
            }
            return;
          }
          if (r.data && r.data.session) withSession(r.data.session);
          else if (LP.invitado.quiere()) {
            LP.invitado.empezar().then(function () {
              onReady = null;
              ready();
            });
          } else if (toWeb) location.replace(WEB_ROUTERO);
          else if (wantsCreate) pCreate();
          else {
            // the store apps keep the session and come back to the same window
            var printed = LP.nativo.activo ? null : LP.impresion.takeReturn();
            if (printed) pPrinted(printed.res);
            else pEnter(failedLink ? LP.t("login.enlaceVencido") : undefined);
          }
        },
        function () {
          if (!recovering && bootReview === sessionReview) pEnter();
        }
      );
    });
  }

  /* ---------- sidebar and user menu ---------- */
  function createExitIcon() {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "ic");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9");
    svg.appendChild(p);
    return svg;
  }
  function onShow() {
    LP.invitado.alMostrar();
    if (!active || !session) return;
    var footer = document.getElementById("barra-pie") || document.getElementById("barra");
    if (footer && !document.getElementById("btn-salir")) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "btn-salir";
      b.className = "btn-salir";
      b.appendChild(createExitIcon());
      var sp = document.createElement("span");
      sp.textContent = LP.t("leg.i");
      b.appendChild(sp);
      b.onclick = exit;
      footer.appendChild(b);
    }
    var seller = document.getElementById("vendedor-actual");
    if (seller) seller.onclick = userMenu;
    if (LP.a11y && LP.a11y.syncBarAccess) LP.a11y.syncBarAccess();
  }
  function userMenu() {
    document.body.classList.remove("cajon-abierto");
    var buttons = (
      LP.a11y
        ? [
            {
              texto: LP.a11y.t("a11y.title"),
              accion: function () {
                setTimeout(function () {
                  LP.a11y.abrir();
                }, 0);
              },
            },
          ]
        : []
    ).concat([{ texto: LP.t("sync.12") }]);
    LP.ui.modal({
      titulo: LP.t("login.27"),
      contenido: dom(
        "dl",
        { class: "ficha-datos" },
        dom("dt", null, LP.t("login.28")),
        dom("dd", null, session.nombre),
        dom("dt", null, LP.t("login.s")),
        dom("dd", null, session.correo || ""),
        dom("dt", null, LP.t("login.29")),
        dom("dd", null, session.empresa),
        dom("dt", null, LP.t("login.2a")),
        dom("dd", null, LP.permisos.perfil().nombre)
      ),
      botones: [
        {
          texto: LP.t("cuenta.menu"),
          accion: function () {
            location.hash = "#/cuenta";
          },
        },
      ]
        .concat(
          session.operador === true
            ? [
                {
                  texto: LP.t("adm.menu"),
                  accion: function () {
                    location.hash = "#/operador";
                  },
                },
              ]
            : []
        )
        .concat([
          {
            texto: LP.t("leg.i"),
            clase: "btn-peligro",
            accion: function () {
              exit();
              return false;
            },
          },
        ])
        .concat(buttons),
    });
  }

  /* ---------- Settings → Team (whoever has equipo:gestionar or perfiles:editar) ---------- */
  function paintTeam(el) {
    var P = LP.permisos,
      manages = P.puede("equipo:gestionar");
    dom.fill(el, [
      dom(
        "div",
        { class: "tarjeta-cab" },
        dom("div", null, dom("h3", null, LP.t("perm.17")), dom("p", { class: "sub" }, LP.t("login.2b")))
      ),
      manages ? dom("div", { id: "eq-personas" }) : null,
      dom("div", { id: "eq-perfiles", class: manages ? "mt" : null }),
    ]);
    if (manages) paintPeople(el.querySelector("#eq-personas"), el);
    if (LP.profilesUI)
      LP.profilesUI.pintar(el.querySelector("#eq-perfiles"), {
        alCambiar: function () {
          if (manages) paintPeople(el.querySelector("#eq-personas"), el);
        },
      });
  }
  /* The team's open invitations (DOM nodes): email, profile, expiry and "Cancel". There's no code or link to share:
     the invited person signs up or signs in with that email and the invitation appears by itself. */
  function paintInvitations(cont, list, msg, repaint) {
    if (!list || !list.length) return;
    var title = node("h4", "mt", LP.t("login.2m")),
      help = node("p", "sub", LP.t("login.inv.ayuda")),
      rows = node("div", "lista-filas");
    list.forEach(function (i) {
      var row = node("div", "fila-lista"),
        txt = node("div", "crece"),
        cancel = button(LP.t("login.inv.cancelar"), "btn btn-chico btn-peligro-borde", function () {
          msg("");
          cancel.disabled = true;
          customer
            .rpc("routero_cancelar_invitacion", { p_empresa: session.empresaId, p_id: i.id })
            .then(function (r) {
              if (r.error) throw r.error;
              LP.ui.toast(LP.t("login.inv.cancelada", { correo: i.correo }));
              repaint();
            })
            .catch(function (er) {
              msg(msgError(er));
              cancel.disabled = false;
            });
        });
      txt.appendChild(node("div", "nombre-fila", i.correo));
      txt.appendChild(
        node(
          "div",
          "sub",
          (i.perfil || ROLES_LIST[i.rol] || i.rol || "") + " " + LP.t("login.2n") + " " + U.dateTime(i.vence)
        )
      );
      row.appendChild(txt);
      row.appendChild(cancel);
      rows.appendChild(row);
    });
    cont.appendChild(title);
    cont.appendChild(help);
    cont.appendChild(rows);
  }
  function paintPeople(el, root) {
    dom.fill(el, [
      dom("h4", null, LP.t("login.2c")),
      dom("p", { class: "sub", role: "status" }, LP.t("login.2d")),
      LP.ui.esqueletoFilas(3),
    ]);
    Promise.all([
      customer.rpc("routero_equipo", { p_empresa: session.empresaId }),
      customer.rpc("routero_perfiles", { p_empresa: session.empresaId }),
    ])
      .then(function (rs) {
        if (rs[0].error) throw rs[0].error;
        if (rs[1].error) throw rs[1].error;
        var e = rs[0].data || { miembros: [], invitaciones: [] },
          profiles = rs[1].data || [];
        LP.login.hasTeam = (e.miembros || []).length > 1 || (e.invitaciones || []).length > 0;
        function options(sel) {
          return profiles.map(function (p) {
            return dom("option", { value: p.id, selected: p.id === sel }, p.nombre);
          });
        }
        dom.fill(el, [
          dom("h4", null, LP.t("login.2e")),
          dom(
            "div",
            { class: "rejilla r3" },
            dom(
              "div",
              { class: "campo" },
              dom("label", { for: "eq-correo" }, LP.t("login.2f")),
              dom("input", {
                id: "eq-correo",
                type: "email",
                inputmode: "email",
                autocapitalize: "off",
                autocomplete: "off",
              })
            ),
            dom(
              "div",
              { class: "campo" },
              dom("label", { for: "eq-perfil" }, LP.t("login.2a")),
              dom("select", { id: "eq-perfil" }, options(""))
            ),
            dom(
              "div",
              { class: "campo" },
              dom("label", { "aria-hidden": "true" }, "\u00a0"),
              dom("button", { type: "button", class: "btn btn-primario", id: "eq-invitar" }, LP.t("login.2g"))
            )
          ),
          dom("div", { id: "eq-error", class: "login-error", role: "alert" }),
          dom("h4", { class: "mt" }, LP.t("login.2h"), e.miembros.length, ")"),
          dom(
            "div",
            { class: "lista-filas", id: "eq-miembros" },
            e.miembros.map(function (m) {
              return dom(
                "div",
                { class: "fila-lista", "data-u": m.usuario_id },
                dom(
                  "div",
                  { class: "crece" },
                  dom(
                    "div",
                    { class: "nombre-fila" },
                    m.correo || m.usuario_id,
                    m.usuario_id === session.usuarioId ? " " + LP.t("fx.usted") : ""
                  ),
                  dom("div", { class: "sub" }, m.activa ? LP.t.val("Activo") : LP.t("login.2i"))
                ),
                dom(
                  "select",
                  { class: "chip", "data-perfil": "", "aria-label": LP.t("login.permail", { correo: m.correo || "" }) },
                  options(m.perfil_id)
                ),
                dom("button", { type: "button", class: "btn btn-chico", "data-guardar": "" }, LP.t("login.2j")),
                dom(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-chico " + (m.activa ? "btn-peligro-borde" : ""),
                    "data-baja": m.activa ? "1" : "0",
                  },
                  m.activa ? LP.t("login.2k") : LP.t("login.2l")
                )
              );
            })
          ),
        ]);
        var pendingEq = node("div");
        pendingEq.id = "eq-pendientes";
        el.appendChild(pendingEq);
        paintInvitations(
          pendingEq,
          e.invitaciones,
          function (t) {
            el.querySelector("#eq-error").textContent = t || "";
          },
          function () {
            paintPeople(el, root);
          }
        );
        function msg(t) {
          el.querySelector("#eq-error").textContent = t || "";
        }
        el.querySelector("#eq-invitar").onclick = async function () {
          var c = el.querySelector("#eq-correo").value.trim().toLowerCase();
          msg("");
          if (!valid(c)) return msg(LP.t("login.2o"));
          var actor = LP.login.sesion();
          if (!actor || !LP.permisos.puede("equipo:gestionar")) return msg(LP.t("login.2p"));
          var sel = el.querySelector("#eq-perfil");
          var boton = el.querySelector("#eq-invitar");
          boton.disabled = true;
          try {
            var current = LP.login.sesion();
            if (
              !current ||
              current.usuarioId !== actor.usuarioId ||
              current.empresaId !== actor.empresaId ||
              !LP.permisos.puede("equipo:gestionar")
            )
              throw new Error(LP.t("login.2q"));
            var r2 = await customer.rpc("routero_invitar_perfil", {
              p_empresa: actor.empresaId,
              p_correo: c,
              p_perfil: sel.value,
            });
            if (r2.error) throw r2.error;
            LP.login.hasTeam = true;
            paintPeople(el, root);
            LP.ui.toast(LP.t("login.invitada", { correo: r2.data.correo }));
          } catch (er) {
            msg(msgError(er));
            boton.disabled = false;
          }
        };
        el.onclick = function (ev) {
          // assigned (not added) so the handler isn't duplicated every time it's repainted
          var b = ev.target.closest ? ev.target.closest("[data-guardar],[data-baja]") : null;
          if (!b) return;
          var row = b.closest("[data-u]"),
            u = row.getAttribute("data-u"),
            profile = row.querySelector("[data-perfil]").value,
            activa = true;
          if (b.hasAttribute("data-baja")) activa = b.getAttribute("data-baja") === "0";
          msg("");
          customer
            .rpc("routero_asignar_perfil", {
              p_empresa: session.empresaId,
              p_usuario: u,
              p_perfil: profile,
              p_activa: activa,
            })
            .then(function (r3) {
              if (r3.error) throw r3.error;
              LP.ui.toast(LP.t("login.2x"));
              paintPeople(el, root);
            })
            .catch(function (er) {
              msg(msgError(er));
            });
        };
      })
      .catch(function (e) {
        dom.fill(el, dom("div", { class: "login-error" }, msgError(e)));
      });
  }

  return {
    /** Is there sign-in here? Not while someone tries Routero without an account: the app then works as without a server. */
    get activo() {
      return active && !LP.invitado.activo();
    },
    /** "Save my work" of someone without an account: sign-up opens over what they were doing. */
    guardarPrueba: pCreate,
    iniciar: start,
    onShow: onShow,
    salir: exit,
    reautenticar: reauthenticate,
    subirMarca: uploadBrand,
    subirPersonalizacion: uploadCustomization,
    personalizacionLista: customizationReady,
    personalizacionLeida: customizationRead,
    fetchCustomization: fetchCustomization,
    paintTeam: paintTeam,
    msgError: msgError,
    sesion: function () {
      return session;
    },
    cliente: function () {
      return customer;
    },
  };
})();
