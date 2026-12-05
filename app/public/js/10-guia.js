/* =====================================================================
   10-guia.js — Getting started (LP.guia)

   A. "Getting started" checklist card on Home (LP.guia.tarjeta). Each step is computed from live data on every render
      (no timers). Dismissing it saves { oculta: true } under LP.prefs "guia_inicio"; Settings → About can bring it back.
   B. Spotlight tour on the first visit to the Point of Sale, Catalog and Deliveries (LP.guia.tour / LP.guia.alMostrar).
      "Seen" tours are an object { pos: true, catalogo: true, entregas: true } under LP.prefs "guia_vista".
      A "Tour" text button in the screen header replays it (LP.guia.botonTour, called by LP.ui.encabezado).

   Nothing is stored on the device: LP.prefs keeps both values per person (Supabase; sessionStorage of the tab without a session).
   All UI is built with DOM calls. Tests that must not meet the card or the tour set window.LP_SIN_GUIA before the scripts run.

   Pure (unit-tested in pruebas/prueba_guia.js): LP.guia.pasos(ctx), LP.guia.resumen(pasos), LP.guia.mostrarTarjeta(pasos, oculta).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.guia = (function () {
  "use strict";
  var CLAVE_INICIO = "guia_inicio"; // the server accepts only [A-Za-z0-9_-] in a preference key
  var CLAVE_VISTA = "guia_vista";

  /* ------------------------------------------------------------------
     A. Checklist (pure part)
     ------------------------------------------------------------------ */
  /** Real data = not sample ("demo") data and not the built-in walk-in customer ("especial"). */
  function real(x) {
    return !!x && !x.demo && !x.especial;
  }
  function algunoReal(lista) {
    return (lista || []).some(real);
  }

  /**
   * The steps that apply, in order, each { id, ruta, hecho }.
   * ctx = { productos, clientes, ventas (arrays), impresora (bool: this person saved a printing preference),
   *         aplica: { producto, cliente, venta, impresora, equipo } (bool each: module on and permission granted) }
   */
  function pasos(ctx) {
    var ap = ctx.aplica || {};
    var todos = [
      { id: "producto", ruta: "catalogo/nuevo", hecho: algunoReal(ctx.productos) },
      { id: "cliente", ruta: "clientes/nuevo", hecho: algunoReal(ctx.clientes) },
      {
        id: "venta",
        ruta: "pos",
        hecho: (ctx.ventas || []).some(function (v) {
          return real(v) && v.tipo === "venta" && v.estado !== "anulada";
        }),
      },
      { id: "impresora", ruta: "config/impresora", hecho: !!ctx.impresora },
      { id: "equipo", ruta: "config/equipo", hecho: !!ctx.equipo },
    ];
    return todos.filter(function (p) {
      return !!ap[p.id];
    });
  }
  function resumen(lista) {
    var hechos = lista.filter(function (p) {
      return p.hecho;
    }).length;
    return { hechos: hechos, total: lista.length };
  }
  /** The card shows while at least one step is open, there is at least one step, and the person has not hidden it. */
  function mostrarTarjeta(lista, oculta) {
    var r = resumen(lista);
    return !oculta && r.total > 0 && r.hechos < r.total;
  }

  /* ------------------------------------------------------------------
     A. Checklist (live data and DOM)
     ------------------------------------------------------------------ */
  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function guardar(clave, valor) {
    var p = LP.prefs.guardar(clave, valor);
    if (p && p.catch) p.catch(function () {});
  }
  function pers(clave) {
    return !LP.pers || LP.pers.modulo(clave);
  }
  /** Context from the live store, the company's modules and this person's permissions. */
  function contexto() {
    var D = LP.datos,
      P = LP.permisos;
    var impresion = LP.impresionSistema ? LP.impresionSistema.preferencias(D.config()).guardado : false;
    return {
      productos: D.productos(),
      clientes: D.clientes(),
      ventas: D.ventas(),
      impresora: impresion,
      aplica: {
        producto: P.puede("ver:catalogo") && P.puede("catalogo:editar"),
        cliente: P.puede("ver:clientes") && P.puede("clientes:editar"),
        venta: P.puede("ver:pos") && P.puede("venta:crear"),
        impresora: pers("impresion") && P.puede("ver:config") && P.puede("config:impresora"),
        equipo: !!(LP.login && LP.login.activo) && P.puede("ver:config") && P.puede("config:equipo"),
      },
    };
  }
  function pasosActuales() {
    return pasos(contexto());
  }

  var TEXTOS = {
    producto: ["guia.p.producto", "guia.h.producto", "guia.b.producto"],
    cliente: ["guia.p.cliente", "guia.h.cliente", "guia.b.cliente"],
    venta: ["guia.p.venta", "guia.h.venta", "guia.b.venta"],
    impresora: ["guia.p.impresora", "guia.h.impresora", "guia.b.impresora"],
    equipo: ["guia.p.equipo", "guia.h.equipo", "guia.b.equipo"],
  };

  /** The card for Home, or null when it should not show. Computed on every call: nothing is cached. */
  function tarjeta() {
    if (window.LP_SIN_GUIA) return null;
    var lista = pasosActuales();
    var oculta = (LP.prefs.leer(CLAVE_INICIO) || {}).oculta === true;
    if (!mostrarTarjeta(lista, oculta)) return null;
    var r = resumen(lista);
    var idTit = "guia-inicio-titulo";

    var sec = el("section", "tarjeta guia-inicio");
    sec.id = "guia-inicio";
    sec.setAttribute("aria-labelledby", idTit);

    var cab = el("div", "guia-inicio-cab");
    var textos = el("div", "guia-inicio-textos");
    var h = el("h3", "", LP.t("guia.inicio.titulo"));
    h.id = idTit;
    var prog = el("p", "sub guia-inicio-progreso", LP.t("guia.inicio.progreso", { hechos: r.hechos, total: r.total }));
    prog.id = "guia-inicio-progreso";
    textos.append(h, prog);
    var ocultar = el("button", "btn-texto guia-inicio-ocultar", LP.t("guia.inicio.ocultar"));
    ocultar.type = "button";
    ocultar.id = "guia-ocultar";
    ocultar.addEventListener("click", function () {
      guardar(CLAVE_INICIO, { oculta: true });
      LP.ui.refrescar();
    });
    cab.append(textos, ocultar);

    var barra = el("div", "guia-inicio-barra");
    barra.setAttribute("role", "progressbar");
    barra.setAttribute("aria-valuemin", "0");
    barra.setAttribute("aria-valuemax", String(r.total));
    barra.setAttribute("aria-valuenow", String(r.hechos));
    barra.setAttribute("aria-labelledby", "guia-inicio-progreso");
    var relleno = el("span", "guia-inicio-relleno");
    relleno.style.width = Math.round((r.hechos * 100) / r.total) + "%";
    barra.append(relleno);

    var ul = el("ul", "guia-pasos");
    lista.forEach(function (p) {
      var tx = TEXTOS[p.id];
      var li = el("li", "guia-paso" + (p.hecho ? " hecho" : ""));
      li.setAttribute("data-paso", p.id);
      var marca = el("span", "guia-marca");
      marca.setAttribute("aria-hidden", "true");
      marca.textContent = p.hecho ? "✓" : "";
      var cuerpo = el("div", "guia-paso-texto");
      var t = el("span", "guia-paso-titulo", LP.t(tx[0]));
      cuerpo.append(t, el("span", "sub guia-paso-ayuda", LP.t(tx[1])));
      if (p.hecho) {
        var ok = el("span", "a11y-solo-lector", " " + LP.t("guia.inicio.hecho"));
        t.append(ok);
      }
      var b = el("button", "btn btn-chico" + (p.hecho ? "" : " btn-primario"), LP.t(tx[2]));
      b.type = "button";
      b.setAttribute("data-a", "guia-ir");
      b.addEventListener("click", function () {
        LP.ui.ir(p.ruta);
      });
      li.append(marca, cuerpo, b);
      ul.append(li);
    });

    sec.append(cab, barra, ul);
    return sec;
  }

  /** Settings → About: brings the card back. */
  function volverAMostrarInicio() {
    guardar(CLAVE_INICIO, { oculta: false });
  }
  function bloqueConfig() {
    var caja = el("div", "guia-config mt");
    var texto = el("div", "guia-config-texto");
    texto.append(el("b", "", LP.t("guia.config.titulo")), el("span", "sub", LP.t("guia.config.sub")));
    var b = el("button", "btn", LP.t("guia.config.mostrar"));
    b.type = "button";
    b.id = "guia-mostrar";
    b.addEventListener("click", function () {
      volverAMostrarInicio();
      LP.ui.toast(LP.t("guia.config.ok"), { tipo: "ok" });
    });
    caja.append(texto, b);
    return caja;
  }

  /* ------------------------------------------------------------------
     B. Spotlight tour
     ------------------------------------------------------------------ */
  /* Stops per screen. sel = CSS selectors tried in order (first one that is on screen wins); grupo = highlight the parent of the
     element (a button row). A stop whose element is not on screen (module off, empty list, other mobile view) is skipped. */
  var TOURS = {
    pos: [
      { sel: ["#pos-q"], k: "guia.pos.1" },
      { sel: ["#li-cats"], k: "guia.pos.2" },
      { sel: [".pos-carrito"], k: "guia.pos.3" },
      { sel: ["#pos-cobrar"], k: "guia.pos.4" },
    ],
    catalogo: [
      { sel: ["#acciones-encabezado a[href='#/catalogo/nuevo']"], k: "guia.catalogo.1" },
      { sel: ["#k-q"], k: "guia.catalogo.2" },
      { sel: ["#li-res"], k: "guia.catalogo.3" },
      { sel: ["a.chip[href='#/config/importar-productos']"], k: "guia.catalogo.4" },
    ],
    entregas: [
      { sel: ["#en-fecha"], k: "guia.entregas.1" },
      { sel: [".columnas-camiones .parada", ".columnas-camiones"], k: "guia.entregas.2" },
      { sel: [".parada [data-a='entregado']", ".parada [data-a='estado']"], k: "guia.entregas.3", grupo: true },
    ],
  };

  var activo = null; // { nombre, paradas, i, capa, foco, tarjeta, previo, alTecla, alMedir }

  function visible(e) {
    if (!e || !e.isConnected) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function buscar(parada) {
    for (var i = 0; i < parada.sel.length; i++) {
      var e = document.querySelector(parada.sel[i]);
      if (visible(e)) return parada.grupo && e.parentElement ? e.parentElement : e;
    }
    return null;
  }
  /** The stops of a screen that have an element on screen right now: [{ el, k }]. */
  function paradasDe(nombre) {
    var out = [];
    (TOURS[nombre] || []).forEach(function (p) {
      var e = buscar(p);
      if (e) out.push({ el: e, k: p.k, parada: p });
    });
    return out;
  }

  function marcarVista(nombre) {
    var v = Object.assign({}, LP.prefs.leer(CLAVE_VISTA) || {});
    v[nombre] = true;
    guardar(CLAVE_VISTA, v);
  }

  function cerrar(marcar) {
    var a = activo;
    if (!a) return;
    activo = null;
    document.removeEventListener("keydown", a.alTecla, true);
    window.removeEventListener("resize", a.alMedir);
    window.removeEventListener("scroll", a.alMedir, true);
    if (a.capa.parentNode) a.capa.parentNode.removeChild(a.capa);
    if (marcar) marcarVista(a.nombre);
    if (a.previo && a.previo.isConnected && a.previo.focus) {
      try {
        a.previo.focus({ preventScroll: true });
      } catch (e) {
        /* nothing */
      }
    }
  }

  /** Puts the hole over the target and the card below it (above if there is no room; at the bottom of the screen on phones). */
  function colocar(a) {
    var p = a.paradas[a.i];
    var r = p.el.getBoundingClientRect();
    var margen = 6;
    var f = a.foco.style;
    f.top = r.top - margen + "px";
    f.left = r.left - margen + "px";
    f.width = r.width + margen * 2 + "px";
    f.height = r.height + margen * 2 + "px";

    var t = a.tarjeta;
    var vw = window.innerWidth,
      vh = window.innerHeight;
    var estrecha = vw < 600;
    t.classList.toggle("guia-tarjeta-abajo", estrecha);
    if (estrecha) {
      t.style.top = "";
      t.style.left = "";
      return;
    }
    var ancho = t.offsetWidth || 320,
      alto = t.offsetHeight || 180;
    var debajo = r.bottom + margen + 12;
    var top = debajo + alto <= vh - 12 ? debajo : r.top - margen - 12 - alto;
    if (top < 12) top = Math.max(12, vh - alto - 12);
    var left = Math.min(Math.max(12, r.left), vw - ancho - 12);
    t.style.top = top + "px";
    t.style.left = left + "px";
  }

  function pintarParada(a, entrar) {
    var p = a.paradas[a.i];
    p.el.scrollIntoView({ block: "center" });
    var n = a.paradas.length,
      ultima = a.i === n - 1;
    var t = a.tarjeta;
    t.textContent = "";
    var cont = el("p", "guia-contador", LP.t("guia.tour.contador", { n: a.i + 1, total: n }));
    var h = el("h2", "guia-titulo", LP.t(p.k + ".t"));
    h.id = "guia-titulo";
    var tx = el("p", "guia-texto", LP.t(p.k + ".x"));
    var pie = el("div", "guia-pie");
    var saltar = el("button", "btn-texto guia-saltar", LP.t("guia.tour.saltar"));
    saltar.type = "button";
    saltar.setAttribute("data-guia", "saltar");
    var botones = el("div", "guia-botones");
    if (a.i > 0) {
      var atras = el("button", "btn", LP.t("guia.tour.atras"));
      atras.type = "button";
      atras.setAttribute("data-guia", "atras");
      botones.append(atras);
    }
    var sig = el("button", "btn btn-primario", LP.t(ultima ? "guia.tour.listo" : "guia.tour.siguiente"));
    sig.type = "button";
    sig.setAttribute("data-guia", "siguiente");
    botones.append(sig);
    pie.append(saltar, botones);
    t.append(cont, h, tx, pie);
    t.setAttribute("aria-labelledby", "guia-titulo");
    colocar(a);
    if (entrar && !LP.a11y.movimientoReducido()) {
      t.classList.remove("guia-entra");
      void t.offsetWidth; // restart the CSS animation
      t.classList.add("guia-entra");
    }
    sig.focus({ preventScroll: true });
  }

  function mover(a, d) {
    var i = a.i + d;
    if (i < 0) return;
    if (i >= a.paradas.length) {
      cerrar(true);
      return;
    }
    a.i = i;
    pintarParada(a, true);
  }

  /** Starts the tour of a screen now (also the manual replay). `desde` = stop to resume at after the screen was redrawn.
   *  Returns true if it started. */
  function tour(nombre, desde) {
    cerrar(false);
    var paradas = paradasDe(nombre);
    if (!paradas.length) return false;

    var capa = el("div", "guia-capa" + (LP.a11y.movimientoReducido() ? " sin-movimiento" : ""));
    capa.id = "guia-capa";
    var foco = el("div", "guia-foco");
    foco.setAttribute("aria-hidden", "true");
    var tarjeta = el("div", "guia-tarjeta");
    tarjeta.setAttribute("role", "dialog");
    tarjeta.setAttribute("aria-modal", "true");
    tarjeta.tabIndex = -1;
    capa.append(foco, tarjeta);
    document.body.append(capa);

    var a = {
      nombre: nombre,
      paradas: paradas,
      i: Math.min(desde || 0, paradas.length - 1),
      capa: capa,
      foco: foco,
      tarjeta: tarjeta,
      previo: document.activeElement,
    };
    a.alMedir = function () {
      if (activo === a) colocar(a);
    };
    a.alTecla = function (ev) {
      if (activo !== a) return;
      if (document.body.classList.contains("con-modal")) return; // a dialog is on top: its keys are its own
      var k = ev.key;
      if (k === "Escape") cerrar(true);
      else if (k === "ArrowRight" || (k === "Enter" && !(ev.target.closest && ev.target.closest("[data-guia]"))))
        mover(a, 1);
      else if (k === "ArrowLeft") mover(a, -1);
      else if (k === "Tab") {
        // keep the focus inside the card
        var foc = Array.prototype.slice.call(tarjeta.querySelectorAll("button"));
        var pos = foc.indexOf(document.activeElement);
        var sigue = ev.shiftKey ? (pos <= 0 ? foc.length - 1 : pos - 1) : pos === foc.length - 1 ? 0 : pos + 1;
        foc[sigue].focus();
        ev.preventDefault();
        return;
      } else return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    tarjeta.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-guia]") : null;
      if (!b) return;
      var que = b.getAttribute("data-guia");
      if (que === "saltar") cerrar(true);
      else mover(a, que === "atras" ? -1 : 1);
    });
    activo = a;
    document.addEventListener("keydown", a.alTecla, true);
    window.addEventListener("resize", a.alMedir);
    window.addEventListener("scroll", a.alMedir, true);
    pintarParada(a, true);
    return true;
  }

  /** Router hook (LP.ui mostrar, after the screen is drawn): starts the tour of a screen the first time. */
  function alMostrar(nombre) {
    var enCurso = activo && activo.nombre === nombre ? activo.i : -1; // the same screen redrawn (refrescar): keep the stop
    cerrar(false);
    if (window.LP_SIN_GUIA || !TOURS[nombre]) return;
    if (document.body.classList.contains("con-modal")) return; // the first-run wizard (or any dialog) is open
    if (enCurso >= 0) {
      tour(nombre, enCurso);
      return;
    }
    if ((LP.prefs.leer(CLAVE_VISTA) || {})[nombre]) return;
    if (LP.ui.ruta().args.length) return; // sub-routes (an editor, a detail) have no stops
    tour(nombre);
  }

  /** Header "Tour" text button on the three screens (LP.ui.encabezado calls this after it fills the header actions). */
  function botonTour(contenedor) {
    var nombre = document.body.getAttribute("data-pantalla");
    if (!TOURS[nombre] || window.LP_SIN_GUIA || LP.ui.ruta().args.length) return; // only the screen itself has stops
    var b = el("button", "btn-texto guia-boton-tour", LP.t("guia.tour.boton"));
    b.type = "button";
    b.id = "guia-tour";
    b.setAttribute("aria-label", LP.t("guia.tour.aria"));
    b.addEventListener("click", function () {
      tour(nombre);
    });
    contenedor.append(b);
  }

  return {
    pasos: pasos,
    resumen: resumen,
    mostrarTarjeta: mostrarTarjeta,
    tarjeta: tarjeta,
    bloqueConfig: bloqueConfig,
    tour: tour,
    alMostrar: alMostrar,
    botonTour: botonTour,
    cerrar: function () {
      cerrar(false);
    },
  };
})();
