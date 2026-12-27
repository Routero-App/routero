/*
  tests/visual/receipt_visual.mts — Visual test of js/receipt.js with Chrome (Playwright).
  Informative review: runs in the "visual" group (node tests/run.js --grupo visual), it does not block a pull request.

  Usage:  node tests/visual/receipt_visual.mts

  1. Generates with Node the HTML of several documents (sale 3" and 4", paid sale with signature, payment receipt, route sheet,
     load list, test page).
  2. Opens them in Chrome with a viewport as wide as the points and takes a full-page screenshot in tests/screenshots/recibo_*.png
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

const HERE = import.meta.dirname;
const ROOT = path.dirname(path.dirname(HERE)); // app/
const SCREENSHOTS = path.join(ROOT, "tests", "screenshots"); // the same folder as always (outside Git)
fs.mkdirSync(SCREENSHOTS, { recursive: true });

// Node script that builds the sample documents and returns {name: {html, puntos, cols}}
const NODE = String.raw`
const R = require(process.argv[1]);
const CONFIG = {
  empresa: { nombre: "Ejemplo Distribuidora", telefono: "555 010 0100",
    avisoLegal: "Ejemplo Distribuidora is a test wholesale distributor. Customers are responsible for their own taxes.",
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
  cliente: { nombre: "Cafetería Aurora", direccion: "800 River Rd", zona: "Noreste", telefono: "" }, vendedor: "Luis",
  lineas, otrosCargos: 0, descuento: 0, subtotal: total, iva: 0, sodaTax: 0, total, estado: "abierta",
  entrega: { fecha: "2026-11-13", camionId: "cam1" } };
// Sample signature: an SVG scribble converted to a data URL (as the canvas would do)
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><path d="M10 90 C 60 10, 90 10, 120 80 S 180 120, 210 50 S 290 10, 320 80 L 390 60" stroke="black" stroke-width="5" fill="none"/></svg>';
const firma = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
const pagoParcial = [{ fecha: "2026-11-12T17:36:00", metodo: "Efectivo", referencia: "", monto: 10000, recibido: 10000 }];
const pagoTotal = [{ fecha: "2026-11-12T17:36:00", metodo: "Efectivo", referencia: "", monto: total, recibido: 15000 }];
const pago = { recibo: "REC-01001", fecha: "2026-11-13T09:12:00", cliente: { nombre: "Cafetería Aurora", direccion: "800 River Rd" },
  monto: 4132, metodo: "Zelle", referencia: "Conf. 8812-AB", vendedor: "Luis", aplicaciones: [{ ventaId: "v1", ticket: 25370, monto: 4132 }] };
const ruta = { fecha: "2026-11-13", camion: { nombre: "Camión 1", capacidad: 450 }, paradas: [
  { orden: 1, ticket: 25370, cliente: "Cafetería Aurora", direccion: "800 River Rd", zona: "Noreste", telefono: "", cajas: 8, cobrar: 4132, aviso: "" },
  { orden: 2, ticket: 25371, cliente: "Pizza del Parque", direccion: "700 Park Ave", zona: "Noreste", telefono: "215-555-0142", cajas: 35, cobrar: 0, aviso: "Recibe solo de 8 a 10 a.m.; entrar por la puerta de atrás" } ] };
const carga = { fecha: "2026-11-13", camion: { nombre: "Camión 1", capacidad: 450 }, items: [
  { descripcion: "A&W Root Beer Botellas 20 oz 24 ct", cajas: 1 }, { descripcion: "Canada Dry Latas 12 oz 24 ct", cajas: 5 },
  { descripcion: "Coca-Cola Botellas 64 oz (2 L) 8 ct", cajas: 2 }, { descripcion: "Coca-Cola Latas 12 oz 24 ct", cajas: 30 } ] };
const docs = {};
function doc(nombre, L, puntos, cols) { docs[nombre] = { html: R.html(L, { puntos, cols, paraImprimir: true }), puntos, cols, lineas: L }; }
doc("venta_3", R.lineasVenta(venta, { config: CONFIG, pagos: [], pagado: 0, saldo: total, cols: 42 }), 576, 42);
doc("venta_4", R.lineasVenta(venta, { config: CONFIG, pagos: pagoParcial, pagado: 10000, saldo: total - 10000, cols: 60 }), 832, 60);
doc("venta_pagada_firma_3", R.lineasVenta(Object.assign({}, venta, { firma, firmaNombre: "Cafetería Aurora" }), { config: CONFIG, pagos: pagoTotal, pagado: total, saldo: 0, cols: 42 }), 576, 42);
doc("cotizacion_3", R.lineasVenta(Object.assign({}, venta, { tipo: "cotizacion", ticket: null, invoice: "COT-0001" }), { config: CONFIG, pagos: [], cols: 42 }), 576, 42);
doc("pago_3", R.lineasPago(pago, { config: CONFIG, saldoAnterior: 4132, saldoActual: 0, cols: 42 }), 576, 42);
doc("ruta_3", R.lineasRuta(ruta, { config: CONFIG, cols: 42 }), 576, 42);
doc("carga_3", R.lineasCarga(carga, { config: CONFIG, cols: 42 }), 576, 42);
doc("prueba_3", R.lineasPrueba({ config: CONFIG, cols: 42 }), 576, 42);
doc("prueba_4", R.lineasPrueba({ config: CONFIG, cols: 60 }), 832, 60);
process.stdout.write(JSON.stringify(docs));
`;

// DOM review: page width and the real right edge of the text of each row
const REVIEW = (points: number) => {
  const p = document.getElementById("lp-recibo")!;
  const rows = Array.from(p.children);
  let maxRight = 0,
    worst = "";
  for (const f of rows) {
    const range = document.createRange();
    range.selectNodeContents(f);
    for (const r of range.getClientRects()) {
      if (r.right > maxRight) {
        maxRight = r.right;
        worst = f.textContent!;
      }
    }
  }
  const inv = rows.filter((f) => f.classList.contains("i")).map((f) => f.getBoundingClientRect());
  return {
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    maxDerecha: maxRight,
    peor: worst,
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
    const low = Math.floor(e);
    return ((low % 2 === 0 ? low : low + 1) / 10 ** d).toFixed(d);
  }
  return x.toFixed(d);
}

type Doc = { html: string; puntos: number; cols: number; lineas: unknown };

async function main(): Promise<void> {
  const output = execFileSync("node", ["-e", NODE, path.join(ROOT, "public", "js", "receipt.js")], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const docs: Record<string, Doc> = JSON.parse(output);
  const failures: string[] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recibo_visual_"));
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const [name, d] of Object.entries(docs)) {
    const pts = d.puntos;
    const route = path.join(tmp, name + ".html");
    fs.writeFileSync(route, d.html, "utf-8");
    const pagina = await nav.newPage({ viewport: { width: pts, height: 800 } });
    const errores: string[] = [];
    pagina.on("pageerror", (e) => {
      errores.push(String(e));
    });
    pagina.on("console", (m) => {
      if (m.type() === "error") errores.push(m.text());
    });
    await pagina.goto("file://" + route);
    const r = await pagina.evaluate(REVIEW, pts);
    const capture = path.join(SCREENSHOTS, "recibo_" + name + ".png");
    await pagina.screenshot({ path: capture, fullPage: true });
    const ok =
      r.scrollWidth === pts &&
      r.maxDerecha <= pts - 1 &&
      r.inversos.every(([a, b]) => Math.abs(a) < 0.5 && Math.abs(b - pts) < 0.5) &&
      !errores.length;
    const brand = ok ? "✓" : "✗";
    console.log(
      `${brand} ${name}: scrollWidth=${r.scrollWidth} (puntos ${pts}), texto llega a x=${fmt(r.maxDerecha, 1)}, ` +
        `letra ${r.fuente}, alto ${r.alto} px, barras negras ${r.inversos.length}`
    );
    if (!ok) {
      failures.push(name);
      console.log("   worst line:", JSON.stringify(r.peor), "errores:", errores, "inversos:", r.inversos.slice(0, 3));
    }
    await pagina.close();
  }

  // --- vistaPrevia() inside a narrow page (like the app on a phone) ---
  const testVp = path.join(tmp, "vista_previa.html");
  fs.writeFileSync(
    testVp,
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#F7F9FB">' +
      '<div id="caja" style="box-sizing:border-box;width:360px;margin:15px;padding:12px;background:#fff"></div>' +
      ["03-i18n.js", "i18n/en.js", "i18n/es.js", "receipt.js"] // receipt.js takes its texts from the dictionaries
        .map((f) => `<script src="file://${path.join(ROOT, "public", "js", f)}"></script>`)
        .join("") +
      "<script>window.LINEAS=" +
      JSON.stringify(docs["venta_pagada_firma_3"].lineas) +
      ";" +
      'window.RES=LP.recibo.vistaPrevia(document.getElementById("caja"), LINEAS, {puntos:576, cols:42});</script>' +
      "</body></html>",
    "utf-8"
  );
  let page = await nav.newPage({ viewport: { width: 390, height: 844 } });
  let errors: string[] = [];
  page.on("pageerror", (e) => {
    errors.push(String(e));
  });
  await page.goto("file://" + testVp);
  const info = await page.evaluate(() => {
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
  await page.screenshot({ path: path.join(SCREENSHOTS, "recibo_vista_previa_390.png"), fullPage: true });
  let ok = info.sw <= 390 && info.dentro && 0.5 < info.esc && info.esc < 0.7 && info.h > 300 && !errors.length;
  console.log(
    (ok ? "✓" : "✗") +
      ` vistaPrevia at 390 px: scale ${fmt(info.esc, 3)}, height ${info.h} px, scrollWidth ${info.sw}, paper inside the element: ${info.dentro ? "True" : "False"}`
  );
  if (!ok) {
    failures.push("vistaPrevia");
    console.log("   errores:", errors);
  }
  await page.close();

  // --- "navegador" method: the PDF with @page must come out 80 mm wide ---
  page = await nav.newPage({ viewport: { width: 576, height: 800 } });
  await page.goto("file://" + path.join(tmp, "venta_3.html"));
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const boxes = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\]/g)];
  const widthMm = boxes.length ? (parseFloat(boxes[0][1]) / 72) * 25.4 : 0;
  const heightMm = boxes.length ? (parseFloat(boxes[0][2]) / 72) * 25.4 : 0;
  ok = Math.abs(widthMm - 80) < 1.5 && boxes.length === 1;
  console.log(
    (ok ? "✓" : "✗") +
      ` browser print: ${boxes.length} PDF page(s) of ${fmt(widthMm, 1)} × ${fmt(heightMm, 1)} mm (expected 80 mm wide, 1 page)`
  );
  if (!ok) {
    failures.push("pdf");
  }
  fs.writeFileSync(path.join(tmp, "venta_3.pdf"), pdf);
  await page.close();
  await nav.close();

  console.log(`
Screenshots in ${SCREENSHOTS}  (temporary HTML/PDF in ${tmp})`);
  console.log("RESULTADO:", !failures.length ? "all good" : "FAILURES: " + failures.join(", "));
  process.exitCode = failures.length ? 1 : 0;
}

if (import.meta.main) {
  await main();
}
