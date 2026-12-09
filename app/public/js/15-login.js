/* =====================================================================
   15-login.js — Inicio de sesión, empresas y equipo (LP.login)
   Modo Routero (opcional): correo + contraseña con Supabase Auth, "Crear mi empresa",
   invitaciones, elegir empresa, permisos por rol (LP.permisos) y marca de la empresa.
   Apagado si window.ROUTERO no tiene url/clave. Los datos del negocio siguen guardándose en el dispositivo.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.login = (function () {
  "use strict";
  var U = LP.util,
    esc = U.esc;
  var cfg = window.ROUTERO || null;
  var activo = !!(cfg && cfg.url && cfg.publishableKey) && !window.LP_SIN_LOGIN;
  var ROLES = LP.i18n.vivo(function () {
    return { dueno: LP.t("perm.1c"), despacho: LP.t("perm.1d"), vendedor: LP.t("pers.a"), chofer: LP.t("pers.8") };
  });
  var MARCA_CLAVES = [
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
  var cliente = null,
    capa = null,
    alListo = null,
    sesionAuth = null,
    membresias = [],
    sesion = null,
    recuperando = false;
  // The app's public address and the Routero website (public; also in js/28-config.js and venta/config.json)
  var HOST_APP = "app.routerodispatch.com",
    WEB_ROUTERO = "https://routerodispatch.com/";
  var revisionSesion = 0,
    pendientes = []; // invitaciones abiertas dirigidas al correo de la sesión (routero_invitaciones_pendientes)
  function esRed(e) {
    return !!e && !e.status && !e.code && /fetch|network|load failed|offline|conexi[oó]n/i.test(String(e.message || e));
  }
  /* Sign-in refused because the sign-up email was never confirmed ("Confirm email" is ON in Supabase Auth). */
  function esNoConfirmado(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || e || ""),
      c = String((e && (e.code || e.error_code)) || "");
    return /email not confirmed/i.test(t) || c === "email_not_confirmed";
  }
  /* sessionStorage de esta pestaña (js/02-preferencias.js): sin sesión, "anon"; con sesión, por hash de usuario. */
  function pestana(uid) {
    return LP.prefs.sesion(uid || null);
  }
  function reautenticar() {
    revisionSesion++;
    recuperando = false;
    sesionAuth = null;
    sesion = null;
    membresias = [];
    pendientes = [];
    quitarAviso();
    LP.prefs.descargar(); // preferencias y accesibilidad: vuelven los ajustes de la pantalla de login
    LP.permisos.poner(null);
    if (LP.legal) LP.legal.cerrarSesion();
    pEntrar(LP.t("login.1"));
  }

  function nombrePerfil(m) {
    return (m.perfil && m.perfil.nombre) || ROLES[m.rol] || m.rol || LP.t("perm.1e");
  }

  /* ---------- errores en español ---------- */
  function msgError(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || e || ""),
      c = String((e && (e.code || e.error_code)) || "");
    if (LP.captcha.esError(e)) return LP.t("login.captcha");
    if (/invalid login credentials/i.test(t) || c === "invalid_credentials") return LP.t("login.2");
    if (esNoConfirmado(e)) return LP.t("login.3");
    if (/already registered|already been registered|user_already_exists/i.test(t + c)) return LP.t("login.4");
    if (/password should be at least|weak_password|at least 8/i.test(t + c)) {
      // Supabase Auth says why (AuthWeakPasswordError.reasons): the server's rule decides, the client only explains it
      var por = (e && e.reasons) || [];
      if (por.indexOf("pwned") >= 0) return LP.t("login.debilFiltrada");
      if (por.indexOf("characters") >= 0) return LP.t("login.debilCaracteres");
      return LP.t("login.5");
    }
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
  function montar() {
    if (capa) return capa;
    capa = document.createElement("div");
    capa.id = "login";
    capa.className = "login";
    document.body.appendChild(capa);
    return capa;
  }
  /* Selector de idioma de la pantalla de entrada (antes de iniciar sesión): cambia el idioma de este dispositivo y redibuja la pantalla. */
  var redib = null;
  function selectorIdioma() {
    var cur = LP.i18n.idioma();
    return (
      '<div class="lg-idioma"><select id="lg-idioma" class="entrada" aria-label="' +
      esc(LP.t("idioma.rot")) +
      '">' +
      LP.i18n
        .disponibles()
        .map(function (d) {
          return (
            '<option value="' +
            esc(d.code) +
            '"' +
            (d.code === cur ? " selected" : "") +
            ">" +
            esc(d.nombre) +
            "</option>"
          );
        })
        .join("") +
      "</select></div>"
    );
  }
  function enlazarIdioma(el) {
    var sel = el.querySelector("#lg-idioma");
    if (sel)
      sel.onchange = function () {
        var r = capa._redib;
        LP.i18n.cambiar(sel.value);
        if (r) r();
      };
  }
  function pantalla(titulo, cuerpo, pie) {
    if (capa && capa._legalCaptura) capa.removeEventListener("click", capa._legalCaptura, true);
    LP.captcha.quitar(); // each screen mounts its own widget (montar) after it is drawn
    montar().innerHTML =
      '<div class="login-caja" role="main"><div class="login-marca">ROUTERO</div>' +
      selectorIdioma() +
      '<h1 class="login-titulo">' +
      esc(titulo) +
      "</h1>" +
      cuerpo +
      '<div id="lg-error" class="login-error" role="alert" aria-live="assertive"></div>' +
      (pie || "") +
      (LP.legal ? LP.legal.enlacesHtml() : "") +
      "</div>";
    if (LP.legal && capa.querySelector("input")) {
      // Las casillas se piden UNA vez: al crear la cuenta (registro). Al iniciar sesión, si la persona
      // aún no aceptó la versión vigente (nunca, o porque se publicó una nueva), LP.legal.antesDeSesion muestra una ventana una vez.
      var contextos = {};
      [["login.v", "registro"]].forEach(function (c) {
        contextos[LP.t(c[0])] = c[1];
      });
      var contexto = contextos[titulo];
      if (contexto) {
        var b0 = capa.querySelector("[data-enviar], #lg-crear-ok");
        if (b0) b0.insertAdjacentHTML("beforebegin", LP.legal.casillasHtml(contexto, contexto === "recuperacion"));
        capa._legalCaptura = function (ev) {
          var b = ev.target.closest && ev.target.closest("[data-enviar], #lg-crear-ok");
          if (b && !LP.legal.validar(capa)) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          }
        };
        capa.addEventListener("click", capa._legalCaptura, true);
      }
    }
    capa._redib = redib;
    redib = null; // solo las pantallas que se pueden redibujar sin perder nada la ofrecen
    enlazarIdioma(capa);
    var primero = capa.querySelector("[data-foco]");
    // el foco inicial va al primer campo, pero NUNCA le quita el foco a quien ya empezó a escribir en otro campo de esta pantalla
    if (primero)
      setTimeout(function () {
        try {
          var ya = document.activeElement;
          if (!ya || ya === document.body || !capa.contains(ya)) primero.focus();
        } catch (e) {
          /* nada */
        }
      }, 30);
    return capa;
  }
  /** Pantalla armada con nodos del DOM (sin HTML como texto): cuerpo va antes del aviso de error, pie después. */
  function pantallaNodos(titulo, cuerpo, pie) {
    var el = pantalla(titulo, "", ""),
      err = el.querySelector("#lg-error");
    (cuerpo || []).forEach(function (n) {
      err.parentNode.insertBefore(n, err);
    });
    if (pie && pie.length) {
      var d = document.createElement("div");
      d.className = "login-pie";
      pie.forEach(function (n) {
        d.appendChild(n);
      });
      err.parentNode.insertBefore(d, err.nextSibling);
    }
    return el;
  }
  /** Shimmering preview of the app (sidebar strip + three cards) shown while the company's first read runs.
   *  Decorative only: the text under it is what assistive technology reads. */
  function esqueletoCarga() {
    var e = nodo("div", "esqueleto-app");
    e.id = "lg-esqueleto";
    e.setAttribute("aria-hidden", "true");
    var barra = nodo("div", "esqueleto-barra");
    for (var i = 0; i < 4; i++) barra.appendChild(nodo("span", "esqueleto"));
    var cuerpo = nodo("div", "esqueleto-cuerpo");
    for (var j = 0; j < 3; j++) {
      var t = nodo("div", "esqueleto-tarjeta");
      t.appendChild(nodo("span", "esqueleto esqueleto-ancho"));
      t.appendChild(nodo("span", "esqueleto"));
      t.appendChild(nodo("span", "esqueleto esqueleto-corto"));
      cuerpo.appendChild(t);
    }
    e.appendChild(barra);
    e.appendChild(cuerpo);
    return e;
  }
  function nodo(etiqueta, clase, texto) {
    var n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  function boton(texto, clase, alPulsar) {
    var b = nodo("button", clase, texto);
    b.type = "button";
    b.onclick = alPulsar;
    return b;
  }
  function error(t) {
    var e = capa && capa.querySelector("#lg-error");
    if (e) e.textContent = t || "";
  }
  /* Before creating a company: asks the server whether a free trial is still available. Resolves true to go ahead, false when the person
     chose "Not now". A failed request rejects (nothing is created). */
  function confirmarSinPrueba() {
    return cliente.rpc("routero_prueba_disponible").then(function (r) {
      if (r.error) throw r.error;
      if (!r.data) return true;
      return LP.ui.confirmar(r.data === "ip" ? LP.t("login.notrial.network") : LP.t("login.notrial.account"), {
        titulo: LP.t("login.notrial.title"),
        textoSi: LP.t("login.notrial.yes"),
        textoNo: LP.t("login.notrial.no"),
      });
    });
  }
  function ocupado(b, si, texto) {
    if (!b) return;
    b.disabled = !!si;
    // working, not switched off: while busy the button shows an indeterminate bar (.btn[aria-busy])
    b.setAttribute("aria-busy", si ? "true" : "false");
    if (texto) b.textContent = texto;
  }
  /** The request worked: the button says so (with a check) for a moment, then the app opens. */
  function exito(b, clave) {
    if (!b) return Promise.resolve();
    b.setAttribute("aria-busy", "false");
    b.classList.add("btn-hecho");
    b.textContent = "✓ " + LP.t(clave);
    return new Promise(function (listo) {
      setTimeout(listo, 650);
    });
  }
  /** A weak password on a refused attempt (client minimum or the server): the line recoils; the text stays as typed. */
  function rechazoClave(h, e) {
    if (
      h &&
      (!e ||
        /weak_password|password should be at least|at least 8/i.test(String(e.code || "") + String(e.message || "")))
    )
      h.rechazar();
  }
  function campo(id, etiqueta, tipo, valor, extra) {
    extra = extra || {};
    if (tipo === "password") {
      return (
        '<div class="campo"><label for="' +
        id +
        '">' +
        esc(etiqueta) +
        '</label><div class="lg-clave"><input id="' +
        id +
        '" type="password" autocomplete="' +
        (extra.nueva ? "new-password" : "current-password") +
        '" value="' +
        esc(valor || "") +
        '"' +
        (extra.foco ? " data-foco" : "") +
        ">" +
        '<button type="button" class="btn lg-ver" data-ver="' +
        id +
        '" aria-label="' +
        esc(LP.t("login.q")) +
        '" aria-pressed="false">' +
        LP.t("login.n") +
        "</button></div></div>"
      );
    }
    return (
      '<div class="campo"><label for="' +
      id +
      '">' +
      esc(etiqueta) +
      '</label><input id="' +
      id +
      '" type="' +
      (tipo || "text") +
      '" value="' +
      esc(valor || "") +
      '" autocomplete="' +
      (extra.auto || "off") +
      '"' +
      (tipo === "email" ? ' inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false"' : "") +
      (extra.foco ? " data-foco" : "") +
      (extra.max ? ' maxlength="' + extra.max + '"' : "") +
      "></div>"
    );
  }
  function enlazarComun(el) {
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
  function valor(id) {
    var i = capa.querySelector("#" + id);
    return i ? i.value.trim() : "";
  }
  function valida(correo) {
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo);
  }

  /* Pestañas "Iniciar sesión | Crear cuenta": al abrir la página se ven las dos opciones a la vez. */
  function pestanas(cual) {
    function b(id, clave, activa) {
      return (
        '<button type="button" role="tab" id="' +
        id +
        '" class="' +
        (activa ? "activo" : "") +
        '" aria-selected="' +
        activa +
        '">' +
        LP.t(clave) +
        "</button>"
      );
    }
    return (
      '<div class="pestanas lg-pestanas" role="tablist">' +
      b("lg-tab-entrar", "login.r", cual === "entrar") +
      b(cual === "entrar" ? "lg-crear" : "lg-tab-crear", "login.tabCrear", cual === "crear") +
      "</div>"
    );
  }

  /* ---------- pantallas ---------- */
  function pEntrar(mensaje, correo, sinConfirmar) {
    redib = function () {
      pEntrar(
        sinConfirmar ? LP.t("login.3") : mensaje,
        capa && capa.querySelector("#lg-correo") ? capa.querySelector("#lg-correo").value : correo,
        sinConfirmar
      );
    };
    if (LP.legal) LP.legal.abandonar();
    var el = pantalla(
      LP.t("login.r"),
      pestanas("entrar") +
        campo("lg-correo", LP.t("login.s"), "email", correo, { auto: "username", foco: true }) +
        campo("lg-clave", LP.t("login.t"), "password", "") +
        '<button type="button" class="btn btn-primario btn-enorme" id="lg-entrar" data-enviar>' +
        LP.t("login.r") +
        "</button>" +
        '<button type="button" class="lg-enlace" id="lg-olvide">' +
        LP.t("login.u") +
        '</button><div id="lg-reenvio-caja"></div>'
    );
    enlazarComun(el);
    if (mensaje) error(mensaje);
    function correoEscrito() {
      return valor("lg-correo").toLowerCase();
    }
    LP.captcha.montar(el.querySelector("#lg-entrar"));
    if (sinConfirmar) ofrecerReenvio(correoEscrito, urlConfirmacion, false);
    el.querySelector("#lg-entrar").onclick = function () {
      var c = valor("lg-correo").toLowerCase(),
        k = el.querySelector("#lg-clave").value;
      if (!valida(c)) return error(LP.t("login.x"));
      if (!k) return error(LP.t("login.y"));
      var b = el.querySelector("#lg-entrar");
      error("");
      ocupado(b, true, LP.t("login.z"));
      LP.captcha
        .conToken(function (extra) {
          return cliente.auth.signInWithPassword({ email: c, password: k, options: extra });
        })
        .then(function (r) {
          if (r.error) throw r.error;
          return conSesion(r.data.session);
        })
        .catch(function (e) {
          error(msgError(e));
          ocupado(b, false, LP.t("login.r"));
          if (esNoConfirmado(e) && capa && capa.querySelector("#lg-reenvio-caja")) {
            sinConfirmar = true;
            ofrecerReenvio(correoEscrito, urlConfirmacion, true);
          }
        });
    };
    el.querySelector("#lg-olvide").onclick = function () {
      pOlvide(valor("lg-correo"));
    };
    el.querySelector("#lg-crear").onclick = function () {
      pCrear();
    };
  }
  function pOlvide(correo) {
    redib = function () {
      pOlvide(capa && capa.querySelector("#lg-correo") ? capa.querySelector("#lg-correo").value : correo);
    };
    if (LP.legal) LP.legal.abandonar();
    var el = pantalla(
      LP.t("login.u"),
      '<p class="sub mb">' +
        LP.t("login.10") +
        "</p>" +
        campo("lg-correo", LP.t("login.s"), "email", correo, { auto: "username", foco: true }) +
        '<button type="button" class="btn btn-primario btn-enorme" id="lg-enviar" data-enviar>' +
        LP.t("login.11") +
        "</button>",
      '<div class="login-pie"><button type="button" class="btn" id="lg-volver">' + LP.t("login.12") + "</button></div>"
    );
    enlazarComun(el);
    LP.captcha.montar(el.querySelector("#lg-enviar"));
    el.querySelector("#lg-volver").onclick = function () {
      pEntrar();
    };
    el.querySelector("#lg-enviar").onclick = function () {
      var c = valor("lg-correo").toLowerCase();
      if (!valida(c)) return error(LP.t("login.x"));
      var b = el.querySelector("#lg-enviar");
      error("");
      ocupado(b, true, LP.t("login.13"));
      LP.captcha
        .conToken(function (extra) {
          return cliente.auth.resetPasswordForEmail(
            c,
            Object.assign(
              { redirectTo: (LP.nativo && LP.nativo.urlVuelta("auth")) || location.origin + location.pathname },
              extra
            )
          );
        })
        .then(function (r) {
          if (r.error) throw r.error;
          pantalla(
            LP.t("login.14"),
            '<p class="texto-confirmar">' +
              LP.t("login.15") +
              "</p>" +
              '<button type="button" class="btn btn-primario btn-enorme" id="lg-volver">' +
              LP.t("login.16") +
              "</button>"
          );
          capa.querySelector("#lg-volver").onclick = function () {
            pEntrar();
          };
        })
        .catch(function (e) {
          error(msgError(e));
          ocupado(b, false, LP.t("login.11"));
        });
    };
  }
  function pNuevaClave() {
    redib = function () {
      pNuevaClave();
    };
    if (LP.legal) LP.legal.abandonar();
    recuperando = true;
    var el = pantalla(
      LP.t("login.17"),
      campo("lg-k1", LP.t("login.18"), "password", "", { nueva: true, foco: true }) +
        campo("lg-k2", LP.t("login.19"), "password", "", { nueva: true }) +
        '<button type="button" class="btn btn-primario btn-enorme" id="lg-guardar" data-enviar>' +
        LP.t("login.1a") +
        "</button>"
    );
    enlazarComun(el);
    var honda = LP.clave.honda(el.querySelector("#lg-k1"), {
      boton: el.querySelector("#lg-guardar"),
      contexto: function () {
        return [sesionAuth && sesionAuth.user && sesionAuth.user.email];
      },
    });
    el.querySelector("#lg-guardar").onclick = function () {
      var a = el.querySelector("#lg-k1").value,
        b2 = el.querySelector("#lg-k2").value;
      if (a.length < LP.clave.MINIMO) {
        honda.rechazar();
        return error(LP.t("login.5"));
      }
      if (a !== b2) return error(LP.t("login.1b"));
      var b = el.querySelector("#lg-guardar");
      error("");
      ocupado(b, true, LP.t("login.guardando"));
      cliente.auth
        .updateUser({ password: a })
        .then(function (r) {
          if (r.error) throw r.error;
          recuperando = false;
          return exito(b, "login.claveGuardada").then(function () {
            return cliente.auth.getSession();
          });
        })
        .then(function (s) {
          return conSesion(s.data.session);
        })
        .catch(function (e) {
          b.classList.remove("btn-hecho");
          error(msgError(e));
          rechazoClave(honda, e);
          ocupado(b, false, LP.t("login.1a"));
        });
    };
  }
  /** Registro (correo nuevo). Devuelve Promise<session|null>. */
  function urlConfirmacion() {
    return (LP.nativo && LP.nativo.urlVuelta("auth")) || location.origin + location.pathname;
  }
  function registrar(correo, clave, nombre) {
    return LP.captcha
      .conToken(function (extra) {
        return cliente.auth.signUp({
          email: correo,
          password: clave,
          options: Object.assign(
            {
              emailRedirectTo: urlConfirmacion(),
              data: Object.assign({ nombre: nombre }, LP.legal ? LP.legal.metadatosRegistro() : {}),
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
  var REENVIO_MS = 60000;
  var reenvioHasta = {},
    reenvioReloj = null,
    reenvioUltimo = null;
  function esFalloRed(e) {
    return esRed(e) || !!(e && e.name === "AuthRetryableFetchError");
  }
  function esLimiteEnvio(e) {
    var t = String((e && (e.message || e.msg)) || ""),
      c = String((e && (e.code || e.error_code)) || "");
    return (
      !!e &&
      (e.status === 429 ||
        /over_.*rate_limit|rate limit|too many|only request this once|for security purposes/i.test(t + " " + c))
    );
  }
  function esperaReenvio(correo) {
    return Math.max(0, Math.ceil(((reenvioHasta[correo] || 0) - Date.now()) / 1000));
  }
  function aviso(t) {
    var a = capa && capa.querySelector("#lg-reenvio-msg");
    if (a) a.textContent = t || "";
  }
  /* aria-disabled (not disabled) so the focus stays on the button while the countdown runs */
  function pintarReenvio(b, correo) {
    var s = esperaReenvio(correo);
    b.textContent = s ? LP.t("login.reenviarEspera", { s: s }) : LP.t("login.reenviar");
    b.setAttribute("aria-disabled", s ? "true" : "false");
    return s;
  }
  function relojReenvio(b, leerCorreo) {
    clearTimeout(reenvioReloj);
    (function tic() {
      if (!capa || capa.querySelector("#lg-reenviar") !== b) return; // the screen changed: stop
      if (pintarReenvio(b, leerCorreo())) {
        reenvioReloj = setTimeout(tic, 1000);
        if (reenvioReloj && reenvioReloj.unref) reenvioReloj.unref();
      }
    })();
  }
  function mostrarResultado(r) {
    reenvioUltimo = r;
    if (!r) {
      error("");
      aviso("");
      return;
    }
    if (r.ok) {
      error("");
      aviso(LP.t(r.clave));
    } else {
      aviso("");
      error(LP.t(r.clave));
    }
  }
  /** Wires the #lg-reenviar button already in the screen. leerCorreo() gives the typed address; leerUrl() the redirect, which is the
      same one the sign-up used (urlConfirmacion). */
  function enlazarReenvio(leerCorreo, leerUrl, nuevo) {
    var b = capa.querySelector("#lg-reenviar");
    if (!b) return;
    LP.captcha.montar(b);
    if (nuevo) reenvioUltimo = null;
    else if (reenvioUltimo && reenvioUltimo.correo === leerCorreo()) mostrarResultado(reenvioUltimo);
    relojReenvio(b, leerCorreo);
    b.onclick = function () {
      var c = leerCorreo();
      if (!valida(c)) return error(LP.t("login.x"));
      if (esperaReenvio(c)) return; // inside the cooldown (it starts with the request, so rapid taps send one): nothing is sent
      reenvioHasta[c] = Date.now() + REENVIO_MS;
      mostrarResultado(null);
      relojReenvio(b, leerCorreo);
      var url = leerUrl();
      Promise.resolve()
        .then(function () {
          return LP.captcha.conToken(function (extra) {
            return cliente.auth.resend({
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
          if (esFalloRed(e)) {
            delete reenvioHasta[c];
            return { ok: false, clave: "login.k" };
          } // nothing was sent: allow trying again
          if (LP.captcha.esError(e)) {
            delete reenvioHasta[c];
            return { ok: false, clave: "login.captcha" };
          }
          return { ok: false, clave: esLimiteEnvio(e) ? "login.reenvioLimite" : "login.m" };
        })
        .then(function (res) {
          res.correo = c;
          var actual = capa && capa.querySelector("#lg-reenviar");
          if (actual) {
            mostrarResultado(res);
            relojReenvio(actual, leerCorreo);
          } else reenvioUltimo = res;
        });
    };
  }
  /** Shows the action under a sign-in that failed because the email is not confirmed (the screen has an empty #lg-reenvio-caja). */
  function ofrecerReenvio(leerCorreo, leerUrl, nuevo) {
    var caja = capa && capa.querySelector("#lg-reenvio-caja");
    if (!caja) return;
    caja.innerHTML =
      '<button type="button" class="lg-enlace" id="lg-reenviar">' +
      esc(LP.t("login.reenviar")) +
      '</button><div id="lg-reenvio-msg" class="sub" role="status" aria-live="polite"></div>';
    enlazarReenvio(leerCorreo, leerUrl, nuevo);
  }
  function pRevise(correo, claveFinal, nuevo) {
    redib = function () {
      pRevise(correo, claveFinal, false);
    };
    pantalla(
      LP.t("login.14"),
      '<p class="texto-confirmar">' +
        esc(LP.t("login.1g") + " " + correo + LP.t(claveFinal)) +
        '</p><button type="button" class="btn btn-primario btn-enorme" id="lg-volver">' +
        LP.t("login.1c") +
        "</button>" +
        '<button type="button" class="lg-enlace" id="lg-reenviar">' +
        esc(LP.t("login.reenviar")) +
        '</button><div id="lg-reenvio-msg" class="sub" role="status" aria-live="polite"></div>'
    );
    capa.querySelector("#lg-volver").onclick = function () {
      pEntrar();
    };
    enlazarReenvio(
      function () {
        return correo;
      },
      urlConfirmacion,
      nuevo !== false
    );
  }
  function pCrear() {
    redib = function () {
      pCrear();
    };
    if (LP.legal) LP.legal.abandonar();
    var el = pantalla(
      LP.t("login.v"),
      pestanas("crear") +
        '<p class="sub">' +
        LP.t("login.crearNota") +
        "</p>" +
        campo("lg-empresa", LP.t("asis.d"), "text", "", { foco: true, max: 120 }) +
        campo("lg-nombre", LP.t("login.1d"), "text", "", { auto: "nickname", max: 80 }) +
        campo("lg-correo", LP.t("login.s"), "email", "", { auto: "username" }) +
        campo("lg-clave", LP.t("login.1e"), "password", "", { nueva: true }) +
        '<button type="button" class="btn btn-primario btn-enorme" id="lg-crear-ok" data-enviar>' +
        LP.t("login.v") +
        "</button>",
      '<div class="login-pie"><button type="button" class="btn" id="lg-volver">' + LP.t("login.12") + "</button></div>"
    );
    enlazarComun(el);
    // la empresa es opcional: quien fue invitado la deja en blanco y acepta la invitación después de entrar
    el.querySelector("#lg-empresa").parentNode.appendChild(nodo("p", "sub", LP.t("login.crearOpcional")));
    var honda = LP.clave.honda(el.querySelector("#lg-clave"), {
      boton: el.querySelector("#lg-crear-ok"),
      contexto: function () {
        return [valor("lg-correo"), valor("lg-nombre"), valor("lg-empresa")];
      },
    });
    LP.captcha.montar(el.querySelector("#lg-crear-ok"));
    el.querySelector("#lg-volver").onclick = function () {
      pEntrar();
    };
    el.querySelector("#lg-tab-entrar").onclick = function () {
      pEntrar();
    };
    el.querySelector("#lg-crear-ok").onclick = function () {
      var emp = valor("lg-empresa"),
        nom = valor("lg-nombre"),
        c = valor("lg-correo").toLowerCase(),
        k = el.querySelector("#lg-clave").value;
      if (!valida(c)) return error(LP.t("login.x"));
      if (k.length < LP.clave.MINIMO) {
        honda.rechazar();
        return error(LP.t("login.5"));
      }
      var b = el.querySelector("#lg-crear-ok");
      error("");
      ocupado(b, true, LP.t("login.1f"));
      registrar(c, k, nom)
        .then(function (ses) {
          if (!ses) {
            if (emp) pestana().guardar("empresa-pendiente", emp);
            return pRevise(c, "login.1h");
          }
          sesionAuth = ses;
          return (LP.legal ? LP.legal.antesDeSesion(cliente, ses.user.id, ses.user.email) : Promise.resolve(true)).then(
            function (si) {
              if (!si) return salir();
              // No company name: the person was invited. Only the user exists; the no-company screen shows the invitation cards.
              if (!emp)
                return exito(b, "login.cuentaCreada").then(function () {
                  return conSesion(ses);
                });
              // The account already exists: whatever happens next, the person keeps the session and lands on "create a company".
              return confirmarSinPrueba().then(
                function (sigue) {
                  if (!sigue) {
                    pestana().guardar("empresa-pendiente", emp);
                    return pSinEmpresa();
                  }
                  return cliente.rpc("routero_crear_empresa", { p_nombre: emp }).then(function (r) {
                    if (r.error) throw r.error;
                    return exito(b, "login.cuentaCreada").then(function () {
                      return conSesion(ses);
                    });
                  });
                },
                function (e) {
                  pestana().guardar("empresa-pendiente", emp);
                  pSinEmpresa();
                  error(msgError(e));
                }
              );
            }
          );
        })
        .catch(function (e) {
          b.classList.remove("btn-hecho");
          error(msgError(e));
          rechazoClave(honda, e);
          ocupado(b, false, LP.t("login.v"));
        });
    };
  }
  /* ---------- invitaciones por correo ----------
     La persona no escribe ningún código: el servidor lista las invitaciones abiertas dirigidas al correo confirmado de su sesión
     (routero_invitaciones_pendientes) y aquí se muestra una tarjeta por invitación, hecha con nodos del DOM. */
  function tarjetaInvitacion(inv) {
    var t = nodo("div", "lg-invitacion-tarjeta"),
      empresa = (inv.empresa && inv.empresa.nombre) || "",
      perfil = (inv.perfil && inv.perfil.nombre) || LP.t("perm.1e");
    t.setAttribute("data-invitacion", inv.id);
    t.appendChild(nodo("p", "nombre-fila", LP.t("login.inv.texto", { empresa: empresa, perfil: perfil })));
    if (inv.invitado_por_nombre)
      t.appendChild(nodo("p", "sub", LP.t("login.inv.por", { nombre: inv.invitado_por_nombre })));
    t.appendChild(nodo("p", "sub", LP.t("login.inv.vence", { fecha: U.fechaHora(inv.vence) })));
    var acciones = nodo("div", "lg-invitacion-acciones"),
      si = boton(LP.t("login.1m"), "btn btn-primario", function () {
        aceptarInvitacion(inv, t, si, no);
      }),
      no = boton(LP.t("login.inv.rechazar"), "btn", function () {
        rechazarInvitacion(inv, t, si, no);
      });
    acciones.appendChild(si);
    acciones.appendChild(no);
    t.appendChild(acciones);
    return t;
  }
  function ponerTarjetas(el) {
    if (!pendientes.length) return;
    var titulo = el.querySelector(".login-titulo"),
      caja = nodo("div", "lg-invitaciones");
    pendientes.forEach(function (inv) {
      caja.appendChild(tarjetaInvitacion(inv));
    });
    titulo.parentNode.insertBefore(caja, titulo.nextSibling);
  }
  function quitarTarjeta(inv, t) {
    pendientes = pendientes.filter(function (x) {
      return x.id !== inv.id;
    });
    var caja = t.parentNode;
    t.remove();
    if (caja && !caja.children.length) caja.remove();
  }
  function aceptarInvitacion(inv, t, si, no) {
    var actor = sesionAuth;
    error("");
    ocupado(si, true, LP.t("login.1o"));
    no.disabled = true;
    cliente
      .rpc("routero_aceptar_invitacion", { p_id: inv.id })
      .then(function (r) {
        if (sesionAuth !== actor || recuperando) return;
        if (r.error) throw r.error;
        pestana(actor.user.id).guardar("empresa", r.data.empresa_id); // entra directo a la empresa que aceptó
        pendientes = [];
        return conSesion(actor);
      })
      .catch(function (e) {
        error(msgError(e));
        if (/invitacion invalida/i.test(String(e && e.message))) return quitarTarjeta(inv, t);
        ocupado(si, false, LP.t("login.1m"));
        no.disabled = false;
      });
  }
  function rechazarInvitacion(inv, t, si, no) {
    var actor = sesionAuth;
    error("");
    ocupado(no, true);
    si.disabled = true;
    cliente
      .rpc("routero_rechazar_invitacion", { p_id: inv.id })
      .then(function (r) {
        if (sesionAuth !== actor || recuperando) return;
        if (r.error) throw r.error;
        quitarTarjeta(inv, t);
      })
      .catch(function (e) {
        error(msgError(e));
        if (/invitacion invalida/i.test(String(e && e.message))) return quitarTarjeta(inv, t);
        ocupado(no, false);
        si.disabled = false;
      });
  }
  /* Una persona que ya tiene empresa y recibe una invitación no pasa por la pantalla de elegir: al abrir la empresa se le avisa
     con un cartel (nodos del DOM) y "Ver" abre el selector con las tarjetas. */
  var avisoNodo = null;
  function quitarAviso() {
    if (avisoNodo) avisoNodo.remove();
    avisoNodo = null;
  }
  function avisarInvitaciones() {
    quitarAviso();
    if (!pendientes.length) return;
    var a = nodo("div", "lg-aviso-invitacion"),
      txt =
        pendientes.length === 1
          ? LP.t("login.inv.aviso", { empresa: (pendientes[0].empresa && pendientes[0].empresa.nombre) || "" })
          : LP.t("login.inv.avisos", { n: pendientes.length });
    a.id = "lg-aviso-invitacion";
    avisoNodo = a;
    a.setAttribute("role", "status");
    a.appendChild(nodo("span", "", txt));
    a.appendChild(
      boton(LP.t("login.inv.ver"), "btn btn-chico btn-primario", function () {
        quitarAviso();
        pElegir();
      })
    );
    document.body.appendChild(a);
  }
  function pSinEmpresa() {
    redib = function () {
      pSinEmpresa();
    };
    var pend = String(pestana().leer("empresa-pendiente") || "");
    var el = pantalla(
      LP.t("login.1q"),
      '<p class="sub mb">' +
        LP.t("login.1r") +
        " " +
        esc(sesionAuth && sesionAuth.user ? sesionAuth.user.email : "") +
        " " +
        LP.t("login.1s") +
        "</p>" +
        campo("lg-empresa", LP.t("login.1t"), "text", pend, { max: 120 }) +
        '<button type="button" class="btn btn-primario btn-enorme" id="lg-crear-ok">' +
        LP.t("login.v") +
        "</button>",
      '<div class="login-pie"><button type="button" class="btn" id="lg-salir">' + LP.t("leg.i") + "</button></div>"
    );
    enlazarComun(el);
    ponerTarjetas(el);
    var cuenta = document.createElement("a");
    cuenta.href = "legal/eliminar-cuenta.html";
    cuenta.className = "btn";
    cuenta.textContent = LP.t("cuenta.bcuenta");
    var pie = el.querySelector(".login-pie") || el;
    pie.appendChild(cuenta);
    el.querySelector("#lg-salir").onclick = salir;
    function seguir(accion, b, t) {
      var actor = sesionAuth.user.id,
        correo = sesionAuth.user.email;
      error("");
      ocupado(b, true, LP.t("login.1w"));
      (LP.legal ? LP.legal.antesDeSesion(cliente, actor, correo) : Promise.resolve(true))
        .then(function (si) {
          if (!si) {
            salir();
            return;
          }
          if (!sesionAuth || sesionAuth.user.id !== actor) throw new Error(LP.t("sy.f"));
          return accion().then(function (hecho) {
            if (hecho === false) return ocupado(b, false, t); // "Not now": same form, name kept
            pestana().quitar("empresa-pendiente");
            return conSesion(sesionAuth);
          });
        })
        .catch(function (e) {
          error(msgError(e));
          ocupado(b, false, t);
        });
    }
    el.querySelector("#lg-crear-ok").onclick = function () {
      var emp = valor("lg-empresa");
      if (!emp) return error(LP.t("asis.q"));
      seguir(
        function () {
          return confirmarSinPrueba().then(function (sigue) {
            if (!sigue) return false;
            return cliente.rpc("routero_crear_empresa", { p_nombre: emp }).then(function (r) {
              if (r.error) throw r.error;
            });
          });
        },
        el.querySelector("#lg-crear-ok"),
        LP.t("login.v")
      );
    };
  }
  function pElegir() {
    redib = function () {
      pElegir();
    };
    var el = pantalla(
      LP.t("login.1x"),
      '<div class="lg-empresas">' +
        membresias
          .map(function (m, i) {
            return (
              '<button type="button" class="opcion-grande lg-empresa" data-i="' +
              i +
              '"><span>' +
              esc(m.empresa) +
              '</span><span class="sub">' +
              esc(nombrePerfil(m)) +
              "</span></button>"
            );
          })
          .join("") +
        "</div>",
      '<div class="login-pie"><button type="button" class="btn" id="lg-salir">' + LP.t("leg.i") + "</button></div>"
    );
    el.querySelector("#lg-salir").onclick = salir;
    ponerTarjetas(el);
    el.querySelectorAll(".lg-empresa").forEach(function (b) {
      b.onclick = function () {
        elegir(membresias[+b.getAttribute("data-i")]);
      };
    });
  }

  /* ---------- sesión y empresa ---------- */
  function conSesion(ses) {
    if (recuperando) return Promise.resolve();
    if (!ses) return pEntrar();
    var revision = ++revisionSesion;
    function vigente() {
      return revision === revisionSesion && !recuperando && sesionAuth === ses;
    }
    sesionAuth = ses;
    pendientes = [];
    pantalla(LP.t("login.1w"), '<p class="sub">' + LP.t("login.1y") + "</p>");
    return (LP.legal ? LP.legal.antesDeSesion(cliente, ses.user.id, ses.user.email) : Promise.resolve(true))
      .then(function (si) {
        if (!vigente()) return null;
        if (!si) {
          salir();
          return null;
        }
        return cliente.rpc("routero_mis_membresias");
      })
      .then(function (r) {
        if (!r || !vigente()) return;
        if (r.error) {
          if (/jwt|expired|401/i.test(String(r.error.message) + r.error.code))
            return cliente.auth.signOut().then(function () {
              pEntrar(LP.t("login.j"));
            });
          throw r.error;
        }
        membresias = Array.isArray(r.data) ? r.data : [];
        // una sola consulta por inicio de sesión (sin sondeo): las invitaciones dirigidas al correo confirmado de esta sesión
        return cliente.rpc("routero_invitaciones_pendientes").then(function (ri) {
          if (!vigente()) return;
          // entrar no depende de este aviso: si falla, esta sesión entra sin invitaciones
          if (ri.error) console.warn("routero_invitaciones_pendientes:", ri.error.message || ri.error);
          pendientes = !ri.error && Array.isArray(ri.data) ? ri.data : [];
          if (!membresias.length) return pSinEmpresa();
          if (membresias.length === 1) return elegir(membresias[0]);
          // la empresa elegida en esta pestaña (al recargar no se vuelve a preguntar)
          var elegida = pestana(ses.user.id).leer("empresa"),
            m = membresias.filter(function (x) {
              return x.empresa_id === elegida;
            })[0];
          if (m) return elegir(m);
          pElegir();
        });
      })
      .catch(function (e) {
        if (!vigente()) return;
        if (/jwt|expired|401|PGRST30[12]/i.test(String(e.message) + e.code + e.status)) return reautenticar();
        pantalla(
          LP.t("login.1z"),
          '<p class="texto-confirmar">' +
            esc(msgError(e)) +
            '</p><button type="button" class="btn btn-primario btn-enorme" id="lg-reint">' +
            LP.t("imp.p") +
            "</button>",
          '<div class="login-pie"><button type="button" class="btn" id="lg-salir">' + LP.t("leg.i") + "</button></div>"
        );
        capa.querySelector("#lg-reint").onclick = function () {
          conSesion(ses);
        };
        capa.querySelector("#lg-salir").onclick = salir;
      });
  }
  function nombreDe(user) {
    var m = (user && user.user_metadata) || {};
    return String(m.nombre || (user && user.email ? user.email.split("@")[0] : LP.t("login.24")));
  }
  function elegir(m) {
    if (recuperando || !sesionAuth) return;
    var user = sesionAuth.user,
      actor = sesionAuth;
    var propia = (sesion = {
      rol: m.rol,
      perfil: m.perfil || null,
      empresaId: m.empresa_id,
      empresa: m.empresa,
      usuarioId: user.id,
      correo: user.email,
      nombre: nombreDe(user),
    });
    LP.permisos.poner(sesion);
    // El botón "Routero admin" de Mi sesión solo existe para el operador de la plataforma (lo decide el servidor).
    cliente.rpc("routero_soy_operador").then(function (r) {
      if (sesion === propia && !r.error && r.data === true) propia.operador = true;
    });
    pestana(user.id).guardar("empresa", m.empresa_id);
    quitarAviso();
    pantallaNodos(LP.t("login.1w"), [esqueletoCarga(), nodo("p", "sub", LP.t("login.cargando"))]);
    // La copia en memoria es de ESTA empresa y nace vacía: antes de mostrar nada se trae todo del servidor
    // (preferencias de la persona y datos de la empresa). Sin servidor no se entra: Routero solo funciona en línea.
    return LP.datos
      .iniciar({ empresaId: m.empresa_id, nombre: m.empresa })
      .then(function () {
        if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar(); // nada de la personalización de otra empresa
        if (LP.marca.liberar) LP.marca.liberar();
        aplicarMarcaServidor(m);
        aplicarPersonalizacionServidor(m);
        return LP.prefs.cargar(cliente, user.id);
      })
      .then(function () {
        return LP.syncEntidad.abrir();
      })
      .then(function () {
        if (sesionAuth !== actor || sesion !== propia) return; // mientras cargaba, alguien cerró sesión o cambió de empresa
        if (!LP.permisos.puede("config:empresa") && LP.datos.asistentePendiente()) LP.datos.terminarAsistente();
        LP.captcha.quitar();
        if (capa && capa.parentNode) capa.parentNode.removeChild(capa);
        capa = null;
        if (alListo) {
          var f = alListo;
          alListo = null;
          f();
        } else if (LP.ui) {
          LP.marca.aplicar();
          LP.ui.ir(LP.permisos.inicio());
        }
        if (LP.ui && LP.ui.pintarChip) LP.ui.pintarChip();
        avisarInvitaciones();
      })
      .catch(function (e) {
        if (sesionAuth !== actor || sesion !== propia) return;
        if (/jwt|expired|401|PGRST30[12]/i.test(String(e.message) + e.code + e.status)) return reautenticar();
        var reint = boton(LP.t("imp.p"), "btn btn-primario btn-enorme", function () {
          elegir(m);
        });
        reint.id = "lg-reint";
        var cerrar = boton(LP.t("leg.i"), "btn", salir);
        cerrar.id = "lg-salir";
        pantallaNodos(LP.t("login.1z"), [nodo("p", "texto-confirmar", msgError(e)), reint], [cerrar]);
      });
  }
  /** La marca de la empresa (servidor) manda en todos sus dispositivos. */
  function aplicarMarcaServidor(m) {
    var c = LP.datos.config(),
      antes = JSON.stringify([c.marca, c.vendedorActual, c.empresa.nombre]),
      marca = m.marca || {};
    c.marca = c.marca || {};
    var nombreAntes = c.marca.nombre || "";
    MARCA_CLAVES.forEach(function (k) {
      if (marca[k] !== undefined && marca[k] !== null) c.marca[k] = marca[k];
    });
    if (m.empresa) {
      var otra = nombreAntes !== m.empresa && !marca.nombreCorto; // este dispositivo traía el nombre de otra empresa
      c.empresa.nombre = m.empresa;
      if (!marca.nombre) c.marca.nombre = m.empresa;
      if (otra || /^Mi empresa$/.test(c.marca.nombreCorto || "")) c.marca.nombreCorto = marca.nombreCorto || m.empresa;
    }
    c.vendedorActual = sesion.nombre;
    if (JSON.stringify([c.marca, c.vendedorActual, c.empresa.nombre]) !== antes) LP.datos.guardarConfig(c);
    LP.marca.aplicar();
    // empresa nueva (el servidor solo tiene el nombre) y quien entra es el dueño: se sube lo que ya hay en este dispositivo
    if (LP.permisos.puede("config:empresa") && !marca.colorPrincipal) setTimeout(subirMarca, 0);
  }
  function subirMarca() {
    if (!activo || !sesion || !LP.permisos.puede("config:empresa") || !cliente) return Promise.resolve();
    var src = LP.datos.config().marca || {},
      marca = {};
    MARCA_CLAVES.forEach(function (k) {
      if (src[k] !== undefined) marca[k] = src[k];
    });
    return cliente.rpc("routero_guardar_marca", { p_empresa: sesion.empresaId, p_marca: marca }).then(
      function (r) {
        if (r.error) LP.ui.avisoServidor(r.error);
      },
      function (e) {
        LP.ui.avisoServidor(e);
      }
    );
  }
  /* ---------- personalización de la empresa (vocabulario, módulos, vistas, recibo, aspecto) ----------
     El servidor guarda UN objeto versionado por empresa. En el dispositivo vive en config.personalizacion y su "cuenta"
     (de qué empresa es, qué versión del servidor es y si hay un cambio sin subir) en config.personalizacionMeta. */
  function metaPers(c, empresaId) {
    var x = c.personalizacionMeta;
    return x && x.empresaId === empresaId ? x : null;
  }
  function aplicarPersonalizacionServidor(m) {
    if (!LP.pers) return;
    var c = LP.datos.config(),
      id = sesion.empresaId,
      meta = metaPers(c, id),
      antes = JSON.stringify([c.personalizacion, c.personalizacionMeta]);
    var ver = Number(m.personalizacion_version) || 0,
      srv = m.personalizacion && typeof m.personalizacion === "object" ? m.personalizacion : {};
    var subir = false;
    if (ver > 0 && !(meta && meta.pendiente)) {
      // lo del servidor manda
      c.personalizacion = LP.pers.normalizar(srv);
      c.personalizacionMeta = { empresaId: id, version: ver };
    } else if (ver > 0) {
      // hay un cambio local sin subir: se conserva y se reintenta
      subir = true;
    } else {
      // el servidor todavía no tiene nada
      if (c.personalizacionMeta && c.personalizacionMeta.empresaId !== id) {
        delete c.personalizacion;
        c.personalizacionMeta = { empresaId: id, version: 0 };
      } // era de otra empresa
      else {
        c.personalizacionMeta = {
          empresaId: id,
          version: 0,
          pendiente: !!(meta && meta.pendiente) || (!!c.personalizacion && !LP.pers.esDeFabrica(c.personalizacion)),
        };
        subir = !!c.personalizacionMeta.pendiente;
      }
    }
    if (JSON.stringify([c.personalizacion, c.personalizacionMeta]) !== antes) LP.datos.guardarConfig(c);
    LP.pers.refrescar();
    if (subir && LP.permisos.puede("config:empresa")) setTimeout(subirPersonalizacion, 0);
  }
  /** Sube la personalización de este dispositivo a la empresa (solo con config:empresa). Promesa: true si quedó guardada o no hacía falta. */
  var subiendoPers = null;
  /** Avisa a la cola de sincronización que las definiciones de la empresa cambiaron (reintenta lo rechazado por campos personalizados). */
  function definicionesCambiaron() {
    if (LP.syncEntidad && LP.syncEntidad.definicionesCambiaron)
      Promise.resolve(LP.syncEntidad.definicionesCambiaron()).catch(function () {
        /* se reintenta en el siguiente cambio */
      });
  }
  function subirPersonalizacion(forzar, silencioso) {
    if (!activo || !sesion || !cliente || !LP.pers || !LP.permisos.puede("config:empresa"))
      return Promise.resolve(true);
    if (subiendoPers) return subiendoPers; // una sola subida a la vez
    var c = LP.datos.config(),
      meta = metaPers(c, sesion.empresaId) || { empresaId: sesion.empresaId, version: 0 };
    if (!forzar && !meta.pendiente) return Promise.resolve(true);
    meta.pendiente = true;
    c.personalizacionMeta = meta;
    LP.datos.guardarConfig(c); // si se corta la red, se reintenta al volver
    function fallo(e) {
      if (!silencioso) LP.ui.avisoServidor(e);
      return false;
    }
    var p = Promise.resolve()
      .then(function () {
        return cliente.rpc("routero_guardar_personalizacion", {
          p_empresa: sesion.empresaId,
          p_personalizacion: LP.pers.paraServidor(c.personalizacion),
        });
      })
      .then(function (r) {
        if (r.error) return fallo(r.error);
        var c2 = LP.datos.config();
        c2.personalizacionMeta = { empresaId: sesion.empresaId, version: Number(r.data && r.data.version) || 0 };
        LP.datos.guardarConfig(c2);
        definicionesCambiaron();
        return true;
      }, fallo)
      .then(function (ok) {
        subiendoPers = null;
        return ok;
      });
    subiendoPers = p;
    return p;
  }
  /** Antes de enviar valores de campos personalizados: sube la personalización pendiente de este dispositivo. true si ya está al día; false si no se pudo (se reintenta en la siguiente sincronización). */
  function personalizacionLista() {
    if (!activo || !sesion || !LP.pers) return Promise.resolve(true);
    var meta = metaPers(LP.datos.config(), sesion.empresaId);
    if (!meta || !meta.pendiente) return Promise.resolve(true);
    return subirPersonalizacion(false, true);
  }
  /** Trae lo último del servidor (otro dispositivo pudo cambiarlo). Solo la llama personalizacionLeida, cuando la versión que trajo la lectura cambió. */
  function traerPersonalizacion() {
    if (!activo || !sesion || !cliente || !LP.pers || (typeof navigator !== "undefined" && navigator.onLine === false))
      return Promise.resolve();
    var c = LP.datos.config(),
      meta = metaPers(c, sesion.empresaId);
    if (meta && meta.pendiente) return subirPersonalizacion();
    return cliente.rpc("routero_personalizacion", { p_empresa: sesion.empresaId }).then(
      function (r) {
        var d = r && r.data;
        if (!d || !(Number(d.version) > ((meta && meta.version) || 0))) return;
        var c2 = LP.datos.config();
        c2.personalizacion = LP.pers.normalizar(d.datos || {});
        c2.personalizacionMeta = { empresaId: sesion.empresaId, version: Number(d.version) };
        LP.datos.guardarConfig(c2);
        LP.pers.refrescar(); // (guardarConfig ya lo hace al avisar; aquí por si no)
        definicionesCambiaron();
        if (LP.ui && LP.ui.refrescar) LP.ui.refrescar(); // vuelve a dibujar el menú y la pantalla con los nombres nuevos
      },
      function () {
        /* sin red: se vuelve a intentar luego */
      }
    );
  }
  /**
   * Called by the sync client with every read: routero_cambios_desde carries empresa.personalizacion_version. Nothing is fetched
   * unless the version is newer than this device's copy (or a local change is waiting to be uploaded): no refetch on every tab
   * return or reconnect (those trigger a sync read, which brings the version).
   */
  var persLeyendo = null; // { clave, promesa }: the fetch in flight for a company and version (the pages of one read all announce the same version)
  function personalizacionLeida(version) {
    if (!activo || !sesion || !cliente || !LP.pers) return Promise.resolve();
    var meta = metaPers(LP.datos.config(), sesion.empresaId);
    if (!(meta && meta.pendiente) && !(Number(version) > ((meta && meta.version) || 0))) return Promise.resolve();
    var clave = sesion.empresaId + "|" + Number(version);
    if (persLeyendo && persLeyendo.clave === clave) return persLeyendo.promesa;
    var estado = { clave: clave, promesa: null },
      libre = function () {
        if (persLeyendo === estado) persLeyendo = null;
      };
    estado.promesa = traerPersonalizacion();
    persLeyendo = estado;
    estado.promesa.then(libre, libre);
    return estado.promesa;
  }
  function salir() {
    if (LP.legal) LP.legal.cerrarSesion();
    var fin = function () {
      // Incluso si Auth no responde, nada de esta cuenta queda en la pestaña para la siguiente persona.
      try {
        sessionStorage.clear();
      } catch (e) {
        /* almacenamiento no disponible */
      }
      LP.prefs.descargar(); // la siguiente persona no hereda idioma ni accesibilidad de esta cuenta
      LP.permisos.poner(null);
      location.reload();
    };
    (cliente ? cliente.auth.signOut() : Promise.resolve()).then(fin, fin);
  }

  /* ---------- arranque ---------- */
  function iniciar() {
    if (!activo) return Promise.resolve();
    if (!window.supabase || !window.supabase.createClient) return Promise.resolve();
    if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar();
    if (LP.marca && LP.marca.neutro) LP.marca.neutro(); // antes de entrar no se sabe de qué empresa es: "Routero"
    recuperando = /(?:^#|[&?])type=recovery(?:&|$)/.test(location.hash);
    /* An email link (password reset, sign-up confirmation) that expired or was already used comes back as
       #error=access_denied&error_code=otp_expired&error_description=…: sign-in says so and offers a new link, and the error leaves the
       address (it is not a screen of the app). Before, the sign-in screen showed with no word about the link (tester, Dec 10). */
    var enlaceFallido = /(?:^#|[&?])error_code=[A-Za-z0-9_]+/.test(location.hash);
    if (enlaceFallido) {
      recuperando = false;
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch (e) {
        /* nada */
      }
    }
    // La sesión de Auth vive en sessionStorage: muere con la pestaña y nunca queda en el disco del equipo compartido.
    cliente = window.supabase.createClient(cfg.url, cfg.publishableKey, {
      auth: {
        storageKey: "routero-auth",
        storage: window.sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    /* Desde la web de venta ("Start free trial"): ?crear=1 o #crear abre directo la pestaña Crear cuenta. Se quita de la dirección al leerlo. */
    var quiereCrear = !recuperando && (/[?&]crear=1(?:&|$)/.test(location.search) || location.hash === "#crear");
    if (quiereCrear) {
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
    var aLaWeb =
      !recuperando &&
      !enlaceFallido &&
      !quiereCrear &&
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
    if (recuperando) pNuevaClave();
    return new Promise(function (listo) {
      alListo = listo;
      cliente.auth.onAuthStateChange(function (ev) {
        if (ev === "PASSWORD_RECOVERY") {
          recuperando = true;
          revisionSesion++;
          setTimeout(function () {
            if (!capa || !capa.querySelector("#lg-k1")) pNuevaClave();
          }, 0);
        }
        if (ev === "SIGNED_OUT") {
          revisionSesion++;
          setTimeout(reautenticar, 0);
        }
      });
      var revisionArranque = revisionSesion;
      cliente.auth.getSession().then(
        function (r) {
          if (recuperando || revisionArranque !== revisionSesion) return;
          if (r.data && r.data.session) conSesion(r.data.session);
          else if (aLaWeb) location.replace(WEB_ROUTERO);
          else if (quiereCrear) pCrear();
          else pEntrar(enlaceFallido ? LP.t("login.enlaceVencido") : undefined);
        },
        function () {
          if (!recuperando && revisionArranque === revisionSesion) pEntrar();
        }
      );
    });
  }

  /* ---------- barra lateral y menú de usuario ---------- */
  function crearIconoSalir() {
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
  function alMostrar() {
    if (!activo || !sesion) return;
    var pie = document.getElementById("barra-pie") || document.getElementById("barra");
    if (pie && !document.getElementById("btn-salir")) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "btn-salir";
      b.className = "btn-salir";
      b.appendChild(crearIconoSalir());
      var sp = document.createElement("span");
      sp.textContent = LP.t("leg.i");
      b.appendChild(sp);
      b.onclick = salir;
      pie.appendChild(b);
    }
    var vend = document.getElementById("vendedor-actual");
    if (vend) vend.onclick = menuUsuario;
    if (LP.a11y && LP.a11y.sincronizarAccesoBarra) LP.a11y.sincronizarAccesoBarra();
  }
  function menuUsuario() {
    document.body.classList.remove("cajon-abierto");
    var botones = (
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
      html:
        '<dl class="ficha-datos"><dt>' +
        LP.t("login.28") +
        "</dt><dd>" +
        esc(sesion.nombre) +
        "</dd><dt>" +
        LP.t("login.s") +
        "</dt><dd>" +
        esc(sesion.correo || "") +
        "</dd><dt>" +
        LP.t("login.29") +
        "</dt><dd>" +
        esc(sesion.empresa) +
        "</dd><dt>" +
        LP.t("login.2a") +
        "</dt><dd>" +
        esc(LP.permisos.perfil().nombre) +
        "</dd></dl>",
      botones: [
        {
          texto: LP.t("cuenta.menu"),
          accion: function () {
            location.hash = "#/cuenta";
          },
        },
      ]
        .concat(
          sesion.operador === true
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
              salir();
              return false;
            },
          },
        ])
        .concat(botones),
    });
  }

  /* ---------- Configuración → Equipo (quien tiene equipo:gestionar o perfiles:editar) ---------- */
  function pintarEquipo(el) {
    var P = LP.permisos,
      gestiona = P.puede("equipo:gestionar");
    el.innerHTML =
      '<div class="tarjeta-cab"><div><h3>' +
      LP.t("perm.17") +
      '</h3><p class="sub">' +
      LP.t("login.2b") +
      "</p></div></div>" +
      (gestiona ? '<div id="eq-personas"></div>' : "") +
      '<div id="eq-perfiles"' +
      (gestiona ? ' class="mt"' : "") +
      "></div>";
    if (gestiona) pintarPersonas(el.querySelector("#eq-personas"), el);
    if (LP.perfilesUI)
      LP.perfilesUI.pintar(el.querySelector("#eq-perfiles"), {
        alCambiar: function () {
          if (gestiona) pintarPersonas(el.querySelector("#eq-personas"), el);
        },
      });
  }
  /* Invitaciones abiertas del equipo (nodos del DOM): correo, perfil, vencimiento y "Cancelar". No hay código ni enlace que compartir:
     la persona invitada se registra o inicia sesión con ese correo y la invitación le aparece sola. */
  function pintarInvitaciones(cont, lista, msg, repintar) {
    if (!lista || !lista.length) return;
    var titulo = nodo("h4", "mt", LP.t("login.2m")),
      ayuda = nodo("p", "sub", LP.t("login.inv.ayuda")),
      filas = nodo("div", "lista-filas");
    lista.forEach(function (i) {
      var fila = nodo("div", "fila-lista"),
        txt = nodo("div", "crece"),
        cancelar = boton(LP.t("login.inv.cancelar"), "btn btn-chico btn-peligro-borde", function () {
          msg("");
          cancelar.disabled = true;
          cliente
            .rpc("routero_cancelar_invitacion", { p_empresa: sesion.empresaId, p_id: i.id })
            .then(function (r) {
              if (r.error) throw r.error;
              LP.ui.toast(LP.t("login.inv.cancelada", { correo: i.correo }));
              repintar();
            })
            .catch(function (er) {
              msg(msgError(er));
              cancelar.disabled = false;
            });
        });
      txt.appendChild(nodo("div", "nombre-fila", i.correo));
      txt.appendChild(
        nodo(
          "div",
          "sub",
          (i.perfil || ROLES[i.rol] || i.rol || "") + " " + LP.t("login.2n") + " " + U.fechaHora(i.vence)
        )
      );
      fila.appendChild(txt);
      fila.appendChild(cancelar);
      filas.appendChild(fila);
    });
    cont.appendChild(titulo);
    cont.appendChild(ayuda);
    cont.appendChild(filas);
  }
  function pintarPersonas(el, raiz) {
    el.innerHTML = "<h4>" + LP.t("login.2c") + '</h4><p class="sub">' + LP.t("login.2d") + "</p>";
    Promise.all([
      cliente.rpc("routero_equipo", { p_empresa: sesion.empresaId }),
      cliente.rpc("routero_perfiles", { p_empresa: sesion.empresaId }),
    ])
      .then(function (rs) {
        if (rs[0].error) throw rs[0].error;
        if (rs[1].error) throw rs[1].error;
        var e = rs[0].data || { miembros: [], invitaciones: [] },
          perfiles = rs[1].data || [];
        LP.login.hayEquipo = (e.miembros || []).length > 1 || (e.invitaciones || []).length > 0;
        function opciones(sel) {
          return perfiles
            .map(function (p) {
              return (
                '<option value="' +
                esc(p.id) +
                '"' +
                (p.id === sel ? " selected" : "") +
                ">" +
                esc(p.nombre) +
                "</option>"
              );
            })
            .join("");
        }
        el.innerHTML =
          "<h4>" +
          LP.t("login.2e") +
          '</h4><div class="rejilla r3"><div class="campo"><label for="eq-correo">' +
          LP.t("login.2f") +
          '</label><input id="eq-correo" type="email" inputmode="email" autocapitalize="off" autocomplete="off"></div>' +
          '<div class="campo"><label for="eq-perfil">' +
          LP.t("login.2a") +
          '</label><select id="eq-perfil">' +
          opciones("") +
          "</select></div>" +
          '<div class="campo"><label>&nbsp;</label><button type="button" class="btn btn-primario" id="eq-invitar">' +
          LP.t("login.2g") +
          "</button></div></div>" +
          '<div id="eq-error" class="login-error" role="alert"></div>' +
          '<h4 class="mt">' +
          LP.t("login.2h") +
          e.miembros.length +
          ')</h4><div class="lista-filas" id="eq-miembros">' +
          e.miembros
            .map(function (m) {
              return (
                '<div class="fila-lista" data-u="' +
                esc(m.usuario_id) +
                '"><div class="crece"><div class="nombre-fila">' +
                esc(m.correo || m.usuario_id) +
                (m.usuario_id === sesion.usuarioId ? " " + LP.t("fx.usted") : "") +
                '</div><div class="sub">' +
                (m.activa ? LP.t.val("Activo") : LP.t("login.2i")) +
                "</div></div>" +
                '<select class="chip" data-perfil aria-label="' +
                esc(LP.t("login.permail", { correo: m.correo || "" })) +
                '">' +
                opciones(m.perfil_id) +
                "</select>" +
                '<button type="button" class="btn btn-chico" data-guardar>' +
                LP.t("login.2j") +
                "</button>" +
                '<button type="button" class="btn btn-chico ' +
                (m.activa ? "btn-peligro-borde" : "") +
                '" data-baja="' +
                (m.activa ? "1" : "0") +
                '">' +
                (m.activa ? LP.t("login.2k") : LP.t("login.2l")) +
                "</button></div>"
              );
            })
            .join("") +
          "</div>";
        var pendientesEq = nodo("div");
        pendientesEq.id = "eq-pendientes";
        el.appendChild(pendientesEq);
        pintarInvitaciones(
          pendientesEq,
          e.invitaciones,
          function (t) {
            el.querySelector("#eq-error").textContent = t || "";
          },
          function () {
            pintarPersonas(el, raiz);
          }
        );
        function msg(t) {
          el.querySelector("#eq-error").textContent = t || "";
        }
        el.querySelector("#eq-invitar").onclick = async function () {
          var c = el.querySelector("#eq-correo").value.trim().toLowerCase();
          msg("");
          if (!valida(c)) return msg(LP.t("login.2o"));
          var actor = LP.login.sesion();
          if (!actor || !LP.permisos.puede("equipo:gestionar")) return msg(LP.t("login.2p"));
          var sel = el.querySelector("#eq-perfil");
          var boton = el.querySelector("#eq-invitar");
          boton.disabled = true;
          try {
            var actual = LP.login.sesion();
            if (
              !actual ||
              actual.usuarioId !== actor.usuarioId ||
              actual.empresaId !== actor.empresaId ||
              !LP.permisos.puede("equipo:gestionar")
            )
              throw new Error(LP.t("login.2q"));
            var r2 = await cliente.rpc("routero_invitar_perfil", {
              p_empresa: actor.empresaId,
              p_correo: c,
              p_perfil: sel.value,
            });
            if (r2.error) throw r2.error;
            LP.login.hayEquipo = true;
            pintarPersonas(el, raiz);
            LP.ui.toast(LP.t("login.invitada", { correo: r2.data.correo }));
          } catch (er) {
            msg(msgError(er));
            boton.disabled = false;
          }
        };
        el.onclick = function (ev) {
          // se asigna (no se suma) para no duplicar el manejador cada vez que se vuelve a pintar
          var b = ev.target.closest ? ev.target.closest("[data-guardar],[data-baja]") : null;
          if (!b) return;
          var fila = b.closest("[data-u]"),
            u = fila.getAttribute("data-u"),
            perfil = fila.querySelector("[data-perfil]").value,
            activa = true;
          if (b.hasAttribute("data-baja")) activa = b.getAttribute("data-baja") === "0";
          msg("");
          cliente
            .rpc("routero_asignar_perfil", {
              p_empresa: sesion.empresaId,
              p_usuario: u,
              p_perfil: perfil,
              p_activa: activa,
            })
            .then(function (r3) {
              if (r3.error) throw r3.error;
              LP.ui.toast(LP.t("login.2x"));
              pintarPersonas(el, raiz);
            })
            .catch(function (er) {
              msg(msgError(er));
            });
        };
      })
      .catch(function (e) {
        el.innerHTML = '<div class="login-error">' + esc(msgError(e)) + "</div>";
      });
  }

  return {
    activo: activo,
    iniciar: iniciar,
    alMostrar: alMostrar,
    salir: salir,
    reautenticar: reautenticar,
    subirMarca: subirMarca,
    subirPersonalizacion: subirPersonalizacion,
    personalizacionLista: personalizacionLista,
    personalizacionLeida: personalizacionLeida,
    traerPersonalizacion: traerPersonalizacion,
    pintarEquipo: pintarEquipo,
    msgError: msgError,
    sesion: function () {
      return sesion;
    },
    cliente: function () {
      return cliente;
    },
  };
})();
