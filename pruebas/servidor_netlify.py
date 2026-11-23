#!/usr/bin/env python3
"""
pruebas/servidor_netlify.py — sirve una carpeta (por omisión dist/sitio) con las MISMAS cabeceras que netlify.toml
([[headers]] for = "/*"), para probar la política de seguridad (CSP) sin publicar.
  Uso:  python3 pruebas/servidor_netlify.py [carpeta] [puerto]      (solo 127.0.0.1)
  Desde Python:  srv, url = servidor(carpeta); ...; srv.shutdown()
Solo lee netlify.toml; no habla con Netlify ni con ningún Supabase.
"""
import functools, http.server, os, sys, threading, tomllib

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def cabeceras_netlify(ruta=None):
    """Cabeceras del bloque for = "/*" de netlify.toml."""
    with open(ruta or os.path.join(RAIZ, "netlify.toml"), "rb") as f:
        t = tomllib.load(f)
    h = {}
    for b in t.get("headers", []):
        if b.get("for") == "/*":
            h.update(b.get("values", {}))
    return h


def servidor(carpeta=None, puerto=0):
    carpeta = carpeta or os.path.join(RAIZ, "dist", "sitio")
    cab = cabeceras_netlify()

    class Manejador(http.server.SimpleHTTPRequestHandler):
        def end_headers(self):
            for k, v in cab.items():
                self.send_header(k, v)
            super().end_headers()

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", puerto), functools.partial(Manejador, directory=carpeta))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, "http://127.0.0.1:%d/" % srv.server_address[1]


if __name__ == "__main__":
    srv, url = servidor(sys.argv[1] if len(sys.argv) > 1 else None, int(sys.argv[2]) if len(sys.argv) > 2 else 0)
    print(url, flush=True)
    threading.Event().wait()
