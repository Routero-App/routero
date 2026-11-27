#!/usr/bin/env python3
"""
pruebas/e2e_precio_sin_lista.py — Price alert for a presentation WITHOUT list price (Playwright + Chrome).
Like e2e_login.py: EVERY call to Supabase is answered by a fake server; nothing leaves the machine.
Usage: python3 pruebas/e2e_precio_sin_lista.py [index|dist]
Cases (in Spanish and in English):
 - a profile WITHOUT venta:cambiar_precio sells a product that has no list price (and no special price for the customer): the price
   field is editable, the warning shows on the picker, on the line and before confirming, confirming is blocked while the price is 0 or
   empty, and the sale is confirmed once a price is typed; the alert is already on the sale before the server answers
 - a priced product stays fixed for that profile; a customer's special price on the unpriced product is fixed too
 - the receipt shows no internal alert
 - the owner (another device) sees the badge in the sales list, the filter, the sale detail and the marked line
 - against the server BEFORE the migration (answers 42501): the sale is rejected with the usual message and stays on the device
"""
import os, sys, re, json
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L
from pos_ayuda import elegir_metodo, editar_linea

RAIZ = L.RAIZ
EMP = "e0000000-0000-4000-8000-000000000001"
P1 = "b0000000-0000-4000-8000-000000000001"
V_LISTA = "d0000000-0000-4000-8000-000000000001"     # has a list price
V_SIN = "d0000000-0000-4000-8000-000000000003"       # has NO list price
C1 = "c0000000-0000-4000-8000-000000000001"          # no special prices
C2 = "c0000000-0000-4000-8000-000000000002"          # special price on V_SIN
BASICO = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "venta:crear", "cobro:registrar"]
DUENO = BASICO + ["venta:cambiar_precio", "venta:anular", "clientes:editar", "catalogo:editar", "ventas:todas"]

TEXTOS = {
    "es": {"linea": "Este producto no tiene precio de lista. Usted está fijando el precio; el dueño podrá verlo.",
           "caja": "Alerta de precio: sin precio de lista en", "insignia": "Alerta de precio", "falta": "Falta el precio de:",
           "detalle": "Alerta de precio: quien vendió fijó el precio de un producto que no tiene precio de lista.", "rechazo": "sin permiso para cambiar precio"},
    "en": {"linea": "This product has no list price. You are setting the price; the owner will be able to see it.",
           "caja": "Price alert: no list price for", "insignia": "Price alert", "falta": "Missing price for:",
           "detalle": "Price alert: the seller set the price of a product that has no list price.", "rechazo": "sin permiso para cambiar precio"},
}


def perfil(pid, nombre, permisos, alcance):
    return {"id": pid, "version": 1, "nombre": nombre, "color": "#336699", "permisos": permisos, "alcance_ventas": alcance, "pantalla_inicial": "inicio", "plantilla": None, "en_uso": 1}


class FalsoPrecio(L.Falso):
    """The fake server with a catalogue (one priced and one unpriced presentation), two customers, and the price rule of the migration."""
    def __init__(self, usuarios, membresias):
        super().__init__(usuarios, membresias)
        self.rev, self.filas, self.ticket, self.viejo, self.sin_red = 0, [], 0, False, False
        self.poner("productos", P1, {"version": 1, "datos": {"nombre": "Producto de prueba", "activo": True, "categoria": "General"}})
        self.poner("variantes", V_LISTA, {"version": 1, "producto_id": P1, "precio_centavos": 1000, "activo": True, "datos": {"tamano": "Con lista", "sabor": "", "unidades": 1}})
        self.poner("variantes", V_SIN, {"version": 1, "producto_id": P1, "precio_centavos": None, "activo": True, "datos": {"tamano": "Sin lista", "sabor": "", "unidades": 1}})
        self.poner("clientes", C1, {"version": 1, "datos": {"nombre": "Tienda Uno", "direccion": "Calle 1", "telefono": "2155550100"}})
        self.poner("clientes", C2, {"version": 1, "datos": {"nombre": "Tienda Dos", "direccion": "Calle 2", "telefono": "2155550101", "precios_especiales": {V_SIN: 500}}})

    def poner(self, entidad, id, fila):
        self.rev += 1
        self.filas.append({"entidad": entidad, "id": id, "revision": self.rev, "baja": False, "fila": dict(fila, id=id, revision=self.rev)})

    def manejar(self, route, req):
        ruta = re.sub(r"^https://[^/]+", "", req.url).split("?")[0]
        fn = ruta.split("/")[-1]
        if self.sin_red and req.method != "OPTIONS" and ruta.startswith("/rest/v1/rpc/"): return route.abort("internetdisconnected")
        if req.method != "OPTIONS" and ruta.startswith("/rest/v1/rpc/") and fn in ("routero_cambios_desde", "routero_venta_confirmar"):
            h = {k.lower(): v for k, v in req.headers.items()}
            cuerpo = {}
            try: cuerpo = json.loads(req.post_data or "{}")
            except Exception: pass
            self.llamadas.append((req.method, ruta, cuerpo, req.url))
            correo = self.correo_de(h)
            def ok(d, st=200): route.fulfill(status=st, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps(d))
            if fn == "routero_cambios_desde":
                cambios = [f for f in self.filas if f["revision"] > cuerpo["p_revision"]]
                return ok({"estado": "ok", "revision": self.rev, "hay_mas": False, "cambios": cambios})
            return self.confirmar_venta(cuerpo["p_venta"], correo, ok)
        return super().manejar(route, req)

    def confirmar_venta(self, v, correo, ok):
        """The rule of 20261126000200 (self.viejo = the server before that migration)."""
        cambia = "venta:cambiar_precio" in self.membresias[correo][0]["perfil"]["permisos"]
        esp = {f["id"]: f["fila"]["datos"].get("precios_especiales", {}) for f in self.filas if f["entidad"] == "clientes"}[v["cliente_id"]]
        listas = {f["id"]: f["fila"]["precio_centavos"] for f in self.filas if f["entidad"] == "variantes"}
        origenes, sub = {}, 0
        for l in v["lineas"]:
            lista, e, precio = listas[l["variante_id"]], esp.get(l["variante_id"]), l["precio_centavos"]
            sin_lista = lista is None and e is None
            if (lista is None or precio != lista) and precio != e and not cambia and not (sin_lista and precio > 0 and not self.viejo):
                return ok({"code": "42501", "message": "sin permiso para cambiar precio"}, 403)
            origenes[l["id"]] = "especial" if precio == e else "lista" if precio == lista else "sin_lista" if sin_lista and not cambia else "manual"
            sub += l["cantidad"] * precio
        self.ticket += 1
        alerta = "sin_lista" in origenes.values()
        datos = dict(v.get("datos") or {}, precio_sin_lista=alerta)
        self.poner("ventas", v["id"], {"version": 1, "datos": datos, "cliente_id": v["cliente_id"], "ticket": self.ticket, "estado": "activa", "subtotal_centavos": sub,
                                       "descuento_centavos": 0, "cargos_centavos": v.get("cargos_centavos", 0), "total_centavos": sub + v.get("cargos_centavos", 0),
                                       "pagado_centavos": 0, "creada_en": "2026-11-26T15:00:00Z", "creada_por": "vendedor", "bajo_lista": False})
        for l in v["lineas"]:
            self.poner("lineas_venta", l["id"], {"version": 1, "datos": dict(l.get("datos") or {}, origen_precio=origenes[l["id"]]), "venta_id": v["id"],
                                                 "variante_id": l["variante_id"], "cantidad": l["cantidad"], "precio_centavos": l["precio_centavos"], "precio_lista_centavos": listas[l["variante_id"]]})
        return ok({"estado": "aplicada", "venta_id": v["id"], "version": 1, "revision": self.rev, "ticket": self.ticket, "subtotal_centavos": sub, "total_centavos": sub,
                   "pagado_centavos": 0, "saldo_centavos": sub, "bajo_lista": False, "precio_especial_aplicado": "especial" in origenes.values(),
                   "cambio_manual_precio": "manual" in origenes.values(), "precio_sin_lista": alerta,
                   "precios_lineas": [{"id": l["id"], "origen": origenes[l["id"]], "lista": listas[l["variante_id"]]} for l in v["lineas"]]})


def servidor():
    usuarios = {c: {"clave": "clave1234", "nombre": n} for c, n in [("vende@x.com", "Vera Vende"), ("dueno@x.com", "Dora Dueña")]}
    def mem(pf): return [{"empresa_id": EMP, "empresa": "Empresa Uno", "rol": None, "marca": {"nombre": "Empresa Uno"}, "perfil": pf}]
    f = FalsoPrecio(usuarios, {})
    f.membresias = {"vende@x.com": mem(perfil("p-vende", "Vende", BASICO, "propias_dia")), "dueno@x.com": mem(perfil("p-dueno", "Dueño", DUENO, "todas"))}
    return f


def entrar(nav, falso, url, correo, idioma):
    ctx, pg = L.nuevo(nav, falso, "window.LP_IDIOMA_INICIAL = '%s';" % idioma)
    L.entrar(pg, url, correo, "clave1234"); pg.wait_for_selector("body.listo")
    pg.wait_for_function("(v) => !!LP.datos.variante(v) && !!LP.datos.cliente('%s')" % C1, arg=V_SIN)
    return ctx, pg


def elegir(pg, texto):
    pg.locator("#pos-resultados button.renglon-var", has_text=texto).first.locator(".crece").click(); pg.wait_for_selector("#sv-agregar")


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    errores = []
    for idioma in ("es", "en"):
        T = TEXTOS[idioma]
        falso = servidor()
        # ---------- 1) the seller (no venta:cambiar_precio) ----------
        ctx, pg = entrar(nav, falso, url, "vende@x.com", idioma)
        assert not pg.evaluate("() => LP.permisos.puede('venta:cambiar_precio')")
        pg.evaluate("c => { location.hash = '#/pos/nueva?cliente=' + c }", C1); pg.wait_for_selector("#pos-resultados")
        # a priced presentation: the price is fixed, no warning
        elegir(pg, "Con lista")
        assert pg.locator("#sv-precio[readonly]").count() == 1 and pg.locator("[data-aviso-sin-lista]").count() == 0
        pg.locator(".modal .modal-pie button", has_text=re.compile("Cancelar|Cancel")).first.click()
        paso("[%s] A product with a list price: the price stays fixed and there is no alert" % idioma)
        # the unpriced presentation: editable price and the warning, nothing typed by default
        elegir(pg, "Sin lista")
        assert pg.locator("#sv-precio[readonly]").count() == 0, "price editable"
        assert pg.input_value("#sv-precio") == "", "no default price"
        assert T["linea"] in pg.inner_text(".modal [data-aviso-sin-lista]"), pg.inner_text(".modal")
        pg.click("#sv-agregar"); pg.wait_for_timeout(300)
        assert pg.locator("#sv-agregar").count() == 1 and pg.locator("#pos-lineas .lt-fila[data-i]").count() == 0, "cannot be added without a price"
        pg.fill("#sv-precio", "7.77"); pg.fill("#sv-cajas", "2"); pg.click("#sv-agregar"); pg.wait_for_selector("#pos-lineas .lt-fila[data-i]")
        paso("[%s] No-list product: editable empty price field, the warning '%s…', cannot be added at 0/empty" % (idioma, T["linea"][:30]))
        # on the line and before confirming
        fila = pg.locator("#pos-lineas .lt-fila[data-i]").first
        assert fila.locator("[data-precio-fijo]").count() == 0
        fila.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")          # the price is edited in the line editor now
        assert pg.locator("#le-precio").count() == 1 and pg.locator("#le-precio[readonly]").count() == 0, "price editable in the line editor"
        pg.keyboard.press("Escape"); pg.wait_for_selector("#le-guardar", state="detached")
        assert T["insignia"] in fila.inner_text() and T["linea"] in fila.locator("[data-sin-lista]").inner_text()
        assert T["caja"] in pg.inner_text("#pos-aviso-sinlista") and "Sin lista" in pg.inner_text("#pos-aviso-sinlista")
        assert pg.locator("#t-total").inner_text() in ("$15.54", "15,54 $", "$15.54"), pg.locator("#t-total").inner_text()
        paso("[%s] The line shows the badge '%s' and the warning; the box before the confirm button names the product; total = price x quantity" % (idioma, T["insignia"]))
        # the editor refuses 0 and an emptied price (the line keeps its price)
        fila.locator(".lt-abrir").click(); pg.wait_for_selector("#le-guardar")
        for valor in ("0", ""):
            pg.fill("#le-precio", valor); pg.click("#le-guardar"); pg.wait_for_timeout(200)
            assert pg.locator("#le-guardar").count() == 1, "the editor stays open without a price"
        pg.keyboard.press("Escape"); pg.wait_for_selector("#le-guardar", state="detached")
        assert pg.evaluate("() => LP.datos.meta('borradorPOS').lineas[0].precio") == 777
        # confirm blocked at 0: the special price of another customer falls back to 0 when the customer changes back (no list price)
        for nombre_cliente in ("Tienda Dos", "Tienda Uno"):
            pg.click("#pos-btn-cliente"); pg.fill("#bc-q", nombre_cliente); pg.wait_for_timeout(250)
            pg.locator(".modal [data-id]").first.click(); pg.wait_for_selector(".modal", state="detached")
        assert pg.evaluate("() => LP.datos.meta('borradorPOS').lineas[0].precio") == 0
        pg.click("#pos-cobrar"); pg.wait_for_selector(".modal")
        assert T["falta"] in pg.inner_text(".modal"), pg.inner_text(".modal")
        pg.locator(".modal .modal-pie button").last.click(); pg.wait_for_selector(".modal", state="detached")
        assert pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta' && !v.demo).length") == 0
        paso("[%s] Confirm is blocked with 'Missing price' while the price is 0; the editor refuses 0 and empty; nothing is saved" % idioma)
        # a priced line stays fixed; another customer with a special price on the unpriced product: fixed as well
        editar_linea(pg, 0, precio="7.77")
        elegir_metodo(pg, "Efectivo")
        # confirm (offline first: the sale is queued, the alert is already there); the receipt preview opens by itself
        falso.sin_red = True
        pg.click("#pos-cobrar"); pg.wait_for_selector(".modal .recibo, .modal .r"); pg.wait_for_timeout(300)
        texto = pg.inner_text(".modal")
        assert "INV-" in texto, texto[:200]
        for prohibido in ("lerta de precio", "rice alert", "sin precio de lista", "no list price", "sin_lista"):
            assert prohibido not in texto, (prohibido, texto[:300])
        pg.locator(".modal .modal-pie button", has_text=re.compile("^(Cerrar|Close)$")).click(); pg.wait_for_selector(".modal", state="detached")
        paso("[%s] The receipt carries no price alert (customers must not see it)" % idioma)
        pg.wait_for_selector("[data-a=recibo]")
        vid = pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta')[0].id")
        local = pg.evaluate("(id) => { const v = LP.datos.venta(id); return { alerta: v.precioSinLista, origen: v.lineas[0].origenPrecio, total: v.total, prov: !!v.ticketProvisional }; }", vid)
        assert local == {"alerta": True, "origen": "sin_lista", "total": 1554, "prov": True}, local
        assert pg.locator("[data-alerta-precio]").count() >= 2, "the seller sees the alert on their own sale too (banner and line)"
        paso("[%s] Offline: the sale is queued with the alert already set (origin sin_lista, total 15.54)" % idioma)
        falso.sin_red = False
        pg.evaluate("() => LP.syncEntidad.sincronizar()")
        pg.wait_for_function("(id) => { const v = LP.datos.venta(id); return v && !v.ticketProvisional; }", arg=vid)
        enviada = [c for c in falso.llamadas if c[1].endswith("routero_venta_confirmar")][-1][2]["p_venta"]
        assert enviada["lineas"][0]["precio_centavos"] == 777 and "origen_precio" not in json.dumps(enviada), enviada
        despues = pg.evaluate("(id) => { const v = LP.datos.venta(id); return { alerta: v.precioSinLista, origen: v.lineas[0].origenPrecio, ticket: v.ticket, ops: LP.datos.cola().ops.length }; }", vid)
        assert despues == {"alerta": True, "origen": "sin_lista", "ticket": 1, "ops": 0}, despues
        paso("[%s] After the server answers: the same alert and origin as the server recorded; the queue is empty" % idioma)
        # special price of the customer on the unpriced product: fixed, no alert
        pg.evaluate("c => { location.hash = '#/pos/nueva?cliente=' + c }", C2); pg.wait_for_selector("#pos-resultados")
        pg.wait_for_function("() => LP.datos.cliente('c0000000-0000-4000-8000-000000000002') && LP.datos.precioPara('c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003').especial")
        elegir(pg, "Sin lista")
        assert pg.locator("#sv-precio[readonly]").count() == 1 and pg.input_value("#sv-precio") == "5.00" and pg.locator("[data-aviso-sin-lista]").count() == 0
        pg.click("#sv-agregar"); pg.wait_for_selector("#pos-lineas .lt-fila[data-i]")
        assert pg.locator("#pos-lineas [data-precio-fijo]").count() == 1 and pg.locator("#pos-aviso-sinlista [data-aviso-sin-lista]").count() == 0
        assert T["insignia"] not in pg.inner_text("#pos-lineas")
        paso("[%s] A customer's special price on the unpriced product applies as is: fixed price, no alert" % idioma)
        errores += pg.errores; ctx.close()

        # ---------- 2) the owner reviews ----------
        ctx, pg = entrar(nav, falso, url, "dueno@x.com", idioma)
        pg.wait_for_function("() => LP.datos.ventas().some(v => v.tipo === 'venta')")
        pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_selector("#v-tabla tr.clic")
        fila = pg.locator("#v-tabla tr.clic").first
        assert T["insignia"] in fila.inner_text() and fila.locator("[data-alerta-precio]").count() >= 1
        pg.select_option('[data-f="precio"]', "alerta"); pg.wait_for_selector("#v-tabla tr.clic")
        assert pg.locator("#v-tabla tr.clic").count() == 1
        paso("[%s] Owner: the sales list row shows the badge '%s' and the price filter has the alert option" % (idioma, T["insignia"]))
        fila.click(); pg.wait_for_selector("[data-a=recibo]")
        assert T["detalle"] in pg.locator(".aviso-caja[data-alerta-precio]").inner_text()
        linea = pg.locator("table.tabla tbody tr", has_text="Sin lista").first
        assert T["insignia"] in linea.inner_text()
        paso("[%s] Owner: the sale detail has the banner '%s…' and the marked line" % (idioma, T["detalle"][:30]))
        errores += pg.errores; ctx.close()

        # ---------- 3) the server BEFORE the migration ----------
        falso = servidor(); falso.viejo = True
        ctx, pg = entrar(nav, falso, url, "vende@x.com", idioma)
        pg.evaluate("c => { location.hash = '#/pos/nueva?cliente=' + c }", C1); pg.wait_for_selector("#pos-resultados")
        elegir(pg, "Sin lista"); pg.fill("#sv-precio", "7.77"); pg.click("#sv-agregar"); pg.wait_for_selector("#pos-lineas .lt-fila[data-i]")
        elegir_metodo(pg, "Efectivo")
        pg.click("#pos-cobrar"); pg.wait_for_selector("[data-a=recibo]")
        vid = pg.evaluate("() => LP.datos.ventas().filter(v => v.tipo === 'venta')[0].id")
        pg.evaluate("() => LP.syncEntidad.sincronizar()")
        pg.wait_for_function("() => LP.datos.cola().ops.some(o => o.estado === 'rechazada')")
        op = pg.evaluate("() => { const o = LP.datos.cola().ops[0]; return { estado: o.estado, error: o.error, n: LP.datos.cola().ops.length }; }")
        assert op == {"estado": "rechazada", "error": T["rechazo"], "n": 1}, op
        pg.wait_for_function("() => document.getElementById('toasts') && document.getElementById('toasts').textContent.includes('sin permiso para cambiar precio')")
        assert pg.evaluate("(id) => { const v = LP.datos.venta(id); return !!v && v.total === 777 && v.lineas.length === 1; }", vid), "the sale stays on the device"
        paso("[%s] Server before the migration: 42501 → the sale is rejected with the usual message ('%s') and stays on the device" % (idioma, T["rechazo"]))
        errores += pg.errores; ctx.close()
        assert not falso.externas, falso.externas[:5]
    assert not errores, "Console errors: %s" % errores[:5]
    paso("0 requests to other servers and 0 console errors")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== precio sin lista: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
