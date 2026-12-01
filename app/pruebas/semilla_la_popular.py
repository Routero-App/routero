"""
pruebas/semilla_la_popular.py — the pilot's REAL catalog (282 products, prices, customers) as a browser-test fixture.

Since the November 2026 reorganization the app source only carries the NEUTRAL seed (app/public/js/00-datos-semilla.js); La Popular's data
is confidential and lives in privado/la-popular/ (00-datos-semilla.js and the reference photos in datos-empresas/). Builds never read
that folder. Tests that exercise the catalog inject the real seed before the app's scripts run:

  INIT                 JavaScript for add_init_script: evaluates privado/la-popular/00-datos-semilla.js and pins window.LP.semilla to it,
                       so the neutral seed inside the app (a separate file in index.html, or inside the compiled js/app.<hash>.js of
                       dist/sitio) cannot replace it. Works the same for index.html, dist/index.html and dist/sitio.
  foto_privada(ruta)   local file for an app photo path ".../datos-empresas/la-popular/fotos/<file>" (None for anything else), for test
                       HTTP servers that used to serve the photos copied into dist/sitio by the local build.
  rutas_fotos(ctx)     Playwright routing (works for file:// too) that answers those photo requests from privado/la-popular/, as the
                       old repository layout did for index.html (photos sat next to it) and for the local dist/sitio.
"""
import os, re

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PRIVADO = os.path.join(REPO, "privado", "la-popular")
SEMILLA = os.path.join(PRIVADO, "00-datos-semilla.js")
FOTOS = os.path.join(PRIVADO, "datos-empresas", "fotos")

with open(SEMILLA, encoding="utf8") as _f:
    _texto = _f.read()

INIT = ("(function () { var w = {}; (function (window) {\n" + _texto + "\n})(w); var S = w.LP.semilla;"
        " window.LP = window.LP || {};"
        " Object.defineProperty(window.LP, 'semilla', { configurable: true, enumerable: true, get: function () { return S; }, set: function () {} });"
        " })();\n")


def foto_privada(ruta):
    m = re.search(r"(?:^|/)datos-empresas/la-popular/fotos/([A-Za-z0-9._-]+)$", ruta.split("?")[0].split("#")[0])
    if not m:
        return None
    f = os.path.join(FOTOS, m.group(1))
    return f if os.path.isfile(f) else None


def rutas_fotos(ctx):
    def servir(route):
        f = foto_privada(route.request.url)
        if f:
            route.fulfill(path=f, content_type="image/webp" if f.endswith(".webp") else None)
        else:
            route.continue_()
    ctx.route(re.compile(r".*/datos-empresas/la-popular/fotos/[^/]+$"), servir)
