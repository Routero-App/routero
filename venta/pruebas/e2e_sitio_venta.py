#!/usr/bin/env python3
"""
pruebas/e2e_sitio_venta.py — web de venta (venta/ -> venta/dist/) en Chrome con Playwright.
Arma el sitio (node venta/build.js), lo sirve en http://127.0.0.1 y recorre TODAS las páginas en inglés y en español:
  · sin errores ni avisos de consola, sin errores de página, 0 peticiones fuera del propio sitio (ni fuentes, ni analítica);
  · un solo <h1>, <html lang> correcto, título y descripción, canonical y alternativas hreflang;
  · enlaces internos válidos (archivo y ancla #id existen), y el selector de idioma lleva a la misma página en el otro idioma;
  · CTAs: "Start free trial"/"Buy a plan" -> APP_URL/?crear=1 y "Sign in" -> APP_URL; el resto de enlaces externos solo mailto:;
  · sin "La Popular" ni marcas/datos reales; sin scripts, estilos ni manejadores en línea; CSP estricta en _headers;
  · APP_URL/SITE_URL son configuración: cambiarlos al armar cambia CTAs y sitemap.
Uso: python3 venta/pruebas/e2e_sitio_venta.py [--capturas]   (--capturas guarda inicio, precios y móvil en venta/capturas-revision/)
"""
import os, re, sys, json, subprocess, threading, http.server, functools, tempfile, shutil
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright

VENTA = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAIZ = os.path.dirname(VENTA)   # repository root
APP_DIR = os.path.join(RAIZ, "app")   # shared with the web app: legal/config.json and the axe-core copy used by its tests
DIST = os.path.join(VENTA, "dist")
CONFIG = json.load(open(os.path.join(VENTA, "config.json"), encoding="utf-8"))
APP = CONFIG["APP_URL"].rstrip("/")
PROHIBIDAS = ["la popular", "popular distributor", "thepopulardistributor", "phillybevtax", "267-304", "267 304", "lapopular",
              "coca-cola", "coca cola", "pepsi", "gatorade", "red bull", "monster energy", "nestle", "nestlé", "fiji water", "poland spring", "arizona"]


class Callado(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_error(self, code, message=None, explain=None):
        if code == 404 and os.path.exists(os.path.join(DIST, "404.html")):
            self.send_response(404); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
            self.wfile.write(open(os.path.join(DIST, "404.html"), "rb").read()); return
        super().send_error(code, message, explain)


def paginas():
    out = []
    for dp, _, fs in os.walk(DIST):
        for f in fs:
            if f == "index.html":
                rel = os.path.relpath(dp, DIST).replace(os.sep, "/")
                out.append("/" if rel == "." else "/" + rel + "/")
    return sorted(out)


def archivo_de(url_path):
    p = unquote(url_path)
    f = os.path.join(DIST, p.lstrip("/"))
    if p.endswith("/"): f = os.path.join(f, "index.html")
    return f


def main():
    capturas = "--capturas" in sys.argv
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    subprocess.run(["node", os.path.join(VENTA, "build.js")], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["node", os.path.join(VENTA, "herramientas", "generar-planes.js"), "--verificar"], check=True, stdout=subprocess.DEVNULL)
    lista = paginas()
    assert len(lista) >= 26 and len(lista) % 2 == 0, lista                       # 4 páginas + 4 legales, en dos idiomas
    paso("Armado correcto: %d páginas (en y es)" % len(lista))

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Callado, directory=DIST))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    origen = "http://127.0.0.1:%d" % srv.server_address[1]
    externas, errores = [], []
    enlaces_vistos = 0

    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = nav.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
        def filtro(route, req):
            if req.url.startswith(origen): return route.continue_()
            externas.append(req.url); route.abort()
        ctx.route("**/*", filtro)
        pg = ctx.new_page()
        pg.on("console", lambda m: errores.append("%s: %s" % (m.type, m.text)) if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: errores.append("pageerror: " + str(e)))
        pg.on("response", lambda r: errores.append("HTTP %s %s" % (r.status, r.url)) if r.status >= 400 and r.url.startswith(origen) and not r.url.endswith("/__404__") else None)

        for ruta in lista:
            es = ruta.startswith("/es/") or ruta == "/es/"
            pg.goto(origen + ruta, wait_until="load")
            pg.evaluate("() => Promise.all([...document.images].map(i => i.loading === 'lazy' ? (i.loading = 'eager', i.decode().catch(() => {})) : 0))")
            pg.wait_for_timeout(120)
            lang = pg.evaluate("() => document.documentElement.lang")
            assert lang == ("es" if es else "en"), (ruta, lang)
            assert pg.locator("h1").count() == 1, (ruta, "h1:", pg.locator("h1").count())
            assert pg.title().strip() and pg.locator('meta[name="description"]').get_attribute("content").strip(), ruta
            canon = pg.locator('link[rel="canonical"]').get_attribute("href")
            assert canon.startswith(CONFIG["SITE_URL"].rstrip("/")) and canon.endswith(ruta), (ruta, canon)
            hl = pg.evaluate("() => [...document.querySelectorAll('link[rel=alternate][hreflang]')].map(l => l.hreflang).sort()")
            assert hl == ["en", "es", "x-default"], (ruta, hl)
            assert pg.locator("img").evaluate_all("els => els.every(i => i.hasAttribute('alt'))"), ruta
            assert pg.locator("img").evaluate_all("els => els.every(i => i.naturalWidth > 0)"), (ruta, "imagen rota")
            # texto: sin marcas reales
            cuerpo = (pg.inner_text("body") + " " + pg.content()).lower()
            for mala in PROHIBIDAS: assert mala not in cuerpo, (ruta, mala)
            # sin contenido en línea
            html = open(archivo_de(ruta), encoding="utf-8").read()
            assert not re.search(r"<script", html, re.I) and not re.search(r"\sstyle\s*=", html, re.I) and not re.search(r"\son[a-z]+\s*=", html, re.I) and "<style" not in html.lower(), ruta
            # enlaces
            for a in pg.evaluate("() => [...document.querySelectorAll('a[href]')].map(a => ({ href: a.getAttribute('href'), cta: a.dataset.cta || '', texto: a.textContent.trim() }))"):
                h = a["href"]; enlaces_vistos += 1
                if h.startswith("mailto:"):
                    assert h.startswith("mailto:" + CONFIG["SOPORTE"]), (ruta, h); continue
                if h.startswith("http"):
                    assert h == APP + "/" or h.startswith(APP + "/?") or h == APP + "/legal/eliminar-cuenta.html", (ruta, "enlace externo no permitido", h)
                    if a["cta"] in ("trial", "buy"): assert h == APP + "/?" + CONFIG["CREAR_CUENTA_PARAM"], (ruta, a)
                    if a["cta"] == "signin": assert h == APP + "/", (ruta, a)
                    continue
                if h.startswith("#"):
                    assert pg.locator("[id='%s']" % h[1:]).count() == 1, (ruta, h); continue
                u = urlparse(h); assert h.startswith("/"), (ruta, h)
                f = archivo_de(u.path); assert os.path.isfile(f), (ruta, "enlace roto", h)
                if u.fragment: assert ('id="%s"' % u.fragment) in open(f, encoding="utf-8").read(), (ruta, h)
                assert not a["cta"], (ruta, a)
            # selector de idioma -> misma página en el otro idioma
            sel = pg.locator("a.idioma"); assert sel.count() == 1, ruta
            destino = sel.get_attribute("href")
            esperado = ("/" + ruta[4:]) if es else ("/es" + ruta)
            if ruta == "/es/": esperado = "/"
            if not ruta.startswith("/404"): assert destino == esperado, (ruta, destino, esperado)
        paso("%d páginas (en y es): lang, un h1, título/descripción, canonical, hreflang, imágenes cargadas, sin marcas reales ni 'La Popular'" % len(lista))
        paso("%d enlaces revisados: internos válidos (archivo y ancla), idioma cruzado, externos solo mailto: y APP_URL" % enlaces_vistos)

        # CTAs presentes donde deben
        pg.goto(origen + "/"); 
        assert pg.locator('a[data-cta="trial"]').count() >= 3 and pg.locator('a[data-cta="signin"]').count() >= 1
        pg.goto(origen + "/pricing/"); assert pg.locator('a[data-cta="trial"]').count() >= 4 and pg.locator('a[data-cta="buy"]').count() == 1
        assert pg.locator('a[data-cta="buy"]').get_attribute("href") == APP + "/?" + CONFIG["CREAR_CUENTA_PARAM"]
        paso("CTAs: Start free trial y Buy a plan -> %s/?%s ; Sign in -> %s/" % (APP, CONFIG["CREAR_CUENTA_PARAM"], APP))

        # Formularios: validación nativa, consentimientos independientes y borrador privado.
        for lang, prefix in (("en", ""), ("es", "/es")):
            for route, expected in (("/contact/", ["contact", "support"]), ("/demo/", ["demo"])):
                pg.goto(origen + prefix + route)
                assert pg.locator("form").count() == len(expected)
                for kind in expected:
                    form = pg.locator("#" + kind + " form")
                    assert form.get_attribute("action").startswith("mailto:" + CONFIG["SOPORTE"] + "?subject=")
                    assert form.get_attribute("method") == "post" and form.get_attribute("enctype") == "text/plain"
                    assert form.locator('input[type="checkbox"][required]').count() == 2
                    assert not form.evaluate("(f) => f.checkValidity()"), kind
                    form.locator('input[name="email"]').fill("visitor@example.test")
                    form.locator('textarea[name="message"]').fill("A sample question about the product")
                    assert not form.evaluate("(f) => f.checkValidity()"), "consents cannot be skipped"
                    form.locator('input[name="terms_read"]').check()
                    form.locator('input[name="privacy_permission"]').check()
                    assert form.evaluate("(f) => f.checkValidity()"), kind
                    assert form.locator('input[type="file"],input[type="password"],input[type="tel"]').count() == 0
                    assert form.locator('input[name="request_type"]').get_attribute("value") == kind
                    assert form.locator('input[name="source"]').get_attribute("value").startswith(CONFIG["SITE_URL"])
                # Never submit: opening a real email client is outside this test.
        paso("Contacto, demo y soporte: destinatario correcto, datos mínimos, validación nativa, dos consentimientos, sin envíos ni persistencia")
        for route in ("/", "/es/"):
            pmob = nav.new_page(viewport={"width": 390, "height": 844})
            pmob.route("**/*", filtro)
            pmob.goto(origen + route)
            trial = pmob.locator('.heroe a[data-cta="trial"]')
            box = trial.bounding_box()
            assert box and box["y"] + box["height"] <= 844, (route, "primary CTA below first screen", box)
            pmob.close()
        paso("Inicio móvil: la prueba gratis aparece en la primera pantalla (390 × 844)")

        pg.goto(origen + "/pricing/")
        # precios: salen de planes.json (definitivos desde el 25 nov 2026: sin aviso de propuesta)
        planes = json.load(open(os.path.join(VENTA, "datos", "planes.json"), encoding="utf-8"))
        assert planes["definitivo"] is True
        texto = pg.inner_text("main")
        for pl in planes["planes"]:
            assert pl["nombre"] in texto and ("$%d" % (pl["mensual_centavos"] // 100)) in texto, pl["id"]
        assert "not final" not in texto and "proposal" not in texto and "not open yet" not in texto
        pg.goto(origen + "/es/pricing/"); te = pg.inner_text("main"); assert "no son definitivos" not in te and "aún no está abierta" not in te
        paso("Precios: Essential/Distribution/Business con los montos de planes.json (generado de las migraciones), definitivos y sin avisos de propuesta")

        # FAQ: contenido pedido
        pg.goto(origen + "/faq/"); t = pg.locator("main").text_content().lower()
        for k in ("one per account", "star passprnt", "without internet", "coming soon", "privacy", "cookies"): assert k in t, k
        assert pg.locator("details").count() == 9
        pg.locator("details summary").first.click(); assert pg.locator("details[open]").count() == 1
        paso("FAQ: prueba (una por cuenta), datos y privacidad, sin conexión, impresoras, apps 'coming soon'; los <details> se abren con un clic")

        # legal
        for l, pre in (("en", ""), ("es", "/es")):
            for s, frag in (("terms", "Matias Velasquez"), ("privacy", "routero.support@gmail.com"), ("refunds", "routero.support@gmail.com"), ("cookies", "cookies")):
                pg.goto("%s%s/legal/%s/" % (origen, pre, s)); assert frag.lower() in pg.inner_text("main").lower(), (l, s)
                publicado = json.load(open(os.path.join(APP_DIR, "legal", "config.json"), encoding="utf-8"))["publicado"]
                assert pg.locator('meta[name="robots"][content="noindex"]').count() == (0 if publicado else 1), "noindex solo en borrador"
                assert "[PENDIENTE" not in pg.inner_text("main")
                if publicado: assert "to be set" not in pg.inner_text("main") and "Draft" not in pg.inner_text("main") and "Borrador" not in pg.inner_text("main")
        paso("Legales (terms, privacy, refunds, cookies; en y es) generados desde legal/*.md; noindex y aviso de borrador solo mientras legal/config.json no esté publicado")

        # axe-core (WCAG 2.x A/AA) en todas las páginas, escritorio y móvil
        axe = open(os.path.join(APP_DIR, "pruebas", "vendor", "axe.min.js"), encoding="utf-8").read()
        malas = []
        for ruta in lista:
            pg.goto(origen + ruta); pg.evaluate("() => document.querySelectorAll('details').forEach(d => d.open = true)"); pg.evaluate(axe)
            v = pg.evaluate("""async () => (await axe.run(document, { preload: false, runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations
                .map(v => v.id + ' x' + v.nodes.length + ' ' + v.nodes[0].target.join(' '))""")
            malas += [ruta + ": " + x for x in v]
        assert not malas, malas[:8]
        paso("axe-core WCAG 2.x A/AA (escritorio): 0 violaciones en las %d páginas" % len(lista))

        # accesibilidad básica: foco visible, teclado, saltar al contenido
        pg.goto(origen + "/"); pg.keyboard.press("Tab")
        assert pg.evaluate("() => document.activeElement.className") == "saltar"
        paso("Teclado: el primer Tab llega al enlace 'Skip to main content'")

        # sin desbordes horizontales en móvil
        mov = nav.new_context(viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True); mov.route("**/*", filtro)
        pm = mov.new_page()
        pm.on("console", lambda m: errores.append("%s: %s" % (m.type, m.text)) if m.type in ("error", "warning") else None)
        for ruta in lista:
            pm.goto(origen + ruta); pm.wait_for_timeout(100)
            ancho = pm.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
            assert ancho[0] <= ancho[1] + 1, (ruta, ancho)
        paso("Móvil 360 px: ninguna página se desborda en horizontal")

        if capturas:
            salida = os.path.join(VENTA, "capturas-revision"); os.makedirs(salida, exist_ok=True)
            c2 = nav.new_context(viewport={"width": 1360, "height": 900}); c2.route("**/*", filtro); p2 = c2.new_page()
            def recorrer(pagina):   # baja por toda la página para que Chrome pinte las imágenes antes de la captura completa
                alto = pagina.evaluate("() => document.documentElement.scrollHeight")
                for y in range(0, alto, 500): pagina.evaluate("(y) => window.scrollTo(0, y)", y); pagina.wait_for_timeout(120)
                pagina.evaluate("() => window.scrollTo(0, 0)"); pagina.wait_for_timeout(300)
            for nombre, ruta in (("inicio", "/"), ("precios", "/pricing/")):
                p2.goto(origen + ruta)
                p2.evaluate("() => document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager')"); p2.wait_for_timeout(3500); recorrer(p2)
                p2.screenshot(path=os.path.join(salida, "%s.png" % nombre), full_page=True)
            pm.goto(origen + "/"); pm.evaluate("() => document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager')"); pm.wait_for_timeout(3500); recorrer(pm)
            pm.screenshot(path=os.path.join(salida, "movil.png"), full_page=True)
            paso("Capturas guardadas en venta/capturas-revision/ (inicio, precios, móvil)")
        nav.close()
    srv.shutdown()

    assert not externas, "peticiones fuera del sitio: %s" % externas[:5]
    paso("0 peticiones externas (fuentes, imágenes y estilos son del propio sitio)")
    assert not errores, "Errores/avisos de consola o HTTP: %s" % errores[:5]
    paso("0 errores ni avisos de consola, 0 respuestas HTTP >= 400")

    # CSP y cabeceras
    h = open(os.path.join(DIST, "_headers"), encoding="utf-8").read()
    assert "script-src 'none'" in h and "default-src 'none'" in h and "unsafe-inline" not in h and "unsafe-eval" not in h and "frame-ancestors 'none'" in h
    assert not re.search(r"https?://(?!routerodispatch)", re.sub(r"[^\n]*(?:Sitemap)[^\n]*", "", h)), "la CSP no debe nombrar orígenes externos"
    robots = open(os.path.join(DIST, "robots.txt")).read(); sm = open(os.path.join(DIST, "sitemap.xml"), encoding="utf-8").read()
    legal_pub = json.load(open(os.path.join(APP_DIR, "legal", "config.json"), encoding="utf-8"))["publicado"]
    assert "Sitemap:" in robots and "hreflang=\"es\"" in sm, "sitemap"
    if legal_pub: assert sm.count("<loc>") == len(lista) and "/legal/" in sm, "sitemap: con los legales publicados"
    else: assert sm.count("<loc>") == len(lista) - 8 and "/legal/" not in sm, "sitemap: solo páginas indexables"
    paso("CSP estricta (default-src 'none', sin scripts ni 'unsafe-*'), robots.txt y sitemap.xml con hreflang (sin los legales en borrador)")

    # APP_URL y SITE_URL son configuración
    tmp = tempfile.mkdtemp(prefix="venta-")
    try:
        env = dict(os.environ, APP_URL="https://app.ejemplo.test", SITE_URL="https://www.ejemplo.test")
        subprocess.run(["node", os.path.join(VENTA, "build.js"), "--salida", tmp], check=True, env=env, stdout=subprocess.DEVNULL)
        home = open(os.path.join(tmp, "index.html"), encoding="utf-8").read()
        assert 'href="https://app.ejemplo.test/?crear=1"' in home and 'href="https://app.ejemplo.test/" data-cta="signin"' in home and "routero.netlify.app" not in home
        assert "https://www.ejemplo.test/sitemap.xml" in open(os.path.join(tmp, "robots.txt")).read()
        assert subprocess.run(["node", os.path.join(VENTA, "build.js"), "--salida", tmp], env=dict(os.environ, APP_URL="http://inseguro"), capture_output=True).returncode != 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    paso("APP_URL / SITE_URL por variable de entorno cambian CTAs, canonical y sitemap; una dirección que no es https:// se rechaza")
    print("\nTODO EN VERDE")


if __name__ == "__main__":
    main()
