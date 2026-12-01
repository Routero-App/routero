"""
pruebas/ayuda_servidor.py — Un solo servidor local para las pruebas de navegador.

  servidor_estatico(carpeta, traducir=None) → (srv, url)
      Sirve `carpeta` en http://127.0.0.1:<puerto libre>/ desde un hilo, sin escribir en la salida. `url` termina en "/".
      `traducir(ruta)` es opcional: si devuelve una ruta de archivo, se sirve ese archivo en vez del de la carpeta (así sirve
      e2e_fotos.py las fotos privadas del piloto, que no están en ningún armado).
      Al terminar: srv.shutdown().

El puerto lo elige el sistema, así que varias pruebas pueden correr a la vez. Para servir el sitio publicado con sus cabeceras
(_headers, CSP) está servidor_pages.py.
"""
import functools, http.server, threading


def servidor_estatico(carpeta, traducir=None):
    class Silencioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k):
            pass

        def translate_path(self, ruta):
            return (traducir(ruta) if traducir else None) or super().translate_path(ruta)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=carpeta))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, "http://127.0.0.1:%d/" % srv.server_address[1]
