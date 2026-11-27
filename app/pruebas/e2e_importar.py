#!/usr/bin/env python3
"""
pruebas/e2e_importar.py — Importar CSV (Configuración → Importar clientes / productos) en Chrome con Playwright.
Como e2e_campos.py: TODAS las llamadas a Supabase van a un servidor falso en memoria; cualquier otra petición se bloquea.
Uso: python3 pruebas/e2e_importar.py [index|dist]
Casos: plantilla descargable (con los campos personalizados activos) · comilla sin cerrar = error claro · archivo con BOM, CRLF, separador ;,
       comillas con salto de línea y líneas en blanco: números de fila reales · vista previa con errores por fila · "Descargar errores" (CSV con
       fila + motivo) · modo actualizar · Deshacer desde el aviso y desde la pantalla · solo con permiso · productos por sku · 5 000 filas con
       progreso, cancelar y sin congelar la pantalla · 0 errores de consola y 0 peticiones a otros servidores.
"""
import os, sys, re
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
INGLES = 'window.LP_IDIOMA_INICIAL = "en";'
CAMPOS = ("() => { LP.datos.config().personalizacion = { v: 1, campos: { clientes: [{ id: 'fabcd1', etiqueta: 'Credit limit', tipo: 'numero', requerido: false, activo: true }], "
          "productos: [] } }; LP.pers.refrescar(); }")
BIG = int(os.environ.get("IMP_N", "5000"))


def ir(pg, ruta, selector):
    pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_selector(selector)


def subir(pg, nombre, texto):
    pg.set_input_files("#im-archivo", files=[{"name": nombre, "mimeType": "text/csv", "buffer": texto if isinstance(texto, bytes) else texto.encode("utf-8")}])


def confirmar(pg):
    pg.click("#capa-modales .btn-primario, #capa-modales .btn-peligro")


def toast(pg):
    return pg.inner_text("#toasts")


def espera_toast(pg, texto, t=15000):
    pg.wait_for_function("t => document.getElementById('toasts').innerText.includes(t)", arg=texto, timeout=t)


def clientes_por(pg, patron):
    return pg.evaluate("p => LP.datos.clientes().filter(c => new RegExp(p).test(c.nombre)).map(c => ({ nombre: c.nombre, direccion: c.direccion, telefono: c.telefono, campos: c.campos || null }))", patron)


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    falso = L.Falso({"dueno@x.com": {"clave": "clave1234", "nombre": "Dora Owner"}}, {"dueno@x.com": [dict(M1, rol="dueno")]})
    errores = []

    ctx, pg = L.nuevo(nav, falso, INGLES)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    pg.evaluate(CAMPOS)

    # ---- 1) plantilla ----
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    with pg.expect_download() as d: pg.click("#im-plantilla")
    cab = open(d.value.path(), encoding="utf-8", newline="").read().lstrip("\ufeff").split("\r\n")[0].split(",")
    assert cab[0] == "Name" and "Address" in cab and cab[-1] == "Credit limit", cab
    ir(pg, "#/config/importar-productos", "#im-archivo")
    with pg.expect_download() as d: pg.click("#im-plantilla")
    cabp = open(d.value.path(), encoding="utf-8", newline="").read().lstrip("\ufeff").split("\r\n")[0].split(",")
    assert "Category" in cabp and "SKU" in cabp, cabp
    paso("Plantilla de clientes (con el campo personalizado «Credit limit») y de productos (con SKU)")

    # ---- 2) comilla sin cerrar ----
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    subir(pg, "mala.csv", 'Name,Address\nUno,Calle 1\nDos,"Calle sin cerrar\nTres,Calle 3\n')
    pg.wait_for_selector("#im-aviso .aviso-caja")
    expect(pg.locator("#im-aviso")).to_contain_text("Line 3: a quotation mark is opened and never closed")
    assert pg.locator("#im-importar").count() == 0 and pg.locator("#im-paso2 select").count() == 0, "no se ofrece importar un archivo roto"
    paso("Una comilla sin cerrar se avisa con su línea y no importa nada (no se traga el resto en silencio)")

    # ---- 3) BOM + CRLF + ';' + salto entre comillas + línea en blanco + errores ----
    txt = ("\ufeffName;Address;Phone;Credit limit\r\n"
           "Alfa;\"1 Main St\nApt 2\";215-555-0001;100\r\n"        # líneas 2-3
           "\r\n"                                                   # 4 en blanco
           "Beta;2 Main St;215-555-0002;mucho\r\n"                  # 5: número inválido
           "Gamma;3 Main St;215-555-0003;\"1,500\"\r\n"             # 6
           ";4 Main St;;\r\n")                                      # 7: sin nombre
    subir(pg, "clientes.csv", txt)
    pg.wait_for_selector("#im-importar")
    assert pg.locator('select[data-k="cp:fabcd1"]').evaluate("s => s.options[s.selectedIndex].textContent") == "Credit limit"
    prev = pg.inner_text("#im-paso3")
    assert "2 new" in prev and "2 with errors (skipped)" in prev, prev[:300]
    filas = pg.evaluate("() => [...document.querySelectorAll('#im-paso3 tbody tr')].map(tr => [tr.cells[0].textContent, tr.cells[2].textContent])")
    assert [f[0] for f in filas] == ["2", "5", "6", "7"], filas
    assert "Invalid value in column Credit limit." in filas[1][1] and "No name" in filas[3][1], filas
    pg.screenshot(path=os.path.join(CAP, "%s-importar-vista.png" % nombre))
    paso("BOM, CRLF, separador ;, comillas con salto de línea y línea en blanco: filas 2, 5, 6, 7 (números físicos del archivo) con su motivo")

    # ---- 4) archivo de errores ----
    with pg.expect_download() as d: pg.click("#im-errores")
    err = open(d.value.path(), encoding="utf-8", newline="").read().lstrip("\ufeff").split("\r\n")
    assert err[0] == "Name,Address,Phone,Credit limit,Row,Reason", err[0]
    assert err[1].startswith("Beta,2 Main St,215-555-0002,mucho,5,") and "Credit limit" in err[1], err[1]
    assert err[2].startswith(",4 Main St,,,7,") and "No name" in err[2], err[2]
    paso("«Download errors»: CSV con las filas malas tal como venían + Row + Reason")

    # ---- 5) importar: con errores la pantalla se queda con el resultado ----
    pg.click("#im-importar"); confirmar(pg); pg.wait_for_selector("#im-resultado")
    expect(pg.locator("#im-resultado")).to_contain_text("2 added, 0 updated, 0 skipped as duplicates, 2 with errors.")
    assert pg.locator("#im-resultado #im-errores").count() == 1
    cs = clientes_por(pg, "^(Alfa|Gamma|Beta)$")
    assert sorted(c["nombre"] for c in cs) == ["Alfa", "Gamma"], cs
    assert [c for c in cs if c["nombre"] == "Alfa"][0]["direccion"] == "1 Main St\nApt 2" and [c for c in cs if c["nombre"] == "Gamma"][0]["campos"] == {"fabcd1": 1500}, cs
    expect(pg.locator("#im-ultima")).to_contain_text("Last import")
    paso("Importar: 2 nuevos, 2 con error; el resultado queda en pantalla con «Download errors» y la tarjeta «Last import»")

    # ---- 6) modo actualizar + deshacer desde el aviso ----
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    subir(pg, "act.csv", "Name,Address,Phone,Credit limit\nalfa,1 main st\nApt 2,215-555-9999,\nDelta,5 Main St,215-555-0005,7\nGamma,3 Main St,,\n".replace("1 main st\nApt 2", '"1 main st\nApt 2"'))
    pg.wait_for_selector("#im-importar")
    prev = pg.inner_text("#im-paso3"); assert "1 new" in prev and "2 duplicates" in prev and "to update" not in prev, prev[:300]
    pg.select_option("#im-modo", "actualizar"); pg.wait_for_function("() => document.querySelector('#im-paso3').innerText.includes('2 to update')")
    pg.click("#im-importar"); confirmar(pg); pg.wait_for_selector("#c-tabla")       # sin errores: vuelve a la lista con el aviso
    espera_toast(pg, "1 added, 2 updated")
    alfa = clientes_por(pg, "^Alfa$")[0]; assert alfa["telefono"] == "215-555-9999" and alfa["campos"] == {"fabcd1": 100}, alfa
    assert len(clientes_por(pg, "^Delta$")) == 1
    pg.click("#toasts .toast-deshacer"); espera_toast(pg, "Import undone")
    alfa = clientes_por(pg, "^Alfa$")[0]; assert alfa["telefono"] == "215-555-0001", alfa
    assert clientes_por(pg, "^Delta$") == [] and len(clientes_por(pg, "^Gamma$")) == 1, "solo se deshace la última importación"
    paso("Modo «Update»: 1 nuevo + 2 actualizados; «Undo» del aviso restaura el teléfono y quita lo creado, sin tocar la importación anterior")

    # ---- 7) deshacer desde la pantalla + permisos ----
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    assert pg.locator("#im-deshacer").count() == 0, "ya no hay nada que deshacer"
    subir(pg, "tres.csv", "Name,Address,Phone\nEpsilon,6 Main St,215-555-0006\n"); pg.wait_for_selector("#im-importar")
    pg.click("#im-importar"); confirmar(pg); pg.wait_for_selector("#c-tabla")
    ir(pg, "#/config/importar-clientes", "#im-deshacer")
    pg.evaluate("() => LP.permisos.poner({ rol: 'vendedor', empresaId: 'e-1', usuarioId: 'u', nombre: 'V' })")
    ir(pg, "#/clientes", "#c-tabla"); pg.evaluate("() => { location.hash = '#/config/importar-clientes' }"); pg.wait_for_timeout(400)
    assert pg.locator("#im-archivo").count() == 0, "el vendedor no llega a la pantalla de importar"
    rech = pg.evaluate("() => LP.importar.deshacer().then(() => 'ok', e => e.message)"); assert "permission" in rech, rech
    assert pg.evaluate("() => LP.importar.puedeDeshacer('clientes')") is False and len(clientes_por(pg, "^Epsilon$")) == 1
    pg.evaluate("() => LP.permisos.poner({ rol: 'despacho', empresaId: 'e-1', usuarioId: 'u', nombre: 'D' })")
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    assert pg.locator("#im-deshacer").count() == 1, "el despacho (config:importar + clientes:editar) puede deshacer una importación de clientes"
    assert pg.evaluate("() => LP.importar.puedeDeshacer('productos')") is False, "pero no la de productos (no edita el catálogo)"
    pg.evaluate("() => LP.permisos.poner({ rol: 'dueno', empresaId: 'e-1', usuarioId: 'u', nombre: 'D' })")
    ir(pg, "#/config/importar-productos", "#im-archivo"); ir(pg, "#/config/importar-clientes", "#im-deshacer")
    pg.click("#im-deshacer"); confirmar(pg); espera_toast(pg, "Import undone")
    assert clientes_por(pg, "^Epsilon$") == []; pg.wait_for_timeout(300); assert pg.locator("#im-deshacer").count() == 0, pg.inner_text("#im-ultima")
    paso("Deshacer desde la pantalla: oculto y rechazado sin permiso; con permiso quita lo importado")

    # ---- 8) productos: sku, actualizar y deshacer ----
    ir(pg, "#/config/importar-productos", "#im-archivo")
    subir(pg, "p.csv", "Category,Product,Size,Flavor,Units,Price,SKU\nSnacks,Chips CSV,2 oz,Queso,48,19.99,CHIP-Q\nSnacks,Chips CSV,2 oz,Picante,48,,CHIP-P\n")
    pg.wait_for_selector("#im-importar"); pg.click("#im-importar"); confirmar(pg)
    espera_toast(pg, "2 added, 0 updated"); pg.wait_for_selector("#nav-lateral .nav-item")
    pg.wait_for_function("() => LP.datos.productos().some(p => p.nombre === 'Chips CSV')")
    p = pg.evaluate("() => LP.datos.productos().filter(p => p.nombre === 'Chips CSV')[0].variantes.map(v => [v.sku, v.precio, v.sinPrecio])")
    assert p == [["CHIP-Q", 1999, False], ["CHIP-P", 0, True]], p
    ir(pg, "#/config/importar-productos", "#im-archivo")
    subir(pg, "p2.csv", "Category,Product,Size,Flavor,Price,SKU\nSnacks,Nombre distinto,9 oz,Otro,25.00,chip-q\n")
    pg.wait_for_selector("#im-importar"); assert "1 duplicates" in pg.inner_text("#im-paso3") or "1 duplicates (skipped)" in pg.inner_text("#im-paso3")
    pg.select_option("#im-modo", "actualizar"); pg.wait_for_function("() => document.querySelector('#im-paso3').innerText.includes('1 to update')")
    pg.click("#im-importar"); confirmar(pg); espera_toast(pg, "0 added, 1 updated")
    q = pg.evaluate("() => LP.datos.productos().filter(p => p.nombre === 'Chips CSV')[0].variantes.map(v => [v.sku, v.precio, v.tamano])")
    assert q[0][1] == 2500 and q[0][2] == "9 oz" and len(q) == 2, q
    pg.click("#toasts .toast-deshacer"); espera_toast(pg, "Import undone")
    q = pg.evaluate("() => LP.datos.productos().filter(p => p.nombre === 'Chips CSV')[0].variantes.map(v => [v.precio, v.tamano])")
    assert q[0] == [1999, "2 oz"], q
    ir(pg, "#/config/importar-productos", "#im-archivo")      # la anterior (alta de Chips) ya no es deshacible: solo la última
    assert pg.locator("#im-deshacer").count() == 0
    paso("Productos: el sku encuentra la presentación aunque el nombre cambie; actualizar y Undo restauran precio y tamaño")

    # ---- 9) muchas filas: progreso, cancelar, sin congelar ----
    filas = ["Name,Address,Phone"] + ["Masivo %d,%d Big St,215-%03d-%04d" % (i, i, i % 1000, i) for i in range(BIG)]
    csv_big = ("\n".join(filas) + "\n").encode()
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    subir(pg, "grande.csv", csv_big); pg.wait_for_selector("#im-importar", timeout=60000)
    assert ("%d new" % BIG) in pg.inner_text("#im-paso3")
    pg.evaluate("() => { window.__gap = 0; let t = performance.now(); window.__tic = setInterval(() => { const a = performance.now(); window.__gap = Math.max(window.__gap, a - t); t = a }, 20) }")
    pg.click("#im-importar"); confirmar(pg); pg.wait_for_selector("#im-prog", timeout=5000)
    assert pg.locator("#im-cancelar").count() == 1
    pg.evaluate("() => document.getElementById('im-cancelar').click()"); pg.wait_for_selector("#im-resultado", timeout=60000)
    expect(pg.locator("#im-resultado")).to_contain_text("Import cancelled.")
    hechos = pg.evaluate("() => LP.datos.clientes().filter(c => /^Masivo \\d+$/.test(c.nombre)).length")
    assert 0 < hechos < BIG and hechos % 500 == 0, hechos
    expect(pg.locator("#im-ultima")).to_contain_text("%d added" % hechos)
    pg.click("#im-deshacer"); confirmar(pg); espera_toast(pg, "Import undone")
    assert pg.evaluate("() => LP.datos.clientes().filter(c => /^Masivo \\d+$/.test(c.nombre)).length") == 0
    assert pg.locator("#im-resultado").count() == 0, "tras Undo, la tarjeta de resultado de la importación cancelada ya no se muestra"
    paso("Cancelar a media importación: queda lo de los lotes ya guardados (%d de %d) y se deshace completo" % (hechos, BIG))
    subir(pg, "grande.csv", csv_big); pg.wait_for_selector("#im-importar", timeout=60000)
    pg.click("#im-importar"); confirmar(pg); pg.wait_for_selector("#c-tabla", timeout=120000)
    espera_toast(pg, "%d added" % BIG)
    gap = pg.evaluate("() => { clearInterval(window.__tic); return window.__gap }")
    assert pg.evaluate("() => LP.datos.clientes().filter(c => /^Masivo \\d+$/.test(c.nombre)).length") == BIG
    assert gap < 1500, "la pantalla se congeló %d ms" % gap
    paso("%d filas importadas por lotes con progreso; la pantalla nunca estuvo más de %d ms sin responder" % (BIG, gap))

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
            print("\n== importar: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
