#!/usr/bin/env python3
"""
pruebas/e2e.py — Prueba de extremo a extremo con Playwright + Google Chrome.

Uso:
    python3 pruebas/e2e.py            # prueba index.html y dist/index.html
    python3 pruebas/e2e.py index      # solo index.html
    python3 pruebas/e2e.py dist       # solo dist/index.html (correr antes: node build.js)

Recorrido (SPEC §7): cliente nuevo con dirección y teléfono → producto nuevo con
2 tamaños × 3 sabores → recibir mercancía → venta de 3 líneas con pago parcial en
efectivo → recibo 3″ y 4″ (+ firma) → pago del saldo y recibo de pago → asignar a
camión y marcar entregado (+ hoja de ruta y lista de carga) → anular otra venta y
comprobar inventario → exportar respaldo, borrar todo, restaurar → recargar y
comprobar que todo persiste → regreso de Star PassPRNT → impresión por navegador
→ capturas de cada pantalla en 1194×834, 834×1194 y 390×844 → 0 errores de consola.
"""
import os, sys, json, re
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
from pos_ayuda import elegir_metodo
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAPTURAS = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAPTURAS, exist_ok=True)
VISTAS = {"horizontal": (1194, 834), "vertical": (834, 1194), "telefono": (390, 844)}
PANTALLAS = ["inicio", "pos", "ventas", "clientes", "clientes/nuevo", "catalogo", "inventario", "inventario/movimientos",
             "inventario/faltantes", "inventario/recursos", "entregas", "pagos", "config"]


class Prueba:
    def __init__(self, nombre, url, navegador):
        self.nombre, self.url = nombre, url
        self.errores, self.pasos = [], 0
        self.ctx = navegador.new_context(viewport={"width": 1194, "height": 834}, accept_downloads=True)
        # Desde la 1.2 la sincronización exige HTTPS: en file:// la apagamos para probar la app sola
        self.ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
        rutas_fotos(self.ctx)
        self.pg = self.ctx.new_page()
        self.pg.on("console", lambda m: self.errores.append("consola %s: %s" % (m.type, m.text)) if m.type in ("error", "warning") else None)
        self.pg.on("pageerror", lambda e: self.errores.append("error de página: %s" % e))
        # Las navegaciones a starpassprnt:// no son "requests": se ven por CDP
        self.navegaciones = []
        cdp = self.ctx.new_cdp_session(self.pg)
        cdp.send("Page.enable")
        cdp.on("Page.frameRequestedNavigation", lambda e: self.navegaciones.append(e["url"]))

    # ---------- ayudas ----------
    def paso(self, texto):
        self.pasos += 1
        print("  %2d. %s" % (self.pasos, texto), flush=True)

    def captura(self, nombre):
        self.pg.wait_for_timeout(250)
        self.pg.screenshot(path=os.path.join(CAPTURAS, "%s-%s.png" % (self.nombre, nombre)))

    def ir(self, ruta):
        self.pg.evaluate("r => { location.hash = '#/' + r }", ruta)
        self.pg.wait_for_timeout(200)

    def ev(self, js, *args):
        return self.pg.evaluate(js, *args)

    def modal(self):
        return self.pg.locator(".modal").last

    def boton_modal(self, texto):
        self.modal().locator(".modal-pie button", has_text=texto).click()

    def esperar_guardado(self):
        self.pg.wait_for_function("() => LP.datos.estado() === 'guardado'", timeout=5000)

    def existencias(self, vid):
        return self.ev("v => LP.datos.variante(v).variante.existencias", vid)

    # ---------- recorrido ----------
    def correr(self):
        pg = self.pg
        pg.goto(self.url)
        pg.wait_for_selector("body.listo", timeout=15000)
        self.paso("App abierta (%s)" % self.ev("() => LP.datos.motor()"))
        assert self.ev("() => LP.datos.ventas().length") == 0, "Al empezar no debe haber ventas"
        self.captura("01-inicio-vacio")

        # 1) Cliente nuevo
        self.ir("clientes/nuevo")
        pg.fill("#cf-nombre", "Bodega Prueba E2E")
        pg.fill("#cf-contacto", "Ramón")
        pg.fill("#cf-telefono", "(215) 555 0142")
        pg.fill("#cf-direccion", "100 Market St")
        pg.fill("#cf-cp", "19106")
        pg.select_option("#cf-zona", "Norte")
        pg.select_option("#cf-tipo", "Deli / Bodega")
        pg.fill("#cf-avisoChofer", "Tocar el timbre")
        pg.locator('input[name="diasFijos"][value="1"]').check()
        self.captura("02-cliente-form")
        pg.click("#cf-guardar")
        pg.wait_for_function("() => location.hash.indexOf('#/clientes/CL-') === 0")
        expect(pg.locator(".ficha-datos")).to_contain_text("215-555-0142")
        expect(pg.locator(".ficha-datos")).to_contain_text("100 Market St")
        cliente_id = pg.evaluate("() => location.hash.split('/')[2]")
        self.paso("Cliente nuevo %s con dirección y teléfono 215-555-0142" % cliente_id)
        self.captura("03-cliente-ficha")

        # 2) Producto nuevo 2 tamaños × 3 sabores
        self.ir("catalogo/nuevo")
        pg.fill("#pf-nombre", "Jugo Prueba E2E")
        pg.select_option("#pf-cat", "Jugos y tés")
        pg.check("#pf-soda")
        for t in ["16 oz", "1 L"]:
            pg.locator("#pf-tamanos input").fill(t)
            pg.locator("#pf-tamanos input").press("Enter")
        for s in ["Mango", "Piña", "Uva"]:
            pg.locator("#pf-sabores input").fill(s)
            pg.locator("#pf-sabores input").press("Enter")
        pg.click("button[data-a=combinar]")
        filas = pg.locator("#pf-var .var-tarjeta")   # cada presentación es una tarjeta
        expect(filas).to_have_count(6)
        for i in range(6):
            pg.locator('#pf-var [data-i="%d"][data-k="precio"]' % i).fill("12.50" if i < 3 else "18.75")
            pg.locator('#pf-var [data-i="%d"][data-k="unidades"]' % i).fill("12")
        # costo + precio sugerido en la primera
        pg.locator('#pf-var [data-i="0"][data-k="costo"]').fill("10.00")
        pg.locator('#pf-var button[data-a=sugerido][data-i="0"]').click()
        assert pg.locator('#pf-var [data-i="0"][data-k="precio"]').input_value() == "11.89", "precio sugerido = costo + 1.89"
        self.captura("04-producto-form")
        pg.click("button[data-a=guardar]")
        pg.wait_for_function("() => /#\\/catalogo\\/P/.test(location.hash) || /#\\/catalogo\\/[a-z0-9-]+$/i.test(location.hash)")
        prod = self.ev("() => LP.datos.productos().filter(p => p.nombre === 'Jugo Prueba E2E')[0]")
        assert prod and len(prod["variantes"]) == 6, "producto con 6 variantes"
        self.paso("Producto nuevo con 2 tamaños × 3 sabores = %d variantes" % len(prod["variantes"]))
        v_mango = [v for v in prod["variantes"] if v["tamano"] == "16 oz" and v["sabor"] == "Mango"][0]["id"]
        self.captura("05-producto-ficha")

        # 3) Recibir mercancía
        self.ir("inventario")
        pg.click("#acciones-encabezado button[data-a=recibir]")
        pg.fill("#rm-nota", "Sun Wholesale, carrito #7")
        for busqueda, cajas in [("Jugo Prueba E2E 16 oz Mango", "40"), ("Coca-Cola Latas 12 oz Original", "100")]:
            pg.click("#rm-agregar")
            pg.fill("#ev-q", busqueda)
            pg.wait_for_timeout(300)
            self.modal().locator("[data-v]").first.click()
            pg.locator('#rm-lineas [data-k="cajas"]').last.fill(cajas)
        self.captura("06-recibir-mercancia")
        self.boton_modal("Guardar entrada")
        coca = self.ev("() => { const p = LP.datos.productos().filter(p => p.nombre === 'Coca-Cola')[0]; return p.variantes.filter(v => v.tamano.indexOf('Latas 12') === 0 && v.sabor === 'Original')[0].id }")
        assert self.existencias(v_mango) == 40 and self.existencias(coca) == 100, "existencias tras la entrada"
        self.paso("Mercancía recibida: 40 + 100 cajas")

        # 4) Venta de 3 líneas con pago parcial en efectivo
        self.ir("pos/nueva")
        pg.click("#pos-btn-cliente")
        pg.fill("#bc-q", "Bodega Prueba")
        pg.wait_for_timeout(300)
        self.modal().locator("[data-id]").first.click()
        expect(pg.locator("#pos-cliente")).to_contain_text("Bodega Prueba E2E")

        def agregar(buscar, nombre, tamano=None, sabor=None, teclas=None, precio=None):
            # lista plana: un renglón por presentación, se busca por nombre + tamaño + sabor
            pg.fill("#pos-q", " ".join(x for x in [buscar, tamano, sabor] if x))
            pg.wait_for_timeout(300)
            pg.locator(".renglon-var", has_text=nombre).first.click()
            m = self.modal()
            for t in (teclas or []):
                m.locator('.teclado button[data-k="%s"]' % t).click()
            if precio:
                m.locator("#sv-precio").fill(precio)
            self.boton_modal("Agregar al ticket")
            pg.wait_for_timeout(150)

        agregar("Jugo Prueba", "Jugo Prueba E2E", "16 oz", "Mango", ["5"])
        agregar("coca cola", "Coca-Cola", "Latas 12 oz", "Original", ["1", "0"])
        # tercera línea: producto sin precio → hay que escribirlo
        sin_precio = self.ev("() => { for (const p of LP.datos.productos()) { if (p.activo === false) continue; const v = p.variantes.filter(v => v.sinPrecio && v.activo !== false); if (v.length === p.variantes.length && p.variantes.length === 1) return p.nombre; } return null }")
        assert sin_precio, "hay algún producto sin precio en el catálogo"
        pg.fill("#pos-q", sin_precio)
        pg.wait_for_timeout(300)
        pg.locator(".renglon-var", has_text=sin_precio).first.click()
        expect(self.modal()).to_contain_text("no tiene precio")
        self.captura("07-pos-sin-precio")
        self.boton_modal("Agregar al ticket")       # sin precio: no debe agregar
        assert self.modal().is_visible(), "no se puede agregar sin precio"
        self.modal().locator("#sv-precio").fill("9.99")
        self.boton_modal("Agregar al ticket")
        pg.wait_for_timeout(200)
        expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(3)
        # quitar y deshacer
        pg.locator("#pos-lineas [data-a=quitar]").last.click()
        expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(2)
        pg.locator(".toast-deshacer").last.click()
        expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(3)
        total = self.ev("() => LP.datos.calcularVenta(LP.datos.meta('borradorPOS')).total")
        assert total == 5 * self.ev("v => LP.datos.variante(v).variante.precio", v_mango) + 10 * self.ev("v => LP.datos.variante(v).variante.precio", coca) + 999, "total en centavos"
        # el borrador sobrevive a recargar la página
        self.esperar_guardado()
        pg.reload(); pg.wait_for_selector("body.listo")
        self.ir("pos")
        expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(3)
        self.paso("Ticket con 3 líneas (una sin precio obligó a escribirlo); el borrador sobrevivió a recargar")
        elegir_metodo(pg, "Efectivo")
        pg.fill("#pos-recibido", "100.00")
        expect(pg.locator("#pos-cambio")).to_contain_text("Pago parcial")
        expect(pg.locator("#t-total")).to_have_text(re.compile(r"\$[\d,]+\.\d\d"))
        self.captura("08-pos-ticket")
        pg.click("#pos-cobrar")
        pg.wait_for_selector(".modal #vp-papel")
        venta = self.ev("() => LP.datos.ventas().filter(v => v.tipo === 'venta')[0]")
        assert venta["ticket"] == 25370, "primer ticket 25370 (es %s)" % venta["ticket"]
        assert self.ev("id => LP.datos.saldoVenta(LP.datos.venta(id))", venta["id"]) == total - 10000
        assert self.existencias(v_mango) == 35 and self.existencias(coca) == 90
        self.paso("Venta #25370 guardada: total %s, pagado $100.00, inventario descontado" % self.ev("t => LP.util.dinero(t)", total))
        expect(pg.locator("#vp-papel")).to_contain_text("25370")
        for t in ("Imprimir", "Firma", "Nueva venta"):
            expect(self.modal().locator(".modal-pie button", has_text=t)).to_have_count(1)
        assert pg.locator("#vp-papel").get_attribute("data-cols") == "42"
        self.captura("09-recibo-3pulgadas")
        self.modal().locator("[data-papel='4']").click()
        assert pg.locator("#vp-papel").get_attribute("data-cols") == "60"
        self.captura("10-recibo-4pulgadas")
        self.paso("Vista previa del recibo en 3″ (42 col.) y 4″ (60 col.)")
        # Firma
        self.boton_modal("Firma")
        cv = pg.locator("#fi-lienzo")
        caja = cv.bounding_box()
        pg.mouse.move(caja["x"] + 40, caja["y"] + caja["height"] / 2)
        pg.mouse.down()
        for i in range(1, 12):
            pg.mouse.move(caja["x"] + 40 + i * 30, caja["y"] + caja["height"] / 2 + (25 if i % 2 else -25))
        pg.mouse.up()
        pg.fill("#fi-nombre", "Ramón")
        self.boton_modal("Confirmar firma")
        pg.wait_for_selector(".modal #vp-papel")
        assert self.ev("id => !!LP.datos.venta(id).firma", venta["id"]), "firma guardada"
        expect(pg.locator("#vp-papel img")).to_have_count(1)
        self.captura("11-recibo-con-firma")
        self.paso("Firma capturada y visible en el recibo")
        self.boton_modal("Cerrar")

        # 5) Registrar pago del saldo → recibo de pago
        pg.click("button[data-a=pago]")
        self.modal().locator("[data-monto=saldo]").click()
        self.captura("12-registrar-pago")
        self.boton_modal("Guardar pago")
        pg.wait_for_selector(".modal #vp-papel")
        expect(pg.locator("#vp-papel")).to_contain_text("RECIBO DE PAGO")
        self.captura("13-recibo-pago")
        assert self.ev("id => LP.datos.estadoPago(LP.datos.venta(id))", venta["id"]) == "Pagado"
        self.paso("Pago del saldo %s y recibo de pago; venta Pagada" % self.ev("() => LP.datos.pagos()[1].recibo"))
        self.boton_modal("Cerrar")

        # 6) Entregas: asignar a camión y marcar entregado
        fecha = venta["entrega"]["fecha"]
        self.ir("entregas?fecha=" + fecha)
        parada = pg.locator('.parada[data-v="%s"]' % venta["id"])
        parada.locator("select[data-a-cambio=camion]").select_option("CAM-1")
        pg.wait_for_timeout(200)
        parada = pg.locator('[data-camion="CAM-1"] .parada[data-v="%s"]' % venta["id"])
        expect(parada).to_have_count(1)
        parada.locator("button[data-a=estado][data-e=en_camino]").click()
        pg.wait_for_timeout(150)
        pg.locator('.parada[data-v="%s"] button[data-a=entregado]' % venta["id"]).click()
        pg.fill("#me-quien", "Ramón")
        self.boton_modal("Marcar entregado")
        expect(pg.locator('.parada[data-v="%s"]' % venta["id"])).to_contain_text("Entregado")
        assert self.ev("id => LP.datos.venta(id).entrega.estado", venta["id"]) == "entregado"
        self.captura("14-entregas")
        pg.locator('[data-camion="CAM-1"] button[data-a=ruta]').click()
        expect(pg.locator("#vp-papel")).to_contain_text("HOJA DE RUTA")
        self.captura("15-hoja-de-ruta")
        self.boton_modal("Cerrar")
        pg.locator('[data-camion="CAM-1"] button[data-a=carga]').click()
        expect(pg.locator("#vp-papel")).to_contain_text("LISTA DE CARGA")
        self.modal().locator("[data-papel='4']").click()
        self.captura("16-lista-de-carga-4pulgadas")
        self.boton_modal("Cerrar")
        self.paso("Asignada al Camión 1, En camino → Entregado; hoja de ruta y lista de carga")

        # 7) Otra venta y anularla → inventario vuelve
        antes = self.existencias(coca)
        self.ir("pos/nueva")
        pg.fill("#pos-q", "coca cola latas 12 oz original")
        pg.wait_for_timeout(300)
        pg.locator(".renglon-var", has_text="Coca-Cola").first.click()
        self.modal().locator('.teclado button[data-k="7"]').click()
        self.boton_modal("Agregar al ticket")
        elegir_metodo(pg, "Crédito")
        pg.click("#pos-cobrar")
        pg.wait_for_selector(".modal #vp-papel")
        self.boton_modal("Cerrar")
        v2 = self.ev("() => LP.datos.ventas().filter(v => v.ticket === 25371)[0].id")
        assert self.existencias(coca) == antes - 7
        pg.click("button[data-a=anular]")
        pg.fill("#anular-motivo", "Prueba e2e")
        self.boton_modal("Sí, anular")
        expect(pg.locator(".aviso-caja.peligro")).to_contain_text("ANULADA")
        assert self.existencias(coca) == antes, "inventario devuelto al anular"
        assert self.ev("id => LP.datos.venta(id).estado", v2) == "anulada"
        self.captura("17-venta-anulada")
        self.paso("Venta #25371 anulada: el inventario volvió a %d cajas" % antes)

        # Imprimir con Star PassPRNT desde la vista previa, con un clic de verdad. Se hace en una
        # pestaña aparte: en Chrome de escritorio el aviso "¿abrir starpassprnt?" deja esa pestaña
        # sin responder a más toques (en el iPad, Safari pasa directo a la app PassPRNT).
        pg2 = self.ctx.new_page()
        pg2.on("pageerror", lambda e: self.errores.append("error de página (pestaña 2): %s" % e))
        navs = []
        cdp2 = self.ctx.new_cdp_session(pg2)
        cdp2.send("Page.enable")
        cdp2.on("Page.frameRequestedNavigation", lambda e: navs.append(e["url"]))
        pg2.goto(pg.url.split("#")[0] + "#/ventas/" + venta["id"] + "?recibo=1")
        pg2.wait_for_selector(".modal #vp-papel")
        pg2.locator(".modal").last.locator(".modal-pie button", has_text="Imprimir").click()
        for _ in range(30):
            if any(u.startswith("starpassprnt://") for u in navs): break
            pg2.wait_for_timeout(100)
        url = [u for u in navs if u.startswith("starpassprnt://")]
        assert url, "Imprimir no navegó a starpassprnt://"
        u = urlparse(url[0])
        q = parse_qs(u.query)
        assert u.scheme == "starpassprnt" and u.netloc == "v1" and u.path == "/print/nopreview", url[0][:80]
        assert q["size"] == ["576"] and q["cut"] == ["partial"] and q["popup"] == ["enable"], q.keys()
        assert "25370" in q["html"][0] and q["html"][0].startswith("<!DOCTYPE html>")
        assert "lp_doc=venta" in q["back"][0] and q["back"][0].startswith("file://")
        # Sin la app PassPRNT instalada, a los 2.5 s se ofrece imprimir por el navegador
        expect(pg2.locator(".modal").last).to_contain_text("No se abrió Star PassPRNT", timeout=6000)
        pg2.screenshot(path=os.path.join(CAPTURAS, "%s-12b-passprnt-no-instalada.png" % self.nombre))
        pg2.close()
        self.paso("Botón Imprimir → starpassprnt://v1/print/nopreview?html=…&size=576&cut=partial&back=… (sin la app, ofrece el navegador)")

        # 8) PassPRNT: URL bien formada y regreso con error / éxito
        url = self.ev("""id => { const x = LP.impresion.preparar({tipo:'venta', id}, '3');
                    return LP.recibo.urlPassPRNT(LP.recibo.html(x.lineas, {puntos:576, cols:42}), {puntos:576, back:'file:///x/index.html?lp_doc=a', corte:'partial'}) }""", venta["id"])
        assert url.startswith("starpassprnt://v1/print/nopreview?html=") and "&size=576" in url and "&back=" in url and "&cut=partial" in url
        self.esperar_guardado()
        base = pg.url.split("#")[0].split("?")[0]
        pg.goto(base + "?lp_doc=venta~%s~~&lp_papel=3&lp_volver=%s&passprnt_code=5&passprnt_message=PRINTER_OFFLINE" % (venta["id"], "/ventas/" + venta["id"]))
        pg.wait_for_selector("body.listo")
        expect(self.modal()).to_contain_text("fuera de línea")
        expect(self.modal().locator("button", has_text="Reintentar")).to_have_count(1)
        assert "passprnt_code" not in pg.url and pg.url.endswith("#/ventas/" + venta["id"]), "URL limpia: " + pg.url
        self.captura("18-passprnt-error")
        self.boton_modal("Cerrar")
        pg.goto(base + "?lp_doc=venta~%s~~&lp_volver=/inicio&passprnt_code=0&passprnt_message=SUCCESS" % venta["id"])
        pg.wait_for_selector("body.listo")
        expect(pg.locator(".toast")).to_contain_text("Impreso")
        self.paso("Star PassPRNT: URL correcta; regreso con error (Reintentar) y con éxito (Impreso ✓)")

        # 9) Impresora del sistema (página de prueba): el recibo se inserta en la página y se llama a window.print()
        self.ev("() => LP.impresionSistema.guardar({ metodo: 'sistema', papel: '80' })")
        self.ir("config/impresora")
        pg.locator("#sec-impresora button[data-a=prueba]").click()
        expect(pg.locator("#vp-papel")).to_contain_text("PAGINA DE PRUEBA")
        self.captura("19-pagina-de-prueba")
        self.ev("""() => { window.__impresiones = 0;
                  window.print = () => { const c = document.getElementById('lp-impresion-sistema'); if (c && /PAGINA DE PRUEBA/.test(c.textContent)) window.__impresiones++; }; }""")
        self.boton_modal("Imprimir")
        pg.wait_for_function("() => window.__impresiones > 0", timeout=5000)
        self.ev("() => window.dispatchEvent(new Event('afterprint'))")
        self.ev("() => LP.impresionSistema.guardar({ metodo: 'passprnt' })")
        self.paso("Impresora del sistema: la página de prueba se inserta en la página y se llama a window.print()")
        self.boton_modal("Cerrar")

        # 10) Respaldo: exportar, borrar todo, restaurar
        self.ir("config/respaldo")
        with pg.expect_download() as d:
            pg.locator("#sec-respaldo button[data-a=exportar]").click()
        ruta = os.path.join("/tmp", "respaldo-%s.json" % self.nombre)
        d.value.save_as(ruta)
        datos = json.load(open(ruta))
        assert len(datos["datos"]["ventas"]) == 2 and len(datos["datos"]["pagos"]) == 2
        with pg.expect_download() as d2:
            pg.locator('#sec-respaldo button[data-csv="clientes"]').click()
        assert "Bodega Prueba E2E" in open(d2.value.path(), encoding="utf-8-sig").read()
        self.ir("config/borrar")
        pg.locator("#sec-borrar button[data-a=borrar]").click()
        self.boton_modal("Continuar")
        pg.fill("#bt-confirma", "BORRAR")
        self.boton_modal("Borrar todo")
        pg.wait_for_timeout(300)
        assert self.ev("() => LP.datos.ventas().length") == 0 and self.ev("() => LP.datos.cliente('%s')" % cliente_id) is None
        self.ir("config/respaldo")
        pg.locator("#cr-archivo").set_input_files(ruta)
        self.modal().locator('input[value="reemplazar"]').check()
        self.boton_modal("Restaurar")
        self.boton_modal("Sí, reemplazar")
        pg.wait_for_timeout(300)
        assert self.ev("() => LP.datos.ventas().length") == 2
        self.paso("Respaldo .json y CSV descargados; Borrar todo (escribiendo BORRAR); restaurado")

        # 11) Recargar: todo persiste
        self.esperar_guardado()
        pg.reload(); pg.wait_for_selector("body.listo")
        c = self.ev("id => LP.datos.cliente(id)", cliente_id)
        assert c and c["telefono"] == "215-555-0142" and c["direccion"] == "100 Market St"
        assert len(self.ev("() => LP.datos.productos().filter(p => p.nombre === 'Jugo Prueba E2E')[0].variantes")) == 6
        assert self.ev("() => LP.datos.ventas().length") == 2 and self.ev("() => LP.datos.pagos().length") == 2
        assert self.existencias(v_mango) == 35 and self.existencias(coca) == 90
        assert self.ev("id => LP.datos.venta(id).entrega.estado", venta["id"]) == "entregado"
        assert self.ev("() => LP.datos.config().numeracion.proximoTicket") == 25372
        self.paso("Después de recargar: cliente, producto, ventas, pagos, existencias, entrega y numeración intactos")

        # 12) Demo para que las capturas tengan datos
        self.ir("config/demo")
        pg.locator("#sec-demo button[data-a=cargar]").click()
        pg.wait_for_timeout(300)
        self.esperar_guardado()

        # 13) Capturas de todas las pantallas en 3 tamaños
        for vista, (w, h) in VISTAS.items():
            pg.set_viewport_size({"width": w, "height": h})
            for r in PANTALLAS + ["ventas/" + venta["id"], "clientes/" + cliente_id, "catalogo/" + prod["id"]]:
                self.ir(r)
                pg.wait_for_timeout(150)
                nombre = re.sub(r"[^a-z0-9]+", "_", r.split("?")[0].lower())[:40]
                pg.screenshot(path=os.path.join(CAPTURAS, "%s-%s-%s.png" % (self.nombre, vista, nombre)), full_page=False)
                # nada se sale de la pantalla a lo ancho
                ancho = self.ev("() => document.documentElement.scrollWidth")
                if ancho > w + 1:
                    self.errores.append("desborde horizontal en %s (%s): %dpx > %dpx" % (r, vista, ancho, w))
            # modal del POS en cada tamaño
            self.ir("pos")
            pg.fill("#pos-q", "coca")
            pg.wait_for_timeout(300)
            pg.locator(".renglon-var", has_text="Coca-Cola").first.click()
            self.modal().locator("#sv-cajas").wait_for()
            pg.screenshot(path=os.path.join(CAPTURAS, "%s-%s-pos_selector.png" % (self.nombre, vista)))
            self.modal().locator(".modal-x").click()
            self.ir("ventas/" + venta["id"] + "?recibo=1")
            pg.wait_for_selector(".modal #vp-papel")
            pg.screenshot(path=os.path.join(CAPTURAS, "%s-%s-recibo.png" % (self.nombre, vista)))
            self.modal().locator(".modal-x").click()
        self.paso("Capturas de %d pantallas × 3 tamaños" % (len(PANTALLAS) + 5))

        # 14) Errores de consola
        assert not self.errores, "Errores:\n  " + "\n  ".join(self.errores)
        self.paso("0 errores de consola")
        self.ctx.close()


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== %s ==" % rutas[c])
            pr = Prueba(c, "file://" + rutas[c], nav)
            try:
                pr.correr()
                print("  OK: %d pasos" % pr.pasos)
            except Exception as e:
                fallas += 1
                pr.captura("FALLA")
                print("  FALLA en el paso %d: %s" % (pr.pasos + 1, e))
                if pr.errores:
                    print("  Errores de consola:\n   " + "\n   ".join(pr.errores))
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d recorrido(s) con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
