/* =====================================================================
   18-accessibility.js — Accessibility per USER (LP.a11y)
   (The per-COMPANY look —light/dark theme and typography— lives in js/05-customization.js; this is different:
   each person sets it for themselves and it never applies to the rest of the company.)

   Settings { v:1, texto:100|115|130|150, contraste, movimiento, toques, negrita, espaciado, fuente, estados }:
   - with a session: the person's "a11y" preference in Supabase (js/02-preferences.js), it follows them to any device;
   - on the sign-in screen: this tab's sessionStorage (LP.prefs.sesion(null), key "a11y").
   Applied as data-a11y-* attributes on <html>; the styles are in css/accessibility.css.
   This file is loaded in the <head> (before painting) so the login screen doesn't flicker.

   Who the user is: LP.prefs.cargar calls LP.a11y.changeUser(usuarioId, settingsFromServer) when a company is chosen and
   LP.prefs.descargar calls LP.a11y.changeUser(null) on sign-out. An account with no saved settings yet
   starts from the login screen's (someone who needed them to get in doesn't lose them on entering) and saves them as its own.

   It also fixes the basics for everyone: a "skip to content" link, focus inside dialogs
   (inert on what's behind, Tab that doesn't escape, focus returned on close), aria-live regions,
   focus on the title when the screen changes, consistent heading levels and the lang attribute.

   --- For whoever integrates the language (LP.t / LP.i18n) ---
   The texts are in js/i18n/en.js and es.js with "a11y.*" keys; t(key) is LP.t(key).
   To keep <html lang> up to date: LP.a11y.syncLanguage() (called at startup) or
   document.dispatchEvent(new Event("lp:idioma")) when the language changes.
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

  /* ---------------- Texts (English first; Spanish as an option) ---------------- */
  /* The texts are in js/i18n/en.js and es.js ("a11y.*" keys). LP.i18n.agregar("a11y", { en: {…}, es: {…} }) still works for new modules. */
  /** Text in the current language: LP.t if it already knows the key, otherwise the dictionary here (English by default). */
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
  /** What's saved (partial, old or damaged) → complete, valid object. */
  function normalize(raw) {
    var d = factory();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
    if (STEPS.indexOf(Number(raw.texto)) >= 0) d.texto = Number(raw.texto);
    BOOLEANS.forEach(function (k) {
      if (raw[k] === true) d[k] = true;
    });
    return d;
  }
  /** Reads the login screen's settings (this tab's sessionStorage). With a session, the settings arrive through changeUser. */
  function read() {
    if (userId) return give();
    var raw = LP.prefs ? LP.prefs.sesion(null).leer(KEY) : undefined;
    return normalize(raw);
  }
  /** Saves the settings: with a session in Supabase (the person's preference); without a session in this tab. */
  function save(a) {
    var n = normalize(a);
    if (!LP.prefs) return n;
    if (userId)
      LP.prefs.guardar(KEY, n).catch(function () {}); // LP.prefs gives the notice; it's applied anyway
    else LP.prefs.sesion(null).guardar(KEY, n);
    return n;
  }
  /** Sets (or removes) the data-a11y-* attributes on <html>. `raiz` is only changed in tests. */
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
  apply(current); // before the first paint (this script goes in the <head>)

  var listeners = [];
  function give() {
    return normalize(current);
  }
  /** Changes one or more settings: { texto: 130, contraste: true }. Saves, applies and notifies the listeners. */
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
        /* a broken listener doesn't stop the others */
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

  /** Call on sign-in (with the user's id) and on sign-out (with null).
      Loads and applies that account's settings on this device. If the account has no settings here yet,
      it starts from the login screen's and saves them as its own. */
  /** With a session: id and the settings saved on the server (undefined if the account has none). Without a session: null. */
  function changeUser(id, saved) {
    id = id === null || id === undefined || id === "" ? null : String(id);
    if (id === userId) return give();
    var fromLogin = userId ? null : give(); // settings on screen while nobody was signed in
    userId = id;
    if (!id) current = read();
    else if (saved && typeof saved === "object") current = normalize(saved);
    else if (fromLogin && JSON.stringify(fromLogin) !== JSON.stringify(factory()))
      current = save(fromLogin); // they needed them to get in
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
  /** Deletes an account's settings from the device (when the account is deleted). */

  function deviceWantsReducedMotion() {
    try {
      return !!(typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      return false;
    }
  }
  /** Should animations be avoided? Yes if the person asked for it here or their device asks for it. */
  function reducedMotion() {
    return !!current.movimiento || deviceWantsReducedMotion();
  }
  /** Floating notices last twice as long when any aid is on (more time to read them). */
  function noticeTime(ms) {
    var a = current;
    return a.texto > 100 ||
      BOOLEANS.some(function (k) {
        return a[k];
      })
      ? ms * 2
      : ms;
  }

  /* ---------------- What follows needs the page ---------------- */
  var counter = 0;
  function by(id) {
    return document.getElementById(id);
  }
  function all(sel, root) {
    return [].slice.call((root || document).querySelectorAll(sel));
  }

  function icon() {
    return dom(
      "svg",
      {
        class: "ic",
        width: "22",
        height: "22",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        focusable: "false",
      },
      dom("circle", { cx: "12", cy: "4.5", r: "1.8" }),
      dom("path", { d: "M4.5 8.5l7.5 1.2 7.5-1.2M12 9.7V15M12 15l-3 5.5M12 15l3 5.5" })
    );
  }

  /* ---------- Settings panel (in Settings and in a window) ---------- */
  var ROWS = [
    ["contraste", "a11y.contrast", "a11y.contrast.help"],
    ["movimiento", "a11y.motion", "a11y.motion.help"],
    ["toques", "a11y.touch", "a11y.touch.help"],
    ["negrita", "a11y.bold", "a11y.bold.help"],
    ["espaciado", "a11y.spacing", "a11y.spacing.help"],
    ["fuente", "a11y.font", "a11y.font.help"],
    ["estados", "a11y.status", "a11y.status.help"],
  ];
  /** Paints the controls in `el`. `withTitle`: false when it already goes inside a window with a title. */
  function paint(el, withTitle) {
    var n = ++counter,
      p = "a11y" + n + "-",
      a = give();
    dom.fill(
      el,
      dom(
        "div",
        { class: "a11y-panel" },
        dom(
          "fieldset",
          { class: "a11y-grupo" },
          dom("legend", null, t("a11y.text")),
          dom(
            "div",
            { class: "a11y-pasos" },
            STEPS.map(function (v) {
              return dom(
                "label",
                { class: "chip a11y-paso" + (a.texto === v ? " activo" : "") },
                dom("input", {
                  type: "radio",
                  class: "a11y-radio",
                  name: p + "texto",
                  value: v,
                  checked: a.texto === v,
                }),
                dom("span", null, v, "%")
              );
            })
          ),
          dom("p", { class: "ayuda", id: p + "texto-ayuda" }, t("a11y.text.help")),
          dom("p", { class: "a11y-muestra" }, t("a11y.sample"))
        ),
        ROWS.map(function (f) {
          var extra =
            f[0] === "movimiento" && deviceWantsReducedMotion()
              ? dom("p", { class: "ayuda a11y-dispositivo" }, t("a11y.motion.device"))
              : null;
          return dom(
            "div",
            { class: "a11y-fila" },
            dom(
              "label",
              { class: "casilla", for: "" + p + f[0] },
              dom("input", {
                type: "checkbox",
                id: "" + p + f[0],
                "data-k": f[0],
                "aria-describedby": "" + p + f[0] + "-ayuda",
                checked: a[f[0]],
              }),
              dom("span", null, t(f[1]))
            ),
            dom("p", { class: "ayuda", id: "" + p + f[0] + "-ayuda" }, t(f[2])),
            extra
          );
        }),
        dom(
          "div",
          { class: "fila-entre mt" },
          dom("button", { type: "button", class: "btn", "data-a11y-reiniciar": "" }, t("a11y.reset")),
          dom("span", { class: "sub a11y-guardado", role: "status", "aria-live": "polite" })
        )
      )
    );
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
    var stateValue = el.querySelector(".a11y-guardado");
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
      stateValue.textContent = t("a11y.saved");
    });
    el.addEventListener("click", function (ev) {
      var bTour = ev.target.closest ? ev.target.closest("[data-a11y-tour]") : null;
      if (bTour) {
        document.body.classList.remove("cajon-abierto");
        if (LP.ui && LP.ui.closeModals) LP.ui.closeModals();
        if (LP.guia && LP.guia.tour) {
          var started = LP.guia.tour();
          if (!started && LP.ui && LP.ui.toast) LP.ui.toast(t("a11y.guide.none"), { tipo: "info" });
        }
        return;
      }
      var bResetG = ev.target.closest ? ev.target.closest("[data-a11y-reset-guides]") : null;
      if (bResetG) {
        if (LP.guia && LP.guia.restartGuides) LP.guia.restartGuides();
        if (stateValue) stateValue.textContent = t("a11y.guide.resetDone");
        if (LP.ui && LP.ui.toast) LP.ui.toast(t("a11y.guide.resetDone"), { tipo: "ok" });
        return;
      }
      var b = ev.target.closest ? ev.target.closest("[data-a11y-reiniciar]") : null;
      if (!b) return;
      restart();
      refreshControls(give());
      stateValue.textContent = t("a11y.reset.done");
    });
    onChange(function (v) {
      if (el.isConnected !== false && document.body.contains(el)) refreshControls(v);
    });
    return el;
  }
  /** Window with the settings (also works before signing in). */
  function open() {
    if (!LP.ui || !LP.ui.modal) return null;
    var m = LP.ui.modal({
      titulo: t("a11y.title"),
      contenido: dom("div", { class: "a11y-modal" }),
      botones: [{ texto: t("a11y.done"), clase: "btn-primario" }],
    });
    paint(m.el.querySelector(".a11y-modal"), false);
    return m;
  }

  /* ---------- Notices for screen readers ---------- */
  function announce(text, urgent) {
    var r = by(urgent ? "a11y-alerta" : "a11y-aviso");
    if (!r || !text) return;
    r.textContent = "";
    setTimeout(function () {
      r.textContent = text;
    }, 60);
  }
  var lastState = null;
  /** Called by LP.ui.paintChip: announces only when something important changed (error, offline, sync status), not on every save. */
  function state(info) {
    var key = (info.clase === "peligro" ? "peligro" : "ok") + "|" + (info.enLinea ? 1 : 0) + "|" + (info.sync || "");
    var before = lastState;
    lastState = key;
    if (before === null || before === key) return;
    announce(info.texto, info.clase === "peligro");
  }

  /* ---------- Layers: what's behind a dialog or the sign-in doesn't get focus ---------- */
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
          // after LP.ui.modal's data-autofocus (50 ms): if nobody took focus, the dialog takes it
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
            // the dialog leaves the DOM after its exit transition: by then the person may be typing in another field
            var current = document.activeElement;
            if (current && current !== document.body) return;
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

  /* ---------- Headings with consecutive levels (h1 → h2 → h3) and table columns without a title ---------- */
  var pendingLevels = false;
  function normalizeLevels() {
    pendingLevels = false;
    var root = by("principal");
    if (!root) return;
    all("th", root).forEach(function (th) {
      // button column without a title: a text only for screen readers
      if (!th.textContent.trim() && !th.querySelector("img,svg"))
        dom.fill(th, dom("span", { class: "a11y-solo-lector" }, t("a11y.actions")));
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

  /* ---------- Document language ---------- */
  function syncLanguage() {
    var l = LP.i18n && LP.i18n.idioma && LP.i18n.idioma();
    if (l && document.documentElement.getAttribute("lang") !== l) document.documentElement.setAttribute("lang", l);
  }

  /* The pieces mount() creates once carry text: when the language changes they're labeled again. */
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

  /* ---------- Fixed pieces of the page ---------- */
  function mount() {
    var app = by("app");
    // Link to skip the menu
    if (app && !by("a11y-saltar")) {
      var s = document.createElement("a");
      s.id = "a11y-saltar";
      s.className = "a11y-saltar";
      s.href = "#contenido";
      s.textContent = t("a11y.skip");
      s.addEventListener("click", function (ev) {
        // without this the # would change the app's route
        ev.preventDefault();
        var c = by("contenido");
        if (c) {
          c.setAttribute("tabindex", "-1");
          c.focus();
        }
      });
      app.insertBefore(s, app.firstChild);
    }
    // Side menu with its own name and an accessibility entry only for profiles without Settings
    var nav = by("nav-lateral");
    if (nav && !nav.getAttribute("aria-label")) nav.setAttribute("aria-label", t("a11y.nav"));
    var footer = by("barra-pie") || by("barra");
    if (footer && !by("a11y-abrir")) {
      var b = document.createElement("button");
      b.type = "button";
      b.id = "a11y-abrir";
      b.className = "btn-a11y";
      dom.fill(b, [icon(), dom("span", null, t("a11y.title"))]);
      b.addEventListener("click", function () {
        document.body.classList.remove("cajon-abierto");
        open();
      });
      var exitBtn = by("btn-salir");
      if (exitBtn && exitBtn.parentNode === footer) footer.insertBefore(b, exitBtn);
      else footer.appendChild(b);
    }
    syncBarAccess();
    // Floating button on the sign-in screen (works before entering)
    if (!by("a11y-login-boton")) {
      var f = document.createElement("button");
      f.type = "button";
      f.id = "a11y-login-boton";
      f.className = "a11y-login-boton";
      f.hidden = true;
      f.setAttribute("aria-label", t("a11y.open"));
      dom.fill(f, icon());
      f.addEventListener("click", open);
      document.body.appendChild(f);
    }
    // aria-live regions (they exist from the start so readers watch them)
    if (!by("a11y-aviso")) {
      var d = document.createElement("div");
      d.className = "a11y-solo-lector";
      dom.fill(d, [
        dom("div", { id: "a11y-aviso", role: "status", "aria-live": "polite" }),
        dom("div", { id: "a11y-alerta", role: "alert", "aria-live": "assertive" }),
      ]);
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
      // #login appears / disappears: the layers are adjusted (the user is changed by LP.prefs when loading their preferences)
      new MutationObserver(syncLayers).observe(document.body, { childList: true });
      var pr = by("principal");
      if (pr) new MutationObserver(requestLevels).observe(pr, { childList: true, subtree: true });
    }
    document.addEventListener("keydown", onType, true);
    // Screen change: focus goes to the title (for screen reader or keyboard users)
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
    changeUser: changeUser,
    currentUser: currentUser,
    movimientoReducido: reducedMotion,
    tiempoAviso: noticeTime,
    pintar: paint,
    abrir: open,
    anunciar: announce,
    estado: state,
    syncLanguage: syncLanguage,
    syncLayers: syncLayers,
    syncBarAccess: syncBarAccess,
  };
})();
