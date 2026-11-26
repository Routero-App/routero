#!/usr/bin/env python3
"""
pruebas/servidor_pages.py — sirve una carpeta (por omisión dist/sitio) con las cabeceras de SU archivo _headers, como hará
Cloudflare Pages, para probar la política de seguridad (CSP) sin publicar.
  Uso:  python3 pruebas/servidor_pages.py [carpeta] [puerto]      (solo 127.0.0.1)
  Desde Python:  srv, url = servidor(carpeta); ...; srv.shutdown()
  cabeceras_publicadas(carpeta) → reglas del _headers ({ruta: {cabecera: valor}})
  cabeceras_fuente()            → las de herramientas/cabeceras.js (la única fuente; node herramientas/cabeceras.js --json)
No habla con Cloudflare ni con ningún Supabase.
"""
import functools, http.server, json, os, re, subprocess, sys, threading

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SITIO = os.path.join(RAIZ, "dist", "sitio")


def leer_headers(texto):
    """Lee un _headers (formato de Cloudflare Pages): una línea con la ruta y debajo '  Nombre: valor'."""
    reglas, actual = {}, None
    for i, linea in enumerate(texto.splitlines(), 1):
        if not linea.strip() or linea.lstrip().startswith("#"):
            continue
        if not linea[0].isspace():
            actual = reglas.setdefault(linea.strip(), {})
            continue
        m = re.match(r"^\s+([A-Za-z0-9-]+):\s*(.*)$", linea)
        assert actual is not None and m, "_headers línea %d inválida: %r" % (i, linea)
        actual[m.group(1)] = m.group(2).strip()
    return reglas


def cabeceras_publicadas(carpeta=None):
    with open(os.path.join(carpeta or SITIO, "_headers"), encoding="utf8") as f:
        return leer_headers(f.read())


def cabeceras_fuente():
    return json.loads(subprocess.run(["node", os.path.join(RAIZ, "herramientas", "cabeceras.js"), "--json"],
                                     check=True, capture_output=True, text=True).stdout)


def _coincide(patron, ruta):
    """Rutas de _headers: literales y * (splat) como en Cloudflare Pages (sin :marcadores, que no usamos)."""
    return re.fullmatch(re.escape(patron).replace(r"\*", ".*"), ruta) is not None


def servidor(carpeta=None, puerto=0):
    carpeta = carpeta or SITIO
    reglas = cabeceras_publicadas(carpeta)

    class Manejador(http.server.SimpleHTTPRequestHandler):
        def end_headers(self):
            ruta = self.path.split("?")[0].split("#")[0]
            for patron, cab in reglas.items():
                if _coincide(patron, ruta):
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
