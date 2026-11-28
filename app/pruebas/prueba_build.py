#!/usr/bin/env python3
"""Prueba del empaquetado (build.js → dist/).

Uso:  python3 pruebas/prueba_build.py

1. Corre `node build.js`.
2. Revisa dist/index.html sin abrirlo: pesa < 2 MB, trae la cabecera con versión,
   no tiene <script src>, <link href>, <img src> … que apunten a archivos ni a http,
   no tiene manifest y desactiva el service worker.
3. Lo abre por file:// en Chrome (Playwright) a 1194×834: la app arranca, la barra
   lateral se ve, se navega por TODAS las secciones del menú (cambia el título y
   aparece contenido), y el navegador no pide ningún archivo aparte de dist/index.html
   (ni locales ni de internet). 0 errores de consola.
4. Revisa dist/sitio/: están index.html, sw.js, manifest y todo lo que pide index.html.
Imprime ✓/✗ y sale con código != 0 si algo falla.
"""
import os
import re
import subprocess
import sys

from playwright.sync_api import sync_playwright
from idioma_es import IDIOMA_ES
from ayuda_pagina import ruta_index
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DIST = os.path.join(RAIZ, "dist", "index.html")
SITIO = os.path.join(RAIZ, "dist", "sitio")
CAPTURAS = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAPTURAS, exist_ok=True)

bien, mal = 0, 0


def chequeo(nombre, condicion, detalle=""):
    global bien, mal
    if condicion:
        bien += 1
        print("✓ " + nombre)
    else:
        mal += 1
        print("✗ " + nombre + (("\n    → " + str(detalle)) if detalle else ""))


def atributos_de_recursos(html):
    """src/href de etiquetas que cargan recursos, mirando solo el marcado
    (se quita el contenido de <script> y <style>)."""
    marcado = re.sub(r"(<script\b[^>]*>)[\s\S]*?</script>", r"\1</script>", html, flags=re.I)
    marcado = re.sub(r"(<style\b[^>]*>)[\s\S]*?</style>", r"\1</style>", marcado, flags=re.I)
    salida = []
    for etq in re.findall(r"<(?:script|link|img|iframe|source|audio|video|embed|object)\b[^>]*>", marcado, flags=re.I):
        for _, valor in re.findall(r"\s(src|href|data)\s*=\s*[\"']([^\"']*)[\"']", etq, flags=re.I):
            if not valor.startswith("data:"):
                salida.append(etq[:120])
    return salida, marcado


def probar_sitio_http():
    """Sirve dist/sitio por http://localhost (como un hosting) y comprueba que la app
    arranca, que el service worker se instala (guarda todos sus ARCHIVOS) y que,
    sin red, la app vuelve a abrir desde la copia guardada."""
    import functools
    import http.server
    import threading
    class Silencioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):  # sin ruido en la salida
            pass
    manejador = functools.partial(Silencioso, directory=SITIO)
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), manejador)
    hilo = threading.Thread(target=servidor.serve_forever, daemon=True)
    hilo.start()
    url = "http://127.0.0.1:%d/index.html" % servidor.server_address[1]
    errores = []
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = nav.new_context(viewport={"width": 1194, "height": 834})
            ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
            rutas_fotos(ctx)
            # Sin Supabase en la prueba: la sincronización exige HTTPS y no se debe tocar el proyecto real
            ctx.route("**/js/sync/supabase-config.js", lambda r: r.fulfill(status=200, content_type="text/javascript",
                                                                     body="window.LP_SUPABASE = {};"))
            pg = ctx.new_page()
            pg.on("console", lambda m: errores.append("consola: %s" % m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errores.append("error de página: %s" % e))
            pg.goto(url)
            pg.wait_for_selector("body.listo", timeout=15000)
            chequeo("dist/sitio servido por http arranca", True)
            activo = pg.evaluate("() => navigator.serviceWorker.ready.then(r => !!r.active)")
            chequeo("dist/sitio: service worker instalado y activo", activo)
            ctx.set_offline(True)
            pg.reload()
            try:
                pg.wait_for_selector("body.listo", timeout=15000)
                sin_red = True
            except Exception:  # noqa: BLE001
                sin_red = False
            chequeo("dist/sitio: sin internet la app vuelve a abrir (copia del service worker)", sin_red)
            chequeo("dist/sitio: 0 errores de consola", not errores, "\n    ".join(errores[:10]))
            nav.close()
    finally:
        servidor.shutdown()


def main():
    # 1. build
    r = subprocess.run(["node", "build.js"], cwd=RAIZ, capture_output=True, text=True)
    print(r.stdout.strip())
    if r.stderr.strip():
        print(r.stderr.strip())
    chequeo("node build.js termina sin error", r.returncode == 0, r.stderr)
    if not os.path.exists(DIST):
        print("No se generó dist/index.html")
        sys.exit(1)

    # 2. revisión estática
    html = open(DIST, encoding="utf-8").read()
    tam = os.path.getsize(DIST)
    chequeo("dist/index.html pesa %.0f KB (< 2 MB)" % (tam / 1024), tam < 2 * 1024 * 1024)
    chequeo("empieza con <!DOCTYPE html> y trae cabecera con versión y fecha de build",
            html.startswith("<!DOCTYPE html>") and re.search(r"<!-- La Popular · Ventas — versión [^ ]+ — build \d{4}-\d\d-\d\d", html))
    restos, marcado = atributos_de_recursos(html)
    chequeo("ninguna referencia a archivos locales o de internet en src/href", not restos, restos[:5])
    chequeo("sin <link rel=\"manifest\">", not re.search(r"<link[^>]+rel=[\"']?manifest", marcado, re.I))
    chequeo("service worker desactivado (window.LP_SIN_SW = true antes de los scripts)",
            marcado.find("<script>") >= 0 and html.find("window.LP_SIN_SW = true") < html.find("/* js/"))
    css_remoto = re.findall(r"url\(\s*[\"']?(?!data:|#)([^\"')]+)", html)
    chequeo("CSS sin url() a archivos", not css_remoto, css_remoto[:5])
    index = open(ruta_index(), encoding="utf-8").read()
    n_scripts = len(re.findall(r"<script\b[^>]*\bsrc=", index, re.I))
    n_inline = len(re.findall(r"<script>/\* [^*]+ \*/", html))
    chequeo("los %d <script src> de index.html están en línea y en el mismo orden" % n_scripts,
            n_scripts == n_inline and re.findall(r"<script\b[^>]*\bsrc=[\"']([^\"']+)", index, re.I) ==
            re.findall(r"<script>/\* ([^*]+?) \*/", html), (n_scripts, n_inline))

    # 3. abrir en Chrome
    errores, pedidos = [], []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = nav.new_context(viewport={"width": 1194, "height": 834})
        ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
        rutas_fotos(ctx)
        pg = ctx.new_page()
        pg.on("console", lambda m: errores.append("consola %s: %s" % (m.type, m.text)) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errores.append("error de página: %s" % e))
        pg.on("request", lambda rq: pedidos.append(rq.url))
        url = "file://" + DIST
        pg.goto(url)
        try:
            pg.wait_for_selector("body.listo", timeout=15000)
            arranco = True
        except Exception as e:  # noqa: BLE001
            arranco = False
            errores.append("no arrancó: %s" % e)
        chequeo("la app arranca (body.listo)", arranco)
        chequeo("barra lateral visible", pg.locator("#barra").is_visible())

        enlaces = pg.locator("#nav-lateral a, #nav-lateral button")
        n = enlaces.count()
        chequeo("menú lateral con %d secciones (SPEC: 9)" % n, n >= 9)
        visitadas = []
        for i in range(n):
            el = enlaces.nth(i)
            if not el.is_visible() and pg.locator("#btn-menu-pos").is_visible():
                pg.click("#btn-menu-pos"); pg.wait_for_timeout(300)      # the POS collapses the side menu into the drawer
            texto = el.inner_text().strip().split("\n")[0]
            el.click()
            pg.wait_for_timeout(300)
            titulo = pg.locator("#titulo").inner_text().strip()
            hay_contenido = pg.evaluate("() => document.getElementById('contenido').innerText.trim().length > 0")
            activo = pg.evaluate("i => { const e = document.querySelectorAll('#nav-lateral a, #nav-lateral button')[i];"
                                 " return e.classList.contains('activo') || e.getAttribute('aria-current') === 'page'; }", i)
            visitadas.append(texto)
            pg.screenshot(path=os.path.join(CAPTURAS, "build-%02d-%s.png" % (i + 1, re.sub(r"\W+", "-", texto.lower()).strip("-") or "x")))
            chequeo("sección «%s»: título «%s», con contenido%s" % (texto, titulo, ", marcada activa" if activo else ""),
                    bool(titulo) and hay_contenido)
        # recargar: sigue arrancando desde file://
        pg.reload()
        pg.wait_for_selector("body.listo", timeout=15000)
        chequeo("recarga sin problemas", True)
        # en file:// Chrome ni siquiera permite service workers (SecurityError) → cuenta como 0
        sw = pg.evaluate("() => { try { return navigator.serviceWorker ? navigator.serviceWorker.getRegistrations()"
                         ".then(r => r.length, () => 0) : 0; } catch (e) { return 0; } }")
        chequeo("ningún service worker registrado", sw == 0, sw)

        externos = [u for u in pedidos if not (u.startswith("data:") or u.startswith("blob:") or u.startswith("about:")
                                                or u.split("#")[0].split("?")[0] == url)]
        chequeo("el navegador no pidió ningún otro archivo (%d pedidos en total)" % len(pedidos), not externos, externos[:5])
        chequeo("0 errores de consola", not errores, "\n    ".join(errores[:10]))
        nav.close()

    # 4. dist/sitio (compiled: the individual sources are bundled into hashed files, so the check runs on the BUILT index.html)
    faltan = [f for f in ("index.html", "sw.js", "manifest.webmanifest") if not os.path.exists(os.path.join(SITIO, f))]
    index_sitio = open(os.path.join(SITIO, "index.html"), encoding="utf-8").read() if not faltan else ""
    for ref in re.findall(r"\b(?:src|href)=[\"']([^\"'#?]+)", index_sitio):
        if not re.match(r"^[a-z]+:|^//", ref) and not os.path.exists(os.path.join(SITIO, ref)):
            faltan.append(ref)
    chequeo("dist/sitio/ tiene index.html, sw.js, manifest y todo lo que pide su index.html", not faltan, faltan)
    scripts = re.findall(r"<script\b[^>]*\bsrc=[\"']([^\"']+)", index_sitio)
    chequeo("dist/sitio/index.html carga 3 archivos compilados con hash en el mismo orden (accesibilidad, splash, app) en lugar de los %d de index.html" % n_scripts,
            [re.sub(r"\.[0-9a-f]{10}\.js$", "", x) for x in scripts] == ["js/accesibilidad", "js/splash", "js/app"], scripts)
    sueltos = [os.path.relpath(os.path.join(d, f), SITIO) for d, _, fs in os.walk(SITIO) for f in fs
               if os.path.relpath(d, SITIO).split(os.sep)[0] in ("js", "css") and not re.match(r"^[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$", f) and f != "SUPABASE-LICENSE.txt"]
    chequeo("dist/sitio sin archivos fuente sueltos en js/ ni css/ (ni source maps)", not sueltos and not any(f.endswith(".map") for _, _, fs in os.walk(SITIO) for f in fs), sueltos[:5])

    probar_sitio_http()

    print("\n%d ✓   %d ✗" % (bien, mal))
    sys.exit(1 if mal else 0)


if __name__ == "__main__":
    main()
