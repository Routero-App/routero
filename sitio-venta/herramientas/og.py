#!/usr/bin/env python3
"""Genera sitio-venta/img/og.png (1200x630, imagen para compartir) desde la portada ya armada en dist-venta/ (datos de ejemplo inventados).
Uso: node sitio-venta/build.js && python3 sitio-venta/herramientas/og.py"""
import os, threading, http.server, functools
from playwright.sync_api import sync_playwright
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
class Callado(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Callado, directory=os.path.join(RAIZ, "dist-venta")))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = nav.new_page(viewport={"width": 1200, "height": 760})
    pg.goto("http://127.0.0.1:%d/" % srv.server_address[1]); pg.wait_for_timeout(3600)
    pg.screenshot(path=os.path.join(RAIZ, "sitio-venta", "img", "og.png"), clip={"x": 0, "y": 70, "width": 1200, "height": 630})
    nav.close()
srv.shutdown()
print("og.png listo")
