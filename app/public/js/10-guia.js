/* =====================================================================
   10-guia.js — Primeros pasos, Ayuda Contextual ("?") y Recorridos Guiados (LP.guia)

   A. Tarjeta "Primeros pasos" en Inicio (LP.guia.tarjeta). Calcula el avance en vivo (sin temporizadores).
      Ocultarla guarda { oculta: true } en LP.prefs "guia_inicio"; Configuración → Acerca o Accesibilidad la restauran.
   B. Ayuda contextual flotante "?" (LP.guia.montarAyudaEncabezado / LP.guia.botonPanel):
      - Se muestra junto al título de cada pantalla y en los paneles clave.
      - Al pasar el mouse o enfocar (escritorio) o tocar (iPad/móvil) despliega una tarjeta flotante sin bloquear la pantalla,
        explicando qué hace ese apartado y ofreciendo el botón "Hacer recorrido guiado" cuando aplica.
   C. Invitación discreta opt-in para usuarios nuevos (LP.guia.alMostrar) + Recorrido Spotlight interactivo (LP.guia.tour):
      - En la primera visita a una pantalla con recorrido ofrece una invitación discreta para iniciar el recorrido solo si
        el usuario lo desea (sin secuestrar la pantalla).
      - Las vistas ya atendidas se guardan como { inicio: true, pos: true, ... } bajo LP.prefs "guia_vista".

   Nada se guarda en localStorage: LP.prefs guarda por persona (Supabase con sesión; sessionStorage de la pestaña sin sesión).
   Toda la interfaz se construye exclusivamente con llamadas nativas al DOM/SVG (regla 9: cero cadenas HTML).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.guia = (function () {
  "use strict";
  var HOME_KEY = "guia_inicio"; // el servidor solo acepta [A-Za-z0-9_-] en claves de preferencia
  var VIEW_KEY = "guia_vista";
  var SVG_NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------
     A. Lista de primeros pasos (lógica pura, probada en pruebas/prueba_guia.js)
     ------------------------------------------------------------------ */
  /** Dato real = no es material de prueba ("demo") ni el cliente genérico de mostrador ("especial"). */
  function real(x) {
    return !!x && !x.demo && !x.especial;
  }
  function anyReal(list) {
    return (list || []).some(real);
  }

  /**
   * Los pasos que aplican, en orden, cada uno { id, ruta, hecho }.
   * ctx = { productos, clientes, ventas (arrays), impresora (bool), equipo (bool),
   *         aplica: { producto, cliente, venta, impresora, equipo },
   *         yo: usuarioId, invitado: true for someone who joined a company someone else set up (not its owner) }
   * Someone invited did not set the company up: a setup step that is already done (a customer, a product, the printer, the team)
   * is not theirs, so it is left out instead of showing as done, and "make a sale" counts only their own sales (tester, Dec 10:
   * a sales rep who had just accepted the invite saw "Add a customer" ticked).
   */
  function steps(ctx) {
    var ap = ctx.aplica || {};
    var invited = !!ctx.invitado;
    var all = [
      { id: "producto", ruta: "catalogo/nuevo", hecho: anyReal(ctx.productos) },
      { id: "cliente", ruta: "clientes/nuevo", hecho: anyReal(ctx.clientes) },
      {
        id: "venta",
        ruta: "pos",
        hecho: (ctx.ventas || []).some(function (v) {
          return real(v) && v.tipo === "venta" && v.estado !== "anulada" && (!invited || v.creadaPor === ctx.yo);
        }),
      },
      { id: "impresora", ruta: "config/impresora", hecho: !!ctx.impresora },
      { id: "equipo", ruta: "config/equipo", hecho: !!ctx.equipo },
    ];
    return all.filter(function (p) {
      return !!ap[p.id] && !(invited && p.hecho && p.id !== "venta");
    });
  }
  function summary(list) {
    var done = list.filter(function (p) {
      return p.hecho;
    }).length;
    return { hechos: done, total: list.length };
  }
  /** Se muestra mientras haya al menos un paso abierto y la persona no la haya ocultado. */
  function showCard(list, hidden) {
    var r = summary(list);
    return !hidden && r.total > 0 && r.hechos < r.total;
  }

  /* ------------------------------------------------------------------
     Utilidades DOM / SVG puras
     ------------------------------------------------------------------ */
  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function helpIconSvg(size) {
    var s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("class", "ic");
    s.setAttribute("width", String(size || 18));
    s.setAttribute("height", String(size || 18));
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    var c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", "12");
    c.setAttribute("cy", "12");
    c.setAttribute("r", "9");
    var p1 = document.createElementNS(SVG_NS, "path");
    p1.setAttribute("d", "M9.4 9.5a2.7 2.7 0 0 1 5.1 1c0 1.8-2.5 2.2-2.5 3.6");
    var p2 = document.createElementNS(SVG_NS, "path");
    p2.setAttribute("d", "M12 17.3v.2");
    s.append(c, p1, p2);
    return s;
  }
  function readPref(key) {
    return LP.prefs && LP.prefs.leer ? LP.prefs.leer(key) : null;
  }
  function save(key, value) {
    if (!LP.prefs || !LP.prefs.guardar) return;
    var p = LP.prefs.guardar(key, value);
    if (p && p.catch) p.catch(function () {});
  }
  function pers(key) {
    return !LP.pers || LP.pers.modulo(key);
  }
  function withoutMotion() {
    return !!(LP.a11y && LP.a11y.movimientoReducido && LP.a11y.movimientoReducido());
  }

  /** Contexto desde el almacén vivo, módulos activos y permisos actuales. */
  function context() {
    var D = LP.datos,
      P = LP.permisos,
      cfg = D.config();
    var printing = LP.impresionSistema ? LP.impresionSistema.preferencias(cfg).guardado : false;
    var teamDone = !!(LP.login && LP.login.hayEquipo) || (Array.isArray(cfg.vendedores) && cfg.vendedores.length > 1);
    var s = P.actual ? P.actual() : null;
    return {
      yo: s ? s.usuarioId || "" : "",
      invitado: !!(s && s.rol && s.rol !== "dueno"),
      productos: D.productos(),
      clientes: D.clientes(),
      ventas: D.ventas(),
      impresora: printing,
      equipo: teamDone,
      aplica: {
        producto: P.puede("ver:catalogo") && P.puede("catalogo:editar"),
        cliente: P.puede("ver:clientes") && P.puede("clientes:editar"),
        venta: P.puede("ver:pos") && P.puede("venta:crear"),
        impresora: pers("impresion") && P.puede("ver:config") && P.puede("config:impresora"),
        equipo: !!(LP.login && LP.login.activo) && P.puede("ver:config") && P.puede("config:equipo"),
      },
    };
  }
  function currentSteps() {
    return steps(context());
  }

  var TEXTS = {
    producto: ["guia.p.producto", "guia.h.producto", "guia.b.producto"],
    cliente: ["guia.p.cliente", "guia.h.cliente", "guia.b.cliente"],
    venta: ["guia.p.venta", "guia.h.venta", "guia.b.venta"],
    impresora: ["guia.p.impresora", "guia.h.impresora", "guia.b.impresora"],
    equipo: ["guia.p.equipo", "guia.h.equipo", "guia.b.equipo"],
  };

  /** Tarjeta para Inicio, o null cuando no debe mostrarse. */
  function card() {
    if (window.LP_SIN_GUIA) return null;
    var list = currentSteps();
    var hidden = (readPref(HOME_KEY) || {}).oculta === true;
    if (!showCard(list, hidden)) return null;
    var r = summary(list);
    var titleId = "guia-inicio-titulo";

    var sec = el("section", "tarjeta guia-inicio");
    sec.id = "guia-inicio";
    sec.setAttribute("aria-labelledby", titleId);

    var header = el("div", "guia-inicio-cab");
    var texts = el("div", "guia-inicio-textos");
    var h = el("h3", "", LP.t("guia.inicio.titulo"));
    h.id = titleId;
    var prog = el("p", "sub guia-inicio-progreso", LP.t("guia.inicio.progreso", { hechos: r.hechos, total: r.total }));
    prog.id = "guia-inicio-progreso";
    texts.append(h, prog);
    var hide = el("button", "btn-texto guia-inicio-ocultar", LP.t("guia.inicio.ocultar"));
    hide.type = "button";
    hide.id = "guia-ocultar";
    hide.addEventListener("click", function () {
      save(HOME_KEY, { oculta: true });
      LP.ui.refrescar();
    });
    header.append(texts, hide);

    var bar = el("div", "guia-inicio-barra");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(r.total));
    bar.setAttribute("aria-valuenow", String(r.hechos));
    bar.setAttribute("aria-labelledby", "guia-inicio-progreso");
    var filler = el("span", "guia-inicio-relleno");
    filler.style.width = Math.round((r.hechos * 100) / r.total) + "%";
    bar.append(filler);

    var ul = el("ul", "guia-pasos");
    list.forEach(function (p) {
      var tx = TEXTS[p.id];
      var li = el("li", "guia-paso" + (p.hecho ? " hecho" : ""));
      li.setAttribute("data-paso", p.id);
      var brand = el("span", "guia-marca");
      brand.setAttribute("aria-hidden", "true");
      brand.textContent = p.hecho ? "✓" : "";
      var body = el("div", "guia-paso-texto");
      var t = el("span", "guia-paso-titulo", LP.t(tx[0]));
      body.append(t, el("span", "sub guia-paso-ayuda", LP.t(tx[1])));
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
      li.append(brand, body, b);
      ul.append(li);
    });

    sec.append(header, bar, ul);
    return sec;
  }

  /** Configuración → Acerca / Accesibilidad: vuelve a mostrar la lista de inicio y las invitaciones. */
  function showHomeAgain() {
    save(HOME_KEY, { oculta: false });
  }
  function restartGuides() {
    save(HOME_KEY, { oculta: false });
    save(VIEW_KEY, {});
  }
  function configBlock() {
    var box = el("div", "guia-config mt");
    var text = el("div", "guia-config-texto");
    text.append(el("b", "", LP.t("guia.config.titulo")), el("span", "sub", LP.t("guia.config.sub")));
    var b = el("button", "btn", LP.t("guia.config.mostrar"));
    b.type = "button";
    b.id = "guia-mostrar";
    b.addEventListener("click", function () {
      restartGuides();
      LP.ui.toast(LP.t("guia.config.ok"), { tipo: "ok" });
    });
    box.append(text, b);
    return box;
  }

  /* ------------------------------------------------------------------
     B. Ayuda Contextual Flotante ("?") para secciones y paneles clave
     ------------------------------------------------------------------ */
  var HELP_SECTIONS = {
    inicio: true,
    pos: true,
    ventas: true,
    clientes: true,
    catalogo: true,
    inventario: true,
    entregas: true,
    pagos: true,
    bases: true,
    reportes: true,
    panel: true,
    config: true,
    plan: true,
    cuenta: true,
  };

  var activePop = null; // { el, ancla, fijado, timerAbrir, timerCerrar, alFuera, alTecla, alMedir }

  function cancelPopTimers(p) {
    if (!p) return;
    if (p.timerAbrir) clearTimeout(p.timerAbrir);
    if (p.timerCerrar) clearTimeout(p.timerCerrar);
    p.timerAbrir = 0;
    p.timerCerrar = 0;
  }

  function closePopover(restoreFocus) {
    var p = activePop;
    if (!p) return;
    activePop = null;
    cancelPopTimers(p);
    document.removeEventListener("pointerdown", p.alFuera, true);
    document.removeEventListener("keydown", p.alTecla, true);
    window.removeEventListener("resize", p.alMedir);
    window.removeEventListener("scroll", p.alMedir, true);
    if (p.ancla) p.ancla.setAttribute("aria-expanded", "false");
    if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
    if (restoreFocus && p.ancla && p.ancla.isConnected && p.ancla.focus) {
      try {
        p.ancla.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  function placePopover(p) {
    if (!p || !p.ancla || !p.ancla.isConnected || !p.el || !p.el.isConnected) {
      closePopover(false);
      return;
    }
    var r = p.ancla.getBoundingClientRect();
    var vw = window.innerWidth,
      vh = window.innerHeight;
    var margin = 12;
    var width = p.el.offsetWidth || Math.min(320, vw - margin * 2);
    var height = p.el.offsetHeight || 150;
    var top = r.bottom + 8;
    if (top + height > vh - margin) top = r.top - height - 8;
    if (top < margin) top = Math.max(margin, vh - height - margin);
    var left = r.left - 12;
    if (left + width > vw - margin) left = vw - width - margin;
    if (left < margin) left = margin;
    p.el.style.top = Math.round(top) + "px";
    p.el.style.left = Math.round(left) + "px";
    // it grows out of its "?": the origin is the trigger's centre, on the edge that faces it (top edge when it opens below,
    // bottom edge when there was no room and it opened above), also after the left edge was pushed in from the screen's side
    var originX = Math.min(width, Math.max(0, r.left + r.width / 2 - left));
    var originY =
      top >= r.bottom ? 0 : top + height <= r.top ? height : Math.min(height, Math.max(0, r.top + r.height / 2 - top));
    p.el.style.transformOrigin = Math.round(originX) + "px " + Math.round(originY) + "px";
  }

  function openPopover(anchor, opts, pinned) {
    if (activePop && activePop.ancla === anchor) {
      cancelPopTimers(activePop);
      if (pinned) activePop.fijado = true;
      placePopover(activePop);
      return activePop;
    }
    closePopover(false);

    var box = el("div", "ayuda-popover" + (withoutMotion() ? " sin-movimiento" : ""));
    box.id = "guia-popover";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "false");

    var header = el("div", "ayuda-pop-cab");
    var title = el("strong", "ayuda-pop-titulo", opts.titulo);
    title.id = "guia-popover-titulo";
    box.setAttribute("aria-labelledby", title.id);
    var btnX = el("button", "ayuda-pop-cerrar", "×");
    btnX.type = "button";
    btnX.setAttribute("aria-label", LP.t("toast.cerrar"));
    btnX.addEventListener("click", function (ev) {
      ev.stopPropagation();
      closePopover(true);
    });
    header.append(title, btnX);

    var desc = el("p", "ayuda-pop-texto", opts.texto);
    box.append(header, desc);

    if (opts.tip) {
      var tip = el("p", "ayuda-pop-tip", opts.tip);
      box.append(tip);
    }

    var tourRoute = opts.tourNombre;
    if (tourRoute && stopsOf(tourRoute).length > 0 && !LP.ui.ruta().args.length) {
      var footer = el("div", "ayuda-pop-pie");
      var btnTour = el("button", "btn btn-primario btn-chico", LP.t("guia.tour.iniciar"));
      btnTour.type = "button";
      btnTour.id = "guia-iniciar-tour";
      btnTour.addEventListener("click", function (ev) {
        ev.stopPropagation();
        closePopover(false);
        removeInvitation();
        tour(tourRoute);
      });
      footer.append(btnTour);
      box.append(footer);
    }

    document.body.append(box);
    anchor.setAttribute("aria-expanded", "true");

    var p = {
      el: box,
      ancla: anchor,
      fijado: !!pinned,
      timerAbrir: 0,
      timerCerrar: 0,
    };
    p.alMedir = function () {
      if (activePop === p) placePopover(p);
    };
    p.alFuera = function (ev) {
      if (activePop !== p) return;
      if (box.contains(ev.target) || anchor.contains(ev.target)) return;
      closePopover(false);
    };
    p.alTecla = function (ev) {
      if (activePop !== p) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        closePopover(true);
      }
    };

    box.addEventListener("pointerenter", function () {
      cancelPopTimers(p);
    });
    box.addEventListener("pointerleave", function (ev) {
      if (ev.pointerType === "touch" || p.fijado) return;
      p.timerCerrar = setTimeout(function () {
        if (activePop === p && !p.fijado) closePopover(false);
      }, 180);
    });

    activePop = p;
    placePopover(p);
    document.addEventListener("pointerdown", p.alFuera, true);
    document.addEventListener("keydown", p.alTecla, true);
    window.addEventListener("resize", p.alMedir);
    window.addEventListener("scroll", p.alMedir, true);
    return p;
  }

  /** Crea un botón "?" circular que despliega ayuda flotante al pasar el mouse o tocar. */
  function createContextualButton(opts) {
    var b = el("button", "btn-ayuda " + (opts.clase || "btn-ayuda-panel"), "?");
    b.type = "button";
    if (opts.id) b.id = opts.id;
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-label", LP.t("ayuda.abrir", { campo: opts.titulo }));
    if (opts.clave) b.setAttribute("data-ayuda-panel", opts.clave);

    var hoverTimer = 0;
    function requestData() {
      return typeof opts.obtener === "function" ? opts.obtener() : opts;
    }

    b.addEventListener("pointerenter", function (ev) {
      if (ev.pointerType === "touch") return;
      if (activePop && activePop.ancla === b) {
        cancelPopTimers(activePop);
        return;
      }
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () {
        if (!b.isConnected || active) return;
        openPopover(b, requestData(), false);
      }, 120);
    });
    b.addEventListener("pointerleave", function (ev) {
      clearTimeout(hoverTimer);
      if (ev.pointerType === "touch") return;
      if (activePop && activePop.ancla === b && !activePop.fijado) {
        var ref = activePop;
        ref.timerCerrar = setTimeout(function () {
          if (activePop === ref && !ref.fijado) closePopover(false);
        }, 180);
      }
    });
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      clearTimeout(hoverTimer);
      if (activePop && activePop.ancla === b && activePop.fijado) {
        closePopover(false);
        return;
      }
      openPopover(b, requestData(), true);
    });
    return b;
  }

  /** Monta el "?" contextual junto al título del encabezado (#enc-ayuda-slot). */
  function mountHeaderHelp() {
    closePopover(false);
    var slot = document.getElementById("enc-ayuda-slot");
    if (!slot) {
      var titleEl = document.getElementById("titulo");
      if (!titleEl || !titleEl.parentNode) return;
      slot = el("span", "enc-ayuda-slot");
      slot.id = "enc-ayuda-slot";
      titleEl.insertAdjacentElement("afterend", slot);
    }
    slot.textContent = "";
    var name = document.body.getAttribute("data-pantalla");
    if (!name || !HELP_SECTIONS[name]) return;
    var currentTitle =
      (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || "";
    var b = createContextualButton({
      id: "guia-ayuda-seccion",
      clase: "btn-ayuda-seccion",
      clave: "sec." + name,
      titulo: currentTitle || name,
      obtener: function () {
        var tCurrent =
          (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || currentTitle;
        return {
          titulo: tCurrent,
          texto: LP.t("ayuda.sec." + name + ".x"),
          tip: LP.t("ayuda.sec." + name + ".tip"),
          tourNombre: TOURS[name] ? name : null,
        };
      },
    });
    slot.append(b);
  }

  /** Botón "?" flotante para paneles clave dentro de cualquier pantalla (Dashboard, POS, Entregas, etc.). */
  function panelButton(key, title) {
    return createContextualButton({
      clase: "btn-ayuda-panel",
      clave: key,
      titulo: title,
      obtener: function () {
        return {
          titulo: title,
          texto: LP.t("ayuda.panel." + key + ".x"),
          tip: LP.t("ayuda.panel." + key + ".tip"),
        };
      },
    });
  }

  /* ------------------------------------------------------------------
     C. Recorrido guiado Spotlight + Invitación opt-in para usuarios nuevos
     ------------------------------------------------------------------ */
  var TOURS = {
    inicio: [
      { sel: [".dash-periodo"], k: "guia.ini.1" },
      { sel: ["#dash-kpis"], k: "guia.ini.2" },
      { sel: [".dash-grid-analitica"], k: "guia.ini.3" },
      { sel: ["#dash-flota", "#dash-agenda", "#dash-ultimas"], k: "guia.ini.4" },
    ],
    pos: [
      { sel: ["#pos-q"], k: "guia.pos.1" },
      { sel: ["#li-cats"], k: "guia.pos.2" },
      { sel: [".pos-carrito"], k: "guia.pos.3" },
      { sel: ["#pos-cobrar"], k: "guia.pos.4" },
    ],
    ventas: [
      { sel: ["#v-q", "#contenido input[type='search']"], k: "guia.ventas.1" },
      { sel: ["#v-tabla", "#li-res"], k: "guia.ventas.2" },
      { sel: ["#acciones-encabezado a[href='#/pos/nueva']"], k: "guia.ventas.3" },
    ],
    clientes: [
      { sel: ["#c-q", "#li-q", "#contenido input[type='search']"], k: "guia.clientes.1" },
      { sel: ["#li-res", "#contenido .lista-filas"], k: "guia.clientes.2" },
      { sel: ["#acciones-encabezado a[href='#/clientes/nuevo']"], k: "guia.clientes.3" },
    ],
    catalogo: [
      { sel: ["#acciones-encabezado a[href='#/catalogo/nuevo']"], k: "guia.catalogo.1" },
      { sel: ["#k-q"], k: "guia.catalogo.2" },
      { sel: ["#li-res"], k: "guia.catalogo.3" },
      { sel: ["a.chip[href='#/config/importar-productos']"], k: "guia.catalogo.4" },
    ],
    inventario: [
      { sel: ["#contenido .pestanas", "#contenido .segmentado"], k: "guia.inv.1" },
      { sel: ["#inv-q", "#li-q", "#contenido input[type='search']"], k: "guia.inv.2" },
      { sel: ["#acciones-encabezado .btn-primario", "#acciones-encabezado button"], k: "guia.inv.3" },
    ],
    entregas: [
      { sel: ["#en-fecha"], k: "guia.entregas.1" },
      { sel: [".columnas-camiones .parada", ".columnas-camiones"], k: "guia.entregas.2" },
      { sel: [".parada [data-a='entregado']", ".parada [data-a='estado']"], k: "guia.entregas.3", grupo: true },
    ],
    pagos: [
      { sel: ["#acciones-encabezado .btn-primario", "#acciones-encabezado button"], k: "guia.pagos.1" },
      { sel: ["#contenido .pestanas", "#contenido .segmentado"], k: "guia.pagos.2" },
      { sel: ["#li-res", "#contenido .tarjeta"], k: "guia.pagos.3" },
    ],
    reportes: [
      { sel: ["#contenido .segmentado", "#contenido .pestanas"], k: "guia.rep.1" },
      { sel: ["#contenido [data-csv]", "#contenido .tarjeta"], k: "guia.rep.2" },
    ],
    config: [
      { sel: [".cfg-nav", "#cfg-nav", ".cfg-layout aside"], k: "guia.cfg.1" },
      { sel: [".cfg-panel", "#cfg-panel", "#contenido .tarjeta"], k: "guia.cfg.2" },
    ],
  };

  var active = null; // { nombre, paradas, i, capa, foco, tarjeta, previo, alTecla, alMedir }

  function visible(e) {
    if (!e || !e.isConnected) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function search(stop) {
    for (var i = 0; i < stop.sel.length; i++) {
      var e = document.querySelector(stop.sel[i]);
      if (visible(e)) return stop.grupo && e.parentElement ? e.parentElement : e;
    }
    return null;
  }
  /** Paradas de la pantalla que tienen un elemento visible en este momento. */
  function stopsOf(name) {
    var out = [];
    (TOURS[name] || []).forEach(function (p) {
      var e = search(p);
      if (e) out.push({ el: e, k: p.k, parada: p });
    });
    return out;
  }
  function hasTour(name) {
    var n = name || (typeof document !== "undefined" && document.body.getAttribute("data-pantalla"));
    return !!(n && TOURS[n] && stopsOf(n).length > 0);
  }

  function markView(name) {
    var v = Object.assign({}, readPref(VIEW_KEY) || {});
    v[name] = true;
    save(VIEW_KEY, v);
  }

  function removeInvitation() {
    var inv = typeof document !== "undefined" ? document.getElementById("guia-invitacion") : null;
    if (inv && inv.parentNode) inv.parentNode.removeChild(inv);
  }

  /** Banner compacto opt-in en la primera visita a una pantalla con recorrido. */
  function showInvitation(name) {
    removeInvitation();
    var cont = document.getElementById("contenido");
    if (!cont || !stopsOf(name).length) return;
    var sectionTitle =
      (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || "";

    var box = el("aside", "guia-invitacion");
    box.id = "guia-invitacion";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", LP.t("guia.inv.aria"));

    var left = el("div", "guia-inv-izq");
    var ic = el("span", "guia-inv-ic");
    ic.append(helpIconSvg(18));
    var tx = el("p", "guia-inv-texto", LP.t("guia.inv.texto", { seccion: sectionTitle }));
    left.append(ic, tx);

    var acc = el("div", "guia-inv-acciones");
    var btnYes = el("button", "btn btn-primario btn-chico", LP.t("guia.tour.iniciar"));
    btnYes.type = "button";
    btnYes.setAttribute("data-guia-inv", "iniciar");
    btnYes.addEventListener("click", function () {
      removeInvitation();
      tour(name);
    });
    var btnNo = el("button", "btn btn-chico", LP.t("guia.inv.despues"));
    btnNo.type = "button";
    btnNo.setAttribute("data-guia-inv", "omitir");
    btnNo.addEventListener("click", function () {
      removeInvitation();
      markView(name);
    });
    acc.append(btnYes, btnNo);

    box.append(left, acc);
    var guideStart = document.getElementById("guia-inicio");
    if (guideStart && guideStart.parentNode === cont) cont.insertBefore(box, guideStart.nextSibling);
    else cont.insertBefore(box, cont.firstChild);
  }

  function close(mark) {
    var a = active;
    if (!a) return;
    active = null;
    document.removeEventListener("keydown", a.alTecla, true);
    window.removeEventListener("resize", a.alMedir);
    window.removeEventListener("scroll", a.alMedir, true);
    if (a.capa.parentNode) a.capa.parentNode.removeChild(a.capa);
    if (mark) markView(a.nombre);
    if (a.previo && a.previo.isConnected && a.previo.focus) {
      try {
        a.previo.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  /** Coloca el foco sobre el elemento y la tarjeta debajo (arriba si no cabe; abajo en teléfonos). */
  function place(a) {
    var p = a.paradas[a.i];
    var r = p.el.getBoundingClientRect();
    var margin = 6;
    var f = a.foco.style;
    f.top = r.top - margin + "px";
    f.left = r.left - margin + "px";
    f.width = r.width + margin * 2 + "px";
    f.height = r.height + margin * 2 + "px";

    var t = a.tarjeta;
    var vw = window.innerWidth,
      vh = window.innerHeight;
    var narrow = vw < 600;
    t.classList.toggle("guia-tarjeta-abajo", narrow);
    if (narrow) {
      t.style.top = "";
      t.style.left = "";
      return;
    }
    var width = t.offsetWidth || 320,
      height = t.offsetHeight || 180;
    var below = r.bottom + margin + 12;
    var top = below + height <= vh - 12 ? below : r.top - margin - 12 - height;
    if (top < 12) top = Math.max(12, vh - height - 12);
    var left = Math.min(Math.max(12, r.left), vw - width - 12);
    t.style.top = top + "px";
    t.style.left = left + "px";
  }

  function paintStop(a, enter) {
    var p = a.paradas[a.i];
    p.el.scrollIntoView({ block: "center" });
    var n = a.paradas.length,
      last = a.i === n - 1;
    var t = a.tarjeta;
    t.textContent = "";
    var cont = el("p", "guia-contador", LP.t("guia.tour.contador", { n: a.i + 1, total: n }));
    var h = el("h2", "guia-titulo", LP.t(p.k + ".t"));
    h.id = "guia-titulo";
    var tx = el("p", "guia-texto", LP.t(p.k + ".x"));
    var footer = el("div", "guia-pie");
    var skip = el("button", "btn-texto guia-saltar", LP.t("guia.tour.saltar"));
    skip.type = "button";
    skip.setAttribute("data-guia", "saltar");
    var buttons = el("div", "guia-botones");
    if (a.i > 0) {
      var back = el("button", "btn", LP.t("guia.tour.atras"));
      back.type = "button";
      back.setAttribute("data-guia", "atras");
      buttons.append(back);
    }
    var sig = el("button", "btn btn-primario", LP.t(last ? "guia.tour.listo" : "guia.tour.siguiente"));
    sig.type = "button";
    sig.setAttribute("data-guia", "siguiente");
    buttons.append(sig);
    footer.append(skip, buttons);
    t.append(cont, h, tx, footer);
    t.setAttribute("aria-labelledby", "guia-titulo");
    place(a);
    if (enter && !withoutMotion()) {
      t.classList.remove("guia-entra");
      void t.offsetWidth;
      t.classList.add("guia-entra");
    }
    sig.focus({ preventScroll: true });
  }

  function move(a, d) {
    var i = a.i + d;
    if (i < 0) return;
    if (i >= a.paradas.length) {
      close(true);
      return;
    }
    a.i = i;
    paintStop(a, true);
  }

  /** Inicia el recorrido interactivo de una pantalla (manual o desde invitación). Devuelve true si arrancó. */
  function tour(name, since) {
    closePopover(false);
    removeInvitation();
    close(false);
    var target = name || (typeof document !== "undefined" && document.body.getAttribute("data-pantalla"));
    var stops = stopsOf(target);
    if (!stops.length) return false;

    var layer = el("div", "guia-capa" + (withoutMotion() ? " sin-movimiento" : ""));
    layer.id = "guia-capa";
    var focus = el("div", "guia-foco");
    focus.setAttribute("aria-hidden", "true");
    var cardEl = el("div", "guia-tarjeta");
    cardEl.setAttribute("role", "dialog");
    cardEl.setAttribute("aria-modal", "true");
    cardEl.tabIndex = -1;
    layer.append(focus, cardEl);
    document.body.append(layer);

    var a = {
      nombre: target,
      paradas: stops,
      i: Math.min(since || 0, stops.length - 1),
      capa: layer,
      foco: focus,
      tarjeta: cardEl,
      previo: document.activeElement,
    };
    a.alMedir = function () {
      if (active === a) place(a);
    };
    a.alTecla = function (ev) {
      if (active !== a) return;
      if (document.body.classList.contains("con-modal")) return;
      var k = ev.key;
      if (k === "Escape") close(true);
      else if (k === "ArrowRight" || (k === "Enter" && !(ev.target.closest && ev.target.closest("[data-guia]"))))
        move(a, 1);
      else if (k === "ArrowLeft") move(a, -1);
      else if (k === "Tab") {
        var foc = Array.prototype.slice.call(cardEl.querySelectorAll("button"));
        var pos = foc.indexOf(document.activeElement);
        var next = ev.shiftKey ? (pos <= 0 ? foc.length - 1 : pos - 1) : pos === foc.length - 1 ? 0 : pos + 1;
        foc[next].focus();
        ev.preventDefault();
        return;
      } else return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    cardEl.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-guia]") : null;
      if (!b) return;
      var what = b.getAttribute("data-guia");
      if (what === "saltar") close(true);
      else move(a, what === "atras" ? -1 : 1);
    });
    active = a;
    document.addEventListener("keydown", a.alTecla, true);
    window.addEventListener("resize", a.alMedir);
    window.addEventListener("scroll", a.alMedir, true);
    paintStop(a, true);
    return true;
  }

  /** Gancho del enrutador (LP.ui mostrar, tras dibujar la pantalla): ofrece invitación discreta la primera vez. */
  function onShow(name) {
    var inProgress = active && active.nombre === name ? active.i : -1;
    closePopover(false);
    removeInvitation();
    close(false);
    if (window.LP_SIN_GUIA || !TOURS[name]) return;
    if (document.body.classList.contains("con-modal")) return;
    if (inProgress >= 0) {
      tour(name, inProgress);
      return;
    }
    if ((readPref(VIEW_KEY) || {})[name]) return;
    if (LP.ui.ruta().args.length) return;
    showInvitation(name);
  }

  return {
    pasos: steps,
    resumen: summary,
    mostrarTarjeta: showCard,
    tarjeta: card,
    bloqueConfig: configBlock,
    reiniciarGuias: restartGuides,
    montarAyudaEncabezado: mountHeaderHelp,
    botonPanel: panelButton,
    cerrarPopover: function () {
      closePopover(false);
    },
    tieneTour: hasTour,
    tour: tour,
    alMostrar: onShow,
    cerrar: function () {
      close(false);
    },
  };
})();
