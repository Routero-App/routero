#!/usr/bin/env python3
"""Genera las capturas de la web de venta (sitio-venta/img/) con Playwright.
Usa el material de prueba ALEATORIO de la app (LP.ejemplo, con semilla fija para que sea repetible): negocios, productos y precios inventados.
Arma una copia TEMPORAL de la app con la semilla neutra (sin datos de ninguna empresa real) y nunca toca la semilla del repositorio.
Uso: python3 sitio-venta/herramientas/capturas.py        (necesita Playwright y Google Chrome)"""
import os, sys, shutil, subprocess, tempfile, io
from playwright.sync_api import sync_playwright
from PIL import Image

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SALIDA = os.path.join(RAIZ, "sitio-venta", "img")
RECORTE = {"x": 240, "y": 0, "width": 1040, "height": 440}   # sin la barra lateral: más legible en miniatura
SEMILLA = 20261123
NOMBRE = "Sample Distributing"
IGNORAR = shutil.ignore_patterns(".git", "dist", "dist-venta", "node_modules", "pruebas", "auditoria", "app-nativa", "routero-v1", "sitio-venta", "datos-empresas", "__pycache__")


def armar_app():
    tmp = tempfile.mkdtemp(prefix="routero-capturas-")
    app = os.path.join(tmp, "app")
    shutil.copytree(RAIZ, app, ignore=IGNORAR)
    subprocess.run(["node", "herramientas/semilla-privada.js"], cwd=app, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["node", "build.js"], cwd=app, check=True, stdout=subprocess.DEVNULL)
    return tmp, os.path.join(app, "dist", "index.html")


def guardar(pg, nombre, ancho, clip=None):
    png = pg.screenshot(type="png", clip=clip) if clip else pg.screenshot(type="png")
    im = Image.open(io.BytesIO(png)).convert("RGB")
    im.save(os.path.join(SALIDA, nombre + ".webp"), "WEBP", quality=84, method=6)


def idioma(nav, url, lang):
    movil = lang.endswith("-m")
    code = lang[:2]
    ctx = nav.new_context(viewport={"width": 390, "height": 780} if movil else {"width": 1280, "height": 800},
                          device_scale_factor=2 if movil else 1.5, is_mobile=movil, has_touch=movil)
    ctx.add_init_script('window.ROUTERO=null;window.LP_SIN_LEGAL=true;window.LP_SIN_SPLASH=true;window.LP_SIN_SW=true;window.LP_SIN_ASISTENTE=true;'
                        'window.LP_IDIOMA_INICIAL="%s";window.LP_SEMILLA_EJEMPLO=%d;' % (code, SEMILLA))
    ctx.route("**/*", lambda r, q: r.continue_() if q.url.startswith("file://") else r.abort())
    pg = ctx.new_page()
    pg.goto("file://" + url); pg.wait_for_selector("body.listo")
    pg.evaluate("""(n) => { const c = LP.datos.config(); c.empresa.nombre = n; c.marca = Object.assign({}, c.marca, { nombre: n, nombreCorto: n }); c.camiones = [{ id: 'CAM-1', nombre: LP.t('sy.o') + ' 1', capacidad: 450 }, { id: 'CAM-2', nombre: LP.t('sy.o') + ' 2', capacidad: 450 }]; LP.datos.guardarConfig(c); LP.datos.cargarDemo(); const g = LP.datos.clientes().filter(x => x.id === 'CL-0000')[0]; if (g && %s) g.nombre = 'Walk-in customer'; }""" % ('true' if code == 'en' else 'false'), NOMBRE)
    pg.wait_for_timeout(600)
    return ctx, pg


def parchar_en(pg):
    """Cadenas de la app que en inglés aún salen en español (avisadas al equipo): en la captura se muestran en inglés."""
    pg.evaluate("""() => { const m = [['Cobrar', 'Charge'], ['COBRAR', 'CHARGE'], ['ninguna', 'none']];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) m.forEach(([a, b]) => { if (n.nodeValue.includes(a)) n.nodeValue = n.nodeValue.split(a).join(b); }); }""")


def ir(pg, ruta):
    pg.evaluate("(r) => { location.hash = '#/' + r }", ruta); pg.wait_for_timeout(700)
    pg.evaluate("() => { document.querySelectorAll('.aviso, .banner, [class*=respaldo]').forEach(e => { if (e.querySelector('a[href=\"#/config/respaldo\"]') || e.matches('a[href=\"#/config/respaldo\"]')) (e.closest('.aviso, .banner') || e).remove(); }); window.scrollTo(0,0); }")
    if pg.evaluate("() => document.documentElement.lang") == "en": parchar_en(pg)


def main():
    os.makedirs(SALIDA, exist_ok=True)
    tmp, url = armar_app()
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            for lang in ("en", "es"):
                ctx, pg = idioma(nav, url, lang)
                ir(pg, "pos")
                for i, cant in enumerate(("12", "8", "6")):
                    pg.locator(".renglon-var").nth(i * 2).click(); pg.wait_for_timeout(250)
                    pg.locator(".modal button", has_text=cant).first.click() if len(cant) == 1 else [pg.locator(".modal button", has_text=d).first.click() for d in cant]
                    pg.locator("#sv-agregar").click(); pg.wait_for_timeout(300)
                pg.add_style_tag(content="#li-cuenta{display:none !important}")
                pg.wait_for_timeout(4500)   # deja que se vayan los avisos "Agregado"
                pg.evaluate("() => window.scrollTo(0,0)")
                if lang == "en": parchar_en(pg)
                guardar(pg, "app-pos-" + lang, 1280)
                ir(pg, "entregas"); guardar(pg, "app-deliveries-" + lang, 1280, RECORTE)
                ir(pg, "pagos"); guardar(pg, "app-payments-" + lang, 1280, RECORTE)
                ctx.close()
                ctx, pg = idioma(nav, url, lang + "-m")
                manana = pg.evaluate("() => { const d = new Date(Date.now() + 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }")
                ir(pg, "entregas/chofer?fecha=" + manana)
                if lang == "en":   # cadena de la app aún sin traducir en inglés (se avisó al equipo): se muestra traducida en la captura
                    pg.evaluate("() => document.querySelectorAll('*').forEach(e => { if (!e.children.length && /parada/.test(e.textContent)) e.textContent = e.textContent.replace('0 de 1 parada entregada', '0 of 1 stop delivered'); })")
                guardar(pg, "app-driver-" + lang, 390)
                ctx.close()
            nav.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("Capturas en", SALIDA)


if __name__ == "__main__":
    main()
