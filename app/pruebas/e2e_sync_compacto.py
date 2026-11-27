#!/usr/bin/env python3
"""
pruebas/e2e_sync_compacto.py — Compact first sync in Chrome (Playwright), with the simulated Supabase of e2e_login.py:
EVERY Supabase call goes to an in-memory fake (never a real Supabase); any other request is blocked and counts as a failure.
Data: a generated company (neutral names) with 900 old paid sales, a few old sales that still owe, and 30 recent sales.
Usage: python3 pruebas/e2e_sync_compacto.py [index|dist]
Cases: the owner signs in on a new device → routero_sync_compacto (2 pages) then routero_cambios_desde from the snapshot revision ·
       the device has the recent and open sales, the right stock and balances · Reports for an old period and the Sales list show
       the "older history" notice, a preset period does not · "Load older history" pages through the history, the notice goes away
       and the report counts every sale · fallback: a server without the function (404 PGRST202) gets the full read, no notice ·
       sizes of both downloads printed · 0 console errors and 0 requests to other servers.
"""
import os, sys, re, json, datetime
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
INGLES = 'window.LP_IDIOMA_INICIAL = "en";'
VIEJAS, ABIERTAS, RECIENTES, DIAS = 900, 4, 30, 90


def u(prefijo, n): return "%s-0000-4000-8000-%012d" % (prefijo, n)


def iso(d): return d.strftime("%Y-%m-%dT%H:%M:%S.000Z")


class Datos:
    """The company's current state on the server, as rows with revisions (the same row shape as routero_cambios_desde)."""
    def __init__(self):
        ahora = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
        self.corte = (ahora - datetime.timedelta(days=DIAS)).date().isoformat()
        self.desde = self.corte + "T00:00:00.000Z"
        self.filas, rev = [], [0]
        P, V, C = u("b0000000", 1), u("d0000000", 1), u("c0000000", 1)
        self.V, self.C = V, C
        def poner(ent, id, f):
            rev[0] += 1; f = dict(f, id=id, revision=rev[0], version=1)
            self.filas.append({"entidad": ent, "id": id, "revision": rev[0], "baja": False, "fila": f}); return f
        poner("productos", P, {"datos": {"nombre": "Sparkling Water", "activo": True, "categoria": "General"}})
        poner("variantes", V, {"producto_id": P, "precio_centavos": 1000, "activo": True, "datos": {"tamano": "12 ct", "unidades": 12}})
        poner("clientes", C, {"datos": {"nombre": "Corner Store", "direccion": "1 Generated Ave", "telefono": "555-0100", "activo": True}})
        poner("movimientos", u("6a000000", 1), {"variante_id": V, "unidades": 100000, "tipo": "entrada", "creado_en": iso(ahora - datetime.timedelta(days=800)), "datos": {}})
        self.ventas, n = [], 0
        def venta(dias, pagado, total=3000):
            nonlocal n
            n += 1; f = ahora - datetime.timedelta(days=dias, minutes=n)
            vid = u("e1000000", n)
            poner("ventas", vid, {"cliente_id": C, "ticket": n, "total_centavos": total, "subtotal_centavos": total, "pagado_centavos": pagado, "estado": "activa",
                                  "creada_en": iso(f), "datos": {"fecha": iso(f), "cliente": {"nombre": "Corner Store", "direccion": "1 Generated Ave"}, "vendedor": "Owner", "notas": ""}})
            poner("lineas_venta", u("1a000000", n), {"venta_id": vid, "variante_id": V, "cantidad": 3, "precio_centavos": 1000, "precio_lista_centavos": 1000,
                                                     "datos": {"productoId": P, "descripcion": "Sparkling Water 12 ct", "unidades": 12}})
            if pagado:
                poner("pagos", u("a3000000", n), {"venta_id": vid, "monto_centavos": pagado, "recibo": n, "estado": "vigente", "creado_en": iso(f), "datos": {"metodo": "Efectivo", "fecha": iso(f)}})
            poner("movimientos", u("6b000000", n), {"variante_id": V, "unidades": -3, "tipo": "venta", "venta_id": vid, "creado_en": iso(f), "datos": {"ticket": n}})
            self.ventas.append({"id": vid, "creada": f, "debe": pagado < total})
        for i in range(VIEJAS): venta(800 - i * 0.7, 3000)
        for i in range(ABIERTAS): venta(300 - i, 1000)
        for i in range(RECIENTES): venta(RECIENTES - i, 3000)
        self.tope = rev[0]

    def es_viejo(self, f):
        e, d = f["entidad"], f["fila"]
        if e == "movimientos": return d["creado_en"] < self.desde
        if e in ("ventas", "lineas_venta", "pagos"):
            vid = d["id"] if e == "ventas" else d["venta_id"]
            v = next(x for x in self.ventas if x["id"] == vid)
            return iso(v["creada"]) < self.desde and not v["debe"]
        return False

    def compacto(self, a):
        modo = a["p_modo"]; lim = 100 if modo == "inicial" else 1000   # small first-sync pages: the client must page
        if modo == "inicial":
            filas = [f for f in self.filas if not self.es_viejo(f) and f["entidad"] != "movimientos"]
            saldo = sum(f["fila"]["unidades"] for f in self.filas if f["entidad"] == "movimientos" and self.es_viejo(f))
            filas.append({"entidad": "existencias", "id": self.V, "revision": self.tope, "baja": False,
                          "fila": {"variante_id": self.V, "unidades": saldo, "cargado": True, "corte": self.corte, "tope": self.tope}})
            filas += [f for f in self.filas if f["entidad"] == "movimientos" and not self.es_viejo(f)]
        else:
            filas = [f for f in self.filas if self.es_viejo(f)]
        i = int(a.get("p_despues") or 0) if a.get("p_entidad") else 0
        pag = filas[i:i + lim]
        sig = {"entidad": "ventas", "despues": str(i + lim)} if i + lim < len(filas) else None    # the fake's cursor: an offset
        return {"estado": "ok", "modo": modo, "tope": self.tope, "corte": self.corte, "desde": self.desde, "siguiente": sig, "cambios": pag,
                "numeracion": {"ticket_max": len(self.ventas), "recibo_max": len(self.ventas)} if a.get("p_tope") is None else None}

    def cambios(self, a):
        todas = [f for f in self.filas if f["revision"] > a["p_revision"]]
        lim = a.get("p_limite") or 200
        pag = todas[:lim]
        return {"estado": "ok", "revision": pag[-1]["revision"] if len(todas) > lim else self.tope, "hay_mas": len(todas) > lim, "cambios": pag}


class FalsoCompacto(L.Falso):
    """e2e_login's fake Supabase plus the two read functions. sin_funcion: routero_sync_compacto does not exist (deploy order)."""
    def __init__(self, usuarios, membresias, datos, sin_funcion=False):
        super().__init__(usuarios, membresias)
        self.datos, self.sin_funcion, self.bytes = datos, sin_funcion, {"routero_sync_compacto": 0, "routero_cambios_desde": 0}

    def manejar(self, route, req):
        ruta = re.sub(r"^https://[^/]+", "", req.url).split("?")[0]
        fn = ruta.split("/")[-1]
        if req.method == "POST" and fn in ("routero_sync_compacto", "routero_cambios_desde") and self.correo_de({k.lower(): v for k, v in req.headers.items()}):
            a = json.loads(req.post_data or "{}")
            self.llamadas.append((req.method, ruta, a, req.url))
            if fn == "routero_sync_compacto" and self.sin_funcion:
                return route.fulfill(status=404, headers=dict(L.CORS, **{"content-type": "application/json"}),
                                     body=json.dumps({"code": "PGRST202", "message": "Could not find the function public.routero_sync_compacto"}))
            cuerpo = json.dumps(self.datos.compacto(a) if fn == "routero_sync_compacto" else self.datos.cambios(a))
            self.bytes[fn] += len(cuerpo)
            return route.fulfill(status=200, headers=dict(L.CORS, **{"content-type": "application/json"}), body=cuerpo)
        return super().manejar(route, req)


def llamadas(falso, fn): return [c[2] for c in falso.llamadas if c[1].endswith("/" + fn)]


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    usuarios = {"dueno@x.com": {"clave": "clave1234", "nombre": "Dora Owner"}}
    datos = Datos(); total = VIEJAS + ABIERTAS + RECIENTES
    errores = []

    # ---- 1) new device, compact first sync ----
    falso = FalsoCompacto(usuarios, {"dueno@x.com": [dict(M1, rol="dueno")]}, datos)
    ctx, pg = L.nuevo(nav, falso, INGLES)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    pg.wait_for_function("() => LP.datos.cola().cursores && Object.values(LP.datos.cola().cursores)[0] > 0", timeout=15000)
    for _ in range(100):      # the cursor is set at the hand-over, just before the first incremental request goes out
        if llamadas(falso, "routero_cambios_desde"): break
        pg.wait_for_timeout(100)
    comp = llamadas(falso, "routero_sync_compacto"); inc = llamadas(falso, "routero_cambios_desde")
    assert len(comp) >= 2 and comp[0]["p_modo"] == "inicial" and comp[0]["p_tope"] is None and comp[1]["p_tope"] == datos.tope, comp[:2]
    assert inc and inc[0]["p_revision"] == datos.tope, inc[:1]
    nv = pg.evaluate("() => LP.datos.ventas().length")
    assert nv == ABIERTAS + RECIENTES, nv
    assert pg.evaluate("() => LP.datos.variante(%s).variante.existencias" % json.dumps(datos.V)) == 100000 - 3 * total
    assert pg.evaluate("() => LP.datos.saldoCliente(%s)" % json.dumps(datos.C)) == ABIERTAS * 2000
    b_comp = falso.bytes["routero_sync_compacto"] + falso.bytes["routero_cambios_desde"]
    paso("New device: routero_sync_compacto (%d pages) then routero_cambios_desde from the snapshot revision; %d of %d sales on the device; stock and balances right"
         % (len(comp), nv, total))

    # Reports: a preset period has no notice; an old custom range shows it, with the button
    pg.evaluate("() => { location.hash = '#/reportes' }"); pg.wait_for_selector("#rep-periodo")
    pg.select_option("#rep-periodo", "mesPasado"); pg.wait_for_timeout(150)
    assert pg.locator("#rep-historial [data-historial-aviso]").count() == 0
    pg.select_option("#rep-periodo", "rango"); pg.fill("#rep-desde", "2020-01-01"); pg.dispatch_event("#rep-desde", "change"); pg.wait_for_timeout(150)
    expect(pg.locator("#rep-historial [data-historial-aviso]")).to_be_visible()
    expect(pg.locator("#rep-historial [data-historial-aviso]")).to_contain_text("Older sales, payments and stock movements are not included yet")
    antes = pg.evaluate("() => LP.reportes.calcular({ desde: '2020-01-01', hasta: LP.util.hoy() }).resumen.tickets")
    assert antes == ABIERTAS + RECIENTES, antes
    pg.screenshot(path=os.path.join(CAP, "%s-sync-compacto-aviso.png" % nombre))
    paso("Reports: 'last month' complete with no notice; a range from 2020 shows the 'older history' notice and its button")
    pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_selector("#v-q")
    expect(pg.locator("[data-historial-aviso] [data-historial-cargar]")).to_be_visible()
    paso("The Sales list shows the same notice")
    aviso = "[data-historial-aviso] [data-historial-cargar]"
    for ruta, sel in (("#/clientes/" + datos.C, "h3"), ("#/pagos", "#ph-q"), ("#/entregas?fecha=2020-01-01", "#en-fecha"), ("#/config/respaldo", "[data-a=exportar]"),
                      ("#/inventario/movimientos", "#im-q")):
        pg.evaluate("(h) => { location.hash = h }", ruta); pg.wait_for_selector(sel)
        expect(pg.locator(aviso)).to_be_visible()
    expect(pg.locator("#inv-cuerpo")).to_contain_text("Opening balance")
    pg.evaluate("() => { location.hash = '#/entregas?fecha=' + LP.util.hoy() }"); pg.wait_for_selector("#en-fecha"); pg.wait_for_timeout(100)
    assert pg.locator("[data-historial-aviso]").count() == 0, "today's deliveries are complete: no notice"
    paso("Customer detail, Payments, Deliveries of an old day, Backup and Inventory movements show the notice (with an 'Opening balance' row); today's Deliveries do not")

    # load the older history from the button (on the Sales list)
    pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_selector("#v-q")
    pg.click("[data-historial-aviso] [data-historial-cargar]")
    pg.wait_for_function("() => !LP.syncEntidad.historial()", timeout=20000)
    pg.wait_for_function("() => !document.querySelector('[data-historial-aviso]')", timeout=5000)
    assert pg.evaluate("() => LP.datos.ventas().length") == total
    assert pg.evaluate("() => LP.datos.variante(%s).variante.existencias" % json.dumps(datos.V)) == 100000 - 3 * total, "stock unchanged by the history"
    assert pg.evaluate("() => LP.datos.movimientos().filter(m => m.tipo === 'saldo').length") == 0
    his = [c for c in llamadas(falso, "routero_sync_compacto") if c["p_modo"] == "historial"]
    assert len(his) >= 2 and all(c["p_tope"] == datos.tope and c["p_corte"] == datos.corte for c in his), his[:2]
    pg.evaluate("() => { location.hash = '#/reportes' }"); pg.wait_for_selector("#rep-periodo")
    assert pg.evaluate("() => LP.reportes.calcular({ desde: '2020-01-01', hasta: LP.util.hoy() }).resumen.tickets") == total
    paso("'Load older history': %d history pages, the notice goes away, all %d sales on the device, stock unchanged, the report counts them all" % (len(his), total))
    errores += pg.errores; externas = list(falso.externas); ctx.close()

    # ---- 2) fallback: the server does not have the function yet ----
    falso2 = FalsoCompacto(usuarios, {"dueno@x.com": [dict(M1, rol="dueno")]}, datos, sin_funcion=True)
    ctx, pg = L.nuevo(nav, falso2, INGLES)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    pg.wait_for_function("() => LP.datos.ventas().length === %d" % total, timeout=20000)
    assert llamadas(falso2, "routero_cambios_desde")[0]["p_revision"] == 0
    assert pg.evaluate("() => LP.datos.variante(%s).variante.existencias" % json.dumps(datos.V)) == 100000 - 3 * total
    assert pg.evaluate("() => LP.syncEntidad.historial()") is None
    pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_selector("#v-q")
    assert pg.locator("[data-historial-aviso]").count() == 0
    pg.evaluate("() => LP.syncEntidad.sincronizar()"); pg.wait_for_timeout(300)
    assert len(llamadas(falso2, "routero_sync_compacto")) == 1, "not asked again"
    b_full = falso2.bytes["routero_cambios_desde"]
    paso("Server without routero_sync_compacto (404 PGRST202): the full read from revision 0, all %d sales, no notice, asked once" % total)
    paso("Download size: compact first sync %d KB vs full read %d KB (%.0f%%)" % (b_comp // 1024, b_full // 1024, 100.0 * b_comp / b_full))
    assert b_comp * 4 < b_full
    errores += pg.errores; externas += falso2.externas; ctx.close()

    assert not externas, "requests outside the fake server: %s" % externas[:5]
    errores = [e for e in errores if "404" not in e]   # the browser logs the simulated 404 of the missing function
    assert not errores, "Console errors: %s" % errores[:5]
    paso("0 console errors, 0 requests to other servers")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== compact sync: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
