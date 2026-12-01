#!/usr/bin/env python3
"""
pruebas/e2e_reportes.py — Pantalla Reports (js/30-reportes.js) en Chrome con Playwright.
Como e2e_login.py: TODAS las llamadas a Supabase van a un servidor falso en memoria (nunca un Supabase real); cualquier otra petición se bloquea.
Datos: el material de prueba inventado (LP.datos.cargarDemo con window.LP_SEMILLA_EJEMPLO fijo) y ventas creadas por la prueba. Nada de La Popular.
Uso: python3 pruebas/e2e_reportes.py [index|dist]
Casos: el dueño abre Reports desde Inicio (inglés) → cifras, tablas accesibles (caption, th scope, región con foco) · cambia de periodo ·
       exporta un CSV (encabezados, BOM) · cartera por tramos, bajo precio de lista y cobros por forma de pago · en español ·
       capturas de escritorio y teléfono · un vendedor restringido (propias del día, sin costos ni saldos) no ve ventas ajenas ni costos ·
       0 errores de consola y 0 peticiones a otros servidores.
"""
import os, sys, re
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
INGLES = 'window.LP_IDIOMA_INICIAL = "en"; window.LP_SEMILLA_EJEMPLO = 4242;'
# Reloj fijo del navegador: los reportes dependen de la fecha de hoy. El día 1, "este mes" tiene un solo día y la gráfica no se dibuja
# (hace falta más de un día), así que la prueba fallaba el primer día de cada mes. Un miércoles a mitad de mes; el tiempo sigue corriendo.
AHORA = "2026-11-18T15:30:00"


def ir(pg, ruta, selector):
    pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_selector(selector)


def periodo(pg, valor):
    pg.select_option("#rep-periodo", valor); pg.wait_for_timeout(150)


def vista(pg, v):
    pg.click('[data-vista="%s"]' % v); pg.wait_for_timeout(120)
    assert pg.get_attribute('[data-vista="%s"]' % v, "aria-pressed") == "true"


def texto(pg):
    return pg.inner_text("#contenido")


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    usuarios = {"dueno@x.com": {"clave": "clave1234", "nombre": "Dora Owner"}, "vende@x.com": {"clave": "clave1234", "nombre": "Vera Seller"}}
    falso = L.Falso(usuarios, {"dueno@x.com": [dict(M1, rol="dueno")], "vende@x.com": [dict(M1, rol="vendedor")]})
    errores = []

    # ---- 1) dueño, inglés, material de prueba inventado ----
    ctx, pg = L.nuevo(nav, falso, INGLES); pg.clock.install(time=AHORA)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    assert pg.evaluate("() => LP.i18n.idioma()") == "en"
    assert pg.evaluate("() => LP.datos.cargarDemo()") is True
    # una venta de prueba bajo el precio de lista (la prueba la hace con un producto de prueba al cliente genérico: no sale al servidor)
    pg.evaluate("""() => { const D = LP.datos, p = D.productos().filter(p => p.demo)[0], v = p.variantes.filter(v => v.precio > 0)[0];
      D.registrarVenta({ tipo: 'venta', clienteId: 'CL-0000', lineas: [{ productoId: p.id, varianteId: v.id, descripcion: D.descripcion(p, v), cajas: 3, precio: v.precio - 100 }] }, { metodo: 'Crédito' }); }""")
    assert pg.evaluate("() => LP.datos.cola().ops.length") == 0
    ir(pg, "#/inicio", "#ini-reportes"); pg.click("#ini-reportes"); pg.wait_for_selector("#rep-periodo")
    assert pg.evaluate("() => location.hash") == "#/reportes"
    expect(pg.locator("#titulo")).to_have_text("Reports")
    assert pg.input_value("#rep-periodo") == "hoy"
    expect(pg.locator("#rep-info")).to_contain_text("demo data")
    hoy_tickets = pg.evaluate("() => LP.reportes.calcular(Object.assign({}, LP.reportes.rango('hoy'))).resumen.tickets")
    assert hoy_tickets >= 3, hoy_tickets
    t = texto(pg)
    for s in ("Sales by day", "Sales by sales rep", "Sales by product", "Sales by customer", "Gross margin", "Average ticket"):
        assert s.lower() in t.lower(), (s, t[:400])
    paso("Inicio → Reports (inglés): hoy, cifras, por día / vendedor / producto / cliente y margen para el dueño; aviso de material de prueba")

    # tablas accesibles: caption, encabezados con scope, región con foco de teclado
    info = pg.evaluate("""() => [...document.querySelectorAll('#rep-cuerpo table')].map(t => ({ cap: !!t.querySelector('caption'),
        col: t.querySelectorAll('thead th[scope=col]').length === t.querySelectorAll('thead th').length && t.querySelectorAll('thead th').length > 0,
        fila: [...t.querySelectorAll('tbody tr')].every(r => r.firstElementChild.matches('th[scope=row]')),
        region: t.closest('[role=region]') && t.closest('[role=region]').tabIndex === 0 && !!document.getElementById(t.closest('[role=region]').getAttribute('aria-labelledby')) }))""")
    assert len(info) == 4 and all(x["cap"] and x["col"] and x["fila"] and x["region"] for x in info), info
    pg.focus("#rep-periodo")
    for _ in range(12):
        pg.keyboard.press("Tab")
        if pg.evaluate("() => document.activeElement.getAttribute('role')") == "region": break
    assert pg.evaluate("() => document.activeElement.getAttribute('role')") == "region", pg.evaluate("() => document.activeElement.outerHTML.slice(0, 120)")
    assert pg.locator("#rep-cuerpo svg.rep-grafica[role=img]").count() in (0, 1)
    paso("Tablas accesibles: caption, th scope=col/row y cada tabla en una región que se alcanza con Tab")

    # cambiar de periodo
    periodo(pg, "mes")
    mes = pg.evaluate("() => LP.reportes.calcular(LP.reportes.rango('mes')).resumen")
    assert mes["tickets"] >= hoy_tickets
    assert pg.locator("#rep-cuerpo svg.rep-grafica rect").count() >= 1
    expect(pg.locator(".rep-cifras .valor").nth(1)).to_have_text(str(mes["tickets"]))
    periodo(pg, "rango"); expect(pg.locator("#rep-desde")).to_be_visible()
    pg.fill("#rep-desde", "2020-01-01"); pg.dispatch_event("#rep-desde", "change"); pg.wait_for_timeout(150)
    todos = pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta' && v.estado !== 'anulada').length")
    expect(pg.locator(".rep-cifras .valor").nth(1)).to_have_text(str(todos))
    periodo(pg, "mesPasado"); expect(pg.locator("#rep-desde")).to_be_hidden()
    periodo(pg, "mes")
    paso("Cambiar periodo: este mes (con gráfica), rango personalizado (todas las ventas), mes pasado; las cifras cambian")

    # exportar CSV
    with pg.expect_download() as d:
        pg.click('[data-csv="dias"]')
    ruta = d.value.path(); nombre_csv = d.value.suggested_filename
    contenido = open(ruta, encoding="utf-8", newline="").read()
    assert re.match(r"^[a-z0-9-]+-report-dias-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$", nombre_csv), nombre_csv
    assert contenido.startswith("﻿Day,Tickets,") and contenido.count("\r\n") >= 1, contenido[:80]
    expect(pg.locator(".toast").last).to_contain_text("Exported")
    with pg.expect_download() as d2:
        pg.click('[data-csv="productos"]')
    prod = open(d2.value.path(), encoding="utf-8", newline="").read()
    assert prod.startswith("﻿Product,") and "Gross margin" in prod.split("\r\n")[0], prod[:120]
    paso("Exportar CSV: por día y por producto (con costo y margen para el dueño), con BOM y nombre con el periodo")

    # cartera, bajo lista, cobros
    vista(pg, "cartera"); t = texto(pg)
    for s in ("0–7 days", "8–30 days", "31–60 days", "Over 60 days", "Receivables by age"): assert s in t, s
    tramos = pg.evaluate("() => LP.reportes.calcular(LP.reportes.rango('mes')).cartera.tramos")
    assert sum(tramos) > 0, tramos
    vista(pg, "bajo"); t = texto(pg)
    assert "Sales below list price" in t and "Price change or discount" in t and pg.locator("#rep-c-bajo").count() == 1, t[:400]
    vista(pg, "cobros"); t = texto(pg)
    assert "Payments by method" in t and "Zelle" in t, t[:400]
    assert "Efectivo" not in t and ("Cash" in t or "Check" in t), t[:400]
    with pg.expect_download() as d3:
        pg.click('[data-csv="cobros"]')
    assert open(d3.value.path(), encoding="utf-8", newline="").read().startswith("﻿Method,Payments,Total")
    paso("Receivables (4 tramos y por cliente), Below list price (con motivo) y Payments por forma de pago (valores traducidos) + CSV")

    # capturas (inglés, material inventado)
    if nombre == "index":
        vista(pg, "ventas"); pg.evaluate("() => { document.getElementById('toasts').innerHTML = '' }")
        pg.screenshot(path=os.path.join(CAP, "reportes-escritorio.png"), full_page=True)
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(250)
        assert pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), "la pantalla se ensancha en el teléfono"
        pg.screenshot(path=os.path.join(CAP, "reportes-telefono.png"), full_page=False)
        pg.set_viewport_size({"width": 1194, "height": 834})
        paso("Capturas: pruebas/capturas/reportes-escritorio.png y reportes-telefono.png (sin desbordar el ancho del teléfono)")

    # español
    pg.evaluate("() => LP.i18n.cambiar('es')"); pg.wait_for_selector("#rep-periodo")
    expect(pg.locator("#titulo")).to_have_text("Reportes")
    vista(pg, "ventas"); t = texto(pg)
    assert "Ventas por día" in t and "Margen bruto" in t and "Sales by day" not in t, t[:300]
    vista(pg, "cartera"); assert "Cartera por antigüedad" in texto(pg) and "Más de 60 días" in texto(pg)
    vista(pg, "cobros"); assert "Cobros por forma de pago" in texto(pg)
    pg.evaluate("() => LP.i18n.cambiar('en')")
    paso("En español: Reportes, Ventas por día, Cartera por antigüedad, Cobros por forma de pago")

    # Configuración también lleva a Reports
    ir(pg, "#/config/respaldo", "#cfg-reportes"); pg.click("#cfg-reportes"); pg.wait_for_selector("#rep-periodo")
    paso("Configuración → Data backup → Open reports")
    assert not [c for c in falso.llamadas if re.search(r"routero_(venta_confirmar|abono_registrar|aplicar)$", c[1])], "el material de prueba no sale al servidor"
    errores += pg.errores; ctx.close()

    # ---- 2) vendedor restringido: propias del día, sin costos ni saldos ----
    ctx, pg = L.nuevo(nav, falso, INGLES); pg.clock.install(time=AHORA)
    L.entrar(pg, url, "vende@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    L.producto_real(pg)
    pg.evaluate("() => { LP.datos.productos()[0].variantes[0].costo = 700; }")   # hay costo en el dispositivo, pero el perfil no lo puede ver
    mk = """([vend, usuario, precio, cajas]) => { const D = LP.datos, p = D.productos()[0], v = p.variantes[0];
      const c = D.config(); const ant = c.vendedorActual; c.vendedorActual = vend; D.guardarConfig(c);
      D.registrarVenta({ tipo: 'venta', clienteId: 'CL-0000', lineas: [{ productoId: p.id, varianteId: v.id, descripcion: 'Item', cajas: cajas, precio: precio }] }, { metodo: 'Crédito' });
      if (usuario) D.ventas()[D.ventas().length - 1].creadaPor = usuario;
      c.vendedorActual = ant; D.guardarConfig(c); }"""
    pg.evaluate(mk, ["Vera Seller", None, 1500, 2])           # suya
    pg.evaluate(mk, ["Other Person", "u-otra", 1000, 7])      # ajena y bajo lista
    pg.evaluate(mk, ["Vera Seller", "u-otra", 900, 5])        # ajena con su mismo nombre
    pg.evaluate("() => { const v = LP.datos.ventas()[0]; v.fecha = new Date(Date.now() - 3 * 86400000).toISOString(); }")   # ...y una suya de otro día
    pg.evaluate(mk, ["Vera Seller", None, 1500, 1])
    assert pg.evaluate("() => LP.permisos.puede('costos:ver')") is False and pg.evaluate("() => LP.permisos.alcance()") == "propias_dia"
    ir(pg, "#/inicio", "#ini-reportes"); pg.click("#ini-reportes"); pg.wait_for_selector("#rep-periodo")
    expect(pg.locator("#rep-info")).to_contain_text("Only the sales you made today")
    periodo(pg, "mes"); t = texto(pg)
    expect(pg.locator(".rep-cifras .valor").nth(1)).to_have_text("1")
    expect(pg.locator(".rep-cifras .valor").nth(2)).to_have_text("1")
    assert "Other Person" not in t and "Gross margin" not in t and "Cost" not in t, t[:500]
    assert pg.locator('[data-vista="cartera"]').count() == 0, "sin ver:pagos no hay cartera"
    assert pg.locator('[data-vista="cobros"]').count() == 1
    vista(pg, "bajo"); t = texto(pg)
    assert "Other Person" not in t and "No sales below list price" in t, t[:300]
    vista(pg, "ventas")
    with pg.expect_download() as d4:
        pg.click('[data-csv="productos"]')
    cab = open(d4.value.path(), encoding="utf-8", newline="").read().split("\r\n")
    assert cab[0] == "﻿Product,Units,Amount" or (cab[0].startswith("﻿Product,") and "Cost" not in cab[0] and "margin" not in cab[0]), cab[0]
    assert len(cab) == 2 and ",1," in cab[1], cab
    ir(pg, "#/ventas", "#v-tabla"); assert "Other Person" not in texto(pg)
    paso("Vendedor (propias del día, sin costos ni ver:pagos): 1 venta (la suya de hoy), sin ajenas ni con su mismo nombre, sin costo/margen, sin cartera; CSV sin columnas de costo")
    errores += pg.errores; ctx.close()

    assert not falso.externas, falso.externas[:5]
    assert not errores, "Errores de consola: %s" % errores[:5]
    paso("0 peticiones a otros servidores y 0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== reportes: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
