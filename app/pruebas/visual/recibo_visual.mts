/*
  pruebas/visual/recibo_visual.mts — Visual test of js/recibo.js with Chrome (Playwright).
  Informative review: runs in the "visual" group (node pruebas/correr.js --grupo visual), it does not block a pull request.

  Usage:  node pruebas/visual/recibo_visual.mts

  1. Generates with Node the HTML of several documents (sale 3" and 4", paid sale with signature, payment receipt, route sheet,
     load list, test page).
  2. Opens them in Chrome with a viewport as wide as the points and takes a full-page screenshot in pruebas/capturas/recibo_*.png
  3. Checks through the DOM that nothing overflows horizontally: document.documentElement.scrollWidth === points, and that no
     row draws text outside the paper.
  4. Also tests LP.recibo.vistaPrevia() inside a narrow page and the "navegador" method (PDF with @page 80 mm).
  Exits with a code != 0 if anything fails.
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

declare const RES: any; // page global of the preview test page

const AQUI = import.meta.dirname;
const RAIZ = path.dirname(path.dirname(AQUI)); // app/
const CAPTURAS = path.join(RAIZ, "pruebas", "capturas"); // the same folder as always (outside Git)
fs.mkdirSync(CAPTURAS, { recursive: true });

// Node script that builds the sample documents and returns {name: {html, puntos, cols}}
const NODE = String.raw`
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
// Sample signature: an SVG scribble converted to a data URL (as the canvas would do)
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
`;

// DOM review: page width and the real right edge of the text of each row
const REVISAR = (puntos: number) => {
  const p = document.getElementById("lp-recibo")!;
  const filas = Array.from(p.children);
  let maxDerecha = 0,
    peor = "";
  for (const f of filas) {
    const rango = document.createRange();
    rango.selectNodeContents(f);
    for (const r of rango.getClientRects()) {
      if (r.right > maxDerecha) {
        maxDerecha = r.right;
        peor = f.textContent!;
      }
    }
  }
  const inv = filas.filter((f) => f.classList.contains("i")).map((f) => f.getBoundingClientRect());
  return {
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    maxDerecha,
    peor,
    inversos: inv.map((r) => [r.left, r.right]),
    fuente: getComputedStyle(p).fontSize,
    familia: getComputedStyle(p).fontFamily,
    alto: document.documentElement.scrollHeight,
  };
};

/** Python's f"{x:.Nf}": exact ties round to even (JS toFixed rounds them up). */
function fmt(x: number, d: number): string {
  const e = x * 10 ** d;
  if (!Number.isInteger(e) && Number.isInteger(e * 2)) {
    const bajo = Math.floor(e);
    return ((bajo % 2 === 0 ? bajo : bajo + 1) / 10 ** d).toFixed(d);
  }
  return x.toFixed(d);
}

type Doc = { html: string; puntos: number; cols: number; lineas: unknown };

async function main(): Promise<void> {
  const salida = execFileSync("node", ["-e", NODE, path.join(RAIZ, "public", "js", "recibo.js")], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const docs: Record<string, Doc> = JSON.parse(salida);
  const fallas: string[] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recibo_visual_"));
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const [nombre, d] of Object.entries(docs)) {
    const pts = d.puntos;
    const ruta = path.join(tmp, nombre + ".html");
    fs.writeFileSync(ruta, d.html, "utf-8");
    const pagina = await nav.newPage({ viewport: { width: pts, height: 800 } });
    const errores: string[] = [];
    pagina.on("pageerror", (e) => {
      errores.push(String(e));
    });
    pagina.on("console", (m) => {
      if (m.type() === "error") errores.push(m.text());
    });
    await pagina.goto("file://" + ruta);
    const r = await pagina.evaluate(REVISAR, pts);
    const captura = path.join(CAPTURAS, "recibo_" + nombre + ".png");
    await pagina.screenshot({ path: captura, fullPage: true });
    const ok =
      r.scrollWidth === pts &&
      r.maxDerecha <= pts - 1 &&
      r.inversos.every(([a, b]) => Math.abs(a) < 0.5 && Math.abs(b - pts) < 0.5) &&
      !errores.length;
    const marca = ok ? "✓" : "✗";
    console.log(
      `${marca} ${nombre}: scrollWidth=${r.scrollWidth} (puntos ${pts}), texto llega a x=${fmt(r.maxDerecha, 1)}, ` +
        `letra ${r.fuente}, alto ${r.alto} px, barras negras ${r.inversos.length}`
    );
    if (!ok) {
      fallas.push(nombre);
      console.log("   peor renglón:", JSON.stringify(r.peor), "errores:", errores, "inversos:", r.inversos.slice(0, 3));
    }
    await pagina.close();
  }

  // --- vistaPrevia() inside a narrow page (like the app on a phone) ---
  const pruebaVp = path.join(tmp, "vista_previa.html");
  fs.writeFileSync(
    pruebaVp,
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#F7F9FB">' +
      '<div id="caja" style="box-sizing:border-box;width:360px;margin:15px;padding:12px;background:#fff"></div>' +
      '<script src="file://' +
      path.join(RAIZ, "public", "js", "recibo.js") +
      '"></script>' +
      "<script>window.LINEAS=" +
      JSON.stringify(docs["venta_pagada_firma_3"].lineas) +
      ";" +
      'window.RES=LP.recibo.vistaPrevia(document.getElementById("caja"), LINEAS, {puntos:576, cols:42});</script>' +
      "</body></html>",
    "utf-8"
  );
  let pagina = await nav.newPage({ viewport: { width: 390, height: 844 } });
  let errores: string[] = [];
  pagina.on("pageerror", (e) => {
    errores.push(String(e));
  });
  await pagina.goto("file://" + pruebaVp);
  const info = await pagina.evaluate(() => {
    const c = document.getElementById("caja")!,
      m = c.firstChild as HTMLElement,
      p = m.querySelector("div[id^=lp-vp]")!;
    const rc = c.getBoundingClientRect(),
      rp = p.getBoundingClientRect();
    return {
      esc: RES.escala,
      sw: document.documentElement.scrollWidth,
      h: m.offsetHeight,
      dentro: rp.right <= rc.right - 12 + 0.5 && rp.left >= rc.left + 12 - 0.5,
    };
  });
  await pagina.screenshot({ path: path.join(CAPTURAS, "recibo_vista_previa_390.png"), fullPage: true });
  let ok = info.sw <= 390 && info.dentro && 0.5 < info.esc && info.esc < 0.7 && info.h > 300 && !errores.length;
  console.log(
    (ok ? "✓" : "✗") +
      ` vistaPrevia en 390 px: escala ${fmt(info.esc, 3)}, alto ${info.h} px, scrollWidth ${info.sw}, papel dentro del elemento: ${info.dentro ? "True" : "False"}`
  );
  if (!ok) {
    fallas.push("vistaPrevia");
    console.log("   errores:", errores);
  }
  await pagina.close();

  // --- "navegador" method: the PDF with @page must come out 80 mm wide ---
  pagina = await nav.newPage({ viewport: { width: 576, height: 800 } });
  await pagina.goto("file://" + path.join(tmp, "venta_3.html"));
  const pdf = await pagina.pdf({ preferCSSPageSize: true, printBackground: true });
  const cajas = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]/g)];
  const anchoMm = cajas.length ? (parseFloat(cajas[0][1]) / 72) * 25.4 : 0;
  const altoMm = cajas.length ? (parseFloat(cajas[0][2]) / 72) * 25.4 : 0;
  ok = Math.abs(anchoMm - 80) < 1.5 && cajas.length === 1;
  console.log(
    (ok ? "✓" : "✗") +
      ` impresión navegador: ${cajas.length} página(s) PDF de ${fmt(anchoMm, 1)} × ${fmt(altoMm, 1)} mm (esperado 80 mm de ancho, 1 página)`
  );
  if (!ok) {
    fallas.push("pdf");
  }
  fs.writeFileSync(path.join(tmp, "venta_3.pdf"), pdf);
  await pagina.close();
  await nav.close();

  console.log(`\nCapturas en ${CAPTURAS}  (HTML/PDF temporales en ${tmp})`);
  console.log("RESULTADO:", !fallas.length ? "todo bien" : "FALLAS: " + fallas.join(", "));
  process.exitCode = fallas.length ? 1 : 0;
}

if (import.meta.main) {
  await main();
}
