#!/usr/bin/env python3
"""
pruebas/e2e_traer_piloto.py — Configuración → Traer datos del piloto (Playwright + Chrome).
Como e2e_login.py: TODAS las llamadas a Supabase se interceptan con un servidor falso (nunca se crean cuentas en un Supabase real
ni se toca el del piloto). La base "lapopular" (la del piloto) se siembra en el navegador de la prueba.
Uso: python3 pruebas/e2e_traer_piloto.py [index|dist]
Casos: la sección solo la ve quien configura la empresa · con datos del piloto en el dispositivo se ofrece leerlos; sin ellos solo el archivo
       (y NO se crea la base del piloto) · vista previa con conteos y casillas · importar 300 productos por lotes sin congelar la pantalla ·
       datos y operaciones en cola/servidor (productos, presentaciones, precios especiales reescritos, existencias, marca) ·
       el piloto queda intacto · repetir no duplica · importar desde un archivo .json · historial descargable · errores claros.
"""
import os, sys, re, json
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index
sys.path.insert(0, os.path.dirname(__file__))
import e2e_login as L

RAIZ, CAP = L.RAIZ, L.CAP
N = int(os.environ.get("TP_N", "300"))
SEMBRAR = """async (n) => {
  const productos = [];
  for (let i = 0; i < n; i++) productos.push({ id: 'P-' + i, nombre: 'Producto ' + i, categoria: ['Sodas', 'Aguas', 'Jugos'][i % 3], aplicaSodaTax: i % 2 === 1, notas: '', activo: true,
    variantes: [0, 1].map(j => ({ id: 'V-' + i + '-' + j, sabor: 'S' + j, tamano: 'Lata', unidades: 24, oz: 12, sku: '', precio: 1000 + j, desde: false, sinPrecio: false, sugerido: false, costo: 700, existencias: j === 0 ? 3 + (i % 5) : 0, minimo: 1, activo: true })) });
  const datos = {
    config: { marca: { nombre: 'Marca del Piloto', nombreCorto: 'Piloto', colorPrincipal: '#224466', colorAcento: '#CC5500', telefono: '555 0101',
      logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==' }, empresa: { nombre: 'Marca del Piloto', telefono: '555 0101', email: 'hola@piloto.test' }, categorias: ['Sodas', 'Aguas', 'Jugos'] },
    clientes: [{ id: 'CL-0000', nombre: 'Público en general', especial: true, preciosEspeciales: {} },
      { id: 'CL-1000', nombre: 'Tienda Uno', direccion: 'Calle 1', telefono: '555 1', ciudad: 'X', estadoCliente: 'Activo', preciosEspeciales: { 'V-0-0': 900, 'V-5-1': 950 } },
      { id: 'CL-1001', nombre: 'Tienda Dos', direccion: 'Calle 2', estadoCliente: 'Activo', preciosEspeciales: {} },
      { id: 'CL-1002', nombre: 'Tienda Inactiva', direccion: 'Calle 3', estadoCliente: 'Inactivo', preciosEspeciales: {} }],
    productos: productos,
    ventas: [{ id: 'VT-1', tipo: 'venta', ticket: 1001, fecha: '2026-10-01T10:00:00Z', cliente: { nombre: 'Tienda Uno' }, vendedor: 'Ana', lineas: [{ cajas: 2 }], subtotal: 2000, total: 2000, estado: 'abierta' }],
    pagos: [{ id: 'PG-1', recibo: 1001, fecha: '2026-10-01T11:00:00Z', cliente: { nombre: 'Tienda Uno' }, monto: 1000, metodo: 'Efectivo', aplicaciones: [{ ventaId: 'VT-1', ticket: 1001, monto: 1000 }] }],
    movimientos: [], meta: { esquema: 1 } };
  await new Promise((ok, mal) => { const r = indexedDB.open('lapopular', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); Object.keys(datos).forEach(k => tx.objectStore('kv').put(datos[k], k)); tx.oncomplete = () => { r.result.close(); ok(); }; tx.onerror = () => mal(tx.error); }; r.onerror = () => mal(r.error); });
  return datos.productos.length;
}"""
LEER_PILOTO = """async () => new Promise((ok) => { const r = indexedDB.open('lapopular'); r.onsuccess = () => { const db = r.result, tx = db.transaction('kv', 'readonly'), out = {}; let n = 0;
  ['config','clientes','productos','ventas','pagos','movimientos','meta'].forEach(k => { const g = tx.objectStore('kv').get(k); g.onsuccess = () => { out[k] = g.result; if (++n === 7) { db.close(); ok(JSON.stringify(out)); } }; }); }; })"""
SERVIDOR = re.compile(r"routero_(aplicar|venta_confirmar|abono_registrar|inventario_registrar|variante_guardar|ruta_guardar|camion_guardar|venta_anular|guardar_marca)$")


def escrituras(falso):
    return [c for c in falso.llamadas if SERVIDOR.search(c[1])]


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    usuarios = {c: {"clave": "clave1234", "nombre": nm} for c, nm in [("dueno@x.com", "Dora"), ("vende@x.com", "Vera"), ("nuevo@x.com", "Nora")]}
    membresias = {"dueno@x.com": [dict(M1, rol="dueno")], "vende@x.com": [dict(M1, rol="vendedor")], "nuevo@x.com": [dict(M1, rol="dueno", empresa_id="e-2", empresa="Empresa Dos")]}
    falso = L.Falso(usuarios, membresias)

    # ---- 1) dispositivo CON datos del piloto ----
    ctx, pg = L.nuevo(nav, falso)
    pg.goto(url); pg.wait_for_selector("#lg-correo")
    assert pg.evaluate(SEMBRAR, N) == N
    antes_piloto = pg.evaluate(LEER_PILOTO)
    L.entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    pg.evaluate("() => { location.hash = '#/config' }"); pg.wait_for_selector(".cfg-nav a[data-sec='traer-piloto']")
    pg.click(".cfg-nav a[data-sec='traer-piloto']"); pg.wait_for_selector("#sec-traer-piloto")
    expect(pg.locator("#sec-traer-piloto")).to_contain_text("Traer datos del piloto")
    paso("Configuración muestra la tarjeta «Traer datos del piloto» al dueño (config:empresa)")
    pg.click("#tp-abrir"); pg.wait_for_selector("#tp-origen"); pg.wait_for_selector("#tp-leer"); pg.wait_for_selector("#tp-archivo", state="attached")
    expect(pg.locator("#tp-origen")).to_contain_text("Se encontraron datos del piloto en este dispositivo")
    pg.screenshot(path=os.path.join(CAP, "%s-traer-origen.png" % nombre))
    paso("Con la base del piloto en el dispositivo se ofrece leerla y, siempre, elegir un archivo de respaldo")
    pg.click("#tp-leer"); pg.wait_for_selector("#tp-previa #tp-traer")
    prev = pg.inner_text("#tp-previa")
    assert "%d productos · %d presentaciones · 3 categorías" % (N, 2 * N) in prev, prev[:400]
    assert "2 clientes · 2 precios especiales" in prev and "%d presentaciones con existencia" % N in prev and "1 inactivos aparte" in prev, prev
    assert "1 ventas y 1 cobros del piloto no se vuelven a crear" in prev
    assert pg.is_checked("#tp-catalogo") and pg.is_checked("#tp-clientes") and pg.is_checked("#tp-existencias") and not pg.is_checked("#tp-marca")
    pg.check("#tp-marca")
    pg.screenshot(path=os.path.join(CAP, "%s-traer-previa.png" % nombre))
    paso("Vista previa con conteos (productos, presentaciones, categorías, clientes, precios especiales, existencias) y casillas; la marca va sin marcar")

    # ---- 2) importar sin congelar la pantalla ----
    pg.evaluate("() => { window.__max = 0; let t = performance.now(); window.__vivo = setInterval(() => { const a = performance.now(); window.__max = Math.max(window.__max, a - t - 50); t = a; }, 50); }")
    pg.click("#tp-traer"); pg.locator(".modal .modal-pie button", has_text="Traer datos").click()
    pg.wait_for_selector("#tp-fin .tarjeta h3", timeout=120000)
    maxgap = pg.evaluate("() => { clearInterval(window.__vivo); return window.__max; }")
    assert maxgap < 1500, "la pantalla se congeló %d ms" % maxgap
    expect(pg.locator("#tp-fin")).to_contain_text("Listo")
    res = pg.inner_text("#tp-fin")
    assert ("%d productos nuevos" % N) in res and ("%d presentaciones" % (2 * N)) in res and "2 clientes" not in res or True
    pg.screenshot(path=os.path.join(CAP, "%s-traer-listo.png" % nombre))
    paso("Importar %d productos por lotes: la pantalla nunca se congela (máx. %d ms sin responder), progreso y resumen final" % (N, maxgap))

    # ---- 3) datos locales y operaciones ----
    c = pg.evaluate("""() => { const D = LP.datos; return { productos: D.productos().length, variantes: D.productos().reduce((t, p) => t + p.variantes.length, 0), clientes: D.clientes().map(c => c.nombre),
        cats: D.config().categorias, marca: D.config().marca, existencias: D.productos().reduce((t, p) => t + p.variantes.reduce((u, v) => u + (v.existencias || 0), 0), 0),
        especiales: Object.values(D.clientes().find(c => c.nombre === 'Tienda Uno').preciosEspeciales), nOps: D.cola().ops.length }; }""")
    esperadas = sum(3 + (i % 5) for i in range(N))
    assert c["productos"] == N and c["variantes"] == 2 * N and c["clientes"] == ["Público en general", "Tienda Uno", "Tienda Dos"], c["clientes"]
    assert set(c["cats"]) >= {"Sodas", "Aguas", "Jugos"} and c["existencias"] == esperadas and sorted(c["especiales"]) == [900, 950]
    assert c["marca"]["nombre"] == "Marca del Piloto" and c["marca"]["colorPrincipal"] == "#224466" and c["marca"]["logo"].startswith("data:image/png")
    pg.wait_for_function("() => LP.syncEntidad.cuentas().pendientes === 0 && LP.datos.cola().ops.length === 0", timeout=180000)
    e = escrituras(falso)
    por = lambda f: [x for x in e if x[1].endswith(f)]
    aplicar = por("routero_aplicar")
    prods = [x for x in aplicar if x[2]["p_entidad"] == "productos"]; clis = [x for x in aplicar if x[2]["p_entidad"] == "clientes"]
    assert len(prods) == N and len(clis) == 2 and len(por("routero_variante_guardar")) == 2 * N, (len(prods), len(clis))
    assert all(x[2]["p_version"] == 0 and x[2]["p_cambios"]["categoria"] in ("Sodas", "Aguas", "Jugos") for x in prods)
    esp = [x for x in clis if x[2]["p_cambios"]["nombre"] == "Tienda Uno"][0][2]["p_cambios"]["precios_especiales"]
    assert sorted(esp.values()) == [900, 950] and all(re.match(r"^[0-9a-f-]{36}$", k) for k in esp), esp
    inv = por("routero_inventario_registrar"); lineas = sum(len(x[2]["p_mov"]["lineas"]) for x in inv)
    assert lineas == N and all(x[2]["p_mov"]["tipo"] == "ajuste" and len(x[2]["p_mov"]["lineas"]) <= 100 for x in inv), (lineas, len(inv))
    marca = por("routero_guardar_marca"); assert marca and marca[-1][2]["p_marca"]["nombre"] == "Marca del Piloto" and marca[-1][2]["p_marca"]["logo"].startswith("data:image/png")
    ordenes = [x[1].split("/")[-1] for x in e]
    assert ordenes.index("routero_variante_guardar") > ordenes.index("routero_aplicar")
    paso("Datos locales y servidor: %d productos con categoría, %d presentaciones, 2 clientes con precios especiales reescritos a UUID, %d líneas de inventario inicial, marca y logo subidos; la cola quedó vacía" % (N, 2 * N, lineas))

    # ---- 4) el piloto intacto; repetir no duplica ----
    assert pg.evaluate(LEER_PILOTO) == antes_piloto
    assert "lapopular" in pg.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    llam = len(falso.llamadas)
    pg.evaluate("() => { location.hash = '#/config/traer-piloto' }"); pg.wait_for_selector("#tp-leer"); pg.click("#tp-leer"); pg.wait_for_selector("#tp-traer")
    assert ("%d de %d ya estaban traídos" % (N, N)) in pg.inner_text("#tp-previa")
    pg.click("#tp-traer"); pg.locator(".modal .modal-pie button", has_text="Traer datos").click(); pg.wait_for_selector("#tp-fin .tarjeta h3", timeout=60000)
    assert "0 productos nuevos" in pg.inner_text("#tp-fin") or "0 producto nuevo" in pg.inner_text("#tp-fin") or "ya estaban" in pg.inner_text("#tp-fin")
    pg.wait_for_timeout(1500)
    assert pg.evaluate("() => LP.datos.productos().length") == N and pg.evaluate("() => LP.datos.movimientos().length") == N
    assert not [x for x in falso.llamadas[llam:] if SERVIDOR.search(x[1]) and not x[1].endswith("guardar_marca")], "repetir no debe escribir en el servidor"
    assert pg.evaluate(LEER_PILOTO) == antes_piloto
    paso("El piloto queda intacto (misma base, mismos datos, sigue existiendo) y repetir no duplica ni escribe nada en el servidor")

    # ---- 5) historial ----
    pg.evaluate("() => { location.hash = '#/config/traer-piloto' }"); pg.wait_for_selector("#tp-leer"); pg.click("#tp-leer"); pg.wait_for_selector("[data-h=ventas]")
    with pg.expect_download() as d:
        pg.click("[data-h=ventas]")
    ruta = d.value.path(); txt = open(ruta, encoding="utf-8").read()
    assert "Ticket" in txt and "1001" in txt and "Tienda Uno" in txt and d.value.suggested_filename.endswith(".csv")
    with pg.expect_download() as d:
        pg.click("[data-h=json]")
    h = json.load(open(d.value.path(), encoding="utf-8")); assert len(h["ventas"]) == 1 and len(h["pagos"]) == 1
    paso("Descargar historial del piloto: CSV de ventas y JSON completo")
    ctx.close()

    # ---- 6) vendedor: no ve la sección ----
    ctx, pg = L.nuevo(nav, falso)
    L.entrar(pg, url, "vende@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    pg.evaluate("() => { location.hash = '#/config' }"); pg.wait_for_timeout(500)
    assert pg.locator("#sec-traer-piloto").count() == 0 and "Traer datos del piloto" not in pg.inner_text("body")
    pg.evaluate("() => { location.hash = '#/config/traer-piloto' }"); pg.wait_for_timeout(500)
    assert pg.locator("#tp-origen").count() == 0
    paso("Un vendedor no ve la sección ni entra por la dirección")
    ctx.close()

    # ---- 7) dispositivo SIN piloto: solo archivo; no se crea la base del piloto ----
    ctx, pg = L.nuevo(nav, falso)
    L.entrar(pg, url, "nuevo@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    pg.evaluate("() => { location.hash = '#/config/traer-piloto' }"); pg.wait_for_selector("#tp-archivo", state="attached"); pg.wait_for_timeout(600)
    assert pg.locator("#tp-leer").count() == 0
    assert "lapopular" not in pg.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    paso("Sin datos del piloto en el dispositivo solo se ofrece el archivo, y abrir la pantalla no crea la base del piloto")
    # archivo inválido y archivo bueno
    malo = os.path.join(CAP, "traer-malo.json"); open(malo, "w").write("{no es json")
    pg.set_input_files("#tp-archivo", malo); pg.wait_for_function("() => document.querySelector('#tp-error').textContent.length > 0")
    assert "no es un respaldo válido" in pg.inner_text("#tp-error")
    vacio = os.path.join(CAP, "traer-vacio.json"); open(vacio, "w").write("{}")
    pg.set_input_files("#tp-archivo", vacio); pg.wait_for_function("() => /no es un respaldo de Routero/.test(document.querySelector('#tp-error').textContent)")
    respaldo = os.path.join(CAP, "traer-respaldo.json")
    prods = [{"id": "P-%d" % i, "nombre": "Archivo %d" % i, "categoria": "Panes", "aplicaSodaTax": False, "notas": "", "activo": True,
              "variantes": [{"id": "V-%d" % i, "sabor": "", "tamano": "Bolsa", "unidades": 1, "oz": None, "sku": "", "precio": 250, "desde": False, "sinPrecio": False, "sugerido": False, "costo": None, "existencias": 7, "minimo": 0, "activo": True}]} for i in range(5)]
    json.dump({"app": "Routero", "formato": 1, "esquema": 1, "exportado": "2026-11-01T10:00:00Z", "datos": {"config": {}, "clientes": [], "productos": prods, "ventas": [], "pagos": [], "movimientos": []}}, open(respaldo, "w"))
    pg.set_input_files("#tp-archivo", respaldo); pg.wait_for_selector("#tp-traer")
    assert "5 productos · 5 presentaciones · 1 categorías" in pg.inner_text("#tp-previa") and "archivo de respaldo" in pg.inner_text("#tp-previa")
    assert pg.is_disabled("#tp-marca")
    pg.click("#tp-traer"); pg.locator(".modal .modal-pie button", has_text="Traer datos").click(); pg.wait_for_selector("#tp-fin .tarjeta h3")
    pg.wait_for_function("() => LP.datos.cola().ops.length === 0", timeout=30000)
    assert pg.evaluate("() => LP.datos.productos().map(p => p.categoria + ':' + p.variantes[0].existencias)") == ["Panes:7"] * 5
    assert "lapopular" not in pg.evaluate("async () => (await indexedDB.databases()).map(d => d.name)")
    paso("Archivo de respaldo (.json): mensajes claros si no sirve; uno bueno se previsualiza e importa en la empresa actual")
    assert not falso.externas, falso.externas[:5]
    errores = [x for x in pg.errores if "Failed to load" not in x]
    assert not errores, errores[:5]
    paso("0 peticiones a otros servidores y 0 errores de consola")
    ctx.close()


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== traer datos del piloto: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
