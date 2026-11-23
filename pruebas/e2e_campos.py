#!/usr/bin/env python3
"""
pruebas/e2e_campos.py — Campos personalizados de clientes y productos (js/28-campos.js) en Chrome con Playwright.
Como e2e_reportes.py: TODAS las llamadas a Supabase van a un servidor falso en memoria; cualquier otra petición se bloquea.
Uso: python3 pruebas/e2e_campos.py [index|dist]
Casos: empresa nueva sin campos (formularios limpios) · el dueño define campos de clientes y productos en Settings → Custom fields
       (etiquetas atadas a sus controles, teclado, validar vacío/repetido, orden, quitar un campo aún sin guardar) y se sube a la empresa ·
       formulario de cliente (obligatorio, número, sí/no) y detalle · formulario de producto · CSV con una columna por campo activo ·
       desactivar y renombrar conservan los valores · importar CSV mapea la columna por su etiqueta · español ·
       otro dispositivo (vendedor / despacho) recibe los campos, edita valores de clientes, no configura ni edita el catálogo ·
       0 errores de consola y 0 peticiones a otros servidores.
"""
import json
import os, sys, re
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
INGLES = 'window.LP_IDIOMA_INICIAL = "en";'


def ir(pg, ruta, selector):
    pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_selector(selector)


def fila(pg, grupo, n):
    return pg.locator('[data-grupo="%s"] li.campo-fila' % grupo).nth(n)


def agregar(pg, grupo, nombre, tipo=None, requerido=False):
    pg.click('[data-grupo="%s"] [data-a="agregar"]' % grupo)
    # el campo nuevo recibe el foco para escribir su nombre enseguida
    assert pg.evaluate("() => document.activeElement.matches('input[data-e=etiqueta]')"), "el campo nuevo debe recibir el foco"
    pg.keyboard.type(nombre)
    n = pg.locator('[data-grupo="%s"] li.campo-fila' % grupo).count() - 1
    f = fila(pg, grupo, n)
    if tipo: f.locator("select[data-e=tipo]").select_option(tipo)
    if requerido: f.locator("input[data-e=requerido]").check()


def etiquetas(pg, grupo):
    return pg.evaluate("g => [...document.querySelectorAll('[data-grupo=\"' + g + '\"] input[data-e=etiqueta]')].map(i => i.value)", grupo)


def toast(pg):
    return pg.inner_text("#toasts")


def espera_toast(pg, texto):
    pg.wait_for_function("t => document.getElementById('toasts').innerText.includes(t)", arg=texto, timeout=5000)


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    usuarios = {"dueno@x.com": {"clave": "clave1234", "nombre": "Dora Owner"}, "vende@x.com": {"clave": "clave1234", "nombre": "Vera Seller"},
                "desp@x.com": {"clave": "clave1234", "nombre": "Dan Dispatch"}}
    falso = L.Falso(usuarios, {"dueno@x.com": [dict(M1, rol="dueno")], "vende@x.com": [dict(M1, rol="vendedor")], "desp@x.com": [dict(M1, rol="despacho")]})
    errores = []

    # ---- 1) dueño: empresa nueva, sin campos ----
    ctx, pg = L.nuevo(nav, falso, INGLES)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    assert pg.evaluate("() => LP.i18n.idioma()") == "en"
    pid = L.producto_real(pg)
    assert pg.evaluate("() => LP.campos.lista('clientes').length + LP.campos.lista('productos').length") == 0, "una empresa nueva no trae campos"
    ir(pg, "#/clientes/nuevo", "#cf-nombre")
    assert pg.locator(".campos-personalizados").count() == 0, "sin campos el formulario es el de siempre"
    ir(pg, "#/catalogo/" + pid, "#pf-nombre"); assert pg.locator(".campos-personalizados").count() == 0
    paso("Empresa nueva: ni listas ni secciones de campos personalizados en los formularios")

    # ---- 2) configurar ----
    ir(pg, "#/config/campos", "#campos-guardar")
    expect(pg.locator("#sec-campos h3")).to_have_text("Custom fields")
    assert pg.locator('a.chip[href="#/config/campos"]').count() == 1
    assert pg.locator("li.campo-fila").count() == 0 and "No custom fields yet." in pg.inner_text("#sec-campos")
    # guardar con un campo sin nombre avisa y deja el foco en él
    pg.click('[data-grupo="clientes"] [data-a="agregar"]'); pg.click("#campos-guardar")
    assert "Every field needs a name." in toast(pg), toast(pg)
    assert pg.evaluate("() => document.activeElement.matches('input[data-e=etiqueta]')")
    # quitar un campo que aún no se guardó
    fila(pg, "clientes", 0).locator('[data-a="quitar"]').click()
    assert pg.locator("li.campo-fila").count() == 0
    agregar(pg, "clientes", "Birthday")
    agregar(pg, "clientes", "Tax exempt", "sino")
    agregar(pg, "clientes", "Credit limit", "numero", requerido=True)
    agregar(pg, "productos", "Shelf life (days)", "numero")
    # nombre repetido (sin importar mayúsculas)
    agregar(pg, "clientes", "birthday")
    pg.click("#campos-guardar")
    assert "same name" in toast(pg), toast(pg)
    fila(pg, "clientes", 3).locator('[data-a="quitar"]').click()
    # orden: "Credit limit" sube dos lugares con el botón (teclado: Enter sobre el botón enfocado)
    fila(pg, "clientes", 2).locator('[data-a="subir"]').click()
    assert pg.evaluate("() => document.activeElement.getAttribute('data-a')") == "subir", "el foco se queda en el botón que se usó"
    pg.keyboard.press("Enter")
    assert etiquetas(pg, "clientes") == ["Credit limit", "Birthday", "Tax exempt"], etiquetas(pg, "clientes")
    assert fila(pg, "clientes", 0).locator('[data-a="subir"]').is_disabled() and fila(pg, "clientes", 2).locator('[data-a="bajar"]').is_disabled()
    # accesibilidad: cada control tiene una etiqueta propia (for/id) y los botones de ícono un nombre
    sin = pg.evaluate("""() => [...document.querySelectorAll('#sec-campos input, #sec-campos select')].filter(c => !(c.labels && c.labels.length)).map(c => c.outerHTML.slice(0, 80))""")
    assert not sin, sin
    nombres = pg.evaluate("() => [...document.querySelectorAll('#sec-campos button.btn-icono')].map(b => b.getAttribute('aria-label'))")
    assert all(nombres) and "Move Credit limit up" in nombres and "Move Birthday down" in nombres, nombres
    # el tipo de un campo ya guardado no se puede cambiar
    pg.screenshot(path=os.path.join(CAP, "%s-campos-config.png" % nombre))
    pg.click("#campos-guardar"); espera_toast(pg, "Custom fields saved.")
    assert fila(pg, "clientes", 0).locator("select[data-e=tipo]").is_disabled() and fila(pg, "clientes", 0).locator("select[data-e=tipo]").input_value() == "numero"
    subida = [c for c in falso.llamadas if c[1].endswith("routero_guardar_personalizacion")]
    assert subida, "se sube a la empresa"
    camp = subida[-1][2]["p_personalizacion"]["campos"]
    assert [x["etiqueta"] for x in camp["clientes"]] == ["Credit limit", "Birthday", "Tax exempt"] and [x["etiqueta"] for x in camp["productos"]] == ["Shelf life (days)"], camp
    assert camp["clientes"][0]["requerido"] is True and camp["clientes"][0]["tipo"] == "numero" and all(re.match(r"^f[a-z0-9]{3,15}$", x["id"]) for x in camp["clientes"]), camp
    ids = {x["etiqueta"]: x["id"] for x in camp["clientes"] + camp["productos"]}
    paso("Settings → Custom fields: agregar, quitar un campo sin guardar, orden, avisos de vacío/repetido, etiquetas atadas, teclado; se guarda y se sube a la empresa")

    # ---- 3) formulario y detalle del cliente ----
    ir(pg, "#/clientes/nuevo", "#cf-nombre")
    etq = pg.evaluate("() => [...document.querySelectorAll('.campos-personalizados label')].map(l => l.textContent)")
    assert etq == ["Credit limit", "Birthday", "Tax exempt"], etq
    assert pg.locator(".campos-personalizados label.obligatorio").count() == 1
    assert pg.evaluate("() => [...document.querySelectorAll('.campos-personalizados input, .campos-personalizados select')].every(c => c.labels.length === 1)")
    pg.fill("#cf-nombre", "Tienda Prueba"); pg.fill("#cf-telefono", "215-555-0142")
    pg.click("#cf-guardar")
    expect(pg.locator(".campos-personalizados .error-campo")).to_have_text("Credit limit is required.")
    assert pg.evaluate("() => document.activeElement.id") == "cpv-clientes-" + ids["Credit limit"]
    pg.fill("#cpv-clientes-" + ids["Credit limit"], "abc"); pg.click("#cf-guardar")
    expect(pg.locator(".campos-personalizados .error-campo")).to_have_text("Credit limit must be a number.")
    pg.fill("#cpv-clientes-" + ids["Credit limit"], "1,250.5")
    pg.fill("#cpv-clientes-" + ids["Birthday"], "May 3"); pg.select_option("#cpv-clientes-" + ids["Tax exempt"], "0")
    pg.screenshot(path=os.path.join(CAP, "%s-campos-cliente.png" % nombre))
    pg.click("#cf-guardar"); pg.wait_for_selector(".ficha-datos")
    cid = pg.evaluate("() => location.hash.split('/')[2]")
    c = pg.evaluate("id => LP.datos.cliente(id).campos", cid)
    assert c == {ids["Credit limit"]: 1250.5, ids["Birthday"]: "May 3", ids["Tax exempt"]: False}, c
    t = pg.inner_text(".ficha-datos")
    assert re.search(r"Credit limit\s*1250\.5", t) and re.search(r"Birthday\s*May 3", t) and re.search(r"Tax exempt\s*No", t), t
    ops = [o for o in pg.evaluate("() => LP.datos.cola().ops") if o["entidad"] == "clientes"]
    paso("Cliente: obligatorio, número y sí/no se validan en el formulario; los valores quedan por id del campo y se ven en el detalle")
    pg.click('a[href="#/clientes/%s/editar"]' % cid); pg.wait_for_selector("#cf-nombre")
    assert pg.input_value("#cpv-clientes-" + ids["Birthday"]) == "May 3" and pg.input_value("#cpv-clientes-" + ids["Tax exempt"]) == "0"
    paso("Editar cliente: los valores vienen precargados")

    # ---- 4) producto ----
    ir(pg, "#/catalogo/" + pid, "#pf-nombre")
    assert pg.evaluate("() => [...document.querySelectorAll('.campos-personalizados label')].map(l => l.textContent)") == ["Shelf life (days)"]
    pg.fill("#cpv-productos-" + ids["Shelf life (days)"], "x1"); pg.click('[data-a="guardar"]')
    expect(pg.locator(".campos-personalizados .error-campo")).to_have_text("Shelf life (days) must be a number.")
    pg.fill("#cpv-productos-" + ids["Shelf life (days)"], "30"); pg.click('[data-a="guardar"]'); pg.wait_for_function("() => LP.datos.producto(%r).campos" % pid)
    assert pg.evaluate("id => LP.datos.producto(id).campos", pid) == {ids["Shelf life (days)"]: 30}
    pg.screenshot(path=os.path.join(CAP, "%s-campos-producto.png" % nombre))
    paso("Producto: el número se valida y se guarda por id")

    # ---- 5) CSV: una columna por campo activo ----
    def csv(tipo):
        ir(pg, "#/config/respaldo", '[data-csv="%s"]' % tipo)
        with pg.expect_download() as d: pg.click('[data-csv="%s"]' % tipo)
        return open(d.value.path(), encoding="utf-8", newline="").read().split("\r\n")
    f = csv("clientes"); cab = f[0].lstrip("﻿").split(",")
    assert cab[-3:] == ["Credit limit", "Birthday", "Tax exempt"], cab
    fila_c = [x for x in f[1:] if "Tienda Prueba" in x][0]
    assert fila_c.endswith(",1250.5,May 3,No"), fila_c
    f = csv("productos"); assert f[0].lstrip("﻿").split(",")[-1] == "Shelf life (days)" and f[1].endswith(",30"), (f[0], f[1])
    paso("CSV de clientes y productos: columnas extra (encabezado = etiqueta, valor sí/no en el idioma de la interfaz)")

    # ---- 6) desactivar y renombrar conservan los valores ----
    ir(pg, "#/config/campos", "#campos-guardar")
    fila(pg, "clientes", 2).locator("input[data-e=activo]").uncheck()                  # Tax exempt
    pg.fill("#cpe-clientes-%s-name" % ids["Credit limit"], "Limit"); pg.click("#campos-guardar"); espera_toast(pg, "Custom fields saved.")
    ir(pg, "#/clientes/" + cid, ".ficha-datos"); t = pg.inner_text(".ficha-datos")
    assert re.search(r"Limit\s*1250\.5", t) and "Tax exempt" not in t, t
    assert pg.evaluate("id => LP.datos.cliente(id).campos", cid)[ids["Tax exempt"]] is False, "el valor del campo desactivado sigue guardado"
    ir(pg, "#/clientes/%s/editar" % cid, "#cf-nombre")
    assert pg.locator("#cpv-clientes-" + ids["Tax exempt"]).count() == 0
    pg.click("#cf-guardar"); pg.wait_for_selector(".ficha-datos")
    assert pg.evaluate("id => LP.datos.cliente(id).campos", cid)[ids["Tax exempt"]] is False, "guardar el formulario no pierde el valor oculto"
    f = csv("clientes"); assert f[0].lstrip("﻿").split(",")[-2:] == ["Limit", "Birthday"], f[0]
    paso("Desactivar oculta el campo del formulario, el detalle y el CSV sin perder el valor; renombrar conserva los valores")

    # ---- 6b) búsqueda por valores de campos personalizados (texto y número; sí/no no) ----
    ir(pg, "#/clientes", "#c-q")
    def buscar(q):
        pg.fill("#c-q", q); pg.wait_for_timeout(400); return pg.inner_text("#c-tabla")
    assert "Tienda Prueba" in buscar("may 3"), "el valor de un campo de texto se busca"
    assert "Tienda Prueba" in buscar("1250"), "el valor de un campo de número se busca"
    assert "Tienda Prueba" in buscar("MAY prueba"), "normalizado y por palabras, junto al nombre"
    assert "Tienda Prueba" not in buscar("june") and "Tienda Prueba" not in buscar("false"), "otros valores y el sí/no no coinciden"
    pg.fill("#c-q", "")
    paso("Lista de clientes: la búsqueda encuentra valores de campos personalizados de texto y número (no sí/no)")

    # ---- 6c) un id de campo que la empresa no define nunca se envía al servidor ----
    pg.evaluate("id => { const c = LP.datos.cliente(id); c.campos.fzzzz9 = 'huerfano'; LP.datos.guardarCliente(c); }", cid)
    ir(pg, "#/clientes/%s/editar" % cid, "#cf-nombre"); pg.fill("#cf-nombre", "Tienda Prueba 2"); pg.click("#cf-guardar"); pg.wait_for_selector(".ficha-datos")
    assert "fzzzz9" not in pg.evaluate("id => LP.datos.cliente(id).campos", cid), "al guardar se sueltan los ids no definidos"
    pg.evaluate("id => { const c = LP.datos.cliente(id); c.campos.fzzzz9 = 'huerfano'; c.telefono = '215-555-0143'; LP.datos.guardarCliente(c); }", cid)
    pg.wait_for_timeout(1500)
    sub = [c for c in falso.llamadas if c[1].endswith("routero_aplicar") and c[2].get("p_entidad") == "clientes" and c[2].get("p_id") == cid]
    assert sub and all("fzzzz9" not in json.dumps(c[2]) for c in sub), "las llamadas al servidor no llevan ids no definidos: %s" % [c[2] for c in sub][-1:]
    pg.evaluate("id => { const c = LP.datos.cliente(id); delete c.campos.fzzzz9; c.nombre = 'Tienda Prueba'; LP.datos.guardarCliente(c); }", cid)
    paso("Un id de campo no definido se suelta al guardar el formulario y no viaja en las operaciones de sincronización")

    # ---- 7) importar: la columna se mapea por su etiqueta ----
    ir(pg, "#/config/importar-clientes", "#im-archivo")
    pg.set_input_files("#im-archivo", files=[{"name": "c.csv", "mimeType": "text/csv", "buffer": "Name,Phone,Limit,Birthday\nImportada SA,215-555-0188,\"2,000\",Jan 9\nMala SA,215-555-0189,mucho,Feb 1\n".encode()}])
    pg.wait_for_selector("#im-importar")
    assert pg.locator('select[data-k="cp:%s"]' % ids["Credit limit"]).evaluate("s => s.options[s.selectedIndex].textContent") == "Limit"
    assert pg.locator('select[data-k="cp:%s"]' % ids["Birthday"]).evaluate("s => s.options[s.selectedIndex].textContent") == "Birthday"
    assert "Invalid value in column Limit." in pg.inner_text("#im-paso3"), pg.inner_text("#im-paso3")[:300]
    pg.click("#im-importar"); pg.click("#capa-modales .btn-primario")
    pg.wait_for_selector("#im-resultado")       # hay una fila con error: la pantalla se queda para poder bajar el archivo de errores
    imp = pg.evaluate("() => LP.datos.clientes().filter(c => c.nombre === 'Importada SA')[0].campos")
    assert imp == {ids["Credit limit"]: 2000, ids["Birthday"]: "Jan 9"}, imp
    assert pg.evaluate("() => LP.datos.clientes().filter(c => c.nombre === 'Mala SA').length") == 0
    paso("Importar CSV: columnas mapeadas por etiqueta, número validado y la fila mala queda fuera con su motivo")

    # ---- 8) español ----
    pg.evaluate("() => LP.i18n.cambiar('es')"); ir(pg, "#/config/campos", "#campos-guardar")
    assert pg.inner_text("#sec-campos h3") == "Campos personalizados", pg.inner_text("#sec-campos h3")
    ir(pg, "#/clientes/%s/editar" % cid, "#cf-nombre")
    assert pg.inner_text(".campos-personalizados legend") == "Campos personalizados"
    pg.fill("#cpv-clientes-" + ids["Credit limit"], ""); pg.click("#cf-guardar")
    expect(pg.locator(".campos-personalizados .error-campo")).to_have_text("Limit es obligatorio.")
    pg.evaluate("() => LP.i18n.cambiar('en')")
    errores += pg.errores; ctx.close()
    paso("Español: sección, leyenda y mensajes traducidos")

    # ---- 9) otros dispositivos: reciben los campos; permisos ----
    ctx, pg = L.nuevo(nav, falso, INGLES)
    L.entrar(pg, url, "vende@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    assert pg.evaluate("() => LP.campos.lista('clientes').map(c => c.etiqueta)") == ["Limit", "Birthday"], "el vendedor recibe los campos de la empresa"
    assert pg.evaluate("() => [LP.permisos.puede('config:campos'), LP.permisos.puede('clientes:editar'), LP.permisos.puede('catalogo:editar')]") == [False, True, False]
    ir(pg, "#/clientes/nuevo", "#cf-nombre")
    assert pg.locator(".campos-personalizados input:disabled, .campos-personalizados select:disabled").count() == 0, "con clientes:editar se editan"
    pg.evaluate("() => { location.hash = '#/config/campos' }"); pg.wait_for_timeout(300)
    assert pg.locator("#campos-guardar").count() == 0, "el vendedor no configura campos"
    errores += pg.errores; ctx.close()
    ctx, pg = L.nuevo(nav, falso, INGLES)
    L.entrar(pg, url, "desp@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    assert pg.evaluate("() => LP.permisos.puede('catalogo:editar')") is False, "el despacho no edita el catálogo"
    pg.evaluate("() => { location.hash = '#/catalogo/algun-producto' }"); pg.wait_for_timeout(300)
    assert pg.locator(".campos-personalizados").count() == 0 and pg.locator('[data-a="guardar"]').count() == 0, "sin permiso no hay editor de producto"
    ir(pg, "#/clientes/nuevo", "#cf-nombre"); assert pg.locator(".campos-personalizados").count() == 1
    # despacho: configura la empresa (config:empresa) pero sin catalogo:editar el grupo de productos es de solo lectura
    def guardada():
        return [m for l in falso.membresias.values() for m in l if m["empresa_id"] == "e-1"][0]["personalizacion"]["campos"]
    productos_antes = guardada()["productos"]
    assert productos_antes, "el dueño dejó campos de productos guardados"
    ir(pg, "#/config/campos", "#campos-guardar")
    assert pg.locator('[data-grupo="productos"][data-solo-lectura] [role=note]').count() == 1, "aviso de que falta el permiso del catálogo"
    assert pg.locator('[data-grupo="productos"] li.campo-fila').count() == len(productos_antes)
    assert pg.locator('[data-grupo="productos"] input:not([disabled]), [data-grupo="productos"] select:not([disabled]), [data-grupo="productos"] button:not([disabled])').count() == 0, "todo el grupo de productos está deshabilitado"
    assert pg.locator('[data-grupo="clientes"] [data-a="agregar"]:not([disabled])').count() == 1, "los clientes se siguen editando"
    assert pg.locator('[data-grupo="clientes"] input[data-e=etiqueta]:not([disabled])').count() == len(guardada()["clientes"])
    agregar(pg, "clientes", "Nickname")
    pg.click("#campos-guardar"); espera_toast(pg, "Custom fields saved.")
    g = guardada()
    assert g["productos"] == productos_antes, "guardar no cambia los campos de productos: %r" % g["productos"]
    assert g["clientes"][-1]["etiqueta"] == "Nickname" and len(g["clientes"]) >= 3, "el campo de clientes sí se guardó"
    assert pg.locator('[data-grupo="productos"] input:not([disabled])').count() == 0, "sigue de solo lectura tras guardar"
    errores += pg.errores; ctx.close()
    paso("Vendedor y despacho: reciben los campos; solo con clientes:editar editan valores de clientes; no configuran; el despacho no edita el catálogo y ve los campos de productos solo de lectura (sus campos de clientes sí se guardan)")

    assert not falso.externas, falso.externas[:5]
    assert not errores, "Errores de consola: %s" % errores[:5]
    paso("0 peticiones a otros servidores y 0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": os.path.join(RAIZ, "index.html"), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== campos: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
