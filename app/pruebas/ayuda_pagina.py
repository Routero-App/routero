"""
pruebas/ayuda_pagina.py — la página de la app (el antiguo app/index.html) ahora la genera Next.js (src/pages/_document.tsx).
Las pruebas del modo "index" abren/sirven el resultado renderizado: app/out/ (exportación estática de Next, sin minificar, con
copia de todo lo de public/: js/, css/, iconos/, legal/, sw.js, manifest.webmanifest). Equivalente en Node: ayuda_pagina.js.

  RAIZ_INDEX   carpeta que se sirve en el modo "index" (app/out)
  ruta_index() app/out/index.html, regenerado con `node herramientas/render-next.js` (cwd app/) si falta o si algo de src/ o
               public/ es más nuevo
"""
import os, subprocess

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAIZ_INDEX = os.path.join(APP, "out")
PUB = os.path.join(APP, "public")


def _mas_nuevo(carpeta, t):
    for base, _, archivos in os.walk(carpeta):
        for f in archivos:
            if os.path.getmtime(os.path.join(base, f)) > t:
                return True
    return False


def ruta_index():
    f = os.path.join(RAIZ_INDEX, "index.html")
    t = os.path.getmtime(f) if os.path.exists(f) else 0
    if not t or _mas_nuevo(os.path.join(APP, "src"), t) or _mas_nuevo(PUB, t):
        subprocess.run(["node", os.path.join("herramientas", "render-next.js")], cwd=APP, check=True)
    return f
