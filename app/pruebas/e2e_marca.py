#!/usr/bin/env python3
"""
pruebas/e2e_marca.py — Parte B: personalización por empresa (Playwright + Chrome).
Uso: python3 pruebas/e2e_marca.py [index|dist]
1) Instalación nueva y vacía: asistente completo (empresa, colores, logo; catálogo vacío;
   zonas/camiones/vendedores) → agregar 1 producto → vender → el logo sale en el recibo.
2) Cambio de colores y logo desde Configuración, visibles en la barra (y aviso de contraste).
3) Una instalación con datos de La Popular arranca idéntica: mismo color, mismo nombre, sin asistente.
"""
import os, sys, struct, zlib, tempfile
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
from pos_ayuda import elegir_metodo
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAP, exist_ok=True)


def png(ruta, w=300, h=100, color=(200, 30, 30)):
    fila = b"\x00" + bytes(color) * w
    datos = zlib.compress(fila * h)
    def trozo(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    open(ruta, "wb").write(b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + trozo(b"IDAT", datos) + trozo(b"IEND", b""))


def nuevo(nav, con_asistente, errores):
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true;" + ("" if con_asistente else " window.LP_SIN_ASISTENTE = true;"))
    rutas_fotos(ctx)
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    return ctx, pg


def correr(nombre, url, nav):
    n = [0]
    errores = []
    tmp = tempfile.mkdtemp(prefix="logo-")
    logo = os.path.join(tmp, "logo.png"); png(logo)

    def paso(t):
        n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)

    # ---------- 1) instalación nueva: asistente ----------
    ctx, pg = nuevo(nav, True, errores)
    ev = pg.evaluate
    def ir(r):
        pg.evaluate("r => { location.hash = '#/' + r }", r); pg.wait_for_timeout(200)
    def modal():
        return pg.locator(".modal").last
    pg.goto(url); pg.wait_for_selector("body.listo")
    pg.wait_for_selector("#as-tipo-generica"); pg.click("#as-tipo-generica"); pg.click("#as-sig")
    pg.wait_for_selector("#as-nombre")
    assert ev("() => LP.datos.productos().length") == 0
    texto = pg.locator("body").inner_text()
    assert "Popular" not in texto and "Philadelphia" not in texto, "no debe verse la marca de La Popular"
    paso("Instalación vacía: se abre el asistente y no aparece nada de La Popular")
    pg.screenshot(path=os.path.join(CAP, "%s-marca-asistente-1.png" % nombre))

    pg.fill("#as-nombre", "Distribuidora Sol")
    pg.fill("#as-tel", "555 010 2030"); pg.fill("#as-ciudad", "Miami"); pg.fill("#as-estado", "FL")
    pg.fill("#as-c1", "#0B3D2E"); pg.fill("#as-c2", "#C2410C")
    pg.locator("#as-logo").set_input_files(logo)
    pg.wait_for_selector("#as-logo-vista img")
    # vista previa en vivo en la barra (detrás del asistente)
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(11, 61, 46)"
    assert ev("() => document.querySelector('.marca-nombre').textContent") == "DISTRIBUIDORA SOL"
    paso("Paso 1: nombre, colores y logo con vista previa en vivo")
    # contraste: un color claro avisa y propone uno que sí cumple
    pg.fill("#as-c1", "#FFEE00")
    expect(pg.locator("#as-avisos")).to_contain_text("casi no se lee")
    pg.locator("#as-avisos [data-sug=principal]").click()
    sug = pg.input_value("#as-c1")
    assert ev("(c) => LP.marca.contraste(c, '#FFFFFF') >= 4.5", sug), sug
    pg.fill("#as-c1", "#0B3D2E")
    paso("Aviso de contraste AA con sugerencia (%s) y vuelta al color elegido" % sug)
    pg.click("#as-sig")

    pg.wait_for_selector("[data-modulo]"); pg.click("#as-sig")
    pg.wait_for_selector("#as-op-vacio")
    pg.screenshot(path=os.path.join(CAP, "%s-marca-asistente-2.png" % nombre))
    pg.click("#as-op-vacio"); pg.click("#as-sig")
    pg.wait_for_selector(".modal", state="detached")
    c = ev("() => LP.datos.config()")
    assert c["empresa"]["nombre"] == "Distribuidora Sol" and c["marca"]["colorPrincipal"] == "#0B3D2E" and c["marca"]["ciudad"] == "Miami"
    assert c["vendedores"] == [] and c["zonas"] == [] and c["camiones"] == []
    assert c["marca"]["logo"].startswith("data:image/") and c["marca"]["logoEnRecibo"] is True
    assert ev("() => LP.datos.asistentePendiente()") is False
    assert ev("() => document.title") == "Distribuidora Sol · Ventas"
    paso("Cuatro pasos: marca, módulos y catálogo vacío; no se crean vendedores, zonas ni camiones")
    pg.screenshot(path=os.path.join(CAP, "%s-marca-inicio.png" % nombre))

    # no vuelve a aparecer al recargar
    pg.wait_for_timeout(600)
    pg.reload(); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(400)
    assert pg.locator("#as-nombre").count() == 0 and ev("() => LP.datos.config().empresa.nombre") == "Distribuidora Sol"
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(11, 61, 46)"
    paso("Al recargar: sin asistente y con la marca aplicada desde el arranque")

    # catálogo vacío → agregar 1 producto → vender
    ir("catalogo")
    expect(pg.locator("#li-res")).to_contain_text("No hay productos")
    ir("catalogo/nuevo")
    pg.fill("#pf-nombre", "Agua Sol")
    pg.click("button[data-a=agregar-una]")
    pg.locator('#pf-var [data-i="0"][data-k="tamano"]').fill("500 ml")
    pg.locator('#pf-var [data-i="0"][data-k="unidades"]').fill("24")
    pg.locator('#pf-var [data-i="0"][data-k="precio"]').fill("7.50")
    pg.click("button[data-a=guardar]")
    pg.wait_for_function("() => /#\\/catalogo\\/P/.test(location.hash)")
    assert ev("() => LP.datos.productos().length") == 1
    ir("pos/nueva")
    pg.fill("#pos-q", "agua sol"); pg.wait_for_timeout(300)
    pg.locator(".renglon-var", has_text="Agua Sol").first.click()
    modal().locator('.teclado button[data-k="4"]').click()
    modal().locator(".modal-pie button", has_text="Agregar al ticket").click()
    elegir_metodo(pg, "Efectivo")
    pg.click("#pos-cobrar")
    pg.wait_for_selector(".modal #vp-papel")
    expect(pg.locator("#vp-papel")).to_contain_text("Distribuidora Sol")
    assert pg.locator("#vp-papel img").count() == 1, "el logo sale en el encabezado del recibo"
    assert "Popular" not in pg.locator("#vp-papel").inner_text()
    assert ev("() => LP.datos.ventas()[0].total") == 3000
    pg.screenshot(path=os.path.join(CAP, "%s-marca-recibo.png" % nombre))
    paso("Catálogo vacío → producto nuevo → venta de 4 cajas ($30.00); recibo con nombre y logo de la empresa")
    modal().locator(".modal-x").click()

    # ---------- 2) cambiar colores y logo en Configuración ----------
    ir("config/empresa")
    pg.wait_for_selector("#ce-c1")
    pg.fill("#ce-c1", "#1D3557"); pg.fill("#ce-c2", "#E63946")
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(29, 53, 87)"
    pg.fill("#ce-corto", "Sol")
    pg.locator("#ce-logo").set_input_files(logo)
    pg.wait_for_selector("#ce-logo-vista img")
    pg.locator("#sec-empresa [data-g]").click()
    pg.wait_for_timeout(300)
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(29, 53, 87)"
    assert ev("() => document.querySelector('.marca-nombre').textContent") == "SOL"
    assert pg.locator("#marca-logo").count() == 1
    assert ev("() => getComputedStyle(document.documentElement).getPropertyValue('--acento').trim()") == "#E63946"
    # sin guardar, la vista previa se deshace al salir
    pg.fill("#ce-c1", "#000000"); ir("inicio"); pg.wait_for_timeout(300)
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(29, 53, 87)"
    paso("Configuración → Empresa: colores, nombre corto y logo cambian la barra; lo no guardado se deshace")

    # impuesto con nombre editable
    ir("config/impuestos")
    expect(pg.locator("#sec-impuestos")).to_contain_text("Cobrar impuesto a bebidas por onza")
    assert "Philadelphia" not in pg.locator("#sec-impuestos").inner_text()
    pg.fill("#cx-sodan", "Impuesto Bebidas FL"); pg.locator("#sec-impuestos [data-g]").click()
    ir("pos/nueva"); expect(pg.locator("#pos-totales")).to_contain_text("Impuesto Bebidas FL")
    paso("Impuesto a bebidas por onza: nombre editable, sin textos de Philadelphia")
    # cliente nuevo toma ciudad y estado de la marca
    ir("clientes/nuevo"); assert pg.input_value("#cf-ciudad") == "Miami" and pg.input_value("#cf-estado") == "FL"
    paso("Cliente nuevo: ciudad y estado salen de la marca (Miami, FL)")
    ctx.close()

    # ---------- 3) instalación con datos de La Popular ----------
    ctx, pg = nuevo(nav, False, errores)
    ev = pg.evaluate
    pg.goto(url); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(500)
    assert pg.locator("#as-nombre").count() == 0
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(18, 38, 63)"
    assert ev("() => document.querySelector('.marca-nombre').textContent") == "LA POPULAR"
    assert ev("() => document.querySelector('.marca-sub').textContent") == "DISTRIBUIDOR MAYORISTA"
    assert ev("() => document.title") == "La Popular · Ventas"
    assert ev("() => document.documentElement.style.cssText") == "" or "--barra" not in ev("() => document.documentElement.style.cssText")
    assert ev("() => getComputedStyle(document.documentElement).getPropertyValue('--acento').trim()") == "#C0520A"   # naranja de fábrica oscurecido por accesibilidad (texto blanco ≥ 4.5:1); el de marca #F0761E sigue en la configuración
    assert ev("() => LP.datos.config().empresa.nombre") == "La Popular Distribuidora"
    assert ev("() => LP.datos.productos().length") > 100
    assert pg.locator("#marca-logo").count() == 0
    paso("Instalación con datos de La Popular: #12263F / #F0761E, \"LA POPULAR\", título y catálogo igual que antes, sin asistente")
    # segunda apertura (datos ya guardados): también igual
    pg.wait_for_timeout(800)
    pg.reload(); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(300)
    assert ev("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(18, 38, 63)" and pg.locator("#as-nombre").count() == 0
    assert ev("() => document.querySelector('.marca-nombre').textContent") == "LA POPULAR"
    paso("Al reabrir sigue igual")
    ctx.close()

    assert not errores, "Errores de consola: %s" % errores
    paso("0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== marca: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                fallas += 1; print("  FALLA: %s" % e)
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
