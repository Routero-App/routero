#!/usr/bin/env python3
"""
pruebas/e2e_perfiles.py — Perfiles editables y botones por permiso (Playwright + Chrome).
Como e2e_login.py: TODAS las llamadas a Supabase se interceptan con un servidor falso; nada sale a internet.
Uso: python3 pruebas/e2e_perfiles.py [index|dist]
Casos:
 - Configuración → Equipo → Perfiles: lista, nuevo perfil (matriz agrupada, alcance, pantalla inicial), duplicar, editar/renombrar,
   eliminar (deshabilitado si está en uso) e invitar eligiendo un perfil
 - Los botones que el perfil no permite NO aparecen: Anular, cambiar precio y descuento, crear/editar cliente, registrar pago
 - El perfil viene del servidor (no del rol): dos personas con el mismo rol de adorno y perfiles distintos ven cosas distintas
"""
import os, sys, re, json
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ = L.RAIZ
TODOS = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "ver:inventario", "ver:entregas", "ver:pagos", "ver:config", "ver:pedidos-hoja",
         "clientes:editar", "catalogo:editar", "costos:ver", "venta:crear", "venta:cambiar_precio", "venta:anular", "cobro:registrar", "ruta:editar",
         "inventario:registrar", "camiones:editar", "config:empresa", "config:impresora", "config:numeracion", "config:impuestos", "config:inventario",
         "config:vendedores", "config:zonas", "config:camiones", "config:precio", "config:acerca", "config:importar", "config:respaldo", "config:demo",
         "config:borrar", "equipo:gestionar", "perfiles:editar"]
BASICO = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "venta:crear"]


def perfil(pid, nombre, permisos, alcance="todas", inicio="inicio"):
    return {"id": pid, "version": 1, "nombre": nombre, "color": "#336699", "permisos": permisos, "alcance_ventas": alcance, "pantalla_inicial": inicio, "plantilla": None, "en_uso": 0}


class FalsoPerfiles(L.Falso):
    """Agrega los perfiles de la empresa y sus funciones RPC."""
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.perfiles = [perfil("p-dueno", "Dueño", TODOS), perfil("p-total", "Vende con todo", BASICO + ["venta:cambiar_precio", "venta:anular", "clientes:editar", "cobro:registrar"]),
                         perfil("p-basico", "Vende sin extras", BASICO)]
        self.perfiles[0]["en_uso"] = 1; self.perfiles[1]["en_uso"] = 1; self.perfiles[2]["en_uso"] = 1

    def manejar(self, route, req):
        ruta = re.sub(r"^https://[^/]+", "", req.url).split("?")[0]
        fn = ruta.split("/")[-1]
        if ruta.startswith("/rest/v1/rpc/") and fn in ("routero_perfiles", "routero_perfil_guardar", "routero_perfil_eliminar", "routero_asignar_perfil"):
            h = {k.lower(): v for k, v in req.headers.items()}
            if req.method == "OPTIONS": return route.fulfill(status=204, headers=L.CORS)
            cuerpo = {}
            try: cuerpo = json.loads(req.post_data or "{}")
            except Exception: pass
            self.llamadas.append((req.method, ruta, cuerpo, req.url))
            def ok(d, st=200): route.fulfill(status=st, headers=dict(L.CORS, **{"content-type": "application/json"}), body=json.dumps(d))
            if fn == "routero_perfiles": return ok(self.perfiles)
            if fn == "routero_perfil_guardar":
                p = cuerpo["p_perfil"]
                if any(x["nombre"].lower() == p["nombre"].lower() and x["id"] != p.get("id") for x in self.perfiles):
                    return ok({"code": "22023", "message": "ya hay un perfil con ese nombre"}, 400)
                if p.get("id"):
                    for x in self.perfiles:
                        if x["id"] == p["id"]: x.update({k: p[k] for k in ("nombre", "color", "permisos", "alcance_ventas", "pantalla_inicial")}); x["version"] += 1
                else:
                    self.perfiles.append(perfil("p-%d" % (len(self.perfiles) + 1), p["nombre"], p["permisos"], p["alcance_ventas"], p["pantalla_inicial"])); p = self.perfiles[-1]
                return ok({"estado": "aplicada", "perfil_id": p.get("id"), "version": 2, "revision": 1})
            if fn == "routero_perfil_eliminar":
                x = [y for y in self.perfiles if y["id"] == cuerpo["p_perfil"]][0]
                if x["en_uso"]: return ok({"code": "22023", "message": "perfil en uso"}, 400)
                self.perfiles.remove(x); return ok({"estado": "aplicada"})
            return ok({"estado": "aplicada"})
        return super().manejar(route, req)


def llamadas(falso, fn): return [c for c in falso.llamadas if c[1].endswith(fn)]


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    def mem(pf): return {"empresa_id": "e-1", "empresa": "Empresa Uno", "rol": None, "marca": {"nombre": "Empresa Uno"}, "perfil": pf}
    usuarios = {c: {"clave": "clave1234", "nombre": nm} for c, nm in [("dueno@x.com", "Dora Dueña"), ("total@x.com", "Tito Total"), ("basico@x.com", "Beto Básico")]}
    falso = FalsoPerfiles(usuarios, {})
    def p_srv(pid): return [p for p in falso.perfiles if p["id"] == pid][0]
    falso.membresias = {"dueno@x.com": [mem(p_srv("p-dueno"))], "total@x.com": [mem(p_srv("p-total"))], "basico@x.com": [mem(p_srv("p-basico"))]}
    errores = []

    # ---------- 1) Pantalla de perfiles del dueño ----------
    ctx, pg = L.nuevo(nav, falso)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    pg.evaluate("() => { location.hash = '#/config/equipo' }"); pg.wait_for_selector("#pf-lista .fila-lista")
    nombres = pg.eval_on_selector_all("#pf-lista .nombre-fila", "els => els.map(e => e.textContent)")
    assert nombres == ["Dueño", "Vende con todo", "Vende sin extras"], nombres
    assert pg.locator('#pf-lista [data-a="eliminar"][disabled]').count() == 3, "los perfiles en uso no se pueden eliminar"
    paso("Equipo → Perfiles: lista los perfiles de la empresa; los que están en uso no se pueden eliminar")
    # nuevo perfil
    pg.click("#pf-nuevo"); pg.wait_for_selector("#pf-matriz")
    grupos = pg.eval_on_selector_all("#pf-matriz legend", "els => els.map(e => e.textContent)")
    assert grupos == ["Pantallas", "Clientes", "Catálogo", "Ventas", "Cobros", "Entregas", "Inventario", "Configuración", "Equipo"], grupos
    total = pg.evaluate("() => LP.permisos.catalogoVisible().length")
    # 37 en el catálogo (el MISMO del servidor); "Ver Hoja de pedidos" solo se ofrece con la sincronización del piloto (sin Google en Routero)
    assert pg.evaluate("() => LP.permisos.CATALOGO.length") == 37
    assert pg.locator('#pf-matriz input[value="ver:pedidos-hoja"]').count() == 0
    assert pg.locator("#pf-matriz input[type=checkbox]").count() == total == 36
    paso("Nuevo perfil: matriz de %d permisos agrupada (%s…)" % (total, ", ".join(grupos[:3])))
    nota = pg.inner_text("#pf-nota-editar")
    assert "subconjunto" in nota and "dueño" in nota, nota
    assert pg.locator("#pf-nota-editar").count() == 1
    paso("S-14: el permiso perfiles:editar lleva una nota (solo se dan permisos que ya se tienen; solo el dueño da más)")
    pg.fill("#pf-nombre", "Vendedor de ruta")
    for p in ["ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"]: pg.check('[data-p="%s"]' % p)
    pg.select_option("#pf-alcance", "propias")
    opciones = pg.eval_on_selector_all("#pf-inicio option", "els => els.map(e => e.value)")
    assert opciones == ["inicio", "pos", "ventas"], "la pantalla inicial solo ofrece pantallas del perfil: %s" % opciones
    pg.select_option("#pf-inicio", "pos")
    pg.click("#pf-guardar"); pg.wait_for_function("() => !document.querySelector('#pf-matriz')")
    g = llamadas(falso, "routero_perfil_guardar")[-1][2]["p_perfil"]
    assert g["nombre"] == "Vendedor de ruta" and g["alcance_ventas"] == "propias" and g["pantalla_inicial"] == "pos" and "id" not in g, g
    assert sorted(g["permisos"]) == sorted(["ver:inicio", "ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"]) or set(g["permisos"]) >= {"ver:pos", "venta:crear", "cobro:registrar"}, g["permisos"]
    pg.wait_for_function("() => document.querySelectorAll('#pf-lista .fila-lista').length === 4")
    paso("Crear perfil: se guarda en el servidor con permisos, alcance y pantalla inicial; aparece en la lista")
    # nombre repetido
    pg.click("#pf-nuevo"); pg.wait_for_selector("#pf-matriz"); pg.fill("#pf-nombre", "vendedor de RUTA"); pg.click("#pf-guardar")
    pg.wait_for_function("() => document.querySelector('#pf-error-m').textContent.length > 0")
    assert "Ya hay un perfil con ese nombre" in pg.inner_text("#pf-error-m")
    pg.locator(".modal .modal-pie button", has_text="Cancelar").click()
    paso("Un nombre repetido se rechaza con un mensaje en español")
    # duplicar
    pg.locator('#pf-lista .fila-lista', has_text="Vende sin extras").locator('[data-a="duplicar"]').click(); pg.wait_for_selector("#pf-matriz")
    assert pg.input_value("#pf-nombre") == "Vende sin extras (copia)"
    assert pg.locator("#pf-matriz input:checked").count() == len(BASICO)
    pg.fill("#pf-nombre", "Copia de básico"); pg.click("#pf-guardar"); pg.wait_for_function("() => document.querySelectorAll('#pf-lista .fila-lista').length === 5")
    paso("Duplicar: abre una copia con los mismos permisos y la guarda como perfil nuevo")
    # renombrar
    pg.locator('#pf-lista .fila-lista', has_text="Copia de básico").locator('[data-a="editar"]').click(); pg.wait_for_selector("#pf-matriz")
    pg.fill("#pf-nombre", "Básico renombrado"); pg.click("#pf-guardar"); pg.wait_for_function("() => document.querySelector('#pf-lista').textContent.includes('Básico renombrado')")
    g = llamadas(falso, "routero_perfil_guardar")[-1][2]["p_perfil"]
    assert g["id"] and g["version"] == 1 and g["nombre"] == "Básico renombrado", g
    paso("Renombrar: edita el perfil existente enviando su id y su versión")
    # eliminar uno sin uso y comprobar que uno en uso no deja
    pg.locator('#pf-lista .fila-lista', has_text="Básico renombrado").locator('[data-a="eliminar"]').click()
    pg.locator(".modal .modal-pie button", has_text="Eliminar").click()
    pg.wait_for_function("() => !document.querySelector('#pf-lista').textContent.includes('Básico renombrado')")
    assert llamadas(falso, "routero_perfil_eliminar")
    paso("Eliminar: un perfil sin personas se elimina; los que están en uso tienen el botón deshabilitado")
    # invitar eligiendo perfil
    pg.wait_for_function("() => document.querySelectorAll('#eq-perfil option').length >= 4")
    opts = pg.eval_on_selector_all("#eq-perfil option", "els => els.map(e => e.textContent)")
    assert "Vendedor de ruta" in opts and "Dueño" in opts, opts
    pg.fill("#eq-correo", "nuevo@x.com"); pg.select_option("#eq-perfil", label="Vendedor de ruta"); pg.click("#eq-invitar"); pg.wait_for_selector("#eq-codigo")
    inv = llamadas(falso, "routero_invitar_perfil")[-1][2]
    assert inv["p_correo"] == "nuevo@x.com" and inv["p_perfil"] == [p for p in falso.perfiles if p["nombre"] == "Vendedor de ruta"][0]["id"], inv
    paso("Invitar: la invitación se crea eligiendo el perfil (routero_invitar_perfil con p_perfil)")
    errores += pg.errores; ctx.close()

    # ---------- 2) botones por permiso ----------
    def venta_local(pg):
        L.producto_real(pg)
        return pg.evaluate("""() => { const D = LP.datos, p = D.productos().filter(p => p.variantes.some(v => !v.sinPrecio && v.precio > 0))[0], v = p.variantes.filter(v => !v.sinPrecio && v.precio > 0)[0];
          const r = D.registrarVenta({ tipo: 'venta', clienteId: 'CL-0000', lineas: [{ productoId: p.id, varianteId: v.id, descripcion: 'x', cajas: 1, precio: v.precio }] }, { metodo: 'Crédito' });
          return r.venta.id; }""")
    resultados = {}
    for correo, quien in [("total@x.com", "con permisos"), ("basico@x.com", "sin permisos")]:
        ctx, pg = L.nuevo(nav, falso)
        L.entrar(pg, url, correo, "clave1234"); pg.wait_for_selector("body.listo")
        vid = venta_local(pg)
        pg.evaluate("v => { location.hash = '#/ventas/' + v }", vid); pg.wait_for_selector("[data-a=recibo]")
        anular = pg.locator("[data-a=anular]").count(); pago = pg.locator("[data-a=pago]").count()
        pg.evaluate("() => { location.hash = '#/pos/nueva' }"); pg.wait_for_selector("#pos-resultados")
        pg.locator("#pos-resultados button.renglon-var:not(:has(.precio-por-definir))").first.locator(".crece").click(); pg.wait_for_selector("#sv-agregar"); sv_ro = pg.locator("#sv-precio[readonly]").count(); pg.click("#sv-agregar"); pg.wait_for_selector("#pos-lineas .lt-fila[data-i]")
        desc = pg.locator("#pos-desc").count(); precio_fijo = pg.locator("#pos-lineas [data-precio-fijo]").count()
        pg.locator("#pos-lineas .lt-abrir").first.click(); pg.wait_for_selector("#le-guardar"); precio_input = pg.locator("#le-precio:not([readonly])").count(); pg.keyboard.press("Escape"); pg.wait_for_selector("#le-guardar", state="detached")   # the price is edited in the line editor
        pg.evaluate("() => { location.hash = '#/clientes' }"); pg.wait_for_selector("#c-tabla")
        nuevo_cli = pg.locator('a[href="#/clientes/nuevo"]').count()
        pg.evaluate("() => { location.hash = '#/clientes/CL-0000' }"); pg.wait_for_timeout(300)
        resultados[quien] = dict(anular=anular, pago=pago, desc=desc, precio_input=precio_input, precio_fijo=precio_fijo, sv_ro=sv_ro, nuevo_cli=nuevo_cli)
        errores += pg.errores; ctx.close()
    a, b = resultados["con permisos"], resultados["sin permisos"]
    assert a["anular"] == 1 and b["anular"] == 0, (a, b)
    paso("Anular: aparece solo con venta:anular")
    assert a["desc"] == 1 and a["precio_input"] == 1 and a["precio_fijo"] == 0 and a["sv_ro"] == 0, a
    assert b["desc"] == 0 and b["precio_input"] == 0 and b["precio_fijo"] == 1 and b["sv_ro"] == 1, b
    paso("Punto de venta: precio editable y descuento solo con venta:cambiar_precio; sin él el precio es el de lista y no hay descuento")
    assert a["nuevo_cli"] == 1 and b["nuevo_cli"] == 0, (a, b)
    paso("Clientes: 'Nuevo cliente' aparece solo con clientes:editar")
    assert a["pago"] == 1 and b["pago"] == 0, (a, b)
    paso("Registrar pago: aparece solo con cobro:registrar")

    # ---------- 3) sin tráfico externo ni errores ----------
    assert not falso.externas, falso.externas[:5]
    assert not errores, "Errores de consola: %s" % errores[:5]
    paso("0 peticiones a otros servidores y 0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== perfiles: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
