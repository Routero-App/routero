"""Idiomas (inglés por defecto, español, persistencia por dispositivo, formatos de fecha/dinero, recibo, pantalla de entrada).
Uso: python pruebas/e2e_idioma.py [index|dist]
NO usa IDIOMA_ES: justamente prueba lo que pasa sin haber elegido idioma."""
import os, re, sys
from playwright.sync_api import sync_playwright, expect
import e2e_login as L
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
# Palabras que en una pantalla en inglés delatan un texto sin traducir (los datos del usuario, como nombres de productos, no se miran)
ESPANOL = re.compile(r"\b(Cargando|Guardar|Cancelar|Cliente|Clientes|Ventas|Inicio|Configuración|Catálogo|Entregas|Pagos|Existencias|"
                     r"Buscar|Agregar|Nuevo|Nueva|Borrar|Imprimir|Vender|Cobrar|Saldo|Fecha|Teléfono|Dirección|Precio|Notas?|"
                     r"Pendiente|Pagado|Efectivo|Gracias|compra|hoy|ticket abierto|No hay|Elija|Escriba|Seleccione)\b")


# ---------------------------------------------------------------------------------------------------------------------------------
# Recorrido completo en inglés: ninguna pantalla, ventana, aviso (toast), tooltip o placeholder debe traer palabras en español.
# Se usa el material de prueba inventado (cargarDemo con semilla fija) y se IGNORAN los datos del usuario (nombres de productos, clientes,
# categorías, zonas, camiones, tipos de cliente, nombre de la empresa); el cliente genérico CL-0000 NO se ignora: se muestra traducido.
# ---------------------------------------------------------------------------------------------------------------------------------
PALABRAS_ES = (r"de|del|para|ninguna|ninguno|presentaci[oó]n|presentaciones|activos|activas|cotizaci[oó]n|cotizaciones|cobrar|cobro|cobros|"
               r"entregado|entregada|entregados|entregadas|entregas|guardar|guardado|guardada|cliente|clientes|venta|ventas|parada|paradas|"
               r"pago|pagos|hoy|ma[nñ]ana|hace|desde|nuevo|nueva|cancelar|aceptar|borrar|eliminar|editar|buscar|agregar|saldo|precio|precios|"
               r"fecha|d[ií]as?|s[ií]|m[aá]s|est[aá]|hay|por|los|las|con|sin|una|que|pagado|pagada|pendientes?|efectivo|cr[eé]dito|p[uú]blico|"
               r"configuraci[oó]n|cat[aá]logo|existencias|tel[eé]fono|direcci[oó]n|nombre|zona|zonas|ruta|chofer|vendedor|imprimir|recibo|firma|"
               r"pedido|pedidos|art[ií]culos?|cuenta|empresa|inicio|elija|escriba|seleccione|cargando|gracias|compra|usted|copia|filas|pulgadas|"
               r"sabor|sabores|movimientos?|todos|todas|volver|siguiente|anterior|descuento|cantidad|caja|cajas|presentaci[oó]n|gu[ií]a")
ESPANOL_PALABRAS = re.compile(r"\b(?:%s)\b" % PALABRAS_ES, re.I)
JS_TEXTO_VISIBLE = """() => { const t = document.body.innerText;
  const at = [...document.querySelectorAll('[title],[placeholder],[aria-label],[alt]')].flatMap(e => ['title','placeholder','aria-label','alt'].map(a => e.getAttribute(a)).filter(Boolean));
  const op = [...document.querySelectorAll('option')].map(o => o.textContent);
  return t + '\\n' + at.join('\\n') + '\\n' + op.join('\\n'); }"""
JS_DATOS_USUARIO = """() => { const D = LP.datos, s = new Set(); D.productos().forEach(p => { s.add(p.nombre); s.add(p.categoria); p.variantes.forEach(v => { ['tamano','sabor'].forEach(k => v[k] && s.add(v[k])); }); });
  D.clientes().filter(c => c.id !== 'CL-0000').forEach(c => { ['nombre','direccion','zona','contacto','tipo','ciudad'].forEach(k => c[k] && s.add(c[k])); }); const cfg = D.config();
  (cfg.zonas || []).forEach(z => s.add(z)); (cfg.camiones || []).forEach(c => s.add(c.nombre)); (cfg.categorias || []).forEach(c => s.add(c)); (cfg.vendedores || []).forEach(v => s.add(v.nombre || v));
  (cfg.tiposCliente || []).forEach(z => s.add(z)); const e = cfg.empresa || {}; s.add(e.nombre); s.add((cfg.marca || {}).eslogan); s.add(e.avisoLegal);
  return [...s].filter(x => x && String(x).length > 1).map(String); }"""
CLICK_SEL = "#contenido button, #contenido a.btn, #contenido [data-a], #contenido .chip, #contenido tr.clic, #contenido .fila-lista, #contenido [data-id]"
NO_CLICK = r"delete|clear|erase|sign out|log out|reset|restore|upload|backup|download|export|import|remove all|wipe|test data|demo"


def recorrido_ingles(nav, url, ancho, paso, clics=10):
    """Recorre la app en inglés al ancho dado (1194 = iPad, 390 = teléfono). Falla si aparece una palabra en español."""
    hallazgos = {}
    errores = []
    ctx = nav.new_context(viewport={"width": ancho, "height": 834 if ancho > 800 else 844})
    ctx.add_init_script(SEMILLA_REAL + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true; window.LP_SEMILLA_EJEMPLO = 4242;")
    rutas_fotos(ctx)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.set_default_timeout(5000)
    pg.goto(url); pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.i18n.idioma()") == "en"
    assert pg.evaluate("() => LP.datos.cargarDemo()") is True
    pg.evaluate("""() => { window.__toasts = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
        if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }))).observe(document.body, { childList: true, subtree: true }); }""")
    ignorar = sorted(pg.evaluate(JS_DATOS_USUARIO), key=len, reverse=True)

    def ver(donde):
        txt = pg.evaluate(JS_TEXTO_VISIBLE)
        for n in ignorar: txt = txt.replace(n, " ")
        for linea in txt.split("\n"):
            for m in ESPANOL_PALABRAS.finditer(linea):
                hallazgos.setdefault(linea.strip()[:100], set()).add(donde)

    def ir(r):
        pg.evaluate("r => { LP.ui.cerrarModales(); location.hash = '#/' + r }", r); pg.wait_for_timeout(300)

    def modal(): return pg.locator(".modal").last

    def intento(nombre, fn):
        try: fn()
        except Exception as e: hallazgos.setdefault("(el recorrido no pudo hacer: %s: %s)" % (nombre, str(e)[:80].replace("\n", " ")), set()).add(nombre)
        try: pg.wait_for_timeout(120); ver("%s@%d" % (nombre, ancho))
        except Exception: pass

    # 1) flujos con cambios de estado: punto de venta, cobro, recibo, venta, pago, entrega, cliente, producto, inventario
    def pos():
        ir("pos/nueva"); pg.click("#pos-btn-cliente"); pg.wait_for_timeout(150); ver("pos-buscar-cliente")
        pg.fill("#bc-q", "zzzz"); pg.wait_for_timeout(200); ver("pos-buscar-cliente-vacio")
        pg.fill("#bc-q", "Pizzaria"); pg.wait_for_timeout(200); modal().locator("[data-id]").first.click()
        for q in ["coca", "pepsi"]:
            pg.fill("#pos-q", q); pg.wait_for_timeout(250); pg.locator(".renglon-var").first.click(); pg.wait_for_timeout(150); ver("pos-selector")
            modal().locator('.teclado button[data-k="5"]').click(); modal().locator("#sv-agregar").click(); pg.wait_for_timeout(150)
        pg.fill("#pos-q", "zzzzqq"); pg.wait_for_timeout(250); ver("pos-busqueda-vacia"); pg.fill("#pos-q", "")
        for m in ["Efectivo", "Cheque", "Zelle", "Tarjeta", "Crédito"]:
            pg.locator('#pos-metodos [data-m="%s"]' % m).click(); pg.wait_for_timeout(100); ver("pos-metodo-" + m)
            if m != "Crédito":
                pg.fill("#pos-recibido", "1.00"); pg.wait_for_timeout(80); ver("pos-parcial")        # botón de cobro parcial ("COLLECT $1.00 AND SAVE")
                pg.fill("#pos-recibido", "99999.00"); pg.wait_for_timeout(80); ver("pos-cobrar-total")
        if pg.locator("[data-tipo=cotizacion]").count(): pg.click("[data-tipo=cotizacion]"); pg.wait_for_timeout(120); ver("pos-cotizacion"); pg.click("[data-tipo=venta]")
        pg.locator('#pos-metodos [data-m="Efectivo"]').click(); pg.fill("#pos-recibido", "5.00")
        pg.click("#pos-cobrar"); pg.wait_for_selector(".modal #vp-papel", timeout=5000); ver("recibo")
        modal().locator("[data-papel='4']").click(); pg.wait_for_timeout(150); ver("recibo4"); pg.keyboard.press("Escape")
    intento("pos", pos)

    def venta():
        vid = pg.evaluate("() => LP.datos.ventas().filter(v => v.estado !== 'anulada' && !(v.entrega && v.entrega.entregadoEn)).pop().id")
        ir("ventas/" + vid); ver("venta-detalle")
        for a in ["duplicar", "firma", "reimprimir", "anular"]:
            b = pg.locator("button[data-a=%s]" % a)
            if b.count(): b.first.click(); pg.wait_for_timeout(200); ver("venta-" + a); (modal().locator(".modal-pie button").last.click() if a == "anular" and pg.locator("#anular-motivo").count() and not pg.fill("#anular-motivo", "test") else pg.evaluate("() => LP.ui.cerrarModales()"))
    intento("venta", venta)

    def pagos():
        ir("pagos")
        b = pg.locator("#contenido [data-cobrar], #contenido button[data-a=cobrar]")
        if b.count():
            b.first.click(); pg.wait_for_timeout(250); ver("pago-modal")
            if pg.locator("[data-monto=saldo]").count(): pg.locator("[data-monto=saldo]").click(); pg.wait_for_timeout(100); ver("pago-saldo")
            modal().locator(".modal-pie button").last.click(); pg.wait_for_timeout(400)
        ir("pagos"); pg.locator("#contenido tr[data-pago]").first.click(); pg.wait_for_timeout(250); ver("pago-recibo")
        pg.locator("button[data-a=anular]").first.click(); pg.wait_for_timeout(200); ver("pago-anular-confirmar"); modal().locator(".modal-pie button").last.click(); pg.wait_for_timeout(300)
    intento("pagos", pagos)

    def entregas():
        for ruta in ["entregas", "entregas/chofer"]:
            ir(ruta)
            for d in ["proximo", "hoy"]:
                if pg.locator("button[data-a=%s]" % d).count(): pg.click("button[data-a=%s]" % d); pg.wait_for_timeout(250); ver(ruta + "-" + d)
            for a in ["estado", "entregado", "no-entregado", "ver-firma", "ruta", "carga", "cobrar"]:
                b = pg.locator("#contenido button[data-a=%s]:not([disabled]):visible" % a)
                if b.count():
                    b.first.click(); pg.wait_for_timeout(250); ver("%s-%s" % (ruta, a))
                    if pg.locator("#me-quien").count(): pg.fill("#me-quien", "Ramon"); modal().locator(".modal-pie button").last.click(); pg.wait_for_timeout(400); ver(ruta + "-entregado-ok")
                    pg.evaluate("() => LP.ui.cerrarModales()")
    intento("entregas", entregas)

    def cliente():
        ir("clientes/nuevo"); pg.click("#cf-guardar"); pg.wait_for_timeout(200); ver("cliente-errores")
        pg.fill("#cf-nombre", "Bodega Test"); pg.fill("#cf-telefono", "2155550142"); pg.fill("#cf-direccion", "100 Market St")
        pg.click("#cf-guardar"); pg.wait_for_timeout(400); ver("cliente-guardado")
        pg.locator("#contenido [data-a]").first.click(); pg.wait_for_timeout(200); ver("cliente-accion"); pg.evaluate("() => LP.ui.cerrarModales()")
    intento("cliente", cliente)

    def producto():
        ir("catalogo/nuevo"); pg.fill("#pf-nombre", "Jugo Test")
        pg.locator("#pf-tamanos input").fill("16 oz"); pg.keyboard.press("Enter"); pg.locator("#pf-sabores input").fill("Mango"); pg.keyboard.press("Enter")
        pg.click("button[data-a=combinar]"); pg.wait_for_timeout(200); ver("producto-combinar")
        pg.locator('#pf-var [data-i="0"][data-k="precio"]').fill("12.50"); pg.locator('#pf-var [data-i="0"][data-k="unidades"]').fill("12")
        pg.locator('#pf-var button[data-a=sugerido][data-i="0"]').click(); pg.wait_for_timeout(150); ver("producto-sugerido")
        for a in ["aceptar-todos", "quitar-todos"]:
            b = pg.locator("button[data-a=%s]" % a)
            if b.count(): b.first.click(); pg.wait_for_timeout(200); ver("producto-" + a); pg.evaluate("() => LP.ui.cerrarModales()")
        pg.click("button[data-a=guardar]"); pg.wait_for_timeout(400); ver("producto-guardado")
    intento("producto", producto)

    def inventario():
        ir("inventario"); pg.locator("#acciones-encabezado button[data-a=recibir]").click(); pg.wait_for_timeout(200); ver("inventario-recibir")
        pg.click("#rm-agregar"); pg.fill("#ev-q", "coca"); pg.wait_for_timeout(250); modal().locator("[data-v]").first.click(); pg.wait_for_timeout(150)
        pg.locator('#rm-lineas [data-k="cajas"]').last.fill("5"); modal().locator(".modal-pie button").last.click(); pg.wait_for_timeout(400); ver("inventario-recibido")
    intento("inventario", inventario)

    def config():
        ir("config")
        n = pg.evaluate("() => document.querySelectorAll('#contenido section button[data-a]').length")
        for i in range(n):
            pg.evaluate("""([i, no]) => { const b = document.querySelectorAll('#contenido section button[data-a]')[i]; if (b && !new RegExp(no, 'i').test(b.textContent + b.dataset.a)) b.click(); }""", [i, NO_CLICK + r"|borrar|eliminar|salir"])
            pg.wait_for_timeout(120); ver("config-boton%d" % i); pg.evaluate("() => LP.ui.cerrarModales()")
    intento("config", config)

    # 2) todas las pantallas por ruta
    ids = pg.evaluate("() => ({ v: LP.datos.ventas().slice(0, 3).map(v => v.id), c: LP.datos.clientes().slice(0, 3).map(c => c.id), p: LP.datos.productos().slice(0, 2).map(p => p.id), pg: LP.datos.pagos().slice(0, 2).map(p => p.id) })")
    ir("config")
    secciones = pg.evaluate("() => [...document.querySelectorAll('.chips a.chip')].map(a => a.getAttribute('href').slice(2))")
    rutas = ["inicio", "pos/nueva", "pedidos-hoja", "ventas", "reportes", "clientes", "clientes/nuevo", "catalogo", "catalogo/nuevo", "inventario", "entregas", "entregas/chofer", "pagos",
             "config", "plan", "cuenta", "config/importar-clientes", "config/importar-productos"] + secciones
    rutas += ["ventas/" + v for v in ids["v"]] + ["clientes/" + c for c in ids["c"]] + ["clientes/%s/editar" % ids["c"][1]] + ["catalogo/" + x for x in ids["p"]] + ["pagos/recibo/" + x for x in ids["pg"]]
    rutas += ["inventario/" + t for t in ["existencias", "movimientos", "recibir", "ajustes", "conteo", "bajos"]]
    for r in rutas:
        ir(r); ver("%s@%d" % (r, ancho))
        if ancho > 800 and not r.startswith(("ventas/", "clientes/", "catalogo/", "pagos/", "config/")) and clics:   # abrir lo que se puede tocar (ventanas, confirmaciones)
            n = min(pg.evaluate("sel => document.querySelectorAll(sel).length", CLICK_SEL), clics)
            for i in range(n):
                ir(r) if pg.evaluate("r => location.hash !== '#/' + r", r) else pg.evaluate("() => LP.ui.refrescar()")
                pg.wait_for_timeout(100)
                ok = pg.evaluate("""([sel, i, no]) => { const e = document.querySelectorAll(sel)[i]; if (!e) return false; const t = (e.textContent || '') + (e.getAttribute('aria-label') || '');
                    if (new RegExp(no, 'i').test(t) || (e.tagName === 'A' && !(e.getAttribute('href') || '').startsWith('#'))) return false; e.click(); return true; }""", [CLICK_SEL, i, NO_CLICK])
                if ok: pg.wait_for_timeout(100); ver("%s#clic%d@%d" % (r, i, ancho))
    paso("%d px: %d pantallas recorridas (rutas, secciones de Configuración, fichas, ventanas)" % (ancho, len(rutas)))

    # 3) los avisos (toasts) que salieron durante todo el recorrido
    for t in pg.evaluate("() => window.__toasts"):
        for t2 in ignorar: t = t.replace(t2, " ")
        if ESPANOL_PALABRAS.search(t): hallazgos.setdefault("AVISO: " + t[:100], set()).add("toast@%d" % ancho)
    ctx.close()
    malos = {k: sorted(v)[:3] for k, v in hallazgos.items()}
    assert not malos, "texto en español en la interfaz en inglés a %d px:\n    %s" % (ancho, "\n    ".join("%r  ← %s" % (k, v) for k, v in sorted(malos.items())[:25]))
    assert not errores, errores[:5]
    paso("%d px: flujos (punto de venta, cobro, recibo, venta, pago, entrega, cliente, producto, inventario, configuración) y avisos, sin español" % ancho)


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    errores = []

    # ---------------- A) la app sin inicio de sesión ----------------
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
    rutas_fotos(ctx)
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

    # ---------------- A2) recorrido completo en inglés: nada de español (iPad y teléfono) ----------------
    recorrido_ingles(nav, url, 1194, paso)
    recorrido_ingles(nav, url, 390, paso, clics=0)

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
