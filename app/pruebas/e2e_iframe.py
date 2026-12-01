#!/usr/bin/env python3
"""
pruebas/e2e_iframe.py — la app (dist/index.html) dentro de un <iframe sandbox="allow-scripts
allow-same-origin allow-modals allow-popups allow-downloads">, built with DOM calls in montar_iframe()
(no HTML file: the parent is a plain-text file of pruebas/ shown by Chrome, so the app keeps a file:// parent of the same origin).
Comprueba: arranca · guarda datos (o avisa claro) · Imprimir no rompe y ofrece el navegador ·
exportar respaldo funciona · 0 errores de consola.   Uso: python3 pruebas/e2e_iframe.py
"""
import os, sys
from playwright.sync_api import sync_playwright, expect
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

# Simulates the app embedded in another page (a site preview, etc.): a full-page iframe with the sandbox flags below.
MONTAR_IFRAME = """() => {
  document.title = 'Prueba: la app dentro de un iframe';
  document.documentElement.lang = 'es';
  document.head.replaceChildren();
  document.body.replaceChildren();
  for (const el of [document.documentElement, document.body]) Object.assign(el.style, { margin: '0', height: '100%' });
  const fr = document.createElement('iframe');
  fr.id = 'app';
  fr.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals allow-popups allow-downloads');
  Object.assign(fr.style, { border: '0', width: '100%', height: '100%', display: 'block' });
  fr.src = '../../dist/index.html';
  document.body.append(fr);
}"""

def montar_iframe(pg):
    # Any plain file of pruebas/ works as the parent; Chrome shows it as text with no scripts of its own. The iframe's
    # relative src (../../dist/index.html) resolves from pruebas/vendor/ to app/dist/index.html, the page the old iframe.html loaded.
    pg.goto("file://" + os.path.join(RAIZ, "pruebas", "vendor", "axe-LICENSE.txt"))
    pg.evaluate(MONTAR_IFRAME)

def main():
    errores = []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = nav.new_context(viewport={"width": 1194, "height": 834}, accept_downloads=True)
        ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
        rutas_fotos(ctx)
        pg = ctx.new_page()
        pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: errores.append(str(e)))
        montar_iframe(pg)
        fr = pg.frame_locator("#app")
        f = pg.frame(url=lambda u: u.endswith("dist/index.html") or "dist/index.html" in u)
        fr.locator("body.listo").wait_for(timeout=15000)
        f = [x for x in pg.frames if "dist/index.html" in x.url][0]
        motor = f.evaluate("() => LP.datos.motor()")
        print("  1. Arranca dentro del iframe · motor de datos:", motor)
        if motor == "memoria":
            expect(fr.locator(".modal")).to_contain_text("No se pueden guardar")
            print("  2. No puede guardar y lo AVISA en pantalla")
            fr.locator(".modal-pie button").first.click()
        else:
            f.evaluate("location.hash = '#/clientes/nuevo'")
            fr.locator("#cf-nombre").fill("Cliente Iframe")
            fr.locator("#cf-telefono").fill("2155550111")
            fr.locator("#cf-guardar").click()
            f.wait_for_function("() => LP.datos.estado() === 'guardado' && LP.datos.clientes().some(c => c.nombre === 'Cliente Iframe')")
            montar_iframe(pg)  # reload: same parent page, iframe built again
            fr.locator("body.listo").wait_for(timeout=15000)
            f = [x for x in pg.frames if "dist/index.html" in x.url][0]
            assert f.evaluate("() => LP.datos.clientes().some(c => c.nombre === 'Cliente Iframe')"), "no persistió en el iframe"
            print("  2. Guarda datos y siguen al recargar")
        # Imprimir con PassPRNT dentro del iframe: no rompe y ofrece el navegador
        f.evaluate("location.hash = '#/config/impresora'")
        fr.locator("#sec-impresora button[data-a=prueba]").click()
        fr.locator(".modal-pie button", has_text="Imprimir").click()
        expect(fr.locator(".modal").last).to_contain_text("navegador", timeout=8000)
        assert fr.locator(".modal").last.locator("button", has_text="Imprimir desde el navegador").count() == 1
        f.evaluate("() => { window.__imp = 0; new MutationObserver(() => { const x = document.getElementById('lp-recibo-iframe'); if (x && !x.__p) { x.__p = 1; x.contentWindow.print = () => window.__imp++; } }).observe(document.body, {childList: true}); }")
        fr.locator(".modal").last.locator("button", has_text="Imprimir desde el navegador").click()
        f.wait_for_function("() => window.__imp > 0", timeout=5000)
        print("  3. Imprimir (PassPRNT) no rompe: ofrece y usa 'Imprimir desde el navegador'")
        fr.locator(".modal .modal-x").last.click()
        # Exportar respaldo
        f.evaluate("location.hash = '#/config/respaldo'")
        with pg.expect_download() as d:
            fr.locator("#sec-respaldo button[data-a=exportar]").click()
        assert d.value.suggested_filename.startswith("la-popular-respaldo-")
        print("  4. Exportar respaldo descarga", d.value.suggested_filename)
        ok = not errores
        print("  5. Errores de consola:", len(errores), errores[:3])
        nav.close()
    print("\nTODO EN VERDE" if ok else "\nCON FALLAS")
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
