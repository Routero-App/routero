#!/usr/bin/env python3
"""
pruebas/e2e_extra.py — Recorrido complementario (lo que no cubre e2e.py).
Uso: python3 pruebas/e2e_extra.py [index|dist]
Cotización → convertir en venta · editar venta · duplicar · precio especial del
cliente en el Punto de Venta · importar clientes CSV (mapeo + duplicados) ·
importar productos CSV · entrega "No entregado" → reponer otro día · sabores
sugeridos (aceptar / quitar / filtro) · filtro "Sin precio" · validación de
numeración · cambiar vendedor · 0 errores de consola.
"""
import os, sys
from playwright.sync_api import sync_playwright, expect
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas")


def correr(nombre, url, nav):
    errores, n = [], [0]
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    # Desde la 1.2 la sincronización exige HTTPS: en file:// la apagamos para probar la app sola
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
    rutas_fotos(ctx)
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))

    def paso(t):
        n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    def ir(r):
        pg.evaluate("r => { location.hash = '#/' + r }", r); pg.wait_for_timeout(200)
    def modal():
        return pg.locator(".modal").last
    def boton(t):
        modal().locator(".modal-pie button", has_text=t).click()
    ev = pg.evaluate

    pg.goto(url); pg.wait_for_selector("body.listo")
    coca = ev("() => LP.datos.productos().filter(p => p.nombre === 'Coca-Cola')[0].variantes.filter(v => v.tamano.indexOf('Latas 12') === 0 && v.sabor === 'Original')[0].id")

    def vender(cliente_busca, tipo="venta", metodo="Crédito", cajas="3"):
        ir("pos/nueva")
        if cliente_busca:
            pg.click("#pos-btn-cliente"); pg.fill("#bc-q", cliente_busca); pg.wait_for_timeout(250)
            modal().locator("[data-id]").first.click()
        if tipo == "cotizacion":
            pg.click("[data-tipo=cotizacion]")
        pg.fill("#pos-q", "coca cola latas 12 oz original"); pg.wait_for_timeout(250)
        pg.locator(".renglon-var", has_text="Coca-Cola").first.click()
        for k in cajas:
            modal().locator('.teclado button[data-k="%s"]' % k).click()
        boton("Agregar al ticket")
        if tipo == "venta":
            pg.locator("#pos-metodos [data-m=%s]" % metodo).click()
        pg.click("#pos-cobrar")
        pg.wait_for_selector(".modal #vp-papel")
        boton("Cerrar")
        return ev("() => location.hash.split('/')[2]")

    # 1) Precio especial del cliente → sale en el Punto de Venta
    ir("clientes/CL-1001")
    pg.click("button[data-a=precio]")
    pg.fill("#ev-q", "Coca-Cola Latas 12 oz Original"); pg.wait_for_timeout(250)
    modal().locator("[data-v]").first.click()
    pg.fill("#pe-precio", "15.00")
    boton("Guardar precio")
    expect(pg.locator(".tarjeta", has_text="Precios especiales")).to_contain_text("$15.00")
    ir("pos/nueva")
    pg.click("#pos-btn-cliente"); pg.fill("#bc-q", "Olney"); pg.wait_for_timeout(250)
    modal().locator("[data-id]").first.click()
    pg.fill("#pos-q", "coca cola latas 12 oz original"); pg.wait_for_timeout(250)
    pg.locator(".renglon-var", has_text="Coca-Cola").first.click()
    assert modal().locator("#sv-precio").input_value() == "15.00"
    expect(modal()).to_contain_text("Precio especial")
    boton("Agregar al ticket")
    expect(pg.locator("#pos-lineas")).to_contain_text("Precio especial")
    pg.locator("#acciones-encabezado [data-a=vaciar]").click(); boton("Sí, vaciar")
    paso("Precio especial del cliente aplicado y marcado en el Punto de Venta")

    # 2) Cotización → convertir en venta
    cot = vender("Arabe", tipo="cotizacion")
    v = ev("id => LP.datos.venta(id)", cot)
    assert v["tipo"] == "cotizacion" and v["ticket"] is None and v["cotizacion"].startswith("COT-")
    assert ev("v => LP.datos.variante(v).variante.existencias", coca) == 0
    pg.click("a[href^='#/pos/convertir/']")
    pg.wait_for_timeout(300)
    expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(1)
    pg.locator("#pos-metodos [data-m=Crédito]").click()
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel"); boton("Cerrar")
    nueva = ev("() => location.hash.split('/')[2]")
    assert ev("id => LP.datos.venta(id).ticket", nueva) == 25370
    assert ev("id => LP.datos.venta(id).convertidaA", cot) == nueva
    paso("Cotización %s sin número ni inventario → convertida en ticket #25370" % v["cotizacion"])

    # 3) Editar la venta (sin pagos ni entrega): mismo número, inventario corregido
    ir("ventas/" + nueva)
    pg.click("a[href^='#/pos/editar/']"); pg.wait_for_timeout(300)
    expect(pg.locator("#titulo")).to_contain_text("Editar ticket #25370")
    pg.locator("#pos-lineas [data-campo=cajas]").fill("8")
    pg.locator("#pos-lineas [data-campo=cajas]").dispatch_event("change")
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel"); boton("Cerrar")
    assert ev("id => LP.datos.venta(id).ticket", nueva) == 25370
    assert ev("id => LP.datos.cajasVenta(LP.datos.venta(id))", nueva) == 8
    assert ev("v => LP.datos.variante(v).variante.existencias", coca) == -8
    paso("Venta editada: sigue #25370, 8 cajas, inventario corregido")

    # 4) Duplicar como venta nueva
    ir("ventas/" + nueva)
    pg.click("a[href^='#/pos/duplicar/']"); pg.wait_for_timeout(300)
    expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).to_have_count(1)
    pg.locator("#acciones-encabezado [data-a=vaciar]").click(); boton("Sí, vaciar")
    paso("Duplicar carga las mismas líneas en una venta nueva")

    # 5) No entregado → reponer otro día
    fecha = ev("id => LP.datos.venta(id).entrega.fecha", nueva)
    ir("entregas?fecha=" + fecha)
    pg.locator('.parada[data-v="%s"] button[data-a=no-entregado]' % nueva).click()
    pg.fill("#ne-nota", "Estaba cerrado")
    nueva_fecha = ev("() => document.getElementById('ne-fecha').value")
    boton("Reponer ese día")
    e = ev("id => LP.datos.venta(id).entrega", nueva)
    assert e["fecha"] == nueva_fecha and e["estado"] == "pendiente" and "cerrado" in e["nota"]
    paso("No entregado → repuesto el %s como pendiente" % nueva_fecha)

    # 6) Importar clientes desde CSV con mapeo y duplicados
    csv = "Nombre,Dirección,Teléfono,CP,Zona,Último pedido,Días sin pedir,Día fijo,Estado,Frecuencia,Hora para llamar,Forma de contacto\n" \
          "Deli Nuevo,55 Oak St,2155550199,19120,norte,10/30/2026,13,Martes,Activo,Semanal,10 am,WhatsApp\n" \
          "Pizzaria Oeste,200 Avenida Oeste,,,Norte,,,,,,,\n" \
          ",Sin nombre,,,,,,,,,,\n"
    ruta = "/tmp/clientes-%s.csv" % nombre
    open(ruta, "w", encoding="utf-8").write(csv)
    ir("config/importar-clientes")
    pg.locator("#im-archivo").set_input_files(ruta)
    pg.wait_for_selector("#im-importar")
    expect(pg.locator("#im-paso3")).to_contain_text("1 nuevos")
    expect(pg.locator("#im-paso3")).to_contain_text("Duplicado")
    pg.screenshot(path=os.path.join(CAP, "%s-extra-importar-clientes.png" % nombre))
    pg.click("#im-importar"); boton("Importar")
    c = ev("() => LP.datos.clientes().filter(c => c.nombre === 'Deli Nuevo')[0]")
    assert c and c["telefono"] == "215-555-0199" and c["zona"] == "Norte" and c["diasFijos"] == [2] and c["formaContacto"] == "WhatsApp"
    paso("Importados clientes desde CSV (1 nuevo, 1 duplicado saltado, 1 con error)")

    # 6b) 600 clientes con las columnas EXACTAS de la hoja; "Día fijo" como "Lunes, Jueves" o "miercoles"
    import time
    dias = ["Lunes, Jueves", "miercoles", "Martes", "viernes", "Lunes y Miércoles", ""]
    filas = ["Nombre,Dirección,Teléfono,CP,Zona,Último pedido,Días sin pedir,Día fijo,Estado,Frecuencia,Hora para llamar,Forma de contacto"]
    for i in range(600):
        filas.append('Negocio %03d,"%d N %d St",267555%04d,191%02d,%s,11/%02d/2026,%d,"%s",%s,Semanal,9 am,Llamada' %
                     (i, 100 + i, i % 60 + 1, i, i % 50, ["Norte", "Sur", "West", "Noreste"][i % 4], i % 28 + 1, i % 30, dias[i % len(dias)], ["Activo", "En Pausa"][i % 2]))
    ruta = "/tmp/clientes600-%s.csv" % nombre
    open(ruta, "w", encoding="utf-8").write("\n".join(filas) + "\n")
    ir("config/importar-clientes")
    t0 = time.time()
    pg.locator("#im-archivo").set_input_files(ruta)
    pg.wait_for_selector("#im-importar")
    t_vista = time.time() - t0
    expect(pg.locator("#im-paso3")).to_contain_text("600 nuevos")
    t0 = time.time()
    pg.click("#im-importar"); boton("Importar")
    pg.wait_for_function("() => LP.datos.clientes().filter(c => /^Negocio \\d{3}$/.test(c.nombre)).length === 600")
    t_imp = time.time() - t0
    d = ev("() => { const c = n => LP.datos.clientes().filter(x => x.nombre === n)[0].diasFijos; return [c('Negocio 000'), c('Negocio 001'), c('Negocio 003'), c('Negocio 004'), c('Negocio 005')] }")
    assert d == [[1, 4], [3], [5], [1, 3], []], d
    t0 = time.time()
    ir("clientes")
    pg.wait_for_selector("#c-tabla tr[data-id]")
    t_lista = time.time() - t0
    filas_pintadas = pg.locator("#c-tabla tr[data-id]").count()
    assert filas_pintadas <= 50, "la lista se pinta por páginas"
    t0 = time.time()
    pg.fill("#c-q", "negocio 123")
    pg.wait_for_function("() => { const f = document.querySelectorAll('#c-tabla tr[data-id]'); return f.length > 0 && f.length < 50 && [...f].some(x => x.textContent.indexOf('Negocio 123') >= 0) }")
    t_busca = time.time() - t0
    assert t_vista < 3 and t_imp < 3 and t_lista < 1.5 and t_busca < 1.5, (t_vista, t_imp, t_lista, t_busca)
    paso("600 clientes del CSV de la hoja: vista previa %.2fs, importar %.2fs, lista %.2fs (%d filas pintadas, por páginas), búsqueda %.2fs; 'Lunes, Jueves'→[1,4], 'miercoles'→[3]" % (t_vista, t_imp, t_lista, filas_pintadas, t_busca))

    # 7) Importar productos desde CSV
    csv = "Categoría,Producto,Tamaño,Sabor,Unidades,Precio,Notas\nSnacks,Chips Prueba CSV,2 oz,Queso,48,19.99,\nSnacks,Chips Prueba CSV,2 oz,Picante,48,,\n"
    ruta = "/tmp/productos-%s.csv" % nombre
    open(ruta, "w", encoding="utf-8").write(csv)
    ir("config/importar-productos")
    pg.locator("#im-archivo").set_input_files(ruta)
    pg.wait_for_selector("#im-importar")
    pg.click("#im-importar"); boton("Importar")
    p = ev("() => LP.datos.productos().filter(p => p.nombre === 'Chips Prueba CSV')[0]")
    assert p and len(p["variantes"]) == 2 and p["variantes"][1]["sinPrecio"] is True and p["variantes"][0]["precio"] == 1999
    paso("Importado producto desde CSV con 2 variantes (una sin precio)")

    # 8) Sabores sugeridos: filtro, aceptar uno, quitar todos
    ir("catalogo")
    pg.click("[data-esp=sinprecio]"); pg.wait_for_timeout(200)
    expect(pg.locator("#li-res")).to_contain_text("Precio por definir")
    pg.click("[data-esp=sugeridos]"); pg.wait_for_timeout(200)
    pid = ev("() => LP.datos.productos().filter(p => p.variantes.some(v => v.sugerido && v.activo !== false))[0].id")
    if pid:
        ir("catalogo/" + pid)
        antes = ev("id => LP.datos.producto(id).variantes.filter(v => v.sugerido && v.activo !== false).length", pid)
        pg.locator("button[data-a=aceptar]").first.click()
        assert ev("id => LP.datos.producto(id).variantes.filter(v => v.sugerido && v.activo !== false).length", pid) == antes - 1
        if antes > 1:
            pg.locator("button[data-a=quitar-todos]").click(); boton("Quitar todos")
            pg.wait_for_timeout(200)
            assert ev("id => LP.datos.producto(id).variantes.filter(v => v.sugerido && v.activo !== false).length", pid) == 0
        pg.screenshot(path=os.path.join(CAP, "%s-extra-sugeridos.png" % nombre))
        paso("Sugeridos: filtro, Aceptar uno y Quitar todos (%d)" % antes)
    else:
        paso("Sugeridos: la semilla no trae variantes sugeridas (sin probar)")

    # 9) Numeración: no deja poner un ticket menor al último usado
    ir("config/numeracion")
    pg.fill("#cn-ticket", "25000")
    pg.locator("#sec-numeracion [data-g]").click()
    expect(modal()).to_contain_text("último usado")
    boton("Entendido")
    paso("Numeración: no acepta un próximo ticket menor al último usado")

    # 10) Cambiar vendedor desde la barra lateral
    pg.click("#vendedor-actual")
    modal().locator("[data-v='Danny']").click()
    assert ev("() => LP.datos.config().vendedorActual") == "Danny"
    expect(pg.locator("#vendedor-actual")).to_contain_text("Danny")
    paso("Vendedor actual cambiado a Danny")

    # 11) Botón atrás del navegador
    ir("ventas"); ir("clientes")
    pg.go_back(); pg.wait_for_timeout(200)
    assert pg.evaluate("location.hash") == "#/ventas"
    paso("Botón atrás funciona con la navegación por #")

    # 12) Lista plana de presentaciones (Parte A)
    ir("pos/nueva")
    pg.wait_for_selector("#pos-resultados .renglon-var")
    nren = pg.locator("#pos-resultados .renglon-var").count()
    assert 0 < nren <= 60, "renglones en pantalla: %d" % nren
    total = ev("() => LP.datos.productos().reduce((s, p) => s + p.variantes.filter(v => v.activo !== false && p.activo !== false).length, 0)")
    cuenta = pg.locator("#li-cuenta").inner_text(); assert str(total) in cuenta, (cuenta, total)
    paso("Lista plana: %d renglones en pantalla de %d presentaciones" % (nren, total))
    pg.select_option("#li-orden", "precioAsc"); pg.wait_for_timeout(200)
    precios = ev("() => [...document.querySelectorAll('#pos-resultados .renglon-var')].map(e => e.querySelector('.negrita').textContent)")
    nums = [float(x.replace("$", "").replace(",", "").replace("Desde", "").strip()) for x in precios if x.replace("$", "").replace(",", "").replace("Desde", "").strip().replace(".", "").isdigit()]
    assert nums == sorted(nums) and len(nums) > 5, nums[:10]
    pg.select_option("#li-orden", "precioDesc"); pg.wait_for_timeout(200)
    p2 = ev("() => [...document.querySelectorAll('#pos-resultados .renglon-var')].map(e => e.querySelector('.negrita').textContent)")
    n2 = [float(x.replace("$", "").replace(",", "").replace("Desde", "").strip()) for x in p2 if x.replace("$", "").replace(",", "").replace("Desde", "").strip().replace(".", "").isdigit()]
    assert n2 == sorted(n2, reverse=True) and n2[0] >= n2[-1]
    paso("Orden por precio ascendente y descendente")
    pg.select_option("#li-orden", "vendidos"); pg.wait_for_timeout(200)
    primero = pg.locator("#pos-resultados .renglon-var").first
    expect(primero).to_contain_text("en 30 días")
    expect(primero).to_contain_text("Coca-Cola")
    paso("Orden por más vendidos: arriba lo vendido en los últimos 30 días")
    pg.select_option("#li-orden", "categoria")
    pg.locator("#li-cats [data-cat]", has_text="Snacks").first.click() if pg.locator("#li-cats [data-cat]", has_text="Snacks").count() else pg.locator("#li-cats [data-cat]").nth(2).click()
    pg.wait_for_timeout(200)
    cat_sel = ev("() => document.querySelector('#li-cats .activo').textContent")
    cats_vistas = set(ev("() => [...document.querySelectorAll('#pos-resultados .renglon-var .crece .sub')].map(e => e.textContent)"))
    assert all(cat_sel in c for c in cats_vistas), (cat_sel, list(cats_vistas)[:3])
    paso("Filtro por categoría (%s): solo renglones de esa categoría" % cat_sel)
    pg.reload(); pg.wait_for_selector("body.listo"); ir("pos/nueva"); pg.wait_for_selector("#li-cats")
    assert ev("() => document.querySelector('#li-cats .activo').textContent") == cat_sel
    paso("El filtro se recuerda al recargar")
    pg.locator("#li-cats [data-cat='']").click()
    pg.locator("#li-agrupar").click(); pg.wait_for_timeout(200)
    assert pg.locator("#pos-resultados .renglon-var").count() == 0
    pg.fill("#pos-q", "coca cola"); pg.wait_for_timeout(300)
    assert pg.locator("#pos-resultados .tarjeta-producto").count() >= 1
    pg.locator("#pos-resultados .tarjeta-producto", has_text="Coca-Cola").first.click()
    expect(modal()).to_contain_text("1. Tamaño"); boton("Cancelar")
    paso("Agrupar por producto: vuelve la vista por producto (tamaño → sabor)")
    pg.locator("#li-agrupar").click(); pg.fill("#pos-q", ""); pg.wait_for_timeout(300)
    assert pg.locator("#pos-resultados .renglon-var").count() > 0
    paso("Desagrupar: vuelve la lista plana")
    ir("catalogo"); pg.wait_for_selector("#k-q")
    if pg.locator("[data-esp].activo").count(): pg.locator("[data-esp].activo").click()   # el filtro especial se recuerda
    pg.wait_for_selector("#k-montaje .renglon-var")
    pg.fill("#k-q", "coca cola latas 12 original"); pg.wait_for_timeout(300)
    pg.locator("#k-montaje .renglon-var").first.click(); pg.wait_for_timeout(400)
    expect(pg.locator(".var-tarjeta.resaltada")).to_have_count(1)
    paso("Catálogo: tocar un renglón abre el editor con esa presentación resaltada")
    t0 = ev("() => { LP.lista.invalidar(); const t = performance.now(); LP.lista.filas(Object.assign(LP.lista.leerPrefs('x'), {orden:'az'}), 'coca'); return performance.now() - t }")
    assert t0 < 100, t0
    paso("Filtrado y orden: %.0f ms" % t0)

    assert not errores, "Errores de consola: %s" % errores
    paso("0 errores de consola")
    ctx.close()


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": os.path.join(RAIZ, "index.html"), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== extra: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav)
                print("  OK")
            except Exception as e:
                fallas += 1; print("  FALLA: %s" % e)
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
