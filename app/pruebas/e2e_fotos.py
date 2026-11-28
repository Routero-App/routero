#!/usr/bin/env python3
"""
pruebas/e2e_fotos.py — Fotos de referencia de productos (Playwright + Chrome).
Uso: python3 pruebas/e2e_fotos.py        (corre `node build.js` antes; usa dist/sitio y dist/index.html)

A) dist/sitio servido por http (como Cloudflare Pages, con service worker):
   1. POS: cada renglón trae miniatura de 48 px fija, loading=lazy y decoding=async; las que tienen foto cargan de verdad;
      sin foto → marcador neutro del MISMO tamaño (no salta el diseño).
   2. Tocar la miniatura abre el visor y NO agrega el producto al pedido; tocar el renglón sí lo agrega.
   3. El service worker NO precarga las fotos y las guarda al vuelo (cache-first) la primera vez que se piden.
   4. Subir foto propia desde la ficha del producto y de una presentación: se reduce a ≤ 300 px / ≤ 60 KB,
      se guarda como data URL y se ve en el POS; "Quitar foto" la quita y la fusión de la semilla no la devuelve.
   5. Permisos: quien no edita el catálogo no puede cambiar fotos.
B) dist/index.html (archivo único): se ve bien sin las fotos del paquete (marcador neutro, sin pedir archivos ni errores de consola),
   pero una foto propia sí se ve.
"""
import functools, http.server, os, struct, sys, tempfile, threading, zlib
from playwright.sync_api import sync_playwright, expect
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, foto_privada   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SITIO = os.path.join(RAIZ, "dist", "sitio")
UNICO = os.path.join(RAIZ, "dist", "index.html")
CAP = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAP, exist_ok=True)
n = [0]


def paso(t):
    n[0] += 1
    print("  %2d. %s" % (n[0], t), flush=True)


def png(ruta, w=900, h=700):
    """PNG con degradado (no es una imagen trivial) para probar la reducción."""
    filas = b"".join(b"\x00" + bytes(((x * 255 // w) & 255, (y * 255 // h) & 255, 120) [i % 3] for x in range(w) for i in range(3)) for y in range(h))
    def trozo(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    open(ruta, "wb").write(b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b""))


def contexto(nav, errores, url_http=False):
    ctx = nav.new_context(viewport={"width": 1194, "height": 834}, accept_downloads=False)
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_SPLASH = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;" + ("" if url_http else " window.LP_SIN_SW = true;"))
    ctx.route("**/js/sync/supabase-config.js", lambda r: r.fulfill(status=200, content_type="text/javascript", body="window.LP_SUPABASE = {};"))
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append("consola: %s" % m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append("error de página: %s" % e))
    return ctx, pg


def ir(pg, r):
    pg.evaluate("r => { location.hash = '#/' + r }", r)
    pg.wait_for_timeout(250)


def buscar_pos(pg, q):
    ir(pg, "pos/nueva")
    pg.fill("#pos-q", q)
    pg.wait_for_timeout(350)


def parte_a(nav, url, tmp):
    errores = []
    ctx, pg = contexto(nav, errores, True)
    pedidas = []
    pg.on("request", lambda r: pedidas.append(r.url) if "/datos-empresas/" in r.url else None)
    ev = pg.evaluate
    pg.goto(url)
    pg.wait_for_selector("body.listo")
    pg.wait_for_function("() => navigator.serviceWorker.ready.then(r => !!r.active)")

    # 1) miniaturas en el POS -----------------------------------------------------------------
    assert not pedidas, "al abrir la app no se piden fotos: %s" % pedidas[:3]
    buscar_pos(pg, "coca")
    pg.wait_for_selector(".renglon-var .foto-mini img")
    filas = pg.locator(".renglon-var")
    assert filas.count() >= 5
    atributos = ev("""() => Array.from(document.querySelectorAll('.renglon-var .foto-mini img')).map(i => [i.getAttribute('loading'), i.getAttribute('decoding'), i.getAttribute('width'), i.getAttribute('height')])""")
    assert atributos and all(a == ["lazy", "async", "48", "48"] for a in atributos), atributos[:3]
    ev("() => { const m = document.querySelectorAll('.renglon-var .foto-mini img'); if (m.length) m[m.length - 1].scrollIntoView(); }")   # the list scrolls inside the left panel: bring the last rows into view so their lazy photos load
    pg.wait_for_function("() => Array.from(document.querySelectorAll('.renglon-var .foto-mini img')).every(i => i.complete && i.naturalWidth > 0)")
    cajas = ev("() => Array.from(document.querySelectorAll('.renglon-var .foto-mini')).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })")
    assert all(c == [48, 48] for c in cajas), cajas
    paso("POS: %d renglones con miniatura 48×48, lazy y async, y las fotos cargan de verdad" % len(cajas))
    # sin foto → marcador del mismo tamaño
    buscar_pos(pg, "aloevine")
    pg.wait_for_selector(".renglon-var .foto-mini.sin-foto")
    assert pg.locator(".renglon-var .foto-mini.sin-foto img").count() == 0
    c = ev("() => { const r = document.querySelector('.renglon-var .foto-mini.sin-foto').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] }")
    assert c == [48, 48] and pg.locator(".renglon-var .foto-mini.sin-foto svg").count() >= 1, c
    paso("Producto sin foto: marcador neutro del mismo tamaño (el diseño no salta)")
    pg.screenshot(path=os.path.join(CAP, "fotos-pos-sin-foto.png"))

    # 2) visor: tocar la miniatura no agrega al pedido ----------------------------------------
    buscar_pos(pg, "coca")
    pg.wait_for_selector(".renglon-var .foto-mini img")
    assert pg.locator("#pos-cuenta").inner_text().lower() == "productos en ticket (0)", pg.locator("#pos-cuenta").inner_text()
    pg.locator(".renglon-var .foto-mini[data-ver-foto]").first.click()
    pg.wait_for_selector(".modal .foto-visor img")
    assert pg.locator(".modal .teclado").count() == 0, "tocar la foto no debe abrir el diálogo de cantidad"
    src = pg.locator(".modal .foto-visor img").get_attribute("src")
    assert src.startswith("datos-empresas/") and ev("() => document.querySelector('.modal .foto-visor img').naturalWidth") > 0
    pg.screenshot(path=os.path.join(CAP, "fotos-visor.png"))
    pg.locator(".modal .modal-x").click()
    pg.wait_for_selector(".modal", state="detached")
    assert pg.locator("#pos-cuenta").inner_text().lower() == "productos en ticket (0)", "el producto no debe haberse agregado"
    paso("Tocar la miniatura abre el visor (foto grande) y no agrega nada al pedido")
    pg.locator(".renglon-var").first.click()
    pg.wait_for_selector(".modal .teclado")
    pg.locator(".modal .modal-x").click()
    pg.wait_for_selector(".modal", state="detached")
    paso("Tocar el renglón sigue abriendo la cantidad como siempre")

    # 3) service worker: no precarga fotos; las guarda al vuelo -------------------------------
    r = ev("""async () => {
      const out = { precarga: [], fotos: 0 };
      for (const k of await caches.keys()) { const c = await caches.open(k);
        const ks = (await c.keys()).map(x => x.url);
        if (k === 'fotos-referencia-v1') out.fotos = ks.filter(u => u.includes('/datos-empresas/')).length;
        else out.precarga = out.precarga.concat(ks.filter(u => u.includes('/datos-empresas/'))); }
      return out; }""")
    assert not r["precarga"], "el service worker no debe precargar fotos: %s" % r["precarga"][:3]
    assert r["fotos"] > 0, "las fotos vistas deben quedar en la copia al vuelo"
    paso("Service worker: 0 fotos precargadas, %d guardadas al vuelo al verlas (cache-first)" % r["fotos"])
    # …y se sirven desde la copia sin internet
    pg.evaluate("() => 1")
    ctx.set_offline(True)
    buscar_pos(pg, "coca")
    pg.wait_for_selector(".renglon-var .foto-mini img")
    ev("() => { const m = document.querySelectorAll('.renglon-var .foto-mini img'); if (m.length) m[m.length - 1].scrollIntoView(); }")   # the list scrolls inside the left panel: bring the last rows into view so their lazy photos load
    pg.wait_for_function("() => Array.from(document.querySelectorAll('.renglon-var .foto-mini img')).every(i => i.complete && i.naturalWidth > 0)")
    ctx.set_offline(False)
    paso("Sin internet las fotos ya vistas siguen saliendo (copia del service worker)")

    # 4) subir foto propia ---------------------------------------------------------------------
    grande = os.path.join(tmp, "foto.png")
    png(grande)
    pid = ev("() => LP.datos.productos().filter(p => p.nombre === 'Aloevine')[0].id")
    ir(pg, "catalogo/" + pid)
    pg.wait_for_selector("#pf-foto-vista")
    assert pg.locator("#pf-foto-vista .foto-mini.sin-foto").count() == 1
    with pg.expect_file_chooser() as fc:
        pg.click("button[data-a=foto-producto]")
    fc.value.set_files(grande)
    pg.wait_for_selector("#pf-foto-vista img")
    d = ev("() => document.querySelector('#pf-foto-vista img').getAttribute('src')")
    ancho = ev("() => document.querySelector('#pf-foto-vista img').naturalWidth")
    kb = len(d) * 3 / 4 / 1024
    assert d.startswith("data:image/webp") or d.startswith("data:image/jpeg"), d[:30]
    assert ancho <= 300 and kb <= 60, (ancho, kb)
    paso("Foto propia del producto: reducida a %d px y %.1f KB (%s)" % (ancho, kb, d.split(";")[0][5:]))
    # una presentación con foto propia
    with pg.expect_file_chooser() as fc:
        pg.click('button[data-a=foto-var][data-i="0"]')
    fc.value.set_files(grande)
    pg.wait_for_selector('.var-tarjeta[data-fila="0"] .foto-mini img')
    expect(pg.locator('.var-tarjeta[data-fila="0"] .var-foto')).to_contain_text("Foto propia de esta presentación")
    pg.click("button[data-a=guardar]")
    pg.wait_for_function("() => /#\\/catalogo\\/P/.test(location.hash)")
    p = ev("(id) => { const p = LP.datos.producto(id); return { foto: p.foto, v0: p.variantes[0].foto, v1: p.variantes[1] && p.variantes[1].foto } }", pid)
    assert p["foto"].startswith("data:image/") and p["v0"].startswith("data:image/") and not p["v1"], {k: (v or "")[:20] for k, v in p.items()}
    buscar_pos(pg, "aloevine")
    pg.wait_for_selector(".renglon-var .foto-mini img")
    srcs = ev("() => Array.from(document.querySelectorAll('.renglon-var .foto-mini img')).map(i => i.getAttribute('src').slice(0, 22))")
    assert len(srcs) >= 1 and all(s.startswith("data:image/") for s in srcs), srcs
    pg.screenshot(path=os.path.join(CAP, "fotos-pos-propia.png"))
    paso("Guardada como data URL en el producto y la presentación; se ve en el POS")

    # quitar foto: no vuelve con la fusión de la semilla
    pg.screenshot(path=os.path.join(CAP, "fotos-ficha.png"))
    sid = ev("() => LP.datos.productos().filter(p => p.nombre === '7 Up')[0].id")
    assert ev("(id) => !!LP.datos.producto(id).foto", sid), "7 Up trae foto de la semilla"
    ir(pg, "catalogo/" + sid)
    pg.wait_for_selector("button[data-a=quitar-foto-producto]")
    pg.click("button[data-a=quitar-foto-producto]")
    pg.click("button[data-a=guardar]")
    pg.wait_for_function("() => /#\\/catalogo\\/P/.test(location.hash)")
    pg.wait_for_timeout(500)
    assert ev("(id) => LP.datos.producto(id).foto", sid) == ""
    ev("() => LP.datos.guardarMeta('firmaSemilla', 'vieja')")
    pg.wait_for_timeout(300)
    pg.reload(); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(500)
    assert ev("(id) => LP.datos.producto(id).foto", sid) == "", "la foto quitada no debe volver con la semilla"
    assert ev("(id) => !!LP.datos.producto(id).variantes[0].foto", sid), "las fotos de las presentaciones no se tocan"
    paso("Quitar foto: se guarda vacía y la fusión de la semilla no la devuelve")

    # 5) permisos --------------------------------------------------------------------------------
    assert ev("() => LP.fotos.puedeEditar()") is True
    ev("() => LP.permisos.poner({ rol: 'vendedor', nombre: 'Ana', empresaId: 'x', usuarioId: 'u' })")
    assert ev("() => LP.fotos.puedeEditar()") is False
    ev("() => LP.permisos.poner({ rol: 'despacho', nombre: 'Ana', empresaId: 'x', usuarioId: 'u' })")
    assert ev("() => LP.fotos.puedeEditar()") is False
    ev("() => LP.permisos.poner({ rol: 'dueno', nombre: 'Ana', empresaId: 'x', usuarioId: 'u' })")
    assert ev("() => LP.fotos.puedeEditar()") is True
    ev("() => LP.permisos.poner({ rol: 'vendedor', nombre: 'Ana', empresaId: 'x', usuarioId: 'u' })")
    ir(pg, "catalogo")
    pg.wait_for_selector(".renglon-var .foto-mini")
    assert pg.locator("button[data-a=foto-producto]").count() == 0
    paso("Solo el dueño (catalogo:editar) cambia fotos; vendedor y despacho no, pero sí ven las miniaturas")
    ctx.close()
    assert not errores, "Errores de consola: %s" % errores
    paso("0 errores de consola")


def parte_b(nav, tmp):
    errores = []
    ctx, pg = contexto(nav, errores)
    pedidas = []
    pg.on("request", lambda r: pedidas.append(r.url) if r.url.startswith(("file:", "http")) and r.url != "file://" + UNICO else None)
    ev = pg.evaluate
    pg.goto("file://" + UNICO)
    pg.wait_for_selector("body.listo")
    buscar_pos(pg, "coca")
    pg.wait_for_selector(".renglon-var .foto-mini")
    assert pg.locator(".renglon-var .foto-mini img").count() == 0, "el archivo único no trae las fotos del paquete"
    assert pg.locator(".renglon-var .foto-mini.sin-foto").count() >= 5
    assert not pedidas, pedidas[:3]
    paso("Archivo único: marcador neutro en lugar de las fotos del paquete, sin pedir archivos")
    pg.screenshot(path=os.path.join(CAP, "fotos-archivo-unico.png"))
    pid = ev("() => LP.datos.productos().filter(p => p.nombre === 'Aloevine')[0].id")
    ev("(id) => { const p = LP.datos.producto(id); p.foto = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='; LP.datos.guardarProducto(p) }", pid)
    buscar_pos(pg, "aloevine")
    pg.wait_for_selector(".renglon-var .foto-mini img")
    paso("…pero una foto propia (data URL) sí se ve")
    ctx.close()
    assert not errores, "Errores de consola: %s" % errores
    paso("0 errores de consola")


def main():
    import subprocess
    r = subprocess.run(["node", "build.js"], cwd=RAIZ, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    tmp = tempfile.mkdtemp(prefix="fotos-")
    class Silencioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
        def translate_path(self, ruta):
            # the pilot's reference photos are not in any build: served from privado/la-popular/ as the seed fixture expects
            return foto_privada(ruta) or super().translate_path(ruta)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=SITIO))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    fallas = 0
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            for nombre, f in (("A) dist/sitio por http", lambda: parte_a(nav, "http://127.0.0.1:%d/index.html" % srv.server_address[1], tmp)),
                              ("B) dist/index.html (archivo único)", lambda: parte_b(nav, tmp))):
                print("\n== fotos: %s ==" % nombre)
                try:
                    f(); print("  OK")
                except Exception as e:  # noqa: BLE001
                    fallas += 1; print("  FALLA: %s" % e)
            nav.close()
    finally:
        srv.shutdown()
    print("\n%s" % ("TODO OK" if not fallas else "%d parte(s) con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
