#!/usr/bin/env python3
"""
pruebas/e2e_accesibilidad.py — Accesibilidad de Routero (Playwright + Chrome + axe-core).
Uso: python3 pruebas/e2e_accesibilidad.py [index|dist]        (informe sin fallar: A11Y_INFORME=1 python3 ...)

Qué comprueba
  1. axe-core (pruebas/vendor/axe.min.js, copia de npm: no necesita internet) en login, inicio, punto de venta, catálogo,
     un diálogo, la pantalla de accesibilidad y Configuración, en modo normal y en contraste alto: 0 violaciones serias o críticas.
  2. Con texto al 150 % no hay desplazamiento horizontal en 390 px (teléfono) ni en 1024 px (iPad), en todas las pantallas.
  3. "Reducir movimiento" (interruptor o preferencia del dispositivo) quita la animación del splash y las transiciones.
  4. Botones grandes: todo control visible mide al menos 48 × 48 px.
  5. Estados con símbolo (✓ ▲ ✖) y colores para daltonismo.
  6. Diálogos: el foco queda dentro, Tab da la vuelta, Escape cierra y el foco vuelve a donde estaba.
  7. Enlace "saltar al contenido", <html lang> al día, regiones aria-live, ajustes que se recuerdan y no parpadean al arrancar.
Supabase siempre es el simulado de e2e_login.py: nunca se toca uno real.
"""
import os, sys, json, re, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
import e2e_login
import e2e_eliminar_cuenta as e2e_cuenta
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
AXE = os.path.join(RAIZ, "pruebas", "vendor", "axe.min.js")
INFORME = bool(os.environ.get("A11Y_INFORME"))
ETIQUETAS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]
GRAVES = ("serious", "critical")
RUTAS = ["inicio", "pos", "ventas", "clientes", "clientes/nuevo", "catalogo", "inventario", "entregas", "pagos", "config"]
INIT = "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true; window.LP_SIN_LEGAL = true;"
# guarda los ajustes SOLO si el dispositivo todavía no tiene (así una recarga conserva lo que la persona cambió)
def ini_ajustes(a):
    return "if (!localStorage.getItem('routero:a11y')) localStorage.setItem('routero:a11y', %s);" % json.dumps(json.dumps(a)) if a else ""


def axe_correr(pg):
    pg.evaluate(open(AXE, encoding="utf-8").read())
    return pg.evaluate("""async (tags) => {
      const r = await axe.run(document, { preload: false, runOnly: { type: 'tag', values: tags } });
      return r.violations.map(v => ({ id: v.id, impacto: v.impact, nodos: v.nodes.length,
        ejemplos: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (((n.any[0] || n.all[0] || n.none[0]) || {}).message || '').slice(0, 110)) }));
    }""", ETIQUETAS)


def segundos(css):
    """'0.3s, 1e-06s' → el mayor, en segundos (para comparar duraciones de transición/animación)."""
    return max(float(p.strip()[:-2]) / 1000 if p.strip().endswith("ms") else float(p.strip().rstrip("s")) for p in css.split(","))


RESUMEN = {}     # (pantalla, modo) -> (graves, otras) para el informe final


def auditar(pg, pantalla, modo):
    v = axe_correr(pg)
    graves = [x for x in v if x["impacto"] in GRAVES]
    otras = [x for x in v if x["impacto"] not in GRAVES]
    RESUMEN[(pantalla, modo)] = (sum(x["nodos"] for x in graves), len(graves), sum(x["nodos"] for x in otras), len(otras))
    for x in v:
        if INFORME or x["impacto"] in GRAVES:
            print("      %s %s (%d) %s" % (x["impacto"], x["id"], x["nodos"], x["ejemplos"][:2]))
    if graves and not INFORME:
        raise AssertionError("axe: %d regla(s) serias/críticas en %s [%s]: %s" % (len(graves), pantalla, modo, ", ".join(x["id"] for x in graves)))


def correr(nombre, url, nav):
    n = [0]
    errores = []

    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)

    def pagina(vista=(1194, 834), ajustes=None, init=INIT, **k):
        ctx = nav.new_context(viewport={"width": vista[0], "height": vista[1]}, **k)
        ctx.add_init_script(SEMILLA_REAL + init + ini_ajustes(ajustes))
        rutas_fotos(ctx)
        pg = ctx.new_page()
        pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: errores.append(str(e)))
        return ctx, pg

    def abrir_app(vista=(1194, 834), ajustes=None, **k):
        ctx, pg = pagina(vista, ajustes, **k)
        pg.goto(url); pg.wait_for_selector("body.listo")
        return ctx, pg

    def ir(pg, ruta):
        pg.evaluate("r => { location.hash = '#/' + r }", ruta)
        pg.wait_for_timeout(350)

    def con_ticket(pg):
        ir(pg, "pos")
        pg.locator("button.renglon-var").first.click(); pg.wait_for_selector("#sv-agregar")
        pg.click("#sv-agregar"); pg.wait_for_selector(".lineas-ticket .lt-fila:not(.lt-cab)", state="attached", timeout=5000)

    def login_falso(ajustes=None, vista=(1194, 834)):
        M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
        falso = e2e_login.Falso({"dueno@x.com": {"clave": "clave1234", "nombre": "Dora"}}, {"dueno@x.com": [dict(M1, rol="dueno")]})
        ctx, pg = e2e_login.nuevo(nav, falso, ini_ajustes(ajustes))
        pg.set_viewport_size({"width": vista[0], "height": vista[1]})
        pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
        pg.goto(url); pg.wait_for_selector("#lg-correo")
        return ctx, pg

    # ---------------------------------------------------------------- 1) axe, normal y contraste alto
    for modo, ajustes in (("normal", None), ("contraste alto", {"contraste": True})):
        ctx, pg = login_falso(ajustes)
        auditar(pg, "login", modo)
        ctx.close()
        ctx, pg = abrir_app(ajustes=ajustes)
        for ruta, etiqueta in (("inicio", "inicio"), ("pos", "punto de venta"), ("catalogo", "catálogo"), ("config", "configuración")):
            ir(pg, ruta); auditar(pg, etiqueta, modo)
        con_ticket(pg)
        # la columna derecha del POS se desplaza y el botón COBRAR es fijo: se revisa al final del recorrido, cuando no tapa nada
        pg.evaluate("() => { const c = document.querySelector('.pos-derecha'); if (c) c.scrollTop = c.scrollHeight; window.scrollTo(0, document.body.scrollHeight); }")
        pg.wait_for_timeout(250)
        auditar(pg, "punto de venta con un ticket", modo)
        ir(pg, "inicio")
        pg.click("#vendedor-actual"); pg.wait_for_selector(".modal")
        auditar(pg, "diálogo", modo)
        pg.locator(".modal .modal-pie button", has_text=pg.evaluate("() => LP.a11y.t('a11y.title')")).click(); pg.wait_for_selector(".a11y-panel")
        auditar(pg, "accesibilidad (ventana)", modo)
        pg.keyboard.press("Escape"); pg.wait_for_selector(".modal", state="detached")
        ir(pg, "config/accesibilidad"); pg.wait_for_selector("#sec-accesibilidad .a11y-panel")
        auditar(pg, "accesibilidad (configuración)", modo)
        for ruta in ("ventas", "clientes", "clientes/nuevo", "inventario", "entregas", "pagos"):
            ir(pg, ruta); auditar(pg, ruta, modo)
        ctx.close()
        # Configuración → Mi cuenta y el diálogo de eliminar cuenta / empresa (sesión de dueño con Supabase simulado)
        ctx, pg = e2e_login.nuevo(nav, e2e_cuenta.Falso("dueno"), ini_ajustes(ajustes))
        e2e_login.entrar(pg, url, "persona@x.com", "clave1234"); pg.wait_for_selector("body.listo")
        pg.evaluate("() => { location.hash = '#/cuenta' }"); pg.wait_for_selector("#cu-borrar"); pg.wait_for_timeout(300)
        auditar(pg, "mi cuenta", modo)
        pg.click("#cu-borrar"); pg.wait_for_selector("#cu-frase"); pg.wait_for_timeout(300)
        auditar(pg, "diálogo eliminar cuenta", modo)
        pg.keyboard.press("Escape"); pg.wait_for_selector(".modal", state="detached")
        pg.click("#cu-empresa"); pg.wait_for_selector("#cu-frase"); pg.wait_for_timeout(300)
        auditar(pg, "diálogo eliminar empresa", modo)
        ctx.close()
        paso("axe (%s): login, inicio, punto de venta (vacío y con ticket), catálogo, diálogo, accesibilidad, configuración y el resto de pantallas y mi cuenta con sus diálogos de eliminar: sin violaciones serias o críticas" % modo)
    ctx, pg = abrir_app(ajustes={"contraste": True, "estados": True, "negrita": True, "espaciado": True, "fuente": True, "toques": True, "texto": 130})
    for ruta in ("inicio", "pos", "catalogo", "config"):
        ir(pg, ruta); auditar(pg, ruta, "todo encendido")
    ctx.close()
    paso("axe con TODAS las ayudas encendidas (contraste alto + 130 % + estados + botones grandes…): sin violaciones serias")
    ctx, pg = abrir_app(ajustes={"contraste": True})
    pg.evaluate("() => { document.documentElement.setAttribute('data-tema', 'oscuro'); }")
    for ruta in ("inicio", "pos", "config"):
        ir(pg, ruta); auditar(pg, ruta, "contraste alto oscuro")
    ctx.close()
    paso("axe en contraste alto con tema oscuro de la empresa")

    # ---------------------------------------------------------------- 2) texto 150 % sin desplazamiento horizontal
    DESBORDE = """() => {
      const W = document.documentElement.clientWidth, S = document.documentElement.scrollWidth, fuera = [];
      document.querySelectorAll('body *').forEach(e => {
        const r = e.getBoundingClientRect(); if (!r.width || r.right <= W + 1) return;
        for (let a = e; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) || o.display === 'none' || a.hasAttribute('inert') && a.id === 'app' && false) return; }
        if (e.closest('.a11y-saltar, .a11y-solo-lector, #splash')) return;
        fuera.push(e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 40) + ' → ' + Math.round(r.right));
      });
      return { W, S, fuera: fuera.slice(0, 6) };
    }"""
    for etiqueta, vista in (("teléfono 390", (390, 844)), ("iPad 1024", (1024, 768))):
        ctx, pg = abrir_app(vista, {"texto": 150})
        assert pg.evaluate("() => getComputedStyle(document.documentElement).fontSize") == "24px"
        for ruta in RUTAS:
            ir(pg, ruta)
            d = pg.evaluate(DESBORDE)
            assert d["S"] <= d["W"] + 1, "desborde horizontal en %s con 150%% (%s): scrollWidth %d > %d; %s" % (ruta, etiqueta, d["S"], d["W"], d["fuera"])
        con_ticket(pg)
        d = pg.evaluate(DESBORDE); assert d["S"] <= d["W"] + 1, "desborde en el POS con ticket (%s): %s" % (etiqueta, d)
        pg.screenshot(path=os.path.join(CAP, "%s-a11y-150-pos-%s.png" % (nombre, vista[0])))
        # the POS collapses the side menu into the drawer: its own button (wide screens) or the bottom bar's "More" (narrow ones)
        pg.click("#vendedor-actual") if pg.locator("#vendedor-actual").is_visible() else (pg.click("#btn-mas-menu") if pg.locator("#btn-mas-menu").is_visible() else pg.click("#btn-menu-pos"))
        pg.wait_for_timeout(300)
        d = pg.evaluate(DESBORDE); assert d["S"] <= d["W"] + 1, "desborde con diálogo o cajón (%s): %s" % (etiqueta, d)
        pg.keyboard.press("Escape")
        ir(pg, "config/accesibilidad"); d = pg.evaluate(DESBORDE); assert d["S"] <= d["W"] + 1, "desborde en accesibilidad: %s" % d
        pg.screenshot(path=os.path.join(CAP, "%s-a11y-150-config-%s.png" % (nombre, vista[0])))
        ctx.close()
        ctx, pg = login_falso({"texto": 150}, vista)
        d = pg.evaluate(DESBORDE); assert d["S"] <= d["W"] + 1, "desborde en el login (%s): %s" % (etiqueta, d)
        pg.screenshot(path=os.path.join(CAP, "%s-a11y-150-login-%s.png" % (nombre, vista[0])))
        ctx.close()
    paso("Texto al 150 %%: sin desplazamiento horizontal en %d pantallas, el POS con ticket, un diálogo y el login, a 390 px y a 1024 px" % len(RUTAS))
    # los cuatro pasos hacen crecer el texto de verdad (rem)
    ctx, pg = abrir_app((390, 844))
    tam = []
    for v in (100, 115, 130, 150):
        pg.evaluate("v => LP.a11y.poner({ texto: v })", v)
        tam.append(pg.evaluate("() => [getComputedStyle(document.documentElement).fontSize, getComputedStyle(document.querySelector('.contenido')).fontSize, parseFloat(getComputedStyle(document.querySelector('#titulo')).fontSize)]"))
    assert [t[0] for t in tam] == ["16px", "18.4px", "20.8px", "24px"], tam
    assert tam[3][1] == "22.5px" and tam[3][2] > tam[0][2] * 1.4, tam
    ctx.close()
    paso("Los 4 tamaños (100/115/130/150 %) escalan todo el texto con rem: 16, 18.4, 20.8 y 24 px de base")

    # ---------------------------------------------------------------- 3) reducir movimiento
    ANIM = "() => [getComputedStyle(document.querySelector('.sp-logo')).animationName, getComputedStyle(document.querySelector('.sp-c')).animationName, getComputedStyle(document.querySelector('.sp-nombre')).animationName]"
    ctx, pg = pagina(init="window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LEGAL = true;")
    pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    assert all(a != "none" for a in pg.evaluate(ANIM)), "por defecto el splash sí se anima"
    ctx.close()
    ctx, pg = pagina(ajustes={"movimiento": True}, init="window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LEGAL = true;")
    t0 = time.time(); pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    assert pg.evaluate("() => document.documentElement.getAttribute('data-a11y-movimiento')") == "1"
    assert pg.evaluate(ANIM) == ["none", "none", "none"], pg.evaluate(ANIM)
    pg.wait_for_selector("#splash", state="detached", timeout=5000)
    assert time.time() - t0 < 1.4, "con movimiento reducido el splash se va rápido"
    pg.wait_for_selector("body.listo")
    paso("Interruptor 'Reducir movimiento': el splash no se anima (animation: none) y se va en menos de 1.4 s")
    mov = pg.evaluate("""() => { const d = []; for (const s of ['.btn', '.barra', '.nav-item', '.toast']) { const e = document.querySelector(s); if (e) d.push(getComputedStyle(e).transitionDuration); } return d; }""")
    assert all(segundos(x) < 0.01 for x in mov), mov
    pg.evaluate("() => LP.ui.toast('prueba')")
    assert pg.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.toast')).animationDuration) < 0.01")
    ctx.close()
    ctx, pg = pagina(reduced_motion="reduce", init="window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LEGAL = true;")
    pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    assert pg.evaluate(ANIM) == ["none", "none", "none"]
    pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.a11y.movimientoReducido()") is True and pg.evaluate("() => LP.a11y.actual().movimiento") is False
    ctx.close()
    paso("La preferencia del dispositivo (prefers-reduced-motion) también apaga animaciones y transiciones, sin tocar el interruptor")

    # ---------------------------------------------------------------- 4) botones grandes
    MIDE = """() => {
      const mal = [];
      const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
      document.querySelectorAll('#app ' + sel + ', #capa-modales ' + sel + ', .login ' + sel).forEach(e => {
        let o = e;
        if (e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) o = e.closest('label');
        const r = o.getBoundingClientRect(); const cs = getComputedStyle(o);
        if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || o.closest('.oculto, [hidden], .barra-inferior[aria-hidden]')) return;
        if (e.closest('.barra') && r.right <= 0) return;                    // cajón cerrado (fuera de pantalla)
        if (r.left < -100) return;
        if (r.width < 47.5 || r.height < 47.5) mal.push((e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/\\s+/).join('.')) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
      });
      return mal.slice(0, 12);
    }"""
    for etiqueta, vista in (("teléfono", (390, 844)), ("iPad", (1194, 834))):
        ctx, pg = abrir_app(vista, {"toques": True})
        for ruta in ("inicio", "pos", "ventas", "clientes", "clientes/nuevo", "catalogo", "inventario", "entregas", "pagos", "config"):
            ir(pg, ruta)
            mal = pg.evaluate(MIDE)
            assert not mal, "controles menores de 48×48 en %s (%s): %s" % (ruta, etiqueta, mal)
        con_ticket(pg); mal = pg.evaluate(MIDE); assert not mal, "POS con ticket (%s): %s" % (etiqueta, mal)
        ctx.close()
    ctx, pg = abrir_app(ajustes={"toques": True})
    ir(pg, "pos"); pg.locator("button.renglon-var").first.click(); pg.wait_for_selector("#sv-agregar")
    mal = pg.evaluate(MIDE); assert not mal, "selector de cantidad: %s" % mal
    ctx.close()
    ctx, pg = login_falso({"toques": True}); mal = pg.evaluate(MIDE); assert not mal, "login: %s" % mal; ctx.close()
    paso("Botones grandes: todo control visible mide ≥ 48×48 px en 10 pantallas, el POS con ticket, el selector de cantidad y el login (teléfono e iPad)")

    # ---------------------------------------------------------------- 5) estados sin depender del color
    ctx, pg = abrir_app()
    ir(pg, "pagos")
    pg.evaluate("""() => { const c = document.createElement('div'); c.id = 'prueba-estados'; c.className = 'contenido';
      c.innerHTML = ['Pagado ok', 'Parcial aviso', 'Pendiente peligro', 'Nuevo info', 'Otro neutro'].map(s => { const p = s.split(' '); return LP.ui.insignia(p[0], p[1]); }).join('') +
        '<span class="semaforo verde">A</span><span class="semaforo ambar">B</span><span class="semaforo rojo">C</span><div class="aviso-caja peligro"><span>x</span></div>';
      document.getElementById('contenido').appendChild(c); }""")
    SIMB = """() => [...document.querySelectorAll('#prueba-estados .insignia, #prueba-estados .semaforo, #prueba-estados .aviso-caja')].map(e => getComputedStyle(e, '::before').content)"""
    antes = pg.evaluate(SIMB)
    assert all(c in ("none", "normal") or c == '""' for c in antes if "Pagado" not in c), antes
    col_antes = pg.evaluate("() => getComputedStyle(document.querySelector('#prueba-estados .insignia.ok')).color")
    pg.evaluate("() => LP.a11y.poner({ estados: true })")
    desp = pg.evaluate(SIMB)
    assert all(c not in ("none", "normal") for c in desp[:5]), desp
    assert len(set(desp[:3])) == 3, "ok, aviso y peligro llevan símbolos distintos: %s" % desp
    assert desp[5] != desp[6] != desp[7], desp
    col_desp = pg.evaluate("() => getComputedStyle(document.querySelector('#prueba-estados .insignia.ok')).color")
    assert col_antes != col_desp, "los colores cambian a una paleta para daltonismo"
    # un lector de pantalla no lee el símbolo (el texto de la insignia ya dice el estado)
    ctx.close()
    paso("Estados con símbolo distinto por estado (✓ ▲ ✖ ● …) y paleta apta para daltonismo (%s)" % desp[:3])

    # ---------------------------------------------------------------- 6) diálogos: foco, Tab, Escape
    ctx, pg = abrir_app()
    pg.focus("#vendedor-actual"); pg.keyboard.press("Enter"); pg.wait_for_selector(".modal")
    pg.wait_for_timeout(200)
    assert pg.evaluate("() => !!document.activeElement.closest('.modal')"), "el foco entra al diálogo"
    assert pg.evaluate("() => document.getElementById('app').hasAttribute('inert')"), "lo de atrás queda inerte"
    assert pg.evaluate("() => document.querySelector('.modal').getAttribute('aria-labelledby') === document.querySelector('.modal h2').id")
    for _ in range(14):
        pg.keyboard.press("Tab")
        assert pg.evaluate("() => !!document.activeElement.closest('.modal')"), "Tab no se escapa del diálogo"
    for _ in range(14):
        pg.keyboard.press("Shift+Tab")
        assert pg.evaluate("() => !!document.activeElement.closest('.modal')"), "Shift+Tab no se escapa del diálogo"
    pg.keyboard.press("Escape"); pg.wait_for_selector(".modal", state="detached")
    pg.wait_for_function("() => document.activeElement.id === 'vendedor-actual'", timeout=3000)   # el foco vuelve a donde estaba
    assert not pg.evaluate("() => document.getElementById('app').hasAttribute('inert')")
    # dos diálogos apilados
    pg.evaluate("() => { LP.ui.modal({ titulo: 'Uno', html: '<input id=\"u1\" aria-label=\"u1\">', botones: [{ texto: 'Cerrar uno' }] }); }")
    pg.wait_for_timeout(120)
    pg.evaluate("() => { LP.ui.modal({ titulo: 'Dos', html: '<input id=\"d1\" aria-label=\"d1\">', botones: [{ texto: 'Cerrar dos' }] }); }")
    pg.wait_for_timeout(120)
    assert pg.evaluate("() => document.querySelectorAll('.modal-capa')[0].hasAttribute('inert')"), "el diálogo de abajo queda inerte"
    for _ in range(8):
        pg.keyboard.press("Tab")
        assert pg.evaluate("() => document.activeElement.closest('.modal h2, .modal') && document.activeElement.closest('.modal-capa') === document.querySelectorAll('.modal-capa')[1]")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(120)
    assert pg.evaluate("() => document.querySelectorAll('.modal-capa').length") == 1 and not pg.evaluate("() => document.querySelector('.modal-capa').hasAttribute('inert')")
    pg.keyboard.press("Escape"); pg.wait_for_selector(".modal", state="detached")
    ctx.close()
    paso("Diálogos: el foco entra, Tab y Shift+Tab dan la vuelta, lo de atrás es inerte, Escape cierra y el foco regresa; también con dos apilados")

    # ---------------------------------------------------------------- 7) saltar al contenido, lang, aria-live, landmarks
    ctx, pg = abrir_app()
    hash0 = pg.evaluate("() => location.hash")
    pg.keyboard.press("Tab")
    assert pg.evaluate("() => document.activeElement.id") == "a11y-saltar", "el primer Tab llega al enlace de salto"
    caja = pg.locator("#a11y-saltar").bounding_box(); assert caja and caja["y"] >= 0 and caja["height"] >= 40, caja
    pg.keyboard.press("Enter")
    assert pg.evaluate("() => document.activeElement.id") == "contenido" and pg.evaluate("() => location.hash") == hash0
    paso("Enlace 'saltar al contenido': primer Tab, visible, lleva el foco al contenido sin cambiar la ruta")
    assert pg.evaluate("() => document.querySelectorAll('main').length") == 1 and pg.evaluate("() => document.querySelectorAll('nav[aria-label]').length") >= 2
    ir(pg, "ventas")
    assert pg.evaluate("() => document.activeElement.id") == "titulo", "al cambiar de pantalla el foco va al título"
    assert pg.evaluate("() => { const t = document.getElementById('toasts'); return t.getAttribute('aria-live') }") == "polite"
    pg.evaluate("() => { LP.ui.toast('Hecho', {}); LP.ui.toast('Fallo', { tipo: 'peligro' }); }")
    assert pg.evaluate("() => [...document.querySelectorAll('#toasts .toast')].map(t => t.getAttribute('role'))") == ["status", "alert"]
    assert pg.evaluate("() => !!document.querySelector('#a11y-aviso[aria-live=polite]') && !!document.querySelector('#a11y-alerta[aria-live=assertive]')")
    pg.evaluate("() => LP.a11y.anunciar('Sin conexión')"); pg.wait_for_timeout(200)
    assert pg.evaluate("() => document.getElementById('a11y-aviso').textContent") == "Sin conexión"
    pg.evaluate("() => { LP.i18n = { idioma: () => 'en' }; LP.a11y.sincronizarIdioma(); }")
    assert pg.evaluate("() => document.documentElement.lang") == "en"
    pg.evaluate("() => { LP.i18n = { idioma: () => 'es' }; document.dispatchEvent(new Event('lp:idioma')); }")
    assert pg.evaluate("() => document.documentElement.lang") == "es"
    ctx.close()
    paso("Foco al título al cambiar de pantalla, avisos aria-live (status/alert), regiones del lector y <html lang> que sigue al idioma")
    ctx, pg = login_falso()
    assert pg.is_visible("#a11y-login-boton") and pg.evaluate("() => document.getElementById('app').hasAttribute('inert')")
    assert pg.evaluate("() => [...document.querySelectorAll('main, [role=main]')].filter(e => !e.closest('[inert]')).length") == 1, "una sola región main fuera de lo inerte"
    pg.click("#a11y-login-boton"); pg.wait_for_selector(".a11y-panel")
    pg.check("input[type=checkbox][data-k=contraste]"); pg.locator(".a11y-paso", has_text="130").click()
    assert pg.evaluate("() => document.documentElement.getAttribute('data-a11y-contraste') + document.documentElement.getAttribute('data-a11y-texto')") == "1130"
    pg.keyboard.press("Escape"); pg.wait_for_selector(".modal", state="detached")
    pg.wait_for_function("() => document.activeElement.id === 'a11y-login-boton'", timeout=3000)
    pg.reload(); pg.wait_for_selector("#lg-correo")
    assert pg.evaluate("() => document.documentElement.getAttribute('data-a11y-contraste')") == "1"
    ctx.close()
    paso("Pantalla de inicio de sesión: botón de accesibilidad, ajustes que se aplican al instante y se recuerdan al recargar")

    # ---------------------------------------------------------------- 8) ajustes: Configuración, persistencia, marca, sin parpadeo
    ctx, pg = abrir_app()
    ir(pg, "config")
    assert pg.locator('.cfg-nav a[href="#/config/accesibilidad"]').count() == 1
    pg.click('.cfg-nav a[href="#/config/accesibilidad"]'); pg.wait_for_selector("#sec-accesibilidad .a11y-panel")
    assert pg.locator("#cfg-panel-host section[id^='sec-']").count() == 1
    sec = pg.locator("#sec-accesibilidad")
    for r in ("100", "115", "130", "150"):
        assert sec.locator('input[type=radio][value="%s"]' % r).count() == 1
    for k in ("contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados"):
        sec.locator("input[data-k=%s]" % k).check()
        assert pg.evaluate("k => document.documentElement.getAttribute('data-a11y-' + k)", k) == "1", k
    sec.locator(".a11y-paso", has_text="115").click()
    g = pg.evaluate("() => JSON.parse(localStorage.getItem('routero:a11y'))")
    assert g["texto"] == 115 and all(g[k] for k in ("contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados")), g
    assert pg.evaluate("() => getComputedStyle(document.body).fontFamily").startswith('"Atkinson Hyperlegible", Verdana') or "Verdana" in pg.evaluate("() => getComputedStyle(document.body).fontFamily")
    pg.reload(); pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.a11y.actual().texto") == 115 and pg.evaluate("() => LP.a11y.actual().contraste") is True
    # contraste alto pisa los colores de la marca de la empresa
    pg.evaluate("() => LP.marca.vistaPrevia({ colorPrincipal: '#7A1020', colorAcento: '#C2410C' })")
    assert pg.evaluate("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(0, 0, 0)", "contraste alto reemplaza el color de la barra de la marca"
    pg.evaluate("() => LP.a11y.poner({ contraste: false })")
    assert pg.evaluate("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(122, 16, 32)", "sin contraste alto vuelve la marca"
    pg.evaluate("() => LP.a11y.poner({ contraste: true })")
    sec = pg.locator("#sec-accesibilidad")
    sec.locator("[data-a11y-reiniciar]").click()
    assert pg.evaluate("() => localStorage.getItem('routero:a11y')") and pg.evaluate("() => LP.a11y.actual()") == pg.evaluate("() => LP.a11y.fabrica()")
    assert pg.evaluate("() => document.documentElement.getAttributeNames().filter(a => a.startsWith('data-a11y')).length") == 0
    ctx.close()
    paso("Configuración → Accesibilidad: las 4 tallas y los 7 interruptores aplican, se guardan en routero:a11y, sobreviven a recargar, pisan la marca y se pueden restablecer")
    # sin parpadeo: antes de que corra cualquier otro script el <html> ya lleva los atributos
    ctx, pg = pagina(ajustes={"texto": 130, "contraste": True})
    pg.goto(url, wait_until="commit")
    pg.wait_for_function("() => document.readyState !== 'loading' || document.body")
    primero = pg.evaluate("() => document.documentElement.getAttribute('data-a11y-contraste') + '/' + document.documentElement.getAttribute('data-a11y-texto')")
    assert primero == "1/130", primero
    pg.wait_for_load_state("domcontentloaded")
    assert pg.evaluate("""() => { const s = [...document.head.querySelectorAll('script')]; const i = s.findIndex(x => /18-accesibilidad/.test(x.src) || /LP\\.a11y\\s*=/.test(x.textContent)); return i >= 0 && i <= 1; }"""), "el script de accesibilidad va en el <head>, antes de todo lo demás"
    ctx.close()
    paso("Los ajustes se aplican desde el <head>, antes de pintar (sin parpadeo)")

    # ---------------------------------------------------------------- 9) sin errores de consola
    ctx, pg = abrir_app((390, 844), {"texto": 150, "toques": True, "estados": True, "contraste": True})
    for r in RUTAS: ir(pg, r)
    ctx.close()
    if errores: raise AssertionError("errores de consola: %r" % errores[:5])
    paso("Sin errores ni avisos en la consola")


def informe():
    print("\n  Resumen axe (serias+críticas: nodos/reglas · otras: nodos/reglas)")
    for (p, m), v in sorted(RESUMEN.items()):
        print("   %-34s %-18s graves %3d/%d  otras %3d/%d" % (p, m, v[0], v[1], v[2], v[3]))


def main():
    cuales = [a for a in sys.argv[1:] if a in ("index", "dist")] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== accesibilidad: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
            if INFORME: informe()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
