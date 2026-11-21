"""Idiomas (inglés por defecto, español, persistencia por dispositivo, formatos de fecha/dinero, recibo, pantalla de entrada).
Uso: python pruebas/e2e_idioma.py [index|dist]
NO usa IDIOMA_ES: justamente prueba lo que pasa sin haber elegido idioma."""
import os, re, sys
from playwright.sync_api import sync_playwright, expect
import e2e_login as L

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
# Palabras que en una pantalla en inglés delatan un texto sin traducir (los datos del usuario, como nombres de productos, no se miran)
ESPANOL = re.compile(r"\b(Cargando|Guardar|Cancelar|Cliente|Clientes|Ventas|Inicio|Configuración|Catálogo|Entregas|Pagos|Existencias|"
                     r"Buscar|Agregar|Nuevo|Nueva|Borrar|Imprimir|Vender|Cobrar|Saldo|Fecha|Teléfono|Dirección|Precio|Notas?|"
                     r"Pendiente|Pagado|Efectivo|Gracias|compra|hoy|ticket abierto|No hay|Elija|Escriba|Seleccione)\b")


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    errores = []

    # ---------------- A) la app sin inicio de sesión ----------------
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script("window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.goto(url); pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => localStorage.getItem('routero:idioma')") is None
    assert pg.evaluate("() => LP.i18n.idioma()") == "en"
    assert pg.evaluate("() => document.documentElement.lang") == "en"
    assert pg.title().endswith("· Sales"), pg.title()
    paso("Sin haber elegido nada, la app arranca en inglés (idioma 'en', <html lang>, título)")

    def sin_espanol(pantalla):
        pg.evaluate("r => { location.hash = '#/' + r }", pantalla); pg.wait_for_timeout(350)
        txt = pg.evaluate("() => document.body.innerText")
        malos = ESPANOL.findall(txt)
        assert not malos, "texto en español en inglés (%s): %s" % (pantalla, sorted(set(malos)))
        return txt

    inicio = sin_espanol("inicio")
    assert pg.evaluate("() => LP.t('app.1')") == "Home" and "Home" in pg.evaluate("() => document.querySelector('#nav-lateral').innerText")
    menu = pg.evaluate("() => [...document.querySelectorAll('#nav-lateral .nav-item span')].map(e => e.textContent)")
    assert menu[:2] == ["Home", "Point of Sale"], menu
    pg.screenshot(path=os.path.join(CAP, "%s-idioma-en-inicio.png" % nombre))
    paso("Inicio en inglés: menú %s…, sin palabras en español" % menu[:3])

    # una venta completa por la interfaz (cliente y producto propios, así sirve igual con la semilla genérica)
    pg.evaluate("""() => { LP.datos.guardarCliente({ nombre: 'Bodega Test', direccion: '1 Main St', telefono: '2155550101', zona: 'Centro' });
        LP.datos.guardarProducto({ nombre: 'Test Juice', categoria: 'General', aplicaSodaTax: false, activo: true,
          variantes: [{ tamano: '16 oz', sabor: 'Mango', unidades: 12, precio: 2000, existencias: 50, minimo: 0, activo: true, sinPrecio: false }] }); }""")
    pg.evaluate("() => { location.hash = '#/pos/nueva' }"); pg.wait_for_selector("#pos-btn-cliente")
    sin_espanol("pos/nueva")
    pg.click("#pos-btn-cliente"); pg.fill("#bc-q", "Bodega Test"); pg.wait_for_timeout(300)
    pg.locator(".modal [data-id]").first.click()
    pg.fill("#pos-q", "Test Juice"); pg.wait_for_timeout(300)
    pg.locator(".renglon-var", has_text="Test Juice").first.click()
    pg.locator(".modal #sv-agregar").click(); pg.wait_for_timeout(200)
    txt = pg.evaluate("() => document.body.innerText")
    assert not ESPANOL.findall(txt), sorted(set(ESPANOL.findall(txt)))
    pg.locator("#pos-metodos [data-m=Efectivo]").click()
    pg.fill("#pos-recibido", "100.00")
    pg.screenshot(path=os.path.join(CAP, "%s-idioma-en-pos.png" % nombre))
    pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel")
    papel = pg.inner_text("#vp-papel")
    assert "Customer signature" in papel and "Payments:" in papel, papel
    # el encabezado y el pie son texto de la empresa (datos), no de la app: se miran las etiquetas del recibo
    assert not re.findall(r"PAGADO|Vendedor|Zona:|Entrega:|Fecha:|Pagos:|Cambio:|Recibido:|Saldo:|Firma del cliente|Artículos", papel), "recibo con español: " + papel
    assert re.search(r"[A-Z][a-z]{2} \d{1,2}, 2\d{3}\s+\d{1,2}:\d\d [AP]M", papel), "fecha del recibo en inglés (Nov 12, 2026  5:35 PM): " + papel[:200]
    assert "$" in papel and "Cash" in papel, papel
    pg.screenshot(path=os.path.join(CAP, "%s-idioma-en-recibo.png" % nombre))
    paso("POS y recibo de la venta en inglés: etiquetas Customer signature, Cash, fecha Nov 12, 2026  5:35 PM, sin español")
    pg.keyboard.press("Escape")

    # formatos por idioma
    f = pg.evaluate("""() => ({ d: LP.util.dinero(123456), dn: LP.util.dinero(-100), h: LP.util.hora('2026-11-12T17:35:00'), l: LP.util.fechaLarga('2026-11-12'),
                               c: LP.util.fechaCorta('2026-11-12'), num: LP.i18n.numero(1234567.5) })""")
    assert f == {"d": "$1,234.56", "dn": "-$1.00", "h": "5:35 PM", "l": "Thursday 11/12/2026", "c": "11/12/2026", "num": "1,234,567.5"}, f
    paso("Formatos en inglés: %s, %s, %s, %s" % (f["d"], f["h"], f["l"], f["num"]))

    # cambiar a español desde Configuración
    pg.evaluate("() => { location.hash = '#/config/idioma' }"); pg.wait_for_selector("#ci-idioma")
    assert pg.evaluate("() => [...document.querySelectorAll('#ci-idioma option')].map(o => o.value + ':' + o.textContent)") == ["en:English", "es:Español"]
    pg.select_option("#ci-idioma", "es"); pg.wait_for_timeout(500)
    assert pg.evaluate("() => localStorage.getItem('routero:idioma')") == "es"
    assert pg.evaluate("() => document.documentElement.lang") == "es" and pg.title().endswith("· Ventas"), pg.title()
    menu_es = pg.evaluate("() => [...document.querySelectorAll('#nav-lateral .nav-item span')].map(e => e.textContent)")
    assert menu_es[:2] == ["Inicio", "Punto de Venta"], menu_es
    pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_timeout(300)
    f = pg.evaluate("""() => ({ d: LP.util.dinero(123456), h: LP.util.hora('2026-11-12T17:35:00'), l: LP.util.fechaLarga('2026-11-12') })""")
    assert f == {"d": "$1,234.56", "h": "5:35 p.m.", "l": "Jueves 11/12/2026"}, f
    paso("Configuración → Language / Idioma → Español: menú %s, título, <html lang> y formatos (5:35 p.m., Jueves)" % menu_es[:2])
    # las ventas ya hechas muestran el pago en español (el dato se guarda siempre igual)
    v = pg.evaluate("() => LP.datos.ventas()[0]")
    assert v and v["cliente"]["nombre"] == "Bodega Test"
    pg.evaluate("id => { location.hash = '#/ventas/' + id }", v["id"]); pg.wait_for_timeout(400)
    assert "Efectivo" in pg.evaluate("() => document.body.innerText")
    assert pg.evaluate("() => LP.datos.ventas()[0].pagos ? JSON.stringify(LP.datos.pagos()) : JSON.stringify(LP.datos.pagos())").find('"Efectivo"') >= 0
    paso("El dato guardado sigue en español (metodo 'Efectivo') y se ve traducido según el idioma")

    # persiste al recargar y se puede volver a inglés
    pg.reload(); pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.i18n.idioma()") == "es" and pg.title().endswith("· Ventas")
    pg.evaluate("() => { location.hash = '#/config/idioma' }"); pg.wait_for_selector("#ci-idioma")
    pg.select_option("#ci-idioma", "en"); pg.wait_for_timeout(400)
    assert pg.evaluate("() => LP.i18n.idioma()") == "en" and pg.title().endswith("· Sales")
    paso("La elección persiste al recargar (localStorage routero:idioma) y se puede volver a inglés")
    ctx.close()

    # ---------------- B) pantalla de entrada (modo Routero, Supabase simulado) ----------------
    usuarios = {"dueno@x.com": {"clave": "clave1234", "nombre": "Dora"}}
    falso = L.Falso(usuarios, {"dueno@x.com": [{"empresa_id": "e-1", "empresa": "Empresa Uno", "rol": "dueno", "marca": {"nombre": "Empresa Uno"}}]})
    ctx, pg2 = L.nuevo(nav, falso)
    pg2.goto(url); pg2.wait_for_selector("#lg-correo")
    # L.nuevo() pone español por defecto (como los demás recorridos): aquí se parte de inglés, el valor por defecto de la app
    pg2.evaluate("() => localStorage.setItem('routero:idioma', 'en')"); pg2.reload(); pg2.wait_for_function("() => document.querySelector('.login-titulo') && document.querySelector('.login-titulo').textContent === 'Sign in'")
    assert pg2.evaluate("() => document.querySelector('.login-titulo').textContent") == "Sign in"
    assert pg2.evaluate("() => [...document.querySelectorAll('#lg-idioma option')].map(o => o.value)") == ["en", "es"]
    assert pg2.title().endswith("Sales")
    pg2.select_option("#lg-idioma", "es"); pg2.wait_for_timeout(400)
    assert pg2.evaluate("() => document.querySelector('.login-titulo').textContent") == "Entrar"
    assert pg2.evaluate("() => localStorage.getItem('routero:idioma')") == "es" and pg2.title().endswith("Ventas")
    assert pg2.evaluate("() => document.querySelector('#lg-idioma').value") == "es"
    pg2.reload(); pg2.wait_for_selector("#lg-correo")
    assert pg2.evaluate("() => document.querySelector('.login-titulo').textContent") == "Entrar"
    pg2.screenshot(path=os.path.join(CAP, "%s-idioma-login-es.png" % nombre))
    paso("Pantalla de entrada: selector EN/ES (arranca en 'Sign in'; elegir Español → 'Entrar', persiste al recargar)")
    ctx.close()
    assert not errores, errores[:5]
    paso("0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": os.path.join(RAIZ, "index.html"), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== idioma: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
