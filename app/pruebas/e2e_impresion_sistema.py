#!/usr/bin/env python3
"""
pruebas/e2e_impresion_sistema.py — System printing (js/impresion/impresion-sistema.js) on the PUBLISHED site (dist/sitio built like
Cloudflare Pages) served with its own _headers (strict CSP), in Chrome. Supabase is the fake server of pruebas/e2e_login.py.

  1. Settings → Printer: choose "System printer" and 58 mm paper; saved on this device only (localStorage), not in the config.
  2. Sale with the company logo on the receipt; the preview offers 58 mm / 80 mm / Letter.
  3. Print: window.print (stubbed) is called with the receipt injected in the page: content, logo and 32 columns present;
     with print media only the receipt is shown, sized to the paper; afterprint removes it.  Letter: @page size letter.
  4. Native app (fake Capacitor + fake @capgo/capacitor-printer): Printer.printWebView is called instead of window.print.
  5. Star PassPRNT is still the flow when chosen (3″ / 4″ preview, LP.recibo.imprimir with method passprnt).
  0 CSP violations, 0 console errors, 0 requests to other servers. Screenshot: pruebas/capturas/impresion-sistema.png
Usage: python3 pruebas/e2e_impresion_sistema.py
"""
import base64, json, os, re, subprocess, sys
from playwright.sync_api import sync_playwright
from pos_ayuda import elegir_metodo
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L
from e2e_csp import asegurar_sitio, reconstruir_local, png_bytes, ESCUCHA, SITIO, EMPRESA, CAP
from servidor_pages import servidor, cabeceras_publicadas, cabeceras_fuente, RAIZ

LOGO = "data:image/png;base64," + base64.b64encode(png_bytes(40, 20)).decode()

CAP_FALSO = """
window.__nativo = [];
window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: n => n === 'Printer',
  Plugins: { Printer: {
    printWebView: o => { const c = document.getElementById('lp-impresion-sistema');
      window.__nativo.push({ via: 'printWebView', name: o && o.name, presente: !!c, texto: c ? c.textContent : '',
        cols: c ? c.querySelector('[data-cols]').getAttribute('data-cols') : null });
      return new Promise(ok => setTimeout(ok, 200)); },
    printHtml: o => { window.__nativo.push({ via: 'printHtml' }); return Promise.resolve(); } } } };
window.print = () => { window.__nativo.push({ via: 'window.print' }); };
"""

ESPIA_PRINT = """() => { window.__prints = [];
  window.print = () => { const c = document.getElementById('lp-impresion-sistema'), r = c && c.querySelector('[data-cols]'), img = c && c.querySelector('img');
    const est = document.getElementById('lp-impresion-sistema-estilo');
    window.__prints.push({ presente: !!c, texto: c ? c.textContent : '', cols: r && r.getAttribute('data-cols'), papel: r && r.getAttribute('data-papel'),
      logo: !!(img && img.src.startsWith('data:image/png') && img.complete && img.naturalWidth > 0),
      scripts: c ? c.querySelectorAll('script').length : -1, estilo: est ? est.textContent : '' }); }; }"""


def main():
    armado = asegurar_sitio()
    try:
        correr()
    finally:
        if armado:
            reconstruir_local()


def correr():
    assert cabeceras_publicadas(SITIO) == cabeceras_fuente(), "dist/sitio/_headers does not match herramientas/cabeceras.js"
    srv, url = servidor(SITIO)
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            falso = L.Falso({}, {})
            ctx = nav.new_context(viewport={"width": 1194, "height": 834})
            ctx.add_init_script("window.LP_SIN_ASISTENTE = true;" + ESCUCHA)
            def supabase(route, req):
                ruta = re.sub(r"^https://[^/]+", "", req.url).split("?")[0]
                if req.method == "OPTIONS": return route.fulfill(status=204, headers=L.CORS)
                if ruta.endswith("/rpc/routero_legal_estado") or ruta.endswith("/rpc/routero_legal_aceptar"):   # published legal documents: simulated status and acceptance evidence
                    h = {k.lower(): v for k, v in req.headers.items()}; correo = falso.correo_de(h); cuerpo = json.loads(req.post_data or "{}")
                    if ruta.endswith("estado"):
                        r = {"usuario_id": L.uid(correo), "habilitado": False, "vigente": True}
                    else:
                        r = {"id": cuerpo.get("p_evento"), "fecha_servidor": "2026-11-25T20:00:00Z", "registrado": True}
                    return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps(r))
                if ruta.endswith("/rpc/routero_crear_empresa"):
                    h = {k.lower(): v for k, v in req.headers.items()}; correo = falso.correo_de(h); nombre = json.loads(req.post_data)["p_nombre"].strip()
                    falso.llamadas.append(("POST", ruta, {"p_nombre": nombre}, req.url))
                    falso.membresias.setdefault(correo, []).append({"empresa_id": EMPRESA, "empresa": nombre, "rol": "dueno", "marca": {"nombre": nombre}})
                    return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps({"empresa_id": EMPRESA, "rol": "dueno"}))
                return falso.manejar(route, req)
            ctx.route(re.compile(r"^https://%s/" % re.escape(L.HOST)), supabase)
            ctx.route_web_socket(re.compile(r"^wss://%s/" % re.escape(L.HOST)), lambda ws: None)
            externas = []
            ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1|%s)" % re.escape(L.HOST)), lambda route, req: (externas.append(req.url), route.abort()))
            consola = []
            def escuchar(pg):
                pg.on("console", lambda m: consola.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
                pg.on("pageerror", lambda e: consola.append("pageerror: " + str(e)))
            pg = ctx.new_page(); escuchar(pg)

            pg.goto(url); pg.wait_for_selector("#lg-correo", timeout=15000)
            pg.click("#lg-crear"); pg.wait_for_selector("#lg-empresa")
            pg.fill("#lg-empresa", "Print Test Bakery"); pg.fill("#lg-correo", "print@x.com"); pg.fill("#lg-clave", "clave1234")
            casillas = pg.locator(".legal-casillas input[type=checkbox]")   # the sign-up now asks for both legal checkboxes (Terms, Privacy)
            for i in range(casillas.count()): casillas.nth(i).check()
            pg.click("#lg-crear-ok")
            pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
            paso("Published site with strict CSP: company created (fake Supabase)")

            # ---- 1) settings: per-device method + paper ----
            antes = pg.evaluate("() => JSON.stringify(LP.datos.config().impresion)")
            assert pg.evaluate("() => LP.impresionSistema.metodo(LP.datos.config())") == "passprnt", "default must stay Star PassPRNT"
            pg.evaluate("l => { location.hash = l }", "#/config/impresora"); pg.wait_for_selector("#sec-impresora input[name=ci-metodo][value=sistema]")
            assert pg.locator("#sec-impresora input[name=ci-metodo][value=passprnt]").is_checked()
            pg.locator("#sec-impresora input[name=ci-metodo][value=sistema]").check()
            pg.locator("#ci-papel-sis [data-ps='58']").click()
            pg.locator("#sec-impresora button[data-a=guardar]").click()
            pg.wait_for_timeout(300)
            pref = pg.evaluate("() => JSON.parse(localStorage.getItem('routero:impresion'))")
            assert pref == {"metodo": "sistema", "papel": "58"}, pref
            assert json.loads(pg.evaluate("() => JSON.stringify(LP.datos.config().impresion)"))["metodo"] == json.loads(antes)["metodo"], "the method must not be written into the company config"
            pg.reload(); pg.wait_for_selector("body.listo")
            pg.evaluate("l => { location.hash = l }", "#/config/impresora"); pg.wait_for_selector("#sec-impresora input[name=ci-metodo][value=sistema]")
            assert pg.locator("#sec-impresora input[name=ci-metodo][value=sistema]").is_checked() and "activo" in pg.locator("#ci-papel-sis [data-ps='58']").get_attribute("class")
            paso("Settings → Printer: 'System printer' + 58 mm saved on this device (localStorage), company config untouched, kept after reload")

            # ---- 2) sale with the company logo ----
            pg.evaluate("logo => { const c = LP.datos.config(); c.marca.logo = logo; c.marca.logoEnRecibo = true; LP.datos.guardarConfig(c); }", LOGO)
            pg.evaluate("""() => LP.datos.guardarProducto({ nombre: 'Sourdough loaf', categoria: 'General', aplicaSodaTax: false, activo: true,
                variantes: [{ tamano: 'Unit', sabor: '', unidades: 1, precio: 650, existencias: 50, minimo: 0, activo: true, sinPrecio: false }] })""")
            pg.evaluate("l => { location.hash = l }", "#/pos"); pg.wait_for_selector("#pos-q")
            pg.fill("#pos-q", "sourdough"); pg.wait_for_selector(".renglon-var")
            pg.locator(".renglon-var").first.click(); pg.wait_for_selector(".modal .teclado")
            pg.locator(".modal .modal-pie button").last.click()
            pg.wait_for_selector("#pos-lineas .lt-fila:not(.lt-cab)")
            elegir_metodo(pg, "Efectivo"); pg.fill("#pos-recibido", "20.00")
            pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel")
            botones = pg.locator(".modal [data-papel]").evaluate_all("bs => bs.map(b => [b.getAttribute('data-papel'), b.textContent, b.classList.contains('activo')])")
            assert botones == [["58", "58 mm", True], ["80", "80 mm", False], ["carta", "Letter", False]], botones
            assert "System printer" in pg.locator("#vp-info").inner_text() and pg.locator("#vp-papel").get_attribute("data-cols") == "32"
            pg.wait_for_function("() => { const i = document.querySelector('#vp-papel img'); return i && i.naturalWidth > 0; }")
            pg.wait_for_function("() => !document.getElementById('splash')", timeout=9000)
            pg.screenshot(path=os.path.join(CAP, "impresion-sistema.png"))
            paso("Receipt preview for the system printer: 58 mm / 80 mm / Letter, 32 columns, company logo shown (screenshot impresion-sistema.png)")

            # ---- 3) print: window.print stubbed ----
            pg.evaluate(ESPIA_PRINT)
            pg.locator("#vp-imprimir").click()
            pg.wait_for_function("() => window.__prints.length === 1", timeout=8000)
            r = pg.evaluate("() => window.__prints[0]")
            assert r["presente"] and r["cols"] == "32" and r["papel"] == "58" and r["scripts"] == 0, r
            assert "Bakery" in r["texto"] and "Sourdough loaf" in r["texto"] and "$6.50" in r["texto"], r["texto"][:300]
            assert r["logo"], "company logo missing from the printed receipt"
            assert "@page{size:58mm auto;margin:0}" in r["estilo"], r["estilo"][:200]
            pg.emulate_media(media="print")
            vista = pg.evaluate("""() => { const c = document.getElementById('lp-impresion-sistema'), r = c.querySelector('[data-cols]');
                const app = [...document.body.children].filter(e => e !== c && getComputedStyle(e).display !== 'none' && e.tagName !== 'SCRIPT' && e.tagName !== 'STYLE');
                return { visible: getComputedStyle(c).visibility, display: getComputedStyle(c).display, zoom: getComputedStyle(r).zoom, otros: app.map(e => e.id || e.className) }; }""")
            pg.emulate_media(media="screen")
            assert vista["visible"] == "visible" and vista["display"] == "block" and not vista["otros"], vista
            assert abs(float(vista["zoom"]) - 58 * 96 / 25.4 / 384) < 0.01, vista
            assert pg.evaluate("() => getComputedStyle(document.getElementById('lp-impresion-sistema')).visibility") == "hidden", "must be invisible on screen"
            pg.evaluate("() => window.dispatchEvent(new Event('afterprint'))")
            assert pg.evaluate("() => !document.getElementById('lp-impresion-sistema') && !document.getElementById('lp-impresion-sistema-estilo')"), "afterprint must remove the receipt"
            paso("Print (58 mm): window.print() with the receipt in the page (content, logo, 32 columns, no script); print media shows only the receipt at 58 mm; afterprint cleans up")

            pg.locator(".modal [data-papel=carta]").click()
            assert pg.locator("#vp-papel").get_attribute("data-cols") == "60"
            pg.locator("#vp-imprimir").click()
            pg.wait_for_function("() => window.__prints.length === 2", timeout=8000)
            r2 = pg.evaluate("() => window.__prints[1]")
            assert r2["papel"] == "carta" and r2["cols"] == "60" and "@page{size:letter;margin:12.7mm}" in r2["estilo"] and r2["logo"], r2["estilo"][:200]
            pg.evaluate("() => window.dispatchEvent(new Event('afterprint'))")
            pg.locator(".modal .modal-x").last.click()
            paso("Print (Letter): US Letter page, 60 columns, logo included")

            venta = pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta')[0].id")
            viol = pg.evaluate("() => window.__csp.slice()")
            pg.close()   # Routero allows one open window per device

            # ---- 4) native app: fake Capacitor + printer plugin ----
            pn = ctx.new_page(); escuchar(pn)
            pn.add_init_script(CAP_FALSO)
            pn.goto(url)
            try:
                pn.wait_for_selector("body.listo", timeout=15000)
            except Exception:
                raise AssertionError("native page did not start: %s | %s" % (consola[-5:], pn.evaluate("() => [document.body.className, location.href, document.body.innerText.slice(0, 300)]")))
            assert pn.evaluate("() => LP.nativo.activo && !!LP.impresionSistema.pluginNativo()")
            pn.evaluate("id => LP.impresion.vistaPrevia({ tipo: 'venta', id })", venta); pn.wait_for_selector(".modal #vp-papel")
            pn.locator("#vp-imprimir").click()
            pn.wait_for_function("() => window.__nativo.length > 0 && !document.getElementById('lp-impresion-sistema')", timeout=8000)
            nat = pn.evaluate("() => window.__nativo")
            assert len(nat) == 1 and nat[0]["via"] == "printWebView" and nat[0]["presente"] and nat[0]["cols"] == "32" and "Sourdough loaf" in nat[0]["texto"], nat
            viol += pn.evaluate("() => window.__csp.slice()")
            pn.close()
            paso("Native app: Printer.printWebView (AirPrint / Android print) prints the injected receipt; no window.print; removed afterwards")

            # ---- 5) Star PassPRNT unchanged ----
            pg = ctx.new_page(); escuchar(pg)
            pg.goto(url); pg.wait_for_selector("body.listo", timeout=15000)
            pg.evaluate("() => LP.impresionSistema.guardar({ metodo: 'passprnt' })")
            pg.evaluate("""() => { window.__pass = []; const o = LP.recibo.imprimir;
                LP.recibo.imprimir = (l, c, op) => { window.__pass.push({ metodo: c.impresion.metodo, papel: c.impresion.papel, back: op && op.back }); return { ok: true, metodo: 'passprnt', copias: 1 }; }; }""")
            pg.evaluate("id => LP.impresion.vistaPrevia({ tipo: 'venta', id })", venta); pg.wait_for_selector(".modal #vp-papel")
            botones = pg.locator(".modal [data-papel]").evaluate_all("bs => bs.map(b => b.getAttribute('data-papel'))")
            assert botones == ["3", "4"] and "Star PassPRNT" in pg.locator("#vp-info").inner_text(), botones
            pg.locator("#vp-imprimir").click(); pg.wait_for_timeout(300)
            ps = pg.evaluate("() => window.__pass")
            assert len(ps) == 1 and ps[0]["metodo"] == "passprnt" and ps[0]["papel"] == "3" and "lp_doc=venta" in ps[0]["back"], ps
            assert not pg.evaluate("() => !!document.getElementById('lp-impresion-sistema')")
            pg.locator(".modal .modal-x").last.click()
            paso("Star PassPRNT chosen again: 3″ / 4″ preview and the PassPRNT print path (no system print)")

            viol += pg.evaluate("() => window.__csp.slice()")
            assert not viol, "CSP violations: %s" % viol[:5]
            assert not consola, "console errors: %s" % consola[:5]
            assert not externas, "requests to other servers: %s" % externas[:5]
            paso("0 CSP violations, 0 console errors, 0 requests to other servers")
            nav.close()
    finally:
        srv.shutdown()
    print("\nTODO EN VERDE")


if __name__ == "__main__":
    main()
