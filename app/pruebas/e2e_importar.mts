/*
  pruebas/e2e_importar.mts — Import CSV (Settings → Import customers / products) in Chrome with Playwright.
  Like e2e_campos: ALL calls to Supabase go to an in-memory fake server; any other request is blocked.
  Usage: node pruebas/e2e_importar.mts [index|dist]
  Cases: downloadable template (with the custom fields active) · unclosed quote = clear error · file with BOM, CRLF, ';' separator,
         quotes with a line break and blank lines: real row numbers · preview with errors per row · "Download errors" (CSV with
         row + reason) · update mode · Undo from the notice and from the screen · only with permission · products by sku · 5,000 rows with
         progress, cancel and without freezing the screen · 0 console errors and 0 requests to other servers.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ, CAP } = L;
const INGLES = 'window.LP_IDIOMA_INICIAL = "en";';
const BIG = parseInt(process.env.IMP_N ?? "5000", 10);

async function ir(pg: Page, ruta: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, ruta);
  await pg.waitForSelector(selector);
}

async function subir(pg: Page, nombre: string, texto: string | Buffer): Promise<void> {
  await pg.setInputFiles("#im-archivo", [
    { name: nombre, mimeType: "text/csv", buffer: Buffer.isBuffer(texto) ? texto : Buffer.from(texto, "utf-8") },
  ]);
}

async function confirmar(pg: Page): Promise<void> {
  await pg.click("#capa-modales .btn-primario, #capa-modales .btn-peligro");
}

async function espera_toast(pg: Page, texto: string, t = 15000): Promise<void> {
  await pg.waitForFunction((x) => document.getElementById("toasts")!.innerText.includes(x), texto, { timeout: t });
}

async function clientes_por(pg: Page, patron: string): Promise<any[]> {
  return pg.evaluate(
    (p) =>
      LP.datos
        .clientes()
        .filter((c: any) => new RegExp(p).test(c.nombre))
        .map((c: any) => ({
          nombre: c.nombre,
          direccion: c.direccion,
          telefono: c.telefono,
          campos: c.campos || null,
        })),
    patron
  );
}

async function leerDescarga(d: import("playwright").Download): Promise<string> {
  return fs.readFileSync((await d.path()) as string, "utf-8");
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const falso = new L.Falso(
    { "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" } },
    { "dueno@x.com": [{ ...M1, rol: "dueno" }] }
  );
  const errores: string[] = [];

  const { ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES);
  await L.entrar(pg, url, "dueno@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
  await pg.evaluate(() => {
    LP.datos.config().personalizacion = {
      v: 1,
      campos: {
        clientes: [{ id: "fabcd1", etiqueta: "Credit limit", tipo: "numero", requerido: false, activo: true }],
        productos: [],
      },
    };
    LP.pers.refrescar();
  });

  // ---- 1) template ----
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  let [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-plantilla")]);
  const cab = (await leerDescarga(d)).replace(/^﻿+/, "").split("\r\n")[0].split(",");
  assert.ok(cab[0] === "Name" && cab.includes("Address") && cab.at(-1) === "Credit limit", JSON.stringify(cab));
  await ir(pg, "#/config/importar-productos", "#im-archivo");
  [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-plantilla")]);
  const cabp = (await leerDescarga(d)).replace(/^﻿+/, "").split("\r\n")[0].split(",");
  assert.ok(cabp.includes("Category") && cabp.includes("SKU"), JSON.stringify(cabp));
  paso("Plantilla de clientes (con el campo personalizado «Credit limit») y de productos (con SKU)");

  // ---- 2) unclosed quote ----
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  await subir(pg, "mala.csv", 'Name,Address\nUno,Calle 1\nDos,"Calle sin cerrar\nTres,Calle 3\n');
  await pg.waitForSelector("#im-aviso .aviso-caja");
  await expect(pg.locator("#im-aviso")).toContainText("Line 3: a quotation mark is opened and never closed");
  assert.ok(
    (await pg.locator("#im-importar").count()) === 0 && (await pg.locator("#im-paso2 select").count()) === 0,
    "no se ofrece importar un archivo roto"
  );
  paso("Una comilla sin cerrar se avisa con su línea y no importa nada (no se traga el resto en silencio)");

  // ---- 3) BOM + CRLF + ';' + line break between quotes + blank line + errors ----
  const txt =
    "﻿Name;Address;Phone;Credit limit\r\n" +
    'Alfa;"1 Main St\nApt 2";215-555-0001;100\r\n' + // lines 2-3
    "\r\n" + // 4 blank
    "Beta;2 Main St;215-555-0002;mucho\r\n" + // 5: invalid number
    'Gamma;3 Main St;215-555-0003;"1,500"\r\n' + // 6
    ";4 Main St;;\r\n"; // 7: no name
  await subir(pg, "clientes.csv", txt);
  await pg.waitForSelector("#im-importar");
  assert.equal(
    await pg
      .locator('select[data-k="cp:fabcd1"]')
      .evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex].textContent),
    "Credit limit"
  );
  let prev = await pg.innerText("#im-paso3");
  assert.ok(prev.includes("2 new") && prev.includes("2 with errors (skipped)"), prev.slice(0, 300));
  const filas: string[][] = await pg.evaluate(() =>
    [...document.querySelectorAll("#im-paso3 tbody tr")].map((tr) => [
      (tr as HTMLTableRowElement).cells[0].textContent!,
      (tr as HTMLTableRowElement).cells[2].textContent!,
    ])
  );
  assert.deepEqual(
    filas.map((f) => f[0]),
    ["2", "5", "6", "7"],
    JSON.stringify(filas)
  );
  assert.ok(
    filas[1][1].includes("Invalid value in column Credit limit.") && filas[3][1].includes("No name"),
    JSON.stringify(filas)
  );
  await pg.screenshot({ path: path.join(CAP, `${nombre}-importar-vista.png`) });
  paso(
    "BOM, CRLF, separador ;, comillas con salto de línea y línea en blanco: filas 2, 5, 6, 7 (números físicos del archivo) con su motivo"
  );

  // ---- 4) errors file ----
  [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-errores")]);
  const err = (await leerDescarga(d)).replace(/^﻿+/, "").split("\r\n");
  assert.equal(err[0], "Name,Address,Phone,Credit limit,Row,Reason", err[0]);
  assert.ok(err[1].startsWith("Beta,2 Main St,215-555-0002,mucho,5,") && err[1].includes("Credit limit"), err[1]);
  assert.ok(err[2].startsWith(",4 Main St,,,7,") && err[2].includes("No name"), err[2]);
  paso("«Download errors»: CSV con las filas malas tal como venían + Row + Reason");

  // ---- 5) import: with errors the screen keeps the result ----
  await pg.click("#im-importar");
  await confirmar(pg);
  await pg.waitForSelector("#im-resultado");
  await expect(pg.locator("#im-resultado")).toContainText(
    "2 added, 0 updated, 0 skipped as duplicates, 2 with errors."
  );
  assert.equal(await pg.locator("#im-resultado #im-errores").count(), 1);
  const cs = await clientes_por(pg, "^(Alfa|Gamma|Beta)$");
  assert.deepEqual(cs.map((c) => c.nombre).sort(), ["Alfa", "Gamma"], JSON.stringify(cs));
  assert.ok(
    cs.filter((c) => c.nombre === "Alfa")[0].direccion === "1 Main St\nApt 2" &&
      JSON.stringify(cs.filter((c) => c.nombre === "Gamma")[0].campos) === JSON.stringify({ fabcd1: 1500 }),
    JSON.stringify(cs)
  );
  await expect(pg.locator("#im-ultima")).toContainText("Last import");
  paso(
    "Importar: 2 nuevos, 2 con error; el resultado queda en pantalla con «Download errors» y la tarjeta «Last import»"
  );

  // ---- 6) update mode + undo from the notice ----
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  await subir(
    pg,
    "act.csv",
    "Name,Address,Phone,Credit limit\nalfa,1 main st\nApt 2,215-555-9999,\nDelta,5 Main St,215-555-0005,7\nGamma,3 Main St,,\n".replace(
      "1 main st\nApt 2",
      '"1 main st\nApt 2"'
    )
  );
  await pg.waitForSelector("#im-importar");
  prev = await pg.innerText("#im-paso3");
  assert.ok(prev.includes("1 new") && prev.includes("2 duplicates") && !prev.includes("to update"), prev.slice(0, 300));
  await pg.selectOption("#im-modo", "actualizar");
  await pg.waitForFunction(() =>
    (document.querySelector("#im-paso3") as HTMLElement).innerText.includes("2 to update")
  );
  await pg.click("#im-importar");
  await confirmar(pg);
  await pg.waitForSelector("#c-tabla"); // no errors: back to the list with the notice
  await espera_toast(pg, "1 added, 2 updated");
  let alfa = (await clientes_por(pg, "^Alfa$"))[0];
  assert.ok(
    alfa.telefono === "215-555-9999" && JSON.stringify(alfa.campos) === JSON.stringify({ fabcd1: 100 }),
    JSON.stringify(alfa)
  );
  assert.equal((await clientes_por(pg, "^Delta$")).length, 1);
  await pg.click("#toasts .toast-deshacer");
  await espera_toast(pg, "Import undone");
  alfa = (await clientes_por(pg, "^Alfa$"))[0];
  assert.equal(alfa.telefono, "215-555-0001", JSON.stringify(alfa));
  assert.ok(
    (await clientes_por(pg, "^Delta$")).length === 0 && (await clientes_por(pg, "^Gamma$")).length === 1,
    "solo se deshace la última importación"
  );
  paso(
    "Modo «Update»: 1 nuevo + 2 actualizados; «Undo» del aviso restaura el teléfono y quita lo creado, sin tocar la importación anterior"
  );

  // ---- 7) undo from the screen + permissions ----
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  assert.equal(await pg.locator("#im-deshacer").count(), 0, "ya no hay nada que deshacer");
  await subir(pg, "tres.csv", "Name,Address,Phone\nEpsilon,6 Main St,215-555-0006\n");
  await pg.waitForSelector("#im-importar");
  await pg.click("#im-importar");
  await confirmar(pg);
  await pg.waitForSelector("#c-tabla");
  await ir(pg, "#/config/importar-clientes", "#im-deshacer");
  await pg.evaluate(() => LP.permisos.poner({ rol: "vendedor", empresaId: "e-1", usuarioId: "u", nombre: "V" }));
  await ir(pg, "#/clientes", "#c-tabla");
  await pg.evaluate(() => {
    location.hash = "#/config/importar-clientes";
  });
  await pg.waitForTimeout(400);
  assert.equal(await pg.locator("#im-archivo").count(), 0, "el vendedor no llega a la pantalla de importar");
  const rech: string = await pg.evaluate(() =>
    LP.importar.deshacer().then(
      () => "ok",
      (e: any) => e.message
    )
  );
  assert.ok(rech.includes("permission"), rech);
  assert.equal(await pg.evaluate(() => LP.importar.puedeDeshacer("clientes")), false);
  assert.equal((await clientes_por(pg, "^Epsilon$")).length, 1);
  await pg.evaluate(() => LP.permisos.poner({ rol: "despacho", empresaId: "e-1", usuarioId: "u", nombre: "D" }));
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  assert.equal(
    await pg.locator("#im-deshacer").count(),
    1,
    "el despacho (config:importar + clientes:editar) puede deshacer una importación de clientes"
  );
  assert.equal(
    await pg.evaluate(() => LP.importar.puedeDeshacer("productos")),
    false,
    "pero no la de productos (no edita el catálogo)"
  );
  await pg.evaluate(() => LP.permisos.poner({ rol: "dueno", empresaId: "e-1", usuarioId: "u", nombre: "D" }));
  await ir(pg, "#/config/importar-productos", "#im-archivo");
  await ir(pg, "#/config/importar-clientes", "#im-deshacer");
  await pg.click("#im-deshacer");
  await confirmar(pg);
  await espera_toast(pg, "Import undone");
  assert.deepEqual(await clientes_por(pg, "^Epsilon$"), []);
  await pg.waitForTimeout(300);
  assert.equal(await pg.locator("#im-deshacer").count(), 0, await pg.innerText("#im-ultima"));
  paso("Deshacer desde la pantalla: oculto y rechazado sin permiso; con permiso quita lo importado");

  // ---- 8) products: sku, update and undo ----
  await ir(pg, "#/config/importar-productos", "#im-archivo");
  await subir(
    pg,
    "p.csv",
    "Category,Product,Size,Flavor,Units,Price,SKU\nSnacks,Chips CSV,2 oz,Queso,48,19.99,CHIP-Q\nSnacks,Chips CSV,2 oz,Picante,48,,CHIP-P\n"
  );
  await pg.waitForSelector("#im-importar");
  await pg.click("#im-importar");
  await confirmar(pg);
  await espera_toast(pg, "2 added, 0 updated");
  await pg.waitForSelector("#nav-lateral .nav-item");
  await pg.waitForFunction(() => LP.datos.productos().some((p: any) => p.nombre === "Chips CSV"));
  const p = await pg.evaluate(() =>
    LP.datos
      .productos()
      .filter((p: any) => p.nombre === "Chips CSV")[0]
      .variantes.map((v: any) => [v.sku, v.precio, v.sinPrecio])
  );
  assert.deepEqual(p, [
    ["CHIP-Q", 1999, false],
    ["CHIP-P", 0, true],
  ]);
  await ir(pg, "#/config/importar-productos", "#im-archivo");
  await subir(pg, "p2.csv", "Category,Product,Size,Flavor,Price,SKU\nSnacks,Nombre distinto,9 oz,Otro,25.00,chip-q\n");
  await pg.waitForSelector("#im-importar");
  assert.ok(
    (await pg.innerText("#im-paso3")).includes("1 duplicates") ||
      (await pg.innerText("#im-paso3")).includes("1 duplicates (skipped)")
  );
  await pg.selectOption("#im-modo", "actualizar");
  await pg.waitForFunction(() =>
    (document.querySelector("#im-paso3") as HTMLElement).innerText.includes("1 to update")
  );
  await pg.click("#im-importar");
  await confirmar(pg);
  await espera_toast(pg, "0 added, 1 updated");
  let q = await pg.evaluate(() =>
    LP.datos
      .productos()
      .filter((p: any) => p.nombre === "Chips CSV")[0]
      .variantes.map((v: any) => [v.sku, v.precio, v.tamano])
  );
  assert.ok(q[0][1] === 2500 && q[0][2] === "9 oz" && q.length === 2, JSON.stringify(q));
  await pg.click("#toasts .toast-deshacer");
  await espera_toast(pg, "Import undone");
  q = await pg.evaluate(() =>
    LP.datos
      .productos()
      .filter((p: any) => p.nombre === "Chips CSV")[0]
      .variantes.map((v: any) => [v.precio, v.tamano])
  );
  assert.deepEqual(q[0], [1999, "2 oz"], JSON.stringify(q));
  await ir(pg, "#/config/importar-productos", "#im-archivo"); // the previous one (Chips creation) can no longer be undone: only the last
  assert.equal(await pg.locator("#im-deshacer").count(), 0);
  paso(
    "Productos: el sku encuentra la presentación aunque el nombre cambie; actualizar y Undo restauran precio y tamaño"
  );

  // ---- 9) many rows: progress, cancel, no freezing ----
  const filasBig = ["Name,Address,Phone"];
  for (let i = 0; i < BIG; i++) {
    filasBig.push(`Masivo ${i},${i} Big St,215-${String(i % 1000).padStart(3, "0")}-${String(i).padStart(4, "0")}`);
  }
  const csv_big = Buffer.from(filasBig.join("\n") + "\n");
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  await subir(pg, "grande.csv", csv_big);
  await pg.waitForSelector("#im-importar", { timeout: 60000 });
  assert.ok((await pg.innerText("#im-paso3")).includes(`${BIG} new`));
  await pg.evaluate(() => {
    const w = window as any;
    w.__gap = 0;
    let t = performance.now();
    w.__tic = setInterval(() => {
      const a = performance.now();
      w.__gap = Math.max(w.__gap, a - t);
      t = a;
    }, 20);
  });
  await pg.click("#im-importar");
  await confirmar(pg);
  await pg.waitForSelector("#im-prog", { timeout: 5000 });
  assert.equal(await pg.locator("#im-cancelar").count(), 1);
  await pg.evaluate(() => document.getElementById("im-cancelar")!.click());
  await pg.waitForSelector("#im-resultado", { timeout: 60000 });
  await expect(pg.locator("#im-resultado")).toContainText("Import cancelled.");
  const hechos: number = await pg.evaluate(
    () => LP.datos.clientes().filter((c: any) => /^Masivo \d+$/.test(c.nombre)).length
  );
  assert.ok(0 < hechos && hechos < BIG && hechos % 500 === 0, String(hechos));
  await expect(pg.locator("#im-ultima")).toContainText(`${hechos} added`);
  await pg.click("#im-deshacer");
  await confirmar(pg);
  await espera_toast(pg, "Import undone");
  assert.equal(
    await pg.evaluate(() => LP.datos.clientes().filter((c: any) => /^Masivo \d+$/.test(c.nombre)).length),
    0
  );
  assert.equal(
    await pg.locator("#im-resultado").count(),
    0,
    "tras Undo, la tarjeta de resultado de la importación cancelada ya no se muestra"
  );
  paso(`Cancelar a media importación: queda lo de los lotes ya guardados (${hechos} de ${BIG}) y se deshace completo`);
  await subir(pg, "grande.csv", csv_big);
  await pg.waitForSelector("#im-importar", { timeout: 60000 });
  await pg.click("#im-importar");
  await confirmar(pg);
  await pg.waitForSelector("#c-tabla", { timeout: 120000 });
  await espera_toast(pg, `${BIG} added`);
  const gap: number = await pg.evaluate(() => {
    const w = window as any;
    clearInterval(w.__tic);
    return w.__gap;
  });
  assert.equal(
    await pg.evaluate(() => LP.datos.clientes().filter((c: any) => /^Masivo \d+$/.test(c.nombre)).length),
    BIG
  );
  assert.ok(gap < 1500, `la pantalla se congeló ${Math.trunc(gap)} ms`);
  paso(
    `${BIG} filas importadas por lotes con progreso; la pantalla nunca estuvo más de ${Math.trunc(gap)} ms sin responder`
  );

  errores.push(...errs);
  await ctx.close();
  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  assert.ok(!errores.length, `Errores de consola: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 peticiones a otros servidores y 0 errores de consola");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== importar: ${rutas[c]} ==`);
      try {
        await correr(c, "file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
