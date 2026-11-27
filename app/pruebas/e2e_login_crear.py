#!/usr/bin/env python3
"""
pruebas/e2e_login_crear.py — enlace desde la web de venta: ?crear=1 (o #crear) abre directo la pestaña "Crear cuenta".
Supabase simulado (mismo servidor falso de e2e_login.py): nunca se toca el real.
Casos: sin parámetro → Iniciar sesión · ?crear=1 → Crear cuenta y el parámetro se quita de la dirección (otros parámetros se conservan) ·
#crear → Crear cuenta · una invitación tiene prioridad · con sesión iniciada no abre el alta · 0 errores de consola · 0 peticiones externas.
Uso: python3 pruebas/e2e_login_crear.py [index|dist]
"""
import os, sys
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
from e2e_login import Falso, nuevo, RAIZ


def correr(url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    usuarios = {"dueno@x.com": {"clave": "clave1234", "nombre": "Dora Dueña"}}
    membresias = {"dueno@x.com": [{"empresa_id": "e-1", "empresa": "Empresa Uno", "rol": "dueno", "marca": {"nombre": "Empresa Uno"}}]}
    falso = Falso(usuarios, membresias)
    errores = []

    def abrir(sufijo, antes=None):
        ctx, pg = nuevo(nav, falso)
        pg.goto(url + sufijo); pg.wait_for_selector("#login")
        return ctx, pg

    ctx, pg = abrir(""); pg.wait_for_selector("#lg-correo")
    assert pg.locator("#lg-entrar").count() == 1 and pg.locator("#lg-crear-ok").count() == 0
    paso("Sin parámetro: abre Iniciar sesión (como siempre)")
    errores += pg.errores; ctx.close()

    ctx, pg = abrir("?crear=1"); pg.wait_for_selector("#lg-crear-ok")
    expect(pg.locator("#lg-tab-crear")).to_have_attribute("aria-selected", "true")
    expect(pg.locator("#lg-tab-entrar")).to_have_attribute("aria-selected", "false")
    assert pg.locator("#lg-empresa").count() == 1 and pg.locator("#lg-entrar").count() == 0
    assert pg.evaluate("() => location.search") == "", pg.evaluate("() => location.search")
    pg.reload(); pg.wait_for_selector("#lg-correo")
    assert pg.locator("#lg-entrar").count() == 1, "al recargar (sin el parámetro) vuelve a Iniciar sesión"
    paso("?crear=1: abre directo Crear cuenta (pestaña activa, campo de empresa) y el parámetro se quita de la dirección")
    errores += pg.errores; ctx.close()

    ctx, pg = abrir("?utm=x&crear=1&b=2"); pg.wait_for_selector("#lg-crear-ok")
    assert pg.evaluate("() => location.search") == "?utm=x&b=2", pg.evaluate("() => location.search")
    paso("Otros parámetros de la dirección se conservan")
    errores += pg.errores; ctx.close()

    ctx, pg = abrir("#crear"); pg.wait_for_selector("#lg-crear-ok")
    assert pg.evaluate("() => location.hash") == ""
    paso("#crear: abre directo Crear cuenta")
    errores += pg.errores; ctx.close()

    ctx, pg = abrir("?crear=1#/invitacion/ABCD1234EFGH5678"); pg.wait_for_selector("#lg-codigo")
    assert pg.input_value("#lg-codigo") == "ABCD1234EFGH5678" and pg.locator("#lg-crear-ok").count() == 0
    paso("Un enlace de invitación tiene prioridad sobre ?crear=1")
    errores += pg.errores; ctx.close()

    ctx, pg = nuevo(nav, falso)
    pg.goto(url); pg.wait_for_selector("#lg-correo")
    pg.fill("#lg-correo", "dueno@x.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-entrar"); pg.wait_for_selector("body.listo")
    pg.goto(url + "?crear=1"); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(500)
    assert pg.locator("#login").count() == 0 and pg.locator("#lg-crear-ok").count() == 0
    paso("Con la sesión ya iniciada, ?crear=1 no abre el alta: entra a la app")
    errores += pg.errores; ctx.close()

    assert not falso.externas, falso.externas[:5]
    paso("0 peticiones fuera del servidor falso")
    assert not errores, errores[:5]
    paso("0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== login ?crear=1: %s ==" % rutas[c])
            try: correr("file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
