#!/usr/bin/env python3
"""
pruebas/e2e_csp.py — el sitio PUBLICADO (dist/sitio armado como en Cloudflare Pages) servido con las cabeceras de su propio
dist/sitio/_headers (lo que de verdad servirá Pages; Content-Security-Policy incluida) y recorrido en Chrome: cualquier violación de
la política, error o petición a un servidor que no sea el Supabase simulado hace fallar la prueba. Antes comprueba que _headers
exista y coincida con herramientas/cabeceras.js (la única fuente).

  Arma el sitio con el mismo comando de Cloudflare Pages (node herramientas/build-pages.js app) si dist/sitio no es el publicado. Supabase (Auth, RPC y Storage) es SIEMPRE el servidor falso de pruebas/e2e_login.py: nunca se toca uno real.

Recorrido: pantalla de arranque (script externo) · service worker (precarga, control, sin internet) · crear empresa (registro) ·
producto con foto propia (Storage) y foto de referencia · cliente (Enter no envía el formulario) · punto de venta y cobro ·
vista previa del recibo · impresión del sistema (window.print) · exportar · cerrar sesión.   Uso: python3 pruebas/e2e_csp.py
"""
import json, os, re, shutil, struct, subprocess, sys, tempfile, zlib
from playwright.sync_api import sync_playwright
from pos_ayuda import elegir_metodo
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L
from idioma_es import IDIOMA_ES
from servidor_pages import servidor, cabeceras_publicadas, cabeceras_fuente, RAIZ

SITIO = os.path.join(RAIZ, "dist", "sitio")
EMPRESA = "e0000000-0000-4000-8000-0000000000c5"
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
ESCUCHA = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', function (e) {
  var d = e.violatedDirective + ' ← ' + e.blockedURI + ' (' + (e.sourceFile || '').split('/').pop() + ':' + e.lineNumber + ')';
  window.__csp.push(d); console.error('CSPVIOL ' + d);
});
"""


def png_bytes(ancho=64, alto=64):
    def trozo(t, d): c = struct.pack(">I", len(d)) + t + d; return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    crudo = b"".join(b"\x00" + b"".join(bytes((x * 4 % 256, y * 4 % 256, 150)) for x in range(ancho)) for y in range(alto))
    return b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0)) + trozo(b"IDAT", zlib.compress(crudo)) + trozo(b"IEND", b"")


# The published build needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY: the test uses the FAKE project of pruebas/e2e_login.py, so the
# CSP, the compiled configuration and the fake server agree. (herramientas/cabeceras.js reads the same variables: cabeceras_fuente().)
os.environ["ROUTERO_SUPABASE_URL"] = "https://" + L.HOST
os.environ["ROUTERO_SUPABASE_KEY"] = L.KEY
ENTORNO_LOCAL = {k: v for k, v in os.environ.items() if k not in ("ROUTERO_SUPABASE_URL", "ROUTERO_SUPABASE_KEY", "ROUTERO_PUBLICO")}


def reconstruir_local():
    """Leaves dist/ as a plain local `node build.js` makes it (no variables: login off) for the other tests."""
    subprocess.run(["node", "build.js"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL, env=ENTORNO_LOCAL)


def asegurar_sitio():
    """dist/sitio debe ser el publicado: compilado, sin la clave del piloto, con la configuración del Supabase falso y con _headers."""
    def publicado():
        try:
            app = [f for f in os.listdir(os.path.join(SITIO, "js")) if re.match(r"^app\.[0-9a-f]{10}\.js$", f)]
            js = open(os.path.join(SITIO, "js", app[0]), encoding="utf8").read() if len(app) == 1 else ""
            return "LP_SUPABASE=null" in js and ("https://" + L.HOST) in js and os.path.exists(os.path.join(SITIO, "_headers"))
        except OSError:
            return False
    if publicado() and os.environ.get("ROUTERO_CSP_SIN_BUILD") == "1":
        return False
    subprocess.run(["node", "herramientas/build-pages.js"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)
    assert publicado(), "no se pudo armar el sitio publicado"
    return True


def main():
    armado = asegurar_sitio()
    try:
        correr()
    finally:
        if armado:   # deja dist/ como lo arma node build.js para las demás pruebas
            reconstruir_local()


def correr():
    publicadas = cabeceras_publicadas(SITIO)
    assert publicadas == cabeceras_fuente(), "dist/sitio/_headers no coincide con herramientas/cabeceras.js: %s" % publicadas
    cab = publicadas["/*"]
    csp = cab["Content-Security-Policy"]
    assert "'unsafe-eval'" not in csp and not re.search(r"script-src[^;]*'unsafe-inline'", csp), csp
    # S-18: Supabase fijado al host exacto del proyecto configurado (nada de *.supabase.co)
    assert "*.supabase" not in csp, csp
    assert "connect-src 'self' https://%s wss://%s;" % (L.HOST, L.HOST) in csp and "img-src 'self' data: blob: https://%s;" % L.HOST in csp, csp
    srv, url = servidor(SITIO)
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    foto = os.path.join(tempfile.mkdtemp(), "foto.png"); open(foto, "wb").write(png_bytes())
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            falso = L.Falso({}, {})
            storage = {}
            ctx = nav.new_context(viewport={"width": 1194, "height": 834})
            ctx.add_init_script(IDIOMA_ES + "window.LP_SIN_ASISTENTE = true;" + ESCUCHA)   # splash y service worker REALES
            def supabase(route, req):
                ruta = re.sub(r"^https://[^/]+", "", req.url).split("?")[0]
                if req.method == "OPTIONS": return route.fulfill(status=204, headers=L.CORS)
                if ruta.startswith("/storage/v1/object/"):
                    clave = ruta.split("/routero-fotos/", 1)[-1]
                    if req.method == "POST":
                        storage[clave] = req.post_data_buffer; return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body='{"Key":"routero-fotos/%s"}' % clave)
                    if req.method == "GET": return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "image/png"}), body=png_bytes())
                if ruta.endswith("/rpc/routero_legal_estado") or ruta.endswith("/rpc/routero_legal_aceptar"):   # legales publicados: estado y evidencia simulados
                    h = {k.lower(): v for k, v in req.headers.items()}; correo = falso.correo_de(h); cuerpo = json.loads(req.post_data or "{}")
                    if ruta.endswith("estado"):
                        r = {"usuario_id": L.uid(correo), "habilitado": False, "vigente": True}
                    else:
                        r = {"id": cuerpo.get("p_evento"), "fecha_servidor": "2026-11-25T20:00:00Z", "registrado": True}
                    return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps(r))
                if ruta.endswith("/rpc/routero_crear_empresa"):   # id de empresa con forma de UUID (las rutas de Storage lo exigen)
                    h = {k.lower(): v for k, v in req.headers.items()}; correo = falso.correo_de(h); nombre = json.loads(req.post_data)["p_nombre"].strip()
                    falso.llamadas.append(("POST", ruta, {"p_nombre": nombre}, req.url))
                    falso.membresias.setdefault(correo, []).append({"empresa_id": EMPRESA, "empresa": nombre, "rol": "dueno", "marca": {"nombre": nombre}})
                    return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps({"empresa_id": EMPRESA, "rol": "dueno"}))
                return falso.manejar(route, req)
            ctx.route(re.compile(r"^https://%s/" % re.escape(L.HOST)), supabase)
            ws_vistos = []
            ctx.route_web_socket(re.compile(r"^wss://%s/" % re.escape(L.HOST)), lambda ws: ws_vistos.append(ws.url))   # Realtime simulado: nunca sale a internet
            externas = []
            def bloquear(route, req):
                externas.append(req.url); route.abort()
            ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1|%s)" % re.escape(L.HOST)), bloquear)
            pg = ctx.new_page()
            consola = []
            pg.on("console", lambda m: consola.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
            pg.on("pageerror", lambda e: consola.append("pageerror: " + str(e)))

            # ---- 0) las cabeceras llegan al navegador ----
            r = pg.goto(url)
            h = {k.lower(): v for k, v in r.headers.items()}
            assert h["content-security-policy"] == csp and h["x-content-type-options"] == "nosniff" and "frame-ancestors 'none'" in h["content-security-policy"], h
            assert h["referrer-policy"] == "strict-origin-when-cross-origin" and h["strict-transport-security"].startswith("max-age=") and "camera=(self)" in h["permissions-policy"], h
            assert all(h.get(k.lower()) == v for k, v in cab.items()), h
            paso("El sitio llega con las cabeceras de dist/sitio/_headers = herramientas/cabeceras.js (CSP estricta, nosniff, X-Frame-Options, Referrer-Policy, HSTS, Permissions-Policy)")

            # ---- 1) arranque: la pantalla de arranque (script externo) se retira y aparece la entrada ----
            pg.wait_for_selector("#lg-correo", timeout=15000)
            pg.wait_for_function("() => !document.getElementById('splash')", timeout=9000)
            paso("Arranque: la pantalla de arranque (js/arranque/splash.js) corre y se retira; aparece el inicio de sesión")

            # ---- 2) crear empresa (registro) ----
            pg.click("#lg-crear"); pg.wait_for_selector("#lg-empresa")
            pg.fill("#lg-empresa", "Panadería CSP"); pg.fill("#lg-correo", "csp@x.com"); pg.fill("#lg-clave", "clave1234")
            casillas = pg.locator(".legal-casillas input[type=checkbox]")   # con los legales publicados, el registro pide las dos casillas
            for i in range(casillas.count()): casillas.nth(i).check()
            pg.click("#lg-crear-ok")
            pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
            assert any(c[1].endswith("routero_crear_empresa") for c in falso.llamadas)
            paso("Registro: crear empresa y entrar (Auth y RPC hacia Supabase permitidos por connect-src)")

            # ---- 3) service worker (la app lo registra al terminar de arrancar, o sea, ya con sesión) ----
            pg.wait_for_function("() => navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))", timeout=20000)
            pg.wait_for_function("() => caches.keys().then(k => k.some(x => x.startsWith('routero-')))", timeout=20000)
            pg.reload(); pg.wait_for_selector("body.listo")
            pg.wait_for_timeout(500)
            info = pg.evaluate("async () => { const r = await navigator.serviceWorker.getRegistration(); return [!!navigator.serviceWorker.controller, r && r.active && r.active.state, (await caches.keys())]; }")
            assert info[0], "el service worker no controla la página: %s" % info
            antes = len(consola)
            ctx.set_offline(True); pg.reload(); pg.wait_for_selector("body.listo", timeout=15000); ctx.set_offline(False)
            del consola[antes:]   # sin internet el navegador avisa de las conexiones que no pudo abrir: no es una violación
            paso("Service worker: se registra bajo la CSP, precarga, controla la página y la app abre sin internet")

            # ---- 4) producto con foto propia + foto de referencia ----
            pid = pg.evaluate("""() => LP.datos.guardarProducto({ nombre: 'Pan de prueba', categoria: 'General', aplicaSodaTax: false, activo: true,
                variantes: [{ tamano: 'Unidad', sabor: '', unidades: 1, precio: 1500, existencias: 50, minimo: 0, activo: true, sinPrecio: false }] }).id""")
            pg.evaluate("l => { location.hash = l }", "#/catalogo/" + pid); pg.wait_for_selector("#pf-foto-vista")
            with pg.expect_file_chooser() as fc:
                pg.click("button[data-a=foto-producto]")
            fc.value.set_files(foto)
            pg.wait_for_selector("#pf-foto-vista img")
            try:
                pg.wait_for_function("() => document.querySelector('#pf-foto-vista img').naturalWidth > 0", timeout=5000)
            except Exception:
                raise AssertionError("la foto propia no se mostró; consola: %s" % consola[-5:])
            pg.click("button[data-a=guardar]")
            try:
                pg.wait_for_function("() => LP.syncEntidad.cuentas().pendientes === 0", timeout=15000)
            except Exception:
                raise AssertionError("la cola no se vació. cola=%s storage=%s llamadas=%s consola=%s" % (
                    pg.evaluate("() => JSON.stringify(LP.datos.cola().ops.map(o => [o.entidad, o.estado, o.error]))"), list(storage), [c[1] for c in falso.llamadas][-6:], consola[-6:]))
            assert len(storage) == 1, "la foto propia debe subir a Storage (sin fetch de data: bajo la CSP): %s" % list(storage)
            ref = pg.evaluate("id => LP.datos.producto(id).foto", pid)
            assert ref.startswith("storage:"), ref[:40]
            pg.evaluate("l => { location.hash = l }", "#/catalogo"); pg.wait_for_selector("#li-res")
            # S-12: lo publicado NO lleva las fotos de referencia de La Popular (ni de ninguna empresa real); una imagen del mismo origen sí carga
            assert not os.path.exists(os.path.join(SITIO, "datos-empresas")), "dist/sitio no debe llevar datos-empresas/"
            ok = pg.evaluate("""async f => new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false);
                i.src = f; })""", "iconos/icono-192.png")
            sin_foto = pg.evaluate("""async f => new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false);
                i.src = 'datos-empresas/la-popular/fotos/' + f; })""", "V-agua-deer-park.webp")
            assert not sin_foto, "la foto de La Popular no debe existir en lo publicado"
            assert ok, "una imagen del mismo origen (img-src 'self') no cargó"
            paso("Fotos: la foto propia se reduce, sube a Storage (fetch sin data:) y una imagen del mismo origen carga y las de La Popular no se publican; imágenes data:/blob: permitidas")

            # ---- 5) cliente: Enter no envía el formulario (antes onsubmit en línea) ----
            pg.evaluate("l => { location.hash = l }", "#/clientes/nuevo"); pg.wait_for_selector("#cf-nombre")
            pg.fill("#cf-nombre", "Cliente CSP"); pg.press("#cf-nombre", "Enter"); pg.wait_for_timeout(300)
            assert "clientes/nuevo" in pg.url and pg.locator("#cf-nombre").input_value() == "Cliente CSP", "Enter envió el formulario: " + pg.url
            pg.fill("#cf-telefono", "2155550111"); pg.click("#cf-guardar")
            pg.wait_for_function("() => LP.datos.clientes().some(c => c.nombre === 'Cliente CSP')")
            paso("Clientes: Enter en el formulario no lo envía y guardar funciona")

            # ---- 6) punto de venta y cobro ----
            pg.evaluate("l => { location.hash = l }", "#/pos"); pg.wait_for_selector("#pos-q")
            pg.fill("#pos-q", "pan"); pg.wait_for_selector(".renglon-var")
            pg.locator(".renglon-var").first.click(); pg.wait_for_selector(".modal .teclado")
            pg.locator(".modal .modal-pie button").last.click()
            pg.wait_for_selector("#pos-lineas .lt-fila:not(.lt-cab)")
            elegir_metodo(pg, "Efectivo"); pg.fill("#pos-recibido", "100.00")
            pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel")
            assert pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta').length") == 1
            paso("Punto de venta: buscar, agregar, cobrar en efectivo y vista previa del recibo (el <style> de la vista previa se aplica)")
            assert pg.evaluate("() => getComputedStyle(document.getElementById('vp-papel')).fontSize") != "16px", "el <style> de la vista previa no se aplicó"

            # ---- 7) system printer: the receipt is injected into the page with its <style> (no iframe, no script) and window.print() ----
            pg.evaluate("() => LP.impresionSistema.guardar({ metodo: 'sistema', papel: '80' })")
            pg.evaluate("""() => { window.__imp = 0; window.__rec = null;
                window.print = () => { window.__imp++; const c = document.getElementById('lp-impresion-sistema'), p = c && c.querySelector('[data-cols]');
                    window.__rec = c && { scripts: c.querySelectorAll('script').length, texto: p.textContent.length, fuente: getComputedStyle(p).fontSize,
                        ancho: getComputedStyle(p).width, estilo: !!document.getElementById('lp-impresion-sistema-estilo') }; }; }""")
            pg.locator(".modal .modal-pie button", has_text="Imprimir").click()
            pg.wait_for_function("() => window.__imp > 0", timeout=8000)
            r = pg.evaluate("() => window.__rec")
            assert r and r["scripts"] == 0 and r["texto"] > 50 and r["estilo"] and r["ancho"] == "576px" and r["fuente"] != "16px", r   # the injected <style> IS applied
            pg.evaluate("() => window.dispatchEvent(new Event('afterprint'))")
            pg.locator(".modal .modal-x").last.click()
            paso("Imprimir (impresora del sistema): el recibo se inserta sin <script>, su <style> se aplica y se llama a window.print()")

            # ---- 8) exportar (blob) ----
            pg.evaluate("l => { location.hash = l }", "#/config/respaldo"); pg.wait_for_selector("#sec-respaldo button[data-a=exportar]")
            with pg.expect_download() as d:
                pg.locator("#sec-respaldo button[data-a=exportar]").click()
            assert d.value.suggested_filename.endswith(".json")
            paso("Exportar respaldo (descarga por blob:) funciona")

            # ---- 9) páginas legales y eliminar cuenta (HTML estático con <style> propio) ----
            pg2 = ctx.new_page(); viol2 = []
            pg2.on("console", lambda m: viol2.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
            for u in ("legal/privacidad.html", "legal/terminos.html", "legal/eliminar-cuenta.html"):
                pg2.goto(url + u); pg2.wait_for_selector("main")
            pg2.close()
            assert not viol2, viol2
            paso("Páginas legales y de eliminar cuenta cargan sin violaciones")

            # ---- 10) cerrar sesión ----
            pg.click("#btn-salir"); pg.wait_for_selector("#lg-correo")

            # ---- 11) lo que impide la política ----
            limpias = list(consola); csp_antes = pg.evaluate("() => window.__csp.slice()")
            assert not csp_antes, "violaciones de CSP durante el recorrido normal: %s" % csp_antes[:5]
            bloq = pg.evaluate("""async () => { const r = {};
                try { const s = document.createElement('script'); s.textContent = 'window.__x = 1'; document.head.appendChild(s); r.inline = window.__x === 1; } catch (e) { r.inline = false; }
                try { await fetch('https://example.com/'); r.fetchExterno = true; } catch (e) { r.fetchExterno = false; }
                try { await fetch('data:text/plain,hola'); r.fetchData = true; } catch (e) { r.fetchData = false; }
                const a = document.createElement('div'); a.innerHTML = '<img src=x onerror="window.__y=1">'; document.body.appendChild(a);
                await new Promise(ok => setTimeout(ok, 300)); r.onerror = window.__y === 1; return r; }""")
            assert bloq == {"inline": False, "fetchExterno": False, "fetchData": False, "onerror": False}, bloq
            paso("La política bloquea de verdad: script en línea, onerror= inyectado y fetch a otros servidores")
            esperadas = pg.evaluate("() => window.__csp.length")
            assert esperadas >= 3, "las pruebas negativas deben generar violaciones: %s" % esperadas

            # ---- resultado: nada antes de las pruebas negativas (ni violaciones, ni errores, ni servidores ajenos) ----
            assert not limpias, "Errores o avisos de consola durante el recorrido: %s" % limpias[:5]
            assert not externas, "Peticiones a otros servidores: %s" % externas[:5]
            paso("0 violaciones de CSP no provocadas, 0 errores de consola y 0 peticiones a servidores ajenos")
            nav.close()
    finally:
        srv.shutdown()
    print("\nTODO EN VERDE")


if __name__ == "__main__":
    main()
