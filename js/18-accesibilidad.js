/* =====================================================================
   18-accesibilidad.js — Accesibilidad por USUARIO / DISPOSITIVO (LP.a11y)
   (La apariencia por EMPRESA —tema claro/oscuro y tipografía— vive en js/05-personalizar.js; esto es distinto:
   cada persona lo ajusta en su dispositivo y no se sube a ninguna parte.)

   Ajustes, guardados en localStorage "routero:a11y":
     { v:1, texto:100|115|130|150, contraste, movimiento, toques, negrita, espaciado, fuente, estados }
   Se aplican como atributos data-a11y-* en <html>; los estilos están en css/accesibilidad.css.
   Este archivo se carga en el <head> (antes de pintar) para que no haya parpadeo.

   Además arregla lo básico para todos: enlace "saltar al contenido", foco dentro de los diálogos
   (inert en lo de atrás, Tab que no se escapa, devolver el foco al cerrar), regiones aria-live,
   foco al título al cambiar de pantalla, niveles de encabezado coherentes y el atributo lang.

   --- Para quien integre el idioma (LP.t / LP.i18n) ---
   Los textos nuevos de este archivo están en TXT = { en:{…}, es:{…} } con claves "a11y.*".
   t(clave) usa LP.t si ya tiene la clave; si no, TXT[idioma]. Si existe LP.i18n.agregar, aquí mismo se
   registran con LP.i18n.agregar("a11y", TXT) para que el módulo de idioma los absorba en sus diccionarios
   (js/i18n/en.js y es.js) y luego se pueda borrar TXT.
   Para mantener <html lang> al día: LP.a11y.sincronizarIdioma() (se llama al arrancar) o
   document.dispatchEvent(new Event("lp:idioma")) cuando cambie el idioma.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.a11y = (function () {
  "use strict";
  var CLAVE = "routero:a11y";
  var PASOS = [100, 115, 130, 150];
  var BOOLEANOS = ["contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados"];
  var hayDoc = typeof document !== "undefined";

  /* ---------------- Textos (inglés primero; español como opción) ---------------- */
  var TXT = {
    en: {
      "a11y.title": "Accessibility",
      "a11y.open": "Accessibility settings",
      "a11y.done": "Done",
      "a11y.skip": "Skip to main content",
      "a11y.nav": "Main sections",
      "a11y.intro": "These settings are saved on this device only. They change how Routero looks and behaves for you, and do not affect other people or your company's settings.",
      "a11y.text": "Text size",
      "a11y.text.help": "Makes all text larger. Buttons and lists grow with it.",
      "a11y.sample": "Sample: Order 1042 · 12 cases · Total $184.50",
      "a11y.contrast": "High contrast",
      "a11y.contrast.help": "Black and white with strong borders. While it is on, it replaces your company's brand colors.",
      "a11y.motion": "Reduce motion",
      "a11y.motion.help": "Turns off animations and transitions, including the start-up animation.",
      "a11y.motion.device": "Your device is already asking apps to reduce motion, so animations are off even if this switch is off.",
      "a11y.touch": "Bigger touch targets",
      "a11y.touch.help": "Every button and field is at least 48 by 48 px. Helpful with gloves or in a moving truck.",
      "a11y.bold": "Bolder text",
      "a11y.bold.help": "Heavier letters are easier to see in bright light.",
      "a11y.spacing": "More space between text",
      "a11y.spacing.help": "Adds space between lines, letters and words, which helps with dyslexia and tired eyes.",
      "a11y.font": "Easy-to-read font",
      "a11y.font.help": "Uses a wide, clear font that is already on your device (nothing is downloaded).",
      "a11y.status": "Status symbols and color-blind colors",
      "a11y.status.help": "Adds a symbol to every status (Paid, Pending, Overdue…) and uses colors that are easier to tell apart.",
      "a11y.reset": "Reset to defaults",
      "a11y.saved": "Saved on this device.",
      "a11y.reset.done": "Accessibility settings were reset.",
      "a11y.actions": "Actions"
    },
    es: {
      "a11y.title": "Accesibilidad",
      "a11y.open": "Ajustes de accesibilidad",
      "a11y.done": "Listo",
      "a11y.skip": "Saltar al contenido principal",
      "a11y.nav": "Secciones principales",
      "a11y.intro": "Estos ajustes se guardan solo en este dispositivo. Cambian cómo se ve y se comporta Routero para usted; no afectan a otras personas ni a la configuración de su empresa.",
      "a11y.text": "Tamaño del texto",
      "a11y.text.help": "Agranda todo el texto. Los botones y las listas crecen con él.",
      "a11y.sample": "Ejemplo: Pedido 1042 · 12 cajas · Total $184.50",
      "a11y.contrast": "Contraste alto",
      "a11y.contrast.help": "Blanco y negro con bordes marcados. Mientras esté encendido reemplaza los colores de marca de su empresa.",
      "a11y.motion": "Reducir movimiento",
      "a11y.motion.help": "Apaga las animaciones y transiciones, incluida la de arranque.",
      "a11y.motion.device": "Su dispositivo ya pide a las apps reducir el movimiento, así que no hay animaciones aunque este interruptor esté apagado.",
      "a11y.touch": "Botones más grandes",
      "a11y.touch.help": "Todo botón y campo mide al menos 48 por 48 px. Sirve con guantes o en un camión en marcha.",
      "a11y.bold": "Texto más grueso",
      "a11y.bold.help": "Las letras más gruesas se ven mejor con mucha luz.",
      "a11y.spacing": "Más espacio entre el texto",
      "a11y.spacing.help": "Agrega espacio entre líneas, letras y palabras; ayuda con la dislexia y la vista cansada.",
      "a11y.font": "Letra fácil de leer",
      "a11y.font.help": "Usa una letra ancha y clara que ya está en su dispositivo (no se descarga nada).",
      "a11y.status": "Símbolos de estado y colores para daltonismo",
      "a11y.status.help": "Agrega un símbolo a cada estado (Pagado, Pendiente, Vencido…) y usa colores más fáciles de distinguir.",
      "a11y.reset": "Restablecer",
      "a11y.saved": "Guardado en este dispositivo.",
      "a11y.reset.done": "Se restablecieron los ajustes de accesibilidad.",
      "a11y.actions": "Acciones"
    }
  };
  /** Texto en el idioma actual: LP.t si ya conoce la clave, si no el diccionario de aquí (inglés por defecto). */
  function t(k) { return (LP.t && LP.t.tiene && LP.t.tiene(k)) ? LP.t(k) : (TXT[(LP.i18n && LP.i18n.idioma && LP.i18n.idioma()) || "en"] || TXT.en)[k] || TXT.en[k] || k; }
  if (LP.i18n && LP.i18n.agregar) LP.i18n.agregar("a11y", TXT);

  /* ---------------- Ajustes: normalizar, leer, guardar, aplicar ---------------- */
  function fabrica() {
    var d = { v: 1, texto: 100 };
    BOOLEANOS.forEach(function (k) { d[k] = false; });
    return d;
  }
  /** Lo guardado (parcial, viejo o dañado) → objeto completo y válido. */
  function normalizar(raw) {
    var d = fabrica();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
    if (PASOS.indexOf(Number(raw.texto)) >= 0) d.texto = Number(raw.texto);
    BOOLEANOS.forEach(function (k) { if (raw[k] === true) d[k] = true; });
    return d;
  }
  function almacen() { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; } }
  function leer() {
    var s = almacen();
    if (!s) return fabrica();
    try { return normalizar(JSON.parse(s.getItem(CLAVE) || "null")); } catch (e) { return fabrica(); }
  }
  function guardar(a) {
    var s = almacen(), n = normalizar(a);
    if (s) { try { s.setItem(CLAVE, JSON.stringify(n)); } catch (e) { /* sin espacio o modo privado: se aplica igual */ } }
    return n;
  }
  /** Pone (o quita) los atributos data-a11y-* en <html>. `raiz` solo se cambia en pruebas. */
  function aplicar(a, raiz) {
    raiz = raiz || (hayDoc ? document.documentElement : null);
    if (!raiz) return;
    a = normalizar(a);
    function poner(nombre, valor) { if (valor) raiz.setAttribute(nombre, valor === true ? "1" : String(valor)); else raiz.removeAttribute(nombre); }
    poner("data-a11y-texto", a.texto !== 100 ? a.texto : "");
    BOOLEANOS.forEach(function (k) { poner("data-a11y-" + k, a[k]); });
  }

  var actual = leer();
  aplicar(actual);                      // antes del primer pintado (este script va en el <head>)

  var oyentes = [];
  function dar() { return normalizar(actual); }
  /** Cambia uno o varios ajustes: { texto: 130, contraste: true }. Guarda, aplica y avisa a los oyentes. */
  function poner(cambios) {
    var n = dar();
    Object.keys(cambios || {}).forEach(function (k) { n[k] = cambios[k]; });
    actual = guardar(n);
    aplicar(actual);
    oyentes.slice().forEach(function (f) { try { f(dar()); } catch (e) { /* un oyente roto no frena a los demás */ } });
    return dar();
  }
  function reiniciar() { return poner(fabrica()); }
  function alCambiar(f) { oyentes.push(f); }
  function dispositivoPideMenosMovimiento() {
    try { return !!(typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
  }
  /** ¿Hay que evitar animaciones? Sí si la persona lo pidió aquí o su dispositivo lo pide. */
  function movimientoReducido() { return !!actual.movimiento || dispositivoPideMenosMovimiento(); }
  /** Los avisos flotantes duran el doble cuando hay alguna ayuda encendida (más tiempo para leerlos). */
  function tiempoAviso(ms) {
    var a = actual;
    return (a.texto > 100 || BOOLEANOS.some(function (k) { return a[k]; })) ? ms * 2 : ms;
  }

  /* ---------------- Lo que sigue necesita la página ---------------- */
  var contador = 0;
  function esc(v) { return LP.util && LP.util.esc ? LP.util.esc(v) : String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function por(id) { return document.getElementById(id); }
  function todos(sel, raiz) { return [].slice.call((raiz || document).querySelectorAll(sel)); }

  var ICONO = '<svg class="ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="4.5" r="1.8"/><path d="M4.5 8.5l7.5 1.2 7.5-1.2M12 9.7V15M12 15l-3 5.5M12 15l3 5.5"/></svg>';

  /* ---------- Panel de ajustes (en Configuración y en una ventana) ---------- */
  var FILAS = [
    ["contraste", "a11y.contrast", "a11y.contrast.help"], ["movimiento", "a11y.motion", "a11y.motion.help"], ["toques", "a11y.touch", "a11y.touch.help"],
    ["negrita", "a11y.bold", "a11y.bold.help"], ["espaciado", "a11y.spacing", "a11y.spacing.help"], ["fuente", "a11y.font", "a11y.font.help"],
    ["estados", "a11y.status", "a11y.status.help"]
  ];
  /** Pinta los controles en `el`. `conTitulo`: false cuando ya va dentro de una ventana con título. */
  function pintar(el, conTitulo) {
    var n = ++contador, p = "a11y" + n + "-", a = dar();
    el.innerHTML =
      (conTitulo === false ? "" : '<div class="tarjeta-cab"><div><h3>' + esc(t("a11y.title")) + "</h3></div></div>") +
      '<div class="a11y-panel"><p class="sub">' + esc(t("a11y.intro")) + "</p>" +
      '<fieldset class="a11y-grupo"><legend>' + esc(t("a11y.text")) + "</legend>" +
      '<div class="a11y-pasos">' + PASOS.map(function (v) {
        return '<label class="chip a11y-paso' + (a.texto === v ? " activo" : "") + '"><input type="radio" class="a11y-radio" name="' + p + 'texto" value="' + v + '"' + (a.texto === v ? " checked" : "") + "><span>" + v + "%</span></label>";
      }).join("") + '</div><p class="ayuda" id="' + p + 'texto-ayuda">' + esc(t("a11y.text.help")) + '</p><p class="a11y-muestra">' + esc(t("a11y.sample")) + "</p></fieldset>" +
      FILAS.map(function (f) {
        var extra = f[0] === "movimiento" && dispositivoPideMenosMovimiento() ? '<p class="ayuda a11y-dispositivo">' + esc(t("a11y.motion.device")) + "</p>" : "";
        return '<div class="a11y-fila"><label class="casilla" for="' + p + f[0] + '"><input type="checkbox" id="' + p + f[0] + '" data-k="' + f[0] + '" aria-describedby="' + p + f[0] + '-ayuda"' + (a[f[0]] ? " checked" : "") + "><span>" + esc(t(f[1])) + "</span></label>" +
          '<p class="ayuda" id="' + p + f[0] + '-ayuda">' + esc(t(f[2])) + "</p>" + extra + "</div>";
      }).join("") +
      '<div class="fila-entre mt"><button type="button" class="btn" data-a11y-reiniciar>' + esc(t("a11y.reset")) + '</button><span class="sub a11y-guardado" role="status" aria-live="polite"></span></div></div>';
    var estado = el.querySelector(".a11y-guardado");
    function refrescarControles(v) {
      todos('input[type="radio"]', el).forEach(function (r) { r.checked = Number(r.value) === v.texto; r.parentNode.classList.toggle("activo", r.checked); });
      todos('input[type="checkbox"]', el).forEach(function (c) { c.checked = !!v[c.getAttribute("data-k")]; });
    }
    el.addEventListener("change", function (ev) {
      var i = ev.target;
      if (!i || !i.getAttribute) return;
      if (i.type === "radio") poner({ texto: Number(i.value) });
      else if (i.type === "checkbox" && i.getAttribute("data-k")) { var c = {}; c[i.getAttribute("data-k")] = i.checked; poner(c); }
      else return;
      estado.textContent = t("a11y.saved");
    });
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-a11y-reiniciar]") : null;
      if (!b) return;
      reiniciar(); refrescarControles(dar()); estado.textContent = t("a11y.reset.done");
    });
    alCambiar(function (v) { if (el.isConnected !== false && document.body.contains(el)) refrescarControles(v); });
    return el;
  }
  /** Ventana con los ajustes (sirve también antes de iniciar sesión). */
  function abrir() {
    if (!LP.ui || !LP.ui.modal) return null;
    var m = LP.ui.modal({ titulo: t("a11y.title"), html: '<div class="a11y-modal"></div>', botones: [{ texto: t("a11y.done"), clase: "btn-primario" }] });
    pintar(m.el.querySelector(".a11y-modal"), false);
    return m;
  }

  /* ---------- Avisos para lectores de pantalla ---------- */
  function anunciar(texto, urgente) {
    var r = por(urgente ? "a11y-alerta" : "a11y-aviso");
    if (!r || !texto) return;
    r.textContent = "";
    setTimeout(function () { r.textContent = texto; }, 60);
  }
  var ultimoEstado = null;
  /** Lo llama LP.ui.pintarChip: avisa solo cuando algo importante cambió (error, sin conexión, estado de sincronización), no en cada guardado. */
  function estado(info) {
    var clave = (info.clase === "peligro" ? "peligro" : "ok") + "|" + (info.enLinea ? 1 : 0) + "|" + (info.sync || "");
    var antes = ultimoEstado;
    ultimoEstado = clave;
    if (antes === null || antes === clave) return;
    anunciar(info.texto, info.clase === "peligro");
  }

  /* ---------- Capas: lo que queda detrás de un diálogo o del inicio de sesión no recibe foco ---------- */
  var abridores = [];
  function modalesAbiertos() { return todos("#capa-modales > .modal-capa"); }
  function sincronizarCapas() {
    var modales = modalesAbiertos(), login = por("login"), inertes = [];
    if (modales.length) inertes = [por("app"), por("cargando"), login, por("a11y-login-boton")].concat(modales.slice(0, -1));
    else if (login) inertes = [por("app"), por("cargando")];
    todos("[data-a11y-inerte]").forEach(function (e) { if (inertes.indexOf(e) < 0) { e.removeAttribute("inert"); e.removeAttribute("data-a11y-inerte"); } });
    inertes.forEach(function (e) { if (e && !e.hasAttribute("data-a11y-inerte")) { e.setAttribute("inert", ""); e.setAttribute("data-a11y-inerte", "1"); } });
    var b = por("a11y-login-boton");
    if (b) b.hidden = !login;
  }
  var FOCALIZABLES = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function visibles(raiz) {
    return todos(FOCALIZABLES, raiz).filter(function (e) { return (e.offsetWidth || e.offsetHeight || e.getClientRects().length) && !e.closest("[inert]"); });
  }
  function alTeclear(ev) {
    if (ev.key !== "Tab") return;
    var modales = modalesAbiertos();
    if (!modales.length) return;
    var caja = modales[modales.length - 1].querySelector(".modal");
    if (!caja) return;
    var f = visibles(caja), a = document.activeElement;
    if (!f.length) { ev.preventDefault(); caja.focus(); return; }
    if (!caja.contains(a)) { ev.preventDefault(); f[0].focus(); return; }
    if (ev.shiftKey && (a === f[0] || a === caja)) { ev.preventDefault(); f[f.length - 1].focus(); }
    else if (!ev.shiftKey && a === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
  }
  function alCambiarModales(cambios) {
    cambios.forEach(function (c) {
      [].forEach.call(c.addedNodes, function (n) {
        if (!n.classList || !n.classList.contains("modal-capa")) return;
        abridores.push({ capa: n, abridor: document.activeElement });
        setTimeout(function () {         // después del data-autofocus de LP.ui.modal (50 ms): si nadie tomó el foco, lo toma el diálogo
          var m = n.querySelector(".modal");
          if (m && n.isConnected && !m.contains(document.activeElement)) { m.setAttribute("tabindex", "-1"); try { m.focus({ preventScroll: true }); } catch (e) { /* nada */ } }
        }, 80);
      });
      [].forEach.call(c.removedNodes, function (n) {
        for (var i = abridores.length - 1; i >= 0; i--) {
          if (abridores[i].capa !== n) continue;
          var o = abridores[i].abridor; abridores.splice(i, 1);
          setTimeout(function () { if (o && o.isConnected && !o.closest("[inert]") && !modalesAbiertos().length && o.focus) { try { o.focus({ preventScroll: true }); } catch (e) { /* nada */ } } }, 0);
        }
      });
    });
    sincronizarCapas();
  }

  /* ---------- Encabezados con niveles seguidos (h1 → h2 → h3) y columnas de tabla sin título ---------- */
  var pendienteNiveles = false;
  function normalizarNiveles() {
    pendienteNiveles = false;
    var raiz = por("principal");
    if (!raiz) return;
    todos("th", raiz).forEach(function (th) {       // columna de botones sin título: un texto solo para lectores
      if (!th.textContent.trim() && !th.querySelector("img,svg")) th.innerHTML = '<span class="a11y-solo-lector">' + esc(t("a11y.actions")) + "</span>";
    });
    var hs = todos("h1,h2,h3,h4,h5,h6", raiz);
    var h1 = por("titulo");
    var otros = hs.filter(function (h) { return h !== h1; });
    if (!otros.length) return;
    var min = Math.min.apply(null, otros.map(function (h) { return +h.tagName.charAt(1); }));
    var baja = min > 2 ? min - 2 : 0;
    otros.forEach(function (h) {
      if (baja) h.setAttribute("aria-level", String(+h.tagName.charAt(1) - baja));
      else h.removeAttribute("aria-level");
    });
  }
  function pedirNiveles() {
    if (pendienteNiveles) return;
    pendienteNiveles = true;
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(normalizarNiveles);
  }

  /* ---------- Idioma del documento ---------- */
  function sincronizarIdioma() {
    var l = LP.i18n && LP.i18n.idioma && LP.i18n.idioma();
    if (l && document.documentElement.getAttribute("lang") !== l) document.documentElement.setAttribute("lang", l);
  }

  /* ---------- Piezas fijas de la página ---------- */
  function montar() {
    var app = por("app");
    // Enlace para saltar el menú
    if (app && !por("a11y-saltar")) {
      var s = document.createElement("a");
      s.id = "a11y-saltar"; s.className = "a11y-saltar"; s.href = "#contenido"; s.textContent = t("a11y.skip");
      s.addEventListener("click", function (ev) {       // sin esto el # cambiaría la ruta de la app
        ev.preventDefault();
        var c = por("contenido");
        if (c) { c.setAttribute("tabindex", "-1"); c.focus(); }
      });
      app.insertBefore(s, app.firstChild);
    }
    // Menú lateral con nombre propio y botón de accesibilidad (para todos los perfiles, tengan o no Configuración)
    var nav = por("nav-lateral");
    if (nav && !nav.getAttribute("aria-label")) nav.setAttribute("aria-label", t("a11y.nav"));
    var barra = por("barra");
    if (barra && !por("a11y-abrir")) {
      var b = document.createElement("button");
      b.type = "button"; b.id = "a11y-abrir"; b.className = "btn-a11y";
      b.innerHTML = ICONO + "<span>" + esc(t("a11y.title")) + "</span>";
      b.addEventListener("click", function () { document.body.classList.remove("cajon-abierto"); abrir(); });
      barra.appendChild(b);
    }
    // Botón flotante en la pantalla de inicio de sesión (sirve antes de entrar)
    if (!por("a11y-login-boton")) {
      var f = document.createElement("button");
      f.type = "button"; f.id = "a11y-login-boton"; f.className = "a11y-login-boton"; f.hidden = true;
      f.setAttribute("aria-label", t("a11y.open"));
      f.innerHTML = ICONO;
      f.addEventListener("click", abrir);
      document.body.appendChild(f);
    }
    // Regiones aria-live (existen desde el principio para que los lectores las vigilen)
    if (!por("a11y-aviso")) {
      var d = document.createElement("div");
      d.className = "a11y-solo-lector";
      d.innerHTML = '<div id="a11y-aviso" role="status" aria-live="polite"></div><div id="a11y-alerta" role="alert" aria-live="assertive"></div>';
      document.body.appendChild(d);
    }
    var capa = por("capa-modales");
    if (capa && typeof MutationObserver !== "undefined") new MutationObserver(alCambiarModales).observe(capa, { childList: true });
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(sincronizarCapas).observe(document.body, { childList: true });      // aparece / desaparece #login
      var pr = por("principal");
      if (pr) new MutationObserver(pedirNiveles).observe(pr, { childList: true, subtree: true });
    }
    document.addEventListener("keydown", alTeclear, true);
    // Cambio de pantalla: el foco va al título (para quien usa lector de pantalla o teclado)
    window.addEventListener("hashchange", function () {
      setTimeout(function () {
        if (modalesAbiertos().length || por("login")) return;
        var h = por("titulo");
        if (h) { h.setAttribute("tabindex", "-1"); try { h.focus({ preventScroll: true }); } catch (e) { /* nada */ } }
      }, 0);
    });
    document.addEventListener("lp:idioma", sincronizarIdioma);
    sincronizarIdioma(); sincronizarCapas(); pedirNiveles();
  }
  if (hayDoc) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar);
    else montar();
  }

  return {
    CLAVE: CLAVE, PASOS: PASOS, TXT: TXT, t: t,
    fabrica: fabrica, normalizar: normalizar, leer: leer, guardar: guardar, aplicar: aplicar,
    actual: dar, poner: poner, reiniciar: reiniciar, alCambiar: alCambiar,
    movimientoReducido: movimientoReducido, tiempoAviso: tiempoAviso,
    pintar: pintar, abrir: abrir, anunciar: anunciar, estado: estado, sincronizarIdioma: sincronizarIdioma, sincronizarCapas: sincronizarCapas
  };
})();
