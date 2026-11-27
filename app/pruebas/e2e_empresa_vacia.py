#!/usr/bin/env python3
"""
pruebas/e2e_empresa_vacia.py — Empresa nueva vacía, datos por empresa y material de prueba (Playwright + Chrome).
Como e2e_login.py: TODAS las llamadas a Supabase se interceptan con un servidor falso (nunca se crean cuentas en un Supabase real ni se toca el del piloto).
Uso: python3 pruebas/e2e_empresa_vacia.py [index|dist]
Casos: crear empresa → Inicio, Catálogo y Clientes vacíos con su nombre · "Cargar material de prueba" → aparece rotulado "Prueba" y NO sale al servidor ·
       "Borrar material de prueba" → vacío otra vez y lo real sobrevive · cerrar sesión y crear otra empresa en el mismo dispositivo → nada de la primera ·
       volver a la primera → conserva lo suyo · la base del piloto nunca se abre.
"""
import os, sys, re, json
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
SERVIDOR = re.compile(r"routero_(aplicar|venta_confirmar|abono_registrar|inventario_registrar|variante_guardar|ruta_guardar|camion_guardar|venta_anular)$")


def enviadas(falso):
    return [c for c in falso.llamadas if SERVIDOR.search(c[1])]


def crear_empresa(pg, url, empresa, correo):
    pg.goto(url); pg.wait_for_selector("#lg-crear"); pg.click("#lg-crear"); pg.wait_for_selector("#lg-empresa")
    # regresión: el foco inicial diferido de la pantalla no debe robarle el foco a un campo en el que ya se está escribiendo
    pg.focus("#lg-clave"); pg.wait_for_timeout(120)
    assert pg.evaluate("() => document.activeElement.id") == "lg-clave"
    pg.fill("#lg-empresa", empresa); pg.fill("#lg-correo", correo); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-crear-ok")
    pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")


def entrar_y_esperar(pg, url, correo):
    L.entrar(pg, url, correo, "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")


def ir(pg, ruta, selector):
    pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_selector(selector)


def filas_clientes(pg):
    ir(pg, "#/clientes", "#c-tabla")
    return pg.evaluate("() => [...document.querySelectorAll('#c-tabla tr[data-id]')].map(r => r.querySelector('.nombre-fila').textContent)")


def texto_catalogo(pg):
    ir(pg, "#/catalogo", "#li-res"); pg.wait_for_timeout(250)
    return pg.inner_text("#contenido")


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    falso = L.Falso({}, {})
    ctx, pg = L.nuevo(nav, falso)
    errores = pg.errores

    # ---- 1) empresa nueva: vacía y con su nombre ----
    crear_empresa(pg, url, "Panadería Luna", "luna@x.com")
    assert pg.evaluate("() => LP.datos.config().marca.nombre") == "Panadería Luna" and pg.evaluate("() => LP.datos.config().empresa.nombre") == "Panadería Luna"
    assert "luna" in pg.inner_text(".marca-nombre").lower() and "popular" not in pg.inner_text("body").lower()
    assert pg.evaluate("() => LP.datos.productos().length") == 0 and pg.evaluate("() => LP.datos.ventas().length") == 0
    assert pg.evaluate("() => LP.datos.clientes().map(c => c.id)") == ["CL-0000"]
    cfg = pg.evaluate("() => LP.datos.config()")
    assert cfg["camiones"] == [] and cfg["zonas"] == [] and cfg["pedidoMinimoCajas"] == 0 and cfg["empresa"]["avisoLegal"] == "" and cfg["empresa"]["telefono"] == "", cfg
    ir(pg, "#/inicio", "#mp-vacia")
    expect(pg.locator("#mp-vacia")).to_contain_text("Su empresa está vacía"); expect(pg.locator("#mp-vacia [data-mp=cargar]")).to_have_text("Cargar material de prueba")
    pg.screenshot(path=os.path.join(CAP, "%s-vacia-inicio.png" % nombre))
    assert "No hay productos" in texto_catalogo(pg) or pg.locator("#li-res .renglon-var, #li-res .fila-lista").count() == 0
    assert filas_clientes(pg) == ["Público en general"]
    assert pg.evaluate("() => LP.datos.cola().ops.length") == 0 and not enviadas(falso)
    paso("Crear mi empresa: nombre propio, Inicio/Catálogo/Clientes vacíos (solo Público en general), configuración neutra, nada para el servidor")

    # ---- 2) material de prueba: aparece rotulado y no sale ----
    llamadas_antes = len(falso.llamadas)
    ir(pg, "#/inicio", "#mp-vacia"); pg.click("#mp-vacia [data-mp=cargar]"); pg.wait_for_selector("#mp-aviso")
    expect(pg.locator("#mp-aviso")).to_contain_text("material de prueba"); assert pg.locator("#mp-vacia").count() == 0
    cat = texto_catalogo(pg)
    assert cat.count("Prueba") >= 6 and "Coca" not in cat, cat[:300]
    nombres = filas_clientes(pg)
    assert 6 <= len(nombres) <= 8 and sum(1 for x in nombres if x == "Público en general") == 1, nombres
    assert pg.evaluate("() => document.querySelectorAll('#c-tabla .insignia').length") >= 5 and "Prueba" in pg.inner_text("#c-tabla")
    ir(pg, "#/ventas", "#contenido"); pg.wait_for_timeout(300)
    v = pg.inner_text("#contenido"); assert "#90001" in v and "Prueba" in v, v[:300]
    pg.screenshot(path=os.path.join(CAP, "%s-vacia-ventas-prueba.png" % nombre))
    assert pg.evaluate("() => LP.datos.cola().ops.length") == 0 and not enviadas(falso), enviadas(falso)
    assert pg.evaluate("() => LP.datos.ventas().every(v => v.demo && v.ticket >= 90001) && LP.datos.config().numeracion.proximoTicket") == 1001
    paso("Cargar material de prueba: 6-8 productos y 5-7 negocios inventados al azar, ventas y cobros marcados Prueba; 0 operaciones y 0 llamadas de escritura al servidor; no usa la numeración")
    # Configuración también lo ofrece
    ir(pg, "#/config/demo", "#sec-demo [data-a]")
    expect(pg.locator("#sec-demo [data-a=borrar]")).to_be_enabled(); expect(pg.locator("#sec-demo [data-a=cargar]")).to_be_disabled()
    paso("Configuración → Material de prueba: Cargar queda deshabilitado y Borrar disponible")

    # ---- 3) borrar: vacío otra vez; lo real sobrevive ----
    pg.click("#sec-demo [data-a=borrar]"); pg.locator(".modal .modal-pie button", has_text="Borrar material de prueba").click()
    pg.wait_for_function("() => !LP.datos.hayDemo()")
    assert pg.evaluate("() => [LP.datos.productos().length, LP.datos.ventas().length, LP.datos.pagos().length, LP.datos.movimientos().length, LP.datos.clientes().length]") == [0, 0, 0, 0, 1]
    ir(pg, "#/inicio", "#mp-vacia")
    paso("Borrar material de prueba: todo vuelve a vacío (productos, clientes, ventas, cobros e inventario)")
    cid = pg.evaluate("() => LP.datos.guardarCliente({ nombre: 'Cliente Real', direccion: 'Calle 1 #2', telefono: '215-555-0100' }).id")
    pg.wait_for_function("() => LP.syncEntidad.cuentas().pendientes === 0", timeout=8000)
    assert any(c[1].endswith("routero_aplicar") and c[2].get("p_cambios", {}).get("nombre") == "Cliente Real" for c in falso.llamadas)
    ir(pg, "#/config/demo", "#sec-demo [data-a=cargar]"); pg.click("#sec-demo [data-a=cargar]"); pg.wait_for_function("() => LP.datos.hayDemo()")
    antes = len(enviadas(falso))
    ir(pg, "#/inicio", "#mp-aviso"); pg.click("#mp-aviso [data-mp=borrar]"); pg.locator(".modal .modal-pie button", has_text="Borrar material de prueba").click()
    pg.wait_for_function("() => !LP.datos.hayDemo()")
    assert filas_clientes(pg) == ["Público en general", "Cliente Real"] and len(enviadas(falso)) == antes
    paso("Lo real creado antes sobrevive al cargar y borrar el material de prueba (que no manda nada al servidor)")
    bases = pg.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    assert "lapopular" not in bases and len([b for b in bases if b.startswith("routero-emp-")]) == 1, bases
    assert pg.evaluate("() => localStorage.getItem('lapopular:marca-cache')") is None

    # ---- 4) otra empresa en el mismo dispositivo ----
    pg.click("#btn-salir"); pg.wait_for_selector("#lg-correo")
    assert pg.evaluate("() => localStorage.getItem('routero:empresa-pendiente')") is None
    crear_empresa(pg, url, "Ferretería Dos", "dos@x.com")
    assert pg.evaluate("() => LP.datos.config().marca.nombre") == "Ferretería Dos"
    assert filas_clientes(pg) == ["Público en general"] and pg.evaluate("() => LP.datos.productos().length") == 0
    assert "Panadería" not in pg.inner_text("body") and "Cliente Real" not in pg.inner_text("body")
    ir(pg, "#/inicio", "#mp-vacia")
    assert "Este dispositivo guarda datos de otra empresa" not in pg.inner_text("body")
    pg.screenshot(path=os.path.join(CAP, "%s-vacia-segunda.png" % nombre))
    bases = pg.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    assert len([b for b in bases if b.startswith("routero-emp-")]) == 2 and "lapopular" not in bases, bases
    paso("Cerrar sesión y crear otra empresa en el mismo dispositivo: vacía, con su nombre, sin nada de la primera (dos bases distintas, ninguna 'lapopular')")

    # ---- 5) volver a la primera ----
    pg.click("#btn-salir"); pg.wait_for_selector("#lg-correo")
    entrar_y_esperar(pg, url, "luna@x.com")
    assert pg.evaluate("() => LP.datos.config().marca.nombre") == "Panadería Luna"
    assert filas_clientes(pg) == ["Público en general", "Cliente Real"]
    paso("Volver a la primera empresa: conserva lo suyo (Cliente Real) y nada de la segunda")
    assert not falso.externas, falso.externas[:5]
    assert not errores, "Errores de consola: %s" % errores[:5]
    paso("0 peticiones a otros servidores y 0 errores de consola")
    ctx.close()


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== empresa vacía: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
