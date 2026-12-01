#!/usr/bin/env python3
"""Prueba visual de js/recibo.js con Chrome (Playwright).
Revisión informativa: corre en el grupo "visual" (node pruebas/correr.js --grupo visual), no bloquea un pull request.

Uso:  python3 pruebas/visual/recibo_visual.py

1. Genera con Node el HTML de varios documentos (venta 3" y 4", venta pagada con
   firma, recibo de pago, hoja de ruta, lista de carga, página de prueba).
2. Los abre en Chrome con viewport de ancho = puntos y saca captura de página completa
   en pruebas/capturas/recibo_*.png
3. Comprueba por DOM que nada se desborda a lo ancho:
   document.documentElement.scrollWidth === puntos, y que ningún renglón dibuja
   texto fuera del papel.
4. Prueba también LP.recibo.vistaPrevia() dentro de una página angosta y el método
   "navegador" (PDF con @page 80 mm).
Sale con código != 0 si algo falla.
"""
import json
import os
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))        # app/
CAPTURAS = os.path.join(RAIZ, "pruebas", "capturas")   # la misma carpeta de siempre (fuera de Git)
os.makedirs(CAPTURAS, exist_ok=True)

# Script de Node que arma los documentos de ejemplo y devuelve {nombre: {html, puntos, cols}}
NODE = r"""
const R = require(process.argv[1]);
const CONFIG = {
  empresa: { nombre: "La Popular Distribuidora", telefono: "215 555 0142",
    avisoLegal: "La Popular Distribuidora is an Unregistered Wholesale/ Distributor of The Soda Tax. All Customers are Solely Responsible For The Remittance Of Any And All Taxes Directly To The City Of Phila",
    lineaSoda: ".5cents per Once", pie1: "Pay Your Taxes At www.phillybevtax.com", pie2: "¡Gracias por su compra!" },
  impresion: { metodo: "passprnt", papel: "3", copias: 1, corte: "partial", puntos: { "3": 576, "4": 832 }, columnas: { "3": 42, "4": 60 }, mostrarFirma: true },
  impuestos: { ivaPct: 8, sodaCentavosOz: 1.5 },
  camiones: [{ id: "cam1", nombre: "Camión 1", capacidad: 450 }]
};
const lineas = [
  { descripcion: "A&W Root Beer Botellas 20 oz", cajas: 1, precio: 2639, unidades: 24 },
  { descripcion: "Canada Dry Latas 12 oz", cajas: 5, precio: 1499, unidades: 24 },
  { descripcion: "Coca-Cola Botellas 64 oz (2 L)", cajas: 2, precio: 1999, unidades: 8 }
];
const total = lineas.reduce((s, l) => s + l.cajas * l.precio, 0);
const venta = { id: "v1", tipo: "venta", ticket: 25370, invoice: "INV-2026-25370", fecha: "2026-11-12T17:35:00",
  cliente: { nombre: "Chicho", direccion: "800 Avenida Norte", zona: "Noreste", telefono: "" }, vendedor: "Matias",
  lineas, otrosCargos: 0, descuento: 0, subtotal: total, iva: 0, sodaTax: 0, total, estado: "abierta",
  entrega: { fecha: "2026-11-13", camionId: "cam1" } };
// Firma de ejemplo: un garabato en SVG convertido a data URL (como haría el lienzo)
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><path d="M10 90 C 60 10, 90 10, 120 80 S 180 120, 210 50 S 290 10, 320 80 L 390 60" stroke="black" stroke-width="5" fill="none"/></svg>';
const firma = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
const pagoParcial = [{ fecha: "2026-11-12T17:36:00", metodo: "Efectivo", referencia: "", monto: 10000, recibido: 10000 }];
const pagoTotal = [{ fecha: "2026-11-12T17:36:00", metodo: "Efectivo", referencia: "", monto: total, recibido: 15000 }];
const pago = { recibo: "REC-01001", fecha: "2026-11-13T09:12:00", cliente: { nombre: "Chicho", direccion: "800 Avenida Norte" },
  monto: 4132, metodo: "Zelle", referencia: "Conf. 8812-AB", vendedor: "Matias", aplicaciones: [{ ventaId: "v1", ticket: 25370, monto: 4132 }] };
const ruta = { fecha: "2026-11-13", camion: { nombre: "Camión 1", capacidad: 450 }, paradas: [
  { orden: 1, ticket: 25370, cliente: "Chicho", direccion: "800 Avenida Norte", zona: "Noreste", telefono: "", cajas: 8, cobrar: 4132, aviso: "" },
  { orden: 2, ticket: 25371, cliente: "Pizzaria Camino", direccion: "700 Camino Viejo", zona: "Noreste", telefono: "215-555-0142", cajas: 35, cobrar: 0, aviso: "Recibe solo de 8 a 10 a.m.; entrar por la puerta de atrás" } ] };
const carga = { fecha: "2026-11-13", camion: { nombre: "Camión 1", capacidad: 450 }, items: [
  { descripcion: "A&W Root Beer Botellas 20 oz 24 ct", cajas: 1 }, { descripcion: "Canada Dry Latas 12 oz 24 ct", cajas: 5 },
  { descripcion: "Coca-Cola Botellas 64 oz (2 L) 8 ct", cajas: 2 }, { descripcion: "Coca-Cola Latas 12 oz 24 ct", cajas: 30 } ] };
const docs = {};
function doc(nombre, L, puntos, cols) { docs[nombre] = { html: R.html(L, { puntos, cols, paraImprimir: true }), puntos, cols, lineas: L }; }
doc("venta_3", R.lineasVenta(venta, { config: CONFIG, pagos: [], pagado: 0, saldo: total, cols: 42 }), 576, 42);
doc("venta_4", R.lineasVenta(venta, { config: CONFIG, pagos: pagoParcial, pagado: 10000, saldo: total - 10000, cols: 60 }), 832, 60);
doc("venta_pagada_firma_3", R.lineasVenta(Object.assign({}, venta, { firma, firmaNombre: "Chicho" }), { config: CONFIG, pagos: pagoTotal, pagado: total, saldo: 0, cols: 42 }), 576, 42);
doc("cotizacion_3", R.lineasVenta(Object.assign({}, venta, { tipo: "cotizacion", ticket: null, invoice: "COT-0001" }), { config: CONFIG, pagos: [], cols: 42 }), 576, 42);
doc("pago_3", R.lineasPago(pago, { config: CONFIG, saldoAnterior: 4132, saldoActual: 0, cols: 42 }), 576, 42);
doc("ruta_3", R.lineasRuta(ruta, { config: CONFIG, cols: 42 }), 576, 42);
doc("carga_3", R.lineasCarga(carga, { config: CONFIG, cols: 42 }), 576, 42);
doc("prueba_3", R.lineasPrueba({ config: CONFIG, cols: 42 }), 576, 42);
doc("prueba_4", R.lineasPrueba({ config: CONFIG, cols: 60 }), 832, 60);
process.stdout.write(JSON.stringify(docs));
"""

# Revisión por DOM: ancho de la página y borde derecho real del texto de cada renglón
REVISAR = r"""
(puntos) => {
  const p = document.getElementById('lp-recibo');
  const filas = Array.from(p.children);
  let maxDerecha = 0, peor = '';
  for (const f of filas) {
    const rango = document.createRange();
    rango.selectNodeContents(f);
    for (const r of rango.getClientRects()) {
      if (r.right > maxDerecha) { maxDerecha = r.right; peor = f.textContent; }
    }
  }
  const inv = filas.filter(f => f.classList.contains('i')).map(f => f.getBoundingClientRect());
  return {
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    maxDerecha, peor,
    inversos: inv.map(r => [r.left, r.right]),
    fuente: getComputedStyle(p).fontSize,
    familia: getComputedStyle(p).fontFamily,
    alto: document.documentElement.scrollHeight,
  };
}
"""


def main():
    salida = subprocess.run(["node", "-e", NODE, os.path.join(RAIZ, "public", "js", "recibo.js")],
                            capture_output=True, text=True, check=True).stdout
    docs = json.loads(salida)
    fallas = []
    tmp = tempfile.mkdtemp(prefix="recibo_visual_")
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nombre, d in docs.items():
            pts = d["puntos"]
            ruta = os.path.join(tmp, nombre + ".html")
            with open(ruta, "w", encoding="utf-8") as f:
                f.write(d["html"])
            pagina = nav.new_page(viewport={"width": pts, "height": 800})
            errores = []
            pagina.on("pageerror", lambda e: errores.append(str(e)))
            pagina.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
            pagina.goto("file://" + ruta)
            r = pagina.evaluate(REVISAR, pts)
            captura = os.path.join(CAPTURAS, "recibo_" + nombre + ".png")
            pagina.screenshot(path=captura, full_page=True)
            ok = (r["scrollWidth"] == pts and r["maxDerecha"] <= pts - 1
                  and all(abs(a) < 0.5 and abs(b - pts) < 0.5 for a, b in r["inversos"]) and not errores)
            marca = "✓" if ok else "✗"
            print(f"{marca} {nombre}: scrollWidth={r['scrollWidth']} (puntos {pts}), texto llega a x={r['maxDerecha']:.1f}, "
                  f"letra {r['fuente']}, alto {r['alto']} px, barras negras {len(r['inversos'])}")
            if not ok:
                fallas.append(nombre)
                print("   peor renglón:", repr(r["peor"]), "errores:", errores, "inversos:", r["inversos"][:3])
            pagina.close()

        # --- vistaPrevia() dentro de una página angosta (como la app en teléfono) ---
        prueba_vp = os.path.join(tmp, "vista_previa.html")
        with open(prueba_vp, "w", encoding="utf-8") as f:
            f.write('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#F7F9FB">'
                    '<div id="caja" style="box-sizing:border-box;width:360px;margin:15px;padding:12px;background:#fff"></div>'
                    '<script src="file://' + os.path.join(RAIZ, "public", "js", "recibo.js") + '"></script>'
                    '<script>window.LINEAS=' + json.dumps(docs["venta_pagada_firma_3"]["lineas"]) + ';'
                    'window.RES=LP.recibo.vistaPrevia(document.getElementById("caja"), LINEAS, {puntos:576, cols:42});</script>'
                    '</body></html>')
        pagina = nav.new_page(viewport={"width": 390, "height": 844})
        errores = []
        pagina.on("pageerror", lambda e: errores.append(str(e)))
        pagina.goto("file://" + prueba_vp)
        info = pagina.evaluate("() => { const c = document.getElementById('caja'), m = c.firstChild, p = m.querySelector('div[id^=lp-vp]');"
                               " const rc = c.getBoundingClientRect(), rp = p.getBoundingClientRect();"
                               " return {esc: RES.escala, sw: document.documentElement.scrollWidth, h: m.offsetHeight,"
                               " dentro: rp.right <= rc.right - 12 + 0.5 && rp.left >= rc.left + 12 - 0.5}; }")
        pagina.screenshot(path=os.path.join(CAPTURAS, "recibo_vista_previa_390.png"), full_page=True)
        ok = info["sw"] <= 390 and info["dentro"] and 0.5 < info["esc"] < 0.7 and info["h"] > 300 and not errores
        print(("✓" if ok else "✗") + f" vistaPrevia en 390 px: escala {info['esc']:.3f}, alto {info['h']} px, scrollWidth {info['sw']}, papel dentro del elemento: {info['dentro']}")
        if not ok:
            fallas.append("vistaPrevia")
            print("   errores:", errores)
        pagina.close()

        # --- Método navegador: el PDF con @page debe salir de 80 mm de ancho ---
        pagina = nav.new_page(viewport={"width": 576, "height": 800})
        pagina.goto("file://" + os.path.join(tmp, "venta_3.html"))
        pdf = pagina.pdf(prefer_css_page_size=True, print_background=True)
        import re
        cajas = re.findall(rb"/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]", pdf)
        ancho_mm = float(cajas[0][0]) / 72 * 25.4 if cajas else 0
        alto_mm = float(cajas[0][1]) / 72 * 25.4 if cajas else 0
        ok = abs(ancho_mm - 80) < 1.5 and len(cajas) == 1
        print(("✓" if ok else "✗") + f" impresión navegador: {len(cajas)} página(s) PDF de {ancho_mm:.1f} × {alto_mm:.1f} mm (esperado 80 mm de ancho, 1 página)")
        if not ok:
            fallas.append("pdf")
        with open(os.path.join(tmp, "venta_3.pdf"), "wb") as f:
            f.write(pdf)
        pagina.close()
        nav.close()

    print(f"\nCapturas en {CAPTURAS}  (HTML/PDF temporales en {tmp})")
    print("RESULTADO:", "todo bien" if not fallas else "FALLAS: " + ", ".join(fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()
