/* =====================================================================
   15-login.js — Inicio de sesión, empresas y equipo (LP.login)
   Modo Routero (opcional): correo + contraseña con Supabase Auth, "Crear mi empresa",
   invitaciones, elegir empresa, permisos por rol (LP.permisos) y marca de la empresa.
   Apagado si window.ROUTERO no tiene url/clave o si la sincronización del piloto
   (LP_SUPABASE) está activa. Los datos del negocio siguen guardándose en el dispositivo.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.login = (function () {
  "use strict";
  var U = LP.util, esc = U.esc;
  var cfg = window.ROUTERO || null;
  var activo = !!(cfg && cfg.url && cfg.publishableKey) && !(LP.sync && LP.sync.activo) && !window.LP_SIN_LOGIN;
  var ROLES = { dueno: "Dueño", despacho: "Despacho", vendedor: "Vendedor", chofer: "Chofer" };
  var MARCA_CLAVES = ["nombre", "nombreCorto", "eslogan", "logo", "colorPrincipal", "colorAcento", "telefono", "email", "sitioWeb", "ciudad", "estado", "logoEnRecibo"];
  var cliente = null, capa = null, alListo = null, sesionAuth = null, membresias = [], sesion = null, recuperando = false;
  var codigoPendiente = "", revisionSesion = 0;
  function esRed(e) { return !!e && !e.status && !e.code && /fetch|network|load failed|offline|conexi[oó]n/i.test(String(e.message || e)); }
  function cacheMembresias(usuario, valor) {
    var clave = "routero:membresias:" + usuario;
    try {
      var legal = JSON.stringify(LP.legal && LP.legal.documentos ? LP.legal.documentos() : null);
      if (valor !== undefined) localStorage.setItem(clave, JSON.stringify({ lista: valor, legal: legal }));
      var registro = JSON.parse(localStorage.getItem(clave) || "null");
      var lista = registro && registro.legal === legal ? registro.lista : null;
      return Array.isArray(lista) ? lista.filter(function (m) { return m && m.empresa_id && m.empresa && m.rol; }) : null;
    } catch (e) { return null; }
  }
  function reautenticar() {
    revisionSesion++; recuperando = false; sesionAuth = null; sesion = null; membresias = [];
    LP.permisos.poner(null);
    if (LP.legal) LP.legal.cerrarSesion();
    pEntrar("Su sesión venció o se cerró. Vuelva a entrar; sus cambios pendientes siguen guardados.");
  }

  function nombrePerfil(m) { return (m.perfil && m.perfil.nombre) || ROLES[m.rol] || m.rol || "Sin perfil"; }

  /* ---------- errores en español ---------- */
  function msgError(e) {
    var t = String((e && (e.message || e.error_description || e.msg)) || e || ""), c = String((e && (e.code || e.error_code)) || "");
    if (/invalid login credentials/i.test(t) || c === "invalid_credentials") return "Correo o contraseña incorrectos.";
    if (/email not confirmed/i.test(t) || c === "email_not_confirmed") return "Falta confirmar su correo. Abra el mensaje que le enviamos y toque el enlace.";
    if (/already registered|already been registered|user_already_exists/i.test(t + c)) return "Ya existe una cuenta con ese correo. Entre con su contraseña o use “Olvidé mi contraseña”.";
    if (/password should be at least|weak_password|at least 8/i.test(t + c)) return "La contraseña debe tener al menos 8 caracteres.";
    if (/rate limit|too many|over_.*_rate_limit/i.test(t + c)) return "Demasiados intentos. Espere unos minutos y vuelva a probar.";
    if (/invitacion invalida/i.test(t)) return "Ese código no es válido, ya se usó o venció. Pídale uno nuevo al dueño.";
    if (/nombre invalido/i.test(t)) return "Escriba el nombre de la empresa.";
    if (/demasiadas empresas/i.test(t)) return "Esta cuenta ya tiene el máximo de empresas.";
    if (/sin permiso|42501|permission denied/i.test(t + c)) return "No tiene permiso para hacer eso.";
    if (/correo sin confirmar/i.test(t)) return "Falta confirmar su correo. Abra el mensaje que le enviamos y toque el enlace; después vuelva a usar el código.";
    if (/el creador de la empresa conserva/i.test(t)) return "El creador de la empresa siempre conserva ese permiso. No se puede quitar.";
    if (/debe quedar al menos un miembro activo con equipo:gestionar/i.test(t)) return "Debe quedar al menos una persona activa que pueda gestionar el equipo.";
    if (/debe quedar al menos un miembro activo con perfiles:editar/i.test(t)) return "Debe quedar al menos una persona activa que pueda editar perfiles.";
    if (/debe quedar al menos un miembro/i.test(t)) return "Debe quedar al menos una persona activa con ese permiso.";
    if (/perfil en uso/i.test(t)) return "Ese perfil lo tiene alguien (o una invitación pendiente). Cambie primero el perfil de esas personas.";
    if (/ya hay un perfil con ese nombre/i.test(t)) return "Ya hay un perfil con ese nombre. Elija otro.";
    if (/perfil invalido|permiso desconocido|campo invalido/i.test(t)) return "El perfil tiene un dato no válido. Revise el nombre, el color y la pantalla inicial.";
    if (/jwt|token.*expired|not authenticated/i.test(t)) return "Su sesión venció. Vuelva a entrar.";
    if (/failed to fetch|networkerror|load failed|network/i.test(t)) return "No hay conexión con Routero. Revise su internet e intente otra vez.";
    if (/valid email|email address.*invalid|invalid.*email/i.test(t)) return "Ese correo no es válido.";
    return "No se pudo completar. Intente otra vez." + (t ? " (" + t.slice(0, 80) + ")" : "");
  }

  /* ---------- pantalla ---------- */
  function montar() {
    if (capa) return capa;
    capa = document.createElement("div"); capa.id = "login"; capa.className = "login";
    document.body.appendChild(capa);
    return capa;
  }
  function pantalla(titulo, cuerpo, pie) {
    if (capa && capa._legalCaptura) capa.removeEventListener("click",capa._legalCaptura,true);
    montar().innerHTML = '<div class="login-caja" role="main"><div class="login-marca">ROUTERO</div>' +
      '<h1 class="login-titulo">' + esc(titulo) + "</h1>" + cuerpo + '<div id="lg-error" class="login-error" role="alert" aria-live="assertive"></div>' + (pie || "") + (LP.legal ? LP.legal.enlacesHtml() : "") + "</div>";
    if (LP.legal && capa.querySelector("input")) {
      var contextos = { "Entrar":"login", "Crear mi empresa":"registro", "Tengo una invitación":"invitacion", "Todavía no tiene empresa":"empresa", "Olvidé mi contraseña":"recuperacion", "Cree su contraseña nueva":"recuperacion" };
      var contexto = contextos[titulo];
      if (contexto) {
        var b0 = capa.querySelector("[data-enviar], #lg-crear-ok");
        if (b0) b0.insertAdjacentHTML("beforebegin", LP.legal.casillasHtml(contexto, contexto === "recuperacion"));
        capa._legalCaptura = function (ev) {
          var b = ev.target.closest && ev.target.closest("[data-enviar], #lg-crear-ok, #lg-unir");
          if (b && !LP.legal.validar(capa)) { ev.preventDefault(); ev.stopImmediatePropagation(); }
        };
        capa.addEventListener("click",capa._legalCaptura,true);
      }
    }
    var primero = capa.querySelector("[data-foco]");
    // el foco inicial va al primer campo, pero NUNCA le quita el foco a quien ya empezó a escribir en otro campo de esta pantalla
    if (primero) setTimeout(function () { try { var ya = document.activeElement; if (!ya || ya === document.body || !capa.contains(ya)) primero.focus(); } catch (e) { /* nada */ } }, 30);
    return capa;
  }
  function error(t) { var e = capa && capa.querySelector("#lg-error"); if (e) e.textContent = t || ""; }
  function ocupado(b, si, texto) { if (!b) return; b.disabled = !!si; if (texto) b.textContent = texto; }
  function campo(id, etiqueta, tipo, valor, extra) {
    extra = extra || {};
    if (tipo === "password") {
      return '<div class="campo"><label for="' + id + '">' + esc(etiqueta) + '</label><div class="lg-clave"><input id="' + id + '" type="password" autocomplete="' + (extra.nueva ? "new-password" : "current-password") + '" value="' + esc(valor || "") + '"' + (extra.foco ? " data-foco" : "") + '>' +
        '<button type="button" class="btn lg-ver" data-ver="' + id + '" aria-label="Mostrar contraseña" aria-pressed="false">Mostrar</button></div></div>';
    }
    return '<div class="campo"><label for="' + id + '">' + esc(etiqueta) + '</label><input id="' + id + '" type="' + (tipo || "text") + '" value="' + esc(valor || "") + '" autocomplete="' + (extra.auto || "off") + '"' +
      (tipo === "email" ? ' inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false"' : "") + (extra.foco ? " data-foco" : "") + (extra.max ? ' maxlength="' + extra.max + '"' : "") + "></div>";
  }
  function enlazarComun(el) {
    el.querySelectorAll("[data-ver]").forEach(function (b) {
      b.onclick = function () {
        var i = el.querySelector("#" + b.getAttribute("data-ver")), ver = i.type === "password";
        i.type = ver ? "text" : "password"; b.textContent = ver ? "Ocultar" : "Mostrar"; b.setAttribute("aria-pressed", ver ? "true" : "false"); b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
      };
    });
    el.querySelectorAll("input").forEach(function (i) {
      i.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { var b = el.querySelector("[data-enviar]"); if (b && !b.disabled) b.click(); } });
    });
  }
  function valor(id) { var i = capa.querySelector("#" + id); return i ? i.value.trim() : ""; }
  function valida(correo) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo); }

  /* ---------- pantallas ---------- */
  function pEntrar(mensaje, correo) {
    if(LP.legal)LP.legal.abandonar();
    var el = pantalla("Entrar",
      campo("lg-correo", "Correo", "email", correo, { auto: "username", foco: true }) + campo("lg-clave", "Contraseña", "password", "") +
      '<button type="button" class="btn btn-primario btn-enorme" id="lg-entrar" data-enviar>Entrar</button>' +
      '<button type="button" class="lg-enlace" id="lg-olvide">Olvidé mi contraseña</button>',
      '<div class="login-pie"><button type="button" class="btn" id="lg-crear">Crear mi empresa</button><button type="button" class="btn" id="lg-invitacion">Tengo una invitación</button></div>');
    enlazarComun(el); if (mensaje) error(mensaje);
    el.querySelector("#lg-entrar").onclick = function () {
      var c = valor("lg-correo").toLowerCase(), k = el.querySelector("#lg-clave").value;
      if (!valida(c)) return error("Escriba su correo, por ejemplo nombre@correo.com.");
      if (!k) return error("Escriba su contraseña.");
      var b = el.querySelector("#lg-entrar"); error(""); ocupado(b, true, "Entrando…");
      cliente.auth.signInWithPassword({ email: c, password: k }).then(function (r) {
        if (r.error) throw r.error;
        return conSesion(r.data.session);
      }).catch(function (e) { error(msgError(e)); ocupado(b, false, "Entrar"); });
    };
    el.querySelector("#lg-olvide").onclick = function () { pOlvide(valor("lg-correo")); };
    el.querySelector("#lg-crear").onclick = function () { pCrear(); };
    el.querySelector("#lg-invitacion").onclick = function () { pInvitacion(); };
  }
  function pOlvide(correo) {
    if(LP.legal)LP.legal.abandonar();
    var el = pantalla("Olvidé mi contraseña", '<p class="sub mb">Escriba su correo y le enviamos un enlace para crear una contraseña nueva.</p>' + campo("lg-correo", "Correo", "email", correo, { auto: "username", foco: true }) +
      '<button type="button" class="btn btn-primario btn-enorme" id="lg-enviar" data-enviar>Enviar enlace</button>', '<div class="login-pie"><button type="button" class="btn" id="lg-volver">Volver</button></div>');
    enlazarComun(el);
    el.querySelector("#lg-volver").onclick = function () { pEntrar(); };
    el.querySelector("#lg-enviar").onclick = function () {
      var c = valor("lg-correo").toLowerCase(); if (!valida(c)) return error("Escriba su correo, por ejemplo nombre@correo.com.");
      var b = el.querySelector("#lg-enviar"); error(""); ocupado(b, true, "Enviando…");
      cliente.auth.resetPasswordForEmail(c, { redirectTo: (LP.nativo && LP.nativo.urlVuelta("auth")) || location.origin + location.pathname }).then(function (r) {
        if (r.error) throw r.error;
        pantalla("Revise su correo", '<p class="texto-confirmar">Si ese correo tiene cuenta, le llegará un enlace para crear una contraseña nueva. Puede tardar un par de minutos.</p>' +
          '<button type="button" class="btn btn-primario btn-enorme" id="lg-volver">Volver a entrar</button>');
        capa.querySelector("#lg-volver").onclick = function () { pEntrar(); };
      }).catch(function (e) { error(msgError(e)); ocupado(b, false, "Enviar enlace"); });
    };
  }
  function pNuevaClave() {
    if(LP.legal)LP.legal.abandonar();
    recuperando = true;
    var el = pantalla("Cree su contraseña nueva", campo("lg-k1", "Contraseña nueva (mínimo 8 letras o números)", "password", "", { nueva: true, foco: true }) + campo("lg-k2", "Repita la contraseña", "password", "", { nueva: true }) +
      '<button type="button" class="btn btn-primario btn-enorme" id="lg-guardar" data-enviar>Guardar contraseña</button>');
    enlazarComun(el);
    el.querySelector("#lg-guardar").onclick = function () {
      var a = el.querySelector("#lg-k1").value, b2 = el.querySelector("#lg-k2").value;
      if (a.length < 8) return error("La contraseña debe tener al menos 8 caracteres.");
      if (a !== b2) return error("Las dos contraseñas no son iguales.");
      var b = el.querySelector("#lg-guardar"); error(""); ocupado(b, true, "Guardando…");
      cliente.auth.updateUser({ password: a }).then(function (r) {
        if (r.error) throw r.error;
        recuperando = false; return cliente.auth.getSession().then(function (s) { return conSesion(s.data.session); });
      }).catch(function (e) { error(msgError(e)); ocupado(b, false, "Guardar contraseña"); });
    };
  }
  /** Registro (correo nuevo). Devuelve Promise<session|null>. */
  function registrar(correo, clave, nombre) {
    return cliente.auth.signUp({ email: correo, password: clave, options: { emailRedirectTo: ((LP.nativo && LP.nativo.urlVuelta("auth")) || location.origin + location.pathname) + (codigoPendiente ? "?invitacion=" + encodeURIComponent(codigoPendiente) : ""), data: Object.assign({ nombre: nombre }, LP.legal ? LP.legal.metadatosRegistro() : {}) } }).then(function (r) {
      if (r.error) throw r.error;
      if (r.data.user && r.data.user.identities && r.data.user.identities.length === 0) throw { message: "User already registered" };
      return r.data.session || null;
    });
  }
  function pRevise(texto) {
    pantalla("Revise su correo", '<p class="texto-confirmar">' + esc(texto) + '</p><button type="button" class="btn btn-primario btn-enorme" id="lg-volver">Ir a entrar</button>');
    capa.querySelector("#lg-volver").onclick = function () { pEntrar(); };
  }
  function pCrear() {
    if(LP.legal)LP.legal.abandonar();
    var el = pantalla("Crear mi empresa", campo("lg-empresa", "Nombre de su empresa", "text", "", { foco: true, max: 120 }) + campo("lg-nombre", "Nombre visible (opcional)", "text", "", { auto: "nickname", max: 80 }) +
      campo("lg-correo", "Correo", "email", "", { auto: "username" }) + campo("lg-clave", "Contraseña (mínimo 8 letras o números)", "password", "", { nueva: true }) +
      '<button type="button" class="btn btn-primario btn-enorme" id="lg-crear-ok" data-enviar>Crear mi empresa</button>', '<div class="login-pie"><button type="button" class="btn" id="lg-volver">Volver</button></div>');
    enlazarComun(el);
    el.querySelector("#lg-volver").onclick = function () { pEntrar(); };
    el.querySelector("#lg-crear-ok").onclick = function () {
      var emp = valor("lg-empresa"), nom = valor("lg-nombre"), c = valor("lg-correo").toLowerCase(), k = el.querySelector("#lg-clave").value;
      if (!emp) return error("Escriba el nombre de su empresa.");
      if (!valida(c)) return error("Escriba su correo, por ejemplo nombre@correo.com.");
      if (k.length < 8) return error("La contraseña debe tener al menos 8 caracteres.");
      var b = el.querySelector("#lg-crear-ok"); error(""); ocupado(b, true, "Creando…");
      registrar(c, k, nom).then(function (ses) {
        if (!ses) { try { localStorage.setItem("routero:empresa-pendiente", emp); } catch (e) { /* nada */ } return pRevise("Le enviamos un mensaje a " + c + ". Toque el enlace para confirmar su cuenta y luego entre con su correo y contraseña: su empresa se crea en ese momento."); }
        sesionAuth = ses;
        return (LP.legal ? LP.legal.antesDeSesion(cliente,ses.user.id,ses.user.email) : Promise.resolve(true)).then(function (si) {
          if (!si) return salir();
          return cliente.rpc("routero_crear_empresa", { p_nombre: emp }).then(function (r) { if (r.error) throw r.error; return conSesion(ses); });
        });
      }).catch(function (e) { error(msgError(e)); ocupado(b, false, "Crear mi empresa"); });
    };
  }
  function pInvitacion(codigoInicial) {
    codigoPendiente = codigoInicial || codigoPendiente;
    codigoInicial = codigoPendiente;
    if(LP.legal)LP.legal.abandonar();
    var el = pantalla("Tengo una invitación", '<p class="sub mb">Escriba el código que le dio el dueño y cree su contraseña.</p>' + campo("lg-codigo", "Código de invitación", "text", codigoInicial || "", { foco: !codigoInicial, max: 30 }) + campo("lg-nombre", "Nombre visible (opcional)", "text", "", { auto: "nickname", max: 80 }) +
      campo("lg-correo", "Correo (el mismo al que le llegó la invitación)", "email", "", { auto: "username" }) + campo("lg-clave", "Contraseña (mínimo 8 letras o números)", "password", "", { nueva: true }) +
      '<label class="casilla"><input type="checkbox" id="lg-ya"> Ya tengo cuenta: solo entrar</label>' +
      '<button type="button" class="btn btn-primario btn-enorme" id="lg-unir" data-enviar>Unirme a la empresa</button>', '<div class="login-pie"><button type="button" class="btn" id="lg-volver">Volver</button></div>');
    enlazarComun(el);
    el.querySelector("#lg-volver").onclick = function () { pEntrar(); };
    el.querySelector("#lg-unir").onclick = function () {
      var cod = valor("lg-codigo"), nom = valor("lg-nombre"), c = valor("lg-correo").toLowerCase(), k = el.querySelector("#lg-clave").value, ya = el.querySelector("#lg-ya").checked;
      if (!cod) return error("Escriba el código de invitación.");
      if (!valida(c)) return error("Escriba su correo, por ejemplo nombre@correo.com.");
      if (!ya && k.length < 8) return error("La contraseña debe tener al menos 8 caracteres.");
      if (ya && !k) return error("Escriba su contraseña.");
      codigoPendiente = cod;
      var b = el.querySelector("#lg-unir"); error(""); ocupado(b, true, "Uniéndome…");
      var p = ya ? cliente.auth.signInWithPassword({ email: c, password: k }).then(function (r) { if (r.error) throw r.error; return r.data.session; }) : registrar(c, k, nom);
      p.then(function (ses) {
        if (!ses) return pRevise("Le enviamos un mensaje a " + c + ". Confirme su cuenta, entre con su correo y contraseña y use “Tengo un código” para unirse. Su código sigue vigente.");
        sesionAuth = ses;
        return (LP.legal ? LP.legal.antesDeSesion(cliente,ses.user.id,ses.user.email) : Promise.resolve(true)).then(function (si) {
          if (!si) return salir();
          return cliente.rpc("routero_aceptar_invitacion", { p_codigo: cod }).then(function (r) { if (r.error) throw r.error; codigoPendiente = ""; return conSesion(ses); });
        });
      }).catch(function (e) { error(msgError(e)); ocupado(b, false, "Unirme a la empresa"); });
    };
  }
  function pSinEmpresa() {
    var pend = ""; try { pend = localStorage.getItem("routero:empresa-pendiente") || ""; } catch (e) { /* nada */ }
    var el = pantalla("Todavía no tiene empresa", '<p class="sub mb">Su cuenta ' + esc(sesionAuth && sesionAuth.user ? sesionAuth.user.email : "") + " no pertenece a ninguna empresa. Cree la suya o escriba un código de invitación.</p>" +
      campo("lg-empresa", "Nombre de su empresa nueva", "text", pend, { max: 120 }) + '<button type="button" class="btn btn-primario btn-enorme" id="lg-crear-ok">Crear mi empresa</button>' +
      campo("lg-codigo", "O escriba un código de invitación", "text", "", { max: 30 }) + '<button type="button" class="btn btn-enorme" id="lg-unir">Unirme con el código</button>',
      '<div class="login-pie"><button type="button" class="btn" id="lg-salir">Cerrar sesión</button></div>');
    enlazarComun(el);
    var cuenta = document.createElement("a"); cuenta.href = "legal/eliminar-cuenta.html"; cuenta.className = "btn"; cuenta.textContent = "Eliminar mi cuenta"; el.appendChild(cuenta);
    el.querySelector("#lg-salir").onclick = salir;
    function seguir(accion, b, t) {
      var actor=sesionAuth.user.id,correo=sesionAuth.user.email;error("");ocupado(b,true,"Un momento…");
      (LP.legal?LP.legal.antesDeSesion(cliente,actor,correo):Promise.resolve(true)).then(function(si){
        if(!si){salir();return;}
        if(!sesionAuth || sesionAuth.user.id!==actor)throw new Error("La sesión cambió.");
        return accion().then(function(){
          try{localStorage.removeItem("routero:empresa-pendiente");}catch(e){}
          return conSesion(sesionAuth);
        });
      }).catch(function(e){error(msgError(e));ocupado(b,false,t);});
    }
    el.querySelector("#lg-crear-ok").onclick = function () {
      var emp = valor("lg-empresa"); if (!emp) return error("Escriba el nombre de su empresa.");
      seguir(function(){return cliente.rpc("routero_crear_empresa", { p_nombre: emp }).then(function (r) { if (r.error) throw r.error; });}, el.querySelector("#lg-crear-ok"), "Crear mi empresa");
    };
    el.querySelector("#lg-unir").onclick = function () {
      var cod = valor("lg-codigo"); if (!cod) return error("Escriba el código de invitación.");
      seguir(function(){return cliente.rpc("routero_aceptar_invitacion", { p_codigo: cod }).then(function (r) { if (r.error) throw r.error; });}, el.querySelector("#lg-unir"), "Unirme con el código");
    };
  }
  function pElegir() {
    var el = pantalla("¿A qué empresa entra?", '<div class="lg-empresas">' + membresias.map(function (m, i) {
      return '<button type="button" class="opcion-grande lg-empresa" data-i="' + i + '"><span>' + esc(m.empresa) + '</span><span class="sub">' + esc(nombrePerfil(m)) + "</span></button>";
    }).join("") + "</div>", '<div class="login-pie"><button type="button" class="btn" id="lg-salir">Cerrar sesión</button></div>');
    el.querySelector("#lg-salir").onclick = salir;
    el.querySelectorAll(".lg-empresa").forEach(function (b) { b.onclick = function () { elegir(membresias[+b.getAttribute("data-i")]); }; });
  }

  /* ---------- sesión y empresa ---------- */
  function conSesion(ses) {
    if (recuperando) return Promise.resolve();
    if (!ses) return pEntrar();
    var revision = ++revisionSesion;
    function vigente() { return revision === revisionSesion && !recuperando && sesionAuth === ses; }
    sesionAuth = ses;
    pantalla("Un momento…", '<p class="sub">Buscando sus empresas…</p>');
    return (LP.legal ? LP.legal.antesDeSesion(cliente,ses.user.id,ses.user.email) : Promise.resolve(true)).catch(function (e) {
      if (esRed(e) && cacheMembresias(ses.user.id)) return true;
      throw e;
    }).then(function (si) {
      if (!vigente()) return null;
      if (!si) { salir(); return null; }
      if (codigoPendiente) { pCodigoConSesion(); return null; }
      return cliente.rpc("routero_mis_membresias").then(function (r) {
        if (r.error) throw r.error;
        if (vigente()) cacheMembresias(ses.user.id, r.data || []);
        return r;
      }).catch(function (e) {
        var guardadas = esRed(e) && cacheMembresias(ses.user.id);
        if (guardadas && guardadas.length) return { data: guardadas };
        throw e;
      });
    }).then(function (r) {
      if (!r || !vigente()) return;
      if (r.error) {
        if (/jwt|expired|401/i.test(String(r.error.message) + r.error.code)) return cliente.auth.signOut().then(function () { pEntrar("Su sesión venció. Vuelva a entrar."); });
        throw r.error;
      }
      membresias = Array.isArray(r.data) ? r.data : [];
      if (!membresias.length) return pSinEmpresa();
      if (membresias.length === 1) return elegir(membresias[0]);
      pElegir();
    }).catch(function (e) {
      if (!vigente()) return;
      if (/jwt|expired|401|PGRST30[12]/i.test(String(e.message) + e.code + e.status)) return reautenticar();
      pantalla("No se pudo entrar", '<p class="texto-confirmar">' + esc(msgError(e)) + '</p><button type="button" class="btn btn-primario btn-enorme" id="lg-reint">Reintentar</button>', '<div class="login-pie"><button type="button" class="btn" id="lg-salir">Cerrar sesión</button></div>');
      capa.querySelector("#lg-reint").onclick = function () { conSesion(ses); };
      capa.querySelector("#lg-salir").onclick = salir;
    });
  }
  function pCodigoConSesion() {
    var el = pantalla("Aceptar invitación", '<p class="sub">Va a usar el código ' + esc(codigoPendiente) + ' con la cuenta ' + esc(sesionAuth.user.email) + '.</p><button type="button" class="btn btn-primario btn-enorme" id="lg-aceptar">Unirme a la empresa</button>',
      '<div class="login-pie"><button type="button" class="btn" id="lg-cancelar">Cancelar</button><button type="button" class="btn" id="lg-salir">Usar otra cuenta</button></div>');
    el.querySelector("#lg-cancelar").onclick = function () { codigoPendiente = ""; conSesion(sesionAuth); };
    el.querySelector("#lg-salir").onclick = function () { pInvitacion(codigoPendiente); };
    el.querySelector("#lg-aceptar").onclick = function () {
      var actor = sesionAuth, codigo = codigoPendiente, b = el.querySelector("#lg-aceptar");
      ocupado(b, true);
      cliente.rpc("routero_aceptar_invitacion", { p_codigo: codigo }).then(function (r) {
        if (sesionAuth !== actor || recuperando) return;
        if (r.error) throw r.error;
        codigoPendiente = ""; return conSesion(actor);
      }).catch(function (e) { error(msgError(e)); ocupado(b, false); });
    };
  }
  function nombreDe(user) {
    var m = (user && user.user_metadata) || {};
    return String(m.nombre || (user && user.email ? user.email.split("@")[0] : "Usuario"));
  }
  function elegir(m) {
    if (recuperando || !sesionAuth) return;
    var user = sesionAuth.user;
    sesion = { rol: m.rol, perfil: m.perfil || null, empresaId: m.empresa_id, empresa: m.empresa, usuarioId: user.id, correo: user.email, nombre: nombreDe(user) };
    LP.permisos.poner(sesion);
    // Los datos locales son de ESTA empresa: base propia por empresa_id (nunca se ve nada de otra empresa ni del piloto)
    return LP.datos.iniciar({ empresaId: m.empresa_id, nombre: m.empresa }).then(function () {
      if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar();      // nada de la personalización de otra empresa
      if (LP.marca.liberar) LP.marca.liberar();
      aplicarMarcaServidor(m);
      aplicarPersonalizacionServidor(m);
      if (!LP.permisos.puede("config:empresa") && LP.datos.asistentePendiente()) LP.datos.terminarAsistente();
      if (capa && capa.parentNode) capa.parentNode.removeChild(capa);
      capa = null;
      if (alListo) { var f = alListo; alListo = null; f(); }
      else if (LP.ui) { LP.marca.aplicar(); LP.ui.ir(LP.permisos.inicio()); }
    });
  }
  /** La marca de la empresa (servidor) manda en todos sus dispositivos. */
  function aplicarMarcaServidor(m) {
    var c = LP.datos.config(), antes = JSON.stringify([c.marca, c.vendedorActual, c.empresa.nombre]), marca = m.marca || {};
    c.marca = c.marca || {};
    var nombreAntes = c.marca.nombre || "";
    MARCA_CLAVES.forEach(function (k) { if (marca[k] !== undefined && marca[k] !== null) c.marca[k] = marca[k]; });
    if (m.empresa) {
      var otra = nombreAntes !== m.empresa && !marca.nombreCorto;     // este dispositivo traía el nombre de otra empresa
      c.empresa.nombre = m.empresa; if (!marca.nombre) c.marca.nombre = m.empresa;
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
    var src = LP.datos.config().marca || {}, marca = {};
    MARCA_CLAVES.forEach(function (k) { if (src[k] !== undefined) marca[k] = src[k]; });
    return cliente.rpc("routero_guardar_marca", { p_empresa: sesion.empresaId, p_marca: marca }).then(function (r) {
      if (r.error) LP.ui.toast("No se pudo guardar la marca en Routero: " + msgError(r.error), { tipo: "aviso" });
    }, function (e) { LP.ui.toast("No se pudo guardar la marca en Routero: " + msgError(e), { tipo: "aviso" }); });
  }
  /* ---------- personalización de la empresa (vocabulario, módulos, vistas, recibo, aspecto) ----------
     El servidor guarda UN objeto versionado por empresa. En el dispositivo vive en config.personalizacion y su "cuenta"
     (de qué empresa es, qué versión del servidor es y si hay un cambio sin subir) en config.personalizacionMeta. */
  function metaPers(c, empresaId) { var x = c.personalizacionMeta; return x && x.empresaId === empresaId ? x : null; }
  function aplicarPersonalizacionServidor(m) {
    if (!LP.pers) return;
    var c = LP.datos.config(), id = sesion.empresaId, meta = metaPers(c, id), antes = JSON.stringify([c.personalizacion, c.personalizacionMeta]);
    var ver = Number(m.personalizacion_version) || 0, srv = m.personalizacion && typeof m.personalizacion === "object" ? m.personalizacion : {};
    var subir = false;
    if (ver > 0 && !(meta && meta.pendiente)) {                                  // lo del servidor manda
      c.personalizacion = LP.pers.normalizar(srv); c.personalizacionMeta = { empresaId: id, version: ver };
    } else if (ver > 0) {                                                       // hay un cambio local sin subir: se conserva y se reintenta
      subir = true;
    } else {                                                                    // el servidor todavía no tiene nada
      if (c.personalizacionMeta && c.personalizacionMeta.empresaId !== id) { delete c.personalizacion; c.personalizacionMeta = { empresaId: id, version: 0 }; }   // era de otra empresa
      else { c.personalizacionMeta = { empresaId: id, version: 0, pendiente: !!(meta && meta.pendiente) || (!!c.personalizacion && !LP.pers.esDeFabrica(c.personalizacion)) }; subir = !!c.personalizacionMeta.pendiente; }
    }
    if (JSON.stringify([c.personalizacion, c.personalizacionMeta]) !== antes) LP.datos.guardarConfig(c);
    LP.pers.refrescar();
    if (subir && LP.permisos.puede("config:empresa")) setTimeout(subirPersonalizacion, 0);
  }
  /** Sube la personalización de este dispositivo a la empresa (solo con config:empresa). Promesa: true si quedó guardada o no hacía falta. */
  function subirPersonalizacion(forzar) {
    if (!activo || !sesion || !cliente || !LP.pers || !LP.permisos.puede("config:empresa")) return Promise.resolve(true);
    var c = LP.datos.config(), meta = metaPers(c, sesion.empresaId) || { empresaId: sesion.empresaId, version: 0 };
    if (!forzar && !meta.pendiente) return Promise.resolve(true);
    meta.pendiente = true; c.personalizacionMeta = meta; LP.datos.guardarConfig(c);     // si se corta la red, se reintenta al volver
    return cliente.rpc("routero_guardar_personalizacion", { p_empresa: sesion.empresaId, p_personalizacion: LP.pers.normalizar(c.personalizacion) }).then(function (r) {
      if (r.error) { LP.ui.toast("No se pudo guardar la personalización en Routero: " + msgError(r.error), { tipo: "aviso" }); return false; }
      var c2 = LP.datos.config(); c2.personalizacionMeta = { empresaId: sesion.empresaId, version: Number(r.data && r.data.version) || 0 }; LP.datos.guardarConfig(c2);
      return true;
    }, function (e) { LP.ui.toast("No se pudo guardar la personalización en Routero: " + msgError(e), { tipo: "aviso" }); return false; });
  }
  /** Trae lo último del servidor (otro dispositivo pudo cambiarlo). Se llama al volver a la app o recuperar la red. */
  function traerPersonalizacion() {
    if (!activo || !sesion || !cliente || !LP.pers || (typeof navigator !== "undefined" && navigator.onLine === false)) return Promise.resolve();
    var c = LP.datos.config(), meta = metaPers(c, sesion.empresaId);
    if (meta && meta.pendiente) return subirPersonalizacion();
    return cliente.rpc("routero_personalizacion", { p_empresa: sesion.empresaId }).then(function (r) {
      var d = r && r.data; if (!d || !(Number(d.version) > ((meta && meta.version) || 0))) return;
      var c2 = LP.datos.config(); c2.personalizacion = LP.pers.normalizar(d.datos || {}); c2.personalizacionMeta = { empresaId: sesion.empresaId, version: Number(d.version) };
      LP.datos.guardarConfig(c2);
      LP.pers.refrescar();      // (guardarConfig ya lo hace al avisar; aquí por si no)
      if (LP.ui && LP.ui.refrescar) LP.ui.refrescar();       // vuelve a dibujar el menú y la pantalla con los nombres nuevos
    }, function () { /* sin red: se vuelve a intentar luego */ });
  }
  if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", function () { if (!document.hidden) traerPersonalizacion(); });
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("online", function () { traerPersonalizacion(); });
  function salir() {
    if(LP.legal)LP.legal.cerrarSesion();
    try { localStorage.removeItem("routero:empresa-pendiente"); localStorage.removeItem("lapopular:marca-cache"); localStorage.removeItem("lapopular:pers-cache"); } catch (e) { /* nada */ }   // nada de esta cuenta queda a la vista de la siguiente
    var fin = function () {
      // Incluso si Auth no responde, no dejar credenciales de Routero en el equipo compartido.
      try { localStorage.removeItem("routero-auth"); localStorage.removeItem("routero-auth-code-verifier"); localStorage.removeItem("routero-auth-user"); } catch (e) { /* almacenamiento no disponible */ }
      LP.permisos.poner(null); location.reload();
    };
    (cliente ? cliente.auth.signOut() : Promise.resolve()).then(fin, fin);
  }

  /* ---------- arranque ---------- */
  function iniciar() {
    if (!activo) return Promise.resolve();
    if (!window.supabase || !window.supabase.createClient) return Promise.resolve();
    try { localStorage.removeItem("lapopular:marca-cache"); localStorage.removeItem("lapopular:pers-cache"); } catch (e) { /* nada */ }   // antes de entrar se ve "Routero", no la empresa de la vez anterior
    if (LP.pers && LP.pers.reiniciar) LP.pers.reiniciar();
    if (LP.marca && LP.marca.neutro) LP.marca.neutro();       // antes de entrar no se sabe de qué empresa es: "Routero"
    recuperando = /(?:^#|[&?])type=recovery(?:&|$)/.test(location.hash);
    cliente = window.supabase.createClient(cfg.url, cfg.publishableKey, { auth: { storageKey: "routero-auth", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    var codigo = "", h = location.hash.match(/^#\/invitacion\/([A-Za-z0-9-]+)/) || location.search.match(/[?&]invitacion=([A-Za-z0-9-]+)/);
    if (h) { codigo = h[1]; try { history.replaceState(null, "", location.pathname); } catch (e) { /* nada */ } }
    codigoPendiente = codigo;
    if (recuperando) pNuevaClave();
    return new Promise(function (listo) {
      alListo = listo;
      cliente.auth.onAuthStateChange(function (ev) {
        if (ev === "PASSWORD_RECOVERY") {
          recuperando = true; revisionSesion++;
          setTimeout(function () { if (!capa || !capa.querySelector("#lg-k1")) pNuevaClave(); }, 0);
        }
        if (ev === "SIGNED_OUT") { revisionSesion++; setTimeout(reautenticar, 0); }
      });
      var revisionArranque = revisionSesion;
      cliente.auth.getSession().then(function (r) {
        if (recuperando || revisionArranque !== revisionSesion) return;
        if (r.data && r.data.session) conSesion(r.data.session);
        else if (codigo) pInvitacion(codigo);
        else pEntrar();
      }, function () { if (!recuperando && revisionArranque === revisionSesion) pEntrar(); });
    });
  }

  /* ---------- barra lateral y menú de usuario ---------- */
  function alMostrar() {
    if (!activo || !sesion) return;
    var aside = document.getElementById("barra");
    if (aside && !document.getElementById("btn-salir")) {
      var b = document.createElement("button"); b.type = "button"; b.id = "btn-salir"; b.className = "btn-salir"; b.textContent = "Cerrar sesión";
      b.onclick = salir; aside.appendChild(b);
    }
    document.getElementById("vendedor-actual").onclick = menuUsuario;
  }
  function menuUsuario() {
    document.body.classList.remove("cajon-abierto");
    var botones = [{ texto: "Cerrar" }];
    LP.ui.modal({ titulo: "Mi sesión", html: '<dl class="ficha-datos"><dt>Persona</dt><dd>' + esc(sesion.nombre) + "</dd><dt>Correo</dt><dd>" + esc(sesion.correo || "") + "</dd><dt>Empresa</dt><dd>" + esc(sesion.empresa) + "</dd><dt>Perfil</dt><dd>" + esc(LP.permisos.perfil().nombre) + "</dd></dl>",
      botones: [{ texto: "Mi cuenta", accion: function () { location.hash = "#/cuenta"; } }, { texto: "Routero admin", accion: function () { location.hash = "#/operador"; } }, { texto: "Cerrar sesión", clase: "btn-peligro", accion: function () { salir(); return false; } }].concat(botones) });
  }

  /* ---------- Configuración → Equipo (quien tiene equipo:gestionar o perfiles:editar) ---------- */
  function pintarEquipo(el) {
    var P = LP.permisos, gestiona = P.puede("equipo:gestionar");
    el.innerHTML = '<div class="tarjeta-cab"><div><h3>Equipo</h3><p class="sub">Quién puede entrar a su empresa y qué puede hacer cada perfil. Invite por correo: la persona recibe un código y crea su contraseña.</p></div></div>' +
      (gestiona ? '<div id="eq-personas"></div>' : "") + '<div id="eq-perfiles"' + (gestiona ? ' class="mt"' : "") + "></div>";
    if (gestiona) pintarPersonas(el.querySelector("#eq-personas"), el);
    if (LP.perfilesUI) LP.perfilesUI.pintar(el.querySelector("#eq-perfiles"), { alCambiar: function () { if (gestiona) pintarPersonas(el.querySelector("#eq-personas"), el); } });
  }
  function pintarPersonas(el, raiz) {
    el.innerHTML = '<h4>Personas</h4><p class="sub">Cargando…</p>';
    Promise.all([cliente.rpc("routero_equipo", { p_empresa: sesion.empresaId }), cliente.rpc("routero_perfiles", { p_empresa: sesion.empresaId })]).then(function (rs) {
      if (rs[0].error) throw rs[0].error;
      if (rs[1].error) throw rs[1].error;
      var e = rs[0].data || { miembros: [], invitaciones: [] }, perfiles = rs[1].data || [];
      function opciones(sel) { return perfiles.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === sel ? " selected" : "") + ">" + esc(p.nombre) + "</option>"; }).join(""); }
      el.innerHTML =
        '<h4>Invitar a una persona</h4><div class="rejilla r3"><div class="campo"><label for="eq-correo">Correo de la persona</label><input id="eq-correo" type="email" inputmode="email" autocapitalize="off" autocomplete="off"></div>' +
        '<div class="campo"><label for="eq-perfil">Perfil</label><select id="eq-perfil">' + opciones("") + '</select></div>' +
        '<div class="campo"><label>&nbsp;</label><button type="button" class="btn btn-primario" id="eq-invitar">Crear invitación</button></div></div>' +
        (LP.legal ? LP.legal.casillasHtml("equipo_invitar") : "") +
        '<div id="eq-error" class="login-error" role="alert"></div>' +
        '<h4 class="mt">Personas (' + e.miembros.length + ')</h4><div class="lista-filas" id="eq-miembros">' + e.miembros.map(function (m) {
          return '<div class="fila-lista" data-u="' + esc(m.usuario_id) + '"><div class="crece"><div class="nombre-fila">' + esc(m.correo || m.usuario_id) + (m.usuario_id === sesion.usuarioId ? " (usted)" : "") + '</div><div class="sub">' + (m.activa ? "Activo" : "Dado de baja") + "</div></div>" +
            '<select class="chip" data-perfil aria-label="Perfil de ' + esc(m.correo || "") + '">' + opciones(m.perfil_id) + "</select>" +
            '<button type="button" class="btn btn-chico" data-guardar>Guardar perfil</button>' +
            '<button type="button" class="btn btn-chico ' + (m.activa ? "btn-peligro-borde" : "") + '" data-baja="' + (m.activa ? "1" : "0") + '">' + (m.activa ? "Dar de baja" : "Reactivar") + "</button></div>";
        }).join("") + "</div>" +
        (e.invitaciones.length ? '<h4 class="mt">Invitaciones pendientes</h4><div class="lista-filas">' + e.invitaciones.map(function (i) {
          return '<div class="fila-lista"><div class="crece"><div class="nombre-fila">' + esc(i.correo) + '</div><div class="sub">' + esc(i.perfil || ROLES[i.rol] || i.rol || "") + " · vence " + esc(U.fechaHora(i.vence)) + "</div></div></div>";
        }).join("") + "</div>" : "");
      function msg(t) { el.querySelector("#eq-error").textContent = t || ""; }
      el.querySelector("#eq-invitar").onclick = async function () {
        var c = el.querySelector("#eq-correo").value.trim().toLowerCase(); msg("");
        if (!valida(c)) return msg("Escriba un correo válido.");
        var actor = LP.login.sesion();
        if (!actor || !LP.permisos.puede("equipo:gestionar")) return msg("Solo quien gestiona el equipo puede crear invitaciones.");
        if (LP.legal && !LP.legal.validar(el)) return;
        var sel = el.querySelector("#eq-perfil"), nombre = sel.options[sel.selectedIndex].text;
        var boton = el.querySelector("#eq-invitar"); boton.disabled = true;
        try {
          if (LP.legal) await LP.legal.registrarActual("equipo_invitar");
          var actual = LP.login.sesion();
          if (!actual || actual.usuarioId !== actor.usuarioId || actual.empresaId !== actor.empresaId || !LP.permisos.puede("equipo:gestionar")) throw new Error("La sesión cambió. Vuelva a intentarlo.");
          var r2 = await cliente.rpc("routero_invitar_perfil", { p_empresa: actor.empresaId, p_correo: c, p_perfil: sel.value });
          if (r2.error) throw r2.error;
          var inv = r2.data, enlace = location.origin + location.pathname + "#/invitacion/" + inv.codigo;
          LP.ui.modal({ titulo: "Invitación lista", html: '<p>Dele este código a <b>' + esc(inv.correo) + "</b> (perfil " + esc(nombre) + "). Sirve una sola vez y vence en 7 días. Solo se muestra ahora.</p>" +
            '<div class="codigo-invitacion" id="eq-codigo">' + esc(inv.codigo) + '</div><p class="sub mt-s">Enlace: <span id="eq-enlace">' + esc(enlace) + "</span></p>",
            botones: [{ texto: "Copiar enlace", clase: "btn-primario", accion: function () { try { navigator.clipboard.writeText(enlace); LP.ui.toast("Enlace copiado"); } catch (er) { /* nada */ } return false; } }, { texto: "Cerrar" }],
            alCerrar: function () { pintarPersonas(el, raiz); } });
        } catch (er) { msg(msgError(er)); boton.disabled = false; }
      };
      el.onclick = function (ev) {      // se asigna (no se suma) para no duplicar el manejador cada vez que se vuelve a pintar
        var b = ev.target.closest ? ev.target.closest("[data-guardar],[data-baja]") : null;
        if (!b) return;
        var fila = b.closest("[data-u]"), u = fila.getAttribute("data-u"), perfil = fila.querySelector("[data-perfil]").value, activa = true;
        if (b.hasAttribute("data-baja")) activa = b.getAttribute("data-baja") === "0";
        msg("");
        cliente.rpc("routero_asignar_perfil", { p_empresa: sesion.empresaId, p_usuario: u, p_perfil: perfil, p_activa: activa }).then(function (r3) {
          if (r3.error) throw r3.error;
          LP.ui.toast("Listo"); pintarPersonas(el, raiz);
        }).catch(function (er) { msg(msgError(er)); });
      };
    }).catch(function (e) { el.innerHTML = '<div class="login-error">' + esc(msgError(e)) + "</div>"; });
  }

  return { activo: activo, iniciar: iniciar, alMostrar: alMostrar, salir: salir, reautenticar: reautenticar, subirMarca: subirMarca, subirPersonalizacion: subirPersonalizacion, traerPersonalizacion: traerPersonalizacion, pintarEquipo: pintarEquipo, msgError: msgError, sesion: function () { return sesion; }, cliente: function () { return cliente; } };
})();


