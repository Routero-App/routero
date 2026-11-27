#!/usr/bin/env python3
"""
pruebas/e2e_bases.py — Bases de la empresa (salida y estacionamiento de los camiones), Playwright + Chrome.
Uso: python3 pruebas/e2e_bases.py [index|dist]
Recorrido (un solo dispositivo, sin login):
 1) Configuración → Bases: valida (nombre y dirección obligatorios, coordenadas de a dos), crea dos bases (una de salida y estacionamiento,
    otra solo de estacionamiento con coordenadas escritas) y marca las predeterminadas; sobrevive a recargar.
 2) Configuración → camiones: el camión ofrece sus bases; se le elige la de estacionamiento y otro camión queda con las predeterminadas.
 3) Modo chofer con paradas, en lista y por zona: tarjeta "Depart from" arriba y "Park at" abajo, con dirección, notas y enlace a Maps
    (por dirección o por las coordenadas escritas); el camión sin paradas no muestra nada; sin bases no sale nada extra.
 4) El chofer sin permiso no ve la sección Bases y nada pide la ubicación del aparato (geolocation no se usa).
"""
import os, sys
from playwright.sync_api import sync_playwright
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = L.RAIZ
CAP = L.CAP


def correr(nombre, url, nav):
    n = [0]; errores = []
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true;"
                        "window.__geo = 0; try { navigator.geolocation.getCurrentPosition = function(){ window.__geo++ }; navigator.geolocation.watchPosition = function(){ window.__geo++ }; } catch (e) {}")
    rutas_fotos(ctx)
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.goto(url); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")

    # sin bases: la ruta del chofer no cambia
    pg.evaluate("""() => {
      var f = LP.util.hoy(), cam = LP.datos.config().camiones[0].id, zs = LP.datos.config().zonas, cl = LP.datos.clientes();
      var p = LP.datos.productos()[0], v = p.variantes[0];
      [[cl[0], zs[zs.length - 1]], [cl[1], zs[0]]].forEach(function (x) {
        x[0].zona = x[1];
        LP.datos.registrarVenta({ tipo: "venta", clienteId: x[0].id, lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "Refresco de prueba", cajas: 2, precio: v.precio, unidades: v.unidades, oz: v.oz }],
          entrega: { fecha: f, camionId: cam } }, null);
      });
    }""")
    pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector("[data-ruta-vista]")
    assert pg.locator("[data-base-ruta]").count() == 0
    paso("Sin bases la ruta del chofer no muestra tarjetas extra")

    # 1) crear bases
    pg.evaluate("() => { location.hash = '#/config/bases' }"); pg.wait_for_selector("#sec-bases [data-bs-agregar]")
    assert "Bases" in pg.locator("#sec-bases h3").inner_text()
    pg.click("[data-bs-agregar]"); pg.wait_for_selector("#bs-n0")
    pg.click("[data-bs-guardar]")
    assert pg.locator("[data-base='0'] [data-error]").inner_text() != "", "una base vacía no se guarda"
    assert pg.evaluate("() => LP.datos.config().bases.length") == 0
    pg.fill("#bs-n0", "Main Warehouse"); pg.fill("#bs-d0", "100 Main St, Camden NJ"); pg.fill("#bs-t0", "Gate code 1234, opens 6am")
    pg.check("#bs-te0"); pg.check("#bs-ds0"); pg.check("#bs-de0")
    pg.fill("#bs-la0", "39.9"); pg.click("[data-bs-guardar]")
    assert "go together" in pg.locator("[data-base='0'] [data-error]").inner_text(), pg.locator("[data-base='0'] [data-error]").inner_text()
    pg.fill("#bs-la0", ""); pg.click("[data-bs-guardar]"); pg.wait_for_timeout(200)
    assert pg.evaluate("() => LP.datos.config().bases.length") == 1
    pg.click("[data-bs-agregar]"); pg.wait_for_selector("#bs-n1")
    pg.fill("#bs-n1", "Night Lot"); pg.fill("#bs-d1", "9 Lot Rd, Camden NJ"); pg.uncheck("#bs-ts1"); pg.check("#bs-te1")
    pg.fill("#bs-la1", "39.925946"); pg.fill("#bs-lo1", "-75.11962")
    pg.check("#bs-de1")
    assert not pg.locator("#bs-de0").is_checked(), "una sola predeterminada de estacionamiento en pantalla"
    pg.click("[data-bs-guardar]"); pg.wait_for_timeout(200)
    b = pg.evaluate("() => LP.datos.config().bases.map(function (x) { return [x.nombre, x.tipos.join('+'), x.defectoSalida, x.defectoEstacionamiento, x.lat]; })")
    assert b == [["Main Warehouse", "salida+estacionamiento", True, False, None], ["Night Lot", "estacionamiento", False, True, 39.925946]], b
    paso("Configuración → Bases: valida, guarda dos bases y deja una predeterminada por tipo")
    pg.screenshot(path=os.path.join(CAP, "%s-bases-config.png" % nombre))
    pg.reload(); pg.wait_for_selector("body.listo"); pg.evaluate("() => { location.hash = '#/config/bases' }"); pg.wait_for_selector("#bs-n1")
    assert pg.input_value("#bs-n1") == "Night Lot" and pg.is_checked("#bs-de1") and pg.input_value("#bs-la1") == "39.925946"
    paso("Sobreviven a recargar la página")

    # 2) camiones
    pg.evaluate("() => { var c = LP.datos.config(); if (c.camiones.length < 2) { c.camiones.push({ id: LP.datos.nuevoId('CAM-'), nombre: 'Camión 2', capacidad: 300 }); LP.datos.guardarConfig(c); } }")
    pg.evaluate("() => { location.hash = '#/config/camiones' }"); pg.wait_for_selector('[data-bsal="0"]')
    assert "Company default: Main Warehouse" in pg.locator('[data-bsal="0"] option').first.inner_text()
    opts = pg.locator('[data-bpar="0"] option').all_inner_texts()
    assert "Night Lot" in opts and "Main Warehouse" in opts, opts
    assert "Night Lot" not in pg.locator('[data-bsal="0"] option').all_inner_texts(), "Night Lot no es base de salida"
    pg.select_option('[data-bpar="0"]', label="Main Warehouse"); pg.click("#sec-camiones [data-g]"); pg.wait_for_timeout(200)
    cam0 = pg.evaluate("() => { var c = LP.datos.config().camiones[0]; return [c.baseSalidaId || '', c.baseEstacionamientoId]; }")
    assert cam0[0] == "" and cam0[1] == pg.evaluate("() => LP.datos.config().bases[0].id"), cam0
    paso("Camiones: eligen su base de salida y de estacionamiento (vacío = la predeterminada de la empresa)")

    # 3) ruta del chofer
    for modo in ("lista", "zona"):
        pg.evaluate("() => { location.hash = '#/config/personalizar' }"); pg.wait_for_selector("#pz-guardar"); pg.click('[data-pz-tab="vistas"]')
        pg.select_option("#pz-ruta-modo", modo); pg.click("#pz-guardar"); pg.wait_for_timeout(300)
        pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector('[data-ruta-vista="%s"]' % modo)
        tj = pg.locator("[data-base-ruta]")
        assert tj.count() == 2, tj.count()
        sal, par = pg.locator('[data-base-ruta="salida"]'), pg.locator('[data-base-ruta="estacionamiento"]')
        assert "Depart from: Main Warehouse" in sal.inner_text() and "100 Main St, Camden NJ" in sal.inner_text() and "Gate code 1234" in sal.inner_text()
        assert "Park at: Main Warehouse" in par.inner_text(), par.inner_text()
        hs, hp = sal.locator("a").get_attribute("href"), par.locator("a").get_attribute("href")
        assert hs.startswith("https://www.google.com/maps/search/?api=1&query=100%20Main") and sal.locator("a").get_attribute("target") == "_blank", hs
        assert "Open in Maps" in sal.locator("a").inner_text()
        orden = pg.evaluate("() => { var r = document.querySelector('[data-ruta-vista]'); var k = [...r.children].map(function (e) { return e.hasAttribute('data-base-ruta') ? e.getAttribute('data-base-ruta') : e.hasAttribute('data-ruta-zona') ? 'zona' : e.classList.contains('parada') ? 'parada' : 'otro'; }); return k; }")
        assert orden[0] == "salida" and orden[-1] == "estacionamiento" and orden.count("parada") == 2, orden
        paso("Modo chofer (%s): 'Depart from' arriba y 'Park at' abajo con dirección, notas y enlace a Maps %s" % (modo, orden))
        pg.screenshot(path=os.path.join(CAP, "%s-bases-ruta-%s.png" % (nombre, modo)))
    # estacionamiento elegido con coordenadas: el enlace usa ese punto
    pg.evaluate("() => { var c = LP.datos.config(); c.camiones[0].baseEstacionamientoId = c.bases[1].id; LP.datos.guardarConfig(c); }")
    pg.evaluate("() => { location.hash = '#/entregas' }"); pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector('[data-base-ruta="estacionamiento"]')
    par = pg.locator('[data-base-ruta="estacionamiento"]')
    assert "Park at: Night Lot" in par.inner_text() and "query=39.925946%2C-75.11962" in par.locator("a").get_attribute("href"), par.locator("a").get_attribute("href")
    paso("Con coordenadas escritas por la empresa el enlace abre ese punto")

    # Evidencia de entrega: captura real de lienzo, guardado offline y recarga.
    parada = pg.locator('.parada[data-v]').first
    entrega_id = parada.get_attribute('data-v')
    firma_venta = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg=='
    pg.evaluate('(x) => { var v = LP.datos.venta(x.id); v.firma = x.firma; LP.datos.guardarVenta(v); return LP.datos.guardarAhora(); }', {'id': entrega_id, 'firma': firma_venta})
    ctx.set_offline(True)
    parada.locator('[data-a="entregado"]').click()
    pg.fill('#me-quien', 'Demo Receiver')
    pg.click('#me-firma'); pg.wait_for_selector('#fi-lienzo')
    caja = pg.locator('#fi-lienzo').bounding_box()
    assert caja and caja['width'] > 50 and caja['height'] > 30
    pg.mouse.move(caja['x'] + 20, caja['y'] + 20); pg.mouse.down()
    pg.mouse.move(caja['x'] + 80, caja['y'] + 40, steps=8); pg.mouse.up()
    pg.click('#fi-ok'); pg.wait_for_selector('#fi-lienzo', state='detached')
    pg.locator('.modal-capa').last.locator('[data-boton="1"]').click()
    pg.wait_for_selector('#me-quien', state='detached')
    evidencia = pg.evaluate('(id) => { var v = LP.datos.venta(id); return {firma: v.entrega.firma, receptor: v.entrega.recibidoPor, venta: v.firma, estado: v.entrega.estado}; }', entrega_id)
    assert evidencia['firma'].startswith('data:image/png;base64,') and evidencia['receptor'] == 'Demo Receiver'
    assert evidencia['venta'] == firma_venta and evidencia['estado'] == 'entregado'
    pg.reload(); pg.wait_for_selector('body.listo'); pg.wait_for_selector('[data-ruta-vista]')
    assert pg.evaluate('(id) => LP.datos.venta(id).entrega.firma', entrega_id) == evidencia['firma']
    pg.locator('[data-v="%s"] [data-a="ver-firma"]' % entrega_id).click()
    pg.wait_for_selector('.modal-capa img')
    assert pg.locator('.modal-capa img').get_attribute('src') == evidencia['firma']
    assert 'Demo Receiver' in pg.locator('.modal-capa').last.inner_text()
    pg.locator('.modal-capa').last.locator('[data-boton="0"]').click()
    ctx.set_offline(False)
    paso('Firma y receptor de entrega sobreviven offline y a recarga; visor disponible sin alterar firma de venta')

    # camión sin paradas
    pg.select_option("#en-camion-chofer", index=1); pg.wait_for_timeout(200)
    assert pg.locator("[data-base-ruta]").count() == 0, "un camión sin paradas no tiene ruta"
    paso("Un camión sin paradas no muestra tarjetas")

    # 4) permisos y GPS
    pg.evaluate("() => { LP.permisos.poner({ rol: 'chofer', empresaId: 'e', usuarioId: 'u', nombre: 'Chofer' }); }")
    assert pg.evaluate("() => LP.permisos.puede('config:bases')") is False
    assert pg.evaluate("() => LP.permisos.puedeRuta({ nombre: 'config', args: ['bases'] })") is False
    pg.evaluate("() => { LP.permisos.poner({ rol: 'despacho', empresaId: 'e', usuarioId: 'u', nombre: 'D' }); }")
    assert pg.evaluate("() => LP.permisos.puede('config:bases')") is True
    assert pg.evaluate("() => window.__geo") == 0, "nada pidió la ubicación del aparato"
    paso("Solo config:empresa / camiones:editar ven Bases; nada pidió el GPS del aparato")
    malos = [e for e in errores if "favicon" not in e]
    assert not malos, malos
    ctx.close()


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== bases: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
