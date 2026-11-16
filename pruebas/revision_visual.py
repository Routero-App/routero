#!/usr/bin/env python3
"""
pruebas/revision_visual.py — Control de calidad visual y funcional (independiente del e2e de la app).

Uso:
    python3 pruebas/revision_visual.py            # los 3 tamaños
    python3 pruebas/revision_visual.py 1194       # solo un ancho

Qué hace:
  1. Abre index.html por file:// en Chrome, carga los datos de demostración y recorre TODAS
     las pantallas y modales del SPEC §4 en 1194×834, 1024×768, 834×1194 y 390×844.
     Guarda pruebas/capturas/rev_<pantalla>_<ancho>.png
  2. En cada pantalla comprueba por DOM:
       - sin desborde horizontal (scrollWidth ≤ innerWidth)
       - botones / enlaces / campos visibles con alto ≥ 44 px (objetivo táctil)
       - ningún "undefined", "NaN" ni "[object Object]" en pantalla
       - 0 errores de consola
  3. (solo en 1194) requisitos del usuario de punta a punta: cliente nuevo con dirección y
     teléfono, producto nuevo con tamaños × sabores, inventario (recibir), venta → recibo de venta,
     pago → recibo de pago, entregas, vista previa 3″/4″ + URL de Star PassPRNT, persistencia al recargar.
Sale con código ≠ 0 si algo falla. El detalle queda en pruebas/capturas/rev_resultado.json.
"""
import os, sys, json, re
from playwright.sync_api import sync_playwright

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAPT = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAPT, exist_ok=True)
URL = "file://" + os.path.join(RAIZ, "index.html")
VISTAS = [(1194, 834), (1024, 768), (834, 1194), (390, 844)]   # 1024×768: iPad horizontal chico (SPEC §0)

# Revisión DOM que corre dentro de la página.
JS_REVISAR = r"""
() => {
  const r = { desborde: null, chicos: [], textoMalo: [] };
  const vw = window.innerWidth;
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (sw > vw + 1) {
    // ¿quién se sale?
    const fuera = [];
    document.querySelectorAll('body *').forEach(e => {
      const b = e.getBoundingClientRect();
      if (b.width && b.right > vw + 1 && getComputedStyle(e).position !== 'fixed' && fuera.length < 6) {
        fuera.push((e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '')) + ' →' + Math.round(b.right));
      }
    });
    r.desborde = { scrollWidth: sw, innerWidth: vw, fuera: fuera };
  }
  const visible = e => {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return false;
    // tapado por un modal abierto: solo se revisa lo que está en el modal de arriba
    const modales = document.querySelectorAll('.modal');
    if (modales.length && !modales[modales.length - 1].contains(e)) return false;
    return true;
  };
  document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]').forEach(e => {
    if (!visible(e)) return;
    if (e.closest('#vp-papel, .papel-termico')) return;          // el papel del recibo no es interfaz
    if (e.type === 'checkbox' || e.type === 'radio') {
      // se acepta si su etiqueta mide ≥ 44
      const lab = e.closest('label') || (e.id && document.querySelector('label[for="' + e.id + '"]'));
      if (lab && lab.getBoundingClientRect().height >= 43.5) return;
      // casilla suelta en una celda de tabla: se acepta desde 28 px (queda anotada en REVISION.md, punto de etiquetas)
      if (e.closest('td') && e.getBoundingClientRect().height >= 28) return;
    }
    const b = e.getBoundingClientRect();
    if (b.height < 43.5) {
      const t = (e.innerText || e.value || e.getAttribute('aria-label') || e.placeholder || e.name || e.id || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      r.chicos.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + t + '" ' + Math.round(b.width) + '×' + Math.round(b.height));
    }
  });
  const txt = document.body.innerText;
  ['undefined', 'NaN', '[object Object]', 'null'].forEach(p => {
    const re = new RegExp('(^|[^A-Za-z])' + p.replace(/[\[\]]/g, '\\$&') + '([^A-Za-z]|$)');
    const m = txt.match(re);
    if (m) { const i = txt.indexOf(m[0]); r.textoMalo.push(p + ' … ' + txt.slice(Math.max(0, i - 40), i + 40).replace(/\s+/g, ' ')); }
  });
  return r;
}
"""


class Revision:
    def __init__(self, nav, ancho, alto):
        self.ancho, self.alto = ancho, alto
        self.ctx = nav.new_context(viewport={"width": ancho, "height": alto}, accept_downloads=True)
        self.pg = self.ctx.new_page()
        self.errores_consola = []
        self.pg.on("console", lambda m: self.errores_consola.append("%s: %s" % (m.type, m.text)) if m.type == "error" else None)
        self.pg.on("pageerror", lambda e: self.errores_consola.append("pageerror: %s" % e))
        self.resultados = []      # una entrada por pantalla
        self.fallos = []          # textos de fallo

    # ---------- ayudas ----------
    def ev(self, js, *a):
        return self.pg.evaluate(js, *a)

    def ir(self, ruta):
        self.ev("r => { location.hash = '#/' + r }", ruta)
        self.pg.wait_for_timeout(350)

    def modal(self):
        return self.pg.locator(".modal").last

    def boton_modal(self, texto):
        self.modal().locator(".modal-pie button", has_text=texto).first.click()
        self.pg.wait_for_timeout(250)

    def revisar(self, nombre):
        self.pg.wait_for_timeout(300)
        antes = len(self.errores_consola)
        r = self.ev(JS_REVISAR)
        archivo = "rev_%s_%d.png" % (nombre, self.ancho)
        self.pg.screenshot(path=os.path.join(CAPT, archivo))
        r["pantalla"], r["captura"], r["ancho"] = nombre, archivo, self.ancho
        r["consola"] = self.errores_consola[:]
        self.errores_consola.clear()
        self.resultados.append(r)
        marcas = []
        if r["desborde"]: marcas.append("DESBORDE %s" % r["desborde"])
        if r["chicos"]: marcas.append("%d objetivos < 44 px" % len(r["chicos"]))
        if r["textoMalo"]: marcas.append("TEXTO MALO %s" % r["textoMalo"])
        if r["consola"]: marcas.append("CONSOLA %s" % r["consola"])
        print("   %-28s %s" % (nombre, "✓" if not marcas else "✗ " + " | ".join(marcas)), flush=True)
        for m in marcas:
            self.fallos.append("[%d] %s: %s" % (self.ancho, nombre, m))

    def paso(self, nombre, fn):
        """Ejecuta un paso; si revienta lo anota y sigue con el resto."""
        try:
            fn()
        except Exception as e:
            msg = str(e).split("\n")[0][:300]
            print("   %-28s ✗ NO SE PUDO: %s" % (nombre, msg), flush=True)
            self.fallos.append("[%d] %s: no se pudo abrir/hacer → %s" % (self.ancho, nombre, msg))
            try:
                self.pg.screenshot(path=os.path.join(CAPT, "rev_%s_%d_FALLO.png" % (nombre, self.ancho)))
                self.ev("() => LP.ui.cerrarModales()")
            except Exception:
                pass

    def comprobar(self, cond, texto):
        print("   %s %s" % ("✓" if cond else "✗", texto), flush=True)
        if not cond:
            self.fallos.append("[%d] REQUISITO: %s" % (self.ancho, texto))

    # ---------- recorrido de pantallas ----------
    def recorrer(self):
        pg = self.pg
        pg.goto(URL)
        pg.wait_for_selector("body.listo", timeout=15000)
        self.ev("() => LP.datos.cargarDemo()")
        self.ir("inicio")
        self.paso("inicio", lambda: self.revisar("inicio"))

        # --- Punto de venta ---
        def pos():
            self.ir("pos/nueva"); self.revisar("pos")
        self.paso("pos", pos)

        def pos_cliente():
            pg.click("#pos-btn-cliente"); pg.fill("#bc-q", "Pizzaria"); pg.wait_for_timeout(300)
            self.revisar("pos-buscar-cliente")
            self.modal().locator("[data-id]").first.click(); pg.wait_for_timeout(200)
        self.paso("pos-buscar-cliente", pos_cliente)

        def pos_selector():
            pg.fill("#pos-q", "coca cola"); pg.wait_for_timeout(350)
            pg.locator(".tarjeta-producto", has_text="Coca-Cola").first.click()
            pg.wait_for_selector(".modal .opcion-var")
            self.revisar("pos-tamano")
            self.modal().locator(".opcion-var[data-g]", has_text="Latas 12 oz").first.click(); pg.wait_for_timeout(200)
            self.revisar("pos-sabor")
            self.modal().locator(".opcion-var[data-v]", has_text="Original").first.click()
            for k in "10":
                self.modal().locator('.teclado button[data-k="%s"]' % k).click()
            self.revisar("pos-cantidad")
            self.boton_modal("Agregar al ticket")
            for q, nombre in [("takis", "Takis"), ("pepsi", "Pepsi")]:
                pg.fill("#pos-q", q); pg.wait_for_timeout(300)
                pg.locator(".tarjeta-producto", has_text=nombre).first.click(); pg.wait_for_timeout(200)
                m = self.modal()
                if m.locator(".opcion-var[data-g]").count():
                    m.locator(".opcion-var[data-g]").first.click(); pg.wait_for_timeout(150)
                if m.locator(".opcion-var[data-v]").count():
                    m.locator(".opcion-var[data-v]").first.click()
                m.locator('.teclado button[data-k="5"]').click()
                self.boton_modal("Agregar al ticket")
            pg.fill("#pos-q", ""); pg.wait_for_timeout(200)
            self.revisar("pos-ticket")
        self.paso("pos-ticket", pos_selector)

        def recibo():
            pg.locator("#pos-metodos [data-m=Crédito]").click()
            pg.click("#pos-cobrar")
            pg.wait_for_selector(".modal #vp-papel", timeout=5000)
            self.revisar("recibo-venta-3")
            self.modal().locator("[data-papel='4']").click(); pg.wait_for_timeout(200)
            self.revisar("recibo-venta-4")
            self.modal().locator("[data-papel='3']").click()
        self.paso("recibo-venta", recibo)

        def firma():
            self.boton_modal("Firma")
            pg.wait_for_selector("#fi-lienzo")
            self.revisar("firma")
            self.ev("() => LP.ui.cerrarModales()")
        self.paso("firma", firma)

        self.paso("ventas", lambda: (self.ir("ventas"), self.revisar("ventas")))

        def venta_detalle():
            vid = self.ev("() => LP.datos.ventas().filter(v => !v.demo && v.tipo === 'venta')[0].id")
            self.ir("ventas/" + vid)
            self.revisar("venta-detalle")
            pg.click("button[data-a=pago]")
            pg.wait_for_selector(".modal [data-monto=saldo]")
            self.revisar("venta-registrar-pago")
            self.modal().locator("[data-monto=saldo]").click()
            self.boton_modal("Guardar pago")
            pg.wait_for_selector(".modal #vp-papel")
            self.revisar("recibo-pago")
            self.ev("() => LP.ui.cerrarModales()")
        self.paso("venta-detalle", venta_detalle)

        # --- Clientes ---
        self.paso("clientes", lambda: (self.ir("clientes"), self.revisar("clientes")))
        self.paso("cliente-nuevo", lambda: (self.ir("clientes/nuevo"), self.revisar("cliente-nuevo")))
        self.paso("cliente-ficha", lambda: (self.ir("clientes/CL-1000"), self.revisar("cliente-ficha")))

        # --- Catálogo ---
        self.paso("catalogo", lambda: (self.ir("catalogo"), self.revisar("catalogo")))

        def producto_form():
            self.ir("catalogo/nuevo")
            pg.fill("#pf-nombre", "Producto Revisión")
            for t in ["12 oz", "20 oz"]:
                pg.locator("#pf-tamanos input").fill(t); pg.locator("#pf-tamanos input").press("Enter")
            for s in ["Mango", "Uva", "Fresa"]:
                pg.locator("#pf-sabores input").fill(s); pg.locator("#pf-sabores input").press("Enter")
            pg.click("button[data-a=combinar]"); pg.wait_for_timeout(250)
            self.revisar("producto-nuevo")
        self.paso("producto-nuevo", producto_form)
        self.paso("producto-ficha", lambda: (self.ir("catalogo/P-soda-coca-cola"), self.revisar("producto-ficha")))

        # --- Inventario ---
        self.paso("inventario", lambda: (self.ir("inventario"), self.revisar("inventario")))

        def recibir():
            self.ir("inventario")
            pg.click("#acciones-encabezado button[data-a=recibir]"); pg.wait_for_timeout(250)
            pg.click("#rm-agregar"); pg.fill("#ev-q", "Coca-Cola Latas"); pg.wait_for_timeout(300)
            self.revisar("inventario-elegir-variante")
            self.modal().locator("[data-v]").first.click(); pg.wait_for_timeout(200)
            self.revisar("inventario-recibir")
            self.ev("() => LP.ui.cerrarModales()")
        self.paso("inventario-recibir", recibir)
        for sub in ["movimientos", "faltantes", "recursos"]:
            self.paso("inventario-" + sub, lambda sub=sub: (self.ir("inventario/" + sub), self.revisar("inventario-" + sub)))

        # --- Entregas ---
        def entregas():
            f = self.ev("() => (LP.datos.ventas().find(v => v.demo && v.entrega && v.entrega.estado !== 'entregado') || {entrega:{}}).entrega.fecha")
            self.ir("entregas" + ("?fecha=" + f if f else ""))
            self.revisar("entregas")
        self.paso("entregas", entregas)

        def hoja_ruta():
            b = pg.locator("[data-camion] button[data-a=ruta]").first
            b.click(); pg.wait_for_selector(".modal #vp-papel")
            self.revisar("hoja-ruta")
            self.ev("() => LP.ui.cerrarModales()")
        self.paso("hoja-ruta", hoja_ruta)

        # --- Pagos ---
        self.paso("pagos", lambda: (self.ir("pagos"), self.revisar("pagos")))

        def pagos_registrar():
            self.ir("pagos")
            pg.locator("button[data-a=registrar]").first.click(); pg.wait_for_timeout(300)
            self.revisar("pagos-registrar")
            self.ev("() => LP.ui.cerrarModales()")
        self.paso("pagos-registrar", pagos_registrar)

        # --- Configuración ---
        self.paso("config", lambda: (self.ir("config"), self.revisar("config")))

        def impresora():
            self.ir("config")
            self.ev("() => document.getElementById('sec-impresora').scrollIntoView()")
            self.revisar("config-impresora")
            g = pg.locator("#sec-impresora button[data-a=guia]")
            if g.count():
                g.first.click(); pg.wait_for_timeout(300)
                self.revisar("config-guia-passprnt")
                self.ev("() => LP.ui.cerrarModales()")
        self.paso("config-impresora", impresora)

        # --- Menú en teléfono ---
        if self.ancho < 700:
            def cajon():
                self.ir("inicio")
                pg.click("#btn-mas-menu"); pg.wait_for_timeout(300)
                self.revisar("menu-mas")
            self.paso("menu-mas", cajon)

    # ---------- requisitos del usuario (de punta a punta) ----------
    def requisitos(self):
        pg = self.pg
        print("  Requisitos del usuario:")
        # 1) Cliente nuevo con dirección y teléfono (por la interfaz)
        self.ir("clientes/nuevo")
        pg.fill("#cf-nombre", "Revisión Deli QA")
        pg.fill("#cf-telefono", "2155550199")
        pg.fill("#cf-direccion", "4400 N 5th St")
        pg.click("#cf-guardar"); pg.wait_for_timeout(500)
        c = self.ev("() => LP.datos.clientes().find(c => c.nombre === 'Revisión Deli QA')")
        self.comprobar(bool(c) and c["telefono"] == "215-555-0199" and c["direccion"] == "4400 N 5th St",
                       "cliente nuevo guardado con dirección y teléfono formateado (%s)" % (c and c["telefono"]))
        # 2) Producto nuevo con tamaños × sabores
        self.ir("catalogo/nuevo")
        pg.fill("#pf-nombre", "Refresco QA")
        for t in ["12 oz", "2 L"]:
            pg.locator("#pf-tamanos input").fill(t); pg.locator("#pf-tamanos input").press("Enter")
        for s in ["Limón", "Cola"]:
            pg.locator("#pf-sabores input").fill(s); pg.locator("#pf-sabores input").press("Enter")
        pg.click("button[data-a=combinar]"); pg.wait_for_timeout(200)
        for i in range(4):
            pg.locator('#pf-var [data-i="%d"][data-k="precio"]' % i).fill("15.00")
        pg.click("button[data-a=guardar]"); pg.wait_for_timeout(500)
        p = self.ev("() => LP.datos.productos().find(p => p.nombre === 'Refresco QA')")
        self.comprobar(bool(p) and len(p["variantes"]) == 4 and all(v["precio"] == 1500 for v in p["variantes"]),
                       "producto nuevo con 2 tamaños × 2 sabores = %s variantes a $15.00" % (p and len(p["variantes"])))
        vid = p["variantes"][0]["id"] if p else None
        # 3) Inventario: recibir mercancía por la interfaz
        if vid:
            self.ir("inventario")
            pg.click("#acciones-encabezado button[data-a=recibir]"); pg.wait_for_timeout(250)
            pg.click("#rm-agregar"); pg.fill("#ev-q", "Refresco QA"); pg.wait_for_timeout(300)
            self.modal().locator("[data-v]").first.click(); pg.wait_for_timeout(200)
            pg.locator('#rm-lineas [data-k="cajas"]').last.fill("25")
            self.boton_modal("Guardar")
            pg.wait_for_timeout(300)
            ex = self.ev("v => LP.datos.variante(v).variante.existencias", vid)
            self.comprobar(ex == 25, "recibir mercancía: existencias 0 → %s" % ex)
        # 4) Venta → recibo de venta (3″ y 4″) → pago → recibo de pago
        self.ir("pos/nueva")
        pg.click("#pos-btn-cliente"); pg.fill("#bc-q", "Revisión Deli"); pg.wait_for_timeout(300)
        self.modal().locator("[data-id]").first.click(); pg.wait_for_timeout(200)
        pg.fill("#pos-q", "Refresco QA"); pg.wait_for_timeout(300)
        pg.locator(".tarjeta-producto", has_text="Refresco QA").first.click(); pg.wait_for_timeout(200)
        m = self.modal()
        m.locator(".opcion-var[data-g]").first.click(); pg.wait_for_timeout(150)
        m.locator(".opcion-var[data-v]").first.click()
        m.locator('.teclado button[data-k="4"]').click()
        self.boton_modal("Agregar al ticket")
        pg.locator("#pos-metodos [data-m=Efectivo]").click()
        pg.fill("#pos-recibido", "20.00")
        pg.click("#pos-cobrar")
        pg.wait_for_selector(".modal #vp-papel", timeout=5000)
        papel = pg.locator("#vp-papel")
        txt3 = papel.inner_text()
        cols3 = papel.get_attribute("data-cols")
        self.modal().locator("[data-papel='4']").click(); pg.wait_for_timeout(200)
        cols4 = papel.get_attribute("data-cols")
        v = self.ev("() => LP.datos.ventas().filter(v => !v.demo && v.tipo === 'venta').slice(-1)[0]")
        self.comprobar(v["total"] == 6000 and str(v["ticket"]) in txt3 and "$60.00" in txt3 and cols3 == "42" and cols4 == "60",
                       "recibo de venta #%s: total $60.00 en el papel, 3″=%s col., 4″=%s col." % (v["ticket"], cols3, cols4))
        self.comprobar(ex == 25 and self.ev("v => LP.datos.variante(v).variante.existencias", vid) == 21, "la venta descontó 4 cajas del inventario")
        self.comprobar(self.ev("id => LP.datos.saldoVenta(LP.datos.venta(id))", v["id"]) == 4000, "pago parcial $20 → saldo $40.00")
        # URL de PassPRNT (sin salir de la página)
        url = self.ev("""id => {
            const cfg = LP.datos.config(), venta = LP.datos.venta(id);
            const pagos = LP.datos.pagosDeVenta(id).map(p => ({fecha:p.fecha, metodo:p.metodo, referencia:p.referencia, monto:p.monto}));
            const l = LP.recibo.lineasVenta(venta, {config: cfg, pagos: pagos, pagado: LP.datos.pagadoVenta(id), saldo: LP.datos.saldoVenta(venta)});
            const out = {};
            ['3','4'].forEach(pp => {
              const puntos = cfg.impresion.puntos[pp], cols = cfg.impresion.columnas[pp];
              const h = LP.recibo.html(l, {puntos: puntos, cols: cols, paraImprimir: true});
              out[pp] = LP.recibo.urlPassPRNT(h, {puntos: puntos, back: location.href.split('#')[0] + '?x=1', corte: 'partial'});
              out['lineas' + pp] = LP.recibo.aTexto(l, cols).filter(t => t.length > cols).length;
            });
            return out;
        }""", v["id"])
        ok_url = all(url[pp].startswith("starpassprnt://v1/print/nopreview?") and ("size=%s" % s) in url[pp]
                     and "html=" in url[pp] and "back=" in url[pp] and "cut=partial" in url[pp] for pp, s in [("3", 576), ("4", 832)])
        self.comprobar(ok_url, "URL de Star PassPRNT bien formada (3″ size=576, 4″ size=832, html, back, cut)")
        self.comprobar(url["lineas3"] == 0 and url["lineas4"] == 0, "ningún renglón del recibo pasa de 42/60 columnas")
        self.ev("() => LP.ui.cerrarModales()")
        self.ir("ventas/" + v["id"])
        pg.click("button[data-a=pago]"); pg.wait_for_timeout(250)
        self.modal().locator("[data-monto=saldo]").click()
        self.boton_modal("Guardar pago")
        pg.wait_for_selector(".modal #vp-papel", timeout=5000)
        tp = pg.locator("#vp-papel").inner_text()
        self.comprobar("RECIBO DE PAGO" in tp and "40.00" in tp and self.ev("id => LP.datos.estadoPago(LP.datos.venta(id))", v["id"]) == "Pagado",
                       "recibo de pago por el saldo $40.00 y venta Pagada")
        self.ev("() => LP.ui.cerrarModales()")
        # 5) Entregas: la venta aparece el día de entrega; asignar camión y marcar entregada
        f = v["entrega"]["fecha"]
        self.ir("entregas?fecha=" + f)
        par = pg.locator('.parada[data-v="%s"]' % v["id"])
        self.comprobar(par.count() == 1, "la venta aparece en Entregas del %s" % f)
        if par.count():
            sel = par.locator("select[data-a-cambio=camion]")
            if sel.count():
                sel.select_option("CAM-2"); pg.wait_for_timeout(250)
            pg.locator('.parada[data-v="%s"] button[data-a=entregado]' % v["id"]).click(); pg.wait_for_timeout(250)
            if pg.locator("#me-quien").count():
                pg.fill("#me-quien", "Juan")
            self.boton_modal("Marcar entregado")
            e = self.ev("id => LP.datos.venta(id).entrega", v["id"])
            self.comprobar(e["estado"] == "entregado" and e["camionId"] == "CAM-2", "asignada al Camión 2 y marcada Entregado")
        # 6) Persistencia al recargar
        pg.wait_for_function("() => LP.datos.estado() === 'guardado'", timeout=6000)
        antes = self.ev("() => [LP.datos.clientes().length, LP.datos.productos().length, LP.datos.ventas().length, LP.datos.pagos().length, LP.datos.movimientos().length, LP.datos.config().numeracion.proximoTicket]")
        pg.reload(); pg.wait_for_selector("body.listo", timeout=15000)
        despues = self.ev("() => [LP.datos.clientes().length, LP.datos.productos().length, LP.datos.ventas().length, LP.datos.pagos().length, LP.datos.movimientos().length, LP.datos.config().numeracion.proximoTicket]")
        ex2 = self.ev("v => LP.datos.variante(v).variante.existencias", vid) if vid else None
        self.comprobar(antes == despues and ex2 == 21, "después de recargar todo sigue igual %s (motor %s)" % (despues, self.ev("() => LP.datos.motor()")))
        cons = [e for e in self.errores_consola]
        self.comprobar(not cons, "0 errores de consola en el recorrido funcional %s" % cons[:3])


def main():
    anchos = [int(a) for a in sys.argv[1:]] or [w for w, _ in VISTAS]
    fallos, todos = [], []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for w, h in VISTAS:
            if w not in anchos:
                continue
            print("\n== %d×%d ==" % (w, h), flush=True)
            r = Revision(nav, w, h)
            try:
                r.recorrer()
                if w == 1194:
                    r2 = Revision(nav, w, h)       # contexto limpio para los requisitos
                    try:
                        r2.pg.goto(URL); r2.pg.wait_for_selector("body.listo", timeout=15000)
                        r2.requisitos()
                    except Exception as e:
                        r2.fallos.append("[1194] REQUISITOS: se cortó → %s" % str(e).split("\n")[0][:300])
                        print("   ✗ requisitos cortados: %s" % e)
                    fallos += r2.fallos
                    r2.ctx.close()
            finally:
                fallos += r.fallos
                todos += r.resultados
                r.ctx.close()
        nav.close()
    with open(os.path.join(CAPT, "rev_resultado.json"), "w", encoding="utf8") as f:
        json.dump({"fallos": fallos, "pantallas": todos}, f, ensure_ascii=False, indent=1)
    print("\nPantallas revisadas: %d · fallos: %d" % (len(todos), len(fallos)))
    for x in fallos:
        print("  ✗ " + x)
    sys.exit(1 if fallos else 0)


if __name__ == "__main__":
    main()
