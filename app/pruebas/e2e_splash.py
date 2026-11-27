#!/usr/bin/env python3
"""
pruebas/e2e_splash.py — Pantalla de arranque animada de Routero (Playwright + Chrome).
Uso: python3 pruebas/e2e_splash.py [index|dist]
Comprueba que el splash: aparece de inmediato, dura al menos lo de la animación, desaparece solo,
no queda encima de la app ni del login, se va al instante si hay error de arranque, respeta
prefers-reduced-motion y se puede apagar con window.LP_SIN_SPLASH. Saca capturas a mitad de animación.
"""
import os, sys, time, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)
import e2e_login

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas")
REC = "/home/claude/recursos"
os.makedirs(CAP, exist_ok=True)

# (el splash lleva pointer-events:none, así que elementFromPoint lo ignora: se mira que exista y cubra toda la ventana)
CENTRO_ES_SPLASH = "() => { var e = document.getElementById('splash'); if (!e) return false; var r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width >= innerWidth && r.height >= innerHeight && +c.zIndex > 3000 && c.visibility !== 'hidden' && +c.opacity > 0; }"
CENTRO_ES_LOGIN = "() => { var e = document.elementFromPoint(innerWidth/2, innerHeight/2); return !!(e && e.closest('#login')); }"


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    errores = []

    def pagina(vista=(1194, 834), init="window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true;", **k):
        ctx = nav.new_context(viewport={"width": vista[0], "height": vista[1]}, **k)
        ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_LEGAL = true;" + init)
        rutas_fotos(ctx)
        pg = ctx.new_page()
        pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: errores.append(str(e)))
        return ctx, pg

    # 1) aparece de inmediato, dura lo de la animación, se va solo y no tapa la app
    ctx, pg = pagina()
    t0 = time.time(); pg.goto(url, wait_until="commit")
    pg.wait_for_selector("#splash", state="attached", timeout=3000)
    assert pg.evaluate(CENTRO_ES_SPLASH), "el splash debe estar encima al cargar"
    assert pg.evaluate("() => getComputedStyle(document.getElementById('splash')).position") == "fixed"
    assert pg.locator("#splash svg.sp-logo").count() == 1 and pg.locator("#splash .sp-nombre").inner_text() == "Routero"
    paso("El splash está en el HTML inicial (logo + 'Routero') y cubre la pantalla")
    pg.wait_for_selector("body.listo", timeout=15000)
    t_listo = time.time() - t0
    pg.wait_for_selector("#splash", state="detached", timeout=8000)
    t_fin = time.time() - t0
    assert t_fin >= 1.4, "debe durar al menos la animación (%.2f s)" % t_fin
    assert t_fin <= 3.0, "no debe tardar de más (%.2f s)" % t_fin
    assert not pg.evaluate(CENTRO_ES_SPLASH)
    paso("Desaparece solo con la app lista (listo a %.2f s, splash fuera a %.2f s)" % (t_listo, t_fin))
    expect(pg.locator("#nav-lateral .nav-item").first).to_be_visible()
    pg.locator("#nav-lateral .nav-item").nth(1).click(); pg.wait_for_timeout(200)
    assert pg.locator("#splash").count() == 0
    paso("La app responde y el splash no vuelve al cambiar de pantalla")
    pg.reload(); pg.wait_for_selector("#splash", state="attached"); pg.wait_for_selector("#splash", state="detached", timeout=8000)
    paso("En cada arranque en frío (recarga) vuelve a salir")
    ctx.close()

    # 2) capturas a mitad de animación
    for etiqueta, vista in (("ipad-horizontal", (1024, 768)), ("ipad-vertical", (768, 1024)), ("celular", (390, 844))):
        ctx, pg = pagina(vista)
        pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
        pg.wait_for_timeout(800)
        assert pg.locator("#splash").count() == 1
        if os.path.isdir(REC): pg.screenshot(path=os.path.join(REC, "splash-%s.png" % etiqueta))
        pg.screenshot(path=os.path.join(CAP, "%s-splash-%s.png" % (nombre, etiqueta)))
        ctx.close()
    paso("Capturas del splash (iPad horizontal y vertical, celular) a ~0.8 s")

    # 3) error de arranque: se va de inmediato para no taparlo
    ctx, pg = pagina(init="window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true;")
    pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    pg.evaluate("() => document.body.classList.add('error-arranque')")
    pg.wait_for_selector("#splash", state="detached", timeout=1500)
    paso("Con error de arranque (body.error-arranque) se quita al instante")
    ctx.close()

    # 4) movimiento reducido
    ctx, pg = pagina(reduced_motion="reduce")
    t0 = time.time(); pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    assert pg.evaluate("() => getComputedStyle(document.querySelector('.sp-logo')).animationName") == "none"
    assert pg.evaluate("() => getComputedStyle(document.querySelector('.sp-c')).animationName") == "none"
    pg.wait_for_selector("#splash", state="detached", timeout=5000)
    assert time.time() - t0 < 1.4
    paso("prefers-reduced-motion: sin movimiento y se va rápido")
    ctx.close()

    # 5) LP_SIN_SPLASH
    ctx, pg = pagina(init="window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true;")
    pg.goto(url); pg.wait_for_selector("body.listo")
    assert pg.locator("#splash").count() == 0
    paso("window.LP_SIN_SPLASH lo quita (para las otras pruebas)")
    ctx.close()

    # 6) modo Routero con inicio de sesión: splash → login, sin quedar encima
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    falso = e2e_login.Falso({"dueno@x.com": {"clave": "clave1234", "nombre": "Dora"}}, {"dueno@x.com": [dict(M1, rol="dueno")]})
    ctx, pg = e2e_login.nuevo(nav, falso, "window.LP_SIN_SPLASH = false;")
    t0 = time.time(); pg.goto(url, wait_until="commit"); pg.wait_for_selector("#splash", state="attached")
    pg.wait_for_selector("#lg-correo", state="attached", timeout=10000)
    pg.wait_for_selector("#splash", state="detached", timeout=8000)
    assert time.time() - t0 >= 1.4
    assert pg.evaluate(CENTRO_ES_LOGIN), "el login debe quedar visible, sin splash encima"
    assert pg.evaluate("() => !document.body.classList.contains('listo')")
    pg.screenshot(path=os.path.join(CAP, "%s-splash-a-login.png" % nombre))
    pg.fill("#lg-correo", "dueno@x.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-entrar")
    pg.wait_for_selector("body.listo", timeout=10000)
    assert pg.locator("#splash").count() == 0 and not pg.evaluate(CENTRO_ES_SPLASH)
    paso("Con inicio de sesión: splash → login (visible, sin splash encima) → app")
    ctx.close()

    if errores: raise AssertionError("errores de consola: %r" % errores[:5])


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== splash: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()

