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
  var CLAVE_INICIO = "guia_inicio"; // el servidor solo acepta [A-Za-z0-9_-] en claves de preferencia
  var CLAVE_VISTA = "guia_vista";
  var SVG_NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------
     A. Lista de primeros pasos (lógica pura, probada en pruebas/prueba_guia.js)
     ------------------------------------------------------------------ */
  /** Dato real = no es material de prueba ("demo") ni el cliente genérico de mostrador ("especial"). */
  function real(x) {
    return !!x && !x.demo && !x.especial;
  }
  function algunoReal(lista) {
    return (lista || []).some(real);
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
  function pasos(ctx) {
    var ap = ctx.aplica || {};
    var invitado = !!ctx.invitado;
    var todos = [
      { id: "producto", ruta: "catalogo/nuevo", hecho: algunoReal(ctx.productos) },
      { id: "cliente", ruta: "clientes/nuevo", hecho: algunoReal(ctx.clientes) },
      {
        id: "venta",
        ruta: "pos",
        hecho: (ctx.ventas || []).some(function (v) {
          return real(v) && v.tipo === "venta" && v.estado !== "anulada" && (!invitado || v.creadaPor === ctx.yo);
        }),
      },
      { id: "impresora", ruta: "config/impresora", hecho: !!ctx.impresora },
      { id: "equipo", ruta: "config/equipo", hecho: !!ctx.equipo },
    ];
    return todos.filter(function (p) {
      return !!ap[p.id] && !(invitado && p.hecho && p.id !== "venta");
    });
  }
  function resumen(lista) {
    var hechos = lista.filter(function (p) {
      return p.hecho;
    }).length;
    return { hechos: hechos, total: lista.length };
  }
  /** Se muestra mientras haya al menos un paso abierto y la persona no la haya ocultado. */
  function mostrarTarjeta(lista, oculta) {
    var r = resumen(lista);
    return !oculta && r.total > 0 && r.hechos < r.total;
  }

  /* ------------------------------------------------------------------
     Utilidades DOM / SVG puras
     ------------------------------------------------------------------ */
  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function iconoAyudaSvg(tam) {
    var s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("class", "ic");
    s.setAttribute("width", String(tam || 18));
    s.setAttribute("height", String(tam || 18));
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
  function leerPref(clave) {
    return LP.prefs && LP.prefs.leer ? LP.prefs.leer(clave) : null;
  }
  function guardar(clave, valor) {
    if (!LP.prefs || !LP.prefs.guardar) return;
    var p = LP.prefs.guardar(clave, valor);
    if (p && p.catch) p.catch(function () {});
  }
  function pers(clave) {
    return !LP.pers || LP.pers.modulo(clave);
  }
  function sinMovimiento() {
    return !!(LP.a11y && LP.a11y.movimientoReducido && LP.a11y.movimientoReducido());
  }

  /** Contexto desde el almacén vivo, módulos activos y permisos actuales. */
  function contexto() {
    var D = LP.datos,
      P = LP.permisos,
      cfg = D.config();
    var impresion = LP.impresionSistema ? LP.impresionSistema.preferencias(cfg).guardado : false;
    var equipoHecho =
      !!(LP.login && LP.login.hayEquipo) || (Array.isArray(cfg.vendedores) && cfg.vendedores.length > 1);
    var s = P.actual ? P.actual() : null;
    return {
      yo: s ? s.usuarioId || "" : "",
      invitado: !!(s && s.rol && s.rol !== "dueno"),
      productos: D.productos(),
      clientes: D.clientes(),
      ventas: D.ventas(),
      impresora: impresion,
      equipo: equipoHecho,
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

  /** Tarjeta para Inicio, o null cuando no debe mostrarse. */
  function tarjeta() {
    if (window.LP_SIN_GUIA) return null;
    var lista = pasosActuales();
    var oculta = (leerPref(CLAVE_INICIO) || {}).oculta === true;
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

  /** Configuración → Acerca / Accesibilidad: vuelve a mostrar la lista de inicio y las invitaciones. */
  function volverAMostrarInicio() {
    guardar(CLAVE_INICIO, { oculta: false });
  }
  function reiniciarGuias() {
    guardar(CLAVE_INICIO, { oculta: false });
    guardar(CLAVE_VISTA, {});
  }
  function bloqueConfig() {
    var caja = el("div", "guia-config mt");
    var texto = el("div", "guia-config-texto");
    texto.append(el("b", "", LP.t("guia.config.titulo")), el("span", "sub", LP.t("guia.config.sub")));
    var b = el("button", "btn", LP.t("guia.config.mostrar"));
    b.type = "button";
    b.id = "guia-mostrar";
    b.addEventListener("click", function () {
      reiniciarGuias();
      LP.ui.toast(LP.t("guia.config.ok"), { tipo: "ok" });
    });
    caja.append(texto, b);
    return caja;
  }

  /* ------------------------------------------------------------------
     B. Ayuda Contextual Flotante ("?") para secciones y paneles clave
     ------------------------------------------------------------------ */
  var SECCIONES_AYUDA = {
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

  var popActivo = null; // { el, ancla, fijado, timerAbrir, timerCerrar, alFuera, alTecla, alMedir }

  function cancelarTimersPop(p) {
    if (!p) return;
    if (p.timerAbrir) clearTimeout(p.timerAbrir);
    if (p.timerCerrar) clearTimeout(p.timerCerrar);
    p.timerAbrir = 0;
    p.timerCerrar = 0;
  }

  function cerrarPopover(devolverFoco) {
    var p = popActivo;
    if (!p) return;
    popActivo = null;
    cancelarTimersPop(p);
    document.removeEventListener("pointerdown", p.alFuera, true);
    document.removeEventListener("keydown", p.alTecla, true);
    window.removeEventListener("resize", p.alMedir);
    window.removeEventListener("scroll", p.alMedir, true);
    if (p.ancla) p.ancla.setAttribute("aria-expanded", "false");
    if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
    if (devolverFoco && p.ancla && p.ancla.isConnected && p.ancla.focus) {
      try {
        p.ancla.focus({ preventScroll: true });
      } catch (e) {
        /* nada */
      }
    }
  }

  function colocarPopover(p) {
    if (!p || !p.ancla || !p.ancla.isConnected || !p.el || !p.el.isConnected) {
      cerrarPopover(false);
      return;
    }
    var r = p.ancla.getBoundingClientRect();
    var vw = window.innerWidth,
      vh = window.innerHeight;
    var margen = 12;
    var ancho = p.el.offsetWidth || Math.min(320, vw - margen * 2);
    var alto = p.el.offsetHeight || 150;
    var top = r.bottom + 8;
    if (top + alto > vh - margen) top = r.top - alto - 8;
    if (top < margen) top = Math.max(margen, vh - alto - margen);
    var left = r.left - 12;
    if (left + ancho > vw - margen) left = vw - ancho - margen;
    if (left < margen) left = margen;
    p.el.style.top = Math.round(top) + "px";
    p.el.style.left = Math.round(left) + "px";
    // it grows out of its "?": the origin is the trigger's centre, on the edge that faces it (top edge when it opens below,
    // bottom edge when there was no room and it opened above), also after the left edge was pushed in from the screen's side
    var origenX = Math.min(ancho, Math.max(0, r.left + r.width / 2 - left));
    var origenY =
      top >= r.bottom ? 0 : top + alto <= r.top ? alto : Math.min(alto, Math.max(0, r.top + r.height / 2 - top));
    p.el.style.transformOrigin = Math.round(origenX) + "px " + Math.round(origenY) + "px";
  }

  function abrirPopover(ancla, opts, fijado) {
    if (popActivo && popActivo.ancla === ancla) {
      cancelarTimersPop(popActivo);
      if (fijado) popActivo.fijado = true;
      colocarPopover(popActivo);
      return popActivo;
    }
    cerrarPopover(false);

    var caja = el("div", "ayuda-popover" + (sinMovimiento() ? " sin-movimiento" : ""));
    caja.id = "guia-popover";
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-modal", "false");

    var cab = el("div", "ayuda-pop-cab");
    var tit = el("strong", "ayuda-pop-titulo", opts.titulo);
    tit.id = "guia-popover-titulo";
    caja.setAttribute("aria-labelledby", tit.id);
    var btnX = el("button", "ayuda-pop-cerrar", "×");
    btnX.type = "button";
    btnX.setAttribute("aria-label", LP.t("toast.cerrar"));
    btnX.addEventListener("click", function (ev) {
      ev.stopPropagation();
      cerrarPopover(true);
    });
    cab.append(tit, btnX);

    var desc = el("p", "ayuda-pop-texto", opts.texto);
    caja.append(cab, desc);

    if (opts.tip) {
      var tip = el("p", "ayuda-pop-tip", opts.tip);
      caja.append(tip);
    }

    var rutaTour = opts.tourNombre;
    if (rutaTour && paradasDe(rutaTour).length > 0 && !LP.ui.ruta().args.length) {
      var pie = el("div", "ayuda-pop-pie");
      var btnTour = el("button", "btn btn-primario btn-chico", LP.t("guia.tour.iniciar"));
      btnTour.type = "button";
      btnTour.id = "guia-iniciar-tour";
      btnTour.addEventListener("click", function (ev) {
        ev.stopPropagation();
        cerrarPopover(false);
        quitarInvitacion();
        tour(rutaTour);
      });
      pie.append(btnTour);
      caja.append(pie);
    }

    document.body.append(caja);
    ancla.setAttribute("aria-expanded", "true");

    var p = {
      el: caja,
      ancla: ancla,
      fijado: !!fijado,
      timerAbrir: 0,
      timerCerrar: 0,
    };
    p.alMedir = function () {
      if (popActivo === p) colocarPopover(p);
    };
    p.alFuera = function (ev) {
      if (popActivo !== p) return;
      if (caja.contains(ev.target) || ancla.contains(ev.target)) return;
      cerrarPopover(false);
    };
    p.alTecla = function (ev) {
      if (popActivo !== p) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cerrarPopover(true);
      }
    };

    caja.addEventListener("pointerenter", function () {
      cancelarTimersPop(p);
    });
    caja.addEventListener("pointerleave", function (ev) {
      if (ev.pointerType === "touch" || p.fijado) return;
      p.timerCerrar = setTimeout(function () {
        if (popActivo === p && !p.fijado) cerrarPopover(false);
      }, 180);
    });

    popActivo = p;
    colocarPopover(p);
    document.addEventListener("pointerdown", p.alFuera, true);
    document.addEventListener("keydown", p.alTecla, true);
    window.addEventListener("resize", p.alMedir);
    window.addEventListener("scroll", p.alMedir, true);
    return p;
  }

  /** Crea un botón "?" circular que despliega ayuda flotante al pasar el mouse o tocar. */
  function crearBotonContextual(opts) {
    var b = el("button", "btn-ayuda " + (opts.clase || "btn-ayuda-panel"), "?");
    b.type = "button";
    if (opts.id) b.id = opts.id;
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-label", LP.t("ayuda.abrir", { campo: opts.titulo }));
    if (opts.clave) b.setAttribute("data-ayuda-panel", opts.clave);

    var hoverTimer = 0;
    function pedirDatos() {
      return typeof opts.obtener === "function" ? opts.obtener() : opts;
    }

    b.addEventListener("pointerenter", function (ev) {
      if (ev.pointerType === "touch") return;
      if (popActivo && popActivo.ancla === b) {
        cancelarTimersPop(popActivo);
        return;
      }
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () {
        if (!b.isConnected || activo) return;
        abrirPopover(b, pedirDatos(), false);
      }, 120);
    });
    b.addEventListener("pointerleave", function (ev) {
      clearTimeout(hoverTimer);
      if (ev.pointerType === "touch") return;
      if (popActivo && popActivo.ancla === b && !popActivo.fijado) {
        var ref = popActivo;
        ref.timerCerrar = setTimeout(function () {
          if (popActivo === ref && !ref.fijado) cerrarPopover(false);
        }, 180);
      }
    });
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      clearTimeout(hoverTimer);
      if (popActivo && popActivo.ancla === b && popActivo.fijado) {
        cerrarPopover(false);
        return;
      }
      abrirPopover(b, pedirDatos(), true);
    });
    return b;
  }

  /** Monta el "?" contextual junto al título del encabezado (#enc-ayuda-slot). */
  function montarAyudaEncabezado() {
    cerrarPopover(false);
    var slot = document.getElementById("enc-ayuda-slot");
    if (!slot) {
      var titEl = document.getElementById("titulo");
      if (!titEl || !titEl.parentNode) return;
      slot = el("span", "enc-ayuda-slot");
      slot.id = "enc-ayuda-slot";
      titEl.insertAdjacentElement("afterend", slot);
    }
    slot.textContent = "";
    var nombre = document.body.getAttribute("data-pantalla");
    if (!nombre || !SECCIONES_AYUDA[nombre]) return;
    var tituloActual =
      (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || "";
    var b = crearBotonContextual({
      id: "guia-ayuda-seccion",
      clase: "btn-ayuda-seccion",
      clave: "sec." + nombre,
      titulo: tituloActual || nombre,
      obtener: function () {
        var tActual =
          (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || tituloActual;
        return {
          titulo: tActual,
          texto: LP.t("ayuda.sec." + nombre + ".x"),
          tip: LP.t("ayuda.sec." + nombre + ".tip"),
          tourNombre: TOURS[nombre] ? nombre : null,
        };
      },
    });
    slot.append(b);
  }

  /** Botón "?" flotante para paneles clave dentro de cualquier pantalla (Dashboard, POS, Entregas, etc.). */
  function botonPanel(clave, titulo) {
    return crearBotonContextual({
      clase: "btn-ayuda-panel",
      clave: clave,
      titulo: titulo,
      obtener: function () {
        return {
          titulo: titulo,
          texto: LP.t("ayuda.panel." + clave + ".x"),
          tip: LP.t("ayuda.panel." + clave + ".tip"),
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
  /** Paradas de la pantalla que tienen un elemento visible en este momento. */
  function paradasDe(nombre) {
    var out = [];
    (TOURS[nombre] || []).forEach(function (p) {
      var e = buscar(p);
      if (e) out.push({ el: e, k: p.k, parada: p });
    });
    return out;
  }
  function tieneTour(nombre) {
    var n = nombre || (typeof document !== "undefined" && document.body.getAttribute("data-pantalla"));
    return !!(n && TOURS[n] && paradasDe(n).length > 0);
  }

  function marcarVista(nombre) {
    var v = Object.assign({}, leerPref(CLAVE_VISTA) || {});
    v[nombre] = true;
    guardar(CLAVE_VISTA, v);
  }

  function quitarInvitacion() {
    var inv = typeof document !== "undefined" ? document.getElementById("guia-invitacion") : null;
    if (inv && inv.parentNode) inv.parentNode.removeChild(inv);
  }

  /** Banner compacto opt-in en la primera visita a una pantalla con recorrido. */
  function mostrarInvitacion(nombre) {
    quitarInvitacion();
    var cont = document.getElementById("contenido");
    if (!cont || !paradasDe(nombre).length) return;
    var tituloSeccion =
      (document.getElementById("titulo") && document.getElementById("titulo").textContent.trim()) || "";

    var caja = el("aside", "guia-invitacion");
    caja.id = "guia-invitacion";
    caja.setAttribute("role", "region");
    caja.setAttribute("aria-label", LP.t("guia.inv.aria"));

    var izq = el("div", "guia-inv-izq");
    var ic = el("span", "guia-inv-ic");
    ic.append(iconoAyudaSvg(18));
    var tx = el("p", "guia-inv-texto", LP.t("guia.inv.texto", { seccion: tituloSeccion }));
    izq.append(ic, tx);

    var acc = el("div", "guia-inv-acciones");
    var btnSi = el("button", "btn btn-primario btn-chico", LP.t("guia.tour.iniciar"));
    btnSi.type = "button";
    btnSi.setAttribute("data-guia-inv", "iniciar");
    btnSi.addEventListener("click", function () {
      quitarInvitacion();
      tour(nombre);
    });
    var btnNo = el("button", "btn btn-chico", LP.t("guia.inv.despues"));
    btnNo.type = "button";
    btnNo.setAttribute("data-guia-inv", "omitir");
    btnNo.addEventListener("click", function () {
      quitarInvitacion();
      marcarVista(nombre);
    });
    acc.append(btnSi, btnNo);

    caja.append(izq, acc);
    var guiaIni = document.getElementById("guia-inicio");
    if (guiaIni && guiaIni.parentNode === cont) cont.insertBefore(caja, guiaIni.nextSibling);
    else cont.insertBefore(caja, cont.firstChild);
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
        /* nada */
      }
    }
  }

  /** Coloca el foco sobre el elemento y la tarjeta debajo (arriba si no cabe; abajo en teléfonos). */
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
    if (entrar && !sinMovimiento()) {
      t.classList.remove("guia-entra");
      void t.offsetWidth;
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

  /** Inicia el recorrido interactivo de una pantalla (manual o desde invitación). Devuelve true si arrancó. */
  function tour(nombre, desde) {
    cerrarPopover(false);
    quitarInvitacion();
    cerrar(false);
    var destino = nombre || (typeof document !== "undefined" && document.body.getAttribute("data-pantalla"));
    var paradas = paradasDe(destino);
    if (!paradas.length) return false;

    var capa = el("div", "guia-capa" + (sinMovimiento() ? " sin-movimiento" : ""));
    capa.id = "guia-capa";
    var foco = el("div", "guia-foco");
    foco.setAttribute("aria-hidden", "true");
    var tarjetaEl = el("div", "guia-tarjeta");
    tarjetaEl.setAttribute("role", "dialog");
    tarjetaEl.setAttribute("aria-modal", "true");
    tarjetaEl.tabIndex = -1;
    capa.append(foco, tarjetaEl);
    document.body.append(capa);

    var a = {
      nombre: destino,
      paradas: paradas,
      i: Math.min(desde || 0, paradas.length - 1),
      capa: capa,
      foco: foco,
      tarjeta: tarjetaEl,
      previo: document.activeElement,
    };
    a.alMedir = function () {
      if (activo === a) colocar(a);
    };
    a.alTecla = function (ev) {
      if (activo !== a) return;
      if (document.body.classList.contains("con-modal")) return;
      var k = ev.key;
      if (k === "Escape") cerrar(true);
      else if (k === "ArrowRight" || (k === "Enter" && !(ev.target.closest && ev.target.closest("[data-guia]"))))
        mover(a, 1);
      else if (k === "ArrowLeft") mover(a, -1);
      else if (k === "Tab") {
        var foc = Array.prototype.slice.call(tarjetaEl.querySelectorAll("button"));
        var pos = foc.indexOf(document.activeElement);
        var sigue = ev.shiftKey ? (pos <= 0 ? foc.length - 1 : pos - 1) : pos === foc.length - 1 ? 0 : pos + 1;
        foc[sigue].focus();
        ev.preventDefault();
        return;
      } else return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    tarjetaEl.addEventListener("click", function (ev) {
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

  /** Gancho del enrutador (LP.ui mostrar, tras dibujar la pantalla): ofrece invitación discreta la primera vez. */
  function alMostrar(nombre) {
    var enCurso = activo && activo.nombre === nombre ? activo.i : -1;
    cerrarPopover(false);
    quitarInvitacion();
    cerrar(false);
    if (window.LP_SIN_GUIA || !TOURS[nombre]) return;
    if (document.body.classList.contains("con-modal")) return;
    if (enCurso >= 0) {
      tour(nombre, enCurso);
      return;
    }
    if ((leerPref(CLAVE_VISTA) || {})[nombre]) return;
    if (LP.ui.ruta().args.length) return;
    mostrarInvitacion(nombre);
  }

  return {
    pasos: pasos,
    resumen: resumen,
    mostrarTarjeta: mostrarTarjeta,
    tarjeta: tarjeta,
    bloqueConfig: bloqueConfig,
    reiniciarGuias: reiniciarGuias,
    montarAyudaEncabezado: montarAyudaEncabezado,
    botonPanel: botonPanel,
    cerrarPopover: function () {
      cerrarPopover(false);
    },
    tieneTour: tieneTour,
    tour: tour,
    alMostrar: alMostrar,
    cerrar: function () {
      cerrar(false);
    },
  };
})();
