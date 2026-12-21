/* =====================================================================
   18-accessibility.js — Accesibilidad por USUARIO / DISPOSITIVO (LP.a11y)
   (La apariencia por EMPRESA —tema claro/oscuro y tipografía— vive en js/05-customization.js; esto es distinto:
   cada persona lo ajusta en su dispositivo y no se sube a ninguna parte.)

   Ajustes { v:1, texto:100|115|130|150, contraste, movimiento, toques, negrita, espaciado, fuente, estados }:
   - con sesión: preferencia "a11y" de la persona en Supabase (js/02-preferences.js), la sigue a cualquier dispositivo;
   - en la pantalla de inicio de sesión: sessionStorage de esta pestaña (LP.prefs.sesion(null), clave "a11y").
   Se aplican como atributos data-a11y-* en <html>; los estilos están en css/accessibility.css.
   Este archivo se carga en el <head> (antes de pintar) para que no haya parpadeo en la pantalla de login.

   Quién es el usuario: LP.prefs.cargar llama LP.a11y.cambiarUsuario(usuarioId, ajustesDelServidor) al elegir empresa y
   LP.prefs.descargar llama LP.a11y.cambiarUsuario(null) al cerrar sesión. Una cuenta que aún no tiene ajustes guardados
   parte de los de la pantalla de login (quien los necesitó para entrar no los pierde al entrar) y los guarda como suyos.

   Además arregla lo básico para todos: enlace "saltar al contenido", foco dentro de los diálogos
   (inert en lo de atrás, Tab que no se escapa, devolver el foco al cerrar), regiones aria-live,
   foco al título al cambiar de pantalla, niveles de encabezado coherentes y el atributo lang.

   --- Para quien integre el idioma (LP.t / LP.i18n) ---
   Los textos están en js/i18n/en.js y es.js con claves "a11y.*"; t(clave) es LP.t(clave).
   Para mantener <html lang> al día: LP.a11y.sincronizarIdioma() (se llama al arrancar) o
   document.dispatchEvent(new Event("lp:idioma")) cuando cambie el idioma.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.a11y = (function () {
  "use strict";
  var KEY = "a11y";
  var STEPS = [100, 115, 130, 150];
  var BOOLEANS = ["contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados"];
  var hasDoc = typeof document !== "undefined";

  /* ---------------- Usuario actual ---------------- */
  var userId = null;

  /* ---------------- Textos (inglés primero; español como opción) ---------------- */
  /* Los textos están en js/i18n/en.js y es.js (claves "a11y.*"). LP.i18n.agregar("a11y", { en: {…}, es: {…} }) sigue sirviendo para módulos nuevos. */
  /** Texto en el idioma actual: LP.t si ya conoce la clave, si no el diccionario de aquí (inglés por defecto). */
  function t(k) {
    return LP.t(k);
  }

  /* ---------------- Ajustes: normalizar, leer, guardar, aplicar ---------------- */
  function factory() {
    var d = { v: 1, texto: 100 };
    BOOLEANS.forEach(function (k) {
      d[k] = false;
    });
    return d;
  }
  /** Lo guardado (parcial, viejo o dañado) → objeto completo y válido. */
  function normalize(raw) {
    var d = factory();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
    if (STEPS.indexOf(Number(raw.texto)) >= 0) d.texto = Number(raw.texto);
    BOOLEANS.forEach(function (k) {
      if (raw[k] === true) d[k] = true;
    });
    return d;
  }
  /** Lee los ajustes de la pantalla de login (sessionStorage de esta pestaña). Con sesión, los ajustes llegan por cambiarUsuario. */
  function read() {
    if (userId) return give();
    var raw = LP.prefs ? LP.prefs.sesion(null).leer(KEY) : undefined;
    return normalize(raw);
  }
  /** Guarda los ajustes: con sesión en Supabase (preferencia de la persona); sin sesión en esta pestaña. */
  function save(a) {
    var n = normalize(a);
    if (!LP.prefs) return n;
    if (userId)
      LP.prefs.guardar(KEY, n).catch(function () {}); // el aviso lo da LP.prefs; se aplica igual
    else LP.prefs.sesion(null).guardar(KEY, n);
    return n;
  }
  /** Pone (o quita) los atributos data-a11y-* en <html>. `raiz` solo se cambia en pruebas. */
  function apply(a, root) {
    root = root || (hasDoc ? document.documentElement : null);
    if (!root) return;
    a = normalize(a);
    function poner(name, value) {
      if (value) root.setAttribute(name, value === true ? "1" : String(value));
      else root.removeAttribute(name);
    }
    poner("data-a11y-texto", a.texto !== 100 ? a.texto : "");
    BOOLEANS.forEach(function (k) {
      poner("data-a11y-" + k, a[k]);
    });
  }

  var current = read();
  apply(current); // antes del primer pintado (este script va en el <head>)

  var listeners = [];
  function give() {
    return normalize(current);
  }
  /** Cambia uno o varios ajustes: { texto: 130, contraste: true }. Guarda, aplica y avisa a los oyentes. */
  function put(changes) {
    var n = give();
    Object.keys(changes || {}).forEach(function (k) {
      n[k] = changes[k];
    });
    current = save(n);
    apply(current);
    listeners.slice().forEach(function (f) {
      try {
        f(give());
      } catch (e) {
        /* un oyente roto no frena a los demás */
      }
    });
    return give();
  }
  function restart() {
    return put(factory());
  }
  function onChange(f) {
    listeners.push(f);
  }

  /** Llamar al iniciar sesión (con el id del usuario) y al cerrar sesión (con null).
      Carga y aplica los ajustes de esa cuenta en este dispositivo. Si la cuenta aún no tiene ajustes aquí,
      parte de los de la pantalla de login y los guarda como suyos. */
  /** Con sesión: id y los ajustes guardados en el servidor (undefined si la cuenta no tiene ninguno). Sin sesión: null. */
  function changeUser(id, saved) {
    id = id === null || id === undefined || id === "" ? null : String(id);
    if (id === userId) return give();
    var fromLogin = userId ? null : give(); // ajustes en pantalla mientras no había nadie con sesión
    userId = id;
    if (!id) current = read();
    else if (saved && typeof saved === "object") current = normalize(saved);
    else if (fromLogin && JSON.stringify(fromLogin) !== JSON.stringify(factory()))
      current = save(fromLogin); // los necesitó para entrar
    else current = factory();
    apply(current);
    listeners.slice().forEach(function (f) {
      try {
        f(give());
      } catch (e) {
        /* nada */
      }
    });
    return give();
  }
  function currentUser() {
    return userId;
  }
  /** Borra del dispositivo los ajustes de una cuenta (al eliminar la cuenta). */

  function deviceWantsReducedMotion() {
    try {
      return !!(typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      return false;
    }
  }
  /** ¿Hay que evitar animaciones? Sí si la persona lo pidió aquí o su dispositivo lo pide. */
  function reducedMotion() {
    return !!current.movimiento || deviceWantsReducedMotion();
  }
  /** Los avisos flotantes duran el doble cuando hay alguna ayuda encendida (más tiempo para leerlos). */
  function noticeTime(ms) {
    var a = current;
    return a.texto > 100 ||
      BOOLEANS.some(function (k) {
        return a[k];
      })
      ? ms * 2
      : ms;
  }

  /* ---------------- Lo que sigue necesita la página ---------------- */
  var counter = 0;
  function esc(v) {
    return LP.util && LP.util.esc
      ? LP.util.esc(v)
      : String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
          return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
  }
  function by(id) {
    return document.getElementById(id);
  }
  function all(sel, root) {
    return [].slice.call((root || document).querySelectorAll(sel));
  }

  var ICON =
    '<svg class="ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="4.5" r="1.8"/><path d="M4.5 8.5l7.5 1.2 7.5-1.2M12 9.7V15M12 15l-3 5.5M12 15l3 5.5"/></svg>';

  /* ---------- Panel de ajustes (en Configuración y en una ventana) ---------- */
  var ROWS = [
    ["contraste", "a11y.contrast", "a11y.contrast.help"],
    ["movimiento", "a11y.motion", "a11y.motion.help"],
    ["toques", "a11y.touch", "a11y.touch.help"],
    ["negrita", "a11y.bold", "a11y.bold.help"],
    ["espaciado", "a11y.spacing", "a11y.spacing.help"],
    ["fuente", "a11y.font", "a11y.font.help"],
    ["estados", "a11y.status", "a11y.status.help"],
  ];
  /** Pinta los controles en `el`. `conTitulo`: false cuando ya va dentro de una ventana con título. */
  function paint(el, withTitle) {
    var n = ++counter,
      p = "a11y" + n + "-",
      a = give();
    el.innerHTML =
      '<div class="a11y-panel"><fieldset class="a11y-grupo"><legend>' +
      esc(t("a11y.text")) +
      "</legend>" +
      '<div class="a11y-pasos">' +
      STEPS.map(function (v) {
        return (
          '<label class="chip a11y-paso' +
          (a.texto === v ? " activo" : "") +
          '"><input type="radio" class="a11y-radio" name="' +
          p +
          'texto" value="' +
          v +
          '"' +
          (a.texto === v ? " checked" : "") +
          "><span>" +
          v +
          "%</span></label>"
        );
      }).join("") +
      '</div><p class="ayuda" id="' +
      p +
      'texto-ayuda">' +
      esc(t("a11y.text.help")) +
      '</p><p class="a11y-muestra">' +
      esc(t("a11y.sample")) +
      "</p></fieldset>" +
      ROWS.map(function (f) {
        var extra =
          f[0] === "movimiento" && deviceWantsReducedMotion()
            ? '<p class="ayuda a11y-dispositivo">' + esc(t("a11y.motion.device")) + "</p>"
            : "";
        return (
          '<div class="a11y-fila"><label class="casilla" for="' +
          p +
          f[0] +
          '"><input type="checkbox" id="' +
          p +
          f[0] +
          '" data-k="' +
          f[0] +
          '" aria-describedby="' +
          p +
          f[0] +
          '-ayuda"' +
          (a[f[0]] ? " checked" : "") +
          "><span>" +
          esc(t(f[1])) +
          "</span></label>" +
          '<p class="ayuda" id="' +
          p +
          f[0] +
          '-ayuda">' +
          esc(t(f[2])) +
          "</p>" +
          extra +
          "</div>"
        );
      }).join("") +
      '<div class="fila-entre mt"><button type="button" class="btn" data-a11y-reiniciar>' +
      esc(t("a11y.reset")) +
      '</button><span class="sub a11y-guardado" role="status" aria-live="polite"></span></div></div>';
    var panelEl = el.querySelector(".a11y-panel");
    var pIntro = document.createElement("p");
    pIntro.className = "sub";
    pIntro.textContent = t("a11y.intro");
    if (withTitle === false) {
      if (panelEl) panelEl.insertBefore(pIntro, panelEl.firstChild);
    } else {
      var headerEl = document.createElement("div");
      headerEl.className = "tarjeta-cab";
      var wrapEl = document.createElement("div");
      var h3El = document.createElement("h3");
      h3El.textContent = t("a11y.title");
      wrapEl.appendChild(h3El);
      wrapEl.appendChild(pIntro);
      headerEl.appendChild(wrapEl);
      el.insertBefore(headerEl, panelEl);
    }
    var estado = el.querySelector(".a11y-guardado");
    if (panelEl && !by("login") && LP.guia) {
      var guideBlock = document.createElement("div");
      guideBlock.className = "a11y-guia";
      var guideTitle = document.createElement("strong");
      guideTitle.className = "a11y-guia-tit";
      guideTitle.textContent = t("a11y.guide.title");
      var subGuide = document.createElement("p");
      subGuide.className = "ayuda";
      subGuide.textContent = t("a11y.guide.help");
      var guideActions = document.createElement("div");
      guideActions.className = "grupo-botones mt-s";
      var btnTour = document.createElement("button");
      btnTour.type = "button";
      btnTour.className = "btn btn-primario btn-chico";
      btnTour.setAttribute("data-a11y-tour", "1");
      btnTour.textContent = t("a11y.guide.tour");
      var btnResetGuide = document.createElement("button");
      btnResetGuide.type = "button";
      btnResetGuide.className = "btn btn-chico";
      btnResetGuide.setAttribute("data-a11y-reset-guides", "1");
      btnResetGuide.textContent = t("a11y.guide.reset");
      guideActions.append(btnTour, btnResetGuide);
      guideBlock.append(guideTitle, subGuide, guideActions);
      var footerAcc = panelEl.querySelector(".fila-entre.mt");
      if (footerAcc) panelEl.insertBefore(guideBlock, footerAcc);
      else panelEl.appendChild(guideBlock);
    }
    function refreshControls(v) {
      all('input[type="radio"]', el).forEach(function (r) {
        r.checked = Number(r.value) === v.texto;
        r.parentNode.classList.toggle("activo", r.checked);
      });
      all('input[type="checkbox"]', el).forEach(function (c) {
        c.checked = !!v[c.getAttribute("data-k")];
      });
    }
    el.addEventListener("change", function (ev) {
      var i = ev.target;
      if (!i || !i.getAttribute) return;
      if (i.type === "radio") put({ texto: Number(i.value) });
      else if (i.type === "checkbox" && i.getAttribute("data-k")) {
        var c = {};
        c[i.getAttribute("data-k")] = i.checked;
        put(c);
      } else return;
      estado.textContent = t("a11y.saved");
    });
    el.addEventListener("click", function (ev) {
      var bTour = ev.target.closest ? ev.target.closest("[data-a11y-tour]") : null;
      if (bTour) {
        document.body.classList.remove("cajon-abierto");
        if (LP.ui && LP.ui.cerrarModales) LP.ui.cerrarModales();
        if (LP.guia && LP.guia.tour) {
          var started = LP.guia.tour();
          if (!started && LP.ui && LP.ui.toast) LP.ui.toast(t("a11y.guide.none"), { tipo: "info" });
        }
        return;
      }
      var bResetG = ev.target.closest ? ev.target.closest("[data-a11y-reset-guides]") : null;
      if (bResetG) {
        if (LP.guia && LP.guia.reiniciarGuias) LP.guia.reiniciarGuias();
        if (estado) estado.textContent = t("a11y.guide.resetDone");
        if (LP.ui && LP.ui.toast) LP.ui.toast(t("a11y.guide.resetDone"), { tipo: "ok" });
        return;
      }
      var b = ev.target.closest ? ev.target.closest("[data-a11y-reiniciar]") : null;
      if (!b) return;
      restart();
      refreshControls(give());
      estado.textContent = t("a11y.reset.done");
    });
    onChange(function (v) {
      if (el.isConnected !== false && document.body.contains(el)) refreshControls(v);
    });
    return el;
  }
  /** Ventana con los ajustes (sirve también antes de iniciar sesión). */
  function open() {
    if (!LP.ui || !LP.ui.modal) return null;
    var m = LP.ui.modal({
      titulo: t("a11y.title"),
      html: '<div class="a11y-modal"></div>',
      botones: [{ texto: t("a11y.done"), clase: "btn-primario" }],
    });
    paint(m.el.querySelector(".a11y-modal"), false);
    return m;
  }

  /* ---------- Avisos para lectores de pantalla ---------- */
  function announce(text, urgent) {
    var r = by(urgent ? "a11y-alerta" : "a11y-aviso");
    if (!r || !text) return;
    r.textContent = "";
    setTimeout(function () {
      r.textContent = text;
    }, 60);
  }
  var lastState = null;
  /** Lo llama LP.ui.pintarChip: avisa solo cuando algo importante cambió (error, sin conexión, estado de sincronización), no en cada guardado. */
  function state(info) {
    var key = (info.clase === "peligro" ? "peligro" : "ok") + "|" + (info.enLinea ? 1 : 0) + "|" + (info.sync || "");
    var before = lastState;
    lastState = key;
    if (before === null || before === key) return;
    announce(info.texto, info.clase === "peligro");
  }

  /* ---------- Capas: lo que queda detrás de un diálogo o del inicio de sesión no recibe foco ---------- */
  var openers = [];
  function openModals() {
    return all("#capa-modales > .modal-capa:not(.cerrando)"); // a dialog in its exit transition no longer counts
  }
  function syncLayers() {
    var modals = openModals(),
      login = by("login"),
      inert = [];
    if (modals.length) inert = [by("app"), by("cargando"), login, by("a11y-login-boton")].concat(modals.slice(0, -1));
    else if (login) inert = [by("app"), by("cargando")];
    all("[data-a11y-inerte]").forEach(function (e) {
      if (inert.indexOf(e) < 0) {
        e.removeAttribute("inert");
        e.removeAttribute("data-a11y-inerte");
      }
    });
    inert.forEach(function (e) {
      if (e && !e.hasAttribute("data-a11y-inerte")) {
        e.setAttribute("inert", "");
        e.setAttribute("data-a11y-inerte", "1");
      }
    });
    var b = by("a11y-login-boton");
    if (b) b.hidden = !login;
  }
  var FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function visible(root) {
    return all(FOCUSABLE, root).filter(function (e) {
      return (e.offsetWidth || e.offsetHeight || e.getClientRects().length) && !e.closest("[inert]");
    });
  }
  function onType(ev) {
    if (ev.key !== "Tab") return;
    var modals = openModals();
    if (!modals.length) return;
    var box = modals[modals.length - 1].querySelector(".modal");
    if (!box) return;
    var f = visible(box),
      a = document.activeElement;
    if (!f.length) {
      ev.preventDefault();
      box.focus();
      return;
    }
    if (!box.contains(a)) {
      ev.preventDefault();
      f[0].focus();
      return;
    }
    if (ev.shiftKey && (a === f[0] || a === box)) {
      ev.preventDefault();
      f[f.length - 1].focus();
    } else if (!ev.shiftKey && a === f[f.length - 1]) {
      ev.preventDefault();
      f[0].focus();
    }
  }
  function onModalsChange(changes) {
    changes.forEach(function (c) {
      [].forEach.call(c.addedNodes, function (n) {
        if (!n.classList || !n.classList.contains("modal-capa")) return;
        openers.push({ capa: n, abridor: document.activeElement });
        setTimeout(function () {
          // después del data-autofocus de LP.ui.modal (50 ms): si nadie tomó el foco, lo toma el diálogo
          var m = n.querySelector(".modal");
          if (m && n.isConnected && !m.contains(document.activeElement)) {
            m.setAttribute("tabindex", "-1");
            try {
              m.focus({ preventScroll: true });
            } catch (e) {
              /* nada */
            }
          }
        }, 80);
      });
      [].forEach.call(c.removedNodes, function (n) {
        for (var i = openers.length - 1; i >= 0; i--) {
          if (openers[i].capa !== n) continue;
          var o = openers[i].abridor;
          openers.splice(i, 1);
          setTimeout(function () {
            if (o && o.isConnected && !o.closest("[inert]") && !openModals().length && o.focus) {
              try {
                o.focus({ preventScroll: true });
              } catch (e) {
                /* nada */
              }
            }
          }, 0);
        }
      });
    });
    syncLayers();
  }

  /* ---------- Encabezados con niveles seguidos (h1 → h2 → h3) y columnas de tabla sin título ---------- */
  var pendingLevels = false;
  function normalizeLevels() {
    pendingLevels = false;
    var root = by("principal");
    if (!root) return;
    all("th", root).forEach(function (th) {
      // columna de botones sin título: un texto solo para lectores
      if (!th.textContent.trim() && !th.querySelector("img,svg"))
        th.innerHTML = '<span class="a11y-solo-lector">' + esc(t("a11y.actions")) + "</span>";
    });
    var hs = all("h1,h2,h3,h4,h5,h6", root);
    var h1 = by("titulo");
    var others = hs.filter(function (h) {
      return h !== h1;
    });
    if (!others.length) return;
    var min = Math.min.apply(
      null,
      others.map(function (h) {
        return +h.tagName.charAt(1);
      })
    );
    var deactivated = min > 2 ? min - 2 : 0;
    others.forEach(function (h) {
      if (deactivated) h.setAttribute("aria-level", String(+h.tagName.charAt(1) - deactivated));
      else h.removeAttribute("aria-level");
    });
  }
  function requestLevels() {
    if (pendingLevels) return;
    pendingLevels = true;
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(normalizeLevels);
  }

  /* ---------- Idioma del documento ---------- */
  function syncLanguage() {
    var l = LP.i18n && LP.i18n.idioma && LP.i18n.idioma();
    if (l && document.documentElement.getAttribute("lang") !== l) document.documentElement.setAttribute("lang", l);
  }

  /* Las piezas que montar() crea una sola vez llevan texto: al cambiar de idioma se vuelven a rotular. */
  function retranslatePieces() {
    var a = by("a11y-saltar");
    if (a) a.textContent = t("a11y.skip");
    var nav = by("nav-lateral");
    if (nav) nav.setAttribute("aria-label", t("a11y.nav"));
    var b = by("a11y-abrir"),
      sp = b && b.querySelector("span");
    if (sp) sp.textContent = t("a11y.title");
    var f = by("a11y-login-boton");
    if (f) f.setAttribute("aria-label", t("a11y.open"));
  }

  function syncBarAccess() {
    var b = by("a11y-abrir");
    if (!b) return;
    var hasConfig = !!(LP.permisos && LP.permisos.puede && LP.permisos.puede("ver:config"));
    b.hidden = hasConfig;
  }

  /* ---------- Piezas fijas de la página ---------- */
  function mount() {
    var app = by("app");
    // Enlace para saltar el menú
    if (app && !by("a11y-saltar")) {
      var s = document.createElement("a");
      s.id = "a11y-saltar";
      s.className = "a11y-saltar";
      s.href = "#contenido";
      s.textContent = t("a11y.skip");
      s.addEventListener("click", function (ev) {
        // sin esto el # cambiaría la ruta de la app
        ev.preventDefault();
        var c = by("contenido");
        if (c) {
          c.setAttribute("tabindex", "-1");
          c.focus();
        }
      });
      app.insertBefore(s, app.firstChild);
    }
    // Menú lateral con nombre propio y acceso de accesibilidad solo para perfiles sin Configuración
    var nav = by("nav-lateral");
    if (nav && !nav.getAttribute("aria-label")) nav.setAttribute("aria-label", t("a11y.nav"));
    var footer = by("barra-pie") || by("barra");
    if (footer && !by("a11y-abrir")) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "a11y-abrir";
      b.className = "btn-a11y";
      b.innerHTML = ICON + "<span>" + esc(t("a11y.title")) + "</span>";
      b.addEventListener("click", function () {
        document.body.classList.remove("cajon-abierto");
        open();
      });
      var exitBtn = by("btn-salir");
      if (exitBtn && exitBtn.parentNode === footer) footer.insertBefore(b, exitBtn);
      else footer.appendChild(b);
    }
    syncBarAccess();
    // Botón flotante en la pantalla de inicio de sesión (sirve antes de entrar)
    if (!by("a11y-login-boton")) {
      var f = document.createElement("button");
      f.type = "button";
      f.id = "a11y-login-boton";
      f.className = "a11y-login-boton";
      f.hidden = true;
      f.setAttribute("aria-label", t("a11y.open"));
      f.innerHTML = ICON;
      f.addEventListener("click", open);
      document.body.appendChild(f);
    }
    // Regiones aria-live (existen desde el principio para que los lectores las vigilen)
    if (!by("a11y-aviso")) {
      var d = document.createElement("div");
      d.className = "a11y-solo-lector";
      d.innerHTML =
        '<div id="a11y-aviso" role="status" aria-live="polite"></div><div id="a11y-alerta" role="alert" aria-live="assertive"></div>';
      document.body.appendChild(d);
    }
    var layer = by("capa-modales");
    if (layer && typeof MutationObserver !== "undefined")
      new MutationObserver(onModalsChange).observe(layer, {
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
        subtree: true,
      });
    if (typeof MutationObserver !== "undefined") {
      // aparece / desaparece #login: se ajustan las capas (el usuario lo cambia LP.prefs al cargar sus preferencias)
      new MutationObserver(syncLayers).observe(document.body, { childList: true });
      var pr = by("principal");
      if (pr) new MutationObserver(requestLevels).observe(pr, { childList: true, subtree: true });
    }
    document.addEventListener("keydown", onType, true);
    // Cambio de pantalla: el foco va al título (para quien usa lector de pantalla o teclado)
    window.addEventListener("hashchange", function () {
      setTimeout(function () {
        if (openModals().length || by("login") || by("guia-capa")) return; // the tour (js/10-guide.js) keeps the focus on its card
        var h = by("titulo");
        if (h) {
          h.setAttribute("tabindex", "-1");
          try {
            h.focus({ preventScroll: true });
          } catch (e) {
            /* nada */
          }
        }
      }, 0);
    });
    document.addEventListener("lp:idioma", function () {
      syncLanguage();
      retranslatePieces();
    });
    syncLanguage();
    syncLayers();
    requestLevels();
  }
  if (hasDoc) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
  }

  return {
    CLAVE: KEY,
    PASOS: STEPS,
    t: t,
    fabrica: factory,
    normalizar: normalize,
    leer: read,
    guardar: save,
    aplicar: apply,
    actual: give,
    poner: put,
    reiniciar: restart,
    alCambiar: onChange,
    cambiarUsuario: changeUser,
    usuarioActual: currentUser,
    movimientoReducido: reducedMotion,
    tiempoAviso: noticeTime,
    pintar: paint,
    abrir: open,
    anunciar: announce,
    estado: state,
    sincronizarIdioma: syncLanguage,
    sincronizarCapas: syncLayers,
    sincronizarAccesoBarra: syncBarAccess,
  };
})();
