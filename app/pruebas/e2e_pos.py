#!/usr/bin/env python3
"""
pruebas/e2e_pos.py — Point of sale layout (Playwright + Google Chrome). Sample data only (LP.ejemplo, fixed seed); nothing leaves the machine.
Usage: python3 pruebas/e2e_pos.py [index|dist]
Covers:
 - the side menu is a user toggle, never forced by the POS: it is visible by default on the POS (iPad 1194x834 and 1024x768), "Hide menu" (#btn-ocultar-barra)
   collapses it, and the preference survives route changes and reloads; "Show menu" (#btn-mostrar-barra) brings it back with the content at the same offset
 - the "Show menu" button, with the menu hidden: pinned top left in the header (>= 44x44, inside the viewport), it overlaps neither the title, the sync state, the header
   actions nor the two POS panels; focus moves between the hide and show buttons
 - the narrow-screen drawer (375x812), opened by "More" (#btn-mas-menu) or by the header menu button: aria-expanded toggles, focus moves in, Tab and Shift+Tab stay
   trapped in #barra, the page behind (#principal and the bottom bar) is inert, Escape or a click on the backdrop (#cajon-fondo) closes it and gives the focus back to the opener
 - the accessibility entry point is reachable by keyboard from the POS: Settings > Accessibility from the menu (desktop with the menu visible, desktop with the menu
   hidden through the "Show menu" button, narrow screens through the drawer); a profile without Settings gets the #a11y-abrir button in the menu (hidden otherwise)
 - the header keeps the title, sync state and "Clear" on the POS; the seller selector is inside the menu
 - "New mode" (default): a tap on a product opens the quantity chooser; "Traditional method": a tap adds one unit, a second tap adds one more
 - the ticket-line editor (both modes): quantity and price with the permission, price read-only without it, remove, Enter confirms, Escape cancels, focus returns
 - a new customer from the POS picker becomes the ticket's customer and the cart survives; without clientes:editar the action is not offered
 - the total box stays in view with 30 lines in the cart (1194x834 and 1024x768); the ticket list scrolls on its own
 - a catalogue of 1,000 presentations renders a page of rows, not a thousand nodes
 - narrow screen (375x812): products view with a bar (count + total) → ticket view → back
 - payment: a new ticket starts on credit (collapsed summary says so), expanding shows the methods; credit sale is saved unpaid and the balance grows;
   cash-only customers start on cash; quotes ignore payment; a stored draft keeps its method; an edited sale stays a credit sale
 - Personalize → Views: the tap-mode option is saved
"""
import os, sys, re
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
from pos_ayuda import elegir_metodo, editar_linea

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
INIT = "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;"
errores, pasos = [], [0]


def paso(t):
    pasos[0] += 1
    print("  %2d. %s" % (pasos[0], t), flush=True)


def abrir(nav, url, vista=(1194, 834), init=""):
    toque = vista[0] < 700
    ctx = nav.new_context(viewport={"width": vista[0], "height": vista[1]}, has_touch=toque, is_mobile=toque)
    ctx.add_init_script(INIT + init)
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append("consola %s: %s" % (m.type, m.text)) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append("error de página: %s" % e))
    pg.goto(url); pg.wait_for_selector("body.listo")
    pg.evaluate("() => LP.datos.cargarDemo()")
    return ctx, pg


def ir(pg, ruta, esperar="#pos-resultados"):
    pg.evaluate("r => { location.hash = '#/' + r }", ruta)
    if esperar:
        pg.wait_for_selector(esperar)
    pg.wait_for_timeout(150)


def tradicional(pg):
    pg.evaluate("() => { const c = LP.datos.config(); c.modoToquePos = 'tradicional'; LP.datos.guardarConfig(c); }")


def sin_permisos(pg, *negados):
    """Behaves like a profile without those permissions (the POS asks LP.permisos.puede on every use)."""
    pg.evaluate("n => { const f = LP.permisos.puede; LP.permisos.puede = a => n.indexOf(a) < 0 && f(a); }", list(negados))


def ids_ventas(pg):
    return pg.evaluate("() => LP.datos.ventas().map(v => v.id)")


def venta_nueva(pg, antes):
    """The sale (or quote) saved since `antes` (a list of ids)."""
    return pg.evaluate("a => { const v = LP.datos.ventas().filter(v => a.indexOf(v.id) < 0)[0]; return v ? { id: v.id, tipo: v.tipo, total: v.total, estado: LP.datos.estadoPago(v), pagado: LP.datos.pagadoVenta(v.id) } : null; }", antes)


def borrador(pg):
    return pg.evaluate("() => LP.datos.meta('borradorPOS')")


def menu_visible(pg):
    return pg.evaluate("() => { const r = document.getElementById('barra').getBoundingClientRect(); const v = getComputedStyle(document.getElementById('barra')).visibility; return r.right > 1 && v !== 'hidden'; }")


def cruza(a, b):
    """True when two bounding boxes overlap."""
    return a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"]


def tab_hasta(pg, selector, maximo=40):
    """Presses Tab from the very top of the page until the focus is on `selector`; fails if it is not reached in `maximo` presses."""
    pg.evaluate("() => { const t = document.createElement('span'); t.tabIndex = -1; document.body.prepend(t); t.focus(); t.remove(); }")   # sequential focus starts at the top of the page
    for _ in range(maximo):
        pg.keyboard.press("Tab")
        if pg.evaluate("s => !!document.activeElement && document.activeElement.matches(s)", selector):
            return
    raise AssertionError("Tab never reached %s in %d presses (focus: %s)" % (selector, maximo, pg.evaluate("() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)")))


def tab_siguiente_hasta(pg, selector, maximo=40):
    """Like tab_hasta, but continues from the element that has the focus now."""
    for _ in range(maximo):
        if pg.evaluate("s => !!document.activeElement && document.activeElement.matches(s)", selector):
            return
        pg.keyboard.press("Tab")
    raise AssertionError("Tab never reached %s in %d presses" % (selector, maximo))


def alcanzar_accesibilidad(pg):
    """From a menu that is open: keyboard to Settings, then to its Accessibility section, which opens."""
    tab_siguiente_hasta(pg, "#nav-lateral a[href='#/config']")
    pg.keyboard.press("Enter"); pg.wait_for_function("() => location.hash.indexOf('#/config') === 0")
    tab_hasta(pg, ".cfg-nav a[href='#/config/accesibilidad']")
    pg.keyboard.press("Enter"); pg.wait_for_selector("#sec-accesibilidad .a11y-panel")


def correr(nombre, url, nav):
    # ------------------------------------------------------------ 1) menu stays visible by default on POS, user toggle applies across all routes
    for vista in ((1194, 834), (1024, 768)):
        ctx, pg = abrir(nav, url, vista)
        ir(pg, "inicio", None); pg.wait_for_timeout(300)
        assert menu_visible(pg), "the menu shows on Home"
        ancho_menu = pg.evaluate("() => document.getElementById('principal').getBoundingClientRect().left")
        assert ancho_menu > 100 and pg.locator("#btn-ocultar-barra").is_visible() and not pg.locator("#btn-mostrar-barra").is_visible()
        ir(pg, "pos/nueva")
        assert menu_visible(pg), "opening POS from Home keeps the menu visible until the user hides it"
        assert pg.evaluate("() => document.getElementById('principal').getBoundingClientRect().left") == ancho_menu
        pg.click("#btn-ocultar-barra"); pg.wait_for_timeout(250)
        assert not menu_visible(pg), "clicking hide collapses the sidebar"
        assert pg.evaluate("() => document.getElementById('principal').getBoundingClientRect().left") == 0
        assert pg.locator("#btn-mostrar-barra").is_visible()
        caja = pg.locator("#btn-mostrar-barra").bounding_box()
        assert caja["width"] >= 44 and caja["height"] >= 44, caja
        assert caja["x"] >= 0 and caja["y"] >= 0 and caja["x"] + caja["width"] <= vista[0] and caja["y"] + caja["height"] <= vista[1], ("inside the viewport", caja)
        assert caja["x"] < 40 and caja["y"] < 20, ("pinned top left, in the header", caja)
        enc = pg.locator(".encabezado").bounding_box()
        assert caja["y"] >= enc["y"] and caja["y"] + caja["height"] <= enc["y"] + enc["height"], ("inside the header", caja, enc)
        for sel in ("#titulo", "#subtitulo", "#acciones-encabezado", "#chip-estado"):
            otro = pg.locator(sel).bounding_box()
            assert not cruza(caja, otro), ("the show button overlaps %s" % sel, caja, otro)
        assert caja["x"] + caja["width"] <= pg.locator("#titulo").bounding_box()["x"], ("the title starts after the button", caja)
        izq, der = pg.locator(".pos-izq").bounding_box(), pg.locator(".pos-derecha").bounding_box()
        assert not cruza(caja, izq) and not cruza(caja, der), ("the show button overlaps a POS panel", caja, izq, der)
        assert der["x"] > izq["x"] + izq["width"] - 1 and der["x"] + der["width"] <= vista[0], (izq, der)
        paso("[%dx%d] Sidebar stays open on POS by default; hiding uses full width cleanly" % vista)
        ir(pg, "ventas", None); pg.wait_for_timeout(300)
        assert not menu_visible(pg) and pg.locator("#btn-mostrar-barra").is_visible()
        assert pg.evaluate("() => document.getElementById('principal').getBoundingClientRect().left") == 0
        ir(pg, "inicio", None); pg.wait_for_timeout(300)
        assert not menu_visible(pg)
        pg.reload(); pg.wait_for_selector("body.listo")
        assert not menu_visible(pg), "hidden preference persists across routes and reloads"
        pg.click("#btn-mostrar-barra"); pg.wait_for_timeout(250)
        assert menu_visible(pg) and pg.evaluate("() => document.getElementById('principal').getBoundingClientRect().left") == ancho_menu
        paso("[%dx%d] Sidebar toggle persists across all routes and restores cleanly" % vista)
        ctx.close()

    # ------------------------------------------------------------ 2) header + navigation checks on desktop & narrow drawer focus
    ctx, pg = abrir(nav, url)
    ir(pg, "pos/nueva")
    assert pg.locator("#titulo").is_visible() and pg.locator("#chip-estado").is_visible() and pg.locator("#acciones-encabezado [data-a=vaciar]").is_visible()
    assert pg.locator("#vendedor-actual").is_visible() and not pg.locator("#a11y-abrir").is_visible()
    pg.click("#btn-ocultar-barra"); pg.wait_for_timeout(200)
    assert pg.evaluate("() => document.activeElement.id") == "btn-mostrar-barra"
    pg.click("#btn-mostrar-barra"); pg.wait_for_timeout(200)
    assert menu_visible(pg) and pg.evaluate("() => document.activeElement.id") == "btn-ocultar-barra"
    pg.locator("#nav-lateral a[href='#/clientes']").click(); pg.wait_for_timeout(400)
    assert pg.evaluate("() => location.hash") == "#/clientes" and menu_visible(pg)
    paso("Header toggle moves focus cleanly between show/hide buttons and navigation keeps user state")
    ctx.close()

    # the narrow drawer has two openers: "More" in the bottom bar and the menu button in the header
    for opener in ("#btn-mas-menu", "#btn-mostrar-barra"):
        ctx, pg = abrir(nav, url, (375, 812))
        ir(pg, "pos/nueva")
        b = pg.locator(opener)
        assert b.is_visible() and b.get_attribute("aria-expanded") == "false" and not menu_visible(pg)
        b.click(); pg.wait_for_timeout(350)
        assert b.get_attribute("aria-expanded") == "true" and menu_visible(pg)
        assert pg.evaluate("() => document.getElementById('barra').contains(document.activeElement)"), "the focus moves into the drawer"
        assert pg.evaluate("() => document.getElementById('principal').inert && document.getElementById('barra-inferior').inert"), "the POS and the bottom bar behind the drawer are inert"
        for _ in range(14):                                       # Tab stays inside the drawer
            pg.keyboard.press("Tab")
            assert pg.evaluate("() => document.getElementById('barra').contains(document.activeElement)"), "Tab left the drawer"
        for _ in range(14):                                       # and so does Shift+Tab
            pg.keyboard.press("Shift+Tab")
            assert pg.evaluate("() => document.getElementById('barra').contains(document.activeElement)"), "Shift+Tab left the drawer"
        pg.keyboard.press("Escape"); pg.wait_for_timeout(350)
        assert b.get_attribute("aria-expanded") == "false" and not menu_visible(pg)
        assert pg.evaluate("() => document.activeElement.matches(%r)" % opener), "the focus goes back to the opener"
        assert pg.evaluate("() => !document.getElementById('principal').inert && !document.getElementById('barra-inferior').inert"), "the page is usable again"
        paso("Narrow drawer opened by %s: aria-expanded, focus into the drawer, Tab and Shift+Tab trapped, page inert, Escape closes it and returns the focus" % opener)
        b.click(); pg.wait_for_timeout(350)
        assert menu_visible(pg)
        pg.locator("#cajon-fondo").click(position={"x": 360, "y": 400}); pg.wait_for_timeout(350)
        assert not menu_visible(pg) and b.get_attribute("aria-expanded") == "false", "a click on the backdrop closes the drawer"
        assert pg.evaluate("() => document.activeElement.matches(%r)" % opener), "the focus goes back to the opener after the backdrop click"
        assert pg.evaluate("() => !document.getElementById('principal').inert"), "the page is usable again"
        paso("Narrow drawer opened by %s: a click on the backdrop closes it, returns the focus to the opener and un-inerts the page" % opener)
        ctx.close()

    # ------------------------------------------------------------ 2b) the accessibility entry point is reachable by keyboard from the POS
    # (profiles with Settings reach it as Settings > Accessibility; the button in the menu is only for profiles without Settings)
    for vista in ((1194, 834), (1024, 768)):
        ctx, pg = abrir(nav, url, vista)
        ir(pg, "pos/nueva")
        assert pg.locator("#a11y-abrir").count() == 1 and not pg.locator("#a11y-abrir").is_visible(), "a profile with Settings does not get the menu button"
        tab_hasta(pg, "#btn-ocultar-barra")
        alcanzar_accesibilidad(pg)
        paso("[%dx%d] Menu visible: Tab reaches Settings and then Settings > Accessibility from the POS, and the panel opens" % vista)
        ir(pg, "pos/nueva")
        pg.click("#btn-ocultar-barra"); pg.wait_for_timeout(250)
        assert not menu_visible(pg)
        tab_hasta(pg, "#btn-mostrar-barra")                      # while hidden the menu is not focusable: the show button is the way in
        pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
        assert menu_visible(pg) and pg.evaluate("() => document.activeElement.id") == "btn-ocultar-barra"
        alcanzar_accesibilidad(pg)
        paso("[%dx%d] Menu hidden: Tab reaches the show button; Enter opens the menu and Settings > Accessibility is then reachable" % vista)
        ir(pg, "pos/nueva")
        pg.evaluate("() => { LP.permisos.puede = a => a !== 'ver:config'; LP.a11y.sincronizarAccesoBarra(); }")
        assert pg.locator("#a11y-abrir").is_visible() and pg.evaluate("() => document.getElementById('barra').contains(document.getElementById('a11y-abrir'))")
        tab_hasta(pg, "#a11y-abrir"); pg.keyboard.press("Enter"); pg.wait_for_selector(".a11y-panel")
        paso("[%dx%d] A profile without Settings: the Accessibility button sits in the menu, Tab reaches it and Enter opens the panel" % vista)
        ctx.close()

    ctx, pg = abrir(nav, url, (375, 812))
    ir(pg, "pos/nueva")
    tab_hasta(pg, "#btn-mas-menu"); pg.keyboard.press("Enter"); pg.wait_for_timeout(350)
    assert menu_visible(pg) and pg.evaluate("() => document.getElementById('barra').contains(document.activeElement)")
    alcanzar_accesibilidad(pg)
    paso("Narrow: Tab reaches More, Enter opens the drawer, Settings and then Accessibility are reachable and the panel opens")
    ir(pg, "pos/nueva")
    pg.evaluate("() => { LP.permisos.puede = a => a !== 'ver:config'; LP.a11y.sincronizarAccesoBarra(); }")
    tab_hasta(pg, "#btn-mas-menu"); pg.keyboard.press("Enter"); pg.wait_for_timeout(350)
    assert pg.locator("#a11y-abrir").is_visible()
    tab_siguiente_hasta(pg, "#a11y-abrir"); pg.keyboard.press("Enter"); pg.wait_for_selector(".a11y-panel")
    paso("Narrow, profile without Settings: the Accessibility button is inside the drawer, reachable by Tab, and opens the panel")
    ctx.close()

    # ------------------------------------------------------------ 3) tap modes
    ctx, pg = abrir(nav, url)
    ir(pg, "pos/nueva")
    fila = pg.locator("#pos-resultados .renglon-var").first
    fila.click(); pg.wait_for_selector("#sv-agregar")
    assert pg.locator("#pos-lineas .lt-fila").count() == 0, "the quantity chooser comes first"
    pg.locator('.modal .teclado button[data-k="4"]').click(); pg.click("#sv-agregar"); pg.wait_for_selector("#pos-lineas .lt-fila")
    assert borrador(pg)["lineas"][0]["cajas"] == 4
    paso("New mode (default): a tap opens the quantity chooser; the line is added with the chosen quantity (4)")
    tradicional(pg)
    ir(pg, "pos/nueva"); pg.wait_for_timeout(300)
    if pg.locator(".modal").count():
        pg.locator(".modal .modal-pie button").last.click(); pg.wait_for_timeout(300)           # "keep the draft" question
    pg.evaluate("() => { LP.ui.ir('pos'); }")
    ir(pg, "pos")
    nombre_antes = len(borrador(pg)["lineas"])
    pg.locator("#pos-resultados .renglon-var").nth(2).click(); pg.wait_for_timeout(200)
    assert pg.locator(".modal #sv-agregar").count() == 0, "traditional method: no chooser"
    assert len(borrador(pg)["lineas"]) == nombre_antes + 1 and borrador(pg)["lineas"][-1]["cajas"] == 1
    pg.locator("#pos-resultados .renglon-var").nth(2).click(); pg.wait_for_timeout(200)
    assert len(borrador(pg)["lineas"]) == nombre_antes + 1 and borrador(pg)["lineas"][-1]["cajas"] == 2
    assert pg.locator("#pos-lineas .lt-nueva").count() == 1
    paso("Traditional method: a tap adds quantity 1, a second tap adds +1 to the same line; the changed line is highlighted")
    ctx.close()

    # ------------------------------------------------------------ 4) ticket-line editor
    ctx, pg = abrir(nav, url)
    tradicional(pg); ir(pg, "pos/nueva")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.locator("#pos-resultados .renglon-var").nth(3).click(); pg.wait_for_timeout(200)
    l0 = borrador(pg)["lineas"][0]
    linea = pg.locator("#pos-lineas .lt-fila").first
    texto = linea.inner_text()
    assert "1" in texto and ("$%.2f" % (l0["precio"] / 100.0)) in texto, texto          # quantity, unit price and total without opening the editor
    linea.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")
    pg.wait_for_function("() => document.activeElement && document.activeElement.id === 'le-cajas'", timeout=2000)     # the quantity gets the focus
    pg.fill("#le-cajas", "3"); pg.fill("#le-precio", "20.00")
    assert pg.inner_text("#le-sub") == "$60.00", pg.inner_text("#le-sub")
    pg.keyboard.press("Enter"); pg.wait_for_selector("#le-guardar", state="detached")
    b0 = borrador(pg)["lineas"][0]
    assert b0["cajas"] == 3 and b0["precio"] == 2000 and b0["manual"] is True
    pg.wait_for_function("() => document.activeElement && document.activeElement.closest('.lt-fila') && document.activeElement.closest('.lt-fila').getAttribute('data-i') === '0'", timeout=2000)   # the focus goes back to the line
    paso("Line editor: quantity 3 and price $20.00 typed, live total $60.00, Enter confirms, the focus returns to the line")
    linea.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")
    pg.fill("#le-cajas", "9"); pg.keyboard.press("Escape"); pg.wait_for_selector("#le-guardar", state="detached")
    assert borrador(pg)["lineas"][0]["cajas"] == 3
    linea.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")
    pg.fill("#le-cajas", "0"); pg.click("#le-guardar"); pg.wait_for_timeout(250)
    assert pg.locator("#le-guardar").count() == 1 and borrador(pg)["lineas"][0]["cajas"] == 3, "0 is not allowed"
    pg.click('#le-cajas ~ button, .cant-grande button[data-c="1"]'); assert pg.input_value("#le-cajas") == "1"
    pg.locator('.teclado button[data-k="5"]').click(); assert pg.input_value("#le-cajas") == "15"       # digits append once the quantity was touched
    pg.locator('.modal-pie button', has_text="Cancel").click(); pg.wait_for_selector("#le-guardar", state="detached")
    paso("Escape/Cancel keep the line; 0 is refused; steppers and keypad work")
    n = len(borrador(pg)["lineas"])
    linea.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")
    pg.locator(".modal-pie button", has_text="Remove line").click(); pg.wait_for_selector("#le-guardar", state="detached")
    assert len(borrador(pg)["lineas"]) == n - 1
    pg.locator(".toast-deshacer").click(); pg.wait_for_timeout(200)
    assert len(borrador(pg)["lineas"]) == n
    paso("Remove from the editor (with undo)")
    ctx.close()
    # without venta:cambiar_precio the price is read-only (and shows the special-price badge when it applies)
    ctx, pg = abrir(nav, url)
    tradicional(pg); sin_permisos(pg, "venta:cambiar_precio")
    ir(pg, "pos/nueva")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    assert pg.locator("#pos-lineas [data-precio-fijo]").count() == 1
    pg.locator("#pos-lineas .lt-abrir").first.click(); pg.wait_for_selector("#le-guardar")
    assert pg.locator("#le-precio[readonly]").count() == 1
    pg.fill("#le-cajas", "2"); pg.keyboard.press("Enter"); pg.wait_for_selector("#le-guardar", state="detached")
    assert borrador(pg)["lineas"][0]["cajas"] == 2
    paso("Without venta:cambiar_precio: the price is read-only in the editor and on the line, the quantity still changes")
    ctx.close()

    # ------------------------------------------------------------ 5) new customer from the POS
    ctx, pg = abrir(nav, url)
    tradicional(pg); ir(pg, "pos/nueva")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    antes = pg.evaluate("() => LP.datos.clientes().length")
    pg.click("#pos-btn-cliente"); pg.wait_for_selector("#bc-nuevo"); pg.click("#bc-nuevo"); pg.wait_for_selector("#cf-nombre")
    pg.fill("#cf-nombre", "Cliente de Prueba POS"); pg.fill("#cf-direccion", "1 Test St"); pg.fill("#cf-telefono", "(555) 010-0199")
    pg.locator(".modal-pie button.btn-primario").last.click(); pg.wait_for_selector("#cf-nombre", state="detached")
    # the draft is saved in the background: wait until it names the new customer instead of a fixed pause (300 ms was not
    # always enough on a slower CI runner)
    try:
        pg.wait_for_function("n => { const d = LP.datos.meta('borradorPOS'); return !!(d && d.clienteId && LP.datos.cliente(d.clienteId) && LP.datos.cliente(d.clienteId).nombre === n); }", arg="Cliente de Prueba POS")
    except Exception:
        # intermittent on CI only (2026-12-01, CI run 46807570466; never reproduced locally, also under load): print the state the
        # check could not see, then fail as before
        print("    DIAGNOSTIC (new customer from the POS):", pg.evaluate("""n => ({
            borrador: (d => d && { clienteId: d.clienteId, lineas: d.lineas.length })(LP.datos.meta('borradorPOS')),
            clientes: LP.datos.clientes().length, conEseNombre: LP.datos.clientes().filter(c => c.nombre === n).map(c => c.id),
            posCliente: (document.getElementById('pos-cliente') || {}).innerText || null, ruta: location.hash,
            modales: [...document.querySelectorAll('.modal h2, .modal-titulo')].map(h => h.innerText),
            toasts: [...document.querySelectorAll('#toasts > *')].map(t => t.innerText) })""", "Cliente de Prueba POS"),
            "| errors so far:", errores[-5:], "| customers before:", antes)
        raise
    d = borrador(pg)
    assert pg.evaluate("() => LP.datos.clientes().length") == antes + 1
    assert pg.evaluate("id => LP.datos.cliente(id).nombre", d["clienteId"]) == "Cliente de Prueba POS" and len(d["lineas"]) == 1
    assert "Cliente de Prueba POS" in pg.inner_text("#pos-cliente")
    paso("New customer from the POS picker: becomes the ticket's customer and the cart (1 line) is untouched")
    pg.click("#pos-btn-cliente"); pg.wait_for_selector("#bc-nuevo"); pg.click("#bc-nuevo"); pg.wait_for_selector("#cf-nombre")
    pg.locator(".modal-pie button", has_text="Cancel").last.click(); pg.wait_for_timeout(200)
    pg.locator(".modal-x").last.click() if pg.locator(".modal").count() else None
    assert borrador(pg)["clienteId"] == d["clienteId"] and len(borrador(pg)["lineas"]) == 1
    paso("Cancelling the form changes nothing")
    ctx.close()
    ctx, pg = abrir(nav, url)
    sin_permisos(pg, "clientes:editar"); ir(pg, "pos/nueva")
    pg.click("#pos-btn-cliente"); pg.wait_for_selector("#bc-q")
    assert pg.locator("#bc-nuevo").count() == 0
    paso("Without clientes:editar the 'New customer' action is not offered")
    ctx.close()

    # ------------------------------------------------------------ 6) total box with 30 lines; the cart scrolls on its own
    for vista in ((1194, 834), (1024, 768)):
        ctx, pg = abrir(nav, url, vista)
        pg.evaluate("""() => {
          const vs = []; LP.datos.productos().forEach(p => p.variantes.forEach(v => vs.push([p, v])));
          const d = LP.datos.meta('borradorPOS') || {};
          const b = { tipo: 'venta', clienteId: 'CL-0000', lineas: [], otrosCargos: 0, descuentoModo: '$', descuentoValor: 0, notas: '',
                      entrega: { fecha: '2030-01-07', camionId: null, auto: true }, pago: { metodo: 'Efectivo', recibido: null, referencia: '' }, editandoId: null, deCotizacionId: null };
          for (let i = 0; i < 30; i++) { const [p, v] = vs[i % vs.length]; b.lineas.push({ productoId: p.id, varianteId: v.id, descripcion: LP.datos.descripcion(p, v), cajas: 1 + i % 3, precio: 1000 + i, unidades: v.unidades || null, oz: v.oz || null, aplicaSodaTax: false, sku: v.sku || '', especial: false, manual: true }); }
          LP.datos.guardarMeta('borradorPOS', b);
        }""")
        ir(pg, "pos")
        assert pg.locator("#pos-lineas .lt-fila").count() == 30
        cobrar = pg.locator("#pos-cobrar").bounding_box()
        assert cobrar["y"] >= 0 and cobrar["y"] + cobrar["height"] <= vista[1], cobrar
        assert pg.locator("#t-total").is_visible() and pg.locator("#t-total").bounding_box()["y"] + 20 < vista[1]
        sc = pg.evaluate("() => { const e = document.getElementById('pos-lineas'); return [e.scrollHeight, e.clientHeight, window.scrollY, document.documentElement.scrollHeight, innerHeight]; }")
        assert sc[0] > sc[1] + 200 and sc[2] == 0 and sc[3] <= sc[4] + 1, sc
        assert pg.locator("#pos-lineas").bounding_box()["height"] >= 150, pg.locator("#pos-lineas").bounding_box()
        paso("[%dx%d] 30 lines: the total and the collect button stay in view, the ticket list scrolls on its own (%d px tall), the page does not scroll" % (vista + (pg.locator("#pos-lineas").bounding_box()["height"],)))
        pg.screenshot(path=os.path.join(CAP, "%s-pos-30-lineas-%d.png" % (nombre, vista[0])))
        ctx.close()

    # ------------------------------------------------------------ 7) catalogue of 1,000 presentations
    ctx, pg = abrir(nav, url)
    pg.evaluate("""() => { const l = []; for (let i = 0; i < 100; i++) { const vs = []; for (let j = 0; j < 10; j++) vs.push({ id: 'V-mass-' + i + '-' + j, sabor: 'S' + j, tamano: 'T' + j, unidades: 6, oz: 0, sku: 'M' + i + '-' + j, precio: 500 + j, costo: 300 });
      l.push({ id: 'P-mass-' + i, nombre: 'Masivo ' + i, categoria: 'General', aplicaSodaTax: false, variantes: vs }); } LP.datos.guardarProductos(l); LP.lista.invalidar(); }""")
    ir(pg, "pos/nueva")
    assert pg.evaluate("() => LP.datos.productos().reduce((s, p) => s + p.variantes.length, 0)") >= 1000
    filas = pg.locator("#pos-resultados .renglon-var").count()
    nodos = pg.evaluate("() => document.getElementById('pos-resultados').querySelectorAll('*').length")
    assert 0 < filas <= 50 and nodos < 2500, (filas, nodos)
    pg.fill("#pos-q", "M7-3"); pg.wait_for_timeout(400)
    assert pg.locator("#pos-resultados .renglon-var").count() >= 1 and "Masivo 7" in pg.locator("#pos-resultados .renglon-var").first.inner_text()
    paso("1,000+ presentations: %d rows and %d nodes in the list (paged), search narrows it" % (filas, nodos))
    ctx.close()

    # ------------------------------------------------------------ 8) narrow screen
    ctx, pg = abrir(nav, url, (375, 812))
    tradicional(pg); ir(pg, "pos/nueva")
    assert pg.locator("#pos-barra-movil").is_visible() and not pg.locator("#pos-totales").is_visible()
    assert pg.locator("#btn-mas-menu").is_visible()
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.locator("#pos-resultados .renglon-var").nth(2).click(); pg.wait_for_timeout(200)
    assert "2 products" in pg.inner_text("#pbm-cuenta") and pg.inner_text("#pbm-total").startswith("$")
    pg.click("[data-a=ver-carrito]"); pg.wait_for_timeout(250)
    assert pg.locator("#pos-lineas .lt-fila").count() == 2 and pg.locator("#pos-cobrar").is_visible() and not pg.locator("#pos-q").is_visible()
    c = pg.locator("#pos-cobrar").bounding_box(); assert c["y"] + c["height"] <= 812, c
    assert pg.evaluate("() => document.documentElement.scrollWidth") <= 376
    pg.click("[data-a=ver-productos]"); pg.wait_for_timeout(250)
    assert pg.locator("#pos-q").is_visible() and not pg.locator("#pos-lineas").is_visible()
    paso("375x812: products view with the count + total bar, 'View ticket' shows the lines and the total (collect button in view), 'Products' goes back; no horizontal scroll")
    ctx.close()

    # ------------------------------------------------------------ 9) payment: starts on credit, collapsible
    ctx, pg = abrir(nav, url)
    tradicional(pg); ir(pg, "pos/nueva")
    assert pg.get_attribute("#pos-pago-toggle", "aria-expanded") == "false" and not pg.locator("#pos-metodos").is_visible()
    assert "Payment: Credit" in pg.inner_text("#pos-pago-toggle") and "Collecting now: $0.00" in pg.inner_text("#pos-pago-toggle")
    assert borrador(pg)["pago"]["metodo"] == "Crédito"
    pg.click("#pos-btn-cliente"); pg.wait_for_selector("#bc-q"); pg.fill("#bc-q", "a"); pg.wait_for_timeout(250)
    pg.locator(".modal [data-id]:not([data-id='CL-0000'])").first.click(); pg.wait_for_selector(".modal", state="detached")
    cid = borrador(pg)["clienteId"]; assert cid != "CL-0000"
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    total = pg.evaluate("() => LP.datos.calcularVenta(LP.datos.meta('borradorPOS')).total")
    assert "SAVE ON CREDIT" in pg.inner_text("#pos-cobrar")
    saldo0 = pg.evaluate("c => LP.datos.saldoCliente(c)", cid)
    pg.click("#pos-pago-toggle"); assert pg.locator("#pos-metodos").is_visible() and pg.get_attribute("#pos-pago-toggle", "aria-expanded") == "true"
    assert pg.locator('#pos-metodos [data-m="Crédito"]').get_attribute("aria-pressed") == "true"
    pg.click("#pos-pago-toggle"); assert not pg.locator("#pos-metodos").is_visible()
    paso("New ticket: payment is collapsed and says 'Payment: Credit · Collecting now: $0.00'; expanding shows the methods")
    antes = ids_ventas(pg); pagos0 = pg.evaluate("() => LP.datos.pagos().length")
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel")
    v = venta_nueva(pg, antes); v["pagos"] = pg.evaluate("() => LP.datos.pagos().length") - pagos0
    assert v["pagado"] == 0 and v["pagos"] == 0 and v["total"] == total and v["estado"] == "Pendiente", v
    assert pg.evaluate("c => LP.datos.saldoCliente(c)", cid) == saldo0 + total
    recibo = pg.inner_text(".modal #vp-papel")
    assert "$%.2f" % (total / 100.0) in recibo and "Paid" not in recibo.split("Balance")[0][-40:], recibo[:600]
    paso("Collecting on the default: sale saved unpaid (no payment), the customer's balance grows by the total; the receipt shows the balance")
    ctx.close()
    # cash by hand: the summary says cash and the amount; a draft keeps its method after a reload
    ctx, pg = abrir(nav, url)
    tradicional(pg); ir(pg, "pos/nueva")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    elegir_metodo(pg, "Efectivo")
    total = pg.evaluate("() => LP.datos.calcularVenta(LP.datos.meta('borradorPOS')).total")
    pg.click("#pos-pago-toggle")                                                   # collapse again: the summary still says it
    assert "Payment: Cash" in pg.inner_text("#pos-pago-toggle") and ("Collecting now: $%.2f" % (total / 100.0)) in pg.inner_text("#pos-pago-toggle")
    assert borrador(pg)["pago"]["metodo"] == "Efectivo" and "auto" not in borrador(pg)["pago"]
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_selector("body.listo"); ir(pg, "pos")
    assert borrador(pg)["pago"]["metodo"] == "Efectivo" and "Payment: Cash" in pg.inner_text("#pos-pago-toggle")
    paso("Cash chosen by hand: the collapsed summary says 'Payment: Cash' and the amount collected now; the draft keeps it after a reload")
    ctx.close()
    # a stored draft from before this change (cash, no 'auto' mark) is not touched
    ctx, pg = abrir(nav, url)
    pg.evaluate("() => { const b = { tipo: 'venta', clienteId: 'CL-0000', lineas: [], otrosCargos: 0, descuentoModo: '$', descuentoValor: 0, notas: '', entrega: { fecha: '2030-01-07', camionId: null, auto: true }, pago: { metodo: 'Efectivo', recibido: null, referencia: '' }, editandoId: null, deCotizacionId: null }; LP.datos.guardarMeta('borradorPOS', b); }")
    ir(pg, "pos")
    assert "Payment: Cash" in pg.inner_text("#pos-pago-toggle")
    paso("A draft stored before the change keeps its cash method")
    ctx.close()
    # cash-only customer, quotes, edited sale, module off
    ctx, pg = abrir(nav, url)
    tradicional(pg)
    pg.evaluate("() => { const c = LP.datos.clientes().filter(c => c.id !== 'CL-0000')[0]; c.formaPago = 'Solo efectivo'; LP.datos.guardarCliente(c); window.__solo = c.id; }")
    solo = pg.evaluate("() => window.__solo")
    ir(pg, "pos/nueva?cliente=" + solo)
    assert "Payment: Cash" in pg.inner_text("#pos-pago-toggle") and borrador(pg)["pago"]["metodo"] == "Efectivo"
    pg.click("#pos-btn-cliente"); pg.wait_for_selector("#bc-q"); pg.locator(".modal [data-id='CL-0000']").click(); pg.wait_for_selector(".modal", state="detached")
    assert "Payment: Credit" in pg.inner_text("#pos-pago-toggle"), "the untouched default follows the customer"
    paso("A cash-only customer starts on cash; changing to another customer (payment untouched) goes back to credit")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    pg.click("[data-tipo=cotizacion]"); pg.wait_for_timeout(200)
    assert "SAVE QUOTE" in pg.inner_text("#pos-cobrar").upper() or "QUOTE" in pg.inner_text("#pos-cobrar").upper()
    antes = ids_ventas(pg); pagos0 = pg.evaluate("() => LP.datos.pagos().length")
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal")
    cot = venta_nueva(pg, antes)
    assert cot and cot["tipo"] == "cotizacion" and pg.evaluate("() => LP.datos.pagos().length") == pagos0, cot
    paso("A quote ignores payment")
    pg.keyboard.press("Escape")
    # an edited sale keeps being a credit sale (it has no payments)
    ir(pg, "pos/nueva")
    pg.locator("#pos-resultados .renglon-var").nth(1).click(); pg.wait_for_timeout(200)
    antes = ids_ventas(pg)
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel"); pg.keyboard.press("Escape")
    vid = venta_nueva(pg, antes)["id"]
    ir(pg, "pos/editar/" + vid)
    assert "Payment: Credit" in pg.inner_text("#pos-pago-toggle") and borrador(pg)["pago"]["metodo"] == "Crédito"
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel"); pg.keyboard.press("Escape")
    assert pg.evaluate("() => LP.datos.pagos().length") == pagos0
    paso("Editing an existing (unpaid) sale keeps it a credit sale: saving it creates no payment")
    pg.evaluate("() => { const c = LP.datos.config(); c.personalizacion = LP.pers.fusionar(c.personalizacion, { modulos: { cobros: false } }); LP.datos.guardarConfig(c); LP.pers.refrescar(); }")
    ir(pg, "pos/nueva")
    assert "Payment: Cash" in pg.inner_text("#pos-pago-toggle") and pg.locator('#pos-metodos [data-m="Crédito"]').count() == 0
    paso("With the Collections module off there is no credit: the ticket starts on cash")
    ctx.close()

    # ------------------------------------------------------------ 10) Personalize → Views: the tap-mode option
    ctx, pg = abrir(nav, url)
    pg.evaluate("() => { location.hash = '#/config' }"); pg.wait_for_timeout(400)
    pg.evaluate("() => { LP.ui.ir('config/personalizar') }"); pg.wait_for_timeout(600)
    if pg.locator("#pz-guardar").count() == 0:
        pg.evaluate("() => { LP.ui.ir('config/personalizar') }"); pg.wait_for_timeout(600)
    pg.locator("#pz-guardar").wait_for()
    pg.locator("[data-ap='vistas'], button:has-text('Views')").first.click(); pg.wait_for_timeout(300)
    assert pg.locator("#pz-pos-toque-nuevo").is_checked() and not pg.locator("#pz-pos-toque-tradicional").is_checked()
    txt = pg.inner_text(".pers-toque")
    assert "New mode" in txt and "Traditional method" in txt and "quantity chooser" in txt and "straight away" in txt, txt
    pg.locator("#pz-pos-toque-tradicional").check(); pg.click("#pz-guardar"); pg.wait_for_timeout(500)
    assert pg.evaluate("() => LP.datos.config().modoToquePos") == "tradicional" and pg.evaluate("() => LP.pers.modoToque()") == "tradicional"
    paso("Personalize → Views: 'New mode' is the default; choosing 'Traditional method' and saving stores it")
    ctx.close()


def main():
    destinos = sys.argv[1:] or ["index"]
    global CAP
    CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for d in destinos:
            url = "file://" + (os.path.join(RAIZ, "dist", "index.html") if d == "dist" else ruta_index())
            print("== e2e_pos (%s)" % d, flush=True)
            correr(d, url, nav)
        nav.close()
    assert not errores, "Console errors: %s" % errores[:5]
    paso("0 console errors")
    print("\nOK e2e_pos: %d pasos" % pasos[0])


if __name__ == "__main__":
    main()
