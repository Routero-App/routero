#!/usr/bin/env python3
"""
app-nativa/scripts/capturas_tiendas.py — Capturas de pantalla para App Store Connect y Google Play, SOLO con material inventado.
Es una herramienta, no una prueba: genera las imágenes de app-nativa/capturas/ (ver TIENDAS.md).

Uso (desde app/):  python3 app-nativa/scripts/capturas_tiendas.py [carpeta_de_salida]        (por omisión app-nativa/capturas/)

Qué hace
  1. Copia la app a una carpeta temporal y corre allí `node build.js` (the app source only carries the neutral seed: no catalog,
     prices or customers of La Popular). El repositorio real NO se modifica y las capturas se sacan SIEMPRE de ese armado neutro.
  2. Abre dist/index.html en Chrome con el Supabase simulado de e2e_login.py (nunca se toca un servidor real; cualquier otra
     petición de red se bloquea), entra con una cuenta inventada, crea una empresa inventada ("Harbor Fresh Supply") y carga
     el material de prueba (LP.datos.cargarDemo) con semilla fija (window.LP_SEMILLA_EJEMPLO): siempre sale el mismo material.
  3. Saca: inicio, punto de venta (con un ticket armado), clientes, catálogo, entregas y recibo, en inglés, en tres tamaños:
        iphone-6.7  1290×2796 (viewport 430×932, escala 3) · iphone-6.5 1284×2778 · iphone-6.3 1206×2622
        ipad-13     2064×2752 (viewport 1032×1376, escala 2)
        android     1080×1920 (viewport 360×640, escala 3)
  4. Revisa el texto de cada pantalla: si aparece "La Popular", "Coca", "Pepsi", "Philly" o similares, falla.
"""
import os, re, sys, shutil, subprocess, tempfile
from playwright.sync_api import sync_playwright

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))   # app/
sys.path.insert(0, os.path.join(RAIZ, "pruebas"))
import e2e_login as L   # noqa: E402  (servidor Supabase simulado, el de las pruebas)

SALIDA = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(RAIZ, "app-nativa", "capturas")
SEMILLA = 20261201
PROHIBIDO = re.compile(r"la popular|popular distribu|coca|pepsi|sprite|takis|goya|red bull|philly|phila\b|thepopular|267 ?304", re.I)

DISPOSITIVOS = [   # carpeta, ancho CSS, alto CSS, escala  → píxeles = ancho×escala × alto×escala
    ("iphone-6.7", 430, 932, 3, True),          # 1290×2796
    ("iphone-6.5", 428, 926, 3, True),          # 1284×2778 (obligatoria si no hay de 6.9″)
    ("iphone-6.3", 402, 874, 3, True),          # 1206×2622
    ("ipad-13", 1032, 1376, 2, False),
    ("android", 360, 640, 3, True),
]
PANTALLAS = [      # archivo, ruta
    ("01-home", "#/inicio"), ("02-point-of-sale", "#/pos"), ("03-customers", "#/clientes"),
    ("04-catalog", "#/catalogo"), ("05-deliveries", "#/entregas"), ("06-receipt", None),
]


def copiar_dependencias(origen, destino):
    """node_modules entra en la copia con archivos de verdad, no como un enlace simbólico: Turbopack (Next 16) no resuelve
    dependencias enlazadas hacia fuera de la carpeta del proyecto, y el armado fallaba con "Could not find the Next.js package".
    Enlaces duros cuando el sistema de archivos los permite (al instante y sin ocupar disco); si no, copia. El armado no
    escribe dentro de node_modules, así que los archivos del repositorio no cambian."""
    def enlazar(src, dst):
        try:
            os.link(src, dst)
        except OSError:
            shutil.copy2(src, dst)
    shutil.copytree(origen, destino, symlinks=True, copy_function=enlazar)


def armar_neutro():
    tmp = tempfile.mkdtemp(prefix="routero-capturas-")
    dst = os.path.join(tmp, "repo")
    ignorar = shutil.ignore_patterns(".git", "node_modules", "app-nativa", "dist", "capturas", "__pycache__", "www", "android", "ios", ".env", "out", ".next")
    shutil.copytree(RAIZ, dst, ignore=ignorar)
    copiar_dependencias(os.path.join(RAIZ, "node_modules"), os.path.join(dst, "node_modules"))   # build.js renders the page with Next (next/react live in node_modules)
    entorno = {k: v for k, v in os.environ.items() if not k.startswith("ROUTERO_")}   # login configured by the test (fake Supabase)
    for cmd in (["node", "build.js"],):
        r = subprocess.run(cmd, cwd=dst, capture_output=True, text=True, env=entorno)
        if r.returncode != 0:
            shutil.rmtree(tmp, ignore_errors=True)   # no dejar la copia (con sus dependencias) en la carpeta temporal
            raise SystemExit("falló %s:\n%s%s" % (" ".join(cmd), r.stdout[-800:], r.stderr[-800:]))
    return tmp, os.path.join(dst, "dist", "index.html")


def contexto(nav, falso, w, h, escala, movil):
    ctx = nav.new_context(viewport={"width": w, "height": h}, device_scale_factor=escala, is_mobile=movil, has_touch=movil, locale="en-US")
    ctx.add_init_script("window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; "
                        "window.LP_SEMILLA_EJEMPLO = %d;" % SEMILLA + L.ROUTERO_INIT)
    # Store screenshots show the sample company as a real one would look: hide the "you are viewing
    # test data" box and the "Test" tags that only exist in sample-data mode. Nothing else is altered.
    ctx.add_init_script("""
      (function () {
        function limpiar() {
          var a = document.getElementById('mp-aviso'); if (a) a.style.display = 'none';
          document.querySelectorAll('.insignia.neutro').forEach(function (e) { if (e.textContent.trim() === 'Test') e.style.display = 'none'; });
          document.querySelectorAll('.marca-demo').forEach(function (e) { e.style.display = 'none'; });
        }
        new MutationObserver(limpiar).observe(document, { childList: true, subtree: true });
      })();
    """)
    ctx.route(re.compile(r"^https?://(?!%s)" % re.escape(L.HOST)), lambda route, req: (falso.externas.append(req.url), route.abort()))
    ctx.route(re.compile(r"^https://%s/" % re.escape(L.HOST)), falso.manejar)
    ctx.route_web_socket(re.compile(r"^wss://%s/" % re.escape(L.HOST)), lambda ws: None)
    pg = ctx.new_page()
    errores = []
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.errores = errores
    return ctx, pg


def correr(url, nav):
    total = 0
    for carpeta, w, h, escala, movil in DISPOSITIVOS:
        falso = L.Falso({"owner@example.com": {"clave": "sample-pass-1234", "nombre": "Alex Rivera"}}, {"owner@example.com": []})
        ctx, pg = contexto(nav, falso, w, h, escala, movil)
        pg.goto(url); pg.wait_for_selector("#lg-correo")
        pg.fill("#lg-correo", "owner@example.com"); pg.fill("#lg-clave", "sample-pass-1234"); pg.click("#lg-entrar")
        pg.wait_for_selector("#lg-empresa")
        pg.fill("#lg-empresa", "Harbor Fresh Supply"); pg.click("#lg-crear-ok")
        pg.wait_for_selector("body.listo")
        ok = pg.evaluate("""() => { const D = LP.datos; const ok = D.cargarDemo();
            const c = D.config(); c.empresa = Object.assign({}, c.empresa, { nombre: 'Harbor Fresh Supply', telefono: '(555) 010-0142' });
            c.vendedorActual = 'Alex Rivera'; D.guardarConfig(c); return ok; }""")
        assert ok, "cargarDemo no cargó el material de prueba"
        pg.wait_for_timeout(600)
        os.makedirs(os.path.join(SALIDA, carpeta), exist_ok=True)
        for nombre, ruta in PANTALLAS:
            if ruta is None:      # recibo de una venta de ejemplo (vista previa, sin impresora)
                pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_timeout(500)
                pg.evaluate("""() => { const D = LP.datos, ps = D.productos().filter(p => p.demo), cl = D.clientes().filter(c => c.demo)[0];
                    const lineas = [[0, 4], [2, 6], [4, 2]].map(([i, cajas]) => { const p = ps[i], v = p.variantes[0];
                        return { productoId: p.id, varianteId: v.id, descripcion: p.nombre + ' ' + (v.tamano || ''), cajas: cajas, precio: v.precio, unidades: v.unidades }; });
                    const venta = D.registrarVenta({ tipo: 'venta', clienteId: cl.id, lineas: lineas }, { metodo: 'Efectivo', monto: 5000, recibido: 5000 });
                    const v = (venta && venta.id) ? venta : D.ventas().slice(-1)[0];
                    v.demo = false; v.notas = ''; v.invoice = 'INV-1007';      // en el recibo, la franja «*** TEST - NO VALUE ***» es solo para ventas de prueba
                    LP.impresion.vistaPrevia({ tipo: 'venta', id: v.id }); }""")
                pg.wait_for_selector(".modal #vp-papel")
            else:
                pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_timeout(700)
                if ruta == "#/pos":      # un ticket con dos renglones
                    for k, cajas in ((0, "3"), (2, "5")):
                        pg.locator("#pos-resultados .renglon-var").nth(k).click(); pg.wait_for_selector("#sv-agregar")
                        pg.locator('.modal .teclado button[data-k="%s"]' % cajas).click()
                        pg.click("#sv-agregar"); pg.wait_for_selector("#sv-agregar", state="detached"); pg.wait_for_timeout(300)
                    pg.wait_for_timeout(5500)      # que se vayan los avisos "Added"
                    n = pg.locator("#pos-lineas .lt-fila").count()
                    assert n == 2, "el ticket no quedó con 2 renglones: %s" % n
                    pg.evaluate("() => { const t = document.querySelector('#pos-cobrar'); if (window.innerWidth < 800 && t) t.scrollIntoView({block: 'end'}); }")
                    pg.wait_for_timeout(300)
            pg.wait_for_timeout(400)
            texto = pg.evaluate("() => document.body.innerText")
            malo = PROHIBIDO.search(texto)
            assert not malo, "%s/%s muestra texto prohibido: %r" % (carpeta, nombre, malo.group(0))
            archivo = os.path.join(SALIDA, carpeta, "%s-%s.png" % (carpeta, nombre))
            pg.screenshot(path=archivo)
            total += 1
            if ruta is None:
                pg.keyboard.press("Escape")
        assert not falso.externas, "peticiones fuera del servidor simulado: %s" % falso.externas[:3]
        assert not pg.errores, "errores de página: %s" % pg.errores[:3]
        ctx.close()
        print("  %s: %d capturas" % (carpeta, len(PANTALLAS)))
    return total


def main():
    tmp, url = armar_neutro()
    try:
        with sync_playwright() as p:
            nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            n = correr("file://" + url, nav)
            nav.close()
        print("OK: %d capturas en %s" % (n, SALIDA))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
