#!/usr/bin/env python3
"""
pruebas/e2e_importar_csv.py — Importar clientes y productos desde CSV (Playwright + Chrome).
Uso: python3 pruebas/e2e_importar_csv.py [index|dist]
Casos: plantilla descargable (inglés y español, filas inventadas) · archivo de 5,000 filas (BOM, ';', CRLF, comillas con comas) generado en una
       carpeta temporal · mapeo adivinado (columnas en español e inglés, una ignorada) · vista previa con errores por fila, duplicados y filtro ·
       informe de errores descargable · barra de progreso y pantalla que no se congela · importar y comprobar conteos · deshacer (también tras recargar) ·
       productos: 5,000 filas, segunda pasada = todo duplicado, modo «actualizar», deshacer restaura precios · 0 errores de consola.
"""
import os, sys, re, csv, io, tempfile
from playwright.sync_api import sync_playwright, expect

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
N = int(os.environ.get("IMP_N", "5000"))
ERRORES = 10        # filas con correo inválido
REPETIDAS = 5       # filas repetidas dentro del archivo


def f(x):
    return format(x, ",")


def escribir_clientes(ruta):
    """CSV de Excel en español: BOM, ';', CRLF, comillas con comas y saltos de línea dentro de una celda, columnas en español y una de más."""
    filas = ["Nombre;Dirección;Teléfono;Correo electrónico;Código postal;Columna interna;Notas"]
    for i in range(N):
        correo = ("sin-arroba-%d" % i) if i < ERRORES else "tienda%d@ejemplo.test" % i
        filas.append('"Tienda %d, S.A.";"%d Calle Falsa, Piso %d";201-555-%04d;%s;%05d;x;"línea 1\nlínea 2"' % (i, i, i % 9, 1000 + i % 9000, correo, 7000 + i % 99))
    for i in range(REPETIDAS):
        filas.append('"Tienda %d, S.A.";"%d Calle Falsa, Piso %d";;;;;' % (100 + i, 100 + i, (100 + i) % 9))
    with open(ruta, "w", encoding="utf-8", newline="") as f:
        f.write("﻿" + "\r\n".join(filas) + "\r\n")


def escribir_productos(ruta, precio_b="6.00"):
    filas = ["Category,Product,Size,Flavor,Units per case,Price,SKU"]
    for i in range(N):
        filas.append("Cat %d,Producto E2E %d,Caja,A,12,%d.25,E2E-%d-A" % (i % 10, i, 5 + i % 50, i))
        filas.append("Cat %d,Producto E2E %d,Caja,B,12,%s,E2E-%d-B" % (i % 10, i, precio_b, i))
    with open(ruta, "w", encoding="utf-8", newline="") as f:
        f.write("\n".join(filas) + "\n")


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    errores = []
    tmp = tempfile.mkdtemp(prefix="routero-imp-")
    f_cli, f_pro = os.path.join(tmp, "clientes.csv"), os.path.join(tmp, "productos.csv")
    escribir_clientes(f_cli); escribir_productos(f_pro)

    ctx = nav.new_context(viewport={"width": 1194, "height": 834}, accept_downloads=True)
    ctx.add_init_script("window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;")
    pg = ctx.new_page()
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.goto(url); pg.wait_for_selector("body.listo")

    def ir(ruta):
        pg.evaluate("r => { location.hash = '#/' + r }", ruta); pg.wait_for_selector("#im-plantilla")

    def descargar(selector):
        with pg.expect_download() as d:
            pg.click(selector)
        ruta = os.path.join(tmp, d.value.suggested_filename); d.value.save_as(ruta)
        with open(ruta, encoding="utf-8-sig", newline="") as f:
            return d.value.suggested_filename, list(csv.reader(f))

    def vigilar():
        """Mide la pantalla: el hueco más largo entre dos ticks de 50 ms y los textos de progreso que se llegaron a ver."""
        pg.evaluate("""() => { window.__max = 0; window.__textos = []; let t = performance.now();
          window.__vivo = setInterval(() => { const a = performance.now(); window.__max = Math.max(window.__max, a - t - 50); t = a; }, 50);
          window.__obs = new MutationObserver(() => { const x = document.querySelector('#im-prog-txt'), b = document.querySelector('#im-barra');
            if (x && x.textContent && window.__textos[window.__textos.length - 1] !== x.textContent) window.__textos.push(x.textContent + ' @' + (b ? b.value : '')); });
          window.__obs.observe(document.body, { childList: true, subtree: true, characterData: true }); }""")

    def soltar():
        return pg.evaluate("() => { clearInterval(window.__vivo); window.__obs.disconnect(); return { max: window.__max, textos: window.__textos }; }")

    def confirmar():
        pg.locator(".modal .modal-pie .btn-primario, .modal .modal-pie .btn-peligro").last.click()

    antes_cli = pg.evaluate("() => LP.datos.clientes().length")
    antes_pro = pg.evaluate("() => LP.datos.productos().length")

    # ---------- 1) plantillas ----------
    ir("config/importar-clientes")
    nom, filas = descargar("#im-plantilla")
    assert nom == "routero-clientes-template.csv", nom
    assert filas[0][:3] == ["Name", "Address", "Phone"], filas[0]
    assert len(filas) == 4 and any("Cookies & Co" in c for c in filas[1]) and any(re.fullmatch(r"\(?\d{3}\)?[ -]?555-01\d\d", c) for f in filas[1:] for c in f), filas
    assert not re.search(r"popular", repr(filas), re.I)
    paso("Plantilla de clientes (inglés): encabezados del idioma, 3 filas inventadas con teléfonos 555-01xx, sin datos reales")
    ir("config/importar-productos")
    nom, filas = descargar("#im-plantilla")
    assert filas[0][:4] == ["Category", "Product", "Size", "Flavor"] and "SKU" in filas[0] and len(filas) == 4, filas
    pg.evaluate("() => LP.i18n.cambiar('es')"); ir("config/importar-clientes")
    _, filas = descargar("#im-plantilla")
    assert filas[0][:3] == ["Nombre", "Dirección", "Teléfono"], filas[0]
    pg.evaluate("() => LP.i18n.cambiar('en')"); ir("config/importar-clientes")
    paso("Plantilla de productos y plantilla en español (los encabezados siguen el idioma)")

    # ---------- 2) clientes: archivo grande ----------
    vigilar()
    pg.set_input_files("#im-archivo", f_cli)
    pg.wait_for_selector("#im-importar", timeout=60000)
    v = soltar()
    assert len(v["textos"]) >= 5 and any("rows" in t for t in v["textos"]), v["textos"][:5]
    assert v["max"] < 1500, "la pantalla se congeló %d ms" % v["max"]
    paso("5,000 filas revisadas por lotes: %d avisos de progreso, el hilo principal nunca se bloqueó más de %d ms" % (len(v["textos"]), v["max"]))
    mapa = pg.evaluate("() => Array.from(document.querySelectorAll('#im-mapa select')).map(s => s.dataset.k + '=' + s.value)")
    assert "nombre=0" in mapa and "direccion=1" in mapa and "telefono=2" in mapa and "email=3" in mapa and "cp=4" in mapa and "notas=6" in mapa, mapa
    expect(pg.locator("#im-ignoradas")).to_contain_text("Columna interna")
    paso("Columnas en español adivinadas (acentos y mayúsculas); la columna sobrante queda ignorada y se avisa")
    conteos = pg.inner_text("#im-conteos")
    assert "Skipped duplicates: " + f(REPETIDAS) in conteos and "Rows with errors: " + f(ERRORES) in conteos, conteos
    assert "%s new" % f(N - ERRORES) in conteos, conteos
    pg.screenshot(path=os.path.join(CAP, "%s-importar-previa.png" % nombre))
    paso("Vista previa: %d nuevos, %d duplicados omitidos (repetidos en el archivo), %d filas con errores" % (N - ERRORES, REPETIDAS, ERRORES))
    pg.select_option("#im-filtro", "errores")
    assert pg.locator("#im-tabla tbody tr").count() == ERRORES
    assert "email" in pg.inner_text("#im-tabla tbody tr:first-child").lower()
    assert pg.locator("#im-tabla tbody tr:first-child td:first-child").inner_text() == "2"
    pg.select_option("#im-filtro", "duplicados")
    assert pg.locator("#im-tabla tbody tr").count() == REPETIDAS and "Repeated in the file" in pg.inner_text("#im-tabla")
    pg.select_option("#im-filtro", "todos")
    paso("Filtro por errores / duplicados; cada error dice la fila del archivo y el motivo")
    nom, filas = descargar("#im-informe")
    assert nom == "routero-clientes-import-errors.csv" and len(filas) == ERRORES + 1 and filas[0][:2] == ["Row", "Error"], filas[:2]
    assert filas[1][0] == "2" and "email" in filas[1][1].lower() and filas[1][2].startswith("Tienda 0"), filas[1]
    paso("Informe de errores descargable: fila, motivo y las celdas originales")

    # ---------- 3) importar ----------
    vigilar()
    pg.click("#im-importar"); confirmar()
    pg.wait_for_selector("#im-resultado", timeout=120000)
    v = soltar()
    assert len(v["textos"]) >= 5 and v["max"] < 1500, v
    res = pg.inner_text("#im-resultado")
    assert "Created: " + f((N - ERRORES)) in res and "Skipped duplicates: " + f(REPETIDAS) in res and "Rows with errors: " + f(ERRORES) in res, res
    total = pg.evaluate("() => LP.datos.clientes().length")
    assert total == antes_cli + N - ERRORES, (total, antes_cli)
    c = pg.evaluate("() => LP.datos.clientes().filter(c => c.nombre === 'Tienda 777, S.A.')[0]")
    assert c["telefono"] == "201-555-1777" and c["notas"] == "línea 1\nlínea 2" and c["direccion"] == "777 Calle Falsa, Piso 3", c
    pg.screenshot(path=os.path.join(CAP, "%s-importar-resultado.png" % nombre))
    paso("Importados %d clientes por lotes con barra de progreso (%d avisos); los datos con comas y saltos de línea llegan intactos" % (N - ERRORES, len(v["textos"])))

    # ---------- 4) repetir = todo duplicado; deshacer tras recargar ----------
    pg.reload(); pg.wait_for_selector("body.listo"); ir("config/importar-clientes")
    expect(pg.locator("#im-ultima-txt")).to_contain_text("Created: " + f((N - ERRORES)))
    pg.set_input_files("#im-archivo", f_cli); pg.wait_for_selector("#im-importar")
    conteos = pg.inner_text("#im-conteos")
    assert "0 new" in conteos and "Skipped duplicates: " + f((N - ERRORES + REPETIDAS)) in conteos, conteos
    assert pg.is_disabled("#im-importar")
    paso("Tras recargar: el archivo otra vez = todo duplicado (nada que importar) y se ofrece deshacer la última importación")
    vigilar()
    pg.click("#im-deshacer"); confirmar()
    pg.wait_for_selector("#im-resultado", timeout=120000)
    v = soltar()
    assert "Removed: " + f((N - ERRORES)) in pg.inner_text("#im-resultado"), pg.inner_text("#im-resultado")
    assert v["max"] < 1500, v["max"]
    assert pg.evaluate("() => LP.datos.clientes().length") == antes_cli
    assert pg.locator("#im-ultima").is_hidden()
    paso("Deshacer: se quitaron los %d clientes creados (la pantalla no se congeló) y desaparece la foto" % (N - ERRORES))

    # ---------- 5) productos ----------
    ir("config/importar-productos")
    pg.set_input_files("#im-archivo", f_pro); pg.wait_for_selector("#im-importar", timeout=60000)
    assert "%s new" % format(2 * N, ",") in pg.inner_text("#im-conteos")
    pg.click("#im-importar"); confirmar(); pg.wait_for_selector("#im-resultado", timeout=120000)
    assert "Created: " + f((2 * N)) in pg.inner_text("#im-resultado")
    assert pg.evaluate("() => LP.datos.productos().length") == antes_pro + N
    assert pg.evaluate("() => LP.datos.productos().filter(p => /^Producto E2E/.test(p.nombre) && p.variantes.length === 2).length") == N
    paso("Productos: %d filas = %d productos con 2 presentaciones cada uno" % (2 * N, N))
    ir("config/importar-productos")
    pg.set_input_files("#im-archivo", f_pro); pg.wait_for_selector("#im-importar")
    assert "0 new" in pg.inner_text("#im-conteos") and "Skipped duplicates: %s" % format(2 * N, ",") in pg.inner_text("#im-conteos")
    escribir_productos(f_pro, precio_b="7.00")
    pg.set_input_files("#im-archivo", f_pro); pg.wait_for_selector("#im-importar")
    pg.select_option("#im-modo", "actualizar")
    assert "%s to update" % format(2 * N, ",") in pg.inner_text("#im-conteos"), pg.inner_text("#im-conteos")
    pg.click("#im-importar"); confirmar(); pg.wait_for_selector("#im-resultado", timeout=120000)
    res = pg.inner_text("#im-resultado")
    assert "Updated: " + f(N) in res and "Unchanged: " + f(N) in res, res
    assert pg.evaluate("() => LP.datos.productos().filter(p => /^Producto E2E/.test(p.nombre))[5].variantes[1].precio") == 700
    paso("Segunda pasada: todo duplicado por SKU; con «actualizar» solo cambian las presentaciones con precio distinto")
    pg.click("#im-deshacer2"); confirmar(); pg.wait_for_function("() => /Restored/.test((document.querySelector('#im-resultado') || {}).textContent || '')", timeout=120000)
    assert pg.evaluate("() => LP.datos.productos().filter(p => /^Producto E2E/.test(p.nombre))[5].variantes[1].precio") == 600
    paso("Deshacer la actualización devuelve los precios anteriores")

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
            print("\n== importar CSV: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
