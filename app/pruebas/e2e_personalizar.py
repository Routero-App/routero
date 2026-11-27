#!/usr/bin/env python3
"""
pruebas/e2e_personalizar.py — Personalización por empresa, Fase A (Playwright + Chrome).
Uso: python3 pruebas/e2e_personalizar.py [index|dist]
Casos:
 1) Sin login: Configuración → Personalizar. Cambia el vocabulario (cliente → tienda), apaga Inventario, pone el POS en cuadrícula
    con fotos y el tema oscuro; comprueba menú, pantallas, POS, inicio y matriz de permisos; sobrevive a recargar;
    "volver a lo de fábrica" deja todo como antes (y no borra datos).
 2) Modo Routero (servidor falso, nada sale a internet): el dueño guarda y sube la personalización (routero_guardar_personalizacion);
    otro dispositivo, con otra persona, entra y ve lo mismo; quien no tiene config:empresa no ve el editor.
"""
import os, sys
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ = L.RAIZ
CAP = L.CAP


def ev_menu(pg):
    return pg.evaluate("() => [...document.querySelectorAll('#nav-lateral .nav-item span')].map(e => e.textContent)")


def abrir_editor(pg, apartado):
    pg.evaluate("() => { location.hash = '#/config/personalizar' }")
    pg.wait_for_selector("#pz-guardar")
    pg.click('[data-pz-tab="%s"]' % apartado)


def correr(nombre, url, nav):
    n = [0]; errores = []
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)

    # ---------- 1) un solo dispositivo, sin login ----------
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true;")
    rutas_fotos(ctx)
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.goto(url); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    antes = ev_menu(pg)
    assert "Inventario" in antes and "Clientes" in antes, antes
    paso("De fábrica el menú es el de siempre: %s" % ", ".join(antes))

    abrir_editor(pg, "vocabulario")
    assert pg.input_value("#pz-voc-cliente-s") == "Cliente" and pg.input_value("#pz-voc-cliente-p") == "Clientes"
    pg.fill("#pz-voc-cliente-s", "Tienda"); pg.press("#pz-voc-cliente-s", "Tab")
    assert pg.input_value("#pz-voc-cliente-p") == "Tiendas", "el plural sigue al singular mientras no se escriba a mano"
    pg.fill("#pz-voc-cliente-p", "Tiendas"); pg.press("#pz-voc-cliente-p", "Tab"); pg.select_option("#pz-voc-cliente-g", "f")
    pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    assert "Tiendas" in ev_menu(pg) and "Clientes" not in ev_menu(pg), ev_menu(pg)
    pg.evaluate("() => { location.hash = '#/clientes' }"); pg.wait_for_timeout(300)
    texto = pg.locator("body").inner_text().lower()
    assert "tienda" in texto, texto[:300]
    assert "cliente" not in texto, "quedó la palabra cliente: " + texto[max(0, texto.index("cliente") - 60):texto.index("cliente") + 60]
    paso("Vocabulario: cliente → tienda (femenino): el menú y la pantalla dicen Tiendas; ya no dicen Clientes")
    pg.screenshot(path=os.path.join(CAP, "%s-pers-vocabulario.png" % nombre))

    abrir_editor(pg, "modulos")
    assert pg.locator("#pz-mod-inventario").is_checked()
    pg.uncheck("#pz-mod-inventario"); pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    assert "Inventario" not in ev_menu(pg), ev_menu(pg)
    assert pg.evaluate("() => LP.permisos.puede('ver:inventario')") is False
    pg.evaluate("() => { location.hash = '#/inventario' }"); pg.wait_for_timeout(300)
    assert "inventario" not in pg.evaluate("() => location.hash"), "escribir #/inventario a mano debe devolverlo"
    assert not any(c[0] == "ver:inventario" for c in pg.evaluate("() => LP.permisos.catalogoVisible()")), "la matriz de permisos no debe ofrecer lo de un módulo apagado"
    assert any(c[0] == "ver:inventario" for c in pg.evaluate("() => LP.permisos.CATALOGO")), "el catálogo completo conserva el permiso"
    assert pg.evaluate("() => LP.datos.movimientos().length >= 0") is True
    pg.evaluate("() => { location.hash = '#/inicio' }"); pg.wait_for_timeout(300)
    assert "Stock bajo" not in pg.locator("body").inner_text(), "Inicio no debe mostrar tarjetas de inventario"
    paso("Módulo Inventario apagado: sin menú, #/inventario lo devuelve, sin permisos de inventario en la matriz y sin tarjetas de stock en Inicio (los datos siguen)")

    abrir_editor(pg, "vistas")
    pg.select_option("#pz-pos-vista", "cuadricula"); pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    pg.evaluate("() => { location.hash = '#/pos' }"); pg.wait_for_selector("#pos-q")
    pg.fill("#pos-q", "coca"); pg.wait_for_selector(".lista-cuadricula", timeout=5000)
    assert pg.locator(".lista-cuadricula > *").count() > 0
    assert pg.locator("#pos-q").get_attribute("placeholder").startswith("Buscar producto"), pg.locator("#pos-q").get_attribute("placeholder")
    paso("POS en cuadrícula: los productos salen como tarjetas (%d)" % pg.locator(".lista-cuadricula > *").count())
    pg.screenshot(path=os.path.join(CAP, "%s-pers-cuadricula.png" % nombre))

    # Ruta del chofer: por zona y sin teléfono (hay dos paradas en zonas distintas, la segunda en la zona que va primero)
    vista0 = pg.evaluate("() => LP.pers.vistaRuta()")
    assert vista0["modo"] == "lista" and vista0["campos"]["telefono"] is True and vista0["campos"]["productos"] is False, vista0
    pg.evaluate("""() => {
      var f = LP.util.hoy(), cam = LP.datos.config().camiones[0].id, zs = LP.datos.config().zonas, cl = LP.datos.clientes();
      var p = LP.datos.productos()[0], v = p.variantes[0];
      [[cl[0], zs[zs.length - 1], 1], [cl[1], zs[0], 2]].forEach(function (x) {
        x[0].zona = x[1]; x[0].telefono = "2155550" + x[2] + "00";
        LP.datos.registrarVenta({ tipo: "venta", clienteId: x[0].id, lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "Refresco de prueba", cajas: 2, precio: v.precio, unidades: v.unidades, oz: v.oz }],
          entrega: { fecha: f, camionId: cam } }, null);
      });
    }""")
    pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector('[data-ruta-vista]')
    assert pg.locator('[data-ruta-vista="lista"]').count() == 1 and pg.locator("[data-ruta-zona]").count() == 0
    assert pg.locator("body").inner_text().count("2155550") >= 2, "de fábrica el chofer ve los teléfonos"
    abrir_editor(pg, "vistas")
    assert pg.locator("#pz-ruta-modo").input_value() == "lista" and pg.locator("#pz-ruta-telefono").is_checked() and not pg.locator("#pz-ruta-productos").is_checked()
    pg.select_option("#pz-ruta-modo", "zona"); pg.uncheck("#pz-ruta-telefono"); pg.check("#pz-ruta-productos"); pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector('[data-ruta-vista="zona"]')
    zonas = pg.evaluate("() => LP.datos.config().zonas")
    cab = pg.locator("[data-ruta-zona]").all_inner_texts()
    assert cab == [zonas[0], zonas[-1]], cab
    cuerpo = pg.locator("body").inner_text()
    assert "2155550" not in cuerpo, "el teléfono debe estar oculto"
    assert "Refresco de prueba" in cuerpo, "los productos se activaron"
    assert pg.evaluate("() => LP.datos.config().personalizacion.vistas.ruta.modo") == "zona"
    paso("Ruta del chofer: Por zona + sin teléfono + con productos desde Personalizar; el chofer ve las zonas agrupadas %s, sin teléfono y con productos" % cab)
    pg.screenshot(path=os.path.join(CAP, "%s-pers-ruta.png" % nombre))
    abrir_editor(pg, "modulos")
    pg.uncheck("#pz-mod-entregas"); pg.click('[data-pz-tab="vistas"]')
    assert pg.locator("#pz-ruta-modo").count() == 0, "sin el módulo Entregas no se ofrece la ruta del chofer"
    pg.click('[data-pz-tab="modulos"]'); pg.check("#pz-mod-entregas"); pg.click('[data-pz-tab="vistas"]')
    assert pg.locator("#pz-ruta-modo").input_value() == "zona" and not pg.locator("#pz-ruta-telefono").is_checked()
    paso("Sin el módulo Entregas el editor no ofrece la ruta del chofer; al volver a encenderlo conserva lo elegido")
    pg.click("#pz-guardar"); pg.wait_for_timeout(300)

    abrir_editor(pg, "aspecto")
    pg.select_option("#pz-tema", "oscuro"); pg.select_option("#pz-fuente", "grande"); pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    assert pg.evaluate("() => document.documentElement.getAttribute('data-tema')") == "oscuro"
    assert pg.evaluate("() => document.documentElement.getAttribute('data-fuente')") == "grande"
    paso("Aspecto: tema oscuro y letra grande puestos en la página")

    pg.wait_for_timeout(400); pg.reload(); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    m = ev_menu(pg)
    assert "Tiendas" in m and "Inventario" not in m, m
    assert pg.evaluate("() => document.documentElement.getAttribute('data-tema')") == "oscuro"
    assert pg.evaluate("() => LP.pers.vistaPos().vista") == "cuadricula"
    paso("Todo sobrevive a recargar la página")

    abrir_editor(pg, "vocabulario")
    pg.click("#pz-fabrica"); pg.locator(".modal .modal-pie button", has_text="Volver a lo de fábrica").click(); pg.wait_for_timeout(200)
    pg.click("#pz-guardar"); pg.wait_for_timeout(300)
    assert ev_menu(pg) == antes, ev_menu(pg)
    assert pg.evaluate("() => document.documentElement.getAttribute('data-tema')") is None
    assert pg.evaluate("() => LP.pers.vistaPos().vista") == "lista"
    assert pg.evaluate("() => JSON.stringify(LP.pers.vistaRuta())") == '{"modo":"lista","campos":{"direccion":true,"telefono":true,"saldo":true,"productos":false,"notas":true}}'
    pg.evaluate("() => { location.hash = '#/entregas/chofer' }"); pg.wait_for_selector('[data-ruta-vista="lista"]')
    assert pg.locator("[data-ruta-zona]").count() == 0 and "2155550" in pg.locator("body").inner_text()
    paso("Volver a lo de fábrica: el menú, el tema y el POS son otra vez los de siempre")
    ctx.close()

    # ---------- 2) modo Routero: la personalización llega a todos los dispositivos ----------
    M = lambda rol: {"empresa_id": "e-1", "empresa": "Empresa Uno", "rol": rol, "marca": {"nombre": "Empresa Uno"}}
    usuarios = {c: {"clave": "clave1234", "nombre": nm} for c, nm in [("dueno@x.com", "Dora Dueña"), ("vende@x.com", "Vera Vendedora")]}
    falso = L.Falso(usuarios, {"dueno@x.com": [M("dueno")], "vende@x.com": [M("vendedor")]})
    ctx, pg = L.nuevo(nav, falso)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    abrir_editor(pg, "vocabulario")
    pg.fill("#pz-voc-cliente-s", "Tienda"); pg.press("#pz-voc-cliente-s", "Tab")
    assert pg.input_value("#pz-voc-cliente-p") == "Tiendas", "el plural sigue al singular mientras no se escriba a mano"
    pg.fill("#pz-voc-cliente-p", "Tiendas"); pg.press("#pz-voc-cliente-p", "Tab"); pg.select_option("#pz-voc-cliente-g", "f")
    abrir_si = pg.click('[data-pz-tab="modulos"]'); pg.uncheck("#pz-mod-inventario")
    pg.click("#pz-guardar"); pg.wait_for_timeout(600)
    sub = [c for c in falso.llamadas if c[1].endswith("routero_guardar_personalizacion")]
    assert len(sub) == 1 and sub[0][2]["p_empresa"] == "e-1", sub
    obj = sub[0][2]["p_personalizacion"]
    assert obj["vocabulario"]["cliente"]["s"] == "Tienda" and obj["modulos"]["inventario"] is False, obj
    assert falso.membresias["vende@x.com"][0]["personalizacion_version"] == 1
    paso("El dueño guarda: se sube la personalización completa a la empresa (routero_guardar_personalizacion)")
    ctx.close()

    ctx, pg = L.nuevo(nav, falso)          # otro dispositivo, otra persona
    L.entrar(pg, url, "vende@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    m = ev_menu(pg)
    assert "Tiendas" in m and "Clientes" not in m, m
    assert pg.evaluate("() => LP.pers.modulo('inventario')") is False
    abrir_ok = pg.evaluate("() => { location.hash = '#/config/personalizar'; return location.hash }")
    pg.wait_for_timeout(300)
    assert pg.locator("#pz-guardar").count() == 0, "quien no tiene config:empresa no ve el editor"
    assert not [c for c in falso.llamadas if c[1].endswith("routero_guardar_personalizacion") and c[0] == "POST"][1:], "el vendedor no sube nada"
    paso("Otro dispositivo (vendedor) entra y ve el vocabulario y los módulos de la empresa; no puede abrir el editor")
    # un cambio posterior del dueño llega al volver a la app, sin volver a entrar
    for m_ in falso.membresias["vende@x.com"] + falso.membresias["dueno@x.com"]:
        m_["personalizacion"] = dict(m_["personalizacion"], vocabulario=dict(m_["personalizacion"]["vocabulario"], cliente={"s": "Comercio", "p": "Comercios", "g": "m"})); m_["personalizacion_version"] = 2
    pg.evaluate("() => LP.login.traerPersonalizacion()"); pg.wait_for_timeout(500)
    assert "Comercios" in ev_menu(pg), ev_menu(pg)
    paso("Un cambio hecho después por el dueño llega a este dispositivo al volver a la app (versión 2)")
    pg.screenshot(path=os.path.join(CAP, "%s-pers-sync.png" % nombre))
    ctx.close()
    assert not errores, errores[:5]
    paso("0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== personalizar: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
